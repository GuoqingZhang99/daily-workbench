import {h,monday,shift} from './ui.js';
import {art} from './desk-icons.js';
import {calendarInterval} from './calendar-sync.js';
export const calendarSetting=s=>'desk:'+s.workspace+':google-calendar';
export const calendarTitleSetting=s=>calendarSetting(s)+':titles';
const demo=s=>s.demo||s.example;
export function calendarTitles(s){
  if(demo(s))return false;
  try{
    const key=calendarTitleSetting(s);
    let preference=localStorage.getItem(key);
    // Older builds kept the choice in the current tab. Preserve an explicit
    // hide on upgrade, but never overwrite a newer choice from another tab.
    const legacy=globalThis.sessionStorage?.getItem(key);
    if(preference===null&&legacy==='off'){
      localStorage.setItem(key,'off');
      preference='off';
    }
    if(legacy!=null)sessionStorage.removeItem(key);
    return localStorage.getItem(calendarSetting(s))!=='off'&&preference!=='off';
  }catch{return false}
}
// Only known errors are safe to display; provider text can contain identifiers.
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

// A grant change invalidates event data, not the workspace preference.
// Only the workspace identifier travels here, never events or tokens.
let channel;
const sessionListeners=new Set();
export function bindCalendarSession(getState,onClear){
  const storage=event=>{
    const s=getState();
    if(!s||demo(s))return;
    if(event.key===calendarSetting(s)+':grant')return changed(s.workspace);
    if(event.key!==calendarSetting(s)&&event.key!==calendarTitleSetting(s)&&event.key!==null)return;
    onClear();
  };
  const changed=workspace=>{
    const s=getState();
    if(!s||demo(s)||s.workspace!==workspace)return;
    onClear();
    document.querySelector('#settings-page')?.dispatchEvent(new Event('calendar-session-changed'));
    document.querySelector('#google-connection')?.dispatchEvent(new Event('google-settings-changed'));
  };
  window.addEventListener('storage',storage);
  sessionListeners.add(changed);
  if(!channel&&window.BroadcastChannel)try{
    channel=new window.BroadcastChannel('desk:google-calendar');
    channel.onmessage=({data})=>{for(const notify of sessionListeners)notify(data)};
  }catch{}
  return ()=>{
    window.removeEventListener('storage',storage);
    sessionListeners.delete(changed);
    if(!sessionListeners.size){channel?.close();channel=undefined}
  };
}
export function calendarSessionChanged(app){
  const s=app.s;
  if(!s||demo(s))return;
  for(const notify of sessionListeners)notify(s.workspace);
  if(channel)channel.postMessage(s.workspace);
  else try{localStorage.setItem(calendarSetting(s)+':grant',crypto.randomUUID())}catch{}
}
const pending=new WeakMap();
// Only check times, never provider data. Scope them to the exact workspace,
// requested span and disclosure preference for this window.
const checks=new Map();
function lastCheck(key){
  try{return checks.get(key)||sessionStorage.getItem('calendar-checked:'+key)||''}
  catch{return checks.get(key)||''}
}
function recordCheck(key,stamp){
  if(!stamp||!Number.isFinite(Date.parse(stamp)))return;
  checks.set(key,stamp);
  try{sessionStorage.setItem('calendar-checked:'+key,stamp)}catch{}
}
const minute=t=>Number(t.slice(0,2))*60+Number(t.slice(3));

export async function readCalendar(app,v,s){
  const force=!!v.gReload;v.gReload=false;
  if(demo(s))return v.google={mode:'demo',enabled:false,events:[]};
  let enabled=true;
  try{enabled=localStorage.getItem(calendarSetting(s))!=='off'}catch{}
  if(!enabled)return v.google={mode:'hidden',enabled:false,events:[]};
  const month=v.tab==='month'&&(!v.name||v.name==='calendar');
  const first=month?monday(v.date.slice(0,7)+'-01'):monday(v.date),last=shift(first,month?42:7);
  const titles=v.gShowTitle===undefined?calendarTitles(s):v.gShowTitle===true;
  const key=[s.workspace,s.zone,first,last,titles].join('@');
  const prior={key,timeZone:s.zone,checked:lastCheck(key)};
  if(app.offline)return v.google={...prior,mode:'failed',enabled:false,events:[],message:'本机连接中断，暂时只显示本地日程。'};
  if(!force&&v.google?.key===key){
    if(pending.has(v.google))return pending.get(v.google);
    if(v.google.enabled&&v.google.received>Date.now()-calendarInterval)return v.google;
    if(['failed','off'].includes(v.google.mode)&&v.google.received>Date.now()-20000)return v.google;
  }
  // Local redraws can share this read. A new range, retry or toggle replaces
  // the loading object immediately, so no previous events remain actionable.
  const loading=v.google={...prior,mode:'loading',enabled:false,events:[]};
  const request=fetchCalendar(app,{first,last,force,titles,key,prior,automatic:v.gAutomatic===true});
  pending.set(loading,request);
  return request;
}
async function fetchCalendar(app,{first,last,force,titles,key,prior,automatic}){
  try{
    const params=new URLSearchParams({start:first,end:last,refresh:force?'1':'0',titles:titles?'1':'0'});
    if(automatic)params.set('auto','1');
    const data=await app.api('/google-calendar?'+params);
    if(data.mode==='live')recordCheck(key,data.checked);
    // Normalize at the shared boundary so every calendar and home layout
    // gets the same label, including events without a readable title.
    const events=data.mode==='live'?(data.events||[]).map(event=>{
      const title=titles&&!data.titlesUnavailable&&!event.private&&typeof event.title==='string'&&event.title.trim();
      return {...event,title:title||(event.busy===false?'Google 日历 · 空闲':'Google 日历 · 已占用')};
    }):[];
    return {...data,events,timeZone:data.timeZone||prior.timeZone,enabled:data.mode==='live',key,received:Date.now(),
      partial:first<data.start||last>data.end,unavailable:last<=data.start||first>=data.end};
  }catch(e){
    const problem=calendarProblem(e.data?.calendarError);
    return {...prior,mode:'failed',enabled:false,events:[],received:Date.now(),manageable:!!problem,
      message:problem||'本次读取失败。本机安排仍可使用。'};
  }
}
export function calendarBar(v){
  const g=v.google;if(!g)return '';
  if(g.mode==='demo')return `<div class="gc-demo">${art('lock',13)} 示例库不读取个人日程。</div>`;
  const when=g.checked&&Number.isFinite(Date.parse(g.checked))?new Date(g.checked):null;
  const zone={timeZone:g.timeZone},ymd=d=>d.toLocaleDateString('sv-SE',zone);
  const last=when?'上次成功检查 '+(ymd(when)===ymd(new Date())?'':ymd(when)+' ')+
    when.toLocaleTimeString('zh-CN',{...zone,hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'}):'尚未成功检查';
  const reason=g.mode==='failed'?'更新失败，正在重试 · '+last:g.mode==='hidden'?'已隐藏，不参与冲突计算':
    g.mode==='loading'?'正在检查 · '+last:g.mode==='live'?
      (g.titlesUnavailable?'只读 · 当前连接仅提供忙闲 · ':'只读 · ')+last:'尚未连接';
  const show=g.mode!=='hidden',connect=g.manageable&&['off','failed'].includes(g.mode);
  return `<div class="gc-band" data-google-mode="${h(g.mode)}">
    ${connect&&g.mode==='off'?'':`<button data-do="g-toggle" type="button" aria-pressed="${show}" class="gc-toggle">${art('calendar',15)}Google 日历<i></i></button>`}
    <span class="gc-caption" title="${h(g.mode==='failed'?g.message:'显示这一日期范围最近一次成功检查的时间')}">${h(reason)}</span>
    ${show&&!(connect&&g.mode==='off')?'<button class="gc-reload" data-do="g-refresh" type="button" aria-label="刷新 Google 日历" title="刷新 Google 日历" '+(g.mode==='loading'?'disabled':'')+'>'+art('repeat',14)+'</button>':''}
    ${connect?'<button type="button" class="gc-reload" data-do="g-connect">'+art('settings',14)+(g.mode==='off'?'连接 Google 日历':'连接设置')+'</button>':''}
    ${g.failed?'<div class="gc-failed">Google 读取失败，冲突检查可能不完整。</div>':''}
    </div>`;
}
export async function calendarAction(app,type){
  const {v,s}=app,g=v.google;
  if(!g||demo(s))return;
  if(type==='g-connect'&&g.manageable)return app.navigate('settings/google');
  if(type==='g-toggle'){
    try{localStorage.setItem(calendarSetting(s),g.mode==='hidden'?'on':'off')}catch{throw Error('浏览器不能保存日历可见性')}
    v.gShowTitle=calendarTitles(s);return app.refreshCalendar(true);
  }
  if(type==='g-refresh'){
    if(g.mode==='loading'||g.mode==='hidden')return;
    const result=await app.refreshCalendar(true);
    if(!result||v!==app.v||result!==v.google)return;
    const message={live:'Google 日历已刷新',failed:'读取失败，当前仅显示本地日程',off:'Google 日历尚未连接'}[result.mode];
    if(message)app.toast(message,'calendar');
    return;
  }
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
  const overlap=g.events.find(x=>x.busy!==false&&x.date===form.day&&minute(x.start)<b&&minute(x.end)>a);
  if(overlap)throw Error('该时段与 Google 日历的 '+overlap.start+' 至 '+overlap.end+' 重叠。请调整时间，或勾选允许重叠。只会保存本机时段。');
}
