import {createServer} from 'node:http';
import {listenForBrowser} from './http-listen.mjs';
import {randomBytes} from 'node:crypto';
import {readFileSync,lstatSync} from 'node:fs';
import {check,Problem,hash,str,uid,listOf} from './domain.mjs';
import {restrictedState} from './read.mjs';
import {deskState} from './desk-state.mjs';
import {homeStore,readHomeDetails} from './home-details.mjs';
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
async function body(req,limit=maxPayload) {
  check(/^application\/json\b/i.test(req.headers['content-type']||''),'请求应为 JSON',415);
  const parts=[];let n=0;
  for await (const part of req){n+=part.length;check(n<=limit,'请求内容过长',413);parts.push(part)}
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

export const dailyPort=43381;

function renderAsset(req,res,url,{daily,standaloneFile,allowPane,exampleAvailable}){
  const path=url.pathname;
  check(req.method==='GET'||req.method==='HEAD','找不到页面',404);
  if(daily&&path==='/favicon.ico'){res.writeHead(204);return res.end()}
  const pane=allowPane&&path==='/workspace-pane.html';
  const name=path==='/'?(daily?'latest.html':'index.html'):path.slice(1),ext=name.split('.').at(-1);
  check(/^[a-zA-Z0-9_.-]+$/.test(name)&&Object.hasOwn(mime,ext),'找不到页面',404);
  const mapped=daily||pane||name==='workspace-remarks.js'||name==='workspace-switch.js';
  const file=mapped?dailyFile(name):standaloneFile(name);
  check(file&&lstatSync(file,{throwIfNoEntry:false})?.isFile(),'找不到页面',404);
  let content=readFileSync(file);
  if(pane){
    res.setHeader('Content-Security-Policy',pagePolicy("'self'"));
    res.setHeader('X-Frame-Options','SAMEORIGIN');
  }else if(daily&&ext==='html'){
    if(name==='latest.html'){
      const example=url.searchParams.getAll('example');
      check(example.length===0||example.length===1&&example[0]==='1','无效的示例入口');
      check(!example.length||exampleAvailable,'示例库暂时不可用，请移除 ?example=1 进入个人库。',404);
      const attrs=' data-live-desk'+(exampleAvailable?' data-example-available':'')+(example.length?' data-example-desk':'');
      content=Buffer.from(content.toString('utf8').replace(/(<html\b[^>]*\sdata-workspace-pane)(?=[\s>])/i,'$1'+attrs));
    }else res.setHeader('X-Frame-Options','SAMEORIGIN');
    res.setHeader('Content-Security-Policy',previewPolicy(name,content.toString('utf8'),true));
  }
  res.writeHead(200,{'Content-Type':mime[ext],'Content-Length':content.length});
  res.end(req.method==='HEAD'?undefined:content);
}

// No provider object or paired device is bound to the example workspace.
// Use a positive list so a new sensitive route cannot silently become available.
const exampleReads=new Set(['/api/session','/api/state','/api/changes','/api/insight','/api/report','/api/events',
  '/api/google-calendar','/api/google-calendar/status','/api/capabilities','/api/devices',
  '/api/folio','/api/folio/status','/api/folio/schema','/api/folio/record','/api/folio/expression']);
const exampleWrites=new Set(['/api/command','/api/preview','/api/confirm','/api/cancel',
  '/api/folio/preview','/api/folio/confirm','/api/folio/cancel']);
function allowExample(path,verb){
  if(path==='/api/home-details')return verb==='GET'||verb==='PUT';
  if(path==='/api/bodies/search')return verb==='POST';
  if(/^\/api\/bodies\/[a-f0-9-]{36}$/.test(path))return verb==='GET'||verb==='PUT';
  return verb==='GET'&&exampleReads.has(path)||verb==='POST'&&exampleWrites.has(path);
}

function workspace({store:s,daily,release,example=false,folio,folioPrefix=folio?.prefix,includeFolioLog=false,
                    calendar,ai,connections=false,modelRequest}){
  s.db.exec('CREATE TABLE IF NOT EXISTS device(id TEXT PRIMARY KEY,name TEXT NOT NULL,hash TEXT UNIQUE NOT NULL,created TEXT NOT NULL) STRICT');
  if(!s.all('PRAGMA table_info(device)').some(c=>c.name==='scope')){
    s.db.exec("ALTER TABLE device ADD COLUMN scope TEXT NOT NULL DEFAULT 'obsidian' CHECK(scope IN ('obsidian','agent'))");
  }
  const sessions=new Map(),subscribers=new Map(),busy=new Set();
  let proposals=0;
  function publish(version,kind='change'){
    if(kind==='proposals')proposals++;
    for(const [res,id] of subscribers){
      if(!sessions.has(id)){res.end();subscribers.delete(res);continue}
      res.write('event: '+kind+'\ndata: '+String(version)+'\n\n')
    }
  }
  s.onChange=publish;
  const expose=state=>example?{...state,demo:false,example:true}:state;
  async function route(req,res,u,path,local,port){
    const verb=req.method;
    if(example)check(!req.headers.authorization,'示例库不接受配对设备',401);
    const token=/^Bearer ([a-zA-Z0-9_-]{43})$/.exec(req.headers.authorization||'')?.[1];
    const device=token?s.get('SELECT id,scope FROM device WHERE hash=?',hash(token)):null;
    if(req.headers.authorization)check(device,'设备未配对或已撤销',401);
    if(!device||req.headers.origin?.startsWith('http')){
      check(!req.headers.origin||req.headers.origin==='http://'+local,'拒绝跨站访问',403);
      check(!req.headers['sec-fetch-site']||['same-origin','none'].includes(req.headers['sec-fetch-site']),'拒绝跨站读取',403)
    }
    // Browser cookies are shared by loopback ports. Keep both the port and
    // workspace in the key, and bind the example cookie to its own API.
    const key=(example?'desk_example_':'desk_')+port+'=';
    const sessionId=req.headers.cookie?.split(';').map(x=>x.trim()).find(x=>x.startsWith(key))?.slice(key.length);
    let sess=sessions.get(sessionId);
    if(sess&&sess.until<Date.now()){sessions.delete(sessionId);sess=undefined}
    if(path==='/api/session'&&verb==='GET'&&!device){
      check(req.headers['x-desk-client']==='web','仅限本机工作台',403);
      if(!sess){
        const id=secret();sess={csrf:secret(),until:Date.now()+86400000};sessions.set(id,sess);
        res.setHeader('Set-Cookie',key+id+'; HttpOnly; SameSite=Strict; Path='+(example?'/example/api/':'/')+'; Max-Age=86400')
      }
      return send(res,200,expose({csrf:sess.csrf,demo:s.demo,workspace:s.workspace,...(daily?{daily:true}:{}),
        ...(daily&&!example&&!s.demo&&!s.showcase?{workbench:'daily-workbench'}:{})}));
    }
    check(device||sess,'请刷新工作台或重新连接设备',401);
    if(!device&&verb!=='GET')check(req.headers['x-desk-token']===sess.csrf,'会话已变化，请刷新',403);
    if(example)check(allowExample(path,verb),'此功能只在个人库中提供',403);
    if(path==='/api/home-details'){
      check(daily&&!device&&!s.demo&&!s.showcase,'仅限本机工作台',403);
      check(req.headers['x-desk-token']===sess.csrf,'请刷新后读取个人工作台',403);
      check(verb==='GET'||verb==='PUT','请求方法无效',405);
      // This request contains all visible checklists and follow-up history.
      // Keep the ordinary command limit for every other route.
      const input=verb==='PUT'?await body(req,16*1024*1024):undefined;
      return send(res,200,{...homeStore(s,verb,input),example});
    }
    const data=verb==='GET'?{}:await body(req);
    if(device)check(s.get('SELECT 1 FROM device WHERE id=?',device.id),'设备已撤销',401);
    if(verb==='GET'&&path==='/api/state'){
      const at=u.searchParams.get('day')||s.today();
      const desk=u.searchParams.getAll('desk');
      if(daily&&!s.demo&&!s.showcase&&!device&&desk.length===1&&desk[0]==='1'){
        check(req.headers['x-desk-token']===sess.csrf,'请刷新后读取个人工作台',403);
        if(release)res.setHeader('X-Workbench-Version',release);
        return send(res,200,expose(deskState(s,at)));
      }
      const state=s.state(at);
      if(!device)return send(res,200,expose(state));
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
    if(verb==='POST'&&(path==='/api/ask'||path==='/api/planning-advice')){
      const scheduling=path==='/api/planning-advice';
      if(scheduling)check(!device&&!example&&!s.demo&&!s.showcase,'排期建议仅供本机工作台使用。',403);
      check(!busy.has('model'),'助手还在处理上一条请求，请稍后再试',429);
      const {provider,allowExternal}=scheduling?{}:modelRequest(data,device);
      busy.add('model');
      try{
        const adapter=ai||await import('./assistant.mjs');
        if(scheduling){
          check(typeof adapter.planningAdvice==='function','本机排期助手不可用。',503);
          if(res.destroyed)return;
          const controller=new AbortController();
          const cancel=()=>controller.abort();
          res.once('close',cancel);
          try{
            const result=await adapter.planningAdvice(s,data,{signal:controller.signal});
            if(!res.destroyed)send(res,200,result);
            return;
          }finally{res.off('close',cancel)}
        }
        const result=await adapter.ask(s,{message:str(data.message,6000,true),contextId:data.contextId,history:data.history,
          refs:data.refs,selection:str(data.selection,8000),provider,model:data.model},{readBodies:device?.scope!=='agent',allowExternal});
        if(device)check(s.get('SELECT 1 FROM device WHERE id=?',device.id),'设备已撤销',401);
        return send(res,200,result);
      }finally{busy.delete('model')}
    }
    check(!device,'此操作只能在本机网页中完成',403);
    if(example){
      if(path==='/api/capabilities')return send(res,200,{example:true,enabled:false,online:false,providers:[],models:[],defaultModel:''});
      if(path==='/api/devices')return send(res,200,{devices:[]});
      if(path==='/api/google-calendar/status')return send(res,200,{enabled:false,ready:false,configuredBy:'',connected:false,pending:false,expiresAt:0,error:'',message:''});
    }
    if(connections){
      if(path==='/api/google-calendar/status'&&verb==='GET')return send(res,200,await calendar.status(sess));
      if(path==='/api/google-calendar/connect'&&verb==='POST')return send(res,200,await calendar.connect(data,sess));
      if(path==='/api/google-calendar/cancel'&&verb==='POST')return send(res,200,await calendar.cancel(sess));
      if(path==='/api/google-calendar/disconnect'&&verb==='POST')return send(res,200,await calendar.disconnect(sess));
      if(path==='/api/ollama'&&verb==='POST'){
        const adapter=ai||await import('./assistant.mjs');
        return send(res,200,await adapter.configure(s,data));
      }
    }
    if(path==='/api/google-calendar'&&verb==='GET'){
      check(req.headers['x-desk-token']===sess.csrf,'请刷新后读取个人日历',403);
      if(example)return send(res,200,{mode:'off',enabled:false,events:[]});
      const param=k=>u.searchParams.get(k);
      const titles=u.searchParams.getAll('titles');
      const range={start:param('start'),end:param('end'),titles:titles.length===1&&(titles[0]==='1'||connections&&titles[0]==='true')};
      if(param('auto')==='1')range.automatic=true;
      return send(res,200,await calendar.get(range,sess));
    }
    if(folioPrefix&&(path===folioPrefix||path.startsWith(folioPrefix+'/')))
      return send(res,200,await folio.route(path,verb,u.searchParams,data,sessionId));
    if((connections||example)&&path==='/api/folio/status'&&verb==='GET')return send(res,200,{available:false,mode:'builtin'});
    if(verb==='GET'&&path==='/api/changes')return send(res,200,changes(s,Object.fromEntries(u.searchParams)));
    if(verb==='GET'&&path==='/api/insight')return send(res,200,inspectWork(s,u.searchParams.get('id')));
    if(verb==='POST'&&path==='/api/preview')return send(res,200,trial(s,data));
    if(path==='/api/events'&&verb==='GET'){
      if(u.searchParams.get('once')==='1'){
        if(release)res.setHeader('X-Workbench-Version',release);
        return send(res,200,{version:s.epoch(),proposals});
      }
      res.writeHead(200,{'Content-Type':'text/event-stream',Connection:'keep-alive'});
      res.write('retry: 2500\nevent: change\ndata: '+s.epoch()+'\n\n');
      subscribers.set(res,sessionId);res.on('close',()=>subscribers.delete(res));return
    }
    if(verb==='GET'&&path==='/api/capabilities'){
      const adapter=ai||await import('./assistant.mjs');
      return send(res,200,await adapter.capabilities(connections?s:undefined))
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
      // Export hidden history and the items it references at one database revision.
      const out=s.snapshot(()=>{
        const items=s.state();delete items.pending;delete items.history;
        items.progress=s.all('SELECT * FROM progress ORDER BY confirmed DESC,rowid DESC');
        items.taskResults=s.all('SELECT * FROM task_result ORDER BY seq');
        items.reviews=s.all('SELECT * FROM review ORDER BY confirmed DESC,rowid DESC').map(row=>({...row,snapshot:JSON.parse(row.snapshot)}));
        return {format:'desk-data-v1',created:s.now(),...items,homeDetails:readHomeDetails(s.db),
          extension:folio?.exportData?.()??{version:3,folio:s.all('SELECT * FROM folio'),links:s.all('SELECT * FROM folio_link'),settings:s.all('SELECT * FROM folio_settings'),runs:s.all('SELECT * FROM folio_runs'),
            ...(includeFolioLog?{log:s.all('SELECT * FROM folio_log ORDER BY seq')}:{})},
          journal:s.all('SELECT * FROM journal ORDER BY seq'),
          texts:items.bodies.map(b=>b.status==='ok'?s.bodies.read(b.target):{target:b.target,status:b.status})};
      });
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
    if(path==='/api/bodies/search'&&verb==='POST'){
      check(data&&typeof data==='object'&&Object.keys(data).length===1&&typeof data.query==='string','请输入搜索文字');
      const result=await s.bodies.search(data.query,()=>res.destroyed);
      if(result)send(res,200,result);
      return;
    }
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
  }
  return {route,
    tick(){
      try{folio?.tick?.()}catch(e){console.warn('周期检查未完成',e.code||e.name)}
      try{s.bodies.scan()}catch(e){console.warn('正文检查暂不可用',e.code||e.name)}
      for(const [id,v] of sessions)if(v.until<Date.now())sessions.delete(id);
      for(const [res,id] of subscribers)if(!sessions.has(id))res.end();
    },
    disconnect(){
      calendar?.close?.();
      for(const [res] of subscribers)res.end();
    }
  };
}

// The selected API path fixes the workspace for the entire request. No
// switching changes a global variable or an already open tab's stream.
export function createDeskHttp({port=dailyPort,host='127.0.0.1',daily=true,exampleStore,standaloneFile,release,open}){
  check(host==='127.0.0.1','服务仅允许回环地址');
  check(Number.isSafeInteger(port)&&port>=0&&port<=65535,'端口无效');
  const primary=open();
  const {store,folio}=primary;
  check(!exampleStore||exampleStore.workspace!==store.workspace,'示例库须使用独立工作区',409);
  const personal=workspace({...primary,daily,release});
  const example=exampleStore&&workspace({store:exampleStore,folio:exampleStore.extension,daily,example:true,release});
  const view={daily,standaloneFile,allowPane:!store.demo,exampleAvailable:!!example};
  const server=createServer(async(req,res)=>{
    try{
      const port=server.address().port;
      const local=host+':'+port;
      const verb=req.method;
      for(const [k,v] of Object.entries({
        'Content-Security-Policy':pagePolicy("'none'"),
        'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Cache-Control':'no-store',
        'Cross-Origin-Resource-Policy':'same-origin','X-Frame-Options':'DENY'
      }))res.setHeader(k,v);
      check(req.headers.host===local,'请通过 127.0.0.1 本地地址访问',403);
      const u=new URL(req.url,'http://'+local),path=u.pathname;
      check(u.host===local,'无效来源',403);
      check(req.url.split('?')[0]===path,'找不到页面',404);
      // Bookmarks from the two-workspace release still open the same page.
      // Never redirect an API or a write from a retired workspace.
      if(release&&!example&&(path==='/'||path==='/latest.html')&&['GET','HEAD'].includes(verb)&&
         u.searchParams.getAll('example').length===1&&u.searchParams.get('example')==='1'){
        u.searchParams.delete('example');
        res.writeHead(302,{Location:path+u.search});return res.end();
      }
      const isExample=path.startsWith('/example/api/');
      const isAPI=isExample||path.startsWith('/api/');
      check(['GET','POST','PUT'].includes(verb)||(daily&&verb==='HEAD'&&!isAPI),'请求方法无效',405);
      if(!isAPI)return renderAsset(req,res,u,view);
      if(isExample){
        check(example,'示例库暂时不可用',404);
        return await example.route(req,res,u,path.slice('/example'.length),local,port);
      }
      return await personal.route(req,res,u,path,local,port);
    }catch(err){
      const safe=err instanceof Problem||Number.isInteger(err.code)&&err.code>=400&&err.code<500;
      if(!safe)console.error('Request failed',err.name,typeof err.code==='string'?err.code:'',err.stack?.split('\n').slice(1,3).join('\n'));
      if(!res.headersSent)send(res,safe?err.code:500,{error:safe?err.message:'处理未完成。请检查本机服务和文件权限。',...(safe?err.data:{})});else res.end()
    }
  });
  let timer;
  return {store,server,folio,exampleStore,
    async listen(){
      const actual=await listenForBrowser(server,port,host);
      primary.listening?.(actual);
      timer=setInterval(()=>{personal.tick();example?.tick()},4500);
      timer.unref();
      return 'http://'+host+':'+actual;
    },
    async close(){
      clearInterval(timer);
      personal.disconnect();example?.disconnect();
      await new Promise(done=>server.close(done));
      try{store.close()}finally{exampleStore?.close()}
    }
  };
}
