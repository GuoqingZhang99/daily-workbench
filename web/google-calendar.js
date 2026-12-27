import {h,monday,shift,stamp} from './ui.js';
import {art} from './desk-icons.js';
export const calendarSetting=s=>'desk:'+s.workspace+':google-calendar';
const pending=new WeakMap();
const minute=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
const link='<a href="https://calendar.google.com/calendar/r" target="_blank" rel="noreferrer" class="gc-source">打开 Google 日历 '+art('top',13)+'</a>';
const settings='<a href="#settings/google" class="gc-source">'+art('settings',15)+'管理 Google 日历连接</a>';

// The browser session may span several tabs. Only signal a change. Each
// tab must fetch its own calendar again, without carrying titles across.
let channel;
function clearCalendar(app){
  const {v,s}=app;
  if(!s||s.demo)return;
  v.gShowTitle=false;
  delete v.google;
  if(v.name==='calendar'||v.name==='home'&&v.id!=='classic'||document.querySelector('dialog[open] .qp-agenda')){
    app.refreshCalendar(true).catch(()=>app.toast('日历未更新，请重试。','calendar'));
  }
}
export function bindCalendarSession(app){
  window.addEventListener('storage',event=>{
    if(app.s&&event.key===calendarSetting(app.s))clearCalendar(app);
  });
  try{
    channel=new BroadcastChannel('desk:google-calendar');
    channel.onmessage=({data})=>{
      if(data!=='changed')return;
      clearCalendar(app);
      document.querySelector('#google-connection')?.dispatchEvent(new Event('google-settings-changed'));
    };
  }catch{}
}
export function calendarSessionChanged(app){
  clearCalendar(app);
  channel?.postMessage('changed');
}

// Display only known error codes. Provider responses can contain identifiers.
const problems={
    CALENDAR_CONFIG:'请选择 Google 下载的桌面应用 JSON，文件不能超过 16 KB。',
    CALENDAR_AUTH:'授权已失效，请重新连接 Google 日历。',
    CALENDAR_DENIED:'未获得只读权限，请重新连接并确认授权。',
    CALENDAR_CANCELLED:'已取消授权。可以重新连接。',
    CALENDAR_EXPIRED:'授权已过期，请重新连接。',
    CALENDAR_BIND:'本机无法接收授权，请重试。',
    CALENDAR_UPSTREAM:'暂时无法连接 Google，请检查网络后重试。',
    CALENDAR_LIMIT:'本次请求超出限制，请稍后重试。',
    CALENDAR_RANGE:'日期范围不可用，请切换日期后重试。',
    CALENDAR_FORMAT:'日程数据无法读取，请重试。',
    CALENDAR_PENDING:'已有授权正在进行。请完成授权，或取消后重新连接。'
};
export const calendarProblem=code=>Object.hasOwn(problems,code)?problems[code]:'';

export async function readCalendar(app,v,s){
  const force=!!v.gReload;v.gReload=false;
  if(s.demo)return v.google={mode:'demo',enabled:false,events:[]};
  let enabled=true;
  try{enabled=localStorage.getItem(calendarSetting(s))!=='off'}catch{}
  if(!enabled)return v.google={mode:'hidden',enabled:false,events:[]};
  if(app.offline)return v.google={mode:'failed',enabled:false,events:[],message:'本机连接中断，暂时只显示本地日程。'};
  const month=v.tab==='month'&&(!v.name||v.name==='calendar');
  const first=month?monday(v.date.slice(0,7)+'-01'):monday(v.date),last=shift(first,month?42:7);
  const titles=v.gShowTitle===true;
  const key=[s.workspace,first,last,titles].join('@');
  if(!force&&v.google?.key===key){
    if(pending.has(v.google))return pending.get(v.google);
    if(v.google.enabled&&v.google.received>Date.now()-300000)return v.google;
    if(['failed','off'].includes(v.google.mode)&&v.google.received>Date.now()-20000)return v.google;
  }
  // Local redraws can share this read. A new range, retry or toggle replaces
  // the loading object immediately, so no previous events remain actionable.
  const loading=v.google={mode:'loading',enabled:false,events:[],key};
  const request=fetchCalendar(app,{first,last,force,titles,key});
  pending.set(loading,request);
  const result=await request;
  if(v.google===loading&&result.mode!=='live')v.gShowTitle=false;
  return result;
}
async function fetchCalendar(app,{first,last,force,titles,key}){
  try{
    const data=await app.api('/google-calendar?'+new URLSearchParams({start:first,end:last,refresh:force?'1':'0',titles:titles?'1':'0'}));
    return {...data,enabled:data.mode==='live',key,received:Date.now(),
      partial:first<data.start||last>data.end,unavailable:last<=data.start||first>=data.end};
  }catch(e){
    return {mode:'failed',enabled:false,events:[],received:Date.now(),key,message:calendarProblem(e.data?.calendarError)||'本次读取失败。本机安排仍可使用。'};
  }
}
export function calendarBar(v){
  const g=v.google;if(!g)return '';
  if(g.mode==='demo')return `<div class="gc-demo">${art('lock',13)} 示例库不读取个人日程。</div>`;
  const when=g.checked?new Date(g.checked).toLocaleTimeString('zh-CN',{hourCycle:'h23',timeZone:g.timeZone}):'';
  const reason=g.mode==='failed'?g.message:g.mode==='hidden'?'已隐藏，不参与冲突计算':g.mode==='loading'?'正在读取 Google 日历…':g.mode==='live'?'只读 · '+when+' 更新':'尚未连接';
  const show=g.mode!=='hidden';
  return `<div class="gc-band" data-google-mode="${h(g.mode)}">
    ${g.mode==='off'?'':`<button data-do="g-toggle" type="button" aria-pressed="${show}" class="gc-toggle">${art('calendar',15)}Google 日历<i></i></button>`}
    <span class="gc-caption">${h(reason)}</span>
    ${!['hidden','off'].includes(g.mode)?'<button class="gc-reload" data-do="g-refresh" type="button" '+(g.mode==='loading'?'disabled':'')+'>'+art('repeat',14)+(g.mode==='loading'?'读取中':g.mode==='failed'?'重试':'刷新')+'</button>':''}
    ${['failed','off'].includes(g.mode)?'<button class="gc-reload" data-do="g-connect" type="button">'+art('settings',14)+(g.mode==='off'?'连接 Google 日历':'连接设置')+'</button>':''}
    ${g.mode==='failed'?'':`<button type="button" class="gc-more" data-do="g-info" aria-label="Google 日历连接详情">${art('settings',15)}详情</button>`}
    ${g.failed?'<div class="gc-failed">Google 读取失败，冲突检查可能不完整。</div>':''}
    </div>`;
}
export async function calendarAction(app,type){
  const {v,s}=app,g=v.google;
  if(!g||s.demo)return;
  if(type==='g-connect')return app.navigate('settings/google');
  if(type==='g-toggle'){
    try{localStorage.setItem(calendarSetting(s),g.mode==='hidden'?'on':'off')}catch{throw Error('浏览器不能保存日历可见性')}
    v.gShowTitle=false;return app.refreshCalendar(true);
  }
  if(type==='g-refresh'){
    if(g.mode==='loading'||g.mode==='hidden')return;
    const result=await app.refreshCalendar(true);
    if(!result||v!==app.v||result!==v.google)return;
    const message={live:'Google 日历已刷新',failed:'读取失败，当前仅显示本地日程',off:'Google 日历尚未连接'}[result.mode];
    if(message)app.toast(message,'calendar');
    return;
  }
  const live=g.mode==='live';
  const coverage=g.checked?`<p>${h(g.start)} 至 ${h(shift(g.end,-1))}<br>${h(g.timeZone)}，读取于 ${h(stamp(g.checked,g.timeZone))}。</p>`:'';
  const status={live:'Google 日历只读连接',hidden:'Google 日历已隐藏',off:'Google 日历尚未连接',failed:'本次未连接',loading:'正在读取 Google 日历'};
  const using=live?'打开日历或点击刷新时重新向 Google 读取主日历。页面保持可见时每隔五分钟自动更新。只在当前页面显示，不写入本地数据库。默认只读忙闲时段。':g.mode==='hidden'?'可重新打开日历开关。':'本次没有读取日程，页面只显示本机安排。';
  app.editor.show('Google 日历',`<div class="gc-explain"><h3>${h(status[g.mode])}</h3>${coverage}
    <p>${h(using)}</p>
    <p>外部时段只读，参与排期的占用、找空档和冲突预览。不会建立本地任务或写回 Google。关闭图层后仅按本地安排计算。</p>
    ${live?`<label class="checklabel"><input type="checkbox" name="titles" ${v.gShowTitle?'checked':''}>本次使用日历期间显示 Google 事件标题</label>`:'<p>在设置中授权后，默认只显示忙闲时段。可随时断开连接。</p>'}
    ${settings}${live?link:''}</div>`,live?o=>{
      if(v!==app.v||v.google!==g)return;
      v.gShowTitle=!!o.titles;
      app.refreshCalendar(true).catch(()=>app.toast('日历未更新，请重试。','calendar'));
    }:null,'应用');
}
export function googleInCell(v,d){
  if(!v.google?.enabled)return '';
  const count=v.google.events.filter(e=>e.date===d).length;
  if(!count)return '';
  return `<small class="gc-day">Google · ${count} 段</small>`;
}
export function googleOnDay(v,d){
  if(!v.google?.enabled)return '';
  return v.google.events.filter(e=>e.date===d).map(e=>`<div class="gc-entry">${art('lock',14)}<time>${e.allDay?'全天':h(e.start)+' – '+h(e.end)}</time><span>${h(e.title)}</span><small>${e.busy?'占用':'空闲'} · 只读</small></div>`).join('');
}
export function guardCalendar(v,form){
  const g=v.google;
  if(!g?.enabled||form.overlap)return;
  const a=minute(form.time),b=a+Number(form.minutes);
  const overlap=g.events.find(x=>x.busy&&x.date===form.day&&minute(x.start)<b&&minute(x.end)>a);
  if(overlap)throw Error('该时段与 Google 日历的 '+overlap.start+' 至 '+overlap.end+' 重叠。请调整时间，或勾选允许重叠。只会保存本机时段。');
}
