import {I,option,shift} from './ui.js';
import {calendarProblem,calendarSessionChanged} from './google-calendar.js';

const defaultHost='http://127.0.0.1:11434';
const bound=new WeakMap();

function service(id,icon,name,body){
  return `<section id="${id}-connection" aria-labelledby="${id}-heading">
    <div class="row wrap">
      <h3 id="${id}-heading" tabindex="-1">${I(icon)} ${name}</h3>
      <span class="connection-state" role="status">检查中…</span>
    </div>
    <fieldset disabled>${body}</fieldset>
    <p class="connection-note" role="status" aria-live="polite"></p>
  </section>`;
}

export function connectionsPanel(s,v,calendarOptions){
  if(s.demo||s.example)return '';
  return `<div id="connections">
    ${service('google','calendar','Google 日历',`
      <p>只读主日历。连接后默认显示事件标题，可在这里改为只看忙闲。</p>
      <div data-config hidden>
        <label>桌面应用 JSON
          <input type="file" accept=".json,application/json" autocomplete="off" id="google-file">
        </label>
        <details>
          <summary>获取配置或粘贴 JSON</summary>
          <p>在 Google Cloud 项目中启用 Google Calendar API，创建「桌面应用」类型的 OAuth 客户端，下载 JSON。项目处于测试状态时，请将登录账号加入测试用户。</p>
          <label>粘贴完整 JSON
            <input id="google-client" type="password" autocomplete="off" spellcheck="false" autocapitalize="off">
          </label>
          <p>请选择文件或粘贴内容，限 16 KB。提交后清空输入。请勿将配置发给助手。</p>
        </details>
      </div>
      <p data-env hidden>已找到本机的桌面应用配置，可以直接连接。</p>
      <p data-privacy hidden>在新标签页完成授权。工作台只在本机服务内存中保留本次授权。</p>
      <p data-authorizing hidden>请在 Google 页面完成授权，5 分钟内有效。关闭授权页后可取消并重新连接。</p>
      <div data-granted hidden>
        ${calendarOptions}
        <p>断开将清除本机授权。也可以在 <a href="https://myaccount.google.com/connections" target="_blank" rel="noreferrer">Google 账号</a> 中撤销访问权限。</p>
      </div>
      <div class="row wrap">
        <button class="btn primary" type="button" data-google="connect" hidden>连接 Google 日历 ${I('arrowup',15)}</button>
        <button class="btn primary" type="button" data-google="open" hidden>打开 Google 授权页 ${I('arrowup',15)}</button>
        <button class="btn outline" type="button" data-google="cancel" hidden>取消授权</button>
        <a href="#calendar" class="btn primary" hidden>查看日历</a>
        <button class="btn outline" type="button" data-google="test" hidden>测试读取</button>
        <button class="btn outline" type="button" data-google="disconnect" hidden>断开 Google 日历</button>
        <button class="btn outline" type="button" data-google="status" hidden>重新检查</button>
      </div>`)}
    ${service('ollama','ai','本机 Ollama',`
      <p>先启动本机 Ollama，准备一个支持对话的本地模型。测试只读取可用模型，不发送工作台内容。</p>
      <p data-active-model hidden></p>
      <label>服务地址
        <input type="url" id="ollama-host" value="${defaultHost}" spellcheck="false" autocomplete="off" autocapitalize="off">
      </label>
      <label data-model hidden>模型<select id="ollama-model"></select></label>
      <div class="row wrap">
        <button class="btn outline" type="button" data-ollama="test">测试连接</button>
        <button class="btn primary" type="button" data-ollama="connect" hidden>连接 Ollama</button>
        <button class="btn outline" type="button" data-ollama="disconnect" hidden>断开 Ollama</button>
        <button class="btn outline" type="button" data-ollama="status" hidden>重新检查</button>
      </div>`)}
  </div>`;
}

function notice(section,text='',error=false){
  const note=section.querySelector('.connection-note');
  note.textContent=text;
  note.classList.toggle('connection-error',error);
}

function state(section,text,connected=false){
  const badge=section.querySelector('.connection-state');
  badge.textContent=text;
  badge.classList.toggle('connected',connected);
}

const invalidClient=()=>({data:{calendarError:'CALENDAR_CONFIG'}});
async function clientConfig(file,pasted){
  if(!file&&!pasted)return {};
  if(file?.size>16384)throw invalidClient();
  try{
    const text=file?await file.text():pasted;
    if(new TextEncoder().encode(text).length>16384)throw invalidClient();
    const client=JSON.parse(text);
    if(!client?.installed?.client_id||Object.keys(client).length!==1)throw invalidClient();
    return {client};
  }catch{throw invalidClient()}
}

function authorizationUrl(url){
  try{
    const u=new URL(url);
    if(u.origin==='https://accounts.google.com'&&!u.username&&!u.password&&
      ['/o/oauth2/v2/auth','/o/oauth2/auth'].includes(u.pathname))return u.href;
  }catch{}
  return '';
}

function bindGoogle(app,section){
  const find=selector=>section.querySelector(selector);
  const action=name=>find('[data-google="'+name+'"]');
  const file=find('#google-file'),paste=find('#google-client'),fields=find('fieldset');
  let timer,waiting=false,authUrl='',blocked=false,busy=false;
  file.onchange=()=>{if(file.files.length)paste.value=''};
  paste.oninput=()=>{if(paste.value)file.value=''};
  function paint(data){
    const {enabled,pending,connected,ready,error}=data;
    const start=enabled&&!pending&&!connected;
    if(!pending){authUrl='';blocked=false}
    state(section,!enabled?'未启用':connected?'已连接':pending?'等待授权':'未连接',connected);
    find('[data-config]').hidden=!start||ready;
    if(!start||ready)file.value=paste.value='';
    find('[data-env]').hidden=!start||!ready;
    find('[data-privacy]').hidden=action('connect').hidden=!start;
    find('[data-authorizing]').hidden=action('cancel').hidden=!pending;
    action('open').hidden=!pending||!authUrl;
    const granted=find('[data-granted]');
    if(granted.hidden===!!connected){
      granted.hidden=!connected;
      section.closest('#settings-page')?.dispatchEvent(new Event('calendar-session-changed'));
    }
    find('a[href="#calendar"]').hidden=!connected;
    action('test').hidden=action('disconnect').hidden=!connected;
    action('status').hidden=enabled&&!error;
    if(!enabled)notice(section,'当前工作区未启用 Google 日历连接。');
    else if(error)notice(section,calendarProblem(error)||'连接未完成，请重试。',true);
    else if(pending&&blocked)notice(section,'浏览器未打开新标签页，请点击「打开 Google 授权页」。');
    else notice(section);
    waiting=pending;
    if(pending)timer=setTimeout(()=>run('status'),1500);
  }
  async function run(type){
    if(busy||!section.isConnected)return;
    if(type==='open'){
      if(authUrl){window.open(authUrl,'_blank','noopener,noreferrer');blocked=false;notice(section)}
      return;
    }
    clearTimeout(timer);
    let popup;
    busy=fields.disabled=true;
    const read=type==='status';
    try{
      if(type==='test'){
        notice(section,'正在读取今天的忙闲时段…');
        const start=app.s.today||app.v.date;
        const result=await app.api('/google-calendar?'+new URLSearchParams({start,end:shift(start,1),titles:'0'}));
        if(result.mode==='live'){
          notice(section,'读取成功。已确认今天的忙闲时段可用。');
          return;
        }
        paint(await app.api('/google-calendar/status'));
        notice(section,'未能读取日历，请检查授权后重试。',true);
        return;
      }
      let body={};
      if(type==='connect'){
        const selected=file.files[0],pasted=paste.value.trim();
        file.value=paste.value='';
        if(!selected&&!pasted&&!find('[data-config]').hidden)throw invalidClient();
        // Start a separate tab during the click, before reading the file or
        // waiting for the local server. Never put an OAuth URL in the DOM.
        try{
          popup=window.open('about:blank','_blank');
          if(popup)popup.document.title='正在打开 Google 授权页…';
        }catch{popup?.close();popup=null}
        body=await clientConfig(selected,pasted);
      }
      if(!read)notice(section,type==='connect'?'正在准备授权…':'正在更新连接…');
      const response=read?await app.api('/google-calendar/status'):await app.api('/google-calendar/'+type,'POST',body);
      if(type==='connect'){
        authUrl=authorizationUrl(response.url);
        if(!authUrl)throw Error();
        // A sandboxed frame may only navigate a tab while it is its opener.
        // Release the opener in the same task, before Google starts loading.
        if(popup&&!popup.closed){
          try{popup.location.replace(authUrl);popup.opener=null}
          catch{popup.close();popup=null}
        }else popup=null;
        blocked=!popup;
      }
      if(type==='disconnect'||waiting&&response.connected)calendarSessionChanged(app);
      if(!section.isConnected)return;
      paint(response);
    }catch(error){
      popup?.close();
      if(!section.isConnected)return;
      if(read&&!waiting)state(section,'状态未知');
      action('status').hidden=false;
      const fallback=type==='test'?'读取失败。请检查 Google Calendar API 是否已启用，再测试读取。':'暂时无法确认连接，请重新检查。';
      notice(section,calendarProblem(error.data?.calendarError)||fallback,true);
    }finally{busy=fields.disabled=false}
  }
  fields.addEventListener('click',event=>{
    const button=event.target.closest('[data-google]');
    if(button)run(button.dataset.google);
  });
  section.addEventListener('google-settings-changed',()=>run('status'));
  run('status');
}

function bindOllama(app,section){
  const find=selector=>section.querySelector(selector);
  const action=name=>find('[data-ollama="'+name+'"]');
  const host=find('#ollama-host'),model=find('#ollama-model'),fields=find('fieldset');
  const summary=find('[data-active-model]');
  let saved={},busy=false;
  function choose(){
    const same=saved.enabled&&saved.host===host.value&&saved.model===model.value;
    action('connect').hidden=!model.value||same&&!!saved.defaultModel;
    action('connect').textContent=saved.enabled&&!same?'切换模型':'连接 Ollama';
  }
  function list(models,preferred){
    find('[data-model]').hidden=!models.length;
    model.innerHTML=models.map(name=>option(name,name,preferred)).join('');
    choose();
  }
  function paint(data,type){
    const {models,enabled,online,defaultModel}=data;
    host.value=data.host||defaultHost;
    if(type!=='test'||saved.host===data.host){
      saved=data;
      const ready=enabled&&online&&!!defaultModel;
      state(section,!enabled?'未连接':ready?'已连接':online?'模型不可用':'服务离线',ready);
      action('disconnect').hidden=!enabled;
      summary.hidden=!data.model;
      summary.textContent=data.model?(enabled?'当前模型':'上次模型')+' · '+data.model+' · '+host.value:'';
    }
    action('status').hidden=true;
    list(models,data.model);
    if(type==='disconnect')notice(section,'已断开。保留上次的地址和模型，测试后可重新连接。');
    else if(type==='connect')notice(section,'已连接，助手将使用所选模型。');
    else if(!online&&enabled)notice(section,'请确认 Ollama 已启动，再测试连接。',true);
    else if(online&&!models.length)notice(section,'没有可用的本地对话模型。请在 Ollama 中准备模型，再测试连接。',true);
    else if(type==='test')notice(section,'已找到 '+models.length+' 个本地模型。'+(action('connect').hidden?'':'确认连接后才会使用所选模型。'));
    else if(enabled&&!defaultModel)notice(section,'上次选择的模型不可用，请选择其他模型。',true);
    else notice(section);
  }
  async function run(type){
    if(busy||!section.isConnected)return;
    const read=type==='status',address=host.value.trim();
    if(['test','connect'].includes(type)){
      const match=/^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\]):([1-9]\d{0,4})\/?$/i.exec(address);
      if(!match||Number(match[1])>65535){
        notice(section,'请输入带端口的本机 HTTP 地址，例如 '+defaultHost+'。',true);
        host.focus();
        return;
      }
    }
    busy=fields.disabled=true;
    notice(section,({test:'正在检查本机模型…',connect:'正在连接…',disconnect:'正在断开…'})[type]);
    try{
      const data=read?await app.api('/capabilities'):await app.api('/ollama','POST',{
        action:type,...(type==='disconnect'?{}:{host:address}),...(type==='connect'?{model:model.value}:{})
      });
      if(type==='connect'||type==='disconnect')window.dispatchEvent(new Event('ollama-settings-changed'));
      if(section.isConnected)paint(data,type);
    }catch(error){
      if(!section.isConnected)return;
      if(read)state(section,'状态未知');
      if(type==='test'){
        list([]);
        if(saved.enabled&&saved.host===address)state(section,'连接待检查');
      }
      action('status').hidden=false;
      const message=read||type==='disconnect'?'暂时无法确认连接，请重新检查。':
        error.code===409?'连接已变化，请重新检查。':type==='connect'?'模型连接失败，请重新测试并选择可用模型。':'测试失败，请检查本机 Ollama 的地址和运行状态。';
      notice(section,message,true);
    }finally{busy=fields.disabled=false}
  }
  host.oninput=()=>{list([]);notice(section,'地址已修改，请测试连接。')};
  model.onchange=choose;
  fields.addEventListener('click',event=>{
    const button=event.target.closest('[data-ollama]');
    if(button)run(button.dataset.ollama);
  });
  run('status');
}

export function bindConnections(app,desk){
  if(app.s.demo||app.s.example)return;
  const root=desk.querySelector('#connections');
  if(!root)return;
  // Keep an in-progress form and its polling loop across unrelated redraws.
  const {v}=app,previous=bound.get(v);
  if(previous){if(previous!==root)root.replaceWith(previous);return}
  bound.set(v,root);
  const google=root.querySelector('#google-connection'),ollama=root.querySelector('#ollama-connection');
  bindGoogle(app,google);
  bindOllama(app,ollama);
  const target=v.id==='google'?google:v.id==='ollama'?ollama:null;
  if(target){
    if(navigator.userActivation?.hasBeenActive)target.querySelector('h3').focus({preventScroll:true});
    target.scrollIntoView({block:'start'});
  }
}
