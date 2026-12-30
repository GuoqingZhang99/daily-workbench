import {makeDesk,countsForProgress} from './dense.js';
import {previewStages,stageAttributes,stageLabel,applyStage} from './preview-stage.js';
import {openPreviewTheme,roomyRows,rememberRows} from './preview-theme.js';
import {art} from './icons.js';
import {destinations,menuToggle,templateTabs,fullPage,bindMenuKeys} from './template-nav.js';
import {renderSchedulePicker,timeLanes,scheduleWindow,saveScheduleWindow,watchScheduleWindow,
  scheduleRange,scheduleGaps,suggestStart,reserveCoverage} from './schedule-picker.js';
import {createAgendaWindow} from './agenda-window.js';
import {placeDialog} from './dialog-position.js';
import {projectSortControl,sortProjectsByChoice} from './project-display.js';
import {guardDialogDraft} from './dialog-draft.js';
import {ordered,sortControl,bindArrange,resetLayout,focusButton} from './tree-arrange.js';
import {restoreFocus} from './tree-focus.js';
import {slotCommand,canWork,linkedTask,daySlots,conflictAt,reopenConflict,bookingLength,minute as minutes,clock as time,h as safe} from './tree-planner.js';

const d=makeDesk(),work=document.querySelector('#work'),modal=document.querySelector('#modal');
bindMenuKeys(modal);
const agendaWindow=createAgendaWindow(),visibleSlots=9;
const listWindows=new Map(['projects','notes','feedback','reading'].map(key=>[key,createAgendaWindow()]));
const listSizes=new ResizeObserver(entries=>{
  for(const {target:list} of entries){
    const overflow=list.scrollHeight>list.clientHeight+1;
    list.parentElement.querySelector('.week-scroll-hint').hidden=!overflow;
    list.tabIndex=overflow?0:-1;
  }
});
let projectOrder='';
const embedded=window!==window.top;
let date=d.today,filter='open',pick='',toastTimer,search='',wide=false,readable=roomyRows(),mobile='tasks',projectFilter='';
let undo=null;
let hours=scheduleWindow(d);
const now=()=>d.live?.now()??0;
let displayMinute=now();
const windowText=()=>time(hours.start)+'–'+time(hours.end);
const inWindow=(day,rows)=>({slots:rows,...scheduleRange(hours,day,d.today,now())});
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
const plannedOn=(t,day)=>d.live?!!t.dayPlans?.includes(day):t.date===day;
const estimate=t=>d.live?t.estimate||0:t.minutes;
// An appointment on another day never covers today's daily plan.
function coverage(t,day){
  const rows=(bookings.get(t.id)||[]).filter(s=>s.date===day);
  return reserveCoverage(rows,{estimate:estimate(t),today:d.today,minute:displayMinute});
}
// A missing estimate may use a short preview, but contributes no invented
// minutes to the weekly load. Booking time never changes a task estimate.
const suggestedLength=(t,day)=>coverage(t,day).remaining||30;
function inDay(t,day){
  if(!d.live)return t.date===day;
  if(t.done)return t.completedDays?.length?t.completedDays.includes(day):t.completedOn===day;
  return t.dates?.includes(day)||t.dayPlans?.includes(day)||t.date===day||t.due===day||!!onDay(t,day);
}
const taskTime=(t,day)=>d.live?onDay(t,day)?.start||'':t.time;
const todayTasks=day=>d.tasks.filter(t=>inDay(t,day)&&countsForProgress(t)&&(!projectFilter||projectFilter===t.projectId));
const waiting=()=>d.tasks.filter(t=>canWork(t)&&(!taskTime(t,date)||d.live&&coverage(t,date).remaining>0)&&
  (!t.date||t.date<=date||inDay(t,date))&&(!projectFilter||projectFilter===t.projectId))
  .sort((a,b)=>Number(plannedOn(b,date))-Number(plannedOn(a,date)));
const tabs=()=>[
  ['open','待办',todayTasks(date).filter(canWork)],
  ['done','已完成',todayTasks(date).filter(t=>t.done)],
  ['late','逾期',d.tasks.filter(t=>canWork(t)&&t.due&&t.due<d.today&&(!projectFilter||t.projectId===projectFilter))],
];
const navItems=[...destinations,['feedback','反馈','feedback'],['books','阅读','book']];
const library=()=>[[d.tasks,'task','任务'],[d.projects,'project','项目'],[d.feedback,'feedback','反馈'],[d.notes,'note','笔记'],[d.books,'book','阅读']];
function listPanel(cls,title,cmd,text,rows,control=''){
  return `<section class="${cls}">
    <div class="section-head"><h2>${title} ${count(rows.length)}<small class="week-scroll-hint" hidden>可滚动</small></h2>${control}${b(cmd,text+art('chevron',13),'link')}</div>
    <div class="week-list" role="region" tabindex="-1" aria-label="${title} · 共 ${rows.length} 条">${rows.join('')}</div>
  </section>`;
}

function intervals(day,skip){
  const rows=daySlots(d,day).filter(s=>s.id!==skip).sort((a,b)=>a.start.localeCompare(b.start));
  return {busy:timeLanes(rows).busy,free:scheduleGaps(inWindow(day,rows)),rows};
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
  const commands=menu?`<small class="template-group">排期操作</small>${b('settings',art('settings',17)+'排期显示设置','rail-link')+
    b('project-filter',art('folder',17)+'按项目筛选','rail-link')+b(d.live?'planner':'calendar',art('calendar',17)+'打开周排期','rail-link')}`:'';
  return `${b('add',art('plus',17)+'快速记录','quick')}
    ${commands}
    <small class="template-group">工作</small>${menuLinks()}
    ${d.projects.length?'<small class="template-group">项目快捷入口</small>':''}${d.projects.map(p=>b('project:'+p.id,`<i class="dot" ${tone(p.id)}></i>${safe(p.title)}`,'rail-link')).join('')}`;
}
function chrome(){
  return `${embedded?'':`<aside class="rail">
    <div class="brand">${art('supervise',19)}日常工作台</div>
    ${navigation()}
  </aside>`}
  <div class="shell">
    <header class="top">
      ${menuToggle('排期','data-action="menu"','icon menu')}
      <nav class="template-tabs" aria-label="主要页面">${templateTabs(key=>`class="top-link" data-action="${key}"`)}</nav>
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
    const tasks=d.tasks.filter(t=>countsForProgress(t)&&inDay(t,day));
    const scheduled=intervals(day).busy;
    let unplanned=0,unknown=0;
    for(const t of tasks){
      // An isolated deadline is a reminder, not a second planned workload.
      if(!canWork(t)||!plannedOn(t,day))continue;
      const c=coverage(t,day);
      if(c.needsEstimate)unknown++;
      else unplanned+=c.remaining;
    }
    const total=scheduled+unplanned,pct=n=>100*n/Math.max(hours.end-hours.start,total);
    const detail=`${tasks.length} 项任务，已排 ${duration(scheduled)}，日计划${day<d.today?'未排':'还需安排'} ${duration(unplanned)}${unknown?'，另有 '+unknown+' 项待估':''}`;
    const load=unknown?(total?'≥'+shortDuration(total):'待估'):shortDuration(total);
    return b('date:'+day,`<span>${dayName(day)} <b>${Number(day.slice(-2))}</b></span>
      <span class="load" aria-hidden="true"><i style="width:${pct(scheduled)}%"></i><i style="width:${pct(unplanned)}%"></i></span>
      <small>${tasks.length}项<span>${load}</span></small>`,'day',`${pretty(day)} ${dayName(day)}，${detail}`,chosen(day===date)+` data-dropday="${day}"`);
  }).join('')}</div>`;
}

function taskRow(t,context=''){
  const interactive=!context&&canWork(t);
  const booking=onDay(t,date)||(context&&bookings.get(t.id)?.[0]);
  const start=d.live?booking?.start:t.time;
  const markers=(t.important??t.priority===3?`<i role="img" aria-label="重要">${art('flag',13)}</i>`:'')+
    (t.urgent?`<i role="img" aria-label="紧急" class="urgent">${art('bolt',13)}</i>`:'');
  const due=t.due&&t.due<=d.today&&!t.done;
  const dueOnly=d.live&&interactive&&t.due===date&&!plannedOn(t,date)&&!booking;
  const c=interactive&&booking&&d.live?coverage(t,date):null;
  const label=estimate(t)?estimate(t)+'分':'待估';
  const extra=c?.remaining>0?(c.remaining>999?'续排':'续'+c.remaining+'分'):c?.review?'再排':'';
  const lengthLabel=extra?'已排 '+c.booked+' 分，'+(c.remaining?'还需安排 '+c.remaining+' 分':'时段已过，可再排一段'):'';
  const place=canWork(t)?b((interactive&&!start?'pick:':'plan:')+t.id,
    `${art(start?'clock':'plus',13)}${start||label}`,'place'+(start?' timed':''),(start?'调整':'安排')+'「'+t.title+'」',
    booking?`data-booking="${safe(booking.id)}"`:pick===t.id?'aria-pressed="true"':''):`<small class="done-time">${start||label}</small>`;
  return `<div class="task ${t.done?'done':''} ${pick===t.id?'picking':''}" ${tone(t.projectId)} data-content="${t.id}"
    ${interactive?`draggable="true" data-drag="${t.id}"`:''}>
    ${b('toggle:'+t.id,`<i>${t.done?art('check',13):t.state==='已取消'?'×':''}</i>`,'check',(t.state==='已取消'?'重新打开 · ':'')+t.title,`role="checkbox" aria-checked="${t.done}"`)}
    ${b('task:'+t.id,`<span>${safe(t.title)}</span>${markers}${dueOnly?'<small class="due-only">仅到期</small>':''}`,'task-title',t.title+(dueOnly?'，仅到期，未加入日计划':due?'，'+pretty(t.due)+'到期':''))}
    ${context==='project'?`<span class="due">${pretty(t.date)}</span>`:b('project:'+t.projectId,`<i class="dot"></i><span>${safe(shortName(t.projectId))}</span>`,'owner',projectLabel(t.projectId),t.projectId?'':'disabled')}
    <button type="button" class="task-state" ${stageAttributes(t)}>${stageLabel(t)}</button>
    ${extra?`<div class="week-booked">${place}${b('pick:'+t.id,extra,'continue','续排「'+t.title+'」 · '+lengthLabel,chosen(pick===t.id))}</div>`:place}
    ${context?'':focusButton(t)}
  </div>`;
}
function tasksPanel(){
  const groups=tabs(),rows=ordered(d,groups.find(([k])=>filter===k)[2]);
  const list=d.tasks.filter(t=>plannedOn(t,date)&&countsForProgress(t)&&(!projectFilter||projectFilter===t.projectId));
  const done=list.filter(t=>t.done).length;
  return `<section class="task-list" aria-label="任务">
    <div class="tabs">${groups.map(([key,title,arr])=>b('filter:'+key,title+count(arr.length),'','',chosen(filter===key))).join('')}
      ${sortControl()}${b('project-filter',art('settings',14)+(projectFilter?'已筛选':'筛选'),'link','筛选项目',chosen(!!projectFilter))}
    </div>
    ${projectFilter?b('project-filter:all',safe(projectLabel(projectFilter))+art('plus',15),'clear-filter','取消项目筛选'):''}
    ${rows.map(t=>taskRow(t)).join('')||empty('该组没有任务。')}
    <div class="day-summary" title="只统计明确加入当天计划的任务，时段与截止提醒单独显示">${art('today',15)}日计划 ${done}/${list.length}
      ${bar(list.length?100*done/list.length:0)}${b('tasks','全部任务'+art('chevron',13),'link')}</div>
  </section>`;
}
function projectRow(p){
  const pct=ratio(p);
  const iconIndex=(Number(p.mark)||d.projects.indexOf(p)+1)-1;
  return `<div class="project" ${tone(p.id)} data-content="${p.id}">
    ${b('project:'+p.id,`<i>${art(p.icon||['bolt','folder','book','chart','image','notes','media','travel'][iconIndex%8],15)}</i><strong>${safe(shortName(p.id))}</strong>`,'project-title',p.title)}
    ${p.nextId&&task(p.nextId)?b('task:'+p.nextId,art('arrow',12)+`<span>${safe(p.next)}</span>`,'next','下一步，'+p.next):`<span class="next">${d.live?safe(p.next||'尚未指定'):'确认交付'}</span>`}
    ${b('project:'+p.id,`<span>${pct==null?'未拆分':pct+'%'}</span>${bar(pct)}`,'progress',`${p.title}，${completion(p)}`)}
    <small class="project-deadline" title="${p.due?'截止 '+safe(p.due):'未设截止日期'}">${p.due?safe(p.due.slice(5).replace('-','/')):'未定'}</small>
  </div>`;
}
function projectsPanel(){
  const list=d.projects.filter(p=>!projectFilter||projectFilter===p.id);
  return listPanel('projects','项目进度','projects','查看全部',sortProjectsByChoice(list,projectOrder).map(projectRow),projectSortControl(projectOrder));
}
function notesPanel(){
  return listPanel('notes','最近笔记','notes','全部笔记',d.notes.map(n=>
    b('note:'+n.id,art('note',15)+`<span>${safe(n.title)}</span><small>${pretty(n.date)}</small>`,
      'note-row','',`title="${safe(n.title)}" data-content="${n.id}"`)));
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
  if(!t&&length<hours.step)return '';
  const fits=!t||suggestedLength(t,date)<=length;
  const split=d.live&&t&&!fits;
  const label=split?'可先排一段':fits&&t?'可排空档':'空档';
  const title=`${time(g.start)} 至 ${time(g.end)}，${label} ${duration(length)}`;
  return b('gap:'+g.start,`<time>${time(g.start)}</time><span>${art('plus',13)} ${label} ${duration(length)}</span>`,
    'gap'+(t&&fits?' available':''),title,`data-gap="${g.start}" data-end="${g.end}" ${!fits&&!split?'disabled':''}`);
}
function agendaPanel(){
  const {busy,rows,free}=intervals(date);
  const items=[...rows.map(s=>({at:minutes(s.start),html:timeBox(s)})),...free.map(g=>({at:g.start,html:gapRow(g)}))];
  const entries=items.sort((a,b)=>a.at-b.at).map(v=>v.html).join('');
  const scroll=rows.length>visibleSlots;
  const active=task(pick);
  const length=active&&suggestedLength(active,date);
  const manual=active&&!free.some(g=>g.end-g.start>=length);
  const remaining=free.reduce((n,g)=>n+g.end-g.start,0);
  const availability=date<d.today?'已过日期':remaining?'可排 '+shortDuration(remaining):'无剩余空档';
  const scheduleLink=d.live?b('planner','周排期'+art('top',13),'link week-link','打开周排期 · '+pretty(date)):'';
  return `<section class="agenda${scroll?' zone':''}">
    <div class="section-head"><h2>日程 ${count(rows.length)}</h2>
      <small>已排 ${duration(busy)}</small>${ico('calendar','calendar','查看周日历')}${scheduleLink}</div>
    ${d.live?`<div class="week-availability">
      ${b('hours',art('clock',13)+windowText(),'link','可用时间 · '+windowText()+' · '+hours.step+' 分钟精度')}
      <span>${availability}</span>${b('manual',art('plus',12)+(date<d.today?'补记时段':'手动安排'),'link')}
    </div>`:''}
    ${active?`<div class="pick-tip"><span>${safe(active.title)} · ${estimate(active)?duration(length):'待估，暂按 30 分钟预览'}</span>${b('cancel','取消','link')}</div>`:''}
    ${manual?b('extra:'+active.id,(remaining?'可拆分或':'无合适空档，')+'手动选时','link'):''}
    ${scroll?`<section class="agenda-scroll" data-desk-agenda="${date}" tabindex="0"
      aria-label="日程 · 共 ${rows.length} 个时段，可上下滚动" style="--visible-slots:${visibleSlots}">${entries}</section>`:entries}
    ${rows.length?'':empty(entries?'点击空档，选择任务或新建日程。':'当天还没有安排。')}
  </section>`;
}
function feedbackRow(f){
  const status=f.status==='待处理'?'<u aria-label="待处理"></u>':`<small>${safe(f.status)}</small>`;
  const from=f.from||'反馈';
  return b('feedback:'+f.id,`<i>${safe(from.slice(0,1))}</i><span>${safe(f.title)}</span>${status}`,'feedback-row',from+'，'+f.title+'，'+f.status,`${tone(f.projectId)} data-content="${f.id}"`);
}
function feedbackPanel(){
  const open=d.feedback.filter(f=>!f.resolved);
  return listPanel('feedback','未结反馈','feedback','收件箱',open.map(feedbackRow));
}
function bookRow(o){
  return b('book:'+o.id,art('book',15)+`<span>${safe(o.title)}</span><small>${o.page} / ${o.pages||'—'} ${safe(o.unit||'页')}</small>`,'book-line','',`title="${safe(o.title)}" data-content="${o.id}"`);
}
function booksPanel(){
  return listPanel('reading','继续阅读','books','书架',d.books.map(bookRow));
}

function resetProjectSort(){
  const sorted=!!projectOrder;
  projectOrder='';
  return sorted;
}
work.addEventListener('change',e=>{
  if(!e.target.matches('[data-project-sort]'))return;
  projectOrder=e.target.value;
  work.querySelector('.projects .week-list').scrollTop=0;
  render();
});
function render(){
  d.live?.changed();
  agendaWindow.capture();
  listSizes.disconnect();
  for(const view of listWindows.values())view.capture();
  displayMinute=now();
  indexBookings();
  if(pick&&!canWork(task(pick)))pick='';
  if(projectFilter&&!project(projectFilter))projectFilter='';
  const key=document.activeElement?.dataset.action;
  const focusedSort=document.activeElement?.matches('[data-project-sort]');
  const focusedBox=document.activeElement?.closest('[data-box]')?.dataset.box;
  const focusedSlot=document.activeElement?.closest('.agenda [data-desk-slot]')?.dataset.deskSlot;
  work.className=[embedded&&'embedded',readable&&'readable',wide&&'wide'].filter(Boolean).join(' ');
  work.innerHTML=chrome();
  bindArrange(work,{d,week:true,day:date,render,jump,notice,resetProjectSort,convert:f=>add(f.projectId,f),
    plan:({task:t,date:target,minute,end,slot})=>plan(t.id,minute,end,target,slot)});
  const list=work.querySelector('.agenda-scroll');
  // Keep the drag surface on the whole panel, but anchor the clock to the scrolling rows.
  if(list)delete list.parentElement.dataset.deskAgenda;
  agendaWindow.bind(list,{day:date});
  for(const [name,view] of listWindows){
    const section=work.querySelector('.'+name+' .week-list');
    view.bind(section);
    listSizes.observe(section);
  }
  if(focusedSort)work.querySelector('[data-project-sort]').focus({preventScroll:true});
  if(key&&!modal.open){
    // A task, its project next step and several slots can share one action.
    const scope=focusedBox?`[data-box="${CSS.escape(focusedBox)}"] `:'';
    const selector=focusedSlot?`.agenda [data-desk-slot="${CSS.escape(focusedSlot)}"] .event`:`${scope}[data-action="${CSS.escape(key)}"]`;
    const target=Array.from(work.querySelectorAll(selector)).find(e=>e.getClientRects().length);
    if(target)target.focus({preventScroll:true});
    else if(focusedSlot)list?.focus({preventScroll:true});
  }
}
const stack=[];
const dialogDraft=guardDialogDraft(modal,{back,close});
function close(){
  modal.close();stack.length=0;modal.replaceChildren();
}
// The full calendar and this layout subscribe to the same workspace preference.
// Keep the drag source and its drop target mounted through commit or cancel.
// The preview can use the latest preference without replacing a draft.
const afterDrag=new MutationObserver(()=>{
  if(work.querySelector('.trial-source'))return;
  afterDrag.disconnect();
  render();preview();
});
watchScheduleWindow(d,next=>{
  hours=next;
  const source=work.querySelector('.trial-source');
  if(source)afterDrag.observe(source,{attributes:true,attributeFilter:['class']});
  else {render();preview()}
});
function show(){
  const state=stack.at(-1);
  modal.className=state.cls;
  modal.innerHTML=`<header class="modal-head">${stack.length>1?ico('back','chevron','返回','prev'):''}<h2 id="modal-title">${safe(state.title)}</h2>${ico('close','plus','关闭','cross')}</header>
    <div class="modal-body">${state.body()}</div>`;
  if(!modal.open)modal.showModal();
  preview();
  dialogDraft.remember();
  modal.scrollTop=0;
  placeDialog(modal,!!modal.querySelector('.task-info'));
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
const nextFree=(day,len,omit)=>suggestStart({
  ...inWindow(day,daySlots(d,day)),minutes:len,ignoreId:omit
});
function plan(id,at=null,end=null,day=date,slot=null,extra=false){
  const selected=task(id),pending=selected?[selected]:waiting();
  if(id&&!selected)return notice('任务已更新，请重新选择。');
  if(selected&&!canWork(selected))return notice('已结束的任务不能排期。');
  const space=end==null?1440:end-at;
  if(!pending.length)return add(projectFilter,null,at==null?'':time(at),Math.min(30,space));
  const initial=selected||pending.find(t=>suggestedLength(t,day)<=space)||pending[0];
  const original=selected&&!extra&&(slot||(d.live?onDay(selected,day):d.slots.find(s=>s.taskId===id)));
  const len=original?bookingLength(original):Math.min(suggestedLength(initial,day),space);
  if(at==null&&original&&day===original.date)at=minutes(original.start);
  const start=at??nextFree(day,len,original?.id);
  const continuation=d.live&&selected&&!original&&onDay(initial,day);
  const choice=t=>{
    const c=coverage(t,day);
    const label=c.needsEstimate?'待估':c.status==='partial'?'还需安排 '+c.remaining+' 分钟':duration(c.estimate);
    return `<option value="${t.id}" ${t.id===initial.id?'selected':''}>${safe(t.title)}（${label}）</option>`;
  };
  pop(original?'调整日程':continuation?'续排时段':'安排时间',()=>`<form data-type="plan" data-original="${original?.id||''}" data-space="${space}">
    ${original?`<p>原时段　${pretty(original.date)}　${original.start} 至 ${original.end}</p>`:''}
    ${end!=null?`<p class="hint">${pretty(day)}　${time(at)} 至 ${time(end)} 可用</p>`:''}
    ${field('任务',`<select name="task">${pending.map(choice).join('')}</select>`)}
    <div class="pair sp-fields">${dayInput(day)}${startInput(start!=null?time(start):'',true)}${lengthInput(len)}</div>
    <div class="week-fit"><small>${windowText()} · ${hours.step} 分钟精度</small>${b('find-gap','找空档','link')}</div>
    <output class="proposal"></output>
    <div class="week-preview" role="status"></div>
    ${submit('确认排期',original?b('unset:'+initial.id,'取消时段','link'):end!=null?b('new-gap:'+at,'新建任务','link','',`data-size="${Math.min(30,end-at)}"`):'')}
    </form>`);
}
function preview(){
  const form=modal.querySelector('[data-type="plan"]');
  if(!form)return;
  const v=Object.fromEntries(new FormData(form)),t=task(v.task);
  let error=check(v.day,v.start,+v.len,form.dataset.original);
  if(!t)error='任务已更新，请重新选择。';
  const fit=error&&t&&v.day&&+v.len>0?nextFree(v.day,+v.len,form.dataset.original):null;
  if(!v.start&&v.day&&+v.len>0&&fit==null)error='无合适空档，请调整日期、时间或时长。';
  form.querySelector('[role="alert"]').textContent=error;
  const output=form.querySelector('output');
  renderSchedulePicker(form.elements.start,output,{
    ...inWindow(v.day,daySlots(d,v.day).filter(s=>s.id!==form.dataset.original)),minutes:+v.len
  });
  form.querySelector('.week-fit small').textContent=windowText()+' · '+hours.step+' 分钟精度';
  output.textContent=error?'':`${pretty(v.day)}　${v.start} 至 ${time(minutes(v.start)+Number(v.len))}${t.due?'，截止日仍为 '+pretty(t.due):''}`;
  if(fit!=null)output.innerHTML=b('fit:'+fit,'改用 '+time(fit)+' 的空档','link');
  const hints=[];
  if(t&&v.day&&d.live){
    const c=coverage(t,v.day);
    if(c.needsEstimate)hints.push('任务未估时，仅设置这次时长');
    if(!form.dataset.original&&c.booked)hints.push('当天已排 '+duration(c.booked)+'，新增一段并保留原时段');
    if(!form.dataset.original&&c.remaining>+v.len&&+v.len>0)hints.push('本次排入后还需安排 '+duration(c.remaining-v.len));
    if(v.start&&(v.day<d.today||v.day===d.today&&minutes(v.start)<now()))hints.push('开始时间已过，保存为补记');
    else if(v.start&&(minutes(v.start)<hours.start||minutes(v.start)+Number(v.len)>hours.end))hints.push('时段在可用时间范围外');
    if(!d.live.calendarChecked?.(v.day))hints.push('Google 日历未核对，仅检查本机时段');
    hints.push('只调整日程，日计划与周计划不变');
  }
  form.querySelector('.week-preview').textContent=hints.join('。');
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
  const c=coverage(t,planned);
  const planLabels=[];
  if(d.live){
    if(plannedOn(t,planned))planLabels.push('已加入当天计划');
    if(t.weekPlans?.includes(week()[0]))planLabels.push('已加入本周计划');
    if(!planLabels.length)planLabels.push('未加入所选日、周计划');
  }
  pop('任务详情',()=>`<div class="task-info">
    <h3>${safe(t.title)}</h3>${project(t.projectId)?b('project:'+t.projectId,art('folder',16)+safe(projectLabel(t.projectId)),'link'):''}
    ${source?b('feedback:'+source.id,art('feedback',15)+'反馈来源 · '+safe(source.title),'text-row'):''}
    ${t.note?`<p>${safe(t.note)}</p>`:''}
    ${d.live?`<p>计划　${planLabels.join(' · ')}</p>
      <p>本次　${start?pretty(planned)+' '+start+' 至 '+booking.end:'尚无时段'}</p>
      <p>预计　${c.needsEstimate?'待估':duration(c.estimate)}${c.booked?' · 当天已排 '+duration(c.booked):''}${c.remaining>0&&canWork(t)?' · 还需安排 '+duration(c.remaining):''}</p>
      ${canWork(t)&&c.review?'<p class="hint">当天时段已结束，任务仍未完成。</p>':''}`:
      `<p>计划　${pretty(planned)}　${start||'待排'}　${duration(booking?bookingLength(booking):estimate(t))}</p>`}
    <p>截止　${t.due?pretty(t.due):'未设置'}</p>
    <div class="actions">
      ${project(t.projectId)&&canWork(t)&&project(t.projectId).nextId!==t.id?b('next:'+t.id,'设为下一步','link'):''}
      ${canWork(t)?b('plan:'+t.id,start?'调整日程':'安排时间','soft','',booking?`data-booking="${safe(booking.id)}"`:''):''}
      ${canWork(t)&&booking?b('extra:'+t.id,'再排一段','link','',`data-day="${booking.date}"`):''}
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
  if(cmd==='back')return dialogDraft.leave(back);
  if(cmd==='close')return dialogDraft.leave(close);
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
  if(cmd==='planner'&&d.live){
    if(modal.open)close();
    return d.live.openPage('calendar/planner');
  }
  if(cmd==='hours')return pop('可用时间',()=>`<form data-type="hours">
    <div class="pair">
      ${field('每日从',`<input name="from" type="time" required value="${time(hours.start)}">`)}
      ${field('至',`<input name="until" type="time" required value="${time(hours.end%1440)}">`)}
    </div>
    ${field('找空档优先对齐',`<select name="step">${[15,5].map(n=>`<option value="${n}" ${hours.step===n?'selected':''}>${n} 分钟</option>`).join('')}</select>`)}
    <p>与「计划与日历」共用设置。只影响空档推荐和可用时间统计，不会移动日程。结束 00:00 表示当日结束。</p>
    ${submit('应用',b('reset-hours','恢复默认','link'))}
  </form>`);
  if(cmd==='reset-hours')return dialogDraft.leave(()=>applyHours(null));
  if(cmd==='settings')return pop('显示设置',()=>`<div class="settings">
    ${b('theme',art('theme',16)+'本模板外观','text-row')}
    ${b('density','舒展行距'+(readable?art('check',17):''),'text-row','',chosen(readable))}
    ${b('column','加宽日程'+(wide?art('check',17):''),'text-row','',chosen(wide))}
    ${d.live?b('hours',art('clock',17)+'可用时间 · '+windowText(),'text-row'):''}
    ${b('reset-layout','恢复默认分区','text-row')}
    <p>周条深色为已排时段，重叠只计一次。浅色为日计划预估还未排入的部分。≥ 表示另有任务待估。</p>
    <p>空档按 ${windowText()} 计算。${d.live?'今天只推荐当前时刻之后的空档，仍可手动补记。Google 日历只读。':'Google 日历为模拟占用。'}</p></div>`);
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
  if(cmd==='projects')return pop('全部项目',()=>fullPage(d,'projects')+d.projects.map(projectRow).join(''));
  if(cmd==='tasks')return pop('全部任务',()=>fullPage(d,'tasks')+[false,true].map(done=>`<h3>${done?'已完成':'待办'}</h3>`+d.tasks.filter(t=>t.done===done).sort((a,b)=>(a.date||'').localeCompare(b.date||'')).map(t=>taskRow(t,'list')).join('')).join(''));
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
  if(cmd==='calendar')return pop('本周日历',()=>fullPage(d,'calendar')+week().map(day=>{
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
  if(cmd==='gap')return plan(pick,+id,+node.dataset.end,date,null,!!d.live);
  if(cmd==='manual')return plan(pick,null,null,date,null,true);
  if(cmd==='extra')return plan(id,null,null,node.dataset.day||date,null,true);
  if(cmd==='plan'){
    const t=task(id);
    if(!t)return notice('任务已更新，请重新选择。');
    const slot=d.live&&bookings.get(id)?.find(s=>s.id===node.dataset.booking);
    if(d.live&&node.dataset.booking&&!slot)return notice('日程已更新，请重新选择。');
    return plan(id,null,null,slot?.date||(!d.live&&t.time?t.date:date),slot);
  }
  if(cmd==='new-gap')return dialogDraft.leave(()=>add(projectFilter,null,time(+id),+node.dataset.size));
  if(cmd==='fit'){node.form.elements.start.value=time(+id);preview();return;}
  if(cmd==='find-gap'){
    const {day,start,len}=node.form.elements;
    const suggested=nextFree(day.value,+len.value,node.form.dataset.original);
    if(suggested==null){
      node.form.querySelector('.week-preview').textContent='所选日没有足够的连续空档，可手动选时、缩短时长或换日。';
    }else{
      start.value=time(suggested);preview();
    }
    return;
  }
  if(cmd==='unset')return dialogDraft.leave(()=>{
    const t=task(id),original=d.slots.find(s=>s.id===node.form.dataset.original&&s.taskId===id);
    if(!original)return;
    const len=bookingLength(original);
    setSlot(t,original.date,'',len,original.id);jump(original.date);
    notice('已取消时段，保留任务与截止日',()=>{setSlot(t,original.date,original.start,len,original.id);jump(original.date)});
  });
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
  if(cmd==='notes')return pop('笔记',()=>fullPage(d,'notes')+d.notes.map(n=>b('note:'+n.id,art('notes',15)+safe(n.title)+`<small>${pretty(n.date)}</small>`,'text-row')).join(''));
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
modal.addEventListener('input',e=>{
  if(e.target.name==='search'){search=e.target.value;modal.querySelector('.results').innerHTML=searchResult();return;}
  if(e.target.name==='task'&&task(e.target.value)){
    const form=e.target.form;
    form.elements.len.value=Math.min(+form.dataset.space,suggestedLength(task(e.target.value),form.elements.day.value));
  }
  preview();
});
function applyHours(value){
  if(!saveScheduleWindow(d,value)){
    modal.querySelector('[role=alert]').textContent='未能保存可用时间，请检查浏览器的本机存储设置。';
    return;
  }
  close();
  notice('可用时间已更新 · '+windowText());
}
modal.addEventListener('submit',e=>{
  e.preventDefault();
  const form=e.target,v=Object.fromEntries(new FormData(form));
  const issue=text=>{form.querySelector('[role=alert]').textContent=text;};
  if(form.dataset.type==='hours'){
    const start=minutes(v.from),end=minutes(v.until)||1440;
    if(start>=end)return issue('结束时间应晚于开始时间，00:00 表示当日结束。');
    return applyHours({start,end,step:+v.step});
  }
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
  const old=original?[original.date,original.start,bookingLength(original)]:[d.live?date:t.date,d.live?'':t.time,t.minutes];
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
