import {btn, h, iconBtn, labels, ref, stamp} from './ui.js';
import {art} from './desk-icons.js';
import {calendarSetting, calendarTitleSetting, readCalendar} from './google-calendar.js';
import {apiRoot,isExample} from './desk-endpoint.js';

const action=(id,text,attrs='')=>`<button type="button" class="btn outline" data-sp-action="${id}" ${attrs}>${text}</button>`;
const group=(icon,title,body,tool='')=>`<section class="sp-group">
  <header>${art(icon,18)}<h2>${title}</h2>${tool}</header>${body}</section>`;
const line=(title,description,buttons='',info='')=>`<div class="setting-line">
  <div><strong>${title}</strong>${info}<p>${description}</p></div>
  ${buttons?`<div class="sp-controls">${buttons}</div>`:''}</div>`;
const result=(service)=>`<span class="sp-result" role="status" data-result="${service}">未检查</span>`;
const link=(target,label)=>`<a class="btn sp-link" href="#${target}">${label}${art('chevron',14)}</a>`;

// The host supplies only its provider-specific controls. Both editions keep
// the same calendar preferences, device access, storage and history view.
let services;
export function configureSettingsServices(adapter){services=adapter}
const example=s=>s.example===true||isExample();
function calendarOptions(){
  return `<div class="sp-visibility"><div>显示日历图层<small>隐藏后，外部时段不参与排期冲突检查。</small></div>
      <button type="button" data-sp-action="visibility" role="switch" aria-label="显示 Google 日历图层" aria-checked="false" disabled></button></div>
    <div class="sp-calendar-options">
      <label><input type="checkbox" data-sp-action="titles" aria-describedby="sp-title-scope" disabled>本次显示事件标题</label>
      <a class="sp-calendar-link" href="https://calendar.google.com/calendar/r" target="_blank" rel="noopener noreferrer">打开 Google 日历 <span aria-hidden="true">↗</span></a>
      <small id="sp-title-scope">默认关闭，仅在当前标签页生效。</small>
    </div>`;
}
function connections(s,v){
  if(services)return group('globe','服务连接',services.render(s,v,calendarOptions()));
  const calendar=s.demo?line('Google 日历','示例库不读取个人日历。'):
    line('Google 日历','只读主日历。检查时只读取本周忙闲。',
      action('google','检查日历')+link('calendar','查看日历'),result('google'))+calendarOptions();
  return group('globe','服务连接',calendar+
    line('Ollama','检查本地模型列表，在助手内选择模型。',
      action('ollama','检查模型')+btn('chat','打开助手'+art('chevron',14),'','sp-link'),result('ollama')));
}

function access(s,devices){
  const paired=devices.map(d=>`<div class="data-row sp-entry">
    <div><strong>${h(d.name)}</strong><small>${d.scope==='agent'?'本机 AI / MCP · 只读与提案':'Obsidian · 任务操作'}</small></div>
    ${btn('revoke','撤销','','outline',d.id,'aria-label="撤销设备 '+h(d.name)+'"')}</div>`).join('');
  return group('monitor','设备授权',`<p>${s.demo?'示例库不提供设备配对。':'每台设备单独授权。助手可提交提案，Obsidian 还可处理任务。'}</p>`+
    (paired||'<p class="sp-empty">暂无已配对设备</p>'),s.demo?'':btn('pair','配对设备','plus','outline'));
}

function storage(s){
  const bodies=s.bodies||[],issues=bodies.filter(b=>b.status!=='ok').length;
  const note=issues?`${issues} 份正文需处理，备份前请检查。`:`已登记 ${bodies.length} 份正文。`;
  return group('database','本机数据',
    line('Markdown 正文',note,action('paths','查看目录','aria-expanded="false" aria-controls="sp-path"')+
      btn('scan','检查变化','','outline'))+
    `<div id="sp-path" class="wrap-path" role="status" hidden></div>`+
    line('整库导出','JSON 含私密记录及正文。请妥善保管明文文件。',
      `<a class="btn outline" href="${apiRoot()}/export" download>导出 JSON</a>`)+
    `<details data-section="sp-restore"><summary>本地备份与恢复</summary>
      <p>本地备份包含结构化数据、私密记录和受管正文，不含设备令牌。备份按版本明文保存。</p>
      <p>恢复需要完整备份目录。将以下命令中的两个目录替换为实际位置，在项目根目录用 pwsh 7 运行。</p>
      <code>node server/restore.mjs "备份目录" "新目录"</code>
      <p>目标目录必须尚未创建。恢复后当前库保持不变。JSON 导出文件不能用于此命令。</p>
    </details>`);
}

function offline(){
  return group('repeat','离线任务交换',`<p>把编辑器和任务包带到另一台设备。编辑后带回修改包，逐条比较，再确认提交。</p>
    <div class="sp-controls"><a class="btn outline" href="${apiRoot()}/offline-editor" download>下载离线编辑器</a>
    ${btn('out','导出任务包','','outline')}${btn('in','比较修改包','','outline')}</div>
    <small>任务包含明文任务与项目标题，有效期 30 天。</small>`);
}

function archive(s){
  const contents=s.items.filter(i=>i.archived&&!i.details.trashedAt);
  const list=contents.map(i=>{
    const title=i.details.private?'私密反馈':i.title;
    return `<div class="sp-entry"><div>${ref(i.id,title)}<small>${h(labels[i.kind])}</small></div>
      ${iconBtn('peek','peek','预览 · '+title,i.id)}${btn('archive','恢复','','outline',i.id,'aria-label="恢复 '+h(title)+'"')}</div>`;
  }).join('');
  return group('folder','已归档',list?`<div class="sp-list">${list}</div>`:'<p>暂无已归档记录。</p>',link('trash','回收站'));
}
function history(s){
  const rows=s.history.slice(0,24).map(e=>`<div class="sp-entry">
    <span>${h(e.op==='link'?'已增加关联':e.op==='unlink'?'已解除关联':e.description)}</span>
    <time>${h(stamp(e.at,s.zone))}</time></div>`).join('');
  return group('clock','最近操作',rows?`<div class="sp-list">${rows}</div>`:'<p>保存记录后会在这里显示变更。</p>');
}

export function settingsPage(s,v){
  const sample=example(s);
  return `<div id="settings-page">
    <header class="page-head">
      <h1>设置与数据</h1><div class="sp-controls">
      ${btn('appearance',art('theme',16)+'外观','','outline')}
      ${sample?'':btn('backup','创建本地备份','project','primary')}</div>
    </header>
    <div class="sp-meta">${art('lock',15)}<strong>${s.demo||sample?'示例数据 · 独立数据库':'我的工作台'}</strong>
      <span>${h(s.zone)}</span><span>${s.items.length} 条记录</span><span>版本 ${h(s.version)}</span></div>
    <div class="sp-grid">
      <div>${sample?group('globe','个人服务与数据',
        '<p>示例工作区只使用虚构记录。切换到个人工作区后，可以连接自己的 Google 日历和本机模型，管理设备与备份。</p>'+
        '<div class="sp-controls">'+action('personal','切换到个人工作区'+art('chevron',14))+'</div>'):
        connections(s,v)+access(s,v.devices||[])}${archive(s)}</div>
      <div>${sample?'':storage(s)+offline()}${history(s)}</div>
    </div>
  </div>`;
}

// Keep cross-tab visibility in sync without retaining an old workspace or its DOM.
const calendarUpdates=new WeakMap();
if(typeof window!=='undefined')window.addEventListener('storage',event=>{
  calendarUpdates.get(document.querySelector('#settings-page'))?.(event);
});

export function bindSettingsPage(app,desk){
  const page=desk.querySelector('#settings-page');
  if(!page)return;
  const {s,v}=app;
  const current=()=>page.isConnected&&v===app.v&&s.workspace===app.s?.workspace;
  const control=op=>page.querySelector('[data-sp-action="'+op+'"]');
  if(example(s)){
    control('personal').onclick=()=>window.parent.postMessage({type:'desk-personal-settings'},location.origin);
    return;
  }
  services?.bind(app,desk);
  const show=(id,text,tone='')=>{
    const label=page.querySelector('[data-result="'+id+'"]');
    if(!label)return;
    label.textContent=text;
    label.dataset.tone=tone;
  };
  const toggle=control('visibility'),titles=control('titles');
  let revision=0;
  function syncCalendar(event){
    if(!current()||!toggle||event?.key&&event.key!==calendarSetting(s))return;
    ++revision;
    const check=control('google');
    // A provider may restrict title visibility to an active connection.
    const authorized=!toggle.closest('[data-granted][hidden]');
    toggle.disabled=!authorized;
    let enabled=false;
    try{
      enabled=localStorage.getItem(calendarSetting(s))!=='off';
      toggle.setAttribute('aria-checked',String(enabled));
      if(check)check.disabled=!enabled;
      show('google',enabled?'未检查':'已隐藏');
    }catch{
      toggle.disabled=true;
      if(check)check.disabled=true;
      show('google','无法读取偏好','warn');
    }
    titles.checked=false;
    titles.disabled=!enabled||!authorized;
    try{
      // A fast hide/show in another tab can queue two storage events before
      // the first handler runs. A hide always cancels this tab's opt-in.
      if(!enabled||event?.newValue==='off')sessionStorage.removeItem(calendarTitleSetting(s));
      if(enabled&&authorized)titles.checked=sessionStorage.getItem(calendarTitleSetting(s))==='on';
    }catch{titles.disabled=true}
  }
  if(toggle){
    calendarUpdates.set(page,syncCalendar);
    page.addEventListener('calendar-session-changed',()=>syncCalendar());
    syncCalendar();
    toggle.onclick=()=>{
      try{
        localStorage.setItem(calendarSetting(s),toggle.getAttribute('aria-checked')==='true'?'off':'on');
        syncCalendar();
      }catch{app.toast('浏览器无法保存日历显示偏好。')}
    };
    titles.onchange=()=>{
      try{
        if(localStorage.getItem(calendarSetting(s))==='off')return syncCalendar();
        sessionStorage.setItem(calendarTitleSetting(s),titles.checked?'on':'off');
      }catch{
        syncCalendar();
        app.toast('无法保存当前标签页的标题偏好。');
      }
    };
  }
  const probe=(id,request)=>{
    const button=control(id);
    if(!button)return;
    button.onclick=async()=>{
      const ticket=revision;
      const valid=()=>current()&&(id!=='google'||ticket===revision);
      button.disabled=true;show(id,'检查中…');
      try{
        const [status,tone]=await request();
        if(valid())show(id,status,tone);
      }catch{if(valid())show(id,'检查失败，请重试','warn')}
      finally{if(valid())button.disabled=false}
    };
  };
  probe('google',async()=>{
    // Never pass the workbench view, which may have opted in to showing titles.
    const data=await readCalendar(app,{name:'settings',date:s.today,gReload:true,gShowTitle:false},s);
    if(data.mode==='live')return ['读取成功','ok'];
    if(data.mode==='off')return ['未配置'];
    if(data.mode==='hidden')return ['已隐藏'];
    return ['读取失败','warn'];
  });
  probe('ollama',async()=>{
    const {online,models}=await app.api('/capabilities');
    if(!online)return ['服务未连接','warn'];
    if(!models?.length)return ['无适用模型','warn'];
    return [models.length+' 个模型可用','ok'];
  });

  const paths=control('paths'),path=page.querySelector('#sp-path');
  paths.onclick=async()=>{
    if(!path.hidden){
      path.textContent='';path.hidden=true;
      paths.setAttribute('aria-expanded','false');paths.textContent='查看目录';
      return;
    }
    paths.disabled=true;
    try{
      const {vault}=await app.api('/paths');
      if(!current())return;
      if(!vault)throw Error();
      path.textContent=vault;path.hidden=false;
      paths.setAttribute('aria-expanded','true');paths.textContent='隐藏目录';
    }catch{if(current())app.toast('目录读取失败，请重试。')}
    finally{paths.disabled=false}
  };
}
