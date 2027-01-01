import {makeDesk,countsForProgress,isOpenTask as active} from './dense.js';
import {dailyDrag} from './daily-drag.js';
import {guardDialogDraft} from './dialog-draft.js';
import {createAgendaWindow} from './agenda-window.js';
import {placeDialog,rememberPosition} from './dialog-position.js';
import {timeLanes,reserveCoverage,scheduleWindow,scheduleRange,scheduleGaps} from './schedule-picker.js';
if(window.frameElement?.ownerDocument.querySelector('#review-rail')){
 const css=document.createElement('link');
 css.id='daily-embedded';css.rel='stylesheet';css.href='./daily-embedded.css';document.head.append(css);
}
import {art} from './icons.js';
import {destinations,menuToggle,templateTabs,fullPage,bindMenuKeys} from './template-nav.js';
import {previewStages,stageAttributes,stageLabel,stageChoices} from './preview-stage.js';
import {openPreviewTheme,roomyRows,rememberRows} from './preview-theme.js';
const d=makeDesk(),root=document.querySelector('#app'),dialog=document.querySelector('#detail'),toast=document.querySelector('#toast');
bindMenuKeys(dialog);
const h=value=>String(value??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
const shift=(t,n)=>new Date(Date.parse(t)+n*864e5).toISOString().slice(0,10);
const weekday=t=>'日一二三四五六'[new Date(t).getUTCDay()];
const start=d=>d?shift(d,-((new Date(d).getUTCDay()+6)%7)):'';
const date=t=>t?Number(t.slice(5,7))+'月'+Number(t.slice(-2))+'日':'未安排';
const num=t=>t.split(':').reduce((a,b)=>a*60+Number(b),0);
const clock=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
let day=d.today,tab='open',scope='',focus='',order='priority',slim=!roomyRows(),showGoogle=true,undo=null,toastId;
const expanded=new Set(),selected='daily';
const agendaWindow=createAgendaWindow(),visibleSlots=9;
// These three lists span all days. Each keeps its own place through repaint.
const materialWindows=['notes','feedback','books'].map(id=>({id,view:createAgendaWindow()}));
const visibleMaterials=4;
let privateSeq=0;
const task=id=>d.tasks.find(t=>t.id===id);
const first=id=>d.project(id);
const icon=(type,label,id,key,className='',size=15)=>`<button type="button" class="ic ${className}" data-act="${type}" data-id="${h(id)}" title="${h(label)}" aria-label="${h(label)}">${art(key,size)}</button>`;
const btn=(type,name,id='',cls='',symbol='')=>`<button type="button" data-act="${type}" data-id="${h(id)}" class="btn ${cls}">${symbol?art(symbol,15):''}${h(name)}</button>`;
const label=(t,html)=>`<label><span>${h(t)}</span>${html}</label>`;
const input=(k,value,attr='')=>`<input name="${k}" value="${h(value)}" autocomplete="off" ${attr}>`;
const choices=(key,opts,chosen)=>`<select name="${key}">${opts.map(([k,t])=>`<option value="${h(k)}" ${k===chosen?'selected':''}>${h(t)}</option>`).join('')}</select>`;
const heading=(name,amount,tools='')=>`<div class="sec"><h2>${h(name)}</h2><small>${amount}</small>${tools}</div>`;
const mark=p=>`<i class="project-color" style="--t:${p?.color||'#6f8297'}"></i>`;
const line=(v,total,color)=>`<span class="bar" style="--tone:${color};--pct:${total?Math.min(100,100*v/total):0}%"><i></i></span>`;
function notify(text,fn=null){
 clearTimeout(toastId);undo=fn;
 toast.innerHTML=h(text)+(undo?btn('undo','撤销'):'');toastId=setTimeout(()=>{toast.textContent='';undo=null},4200)
}
// A cancelled task retains its original slot for recovery. Only visible,
// effective slots count towards the agenda, date marks and overlap checks.
const periods=(date=day,includeHidden=false)=>d.slots.filter(s=>s.date===date&&(includeHidden||showGoogle||!s.google)&&
  (!s.taskId||countsForProgress(task(s.taskId)))).sort((a,b)=>num(a.start)-num(b.start));
// One task may belong to more than one plan or have appointments on different days.
const completedOn=(t,when)=>t.completedDays?.length?t.completedDays.includes(when):t.completedOn===when;
const onDay=(t,when)=>d.live&&t.done?completedOn(t,when):
   t.date===when||t.dates?.includes(when)||d.live&&(t.due===when||t.dayPlans?.includes(when));
const current=()=>d.tasks.filter(t=>countsForProgress(t)&&(onDay(t,day)||!d.live&&completedOn(t,day)));
const late=()=>d.tasks.filter(t=>active(t)&&t.due&&t.due<d.today);
function displayDay(t){
 if(onDay(t,day))return day;
 if(d.live&&tab==='week'){
   const monday=start(day),sunday=shift(monday,6);
   const dates=t.done?t.completedDays:t.dates;
   return dates?.find(v=>v>=monday&&v<=sunday)||'';
 }
 return t.date||'';
}
function appointment(t,slotId){
 if(!t)return;
 const when=displayDay(t);
 return d.slots.find(s=>s.taskId===t.id&&(slotId?s.id===slotId:s.date===when));
}
// The task can own several intervals. Resolve the visible one once for
// each surface. A specific appointment selected in the agenda keeps its ID.
function taskIntervals(t,when=displayDay(t)){
 const slots=d.slots.filter(s=>s.taskId===t.id&&s.date===when).sort((a,b)=>num(a.start)-num(b.start));
 const now=when===d.today?d.live?.now()??-1:when<d.today?1440:-1;
 const active=slots.find(s=>num(s.start)<=now&&now<num(s.end));
 const next=slots.find(s=>num(s.start)>now);
 return {slots,active,next,slot:active||next||slots.at(-1)};
}
const shownAppointment=t=>taskIntervals(t).slot;
const taskTime=t=>d.live?shownAppointment(t)?.start||'':t.time;
const slotMinutes=s=>num(s.end)-num(s.start);
const estimate=t=>d.live?t.estimate??t.minutes:t.minutes;
const estimateLabel=(t,unit=' 分')=>estimate(t)?estimate(t)+unit:'未估';
const ratio=(p,separator=' / ')=>p.total?p.done+separator+p.total:'未拆分';
const nextLabel=p=>p.next||'尚未指定';
function week(){
 return `<div class="week" aria-label="本周">${Array.from({length:7},(_,i)=>{
    const id=shift(start(day),i),entries=d.tasks.filter(t=>onDay(t,id)),count=entries.filter(active).length;
    const marks=[...new Set(periods(id).map(s=>s.projectId))].slice(0,3);
    return `<button type="button" data-act="day" data-id="${id}" aria-pressed="${id===day}" title="${h(date(id))} · ${count} 项待办">
      <div><span>周${weekday(id)}</span><b>${+id.slice(-2)}</b></div>
      <small>${count?count+' 项待办':'无待办'}</small>
      <i class="density">${marks.map(pid=>mark(first(pid))).join('')}</i>
    </button>`
  }).join('')}</div>`
}
function menu(){
 const links=[...destinations,['feedback','反馈','feedback'],['review','复盘','review']];
 const page=key=>key==='home'?'daily':key;
 const nav=links.map(([k,t,s])=>btn('goto',t,page(k),page(k)===selected?'nav on':'nav',s)).join('');
 return `<header class="shell">
    ${menuToggle('精排','data-act="drawer"','ic menu')}
    <button type="button" class="logo" data-act="goto" data-id="daily">${art('supervise',20)}日常工作台</button>
    <nav class="template-tabs" aria-label="主要页面">${templateTabs(key=>`data-act="goto" data-id="${page(key)}"`)}</nav>
    <span class="desktop-title">${art('home',16)} 工作台</span>
    <div class="head-tools"><button type="button" data-act="find" class="search" aria-label="搜索所有记录" aria-keyshortcuts="Control+k Meta+k">${art('search',16)}<span>搜索任务、项目或笔记</span><kbd>Ctrl K</kbd></button>${btn('ask','工作台助手','','soft','sparkles')}</div>
  </header>
  <aside class="rail"><div><h3>精排操作</h3>
    ${btn('density',slim?'切换舒展行距':'切换紧凑行距','','nav','list')}${btn('tab','本周任务','week','nav','calendar')}${btn('theme','本模板外观','','nav','theme')}
    <h3>工作</h3>${nav}</div>
    <h3>目标与规划</h3>
    ${d.goals.map(g=>`<button type="button" data-act="goal" data-id="${g.id}">${art('goal',14)}${h(g.title)}</button>`).join('')}
    ${d.plans.filter(p=>!p.goalId).map(p=>btn('plan',p.title,p.id,'nav','calendar')).join('')}
    <h3>进行中的项目</h3>
    ${d.projects.filter(p=>p.state==='进行中').map(p=>`<button type="button" data-act="project" data-id="${p.id}">${mark(p)}${h(p.title)}<small>${p.total-p.done}</small></button>`).join('')}
    </aside>`
}
function top(){
 return `<div class="title-line"><h1>${day===d.today?'今天':date(day)}</h1>
   <div class="current">${day===d.today?date(day)+'，':''}星期${weekday(day)}</div>
   <div class="step">${icon('day','前一天',shift(day,-1),'chevron','prev')+icon('day','后一天',shift(day,1),'chevron')+(day===d.today?'':btn('day','今天',d.today,'text'))}</div>
   <div class="headline-tools">${icon('density',slim?'切换舒展行距':'切换紧凑行距','','settings')+btn('add','添加任务','','primary','plus')}</div>
  </div>${week()}`
}
function groupCounts(){
 const monday=start(day),sunday=shift(monday,6);
 const inWeek=when=>when>=monday&&when<=sunday;
 return {open:current().filter(active),
   done:d.tasks.filter(t=>t.done&&(completedOn(t,day)||(!d.live&&!t.completedOn&&t.date===day))),
   late:late(),
   week:d.tasks.filter(t=>countsForProgress(t)&&(d.live&&t.done?
      inWeek(t.completedOn)||t.completedDays?.some(inWeek):inWeek(t.date)||t.dates?.some(inWeek)||t.weekPlans?.includes(monday)))};
}
const markers=t=>({important:t.important??t.priority===3,urgent:!!t.urgent});
function markerIcons(t){
 const {important,urgent}=markers(t);
 return (important?`<i class="daily-important" role="img" aria-label="重要" title="重要">${art('flag',12)}</i>`:'')+
   (urgent?`<i class="daily-urgent" role="img" aria-label="紧急" title="紧急">${art('bolt',12)}</i>`:'');
}
function focusButton(t){
 if(!active(t))return '';
 if(timer?.id===t.id&&timer.from)return icon('pause','暂停专注 · '+t.title,t.id,'timer','focus-action active',14);
 return icon('timer',(timer?.id===t.id?'继续专注':'开始专注')+' · '+t.title,t.id,'play','focus-action',14);
}
function row(t){
 const p=first(t.projectId),flag=t.due&&t.due<d.today&&!t.done;
 const when=displayDay(t);
 const {slot,slots}=taskIntervals(t,when),several=d.live&&!t.done&&slots.length>1;
 const startTime=d.live?slot?.start:t.time;
 const dayLabel=flag&&!several?'已逾期':t.done?'完成':startTime||((when&&when!==day&&tab==='week')?shortDate(when):estimateLabel(t));
 const count=several?`<small class="nd-slot-count" title="${h(slots.map(s=>s.start+' – '+s.end).join('、'))}">${slots.length} 段</small>`:'';
 return `<div class="task ${focus===t.id?'current-row':''} ${t.done?'finished':''}" data-record="${t.id}" ${several?`data-view-slot="${h(slot.id)}"`:''} style="--c:${p?.color||'#718196'}">
    <button type="button" class="check ${t.done?'yes':''} ${t.priority===3?'high':''}" data-act="toggle" data-id="${t.id}" aria-pressed="${t.done}" aria-label="${h(t.done?'重新打开 ':'完成 ')+h(t.title)}">${t.done?art('check',11):''}</button>
    <button type="button" data-act="task" data-id="${t.id}" class="task-name" title="${h(t.title)}"><span class="daily-title">${h(t.title)}</span>${count}${t.state==='进行中'?'<span class="running"></span>':''}${markerIcons(t)}</button>
    <button type="button" class="project-key" data-act="scope" data-id="${h(p?.id||'independent')}" title="筛选 · ${h(p?.title||'独立任务')}">${mark(p)}<span>${h(p?.title?.split(' · ')[0]||'独立')}</span></button>
    <button type="button" class="state-indicator" data-act="status" data-id="${t.id}" title="更改状态" data-state="${h(t.state)}" ${stageAttributes(t)}>${h(stageLabel(t))}</button>
    <button type="button" data-act="task" data-id="${t.id}" class="due ${flag?'red':t.due===d.today&&!t.done&&t.state!=='已取消'?'due-today':''}" title="${h(t.due?'截至 '+t.due:'未定期限')}">${h(dayLabel)}</button>
    <span class="task-ops">${focusButton(t)}${icon('status','任务状态与操作 '+t.title,t.id,'more','more',15)}</span>
  </div>`;
}
const projectNames=new Intl.Collator('zh-CN-u-co-pinyin',{numeric:true,sensitivity:'base'});
const stages=stageChoices.map(value=>value==='完成'?'已完成':value);
function tasks(){
 const set=groupCounts();
 if(scope)for(const key of Object.keys(set))set[key]=set[key].filter(t=>(t.projectId||'independent')===scope);
 const [key,reverse]=order.split('-'),direction=reverse?-1:1;
 const rows=moves.order('tasks',set[tab]);
 if(key==='clock'){
   const times=new Map(rows.map(t=>[t,taskTime(t)||'zz']));
   rows.sort((a,b)=>times.get(a).localeCompare(times.get(b)));
 }
 if(key==='priority')rows.sort((a,b)=>b.priority-a.priority);
 if(key==='status')rows.sort((a,b)=>direction*(stages.indexOf(stageLabel(a))-stages.indexOf(stageLabel(b))));
 if(key==='project')rows.sort((a,b)=>{
   const x=first(a.projectId),y=first(b.projectId);
   return x&&y?direction*projectNames.compare(x.title,y.title):Number(!x)-Number(!y);
 });
 const tabs=[['open','待办'],['done','已完成'],['late','逾期'],['week','本周']];
 const filter=`<div class="filter">${tabs.map(([id,name])=>`<button type="button" aria-pressed="${id===tab}" data-act="tab" data-id="${id}">${name}<small>${set[id].length}</small></button>`).join('')}
   ${revision?.queueTools()||''}
   <label class="arrange" title="任务排序">${art('list',15)}<select aria-label="任务排序" name="order">${[['priority','优先级'],['clock','时间'],['project','项目 ↑'],['project-desc','项目 ↓'],['status','状态 ↑'],['status-desc','状态 ↓'],['default',revision?'执行顺序':'原顺序']].map(([v,t])=>`<option value="${v}" ${v===order?'selected':''}>${t}</option>`).join('')}</select></label>
  </div>`;
 return `<section class="tasklist" id="work" tabindex="-1">${revision?`<div class="nd-filter-box">${filter}</div>`:filter}
  ${scope?`<div class="selection">${mark(first(scope))}${h(first(scope)?.title||'独立任务')}${btn('scope','清除筛选','','text')}</div>`:''}
  <div class="taskrows">${rows.map(row).join('')||'<p class="quiet">这个范围暂无任务。</p>'}</div>
  <form id="quick" data-day="${day}"><span>${art('plus',15)}</span>
    <input name="quick" placeholder="添加任务，回车保存…" maxlength="200" autocomplete="off" required aria-label="任务标题">
    <select name="pid" aria-label="所属项目"><option value="">独立任务</option>${d.projects.map(p=>`<option value="${p.id}" ${scope===p.id?'selected':''}>${h(p.title)}</option>`).join('')}</select>
    <button type="submit" aria-label="添加到当天" title="添加到当天">${art('arrow',15)}</button>
  </form></section>`
}
function projects(){
 return `<section id="projects">${heading('项目进展',d.projects.length,btn('show',expanded.has('projects')?'收起':'全部项目','projects','text'))}
  ${moves.order('projects',d.projects).slice(0,expanded.has('projects')?d.projects.length:4).map(p=>`<div class="project-row">
   <button type="button" data-act="project" data-id="${p.id}" class="p-title" title="${h(p.title)}">${mark(p)}<b>${h(p.title)}</b></button>
   <button type="button" class="next" data-act="${p.nextId?'task':'project'}" data-id="${h(p.nextId||p.id)}" title="${h('下一步 · '+nextLabel(p))}">${p.next?art('arrow',12):''}<span>${h(nextLabel(p))}</span></button>
   <button type="button" class="p-meter" data-act="project" data-id="${p.id}">${p.total?line(p.done,p.total,p.color):''}<span>${ratio(p,'/')}</span></button>
  </div>`).join('')}</section>`;
}
function laneMark({lane,count}){
 // Keep one full-width target per event. Only the current track is emphasized.
 if(count>6)return `<span aria-hidden="true">${lane+1}/${count}</span>`;
 const bars=Array.from({length:count},(_,i)=>
   `<path d="M${i*4+1} 2v8" opacity="${i===lane?1:0.23}"/>`).join('');
 return `<svg aria-hidden="true" width="${count*4-2}" height="12" stroke="currentColor" stroke-width="2" stroke-linecap="round">${bars}</svg>`;
}
// The timer belongs to the task. Move only its marker at a minute boundary
// so that an in-progress note, selected text and both scroll panes survive.
function syncAgendaWatch(){
 const running=timer&&task(timer.id);
 const panel=root.querySelector('#schedule'),agenda=panel?.querySelector('.events');
 if(!running||!agenda)return;
 const {active,slots,next,slot:shown}=taskIntervals(running,day);
 const slot=active||(slots.length===1?slots[0]:null);
 const separate=!!d.live&&slot&&!active;
 const status=(separate?'另计专注':'')+(timer.from?separate?'中':'专注中':'已暂停');
 const old=panel.querySelector('.event.focusing');
 const row=slot&&agenda.querySelector('.event[data-id="'+CSS.escape(slot.id)+'"]');
 const hint=!row&&shown?(next?'下一段 ':'上一段 ')+shown.start+' – '+shown.end:'';
 if(old&&(old===row||!row&&old.classList.contains('daily-temporary'))&&old.dataset.watchStatus===status){
   const text=old.querySelector('.daily-reference');
   if(text&&text.textContent!==hint)text.textContent=hint;
   return;
 }
 const scroll=agenda.scrollTop;
 const watch=old?.querySelector('.daily-watch')||document.createElement('small');
 if(!watch.firstChild){
   watch.className='daily-watch';
   watch.innerHTML=' <b data-watch>'+duration(Math.floor(elapsed()/1000))+'</b>';
 }
 watch.firstChild.data=status+' ';
 if(old){
   old.classList.remove('focusing','daily-separate');delete old.dataset.watchStatus;
   if(old.classList.contains('daily-temporary'))old.remove();
 }
 let target=row;
 if(!target){
   target=document.createElement('button');
   target.type='button';target.className='event daily-temporary';
   target.dataset.act='task';target.dataset.id=running.id;
   target.innerHTML=`<time>临时</time><span class="event-info"><span class="daily-timing"><b>${h(running.title)}</b><small class="daily-reference">${h(hint)}</small></span></span>`;
   agenda.before(target);
 }
 target.classList.add('focusing');target.classList.toggle('daily-separate',!!separate);
 target.dataset.watchStatus=status;
 (target.querySelector('.daily-lanes')||target.querySelector('.event-info')).append(watch);
 if(agenda.scrollTop!==scroll)agenda.scrollTop=scroll;
}
function schedule(){
 const list=periods(),{byId,busy}=timeLanes(list);
 const parallel=list.some(x=>byId.get(x.id)?.count>1);
 if(parallel)list.sort((a,b)=>num(a.start)-num(b.start)||(byId.get(a.id)?.lane??0)-(byId.get(b.id)?.lane??0));
 // A temporary focus sits above the bookings. It neither replaces a slot
 // nor changes the scrollable list's count, height or scroll coordinates.
 const scroll=list.length>visibleSlots;
 const occupancy=parallel||scroll?` data-busy-minutes="${busy}" aria-label="日程 ${list.length} 项，共占用 ${busy} 分钟${scroll?'，可上下滚动':''}"`:'';
 // The current-time marker belongs to the closest section. Keep it inside
 // the scrolling viewport with the rows, away from the heading and footer.
 const pane=scroll?`<section class="events agenda-scroll" tabindex="0" style="--visible-slots:${visibleSlots}"${occupancy}>`:
   `<div class="events"${parallel?' role="group"':''}${occupancy}>`;
 const footer=scroll?`<div class="agenda-summary"><small>已排 ${busy>=60?Math.floor(busy/60)+' 小时 ':''}${busy%60||!busy?busy%60+' 分钟':''}</small>
   ${btn('goto','可滚动 · 共 '+list.length+' 段','calendar','text','calendar')}</div>`:'';
 return `<section id="schedule">${heading('日程',list.length,`<button type="button" class="google" aria-pressed="${showGoogle}" data-act="google" title="${d.live?'显示或隐藏只读日程':'仅本页的模拟占用'}">Google ${d.live?'日历':'模拟'}<i></i></button>${icon('goto','查看日历','calendar','top')}`)}
 ${pane}${list.map(x=>{const p=first(x.projectId),track=byId.get(x.id);
 const overlap=track?.count>1;
 const lane=overlap?` data-overlap data-lane="${track.lane}" data-lanes="${track.count}"`:'';
 const end=overlap?`<small style="display:inline-flex;align-items:center;gap:6px;flex:none">${laneMark(track)}至 ${x.end}</small>`:'';
 const meta=overlap?`<span class="daily-lanes">${end}</span>`:`<small class="daily-length">${slotMinutes(x)} 分</small>`;
 return `<button type="button" class="event ${x.done?'past':''}" data-act="event" data-id="${h(x.id)}"${lane} style="--c:${x.google?'#457ec3':p?.color||'#7c8598'}" title="${h(x.title)} · ${x.start} 至 ${x.end}">
   <time>${x.start}</time><span class="event-info">${x.google?art('lock',12):''}<b>${h(x.title)}</b>${meta}</span>
  </button>`}).join('')||'<p class="quiet">暂无安排</p>'}${scroll?'</section>':'</div>'}${footer}</section>`;
}
function moreList(name,id,set){
 return `<section id="${id}">${heading(name,set.length,btn('goto',id==='books'?'书架':id==='notes'?'全部笔记':'收件箱',id,'text'))}
  <div class="receipt-list" style="--visible-rows:${visibleMaterials}"${set.length>visibleMaterials?` tabindex="0" role="region" aria-label="${name} ${set.length} 项，可上下滚动"`:''}>
  ${moves.order(id,set).map(x=>`<button class="receipt" type="button" data-id="${x.id}" data-act="material">
     ${id==='feedback'?`<i style="--c:${first(x.projectId)?.color||'#718196'}">${h((x.from||'').slice(0,1))}</i>`:art(id==='notes'?'note':'book',14)}
     <span class="receipt-title" title="${h(x.title)}">${h(x.title)}</span>
     <small>${id==='books'?h(readingPosition(x,'/')):x.status?h(x.status):shortDate(x.date)}</small>
   </button>`).join('')||'<p class="quiet">已处理完</p>'}</div></section>`;
}
const pinKey=id=>'desk:live:pin:'+id;
function pinned(n){
 if(d.live)try{return localStorage.getItem(pinKey(n.id))==='1'}catch{}
 return !!n.pinned;
}
const byPin=(a,b)=>Number(pinned(b))-Number(pinned(a))||(b.date||'').localeCompare(a.date||'');
const notes=()=>d.live?[...d.notes].sort(byPin):d.notes;
const split=()=>`<div class="split"><div class="left">${tasks()}${projects()}${moreList('最近笔记','notes',notes())}</div>
  <div class="right">${schedule()}${moreList('未结反馈','feedback',d.feedback.filter(f=>!f.resolved&&!f.archived))}${moreList('继续阅读','books',d.books)}
  <button type="button" class="review" data-act="goto" data-id="review">${art('review',16)}日复盘 <span>${groupCounts().done.length} 项完成</span>${art('chevron',14)}</button></div></div>`;
// Keep capture drafts with their chosen date. In particular a page refresh
// or a visit to tomorrow must not submit today's text to another plan.
const quickKey=date=>'quick:'+date;
const quickDraft=form=>({title:form.elements.quick.value,pid:form.elements.pid.value});
const adding=new Set();
function rememberQuick(event){
 const form=event.target.form;
 if(form?.id!=='quick'||!nativeHome)return;
 const data=quickDraft(form);
 nativeHome.draft(quickKey(form.dataset.day),data.title||data.pid?data:null);
}
root.addEventListener('input',rememberQuick);
root.addEventListener('change',rememberQuick);
async function submitQuick(event){
 event.preventDefault();
 const form=event.currentTarget,date=form.dataset.day,data=quickDraft(form);
 if(!data.title.trim()||adding.has(date))return;
 adding.add(date);form.inert=true;
 const t=d.addTask(data.title,data.pid,date);
 const saved=await d.live?.flush?.();
 adding.delete(date);
 const current=document.getElementById('quick');
 if(current.dataset.day===date)current.inert=false;
 if(saved===false)return;
 nativeHome?.draft(quickKey(date),null);
 if(day!==date)return;
 current.elements.quick.value='';
 tab='open';scope='';focus=t.id;
 render();document.querySelector('[data-record="'+focus+'"]')?.scrollIntoView({block:'nearest'});document.querySelector('#quick input').focus({preventScroll:true});notify('已加入当天');
}
function render(){
 revision?.before?.();
 d.live?.changed();
 agendaWindow.capture();
 for(const {view} of materialWindows)view.capture();
 const old=document.getElementById('quick');
 const draft=nativeHome?.draft(quickKey(day))||(old?.dataset.day===day&&old.elements.quick.value?quickDraft(old):null);
 const pos=root.querySelector('.taskrows')?.scrollTop||0;
 const focused=document.activeElement,active=focused?.dataset;
 const selection=old&&focused===old.elements.quick?[focused.selectionStart,focused.selectionEnd]:null;
 root.innerHTML=menu()+`<main class="${slim?'compact':''}">${top()}${timebar()}${split()}</main>`;
 revision?.tune?.();
 moves.paint();
 syncAgendaWatch();
 const agenda=root.querySelector('#schedule .agenda-scroll');
 agendaWindow.bind(agenda,{day,active:agenda?.querySelector('.event.focusing')||null,focusId:timer?.id||''});
 for(const {id,view} of materialWindows)view.bind(root.querySelector('#'+id+' .receipt-list[tabindex]'));
 const form=document.getElementById('quick');
 if(draft){
   form.elements.quick.value=draft.title;
   if([...form.elements.pid.options].some(o=>o.value===draft.pid))form.elements.pid.value=draft.pid;
 }
 form.inert=adding.has(day);
 if(selection){form.elements.quick.focus({preventScroll:true});form.elements.quick.setSelectionRange(...selection)}
 root.querySelector('.taskrows').scrollTop=pos;
 if(active?.act&&!dialog.open)[...root.querySelectorAll('[data-act]')].find(el=>el.dataset.act===active.act&&el.dataset.id===active.id&&el.getClientRects().length)?.focus({preventScroll:true});
 form.onsubmit=submitQuick;
 revision?.paint?.();
}

// The detail stack shares one native dialog. Return paths keep their search
// or list position even when the underlying task or project changes.
// Older compact examples stored the "question" stage as 等待. Keep the form
// value readable by those examples but render one shared set of seven labels.
const stateValue=value=>value==='待澄清'?'等待':value;
const trail=[],states=stageChoices.map(stateValue);
const dialogDraft=guardDialogDraft(dialog,{back,close});
let timer=null,query='',lastTrigger=null;
const sub=text=>`<h4>${h(text)}</h4>`;
const empty=text=>`<p class="quiet">${h(text)}</p>`;
const material=id=>[...d.books,...d.notes,...d.feedback].find(r=>r.id===id);
const createdFollowups=new Map();
const readingUnit=b=>b.unit||'页';
const readingPosition=(b,sep=' / ')=>(b.page??0)+(b.pages?sep+b.pages:'')+' '+readingUnit(b);
const stageSelect=sel=>choices('state',states.map((v,i)=>[v,stages[i]]),stateValue(sel));
const projectSelect=id=>choices('projectId',[['','独立任务'],...d.projects.map(p=>[p.id,p.title])],id);
const shortDate=v=>v?v.slice(5).replace('-','/'):'';
const dailyLabel=v=>v===d.today?'今天':v===shift(d.today,1)?'明天':date(v);
const dayField=(key,value,required=true)=>input(key,value,`type="date" min="1900-01-01" max="2099-12-31" ${required?'required':''}`);
const finishForm=text=>`<p role="alert" class="error"></p><footer>${btn('back','取消')}<button type="submit" class="primary">${h(text)}</button></footer>`;
const ref=(act,obj,meta='',slotId='')=>`<button type="button" class="record" data-act="${act}" data-id="${obj.id}"${slotId?` data-view-slot="${h(slotId)}"`:''}>
  ${mark(first(obj.projectId||obj.id))}<span>${h(obj.title)}</span>${meta?`<small>${h(meta)}</small>`:''}${art('chevron',13)}</button>`;
const refs=(set,act,desc=()=> '')=>set.map(x=>ref(act,x,desc(x))).join('');
const breadcrumb=p=>p?`<div class="crumbs">${btn('project',p.title,p.id,'text','projects')}</div>`:'';
const taskRecords=set=>set.map(t=>{
 const shown=d.live&&shownAppointment(t);
 const time=d.live?shown?.start:t.time;
 return ref('task',t,stageLabel(t)+'　'+(time||shortDate(displayDay(t))),shown?.id);
}).join('');
const noteRows=pid=>refs(d.notes.filter(x=>x.projectId===pid),'material',n=>shortDate(n.date));
const feedbackRows=pid=>refs(d.feedback.filter(x=>x.projectId===pid),'material',f=>f.resolved?'已处理':f.status);
const projectRows=set=>refs(set,'project',p=>p.state+'　'+ratio(p));

// Refreshing the surrounding page can reconcile the same objects in place.
// Keep the form and its original revisions together. A note body or day plan
// can also change without incrementing its parent item's revision.
const openedForms=new WeakMap(),editorErrors=new WeakMap();
const feedbackForms=new WeakMap();
function restoreFeedbackForm(form,id){
 const key='business:feedback:'+id+':task';
 feedbackForms.set(form,{key,initial:new Map(new FormData(form))});
 const fields=nativeHome.draft(key);
 if(!fields)return;
 for(const [name,value] of Object.entries(fields)){
   const field=form.elements.namedItem(name);
   if(!field||field.tagName==='SELECT'&&![...field.options].some(o=>o.value===value))continue;
   field.value=value;
 }
 if(fields.minutes)delete form.elements.minutes.dataset.suggestion;
 setDurationField(form);
 nativeHome.draft(key,null);
}
function feedbackHidden(ids){
 if(!ids.size)return;
 moves.feedbackHidden?.(ids);
 for(const id of ids)createdFollowups.delete(id);
 const active=trail.at(-1),form=dialog.querySelector('form[data-form]');
 const affected=ids.has(active?.feedbackId);
 const preview=feedbackForms.get(form);
 if(affected&&preview){
   // Keep the user's edits, never the quoted text or the prefilled fields.
   const changed=[...new FormData(form)].filter(([k,v])=>v!==preview.initial.get(k));
   if(changed.length)nativeHome.draft(preview.key,Object.fromEntries(changed));
 }
 for(let i=trail.length-1;i>=0;i--)if(ids.has(trail[i].feedbackId))trail.splice(i,1);
 if(ids.has(lastTrigger?.dataset.id))lastTrigger=null;
 render();
 if(!dialog.open)return;
 if(affected){
   if(trail.length)repaintPanel();else close();
   if(!toast.hasChildNodes())notify('反馈已不再可见，已收起相关内容。');
   return;
 }
 // Preserve unrelated editors and their selections while removing the
 // revoked return path and any links in a search, task, or project view.
 if(trail.length<2)dialog.querySelector('header [data-act=back]')?.remove();
 if(form)return;
 const results=dialog.querySelector('#results');
 if(results)results.innerHTML=searchResults();
 else if([...dialog.querySelectorAll('[data-act=material]')].some(b=>ids.has(b.dataset.id))){
   active.scroll=dialog.scrollTop;repaintPanel();
 }
}
function editVersion(form){
 const {id,source,slot,bookId}=form.dataset;
 const refs=[id,source,slot,bookId].filter(Boolean);
 return JSON.stringify([refs.map(ref=>d.live?.currentRevision?.(ref)),
   task(id)?.dayPlans,material(id)?.body,material(source)?.body]);
}
function formIssue(form,message){
 const hint=form.querySelector('.error');
 hint.textContent=message;
 const footer=form.querySelector('footer');
 if(!footer){hint.scrollIntoView({block:'nearest'});return}
 // The sticky header occupies part of the dialog. Only scroll this pane
 // when its warning or the immediately following actions would be clipped.
 const top=dialog.firstElementChild.getBoundingClientRect().bottom;
 const bottom=dialog.getBoundingClientRect().top+dialog.clientTop+dialog.clientHeight;
 const warning=hint.getBoundingClientRect(),actions=footer.getBoundingClientRect();
 const room=bottom-top;
 const end=actions.bottom-warning.top<=room?actions.bottom:warning.bottom;
 const pad=Math.min(6,Math.max(0,room-(end-warning.top)));
 if(warning.top<top)dialog.scrollTop-=Math.ceil(top-warning.top+pad);
 else if(end>bottom)dialog.scrollTop+=Math.ceil(end-bottom+pad);
}
function validEditor(form){
 if(form.inert)return false;
 if(openedForms.get(form)===editVersion(form))return true;
 formIssue(form,'记录已有更新。本次未保存，输入已保留，请先查看最新记录。');
 return false;
}
async function saveEditor(form,newNote){
 const origin=form.contains(document.activeElement)?document.activeElement:null;
 let saved=false;
 form.inert=true;
 try{
   const before=toast.firstChild;
   if(await d.live?.flush?.(form)===false){
     if(!undo&&toast.firstChild&&toast.firstChild!==before)editorErrors.set(form,toast.firstChild);
     const created=newNote&&d.live.persistedId?.(newNote.id);
     formIssue(form,created?'笔记已建立，正文保存未确认。输入已保留，可在这里重试。':'本次未保存，输入已保留。请检查最新记录。');
     return false;
   }
   // The same form retried successfully. Leave a later notification or
   // undo command alone, even when it has exactly the same wording.
   if(editorErrors.get(form)?.parentNode===toast){
     clearTimeout(toastId);toast.replaceChildren();
   }
   editorErrors.delete(form);
   saved=form.isConnected;
   return saved;
 }catch(error){
   formIssue(form,error.message);
   return false;
 }finally{
   form.inert=false;
   // Inert controls lose focus while a write is pending. Leave the editor's
   // selection untouched and never take focus from a different control.
   if(!saved&&origin?.isConnected&&dialog.open&&document.hasFocus()&&
      (document.activeElement===document.body||document.activeElement===dialog))
     origin.focus({preventScroll:true});
 }
}
function setDurationField(form){
 const {minutes,time}=form.elements;
 const off=!time.required&&!time.value;
 minutes.disabled=off;minutes.required=!off;
 if(off){
   minutes.dataset.suggestion??=minutes.value;
   minutes.value='';minutes.placeholder='先填开始时间';
 }else if('suggestion' in minutes.dataset){
   minutes.value=minutes.dataset.suggestion;delete minutes.dataset.suggestion;
   minutes.placeholder='分钟';
 }
}
function repaintPanel(){
 const node=trail.at(-1);
 if(!node)return;
 dialog.className=node.cls;
 dialog.innerHTML=`<header>${trail.length>1?icon('back','返回上页','','chevron','prev'):''}
   <h2 id="detail-title">${h(node.title)}</h2>${icon('close','关闭窗口','','plus','close',20)}</header>
   <div class="panel-inner">${node.body()}</div>`;
 moves.prepareCalendar();
 const form=dialog.querySelector('form[data-form]');
 if(form){
   if(form.dataset.form==='task')setDurationField(form);
   openedForms.set(form,editVersion(form));
 }
 dialogDraft.remember();
 if(form&&node.feedbackId&&nativeHome)restoreFeedbackForm(form,node.feedbackId);
 if(!dialog.open)dialog.showModal();
 const input=dialog.querySelector('[autofocus]')||dialog.querySelector('.close');
 input.focus({preventScroll:true});dialog.scrollTop=node.scroll;
 placeDialog(dialog,node.taskDetail||node.avoidTrigger,node.avoidTrigger);
}
function open(title,body,cls='',context={}){
 if(!dialog.open)lastTrigger=document.activeElement;
 else if(trail.length)trail.at(-1).scroll=dialog.scrollTop;
 trail.push({title,body,cls,scroll:0,...context});
 repaintPanel();
}
function close(){
 if(trail.at(-1)?.statePicker)return back();
 trail.length=0;
 dialog.close();dialog.replaceChildren();
 const old=lastTrigger?.dataset;
 if(lastTrigger?.isConnected)lastTrigger.focus({preventScroll:true});
 else if(old?.act)[...root.querySelectorAll('[data-act]')].find(el=>el.dataset.act===old.act&&el.dataset.id===old.id&&el.getClientRects().length)?.focus({preventScroll:true});
 lastTrigger=null;
}
function back(){
 const prior=trail.pop();
 if(!trail.length)return close();
 repaintPanel();
 if(prior?.statePicker){
   dialog.style.cssText=prior.statePicker.style;
   dialog.scrollTop=trail.at(-1).scroll;
   dialog.querySelector('.status-select')?.focus({preventScroll:true});
 }
}
function refresh(){
 d.sync();render();
 if(dialog.open&&!dialog.querySelector('form[data-form]')){trail.at(-1).scroll=dialog.scrollTop;repaintPanel();}
}
function duration(seconds){
 const pad=v=>String(v).padStart(2,'0');
 return (seconds>=3600?pad(Math.floor(seconds/3600))+':':'')+pad(Math.floor(seconds%3600/60))+':'+pad(seconds%60);
}
function elapsed(){return timer?timer.accumulated+(timer.from?Math.max(0,Date.now()-timer.from):0):0;}
function restoreFocus(running){
 if(!running||!task(running.id)){
   if(timer&&(timer.from||!active(task(timer.id))))timer=null;
   return;
 }
 timer={id:running.id,from:running.startedAt,accumulated:timer?.id===running.id?timer.accumulated:0};
}
function timebar(){
 if(!timer)return '';
 const item=task(timer.id);
 if(!item)return '';
 return `<div class="timebar">${art('timer',16)}${btn('task',item.title,item.id,'text')}
   <b id="watch" title="本次专注">${duration(Math.floor(elapsed()/1000))}</b>
   ${btn('pause',timer.from?'暂停':'继续')+btn('end','结束专注')}</div>`;
}
setInterval(()=>{
 if(timer?.from)for(const watch of root.querySelectorAll('#watch,[data-watch]'))watch.textContent=duration(Math.floor(elapsed()/1000));
 revision?.refreshTime();
},500);
function startFocus(id,replace=false){
 if(!active(task(id)))return;
 if(!(timer?.id===id&&timer.from)&&revision?.allowState?.(task(id),'进行中',true)===false)return;
 if(!replace&&timer&&timer.id!==id&&task(timer.id)){
   open('切换专注任务',()=>`<p>结束「${h(task(timer.id).title)}」的计时，开始专注「${h(task(id).title)}」。</p><div class="actions">${btn('back','取消')+btn('replace', '切换任务',id,'primary')}</div>`);return;
 }
 if(!timer||timer.id!==id||!timer.from){
   timer={id,from:Date.now(),accumulated:timer?.id===id?timer.accumulated:0};
   d.live?.timer('start',id);
 }
 focus=id;close();render();window.scrollTo(0,0);
}
function updateStatus(t,state){
 if((state==='完成'||state==='已取消')&&timer?.id===t.id){
   if(timer.from)d.live?.timer('stop',t.id);
   timer=null;
 }
 if((state==='完成')!==t.done)d.toggle(t.id);
 t.state=state;
 d.sync();
}
// All state entry points share a single, guarded receipt. The previous drag
// must no longer be offered as the next undo after the stage changes.
function changeStatus(t,state,returnToOwner=false){
 if(revision?.allowState?.(t,state)===false)return;
 if(t.state==='已取消'&&state!=='已取消'){
   const issue=timingConflict(t);
   if(issue){
     open('原时段已被占用',()=>`<p>${h(issue)}请编辑任务，调整时间和状态后保存。</p>
       <div class="actions">${btn('back','返回')+btn('edit','编辑任务',t.id,'primary','pencil')}</div>`);
     return;
   }
 }
 const old={state:t.state,done:t.done,completedOn:t.completedOn},p=first(t.projectId),next=p?.nextId;
 updateStatus(t,state);
 const afterNext=p?.nextId;
 if(returnToOwner&&dialog.open)back();
 render();
 if(dialog.open&&!returnToOwner)repaintPanel();
 notify((t.done?'已完成':old.done?'已重新打开':'已改为'+stageLabel(t))+'「'+t.title+'」',()=>{
   if(task(t.id)!==t||stateValue(t.state)!==stateValue(state))return false;
   if(state==='已取消'&&timingConflict(t))return false;
   Object.assign(t,old);
   if(p&&p.nextId===afterNext)p.nextId=next;
   refresh();
 });
}
previewStages(d,{
 render,markers,appointment:shownAppointment,
 save(t,key,label){changeStatus(t,label)},
 setMarker(t,key,value){
   const prior=t[key];t[key]=value;render();
   notify((value?'已标记':'已取消')+(key==='urgent'?'紧急':'重要'),()=>{
     if(task(t.id)!==t||t[key]!==value)return false;
     if(prior===undefined)delete t[key];else t[key]=prior;
     render();
   });
 },
 arrange(t,slot){placement(t.id,slot?.id)}
});
function toggle(id){
 const t=task(id);
 changeStatus(t,t.done?'待办':'完成',true);
}
function stateControl(t){
 // A native select can fire change on Escape. Only an explicit option
 // activation may change a task here. The edit form still has its own Save.
 return `<button type="button" class="status-select" data-act="pick-state" data-id="${h(t.id)}"
  data-state-id="${h(t.id)}" data-value="${h(stateValue(t.state))}" aria-haspopup="dialog"
  aria-label="任务状态，当前${h(stageLabel(t))}">${h(stageLabel(t))}${art('down',13)}</button>`;
}
function taskActions(t){
 if(t.state==='已取消')return `<div class="actions">
   <button type="button" class="btn primary" data-act="change-state" data-id="${t.id}" data-value="待办">重新打开</button>
   ${btn('edit','编辑',t.id,'','pencil')}</div>`;
 return `<div class="actions">
   ${btn('toggle',t.done?'重新打开':'完成任务',t.id,'primary','check')}
  ${!t.done?btn('timer',timer?.id===t.id?timer.from?'查看专注':'继续专注':'开始专注',t.id,'','play'):''}
   ${btn('edit','编辑',t.id,'','pencil')}
 </div>`;
}
function detailTask(id,slotId=''){
 const item=task(id);
 if(!item)return notify('任务已变更');
 // A task link (including a temporary timer) follows the visible interval.
 // Freeze that choice on open so a clock tick cannot retarget the editor.
 if(!slotId)slotId=shownAppointment(item)?.id||'';
 if(slotId&&!appointment(item,slotId))return notify('时段已变化，请重新选择。');
 open('任务详情',()=>{
   const p=first(item.projectId),s=appointment(item,trail.at(-1)?.slotId);
   const time=s?.start||taskTime(item);
   return `${breadcrumb(p)}<h3>${h(item.title)}</h3>
  <div class="statline">${stateControl(item)}<span>${dailyLabel(s?.date||displayDay(item))} ${time}</span>${s?`<span>本段 ${slotMinutes(s)} 分钟</span>`:''}<span>${estimate(item)?'总预估 '+estimateLabel(item,' 分钟'):'未估时'}</span>
   ${item.due?`<span class="${item.done?'':item.due<d.today?'red':item.due===d.today?'soon':''}">截止 ${shortDate(item.due)}</span>`:''}</div>
   ${item.note?`<p>${h(item.note)}</p>`:''}${taskActions(item)}
   ${active(item)?btn('slot',time?'调整日程':'加入日程',id,'sublink','calendar'):''}
   ${active(item)&&s&&nativeHome?btn('add-block','再排一段',id,'sublink','plus'):''}
   ${active(item)&&p?p.nextId!==id?btn('promote','设为项目下一项',id,'sublink','flag'):'<small class="next-mark">项目下一项</small>':''}
   ${p?sub('项目资料')+noteRows(p.id)+feedbackRows(p.id):''}`;
 },'',{slotId,taskDetail:true});
}
function statusMenu(id,slotId,fromDetail=false){
 const item=task(id);
 if(!item)return notify('任务已变更');
 const statePicker=fromDetail?{style:dialog.style.cssText}:null;
 open('任务状态',()=>`<h3>${h(item.title)}</h3>
  <div class="state-menu" role="group" aria-label="选择任务状态" data-press-layer="daily:${fromDetail?'picker':'menu'}:${h(id)}">
   ${states.map((state,i)=>`<button type="button" data-act="change-state" data-id="${id}" data-value="${state}" aria-pressed="${state===stateValue(item.state)}">${stages[i]}${state===stateValue(item.state)?art('check',15):''}</button>`).join('')}
  </div>${fromDetail?'':taskActions(item)+btn('task','查看任务详情',id,'sublink','peek')}`,'compact-panel',{slotId,avoidTrigger:true,statePicker});
 if(fromDetail)focusStage(dialog.querySelector('.state-menu [aria-pressed=true]'));
}
function focusStage(button){
 if(!button)return;
 button.focus({preventScroll:true});
 button.scrollIntoView({block:'nearest',behavior:'instant'});
}
function detailProject(id){
 const item=first(id),plan=d.plans.find(v=>v.id===item.planId),goal=d.goals.find(v=>v.id===plan?.goalId);
 open('项目详情',()=>`<div class="crumbs">${goal?btn('goal',goal.title,goal.id):''}${plan?art('chevron',11)+btn('plan',plan.title,plan.id):''}</div>
   <h3>${h(item.title)}</h3>
   <div class="statline">${item.state}　${item.total?`已完成 ${ratio(item)} ${line(item.done,item.total,item.color)}<span>${Math.round(100*item.done/item.total)}%</span>`:ratio(item)}</div>
   ${d.live?.projectButton(item.id,'sublink')||''}
   <p>${h(item.progress)}</p><small>${h(item.source)}${item.due?'　截止 '+shortDate(item.due):''}</small>
   ${d.live&&item.autoProgress?sub('任务动态'+(item.autoStamp?'　'+item.autoStamp:''))+'<p>'+h(item.autoProgress)+'</p>':''}
   ${sub('下一项')}${item.nextId?btn('task',nextLabel(item),item.nextId,'sublink','arrow'):h(nextLabel(item))}
   ${sub('项目任务')}${taskRecords(d.tasks.filter(t=>t.projectId===id))}
   ${btn('add','添加项目任务',id,'sublink','plus')}
   ${sub('资料与反馈')}${noteRows(id)}${feedbackRows(id)}${refs(d.books.filter(t=>t.projectId===id),'material',readingPosition)}`);
}
function detailMaterial(id){
 const item=material(id);
 if(!item)return notify('资料已变更');
 const head=()=>breadcrumb(first(item.projectId))+`<h3>${h(item.title)}</h3>`;
 if(d.books.includes(item)){
   open('阅读',()=>head()+`<div class="statline">读到 ${h(readingPosition(item))} ${line(item.page,item.pages,first(item.projectId)?.color||'#718196')} ${item.pages?Math.round(100*item.page/item.pages)+'%':''}</div>
     <div class="actions">${btn('read',readingUnit(item)==='页'?'更新页码':'更新进度',id,'primary','book')+btn('new-note','添加读书笔记',item.projectId,'','plus')}</div>
     ${sub('项目笔记')}${refs(d.notes.filter(n=>item.projectId&&(n.projectId===item.projectId||n.projectIds?.includes(item.projectId))||n.bookId===id||n.bookIds?.includes(id)),'material',n=>shortDate(n.date))}`,'',{bookId:id});return;
 }
 if(d.feedback.includes(item)){
   open('反馈详情',()=>head()+`<small>${h(item.from)}　${shortDate(item.date)}　${item.resolved?'已处理':h(item.status)}</small>
     <p>${h(item.body)}</p><div class="actions">
     ${item.link?btn('task','查看关联任务',item.link,'primary','jobs'):btn('from','转为任务',id,'primary','plus')}
     ${btn('resolve',d.live?'处理反馈':item.resolved?'重新打开':'标为已处理',id,'','check')}
     ${createdFollowups.get(id)?.taskId===item.link&&item.link?btn('undo-followup','撤销创建',id):''}</div>`,'',{feedbackId:id});return;
 }
 open('笔记',()=>head()+`<small>${item.date}</small><p>${h(item.body)}</p><div class="actions">
   ${btn('edit-note','编辑笔记',id,'primary','pencil')+btn('pin',pinned(item)?'取消置顶':'置顶',id,'','pin')}
   ${item.link?btn('task','查看提取任务',item.link,'','jobs'):btn('from','提取任务',id,'','plus')}</div>`);
}
function slotDetail(id){
 const s=d.slots.find(x=>x.id===id);
 if(!s)return notify('日程已变更');
 if(s.taskId)return detailTask(s.taskId,s.id);
 const book=d.books.find(b=>s.sourceId?b.id===s.sourceId:!d.live&&b.title===s.title);
 open('日程详情',()=>breadcrumb(first(s.projectId))+`<h3>${h(s.title)}</h3><p>${date(s.date)}　${s.start} 至 ${s.end}</p>
   ${s.google?'<small>Google 日历'+(d.live?'':'模拟')+'占用，只读</small>':book?ref('material',book,readingPosition(book)):''}`);
}

function timingConflict(t){
 for(const slot of d.slots){
   if(slot.taskId!==t.id)continue;
   const issue=moves.issue(slot.date,slot.start,slotMinutes(slot),slot.id);
   if(issue)return issue;
 }
 return '';
}
function reserve(t,slotId,when,time,minutes){
 const at=slotId?d.slots.findIndex(s=>s.id===slotId&&s.taskId===t.id):-1;
 if(!d.live||t.slotId===slotId||(!t.time&&t.date===when))t.time=time;
 if(!time){if(at>=0)d.slots.splice(at,1);return;}
 const s=at<0?{id:'local-'+(d.live?crypto.randomUUID():t.id),taskId:t.id,google:false}:d.slots[at];
 Object.assign(s,{title:t.title,projectId:t.projectId,done:t.done,date:when,start:time,end:clock(num(time)+minutes),minutes});
 if(at<0)d.slots.push(s);
 return s;
}
const minutesField=(name,value,required=false)=>input(name,value,`type="number" ${required?'required':'placeholder="未估时"'} min="1" max="${Math.max(name==='minutes'?1440:720,value)}"`);
function taskForm(id,pid,source,scheduled=false,slotId=''){
 const item=task(id),src=material(source);
 const title=src?'跟进任务预览':item?'编辑任务':scheduled?'添加日程':'添加任务';
 const slot=appointment(item,slotId);
 const shown=slot?.date||(item?displayDay(item):day);
 // A deadline or appointment can place a task on this day without a commitment.
 const itemDate=item?.planDate??(item?.dayPlans&&!item.dayPlans.includes(shown)?
   item.dayPlans.length===1?item.dayPlans[0]:'':shown);
 const initialNote=item?.note??(d.notes.includes(src)?src.body:'');
 const priorities=[['1','低'],['2','普通'],['3','高']];
 if(d.live&&item?.priority===0)priorities.unshift(['0','未定']);
 const total=item?estimate(item)||'':30;
 const minutes=slot?slotMinutes(slot):total||30;
 const required=scheduled||!!slot;
 const dateLabel=scheduled?'计划及日程日期':'计划日期';
 open(title,()=>`<form data-form="task" data-id="${id||''}" data-source="${source||''}" data-slot="${h(slot?.id)}">
  ${src?`<blockquote>${h(src.body)}</blockquote>`:''}
  ${label('任务名称',input('title',item?.title||src?.title||'','required autofocus maxlength="200"'))}
  <div class="pair">${label('所属项目',projectSelect(item?.projectId??src?.projectId??pid??scope))}${label('总预估（分钟）',minutesField('estimate',total))}</div>
  <div class="pair">${label(dateLabel,dayField('date',itemDate,!d.live||!item))}${label('截止日期',dayField('due',item?.due||'',false))}</div>
  <div class="pair${slot?' daily-booked':''}">
    ${slot?label('本段日期',dayField('slotDate',slot.date)):''}
    ${label(required?'开始时间':'开始时间（选填）',input('time',slot?.start||(!d.live&&item?.time||''),'type="time" '+(required?'required':'')))}
    ${label('本段时长（分钟）',minutesField('minutes',minutes,required))}
  </div>
  <small data-time-note role="status" hidden></small>
  <div class="pair">${label('任务状态',stageSelect(item?.state||'待办'))}${label('优先级',choices('priority',priorities,String(item?.priority??2)))}</div>
  ${label('说明',`<textarea name="note" rows="3" maxlength="2500">\n${h(initialNote)}</textarea>`)}
  ${finishForm(src?'确认创建':item?'保存':scheduled?'添加日程':'添加任务')}</form>`,'',
  d.feedback.includes(src)?{feedbackId:source}:{});
}
// An editor can span midnight while its original workspace projection stays
// open. Compare against one timestamp from the workspace's own time zone.
const gapClock=()=>nativeHome?.now()??(d.live?
  (d.live.currentDay?.()||d.today)+'T'+clock(d.live.now()):d.today+'T00:00');
const elapsedGap='建议开始时间已过，请重新找空档或手动补记。';
function pastStart(form){
 const {time,date,slotDate}=form.elements;
 const when=(slotDate||date)?.value;
 return !!when&&!!time?.value&&when+'T'+time.value<gapClock();
}
function backfillHint(form){
 const hint=form.querySelector('[data-time-note]');
 if(!hint)return;
 const {time,date,slotDate}=form.elements,when=slotDate||date;
 const original=form.dataset.slot&&time.value===time.defaultValue&&when.value===when.defaultValue;
 const backfill=!original&&form.dataset.timeSource!=='suggestion'&&pastStart(form);
 hint.hidden=!backfill;hint.textContent=backfill?'开始时间已过，保存时将按手动补记处理。':'';
}
function freeTimes(date,ignoreId,now=gapClock()){
 if(!date)return [];
 const range=scheduleRange(scheduleWindow(d),date,now.slice(0,10),num(now.slice(11,16)));
 return scheduleGaps({...range,day:date,slots:periods(date,true),ignoreId});
}
function findGap(minutes,date,slotId,now=gapClock()){
 const gap=freeTimes(date,slotId,now).find(g=>g.end-g.start>=minutes);
 return gap&&minutes?clock(gap.start):'';
}
function nextBlock(t,date){
 const now=gapClock(),slots=taskIntervals(t,date).slots;
 const coverage=reserveCoverage(slots,{estimate:estimate(t),today:now.slice(0,10),minute:num(now.slice(11,16))});
 const gap=freeTimes(date,'',now)[0],want=coverage.remaining||30;
 return {slots,gap,coverage,minutes:gap?Math.min(want,gap.end-gap.start):Math.min(1440,want)};
}
function suggestGap(form){
 const {date,minutes,time}=form.elements;
 if(!date.reportValidity()||!minutes.reportValidity())return;
 const now=gapClock(),gap=findGap(Number(minutes.value),date.value,form.dataset.slot,now);
 const hours=scheduleWindow(d);
 form.querySelector('.error').textContent=gap?'':date.value<now.slice(0,10)?elapsedGap:'当天 '+clock(hours.start)+' 至 '+clock(hours.end)+' 没有足够的剩余空档。';
 if(gap){time.value=gap;form.dataset.timeSource='suggestion'}
 backfillHint(form);
}
function placement(id,slotId='',addDate=''){
 const item=task(id);
 if(!active(item))return notify('任务已变化，请重新选择。');
 // Adding a block never borrows an existing ID, even for a split task.
 const slot=addDate?null:appointment(item,slotId),when=addDate||slot?.date||displayDay(item)||day;
 const preview=addDate?nextBlock(item,when):null;
 const minutes=slot?slotMinutes(slot):preview?.minutes||estimate(item)||30;
 const durationLabel=slot?'本时段':estimate(item)?'本次安排':'任务未估时，本次安排';
 const title=slot?'调整日程':preview?.slots.length?'再排一段':'加入日程';
 open(title,()=>`<form data-form="slot" data-id="${id}" data-slot="${h(slot?.id)}" data-minutes="${minutes}" data-time-source="${slot?'stored':'suggestion'}">
   <h3>${h(item.title)}</h3><p>${durationLabel} <span data-slot-length>${minutes}</span> 分钟${estimate(item)?'，总预估 '+estimateLabel(item,' 分钟'):slot?'，任务未估时':''}。日计划与截止日期不变。</p>
   ${addDate?'<small>仅新增这一段，保留原有安排。</small>':''}
   <div class="pair daily-booked">${label('安排日期',dayField('date',when))}${label('开始时间',input('time',slot?.start||findGap(minutes,when),'type="time" required autofocus'))}${label('本段时长（分钟）',minutesField('minutes',minutes,true))}</div>
   ${btn('gap','找空档',id,'sublink','clock')}${slot?btn('unslot','移出日程',id,'sublink'):''}
   <small data-time-note role="status" hidden></small>
   ${finishForm('确定安排')}</form>`);
}
function noteForm(id,pid,bookId,taskId=''){
 const item=material(id);
 const owner=task(taskId);
 open(item?'编辑笔记':'添加笔记',()=>`<form data-form="note" data-id="${id||''}" data-book-id="${h(bookId)}" data-task-id="${h(taskId)}">
   ${owner?`<p class="nd-note-parent">关联任务 · ${h(owner.title)}</p>`:''}
   ${label('笔记名称',input('title',item?.title||'','required autofocus maxlength="120"'))}
   ${label('所属项目',projectSelect(item?.projectId??pid??''))}
   ${label('正文',`<textarea name="body" rows="7" required maxlength="8000">\n${h(item?.body||'')}</textarea>`)}
   ${finishForm(item?'保存':'添加笔记')}</form>`);
}
function review(assistant){
 open(assistant?'工作台助手':'当天复盘',()=>{
   const set=groupCounts(),f=d.feedback.find(x=>!x.link&&!x.resolved),t=d.tasks.find(t=>t.projectId===f?.projectId&&active(t));
   const summary=`<div class="statline">${date(day)}　完成 ${set.done.length} / ${current().length} ${line(set.done.length,current().length,'var(--blue)')}</div>`;
   const help=assistant?`<small>本地规则预览，未连接模型</small>${sub('反馈与任务')}
     ${f?`<p>${h(f.body)}</p>${ref('material',f,f.from)}${t?ref('task',t,t.state):''}${btn('from','预览跟进任务',f.id,'primary','sparkles')}`:'暂无待跟进反馈。'}`:'';
   return summary+help+sub('当天完成')+(taskRecords(set.done)||empty('暂无完成记录'))+sub('需要跟进')+(taskRecords(set.late)||empty('暂无逾期任务'));
 });
}
function listPage(id){
 if(dialog.open)close();
 if(id==='daily'){day=d.today;tab='open';scope='';render();window.scrollTo(0,0);return;}
 if(id==='review')return review(false);
 const pages={
   tasks:['任务',()=>btn('add','添加任务','','primary','plus')+
     [['待办',d.tasks.filter(active)],['已完成',d.tasks.filter(t=>t.done)],['已取消',d.tasks.filter(t=>t.state==='已取消')]].filter(([,list])=>list.length).map(([title,list])=>sub(title+'　'+list.length)+taskRecords(list.sort((a,b)=>(a.date||'').localeCompare(b.date||'')))).join('')],
   projects:['项目',()=>projectRows(d.projects)+sub('目标与规划')+refs(d.goals,'goal')+refs(d.plans.filter(p=>!p.goalId),'plan',()=> '独立规划')],
   notes:['笔记',()=>btn('new-note','添加笔记','','primary','plus')+refs(notes(),'material',x=>pinned(x)?'置顶':shortDate(x.date))],
   books:['书架',()=>refs(d.books,'material',x=>readingPosition(x))],
   feedback:['反馈收件箱',()=>refs(d.feedback,'material',x=>x.resolved?'已处理':x.status)],
   calendar:['日历',()=>`<div class="statline">${date(day)}　星期${weekday(day)} ${btn('schedule','添加日程','','primary','plus')}</div>
     <div class="daily-agenda" data-mt-agenda>${refs(periods(),'event',s=>(s.google?d.live?'Google　':'Google 模拟　':'')+s.start+' 至 '+s.end)||empty('拖到这里安排时间。')}</div>
     ${sub('未安排时段')}<div class="daily-wait">${taskRecords(moves.order('tasks',current().filter(t=>active(t)&&!periods().some(s=>s.taskId===t.id))))||empty('没有待排任务。')}</div>`]
 };
 const [title,body]=pages[id];
 open(title,()=>fullPage(d,id)+body());
}
function searchResults(){
 const text=query.trim().toLowerCase();
 return [[d.tasks,'任务','task'],[d.projects,'项目','project'],[d.notes,'笔记','material'],[d.feedback,'反馈','material'],[d.books,'阅读','material']].map(([items,label,type])=>{
   const hits=items.filter(o=>(o.title+' '+(o.body||o.note||'')).toLowerCase().includes(text));
   return hits.length?sub(label+'　'+hits.length)+refs(hits,type,o=>first(o.projectId)?.title||''):'';
 }).join('')||empty('没有匹配的记录。');
}
function search(){
 query='';
 open('搜索所有记录',()=>`<input aria-label="搜索" type="search" autofocus name="query" value="${h(query)}" placeholder="任务、项目、笔记、反馈或书籍"><div id="results">${searchResults()}</div>`);
}
async function undoCreatedFollowup(id){
 const receipt=createdFollowups.get(id);
 if(!receipt)return;
 createdFollowups.delete(id);
 const ok=receipt.undo()&&await d.live.flush();
 if(!dialog.open)return;
 repaintPanel();
 const text=document.createElement('p');
 text.setAttribute('role','status');
 text.textContent=ok?'已撤销创建，反馈恢复为'+receipt.status+'。':'跟进记录已有变化，未撤销。';
 dialog.querySelector('.panel-inner').append(text);
}
async function removeAppointment(form,item){
 if(!validEditor(form))return;
 const id=form.dataset.slot;
 if(!item||!id||!appointment(item,id))return formIssue(form,'时段已发生变化，请重新打开。');
 reserve(item,id,'','');
 if(!await saveEditor(form))return;
 if(trail.at(-2)?.taskDetail)trail.at(-2).slotId='';
 back();render();
}
async function undoLast(button){
 if(!undo||button.disabled)return;
 const action=undo;
 button.disabled=true;
 if(await d.live?.flush?.()===false||undo!==action)return;
 undo=null;
 const result=revision?await revision.undoMove(action):action();
 if(result===false)return notify('记录已变化，未撤销');
 if(await d.live?.flush?.()!==false&&button.isConnected)notify('已撤销');
}

function action(button){
 const {act,id,value}=button.dataset;
 const item=task(id);
 if(button.closest('.drawer')&&(act==='density'||act==='tab'))close();
 switch(act){
  case 'close':return dialogDraft.leave(close);
  case 'back':return dialogDraft.leave(back);
  case 'drawer':return open('精排菜单',()=>root.querySelector('.rail').innerHTML,'drawer');
  case 'theme':if(dialog.open)close();return openPreviewTheme(button);
  case 'goto':return listPage(id);
  case 'day':day=id;tab='open';scope='';focus='';render();break;
  case 'tab':tab=id;focus='';render();root.querySelector('.taskrows').scrollTop=0;break;
  case 'density':slim=!slim;rememberRows(!slim);render();break;
  case 'google':showGoogle=!showGoogle;render();notify((showGoogle?'已显示':'已隐藏')+(d.live?'':'模拟 ')+'Google 日程');break;
  case 'show':if(expanded.has(id))expanded.delete(id);else expanded.add(id);render();break;
  case 'scope':scope=scope===id?'':id;render();break;
  case 'status':return statusMenu(id,button.closest('[data-view-slot]')?.dataset.viewSlot);
  case 'pick-state':return statusMenu(id,trail.at(-1)?.slotId,true);
  case 'change-state':
   if(!item)return notify('任务已变更');
   if(button.closest('.state-menu')&&stateValue(item.state)===value)return back();
   changeStatus(item,value,true);break;
  case 'toggle':return toggle(id);
  case 'task':return detailTask(id,button.closest('[data-view-slot]')?.dataset.viewSlot||
   (button.closest('.compact-panel')?trail.at(-1)?.slotId:''));
  case 'event':return slotDetail(id);
  case 'project':return detailProject(id);
  case 'goal':return open(d.goals.find(g=>g.id===id).title,()=>refs(d.plans.filter(p=>p.goalId===id),'plan',()=> '规划'));
  case 'plan':return open(d.plans.find(p=>p.id===id).title,()=>projectRows(d.projects.filter(p=>p.planId===id)));
  case 'material':return detailMaterial(id);
  case 'add':return taskForm('',id||scope);
  case 'schedule':return taskForm('',scope,'',true);
  case 'edit':return taskForm(id,'','',false,trail.at(-1)?.slotId??(item&&shownAppointment(item)?.id));
  case 'from':return taskForm('','',id);
  case 'undo-followup':return undoCreatedFollowup(id);
  case 'new-note':return noteForm('',id,trail.at(-1)?.bookId);
  case 'edit-note':return noteForm(id);
  case 'slot':return placement(id,trail.at(-1)?.slotId);
  case 'add-block':return placement(id,'',d.slots.find(s=>s.id===trail.at(-1)?.slotId)?.date||day);
  case 'choose-current':return revision?.useTask(id);
  case 'task-note':if(item)return noteForm('',item.projectId,'',item.id);break;
  case 'unslot':return dialogDraft.leave(()=>removeAppointment(button.closest('form'),item));
  case 'gap':{
   suggestGap(button.closest('form'));
   break;
  }
  case 'promote':first(item.projectId).nextId=id;refresh();break;
  case 'timer':return startFocus(id);
  case 'replace':return startFocus(id,true);
  case 'pause':
   if(!timer||!timer.from&&revision?.allowState?.(task(timer.id),'进行中',true)===false)return;
   if(timer.from){timer.accumulated=elapsed();timer.from=0;}else timer.from=Date.now();
   d.live?.timer(timer.from?'start':'stop',timer.id);
   render();break;
  case 'end':
   if(timer.from)d.live?.timer('stop',timer.id);
   notify('本次专注 '+duration(Math.floor(elapsed()/1000)));timer=null;focus='';render();break;
  case 'read':{
   const o=material(id);
   const unit=readingUnit(o);
   open(unit==='页'?'更新阅读页码':'更新阅读进度',()=>`<form data-form="reading" data-id="${id}"><h3>${h(o.title)}</h3>
    ${label('读到第几'+unit+(o.pages?'（共 '+o.pages+' '+unit+'）':''),input('page',o.page,`type="number" min="0" ${o.pages?'max="'+o.pages+'"':''} required autofocus`))}${finishForm('保存')}</form>`);
   break;
  }
  case 'resolve':{
   if(d.live){close();return d.live.openFeedback(id)}
   const f=material(id);f.resolved=!f.resolved;refresh();break;
  }
  case 'pin':{
   const note=material(id);
   if(d.live){
     try{if(pinned(note))localStorage.removeItem(pinKey(id));else localStorage.setItem(pinKey(id),'1')}
     catch{return notify('浏览器未允许保存置顶偏好')}
   }else{note.pinned=!note.pinned;d.notes.sort(byPin)}
   refresh();break;
  }
  case 'find':return search();
  case 'ask':return d.live?d.live.openAssistant():review(true);
  case 'undo':return undoLast(button);
 }
}
document.addEventListener('click',ev=>{
 const button=ev.target.closest('button[data-act]');
 if(button&&!button.disabled)action(button);
});
document.addEventListener('keydown',ev=>{
 if(ev.isComposing)return;
 if(!dialog.open&&(ev.ctrlKey||ev.metaKey)&&ev.key.toLowerCase()==='k'){ev.preventDefault();search();}
 if(ev.target.name==='query'&&ev.key==='Enter'){ev.preventDefault();dialog.querySelector('#results button')?.click();}
 if(ev.target.name==='chooseTask'&&ev.key==='Enter'){ev.preventDefault();dialog.querySelector('.nd-choices button')?.click()}
});
root.addEventListener('change',ev=>{if(ev.target.name==='order'){order=ev.target.value;render();root.querySelector('.taskrows').scrollTop=0;root.querySelector('[name=order]').focus({preventScroll:true});}});
dialog.addEventListener('keydown',ev=>{
 if(ev.defaultPrevented||ev.isComposing||ev.altKey||ev.ctrlKey||ev.metaKey)return;
 // This is another level in the same native dialog. Consume Escape for
 // the picker before the browser can dismiss the whole detail stack.
 if(ev.key==='Escape'&&ev.keyCode!==229&&trail.at(-1)?.statePicker){
   ev.preventDefault();ev.stopImmediatePropagation();
   if(!ev.repeat)back();
   return;
 }
 if(ev.target.matches('.status-select')&&['ArrowDown','ArrowUp'].includes(ev.key)){
   ev.preventDefault();action(ev.target);return;
 }
 const menu=ev.target.closest('.state-menu');
 if(!menu||!['ArrowDown','ArrowUp','Home','End'].includes(ev.key))return;
 const rows=[...menu.querySelectorAll('button')],i=rows.indexOf(ev.target);
 const next=ev.key==='Home'?0:ev.key==='End'?rows.length-1:(i+(ev.key==='ArrowDown'?1:-1)+rows.length)%rows.length;
 ev.preventDefault();focusStage(rows[next]);
});
dialog.addEventListener('input',ev=>{
 if(ev.target.name==='chooseTask'){
  revision?.filterChoices(ev.target.value);
 }else if(ev.target.name==='query'){
  query=ev.target.value;dialog.querySelector('#results').innerHTML=searchResults();
 }else if(ev.target.form){
   const {form,name}=ev.target;
   form.querySelector('.error').textContent='';
   if(form.dataset.form==='task'&&name==='time')setDurationField(form);
   if(form.dataset.form==='slot'){
     if(name==='time')form.dataset.timeSource='manual';
     if(name==='minutes'){
       form.dataset.minutes=ev.target.value;
       form.querySelector('[data-slot-length]').textContent=ev.target.value||'待填';
     }
   }
   if(['time','date','slotDate'].includes(name))backfillHint(form);
 }
});
dialog.addEventListener('change',ev=>{
 const {form,name}=ev.target;
 if(form?.dataset.form==='slot'&&!form.dataset.slot&&form.dataset.timeSource==='suggestion'&&['date','minutes'].includes(name)){
   // Blurring a duration field can coincide with pressing Submit. Do not
   // substitute a different start for an expired suggestion during blur.
   if(name==='minutes'&&pastStart(form))formIssue(form,elapsedGap);
   else suggestGap(form);
 }
});
dialog.addEventListener('submit',async ev=>{
 ev.preventDefault();
 const form=ev.target,{form:kind,id,source}=form.dataset,values=Object.fromEntries(new FormData(form));
 const issue=message=>formIssue(form,message);
 if(!validEditor(form))return;
 if('title' in values&&!values.title.trim())return issue('请填写名称。');
 if(kind==='reading'){
  const book=material(id);
  if(!book)return issue('阅读记录已变更，请重新打开。');
  book.page=Number(values.page);
  if(await saveEditor(form)){render();back()}return;
 }
 if(kind==='note'){
  if(!values.body.trim())return issue('请填写笔记内容。');
  if(id&&!material(id))return issue('笔记已变更，请重新打开。');
  let n=material(id)||{id:d.live?crypto.randomUUID():'n-local-'+(++privateSeq),date:d.today};
  Object.assign(n,{title:values.title.trim(),body:values.body,projectId:values.projectId});
  if(!d.live)n.date=d.today;
  if(!id&&d.live&&form.dataset.bookId)n.bookId=form.dataset.bookId;
  if(!id&&form.dataset.taskId){
    if(!task(form.dataset.taskId))return issue('关联任务已变化，请先查看最新记录。');
    n.taskId=form.dataset.taskId;n.taskIds=[n.taskId];
  }
  if(!id){
    try{
      if(d.live?.stageNewNote)n=d.live.stageNewNote(form,n);
      else d.notes.unshift(n);
    }catch(error){return issue(error.message)}
  }
  if(await saveEditor(form,id?null:n)){render();back()}return;
 }
 const existing=task(id),slotId=form.dataset.slot,len=Number(values.minutes||0);
 const when=values.slotDate||values.date;
 const original=slotId&&appointment(existing,slotId);
 if((id&&!existing)||(slotId&&!original)||(source&&!material(source)))return issue('任务、资料或时段已变更，请重新打开。');
 // Existing overlaps have already been confirmed. Editing only the title or
 // notes must not cause a second conflict check on an unchanged appointment.
 const sameTime=original&&original.date===when&&original.start===values.time&&slotMinutes(original)===len;
 if(values.time&&!sameTime){
  if(!when)return issue('请先选择安排日期。');
  if(!len)return issue('请填写日程时长。');
  if(form.dataset.timeSource==='suggestion'&&pastStart(form))return issue(elapsedGap);
  const msg=moves.issue(when,values.time,len,slotId);
  if(msg)return issue(msg);
 }
 if(kind==='slot'){
  if(!d.live)existing.date=values.date;
  const booked=reserve(existing,slotId,values.date,values.time,len);d.sync();
  if(!await saveEditor(form))return;
  if(trail.at(-2)?.taskDetail)trail.at(-2).slotId=booked.id;
  day=values.date;focus=existing.id;render();back();return;
 }
 if(existing&&revision?.allowState?.(existing,values.state)===false)return;
 const t=existing||d.addTask(values.title,values.projectId,values.date);
 Object.assign(t,{title:values.title.trim(),due:values.due,
  priority:Number(values.priority),projectId:values.projectId,note:values.note});
 if(d.live){
   const planFrom=form.elements.namedItem('date').defaultValue;
   if(existing&&values.date!==planFrom)Object.assign(t,{planFrom,planDate:values.date});
   t.estimate=Number(values.estimate||0);
 }else t.date=values.date;
 if(!d.live||!existing||!slotId||t.slotId===slotId)t.minutes=values.time?len:Number(values.estimate||0)||30;
 updateStatus(t,values.state);
 const booked=values.time?reserve(t,slotId,when,values.time,len):null;
 let receipt;
 if(source){
   const src=material(source);
   if(d.live?.flush&&d.feedback.includes(src)&&t.state==='待办'){
     const undo=moves.undoFollowup({...src},t.id,booked?.id);
     if(undo)receipt={undo,taskId:t.id,status:src.status};
   }
   src.link=t.id;
   if(d.feedback.includes(src)){src.taskId=t.id;src.status=t.done?'待验证':'跟进中'}
 }
 d.sync();
 if(!await saveEditor(form))return;
 if(receipt)createdFollowups.set(source,receipt);
 if(booked&&trail.at(-2)?.taskDetail)trail.at(-2).slotId=booked.id;
 day=when||day;focus=t.id;scope='';tab=t.done?'done':'open';
 render();back();
 if(!dialog.open){
   root.querySelector('[data-record="'+focus+'"]')?.scrollIntoView({block:'nearest'});
   notify(existing?'任务已更新':'已添加任务');
 }
});

const moves=dailyDrag({root,dialog,d,day:()=>day,periods,render,refresh,notify,h,open,back,manual:()=>{order='default';revision?.manual?.()}});
const nativeHome=d.live?.nativeEdition;
if(nativeHome)document.documentElement.classList.add('native-'+('daily'));
const revision=nativeHome?(()=>{
// Added to the compact template's own closure. Its controls, commands,
// drag engine, calendar and timer continue to operate on the host model.
const workState={
  day:'', selected:'', pinned:false, panel:'', inspect:0, edit:'', outside:'',
  only:false,returnToList:null,
  lastTimer:'', lastFocus:'', newOrder:null, customSort:false,
  undoOrder:null, remembered:null, part:null, entry:null, composing:false, deferred:false
};
const pendingOrder=new Map(), saving=new Set();
const ndQuery=s=>root.querySelector(s);
const workRows=()=>[...root.querySelectorAll('#work .taskrows > .task[data-record]')];
const execution=()=>nativeHome.data?.execution;
const savedFor=id=>execution()?.byTask?.[id]||{};
const batchFor=id=>{const b=savedFor(id).batch;return b?.items?.length?b:null};
const batchPosition=b=>Math.max(1,Math.min(b.items.length,Number(b.cursor)||1));
const numberLabel=(index,unit)=>'第 '+index+' '+(unit||'项');
const pieceTitle=(b,index)=>b.items[index-1]?.label||numberLabel(index,b.unit);
const pieceKey=(b,n)=>'item:'+(b.items[n-1].id||n);
const key=(id,field)=>'execution:'+id+':'+field;
// A refresh may replace the displayed model. The first edited value belongs
// to the draft, not to the latest projection. Older plain-text drafts have
// no known base, so they also require a comparison before replacing a value.
const draft=(id,field,fallback)=>{
  const value=nativeHome.draft(key(id,field));
  return value?.text??value??fallback;
};
function rememberText(path,field,current){
  const value=nativeHome.draft(path);
  const base=value==null?field.defaultValue:typeof value==='string'?null:value.base;
  nativeHome.draft(path,field.value===current?null:{base,text:field.value});
}
function approveText(path,title,current,text){
  const change=nativeHome.draft(path);
  if(text===current||change?.base===current)return true;
  const ok=window.confirm(title+'已在别处修改。\n\n已保存\n'+(current||'（空）')+
    '\n\n本窗口草稿\n'+(text||'（空）')+'\n\n用草稿覆盖已保存的内容吗？取消会保留两边的内容。');
  if(!ok)notify('未覆盖，已保留草稿。');
  return ok;
}
function finishText(path,text){
  const change=nativeHome.draft(path);
  const current=change?.text??change;
  if(current==null||current===text){nativeHome.draft(path,null);return true}
  // Input can continue while the preceding version is being saved.
  nativeHome.draft(path,{base:text,text:current});return false;
}
const ndButton=(action,text,kind='',id='',attrs='')=>
  `<button type="button" data-nd="${action}" data-nd-id="${h(id)}" class="${kind}" ${attrs}>${text}</button>`;
const titleAttr=text=>`title="${h(text)}" aria-label="${h(text)}"`;
const entryAttr=(name,expanded)=>`data-nd-entry="${name}" aria-expanded="${!!expanded}"`;
const cut=text=>`<span class="nd-cut">${h(text)}</span>`;
const ndIcon=(op,key,title,id='',className='',extra='')=>
  ndButton(op,art(key,15),'nd-i '+className,id,titleAttr(title)+' '+extra);
const padIndex=n=>String(n).padStart(2,'0');
const idsOf=rows=>rows.map(el=>el.dataset.record);
const activeRows=()=>workRows().filter(r=>active(task(r.dataset.record)));
const sameOrder=(a,b)=>a.length===b.length&&a.every((x,i)=>b[i]===x);
const readOrder=value=>pendingOrder.get(value)??execution()?.orderByDay?.[value]??[];

function queueTools(){
  return `<div class="nd-queue-tools">
    <span class="nd-work-day">${date(day)}　星期${weekday(day)}</span>
    ${ndButton('choose',art('repeat',14)+'<span>换任务</span>','nd-choose','',titleAttr('换任务')+' aria-haspopup="dialog"')}
    <button class="nd-only-toggle" type="button" data-nd="only"></button>
  </div>`;
}
function updateTools(t){
  const S=workState,control=ndQuery('.nd-only-toggle');
  if(!t){S.only=false;S.returnToList=null}
  root.classList.toggle('nd-only',S.only);
  if(!control)return;
  const label=S.only?'返回清单':'只看当前';
  control.hidden=!t;
  if(control.title===label)return;
  control.title=label;
  control.setAttribute('aria-label',label);
  control.setAttribute('aria-pressed',String(S.only));
  control.innerHTML=art(S.only?'split':'expand',14)+`<span>${label}</span>`;
}
function toggleOnly(fromKeys=false){
  const S=workState,button=ndQuery('.nd-only-toggle');
  if(!button||button.hidden)return;
  const restore=S.returnToList;
  const top=button.getBoundingClientRect().top;
  root.style.removeProperty('--nd-before-tools');
  root.style.removeProperty('--nd-scroll-room');
  S.only=!S.only;S.returnToList=S.only?rememberPosition(button):null;
  paint();
  if(!S.only)bringIntoView(S.selected);
  if(!S.only&&fromKeys&&restore?.(button))return;
  // A second tap must still land on this button. In particular don't
  // scroll up to the new card, or back to an earlier scroll position.
  button.focus({preventScroll:true});
  const dy=button.getBoundingClientRect().top-top;
  if(Math.abs(dy)>.5){
    const y=window.scrollY+dy;
    // The user can move the whole task section below another section.
    // Closing that section can otherwise require a negative page scroll.
    if(y<0)root.style.setProperty('--nd-before-tools',-y+'px');
    if(y+innerHeight>document.documentElement.scrollHeight)
      root.style.setProperty('--nd-scroll-room',Math.ceil(y)+'px');
    window.scrollTo({top:Math.max(0,y),behavior:'instant'});
  }
}
function choicesFor(value=''){
  const query=value.trim().toLocaleLowerCase();
  const rows=d.tasks.filter(t=>active(t)&&[t.title,first(t.projectId)?.title].some(v=>v?.toLocaleLowerCase().includes(query)));
  const current=workState.selected;
  const group=(label,set)=>!set.length?'':sub(label+'　'+set.length)+set.map(t=>{
    const picked=current===t.id;
    const time=taskIntervals(t,day).slot?.start;
    return `<button type="button" class="record" data-act="choose-current" data-id="${h(t.id)}" aria-pressed="${picked}">
      ${mark(first(t.projectId))}<span>${h(t.title)}<small>${h(first(t.projectId)?.title||'独立任务')}</small></span>
      <small>${picked?'当前任务':h(time||stageLabel(t))}</small></button>`;
  }).join('');
  return group(dailyLabel(day),rows.filter(t=>onDay(t,day)))+
    group('其他任务',rows.filter(t=>!onDay(t,day)))||empty('没有匹配的待办任务');
}
function chooseTask(){
  open('换任务',()=>`<input name="chooseTask" type="search" autofocus placeholder="搜索任务或项目" aria-label="搜索任务或项目">
    <p class="nd-choose-hint">切换当前任务，保留原日计划和计时。</p>
    <div class="nd-choices">${choicesFor()}</div>`,'nd-chooser',{avoidTrigger:true});
}
function filterChoices(value){
  const list=dialog.querySelector('.nd-choices');
  if(list){list.innerHTML=choicesFor(value);list.scrollTop=0}
}
async function useTask(id){
  if(!active(task(id)))return notify('任务已变更，请重新选择。');
  close();
  if(workState.selected!==id)await pick(id);
  const button=ndQuery('.nd-current .nd-task');
  button?.focus({preventScroll:true});
  button?.scrollIntoView({block:'nearest'});
}
async function retryExecution(el){
  el.disabled=true;
  try{await nativeHome.retry()}finally{if(el.isConnected)el.disabled=false}
}
function connectionNote(){
  if(!nativeHome.error)return '';
  return `<div class="nd-retry" role="alert"><span>${h(nativeHome.error)}</span>
    ${ndButton('reload-work','重新读取','nd-sub')}</div>`;
}
function selectWork(id,pin=false,outside=''){
  if(id!==workState.selected){
    workState.panel='';workState.inspect=0;workState.edit='';workState.part=null;workState.entry=null;
  }
  workState.selected=id;workState.pinned=pin;workState.outside=outside;
}
function resolveSelection(){
  const S=workState,rows=workRows(),ids=idsOf(rows);
  const runningId=timer?.id||'',stored=execution()?.currentId;
  if(S.day!==day){
    selectWork('');S.day=day;
  }
  if(S.lastTimer!==runningId&&runningId&&task(runningId)){
    selectWork(runningId,true,'open');
  }else if(focus&&focus!==S.lastFocus&&task(focus)){
    selectWork(focus,true);
  }
  S.lastTimer=runningId;S.lastFocus=focus;
  // A task chosen for work leaves the queue when closed. A handoff that
  // explicitly opened a closed record may still inspect its checklist.
  if(S.outside==='open'&&!active(task(S.selected)))S.outside='';
  if(!S.outside&&!ids.includes(S.selected)&&ids.length)selectWork('');
  if(!S.pinned&&stored){
    const saved=task(stored);
    // An explicit choice can be outside today's list. Restore it on the
    // ordinary today view without adding a day plan or changing any filter.
    if(ids.includes(stored))selectWork(stored);
    else if(saved&&active(saved)&&day===d.today&&tab==='open'&&!scope){
      selectWork(stored,false,'open');
    }
  }
  if(!task(S.selected)||!ids.length&&!S.outside){
    const playing=ids.includes(runningId)?runningId:'';
    const doing=ids.find(id=>task(id)?.state==='进行中');
    const id=playing||doing||ids[0]||'';
    selectWork(id);
  }
  return {ids,t:task(S.selected),index:ids.indexOf(S.selected)};
}

// A native drag or Alt+arrow starts a manual order. Sorting and browsing only
// affect the view. Merge visible ranks into their old places in the full day.
function manual(){
  const select=ndQuery('#work select[name=order]');
  workState.newOrder={date:day,previous:[...readOrder(day)],sort:select?.value||'default'};
}
async function storeOrder(date,ids,expected){
  const pending=[...ids];
  pendingOrder.set(date,pending);
  let saved=false;
  try{
    saved=await nativeHome.save(snapshot=>{
      if(!sameOrder(snapshot.execution.orderByDay[date]||[],expected))
        throw Error('当天执行顺序已经改变，请查看最新顺序。');
      if(ids.length)snapshot.execution.orderByDay[date]=ids;
      else delete snapshot.execution.orderByDay[date];
    });
    return saved;
  }finally{
    if(pendingOrder.get(date)===pending){
      pendingOrder.delete(date);
      if(!saved&&day===date){
        if(!readOrder(day).length)order='priority';
        render();
      }
    }
  }
}
async function undoMove(action){
  const move=workState.undoOrder;
  if(move?.action!==action)return action();
  workState.undoOrder=null;
  if(!await move.saved||!sameOrder(readOrder(move.date),move.next))return false;
  const restoring=storeOrder(move.date,move.previous,move.next);
  if(day===move.date)order=move.sort;
  action();
  return restoring;
}
function applyOrder(){
  const ordered=readOrder(day);
  if(!ordered.length||order!=='default')return;
  const rows=activeRows(),parent=ndQuery('#work .taskrows');
  const ranks=new Map(ordered.map((id,i)=>[id,i]));
  const sorted=[...rows].sort((a,b)=>(ranks.get(a.dataset.record)??Infinity)-(ranks.get(b.dataset.record)??Infinity));
  if(sorted.every((row,i)=>row===rows[i]))return;
  // Only reorder active tasks. In the weekly list closed rows stay in place.
  const activeSet=new Set(rows);
  let index=0;
  for(const node of [...parent.children])parent.append(activeSet.has(node)?sorted[index++]:node);
}
function tune(){
  const S=workState;
  if(S.newOrder){
    const move=S.newOrder;S.newOrder=null;
    const visible=idsOf(activeRows()),inView=new Set(visible);
    const base=[...new Set([...move.previous,...groupCounts().open.map(t=>t.id),...visible])];
    let index=0;
    const next=base.map(id=>inView.has(id)?visible[index++]:id);
    if(!sameOrder(move.previous,next)&&nativeHome.ready){
      const saved=storeOrder(move.date,next,move.previous);
      // Native undo is installed after render() by the existing drag handler.
      queueMicrotask(()=>{S.undoOrder={...move,next,saved,action:undo}});
    }
  }
  if(!S.customSort&&nativeHome.ready&&readOrder(day).length&&order==='priority'){
    order='default';
    ndQuery('#work select[name=order]').value=order;
  }
  applyOrder();
}
function focusSnapshot(){
  const el=document.activeElement,box=ndQuery('.nd-execution');
  if(!box||!box.contains(el))return null;
  const field=el.matches('input,textarea')?el.name:'';
  return {id:box.dataset.ndCurrentId,field,entry:el.dataset.ndEntry,action:el.dataset.nd||'',target:el.dataset.ndId||'',
    start:field?el.selectionStart:null,end:field?el.selectionEnd:null,top:el.scrollTop};
}
function before(){
  workState.remembered=focusSnapshot();
}
function restoreCursor(box,old){
  if(!old||old.id!==box.dataset.ndCurrentId||dialog.open)return;
  const el=old.entry?box.querySelector('[data-nd-entry="'+old.entry+'"]'):old.field?box.querySelector('[name="'+old.field+'"]'):
    [...box.querySelectorAll('[data-nd]')].find(b=>b.dataset.nd===old.action&&b.dataset.ndId===old.target);
  if(!el||!el.getClientRects().length)return;
  el.focus({preventScroll:true});
  if(old.start!=null&&old.end!=null)el.setSelectionRange(old.start,old.end);
  el.scrollTop=old.top;
}
function layoutRows(selected){
  const rows=workRows();
  for(const [i,row] of rows.entries()){
    const id=row.dataset.record,on=id===selected;
    let marker=row.querySelector('.nd-number');
    if(!marker){
      marker=document.createElement('button');
      marker.type='button';marker.className='nd-number';marker.dataset.nd='pick';marker.dataset.ndId=id;
      row.prepend(marker);
    }
    marker.textContent=padIndex(i+1);
    marker.setAttribute('aria-pressed',String(on));
    marker.setAttribute('aria-label','设为当前任务 · '+(task(id)?.title||''));
    marker.title=on?'当前任务':'设为当前任务';
    row.classList.toggle('nd-marked',on);
    row.classList.toggle('nd-running',id===timer?.id&&!!timer.from);
  }
  const refs=new Set(d.slots.filter(s=>s.taskId===selected).map(s=>s.id));
  for(const el of root.querySelectorAll('#schedule .event')){
    el.classList.toggle('nd-match',el.dataset.act==='event'?refs.has(el.dataset.id):el.dataset.id===selected);
  }
}

function linkedSources(t){
  const linked=n=>n.taskId===t.id||n.taskIds?.includes(t.id);
  return [...d.notes.filter(linked),...d.feedback.filter(f=>!f.private&&(linked(f)||f.link===t.id||t.feedbackIds?.includes(f.id))),
    ...d.books.filter(b=>linked(b)||t.projectId&&(b.projectId===t.projectId||b.projectIds?.includes(t.projectId)))];
}
// Show the interval in progress, then the next one, then the last one
// that ended. Never change which appointment an edit button addresses.
let shownMinute;
function refreshTime(force=false){
  const minute=Math.floor(Date.now()/60000);
  const total=ndQuery('.nd-total');
  if(total){
    const id=total.dataset.taskId;
    if(force||shownMinute!==minute)total.dataset.recorded=d.live.recordedSeconds(id);
    const recorded=Number(total.dataset.recorded);
    const running=timer?.id===id&&timer.from?Math.max(0,Math.floor((Date.now()-timer.from)/1000)):0;
    const text='累计 '+duration(recorded+running);
    if(total.textContent!==text)total.textContent=text;
    if(total.hidden!==!recorded)total.hidden=!recorded;
  }
  if(!force&&shownMinute===minute)return;
  if(shownMinute!==minute)syncAgendaWatch();
  shownMinute=minute;
  for(const row of root.querySelectorAll('#work .task[data-view-slot]')){
    const item=task(row.dataset.record),s=item&&shownAppointment(item);
    if(!s)continue;
    row.dataset.viewSlot=s.id;
    const time=row.querySelector('.due');
    if(time.textContent!==s.start)time.textContent=s.start;
    time.title=s.date+' '+s.start+' – '+s.end+(item.due?'，截止 '+item.due:'');
  }
  const box=ndQuery('.nd-execution'),t=task(box?.dataset.ndCurrentId);
  if(!t)return;
  const {slot:s,slots,active,next}=taskIntervals(t);
  if(slots.length>1)box.querySelector('.nd-task').dataset.viewSlot=s.id;
  const at=box.querySelector('.nd-at'),end=box.querySelector('.nd-end');
  const stamp=s&&s.date!==day?shortDate(s.date)+' ':'';
  at.hidden=!s;end.hidden=!active;
  const label=!s?'':stamp+(active?s.start+' 开始':next?s.start+' – '+s.end:'时段已结束 '+s.start+' – '+s.end);
  const until=active?'至 '+active.end:'';
  if(at.textContent!==label)at.textContent=label;
  if(end.textContent!==until)end.textContent=until;
  at.title=end.title=s?s.date+' '+s.start+' 至 '+s.end:'';
  const gap=box.querySelector('.nd-gap');
  if(gap)gap.textContent=gapText(nextBlock(t,day).gap);
}
function summary(t){
  const saved=savedFor(t.id),text=saved.resume||'';
  const changing=draft(t.id,'resume',text);
  const dirty=changing!==text;
  const caption=dirty?'停点草稿':text?'上次停点':'';
  const stop=caption?ndButton('stop',art('bookmarked',14)+`<b>${caption}</b>`+cut(changing||'已清空，未保存'),
    'nd-stop-line',t.id,entryAttr('checkpoint',workState.panel==='stop')+' '+
    titleAttr('编辑'+caption+' · '+(saved.savedAt?saved.savedAt.replace('T',' ')+'　':'')+(changing||'已清空，未保存'))):'';
  const name=first(t.projectId)?.title||'独立任务';
  const planned=estimate(t)?'总预估 '+estimateLabel(t):'未估时';
  const due=!t.done&&t.due?(t.due===d.today?'今天':shortDate(t.due))+'截止':'';
  const facts=`<span class="nd-fact" title="${h([name,planned,due].filter(Boolean).join('　'))}">
    ${cut(name)}<span class="nd-at" hidden></span>
    <span class="nd-estimate">${h(planned)}</span>
    <span class="nd-total" title="累计专注时长，含正在计时的这一段" data-task-id="${h(t.id)}" hidden></span>
    ${due?`<span class="nd-by">${h(due)}</span>`:''}
  </span>`;
  return {facts,stop};
}
function resumeForm(t){
  const saved=savedFor(t.id),value=draft(t.id,'resume',saved.resume||'');
  return `<form class="nd-form nd-resume" data-nd-form="resume" data-press-layer="daily:resume:${h(t.id)}">
    <label>做到哪里，接下来做什么
      <textarea name="resume" aria-label="续做停点" maxlength="3000" rows="2" placeholder="下一步从这里继续">\n${h(value)}</textarea>
    </label>
    <div class="nd-buttons">
      <small>${saved.savedAt?'上次记录 '+h(saved.savedAt.replace('T',' ')):''}</small>
      ${ndButton('stop','收起','nd-sub',t.id)}
      <button type="submit" class="nd-main">保存停点</button>
    </div>
  </form>`;
}
function sourceLinks(t,sources){
  const note=sources.find(n=>d.notes.includes(n)&&n.body?.trim());
  const links=sources.filter(n=>n!==note).map(n=>{
    const type=d.notes.includes(n)?'note':d.books.includes(n)?'book':'feedback';
    return btn('material',n.title,n.id,'nd-source',type);
  }).join('');
  return `<div class="nd-resources">
    <div class="nd-section-head"><b>相关资料</b>${btn('task-note','记笔记',t.id,'nd-link','plus')}</div>
    ${note?`<article class="nd-reading">${btn('material',note.title,note.id,'nd-source','note')}<p tabindex="0">${h(note.body)}</p></article>`:''}
    ${links?`<div class="nd-sources">${links}</div>`:!note?empty('暂无关联资料'):''}
  </div>`;
}
const gapText=g=>g?'下一空档 '+clock(g.start)+' – '+clock(g.end):'当前安排范围内没有剩余空档';
function timePanel(t){
  const {slots,coverage:c,gap}=nextBlock(t,day);
  const estimateText=c.remaining?'还需安排 '+c.remaining+' 分钟':c.needsEstimate?'未估时':'已排足预估时长';
  return `<div class="nd-times">
    <div class="nd-section-head"><b>${dailyLabel(day)}的时段</b>
      ${active(t)?ndButton('schedule-new',art('plus',14)+(slots.length?'再排一段':'安排时间'),'nd-link',t.id):''}
    </div>
    <div class="nd-time-budget">已排 ${c.booked} 分钟 · ${estimateText}</div>
    <div class="nd-intervals">${slots.map(s=>btn('event',s.start+' – '+s.end,s.id,'nd-interval','clock')).join('')}</div>
    ${active(t)?`<span class="nd-gap">${gapText(gap)}</span>`:''}
  </div>`;
}
// The original setup draft was just {amount,unit}. Continue it in the
// numbered editor without changing any existing batch or its draft keys.
function formDataFor(t,b){
  const purpose=b?'append':'setup';
  const data=draft(t.id,purpose,{});
  const mode=b?(nativeHome.batch(t.id).named?'named':'numbered'):
    data.mode||(data.amount||data.unit?'numbered':'named');
  return {mode,amount:data.amount??'',unit:b?.unit??data.unit??'项',names:data.names??'',clean:!!data.clean};
}
function namePreview(values){
  const names=nativeHome.splitNames(values.names,values.clean);
  const rows=values.clean?names.map(name=>`<li>${h(name)}</li>`).join(''):'';
  return `<span>${values.clean?'清理预览 · ':''}${names.length} 项</span>${rows?`<ol>${rows}</ol>`:''}`;
}
function batchSetup(t,b=null){
  const data=formDataFor(t,b),named=data.mode==='named';
  const action=b?'append':'setup',caption=b?'追加分项':'创建分项';
  const tab=(id,text)=>ndButton('format',text,'',id,`aria-pressed="${data.mode===id}"`);
  const switcher=b?'':`<div class="nd-format" role="group" aria-label="创建方式">
    ${tab('named','按名称列出')+tab('numbered','按数量生成')}
  </div>`;
  const labels=`<div class="nd-lines">
    <label>分项名称，一行一项
      <textarea name="names" aria-label="分项名称" rows="3" placeholder="输入或粘贴分项名称" required>\n${h(data.names)}</textarea>
    </label>
    <label class="nd-clean"><input type="checkbox" name="clean" ${data.clean?'checked':''}>去除列表标记</label>
    <div class="nd-preview" aria-live="polite">${namePreview(data)}</div>
  </div>`;
  const numbers=`<div class="nd-quantity">
    <label>${b?'追加数量':'数量'}<input type="number" name="amount" min="1" max="2000" value="${h(data.amount)}" placeholder="输入数量" required></label>
    ${b?`<span>从${h(numberLabel(b.items.length+1,data.unit))}开始</span>`:
      `<label>单位<input name="unit" list="nd-units" value="${h(data.unit)}" maxlength="8" required></label>
       <datalist id="nd-units">${['项','份','页','组','题','章','段','张'].map(u=>`<option value="${u}"></option>`).join('')}</datalist>`}
  </div>`;
  return `<form class="nd-form nd-setup" data-nd-form="${action}" data-format="${data.mode}" data-press-layer="daily:${action}:${h(t.id)}">
    ${switcher}
    ${named?labels:numbers}
    <div class="nd-buttons">
      ${ndButton(b?'append':'batch','收起','nd-sub',t.id)}
      <button type="submit" class="nd-main">${caption}</button>
    </div>
  </form>`;
}
function batchLine(t,b){
  const info=nativeHome.batch(t.id),current=batchPosition(b);
  const first=b.items.findIndex(item=>item.state==='review')+1;
  const progress=b.items.length<=40?
    b.items.map((item,i)=>`<i class="is-${item.state==='review'?'review':item.state==='done'?'done':'pending'}${!info.complete&&current===i+1?' is-cursor':''}"></i>`).join(''):
    `<i class="is-done" style="flex-grow:${info.done}"></i><i class="is-review" style="flex-grow:${info.review}"></i><i style="flex-grow:${b.items.length-info.done-info.review}"></i>`;
  const title=info.nextId?'继续 · '+info.nextLabel:info.complete&&!t.done?'追加分项':'查看分项';
  const review=first?(info.review>1?info.review+' 项待复核':'复核 · '+pieceTitle(b,first)):'';
  const mobileCount=info.named&&info.review===1?'<span class="nd-short-review">1 项待复核</span>':'';
  const progressText=(info.named?'已完成 ':'已处理 ')+info.done+'/'+b.items.length;
  const mainAction=info.nextId?'show-cursor':info.complete&&!t.done?'append':'batch';
  const visible=workState.panel==='batch';
  const viewed=workState.part?.id||b.items[(workState.inspect||current)-1]?.id;
  const again=info.nextId?viewed===info.nextId:mainAction==='append'?workState.edit==='append':true;
  return `<div class="nd-bar">
    ${ndButton(mainAction,cut(title),'nd-progress-now',t.id,titleAttr(title)+` data-nd-piece="${h(info.nextId||'')}" `+entryAttr('continue',visible&&again))}
    ${ndButton('batch',`<span class="nd-bars" aria-hidden="true">${progress}</span><span>分项${progressText}</span>`,
      'nd-progress',t.id,titleAttr('分项'+info.summary)+' '+entryAttr('progress',visible))}
    ${first?ndButton('review-first',art('flag',13)+mobileCount+cut(review),'nd-exception',first,
      titleAttr('查看待复核 · '+info.reviewLabel)+` data-nd-piece="${h(b.items[first-1].id)}" `+entryAttr('review',visible&&viewed===b.items[first-1].id)):''}
  </div>`;
}
function pieceButtons(b,n,named,finished){
  const current=batchPosition(b),size=b.items.length;
  const start=named?1:Math.floor((n-1)/20)*20+1,stop=named?size:Math.min(size,start+19);
  const first=ndIcon('item','chevron','上一组',start-20,'nd-back',start===1?'disabled':'');
  const next=ndIcon('item','chevron','下一组',stop+1,'',stop===size?'disabled':'');
  const units=Array.from({length:stop-start+1},(_,i)=>{
    const id=i+start,piece=b.items[id-1];
    const status=piece.state==='done'?named?'已完成':'已处理':piece.state==='review'?'待复核':'未处理';
    const marker=piece.state==='done'?art('check',13):piece.state==='review'?art('flag',13):'';
    const continuing=!finished&&id===current;
    const title=pieceTitle(b,id);
    const body=named?`<span class="nd-ordinal">${padIndex(id)}</span>
      <span class="nd-item-name">${h(title)}</span>
      <span class="nd-unit-state">${marker}${continuing&&piece.state==='pending'?'继续位置':status}</span>`:String(id)+marker;
    return ndButton('item',body,'nd-unit'+(piece.state==='review'?' nd-hold':piece.state==='done'?' nd-done':''),id,
      `${titleAttr(title+'，'+status+(continuing?'，继续位置':''))} aria-pressed="${id===n}" tabindex="${id===n?0:-1}"${continuing?' aria-current="step"':''}`);
  }).join('');
  return `${!named&&size>20?`<div class="nd-pages">${first}<span>${start} – ${stop} / ${size}</span>${next}</div>`:''}
    <div class="${named?'nd-name-list':'nd-grid'}" role="group" aria-label="选择分项">${units}</div>`;
}
function renamePanel(t,b,n){
  const path='rename:'+b.items[n-1].id;
  return `<form class="nd-form nd-rename" data-nd-form="rename" data-piece="${n}" data-press-layer="daily:rename:${h(t.id)}:${h(b.items[n-1].id||n)}">
    <label>新名称<input name="pieceName" value="${h(draft(t.id,path,pieceTitle(b,n)))}" required></label>
    <div class="nd-buttons">
      ${ndButton('rename','收起','nd-sub',n)}
      <button type="submit" class="nd-main">保存名称</button>
    </div>
  </form>`;
}
function batchPanel(t,b){
  const info=nativeHome.batch(t.id),current=batchPosition(b),n=workState.inspect||current;
  const row=b.items[n-1],review=row.state==='review',complete=row.state==='done',size=b.items.length;
  workState.part??={taskId:t.id,id:row.id,state:row.state,cursor:b.items[current-1].id};
  const text=draft(t.id,pieceKey(b,n),row.note||'');
  const name=pieceTitle(b,n),cursor=pieceTitle(b,current);
  const showReturn=n!==current&&!info.complete;
  const next=current===n&&b.items.some((r,i)=>i!==n-1&&r.state==='pending');
  const doneText=complete?'改回未处理':review?'复核完成':next?'处理完，下一'+h(b.unit||'项'):'标为已处理';
  const rename=workState.edit==='rename',append=workState.edit==='append';
  const ordinal=numberLabel(n,b.unit),showName=info.named||name!==ordinal;
  const viewing='查看'+ordinal,total='共 '+size+' '+(b.unit||'项');
 const target=(op,action)=>`data-complete-id="${h(t.id)}:${h(row.id||n)}:${op}" aria-label="${h(action+' · '+name)}"`;
  return `<div class="nd-batch">
    <div class="nd-list-head">
      <b aria-live="polite" aria-atomic="true" title="${h([viewing,showName&&name,total].filter(Boolean).join(' · '))}">
        <span class="nd-view-position">${h(viewing)}</span>
        ${showName?`<span class="nd-view-label">${h(name)}</span>`:''}
        <span class="nd-view-total">${h(total)}</span>
      </b>
      ${!t.done?ndButton('append',art(append?'up':'plus',14)+(append?'收起追加':'追加分项'),'nd-link',t.id,`aria-expanded="${append}"`):''}
    </div>
    ${append?batchSetup(t,b):''}
    ${pieceButtons(b,n,info.named,info.complete)}
    <div class="nd-subtitle">
      <strong>${h(name)}</strong>
      ${!t.done?ndButton('rename',art('pencil',13)+'重命名','nd-link nd-relabel',n,`aria-expanded="${rename}"`):''}
      ${showReturn?ndButton('show-cursor',cut('回到 · '+cursor),'nd-link nd-return',t.id,titleAttr('回到 · '+cursor)):
        `<small>${review?'待复核':complete?info.named?'已完成':'已处理':'继续位置'}</small>`}
    </div>
    ${rename?renamePanel(t,b,n):''}
    <form class="nd-form nd-piece" data-nd-form="piece" data-piece="${n}" data-press-layer="daily:piece:${h(t.id)}:${h(row.id||n)}">
      <textarea name="note" rows="2" maxlength="3000" aria-label="${h(name)}备注" placeholder="分项备注（选填）">\n${h(text)}</textarea>
      <div class="nd-buttons">
        ${!t.done?ndButton(complete?'pending':'done-unit',doneText,complete?'nd-sub':'nd-main',n,target(complete?'pending':'done',doneText)):''}
        ${!t.done&&!review&&!complete?ndButton('review',art('flag',13)+'留待复核','nd-sub',n,target('review','留待复核')):''}
        ${!t.done&&review?ndButton('pending','改回未处理','nd-sub',n,target('pending','改回未处理')):''}
        ${!t.done&&!complete&&!review&&n!==current?ndButton('from','从这里继续','nd-link',n):''}
        ${ndButton('handoff','去事务跟进'+art('arrow',13),'nd-link',t.id,`data-nd-piece="${h(row.id)}"`)}
        <button type="submit" class="nd-sub" data-nd-save-note ${text===(row.note||'')?'hidden':''}>只存备注</button>
      </div>
    </form>
    ${info.complete&&!t.done?'<p class="nd-finished">分项已全部完成，主任务仍未完成。</p>':''}
  </div>`;
}
function viewOf(t,ids,index,bar){
  const usable=nativeHome.ready,who=t.id,sources=linkedSources(t),panel=workState.panel;
  const batch=batchFor(who),timed=bar&&timer?.id===who;
  const next=ids[index+1],prev=ids[index-1];
  const step=(reverse,ref)=>ndIcon('step','chevron',reverse?'上一项':'下一项',ref||'',reverse?'nd-back':'',!ref?'disabled':'');
  const mode=(name,text,ico,cls='')=>ndButton(name,art(ico,14)+`<span>${text}</span>`,'nd-mode '+cls,who,
    titleAttr(text)+' '+entryAttr(name,panel===name));
  const selected=timed?(timer.from?'专注中':'已暂停'):t.done?'已完成':workState.pinned||execution()?.currentId===who||t.state==='进行中'?'当前':'接下来';
  const resume=savedFor(who).resume;
  const {facts,stop}=summary(t);
  const start=active(t)?`<button type="button" data-act="timer" data-id="${h(who)}" class="btn nd-start" aria-label="开始专注" title="开始专注">${art('play',15)}<span>开始专注</span></button>`:'';
  const label=index<0?stageLabel(t):padIndex(index+1);
  const position=index<0?'<small class="nd-outside">清单外</small>':`<strong>${label}</strong> <span>/ ${ids.length}</span>`;
  const only=workState.only;
  const section=panel==='stop'?resumeForm(t):
    panel==='batch'?batch?batchPanel(t,batch):batchSetup(t):
    panel==='sources'?sourceLinks(t,sources):panel==='time'?timePanel(t):'';
  return `<div class="nd-current${timed?' nd-timed':''}">
    <div class="nd-index" title="${index<0?'当前任务':'执行顺序 · 第 '+(index+1)+' 项任务，共 '+ids.length+' 项'}">
      <span class="nd-current-label">${selected==='当前'?'<span class="nd-full">当前</span>任务':selected}</span>
      <div>${position}</div>
    </div>
    <div class="nd-now">
      ${btn('task',t.title,who,'nd-task')}
      <div class="nd-controls">
       ${index>=0?`<div class="nd-step">${step(true,prev)}${step(false,next)}</div>`:''}
       <span class="nd-end" hidden></span>
       ${timed?'<div class="nd-clock"></div>':start}
      </div>
    </div>
    <div class="nd-meta">
      ${facts}
      <div class="nd-tools">
        ${usable?mode('stop',resume?'改停点':'记停点','bookmarked'):''}
        ${usable&&(batch||active(t))?mode('batch','分项','grid'):''}
        ${!only?mode('time','时段','calendar','nd-plan'):''}
        ${!only?mode('sources',sources.length?'资料 '+sources.length:'资料','records','nd-related'):''}
        ${ndButton('handoff',art('feedback',14)+'<span>事务</span>','nd-mode nd-follow',who,titleAttr('去事务跟进'))}
      </div>
    </div>
    ${stop}
    ${batch&&usable?batchLine(t,batch):''}
  </div>
  ${section}
  ${bar&&!timed?'<div class="nd-other-clock"></div>':''}
  ${only?`<div class="nd-workpad">
    <div class="nd-context">
      <div class="nd-section-head"><b>任务说明</b>${btn('task','查看详情',t.id,'nd-link','peek')}</div>
      ${t.note?`<p tabindex="0">${h(t.note)}</p>`:btn('edit','补充任务说明',t.id,'nd-link','pencil')}
    </div>
    ${timePanel(t)}${sourceLinks(t,sources)}
  </div>`:''}`;
}
function emptyView(){
  return tab!=='week'&&groupCounts().week.length?
    `<div class="nd-fallback"><span>这个范围暂无任务</span>${btn('tab','查看本周任务','week','nd-link','calendar')}</div>`:'';
}

function paint(){
  const list=ndQuery('#work .taskrows');
  if(!list)return;
  const S=workState,{ids,t,index}=resolveSelection();
  updateTools(t);
  layoutRows(t?.id);
  let box=ndQuery('.nd-execution');
  const remembered=S.remembered||focusSnapshot();
  S.remembered=null;
  const listTop=box?.querySelector('.nd-name-list')?.scrollTop||0;
  const noteTop=box?.querySelector('.nd-reading p')?.scrollTop||0;
  const bar=ndQuery('.timebar');
  if(!box){
    box=document.createElement('div');box.className='nd-execution';
    box.setAttribute('role','region');box.setAttribute('aria-label','当前工作');
    list.before(box);
  }
  // Follow the piece the user opened, not another window's new cursor or
  // whatever happens to occupy the same numeric index after a refresh.
  const visibleBatch=S.panel==='batch'&&t&&batchFor(t.id);
  if(!visibleBatch||S.part?.taskId!==t.id)S.part=null;
  if(S.part){
    const n=visibleBatch.items.findIndex(item=>item.id===S.part.id)+1;
    if(!n){S.part=null;S.edit=''}
    S.inspect=n===batchPosition(visibleBatch)?0:n;
  }
  if(S.inspect&&!visibleBatch?.items?.[S.inspect-1])S.inspect=0;
  const sameTask=box.dataset.ndCurrentId===t?.id;
  box.dataset.ndCurrentId=t?.id||'';
  box.innerHTML=connectionNote()+(t?viewOf(t,ids,index,bar):emptyView());
  const reading=box.querySelector('.nd-reading p');
  if(reading&&sameTask)reading.scrollTop=noteTop;
  refreshTime(true);
  const names=box.querySelector('.nd-name-list');
  if(names){
    names.scrollTop=listTop;
    const selected=names.querySelector('[aria-pressed=true]');
    if(selected){
      const bounds=names.getBoundingClientRect(),row=selected.getBoundingClientRect();
      if(row.top<bounds.top)names.scrollTop+=row.top-bounds.top;
      else if(row.bottom>bounds.bottom)names.scrollTop+=row.bottom-bounds.bottom;
    }
  }
  if(bar){
    const node=box.querySelector('.nd-clock,.nd-other-clock')||box;
    node.append(bar);
  }
  if(!list.parentNode.querySelector('.nd-headings')&&ids.length){
    const header=document.createElement('div');
    header.className='nd-headings';header.setAttribute('aria-hidden','true');
    header.innerHTML='<span>顺序</span><span></span><span>任务</span><span>项目</span><span>状态</span><span>时间</span><span></span>';
    list.before(header);
  }
  restoreCursor(box,remembered);
}
function sync(){
  if(workState.composing){workState.deferred=true;return}
  if(!ndQuery('#work .taskrows'))return;
  if(!workState.customSort&&readOrder(day).length&&order==='priority'){
    order='default';ndQuery('select[name=order]').value=order;
  }
  applyOrder();paint();
}
function jumpToTask(id,options={}){
  if(!id||!task(id))return;
  const b=batchFor(id),n=b&&options?.pieceId?b.items.findIndex(r=>r.id===options.pieceId)+1:0;
  if(!b&&options?.openParts&&options.format==='numbered'){
    nativeHome.draft(key(id,'setup'),{...draft(id,'setup',{}),mode:'numbered'});
  }
  selectWork(id,true,active(task(id))?'open':'inspect');
  workState.inspect=n;workState.part=null;workState.entry=null;
  workState.edit=b&&b.mode!=='named'&&!n&&!task(id).done&&options?.openParts&&options.format==='numbered'?'append':'';
  workState.panel=b||options?.openParts===true&&active(task(id))?'batch':'';
  paint();
  const box=ndQuery('.nd-execution');
  if(!box)return;
  // A tall checklist can be higher than the entire short viewport. Land
  // with the task and timer still in view after returning from an update.
  if(box.getBoundingClientRect().height>innerHeight)box.scrollIntoView({block:'start',behavior:'instant'});
  else box.scrollIntoView({block:'nearest',behavior:'instant'});
  box.querySelector('.nd-task')?.focus({preventScroll:true});
}

function bringIntoView(id){
  const row=workRows().find(r=>r.dataset.record===id),list=row?.parentElement;
  if(!row||!list)return;
  const outer=list.getBoundingClientRect(),inner=row.getBoundingClientRect();
  if(inner.top<outer.top)list.scrollTop+=inner.top-outer.top;
  if(inner.bottom>outer.bottom)list.scrollTop+=inner.bottom-outer.bottom;
}
async function pick(id){
  const t=task(id);if(!t)return;
  const repeated=workState.selected===id;
  selectWork(id,true,workRows().some(r=>r.dataset.record===id)?'':'open');
  if(repeated){workState.panel='';workState.edit='';workState.entry=null}
  paint();bringIntoView(id);
  const box=ndQuery('.nd-execution');
  if(box&&box.getBoundingClientRect().top<0)box.scrollIntoView({block:'nearest'});
  if(nativeHome.ready&&active(t)&&execution().currentId!==id){
    await nativeHome.save(next=>{next.execution.currentId=id});
  }
}
// Several buttons open the same panel. Remember the actual control, not
// just its command, across repaints and when browsing a different piece.
function rememberEntry(el){
  const name=el?.dataset.ndEntry;
  if(name)workState.entry={name,restore:rememberPosition(el)};
}
function closePanel(){
  const S=workState,{panel,entry}=S;
  S.panel='';S.edit='';S.inspect=0;S.part=null;S.entry=null;
  paint();
  const target=entry&&ndQuery('.nd-current [data-nd-entry="'+entry.name+'"]')||
    ndQuery('.nd-tools [data-nd="'+panel+'"]')||ndQuery('.nd-current .nd-task');
  if(!entry?.restore(target)&&target&&document.hasFocus()&&!dialog.open){
    target.focus({preventScroll:true});target.scrollIntoView({block:'nearest'});
  }
}
// A pointer repeat belongs to the same entry. Keep its position stable
// instead of moving a different command under the finger. Keyboard users
// need the newly focused item scrolled into view.
function focusPanelItem(target,reveal){
  target?.focus({preventScroll:true});
  if(reveal)target?.scrollIntoView({block:'nearest'});
}
function showPanel(mode,field,el,fromKeys){
  const S=workState;
  if(S.panel===mode)return closePanel();
  rememberEntry(el);
  S.panel=mode;S.inspect=0;S.edit='';S.part=null;S.pinned=true;
  paint();
  focusPanelItem(ndQuery('.nd-execution '+field),fromKeys);
}
function choosePiece(t,n,el,fromKeys){
  const b=batchFor(t.id);
  if(!b||n<1||n>b.items.length)return;
  if(el?.dataset.ndEntry&&workState.entry?.name===el.dataset.ndEntry&&
     workState.panel==='batch'&&workState.part?.id===b.items[n-1].id)return closePanel();
  rememberEntry(el);
  workState.panel='batch';workState.inspect=n===batchPosition(b)?0:n;workState.edit='';
  workState.part=null;workState.pinned=true;
  paint();
  focusPanelItem(ndQuery('.nd-unit[aria-pressed=true]'),fromKeys||!el?.dataset.ndEntry);
}
function allowState(t,state,starting=false){
  if(!t||!['进行中','完成'].includes(state)||!starting&&t.state===state)return true;
  const blocked=nativeHome.blockerCount(t.id);
  if(blocked){
    const message='还有 '+blocked+' 项前置任务未完成。';
    if(dialog.open){
      const panel=dialog.querySelector('.panel-inner');
      if(!panel.querySelector('.error')){
        const hint=document.createElement('p');
        hint.className='error';hint.setAttribute('role','alert');panel.prepend(hint);
      }
      formIssue(panel,message);
    }else notify(message);
  }
  return !blocked&&(state!=='完成'||nativeHome.confirmFinish(t));
}

function rememberInput(el){
  const box=el.closest('.nd-execution'),form=el.closest('[data-nd-form]');
  if(!box||!form||!el.name)return;
  const id=box.dataset.ndCurrentId,type=form.dataset.ndForm;
  el.setCustomValidity('');
  if(type==='setup'||type==='append'){
    const data=editorData(id,form);
    nativeHome.draft(key(id,type),data);
    const preview=form.querySelector('.nd-preview');
    if(preview)preview.innerHTML=namePreview(data);
  }else if(type==='rename'){
    const batch=batchFor(id),n=Number(form.dataset.piece);
    if(!batch?.items[n-1])return;
    rememberText(key(id,'rename:'+batch.items[n-1].id),el,pieceTitle(batch,n));
  }else if(type==='resume'){
    rememberText(key(id,'resume'),el,savedFor(id).resume||'');
  }else if(type==='piece'){
    const batch=batchFor(id),n=Number(form.dataset.piece);
    if(!batch?.items[n-1])return;
    const dirty=el.value!==(batch.items[n-1].note||'');
    rememberText(key(id,pieceKey(batch,n)),el,batch.items[n-1].note||'');
    form.querySelector('[data-nd-save-note]').hidden=!dirty;
  }
}
async function commitWork(t,apply,after){
  if(!t||saving.has(t.id))return;
  saving.add(t.id);
  const id=t.id;
  const region=ndQuery('.nd-execution');
  if(region?.dataset.ndCurrentId===id)region.setAttribute('aria-busy','true');
  try{
    const ok=await nativeHome.save(next=>{
      const log=next.execution.byTask[id]??={};
      if(apply(log)===false)return false;
      // Picking a task is explicit. An unrelated note save must not replace
      // a different task another window just picked.
      if(!next.execution.currentId)next.execution.currentId=id;
    });
    if(ok)after?.();
  }finally{
    saving.delete(id);
    if(workState.selected===id){
      ndQuery('.nd-execution')?.removeAttribute('aria-busy');
      paint();
    }
  }
}
async function saveResume(t,value){
  const path=key(t.id,'resume');
  if((savedFor(t.id).resume||'')===value){finishText(path,value);closePanel();return}
  await commitWork(t,log=>{
    if(!approveText(path,'「'+t.title+'」的停点',log.resume||'',value))return false;
    log.resume=value;log.savedAt=nativeHome.now();
  },()=>{
    if(finishText(path,value)){
      if(workState.selected===t.id&&workState.panel==='stop')closePanel();
    }
  });
}
function editorData(id,form){
  const type=form.dataset.ndForm,fields=new FormData(form);
  const next={...draft(id,type,{}),mode:form.dataset.format};
  if(next.mode==='named'){
    next.names=String(fields.get('names')||'');
    next.clean=fields.has('clean');
  }else{
    next.amount=fields.get('amount');
    if(fields.has('unit'))next.unit=fields.get('unit');
  }
  return next;
}
function reportField(field,text){
  field.setCustomValidity(text);
  field.reportValidity();
}
function editPanel(type,reveal=true){
  const S=workState;
  S.panel='batch';
  S.edit=S.edit===type?'':type;
  paint();
  if(!S.edit){
    ndQuery(`.nd-batch [data-nd="${type}"]`)?.focus({preventScroll:true});
    return;
  }
  const field=ndQuery(`[data-nd-form="${type}"] :is(input,textarea)`);
  focusPanelItem(field,reveal);
  if(type==='rename')field?.select();
}
function changeFormat(t,next){
  const form=ndQuery('[data-nd-form=setup]');
  if(!form||next===form.dataset.format)return;
  nativeHome.draft(key(t.id,'setup'),{...editorData(t.id,form),mode:next});
  paint();
  ndQuery('[data-nd-form=setup] :is(textarea,input)')?.focus({preventScroll:true});
}
async function saveParts(t,form){
  if(!active(t))return;
  const type=form.dataset.ndForm,append=type==='append',prior=batchFor(t.id);
  if(append!==!!prior){notify('分项已更新，请重新查看。');return}
  const fields=editorData(t.id,form),named=fields.mode==='named';
  const unit=append?prior.unit||'份':named?'项':String(fields.unit||'').trim();
  if(!unit)return reportField(form.elements.unit,'填写计数单位。');
  const names=named?nativeHome.splitNames(fields.names,fields.clean):[];
  const amount=named?names.length:Number(fields.amount);
  if(named&&!names.length)return reportField(form.elements.names,'请至少写一个分项名称。');
  if(!named&&(!Number.isInteger(amount)||amount<1||amount>2000))
    return reportField(form.elements.amount,'每次可生成 1 到 2000 项。');
  const path=key(t.id,type),snapshot=JSON.stringify(nativeHome.draft(path));
  const resumeNew=append&&!prior.items.some(item=>item.state==='pending');
  await commitWork(t,log=>{
    nativeHome.extendBatch(log,prior,{mode:fields.mode,unit,names,amount});
  },()=>{
    if(JSON.stringify(nativeHome.draft(path))===snapshot)nativeHome.draft(path,null);
    if(workState.selected!==t.id||workState.panel!=='batch')return;
    if(append&&workState.edit==='append')workState.edit='';
    if(!append||resumeNew){workState.inspect=0;workState.part=null}
  });
}
async function renamePiece(t,form){
  const b=batchFor(t.id),n=Number(form.dataset.piece),item=b?.items[n-1];
  if(!item||t.done)return;
  const label=form.elements.pieceName.value;
  if(!label.trim())return reportField(form.elements.pieceName,'分项名称不能为空。');
  const path=key(t.id,'rename:'+item.id);
  if(label===pieceTitle(b,n)){
    nativeHome.draft(path,null);editPanel('rename');return;
  }
  await commitWork(t,log=>{
    const entry=log.batch?.items.find(piece=>piece.id===item.id);
    if(!entry)throw Error('分项已变化，名称草稿已保留。');
    if(!approveText(path,'分项名称',entry.label||numberLabel(n,b.unit),label))return false;
    entry.label=label;
  },()=>{
    if(!finishText(path,label))return;
    if(workState.selected===t.id&&workState.edit==='rename'&&(workState.inspect||batchPosition(b))===n)
      workState.edit='';
  });
}
async function markPiece(t,op,fromKeys=false){
  const b=batchFor(t.id);
  if(!b||saving.has(t.id))return;
  const current=batchPosition(b),n=workState.inspect||current,item=b.items[n-1];
  const view=workState.part;
  if(!item||!view||view.id!==item.id)return notify('正在查看的分项已变化，请重新选择。');
  const path=key(t.id,pieceKey(b,n));
  const note=draft(t.id,pieceKey(b,n),item.note||'');
  const writeNote=op!=='from'&&nativeHome.draft(path)!=null;
  if(op==='note'&&(!writeNote||note===(item.note||''))){finishText(path,note);return}
  const state=op==='done-unit'?'done':op==='review'?'review':op==='pending'?'pending':item.state;
  if(t.done&&op!=='note')return;
  const continueKeys=fromKeys&&op==='done-unit'&&item.state==='pending';
  let changed=false;
  await commitWork(t,log=>{
    const batch=log.batch,entry=batch?.items.find(piece=>piece.id===item.id);
    if(!entry)throw Error('分项已变化，备注草稿已保留。');
    if(writeNote){
      if(!approveText(path,'「'+pieceTitle(b,n)+'」的备注',entry.note||'',note))return false;
      entry.note=note;
    }
    // A note has no authority to change the review status or continuation.
    if(op==='note')return;
    const index=batch.items.indexOf(entry)+1,position=batchPosition(batch);
    const cursor=batch.items[position-1],prior=entry.state;
    let target=position;
    if(op==='from'){
      if(prior!=='pending')throw Error('这个分项已处理或待复核，请重新选择继续位置。');
      target=index;
    }else{
      entry.state=state;
      if(index===position||cursor.state!=='pending'){
        const next=kind=>{
          const i=batch.items.findIndex((v,k)=>k>=index&&v.state===kind);
          return 1+(i<0?batch.items.findIndex(v=>v.state===kind):i);
        };
        target=op==='pending'?index:next('pending')||next('review')||index;
      }
    }
    const conflicts=[],labels={pending:'未处理',done:'已完成',review:'待复核'};
    if(entry.state!==prior&&view.state!==prior)
      conflicts.push('「'+pieceTitle(batch,index)+'」已变为'+labels[prior]+'。改为'+labels[entry.state]+'？');
    if(target!==position&&view.cursor!==cursor.id)
      conflicts.push('继续位置已改到「'+pieceTitle(batch,position)+'」。改到「'+pieceTitle(batch,target)+'」？');
    if(conflicts.length&&!window.confirm(conflicts.join('\n')+'\n取消会保留已保存的状态和当前草稿。'))return false;
    batch.cursor=target;
  },()=>{
    if(writeNote)finishText(path,note);
    if(workState.selected!==t.id||workState.panel!=='batch'||(workState.inspect||current)!==n)return;
    if(op!=='note'){workState.inspect=0;workState.edit='';workState.part=null}
    changed=true;
  });
  if(!changed||!fromKeys)return;
  const advance=continueKeys&&ndQuery('.nd-buttons [data-nd="done-unit"]');
  const aim=advance||ndQuery('.nd-unit[aria-pressed="true"]');
  aim?.focus({preventScroll:true});
}
function dispatch(el,fromKeys){
  const id=el.dataset.ndId,t=task(workState.selected),action=el.dataset.nd;
  switch(action){
    case 'choose':return chooseTask();
    case 'only':
      // These sections become part of the expanded surface. Moving focus
      // back to the opener here would also restore its old scroll position.
      if(workState.panel==='sources'||workState.panel==='time'){
        workState.panel='';workState.entry=null;
      }
      return toggleOnly(fromKeys);
    case 'reload-work':return retryExecution(el);
    case 'pick':case 'step':return pick(id);
    case 'stop':return showPanel('stop','textarea',el,fromKeys);
    case 'sources':return showPanel('sources','.nd-resources button',el,fromKeys);
    case 'time':return showPanel('time','.nd-times button',el,fromKeys);
    case 'schedule-new':return placement(t.id,'',day);
    case 'batch':return showPanel('batch',batchFor(t.id)?'.nd-unit[aria-pressed=true]':'.nd-setup :is(input,textarea)',el,fromKeys);
    case 'format':return changeFormat(t,id);
    case 'append':case 'rename':
      if(el.dataset.ndEntry&&workState.edit===action&&workState.entry?.name===el.dataset.ndEntry)return closePanel();
      rememberEntry(el);return editPanel(action,fromKeys||!el.dataset.ndEntry);
    case 'show-cursor':{
      const b=batchFor(t.id);
      const target=b.items.findIndex(item=>item.id===el.dataset.ndPiece)+1;
      return choosePiece(t,target||batchPosition(b),el,fromKeys);
    }
    case 'review-first':case 'item':return choosePiece(t,Number(id),el,fromKeys);
    case 'done-unit':case 'pending':case 'review':case 'from':return markPiece(t,action,fromKeys);
    case 'handoff':{
      const batch=batchFor(t.id);
      const part=batch&&workState.panel==='batch'?batch.items[(workState.inspect||batchPosition(batch))-1]:null;
      const pieceId=el.dataset.ndPiece||part?.id;
      return nativeHome.jump('digest',t.id,day,pieceId?{pieceId}:{});
    }
  }
}

root.addEventListener('click',event=>{
  const el=event.target.closest('[data-nd]');
  if(!el||el.disabled)return;
  event.preventDefault();event.stopPropagation();
  dispatch(el,event.detail===0);
},true);
document.addEventListener('click',event=>{
  const el=event.target.closest?.('button[data-act]');
  if(!el)return;
  if(['tab','scope','day'].includes(el.dataset.act))workState.outside='';
},true);
root.addEventListener('change',event=>{
  if(event.target.name==='order')workState.customSort=true;
},true);
root.addEventListener('input',event=>{
  if(event.target.closest('[data-nd-form]'))rememberInput(event.target);
});
root.addEventListener('compositionstart',event=>{
  if(event.target.closest('[data-nd-form]'))workState.composing=true;
});
root.addEventListener('compositionend',event=>{
  if(!workState.composing)return;
  workState.composing=false;rememberInput(event.target);
  if(workState.deferred){workState.deferred=false;sync()}
});
root.addEventListener('submit',event=>{
  const form=event.target;
  if(!form.dataset.ndForm)return;
  event.preventDefault();event.stopPropagation();
  const t=task(form.closest('.nd-execution').dataset.ndCurrentId);
  if(!t||saving.has(t.id))return;
  const values=new FormData(form);
  if(form.dataset.ndForm==='resume')saveResume(t,values.get('resume'));
  if(['setup','append'].includes(form.dataset.ndForm))saveParts(t,form);
  if(form.dataset.ndForm==='rename')renamePiece(t,form);
  if(form.dataset.ndForm==='piece')markPiece(t,'note');
},true);
root.addEventListener('keydown',event=>{
  if(event.isComposing||event.defaultPrevented||dialog.open)return;
  const el=event.target,form=el.closest('[data-nd-form]');
  if(form&&event.key==='Enter'&&(event.ctrlKey||event.metaKey)){
    event.preventDefault();if(!event.repeat)form.requestSubmit();return;
  }
  if(event.key==='Escape'&&workState.panel&&el.closest('.nd-execution')){
    event.preventDefault();event.stopPropagation();
    if(workState.edit)editPanel(workState.edit);
    else closePanel();
    return;
  }
  if(event.key==='Escape'&&workState.only&&!event.repeat){
    event.preventDefault();event.stopPropagation();toggleOnly(true);return;
  }
  if(event.altKey||event.metaKey||event.ctrlKey||!el.dataset.nd)return;
  if(event.repeat&&(event.key==='Enter'||event.key===' ')){event.preventDefault();return}
  if(el.dataset.nd==='pick'&&['ArrowUp','ArrowDown'].includes(event.key)){
    const list=[...root.querySelectorAll('.nd-number')];
    event.preventDefault();list[list.indexOf(el)+(event.key==='ArrowDown'?1:-1)]?.focus();return;
  }
  if(!el.classList.contains('nd-unit'))return;
  const grid=el.parentElement,units=[...grid.querySelectorAll('.nd-unit')];
  const cols=grid.classList.contains('nd-name-list')?1:getComputedStyle(grid).gridTemplateColumns.split(' ').length;
  const i=units.indexOf(el);
  const next={ArrowUp:i-cols,ArrowDown:i+cols,ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:units.length-1}[event.key];
  if(next!=null){event.preventDefault();units[next]?.focus()}
});
return {before,tune,paint,sync,manual,undoMove,allowState,refreshTime,queueTools,useTask,filterChoices,focus:jumpToTask};

})():null;
d.live?.attach({render,feedbackHidden,day:()=>day,setDay:next=>{day=next},focus:restoreFocus,notify,closeProject:close});
render();

nativeHome?.attach(revision);
