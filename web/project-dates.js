import {I,h,shift,active} from './ui.js';
import {canArrange} from './task-state.js';
import {statusMark} from './work-status.js';
import {projectAppointments} from './project-schedule.js';

const short=day=>Number(day.slice(5,7))+'/'+Number(day.slice(8));
const days=(a,b)=>(Date.parse(b)-Date.parse(a))/86400000;

// A plan can have either endpoint, both, or neither. Appointments contribute
// their own dates to the axis but never supply a missing start or deadline.
function planRows(p,graph,appointments){
  const byOwner=new Map();
  for(const entry of appointments){
    if(!byOwner.has(entry.owner.id))byOwner.set(entry.owner.id,[]);
    byOwner.get(entry.owner.id).push(entry);
  }
  function plan(item,row,step){
    const slots=step?[]:byOwner.get(item.id)||[];
    const next=slots[0]?.slot;
    const dates=[item.start,item.due,next?.day,slots.at(-1)?.slot.day].filter(Boolean).sort();
    const time=next&&next.day===dates[0]?next.time:'';
    return {item,row,step,slots,first:dates[0],last:dates.at(-1),time};
  }
  const project=plan(p);
  const rows=graph.rows.map(r=>plan(r.task,r));
  for(const m of p.details.milestones||[])rows.push(plan(m,null,true));
  const dated=rows.filter(r=>r.first).sort((a,b)=>a.first.localeCompare(b.first)||a.time.localeCompare(b.time));
  if(project.first)dated.unshift(project);
  return {dated,undated:rows.filter(r=>!r.first)};
}

// Size the ruler by elapsed calendar days, not by the number of events.
// A long project still needs at most five labels and no per-day cells.
function ruler(rows,today){
  let first=rows[0].first,last=rows[0].last;
  for(const row of rows){
    if(row.first<first)first=row.first;
    if(row.last>last)last=row.last;
  }
  const span=days(first,last);
  const x=day=>(span?days(first,day)*100/span:50)+'%';
  const label=day=>span>365*5?day.slice(0,4):span>=365?day.slice(0,7).replace('-','/'):short(day);
  const year=first.slice(0,4)===last.slice(0,4)?first.slice(0,4)+' 年':first.slice(0,4)+' 至 '+last.slice(0,4);
  const ticks=Array.from({length:Math.min(5,span+1)},(_,i)=>shift(first,span>4?Math.round(i*span/4):i));
  const current=today>=first&&today<=last;
  const head=`<div class="pdt-head"><div class="pdt-year">${year}
    ${current?`<a href="#calendar/day/${today}" title="${today}">今天 ${short(today)}</a>`:''}</div>
    <div class="pdt-scale">${ticks.map(day=>`<a style="left:${x(day)}" data-pdt-day="${day}"
      href="#calendar/day/${day}" title="${day}" aria-label="查看日历 · ${day}">${label(day)}</a>`).join('')}</div></div>`;
  const guide=`<div class="pdt-guides" aria-hidden="true">
    ${current?`<i class="pdt-today" style="left:${x(today)}"></i>`:''}<i class="pdt-pointer" hidden></i></div>`;
  return {first,last,x,head,guide};
}

function track({item:{start,due},slots,step},axis){
  const at=day=>'left:'+axis.x(day);
  const bar=start&&due?`<i class="pdt-range" style="${at(start)};right:calc(100% - ${axis.x(due)})"></i>`:'';
  const point=(day,cls)=>day?`<i class="pdt-${cls}" style="${at(day)}"></i>`:'';
  // A dot marks a day with bookings. Each actual booking has a separate
  // calendar link and edit target below, even if several start together.
  const booked=[...new Set(slots.map(e=>e.slot.day))].map(day=>point(day,'booked')).join('');
  return `<div class="pdt-track" aria-hidden="true">${bar}${point(start,'start')}${point(due,step?'diamond':'due')}${booked}</div>`;
}

function dates({item,step,slots},p,dayLabel,today,mark){
  const {start,due}=item;
  if(!start&&!due&&slots.length)return '';
  const title=[start&&'开始 '+start,due&&'截止 '+due].filter(Boolean).join('，');
  const late=!mark&&due&&due<today&&(step?!item.completed:active(item));
  const time=d=>`<time datetime="${d}" data-pdt-day="${d}"${late&&d===due?' class="pdt-late"':''}>${dayLabel(d)}</time>`;
  const text=start&&due?start===due?time(due)+' 当日':time(start)+' 至 '+time(due):
    start?time(start)+' 开始':due?time(due)+(step||mark?'':' 截止'):'设日期';
  const canEdit=step?active(p)&&!item.completed:canArrange(item);
  if(!canEdit)return title?`<span title="${title}">${text}</span>`:'';
  const edit=step?`data-do="msedit" data-id="${h(p.id)}" data-step="${h(item.id)}"`:
    `data-do="edit" data-id="${h(item.id)}"`;
  const hint=h('调整'+(step?'里程碑':'日期')+' · '+item.title+(title?' · '+title:''));
  return `<button type="button" class="pdt-dates" ${edit} aria-label="${hint}" title="${hint}">${text}</button>`;
}

function appointment({owner,slot,past},dayLabel){
  const {day,time,minutes}=slot;
  const label=h(day+' '+time+' · '+minutes+' 分钟 · '+owner.title);
  const edit=canArrange(owner)?`<button type="button" data-do="slotedit" data-id="${h(slot.id)}"
    title="调整时段 · ${label}" aria-label="调整时段 · ${label}">${I('edit',13)}</button>`:'';
  return `<span class="pdt-slot${past?' pdt-past':''}" data-slot-id="${h(slot.id)}" data-pdt-day="${day}">
    <a href="#calendar/day/${day}" title="${label}" aria-label="查看日历 · ${label}">${I('clock',12)}${dayLabel(day)} ${h(time)}<span>${h(minutes)} 分</span></a>${edit}</span>`;
}

function renderRow(entry,p,s,axis,taskControls){
  const {item,row,step,slots}=entry;
  const mark=row?statusMark(s,item,'due'):'';
  const dayLabel=day=>day.startsWith(s.today.slice(0,4))?short(day):day.slice(0,4)+'/'+short(day);
  const add=!step&&canArrange(item)?`<button type="button" class="pdt-add" data-do="schedule" data-id="${h(item.id)}"
    title="安排时段 · ${h(item.title)}" aria-label="安排时段 · ${h(item.title)}">${I('calendar',14)}安排</button>`:'';
  let attrs,heading;
  if(row){
    const {round,name,relation,status,result}=taskControls(s,row);
    attrs=`class="pdt-row pf-task${row.done?' completed':''}${row.blocked?' pf-wait':''}"
      data-item="${h(item.id)}" data-state="${h(item.state)}"`;
    heading=`<div class="pdt-name">${round}${name}</div><div class="pdt-actions">${status}${relation}${result}${add}</div>`;
  }else if(step){
    attrs=`class="pdt-row pdt-step${item.completed?' pdt-met':''}" data-milestone="${h(item.id)}"`;
    heading=`<div class="pdt-name">${I(item.completed?'check':'flag',15)}<span title="${h(item.title)}">${h(item.title)}</span></div>
      <div class="pdt-actions">里程碑${item.completed?' · 已验收':''}</div>`;
  }else{
    attrs='class="pdt-row pdt-project"';
    heading=`<div class="pdt-name">${I('project',15)}${item.start||item.due?'项目周期':'项目时段'}${add}</div>`;
  }
  return `<div ${attrs}><div class="pdt-heading">${heading}</div>
    <div class="pdt-plan">${axis?track(entry,axis):''}<div class="pdt-times">
      ${dates(entry,p,dayLabel,s.today,mark)}${mark}${slots.map(e=>appointment(e,dayLabel)).join('')}</div></div></div>`;
}

export function projectDates(s,p,graph,model,taskControls){
  if(p.details.private||p.details.trashedAt)return '';
  const {dated,undated}=planRows(p,graph,model?.appointments??projectAppointments(s,p));
  const axis=dated.length?ruler(dated,s.today):null;
  const chart=axis?`<div class="pdt-chart" data-start="${axis.first}" data-end="${axis.last}">
    ${axis.guide}${axis.head}${dated.map(r=>renderRow(r,p,s,axis,taskControls)).join('')}</div>`:'';
  const rest=undated.length?`<div class="pdt-undated"><div class="pdt-section">未定日期 · ${undated.length}</div>
    ${undated.map(r=>renderRow(r,p,s,null,taskControls)).join('')}</div>`:'';
  const empty=active(p)?`<button type="button" class="pdt-empty" data-do="edit" data-id="${h(p.id)}">${I('calendar',14)}设置项目日期</button>`:'暂无排期';
  return `<div class="project-dates"><div class="pdt-scroll" role="region" aria-label="项目排期" tabindex="0">
    ${chart||empty}${rest}</div></div>`;
}

const scrollByView=new WeakMap();
export function bindProjectDates(app,root){
  const list=root.querySelector('.pdt-scroll');
  if(!list)return;
  const view=app.v;
  list.scrollTop=scrollByView.get(view)||0;
  list.onscroll=()=>scrollByView.set(view,list.scrollTop);
  const chart=list.querySelector('.pdt-chart');
  if(!chart)return;
  const {start,end}=chart.dataset,span=days(start,end),cursor=chart.querySelector('.pdt-pointer');
  function point(target){
    const targetDay=target?.closest?.('[data-pdt-day]')||target?.closest?.('.pdt-dates')?.querySelector('time');
    const day=targetDay?.dataset.pdtDay;
    cursor.hidden=!day;
    if(day)cursor.style.left=(span?days(start,day)*100/span:50)+'%';
  }
  chart.addEventListener('focusin',e=>point(e.target));
  chart.addEventListener('focusout',e=>point(e.relatedTarget));
  chart.onpointerover=e=>point(e.target);
  chart.onpointerleave=()=>point(chart.querySelector(':focus-visible'));
}
