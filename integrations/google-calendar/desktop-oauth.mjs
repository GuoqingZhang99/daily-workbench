/**
 * Desktop OAuth for an explicitly configured Google Cloud desktop client.
 * Server-side only. Never opens a browser, creates a Cloud client, reads browser
 * state or persists tokens/events. The caller owns the authenticated UI route.
 */
import {createServer} from 'node:http';
import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {readGoogleCalendar} from './index.mjs';

const SCOPE='https://www.googleapis.com/auth/calendar.events.owned.readonly';
const HOST='127.0.0.1',TTL=5*60*1000;
const ERRORS={
  CALENDAR_CONFIG:'需要已配置的 Google 桌面应用客户端 ID。',
  CALENDAR_AUTH:'Google 日历授权不可用，请重新连接。',
  CALENDAR_DENIED:'未授予 Google 日历只读权限。',
  CALENDAR_CANCELLED:'本次连接已取消。',
  CALENDAR_EXPIRED:'本次连接已超时，请重新发起。',
  CALENDAR_BIND:'无法在本机打开 Google 授权回调。',
  CALENDAR_UPSTREAM:'无法向 Google 确认本次授权。'
};
const error=code=>Object.assign(new Error(ERRORS[code]),{code});
const validToken=value=>typeof value==='string'&&value.length>0&&value.length<=16384&&!/[\s\u0000-\u001f]/.test(value);
const random=()=>randomBytes(32).toString('base64url');
const digest=value=>createHash('sha256').update(value,'ascii').digest('base64url');
const same=(a,b)=>typeof a==='string'&&/^[\w-]{43}$/.test(a)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const scrub="history.replaceState(null,'','/done')";
const scriptHash=createHash('sha256').update(scrub).digest('base64');
function reply(res,status,text){
  // The body is fixed Chinese text only. Strip the one-use code from the
  // browser's current history entry before the user returns to the workbench.
  if(res.destroyed||res.writableEnded)return;
  res.writeHead(status,{
    'Content-Type':'text/html; charset=utf-8',
    'Cache-Control':'no-store',
    'Content-Security-Policy':`default-src 'none'; script-src 'sha256-${scriptHash}'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'`,
    'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Connection':'close'
  });
  res.end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>日常工作台</title><script>${scrub}</script><main><h2>日常工作台</h2><p>${text}</p><p>可以关闭此页，返回工作台。</p></main></html>`);
}

export function createDesktopOAuth({env=process.env,fetchImpl=globalThis.fetch,now=Date.now}={}){
  const clientId=String(env.GOOGLE_CALENDAR_CLIENT_ID||'').trim();
  const clientSecret=String(env.GOOGLE_CALENDAR_CLIENT_SECRET||'').trim();
  const ready=()=>/^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId)&&clientId.length<=512;
  let active=null,pending=null,problem='';
  function connected(){
    if(!active)return false;
    if(active.expiresAt>now()||active.refresh&&active.refreshUntil>now())return true;
    active.controller.abort();active=null;problem='CALENDAR_EXPIRED';
    return false;
  }
  function status(){
    return {ready:ready(),connected:connected(),pending:!!pending,expiresAt:pending?.expiresAt||0,error:problem};
  }
  function stop(job,reason=''){
    if(!job||job!==pending)return;
    clearTimeout(job.timer);pending=null;
    if(reason)problem=reason;
    job.controller.abort();
    job.server.close();
    job.server.closeIdleConnections();
  }
  function cancel(){stop(pending);problem='';}
  function disconnect(){
    cancel();active?.controller.abort();active=null;
  }
  async function exchange(grant,signal){
    const body=new URLSearchParams({client_id:clientId,...grant});
    if(clientSecret)body.set('client_secret',clientSecret);
    let response,data;
    try{
      response=await fetchImpl('https://oauth2.googleapis.com/token',{
        method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body,
        redirect:'error',cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(12000)])
      });
      if(response.ok)data=await response.json();
    }catch{throw error('CALENDAR_UPSTREAM');}
    if(!response.ok)throw error([400,401,403].includes(response.status)?'CALENDAR_AUTH':'CALENDAR_UPSTREAM');
    if(!validToken(data?.access_token)||!Number.isFinite(data.expires_in)||data.expires_in<=0||
       String(data.token_type).toLowerCase()!=='bearer')throw error('CALENDAR_AUTH');
    if(data.scope!==undefined&&String(data.scope).trim()!==SCOPE)throw error('CALENDAR_DENIED');
    return {
      token:data.access_token,expiresAt:now()+data.expires_in*1000,
      refresh:validToken(data.refresh_token)?data.refresh_token:'',
      refreshUntil:Number.isFinite(data.refresh_token_expires_in)?now()+data.refresh_token_expires_in*1000:Infinity
    };
  }

  async function callback(job,req,res){
    if(req.method!=='GET'||req.socket.remoteAddress!==HOST||req.headers.host!==job.host||
       !req.url.startsWith('/?')||req.url.length>8192){
      return reply(res,400,'无效的本机回调。');
    }
    if(job!==pending||job.consumed)return reply(res,409,'本次连接已结束。');
    if(now()>=job.expiresAt){
      stop(job,'CALENDAR_EXPIRED');
      return reply(res,410,ERRORS.CALENDAR_EXPIRED);
    }
    const params=new URL(req.url,job.redirect).searchParams;
    if(params.getAll('state').length!==1||!same(params.get('state'),job.state)){
      return reply(res,400,'连接请求不匹配。');
    }
    if(params.has('iss')&&(params.getAll('iss').length!==1||params.get('iss')!=='https://accounts.google.com')){
      return reply(res,400,'授权来源不匹配。');
    }
    if(params.has('error')){
      stop(job,'CALENDAR_DENIED');
      return reply(res,403,ERRORS.CALENDAR_DENIED);
    }
    const code=params.get('code');
    if(params.getAll('code').length!==1||!validToken(code))return reply(res,400,'缺少有效的授权码。');
    job.consumed=true;
    try{
      const record=await exchange({grant_type:'authorization_code',code,code_verifier:job.verifier,redirect_uri:job.redirect},job.controller.signal);
      if(pending!==job)return reply(res,409,'本次连接已取消。');
      if(now()>=job.expiresAt)throw error('CALENDAR_EXPIRED');
      const prior=active;
      active={...record,controller:new AbortController(),refreshing:null};
      prior?.controller.abort();
      problem='';stop(job);
      reply(res,200,'Google 日历已授予只读权限。');
    }catch(err){
      const reason=Object.hasOwn(ERRORS,err?.code)?err.code:'CALENDAR_UPSTREAM';
      stop(job,reason);reply(res,400,ERRORS[reason]);
    }
  }
  async function begin(){
    if(!ready())throw error('CALENDAR_CONFIG');
    cancel();
    const job={state:random(),verifier:random(),expiresAt:now()+TTL,controller:new AbortController(),consumed:false};
    pending=job;
    job.server=createServer({headersTimeout:6000,requestTimeout:12000,keepAliveTimeout:1000},(req,res)=>{
      callback(job,req,res).catch(()=>{
        stop(job,'CALENDAR_AUTH');reply(res,400,ERRORS.CALENDAR_AUTH);
      });
    });
    job.server.maxConnections=8;
    try{
      await new Promise((resolve,reject)=>{
        // A second click can close the loopback listener before its listening
        // event. Settle the superseded HTTP request in that case as well.
        job.controller.signal.addEventListener('abort',()=>reject(error('CALENDAR_CANCELLED')),{once:true});
        job.server.once('error',reject);
        job.server.listen({host:HOST,port:0,exclusive:true},resolve);
      });
      if(job!==pending)throw error('CALENDAR_CANCELLED');
      job.host=HOST+':'+job.server.address().port;
      job.redirect='http://'+job.host;
      job.server.unref();
      job.timer=setTimeout(()=>stop(job,'CALENDAR_EXPIRED'),TTL);
      job.timer.unref();
      const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');
      url.search=new URLSearchParams({client_id:clientId,redirect_uri:job.redirect,response_type:'code',
        scope:SCOPE,state:job.state,code_challenge:digest(job.verifier),code_challenge_method:'S256',
        access_type:'offline',prompt:'select_account'});
      return {url:url.href,expiresAt:job.expiresAt};
    }catch{
      if(job!==pending){job.server.close();throw error('CALENDAR_CANCELLED');}
      stop(job,'CALENDAR_BIND');
      throw error('CALENDAR_BIND');
    }
  }

  async function renew(session){
    if(session.refreshing)return session.refreshing;
    if(!session.refresh||session.refreshUntil<=now())throw error('CALENDAR_AUTH');
    const run=async()=>{
      const data=await exchange({grant_type:'refresh_token',refresh_token:session.refresh},session.controller.signal);
      if(session!==active)throw error('CALENDAR_AUTH');
      session.token=data.token;session.expiresAt=data.expiresAt;
      if(data.refresh){session.refresh=data.refresh;session.refreshUntil=data.refreshUntil;}
    };
    session.refreshing=run();
    try{await session.refreshing;}finally{session.refreshing=null;}
  }

  async function read({start,end,timeZone,hideTitles=true}={}){
    if(!connected())throw error('CALENDAR_AUTH');
    const session=active;
    const fetchForSession=(url,init)=>fetchImpl(url,{...init,signal:AbortSignal.any([session.controller.signal,init.signal])});
    const load=()=>readGoogleCalendar({start,end,timeZone,hideTitles,calendarId:'primary',accessToken:session.token,env:{},fetchImpl:fetchForSession});
    try{
      const due=session.expiresAt<=now()+30000&&session.refresh&&session.refreshUntil>now();
      if(due)await renew(session);
      const token=session.token;
      let result;
      try{result=await load();}
      catch(err){
        if(err.code!=='CALENDAR_AUTH'||due||session!==active)throw err;
        if(token===session.token)await renew(session);
        result=await load();
      }
      if(session!==active)throw error('CALENDAR_AUTH');
      problem='';
      return result;
    }catch(err){
      if(active===session&&['CALENDAR_AUTH','CALENDAR_DENIED'].includes(err.code)){
        active.controller.abort();active=null;problem=err.code;
      }
      throw err;
    }
  }
  return Object.freeze({ready,connected,status,begin,cancel,read,disconnect,close:disconnect});
}
