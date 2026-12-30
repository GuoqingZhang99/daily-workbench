import {makeDesk,countsForProgress,isOpenTask as active} from './dense.js';
import {dailyDrag} from './daily-drag.js';
import {guardDialogDraft} from './dialog-draft.js';
import {createAgendaWindow} from './agenda-window.js';
import {placeDialog} from './dialog-position.js';
import {timeLanes} from './schedule-picker.js';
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
const periods=(date=day)=>d.slots.filter(s=>s.date===date&&(showGoogle||!s.google)&&
  (!s.taskId||countsForProgress(task(s.taskId)))).sort((a,b)=>num(a.start)-num(b.start));
// One task may belong to more than one plan or have appointments on different days.
const completedOn=(t,when)=>t.completedDays?.length?t.completedDays.includes(when):t.completedOn===when;
const onDay=(t,when)=>d.live&&t.done?completedOn(t,when):
   t.date===when||t.dates?.includes(when)||d.live&&(t.due===when||t.dayPlans?.includes(when));
const current=()=>d.tasks.filter(t=>onDay(t,day)||!d.live&&completedOn(t,day));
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
const taskTime=t=>d.live?appointment(t)?.start||'':t.time;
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
 const dayLabel=flag?'已逾期':t.done?'完成':taskTime(t)||((when&&when!==day&&tab==='week')?shortDate(when):estimateLabel(t));
 return `<div class="task ${focus===t.id?'current-row':''} ${t.done?'finished':''}" data-record="${t.id}" style="--c:${p?.color||'#718196'}">
    <button type="button" class="check ${t.done?'yes':''} ${t.priority===3?'high':''}" data-act="toggle" data-id="${t.id}" aria-pressed="${t.done}" aria-label="${h(t.done?'重新打开 ':'完成 ')+h(t.title)}">${t.done?art('check',11):''}</button>
    <button type="button" data-act="task" data-id="${t.id}" class="task-name" title="${h(t.title)}"><span class="daily-title">${h(t.title)}</span>${t.state==='进行中'?'<span class="running"></span>':''}${markerIcons(t)}</button>
    <button type="button" class="project-key" data-act="scope" data-id="${h(p?.id||'independent')}" title="筛选 · ${h(p?.title||'独立任务')}">${mark(p)}<span>${h(p?.title?.split(' · ')[0]||'独立')}</span></button>
    <button type="button" class="state-indicator" data-act="status" data-id="${t.id}" title="更改状态" data-state="${h(t.state)}" ${stageAttributes(t)}>${h(stageLabel(t))}</button>
    <button type="button" data-act="task" data-id="${t.id}" class="due ${flag?'red':t.due===d.today&&!t.done&&t.state!=='已取消'?'due-today':''}" title="${h(t.due?'截至 '+t.due:'未定期限')}">${h(dayLabel)}</button>
    <span class="task-ops">${focusButton(t)}${icon('status','任务状态与操作 '+t.title,t.id,'more','more',15)}</span>
  </div>`;
}
const projectNames=new Intl.Collator('zh-CN-u-co-pinyin',{numeric:true,sensitivity:'base'});
const stages=stageChoices.map(value=>value==='完成'?'已完成':value);
function tasks(){
 const set=groupCounts(),raw=scope?set[tab].filter(t=>(t.projectId||'independent')===scope):set[tab];
 const [key,reverse]=order.split('-'),direction=reverse?-1:1;
 const rows=moves.order('tasks',raw);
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
   <label class="arrange" title="任务排序">${art('list',15)}<select aria-label="任务排序" name="order">${[['priority','优先级'],['clock','时间'],['project','项目 ↑'],['project-desc','项目 ↓'],['status','状态 ↑'],['status-desc','状态 ↓'],['default','原顺序']].map(([v,t])=>`<option value="${v}" ${v===order?'selected':''}>${t}</option>`).join('')}</select></label>
  </div>`;
 return `<section class="tasklist" id="work" tabindex="-1">${filter}
  ${scope?`<div class="selection">${mark(first(scope))}${h(first(scope)?.title||'独立任务')}${btn('scope','清除筛选','','text')}</div>`:''}
  <div class="taskrows">${rows.map(row).join('')||'<p class="quiet">这个范围暂无任务。</p>'}</div>
  <form id="quick"><span>${art('plus',15)}</span>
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
function schedule(){
 const list=periods(),{byId,busy}=timeLanes(list);
 const parallel=list.some(x=>byId.get(x.id)?.count>1);
 if(parallel)list.sort((a,b)=>num(a.start)-num(b.start)||(byId.get(a.id)?.lane??0)-(byId.get(b.id)?.lane??0));
 const running=timer&&task(timer.id);
 const now=d.live?.now();
 const runningSlot=running&&(list.find(s=>s.taskId===running.id&&num(s.start)<=now&&now<num(s.end))||list.find(s=>s.taskId===running.id));
 const watch=()=>`<small class="daily-watch">${timer.from?'专注中':'已暂停'} <b data-watch>${duration(Math.floor(elapsed()/1000))}</b></small>`;
 const extra=running&&!runningSlot?`<button type="button" class="event focusing" data-act="task" data-id="${running.id}"><time>临时</time><span class="event-info"><b>${h(running.title)}</b>${watch()}</span></button>`:'';
 // A temporary focus occupies a row, but is not a booked appointment.
 const scroll=list.length+Number(!!extra)>visibleSlots;
 const occupancy=parallel||scroll?` data-busy-minutes="${busy}" aria-label="日程 ${list.length} 项，共占用 ${busy} 分钟${scroll?'，可上下滚动':''}"`:'';
 // The current-time marker belongs to the closest section. Keep it inside
 // the scrolling viewport with the rows, away from the heading and footer.
 const pane=scroll?`<section class="events agenda-scroll" tabindex="0" style="--visible-slots:${visibleSlots}"${occupancy}>`:
   `<div class="events"${parallel?' role="group"':''}${occupancy}>`;
 const footer=scroll?`<div class="agenda-summary"><small>已排 ${busy>=60?Math.floor(busy/60)+' 小时 ':''}${busy%60||!busy?busy%60+' 分钟':''}</small>
   ${btn('goto','可滚动 · 共 '+list.length+' 段','calendar','text','calendar')}</div>`:'';
 return `<section id="schedule">${heading('日程',list.length,`<button type="button" class="google" aria-pressed="${showGoogle}" data-act="google" title="${d.live?'显示或隐藏只读日程':'仅本页的模拟占用'}">Google ${d.live?'日历':'模拟'}<i></i></button>${icon('goto','查看日历','calendar','top')}`)}
 ${pane}${extra}${list.map(x=>{const p=first(x.projectId),track=byId.get(x.id),active=x===runningSlot;
 const overlap=track?.count>1;
 const lane=overlap?` data-overlap data-lane="${track.lane}" data-lanes="${track.count}"`:'';
 const end=overlap?`<small style="display:inline-flex;align-items:center;gap:6px;flex:none">${laneMark(track)}至 ${x.end}</small>`:'';
 const meta=active&&overlap?`<span style="display:grid;margin-left:auto;flex:none">${end}${watch()}</span>`:
   active?watch():end||`<small>${slotMinutes(x)} 分</small>`;
 return `<button type="button" class="event ${x.done?'past':''} ${active?'focusing':''}" data-act="event" data-id="${h(x.id)}"${lane} style="--c:${x.google?'#457ec3':p?.color||'#7c8598'}" title="${h(x.title)} · ${x.start} 至 ${x.end}">
   <time>${x.start}</time><span class="event-info">${x.google?art('lock',12):''}<b>${h(x.title)}</b>${meta}</span>
  </button>`}).join('')||'<p class="quiet">暂无安排</p>'}${scroll?'</section>':'</div>'}${footer}</section>`;
}
function moreList(name,id,set){
 return `<section id="${id}">${heading(name,set.length,btn('goto',id==='books'?'书架':id==='notes'?'全部笔记':'收件箱',id,'text'))}
  <div class="receipt-list" style="--visible-rows:${visibleMaterials}"${set.length>visibleMaterials?` tabindex="0" role="region" aria-label="${name} ${set.length} 项，可上下滚动"`:''}>
  ${moves.order(id,set).map(x=>`<button class="receipt" type="button" data-id="${x.id}" data-act="material">
     ${id==='feedback'?`<i style="--c:${first(x.projectId)?.color||'#718196'}">${h((x.from||'').slice(0,1))}</i>`:art(id==='notes'?'note':'book',14)}
     <span class="receipt-title" title="${h(x.title)}">${h(x.title)}</span>
     <small>${x.status?h(x.status):id==='books'?readingPosition(x,'/'):shortDate(x.date)}</small>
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
function render(){
 d.live?.changed();
 agendaWindow.capture();
 for(const {view} of materialWindows)view.capture();
 const old=document.getElementById('quick'),draft=old?.elements.quick.value,prior=old?.elements.pid.value;
 const pos=root.querySelector('.taskrows')?.scrollTop||0;
 const focused=document.activeElement,active=focused?.dataset;
 const selection=old&&focused===old.elements.quick?[focused.selectionStart,focused.selectionEnd]:null;
 root.innerHTML=menu()+`<main class="${slim?'compact':''}">${top()}${timebar()}${split()}</main>`;
 moves.paint();
 const agenda=root.querySelector('#schedule .agenda-scroll');
 agendaWindow.bind(agenda,{day,active:agenda?.querySelector('.event.focusing')||null,focusId:timer?.id||''});
 for(const {id,view} of materialWindows)view.bind(root.querySelector('#'+id+' .receipt-list[tabindex]'));
 if(draft||selection){
   const form=document.getElementById('quick');
   form.elements.quick.value=draft;form.elements.pid.value=prior;
   if(selection){form.elements.quick.focus({preventScroll:true});form.elements.quick.setSelectionRange(...selection)}
 }
 root.querySelector('.taskrows').scrollTop=pos;
 if(active?.act&&!dialog.open)[...root.querySelectorAll('[data-act]')].find(el=>el.dataset.act===active.act&&el.dataset.id===active.id&&el.getClientRects().length)?.focus({preventScroll:true});
 document.querySelector('#quick').onsubmit=e=>{
   e.preventDefault();const f=e.currentTarget.elements;if(!f.quick.value.trim())return;
   const newTask=d.addTask(f.quick.value,f.pid.value,day);f.quick.value='';tab='open';scope='';focus=newTask.id;
   render();document.querySelector('[data-record="'+focus+'"]')?.scrollIntoView({block:'nearest'});document.querySelector('#quick input').focus({preventScroll:true});notify('已加入当天');
 };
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
const readingPosition=(b,sep=' / ')=>(b.page??0)+(b.pages?sep+b.pages:'');
const stageSelect=sel=>choices('state',states.map((v,i)=>[v,stages[i]]),stateValue(sel));
const projectSelect=id=>choices('projectId',[['','独立任务'],...d.projects.map(p=>[p.id,p.title])],id);
const shortDate=v=>v?v.slice(5).replace('-','/'):'';
const dailyLabel=v=>v===d.today?'今天':v===shift(d.today,1)?'明天':date(v);
const dayField=(key,value,required=true)=>input(key,value,`type="date" min="1900-01-01" max="2099-12-31" ${required?'required':''}`);
const finishForm=text=>`<p role="alert" class="error"></p><footer>${btn('back','取消')}<button type="submit" class="primary">${h(text)}</button></footer>`;
const ref=(act,obj,meta='')=>`<button type="button" class="record" data-act="${act}" data-id="${obj.id}">
  ${mark(first(obj.projectId||obj.id))}<span>${h(obj.title)}</span>${meta?`<small>${h(meta)}</small>`:''}${art('chevron',13)}</button>`;
const refs=(set,act,desc=()=> '')=>set.map(x=>ref(act,x,desc(x))).join('');
const breadcrumb=p=>p?`<div class="crumbs">${btn('project',p.title,p.id,'text','projects')}</div>`:'';
const taskRecords=set=>refs(set,'task',t=>stageLabel(t)+'　'+(taskTime(t)||shortDate(displayDay(t))));
const noteRows=pid=>refs(d.notes.filter(x=>x.projectId===pid),'material',n=>shortDate(n.date));
const feedbackRows=pid=>refs(d.feedback.filter(x=>x.projectId===pid),'material',f=>f.resolved?'已处理':f.status);
const projectRows=set=>refs(set,'project',p=>p.state+'　'+ratio(p));

function repaintPanel(){
 const node=trail.at(-1);
 if(!node)return;
 dialog.className=node.cls;
 dialog.innerHTML=`<header>${trail.length>1?icon('back','返回上页','','chevron','prev'):''}
   <h2 id="detail-title">${h(node.title)}</h2>${icon('close','关闭窗口','','plus','close',20)}</header>
   <div class="panel-inner">${node.body()}</div>`;
 moves.prepareCalendar();
 dialogDraft.remember();
 if(!dialog.open)dialog.showModal();
 const input=dialog.querySelector('[autofocus]')||dialog.querySelector('.close');
 input.focus({preventScroll:true});dialog.scrollTop=node.scroll;
 placeDialog(dialog,node.taskDetail);
}
function open(title,body,cls='',context={}){
 if(!dialog.open)lastTrigger=document.activeElement;
 else if(trail.length)trail.at(-1).scroll=dialog.scrollTop;
 trail.push({title,body,cls,scroll:0,...context});
 repaintPanel();
}
function close(){
 trail.length=0;
 dialog.close();dialog.replaceChildren();
 const old=lastTrigger?.dataset;
 if(lastTrigger?.isConnected)lastTrigger.focus({preventScroll:true});
 else if(old?.act)[...root.querySelectorAll('[data-act]')].find(el=>el.dataset.act===old.act&&el.dataset.id===old.id&&el.getClientRects().length)?.focus({preventScroll:true});
 lastTrigger=null;
}
function back(){
 trail.pop();
 if(trail.length)repaintPanel();else close();
}
function refresh(){
 d.sync();render();
 if(dialog.open){trail.at(-1).scroll=dialog.scrollTop;repaintPanel();}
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
   <b id="watch">${duration(Math.floor(elapsed()/1000))}</b>
   ${btn('pause',timer.from?'暂停':'继续')+btn('end','结束专注')}</div>`;
}
setInterval(()=>{
 if(timer?.from)for(const watch of root.querySelectorAll('#watch,[data-watch]'))watch.textContent=duration(Math.floor(elapsed()/1000));
},500);
function startFocus(id){
 if(!active(task(id)))return;
 if(timer&&timer.id!==id&&task(timer.id)){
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
 render,markers,
 save(t,key,label){changeStatus(t,label)},
 setMarker(t,key,value){
   const prior=t[key];t[key]=value;render();
   notify((value?'已标记':'已取消')+(key==='urgent'?'紧急':'重要'),()=>{
     if(task(t.id)!==t||t[key]!==value)return false;
     if(prior===undefined)delete t[key];else t[key]=prior;
     render();
   });
 },
 arrange(t){placement(t.id)}
});
function toggle(id){
 const t=task(id);
 changeStatus(t,t.done?'待办':'完成',true);
}
function stateControl(t){
 return `<select aria-label="任务状态" class="status-select" name="state" data-state-id="${t.id}" data-value="${stateValue(t.state)}">
  ${states.map((value,i)=>`<option value="${value}" ${value===stateValue(t.state)?'selected':''}>${stages[i]}</option>`).join('')}
 </select>`;
}
function taskActions(t){
 if(t.state==='已取消')return `<div class="actions">
   <button type="button" class="btn primary" data-act="change-state" data-id="${t.id}" data-value="待办">重新打开</button>
   ${btn('edit','编辑',t.id,'','pencil')}</div>`;
 return `<div class="actions">
   ${btn('toggle',t.done?'重新打开':'完成任务',t.id,'primary','check')}
   ${!t.done?btn('timer',timer?.id===t.id?'查看专注':'专注',t.id,'','play'):''}
   ${btn('edit','编辑',t.id,'','pencil')}
 </div>`;
}
function detailTask(id,slotId=''){
 const item=task(id);
 if(!item)return notify('任务已变更');
 open('任务详情',()=>{
   const p=first(item.projectId),s=appointment(item,slotId);
   const time=s?.start||taskTime(item);
   return `${breadcrumb(p)}<h3>${h(item.title)}</h3>
   <div class="statline">${stateControl(item)}<span>${dailyLabel(s?.date||displayDay(item))} ${time}</span><span>${s?slotMinutes(s)+' 分钟':estimateLabel(item,' 分钟')}</span>
   ${item.due?`<span class="${item.done?'':item.due<d.today?'red':item.due===d.today?'soon':''}">截止 ${shortDate(item.due)}</span>`:''}</div>
   ${item.note?`<p>${h(item.note)}</p>`:''}${taskActions(item)}
   ${active(item)?btn('slot',time?'调整日程':'加入日程',id,'sublink','calendar'):''}
   ${active(item)&&p?p.nextId!==id?btn('promote','设为项目下一项',id,'sublink','flag'):'<small class="next-mark">项目下一项</small>':''}
   ${p?sub('项目资料')+noteRows(p.id)+feedbackRows(p.id):''}`;
 },'',{slotId,taskDetail:true});
}
function statusMenu(id){
 const item=task(id);
 open('任务状态',()=>`<h3>${h(item.title)}</h3>
  <div class="state-menu" role="group" aria-label="选择任务状态">
   ${states.map((state,i)=>`<button type="button" data-act="change-state" data-id="${id}" data-value="${state}" aria-pressed="${state===stateValue(item.state)}">${stages[i]}${state===stateValue(item.state)?art('check',15):''}</button>`).join('')}
  </div>${taskActions(item)}${btn('task','查看任务详情',id,'sublink','peek')}`,'compact-panel');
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
   open('阅读',()=>head()+`<div class="statline">读到 ${readingPosition(item)} 页 ${line(item.page,item.pages,first(item.projectId)?.color||'#718196')} ${item.pages?Math.round(100*item.page/item.pages)+'%':''}</div>
     <div class="actions">${btn('read','更新页码',id,'primary','book')+btn('new-note','添加读书笔记',item.projectId,'','plus')}</div>
     ${sub('项目笔记')}${refs(d.notes.filter(n=>item.projectId&&(n.projectId===item.projectId||n.projectIds?.includes(item.projectId))||n.bookId===id||n.bookIds?.includes(id)),'material',n=>shortDate(n.date))}`,'',{bookId:id});return;
 }
 if(d.feedback.includes(item)){
   open('反馈详情',()=>head()+`<small>${h(item.from)}　${shortDate(item.date)}　${item.resolved?'已处理':h(item.status)}</small>
     <p>${h(item.body)}</p><div class="actions">
     ${item.link?btn('task','查看关联任务',item.link,'primary','jobs'):btn('from','转为任务',id,'primary','plus')}
     ${btn('resolve',item.resolved?'重新打开':'标为已处理',id,'','check')}</div>`);return;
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
   ${s.google?'<small>Google 日历'+(d.live?'':'模拟')+'占用，只读</small>':book?ref('material',book,book.page+' 页'):''}`);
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
 Object.assign(s,{title:t.title,projectId:t.projectId,done:t.done,date:when,start:time,end:clock(num(time)+minutes)});
 if(at<0)d.slots.push(s);
}
function taskForm(id,pid,source,scheduled=false,slotId=''){
 const item=task(id),src=material(source);
 const title=src?'跟进任务预览':item?'编辑任务':'添加任务';
 const slot=appointment(item,slotId);
 const itemDate=slot?.date||(item?displayDay(item):day);
 const initialNote=item?.note??(d.notes.includes(src)?src.body:'');
 const priorities=[['1','低'],['2','普通'],['3','高']];
 if(d.live&&item?.priority===0)priorities.unshift(['0','未定']);
 const minutes=slot?slotMinutes(slot):item&&d.live?estimate(item)||'':item?.minutes||30;
 const optional=d.live&&item&&!slot;
 open(title,()=>`<form data-form="task" data-id="${id||''}" data-source="${source||''}" data-slot="${h(slot?.id)}">
  ${src?`<blockquote>${h(src.body)}</blockquote>`:''}
  ${label('任务名称',input('title',item?.title||src?.title||'','required autofocus maxlength="200"'))}
  ${label('所属项目',projectSelect(item?.projectId??src?.projectId??pid??scope))}
  <div class="pair">${label('计划日期',dayField('date',itemDate,!d.live||!item))}${label('截止日期',dayField('due',item?.due||'',false))}</div>
  <div class="pair">${label(scheduled?'开始时间':'开始时间（选填）',input('time',slot?.start||(!d.live&&item?.time||''),'type="time" '+(scheduled?'required':'')))}${label('预计分钟',input('minutes',minutes,`type="number" ${optional?'':'required'} min="1" max="${Math.max(720,minutes)}"`))}</div>
  <div class="pair">${label('任务状态',stageSelect(item?.state||'待办'))}${label('优先级',choices('priority',priorities,String(item?.priority??2)))}</div>
  ${label('说明',`<textarea name="note" rows="3" maxlength="2500">${h(initialNote)}</textarea>`)}
  ${finishForm(src?'确认创建':item?'保存':'添加任务')}</form>`);
}
function findGap(minutes,date,slotId){
 const slots=periods(date).filter(s=>s.id!==slotId&&s.busy!==false);
 let cursor=540;
 for(const s of slots){
   if(cursor+minutes<=num(s.start))break;
   cursor=Math.max(cursor,num(s.end));
 }
 return cursor+minutes<=1260?clock(cursor):'';
}
function placement(id,slotId=''){
 const item=task(id);
 const slot=appointment(item,slotId),when=slot?.date||displayDay(item)||day,minutes=slot?slotMinutes(slot):item.minutes;
 const durationLabel=slot?'本时段':estimate(item)?'本次安排':'任务未估时，本次安排';
 open(slot?'调整日程':'加入日程',()=>`<form data-form="slot" data-id="${id}" data-slot="${h(slot?.id)}" data-minutes="${minutes}">
   <h3>${h(item.title)}</h3><p>${durationLabel} ${minutes} 分钟${item.due?'，截止日仍为 '+date(item.due):''}。</p>
   <div class="pair">${label('安排日期',dayField('date',when))}${label('开始时间',input('time',slot?.start||findGap(minutes,when),'type="time" required autofocus'))}</div>
   ${btn('gap','找空档',id,'sublink','clock')}${slot?btn('unslot','移出日程',id,'sublink'):''}
   ${finishForm('确定安排')}</form>`);
}
function noteForm(id,pid,bookId){
 const item=material(id);
 open(item?'编辑笔记':'添加笔记',()=>`<form data-form="note" data-id="${id||''}" data-book-id="${h(bookId)}">
   ${label('笔记名称',input('title',item?.title||'','required autofocus maxlength="120"'))}
   ${label('所属项目',projectSelect(item?.projectId??pid??''))}
   ${label('正文',`<textarea name="body" rows="7" required maxlength="8000">${h(item?.body||'')}</textarea>`)}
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
   projects:['项目',()=>projectRows(d.projects)+sub('目标与规划')+refs(d.goals,'goal')],
   notes:['笔记',()=>btn('new-note','添加笔记','','primary','plus')+refs(notes(),'material',x=>pinned(x)?'置顶':shortDate(x.date))],
   books:['书架',()=>refs(d.books,'material',x=>readingPosition(x)+' 页')],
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
  case 'status':return statusMenu(id);
  case 'change-state':changeStatus(item,value,true);break;
  case 'toggle':return toggle(id);
  case 'task':return detailTask(id);
  case 'event':return slotDetail(id);
  case 'project':return detailProject(id);
  case 'goal':return open(d.goals.find(g=>g.id===id).title,()=>refs(d.plans.filter(p=>p.goalId===id),'plan',()=> '规划'));
  case 'plan':return open(d.plans.find(p=>p.id===id).title,()=>projectRows(d.projects.filter(p=>p.planId===id)));
  case 'material':return detailMaterial(id);
  case 'add':return taskForm('',id||scope);
  case 'schedule':return taskForm('',scope,'',true);
  case 'edit':return taskForm(id,'','',false,trail.at(-1)?.slotId);
  case 'from':return taskForm('','',id);
  case 'new-note':return noteForm('',id,trail.at(-1)?.bookId);
  case 'edit-note':return noteForm(id);
  case 'slot':return placement(id,trail.at(-1)?.slotId);
  case 'unslot':return dialogDraft.leave(()=>{
   reserve(item,button.closest('form').dataset.slot,'','');back();render();
  });
  case 'gap':{
   const form=button.closest('form'),gap=findGap(Number(form.dataset.minutes),form.elements.namedItem('date').value,form.dataset.slot);
   form.querySelector('.error').textContent=gap?'':'当天 09:00 至 21:00 没有足够的连续空档。';
   if(gap)form.elements.namedItem('time').value=gap;
   break;
  }
  case 'promote':first(item.projectId).nextId=id;refresh();break;
  case 'timer':return startFocus(id);
  case 'replace':timer=null;return startFocus(id);
  case 'pause':
   if(timer.from){timer.accumulated=elapsed();timer.from=0;}else timer.from=Date.now();
   d.live?.timer(timer.from?'start':'stop',timer.id);
   render();break;
  case 'end':
   if(timer.from)d.live?.timer('stop',timer.id);
   notify('本次专注 '+duration(Math.floor(elapsed()/1000)));timer=null;focus='';render();break;
  case 'read':{
   const o=material(id);
   open('更新阅读页码',()=>`<form data-form="reading" data-id="${id}"><h3>${h(o.title)}</h3>
    ${label('读到第几页'+(o.pages?'（共 '+o.pages+' 页）':''),input('page',o.page,`type="number" min="0" ${o.pages?'max="'+o.pages+'"':''} required autofocus`))}${finishForm('保存')}</form>`);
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
  case 'undo':if(undo){const fn=undo;undo=null;notify(fn()===false?'记录已变化，未撤销':'已撤销');}break;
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
});
root.addEventListener('change',ev=>{if(ev.target.name==='order'){order=ev.target.value;render();root.querySelector('.taskrows').scrollTop=0;root.querySelector('[name=order]').focus({preventScroll:true});}});
dialog.addEventListener('input',ev=>{
 if(ev.target.name==='query'){
  query=ev.target.value;dialog.querySelector('#results').innerHTML=searchResults();
 }else if(ev.target.form)ev.target.form.querySelector('.error').textContent='';
});
dialog.addEventListener('change',ev=>{
 const {stateId}=ev.target.dataset;
 if(!stateId)return;
 changeStatus(task(stateId),ev.target.value);
 dialog.querySelector('.status-select')?.focus({preventScroll:true});
});
dialog.addEventListener('submit',ev=>{
 ev.preventDefault();
 const form=ev.target,{form:kind,id,source}=form.dataset,values=Object.fromEntries(new FormData(form));
 const issue=message=>{const hint=form.querySelector('.error');hint.textContent=message;hint.scrollIntoView({block:'nearest'});};
 if('title' in values&&!values.title.trim())return issue('请填写名称。');
 if(kind==='reading'){
  material(id).page=Number(values.page);render();back();return;
 }
 if(kind==='note'){
  if(!values.body.trim())return issue('请填写笔记内容。');
  const n=material(id)||{id:d.live?crypto.randomUUID():'n-local-'+(++privateSeq),date:d.today};
  Object.assign(n,{title:values.title.trim(),body:values.body,projectId:values.projectId});
  if(!d.live)n.date=d.today;
  if(!id&&d.live&&form.dataset.bookId)n.bookId=form.dataset.bookId;
  if(!id)d.notes.unshift(n);
  render();back();return;
 }
 const existing=task(id),slotId=form.dataset.slot,len=Number(kind==='slot'?form.dataset.minutes:values.minutes);
 const original=slotId&&appointment(existing,slotId);
 if((id&&!existing)||(slotId&&!original))return issue('任务或时段已变更，请重新打开。');
 // Existing overlaps have already been confirmed. Editing only the title or
 // notes must not cause a second conflict check on an unchanged appointment.
 const sameTime=original&&original.date===values.date&&original.start===values.time&&slotMinutes(original)===len;
 if(values.time&&!sameTime){
  if(!values.date)return issue('请先选择安排日期。');
  if(!len)return issue('请填写日程时长。');
  const msg=moves.issue(values.date,values.time,len,slotId);
  if(msg)return issue(msg);
 }
 if(kind==='slot'){
  if(!d.live)existing.date=values.date;
  reserve(existing,slotId,values.date,values.time,len);d.sync();
  day=values.date;focus=existing.id;render();back();return;
 }
 const t=existing||d.addTask(values.title,values.projectId,values.date);
 Object.assign(t,{title:values.title.trim(),due:values.due,
  priority:Number(values.priority),projectId:values.projectId,note:values.note});
 if(d.live){
   const planFrom=form.elements.namedItem('date').defaultValue;
   if(existing&&values.date!==planFrom)Object.assign(t,{planFrom,planDate:values.date});
   if(!existing||len!==Number(form.elements.namedItem('minutes').defaultValue))t.estimate=len;
 }else t.date=values.date;
 if(!d.live||!existing||!slotId||t.slotId===slotId)t.minutes=len;
 updateStatus(t,values.state);
 reserve(t,slotId,values.date,values.time,len);
 if(source){
   const src=material(source);src.link=t.id;
   if(d.feedback.includes(src)){src.taskId=t.id;src.status=t.done?'待验证':'跟进中'}
 }
 d.sync();day=values.date||day;focus=t.id;scope='';tab=t.done?'done':'open';
 render();back();
 if(!dialog.open){
   root.querySelector('[data-record="'+focus+'"]')?.scrollIntoView({block:'nearest'});
   notify(existing?'任务已更新':'已添加任务');
 }
});

const moves=dailyDrag({root,dialog,d,day:()=>day,periods,render,refresh,notify,h,open,back,manual:()=>{order='default'}});
d.live?.attach({render,day:()=>day,setDay:next=>{day=next},focus:restoreFocus,notify,closeProject:close});
render();
