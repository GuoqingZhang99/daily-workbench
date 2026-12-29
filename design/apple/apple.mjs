// Separate presentation, one workbench service. Never open an SQLite file here.
import {createServer, request} from 'node:http';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';

const host='127.0.0.1',here=dirname(fileURLToPath(import.meta.url));
const live='http://127.0.0.1:43130';
export async function companionReady(port=43218){
  // Probe a static asset, without forwarding a session or following redirects.
  try{
    const reply=await fetch('http://'+host+':'+port+'/chrome.js',{
      method:'HEAD',redirect:'error',signal:AbortSignal.timeout(1200)
    });
    return reply.ok&&reply.headers.get('X-Desk-Renderer')==='apple';
  }catch{return false}
}
const visuals=new Set(['stage','grid','chrome','inspector'].flatMap(id=>['/'+id+'.css','/'+id+'.js']));
const adapted=new Set(['/','/latest.html','/workspace-pane.html']);
// Load an optional presentation module for each HTML document. Both services
// deliver the same business JavaScript and keep the original script policy.
export function themedAsset(path,original,shared=true){
  if(!adapted.has(path))return Buffer.from(original);
  const pane=path==='/workspace-pane.html';
  const links=(pane?['stage','inspector','grid']:['chrome'])
    .map(name=>'<link rel="stylesheet" href="/'+name+'.css">').join('');
  const script='<script type="module" src="/'+(pane?'stage':'chrome')+'.js"></script>';
  if(original.split('</head>').length!==2||!original.includes('<html '))throw Error('Missing workbench document head');
  const html=shared?original.replace('<html ','<html data-ap-shared '):original;
  return Buffer.from(html.replace('</head>',links+script+'</head>'));
}
function fail(res,code,error){
  if(res.destroyed)return;
  if(res.headersSent){res.destroy();return}
  res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',
    'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'"});
  res.end(JSON.stringify({error}));
}
function forward(req,res,source,port,shared){
  const local=host+':'+port,origin='http://'+local,verb=req.method,site=req.headers['sec-fetch-site'];
  if(req.headers.host!==local||!['GET','HEAD','PUT','POST'].includes(verb))return fail(res,403,'仅限本机访问');
  if(req.headers.authorization||req.headers.origin&&req.headers.origin!==origin)return fail(res,403,'仅限当前网页');
  const u=new URL(req.url,origin),p=u.pathname;
  if(u.origin!==origin||p!==req.url.split('?')[0]||!/^\/[a-z0-9._/-]*$/i.test(p)||p.includes('..'))return fail(res,400,'地址无效');
  const api=p.startsWith('/api/');
  if(!api&&(!['GET','HEAD'].includes(verb)||!/^\/[a-z0-9_.-]*$/i.test(p)))return fail(res,404,'页面不存在');
  if(api&&(site&&!['same-origin','none'].includes(site)||verb!=='GET'&&req.headers.origin!==origin))
    return fail(res,403,'拒绝跨站请求');
  if(visuals.has(p)){
    const data=readFileSync(join(here,'ui',p.slice(1)));
    res.writeHead(200,{'Content-Type':(p.endsWith('.js')?'text/javascript':'text/css')+'; charset=utf-8',
      'Cache-Control':'no-store','Cross-Origin-Resource-Policy':'same-origin','X-Content-Type-Options':'nosniff',
      'X-Desk-Renderer':'apple'});
    return res.end(verb==='HEAD'?undefined:data);
  }
  // Never forward a different port's session or any client-supplied destination.
  // The upstream still creates its own web session and checks the original CSRF token.
  const headers={};
  const key='apple_week_'+port+'=',backendKey='desk_'+source.port+'=';
  if(api){
    for(const name of ['accept','content-type','content-length','x-desk-client','x-desk-token','last-event-id','sec-fetch-site'])
      if(req.headers[name]!==undefined)headers[name]=req.headers[name];
    if(req.headers.origin===origin)headers.origin=source.origin;
    const sid=req.headers.cookie?.split(';').map(x=>x.trim()).find(x=>x.startsWith(key))?.slice(key.length);
    if(sid&&/^[\w-]+$/.test(sid))headers.cookie=backendKey+sid;
  }
  const upstream=request({hostname:host,port:Number(source.port),path:p+u.search,method:verb,headers},reply=>{
    const out={'cache-control':'no-store'};
    for(const name of ['content-type','content-disposition','content-security-policy','x-frame-options',
      'x-content-type-options','referrer-policy','cross-origin-resource-policy','x-workbench-version'])
      if(reply.headers[name])out[name]=reply.headers[name];
    const cookie=reply.headers['set-cookie']?.find(v=>v.startsWith(backendKey));
    if(cookie&&p==='/api/session')out['set-cookie']=key+cookie.slice(backendKey.length);
    reply.on('error',()=>fail(res,502,'工作台连接中断'));
    if(verb==='GET'&&reply.statusCode===200&&adapted.has(p)&&reply.headers['content-type']?.startsWith('text/html')){
      const chunks=[];
      reply.on('data',chunk=>chunks.push(chunk));
      reply.on('end',()=>{
        try{
          const data=themedAsset(p,Buffer.concat(chunks).toString('utf8'),shared);
          res.writeHead(200,out);res.end(data);
        }catch{fail(res,503,'工作台界面版本已变化，需检查 Apple 版适配。')}
      });
    }else{
      res.writeHead(reply.statusCode,out);
      if(p==='/api/events')res.flushHeaders();
      reply.pipe(res);
    }
  });
  upstream.on('error',()=>fail(res,503,'请先启动本机的 43130 工作台。'));
  req.on('aborted',()=>upstream.destroy());
  res.on('close',()=>upstream.destroy());
  req.pipe(upstream);
}

export async function startApple({port=43218,upstream=live,shared=true}={}){
  const source=new URL(upstream);
  if(![0,43218].includes(port)||source.origin!==upstream||source.protocol!=='http:'||source.hostname!==host||
     !source.port||port&&upstream!==live||!port&&[43127,43128,43129,43130,43131,43218].includes(Number(source.port)))
    throw Error('Use the local workbench or an isolated test port.');
  const server=createServer((req,res)=>{
    try {forward(req,res,source,server.address().port,shared)}
    catch {fail(res,400,'无法处理请求。')}
  });
  await new Promise((resolve,reject)=>{
    server.once('error',reject);
    server.listen(port,host,()=>{server.off('error',reject);resolve()});
  });
  return {origin:'http://'+host+':'+server.address().port,close:()=>new Promise(done=>{
    server.close(done);server.closeAllConnections();
  })};
}
// One optional renderer for the default service. A launcher must only close
// a listener it owns. In particular a port conflict never stops the desk.
export async function startCompanion(){
  try{
    const app=await startApple();
    console.log('Apple 版 · 周排期 '+app.origin+'/#calendar/planner');
    return app;
  }catch(error){
    if(await companionReady())console.log('Apple 版已在本机运行。');
    else console.warn('Apple 版未启动，请检查本机 43218 端口。正式版仍可使用。',error.code);
  }
}
if(import.meta.main){
  const app=await startCompanion();
  if(app)for(const sig of ['SIGINT','SIGTERM'])process.once(sig,async()=>{await app.close();process.exit(0)});
  else if(!await companionReady())process.exitCode=1;
}
