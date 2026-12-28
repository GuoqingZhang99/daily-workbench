import {makeDesk,countsForProgress} from './dense.js';
import {previewStages,stageAttributes,stageLabel,applyStage} from './preview-stage.js';
import {openPreviewTheme,roomyRows,rememberRows} from './preview-theme.js';
import {art} from './icons.js';
import {renderSchedulePicker,timeLanes} from './schedule-picker.js';
import {createAgendaWindow} from './agenda-window.js';
import {ordered,sortControl,bindArrange,resetLayout,focusButton} from './tree-arrange.js';
import {restoreFocus} from './tree-focus.js';
import {slotCommand,canWork,linkedTask,daySlots,conflictAt,reopenConflict,bookingLength,minute as minutes,clock as time,h as safe} from './tree-planner.js';

const d=makeDesk(),work=document.querySelector('#work'),modal=document.querySelector('#modal');
const agendaWindow=createAgendaWindow(),visibleSlots=9;
const embedded=window!==window.top;
let date=d.today,filter='open',pick='',toastTimer,search='',wide=false,readable=roomyRows(),mobile='tasks',projectFilter='';
let undo=null;
const mobileWidth=matchMedia('(max-width:599px)');
const b=(cmd,content,cls='',title='',attrs='')=>`<button type="button" data-action="${safe(cmd)}" class="${cls}" ${title?`aria-label="${safe(title)}" title="${safe(title)}"`:''} ${attrs}>${content}</button>`;
const ico=(cmd,name,title,cls='')=>b(cmd,art(name,16),'icon '+cls,title);
const chosen=val=>`aria-pressed="${val}"`;
const field=(label,ctrl)=>`<label class="field">${label}${ctrl}</label>`;
const count=n=>`<em>${n}</em>`;
const task=id=>d.tasks.find(t=>t.id===id);
const project=id=>d.project(id);
const projectLabel=id=>project(id)?.title||'独立任务';
const shortName=id=>projectLabel(id).split(' · ').at(-1);
const color=id=>project(id)?.color||'#4a6ba8';
const tone=id=>`style="--tone:${color(id)}"`;
const dayName=day=>'周'+'日一二三四五六'[new Date(day).getUTCDay()];
const pretty=day=>day?Number(day.slice(5,7))+'月'+Number(day.slice(8,10))+'日':'未安排';
const shift=(day,n)=>new Date(Date.parse(day)+864e5*n).toISOString().slice(0,10);
const week=()=>{
  const first=shift(date,-((new Date(date).getUTCDay()+6)%7));
  return Array.from({length:7},(_,i)=>shift(first,i));
};
const duration=n=>n<60?n+' 分钟':Math.floor(n/60)+' 小时'+(n%60?' '+n%60+' 分':'');
const shortDuration=n=>n<60?n+'分':Math.floor(n/60)+'时'+(n%60?n%60+'分':'');
const ratio=p=>p.total?Math.round(100*p.done/p.total):null;
const completion=p=>p.total?`已完成 ${p.done} / ${p.total}`:'暂无任务';
const bar=pct=>pct==null?'':`<span class="meter"><i style="width:${Math.min(100,pct)}%"></i></span>`;
const empty=label=>`<p class="empty">${label}</p>`;
// A personal task can have several commitments and bookings. Displaying one
// occurrence must never change the task's original estimate or the other days.
const bookings=new Map();
function indexBookings(){
  bookings.clear();
  for(const slot of d.slots){
    if(slot.google||!slot.taskId)continue;
    if(!bookings.has(slot.taskId))bookings.set(slot.taskId,[]);
    bookings.get(slot.taskId).push(slot);
  }
  for(const rows of bookings.values())rows.sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start));
}
const onDay=(t,day)=>bookings.get(t.id)?.find(s=>s.date===day);
function inDay(t,day){
  if(!d.live)return t.date===day;
  if(t.done)return t.completedDays?.length?t.completedDays.includes(day):t.completedOn===day;
  return t.dates?.includes(day)||t.dayPlans?.includes(day)||t.date===day||t.due===day||!!onDay(t,day);
}
function loadOn(t,day){
  if(!d.live||t.done)return inDay(t,day);
  // A deadline remains visible in the list but does not add a second workload.
  if(t.dayPlans?.length||bookings.has(t.id))return t.dayPlans?.includes(day)||!!onDay(t,day);
  return inDay(t,day);
}
const taskTime=(t,day)=>d.live?onDay(t,day)?.start||'':t.time;
const estimate=t=>d.live?(t.estimate||t.minutes||30):t.minutes;
const todayTasks=day=>d.tasks.filter(t=>inDay(t,day)&&countsForProgress(t)&&(!projectFilter||projectFilter===t.projectId));
const waiting=()=>d.tasks.filter(t=>canWork(t)&&!taskTime(t,date)&&(!t.date||t.date<=date||inDay(t,date))&&(!projectFilter||projectFilter===t.projectId));
const tabs=()=>[
  ['open','待办',todayTasks(date).filter(canWork)],
  ['done','已完成',todayTasks(date).filter(t=>t.done)],
  ['late','逾期',d.tasks.filter(t=>canWork(t)&&t.due&&t.due<d.today&&(!projectFilter||t.projectId===projectFilter))],
];
const navItems=[['home','工作台','home'],['tasks','任务','jobs'],['projects','项目','projects'],['calendar','日历','calendar'],['notes','笔记','notes'],['feedback','反馈','feedback'],['books','阅读','book']];
const library=()=>[[d.tasks,'task','任务'],[d.projects,'project','项目'],[d.feedback,'feedback','反馈'],[d.notes,'note','笔记'],[d.books,'book','阅读']];
const header=(title,n,cmd,text)=>`<div class="section-head"><h2>${title} ${count(n)}</h2>${b(cmd,text+art('chevron',13),'link')}</div>`;

function intervals(day,skip){
  const rows=daySlots(d,day).filter(s=>s.id!==skip).sort((a,b)=>a.start.localeCompare(b.start)),free=[];
  let at=480;
  for(const row of rows){
    if(row.busy===false)continue;
    const a=minutes(row.start),z=minutes(row.end);
    if(a>at&&at<1260)free.push({start:at,end:Math.min(a,1260)});
    at=Math.max(at,z);
  }
  if(at<1260)free.push({start:at,end:1260});
  return {busy:timeLanes(rows).busy,free,rows};
}
function check(day,start,len,skip){
  return conflictAt(d,day,start,len,s=>s.id===skip);
}
function setSlot(t,day,start,len,id='week-'+(d.live?crypto.randomUUID():t.id)){
  const index=d.slots.findIndex(s=>s.id===id&&s.taskId===t.id);
  const booking=d.slots[index]||{id,taskId:t.id,title:t.title,projectId:t.projectId,done:t.done,google:false};
  if(start){
    Object.assign(booking,{date:day,start,end:time(minutes(start)+len)});
    if(d.live)booking.minutes=len;
    if(index<0)d.slots.push(booking);
  }else if(index>=0)d.slots.splice(index,1);
  if(!d.live){
    const remaining=!start&&d.slots.find(s=>s.taskId===t.id);
    Object.assign(t,remaining?{date:remaining.date,time:remaining.start,minutes:bookingLength(remaining)}:{date:day,time:start,minutes:len});
  }
  d.sync();
  return booking;
}

function menuLinks(){
  return navItems.map(([key,label,pic])=>b(key,art(pic,17)+label+(key==='tasks'||key==='feedback'?`<small>${key==='tasks'?d.tasks.filter(canWork).length:d.feedback.length}</small>`:''),'rail-link','',chosen(key==='home'))).join('');
}
function navigation(menu=false){
  const commands=menu?`<small>排期操作</small>${b('settings',art('settings',17)+'排期显示设置','rail-link')+
    b('project-filter',art('folder',17)+'按项目筛选','rail-link')+b('calendar',art('calendar',17)+'打开周排期','rail-link')}`:'';
  return `${b('add',art('plus',17)+'快速记录','quick')}
    ${commands}
    <small>工作</small>${menuLinks()}
    <small>项目</small>${d.projects.slice(0,8).map(p=>b('project:'+p.id,`<i class="dot" ${tone(p.id)}></i>${safe(p.title)}`,'rail-link')).join('')}`;
}
function chrome(){
  return `${embedded?'':`<aside class="rail">
    <div class="brand">${art('supervise',19)}日常工作台</div>
    ${navigation()}
  </aside>`}
  <div class="shell">
    <header class="top">
      ${ico('menu','menu','日常工作台菜单','menu')}
      <nav aria-label="工作区">${navItems.slice(0,5).map(([key,title])=>b(key,title,'top-link','',key==='home'?'aria-current="page"':'')).join('')}</nav>
      <span class="breadcrumb">${art('home',17)}工作台</span>
      ${b('search',art('search',16)+'<span>搜索任务、项目或笔记</span><kbd>Ctrl K</kbd>','search','搜索')}
      ${b('assistant',art('sparkles',16)+'<span>工作台助手</span>','assistant','工作台助手')}
    </header>
    <main id="main" tabindex="-1">
      <div class="headline">
        <h1>${date===d.today?'今天':pretty(date)}</h1>
        <span>${date===d.today?pretty(date)+'，':''}星期${dayName(date).at(-1)}</span>
        <div class="navdate">
          ${ico('shift:-1','chevron','前一天','prev')}${ico('shift:1','chevron','后一天')}
          ${date!==d.today?b('date:'+d.today,'回今天','link'):''}
        </div>
        <div class="toolbar">
          ${ico('settings','settings','显示设置')}
          ${b('add',art('plus',16)+'添加任务','primary')}
        </div>
      </div>${strip()}
      <div class="mobile-switch">${[['tasks','任务'],['slots','日程'],['projects','项目'],['feedback','反馈'],['notes','笔记'],['books','阅读']].map(([key,label])=>b('mobile:'+key,label,'','',chosen(mobile===key))).join('')}</div>
      <div class="columns" data-mobile="${mobile}">
        <div class="left">${tasksPanel()}${projectsPanel()}${notesPanel()}</div>
        <div class="right">${agendaPanel()}${feedbackPanel()}${booksPanel()}</div>
      </div>
    </main>
  </div>`;
}
function strip(){
  return `<div class="strip" aria-label="每周任务量与预计总时长">${week().map(day=>{
    const tasks=d.tasks.filter(t=>loadOn(t,day)&&countsForProgress(t));
    const scheduled=intervals(day).busy,unplanned=tasks.filter(t=>canWork(t)&&!(d.live?bookings.has(t.id):t.time)).reduce((n,t)=>n+estimate(t),0);
    const total=scheduled+unplanned,pct=n=>100*n/Math.max(480,total);
    return b('date:'+day,`<span>${dayName(day)} <b>${Number(day.slice(-2))}</b></span>
      <span class="load" aria-hidden="true"><i style="width:${pct(scheduled)}%"></i><i style="width:${pct(unplanned)}%"></i></span>
      <small>${tasks.length}项<span>${shortDuration(total)}</span></small>`,'day',`${pretty(day)} ${dayName(day)}，${tasks.length} 项任务，已排 ${duration(scheduled)}，未排时间的任务共 ${duration(unplanned)}`,chosen(day===date)+` data-dropday="${day}"`);
  }).join('')}</div>`;
}

function taskRow(t,context=''){
  const interactive=!context&&canWork(t);
  const booking=onDay(t,date)||(context&&bookings.get(t.id)?.[0]);
  const start=d.live?booking?.start:t.time;
  const markers=(t.important??t.priority===3?`<i role="img" aria-label="重要">${art('flag',13)}</i>`:'')+
    (t.urgent?`<i role="img" aria-label="紧急" class="urgent">${art('bolt',13)}</i>`:'');
  const due=t.due&&t.due<=d.today&&!t.done;
  return `<div class="task ${t.done?'done':''} ${pick===t.id?'picking':''}" ${tone(t.projectId)} data-content="${t.id}"
    ${interactive?`draggable="true" data-drag="${t.id}"`:''}>
    ${b('toggle:'+t.id,`<i>${t.done?art('check',13):t.state==='已取消'?'×':''}</i>`,'check',(t.state==='已取消'?'重新打开 · ':'')+t.title,`role="checkbox" aria-checked="${t.done}"`)}
    ${b('task:'+t.id,`<span>${safe(t.title)}</span>${markers}`,'task-title',t.title+(due?'，'+pretty(t.due)+'到期':''))}
    ${context==='project'?`<span class="due">${pretty(t.date)}</span>`:b('project:'+t.projectId,`<i class="dot"></i>${safe(shortName(t.projectId))}`,'owner',projectLabel(t.projectId),t.projectId?'':'disabled')}
    <button type="button" class="task-state" ${stageAttributes(t)}>${stageLabel(t)}</button>
    ${!canWork(t)?`<small class="done-time">${start||estimate(t)+'分'}</small>`:
      b((interactive&&!start?'pick:':'plan:')+t.id,`${art(start?'clock':'plus',13)}${start||estimate(t)+'分'}`,'place'+(start?' timed':''),(start?'调整':'安排')+'「'+t.title+'」',booking?`data-booking="${safe(booking.id)}"`:pick===t.id?'aria-pressed="true"':'')}
    ${context?'':focusButton(t)}
  </div>`;
}
function tasksPanel(){
  const groups=tabs(),rows=ordered(d,groups.find(([k])=>filter===k)[2]);
  const list=todayTasks(date),done=list.filter(t=>t.done).length;
  return `<section class="task-list" aria-label="任务">
    <div class="tabs">${groups.map(([key,title,arr])=>b('filter:'+key,title+count(arr.length),'','',chosen(filter===key))).join('')}
      ${sortControl()}${b('project-filter',art('settings',14)+(projectFilter?'已筛选':'筛选'),'link','筛选项目',chosen(!!projectFilter))}
    </div>
    ${projectFilter?b('project-filter:all',safe(projectLabel(projectFilter))+art('plus',15),'clear-filter','取消项目筛选'):''}
    ${rows.map(t=>taskRow(t)).join('')||empty('该组没有任务。')}
    <div class="day-summary">${art('today',15)}日计划 ${done}/${list.length}
      ${bar(list.length?100*done/list.length:0)}${b('tasks','全部任务'+art('chevron',13),'link')}</div>
  </section>`;
}
function projectRow(p){
  const pct=ratio(p);
  const iconIndex=(Number(p.mark)||d.projects.indexOf(p)+1)-1;
  return `<div class="project" ${tone(p.id)} data-content="${p.id}">
    ${b('project:'+p.id,`<i>${art(p.icon||['bolt','folder','book','chart','image','notes','media','travel'][iconIndex%8],15)}</i><strong>${safe(shortName(p.id))}</strong>`,'project-title',p.title)}
    ${p.nextId&&task(p.nextId)?b('task:'+p.nextId,art('arrow',12)+`<span>${safe(p.next)}</span>`,'next','下一步，'+p.next):`<span>${d.live?safe(p.next||'尚未指定'):'确认交付'}</span>`}
    ${b('project:'+p.id,`<span>${pct==null?'未拆分':pct+'%'}</span>${bar(pct)}`,'progress',`${p.title}，${completion(p)}`)}
  </div>`;
}
function projectsPanel(){
  const list=d.projects.filter(p=>!projectFilter||projectFilter===p.id);
  return `<section class="projects">${header('项目进度',list.length,'projects','查看全部')}${list.map(projectRow).join('')}</section>`;
}
function notesPanel(){
  return `<section class="notes">${header('最近笔记',d.notes.length,'notes','全部笔记')}${d.notes.map(n=>
    b('note:'+n.id,art('note',15)+`<span>${safe(n.title)}</span><small>${pretty(n.date)}</small>`,
      'note-row','',`data-content="${n.id}"`)).join('')}</section>`;
}
function timeBox(s){
  const title=s.google?(d.live?'Google 日历，只读':'Google 日历模拟时段，只读'):s.taskId?'查看任务':'查看资料';
  return `<div class="slot ${s.done?'finished':''}" data-content="${safe(s.taskId||s.id)}" ${tone(s.projectId)}
    ${s.google?`data-desk-locked="${s.start}"`:`data-desk-slot="${s.id}"`}>
    <time>${s.start}</time>
    ${b(slotCommand(s),
      `<span>${s.google?art('lock',12):s.done?art('check',13):''}${safe(s.title)}</span><small>${s.google?(d.live?'Google':'Google 模拟'):s.end}</small>`,'event',title+'，'+s.title+'，'+s.start+' 至 '+s.end)}
  </div>`;
}
function gapRow(g){
  const length=g.end-g.start,t=task(pick);
  if(length<(t?1:30))return '';
  const fits=!t||estimate(t)<=length;
  return b('gap:'+g.start,`<time>${time(g.start)}</time><span>${art('plus',13)} ${fits&&t?'可排 ':''}空档 ${duration(length)}</span>`,'gap'+(t&&fits?' available':''),`${time(g.start)} 至 ${time(g.end)}，空档 ${duration(length)}`,`data-gap="${g.start}" data-end="${g.end}" ${!fits?'disabled':''}`);
}
function agendaPanel(){
  const {busy,rows,free}=intervals(date);
  const items=[...rows.map(s=>({at:minutes(s.start),html:timeBox(s)})),...free.map(g=>({at:g.start,html:gapRow(g)}))];
  const entries=items.sort((a,b)=>a.at-b.at).map(v=>v.html).join('');
  const scroll=rows.length>visibleSlots;
  const active=task(pick);
  return `<section class="agenda${scroll?' zone':''}">
    <div class="section-head"><h2>日程 ${count(rows.length)}</h2>
      <small>已排 ${duration(busy)}</small>${ico('calendar','top','查看周日历')}</div>
    ${active?`<div class="pick-tip">${safe(active.title)}　${estimate(active)} 分${b('cancel','取消','link')}</div>`:''}
    ${active&&!free.some(g=>g.end-g.start>=estimate(active))?b('plan:'+active.id,'无合适空档，手动选时','link'):''}
    ${scroll?`<section class="agenda-scroll" data-desk-agenda="${date}" tabindex="0"
      aria-label="日程 · 共 ${rows.length} 个时段，可上下滚动" style="--visible-slots:${visibleSlots}">${entries}</section>`:entries}
    ${rows.length?'':empty('点击空档，选择任务或新建日程。')}
  </section>`;
}
function feedbackRow(f){
  const status=f.status==='待处理'?'<u aria-label="待处理"></u>':`<small>${safe(f.status)}</small>`;
  const from=f.from||'反馈';
  return b('feedback:'+f.id,`<i>${safe(from.slice(0,1))}</i><span>${safe(f.title)}</span>${status}`,'feedback-row',from+'，'+f.title+'，'+f.status,`${tone(f.projectId)} data-content="${f.id}"`);
}
function feedbackPanel(){
  const open=d.feedback.filter(f=>!f.resolved);
  return `<section class="feedback">${header('未结反馈',open.length,'feedback','收件箱')}${open.map(feedbackRow).join('')}</section>`;
}
function bookRow(o){
  return b('book:'+o.id,art('book',15)+`<span>${safe(o.title)}</span><small>${o.page} / ${o.pages||'—'} ${safe(o.unit||'页')}</small>`,'book-line','','data-content="'+o.id+'"');
}
function booksPanel(){
  return `<section class="reading">${header('继续阅读',d.books.length,'books','书架')}${d.books.map(bookRow).join('')}</section>`;
}

function render(){
  d.live?.changed();
  agendaWindow.capture();
  indexBookings();
  if(pick&&(!canWork(task(pick))||onDay(task(pick),date)))pick='';
  if(projectFilter&&!project(projectFilter))projectFilter='';
  const key=document.activeElement?.dataset.action;
  const focusedSlot=document.activeElement?.closest('.agenda [data-desk-slot]')?.dataset.deskSlot;
  work.className=[embedded&&'embedded',readable&&'readable',wide&&'wide'].filter(Boolean).join(' ');
  work.innerHTML=chrome();
  bindArrange(work,{d,week:true,day:date,render,jump,notice,convert:f=>add(f.projectId,f),
    plan:({task:t,date:target,minute,end,slot})=>plan(t.id,minute,end,target,slot)});
  const list=work.querySelector('.agenda-scroll');
  // Keep the drag surface on the whole panel, but anchor the clock to the scrolling rows.
  if(list)delete list.parentElement.dataset.deskAgenda;
  agendaWindow.bind(list,{day:date});
  if(key&&!modal.open){
    // A task title and several appointments can all have the same action.
    const selector=focusedSlot?`.agenda [data-desk-slot="${CSS.escape(focusedSlot)}"] .event`:`[data-action="${CSS.escape(key)}"]`;
    const target=Array.from(work.querySelectorAll(selector)).find(e=>e.getClientRects().length);
    if(target)target.focus({preventScroll:true});
    else if(focusedSlot)list?.focus({preventScroll:true});
  }
}
const stack=[];
function close(){
  modal.close();stack.length=0;modal.replaceChildren();
}
function show(){
  const state=stack.at(-1);
  modal.className=state.cls;
  modal.innerHTML=`<header class="modal-head">${stack.length>1?ico('back','chevron','返回','prev'):''}<h2 id="modal-title">${safe(state.title)}</h2>${ico('close','plus','关闭','cross')}</header>
    <div class="modal-body">${state.body()}</div>`;
  if(!modal.open)modal.showModal();
  preview();
  modal.scrollTop=0;
  (modal.querySelector('[autofocus]')||modal.querySelector('.cross')).focus({preventScroll:true});
}
function pop(title,body,cls=''){
  stack.push({title,body,cls});show();
}
function back(){stack.pop();if(stack.length)show();else close();}
function clearNotice(){
  clearTimeout(toastTimer);undo=null;
  document.querySelector('#status').replaceChildren();
}
function notice(message,restore=null){
  const status=document.querySelector('#status');
  clearTimeout(toastTimer);undo=restore;
  status.innerHTML=safe(message)+(undo?b('undo','撤销','undo'):'');
  toastTimer=setTimeout(clearNotice,4200);
}
function jump(day,section='tasks'){
  if(modal.open)close();
  date=day;pick='';filter='open';mobile=section;projectFilter='';
  render();window.scrollTo(0,0);
}
const submit=(text,extra='')=>`<p role="alert"></p><div class="actions">${extra}${b('back','取消','soft')}<button type="submit" class="primary">${text}</button></div>`;
const dayInput=day=>field('日期',`<input name="day" type="date" value="${day}" min="1900-01-01" max="2099-12-31" required>`);
const startInput=(start,required)=>field(required?'开始时间':'开始时间（选填）',`<input name="start" type="time" value="${start}" ${required?'required':''}>`);
const lengthInput=len=>field('时长（分钟）',`<input name="len" type="number" value="${len}" min="1" max="1440" required>`);
function add(projectId=projectFilter,f=null,start='',len=30){
  const follow=f&&linkedTask(d,f);
  if(follow)return showTask(follow);
  pop(f?'反馈转为任务':'添加任务',()=>`<form data-type="add" data-f="${f?.id||''}">
    ${f?`<details><summary>反馈来源 · ${safe(f.from)}</summary><p class="article">${safe(f.body)}</p></details>`:''}
    ${field('任务名称',`<input name="title" required maxlength="100" value="${safe(f?.title)}" placeholder="输入任务名称" autofocus autocomplete="off">`)}
    ${field('所属项目',`<select name="project"><option value="">独立任务</option>${d.projects.map(p=>`<option value="${p.id}" ${p.id===projectId?'selected':''}>${safe(p.title)}</option>`).join('')}</select>`)}
    <div class="pair">${dayInput(date)}${field('截止日期（选填）','<input name="due" type="date">')}${startInput(start,false)}${lengthInput(len)}</div>
    ${submit('添加任务')}</form>`);
}
function changeStage(t,label){
  const issue=label!=='已取消'&&reopenConflict(d,t);
  if(issue){
    if(modal.open){
      const error=modal.querySelector('[role=alert]')||document.createElement('p');
      error.setAttribute('role','alert');error.textContent=issue;
      const row=modal.querySelector(`.task[data-content="${CSS.escape(t.id)}"]`);
      if(row)row.after(error);else modal.querySelector('.modal-body').append(error);
      error.scrollIntoView({block:'nearest'});
    }else notice(issue);
    return false;
  }
  // A newly restored slot can occupy the destination of an older undo.
  if(undo)clearNotice();
  applyStage(d,t,label);pick='';render();
  return true;
}
previewStages(d,{
  render(){render();if(modal.open)show()},
  save(t,key,label){if(changeStage(t,label)&&modal.open)show()},
  arrange(t){plan(t.id,null,null,d.live?date:t.date||date)}
});
function plan(id,at=null,end=null,day=date,slot=null){
  const selected=task(id),pending=selected?[selected]:waiting();
  if(id&&!selected)return notice('任务已更新，请重新选择。');
  if(selected&&!canWork(selected))return notice('已结束的任务不能排期。');
  if(!pending.length)return add(projectFilter,null,time(at),Math.min(30,end-at));
  const initial=selected||pending.find(t=>estimate(t)<=end-at)||pending[0];
  const original=selected&&(slot||(d.live?onDay(selected,day):d.slots.find(s=>s.taskId===id)));
  const len=original?bookingLength(original):estimate(initial);
  if(at==null&&original&&day===original.date)at=minutes(original.start);
  const start=at??intervals(day,original?.id).free.find(g=>g.end-g.start>=len)?.start;
  pop(original?'调整日程':'安排时间',()=>`<form data-type="plan" data-original="${original?.id||''}">
    ${original?`<p>原时段　${pretty(original.date)}　${original.start} 至 ${original.end}</p>`:''}
    ${end!=null?`<p class="hint">${pretty(day)}　${time(at)} 至 ${time(end)} 可用</p>`:''}
    ${field('任务',`<select name="task">${pending.map(t=>`<option value="${t.id}" ${t.id===initial.id?'selected':''}>${safe(t.title)}（${estimate(t)} 分钟）</option>`).join('')}</select>`)}
    <div class="pair sp-fields">${dayInput(day)}${startInput(start!=null?time(start):'',true)}${lengthInput(len)}</div>
    <output class="proposal"></output>
    ${submit('确认排期',original?b('unset:'+initial.id,'取消时段','link'):end!=null?b('new-gap:'+at,'新建任务','link','',`data-size="${Math.min(30,end-at)}"`):'')}
    </form>`);
}
function preview(){
  const form=modal.querySelector('[data-type="plan"]');
  if(!form)return;
  const v=Object.fromEntries(new FormData(form)),t=task(v.task);
  let error=check(v.day,v.start,+v.len,form.dataset.original);
  if(!t)error='任务已更新，请重新选择。';
  const fit=error&&v.day&&+v.len>0?intervals(v.day,form.dataset.original).free.find(g=>g.end-g.start>=+v.len):null;
  if(!v.start&&v.day&&+v.len>0&&!fit)error='无合适空档，请调整日期、时间或时长。';
  form.querySelector('[role="alert"]').textContent=error;
  const output=form.querySelector('output');
  renderSchedulePicker(form.elements.start,output,{
    minutes:+v.len,slots:daySlots(d,v.day).filter(s=>s.id!==form.dataset.original&&s.busy!==false),from:480,until:1260
  });
  output.textContent=error?'':`${pretty(v.day)}　${v.start} 至 ${time(minutes(v.start)+Number(v.len))}${t.due?'，截止日仍为 '+pretty(t.due):''}`;
  if(fit)output.innerHTML=b('fit:'+fit.start,'改用 '+time(fit.start)+' 的空档','link');
  form.querySelector('[type="submit"]').disabled=!!error;
}
function showProject(p){
  if(!p)return notice('项目已更新，请重新选择。');
  pop(p.title,()=>`<div class="project-info" ${tone(p.id)}>
    <p>${safe(p.state)}　${completion(p)}　${p.due?pretty(p.due)+' 截止':'未设期限'}</p>${bar(ratio(p))}
    ${d.live?.projectButton(p.id,'link')||''}
    ${d.live&&p.autoProgress?`<p><small>任务动态${p.autoStamp?'　'+safe(p.autoStamp):''}</small><br>${safe(p.autoProgress)}</p>`:''}
    <p>${safe(p.progress||'尚未更新')}</p><small>${safe(p.source)}　${p.updated?pretty(p.updated)+' 更新':''}</small>
    <div class="hint">下一步　${safe(p.next||'尚未指定')}</div></div>
    <div class="section-head"><h3>项目任务</h3>${b('add:'+p.id,art('plus',14)+'添加任务','link')}</div>
    ${d.tasks.filter(t=>t.projectId===p.id).map(t=>taskRow(t,'project')).join('')}
    ${d.notes.filter(n=>n.projectId===p.id).map(n=>b('note:'+n.id,art('notes',15)+safe(n.title),'text-row')).join('')}`);
}
function showTask(t,slotId){
  if(!t)return notice('任务已更新，请重新选择。');
  const source=d.feedback.find(f=>f.id===t.feedbackId||f.taskId===t.id);
  const booking=d.live&&(bookings.get(t.id)?.find(s=>s.id===slotId)||onDay(t,date)||(!inDay(t,date)&&bookings.get(t.id)?.[0]));
  const start=d.live?booking?.start:t.time;
  const planned=booking?.date||(d.live&&inDay(t,date)?date:t.date);
  pop('任务详情',()=>`<div class="task-info">
    <h3>${safe(t.title)}</h3>${project(t.projectId)?b('project:'+t.projectId,art('folder',16)+safe(projectLabel(t.projectId)),'link'):''}
    ${source?b('feedback:'+source.id,art('feedback',15)+'反馈来源 · '+safe(source.title),'text-row'):''}
    ${t.note?`<p>${safe(t.note)}</p>`:''}
    <p>计划　${pretty(planned)}　${start||'待排'}　${duration(booking?bookingLength(booking):estimate(t))}</p>
    <p>截止　${t.due?pretty(t.due):'未设置'}</p>
    <div class="actions">
      ${project(t.projectId)&&canWork(t)&&project(t.projectId).nextId!==t.id?b('next:'+t.id,'设为下一步','link'):''}
      ${canWork(t)?b('plan:'+t.id,start?'调整日程':'安排时间','soft','',booking?`data-booking="${safe(booking.id)}"`:''):''}
      ${b('finish:'+t.id,canWork(t)?'完成任务':'重新打开','primary')}
    </div></div>`);
}
function searchResult(){
  const query=search.trim().toLowerCase();
  return library().flatMap(([items,cmd,label])=>items
    .filter(item=>(item.title||'').toLowerCase().includes(query))
    .map(item=>b(cmd+':'+item.id,'<small>'+label+'</small> '+safe(item.title||'未命名'),'text-row'))
  ).join('')||empty('未找到匹配内容。');
}
function action(cmd,id,node){
  if(cmd==='back')return back();
  if(cmd==='close')return close();
  if(cmd==='undo'&&undo){if(undo()!==false)notice('已撤销');return;}
  if(cmd==='home')return jump(d.today);
  if(cmd==='menu')return pop('排期菜单',()=>navigation(true),'menu-dialog');
  if(cmd==='mobile'){mobile=id;render();return;}
  if(cmd==='date')return jump(id);
  if(cmd==='shift')return jump(shift(date,+id));
  if(cmd==='add')return add(id);
  if(cmd==='search'){
    search='';return pop('搜索',()=>`<input type="search" aria-label="搜索任务、项目或笔记" name="search" placeholder="搜索任务、项目或笔记" value="${safe(search)}" autofocus><div class="results">${searchResult()}</div>`);
  }
  if(cmd==='theme'){close();return openPreviewTheme(node)}
  if(cmd==='settings')return pop('显示设置',()=>`<div class="settings">
    ${b('theme',art('theme',16)+'本模板外观','text-row')}
    ${b('density','舒展行距'+(readable?art('check',17):''),'text-row','',chosen(readable))}
    ${b('column','加宽日程'+(wide?art('check',17):''),'text-row','',chosen(wide))}
    ${b('reset-layout','恢复默认分区','text-row')}
    <p>周条按八小时显示每天的预计负载。深色为已排时段，浅色为其他任务的预计时长。</p><p>空档按 08:00 至 21:00 计算。选中任务后显示所有匹配时段。${d.live?'Google 日历只读。':'Google 日历为模拟占用。'}</p></div>`);
  if(cmd==='reset-layout'){resetLayout();close();render();notice('已恢复默认分区');return;}
  if(cmd==='density'||cmd==='column'){
    if(cmd==='density'){readable=!readable;rememberRows(readable)}
    else wide=!wide;
    render();show();return;
  }
  if(cmd==='filter'){pick='';filter=id;render();return;}
  if(cmd==='project-filter'){
    if(id){projectFilter=id==='all'?'':id;pick='';filter='open';if(modal.open)close();render();return;}
    return pop('筛选项目',()=>b('project-filter:all','所有项目','text-row')+d.projects.map(p=>b('project-filter:'+p.id,`<i class="dot" ${tone(p.id)}></i>${safe(p.title)}`,'text-row','',chosen(projectFilter===p.id))).join(''));
  }
  if(cmd==='task')return showTask(task(id),node.closest('[data-desk-slot]')?.dataset.deskSlot);
  if(cmd==='project')return showProject(project(id));
  if(cmd==='projects')return pop('全部项目',()=>d.projects.map(projectRow).join(''));
  if(cmd==='tasks')return pop('全部任务',()=>[false,true].map(done=>`<h3>${done?'已完成':'待办'}</h3>`+d.tasks.filter(t=>t.done===done).sort((a,b)=>(a.date||'').localeCompare(b.date||'')).map(t=>taskRow(t,'list')).join('')).join(''));
  if(cmd==='next'){
    const t=task(id),p=t&&project(t.projectId);
    if(!p||!canWork(t))return notice('任务已更新，请重新选择。');
    p.nextId=t.id;d.sync();close();render();notice('已设为项目下一步');return;
  }
  if(cmd==='toggle'||cmd==='finish'){
    const t=task(id),before=t.done?'完成':t.state;
    if(!changeStage(t,canWork(t)?'完成':'待办'))return;
    if(cmd==='finish')back();
    else if(modal.open)show();
    if(!modal.open)notice((t.done?'已完成':'已恢复')+'「'+t.title+'」',()=>changeStage(t,before));
    return;
  }
  if(cmd==='calendar')return pop('本周日历',()=>week().map(day=>{
    const {rows,busy}=intervals(day);
    return `<div class="week-line">${b('date:'+day,`<strong>${pretty(day)}　${dayName(day)}</strong><small>${rows.length} 个时段　${duration(busy)}</small>`,'text-row')}
      ${rows.map(timeBox).join('')}</div>`;
  }).join(''));
  if(cmd==='google'){
    const event=d.slots.find(s=>s.google&&s.id===id);
    if(!event)return notice('日程已更新，请重新选择。');
    return pop('Google 日历',()=>`<h3>${safe(event.title)}</h3><p>${pretty(event.date)}　${event.start} 至 ${event.end}</p><p>${d.live?(event.busy===false?'空闲，只读。':'占用，只读。'):'模拟占用，只读。'}</p>`);
  }
  if(cmd==='cancel'||cmd==='pick'){
    pick=cmd==='cancel'||pick===id?'':id;
    if(mobileWidth.matches)mobile=pick?'slots':'tasks';
    render();return;
  }
  if(cmd==='gap')return plan(pick,+id,+node.dataset.end);
  if(cmd==='plan'){
    const t=task(id);
    if(!t)return notice('任务已更新，请重新选择。');
    const slot=d.live&&bookings.get(id)?.find(s=>s.id===node.dataset.booking);
    if(d.live&&node.dataset.booking&&!slot)return notice('日程已更新，请重新选择。');
    return plan(id,null,null,slot?.date||(!d.live&&t.time?t.date:date),slot);
  }
  if(cmd==='new-gap')return add(projectFilter,null,time(+id),+node.dataset.size);
  if(cmd==='fit'){node.form.elements.start.value=time(+id);preview();return;}
  if(cmd==='unset'){
    const t=task(id),original=d.slots.find(s=>s.id===node.form.dataset.original&&s.taskId===id);
    if(!original)return;
    const len=bookingLength(original);
    setSlot(t,original.date,'',len,original.id);jump(original.date);
    notice('已取消时段，保留任务与截止日',()=>{setSlot(t,original.date,original.start,len,original.id);jump(original.date)});return;
  }
  if(cmd==='feedback'&&!id)return pop('反馈收件箱',()=>d.feedback.map(feedbackRow).join(''));
  if(cmd==='feedback'){
    const f=d.feedback.find(x=>x.id===id);
    if(!f)return notice('反馈已更新，请重新选择。');
    const follow=linkedTask(d,f);
    return pop(f.title,()=>`<small>${safe(f.from)}　${safe(f.status)}　${pretty(f.date)}</small><p>${safe(f.body)}</p>
      ${project(f.projectId)?b('project:'+f.projectId,art('projects',16)+safe(projectLabel(f.projectId)),'text-row'):''}
      <div class="actions">${follow?b('task:'+follow.id,'查看关联任务','primary'):b('convert:'+f.id,'转为任务','primary')}</div>`);
  }
  if(cmd==='convert'){const f=d.feedback.find(x=>x.id===id);return add(f.projectId,f);}
  if(cmd==='notes')return pop('笔记',()=>d.notes.map(n=>b('note:'+n.id,art('notes',15)+safe(n.title)+`<small>${pretty(n.date)}</small>`,'text-row')).join(''));
  if(cmd==='note'){
    const n=d.notes.find(x=>x.id===id);
    if(!n)return notice('笔记已更新，请重新选择。');
    return pop(n.title,()=>`<small>${pretty(n.date)}</small><p class="article">${safe(n.body)}</p>${project(n.projectId)?b('project:'+n.projectId,art('projects',16)+safe(projectLabel(n.projectId)),'text-row'):''}`);
  }
  if(cmd==='books')return pop('阅读',()=>d.books.map(bookRow).join(''));
  if(cmd==='book'){
    const o=d.books.find(x=>x.id===id);
    if(!o)return notice('书籍已更新，请重新选择。');
    return pop(o.title,()=>`<form data-type="book" data-book="${id}">${field('读到第几页'+(o.pages?'（共 '+o.pages+' 页）':''),`<input type="number" name="page" value="${o.page}" min="0" ${o.pages?'max="'+o.pages+'"':''} required autofocus>`)}${submit('更新页码')}</form>`);
  }
  if(cmd==='assistant'){
    if(d.live)return d.live.openAssistant();
    const candidates=waiting().sort((a,b)=>(a.due||'z').localeCompare(b.due||'z')||b.priority-a.priority);
    const picks=intervals(date).free.map(g=>{
      const t=candidates.find(t=>t.minutes<=g.end-g.start);
      if(!t)return '';
      candidates.splice(candidates.indexOf(t),1);
      return b('suggest:'+t.id,`<small>${time(g.start)} 至 ${time(g.start+t.minutes)}</small>${safe(t.title)}${art('chevron',16)}`,'text-row','',`data-start="${g.start}" data-end="${g.end}"`);
    }).join('');
    return pop('工作台助手',()=>`<small>本地规则预览，未连接模型</small><h3>${pretty(date)}的空档建议</h3><p>先看截止日，再按优先级选择能放进空档的任务。确认后才排入日程。</p>${picks||empty('暂时没有合适的待排任务。')}`);
  }
  if(cmd==='suggest')return plan(id,+node.dataset.start,+node.dataset.end);
}
document.addEventListener('click',e=>{
  const node=e.target.closest('[data-action]');
  if(node&&!node.disabled){
    const [cmd,...parts]=node.dataset.action.split(':');action(cmd,parts.length?parts.join(':'):undefined,node);
  }
});
document.addEventListener('keydown',e=>{
  if(e.isComposing)return;
  if(!modal.open&&e.key==='Escape'&&pick){pick='';render();}
  if(!modal.open&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();action('search');}
  if(e.key==='Enter'&&e.target.name==='search'){e.preventDefault();modal.querySelector('.results button')?.click();}
});
modal.addEventListener('cancel',e=>{e.preventDefault();back();});
modal.addEventListener('click',e=>{
  const r=modal.getBoundingClientRect();
  if(e.target===modal&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))close();
});
modal.addEventListener('input',e=>{
  if(e.target.name==='search'){search=e.target.value;modal.querySelector('.results').innerHTML=searchResult();return;}
  if(e.target.name==='task'&&task(e.target.value))e.target.form.elements.namedItem('len').value=estimate(task(e.target.value));
  preview();
});
modal.addEventListener('submit',e=>{
  e.preventDefault();
  const form=e.target,v=Object.fromEntries(new FormData(form));
  const issue=text=>{form.querySelector('[role=alert]').textContent=text;};
  if(form.dataset.type==='book'){
    const item=d.books.find(o=>o.id===form.dataset.book);
    if(!item)return issue('书籍已更新，请重新选择。');
    item.page=Number(v.page);
    close();render();notice('已更新至第 '+item.page+' 页');return;
  }
  const error=v.start&&check(v.day,v.start,Number(v.len),form.dataset.original);
  if(error)return issue(error);
  if(form.dataset.type==='add'){
    if(!v.title.trim())return issue('请输入任务名称。');
    const f=d.feedback.find(x=>x.id===form.dataset.f);
    if(f&&linkedTask(d,f))return issue('该反馈已有关联任务。');
    const t=d.addTask(v.title,v.project,v.day);t.due=v.due;t.minutes=+v.len;
    if(d.live)t.estimate=t.minutes;
    if(f){f.taskId=t.id;f.status='跟进中';t.feedbackId=f.id;}
    const booked=v.start?setSlot(t,v.day,v.start,+v.len):null;
    if(!v.start)d.sync();
    jump(v.day);
    notice('已添加「'+t.title+'」'+(v.start?'，撤销时段将保留任务':''),v.start?()=>{setSlot(t,v.day,'',+v.len,booked.id);jump(v.day)}:null);return;
  }
  const t=task(v.task),original=d.slots.find(s=>s.id===form.dataset.original&&s.taskId===v.task);
  if(!canWork(t))return issue('该任务已结束。');
  if(form.dataset.original&&!original)return issue('时段已更新，请重新选择。');
  const old=original?[original.date,original.start,bookingLength(original)]:[t.date,d.live?'':t.time,t.minutes];
  const booked=setSlot(t,v.day,v.start,+v.len,original?.id);
  jump(v.day,mobileWidth.matches?'slots':'tasks');
  notice('已排入 '+pretty(v.day)+' '+v.start+'，截止日不变',()=>{setSlot(t,...old,booked.id);jump(old[0]||v.day);});
});
function linkRows(target){
  const id=target?.closest?.('.task,.slot')?.dataset.content;
  for(const n of work.querySelectorAll('.columns :is(.task,.slot)'))n.classList.toggle('paired',!!id&&n.dataset.content===id);
}
for(const name of ['pointerover','focusin'])work.addEventListener(name,e=>linkRows(e.target));
for(const name of ['pointerleave','focusout'])work.addEventListener(name,()=>linkRows(null));
d.live?.attach({render,day:()=>date,setDay:next=>{date=next;pick=''},focus:timer=>restoreFocus(d,timer),notify:notice,closeProject:close});
render();
