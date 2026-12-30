// Atlas and Digest share the same screen code for live data and isolated samples.
import {makeDesk,isOpenTask} from './dense.js';
import {art} from './icons.js';
import {menuToggle,templateTabs,fullPage,bindMenuKeys} from './template-nav.js';
import {bindPointerDrag} from './drag-pointer.js';
import {digestWindow,bindDigestWindow} from './digest-window.js';
import {createAgendaWindow} from './agenda-window.js';
import {placeDialog} from './dialog-position.js';
import {sortProjects} from './project-display.js';
import {renderSchedulePicker,timeLanes} from './schedule-picker.js';
import {previewStages,stageAttributes} from './preview-stage.js';
import {openPreviewTheme} from './preview-theme.js';
import {previewRemark} from './preview-remarks.js';
import {closeStatusMenu as closeStates} from './status-menu.js';
const d=makeDesk();
const digest=document.body.classList.contains('digest');
const agendaWindow=createAgendaWindow();
const $=id=>document.getElementById(id);
bindMenuKeys($('panel'));
const h=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
const get=(set,id)=>d[set].find(item=>item.id===id);
const task=id=>get('tasks',id);
const feedback=id=>get('feedback',id);
const note=id=>get('notes',id);
const book=id=>get('books',id);
const project=id=>d.project(id);
const slot=id=>get('slots',id);
const symbols={
  trash:'<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>',
  x:'<path d="M6 6l12 12M6 18 18 6"/>',
  minus:'<path d="M5 12h14"/>',
  left:'<path d="m14 6-6 6 6 6"/>',
  grip:'<path d="M9 5v.1M9 12v.1M9 19v.1M15 5v.1M15 12v.1M15 19v.1" stroke-width="3"/>',
  pause:'<path d="M8 5v14M16 5v14" stroke-width="3"/>'
};
const glyph=(name,size=15)=>Object.hasOwn(symbols,name)?`<svg width="${size}" height="${size}" viewBox="0 0 24 24" stroke-width="1.8" stroke="currentColor" fill="none" stroke-linecap="round" aria-hidden="true">${symbols[name]}</svg>`:art(name,size);
const btn=(action,label,icon='',cls='',attrs='')=>`<button type="button" data-key="${action}" class="${cls}" ${attrs}>${icon?glyph(icon):''}<span>${h(label)}</span></button>`;
const tool=(action,icon,title,cls='',size=15,disabled=false)=>`<button type="button" data-key="${action}" class="icon ${cls}" title="${h(title)}" aria-label="${h(title)}" ${disabled?'disabled':''}>${glyph(icon,size)}</button>`;
const badge=value=>`<small class="count">${value}</small>`;
const titleOf=(id,fallback='独立任务')=>project(id)?.title||fallback;
const shade=id=>project(id)?.color||'#6084b9';
const accent=id=>`style="--tone:${shade(id)}"`;
const dot=id=>`<i class="dot" ${accent(id)}></i>`;
const fraction=(n,m)=>m?Math.round(100*n/m):0;
const meter=(n,m,id='')=>`<progress value="${n}" max="${m||1}" aria-label="进度 ${n} / ${m}" ${id?accent(id):''}></progress>`;
const hm=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
const duration=v=>v>=60?Math.floor(v/60)+' 小时'+(v%60?' '+v%60+' 分':''):v+' 分';
const local=date=>new Date(date+'T12:00:00');
const shift=(date,n)=>{const day=local(date);day.setDate(day.getDate()+n);return [day.getFullYear(),day.getMonth()+1,day.getDate()].map(a=>String(a).padStart(2,'0')).join('-')};
const short=date=>date?date.slice(5).replace('-','/'):'';
const weekday=date=>'日一二三四五六'[local(date).getDay()];
const dateLabel=date=>!date?'未排':date===d.today?'今天':date===shift(d.today,1)?'明天':date===shift(d.today,-1)?'昨天':short(date);
const statuses=[
  ['todo','待办','#687895','<circle cx="10" cy="10" r="7"/>'],
  ['active','进行中','#5356c9','<circle cx="10" cy="10" r="7"/><path d="M10 5a5 5 0 0 1 0 10z" fill="currentColor" stroke="none"/>'],
  ['question','待澄清','#a36417','<path d="M3.4 10a6.6 6.6 0 1 1 4.1 6.1L3 17l.9-4.5A6.6 6.6 0 0 1 3.4 10Z"/><path d="M8 8a2 2 0 1 1 3 1.7q-1 .6-1 1.5M10 13.5v.1"/>'],
  ['hold','暂缓','#955680','<circle cx="10" cy="10" r="7"/><path d="M8 7.5v5M12 7.5v5"/>'],
  ['later','以后再做','#63718b','<path d="M3 4h14v12H3zM3 11h4l1 2h4l1-2h4M7 7h6"/>'],
  ['done','已完成','#17785f','<circle cx="10" cy="10" r="7"/><path d="m6.5 10 2.5 2.5 4.5-5"/>'],
  ['cancel','已取消','#a94e4b','<circle cx="10" cy="10" r="7"/><path d="m7.5 7.5 5 5m0-5-5 5"/>']
];
const byCode=code=>statuses.find(s=>s[0]===code);
const stateOf=t=>t.done?byCode('done'):statuses.find(s=>s[1]===t.state)||byCode(t.state==='等待'?'question':'todo');
const isPaused=t=>['暂缓','以后再做','已取消'].includes(t.state);
const actionable=t=>isOpenTask(t)&&!isPaused(t);
const late=t=>actionable(t)&&t.due&&t.due<d.today;
function booking(id,day=v.date,onlyDay=false){
  if(!id)return;
  const linked=d.slots.filter(event=>event.taskId===id);
  if(!d.live)return linked[0];
  const today=linked.filter(event=>event.date===day).sort((a,b)=>a.start.localeCompare(b.start));
  const at=clockAt();
  const running=day===d.today?today.find(event=>event.start<=at&&event.end>at):null;
  return running||today[0]||(!onlyDay?linked[0]:undefined);
}
const taskTime=t=>d.live?booking(t.id,v.date,true)?.start||'':t.time;
const estimate=t=>d.live?t.estimate??t.minutes:t.minutes;
const estimateText=(t,unit=' 分')=>estimate(t)?estimate(t)+unit:'未估';
// Preserve the sample's existing flags once. Priority, urgency and importance
// can subsequently change without writing to one another.
for(const t of d.tasks)t.important??=t.priority===3;
const markers={
  important:{name:'重要',icon:'flag',button:'importance',badge:'flag'},
  urgent:{name:'紧急',icon:'bolt',button:'urgency',badge:'urgent'}
};
const filterNames={all:'全部标记',important:'重要',urgent:'紧急',both:'两者皆是'};
const matchesTask=t=>(!v.filter||v.filter===t.projectId)&&
  (v.marker==='all'||(v.marker==='both'?t.urgent&&t.important:t[v.marker]));
const resetFilters=()=>{v.filter='';v.marker='all';v.sort='default'};
// Keep the task, slots, links and focus history in their original collections.
// The bin changes which records are visible and which hours block scheduling.
const bin=new Map();
const liveTasks=()=>d.tasks.filter(t=>!bin.has(t.id));
const liveSlots=()=>d.slots.filter(s=>!bin.has(s.taskId)&&task(s.taskId)?.state!=='已取消');
// Free calendar events remain visible, but never reserve a scheduling interval.
const busySlots=(day,except)=>liveSlots().filter(s=>s.date===day&&s.id!==except&&s.busy!==false);
// The shared model owns progress, feedback and slots. These two layouts
// additionally keep paused tasks out of a project's next action.
const syncBase=d.sync;
d.sync=()=>{
  syncBase.call(d);
  if(d.live)return d;
  for(const p of d.projects){
    if(!p.nextId||actionable(task(p.nextId)))continue;
    const next=liveTasks().find(t=>t.projectId===p.id&&actionable(t));
    p.nextId=next?.id||'';
    p.next=next?.title||(p.total&&p.total===p.done?'确认交付':'暂无可执行项');
  }
  return d;
};
const keyDate=t=>t.done?(t.completedOn||t.date):t.date;
// Personal commitments, appointments and deadlines can span several dates.
// Completion belongs to the actual day; an open task appears at most once per day.
function onDay(t,date){
  if(!d.live)return keyDate(t)===date;
  if(t.done)return t.completedDays?.length?t.completedDays.includes(date):t.completedOn===date;
  return t.dates?.includes(date)||t.dayPlans?.includes(date)||t.date===date||t.due===date||(!t.dates&&!!booking(t.id,date,true));
}
const partNames={todos:'任务',agenda:'日程',progress:'项目进展',notes:'最近笔记',inbox:'反馈',shelf:'继续阅读'};
const icons={todos:'jobs',agenda:'calendar',progress:'projects',notes:'note',inbox:'feedback',shelf:'book'};
function defaultLayout(){
  return {left:['todos','progress','notes'],right:['agenda','inbox','shelf'],ratio:digest?58:61,
    rows:{todos:digest?8:9,progress:digest?4:5,notes:5,agenda:9,inbox:digest?3:5,shelf:4},hidden:[]};
}
const v={date:d.today,tab:'open',sort:'default',projectSort:'default',filter:'',marker:'all',layout:defaultLayout(),side:false,
  capture:'',type:'task',pid:'',active:'',draft:null,
  detail:'',trail:[],next:1,folded:new Set(),pinned:new Set()};
const localId=prefix=>prefix+(d.live?crypto.randomUUID():v.next++);
// Focus is a separate session, never a task status or calendar event. ms
// accumulates only while running. The start timestamp is monotonic.
const focus={id:null,since:null,ms:0,parked:new Map(),history:new Map()};
const focusActive=()=>focus.since!==null;
const focusLabel=()=>focusActive()?'专注中':'已暂停';
const rowsForDate=()=>liveTasks().filter(t=>onDay(t,v.date)&&!isPaused(t));
const openTasks=()=>rowsForDate().filter(t=>!t.done);
const finished=()=>rowsForDate().filter(t=>t.done);
const lookup=(type,id)=>({t:task,p:project,n:note,f:feedback,b:book,s:slot,g:k=>get('goals',k),l:k=>get('plans',k)})[type]?.(id);
const tabs=()=>{
  const other=liveTasks().filter(isPaused);
  const choices={open:['待办',openTasks()],done:['已完成',finished()],late:['逾期',liveTasks().filter(late)]};
  if(other.length||v.tab==='other')choices.other=['其他',other];
  for(const row of Object.values(choices))row[1]=row[1].filter(matchesTask);
  return choices;
};
const events=()=>liveSlots().filter(s=>s.date===v.date).sort((a,b)=>a.start.localeCompare(b.start));
const notes=()=>[...d.notes].sort((a,b)=>Number(v.pinned.has(b.id))-Number(v.pinned.has(a.id))||(b.date||'').localeCompare(a.date||''));
const feedbacks=()=>d.feedback.filter(f=>!f.resolved);
const projectTasks=id=>liveTasks().filter(t=>t.projectId===id);
const completion=p=>p.total?fraction(p.done,p.total)+'%':'未拆分';
const icoForProject=p=>['bolt','folder','book','life','records','goal','nav','tag'][(Number(p.mark)-1)%8]||'projects';
const clear=()=>{closeTaskMore();$('panel').close();$('panel').replaceChildren();v.trail=[];v.active=''};
let toastTimer,undoTask;
function say(message){
  undoTask=null;
  $('message').textContent=message;
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>$('message').textContent='',2600);
}
function taskMore(t,header=false){
  const title=header?'任务更多操作':'更多操作，'+t.title;
  return `<button type="button" class="icon task-more" data-key="taskMore:${t.id}" aria-label="${h(title)}" title="${h(title)}" aria-haspopup="menu" aria-expanded="false">${glyph('more',header?18:15)}</button>`;
}
let moreSession;
function closeTaskMore(){moreSession?.abort();moreSession=null}
function showTaskMore(id,trigger){
  const wasOpen=trigger.getAttribute('aria-expanded')==='true';
  closeTaskMore();closeStates();
  if(wasOpen||bin.has(id))return;
  moreSession=new AbortController();
  const {signal}=moreSession;
  const pop=document.createElement('div');
  pop.id='taskOptions';pop.popover='manual';pop.setAttribute('role','menu');
  pop.setAttribute('aria-label','任务更多操作');
  const option=(action,label,symbol,cls='')=>btn(action,label,symbol,cls,'role="menuitem" tabindex="-1"');
  pop.innerHTML=(trigger.closest('header')?'':option('t:'+id,'任务详情','peek')+option('edit:t:'+id,'编辑','pencil'))+
    option('trashTask:'+id,'移到回收站','trash','bin-danger');
  (trigger.closest('dialog')||document.body).append(pop);
  trigger.setAttribute('aria-expanded','true');
  signal.addEventListener('abort',()=>{pop.remove();trigger.setAttribute('aria-expanded','false')});
  pop.showPopover();
  const pos=trigger.getBoundingClientRect(),pad=7;
  pop.style.left=Math.max(pad,Math.min(innerWidth-pop.offsetWidth-pad,pos.right-pop.offsetWidth))+'px';
  pop.style.top=Math.max(pad,pos.bottom+pop.offsetHeight+pad+4<=innerHeight?pos.bottom+4:pos.top-4-pop.offsetHeight)+'px';
  const items=[...pop.querySelectorAll('button')];
  items[0].focus({preventScroll:true});
  pop.addEventListener('keydown',e=>{
    if(e.key==='Escape'||e.key==='Tab'){
      if(e.key==='Escape')e.preventDefault();
      e.stopPropagation();closeTaskMore();trigger.focus({preventScroll:true});return;
    }
    if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
    e.preventDefault();
    const index=items.indexOf(document.activeElement);
    items[e.key==='Home'?0:e.key==='End'?items.length-1:(index+(e.key==='ArrowUp'?-1:1)+items.length)%items.length].focus();
  });
  document.addEventListener('pointerdown',e=>{if(!trigger.contains(e.target)&&!pop.contains(e.target))closeTaskMore()},{signal,capture:true});
  window.addEventListener('resize',closeTaskMore,{signal});
  document.addEventListener('scroll',e=>{if(!pop.contains(e.target))closeTaskMore()},{signal,capture:true});
}
function trashConfirm(id){
  const t=task(id),p=project(t.projectId),time=booking(id);
  const feedbackCount=d.feedback.filter(f=>f.link===id).length;
  openPanel('移到回收站',`<h3>${h(t.title)}</h3>
    <p>任务将从清单、搜索和${p?'「'+h(p.title)+'」的进度统计':'当日统计'}中移出。${p?.nextId===id?'项目下一项将重新匹配。':''}</p>
    ${time?`<p>${short(time.date)}　${time.start} 至 ${time.end} 的日程会暂时隐藏，释放这段时间。</p>`:''}
    ${focus.id===id?'<p>专注将暂停。已用时间会保留，恢复后可以继续。</p>':''}
    <small>保留原状态、标记、关联资料${feedbackCount?'和 '+feedbackCount+' 条反馈':''}。可在菜单的回收站恢复。</small>
    <footer>${btn(v.trail.length?'back':'close','取消')}${btn('moveToTrash:'+id,'移到回收站','trash','bin-confirm')}</footer>`,{focus:'footer button'});
}
function moveToTrash(id){
  const t=task(id);if(!t||bin.has(id))return;
  const p=project(t.projectId),record={wasNext:p?.nextId===id};
  if(focus.id===id){
    if(focusActive())d.live?.timer('stop',id);
    focus.parked.set(id,elapsedMs());
    focus.id=null;focus.since=null;focus.ms=0;
  }
  bin.set(id,record);t.trashedAt=new Date().toISOString();
  if(v.detail===id)v.detail='';
  d.sync();record.replacement=p?.nextId;
  if(!tabs()[v.tab]?.[1].length)v.tab='open';
  clear();render();
  clearTimeout(toastTimer);
  // The live projection omits trashed rows. Keep only the item referenced
  // by this short-lived undo button so the writer can restore its original ID.
  if(d.live)undoTask=t;
  $('message').innerHTML=`<span>已移到回收站</span>${btn('restoreTask:'+id,'撤销')}`;
  toastTimer=setTimeout(()=>{undoTask=null;$('message').replaceChildren()},8500);
}
function trashPage(only){
  if(d.live){clear();return d.live.openPage('trash')}
  const ids=[...bin.keys()].reverse().filter(id=>task(id)&&(!only||id===only));
  const rows=ids.map(id=>{
    const t=task(id),slot=booking(id);
    return `<div class="bin-row"><div><b>${h(t.title)}</b><small>${h(titleOf(t.projectId))}　${stateOf(t)[1]}　${short(t.date)} ${slot?.start||''}</small></div>
      ${btn('restoreTask:'+id,'恢复','repeat','sublink','aria-label="恢复 '+h(t.title)+'"')}</div>`;
  }).join('');
  openPanel('回收站',rows?'<small>恢复会带回原任务、关联内容和保留的日程。</small>'+rows:empty('回收站为空'));
}
function conflictingBooking(id){
  return d.slots.find(s=>s.taskId===id&&conflict(s.date,s.start,s.end,s.id));
}
function restoreConflict(id,stage){
  const t=task(id),slot=conflictingBooking(id);
  const resume=stage?'resumeBoth:'+id+':'+stage:'restoreBoth:'+id;
  openPanel('恢复后有日程重叠',`<h3>${h(t.title)}</h3>
    <p>${short(slot.date)}　${slot.start} 至 ${slot.end} 已有其他安排。继续恢复会同时保留两个时段。</p>
    <footer>${btn(v.trail.length?'back':'close','取消')}${btn(resume,'仍然恢复','','solid')}</footer>`,{focus:'footer button'});
}
function restoreTask(id,allowOverlap=false){
  if(d.live&&undoTask?.id===id&&!task(id)){
    d.tasks.push(undoTask);
    bin.set(id,{});
  }
  const record=bin.get(id);if(!record)return d.live?.openPage('trash');
  if(!task(id))return trashPage(id);
  const t=task(id),p=project(t.projectId);
  if(!allowOverlap&&t.state!=='已取消'&&conflictingBooking(id))return openPage('restoreConflict:'+id);
  bin.delete(id);delete t.trashedAt;
  if(d.live&&allowOverlap)t.allowOverlap=true;
  if(!d.live&&record.wasNext&&p&&p.nextId===record.replacement)p.nextId=id;
  d.sync();v.date=keyDate(t)||v.date;resetFilters();
  v.tab=t.done?'done':isPaused(t)?'other':'open';
  showUpdate('todos','t:'+id,'已恢复「'+t.title+'」');
}
function menu(transaction=false,drawer=false){
  const nav=(action,name,icon,amount='')=>`<button type="button" class="nav-row" data-key="${action}" ${action==='today'?'aria-current="page"':''}>${glyph(icon,16)} ${name} <small>${amount}</small></button>`;
  return `${drawer?'':`<div class="brand">${glyph('today',22)}日常工作台</div>`}${btn('add:t','快速记录','plus','solid')}
    <h3>${transaction?'事务':'总台'}操作</h3>
    ${transaction?nav('filter','筛选事务','settings')+nav('tab:late','逾期事务','clock',liveTasks().filter(late).length)+nav('list:inbox','反馈收件箱','feedback',feedbacks().length):nav('filter','任务筛选与排序','settings')}
    ${nav('layout','分区布局','layout')}${nav('theme','本模板外观','theme')}
    <h3>工作</h3>
    ${nav('today','今天','home')}${nav('list:todos','任务','jobs',liveTasks().filter(actionable).length)}
    ${nav('list:agenda','计划与日历','calendar')}${nav('list:progress','项目','projects',d.projects.length)}
    ${nav('goals','目标与规划','goal')}
    <h3>收集与回顾</h3>
    ${nav('library','阅读与笔记','records')}${transaction?'':nav('list:inbox','反馈','feedback',feedbacks().length)}
    ${nav('review','复盘','review')}
    <h3>工作区</h3>
    ${nav('search','全部资料库','database')}
    ${nav('trash','回收站','trash',bin.size||'')}`;
}
function toolbar(){
  const keys={home:'today',tasks:'list:todos',projects:'list:progress',calendar:'list:agenda',notes:'library'};
  return `<div class="mobile-top">
    ${menuToggle(digest?'事务':'总台','data-key="menu"','icon')}
    <nav class="template-tabs" aria-label="主要页面">
      ${templateTabs(key=>`data-key="${keys[key]}"`)}
    </nav></div>
    <div class="desktop-top">${tool('menu','toggle','切换侧栏','',17)}<b>今天</b><span class="sample">${d.live?'个人工作区':'示例工作区'}</span></div>
    <button type="button" class="search" data-key="search" aria-label="搜索">${glyph('search',15)}<span>搜索任务、项目或资料</span><kbd>Ctrl K</kbd></button>
    ${btn('assistant','工作台助手','sparkles','assistant','aria-label="工作台助手"')}`;
}
function week(){
  const first=shift(v.date,-((local(v.date).getDay()+6)%7));
  return `<div class="week" role="group" aria-label="本周日期">${Array.from({length:7},(_,i)=>{
    const date=shift(first,i);
    const list=liveTasks().filter(t=>onDay(t,date)&&!isPaused(t));
    const info=list.filter(t=>!t.done).length+' 项待办，'+list.filter(t=>t.done).length+' 项已完成';
    return `<button type="button" data-key="day:${date}" aria-label="${short(date)} 星期${weekday(date)}，${info}" title="${info}" aria-pressed="${v.date===date}">
      <span>周${weekday(date)}</span><b>${local(date).getDate()}</b>
      <span class="marks">${[...new Set(list.map(t=>t.projectId))].slice(0,3).map(dot).join('')}</span></button>`;
  }).join('')}</div>`;
}
function header(){
  const dt=local(v.date);
  return `<div class="day-title"><h1>${dateLabel(v.date)}</h1><span>${dt.getMonth()+1}月${dt.getDate()}日，星期${weekday(v.date)}</span>
    ${tool('prev','left','前一天')}${tool('next','chevron','后一天')}
    ${v.date!==d.today?btn('today','今天','','jump'):''}
    <div class="tools">${tool('layout','settings','调整布局','bordered')}${tool('theme','theme','本模板外观','bordered')}
    ${btn('add:t','添加任务','plus','solid new','aria-label="添加任务"')}</div>
  </div>${week()}`;
}

const compactName=id=>titleOf(id,'独立').split(' · ')[0];
const chosen=(value,current)=>value===current?' selected':'';
function projectsSelect(id,extra=''){
  return `<select name="project" aria-label="所属项目" ${extra}><option value="">独立</option>${d.projects.map(p=>`<option value="${p.id}"${chosen(p.id,id)}>${h(p.title)}</option>`).join('')}</select>`;
}
function capture(){
  return `<form id="capture" class="capture" autocomplete="off">
    ${glyph('plus',15)}<input name="title" required pattern=".*\\S.*" maxlength="100" aria-label="快速记录内容" value="${h(v.capture)}" placeholder="${digest?'记下任务、笔记或反馈…':'快速添加任务…'}">
    <select name="type" aria-label="记录类型">
      ${Object.entries({task:'任务',note:'笔记',feedback:'反馈'}).map(([k,label])=>`<option value="${k}"${chosen(k,v.type)}>${label}</option>`).join('')}
    </select>${projectsSelect(v.pid)}
    <button type="submit" aria-label="保存快速记录" title="保存快速记录">${glyph('arrow',15)}</button>
  </form>`;
}
const clockAt=()=>d.live?slotClock(d.live.now()):'10:45';
const now=(event,time=clockAt())=>!focus.id&&v.date===d.today&&event.start<=time&&event.end>time&&!event.done&&!isPaused(task(event.taskId)||{});
function rulerScale(list,minutes){
  const hour=Math.floor(minutes/60);
  const start=Math.min(8*60,hour*60,...list.map(item=>Math.floor(hm(item.start)/60)*60));
  const end=Math.max(21*60,(hour+1)*60,...list.map(item=>Math.ceil(hm(item.end)/60)*60));
  return {start,end,pos:time=>100*(hm(time)-start)/(end-start)};
}
const rulerTicks=({start,end})=>Array.from({length:(end-start)/60+1},(_,i)=>
  `<i>${i%2===0?String(start/60+i).padStart(2,'0'):''}</i>`).join('');
function ruler(){
  const list=events(),{byId,busy}=timeLanes(list);
  const depth=Math.max(1,...Array.from(byId.values(),item=>item.count));
  // A single appointment keeps its original thickness. Allocate extra rows
  // only inside groups that intersect, keeping a gap even for like colours.
  const track=depth>1?` data-lanes="${depth}" style="--lanes:${depth}"`:'';
  const time=clockAt(),axis=rulerScale(list,v.date===d.today?hm(time):12*60),{pos}=axis;
  const slice=ev=>{
    const group=byId.get(ev.id),layered=group?.count>1;
    const ref=layered?` data-ruler-slot="${h(ev.id)}"`:'';
    const offset=layered?`--slot-offset:${group.lane-(group.count-1)/2};`:'';
    return `<i class="slice"${ref} style="${offset}left:${pos(ev.start)}%;width:${pos(ev.end)-pos(ev.start)}%;--tone:${ev.done?'#a5b0c3':shade(ev.projectId)}"></i>`;
  };
  return `<button type="button" class="ruler" aria-label="查看当日日程" data-key="list:agenda">
    <span class="label">${glyph('clock',14)}已排 ${duration(busy)}</span>
    <span class="track"${track}><span class="ticks">${rulerTicks(axis)}</span>
      ${list.map(slice).join('')}
      ${v.date===d.today?`<i class="needle" style="left:${pos(time)}%"></i>`:''}
    </span><span class="stamp">${v.date===d.today?(d.live?'':'示例 ')+time:short(v.date)}</span></button>`;
}
// Use the agenda's workspace clock. A minute change must not remount the
// task list, a focused input, the active drag source or an open editor.
function syncRuler(minutes,time){
  const bar=$('surface').querySelector('.ruler'),needle=bar?.querySelector('.needle');
  if(!needle)return;
  const stamp=bar.querySelector('.stamp');
  if(stamp.textContent===time)return;
  const list=events(),axis=rulerScale(list,minutes),previous=rulerScale(list,hm(stamp.textContent));
  if(axis.start!==previous.start||axis.end!==previous.end){
    bar.querySelector('.ticks').innerHTML=rulerTicks(axis);
    bar.querySelectorAll('.slice').forEach((slice,i)=>{
      const ev=list[i];
      slice.style.left=axis.pos(ev.start)+'%';
      slice.style.width=(axis.pos(ev.end)-axis.pos(ev.start))+'%';
    });
  }
  needle.style.left=axis.pos(time)+'%';
  stamp.textContent=time;
}
if(d.live)window.addEventListener('desk:agenda-clock',({detail})=>{
  if(detail?.day!==v.date||v.date!==d.today)return;
  const {minutes}=detail;
  if(!Number.isInteger(minutes)||minutes<0||minutes>=1440)return;
  const time=slotClock(minutes);
  if(!digest)syncRuler(minutes,time);
  let resized;
  for(const row of document.querySelectorAll('[data-desk-agenda] .event[data-row]:not(.focus-entry)')){
    const entry=slot(row.dataset.row.slice(2));
    if(!entry)continue;
    const active=now(entry,time);
    if(active===row.classList.contains('current'))continue;
    row.classList.toggle('current',active);
    if(digest)resized??=row.closest('.agenda-scroll');
    if(!entry.google)row.querySelector('.event-link small').innerHTML=eventCaption(entry,active);
  }
  if(resized)sizeAgendaWindow(resized);
});
function check(t){
  if(isPaused(t))return `<button type="button" class="check" data-key="t:${t.id}" aria-label="查看${t.state}任务 ${h(t.title)}" title="${t.state}">${stateIcon(stateOf(t))}</button>`;
  return `<button type="button" class="check ${t.state==='进行中'?'busy':''}" data-key="check:${t.id}" role="checkbox" aria-checked="${t.done}" aria-label="${h(t.title)}" title="${t.done?'重新打开':'完成'}"><i>${t.done?glyph('check',12):''}</i></button>`;
}
const projectButton=(id,cls='')=>id?`<button type="button" class="project-tag ${cls}" title="${h(titleOf(id))}" data-key="p:${id}">${dot(id)}<span>${h(compactName(id))}</span></button>`:'<small class="project-tag">独立</small>';
const titleButton=(action,name,cls='',extra='')=>`<button type="button" data-key="${action}" class="row-title ${cls}" title="${h(name)}"><span>${h(name)}</span>${extra}</button>`;
function taskRow(t,flat=false) {
  // Colour marks a deadline only: red when overdue, amber when due today. A
  // planned date or a clock time stays neutral, with a dot when due today.
  const tint=late(t)?'red':t.due===d.today&&!t.done&&t.state!=='已取消'?'soon':'';
  const shown=d.live&&onDay(t,v.date)?v.date:keyDate(t);
  const time=taskTime(t),date=late(t)?short(t.due):time||estimateText(t);
  const badges=Object.entries(markers).filter(([key])=>t[key]).map(([,m])=>
    `<span class="${m.badge}" role="img" aria-label="${m.name}" title="${m.name}">${glyph(m.icon,13)}</span>`);
  const badge=badges.length?`<span class="task-marks">${badges.join('')}</span>`:'';
  const mode=flat?'flat':digest?'flow':'grid';
  const action=focusButton(t.id,true);
  const expanded=mode==='flow'&&v.detail===t.id;
  const quick=expanded?`<div class="inline-detail" id="detail-${t.id}">
    <div>${h(t.note||'暂无任务说明')}</div>
    <small>${stateOf(t)[1]}　预计 ${estimateText(t,' 分钟')}　${t.due?'截止 '+short(t.due):'未设截止日期'}</small>
    <div class="inline-actions">
      ${btn('t:'+t.id,'任务详情','peek')}
      ${d.feedback.filter(f=>f.link===t.id).map(f=>btn('f:'+f.id,'来源反馈','feedback')).join('')}
      ${actionable(t)&&!booking(t.id)?btn('slot:'+t.id,'安排时间','calendar'):''}
      ${t.projectId?btn('p:'+t.projectId,'查看项目','projects'):''}
      ${actionable(t)&&t.projectId&&project(t.projectId)?.nextId!==t.id?btn('promote:'+t.id,'设为下一项','flag'):''}
    </div></div>`:'';
  const movable=actionable(t)&&!bin.has(t.id);
  return `<div class="task-row ${mode} ${t.done?'done':''} ${t.state==='进行中'?'doing':''}" data-row="t:${t.id}"
    ${movable?`draggable="true" data-desk-task="${t.id}" title="拖入日程，或按 Alt + Enter 安排"`:''}>
    ${check(t)}${mode==='flow'?`<button type="button" class="row-title" data-key="step:${t.id}" aria-expanded="${expanded}" title="${h(t.title)}"><span>${h(t.title)}</span>${badge}</button>`:titleButton('t:'+t.id,t.title,'',badge)}
    ${!flat?projectButton(t.projectId):''}
    ${!flat?`<button type="button" class="status row-status ${stateOf(t)[0]==='question'?'wait':''}" data-key="rowState:${t.id}" ${stageAttributes(t)}>${stateOf(t)[1]}</button>`:''}
    <small class="when ${flat&&!isPaused(t)&&shown===t.due?tint:''}" title="${t.due?'截止 '+short(t.due):'未设截止日'}">${flat?(isPaused(t)?t.state:dateLabel(shown)):`<span class="compact-when ${late(t)?'red':tint?'due-today':''}">${date}</span><span class="wide-when">${time||'未排'}</span>`}</small>
    ${!flat?`<small class="wide-data">${estimateText(t)}</small><small class="wide-data ${tint}">${t.due?short(t.due):'未定'}</small>`:''}
    <div class="task-tools">${!flat&&actionable(t)?action:''}${taskMore(t)}</div>
    ${quick}
  </div>`;
}
const sortLabels={default:'原顺序',project:'项目 · 升序','project-desc':'项目 · 降序',status:'状态 · 升序','status-desc':'状态 · 降序',time:'开始时间',priority:'优先级',due:'截止日'};
const projectNames=new Intl.Collator('zh-CN-u-co-pinyin',{numeric:true,sensitivity:'base'});
const handOrders=new Map(),sectionOrders=new Map();
const handKey=()=>v.date+':'+v.tab;
const digestLanes=[['active','进行中','running'],['todo','接下来','upcoming'],['question','待澄清','waiting']];
const digestManual=new Set();
const digestGrouped=()=>digest&&v.tab==='open'&&v.sort==='default'&&!digestManual.has(handKey());
const digestRank=t=>digestLanes.findIndex(([code])=>code===stateOf(t)[0]);
function taskList(){
  const positions=handOrders.get(handKey());
  let tasks=[...tabs()[v.tab][1]];
  if(positions)tasks.sort((a,b)=>(positions.get(a.id)??Infinity)-(positions.get(b.id)??Infinity));
  const [key,reverse]=v.sort.split('-'),direction=reverse?-1:1;
  if(key==='project')tasks.sort((a,b)=>{
    const x=project(a.projectId),y=project(b.projectId);
    if(!x||!y)return Number(!x)-Number(!y);
    return direction*projectNames.compare(x.title,y.title);
  });
  if(key==='status')tasks.sort((a,b)=>direction*(statuses.indexOf(stateOf(a))-statuses.indexOf(stateOf(b))));
  if(v.sort==='time')tasks=[...tasks].sort((a,b)=>(taskTime(a)||'99').localeCompare(taskTime(b)||'99'));
  if(v.sort==='priority')tasks=[...tasks].sort((a,b)=>b.priority-a.priority);
  if(v.sort==='due')tasks=[...tasks].sort((a,b)=>(a.due||'z').localeCompare(b.due||'z'));
  return tasks;
}
function moveTaskRow(id,near,after){
  const list=taskList();
  // A scrollable lane can accept moves across the old window boundary.
  if(digestGrouped())list.sort((a,b)=>digestRank(a)-digestRank(b));
  const rows=list.map(t=>t.id);
  if(id===near||!rows.includes(id)||!rows.includes(near))return;
  rows.splice(rows.indexOf(id),1);
  rows.splice(rows.indexOf(near)+Number(after),0,id);
  if(digest&&v.tab==='open'){
    const ranks=rows.map(key=>digestRank(task(key)));
    if(ranks.some((rank,i)=>i&&rank<ranks[i-1]))digestManual.add(handKey());
    else digestManual.delete(handKey());
  }
  const old=handOrders.get(handKey());
  const ids=d.tasks.map(t=>t.id);
  if(old)ids.sort((a,b)=>(old.get(a)??Infinity)-(old.get(b)??Infinity));
  const set=new Set(rows);let cursor=0;
  const merged=ids.map(x=>set.has(x)?rows[cursor++]:x);
  handOrders.set(handKey(),new Map(merged.map((x,i)=>[x,i])));
  v.sort='default';render();
  $('surface').querySelector(`[data-row="t:${id}"] .row-title`)?.focus({preventScroll:true});
  say('已调整任务顺序');
}
const nextSort=(sort,key)=>sort===key?key+'-desc':sort===key+'-desc'?'default':key;
const sortHints={
  project:'按中文项目名称排列，独立任务始终在最后',status:statuses.map(x=>x[1]).join('、'),
  state:'按项目状态排列',done:'按已完成的任务项数排列',
  progress:'按任务完成比例排列，未拆分的项目排在最后',due:'按项目截止日期排列，未设日期的项目排在最后'
};
function sortColumn(key,label,action='sort'){
  const sort=v[action];
  const active=sort===key?'ascending':sort===key+'-desc'?'descending':'none';
  const next=active==='none'?'升序':active==='ascending'?'降序':'恢复原顺序';
  return `<span role="columnheader" aria-sort="${active}"><button class="sort-column" type="button" data-key="${action}:${key}" aria-label="${action==='projectSort'?'项目':''}${label}排序，点击${next}" title="${sortHints[key]}。点击${next}">
    ${label}<svg width="11" height="14" viewBox="0 0 11 14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M2 5l3.5-3L9 5"/><path d="M2 9l3.5 3L9 9"/></svg></button></span>`;
}
function taskHead(){
  return `<div class="tabs">${Object.entries(tabs()).map(([key,[label,tasks]])=>`<button type="button" data-key="tab:${key}" aria-label="${label} ${tasks.length}" ${key==='other'?'title="暂缓、以后再做与已取消"':''} aria-pressed="${key===v.tab}">${label}${badge(tasks.length)}</button>`).join('')}</div>
    <div class="tools">${digest?options('task-order',v.sort,Object.fromEntries(Object.entries(sortLabels).map(([k,s])=>[k,k==='default'?'排序':s.replace(' · 升序',' ↑').replace(' · 降序',' ↓')])),'任务排序'):''}${tool('filter','settings','任务筛选与排序',v.filter||v.marker!=='all'||v.sort!=='default'?'active':'')}
      ${tool('list:todos','expand','全部任务')}</div>`;
}
function manualOrder(key,list){
  const idx=sectionOrders.get(key);
  return idx?[...list].sort((a,b)=>(idx.get(a.id)??Infinity)-(idx.get(b.id)??Infinity)):list;
}
function sectionList(key,items,row,head=''){
  const limit=v.layout.rows[key],ordered=manualOrder(key,items);
  const [field,reverse]=v.projectSort.split('-');
  const list=key==='progress'&&field!=='default'?sortProjects(ordered,field,reverse?-1:1):ordered;
  const content=head+list.map(item=>row(item)).join('');
  if(list.length<=limit)return content;
  return `<div class="record-window" role="region" tabindex="0" data-section="${key}" data-limit="${limit}"
    aria-label="${partNames[key]}，共 ${list.length} 项，可上下滚动">${content}</div>`;
}
// Use the actual end of the configured rows. Feedback can wrap and Digest
// uses a second line for the next action. Both change as the splitter moves.
const sectionOffsets=new Map();
function rememberSection(list){
  // Hidden layout frames report a zero scroll position during a live update.
  if(list.clientHeight)sectionOffsets.set(list.dataset.section,list.scrollTop);
}
function sizeRecordWindow(list){
  const rows=list.querySelectorAll('[data-row]'),height=rows[Number(list.dataset.limit)]?.offsetTop;
  if(!height||list.style.maxHeight===height+'px')return;
  list.style.maxHeight=height+'px';
  list.scrollTop=sectionOffsets.get(list.dataset.section)||0;
}
const sectionObserver=new ResizeObserver(entries=>{
  for(const list of new Set(entries.map(e=>e.target.closest('.record-window')))){
    if(list?.isConnected)sizeRecordWindow(list);
  }
});
function bindRecordWindows(){
  for(const list of $('columns').querySelectorAll('.record-window')){
    sizeRecordWindow(list);
    list.addEventListener('scroll',()=>rememberSection(list),{passive:true});
    for(const row of [...list.querySelectorAll('[data-row]')].slice(0,Number(list.dataset.limit)))sectionObserver.observe(row);
  }
}
function empty(text){return `<div class="empty">${h(text)}</div>`}
function todoContent(){
  const tasks=taskList(),total=rowsForDate().length,done=finished().length;
  let html='';
  if(v.filter||v.marker!=='all'||v.sort!=='default'&&(digest||!['project','status'].includes(v.sort.split('-')[0]))){
    const summary=[v.filter?compactName(v.filter):'全部项目',v.marker==='all'?'':filterNames[v.marker],
      v.sort==='default'?'':sortLabels[v.sort]].filter(Boolean).join('　');
    html=`<div class="filtered">${btn('unfilter',summary,'x','','title="清除筛选与排序"')}</div>`;
  }
  const lane=rows=>digest?digestWindow(rows,tasks.length,v.layout.rows.todos):`<div class="todo-scroll" role="region" tabindex="0" aria-label="${tabs()[v.tab][0]} · 共 ${tasks.length} 项" style="--visible-tasks:${v.layout.rows.todos}" data-view="${h([v.date,v.tab,v.filter,v.sort,v.marker].join('/'))}">${rows}</div>`;
  if(v.tab==='other'&&v.sort==='default'){
    html+=lane(['暂缓','以后再做','已取消'].map(name=>{
      const group=tasks.filter(t=>t.state===name);
      return group.length?sub(name)+group.map(t=>taskRow(t,!digest)).join(''):'';
    }).join(''));
  }else if(digestGrouped()){
    const group=(label,rows,key)=>rows.length?`<div class="lane ${key}">${label}<small>${rows.length}</small></div>${rows.map(t=>taskRow(t)).join('')}`:'';
    html+=lane(digestLanes.map(([code,label,key])=>group(label,tasks.filter(t=>stateOf(t)[0]===code),key)).join(''));
  }else if(tasks.length){
    if(digest&&v.tab==='open'&&v.sort==='default')html+=`<div class="numbers">手动顺序${btn('regroup','按状态分组','list','minor')}</div>`;
    if(!digest)html+=`<div class="column-names" role="row"><span role="columnheader">任务</span>${sortColumn('project','项目')}${sortColumn('status','状态')}<span role="columnheader"><b class="compact-when">时刻 / 预计</b><b class="wide-when">时刻</b></span><span class="wide-data">预计</span><span class="wide-data">截止</span></div>`;
    html+=lane(tasks.map(t=>taskRow(t)).join(''));
  }
  if(!tasks.length)html+=empty(v.filter||v.marker!=='all'?'当前筛选无任务':v.tab==='open'?'没有待办任务':v.tab==='late'?'没有逾期任务':v.tab==='other'?'暂无暂缓、以后再做或已取消的任务':'暂无完成项');
  if(!digest)html+=capture();
  return html+`<div class="numbers"><span>${glyph('today',13)} 当天完成 ${done}/${total}</span>${meter(done,total)}
    ${btn('list:current',tasks.length>v.layout.rows.todos?'可滚动 · 共 '+tasks.length+' 项':'查看清单','', 'minor')}</div>`;
}
function projectRow(p,forceCompact=false){
  const full=digest&&!forceCompact;
  const next=p.next?.trim(),target=next&&p.nextId?'t:'+p.nextId:'p:'+p.id;
  return `<div class="project-row ${full?'two':''}" data-row="p:${p.id}" ${accent(p.id)}>
    <button type="button" class="project-name" data-key="p:${p.id}" title="${h(p.title)}">
      <i>${glyph(icoForProject(p),full?16:14)}</i><span>${h(p.title)}</span>
    </button>
    ${full?`<button type="button" class="next-action" data-key="${target}">${next?glyph('arrow',12):''}<span>${h(next||'未指定下一项')}</span></button>`:`<small class="status ${p.state==='等待'?'wait':''}">${p.state}</small>${titleButton(target,next||'尚未指定','wide-next')}`}
    <small class="fraction">${p.total?p.done+'/'+p.total:'—'}</small>
    <span class="ratio">${p.total?meter(p.done,p.total,p.id):''}<small>${completion(p)}</small></span>
    ${!full?`<small class="due">${short(p.due)}</small>`:''}
  </div>`;
}
function progressContent(){
  const labels=digest?'':`<div class="p-labels" role="row"><span role="columnheader">项目</span>
    ${sortColumn('state','状态','projectSort')}<span role="columnheader" class="wide-next">下一项</span>
    ${sortColumn('done','完成','projectSort')}${sortColumn('progress','进度','projectSort')}
    ${sortColumn('due','截止','projectSort')}</div>`;
  return sectionList('progress',d.projects,projectRow,labels);
}
function slotHandle(event){
  if(!event)return '';
  if(event.google||event.done||event.taskId&&(!actionable(task(event.taskId))||bin.has(event.taskId))){
    return `data-desk-locked="${event.start}"`;
  }
  return `draggable="true" data-desk-slot="${event.id}" title="拖动调整时段，或按 Alt + Enter 编辑"`;
}
function focusEntry(event){
  const item=task(focus.id);
  if(!item)return '';
  const when=event?(event.date===v.date?event.start:short(event.date)):'临时';
  const label=event?short(event.date)+' '+event.start+' – '+event.end:'临时专注，未加入日程';
  return `<div class="event focus-entry ${focusActive()?'':'resting'}" data-focus-id="${item.id}" ${slotHandle(event)}
    ${event?'data-row="s:'+event.id+'"':'data-temporary="true"'}>
    ${event?btn('s:'+event.id,when,'','event-time','title="'+label+'" aria-label="查看日程 '+label+'"'):`<time title="${label}">临时</time>`}
    <button type="button" class="event-link" data-key="t:${item.id}" title="${h(item.title)}　${label}">
      <span>${h(item.title)}</span>
      <small>${glyph(focusActive()?'timer':'pause',13)}${focusLabel()} <b data-focus-clock>${clockText(elapsedMs())}</b></small>
    </button></div>`;
}
function eventCaption(t,active){
  const label=t.google?'Google':active?d.live?'当前时段':'示例时刻':t.done?'已完成':
    `<span class="short-span">${t.end}</span><span class="full-span">${hm(t.end)-hm(t.start)} 分</span>`;
  return `<span class="full-span">${t.start} – ${t.end}　</span>${label}`;
}
function eventRow(t){
  if(focus.id&&t.taskId===focus.id&&booking(focus.id)===t)return focusEntry(t);
  const active=now(t);
  return `<div data-row="s:${t.id}" class="event ${t.done?'done':''} ${active?'current':''}" ${accent(t.projectId)} ${slotHandle(t)}>
    <time>${t.start}</time>
    <button type="button" class="event-link" data-key="s:${t.id}" title="${h(t.title)}　${t.start} – ${t.end}">
      <span>${h(t.title)}</span>
      <small>${eventCaption(t,active)}</small>
    </button></div>`;
}
function agendaRows(list,limit=list.length){
  const bound=focus.id&&booking(focus.id);
  // A cross-day reference or a temporary focus row never contributes to
  // the selected day's reserved time, slot count or collision checks.
  const extra=focus.id&&!list.includes(bound)?focusEntry(bound):'';
  const rows=extra+list.map(eventRow).join('');
  // The clock attaches to the nearest section. Keep it in the scrollable
  // coordinate system with the appointments, outside the header and footer.
  if(list.length>limit)return `<section class="placement-area agenda-scroll" data-desk-agenda="${v.date}"
    tabindex="0" aria-label="日程 · 共 ${list.length} 个时段，可上下滚动" style="--visible-slots:${limit}">${rows}</section>`;
  return `<div class="placement-area" data-desk-agenda="${v.date}">${rows||empty('将待办拖到这里安排时间')}</div>`;
}
function agendaContent(){
  const list=events(),limit=v.layout.rows.agenda,scroll=list.length>limit;
  const link=scroll?'可滚动 · 共 '+list.length+' 段':'查看日历';
  return `${agendaRows(list,limit)}
    <div class="numbers"><span>${glyph('timer',14)} ${digest?'已排 '+duration(timeLanes(list).busy):'完成 '+list.filter(t=>t.done).length+' / '+list.length+' 个时段'}</span>
    ${btn('list:agenda',link,'','minor',scroll?'title="查看日历"':'')}</div>`;
}
function inboxRow(f){
  const from=f.from||'未填来源';
  return `<div class="feed-row" data-row="f:${f.id}" ${accent(f.projectId)}>
    <button type="button" class="by" data-key="${f.projectId?'p:'+f.projectId:'f:'+f.id}" aria-label="${h(f.projectId?'查看项目 '+titleOf(f.projectId):'查看反馈')}" title="${h(from+' · '+titleOf(f.projectId,'反馈'))}">${h([...from][0])}</button>
    <button type="button" data-key="f:${f.id}" title="${h(f.title)}"><span>${h(f.title)}</span>
      ${digest?`<small><span>${h(from)}</span>${f.resolved?'已处理':f.status}　${short(f.date)}</small>`:''}</button>
    ${digest?tool(f.link?'t:'+f.link:'convert:'+f.id,bin.has(f.link)?'trash':f.link?'jobs':'plus',bin.has(f.link)?'关联任务在回收站':f.link?'已关联任务':'转为任务','',14):`<small class="${f.status==='待处理'?'pending':''}">${f.resolved?'已处理':f.status}</small>`}
  </div>`;
}
function noteRow(n){
  return `<div class="note-row" data-row="n:${n.id}" ${accent(n.projectId)}>
    ${tool('pin:'+n.id,v.pinned.has(n.id)?'pin':'note',v.pinned.has(n.id)?'取消置顶':'置顶笔记',v.pinned.has(n.id)?'pinned':'',14)}
    ${titleButton('n:'+n.id,n.title)}${n.projectId?projectButton(n.projectId):'<small>速记</small>'}<small>${dateLabel(n.date)}</small>
  </div>`;
}
function bookRow(b){
  return `<div class="book-row" data-row="b:${b.id}" ${accent(b.projectId)}>
    <button type="button" class="book-project" data-key="${b.projectId?'p:'+b.projectId:'b:'+b.id}" title="${h(titleOf(b.projectId,b.title))}" aria-label="${b.projectId?'查看项目 ':'查看书籍 '}${h(titleOf(b.projectId,b.title))}">${glyph('book',14)}</button>
    <button type="button" class="book-body" data-key="b:${b.id}">
      <span>${h(b.title)}</span><small>${b.page} / ${b.pages||'未填'}</small>
      ${meter(b.page,b.pages,b.projectId)}</button>${tool('read:'+b.id,'plus','更新页码')}
  </div>`;
}

function block(key){
  const folded=v.folded.has(key);
  const amount={progress:d.projects.length,notes:d.notes.length,agenda:events().length,inbox:feedbacks().length,shelf:d.books.length};
  const optional=({notes:'n',agenda:'s',inbox:'f'})[key];
  const actions=`<div class="tools">${optional?tool('add:'+optional,'plus','添加'+({n:'笔记',s:'日程',f:'反馈'})[optional]):''}
    ${btn('list:'+key,({progress:'全部项目',notes:'更多',agenda:'',inbox:'收件箱',shelf:'书架'})[key],'top','minor all','aria-label="全部'+partNames[key]+'"')}</div>`;
  const scroll=!folded&&key!=='agenda'&&amount[key]>v.layout.rows[key]?'<small class="scroll-hint">可滚动</small>':'';
  const header=key==='todos'?taskHead():`<button type="button" class="caption" data-key="fold:${key}" aria-expanded="${!folded}">${partNames[key]}${badge(amount[key])}${scroll}${glyph(folded?'chevron':'down',12)}</button>${actions}`;
  const content={todos:todoContent,progress:progressContent,agenda:agendaContent,
    inbox:()=>sectionList(key,feedbacks(),inboxRow)||empty('反馈均已处理'),
    notes:()=>sectionList(key,notes(),noteRow),
    shelf:()=>sectionList(key,d.books,bookRow)};
  return `<section class="zone ${key}" data-zone="${key}" aria-label="${partNames[key]}">
    <div class="zone-top">${header}</div>${!folded?content[key]():key==='agenda'&&focus.id?focusEntry(booking(focus.id)):''}</section>`;
}
function workarea(){
  const config=v.layout;
  const pane=side=>`<div class="lane-col ${side}">${config[side].filter(k=>!config.hidden.includes(k)||k==='agenda'&&focus.id).map(block).join('')}</div>`;
  return `<div id="columns" style="--ratio:${config.ratio}%">${pane('left')}
    <div id="splitter" role="separator" aria-label="调整左右分区" tabindex="0" aria-orientation="vertical" aria-valuenow="${config.ratio}" aria-valuemin="51" aria-valuemax="66"></div>
    ${pane('right')}</div>`;
}
function setupAtlasRows(savedView,offset){
  if(digest)bindDigestWindow($('surface'),[v.date,v.tab,v.filter,v.sort,v.marker]);
  const area=$('surface').querySelector('.todo-scroll');
  if(area&&area.dataset.view===savedView)area.scrollTop=offset;
  for(const row of $('columns').querySelectorAll('.project-row,.feed-row,.note-row,.book-row')){
    row.dataset.deskRef=row.dataset.row;row.draggable=true;
    row.title='拖动换序，或拖到日程安排时间';
  }
  for(const header of $('columns').querySelectorAll('.zone-top')){
    const handle=document.createElement('button');
    const key=header.parentElement.dataset.zone;
    handle.type='button';handle.className='zone-grip';handle.draggable=true;
    handle.dataset.transferZone=key;handle.dataset.key='layout';
    handle.title='拖动调整'+partNames[key]+'分区位置，点击调整布局';
    handle.setAttribute('aria-label',handle.title);handle.innerHTML=glyph('grip',15);
    header.prepend(handle);
  }
  for(const row of $('columns').querySelectorAll('[data-row][draggable="true"]')){
    const grip=document.createElement('span');
    grip.className='move-grip';grip.title=row.title;
    grip.setAttribute('aria-hidden','true');
    grip.innerHTML=glyph('grip',15);
    row.append(grip);
  }
}
function sizeAgendaWindow(list){
  // Each current appointment is 10 px taller in Digest, including overlaps.
  if(digest&&list)list.style.setProperty('--current-rows',Math.min(v.layout.rows.agenda,list.querySelectorAll('.event.current').length));
}
function render(notify=true){
  if(notify)d.live?.changed();
  const current=document.activeElement;
  const draft=d.live&&current.closest('#capture')?{name:current.name,start:current.selectionStart,end:current.selectionEnd}:null;
  const focused=document.activeElement.closest('[data-key]')?.dataset.key;
  const previous=$('surface').querySelector('.todo-scroll');
  const listView=previous?.dataset.view,offset=previous?.scrollTop;
  agendaWindow.capture();
  sectionObserver.disconnect();
  for(const list of $('surface').querySelectorAll('.record-window'))rememberSection(list);
  const pos=$('surface').scrollTop;
  $('desk').classList.toggle('side',v.side);
  $('rail').innerHTML=menu();
  $('top').innerHTML=toolbar();
  $('surface').innerHTML=header()+(digest?capture():ruler())+timebar()+workarea();
  refreshClocks();
  bindRecordWindows();
  $('surface').scrollTop=pos;
  setupAtlasRows(listView,offset);
  const agenda=$('columns').querySelector('.agenda-scroll');
  sizeAgendaWindow(agenda);
  const active=agenda?.querySelector('[data-focus-id]');
  agendaWindow.bind(agenda,{day:v.date,active,focusId:active?.dataset.focusId||''});
  if(focused)document.querySelector(`#desk [data-key="${focused}"]`)?.focus({preventScroll:true});
  if(draft){
    const input=$('capture')?.elements.namedItem(draft.name);
    input?.focus({preventScroll:true});
    if(input&&draft.start!=null)input.setSelectionRange(draft.start,draft.end);
  }
  const separator=$('splitter');
  separator.addEventListener('pointerdown',e=>{separator.setPointerCapture(e.pointerId)});
  separator.addEventListener('pointermove',e=>{
    if(!separator.hasPointerCapture(e.pointerId))return;
    const box=$('columns').getBoundingClientRect();
    resize(100*(e.clientX-box.left)/box.width);
  });
  separator.addEventListener('keydown',e=>{
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();resize(v.layout.ratio+(e.key==='ArrowRight'?1:-1))}
  });
}
function resize(value){
  v.layout.ratio=Math.max(51,Math.min(66,Math.round(value)));
  $('columns').style.setProperty('--ratio',v.layout.ratio+'%');
  $('splitter').setAttribute('aria-valuenow',v.layout.ratio);
}
function nextVisible(key='todos'){
  v.folded.delete(key);
  v.layout.hidden=v.layout.hidden.filter(k=>k!==key);
}
function showUpdate(key,id,message,created=false){
  // Only new captures get a position ahead of this list's manual order.
  // Edits keep their existing place, including when the list is filtered.
  if(created){
    const positions=key==='todos'?handOrders.get(handKey()):sectionOrders.get(key);
    if(positions)positions.set(id.slice(2),-positions.size-1);
  }
  nextVisible(key);
  clear();render();
  const item=document.querySelector(`#surface [data-row="${id}"]`);
  if(item){item.scrollIntoView({block:'nearest'});item.classList.add('recent')}
  say(message);
}
function elapsedMs(at=performance.now()){
  return focus.ms+(focusActive()?Math.max(0,at-focus.since):0);
}
function clockText(ms){
  const secs=Math.floor(ms/1000);
  return String(Math.floor(secs/60)).padStart(2,'0')+':'+String(secs%60).padStart(2,'0');
}
function focusButton(id,compact=false){
  const selected=id===focus.id,pausing=selected&&focusActive(),saved=focus.parked.has(id);
  const label=pausing?'暂停':selected||saved?'继续':'专注';
  const hint=saved?'继续上次专注 '+clockText(focus.parked.get(id)):label==='专注'?'开始专注':label+'专注';
  const icon=pausing?'pause':'play';
  return compact?tool('timer:'+id,icon,hint,'play'+(selected?' here':saved?' saved':''),13):
    btn('timer:'+id,label,icon,'','title="'+hint+'"');
}
function timebar(primary=true){
  if(!focus.id)return '';
  const item=task(focus.id);
  if(!item)return '';
  return `<div class="timebar ${focusActive()?'':'resting'}" data-focus-id="${focus.id}">
    <strong>${glyph(focusActive()?'timer':'pause',15)}${focusLabel()}</strong>
    ${titleButton('t:'+item.id,item.title)}
    <b ${primary?'id="watch"':''} data-focus-clock>${clockText(elapsedMs())}</b>
    ${tool('pause',focusActive()?'pause':'play',focusActive()?'暂停':'继续')}
    ${btn('end','结束专注')}</div>`;
}
let tick;
function refreshClocks(){
  clearTimeout(tick);
  if(!focus.id)return;
  const ms=elapsedMs(),label=clockText(ms);
  for(const el of document.querySelectorAll('[data-focus-clock]'))el.textContent=label;
  if(focusActive())tick=setTimeout(refreshClocks,Math.ceil(1000-ms%1000));
}
document.addEventListener('visibilitychange',refreshClocks);
function openPanel(title,html,opts={}){
  closeTaskMore();
  closeStates();
  const panel=$('panel');
  panel.className=opts.cls||'';
  panel.innerHTML=`<header>${v.trail.length?tool('back','left','返回上页'):''}<h2 id="panelTitle">${h(title)}</h2>${opts.task?taskMore(opts.task,true):''}${tool('close','x','关闭窗口','',18)}</header>
    <div class="panel-inner">${html}</div>`;
  if(!panel.open)panel.showModal();
  refreshClocks();
  panel.scrollTop=0;
  placeDialog(panel,!!opts.task);
  const target=opts.focus?panel.querySelector(opts.focus):null;
  (target||panel.querySelector('header button')).focus({preventScroll:true});
}
function options(name,current,values,label){
  return `<select name="${name}" aria-label="${label}">${Object.entries(values).map(([value,label])=>`<option value="${value}"${chosen(value,current)}>${label}</option>`).join('')}</select>`;
}
const formEnd=label=>`<footer>${btn(v.trail.length?'back':'close','取消')}<button class="solid">${label}</button></footer>`;
const sub=name=>`<h4>${h(name)}</h4>`;
const rows=(set,kind,meta=()=>false)=>set.map(item=>`<button type="button" class="record" data-key="${kind}:${item.id}">${dot(item.projectId||item.id)}
  <span>${h(item.title)}</span><small>${h(meta(item)||'')}</small>${glyph('chevron',13)}</button>`).join('');
function hierarchy(p){
  if(!p)return '';
  const plan=get('plans',p.planId);
  if(!plan)return '';
  const goal=get('goals',plan.goalId);
  return `<div class="crumbs">${goal?btn('g:'+goal.id,goal.title)+' '+glyph('chevron',11)+' ':''}${btn('l:'+plan.id,plan.title)}</div>`;
}
const activityHeading=p=>['任务动态',p.autoStamp].filter(Boolean).join(' · ');
function projectProgress(p){
  const due=p.due?'截止 '+short(p.due):'未设截止日期';
  if(!d.live||!p.autoProgress)return `<p>${h(p.progress||'尚未记录进展')}</p><small>${h(p.source)}　${due}</small>`;
  // Task activity is a read-only summary. Only the manual entry owns evidence.
  const manual=p.progress?`<p class="manual-progress"><small>${h(['手动进展',p.updated].filter(Boolean).join(' · '))}</small><br>${h(p.progress)}</p>`:'';
  const source=p.progress&&p.source?'依据　'+p.source:'';
  const changed=source&&p.sourceChanged&&p.sourceId?'依据已变化，待复查':'';
  return `<p class="project-activity"><small>${h(activityHeading(p))}</small><br>${h(p.autoProgress)}</p>
    ${manual}<small class="progress-evidence">${h([source,changed,due].filter(Boolean).join('　'))}</small>`;
}
function stateIcon([code,label,color,path]){
  return `<svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="${color}" stroke-width="1.65" stroke-linejoin="round" stroke-linecap="round">${path}</svg>`;
}
function markerControls(t){
  return Object.entries(markers).map(([key,m])=>{
    const on=!!t[key],action=key+':'+t.id;
    return `<button type="button" data-key="${action}" class="${m.button}" aria-pressed="${on}" aria-label="${m.name}" title="${on?'取消'+m.name+'标记':'标为'+m.name}">${glyph(m.icon,15)}</button>`;
  }).join('');
}
function taskMetadata(t){
  const entry=stateOf(t),slot=booking(t.id);
  const selector=`<button type="button" id="stateTrigger" data-key="states:${t.id}" aria-label="切换状态，当前${entry[1]}" aria-haspopup="menu" aria-expanded="false" aria-controls="statePicker">
    ${stateIcon(entry)}${entry[1]}${glyph('down',12)}
  </button>`;
  const date=slot?`<button type="button" class="schedule-link" data-key="s:${slot.id}" aria-label="已排期，查看日程">${glyph('calendar',13)}${dateLabel(slot.date)} ${slot.start}</button>`:dateLabel(d.live&&onDay(t,v.date)?v.date:t.date);
  return `<div class="statline task-meta">${selector}<span>${date}</span><span>${estimateText(t,' 分钟')}</span>${t.due?' <span>截止 '+short(t.due)+'</span>':''}<span class="marker-tools">${markerControls(t)}</span></div>
    <span class="state-live" role="status" id="stateSignal"></span>`;
}
const legacyStage={open:'todo',doing:'active',question:'question',waiting:'hold',backlog:'later',done:'done',cancelled:'cancel'};
function scheduleKey(t){
  const linked=booking(t.id);
  return linked?'s:'+linked.id:'fromState:'+t.id;
}
const stagePopup=previewStages(d,{
  save(t,key){setTaskState(t.id,legacyStage[key])},
  setMarker(t,key){toggleMarker(t.id,key)},
  arrange(t,slot){openPage(scheduleKey(t,slot))},
  commandKey(t,type,key,slot){
    return type==='stage'?'choose:'+t.id+':'+legacyStage[key]:type==='flag'?key+':'+t.id:scheduleKey(t,slot)
  }
});
function showStates(id,focus){
  closeTaskMore();stagePopup($('stateTrigger'),task(id),focus,()=>$('stateTrigger'));
}
function setTaskState(id,code,allowOverlap=false){
  const t=task(id),label=byCode(code)[1];
  if(!t)return;
  if(!allowOverlap&&t.state==='已取消'&&code!=='cancel'&&conflictingBooking(id))return openPage('restoreConflict:'+id+':'+code);
  if(d.live&&allowOverlap)t.allowOverlap=true;
  const already=t.done;
  t.done=code==='done';
  t.state=t.done?'完成':label;
  t.completedOn=t.done?(already?t.completedOn||t.date:d.today):'';
  if(d.live&&t.done&&!already)t.completedDays=[...new Set([...(t.completedDays||[]),d.today])];
  const logged=!actionable(t)&&(focus.id===id||focus.parked.has(id))?finishSession(id):'';
  d.sync();
  if(v.tab==='other'&&!liveTasks().some(isPaused))v.tab=t.done?'done':'open';
  if(v.tab==='late'&&!liveTasks().some(late))v.tab='open';
  if(v.detail===id)v.detail='';
  closeStates();render();refreshPanel();
  const message='状态已改为'+label+(isPaused(t)?'，可在其他和全部任务中查看':'')+(logged?'，已记录专注 '+logged:'');
  if($('stateSignal')){
    $('stateSignal').textContent=message;
    $('stateTrigger').focus({preventScroll:true});
  }else say(message);
}
function toggleMarker(id,key){
  const t=task(id),m=markers[key],on=!t[key];
  t[key]=on;render();
  const flag=document.querySelector('.task-meta .'+m.button);
  if(!flag)return;
  flag.setAttribute('aria-pressed',String(on));
  flag.title=on?'取消'+m.name+'标记':'标为'+m.name;
  $('stateSignal').textContent=on?'已标为'+m.name:'已取消'+m.name+'标记';
  if(!$('statePicker'))flag.focus({preventScroll:true});
}
document.addEventListener('keydown',e=>{
  if(e.target.id==='stateTrigger'&&(e.key==='ArrowDown'||e.key==='ArrowUp')){
    e.preventDefault();showStates(e.target.dataset.key.split(':')[1],e.key==='ArrowDown'?'first':'last');
  }
},true);
function detail(kind,id){
  if(kind==='t'&&bin.has(id))return trashPage(id);
  const item=lookup(kind,id);
  if(!item)return;
  const p=project(item.projectId);
  const heading={t:'任务详情',p:'项目详情',s:'日程详情',n:'笔记',b:'阅读',f:'反馈详情',g:'目标',l:'规划'};
  let html=kind==='p'?hierarchy(item):p?`<div class="crumbs">${btn('p:'+p.id,p.title,'projects')}</div>`:'';
  html+=`<h3>${h(item.title)}</h3>`;
  if(kind==='p'){
    const all=projectTasks(id);
    const progress=item.total?`已完成 ${item.done}/${item.total} ${meter(item.done,item.total,id)} `:'';
    html+=`<div class="statline">${item.state}　${progress}${completion(item)}</div>
      ${d.live?.projectButton(item.id,'sublink')||''}
      ${projectProgress(item)}
      ${sub('下一项')}${item.nextId&&item.next?.trim()?btn('t:'+item.nextId,item.next,'arrow','sublink'):h(item.next?.trim()||'尚未指定')}
      ${sub('项目任务')}${all.map(t=>taskRow(t,true)).join('')}
      ${btn('add:t:'+id,'添加项目任务','plus','sublink')}
      ${sub('资料与反馈')}${rows(d.notes.filter(n=>n.projectId===id),'n',()=> '笔记')}
      ${rows(d.feedback.filter(f=>f.projectId===id),'f',f=>f.status)}
      ${rows(d.books.filter(b=>b.projectId===id),'b',b=>b.page+' / '+b.pages)}`;
  }else if(kind==='t'){
    const sources=d.feedback.filter(f=>f.link===id);
    const open=isOpenTask(item);
    html+=`${taskMetadata(item)}
      <p>${h(item.note)}</p>
      <div class="actions">${btn('check:'+id,open?'完成任务':'重新打开','check','solid')}
        ${open?focusButton(id):''}${btn('edit:t:'+id,'编辑','pencil')}</div>
      ${open&&!booking(id)?btn('slot:'+id,'加入日程','calendar','sublink'):''}
      ${actionable(item)&&p&&p.nextId!==id?btn('promote:'+id,'设为项目下一项','flag','sublink'):''}
      ${sources.length?sub('来源反馈')+rows(sources,'f',f=>f.status):''}
      ${p?sub('项目资料')+rows(d.notes.filter(n=>n.projectId===p.id),'n')+rows(d.feedback.filter(f=>f.projectId===p.id&&f.link!==id),'f',f=>f.status):''}`;
  }else if(kind==='n'){
    html+=`<small>${h(item.date)}</small><p class="body-copy">${h(item.body)}</p>
      <div class="actions">${btn('edit:n:'+id,'编辑笔记','pencil','solid')}${btn('pin:'+id,v.pinned.has(id)?'取消置顶':'置顶','pin')}${btn('from:'+id,'提取任务','plus')}</div>`;
  }else if(kind==='b'){
    html+=`<div class="statline">读到 ${item.page} / ${item.pages||'未填'} 页 ${meter(item.page,item.pages,item.projectId)} ${item.pages?fraction(item.page,item.pages)+'%':''}</div>
      <div class="actions">${btn('read:'+id,'更新页码','book','solid')}${btn('add:n:'+(item.projectId||'')+(d.live?':'+id:''),'添加读书笔记','plus')}</div>
      ${sub('项目笔记')}${rows(d.notes.filter(n=>n.bookId===id||item.projectId&&n.projectId===item.projectId),'n',n=>short(n.date))}`;
  }else if(kind==='f'){
    html+=`<small>${h(item.from)}　${short(item.date)}　${item.resolved?'已处理':item.status}</small>
      <p class="body-copy">${h(item.body)}</p><div class="actions">
      ${item.link?btn('t:'+item.link,bin.has(item.link)?'在回收站查看关联任务':'查看关联任务',bin.has(item.link)?'trash':'jobs','solid'):btn('convert:'+id,'转为任务','plus','solid')}
      ${btn('resolve:'+id,item.resolved?'重新打开':'标为已处理','check')}</div>`;
  }else if(kind==='s'){
    html+=`<p>${short(item.date)}　${item.start} – ${item.end}　${duration(hm(item.end)-hm(item.start))}</p>
      ${item.google?'<small>'+(d.live?'只读':'模拟')+' Google 日历事件</small>':''}
      ${item.taskId&&task(item.taskId)?taskRow(task(item.taskId),true)+btn('t:'+item.taskId,'打开关联任务','jobs','sublink'):rows(d.books.filter(b=>d.live?b.id===item.sourceId:b.title===item.title),'b',b=>b.page+' 页')}`;
  }else if(kind==='g')html+=rows(d.plans.filter(a=>a.goalId===id),'l',()=> '规划');
  else html+=rows(d.projects.filter(a=>a.planId===id),'p',completion);
  openPanel(heading[kind],html,{task:kind==='t'?item:null});
}
function listPage(key){
  let html='',label=partNames[key];
  switch(key){
    case 'current':label=tabs()[v.tab][0];html=taskList().map(t=>taskRow(t,true)).join('');break;
    case 'todos':html=`<div class="actions">${btn('add:t','添加任务','plus','solid')}${btn('filter','筛选今日任务','settings')}</div>`+
      [['当前待办',openTasks().filter(t=>!late(t))],['逾期',liveTasks().filter(late)],...['暂缓','以后再做','已取消'].map(state=>[state,liveTasks().filter(t=>t.state===state)]),['其他待办',liveTasks().filter(t=>actionable(t)&&!late(t)&&!onDay(t,v.date))],['已完成',liveTasks().filter(t=>t.done)]].filter(([,list])=>list.length).map(([key,list])=>sub(key+'　'+list.length)+list.map(t=>taskRow(t,true)).join('')).join('');break;
    case 'agenda':html=`<div class="actions">${btn('add:s','添加日程','plus','solid')}${short(v.date)}　星期${weekday(v.date)}</div>`+
      agendaRows(events())+sub('未安排时段')+openTasks().filter(t=>!events().some(o=>o.taskId===t.id)).map(t=>taskRow(t,true)).join('');break;
    case 'progress':html=d.projects.map(p=>projectRow(p,true)).join('')+btn('goals','查看目标与规划','goal','sublink');break;
    case 'inbox':html=d.feedback.map(inboxRow).join('');break;
    case 'notes':html=notes().map(noteRow).join('');break;
    case 'shelf':html=d.books.map(bookRow).join('');break;
  }
  const page={todos:'tasks',progress:'projects',agenda:'calendar',notes:'notes'}[key];
  openPanel(label,fullPage(d,page)+(html||empty('暂无记录')));
}
function review(ai=false){
  const summary=`<div class="statline">${short(v.date)}　完成 ${finished().length} / ${rowsForDate().length} ${meter(finished().length,rowsForDate().length)}</div>`;
  let html=summary;
  if(!ai&&v.date===d.today){
    if(focus.id)html+=timebar(false);
    const parked=[...focus.parked].filter(([id])=>!bin.has(id));
    const history=[...focus.history.keys()].filter(id=>!bin.has(id));
    if(parked.length){
      html+=sub('可继续的专注')+parked.map(([id,ms])=>
        `<div class="saved-focus">${titleButton('t:'+id,task(id).title)}<small>${clockText(ms)}</small>${focusButton(id)}</div>`).join('');
    }
    if(history.length){
      html+=sub('已记录的专注')+rows(history.map(task),'t',t=>clockText(focus.history.get(t.id)));
    }
  }
  if(ai){
    const f=feedbacks().find(f=>!f.link&&f.projectId);
    const t=f&&liveTasks().find(t=>t.projectId===f.projectId&&actionable(t));
    html+=`<small>本地规则演示</small>${sub('反馈与任务')}
      ${f?`<p>${h(f.body)}</p>${rows([f],'f',o=>o.from)}
      ${t?rows([t],'t',o=>o.state):''}${btn('convert:'+f.id,'预览跟进任务','sparkles','solid')}`:'暂无待跟进反馈。'}`;
  }
  html+=sub('当天完成')+(finished().map(t=>taskRow(t,true)).join('')||empty('暂无完成记录'))+
    sub('需要跟进')+(liveTasks().filter(late).map(t=>taskRow(t,true)).join('')||empty('暂无逾期任务'));
  openPanel(ai?'工作台助手':'当天复盘',html);
}

function edit(kind,obj={},source='',bookId=''){
  const pid=d.live?obj.projectId??v.pid:obj.projectId||v.pid;
  const selectedPlan=d.live&&obj.dayPlans
    ?obj.dayPlans.includes(v.date)?v.date:obj.dayPlans[0]||''
    :d.live&&obj.id?obj.date||'':obj.date||v.date;
  const minutes=d.live&&obj.id?estimate(obj)||'':obj.minutes||30;
  const priorities={1:'低',2:'普通',3:'高'};
  if(d.live&&obj.priority===0)priorities[0]='未定';
  const label={t:'任务',n:'笔记',f:'反馈',s:'日程'}[kind];
  const src=feedback(source)||note(source);
  const desc=src?`<blockquote>${h(src.body)}<small>${h(src.from||src.title)}</small></blockquote>`:'';
  const form=`<form data-form="edit" data-kind="${kind}" data-id="${obj.id||''}" data-source="${source}" data-book="${bookId}">
    ${desc}<label>${label}名称<input name="title" value="${h(obj.title||src?.title||'')}" maxlength="100" required pattern=".*\\S.*"></label>
    <label>所属项目${projectsSelect(src?.projectId??pid)}</label>
    ${kind==='n'?`<label>正文<textarea name="body" rows="6" maxlength="8000">${h(obj.body)}</textarea></label>`:''}
    ${kind==='f'?'<label>来自<input name="from" required maxlength="24"></label><label>反馈原文<textarea name="body" rows="4"></textarea></label>':''}
    ${kind==='t'?`<div class="pair"><label>计划日期<input name="date" type="date" ${d.live&&obj.id?'':'required'} value="${selectedPlan}"></label>
      <label>截止日期<input name="due" type="date" value="${obj.due||''}"></label></div>
      <div class="pair"><label>预估分钟<input type="number" name="minutes" ${d.live&&obj.id?'':'required'} min="1" max="720" value="${minutes}"></label>
      <label>优先级${options('priority',String(obj.priority??2),priorities,'优先级')}</label></div>
      <label>说明<textarea name="note" maxlength="1500" rows="3">${h(obj.note||note(source)?.body||'')}</textarea></label>`:''}
    ${kind==='s'?`<label>日期<input name="date" type="date" required value="${v.date}"></label>
      <div class="pair"><label>开始<input name="start" type="time" required value="12:30"></label>
      <label>结束<input name="end" type="time" required value="13:00"></label></div>`:''}
    <p role="alert" class="error"></p>
    ${formEnd(src?'确认创建':obj.id?'保存':'添加'+label)}</form>`;
  openPanel(src?'跟进任务预览':(obj.id?'编辑':'添加')+label,form,{focus:'input'});
}
function placement(id){
  const t=task(id);
  if(!isOpenTask(t))return;
  openPanel('加入日程',`<form data-form="place" data-id="${id}">
    <h3>${h(t.title)}</h3><p>${estimate(t)?'':'任务未估时，'}本次安排 ${t.minutes} 分钟</p>
    <label>安排日期<input type="date" required name="date" value="${v.date}"></label>
    <label>开始时间<input name="time" type="time" required value="12:30"></label>
    <p role="alert" class="error"></p>${formEnd('确定安排')}</form>`);
}
function running(id){
  if(focus.id===id){pause();return}
  if(focus.id){openPage('switchFocus:'+id);return}
  activate(id);
}
function switchFocus(id){
  const previous=task(focus.id);
  openPanel('切换专注',`<h3>${h(task(id).title)}</h3>
    <p>「${h(previous.title)}」已专注 <b data-focus-clock>${clockText(elapsedMs())}</b>。切换时保留这段时间，之后可以继续。</p>
    ${focus.parked.has(id)?`<small>将从 ${clockText(focus.parked.get(id))} 继续计时。</small>`:''}
    <footer>${btn(v.trail.length?'back':'close','取消')}${btn('activate:'+id,'保留并切换','','solid')}</footer>`);
}
function activate(id){
  if(!isOpenTask(task(id)))return;
  const at=performance.now();
  if(focusActive())d.live?.timer('stop',focus.id);
  if(focus.id)focus.parked.set(focus.id,elapsedMs(at));
  focus.id=id;
  focus.ms=focus.parked.get(id)||0;
  focus.parked.delete(id);
  focus.since=at;
  d.live?.timer('start',id);
  clear();render();
  $('surface').scrollTop=0;
}
function pause(){
  if(!focus.id)return;
  if(focusActive()){focus.ms=elapsedMs();focus.since=null}
  else focus.since=performance.now();
  d.live?.timer(focusActive()?'start':'stop',focus.id);
  clear();render();
}
function finishSession(id){
  const ms=id===focus.id?elapsedMs():focus.parked.get(id);
  if(id===focus.id&&focusActive())d.live?.timer('stop',id);
  focus.history.set(id,(focus.history.get(id)||0)+ms);
  focus.parked.delete(id);
  if(id===focus.id){focus.id=null;focus.since=null;focus.ms=0}
  return clockText(ms);
}
function layout(){
  const config=v.draft;
  const label=(key,side,i)=>`<div class="config">
    <label><input type="checkbox" data-toggle="${key}" ${config.hidden.includes(key)?'':'checked'}>${partNames[key]}</label>
    <div class="size">${tool('less:'+key,'minus','减少'+partNames[key]+'行数','',13,config.rows[key]<=2)}<small>${config.rows[key]} 行</small>${tool('more:'+key,'plus','增加'+partNames[key]+'行数','',13,config.rows[key]>=16)}</div>
    <div>${tool('up:'+key,'up','上移'+partNames[key],'',16,i===0)}${tool('down:'+key,'down','下移'+partNames[key],'',16,i===config[side].length-1)}${tool('move:'+key,side==='left'?'arrow':'left','移动到另一栏','',15)}</div>
  </div>`;
  const body=`<form data-form="layout">
    <small>各分区的行数决定列表高度，超出时可在列表内滚动。</small>
    <div class="slider"><label for="width">左栏宽度</label><input id="width" name="ratio" min="51" max="66" type="range" value="${config.ratio}"><span>${config.ratio}%</span></div>
    ${['left','right'].map(side=>sub(side==='left'?'左栏':'右栏')+config[side].map((k,i)=>label(k,side,i)).join('')).join('')}
    <p class="error" role="alert"></p>
    <footer>${btn('reset','恢复默认','repeat')}<button class="solid">应用布局</button></footer>
  </form>`;
  openPanel('调整布局',body);
}
function lookupResults(text){
  const q=text.trim().toLowerCase();
  $('found').innerHTML=[['projects','p','项目'],['tasks','t','任务'],['notes','n','笔记'],['feedback','f','反馈'],['books','b','书籍']].map(([key,kind,label])=>{
    const items=(key==='tasks'?liveTasks():d[key]).filter(o=>(o.title+' '+(o.body||o.note||'')).toLowerCase().includes(q));
    return items.length?sub(label+'　'+items.length)+rows(items,kind,o=>project(o.projectId)?compactName(o.projectId):''):'';
  }).join('')||empty('没有匹配结果');
}
function openPage(key,remember=true){
  if(remember&&v.active&&$('panel').open&&key!==v.active)v.trail.push(v.active);
  v.active=key;
  const [type,part,pid,bookId]=key.split(':');
  const id=type==='s'?key.slice(2):part;
  switch(type){
    case 'menu':openPanel(digest?'事务菜单':'总台菜单',menu(digest,true),{cls:'menu-panel'});break;
    case 'trash':trashPage(id);break;
    case 'trashTask':trashConfirm(id);break;
    case 'restoreConflict':restoreConflict(id,pid);break;
    case 'list':listPage(id);break;
    case 'search':openPanel('搜索工作区','<input id="term" type="search" aria-label="关键词" placeholder="搜索任务、项目、笔记和反馈"><div id="found"></div>',{focus:'#term'});lookupResults('');break;
    case 'assistant':if(d.live){clear();d.live.openAssistant()}else review(true);break;
    case 'switchFocus':switchFocus(id);break;
    case 'review':review();break;
    case 'goals':openPanel('目标与规划',d.goals.map(g=>`<div class="goal">${btn('g:'+g.id,g.title,'goal','sublink')}${rows(d.plans.filter(l=>l.goalId===g.id),'l',l=>d.projects.filter(p=>p.planId===l.id).length+' 个项目')}</div>`).join(''));break;
    case 'library':openPanel('阅读与笔记',fullPage(d,'notes')+sub('继续阅读')+d.books.map(bookRow).join('')+sub('笔记')+notes().map(noteRow).join(''));break;
    case 'read':openPanel('阅读进度',`<form data-form="read" data-id="${id}"><h3>${h(book(id).title)}</h3>
      <label>当前页码${book(id).pages?'，共 '+book(id).pages+' 页':''}<input name="page" type="number" value="${book(id).page}" min="0" ${book(id).pages?'max="'+book(id).pages+'"':''} required></label>
      ${formEnd('保存进度')}</form>`,{focus:'input'});break;
    case 'layout':v.draft=structuredClone(v.layout);layout();break;
    case 'filter':openPanel('任务筛选与排序',`<form data-form="filter">
      <label>所属项目${projectsSelect(v.filter).replace('>独立<','>全部项目<')}</label>
      <label>任务标记${options('marker',v.marker,filterNames,'任务标记')}</label>
      <label>排序依据${options('sort',v.sort,sortLabels,'排序依据')}</label>
      ${formEnd('应用筛选')}</form>`);break;
    case 'fromState':
    case 'slot':placement(id);break;
    case 'add':edit(id,{projectId:pid},'',bookId);break;
    case 'edit':edit(id,lookup(id,pid));break;
    case 'convert':if(feedback(id).link)detail('t',feedback(id).link);else edit('t',{},id);break;
    case 'from':edit('t',{},id);break;
    default:detail(type,id);
  }
}
function day(date){
  v.date=date;v.tab='open';resetFilters();clear();render();$('surface').scrollTop=0;
}
function updateLayout(type,key){
  const a=v.draft,side=a.left.includes(key)?'left':'right',list=a[side],i=list.indexOf(key);
  if(type==='more'||type==='less')a.rows[key]+=type==='more'?1:-1;
  if(type==='move'){list.splice(i,1);a[side==='left'?'right':'left'].push(key)}
  if(type==='up'||type==='down'){list.splice(i,1);list.splice(i+(type==='up'?-1:1),0,key)}
  layout();
  $('panel').querySelector(`[data-key="${type}:${key}"]:not([disabled])`)?.focus();
}
function refreshPanel(){
  if($('panel').open&&v.active)openPage(v.active,false);
}
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-key]');
  if(!b)return;
  const key=b.dataset.key,[type,id]=key.split(':');
  switch(type){
    case 'taskMore':showTaskMore(id,b);break;
    case 'moveToTrash':moveToTrash(id);break;
    case 'restoreTask':restoreTask(id);break;
    case 'restoreBoth':restoreTask(id,true);break;
    case 'resumeBoth':clear();setTaskState(id,key.split(':')[2],true);break;
    case 'close':clear();break;
    case 'back':openPage(v.trail.pop(),false);break;
    case 'menu':openPage(key);break;
    case 'today':day(d.today);break;
    case 'next':case 'prev':day(shift(v.date,type==='next'?1:-1));break;
    case 'day':day(id);break;
    case 'tab':if(digest&&v.active==='menu')clear();v.tab=id;render();break;
    case 'regroup':digestManual.delete(handKey());render();break;
    case 'sort':{
      v.sort=nextSort(v.sort,id);
      render();break;
    }
    case 'projectSort':{
      v.projectSort=nextSort(v.projectSort,id);
      render(false);
      const list=$('columns').querySelector('.progress .record-window');
      if(list)list.scrollTop=0;
      break;
    }
    case 'step':v.detail=v.detail===id?'':id;render();if(v.detail)$('detail-'+id)?.scrollIntoView({block:'nearest'});break;
    case 'unfilter':resetFilters();render();break;
    case 'states':showStates(id);break;
    case 'fitDrop':{
      const form=b.closest('form');form.elements.time.value=id+':'+key.split(':')[2];previewDrop(form);break;
    }
    case 'choose':setTaskState(id,key.split(':')[2]);break;
    case 'important':
    case 'urgent':toggleMarker(id,type);break;
    case 'check':setTaskState(id,isOpenTask(task(id))?'done':'todo');break;
    case 'timer':running(id);break;
    case 'activate':activate(id);break;
    case 'pause':pause();break;
    case 'end':
      if(focus.id){
        const duration=finishSession(focus.id);
        clear();render();say('已记录专注 '+duration+'，可在今天的复盘查看');
      }
      break;
    case 'pin':v.pinned.has(id)?v.pinned.delete(id):v.pinned.add(id);render();refreshPanel();break;
    case 'fold':v.folded.has(id)?v.folded.delete(id):v.folded.add(id);render();break;
    case 'resolve':
      // The persistent inbox requires a decision and outcome to close a record.
      if(d.live){clear();d.live.openFeedback(id);break}
      feedback(id).resolved=!feedback(id).resolved;clear();render();say(feedback(id).resolved?'反馈已处理':'反馈已重新打开');break;
    case 'promote':project(task(id).projectId).nextId=id;d.sync();clear();render();say('已设为项目下一项');break;
    case 'theme':if($('panel').open)clear();openPreviewTheme(b);break;
    case 'reset':v.draft=defaultLayout();layout();break;
    case 'more':case 'less':case 'move':case 'up':case 'down':updateLayout(type,id);break;
    default:openPage(key);
  }
});

// A drag changes the selected day's calendar, never the task's plan or due date.
const slotClock=minutes=>String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');
function dropSource(el,day=v.date){
  if(!el)return null;
  if(el.dataset.deskRef){
    const ref=el.dataset.deskRef,[kind,rid]=ref.split(':'),item=lookup(kind,rid);
    if(!item)return null;
    const follow=kind==='f'&&item.link?task(item.link):null;
    if(kind==='f'&&item.link&&(!follow||bin.has(follow.id)||!actionable(follow)))return null;
    const existing=liveSlots().find(o=>o.date===day&&(o.ref===ref||follow&&o.taskId===follow.id));
    return {id:follow?.id||'',ref,item,name:follow?.title||item.title,existing,
      minutes:existing?hm(existing.end)-hm(existing.start):follow?.minutes||30};
  }
  const existing=el.dataset.deskSlot?slot(el.dataset.deskSlot):
    liveSlots().find(o=>o.date===day&&o.taskId===el.dataset.deskTask);
  const t=task(el.dataset.deskTask||existing?.taskId);
  if(existing?.google||existing?.done||t&&(bin.has(t.id)||!actionable(t)))return null;
  if(!t&&!existing)return null;
  return {id:t?.id||'',name:t?.title||existing.title,existing,
    minutes:existing?hm(existing.end)-hm(existing.start):t.minutes};
}
function planDrop(day,source,minutes){
  const end=minutes+source.minutes;
  const existing=source.existing;
  const blocked=busySlots(day,existing?.id);
  const conflict=blocked.find(o=>hm(o.start)<end&&hm(o.end)>minutes);
  const unchanged=existing?.date===day&&hm(existing.start)===minutes;
  let error='';
  if(!Number.isInteger(minutes)||minutes<0||end>1440)error='请选择当天有效的起止时间';
  else if(unchanged)error='开始时间没有变化';
  else if(conflict)error='与「'+conflict.title+'」'+conflict.start+' – '+conflict.end+' 重叠';
  const options=[9*60,8*60,0,...blocked.flatMap(o=>[hm(o.start)-source.minutes,hm(o.end)])];
  const fit=error&&options.filter(n=>n>=0&&n+source.minutes<=1440&&
    !(existing?.date===day&&hm(existing.start)===n)&&
    blocked.every(o=>n>=hm(o.end)||n+source.minutes<=hm(o.start)))
    .sort((a,b)=>Math.abs(a-minutes)-Math.abs(b-minutes))[0];
  return {start:slotClock(minutes),end:slotClock(end),error,fit:Number.isInteger(fit)?slotClock(fit):''};
}
function previewDrop(form){
  const source=dropSource(form,form.dataset.day);
  const target=form.querySelector('.drop-summary');
  if(!source){target.textContent='这条记录已不能安排';return null}
  const input=form.elements.time.value;
  const result=planDrop(form.dataset.day,source,input?hm(input):NaN);
  renderSchedulePicker(form.elements.time,target,{
    minutes:source.minutes,omit:source.existing?.date===form.dataset.day?source.existing.start:null,
    slots:busySlots(form.dataset.day,source.existing?.id)
  });
  target.innerHTML=`<b>${input?h(input)+' – '+h(result.end):'请选择时间'}</b>
    ${result.error?`<span class="error">${h(result.error)}</span>`:'<span>时段可用</span>'}
    ${result.fit?btn('fitDrop:'+result.fit,'改到 '+result.fit+' 的空档','clock','sublink',`data-fit="${result.fit}"`):''}`;
  form.querySelector('footer .solid').disabled=!!result.error;
  return result.error?null:{...result,...source};
}
function dropDialog(el,day,at){
  const source=dropSource(el,day);
  if(!source)return;
  const {name,existing,minutes,id}=source;
  const fromCalendar=$('panel').open&&v.active==='list:agenda';
  if(fromCalendar)v.trail.push(v.active);else v.trail=[];
  v.active='drop';
  const description=existing?'原时段 '+existing.start+' – '+existing.end:source.ref?.startsWith('f:')&&!id?'将先创建关联的跟进任务，再安排时段':'新增一个时段';
  const field=source.ref?`data-desk-ref="${h(source.ref)}"`:existing?`data-desk-slot="${existing.id}"`:`data-desk-task="${id}"`;
  const initial=slotClock(Math.max(0,Math.min(1440-minutes,at)));
  openPanel(existing?'调整日程':'加入日程',`<form data-form="drop" ${field} data-day="${day}" data-calendar="${fromCalendar}">
    <h3>${h(name)}</h3>
    <p>${description}，共 ${minutes} 分钟。计划日期和截止日保留。</p>
    <div class="pair sp-fields"><label>安排日期<input type="date" name="day" readonly value="${day}"></label>
    <label>开始时间<input type="time" name="time" required value="${initial}"></label></div>
    <div class="drop-summary" role="status"></div>
    ${formEnd(existing?'保存调整':'确认安排')}</form>`,{focus:'input[name=time]'});
  previewDrop($('panel').querySelector('form'));
}
function confirmDrop(form){
  const result=previewDrop(form);
  if(!result)return;
  const {existing,start,end,id}=result;
  const day=form.dataset.day;
  let taskId=id;
  if(result.ref?.startsWith('f:')&&!taskId){
    const follow=d.addTask(result.name,result.item.projectId,day);
    taskId=follow.id;
    if(d.live)follow.feedbackId=result.item.id;
    Object.assign(result.item,{link:taskId,status:'跟进中'});
  }
  const ev=existing||{id:localId('sLocal'),taskId,done:false,google:false,ref:result.ref,
    title:result.name,projectId:result.item?.projectId||(result.ref?.startsWith('p:')?result.item.id:'')};
  Object.assign(ev,{start,end,date:day});
  if(!existing)d.slots.push(ev);
  const t=task(taskId);
  if(t)t.time=t.date===day?start:'';
  d.sync();v.date=day;
  nextVisible('agenda');
  if(form.dataset.calendar==='true'){
    render();openPage(v.trail.pop()||'list:agenda',false);
  }else{clear();render()}
  const surface=form.dataset.calendar==='true'?$('panel'):$('surface');
  const row=surface.querySelector(`[data-row="s:${ev.id}"]`);
  row?.scrollIntoView({block:'nearest'});row?.classList.add('recent');
  say((existing?'已调整到 ':'已安排在 ')+start+' – '+end);
}
function moveRecord(el,row,after){
  if(el.dataset.deskTask)return moveTaskRow(el.dataset.deskTask,row.dataset.row.slice(2),after);
  const group=el.closest('.zone');
  const key=group.dataset.zone;
  // Moving a project under a temporary sort must not save that sort as
  // the new manual order of all the other projects.
  const order=key==='progress'?manualOrder(key,d.projects).map(p=>p.id):
    [...group.querySelectorAll('[data-desk-ref]')].map(r=>r.dataset.row.slice(2));
  const id=el.dataset.row.slice(2);
  order.splice(order.indexOf(id),1);order.splice(order.indexOf(row.dataset.row.slice(2))+Number(after),0,id);
  const previous=sectionOrders.get(key);
  if(previous)for(const prior of previous.keys())if(!order.includes(prior))order.push(prior);
  sectionOrders.set(key,new Map(order.map((key,index)=>[key,index])));
  if(key==='progress')v.projectSort='default';
  render(false);
  $('columns').querySelector(`[data-row="${el.dataset.row}"]`)?.scrollIntoView({block:'nearest'});
  say('已调整'+partNames[key]+'顺序');
}
function bindDrop(){
  const selector='[draggable=true][data-desk-task],[draggable=true][data-desk-slot],[draggable=true][data-desk-ref]';
  // Feedback can be reordered even after its follow-up stops accepting slots.
  const canDrag=el=>el?.dataset.deskRef||dropSource(el);
  let source=null,proposal=null,tip=null;
  const clearTarget=()=>{
    proposal?.row.classList.remove('hover-before','hover-after','drop-conflict');
    proposal=null;tip?.remove();tip=null;
  };
  const stop=()=>{clearTarget();source?.classList.remove('moving-row');source=null};
  function appointmentAt(area,target,y){
    const hit=target.closest('.event[data-row]');
    if(hit)return hit;
    const rows=[...area.querySelectorAll('.event[data-row]')];
    if(!area.classList.contains('agenda-scroll'))return rows.at(-1)||area;
    // Header, footer and clock gutter drops refer to a visible appointment.
    // The final DOM child may still be several hours below the viewport.
    const view=area.getBoundingClientRect();
    let last;
    for(const row of rows){
      const box=row.getBoundingClientRect();
      if(box.bottom<=view.top)continue;
      if(box.top>=view.bottom)break;
      if(y<box.bottom)return row;
      last=row;
    }
    return last||area;
  }
  function over(target,y){
    if(!source||!target)return false;
    const dest=target.closest('.todos .task-row,[data-desk-ref]');
    if(dest&&source.closest('.zone')&&source.closest('.zone')===dest.closest('.zone')&&dest!==source){
      const box=dest.getBoundingClientRect(),after=y>box.top+box.height/2;
      clearTarget();proposal={row:dest,after,reorder:true};
      dest.classList.add(after?'hover-after':'hover-before');return true;
    }
    const area=target.closest('[data-desk-agenda]')||target.closest('.zone.agenda')?.querySelector('[data-desk-agenda]');
    if(!area||area.closest('dialog')!==source.closest('dialog')){clearTarget();return false}
    const day=area.dataset.deskAgenda,data=dropSource(source,day);
    if(!data)return false;
    const row=appointmentAt(area,target,y);
    if(row===source){clearTarget();return false}
    const rect=row.getBoundingClientRect();
    const after=y>rect.top+rect.height/2;
    const anchor=row.dataset.row?slot(row.dataset.row.slice(2)):null;
    const at=anchor?(after?hm(anchor.end):hm(anchor.start)-data.minutes):9*60;
    const start=Math.max(0,Math.min(1440-data.minutes,at));
    const info=planDrop(day,data,start);
    clearTarget();proposal={day,row,start};
    row.classList.add(after?'hover-after':'hover-before');
    if(info.error)row.classList.add('drop-conflict');
    tip=document.createElement('div');tip.className='drop-preview';
    tip.textContent=(data.existing?'移动至 ':'新增 ')+info.start+' – '+info.end+(info.error?'　需调整':'');
    (area.closest('dialog')||document.body).append(tip);
    const offset=tip.offsetParent?.getBoundingClientRect()||{left:0,top:0};
    tip.style.left=Math.max(4,Math.min(innerWidth-tip.offsetWidth-5,rect.right-tip.offsetWidth)-offset.left)+'px';
    tip.style.top=Math.max(4,(after?rect.bottom:rect.top)-offset.top-30)+'px';
    return true;
  }
  document.addEventListener('dragstart',e=>{
    const el=e.target.closest(selector);
    if(!canDrag(el))return;
    source=el;source.classList.add('moving-row');
    e.dataTransfer.setData('text/atlas-arrange',el.dataset.row);
    e.dataTransfer.effectAllowed='move';
  });
  document.addEventListener('dragover',e=>{
    if(over(e.target,e.clientY)){e.preventDefault();e.dataTransfer.dropEffect='move'}
  });
  function commit(){
    if(!source||!proposal){stop();return}
    const {day,start,row,after,reorder}=proposal,el=source;stop();
    if(reorder)moveRecord(el,row,after);
    else dropDialog(el,day,start);
  }
  bindPointerDrag(document,{selector,start(el){
    if(!canDrag(el))return false;
    source=el;source.classList.add('moving-row');return true;
  },over:(target,x,y)=>over(target,y),commit,finish:stop});
  document.addEventListener('drop',e=>{
    if(!over(e.target,e.clientY)){stop();return}
    e.preventDefault();commit();
  });
  document.addEventListener('dragend',stop);
  document.addEventListener('keydown',e=>{
    if(!e.altKey||e.key!=='Enter')return;
    const el=e.target.closest(selector),data=dropSource(el);
    if(!data)return;
    e.preventDefault();
    const candidate=planDrop(v.date,data,9*60);
    dropDialog(el,v.date,hm(candidate.fit||candidate.start));
  });
}
bindDrop();
{
  let zone,near,edge;
  const reset=()=>{near?.removeAttribute('data-landing');zone=null;near=null};
  bindPointerDrag(document,{selector:'[data-transfer-zone]',
    start(el){zone=el.closest('.zone');return !!zone},
    over(target,x,y){
      near?.removeAttribute('data-landing');near=target.closest('.zone');
      if(!near||near===zone)return false;
      const r=near.getBoundingClientRect();edge=y>r.top+r.height/2;
      near.dataset.landing=edge?'after':'before';return true
    },
    commit(){
      const key=zone.dataset.zone,next=near.dataset.zone;
      const a=v.layout.left.includes(key)?v.layout.left:v.layout.right;
      const b=v.layout.left.includes(next)?v.layout.left:v.layout.right;
      const i=a.indexOf(key);
      if(a!==b&&a.filter(k=>!v.layout.hidden.includes(k)).length===1){
        a[i]=next;b[b.indexOf(next)]=key;
      }else{a.splice(i,1);b.splice(b.indexOf(next)+Number(edge),0,key)}
      reset();render();say('已调整分区位置');
    },finish:reset});
}
document.addEventListener('change',e=>{
  if(e.target.name==='task-order'){v.sort=e.target.value;render()}
});
function conflict(date,start,end,except=''){
  return busySlots(date,except).some(o=>o.start<end&&o.end>start);
}
function submitItem(form,values){
  const {kind,id,source}=form.dataset;
  const title=values.title.trim();
  if(!title)return;
  const projectId=values.project||'';
  const date=values.date||v.date;
  const error=msg=>form.querySelector('.error').textContent=msg;
  if(kind==='s'){
    if(values.end<=values.start)return error('结束时间应晚于开始时间');
    if(conflict(date,values.start,values.end))return error('与已有日程重叠，请选择其他时段');
    const ev={id:localId('extra'),title,projectId,date,start:values.start,end:values.end,taskId:'',google:false};
    d.slots.push(ev);v.date=date;showUpdate('agenda','s:'+ev.id,'已添加日程');
  }
  if(kind==='t'){
    // A live estimate or plan date does not implicitly move a booked slot.
    const linked=!d.live&&id&&d.slots.find(o=>o.taskId===id);
    if(linked){
      const end=hm(linked.start)+Number(values.minutes);
      if(end>=1440)return error('时段超出当天，请调整预估分钟');
      const time=String(Math.floor(end/60)).padStart(2,'0')+':'+String(end%60).padStart(2,'0');
      if(conflict(date,linked.start,time,linked.id))return error('关联日程与已有时段重叠，请调整日期或用时');
      linked.date=date;linked.end=time;
    }
    const t=id?task(id):d.addTask(title,projectId,date);
    if(!t)return;
    Object.assign(t,{title,projectId});
    if(!d.live||!id)t.date=date;
    else if(values.date!==form.elements.date.defaultValue){
      t.planFrom=form.elements.date.defaultValue;
      t.date=t.planDate=values.date;
    }
    if(values.minutes!==undefined){
      Object.assign(t,{due:values.due,minutes:Number(values.minutes),priority:Number(values.priority),note:values.note});
      if(d.live)t.estimate=Number(values.minutes);
    }
    if(feedback(source)){
      Object.assign(feedback(source),{link:t.id,status:'跟进中'});
      if(d.live)t.feedbackId=source;
    }
    if(d.live&&note(source))Object.assign(t,{sourceId:source,sourceKind:'notes'});
    d.sync();v.date=keyDate(t)||v.date;resetFilters();v.tab=t.done?'done':isPaused(t)?'other':'open';
    if(!id){d.tasks.unshift(...d.tasks.splice(d.tasks.indexOf(t),1))}
    showUpdate('todos','t:'+t.id,id?'已更新任务':'已添加任务',!id);
  }
  if(kind==='n'){
    const n=id?note(id):{id:localId('nLocal')};
    if(!n)return;
    if(!id)d.notes.unshift(n);
    Object.assign(n,{title,body:values.body||'',projectId,date:d.live&&id?n.date:d.today});
    if(d.live&&form.dataset.book)n.bookId=form.dataset.book;
    showUpdate('notes','n:'+n.id,id?'已更新笔记':'已添加笔记',!id);
  }
  if(kind==='f'){
    const f={id:localId('fLocal'),date:d.today,from:values.from||'速记',body:values.body||'',status:'待处理',title,projectId};
    d.feedback.unshift(f);
    showUpdate('inbox','f:'+f.id,'已添加反馈',true);
  }
}
document.addEventListener('submit',e=>{
  e.preventDefault();
  const form=e.target;
  const values=Object.fromEntries(new FormData(form));
  if(form.id==='capture'){
    v.capture='';
    form.dataset.kind=({task:'t',note:'n',feedback:'f'})[v.type];
    submitItem(form,values);
    return;
  }
  const id=form.dataset.id;
  switch(form.dataset.form){
    case 'drop':confirmDrop(form);break;
    case 'filter':v.filter=values.project;v.marker=values.marker;v.sort=values.sort;nextVisible('todos');clear();render();break;
    case 'layout':{
      const cfg=v.draft;
      if([cfg.left,cfg.right].some(col=>!col.some(k=>!cfg.hidden.includes(k)))){
        form.querySelector('.error').textContent='左右两栏各需保留至少一个分区。';return;
      }
      v.layout=cfg;clear();render();say('已应用布局');break;
    }
    case 'read':book(id).page=Number(values.page);showUpdate('shelf','b:'+id,'已更新页码');break;
    case 'edit':submitItem(form,values);break;
    case 'place':{
      const t=task(id),start=values.time,date=values.date,after=hm(start)+t.minutes;
      if(!isOpenTask(t)){form.querySelector('.error').textContent='请先重新打开任务';return}
      const end=String(Math.floor(after/60)).padStart(2,'0')+':'+String(after%60).padStart(2,'0');
      if(after>=1440||conflict(date,start,end)){form.querySelector('.error').textContent='与日程重叠或超过当天，请更换时段。';return}
      if(!d.live)t.date=date;
      t.time=start;
      const ev={id:localId('sLocal'),date,taskId:id,start,end,google:false};
      d.slots.push(ev);d.sync();v.date=date;
      if(v.active==='fromState:'+id){
        nextVisible('agenda');render();openPage(v.trail.pop()||'t:'+id,false);
        $('stateSignal').textContent='已排期 '+short(date)+' '+start;
        $('stateTrigger').focus({preventScroll:true});
      }else showUpdate('agenda','s:'+ev.id,'已安排在 '+start);
      break;
    }
  }
});
document.addEventListener('input',e=>{
  const el=e.target;
  if(el.form?.dataset.form==='drop')previewDrop(el.form);
  if(el.id==='term')lookupResults(el.value);
  if(el.closest('#capture')){
    const data=Object.fromEntries(new FormData($('capture')));
    v.capture=data.title;v.pid=data.project;v.type=data.type;
  }
  if(el.id==='width'){
    v.draft.ratio=Number(el.value);
    el.nextElementSibling.textContent=el.value+'%';
  }
  if(el.dataset.toggle){
    const key=el.dataset.toggle;
    v.draft.hidden=v.draft.hidden.filter(k=>k!==key);
    if(!el.checked)v.draft.hidden.push(key);
  }
});
$('panel').addEventListener('cancel',e=>{e.preventDefault();clear()});
$('panel').addEventListener('click',e=>{
  if(e.target!==$('panel')||e.target.querySelector('form'))return;
  const {left,top,right,bottom}=e.target.getBoundingClientRect();
  if(e.clientX<left||e.clientX>right||e.clientY<top||e.clientY>bottom)clear();
});
document.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&!$('panel').open){e.preventDefault();openPage('search')}
});
function receiveTimer(timer){
  if(!timer||!isOpenTask(task(timer.id))){
    // A user pause is a stopped database timer, with a local resume action.
    if(focusActive()||!isOpenTask(task(focus.id)))Object.assign(focus,{id:null,since:null,ms:0});
    return;
  }
  const elapsed=Math.max(0,Date.now()-timer.startedAt);
  const ms=focus.id===timer.id?Math.max(elapsedMs(),elapsed):elapsed;
  focus.parked.delete(timer.id);
  Object.assign(focus,{id:timer.id,since:performance.now(),ms});
}
function receiveDesk(){
  for(const id of bin.keys())if(!task(id)?.trashedAt)bin.delete(id);
  for(const tracked of [focus.history,focus.parked]){
    for(const id of tracked.keys())if(!task(id))tracked.delete(id);
  }
  if(focus.id&&!isOpenTask(task(focus.id)))receiveTimer(null);
  if(v.filter&&!project(v.filter))v.filter='';
  if(v.pid&&!project(v.pid))v.pid='';
  if(v.detail&&!task(v.detail))v.detail='';
  render(false);
  const panel=$('panel');
  if(!panel.open||!v.active||panel.querySelector('form,input,textarea'))return;
  const [kind,id]=v.active.split(':');
  if(['t','n','p','f','b','g','l'].includes(kind)&&!lookup(kind,id))clear();
  else if(kind==='s'&&!slot(v.active.slice(2)))clear();
  else if(['t','n','p','f','b','g','l','s','list','review','library','goals','menu'].includes(kind))refreshPanel();
}
render(false);
d.live?.attach({
  render:receiveDesk,day:()=>v.date,setDay:next=>{v.date=next||d.today},
  focus:receiveTimer,notify:say,closeProject:clear
});

import {bindNoteHints} from './remarks.js';
bindNoteHints(el=>{
  if(el.closest('input,textarea,select,[role=menu],[data-key^="check:"],[data-key^="timer:"]'))return;
  const progress=d.live&&el.closest('.project-name,.fraction,.ratio');
  if(progress){
    const row=progress.closest('.project-row[data-row]');
    const p=row&&project(row.dataset.row.slice(2));
    if(p?.autoProgress)return {anchor:progress,title:p.title,note:activityHeading(p)+'\n'+p.autoProgress};
  }
  const bar=el.closest('[data-ruler-slot]');
  if(bar){
    const id=bar.dataset.rulerSlot,event=slot(id),hint=previewRemark(d,{slotId:id});
    if(hint)return {anchor:bar,title:event.start+' – '+event.end+'　'+hint.title,note:hint.note};
    return;
  }
  const anchor=el.closest('[data-row^="t:"],[data-row^="s:"],[data-focus-id]');
  if(!anchor)return;
  const key=anchor.dataset.row||'',id=key.slice(2),slotId=key.startsWith('s:')?id:'';
  const taskId=anchor.dataset.focusId||(slotId?slot(slotId)?.taskId:id);
  if(bin.has(taskId))return;
  const hint=previewRemark(d,{taskId,slotId});
  if(hint)return {anchor,...hint};
});
