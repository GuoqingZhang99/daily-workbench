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
import {guardDialogDraft,changedDraft} from './dialog-draft.js';
import {ordered,sortControl,bindArrange,resetLayout,focusButton} from './tree-arrange.js';
import {restoreFocus} from './tree-focus.js';
import {slotCommand,canWork,linkedTask,daySlots,conflictAt,reopenConflict,bookingLength,watchFeedbackDraft,hideFeedbackDrafts,
  minute as minutes,clock as time,h as safe} from './tree-planner.js';

const d=makeDesk(),work=document.querySelector('#work'),modal=document.querySelector('#modal');
bindMenuKeys(modal);
const agendaWindow=createAgendaWindow(),taskWindow=createAgendaWindow();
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
let undo=null,onlyWhole=false,confirmed=[],saving=false;
let hours=scheduleWindow(d);
const now=()=>d.live?.now()??0;
let displayMinute=now(),displayDay=d.today;
// The desk can deliberately use a sample date. Only advance it by the
// workspace's elapsed calendar days if a preview spans midnight.
const scheduleEpoch={day:d.today,clock:d.live?.currentDay?.()};
function scheduleToday(){
  if(!scheduleEpoch.clock)return d.today;
  const current=d.live.currentDay();
  if(current===scheduleEpoch.clock)return d.today;
  return shift(scheduleEpoch.day,(Date.parse(current)-Date.parse(scheduleEpoch.clock))/864e5);
}
const windowText=()=>time(hours.start)+'–'+time(hours.end);
const inWindow=(day,rows)=>({slots:rows,...scheduleRange(hours,day,scheduleToday(),now())});
const calendarNote=day=>day&&d.live&&!d.live.calendarChecked?.(day)?
  '<small class="week-calendar">Google 日历未核对，仅检查本机时段。</small>':'';
const mobileWidth=matchMedia('(max-width:719px)');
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
const dayBookings=(t,day)=>(bookings.get(t.id)||[]).filter(s=>s.date===day);
const plannedOn=(t,day)=>d.live?!!t.dayPlans?.includes(day):t.date===day;
const estimate=t=>d.live?t.estimate||0:t.minutes;
// An appointment on another day never covers today's daily plan.
function coverage(t,day){
  const rows=dayBookings(t,day);
  return reserveCoverage(rows,{estimate:estimate(t),today:displayDay,minute:displayMinute});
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
const waiting=(day=date)=>d.tasks.filter(t=>canWork(t)&&(!taskTime(t,day)||d.live&&coverage(t,day).remaining>0)&&
  (!t.date||t.date<=day||inDay(t,day))&&(!projectFilter||projectFilter===t.projectId))
  .sort((a,b)=>Number(plannedOn(b,day))-Number(plannedOn(a,day)));
function needsSlot(t,day){
  if(!canWork(t)||!plannedOn(t,day))return false;
  const c=coverage(t,day);
  return c.needsEstimate?!c.booked:c.remaining>0;
}
const tabs=info=>[
  ['open','待办',todayTasks(date).filter(canWork)],
  ['pending','待排',todayTasks(date).filter(t=>needsSlot(t,date))],
  ['review','复查',todayTasks(date).filter(t=>canWork(t)&&(coverage(t,date).review||info.affected.has(t.id)))],
  ['done','已完成',todayTasks(date).filter(t=>t.done)],
  ['late','逾期',d.tasks.filter(t=>canWork(t)&&t.due&&t.due<displayDay&&(!projectFilter||t.projectId===projectFilter))],
].filter(([key,,items])=>key!=='review'||items.length||filter===key);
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
const span=g=>g.end-g.start;
function dayInfo(day){
  const {busy,free,rows}=intervals(day);
  const total=free.reduce((sum,g)=>sum+span(g),0);
  const longest=free.reduce((a,g)=>!a||span(g)>span(a)?g:a,null);
  const tasks=d.tasks.filter(t=>countsForProgress(t)&&inDay(t,day));
  let needed=0,unknown=0,uncovered=0;
  for(const t of tasks){
    if(!canWork(t)||!plannedOn(t,day))continue;
    const c=coverage(t,day);
    if(c.needsEstimate)unknown++;
    if(needsSlot(t,day))uncovered++;
    needed+=c.remaining??0;
  }
  // Keep already confirmed overlaps visible without changing or deleting them.
  // Times touching at one endpoint and free provider entries are not overlaps.
  const overlaps=new Set(),affected=new Set();
  let active;
  for(const row of rows){
    if(row.busy===false||day<displayDay||day===displayDay&&minutes(row.end)<=displayMinute)continue;
    if(active&&minutes(row.start)<minutes(active.end)){
      for(const item of [row,active]){
        overlaps.add(item.id);
        if(item.taskId)affected.add(item.taskId);
      }
    }
    if(!active||minutes(row.end)>minutes(active.end))active=row;
  }
  return {busy,free,rows,total,longest,tasks,needed,unknown,uncovered,overlaps,affected};
}
// Compare the uncovered estimate once for each available interval. Both the
// summary and the agenda use these labels and the very same exact endpoints.
function gapFit(t,g,day){
  const c=coverage(t,day),need=c.remaining,space=g?span(g):1440;
  const take=Math.min(need||30,space);
  const match=!need||!g?'manual':need<=space?'whole':'partial';
  return {c,match,take,left:space-take,rest:need?need-take:0};
}
function gapMatch(t,g){
  if(!t)return 'free';
  const {match}=gapFit(t,g,date);
  return match==='partial'&&(!d.live||onlyWhole)?'short':match;
}
const gapLabel={free:'空档',manual:'自定时长',whole:'可排整段',partial:'可分段',short:'放不下'};
const fitsGap=(t,g)=>gapMatch(t,g)==='whole';
function timeBand(info,from){
  const percent=t=>Math.max(0,Math.min(100,(t-hours.start)*100/(hours.end-hours.start)));
  const band=(a,z)=>`left:${percent(a)}%;width:${percent(z)-percent(a)}%`;
  const bars=info.rows.filter(s=>s.busy!==false&&minutes(s.end)>hours.start&&minutes(s.start)<hours.end);
  const lanes=timeLanes(bars).byId;
  const nowMark=date===displayDay&&displayMinute>=hours.start&&displayMinute<hours.end;
  const segments=[
    ...bars.map(s=>{
      const {lane,count}=lanes.get(s.id);
      const at=minutes(s.start),end=minutes(s.end);
      const label=`${s.start} 至 ${s.end} 已占用 · ${shortDuration(end-at)}`;
      const style=band(at,end)+`;top:${100*lane/count}%;height:${100/count}%`;
      return {at,html:b('band-slot:'+s.id,`<i class="reserved${pick&&s.taskId===pick?' selected':''}"></i>`,
        'segment',label,`data-time-id="s:${safe(s.id)}" style="${style}"`)};
    }),
    ...info.free.map(g=>{
      const state=gapMatch(task(pick),g);
      const label=`${time(g.start)} 至 ${time(g.end)} 空档 · ${shortDuration(span(g))}${pick?'，'+gapLabel[state]:''}`;
      return {at:g.start,html:b('band-gap:'+g.start,`<i class="vacant"></i>`,'segment',label,
        `data-time-id="g:${g.start}" data-match="${state}" style="${band(g.start,g.end)}"`)};
    })
  ];
  return `<div class="capacity-track" aria-label="每日可用范围 ${windowText()}">
    <time>${time(hours.start)}</time>
    <div class="range" role="group" aria-label="已占时段与空档">
      ${segments.sort((a,b)=>a.at-b.at).map(s=>s.html).join('')}
      <i class="elapsed" style="${band(hours.start,from)}"></i>
      ${nowMark?`<i class="needle" style="left:${percent(displayMinute)}%"></i>`:''}
    </div><time>${time(hours.end)}</time>
  </div>`;
}
function daySummary(info){
  const {total,longest,needed,unknown,uncovered}=info;
  const deficit=needed-total;
  const past=date<displayDay;
  const shortage=!past&&deficit>0;
  const message=past?'已过日期':shortage?'缺 '+shortDuration(deficit):total===0?'无剩余空档':'';
  const from=scheduleRange(hours,date,displayDay,displayMinute).from;
  return `<section class="capacity" aria-label="所选日的剩余时间">
    <div class="fit-stats${unknown&&message?' extra-count':''}">
      <span>可排 <b>${shortDuration(total)}</b></span>
      ${b('longest',`最长连续 <b>${shortDuration(longest?span(longest):0)}</b>`,'cap-link',longest?'定位最长空档 '+time(longest.start)+' 至 '+time(longest.end):'没有剩余空档',longest?'':'disabled')}
      ${b('pending',`日计划待排 <b>${shortDuration(needed)}</b>${unknown?'<span>另有 '+unknown+' 项待估</span>':''}`,'cap-link','查看当天日计划待排的 '+uncovered+' 项任务')}
      ${shortage?b('shortage',message+art('chevron',12),'shortage','缺 '+duration(deficit)+'，查看 '+uncovered+' 项待排任务'):message?`<strong class="shortage">${message}</strong>`:''}
    </div>
    ${timeBand(info,from)}
  </section>`;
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
  return navItems.map(([key,label,pic])=>{
    const scope=key==='tasks'?'未完成 '+d.tasks.filter(canWork).length:key==='feedback'?'全部 '+d.feedback.length:'';
    return b(key,art(pic,17)+label+(scope?'<small>'+scope+'</small>':''),'rail-link','',
      chosen(key==='home')+(key==='tasks'?' data-task-scope="open"':''));
  }).join('');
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
  const info=dayInfo(date);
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
        <h1>${date===displayDay?'今天':pretty(date)}</h1>
        <span>${date===displayDay?pretty(date)+'，':''}星期${dayName(date).at(-1)}</span>
        <div class="navdate">
          ${ico('shift:-1','chevron','前一天','prev')}${ico('shift:1','chevron','后一天')}
          ${date!==displayDay?b('date:'+displayDay,'回今天','link'):''}
        </div>
        <div class="toolbar">
          ${ico('settings','settings','显示设置')}
          ${ico('theme','theme','本模板外观')}
          ${b('add',art('plus',16)+'添加任务','primary')}
        </div>
      </div>${strip(info)}${daySummary(info)}
      <div class="mobile-switch">${[['tasks','任务'],['slots','日程'],['projects','项目'],['feedback','反馈'],['notes','笔记'],['books','阅读']].map(([key,label])=>b('mobile:'+key,label,'','',chosen(mobile===key))).join('')}</div>
      <div class="columns" data-mobile="${mobile}">
        <div class="left">${tasksPanel(info)}${projectsPanel()}${notesPanel()}</div>
        <div class="right">${agendaPanel(info)}${feedbackPanel()}${booksPanel()}</div>
      </div>
    </main>
  </div>`;
}
function strip(selected){
  return `<div class="strip" aria-label="每周任务量与预计总时长">${week().map(day=>{
    const {tasks,busy:scheduled,needed:unplanned,unknown}=day===date?selected:dayInfo(day);
    const total=scheduled+unplanned,pct=n=>100*n/Math.max(hours.end-hours.start,total);
    const detail=`${tasks.length} 项任务，已排 ${duration(scheduled)}，日计划${day<displayDay?'未排':'还需安排'} ${duration(unplanned)}${unknown?'，另有 '+unknown+' 项待估':''}`;
    const load=unknown?(total?'≥'+shortDuration(total):'待估'):shortDuration(total);
    return b('date:'+day,`<span>${dayName(day)} <b>${Number(day.slice(-2))}</b></span>
      <span class="load" aria-hidden="true"><i style="width:${pct(scheduled)}%"></i><i style="width:${pct(unplanned)}%"></i></span>
      <small>${tasks.length}项<span>${load}</span></small>`,'day',`${pretty(day)} ${dayName(day)}，${detail}`,chosen(day===date)+` data-dropday="${day}"`);
  }).join('')}</div>`;
}

function taskRow(t,context='',info=null){
  const interactive=!context&&canWork(t);
  const booking=onDay(t,date)||(context&&bookings.get(t.id)?.[0]);
  const segments=d.live&&booking?dayBookings(t,booking.date).length:0;
  const start=d.live?booking?.start:t.time;
  const markers=(t.important??t.priority===3?`<i role="img" aria-label="重要">${art('flag',13)}</i>`:'')+
    (t.urgent?`<i role="img" aria-label="紧急" class="urgent">${art('bolt',13)}</i>`:'');
  const due=t.due&&t.due<=displayDay&&!t.done;
  const dueOnly=d.live&&interactive&&t.due===date&&!plannedOn(t,date)&&!booking;
  const c=interactive&&booking&&d.live?coverage(t,date):null;
  const label=estimate(t)?estimate(t)+'分':'待估';
  const extra=c?.remaining>0?(c.remaining>999?'续排':'续'+c.remaining+'分'):c?.review?'再排':'';
  const overlap=info?.affected.has(t.id);
  const firstIssue=overlap?'时段重叠':c?.review&&canWork(t)?'时段已过':'';
  const lengthLabel=extra?'已排 '+c.booked+' 分，'+(c.remaining?'还需安排 '+c.remaining+' 分':'时段已过，可再排一段'):'';
  const place=canWork(t)&&segments>1?
    b('bookings:'+t.id,segments+' 段'+art('chevron',11),'place timed multiple',
      pretty(booking.date)+'「'+t.title+'」有 '+segments+' 段，选择要调整的时段',`data-day="${booking.date}"`):
    canWork(t)?b((interactive&&!start?'pick:':'plan:')+t.id,
    `${art(start?'clock':'plus',13)}${start||(interactive?'<span class="pick-label">排期</span><span class="pick-value">'+label+'</span>':label)}`,'place'+(start?' timed':''),(start?'调整':'安排')+'「'+t.title+'」',
    booking?`data-booking="${safe(booking.id)}"`:pick===t.id?'aria-pressed="true"':''):`<small class="done-time">${start||label}</small>`;
  const chosenRow=!context&&pick===t.id;
  return `<div class="task ${t.done?'done':''} ${chosenRow?'picking':''}" ${tone(t.projectId)} data-content="${t.id}"
    ${interactive?`draggable="true" data-drag="${t.id}"`:''}>
    ${b('toggle:'+t.id,`<i>${t.done?art('check',13):t.state==='已取消'?'×':''}</i>`,'check',(t.state==='已取消'?'重新打开 · ':'')+t.title,`role="checkbox" aria-checked="${t.done}"`)}
    ${b('task:'+t.id,`<span>${safe(t.title)}</span>${markers}${dueOnly?'<small class="due-only">仅到期</small>':''}${firstIssue?'<small class="row-issue">'+firstIssue+'</small>':''}`,'task-title',t.title+(dueOnly?'，仅到期，未加入日计划':due?'，'+pretty(t.due)+'到期':''))}
    ${context==='project'?`<span class="due">${pretty(t.date)}</span>`:b('project:'+t.projectId,`<i class="dot"></i><span>${safe(shortName(t.projectId))}</span>`,'owner',projectLabel(t.projectId),t.projectId?'':'disabled')}
    <button type="button" class="task-state" ${stageAttributes(t)}>${stageLabel(t)}</button>
    ${context?'':`<small class="estimate">${estimate(t)?estimate(t)+' 分':'待估'}</small>`}
    ${extra?`<div class="week-booked">${place}${b('pick:'+t.id,extra,'continue','续排「'+t.title+'」 · '+lengthLabel,chosen(chosenRow))}</div>`:place}
    ${context?'':focusButton(t)}
  </div>`;
}
function tasksPanel(info){
  const groups=tabs(info),rows=ordered(d,groups.find(([k])=>filter===k)[2]);
  const list=d.tasks.filter(t=>plannedOn(t,date)&&countsForProgress(t)&&(!projectFilter||projectFilter===t.projectId));
  const done=list.filter(t=>t.done).length;
  return `<section class="task-list" aria-label="任务">
    <div class="tabs">${groups.map(([key,title,arr])=>b('filter:'+key,title+count(arr.length),'','',chosen(filter===key))).join('')}
      ${sortControl()}${b('project-filter',art('settings',14)+(projectFilter?'已筛选':'筛选'),'link','筛选项目',chosen(!!projectFilter))}
    </div>
    ${projectFilter?b('project-filter:all',safe(projectLabel(projectFilter))+art('plus',15),'clear-filter','取消项目筛选'):''}
    ${rows.length?`<div class="task-columns" aria-hidden="true"><span>任务</span><span>项目</span><span>状态</span><span>预估</span><span>时段</span></div>`:''}
    <div class="schedule-tasks" tabindex="${rows.length>9?'0':'-1'}" role="region" aria-label="任务清单">
      ${rows.map(t=>taskRow(t,'',info)).join('')||`<div class="empty tasks-empty">${filter==='pending'?'当天日计划没有待排任务':filter==='open'?'当天没有待办':filter==='review'?'没有需要复查的时段':'该组没有任务'}${filter==='open'?b('add','添加任务','link'):b('filter:open','查看待办','link')}</div>`}
    </div>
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
function timeBox(s,info=null){
  const title=s.google?(d.live?'Google 日历，只读':'Google 日历模拟时段，只读'):s.taskId?'查看任务':'查看资料';
  const conflict=info?.overlaps.has(s.id);
  const current=info&&date===displayDay&&minutes(s.start)<=displayMinute&&displayMinute<minutes(s.end);
  const flags=conflict?'重叠':s.busy===false?'空闲':current?'当前':'';
  const edit=info&&s.taskId&&!s.google&&!s.readOnly&&canWork(task(s.taskId));
  const selected=info&&(s.taskId===pick&&pick||confirmed.includes(s.id));
  return `<div class="slot${s.done?' finished':''}${selected?' matched':''}${conflict?' conflict':''}${current?' running':''}" data-content="${safe(s.taskId||s.id)}" ${tone(s.projectId)}
    ${info?`data-time-id="s:${safe(s.id)}"`:''} ${s.google?`data-desk-locked="${s.start}"`:`data-desk-slot="${s.id}"`}>
    <time>${s.start}${info?'<span>–'+s.end+'</span>':''}</time>
    ${b(slotCommand(s),
      `<span>${s.google?art('lock',12):s.done?art('check',13):''}${safe(s.title)}</span>${flags?'<small class="slot-flag">'+flags+'</small>':''}<small>${s.google?(d.live?'Google':'Google 模拟'):info?shortDuration(bookingLength(s)):s.end}</small>`,'event',title+'，'+s.title+'，'+s.start+' 至 '+s.end+(flags?'，'+flags:''))}
    ${edit?b('plan:'+s.taskId,art('pencil',13),'slot-edit','调整「'+s.title+'」的 '+s.start+' 时段',`data-booking="${safe(s.id)}"`):''}
  </div>`;
}
function gapRow(g,longest){
  const length=span(g),t=task(pick),state=gapMatch(t,g);
  const blocked=state==='short';
  const end=t&&!blocked?Math.min(g.end,g.start+suggestedLength(t,date)):g.end;
  const detail=state==='free'?'空档 '+shortDuration(length):state==='short'?shortDuration(length)+' · 放不下':
    state==='partial'?'可分段 · 先排 '+shortDuration(length):state==='manual'?'试排 '+shortDuration(end-g.start):
    '整段 '+shortDuration(end-g.start);
  const title=`${time(g.start)} 至 ${time(g.end)}，空档 ${duration(length)}${t?'，'+detail:''}`;
  return b('gap:'+g.start,`<time>${time(g.start)}<span>–${time(g.end)}</span></time>
    <span class="gap-fill">${blocked?'':art('plus',13)} ${detail}${t&&!blocked&&end!==g.end?'<small>至 '+time(end)+'</small>':''}</span>
    <span class="gap-meter" aria-hidden="true"><i></i></span>`,
    'gap'+(state==='whole'?' available':''),title,`data-gap="${g.start}" data-end="${g.end}" data-match="${state}"
    data-time-id="g:${g.start}" style="--relative-length:${length/span(longest)}" ${blocked?'disabled':''}`);
}
// Use the fewest gaps that can hold the remaining work. Never split without
// a separate preview and an explicit confirmation of the chosen times.
function splitProposal(t,free){
  const need=coverage(t,date).remaining;
  if(!d.live||!need||free.some(g=>span(g)>=need))return [];
  const chosen=[];
  let total=0;
  for(const g of [...free].sort((a,b)=>span(b)-span(a)).slice(0,4)){
    chosen.push(g);total+=span(g);
    if(total>=need)break;
  }
  if(total<need)return [];
  let remaining=need;
  return chosen.sort((a,b)=>a.start-b.start).map(g=>{
    const len=Math.min(span(g),remaining);
    remaining-=len;
    return {start:g.start,end:g.start+len};
  });
}
function selection(t,info){
  const c=coverage(t,date),len=suggestedLength(t,date);
  const fitting=info.free.filter(g=>fitsGap(t,g)).length;
  const split=!onlyWhole&&splitProposal(t,info.free);
  const remaining=c.needsEstimate?'未估时，暂按 30 分钟预览':c.remaining?'待排 '+duration(c.remaining):'再排一段，暂按 30 分钟预览';
  const message=!info.free.length?'可手动选时或换日':!c.remaining?'可选空档并调整时长':fitting?fitting+' 个空档可整段排入':'整段还差 '+shortDuration(len-span(info.longest));
  return `<div class="pick-tip">
    <div class="selection-title"><b>${safe(t.title)}</b>${b('cancel','取消选择','link')}</div>
    <div class="selection-options"><span>${remaining} · ${message}</span>
    ${c.remaining&&info.free.some(g=>!fitsGap(t,g))?b('whole',onlyWhole?art('check',13)+'只排整段':'只排整段','link','只排整段',chosen(onlyWhole)):''}
    ${split?.length?b('split:'+t.id,'预览分 '+split.length+' 段','link split-action'):''}
    </div></div>`;
}
function agendaPanel(info){
  const {busy,rows,free}=info;
  const items=[...rows.map(s=>({at:minutes(s.start),html:timeBox(s,info)})),...free.map(g=>({at:g.start,html:gapRow(g,info.longest)}))];
  const entries=items.sort((a,b)=>a.at-b.at).map(v=>v.html).join('');
  const active=task(pick);
  const scheduleLink=d.live?b('planner','周排期'+art('top',13),'link week-link','打开周排期 · '+pretty(date)):'';
  return `<section class="agenda zone">
    <div class="section-head"><h2>日程 ${count(rows.length)}</h2>
      <small>已排 ${duration(busy)}</small>${ico('calendar','calendar','查看周日历')}${scheduleLink}</div>
    ${d.live?`<div class="week-availability">
      ${b('hours',art('clock',13)+windowText(),'link','可用时间 · '+windowText()+' · '+hours.step+' 分钟精度')}
      <span>${free.length?'空档 '+free.length+' 段':date<displayDay?'已过日期':'无剩余空档'}</span>${b('manual',art('plus',12)+(date<displayDay?'补记时段':'手动安排'),'link')}
    </div>`:''}
    ${active?selection(active,info):''}
    <section class="agenda-scroll" data-desk-agenda="${date}" tabindex="0"
      aria-label="日程 · 共 ${rows.length} 个时段与 ${free.length} 个空档">${entries}</section>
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
// Long task titles, split reservations and the narrow two-line layout have
// different row heights. Fit whole rows before restoring each list's scroll.
function fitLists(){
  for(const list of work.querySelectorAll('.schedule-tasks,.agenda-scroll')){
    if(!list.clientWidth)continue;
    const style=getComputedStyle(list),box=list.getBoundingClientRect();
    const floor=list.classList.contains('schedule-tasks')?50:12;
    const visible=innerHeight-box.top-scrollY-floor;
    const max=Math.min(parseFloat(style.maxHeight),Math.max(235,visible));
    let height=0,cut=false;
    for(const row of list.children){
      if(row.hasAttribute('data-agenda-now'))continue;
      const bottom=row.getBoundingClientRect().bottom+list.scrollTop-box.top;
      if(bottom>max+.5){cut=true;break}
      height=bottom;
    }
    list.style.height=cut&&height>0?height+'px':'';
  }
}
// Do not cut off the timing line of the last visible candidate. On short
// phones the whole dialog scrolls, so no secondary list height is needed.
function fitCandidateList(){
  const area=modal.querySelector('.fit-choices:not([hidden])');
  if(!area?.clientWidth)return;
  const max=parseFloat(getComputedStyle(area).maxHeight);
  area.style.height='';
  if(Number.isFinite(max)&&area.scrollHeight>area.clientHeight){
    const top=area.getBoundingClientRect().top-area.scrollTop;
    let height=0;
    for(const row of area.querySelectorAll('.fit-choice')){
      const bottom=row.getBoundingClientRect().bottom-top+1;
      if(bottom>max+.5)break;
      height=bottom;
    }
    if(height)area.style.height=height+'px';
  }
  area.classList.toggle('short-list',area.scrollHeight<=area.clientHeight+1&&modal.scrollHeight<=modal.clientHeight+1);
}
window.addEventListener('resize',()=>{fitLists();fitCandidateList()});
function render(){
  d.live?.changed();
  agendaWindow.capture();
  taskWindow.capture();
  listSizes.disconnect();
  for(const view of listWindows.values())view.capture();
  displayMinute=now();displayDay=scheduleToday();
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
  fitLists();
  agendaWindow.bind(list,{day:date});
  taskWindow.bind(work.querySelector('.schedule-tasks'),{day:date+'/'+filter+'/'+projectFilter});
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
  // A repeated tap must not land on a newly exposed save, remove or state
  // control. Use the same geometric positioning as task details, not a timer.
  placeDialog(modal,!!modal.querySelector('form,.task-info,.task,.settings,.nearby-times'));
  fitCandidateList();
  const previous=state.returnTo&&modal.querySelector(state.returnTo.selector);
  if(previous)modal.scrollTop=state.returnTo.top;
  (previous||modal.querySelector('[autofocus]')||modal.querySelector('.cross')).focus({preventScroll:true});
  if(previous)previous.scrollIntoView({block:'nearest'});
}
function pop(title,body,cls='',feedbackId){
  stack.push({title,body,cls,feedbackId});show();
}
function back(){stack.pop();if(stack.length)show();else close();}
// The bridge has removed the records, but an open editor can delay repaint.
// Remove the matching detail (including its cached title) from every level
// of the back stack. Never recreate an unrelated form or its current input.
function feedbackHidden(ids){
  const current=stack.at(-1);
  hideFeedbackDrafts(ids);
  for(let i=stack.length-1;i>=0;i--){
    if(ids.has(stack[i].feedbackId))stack.splice(i,1);
  }
  if(current&&ids.has(current.feedbackId)){
    if(stack.length)show();else close();
  }else if(modal.open){
    for(const row of modal.querySelectorAll('[data-action^="feedback:"]')){
      if(ids.has(row.dataset.action.slice('feedback:'.length)))row.remove();
    }
    if(stack.length===1)modal.querySelector('.modal-head [data-action=back]')?.remove();
    const count=modal.querySelector('[data-action=feedback] small');
    if(count)count.textContent='全部 '+d.feedback.length;
  }
  render();
}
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
  date=day;pick='';filter='open';mobile=section;projectFilter='';confirmed=[];onlyWhole=false;
  render();window.scrollTo(0,0);
}
const submit=(text,extra='')=>`<p role="alert"></p><div class="actions">${extra}${b('back','取消','soft')}<button type="submit" class="primary">${text}</button></div>`;
const dayInput=day=>field('日期',`<input name="day" type="date" value="${day}" min="1900-01-01" max="2099-12-31" required>`);
const startInput=(start,required)=>field(required?'开始时间':'开始时间（选填）',`<input name="start" type="time" value="${start}" ${required?'required':''}>`);
const lengthInput=len=>field('时长（分钟）',`<input name="len" type="number" value="${len}" min="1" max="1440" required>`);
function add(projectId=projectFilter,f=null,start='',len=30,day=date){
  if(f&&!d.feedback.includes(f))return notice('这条反馈已不可见。');
  const follow=f&&linkedTask(d,f);
  if(follow)return showTask(follow);
  pop(f?'反馈转为任务':'添加任务',()=>`<form data-type="add" data-f="${f?.id||''}" ${start?'data-gap-bound':''}>
    ${f?`<details><summary>反馈来源 · ${safe(f.from)}</summary><p class="article">${safe(f.body)}</p></details>`:''}
    ${field('任务名称',`<input name="title" required maxlength="100" value="${safe(f?.title)}" placeholder="输入任务名称" autofocus autocomplete="off">`)}
    ${field('所属项目',`<select name="project"><option value="">独立任务</option>${d.projects.map(p=>`<option value="${p.id}" ${p.id===projectId?'selected':''}>${safe(p.title)}</option>`).join('')}</select>`)}
    <div class="pair">${dayInput(day)}${field('截止日期（选填）','<input name="due" type="date">')}${startInput(start,false)}${lengthInput(len)}</div>
    <div class="week-preview" role="status"></div>
    ${submit('添加任务')}</form>`,'',f?.id);
  if(f)watchFeedbackDraft(modal.querySelector('form'),f.id,'week-convert');
}
async function changeStage(t,label){
  if(saving)return false;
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
  // A cancelled task's original bookings are hidden from this view. The
  // server checks them and may ask for approval to restore an overlap.
  // Leave the directory/details intact until the answer has been accepted.
  if(t.state==='已取消'&&label!=='已取消'&&d.live?.flush){
    if(!await commitChanges(()=>applyStage(d,t,label)))return false;
  }else applyStage(d,t,label);
  pick='';render();
  return true;
}
previewStages(d,{
  appointment:t=>dayBookings(t,d.live?date:t.date||date),
  render(){render();if(modal.open)show()},
  async save(t,key,label){if(await changeStage(t,label)&&modal.open)show()},
  arrange(t){plan(t.id,null,null,d.live?date:t.date||date)}
});
const nextFree=(day,len,omit)=>suggestStart({
  ...inWindow(day,daySlots(d,day)),minutes:len,ignoreId:omit
});
function freeAt(day,start,skip){
  if(!day||!start)return null;
  const at=minutes(start);
  const free=intervals(day,skip).free.find(g=>g.start<=at&&at<g.end);
  return free&&{start:at,end:free.end};
}
function choiceLabel(t,day){
  const c=coverage(t,day);
  const label=c.needsEstimate?'待估':c.status==='partial'?'还需安排 '+c.remaining+' 分钟':duration(c.estimate);
  return `${safe(t.title)}（${label}）`;
}
// Compare only the uncovered minutes on the date in the form. Neither an
// existing booking on another date nor the 30 min preview is an estimate.
function fitGroups(tasks,day,g){
  const groups={whole:[],partial:[],manual:[],unknown:[]};
  const titles={whole:'可整段排入',partial:'可分段',manual:g?'已排足，可再加一段':'手动安排',unknown:'待估时'};
  for(const t of tasks){
    const {match,c,take,left,rest}=gapFit(t,g,day);
    const key=c.needsEstimate?'unknown':match;
    const detail=key==='whole'?`排 ${take} 分，${left?'余 '+left+' 分':'正好'}`:
      key==='partial'?`先排 ${take} 分，还需 ${rest} 分`:
      c.needsEstimate||!c.remaining?`试排 ${take} 分，可调整`:`待排 ${take} 分`;
    const covered=c.booked?'已排 '+c.booked+' 分':'';
    const info=[covered,!plannedOn(t,day)&&'未入日计划'].filter(Boolean).join(' · ');
    const label=`${safe(t.title)}${info?' · '+info:''}，${detail}`;
    groups[key].push({id:t.id,detail,label,name:safe(t.title),info,option:choiceLabel(t,day)});
  }
  return Object.entries(groups).filter(([,list])=>list.length).map(([key,list])=>({key,title:titles[key],list}));
}
function fitChoices(form,day,g){
  const area=form.querySelector('.fit-choices'),menu=form.elements.task;
  const signature=[day,g?.start,g?.end].join(':');
  if(area.dataset.range===signature)return;
  area.dataset.range=signature;
  const value=menu.value;
  const items=waiting(day),selected=task(value);
  // Changing the target date updates its candidates but must not clear a
  // task the user deliberately picked (e.g. already covered on that day).
  if(canWork(selected)&&!items.includes(selected))items.push(selected);
  const planned=items.filter(t=>plannedOn(t,day)).length;
  form.querySelector('.fit-counts').textContent=items.length?
    '日计划内 '+planned+' 项 · 计划外 '+(items.length-planned)+' 项，排期不改计划':'这一天没有候选任务，可换一天或新建任务。';
  const groups=fitGroups(items,day,g);
  const shortcuts=(current)=>groups.map(({key,title,list},index)=>index===current?'':
    b('fit-section:'+key,(key==='whole'?'整段':key==='partial'?'分段':key==='unknown'?'待估':'另排')+' '+list.length+art('chevron',12),
      'link'+(index<current?' before':''),'定位'+title+'的 '+list.length+' 项任务')).join('');
  area.innerHTML=groups.map(({key,title,list},index)=>`<section data-match="${key}">
    <div class="fit-heading"><h3>${title} ${count(list.length)}</h3>${shortcuts(index)}</div>
    ${list.map(({id,detail,label,name,info})=>b('choose-gap:'+id,
      `<span>${name}${info?'<small>'+info+'</small>':''}</span><strong>${detail}</strong>`,
      'fit-choice','',`aria-label="${label}" ${chosen(id===value)}`)).join('')}
    </section>`).join('');
  // The native selector remains available for quick task changes after
  // choosing a row. Keep its entries and keyboard options in the same order.
  menu.innerHTML='<option value="" disabled>请选择要安排的任务</option>'+
    groups.map(({title,list})=>`<optgroup label="${title}">${list.map(({id,option})=>
      `<option value="${safe(id)}">${option}</option>`).join('')}</optgroup>`).join('');
  menu.value=value;
  fitCandidateList();
}
function toggleChoices(form,open){
  const area=form.querySelector('.fit-choices'),summary=form.querySelector('.fit-selected');
  if(!area)return;
  const id=form.elements.task.value;
  if(!open){area.dataset.top=area.scrollTop;area.dataset.parentTop=modal.scrollTop}
  area.hidden=!open;summary.hidden=open;
  form.querySelector('.fit-info').hidden=!open;
  form.querySelector('[data-action=keep-choice]').hidden=!open||!id;
  preview();
  const active=area.querySelector(`[data-action="choose-gap:${CSS.escape(id)}"]`);
  for(const row of area.querySelectorAll('.fit-choice'))row.setAttribute('aria-pressed',String(row===active));
  if(open)area.scrollTop=Number(area.dataset.top)||0;
  modal.scrollTop=open?Number(area.dataset.parentTop)||0:0;
  placeDialog(modal,true);
  fitCandidateList();
  const target=open?(active||area.querySelector('button')):form.elements.task;
  target?.focus({preventScroll:true});
  if(open)target?.scrollIntoView({block:'nearest'});
}
function chooseBooking(t,day){
  if(!canWork(t))return notice('任务已变化，请重新查看。');
  pop('选择要调整的时段',()=>`<div class="nearby-times">
    <h3>${safe(t.title)}</h3><small>${pretty(day)} · 仅调整选中的一段</small>
    ${dayBookings(t,day).map(s=>{
      const current=day===scheduleToday()&&minutes(s.start)<=now()&&now()<minutes(s.end);
      return b('plan:'+t.id,`<time>${s.start}–${s.end}</time><span>${duration(bookingLength(s))}</span>
        ${current?'<strong>当前</strong>':''}${art('chevron',14)}`,'nearby-time',
        '调整 '+s.start+' 至 '+s.end+(current?'，当前时段':''),`data-booking="${safe(s.id)}" data-match="${current?'whole':'busy'}"`);
    }).join('')}
    <div class="actions">${b('back','取消','soft')}</div></div>`);
}
function plan(id,at=null,end=null,day=date,slot=null,extra=false){
  const selected=task(id),pending=selected?[selected]:waiting();
  if(id&&!selected)return notice('任务已更新，请重新选择。');
  if(selected&&!canWork(selected))return notice('已结束的任务不能排期。');
  if(selected&&at==null&&!slot&&!extra&&dayBookings(selected,day).length>1)return chooseBooking(selected,day);
  const space=end==null?1440:end-at;
  if(!pending.length)return add(projectFilter,null,at==null?'':time(at),Math.min(30,space),day);
  const original=selected&&!extra&&(slot||(d.live?onDay(selected,day):d.slots.find(s=>s.taskId===id)));
  const len=original?bookingLength(original):Math.min(selected?suggestedLength(selected,day):30,space);
  if(at==null&&original&&day===original.date)at=minutes(original.start);
  const start=at??nextFree(day,len,original?.id);
  const suggested=!original&&(at==null||end!=null);
  const existingPast=original&&day===original.date&&start===minutes(original.start)&&pastStart(day,original.start);
  const continuation=d.live&&selected&&!original&&onDay(selected,day);
  const compare=!selected&&end!=null;
  const create=end!=null?b('new-gap:'+at,'新建任务','link','',`data-size="${Math.min(30,end-at)}"`):'';
  const choices=selected?'':`<select id="week-task-choice" name="task" required><option value="" selected disabled>请选择要安排的任务</option>${pending.map(t=>`<option value="${safe(t.id)}">${choiceLabel(t,day)}</option>`).join('')}</select>`;
  const target=selected?
    `<h3 class="plan-title">${choiceLabel(selected,day)}</h3><input type="hidden" name="task" value="${safe(selected.id)}">`:
    !compare?field('任务',choices):`<div class="fit-info"><small class="fit-counts"></small>${b('keep-choice','返回预览','link','','hidden')}</div>
      <div class="fit-choices" role="group" aria-label="按可用时长选择任务"></div>
      <div class="fit-selected field" hidden><label for="week-task-choice">任务</label>${b('show-choices','按空档换任务','link')}${choices}</div>`;
  pop(original?'调整日程':continuation?'续排时段':'安排时间',()=>`<form data-type="plan" data-original="${original?.id||''}" data-space="${space}"
    ${suggested?'data-gap-bound':''} ${existingPast?`data-backfill="${day}T${original.start}"`:''}>
    ${original?`<p>原时段　${pretty(original.date)}　${original.start} 至 ${original.end}</p>`:''}
    ${end!=null?`<div class="hint gap-source" data-day="${day}" data-at="${at}" data-end="${end}"><span>${pretty(day)}　${time(at)} 至 ${time(end)} 可用</span>${compare?create:''}</div>`:''}
    ${target}
    <div class="pair sp-fields">${dayInput(day)}${startInput(start!=null?time(start):'',true)}${lengthInput(len)}</div>
    <p class="plan-effect" data-from="${original?.date||date}" role="status"></p>
    <div class="week-fit"><small>${windowText()} · ${hours.step} 分钟精度</small>${b('find-gap','找空档','link')}</div>
    <output class="proposal"></output>
    <div class="week-preview" role="status"></div>
    ${submit('确认排期',original?b('unset:'+selected.id,'取消时段','link'):compare?'':create)}
    </form>`);
  if(original)stack.at(-1).position={id:original.id,rev:original.rev,date:original.date,start:original.start,end:original.end};
}
function changedPosition(){
  const prior=stack.at(-1)?.position;
  return prior&&!d.slots.some(row=>Object.keys(prior).every(key=>prior[key]===row[key]));
}
function changedTask(t){
  return !canWork(t)||t.rev!=null&&d.live?.currentRevision&&d.live.currentRevision(t.id)!==t.rev;
}
function pastStart(day,start){
  const today=scheduleToday();
  return !!(day&&start)&&(day<today||day===today&&minutes(start)<now());
}
// A past start is intentional only when it has been entered as such and
// displayed in this form. A date, duration or task change cannot turn a
// suggested time (including one that just elapsed) into a retrospective log.
function setStartOrigin(form,automatic){
  const {day,start}=form.elements;
  form.toggleAttribute('data-gap-bound',automatic);
  if(!automatic&&pastStart(day.value,start.value))form.dataset.backfill=day.value+'T'+start.value;
  else delete form.dataset.backfill;
}
function startCheck(form,v,gap){
  if(!v.start&&form.dataset.type==='add')return {error:''};
  const past=pastStart(v.day,v.start);
  const elapsed=past&&form.dataset.backfill!==v.day+'T'+v.start;
  const unavailable=form.hasAttribute('data-gap-bound')&&(!gap||span(gap)<+v.len);
  const error=check(v.day,v.start,+v.len,form.dataset.original)||
    (elapsed?'开始时间已过，不能直接确认。请重新选时。':
      unavailable?'可用时间已变化，原输入已保留。请重新选时或调整时长。':'');
  return {error,expired:elapsed||unavailable,backfill:past&&!error};
}
function updateSource(form,v,source){
  const gap=freeAt(v.day,v.start);
  const compare=form.querySelector('.fit-choices');
  const create=form.querySelector('[data-action^="new-gap:"]');
  if(compare){
    const clean=!changedDraft(form);
    fitChoices(form,v.day||source.dataset.day,gap);
    source.querySelector('span').textContent=gap?
      `${pretty(v.day)}　${time(gap.start)} 至 ${time(gap.end)} · ${span(gap)} 分可用`:
      form.hasAttribute('data-gap-bound')?'原空档已不可用，请重新选时':'手动安排 · 当前时间没有可用空档';
    form.dataset.space=gap?span(gap):1440;
    if(!v.task&&gap&&!form.hasAttribute('data-custom-length')){
      v.len=form.elements.len.value=String(Math.min(30,span(gap)));
      if(clean)dialogDraft.remember();
    }
    if(create&&gap){
      create.dataset.action='new-gap:'+gap.start;
      create.dataset.size=Math.min(30,span(gap));
    }
  }else{
    source.hidden=source.dataset.day!==v.day||time(+source.dataset.at)!==v.start||!gap||gap.end<+source.dataset.end;
  }
  if(create)create.hidden=source.hidden||!gap;
  return gap;
}
function preview(){
  const form=modal.querySelector('form:is([data-type="plan"],[data-type="add"])');
  if(!form)return;
  const v=Object.fromEntries(new FormData(form)),t=task(v.task);
  const source=form.querySelector('.gap-source');
  const g=source?updateSource(form,v,source):freeAt(v.day,v.start,form.dataset.original);
  let {error,expired,backfill}=startCheck(form,v,g);
  const isAdd=form.dataset.type==='add';
  const stalePosition=changedPosition(),staleTask=v.task&&changedTask(t);
  if(staleTask)error='任务已更新，请关闭并重新选择。';
  if(stalePosition)error='原时段已变化，请先关闭并重新查看。';
  const label=form.querySelector('.plan-title');
  if(label&&t&&v.day)label.innerHTML=choiceLabel(t,v.day);
  const fit=error&&!stalePosition&&!staleTask&&(t||isAdd)&&v.day&&+v.len>0?nextFree(v.day,+v.len,form.dataset.original):null;
  if(!isAdd&&!v.start&&v.day&&+v.len>0&&fit==null)error='无合适空档，请调整日期、时间或时长。';
  form.querySelector('[role="alert"]').textContent=error;
  if(isAdd){
    const hint=form.querySelector('.week-preview');
    hint.textContent=backfill?'开始时间已过，保存为补记':error?'也可清空开始时间，只添加任务。':'';
    if(fit!=null)hint.innerHTML=b('fit:'+fit,'改用 '+time(fit)+' 的空档','link');
    if(v.start)hint.insertAdjacentHTML('beforeend',calendarNote(v.day));
    form.querySelector('[type="submit"]').disabled=!!error;
    return;
  }
  const output=form.querySelector('output');
  const impact=form.querySelector('.plan-effect');
  const origin=impact.dataset.from;
  const changingDay=origin!==v.day;
  const scope=form.dataset.original?'只移动这一时段':'新增时段';
  const when=v.day?(changingDay&&form.dataset.original?'从 '+origin+' 移至 '+v.day:'安排在 '+v.day):'请选择日期';
  impact.textContent=scope+' · '+when+'。日计划、周计划和截止日期不变。';
  impact.classList.toggle('cross-day',changingDay);
  renderSchedulePicker(form.elements.start,output,{
    ...inWindow(v.day,daySlots(d,v.day).filter(s=>s.id!==form.dataset.original)),minutes:+v.len
  });
  form.querySelector('.week-fit small').textContent=windowText()+' · '+hours.step+' 分钟精度';
  output.textContent=error||!t?'':`${pretty(v.day)}　${v.start} 至 ${time(minutes(v.start)+Number(v.len))}${t.due?'，截止日仍为 '+pretty(t.due):''}`;
  if(fit!=null)output.innerHTML=b('fit:'+fit,'改用 '+time(fit)+' 的空档','link');
  const hints=[];
  let remaining='';
  if(t&&v.day&&d.live&&!expired){
    const c=coverage(t,v.day);
    if(c.needsEstimate)hints.push('任务未估时，仅设置这次时长');
    if(!form.dataset.original&&c.booked)hints.push('当天已排 '+duration(c.booked)+'，新增一段并保留原时段');
    if(!error&&!form.dataset.original&&c.remaining>+v.len&&+v.len>0)remaining=duration(c.remaining-v.len);
  }
  if(backfill)hints.push('开始时间已过，保存为补记');
  else if(!error&&v.start&&(minutes(v.start)<hours.start||minutes(v.start)+Number(v.len)>hours.end))hints.push('时段在可用时间范围外');
  form.querySelector('.week-preview').innerHTML=
    (remaining?`<strong>本次排入后还需安排 <b>${safe(remaining)}</b></strong>`:'')+
    (hints.length?`<small class="week-note">${safe(hints.join('。'))}</small>`:'')+calendarNote(v.day);
  form.querySelector('[type="submit"]').disabled=!t||!!error||!!form.querySelector('.fit-choices:not([hidden])');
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
  const feedbackLink=()=>{
    const source=d.feedback.find(f=>f.id===t.feedbackId||f.taskId===t.id);
    return source?b('feedback:'+source.id,art('feedback',15)+'反馈来源 · '+safe(source.title),'text-row'):'';
  };
  const booking=d.live&&(bookings.get(t.id)?.find(s=>s.id===slotId)||onDay(t,date)||(!inDay(t,date)&&bookings.get(t.id)?.[0]));
  const start=d.live?booking?.start:t.time;
  const planned=booking?.date||(d.live&&inDay(t,date)?date:t.date);
  const many=booking&&!slotId&&dayBookings(t,planned).length>1;
  const c=coverage(t,planned);
  const planLabels=[];
  if(d.live){
    if(plannedOn(t,planned))planLabels.push('已加入当天计划');
    if(t.weekPlans?.includes(week()[0]))planLabels.push('已加入本周计划');
    if(!planLabels.length)planLabels.push('未加入所选日、周计划');
  }
  pop('任务详情',()=>`<div class="task-info">
    <h3>${safe(t.title)}</h3>${project(t.projectId)?b('project:'+t.projectId,art('folder',16)+safe(projectLabel(t.projectId)),'link'):''}
    ${feedbackLink()}
    ${t.note?`<p>${safe(t.note)}</p>`:''}
    ${d.live?`<p>计划　${planLabels.join(' · ')}</p>
      <p>${many?'时段　'+pretty(planned)+' 共 '+dayBookings(t,planned).length+' 段':'本次　'+(start?pretty(planned)+' '+start+' 至 '+booking.end:'尚无时段')}</p>
      <p>预计　${c.needsEstimate?'待估':duration(c.estimate)}${c.booked?' · 当天已排 '+duration(c.booked):''}${c.remaining>0&&canWork(t)?' · 还需安排 '+duration(c.remaining):''}</p>
      ${canWork(t)&&c.review?'<p class="hint">当天时段已结束，任务仍未完成。</p>':''}`:
      `<p>计划　${pretty(planned)}　${start||'待排'}　${duration(booking?bookingLength(booking):estimate(t))}</p>`}
    <p>截止　${t.due?pretty(t.due):'未设置'}</p>
    <div class="actions">
      ${project(t.projectId)&&canWork(t)&&project(t.projectId).nextId!==t.id?b('next:'+t.id,'设为下一步','link'):''}
      ${!canWork(t)?'':many?b('bookings:'+t.id,'选择时段调整','soft','',`data-day="${planned}"`):
        b('plan:'+t.id,start?'调整日程':'安排时间','soft','',booking?`data-booking="${safe(booking.id)}"`:'')}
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
// The menu count and its first view use the same cross-day scope.
// The top shortcut and the day footer continue to show every task.
function taskDirectory(unfinished){
  const open=d.tasks.filter(canWork);
  const groups=[['open','待办',open]];
  if(!unfinished){
    groups.push(['done','已完成',d.tasks.filter(t=>t.done)],
      ['cancelled','已取消',d.tasks.filter(t=>!t.done&&!canWork(t)&&(t.stage==='cancelled'||t.state==='已取消'))]);
  }
  return fullPage(d,'tasks')+(unfinished?b('tasks','查看全部任务 '+d.tasks.length,'link all-tasks'):'')+
    groups.filter(([key,,list])=>key!=='cancelled'||list.length).map(([key,label,list])=>
      `<section data-task-group="${key}"><h3>${label} ${count(list.length)}</h3>${list
        .sort((a,b)=>(a.date||'').localeCompare(b.date||''))
        .map(t=>taskRow(t,'list')).join('')||empty('暂无'+label+'任务')}</section>`).join('');
}
function locate(selector){
  const target=work.querySelector(selector);
  if(!target||!target.getClientRects().length)return;
  target.scrollIntoView({block:'nearest',inline:'nearest'});
  if(target.matches('button:enabled'))target.focus({preventScroll:true});
}
function selectTask(id){
  const previous=pick;
  pick=id;onlyWhole=false;confirmed=[];
  if(mobileWidth.matches)mobile=pick?'slots':'tasks';
  render();
  if(!pick)return locate('.task-list [data-action="pick:'+CSS.escape(previous)+'"]');
  const fit=work.querySelector('.gap.available')||work.querySelector('.gap:not(:disabled)');
  if(fit)fit.scrollIntoView({block:'nearest',inline:'nearest'});
  locate('.pick-tip');
  if(mobileWidth.matches)locate(fit?'.gap[data-gap="'+fit.dataset.gap+'"]':'[data-action=manual]');
}
function previewSplit(t){
  if(!canWork(t))return;
  const parts=splitProposal(t,intervals(date).free),c=coverage(t,date);
  if(!parts.length){render();return notice('空档有变化，请重选时段。')}
  pop('分段安排',()=>`<form class="split-preview" data-type="split">
    <h3>${safe(t.title)}</h3>
    <p>${pretty(date)} · 预估 ${duration(c.estimate)}${c.booked?'，已排 '+duration(c.booked):''}，还需 ${duration(c.remaining)}</p>
    <ol>${parts.map(g=>`<li><time>${time(g.start)} 至 ${time(g.end)}</time><strong>${duration(span(g))}</strong></li>`).join('')}</ol>
    <p>仅新增这 ${parts.length} 段，已有时段和日周计划不动。</p>
    <div class="week-preview" role="status">${calendarNote(date)}</div>
    ${submit('确认安排 '+parts.length+' 段')}
    </form>`);
  Object.assign(stack.at(-1),{parts,day:date,taskId:t.id});
}
function splitCurrent(form){
  const {parts,taskId,day}=stack.at(-1),t=task(taskId);
  const valid=!changedTask(t)&&day===date&&JSON.stringify(parts)===JSON.stringify(splitProposal(t,intervals(day).free));
  form.querySelector('[type=submit]').disabled=!valid;
  form.querySelector('[role=alert]').textContent=valid?'':'任务或可用空档已变化，请返回并重新预览。';
  return valid;
}
// The live bridge can refresh a read-only calendar while a draft is open.
// Recheck the visible fields in place without replacing the form or its focus.
function calendarChanged(){
  if(!modal.open||saving)return;
  const form=modal.querySelector('form[data-type=split]');
  if(!form)return preview();
  form.querySelector('.week-preview').innerHTML=calendarNote(stack.at(-1).day);
  splitCurrent(form);
}
function showSaved(day,ids){
  if(modal.open)close();
  if(day!==date)filter='open';
  date=day;pick='';onlyWhole=false;confirmed=ids;
  if(mobileWidth.matches)mobile='slots';
  render();
  if(ids.length)locate('.agenda .matched');
}
// A retry may resolve its own error. The shell binds dismissal to the
// exact notice node, and a cancelled editor never hands it to another form.
const writeFailures=new WeakMap();
function onWriteFailure(dismiss){
  const form=saving&&modal.open&&modal.querySelector('form');
  if(form&&typeof dismiss==='function')writeFailures.set(form,dismiss);
}
async function commitChanges(change){
  const form=modal.open&&modal.querySelector('form');
  saving=true;
  modal.setAttribute('aria-busy','true');
  try{
    change();
    d.sync();
    const ok=(await d.live?.flush?.())!==false;
    if(ok&&form){
      writeFailures.get(form)?.();
      writeFailures.delete(form);
    }
    return ok;
  }finally{
    saving=false;modal.removeAttribute('aria-busy');
  }
}
async function saveSlots(t,day,parts,original){
  if(saving||!canWork(t))return;
  const old=original&&{id:original.id,date:original.date,start:original.start,len:bookingLength(original)};
  const booked=[];
  const form=modal.querySelector('form');
  const ok=await commitChanges(()=>{
    if(!parts.length)setSlot(t,old.date,'',old.len,old.id);
    else for(const part of parts){
      const slot=setSlot(t,day,time(part.start),span(part),old?.id);
      booked.push({id:slot.id,date:day,start:slot.start,end:slot.end});
    }
  });
  if(!ok){
    calendarChanged();
    const warning=form?.querySelector('[role=alert]');
    if(warning&&!warning.textContent)warning.textContent='未能确认保存。请检查最新日程，原输入已保留。';
    return;
  }
  showSaved(day,booked.map(s=>s.id));
  const msg=!booked.length?'已取消时段，任务仍保留':booked.length>1?'已新增 '+booked.length+' 个时段':
    (old?'已调整至 ':'已排入 ')+pretty(day)+' '+booked[0].start;
  notice(msg,async()=>{
    const current=task(t.id);
    // Undo only the confirmed positions. A later edit in another tab wins.
    if(!canWork(current)||booked.some(x=>!d.slots.some(s=>s.id===x.id&&s.taskId===current.id&&s.date===x.date&&s.start===x.start&&s.end===x.end))||
      !booked.length&&d.slots.some(s=>s.id===old.id)){
      notice('时段已发生变化，请检查最新日程。');return false;
    }
    const restored=await commitChanges(()=>{
      if(old)setSlot(current,old.date,old.start,old.len,old.id);
      else for(const s of booked)setSlot(current,s.date,'',0,s.id);
    });
    if(!restored)return false;
    showSaved(old?.date||day,old?[old.id]:[]);
    return true;
  });
}
// Touch hit testing in Chromium can move the click towards a neighbouring
// button. Measure the original contact, not its snapped click coordinates.
let bandPress;
work.addEventListener('pointerdown',e=>{
  const range=e.target.closest('.capacity-track .range');
  bandPress=range&&e.isPrimary?{range,x:e.clientX,id:e.pointerId}:null;
},true);
work.addEventListener('pointercancel',()=>{bandPress=null},true);
function showNearby(node,event){
  // A proportional strip is too narrow to be the only touch target. Check
  // the neighbourhood of the contact, including taps on either neighbouring
  // block. Keyboard navigation and the full-size agenda already identify a row.
  if(!event?.detail||!mobileWidth.matches&&event.pointerType!=='touch')return false;
  const x=bandPress?.range===node.parentNode&&bandPress.id===event.pointerId?bandPress.x:event.clientX;
  bandPress=null;
  const segments=Array.from(node.parentNode.querySelectorAll('.segment'),button=>{
    const {left,right,width,height}=button.getBoundingClientRect();
    return {button,tiny:width<12||height<17,distance:Math.max(0,left-x,x-right)};
  });
  if(!segments.some(s=>s.tiny&&s.distance<=9))return false;
  const points=segments.filter(s=>s.button===node||s.distance<=28).map(s=>s.button.dataset.timeId);
  pop('附近时段',()=>{
    const info=dayInfo(date);
    const rows=points.map(point=>{
      const id=point.slice(2),free=point.startsWith('g:');
      const entry=free?info.free.find(g=>g.start===+id):info.rows.find(s=>s.id===id);
      if(!entry)return '';
      const start=free?time(entry.start):entry.start,end=free?time(entry.end):entry.end;
      const state=free?gapMatch(task(pick),entry):'busy';
      const detail=free?`空档 ${span(entry)} 分${pick?' · '+gapLabel[state]:''}`:safe(entry.title);
      // Mark these rows for the same immediate redaction as the agenda.
      const provider=entry.google?`data-id="${safe(entry.id)}"`:'';
      return b('near-time:'+point,`<time>${start}–${end}</time><span>${detail}</span>${art('chevron',14)}`,
        'nearby-time','',`data-match="${state}" ${provider} ${state==='short'?'disabled':''}`);
    });
    return `<div class="nearby-times"><small>${pretty(date)}${pick?' · '+safe(task(pick)?.title):''}</small>
      ${rows.join('')||empty('日程已变化，请重新选择。')}<p role="alert"></p>
      <div class="actions">${b('back','取消','soft')}</div></div>`;
  });
  return true;
}
function openBand(point){
  const row=work.querySelector('.agenda [data-time-id="'+CSS.escape(point)+'"]');
  if(!row)return notice('日程已变化，请重新选择。');
  if(!mobileWidth.matches||mobile==='slots'){
    row.scrollIntoView({block:'nearest',inline:'nearest'});
    linkRows(row);
  }
  if(point.startsWith('g:')){
    if(row.disabled)return notice('这个空档无法容纳整段，请换个时间或取消「只排整段」。');
    return action('gap',point.slice(2),row);
  }
  const event=row.querySelector('.event');
  const [type,...ref]=event.dataset.action.split(':');
  if(type)return action(type,ref.join(':'),event);
  return notice('时段关联的资料已变化，请重新查看日程。');
}
async function action(cmd,id,node,event){
  if(saving)return;
  if(cmd==='back')return dialogDraft.leave(back);
  if(cmd==='close')return dialogDraft.leave(close);
  if(cmd==='undo'&&undo){if(await undo()!==false)notice('已撤销');return;}
  if(cmd==='home')return jump(scheduleToday());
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
  if(cmd==='tasks'){
    const unfinished=node.dataset.taskScope==='open';
    return pop(unfinished?'未完成任务':'全部任务',()=>taskDirectory(unfinished));
  }
  if(cmd==='next'){
    const t=task(id),p=t&&project(t.projectId);
    if(!p||!canWork(t))return notice('任务已更新，请重新选择。');
    p.nextId=t.id;d.sync();close();render();notice('已设为项目下一步');return;
  }
  if(cmd==='toggle'||cmd==='finish'){
    const t=task(id),before=t.done?'完成':t.state;
    if(!await changeStage(t,canWork(t)?'完成':'待办'))return;
    if(cmd==='finish')back();
    else if(modal.open)show();
    if(!modal.open)notice((t.done?'已完成':'已恢复')+'「'+t.title+'」',()=>changeStage(t,before));
    return;
  }
  if(cmd==='calendar')return pop('本周日历',()=>fullPage(d,'calendar')+week().map(day=>{
    const {rows,busy}=intervals(day);
    return `<div class="week-line">${b('date:'+day,`<strong>${pretty(day)}　${dayName(day)}</strong><small>${rows.length} 个时段　${duration(busy)}</small>`,'text-row')}
      ${rows.map(s=>timeBox(s)).join('')}</div>`;
  }).join(''));
  if(cmd==='google'){
    const event=d.slots.find(s=>s.google&&s.id===id);
    if(!event)return notice('日程已更新，请重新选择。');
    return pop('Google 日历',()=>`<h3>${safe(event.title)}</h3><p>${pretty(event.date)}　${event.start} 至 ${event.end}</p><p>${d.live?(event.busy===false?'空闲，只读。':'占用，只读。'):'模拟占用，只读。'}</p>`);
  }
  if(cmd==='pending'||cmd==='shortage'){
    projectFilter='';pick='';filter='pending';mobile='tasks';render();
    return locate('.task-list .tabs [aria-pressed=true]');
  }
  if(cmd==='longest'){
    const gap=dayInfo(date).longest;
    if(!gap){render();return notice('所选日期已没有剩余空档。')}
    mobile='slots';render();
    const selector='.agenda [data-gap="'+gap.start+'"]';
    locate(selector);
    const row=work.querySelector(selector);
    if(row?.disabled){
      linkRows(row);
      notice('最长空档只有 '+duration(span(gap))+'，无法整段排入。');
    }
    return;
  }
  if(cmd==='band-gap'||cmd==='band-slot'){
    if(!showNearby(node,event))return openBand(node.dataset.timeId);
    return;
  }
  if(cmd==='near-time'){
    stack.at(-1).returnTo={selector:'[data-action="'+CSS.escape(node.dataset.action)+'"]',top:modal.scrollTop};
    return openBand(id);
  }
  if(cmd==='cancel'||cmd==='pick')return selectTask(cmd==='cancel'||pick===id?'':id);
  if(cmd==='whole'){
    onlyWhole=!onlyWhole;render();
    return locate('.pick-tip [data-action=whole]');
  }
  if(cmd==='split')return previewSplit(task(id));
  if(cmd==='gap'){
    const fresh=intervals(date).free.find(g=>g.start===+id&&g.end===+node.dataset.end);
    if(!fresh){
      render();
      if(modal.open){show();modal.querySelector('[role=alert]').textContent='可用时间已变化，请重选空档。';return}
      return notice('可用时间已变化，请重选空档。');
    }
    return plan(pick,fresh.start,fresh.end,date,null,!!d.live);
  }
  if(cmd==='manual')return plan(pick,null,null,date,null,true);
  if(cmd==='extra')return plan(id,null,null,node.dataset.day||date,null,true);
  if(cmd==='bookings')return chooseBooking(task(id),node.dataset.day);
  if(cmd==='plan'){
    const t=task(id);
    if(!t)return notice('任务已更新，请重新选择。');
    const slot=d.live&&bookings.get(id)?.find(s=>s.id===node.dataset.booking);
    if(d.live&&node.dataset.booking&&!slot)return notice('日程已更新，请重新选择。');
    if(slot&&node.closest('.nearby-times'))stack.at(-1).returnTo={selector:'[data-booking="'+CSS.escape(slot.id)+'"]',top:modal.scrollTop};
    return plan(id,null,null,slot?.date||(!d.live&&t.time?t.date:date),slot);
  }
  if(cmd==='new-gap'){
    preview();
    if(node.hidden||node.dataset.action!=='new-gap:'+id){
      const warning=node.form.querySelector('[role=alert]');
      if(!warning.textContent)warning.textContent='可用时间已变化，请重新选时。';
      warning.scrollIntoView({block:'nearest'});
      return;
    }
    return dialogDraft.leave(()=>add(projectFilter,null,time(+id),+node.dataset.size,node.form.elements.day.value));
  }
  if(cmd==='show-choices')return toggleChoices(node.form,true);
  if(cmd==='keep-choice')return toggleChoices(node.form,false);
  if(cmd==='fit-section'){
    const area=node.form.querySelector('.fit-choices');
    const section=area.querySelector('[data-match="'+CSS.escape(id)+'"]');
    if(area.scrollHeight>area.clientHeight)area.scrollTop+=section.getBoundingClientRect().top-area.getBoundingClientRect().top;
    const target=section.querySelector('.fit-choice');
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'nearest'});
    return;
  }
  if(cmd==='choose-gap'){
    const form=node.form,menu=form.elements.task;
    const range=form.querySelector('.fit-choices').dataset.range;
    preview();
    if(changedTask(task(id))||range!==form.querySelector('.fit-choices').dataset.range){
      const alert=form.querySelector('[role=alert]');
      alert.textContent='任务或空档已变化，请重新查看后再选。';
      alert.scrollIntoView({block:'nearest'});
      return;
    }
    menu.value=id;
    menu.dispatchEvent(new Event('input',{bubbles:true}));
    toggleChoices(form,false);
    rememberChoiceTap(form,event);
    return;
  }
  if(cmd==='fit'){node.form.elements.start.value=time(+id);setStartOrigin(node.form,true);preview();return;}
  if(cmd==='find-gap'){
    const {day,start,len}=node.form.elements;
    const suggested=nextFree(day.value,+len.value,node.form.dataset.original);
    if(suggested==null){
      node.form.querySelector('.week-preview').innerHTML='所选日没有足够的连续空档，可手动选时、缩短时长或换日。'+calendarNote(day.value);
    }else{
      start.value=time(suggested);setStartOrigin(node.form,true);preview();
    }
    return;
  }
  if(cmd==='unset')return dialogDraft.leave(()=>{
    if(changedPosition())return preview();
    const t=task(id),original=d.slots.find(s=>s.id===node.form.dataset.original&&s.taskId===id);
    if(!original)return;
    return saveSlots(t,original.date,[],original);
  });
  if(cmd==='feedback'&&!id)return pop('反馈收件箱',()=>d.feedback.map(feedbackRow).join(''));
  if(cmd==='feedback'){
    const f=d.feedback.find(x=>x.id===id);
    if(!f)return notice('反馈已更新，请重新选择。');
    const follow=linkedTask(d,f);
    return pop(f.title,()=>`<small>${safe(f.from)}　${safe(f.status)}　${pretty(f.date)}</small><p>${safe(f.body)}</p>
      ${project(f.projectId)?b('project:'+f.projectId,art('projects',16)+safe(projectLabel(f.projectId)),'text-row'):''}
      <div class="actions">${follow?b('task:'+follow.id,'查看关联任务','primary'):b('convert:'+f.id,'转为任务','primary')}</div>`,'',f.id);
  }
  if(cmd==='convert'){
    const f=d.feedback.find(x=>x.id===id);
    return f?add(f.projectId,f):notice('这条反馈已不可见。');
  }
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
    const [cmd,...parts]=node.dataset.action.split(':');action(cmd,parts.length?parts.join(':'):undefined,node,e);
  }
});
document.addEventListener('keydown',e=>{
  if(e.isComposing)return;
  if(!modal.open&&e.key==='Escape'&&pick)selectTask('');
  if(!modal.open&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();action('search');}
  if(e.key==='Enter'&&e.target.name==='search'){e.preventDefault();modal.querySelector('.results button')?.click();}
});
modal.addEventListener('cancel',e=>{if(saving){e.preventDefault();e.stopImmediatePropagation()}},true);
// A subsequent native dialog cancel can be non-cancelable in Chromium.
// Handle each Escape press while cancellation can still be prevented.
modal.addEventListener('keydown',e=>{
  if(e.key!=='Escape'||e.isComposing||!modal.querySelector('form[data-draft-guard]'))return;
  e.preventDefault();e.stopPropagation();
  if(!saving&&!e.repeat&&modal.querySelector('[data-action=keep-choice]:not([hidden])')){
    return toggleChoices(modal.querySelector('form'),false);
  }
  if(!e.repeat&&!saving)dialogDraft.leave(back);
},true);
// On a short screen the preview moves away from the chosen row so a
// repeated tap cannot confirm it. That can leave the old point on the
// backdrop. Ignore only the remainder of this burst, never a form control.
let modalPress,choiceTap;
function rememberChoiceTap(form,e){
  if(!modalPress||!e?.isTrusted||!e.detail||e.pointerId!==modalPress.id)return;
  const {x,y}=modalPress,r=modal.getBoundingClientRect();
  if(x<r.left||x>r.right||y<r.top||y>r.bottom)choiceTap={...modalPress,form,until:e.timeStamp+320};
}
modal.addEventListener('pointerdown',e=>{
  modalPress=e.isTrusted&&e.isPrimary&&!e.button?{x:e.clientX,y:e.clientY,id:e.pointerId,kind:e.pointerType}:null;
  if(!modalPress||e.target!==modal)choiceTap=null;
},true);
for(const type of ['pointercancel','keydown','input','close']){
  modal.addEventListener(type,()=>{choiceTap=null;if(type!=='input')modalPress=null},true);
}
modal.addEventListener('click',e=>{
  const last=choiceTap,p=modalPress;
  const repeat=last&&p&&e.isTrusted&&e.detail&&e.target===modal&&e.pointerId===p.id&&p.kind===last.kind&&
    e.timeStamp<=last.until&&last.form.isConnected&&Math.hypot(p.x-last.x,p.y-last.y)<=(p.kind==='touch'?4:2);
  if(!repeat)choiceTap=null;
  if(saving||repeat){e.preventDefault();e.stopImmediatePropagation()}
},true);
modal.addEventListener('click',e=>{
  const chip=e.target.closest('.sp-gaps button');
  if(chip){setStartOrigin(chip.form,true);preview()}
});
modal.addEventListener('input',e=>{
  if(e.target.name==='search'){search=e.target.value;modal.querySelector('.results').innerHTML=searchResult();return;}
  if(e.target.name==='task'&&task(e.target.value)){
    const form=e.target.form;
    form.elements.len.value=Math.min(+form.dataset.space,suggestedLength(task(e.target.value),form.elements.day.value));
  }
  if(e.target.name==='len')e.target.form.dataset.customLength='';
  if(e.target.name==='start')setStartOrigin(e.target.form,false);
  if(e.target.name==='day')delete e.target.form.dataset.backfill;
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
modal.addEventListener('submit',async e=>{
  e.preventDefault();
  if(saving)return;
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
  if(form.dataset.type==='split'){
    const {parts,taskId,day}=stack.at(-1),t=task(taskId);
    if(!splitCurrent(form))return;
    return saveSlots(t,day,parts);
  }
  if(form.dataset.type==='plan'||form.dataset.type==='add'){
    preview();
    if(form.querySelector('[type=submit]').disabled){
      form.querySelector('[role=alert]').scrollIntoView({block:'nearest'});return;
    }
  }
  if(form.dataset.type==='add'){
    if(!v.title.trim())return issue('请输入任务名称。');
    const f=d.feedback.find(x=>x.id===form.dataset.f);
    if(form.dataset.f&&!f)return issue('这条反馈已不可见，未创建任务。');
    if(f&&linkedTask(d,f))return issue('该反馈已有关联任务。');
    let t,booked;
    const ok=await commitChanges(()=>{
      t=d.addTask(v.title,v.project,v.day);t.due=v.due;t.minutes=+v.len;
      if(d.live)t.estimate=t.minutes;
      if(f){f.taskId=t.id;f.status='跟进中';t.feedbackId=f.id;}
      if(v.start)booked=setSlot(t,v.day,v.start,+v.len);
    });
    if(!ok){
      preview();
      if(!form.querySelector('[role=alert]').textContent)issue('未能确认保存，请检查最新日程。原输入已保留。');
      form.querySelector('[role=alert]').scrollIntoView({block:'nearest'});return;
    }
    jump(v.day);
    notice('已添加「'+t.title+'」'+(v.start?'，撤销时段将保留任务':''),v.start?()=>{setSlot(t,v.day,'',+v.len,booked.id);jump(v.day)}:null);return;
  }
  const t=task(v.task),original=d.slots.find(s=>s.id===form.dataset.original&&s.taskId===v.task);
  if(!v.task)return issue('请先选择任务。');
  if(form.dataset.original&&!original)return issue('时段已更新，请重新选择。');
  const start=minutes(v.start);
  return saveSlots(t,v.day,[{start,end:start+Number(v.len)}],original);
});
function linkRows(target){
  const point=target?.closest?.('[data-time-id]')?.dataset.timeId;
  const id=target?.closest?.('.task,.slot')?.dataset.content||
    (point?.startsWith('s:')&&work.querySelector('.agenda [data-time-id="'+CSS.escape(point)+'"]')?.dataset.content);
  for(const n of work.querySelectorAll('.columns :is(.task,.slot),[data-time-id]')){
    n.classList.toggle('paired',!!point&&n.dataset.timeId===point||!!id&&n.dataset.content===id);
  }
}
for(const name of ['pointerover','focusin'])work.addEventListener(name,e=>linkRows(e.target));
for(const name of ['pointerleave','focusout'])work.addEventListener(name,()=>linkRows(null));
d.live?.attach({render,day:()=>date,setDay:next=>{date=next;pick=''},focus:timer=>restoreFocus(d,timer),notify:notice,
  onWriteFailure,calendarChanged,feedbackHidden,closeProject:close});
render();
