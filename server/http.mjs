import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {readFileSync,lstatSync} from 'node:fs';
import {Store} from './store.mjs';
import {CalendarLayer} from './google-layer.mjs';
import {ensureManagedView} from './markdown.mjs';
import {check,Problem,hash,str,uid,listOf} from './domain.mjs';
import {restrictedState} from './read.mjs';
import {makePacket,previewPacket} from './transfer.mjs';
import {changes} from './changes.mjs';
import {inspectWork, trial} from './insight.mjs';
import {dailyFile,previewPolicy} from './daily-assets.mjs';

const mime={html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',js:'text/javascript; charset=utf-8',svg:'image/svg+xml',png:'image/png',txt:'text/plain; charset=utf-8',woff2:'font/woff2',webmanifest:'application/manifest+json'};
const secret=()=>randomBytes(32).toString('base64url');
const pagePolicy=ancestors=>"default-src 'self'; script-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors "+ancestors+"; form-action 'self'";
const maxPayload=1200000;
const send=(res,status,out)=>{
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});
  res.end(JSON.stringify(out))
};
async function body(req) {
  check(/^application\/json\b/i.test(req.headers['content-type']||''),'请求应为 JSON',415);
  const parts=[];let n=0;
  for await (const part of req){n+=part.length;check(n<=maxPayload,'请求内容过长',413);parts.push(part)}
  let obj;
  try{obj=JSON.parse(Buffer.concat(parts).toString())}catch{throw new Problem('请求格式无效')}
  check(obj&&typeof obj==='object'&&!Array.isArray(obj),'请输入对象');return obj;
}
function validateBridge(s,input){
  check(!input.proposal,'设备不能确认提案',403);
  for(const a of listOf(input.actions,12)){
    check(a&&typeof a==='object'&&!Array.isArray(a),'缺少操作');
    const legal=(a.op==='create'&&a.kind==='task')||(a.op==='state'&&a.state==='done'&&typeof a.id==='string'&&s.item(a.id).kind==='task')||
      (a.op==='commit'&&a.active!==false&&['day','week'].includes(a.unit));
    check(legal,'此设备仅可新增、安排或完成任务',403);
    for(const id of listOf(a.links??[]))if(!String(id).startsWith('$'))check(!s.item(id).details.private,'私密记录不在设备范围内',403)
  }
}

export const dailyPort=43130;
export function deskServer({root,port=dailyPort,store,ai,connectGoogle=true,calendarLayer,extensions,host='127.0.0.1'}={}){
  check(host==='127.0.0.1','服务仅允许回环地址');
  check(Number.isSafeInteger(port)&&port>=0&&port<=65535,'端口无效');
  const s=store||new Store(root,{extensions,port:0});
  if(store&&extensions&&!s.extension)s.extension=extensions(s);
  const folio=s.extension,calendar=calendarLayer||new CalendarLayer(s,{enabled:connectGoogle});
  s.db.exec('CREATE TABLE IF NOT EXISTS device(id TEXT PRIMARY KEY,name TEXT NOT NULL,hash TEXT UNIQUE NOT NULL,created TEXT NOT NULL) STRICT');
  if(!s.all('PRAGMA table_info(device)').some(c=>c.name==='scope')){
    s.db.exec("ALTER TABLE device ADD COLUMN scope TEXT NOT NULL DEFAULT 'obsidian' CHECK(scope IN ('obsidian','agent'))");
  }
  const sessions=new Map(),subscribers=new Map(),busy=new Set();
  function publish(version,kind='change'){
    for(const [res,id] of subscribers){
      if(!sessions.has(id)){res.end();subscribers.delete(res);continue}
      res.write('event: '+kind+'\ndata: '+String(version)+'\n\n')
    }
  }
  s.onChange=publish;
  const server=createServer(async(req,res)=>{
    try{
      const local=host+':'+server.address().port;
      const verb=req.method;
      for(const [k,v] of Object.entries({
        'Content-Security-Policy':pagePolicy("'none'"),
        'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cache-Control':'no-store',
        'Cross-Origin-Resource-Policy':'same-origin','X-Frame-Options':'DENY'
      }))res.setHeader(k,v);
      check(req.headers.host===local,'请通过 127.0.0.1 本地地址访问',403);
      const u=new URL(req.url,'http://'+local),path=u.pathname;
      check(u.host===local,'无效来源',403);
      check(['GET','POST','PUT'].includes(verb)||(verb==='HEAD'&&!path.startsWith('/api/')),'请求方法无效',405);
      if(!path.startsWith('/api/')){
        check((verb==='GET'||verb==='HEAD')&&req.url.split('?')[0]===path,'找不到页面',404);
        if(path==='/favicon.ico'){res.writeHead(204);return res.end()}
        const pane=path==='/workspace-pane.html';
        const name=path==='/'?'latest.html':path.slice(1),ext=name.split('.').at(-1);
        check(/^[a-zA-Z0-9_.-]+$/.test(name)&&Object.hasOwn(mime,ext),'找不到页面',404);
        const file=dailyFile(name);
        check(file&&lstatSync(file,{throwIfNoEntry:false})?.isFile(),'找不到页面',404);
        const content=readFileSync(file);
        if(pane){
          res.setHeader('Content-Security-Policy',pagePolicy("'self'"));
          res.setHeader('X-Frame-Options','SAMEORIGIN');
        }else if(ext==='html'){
          res.setHeader('Content-Security-Policy',previewPolicy(name,content.toString('utf8')));
          if(name!=='latest.html')res.setHeader('X-Frame-Options','SAMEORIGIN');
        }
        res.writeHead(200,{'Content-Type':mime[ext],'Content-Length':content.length});res.end(verb==='HEAD'?undefined:content);return
      }
      const token=/^Bearer ([a-zA-Z0-9_-]{43})$/.exec(req.headers.authorization||'')?.[1];
      const device=token?s.get('SELECT id,scope FROM device WHERE hash=?',hash(token)):null;
      if(req.headers.authorization)check(device,'设备未配对或已撤销',401);
      if(!device||req.headers.origin?.startsWith('http')){
        check(!req.headers.origin||req.headers.origin==='http://'+local,'拒绝跨站访问',403);
        check(!req.headers['sec-fetch-site']||['same-origin','none'].includes(req.headers['sec-fetch-site']),'拒绝跨站读取',403)
      }
      // Cookies for different loopback ports share the same host.
      const sessionId=req.headers.cookie?.split(';').map(v=>v.trim().match(/^desk_(\d+)=([a-zA-Z0-9_-]{43})$/))
        .find(parts=>parts?.[1]===String(server.address().port))?.[2];
      let sess=sessions.get(sessionId);
      if(sess&&sess.until<Date.now()){sessions.delete(sessionId);sess=undefined}
      if(path==='/api/session'&&verb==='GET'&&!device){
        check(req.headers['x-desk-client']==='web','仅限本机工作台',403);
        if(!sess){
          const id=secret();sess={csrf:secret(),until:Date.now()+86400000};sessions.set(id,sess);
          res.setHeader('Set-Cookie','desk_'+server.address().port+'='+id+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=86400')
        }
        send(res,200,{csrf:sess.csrf,demo:false,workspace:s.workspace,daily:true});return
      }
      check(device||sess,'请刷新工作台或重新连接设备',401);
      if(!device&&verb!=='GET')check(req.headers['x-desk-token']===sess.csrf,'会话已变化，请刷新',403);
      const data=verb==='GET'?{}:await body(req);
      if(device)check(s.get('SELECT 1 FROM device WHERE id=?',device.id),'设备已撤销',401);
      if(verb==='GET'&&path==='/api/state'){
        const state=s.state(u.searchParams.get('day')||s.today());
        if(!device)return send(res,200,state);
        const visible=restrictedState(state);
        if(device.scope==='agent'){
          visible.bodies=[];
          visible.items=visible.items.map(x=>({...x,details:Object.fromEntries(Object.entries(x.details).filter(([k])=>['phase','estimate','nextId','nextText','progressId','checkOn','position','pages'].includes(k)))}));
        }
        return send(res,200,{...visible,deviceScope:device.scope})
      }
      if(verb==='POST'&&path==='/api/command'){
        if(device){check(device.scope==='obsidian','AI 设备只能读取和提出修改',403);validateBridge(s,data)}
        check(!data.proposal,'提议只能从确认界面批准',403);
        const reply=s.execute({actions:data.actions,base:data.base,requestId:data.requestId},device?'obsidian':'manual');
        return send(res,200,device?{version:reply.version,result:reply.result,replay:reply.replay}:reply)
      }
      if(verb==='POST'&&path==='/api/ask'){
        check(!busy.has('model'),'助手还在处理上一条请求，请稍后再试',429);
        const provider=data.provider??'ollama';
        check(provider==='ollama','仅支持本机 Ollama',403);
        busy.add('model');
        try{
          const adapter=ai||await import('./assistant.mjs');
          const result=await adapter.ask(s,{message:str(data.message,6000,true),contextId:data.contextId,history:data.history,
            refs:data.refs,selection:str(data.selection,8000),provider,model:data.model},{readBodies:device?.scope!=='agent'});
          if(device)check(s.get('SELECT 1 FROM device WHERE id=?',device.id),'设备已撤销',401);
          return send(res,200,result)
        }finally{busy.delete('model')}
      }
      check(!device,'此操作只能在本机网页中完成',403);
      if(path==='/api/google-calendar/status'&&verb==='GET')return send(res,200,await calendar.status(sess));
      if(path==='/api/google-calendar/connect'&&verb==='POST')return send(res,200,await calendar.connect(data,sess));
      if(path==='/api/google-calendar/cancel'&&verb==='POST')return send(res,200,await calendar.cancel(sess));
      if(path==='/api/google-calendar/disconnect'&&verb==='POST')return send(res,200,await calendar.disconnect(sess));
      if(path==='/api/google-calendar'&&verb==='GET'){
        check(req.headers['x-desk-token']===sess.csrf,'请刷新后读取个人日历',403);
        const param=k=>u.searchParams.get(k);
        const titles=u.searchParams.getAll('titles');
        return send(res,200,await calendar.get({start:param('start'),end:param('end'),titles:titles.length===1&&['1','true'].includes(titles[0])},sess));
      }
      if(folio?.prefix&&(path===folio.prefix||path.startsWith(folio.prefix+'/')))
        return send(res,200,await folio.route(path,verb,u.searchParams,data,sessionId));
      if(path==='/api/folio/status'&&verb==='GET')return send(res,200,{available:false,mode:'builtin'});
      if(verb==='GET'&&path==='/api/changes')return send(res,200,changes(s,Object.fromEntries(u.searchParams)));
      if(verb==='GET'&&path==='/api/insight')return send(res,200,inspectWork(s,u.searchParams.get('id')));
      if(verb==='POST'&&path==='/api/preview')return send(res,200,trial(s,data));
      if(path==='/api/events'&&verb==='GET'){
        res.writeHead(200,{'Content-Type':'text/event-stream',Connection:'keep-alive'});
        res.write('retry: 2500\nevent: change\ndata: '+s.epoch()+'\n\n');
        subscribers.set(res,sessionId);res.on('close',()=>subscribers.delete(res));return
      }
      if(verb==='GET'&&path==='/api/capabilities'){
        const adapter=ai||await import('./assistant.mjs');
        return send(res,200,await adapter.capabilities(s))
      }
      if(verb==='POST'&&path==='/api/ollama'){
        const adapter=ai||await import('./assistant.mjs');
        return send(res,200,await adapter.configure(s,data))
      }
      if(path==='/api/confirm'&&verb==='POST')return send(res,200,s.execute({proposal:str(data.id,100,true),base:data.base,requestId:data.requestId}));
      if(path==='/api/cancel'&&verb==='POST'){s.cancelProposal(data.id);return send(res,200,{ok:true})}
      if(path==='/api/report'&&verb==='GET')return send(res,200,s.report(u.searchParams.get('unit'),u.searchParams.get('day')));
      if(path==='/api/devices'&&verb==='GET')return send(res,200,{devices:s.all('SELECT id,name,created,scope FROM device ORDER BY created DESC')});
      if(path==='/api/pair'&&verb==='POST'){
        const token=secret(),id=uid();
        const scope=data.scope??'obsidian';
        check(['agent','obsidian'].includes(scope),'未知授权类型');
        s.run('INSERT INTO device(id,name,hash,created,scope) VALUES(?,?,?,?,?)',id,str(data.name,80,true),hash(token),s.now(),scope);
        return send(res,200,{id,token,scope})
      }
      if(path==='/api/revoke'&&verb==='POST'){s.run('DELETE FROM device WHERE id=?',str(data.id,90,true));return send(res,200,{ok:true})}
      if(path==='/api/export'&&verb==='GET'){
        const items=s.state();delete items.pending;delete items.history;
        // Explicit owner export is an archive; unlike previews it must be lossless.
        items.progress=s.all('SELECT * FROM progress ORDER BY confirmed DESC,rowid DESC');
        items.reviews=s.all('SELECT * FROM review ORDER BY confirmed DESC,rowid DESC').map(row=>({...row,snapshot:JSON.parse(row.snapshot)}));
        const out={format:'desk-data-v1',created:s.now(),...items,
          extension:folio?.exportData?.()??{version:3,folio:s.all('SELECT * FROM folio'),links:s.all('SELECT * FROM folio_link'),
            settings:s.all('SELECT * FROM folio_settings'),runs:s.all('SELECT * FROM folio_runs'),log:s.all('SELECT * FROM folio_log ORDER BY seq')},
          journal:s.all('SELECT * FROM journal ORDER BY seq'),
          texts:items.bodies.map(b=>b.status==='ok'?s.bodies.read(b.target):{target:b.target,status:b.status})};
        res.setHeader('Content-Disposition','attachment; filename="desk-'+s.today()+'.json"');return send(res,200,out)
      }
      if(path==='/api/backup'&&verb==='POST'){
        const {takeBackup}=await import('./backup.mjs');return send(res,200,takeBackup(s))
      }
      if(path==='/api/tasks-out'&&verb==='POST')return send(res,200,makePacket(s));
      if(path==='/api/tasks-in'&&verb==='POST')return send(res,200,previewPacket(s,data));
      if(path==='/api/offline-editor'&&verb==='GET'){
        res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="offline-editor.html"'});
        return res.end(readFileSync(new URL('../integrations/offline-editor.html',import.meta.url)))
      }
      if(path==='/api/scan'&&verb==='POST'){s.bodies.scan();return send(res,200,{version:s.epoch()})}
      if(path==='/api/paths'&&verb==='GET')return send(res,200,{vault:s.bodies.root,path:s.root});
      const note=path.match(/^\/api\/bodies\/([a-f0-9-]{36})$/);
      if(note){
        const id=note[1];
        if(verb==='GET'){
          if(u.searchParams.has('version'))return send(res,200,{text:s.bodies.version(id,u.searchParams.get('version'))});
          s.bodies.scan();return send(res,200,{...s.bodies.read(id),versions:s.bodies.versions(id)})
        }
        if(verb==='PUT')return send(res,200,s.bodies.save(id,data.text,data.hash))
      }
      throw new Problem('找不到入口',404)
    }catch(err){
      const safe=err instanceof Problem||Number.isInteger(err.code)&&err.code>=400&&err.code<500;
      if(!safe)console.error('Request failed',err.name,typeof err.code==='string'?err.code:'',err.stack?.split('\n').slice(1,3).join('\n'));
      if(!res.headersSent)send(res,safe?err.code:500,{error:safe?err.message:'处理未完成。请检查本机服务和文件权限。',...(safe?err.data:{})});else res.end()
    }
  });
  let timer;
  return {store:s,server,folio,
    listen(){return new Promise((yes,no)=>{
      server.once('error',no);server.listen(port,host,()=>{
        server.off('error',no);
        try{ensureManagedView(s.bodies.root,server.address().port)}catch(e){return no(e)}
        timer=setInterval(()=>{
          try{folio?.tick?.()}catch(e){console.warn('周期检查未完成',e.code||e.name)}
          try{s.bodies.scan()}catch(e){console.warn('正文检查暂不可用',e.code||e.name)}
          for(const [id,v] of sessions)if(v.until<Date.now())sessions.delete(id)
        },4500);timer.unref();yes('http://'+host+':'+server.address().port)
      })
    })},
    async close(){clearInterval(timer);calendar.close();for(const [res] of subscribers)res.end();await new Promise(done=>server.close(done));s.close()}
  };
}
