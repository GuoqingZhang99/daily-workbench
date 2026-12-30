import {art} from './desk-icons.js';
import {taskWindow,windowControls,bindTaskWindow} from './atlas-task-window.js';
import {digestWindow,bindDigestWindow} from './digest-window.js';
import {active,fmt,h,labels,monday,names,option,projectInfo,shift,week} from './ui.js';
import {opening,pref,writePref} from './workspace.js';
import {measureDay,plannerContext} from './planner.js';
import {manualOrder} from './desk-drag.js';
import {sortDeskTasks} from './desk-sort.js';
import {bindPointerDrag} from './drag-pointer.js';
import {stages,stageLabel as stage,flagsOf as marked,stageOf,taskStep,canArrange} from './task-state.js';

const title={tasks:'任务',projects:'项目进展',notes:'最近记录',agenda:'日程',feedback:'反馈',books:'继续阅读'};
const routes={tasks:'tasks',projects:'projects',notes:'records/cards',agenda:'calendar/planner',feedback:'feedback',books:'records'};
const priorityFilters={all:'全部标记',important:'重要',urgent:'紧急',both:'两者皆是'};
const sorts={rank:'原顺序',project:'项目 · 升序','project-desc':'项目 · 降序',status:'状态 · 升序','status-desc':'状态 · 降序',time:'开始时间',priority:'优先级',due:'截止日'};
const statusOrder=['open','doing','question','waiting','backlog','done','cancelled'];
function columnSorter(key,order){
  const label=key==='project'?'项目':'状态';
  const direction=order===key?'ascending':order===key+'-desc'?'descending':'none';
  const next=direction==='none'?'升序':direction==='ascending'?'降序':'恢复原顺序';
  const info=key==='project'?'按中文项目名称排列，独立任务始终在最后':statusOrder.map(code=>stages[code]).join('、');
  return `<span class="ah-sort-cell ${key==='status'?'ah-stage':''}" role="columnheader" aria-sort="${direction}">
    <button type="button" data-atlas="sort:${key}" aria-label="${label}排序，点击${next}" title="${info}。点击${next}">
      ${label}<svg width="11" height="14" viewBox="0 0 11 14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M2 5l3.5-3L9 5"/><path d="M2 9l3.5 3L9 9"/></svg>
    </button></span>`;
}
const variant=v=>['digest','daily'].includes(v.id)?v.id:'atlas';
const setting=mode=>mode+'.home.v1';
function defaults(mode){
  const rows={
    atlas:{tasks:9,projects:5,notes:5,agenda:9,feedback:5,books:4},
    digest:{tasks:8,projects:4,notes:5,agenda:9,feedback:3,books:4},
    daily:{tasks:12,projects:4,notes:4,agenda:9,feedback:4,books:4}
  };
  return {left:['tasks','projects','notes'],right:['agenda','feedback','books'],hidden:[],ratio:mode==='digest'?58:61,rows:rows[mode]};
}
const displayable=t=>!!t&&!t.archived&&!t.details?.private&&!t.details?.trashedAt;
const digestRank=t=>['doing','open','question','waiting','backlog'].indexOf(stageOf(t));
const digestUngrouped=date=>'digest.ungrouped.'+date;
const digestMixed=rows=>rows.some((t,i)=>i>0&&digestRank(t)<digestRank(rows[i-1]));
const smallDate=day=>day?day.slice(5).replace('-','/'):'';
const span=minutes=>!minutes?'0 分钟':minutes<60?minutes+' 分钟':Math.floor(minutes/60)+' 小时'+(minutes%60?' '+minutes%60+' 分':'');
const minute=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
const clock=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
const colors=['#795cca','#25856d','#bf762c','#4178bd','#b85f81','#4b77a0','#897441','#5b9376','#9772c1','#278a96','#bd7754','#716e9e'];
const symbols=['bolt','folder','book','life','records','goal','nav','tag'];
const count=n=>`<small class="ah-count">${n}</small>`;
const meter=(n,m)=>`<progress value="${n}" max="${m||1}" aria-label="完成 ${n} / ${m}"></progress>`;
const jump=(route,name,glyph='')=>`<a class="ah-jump" href="#${h(route)}">${h(name)}${glyph?art(glyph,14):''}</a>`;
const action=(op,id,body,cls='',hint='',extra='')=>`<button type="button" class="${cls}" data-do="${op}" data-id="${h(id)}"${hint?' title="'+h(hint)+'" aria-label="'+h(hint)+'"':''}${extra}>${body}</button>`;
const icon=(op,id,glyph,hint,cls='')=>action(op,id,art(glyph,15),'ah-icon '+cls,hint);
const control=(key,glyph,hint,cls='')=>`<button class="ah-icon ${cls}" type="button" data-atlas="${key}" title="${h(hint)}" aria-label="${h(hint)}">${art(glyph,15)}</button>`;
const narrow=value=>`<span class="ah-cut">${h(value)}</span>`;
const empty=(text,extra='')=>`<div class="ah-empty">${h(text)} ${extra}</div>`;
const within=(n,min,max,base)=>Number.isInteger(n)?Math.max(min,Math.min(max,n)):base;
function preferences(s,mode){
  const saved=pref(s,setting(mode),null);
  const cfg=defaults(mode);
  if(!Array.isArray(saved?.left)||!Array.isArray(saved.right))return cfg;
  const keys=[...saved.left,...saved.right];
  if(keys.length!==Object.keys(title).length||new Set(keys).size!==keys.length||keys.some(k=>!Object.hasOwn(title,k)))return cfg;
  const hidden=Array.isArray(saved.hidden)?saved.hidden.filter(k=>keys.includes(k)):[];
  for(const side of ['left','right'])if(!saved[side].some(k=>!hidden.includes(k)))return cfg;
  for(const k of keys)cfg.rows[k]=within(saved.rows?.[k],2,24,cfg.rows[k]);
  return {...cfg,left:saved.left,right:saved.right,ratio:within(saved.ratio,51,66,61),hidden};
}
function filterTask(t,filters){
  if(filters.project&&(t.parent||'independent')!==filters.project)return false;
  const flags=marked(t);
  return !filters.mark||filters.mark==='all'||(filters.mark==='both'?flags.important&&flags.urgent:flags[filters.mark]);
}
// A task can be on the weekly plan and several daily plans at once. Keep
// one task id, and prefer the actual scheduled day over plan and due dates.
function weekEntries(s,date){
  const first=monday(date),next=shift(first,7),dates=new Map(),weekOnly=new Set(),times=new Map();
  const inWeek=day=>day&&day>=first&&day<next;
  const put=(id,d)=>{if(!dates.has(id)||dates.get(id)>d)dates.set(id,d)};
  for(const c of s.commitments){
    if(!c.active||!inWeek(c.first))continue;
    if(c.unit==='day')put(c.target,c.first);
    if(c.unit==='week')weekOnly.add(c.target);
  }
  for(const slot of s.activeSlots){
    if(!inWeek(slot.day))continue;
    const prev=times.get(slot.target);
    if(!prev||slot.day+slot.time<prev.day+prev.time)times.set(slot.target,slot);
  }
  const entries=new Map();
  for(const task of s.byKind.task){
    if(!displayable(task)||task.state==='cancelled')continue;
    const slot=times.get(task.id);
    const day=slot?.day||dates.get(task.id)||(inWeek(task.due)?task.due:'');
    if(day||weekOnly.has(task.id))entries.set(task.id,{task,day,slot});
  }
  return entries;
}
function model(s,v){
  const mode=variant(v),daily=mode==='daily',digest=mode==='digest';
  const day=opening(s,v),cfg=preferences(s,mode),filters={...v.atlasFilters};
  const projects=s.byKind.project.filter(p=>displayable(p)&&active(p));
  if(filters.project&&filters.project!=='independent'&&!projects.some(p=>p.id===filters.project))delete filters.project;
  const projectIndex=new Map([...projects].sort((a,b)=>String(a.created||'').localeCompare(String(b.created||''))).map((p,i)=>[p.id,i]));
  const linked=new Map();
  for(const edge of s.edges){
    if(edge.role!=='related')continue;
    const src=s.map.get(edge.src),dst=s.map.get(edge.dst);
    if(!displayable(src)||!displayable(dst))continue;
    if(src.kind==='project'&&!linked.has(dst.id))linked.set(dst.id,src);
    if(dst.kind==='project'&&!linked.has(src.id))linked.set(src.id,dst);
  }
  const followups=new Map();
  for(const edge of s.edges){
    if(edge.role!=='responds')continue;
    const origin=s.map.get(edge.src),target=s.map.get(edge.dst);
    if(!displayable(origin)||!displayable(target))continue;
    const response=origin.kind==='task'?origin:target,feedback=origin.kind==='feedback'?origin:target;
    if(response.kind!=='task'||feedback.kind!=='feedback'||response.state==='cancelled')continue;
    if(!followups.has(feedback.id)||active(response))followups.set(feedback.id,response);
    const p=s.map.get(response.parent);
    if(!linked.has(feedback.id)&&displayable(p)&&p.kind==='project')linked.set(feedback.id,p);
  }
  function owner(item){
    if(!displayable(item))return null;
    if(item.kind==='project')return item;
    const p=s.map.get(item.parent);
    if(displayable(p)&&p.kind==='project')return p;
    return item.kind==='task'?null:linked.get(item.id);
  }
  const color=item=>colors[(projectIndex.get(owner(item)?.id)??3)%colors.length];
  const overlay=!s.demo&&v.google?.enabled===true&&(!v.google.mode||v.google.mode==='live');
  const occupied=plannerContext(s,overlay?v.google:null).plannerCalendar?.visible||s.activeSlots;
  const slots=occupied.filter(o=>o.day===day.d&&(o.google||displayable(s.map.get(o.target))))
    .sort((a,b)=>a.time.localeCompare(b.time)||b.minutes-a.minutes);
  const scheduled=new Map();
  for(const row of slots)if(!row.google&&!scheduled.has(row.target))scheduled.set(row.target,row);
  const valid=t=>displayable(t)&&t.kind==='task';
  const groups=[['pending','待办',day.open],['done','已完成',day.done],['late','逾期',day.late]]
    .map(([key,label,list])=>[key,label,list.filter(t=>valid(t)&&filterTask(t,filters))]);
  const weekly=daily?weekEntries(s,day.d):new Map();
  if(daily)groups.push(['week','本周',[...weekly.values()].map(e=>e.task).filter(t=>filterTask(t,filters))]);
  const group=v.taskGroup==='open'?'pending':v.taskGroup;
  const [tab,,matching]=groups.find(([key])=>key===group)||groups[0];
  // Manual order outranks the initial defaults. A later explicit sort wins
  // until the user drags again. Equal keys keep their previous row order.
  if(daily&&!filters.sort)matching.sort((a,b)=>b.priority-a.priority);
  let tasks=manualOrder(s,'tasks',matching,v);
  const moved=tasks.some((item,i)=>item.id!==matching[i].id);
  const order=filters.sort||(daily&&!moved?'priority':'rank');
  const byStart=t=>tab==='week'?(weekly.get(t.id).day||'z')+(weekly.get(t.id).slot?.time||'99'):(scheduled.get(t.id)?.time||'99');
  if(order==='time')tasks.sort((a,b)=>byStart(a).localeCompare(byStart(b)));
  if(filters.sort==='priority')tasks.sort((a,b)=>b.priority-a.priority);
  if(order==='due')tasks.sort((a,b)=>(a.due||'z').localeCompare(b.due||'z'));
  const [column,reverse]=order.split('-');
  if(column==='project'||column==='status')tasks=sortDeskTasks(s,v,tasks,{order:column==='project'?'project':'state',desc:!!reverse});
  const chosen=[...day.chosen].filter(id=>valid(s.map.get(id)));
  const actual=new Set(day.done.filter(valid).map(t=>t.id));
  const done=chosen.filter(id=>actual.has(id)).length;
  const savedPins=pref(s,'home.notePins',[]);
  const pins=new Set(Array.isArray(savedPins)?savedPins:[]);
  const notes=manualOrder(s,'notes',s.items.filter(t=>displayable(t)&&['note','life'].includes(t.kind)),v)
    .sort((a,b)=>Number(pins.has(b.id))-Number(pins.has(a.id)));
  const feedback=s.byKind.feedback.filter(t=>displayable(t)&&active(t))
    .sort((a,b)=>(a.details.checkOn||'z').localeCompare(b.details.checkOn||'z'));
  const books=s.byKind.book.filter(t=>displayable(t)&&active(t)).sort((a,b)=>Number(b.state==='reading')-Number(a.state==='reading'));
  const current=s.map.get(s.busy?.target);
  const focus=day.d===s.today&&displayable(current)?current:null;
  const showFacts=!!v.atlasFacts;
  return {s,v,cfg,filters,day,owner,color,scheduled,groups,tab,chosen,done,focus,overlay,showFacts,
    mode,daily,digest,weekly,order,followups,pins,projectIndex,manualTasks:moved,
    relaxed:daily&&pref(s,'daily.relaxed',false)===true,
    lists:{tasks,projects,notes,agenda:slots,feedback,books}};
}

function heading({s,day,color,daily,relaxed}){
  const date=day.d,first=monday(date),today=date===s.today;
  const datePicker=Array.from({length:7},(_,n)=>{
    const d=shift(first,n),slots=s.activeSlots.filter(o=>o.day===d&&displayable(s.map.get(o.target)));
    const chosen=s.commitments.filter(c=>c.unit==='day'&&c.active&&c.first===d&&displayable(s.map.get(c.target)));
    const hues=[...new Set([...slots,...chosen].map(r=>color(s.map.get(r.target))))].slice(0,3);
    const assigned=new Set([...slots,...chosen].map(o=>o.target));
    const due=daily?s.byKind.task.filter(t=>active(t)&&displayable(t)&&(assigned.has(t.id)||t.due===d)).length:0;
    return `<button type="button" data-do="date" data-id="${d}" aria-pressed="${d===date}"
        title="${d}　${chosen.length} 项计划，${slots.length} 个本地时段">
      <span>${week(d)}</span><b>${Number(d.slice(-2))}</b>
      ${daily?`<small>${due?due+' 项待办':'无待办'}</small>`:''}
      <span class="ah-dots">${hues.map(c=>`<i style="--ah-tone:${c}"></i>`).join('')}</span></button>`;
  }).join('');
  return `<header class="ah-head"><h1>${today?'今天':fmt(date)}</h1>
    <span>${today?fmt(date)+'，':''}星期${week(date).slice(-1)}</span>
    ${icon('prev','','chevron','前一天','ah-prev')}${icon('next','','chevron','后一天')}
    ${today?'':action('today','home','回今天','ah-return')}
    <div class="ah-tools">${daily?control('density','settings',relaxed?'切换紧凑行距':'切换舒展行距','ah-outlined'):
      control('layout','settings','调整分区布局','ah-outlined')+icon('appearance','','theme','外观','ah-outlined ah-theme')}
      ${action('create','task',art('plus',15)+'<span>添加任务</span>','ah-primary','添加任务')}</div>
    </header><div class="ah-week" role="group" aria-label="本周计划">${datePicker}</div>`;
}
function minuteNow(zone){
  const local=new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:zone}).format(new Date());
  return minute(local);
}
function timeline(m){
  const list=m.lists.agenda.filter(t=>t.busy!==false);
  const {busy,overlap}=measureDay(list);
  const now=minuteNow(m.s.zone);
  const hour=m.day.d===m.s.today?Math.floor(now/60):12;
  const start=Math.min(480,hour*60,...list.map(t=>Math.floor(minute(t.time)/60)*60));
  const end=Math.max(1260,(hour+1)*60,...list.map(t=>Math.ceil((minute(t.time)+t.minutes)/60)*60));
  const pos=n=>100*(n-start)/(end-start),hours=(end-start)/60;
  const ticks=Array.from({length:hours+1},(_,i)=>`<i>${i%(hours>15?3:2)===0?String(start/60+i).padStart(2,'0'):''}</i>`).join('');
  return `<a href="#calendar/planner" class="ah-ruler" data-start="${start}" data-end="${end}" aria-label="查看日历排期，已排 ${span(busy)}">
    <span>${art('clock',14)} 已排 ${span(busy)}</span>
    <span class="ah-track"><span class="ah-ticks">${ticks}</span>
      ${list.map(o=>{
        const t=m.s.map.get(o.target);
        const tone=o.google?'#6084b9':t.state==='done'?'#a5b0c3':m.color(t);
        return `<i style="left:${pos(minute(o.time))}%;width:${o.minutes*100/(end-start)}%;--ah-tone:${tone}" class="ah-slice"></i>`;
      }).join('')}
      ${m.day.d===m.s.today?`<i class="ah-needle" style="left:${pos(now)}%" ${now<start||now>=end?'hidden':''}></i>`:''}
    </span>
    ${overlap?`<span class="ah-danger">重叠 ${span(overlap)}</span>`:''}
    ${m.day.d===m.s.today?`<time>${clock(now)}</time>`:''}</a>`;
}

const dot=()=>'<i class="ah-dot"></i>';
const projectChip=p=>p?action('peek',p.id,dot()+narrow(p.title.split(' · ')[0]),'ah-ref',p.title):'<small class="ah-ref">独立</small>';
function inlineTask(m,t,p){
  const slot=m.scheduled.get(t.id),actionable=active(t);
  const note=t.details.summary||'';
  const sources=m.s.edges.filter(e=>e.role==='responds'&&e.dst===t.id)
    .map(e=>m.s.map.get(e.src)).filter(displayable);
  return `<div class="ah-inline" id="ah-step-${h(t.id)}">
    ${note?`<p>${h(note)}</p>`:''}
    <small>${h([t.details.estimate?'预计 '+span(t.details.estimate):'',t.due?'截止 '+fmt(t.due):'未设截止日'].filter(Boolean).join('　'))}</small>
    <div>${action('taskdialog',t.id,art('peek',14)+'任务详情')}
      ${sources.map(f=>action('peek',f.id,art('feedback',14)+'来源反馈','','来源反馈 · '+f.title)).join('')}
      ${slot?action('slotedit',slot.id,art('calendar',14)+'调整时段'):actionable?action('schedule',t.id,art('calendar',14)+'安排时间'):''}
      ${p?action('peek',p.id,art('projects',14)+'查看项目'):''}
      ${actionable&&p&&active(p)&&p.details.nextId!==t.id?action('setnext',t.id,art('flag',14)+'设为下一项'):''}
      ${actionable?action('focusnote',t.id,art('notes',14)+'过程笔记'):''}
    </div></div>`;
}
function scopeChip(p){
  const id=p?.id||'independent',label=p?.title||'独立任务';
  return `<button type="button" class="ah-ref" data-atlas="scope:${h(id)}" title="筛选 · ${h(label)}">${dot()}${narrow(label.split(' · ')[0])}</button>`;
}
function stageButton(t,contents,cls='ah-icon'){
  return action('taskdialog',t.id,contents,cls,'任务状态与操作 · '+t.title,' data-open-stage="1"');
}
function stageCell(t,cls='ah-stage'){
  return action('stage-picker',t.id,h(stage(t)),cls,'切换状态，当前'+stage(t),
    ` aria-haspopup="menu" aria-expanded="false" data-state="${h(t.state)}"`);
}
function taskRow(m,t){
  const {s,tab,scheduled}=m;
  const p=m.owner(t),finished=tab==='done'||t.state==='done',running=s.busy?.target===t.id;
  const attrs=`data-item="${h(t.id)}" data-desk-row="${h(t.id)}"`+(canArrange(t)&&!finished?` data-desk-task="${h(t.id)}"`:'');
  const start=scheduled.get(t.id)?.time;
  const estimate=t.details.estimate?Number(t.details.estimate)+' 分':'';
  const {important,urgent}=marked(t);
  const badges=(important?`<i class="ah-flag" title="重要" role="img" aria-label="重要">${art('flag',13)}</i>`:'')+
    (urgent?`<i class="ah-flash" title="紧急" role="img" aria-label="紧急">${art('bolt',13)}</i>`:'');
  const check=m.daily&&!running&&t.state!=='cancelled'?
    `<button type="button" class="ah-check ${t.priority===3?'ah-high':''}" data-atlas="finish:${h(t.id)}"
      aria-label="${t.state==='done'?'重新打开':'完成'} ${h(t.title)}" aria-pressed="${t.state==='done'}">
      <i>${t.state==='done'?art('check',11):''}</i></button>`:
    finished?`<span class="ah-checked" title="已完成">${art('check',13)}</span>`:
    running?action('taskdialog',t.id,art('timer',16),'ah-check ah-timing','专注计时中 · 打开任务详情') :
    action('toggle',t.id,'<i></i>','ah-check'+(t.state==='doing'?' ah-doing':''),'完成 '+t.title);
  const when=tab==='late'?smallDate(t.due):start||estimate||'未排';
  // Same rule as the live layouts: only a deadline is coloured.
  const overdue=t.due&&!finished&&t.due<s.today,dueToday=t.due===s.today&&!finished;
  const brief=overdue?smallDate(t.due):when;
  const briefTint=overdue?'ah-danger':dueToday?'ah-due-today':'';
  const timer=running?icon('timer',t.id,'stop','结束专注','ah-stop'):
    finished||s.busy?'':icon('timer',t.id,'play','开始专注 · '+t.title);
  const controls=`<span class="ah-flow-actions">${timer}${finished?
    icon('taskdialog',t.id,'more','查看任务详情'):icon('taskmenu',t.id,'more','任务操作 · '+t.title)}</span>`;
  const title=narrow(t.title)+badges;
  if(m.daily){
    const entry=tab==='week'?m.weekly.get(t.id):null;
    const label=finished?'完成':tab==='late'||overdue?'已逾期':entry&&entry.day!==m.day.d?smallDate(entry.day)||'本周':when;
    const runningDot=t.state==='doing'?'<i class="ah-running-dot" title="进行中"></i>':'';
    return `<div ${attrs} class="ah-task ah-line ${finished?'ah-finished':''} ${running?'ah-working':''}" style="--ah-tone:${m.color(t)}">
      ${check}${action('taskdialog',t.id,title+runningDot,'ah-task-title',t.title)}
      ${scopeChip(p)}${stageCell(t,'ah-change-stage')}
      ${action('taskdialog',t.id,h(label),'ah-when '+briefTint,t.due?'截止 '+fmt(t.due):'查看任务日期')}
      <span class="ah-flow-actions">${timer}${stageButton(t,art('more',15))}</span></div>`;
  }
  if(m.digest){
    const expanded=m.v.atlasStep===t.id;
    return `<div ${attrs} class="ah-task ah-flow ${finished?'ah-finished':''} ${t.state==='doing'?'ah-doing':''}" style="--ah-tone:${m.color(t)}">
      ${check}<button type="button" data-atlas="step:${h(t.id)}" class="ah-task-title" title="${h(t.title)}" aria-expanded="${expanded}">${title}</button>
      ${projectChip(p)}${stageCell(t,'ah-flow-state')}<small class="ah-when" title="${t.due?'截止 '+fmt(t.due):'未设置截止日期'}"><span class="${briefTint}">${h(brief)}</span></small>
      ${controls}
      ${expanded?inlineTask(m,t,p):''}
    </div>`;
  }
  return `<div ${attrs} class="ah-task ${finished?'ah-finished':''}" style="--ah-tone:${m.color(t)}">
    ${check}${action('taskdialog',t.id,narrow(t.title)+badges,'ah-task-title',t.title)}
    ${projectChip(p)}${stageCell(t)}
    <small class="ah-when" title="${t.due?'截止 '+fmt(t.due):'未设置截止日期'}">
      <span class="ah-short ${briefTint}">${h(brief)}</span><span class="ah-wide">${h(start||'未排')}</span>
    </small><small class="ah-wide">${h(estimate||'未估')}</small>
    <small class="ah-wide ${overdue?'ah-danger':dueToday?'ah-soon':''}">${h(smallDate(t.due)||'未定')}</small>${controls}</div>`;
}
function capture({v,lists,daily,digest}){
  // app.js owns submission, daily commitments and privacy defaults.
  return `<form id="quick" class="ah-quick">
   ${art('plus',15)}<input name="title" placeholder="添加任务" aria-label="${digest?'快速记录内容':'快速添加当日任务'}" maxlength="240" autocomplete="off" required>
   <select name="kind" aria-label="快速记录类型" ${daily?'hidden':''}>${(daily?['task']:['task','note','life','feedback']).map(k=>option(k,labels[k],v.quickKind||'task')).join('')}</select>
   <select name="context" aria-label="快速记录所属项目">${option('',daily?'独立任务':'独立',v.quickProject)}
    ${lists.projects.map(p=>option(p.id,p.title,v.quickProject)).join('')}</select>
   <button type="submit" aria-label="保存快速记录" title="保存">${art('arrow',14)}</button></form>`;
}
function digestRows(m,rows){
  if(m.tab!=='pending'||m.order!=='rank')return rows.map(t=>taskRow(m,t)).join('');
  if(pref(m.s,digestUngrouped(m.day.d),m.manualTasks&&digestMixed(rows))){
    return `<div class="ah-order-mode">手动顺序<button type="button" data-atlas="regroup">按状态分组</button></div>
      <div class="ah-manual">${rows.map(t=>taskRow(m,t)).join('')}</div>`;
  }
  const groups=[['进行中','running'],['待办','next'],['待澄清','question'],['暂缓','hold'],['以后再做','later']];
  return groups.map(([name,key])=>{
    const list=rows.filter(t=>stage(t)===name);
    if(!list.length)return '';
    return `<div class="ah-flow-group" data-flow="${key}"><i></i>${name==='待办'?'接下来':name} <small>${list.length}</small></div>
      ${list.map(t=>taskRow(m,t)).join('')}`;
  }).join('');
}
function dailySort(m){
  return `<label class="ah-sort" title="任务排序">${art('list',14)}
    <select name="order" aria-label="任务排序">${Object.entries({rank:'排序',project:'项目 ↑','project-desc':'项目 ↓',status:'状态 ↑','status-desc':'状态 ↓',priority:'优先级',time:'时间',due:'截止日'}).map(([k,label])=>option(k,label,m.order)).join('')}</select>
    </label>`;
}
function tasksContent(m,rows,more){
  const {s,v,filters,lists,day,chosen,done}=m;
  const atlas=m.mode==='atlas';
  const scope=m.tab==='pending'?'已列入日计划、已排期或当日到期':
    m.tab==='done'?'当天完成的任务':day.d===s.today?'已逾期且今天未安排':'回到今天查看逾期任务';
  const headerSorted=m.mode==='atlas'&&['project','status'].includes(m.order.split('-')[0]);
  const tags=[filters.project==='independent'?'独立任务':filters.project?lists.projects.find(p=>p.id===filters.project)?.title||'已选项目':'',
    filters.mark&&filters.mark!=='all'?priorityFilters[filters.mark]:'',
    !m.daily&&!headerSorted&&filters.sort&&filters.sort!=='rank'?sorts[filters.sort]:''].filter(Boolean);
  const frozen=s.baselines.some(b=>b.unit==='day'&&b.first===day.d);
  return `<div class="ah-tops">
    <button type="button" class="ah-grabber" data-atlas="layout" ${grab('tasks')} aria-label="调整任务分区"><i></i></button>
    <div class="ah-tabs" role="group" aria-label="任务筛选">
    ${m.groups.map(([key,label,items])=>`<button type="button" data-atlas="tab:${key}" aria-pressed="${key===m.tab}">${label}${count(items.length)}</button>`).join('')}</div>
    ${atlas?`<div class="ah-day-scope"><small>${scope}</small>${jump('tasks','全部任务','top')}</div>`:''}
    <div class="ah-tools">${m.digest?dailySort(m):''}${m.daily?dailySort(m):
      control('filter','settings','任务筛选与排序',tags.length||headerSorted?'ah-filtered':'')+
      (atlas?'':'<a class="ah-icon" href="#tasks" aria-label="全部任务" title="全部任务">'+art('expand',14)+'</a>')}</div></div>
    ${tags.length?`<button type="button" data-atlas="clear" class="ah-reset" title="清除筛选与排序">${art('repeat',13)}${narrow(tags.join('　'))}</button>`:''}
    ${rows.length?m.digest?digestWindow(digestRows(m,rows),rows.length,m.cfg.rows.tasks,v.atlasMore?.tasks):m.daily?`<div class="ah-taskrows">${rows.map(t=>taskRow(m,t)).join('')}</div>`:
      `<div class="ah-task ah-labels" role="row"><span></span><span role="columnheader">任务</span>${columnSorter('project',m.order)}${columnSorter('status',m.order)}
      <span role="columnheader" class="ah-short ah-combined">时刻 / 预计</span><span role="columnheader" class="ah-wide">时刻</span><span role="columnheader" class="ah-wide">预计</span><span role="columnheader" class="ah-wide">截止</span></div>
      ${taskWindow(rows.map(t=>taskRow(m,t)).join(''),rows.length,m.cfg.rows.tasks)}`:empty(tags.length?'没有符合筛选条件的任务':m.tab==='done'?'当日暂无完成记录':m.tab==='late'?'没有逾期任务':m.tab==='week'?'本周暂无已安排任务':'当日暂无待办',
        m.tab==='pending'?action('plan',day.d,'挑选任务','ah-jump'):'')}
    ${m.digest?'':capture(m)}
    ${m.daily?more:`<div class="ah-numbers">${action('plan',day.d,art('today',13)+' 日计划 '+done+'/'+chosen.length,'ah-jump')}
      ${meter(done,chosen.length)}
      ${chosen.length&&!frozen?action('freeze',day.d,'确认计划','ah-jump','',' data-unit="day"'):''}
      ${action('plan',day.d,'调整计划','ah-jump')}${m.mode==='atlas'?windowControls(rows.length,m.cfg.rows.tasks):more}</div>`}`;
}
function projectsContent(m,list){
  if(!list.length)return empty('还没有进行中的项目',action('create','project','新建项目','ah-jump'));
  const labels=m.mode==='atlas'?`<div class="ah-project ah-labels" aria-hidden="true"><span>项目</span><span class="ah-stage">状态</span>
    <span class="ah-wide">下一项</span><span>完成</span><span>进度</span><span>截止</span></div>`:'';
  return labels+list.map(p=>{
    const info=projectInfo(m.s,p);
    const tasks=info.list.filter(t=>!t.details?.private&&!t.details?.trashedAt);
    const n=tasks.filter(t=>t.state==='done').length,total=tasks.length;
    const pct=total?Math.round(100*n/total)+'%':'未拆分';
    const next=m.s.map.get(p.details.nextId);
    const nextName=p.details.nextId&&!displayable(next)?'指定下一项':info.next||'指定下一项';
    const source=info.fact?.source&&m.s.map.get(info.fact.source);
    const record=info.fact&&!info.fact.privateSource&&(!info.fact.source||displayable(source))?info.fact:null;
    const fact=record?.result||'尚未确认进展';
    const idx=m.projectIndex.get(p.id)%symbols.length;
    const expanded=m.showFacts?`<div class="ah-project-facts">
      <p>${h(fact)}</p>
      ${record?`<div class="ah-evidence">${h([record.effective,record.evidence,record.blocker?'阻碍 · '+record.blocker:''].filter(Boolean).join('　'))}${info.changed?'<span class="ah-danger">　依据已变化，待复查</span>':''}</div>`:''}
      <div class="ah-fact-actions">
        ${action('nextstep',p.id,art('arrow',12)+narrow(nextName),'ah-next',nextName+' · 更新下一步')}
        ${record&&source?action('peek',source.id,art('note',13)+'依据','ah-jump',source.title):''}
        ${jump('item/'+p.id,'项目详情','top')}
      </div></div>`:'';
    if(m.mode!=='atlas'){
      const direct=displayable(next)&&next.kind==='task';
      const glyph=m.daily?dot():'<i>'+art(symbols[idx],14)+'</i>';
      const stats=meter(n,total)+'<small>'+n+'/'+total+'</small>';
      return `<div class="ah-project ah-stream-project" data-desk-row="${h(p.id)}" data-project="${h(p.id)}" style="--ah-tone:${m.color(p)}">
        ${action('peek',p.id,glyph+narrow(p.title),'ah-project-name',p.title+' · '+fact)}
        ${action(direct?'taskdialog':'nextstep',direct?next.id:p.id,art('arrow',12)+narrow(nextName),'ah-next',nextName)}
        ${action('progress',p.id,stats,'ah-meter',fact+' · 记录进展')}
      </div>${expanded}`;
    }
    return `<div class="ah-project" data-desk-row="${h(p.id)}" style="--ah-tone:${m.color(p)}" data-project="${h(p.id)}">
      ${action('peek',p.id,'<i>'+art(symbols[idx],14)+'</i>'+narrow(p.title),'ah-project-name',p.title+' · '+fact+' · 下一项 '+nextName)}
      <small class="ah-stage">${h(names[p.state]||p.state)}</small>
      ${action(displayable(next)&&next.kind==='task'?'taskdialog':'nextstep',displayable(next)&&next.kind==='task'?next.id:p.id,narrow(nextName),'ah-wide ah-next',nextName)}
      <small>${n}/${total}</small>
      ${action('progress',p.id,(total?meter(n,total):'')+'<small>'+pct+'</small>','ah-meter',fact+' · 记录进展')}
      <small>${h(smallDate(p.due)||'未定')}</small></div>
      ${expanded}`;
  }).join('');
}
function notesContent(m,rows){
  return rows.map(t=>`<div class="ah-note" data-desk-row="${h(t.id)}" style="--ah-tone:${m.color(t)}">
    ${m.mode==='atlas'?icon('peek',t.id,t.kind==='note'?'note':'life','预览记录'):
      control('pin:'+h(t.id),m.pins.has(t.id)?'pin':t.kind==='life'?'life':'note',m.pins.has(t.id)?'取消置顶 · '+t.title:'置顶 · '+t.title,m.pins.has(t.id)?'ah-pinned':'')}
    ${m.mode==='atlas'?`<a href="#item/${h(t.id)}" class="ah-cut" title="${h(t.title)}">${h(t.title)}</a>`:
      action('peek',t.id,narrow(t.title),'ah-note-title',t.title)}
    ${m.daily?icon('body',t.id,'pencil','编辑正文'):m.owner(t)?projectChip(m.owner(t)):`<small class="ah-ref">${labels[t.kind]}</small>`}
    <small>${h(t.details.on===m.s.today?'今天':smallDate(t.details.on))}</small></div>`).join('')||
    empty('暂无记录',action('create','note','写笔记','ah-jump'));
}
function inboxContent(m,rows){
  return rows.map(t=>{
    const p=m.owner(t),from=t.details.from||'未填来源';
    const label=from+(t.details.checkOn?'，复查 '+fmt(t.details.checkOn):'');
    const follow=m.followups.get(t.id);
    if(m.digest)return `<div class="ah-inbox ah-response" data-desk-row="${h(t.id)}" style="--ah-tone:${m.color(t)}">
      ${action('peek',p?.id||t.id,h([...from][0]),'ah-avatar',p?'项目 '+p.title:from)}
      ${action('peek',t.id,'<span>'+h(t.title)+'</span><small>'+narrow(from)+h(names[t.state])+'　'+h(smallDate(t.details.checkOn||t.details.received))+'</small>','ah-feedback-title',t.title+' · '+label)}
      ${follow?icon('taskdialog',follow.id,'jobs','查看跟进任务 · '+follow.title):icon('decide',t.id,'plus','处理反馈或创建跟进任务')}
    </div>`;
    return `<div class="ah-inbox" data-desk-row="${h(t.id)}" style="--ah-tone:${m.color(t)}">
      ${action('peek',p?.id||t.id,h([...from][0]),'ah-avatar',p?'项目 '+p.title:from)}
      ${action('peek',t.id,'<span>'+h(t.title)+'</span>','ah-feedback-title',t.title+' · '+label)}
      <small class="ah-cut ah-from">${h(from)}</small>
      ${m.daily?action('decide',t.id,h(names[t.state]),'ah-decision','处理反馈'):
        `<small class="${t.state==='inbox'?'ah-pending':''}">${h(names[t.state])}</small>`}</div>`;
  }).join('')||empty('暂无可展示的反馈',action('create','feedback','记录反馈','ah-jump')+
    `<div class="ah-private-note">${art('lock',12)}私密反馈仅在${jump('feedback','收件箱')}查看</div>`);
}
function booksContent(m,rows){
  return rows.map(t=>{
    const p=m.owner(t),d=t.details;
    return `<div class="ah-book" data-desk-row="${h(t.id)}" style="--ah-tone:${m.color(t)}">
      ${icon('peek',p?.id||t.id,'book',p?'项目 '+p.title:'预览 '+t.title,'ah-cover')}
      <a href="#item/${h(t.id)}" title="${h(t.title)}" class="ah-book-link">
        ${narrow(t.title)}<small>${h(d.position||0)} / ${h(d.pages||'未定')} ${h(d.unit||'页')}</small>
        ${d.pages?meter(Number(d.position||0),Number(d.pages)):''}</a>
      ${icon('read',t.id,'plus','记录阅读')}</div>`;
  }).join('')||empty('还没有在读书目',action('create','book','添加书籍','ah-jump'));
}

function focusRow(m,slot){
  const t=m.focus,label=slot?slot.time:'临时';
  return `<div class="ah-event ah-focus" data-live-focus ${slot?`data-slot="${h(slot.id)}" data-desk-slot="${h(slot.id)}"`:'data-temporary'}>
    ${slot?action('slotedit',slot.id,h(label),'ah-jump','查看时段 '+label):'<time>临时</time>'}
    ${action(t.kind==='task'?'taskdialog':'peek',t.id,narrow(t.title)+
      '<small>'+art('timer',13)+' 专注中 <span class="timer-time"></span></small>','ah-event-link','查看 '+t.title)}
  </div>`;
}
function eventRow(m,o,clash=false){
  const external=o.google,t=external?null:m.s.map.get(o.target);
  const start=minute(o.time),end=start+o.minutes;
  const range=o.allDay?'全天':o.time+' – '+clock(end);
  const text=external?(m.v.gShowTitle===true?o.title:'Google 日历'):t.title;
  const hint=external?range+' · Google 只读 · '+(o.busy===false?'空闲':'占用'):range+' · '+text;
  const info=external?'只读':t.state==='done'?'已完成':'';
  const body=m.daily?(external?art('lock',12):'')+narrow(text)+`<small>${clash?'重叠':o.allDay?'全天':o.minutes+' 分'}</small>`:
    narrow(text)+`<small><span class="ah-full-time">${h(range)}　${info||span(o.minutes)}</span><span class="ah-brief-time">${info||clock(end)}</span></small>`;
  return `<div class="ah-event ${t?.state==='done'?'ah-past':''} ${clash?'ah-clash':''}" style="--ah-tone:${external?'#5278ac':m.color(t)}"
    ${external?`data-google-readonly data-desk-locked="${h(o.time)}"`:`data-slot="${h(o.id)}" data-desk-slot="${h(o.id)}"`} data-interval="${start},${end}">
    <time>${o.allDay?'全天':h(o.time)}</time>
    ${external?`<a href="#calendar/planner" class="ah-event-link" title="${h(hint)}">${body}</a>`:
      m.daily&&t.kind==='task'?action('taskdialog',t.id,body,'ah-event-link',hint):
      action('slotedit',o.id,body,'ah-event-link',hint)}</div>`;
}
function agendaContent(m,rows){
  const list=m.lists.agenda;
  const now=minuteNow(m.s.zone);
  const matches=m.focus?list.filter(o=>o.target===m.focus.id):[];
  const bound=matches.find(o=>minute(o.time)<=now&&minute(o.time)+o.minutes>now)||matches[0];
  if(bound&&!rows.includes(bound))rows[rows.length-1]=bound;
  const extra=m.focus&&!bound?focusRow(m,null):'';
  const clashes=new Set();
  if(m.daily){
    let last=null;
    for(const current of list){
      if(current.busy===false)continue;
      if(last&&minute(last.time)+last.minutes>minute(current.time)){
        clashes.add(last);clashes.add(current);
      }
      if(!last||minute(last.time)+last.minutes<minute(current.time)+current.minutes)last=current;
    }
  }
  const body=extra+rows.map(o=>o===bound?focusRow(m,o):eventRow(m,o,clashes.has(o))).join('');
  const agenda=`<div data-desk-agenda="${h(m.day.d)}">${body||empty('还没有安排时段',action('schedule','','安排时间','ah-jump'))}</div>`;
  if(m.daily)return agenda;
  const spent=m.v.daily?.first===m.day.d?m.v.daily.minutes:0;
  return `${agenda}
    <div class="ah-numbers"><span>${art('timer',13)} 投入 ${span(spent||0)}</span>
      ${m.overlay?' <small>Google 只读</small>':''}
      ${jump('calendar/planner','查看日历')}</div>`;
}
const renderers={tasks:tasksContent,projects:projectsContent,agenda:agendaContent,feedback:inboxContent,notes:notesContent,books:booksContent};
const addActions={projects:'project',feedback:'feedback',books:'book',notes:'note'};
const grab=key=>`data-ah-grab="${key}" draggable="true" title="拖动${title[key]}分区，或按 Alt 和方向键移动" aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight Alt+ArrowUp Alt+ArrowDown"`;
function section(m,key){
  const list=['agenda','tasks','notes'].includes(key)?m.lists[key]:manualOrder(m.s,key,m.lists[key],m.v);
  const more=m.v.atlasMore?.[key],folded=m.v.atlasFold?.[key];
  const scrollable=m.mode==='atlas'&&key==='tasks';
  const digestList=m.digest&&key==='tasks';
  const limit=m.cfg.rows[key],subset=scrollable||digestList||more?list:list.slice(0,limit);
  const expandLabel=more?'收起':digestList?'展开全部 '+list.length+' 项':'展开其余 '+(list.length-limit)+' 项';
  const extra=!scrollable&&!folded&&list.length>limit?`<button type="button" class="ah-more" data-atlas="more:${key}" aria-expanded="${!!more}" aria-label="${expandLabel+title[key]}">
    ${more||digestList?expandLabel:'另有 '+(list.length-limit)+' 项'}${art(more?'up':'down',12)}</button>`:'';
  const details=key==='projects'?control('facts','list',m.showFacts?'收起进展与依据':'展开进展与依据',m.showFacts?'ah-filtered':''):'';
  const add=key==='agenda'?icon('schedule','','plus','安排时段'):icon('create',addActions[key],'plus','新建'+(labels[addActions[key]]||''));
  const overlay=key==='agenda'&&m.daily&&!m.s.demo&&['live','hidden'].includes(m.v.google?.mode)?
    action('g-toggle','','Google <i></i>','ah-google','切换 Google 只读日程',` aria-pressed="${m.overlay}"`):'';
  const label=key==='notes'?'最近笔记':key==='feedback'&&m.daily?'未结反馈':title[key];
  const names={projects:'全部项目',feedback:'收件箱',books:'书架',notes:'全部笔记',agenda:'周排期'};
  const full=key==='agenda'||m.mode==='atlas'?`<a class="ah-icon" href="#${routes[key]}" aria-label="查看全部${title[key]}" title="查看全部${title[key]}">${art('top',15)}</a>`:
    jump(routes[key],names[key]);
  const tools=m.daily&&key!=='agenda'?'':add;
  const head=key==='tasks'?'':`<div class="ah-tops">
    <button class="ah-heading" ${grab(key)} data-atlas="fold:${key}" aria-expanded="${!folded}" type="button">${m.mode==='atlas'?title[key]:label}${count(list.length)}${art(folded?'chevron':'down',12)}</button>
    <div class="ah-tools">${extra}${details}${overlay}${tools}${full}</div>
  </div>`;
  const body=folded?(key==='agenda'?`<div data-desk-agenda="${h(m.day.d)}">${m.focus?focusRow(m,list.find(o=>o.target===m.focus.id)):''}</div>`:''):renderers[key](m,subset,extra);
  const hook=key==='agenda'?'':` data-desk-list="${key}"`;
  return `<section class="ah-section ah-${key} ${key==='projects'&&m.showFacts?'ah-show-facts':''}" aria-label="${title[key]}" data-box="${key}"${hook}>${head}${body}</section>`;
}
function pane(m,side){
  return `<div class="ah-col ah-${side}">${m.cfg[side].filter(k=>!m.cfg.hidden.includes(k)||k==='agenda'&&m.focus)
    .map(k=>section(m,k)).join('')}</div>`;
}
export function atlasHome(s,v){
  const m=model(s,v);
  const aux=m.digest?capture(m):m.daily?'':timeline(m);
  return `<div class="atlas-home ${m.relaxed?'ah-relaxed':''}" data-home="${m.mode}" data-atlas-date="${h(m.day.d)}">
    ${heading(m)}${aux}
    <div class="ah-columns" style="--ah-split:${m.cfg.ratio}%">
      ${pane(m,'left')}
      <div class="ah-splitter" tabindex="0" role="separator" aria-label="分区宽度" aria-orientation="vertical" aria-valuemin="51" aria-valuemax="66" aria-valuenow="${m.cfg.ratio}"></div>
      ${pane(m,'right')}
    </div>
    <footer class="ah-footer">${m.daily?control('layout','layout','调整分区布局'):''}
      ${jump('review',m.daily?'日复盘 · '+m.day.done.filter(displayable).length+' 项完成':'当日复盘','review')}
      ${jump('records/cards','卡片工作区','records')}${jump('trash','回收站','repeat')}</footer>
  </div>`;
}

function redraw(app,desk){
  const draft=desk.querySelector('#quick input')?.value;
  const listY=desk.querySelector('[data-home=daily] .ah-taskrows')?.scrollTop;
  const scroll=window.scrollY;
  app.render();
  if(draft&&desk.querySelector('#quick input'))desk.querySelector('#quick input').value=draft;
  if(listY&&desk.querySelector('.ah-taskrows'))desk.querySelector('.ah-taskrows').scrollTop=listY;
  window.scrollTo(0,scroll);
}
// Use the server commands for both directions. An undo must not overwrite
// a later edit to the same task, the project, or its chosen next action.
async function finishTask(app,id,button){
  const state=app.s,t=state.map.get(id);
  if(!displayable(t)||t.kind!=='task'||t.state==='cancelled')return;
  const before=stageOf(t);
  const completing=t.state!=='done',targetStage=completing?'done':'open';
  const restoreNext=completing&&state.map.get(t.parent)?.details.nextId===id;
  button.disabled=true;
  try{
    const receipt=await app.execute([taskStep(t,targetStage)],state.version);
    app.toast(completing?'已完成任务':'已重新打开任务');
    const area=document.getElementById('toast');
    if(!area)return;
    const undo=document.createElement('button');
    undo.type='button';undo.className='ah-undo';undo.textContent='撤销';
    undo.onclick=async()=>{
      undo.disabled=true;
      try{
        const actions=[taskStep(receipt.result[0],before)];
        if(restoreNext)actions.push({op:'next',project:t.parent,nextId:id});
        await app.execute(actions,receipt.version);
        app.toast('已还原任务状态');
      }catch(err){app.toast(err.message);if(err.code===409)await app.refresh().catch(e=>app.toast(e.message))}
    };
    area.append(undo);
  }catch(err){
    app.toast(err.message);
    if(err.code===409)await app.refresh().catch(e=>app.toast(e.message));
  }finally{button.disabled=false}
}
function filterDialog(app,desk){
  const filters=app.v.atlasFilters||{};
  const projects=app.s.byKind.project.filter(p=>displayable(p)&&active(p));
  const select=(label,key,items,def)=>`<label class="field"><span>${label}</span><select name="${key}">${items.map(([k,t])=>option(k,t,filters[key]||def)).join('')}</select></label>`;
  app.editor.show('任务筛选与排序',
    select('所属项目','project',[['','全部项目'],...projects.map(p=>[p.id,p.title])],'')+
    select('任务标记','mark',Object.entries(priorityFilters),'all')+
    select('排序依据','sort',Object.entries(sorts),'rank'),
    values=>{app.v.atlasFilters=values;redraw(app,desk)},'应用筛选');
}
function layoutDialog(app,desk){
  const mode=variant(app.v);
  let cfg=preferences(app.s,mode);
  function moveIcon(key,op,icon,label,disabled=false){
    return `<button type="button" class="ah-icon" data-move="${op}" aria-label="${label+title[key]}" title="${label+title[key]}" ${disabled?'disabled':''}>${art(icon,15)}</button>`;
  }
  function controls(key,side,i){
    return `<div data-zone="${key}">
      <label><input type="checkbox" data-on ${cfg.hidden.includes(key)?'':'checked'}>${title[key]}</label>
      <span><button type="button" class="ah-icon" data-move="less" aria-label="减少${title[key]}行数" ${cfg.rows[key]===2?'disabled':''}>−</button>
        <small>${cfg.rows[key]} 行</small>${moveIcon(key,'more','plus','增加行数 · ',cfg.rows[key]===24)}</span>
      <span>${moveIcon(key,'up','up','上移',i===0)}${moveIcon(key,'down','down','下移',i===cfg[side].length-1)}
      ${moveIcon(key,'swap','arrow',side==='left'?'移到右栏 · ':'移到左栏 · ')}</span>
    </div>`;
  }
  const body=()=>`<label class="ah-size">左栏宽度<input type="range" min="51" max="66" value="${cfg.ratio}"><output>${cfg.ratio}%</output></label>
    ${['left','right'].map(side=>`<h3>${side==='left'?'左栏':'右栏'}</h3>${cfg[side].map((key,i)=>controls(key,side,i)).join('')}`).join('')}
      ${mode!=='daily'?'<p class="ah-window-help">任务行数指定同时可见的行数。滚动列表即可查看其余任务。</p>':''}
      <button type="button" class="btn text" data-move="reset">${art('repeat',14)}恢复默认</button>`;
  app.editor.show('分区布局',`<div class="ah-config">${body()}</div>`,()=>{
    if([cfg.left,cfg.right].some(side=>!side.some(k=>!cfg.hidden.includes(k))))throw Error('请为左右两栏各保留一个分区。');
    writePref(app.s,setting(mode),cfg);app.v.atlasMore={};redraw(app,desk);
  },'应用布局');
  const root=document.querySelector('#modal .ah-config');
  root.oninput=e=>{
    if(e.target.type==='range'){
      cfg.ratio=Number(e.target.value);root.querySelector('output').textContent=cfg.ratio+'%';
    }else if(e.target.matches('[data-on]')){
      const key=e.target.closest('[data-zone]').dataset.zone;
      cfg.hidden=cfg.hidden.filter(k=>k!==key);
      if(!e.target.checked)cfg.hidden.push(key);
    }
  };
  root.onclick=e=>{
    const button=e.target.closest('[data-move]');
    if(!button)return;
    const action=button.dataset.move,key=button.closest('[data-zone]')?.dataset.zone;
    const side=cfg.left.includes(key)?'left':'right',list=cfg[side],i=list.indexOf(key);
    if(action==='reset')cfg=defaults(mode);
    if(action==='more'||action==='less')cfg.rows[key]+=action==='more'?1:-1;
    if(action==='up'||action==='down'){
      list.splice(i,1);list.splice(i+(action==='up'?-1:1),0,key);
    }
    if(action==='swap'){list.splice(i,1);cfg[side==='left'?'right':'left'].push(key)}
    root.innerHTML=body();
    root.querySelector(`[data-zone="${key}"] [data-move="${action}"]`)?.focus();
  };
}
function bindSplitter(app,root){
  const mode=variant(app.v);
  const splitter=root.querySelector('.ah-splitter'),cols=splitter.parentElement;
  const read=()=>Number(splitter.getAttribute('aria-valuenow'));
  const change=value=>{
    const ratio=within(Math.round(value),51,66,61);
    cols.style.setProperty('--ah-split',ratio+'%');splitter.setAttribute('aria-valuenow',String(ratio));
  };
  const save=()=>{
    try{writePref(app.s,setting(mode),{...preferences(app.s,mode),ratio:read()})}
    catch(e){app.toast(e.message)}
  };
  splitter.onpointerdown=e=>splitter.setPointerCapture(e.pointerId);
  splitter.onpointermove=e=>{
    if(!splitter.hasPointerCapture(e.pointerId))return;
    const bounds=cols.getBoundingClientRect();
    change(100*(e.clientX-bounds.left)/bounds.width);
  };
  splitter.onpointerup=save;
  splitter.onkeydown=e=>{
    if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;
    e.preventDefault();change(read()+(e.key==='ArrowLeft'?-1:1));save();
  };
}
function bindSections(app,desk,root){
  const mime='text/desk-section',mode=variant(app.v);
  let moving='';
  function showDrop(target,edge){
    root.querySelectorAll('[data-ah-drop]').forEach(el=>delete el.dataset.ahDrop);
    if(target)target.dataset.ahDrop=edge;
  }
  function stop(){
    moving='';showDrop(null);root.removeAttribute('data-ah-moving');
  }
  function move(key,target,edge){
    const cfg=preferences(app.s,mode);
    const column=k=>cfg.left.includes(k)?'left':'right';
    if(!Object.hasOwn(title,key))return;
    const from=column(key),source=cfg[from];
    const i=source.indexOf(key);
    let to,index;
    if(target){
      if(key===target||!Object.hasOwn(title,target))return;
      to=column(target);source.splice(i,1);
      index=cfg[to].indexOf(target)+(edge==='after'?1:0);
    }else if(edge==='ArrowLeft'||edge==='ArrowRight'){
      to=edge==='ArrowLeft'?'left':'right';
      if(to===from)return;
      source.splice(i,1);index=Math.min(i,cfg[to].length);
    }else{
      const shown=source.filter(k=>!cfg.hidden.includes(k));
      const above=edge==='ArrowUp',adjacent=shown[shown.indexOf(key)+(above?-1:1)];
      if(!adjacent)return;
      source.splice(i,1);to=from;index=source.indexOf(adjacent)+(above?0:1);
    }
    cfg[to].splice(index,0,key);
    if(!source.some(k=>!cfg.hidden.includes(k)))return app.toast('每栏至少保留一个分区。');
    try{writePref(app.s,setting(mode),cfg)}catch(error){app.toast(error.message);return}
    redraw(app,desk);
    const handle=desk.querySelector(`[data-ah-grab="${key}"]`);
    handle?.focus({preventScroll:true});handle?.scrollIntoView({block:'nearest'});
    app.toast(title[key]+'已移到'+(to==='left'?'左栏':'右栏'));
  }
  root.addEventListener('keydown',event=>{
    const handle=event.target.closest('[data-ah-grab]');
    if(!handle||!event.altKey||!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key))return;
    event.preventDefault();event.stopPropagation();
    move(handle.dataset.ahGrab,'',event.key);
  });
  let landing;
  bindPointerDrag(root,{selector:'[data-ah-grab]',
    start(el){moving=el.dataset.ahGrab;root.dataset.ahMoving=moving;return true},
    over(el,x,y){
      const target=el.closest('.ah-section');
      if(!target||target.dataset.box===moving){showDrop(null);landing=null;return false}
      const r=target.getBoundingClientRect(),edge=y<r.top+r.height/2?'before':'after';
      landing={key:target.dataset.box,edge};showDrop(target,edge);return true
    },
    commit(){if(landing)move(moving,landing.key,landing.edge);stop()},
    finish:stop
  });
  root.addEventListener('dragstart',event=>{
    const handle=event.target.closest('[data-ah-grab]');
    if(!handle||!event.dataTransfer)return;
    event.stopPropagation();moving=handle.dataset.ahGrab;
    event.dataTransfer.effectAllowed='move';
    event.dataTransfer.setData(mime,moving);root.dataset.ahMoving=moving;
  });
  const onDrop=event=>{
    if(!moving||!event.dataTransfer?.types.includes(mime))return;
    event.preventDefault();event.stopPropagation();
    const target=event.target.closest('.ah-section');
    if(!target||target.dataset.box===moving){showDrop(null);return}
    const rect=target.getBoundingClientRect();
    const edge=event.clientY<rect.top+rect.height/2?'before':'after';
    if(event.type==='drop'){
      const key=event.dataTransfer.getData(mime);
      if(key===moving)move(key,target.dataset.box,edge);
      stop();
    }else{event.dataTransfer.dropEffect='move';showDrop(target,edge)}
  };
  root.addEventListener('dragover',onDrop);
  root.addEventListener('drop',onDrop);
  root.addEventListener('dragend',stop);
}
// Reveal only the submitted row. Leave manual order, pinned notes, status
// groups and explicit sorting intact, even if another row has the same title.
function revealCapture(app,desk,{kind,id}){
  if(kind==='feedback')return app.toast('已保存为私密反馈，可在反馈收件箱查看');
  const {s,v}=app,key=kind==='task'?'tasks':'notes';
  const area=desk.querySelector('[data-desk-list="'+key+'"]');
  const destination=kind==='task'?'当日待办':'最近记录';
  if(!area||v.atlasFold?.[key])return app.toast('已保存到'+destination+'，分区已'+(area?'折叠':'隐藏'));
  const selector='[data-desk-row="'+CSS.escape(id)+'"]';
  let row=area.querySelector(selector);
  if(!row){
    if(!model(s,v).lists[key].some(t=>t.id===id))return app.toast('已保存到'+destination+'，当前筛选未显示');
    const typing=desk.querySelector('#quick input:focus');
    (v.atlasMore??={})[key]=true;
    redraw(app,desk);
    if(typing)desk.querySelector('#quick input')?.focus({preventScroll:true});
    row=desk.querySelector(selector);
  }
  row?.scrollIntoView({block:'center',inline:'nearest'});
}
const refreshers=new WeakMap();
export function bindAtlasHome(app,desk){
  clearTimeout(refreshers.get(desk));
  const root=desk.querySelector('.atlas-home');
  if(!root)return;
  bindTaskWindow(app,desk,root);
  if(root.dataset.home==='digest'){
    const {date,taskGroup,atlasFilters}=app.v;
    bindDigestWindow(desk,[date,taskGroup,atlasFilters]);
  }
  bindSplitter(app,root);
  bindSections(app,desk,root);
  root.querySelector('#quick')?.addEventListener('desk:captured',e=>revealCapture(app,desk,e.detail));
  // A state edit may move a row to another group but must never switch the
  // layout to manual mode. Only an explicit drag across groups can do that.
  if(root.dataset.home==='digest')root.addEventListener('desk:sorted',event=>{
    if(event.detail.key!=='tasks'||!root.querySelector('[data-atlas="tab:pending"][aria-pressed=true]'))return;
    const visible=[...root.querySelectorAll('.ah-tasks [data-item]')].map(row=>app.s.map.get(row.dataset.item));
    const ordered=manualOrder(app.s,'tasks',visible,app.v);
    writePref(app.s,digestUngrouped(app.v.date),digestMixed(ordered));
  });
  const order=root.querySelector('.ah-sort select');
  if(order)order.onchange=()=>{
    app.v.atlasFilters={...app.v.atlasFilters,sort:order.value};
    redraw(app,desk);
    desk.querySelector('.ah-sort select')?.focus({preventScroll:true});
  };
  root.onclick=e=>{
    const b=e.target.closest('[data-atlas]');
    if(!b)return;
    const [action,key]=b.dataset.atlas.split(':');
    const v=app.v;
    if(action==='finish')return finishTask(app,key,b);
    if(action==='filter')return filterDialog(app,desk);
    if(action==='sort'){
      const filters=v.atlasFilters??={};
      if(filters.sort===key+'-desc')delete filters.sort;
      else filters.sort=filters.sort===key?key+'-desc':key;
    }
    if(action==='regroup'){
      try{writePref(app.s,digestUngrouped(v.date),false)}
      catch(error){app.toast(error.message);return}
    }
    if(action==='layout')return layoutDialog(app,desk);
    if(action==='clear'){
      if(variant(v)==='daily'){
        v.atlasFilters={sort:v.atlasFilters?.sort};
        v.quickProject='';
      }else v.atlasFilters={};
    }
    if(action==='step')v.atlasStep=v.atlasStep===key?'':key;
    if(action==='scope'){
      const project=v.atlasFilters?.project===key?'':key;
      v.atlasFilters={...v.atlasFilters,project};
      v.quickProject=project==='independent'?'':project;
    }
    if(action==='density'||action==='pin'){
      try{
        if(action==='density')writePref(app.s,'daily.relaxed',!root.classList.contains('ah-relaxed'));
        else{
          const previous=pref(app.s,'home.notePins',[]);
          const pins=new Set((Array.isArray(previous)?previous:[]).filter(id=>displayable(app.s.map.get(id))));
          if(pins.has(key))pins.delete(key);else if(displayable(app.s.map.get(key)))pins.add(key);
          writePref(app.s,'home.notePins',[...pins]);
        }
      }catch(err){app.toast(err.message);return}
    }
    if(action==='facts')v.atlasFacts=!root.querySelector('.ah-projects').classList.contains('ah-show-facts');
    if(action==='tab'){v.taskGroup=key;v.atlasStep=''}
    if(action==='fold'||action==='more'){
      const values=action==='fold'?(v.atlasFold??={}):(v.atlasMore??={});
      values[key]=!values[key];
    }
    redraw(app,desk);
    if(action==='tab'||action==='scope'){
      const rows=desk.querySelector('.ah-taskrows');
      if(rows)rows.scrollTop=0;
    }
    desk.querySelector(`[data-atlas="${CSS.escape(b.dataset.atlas)}"]`)?.focus({preventScroll:true});
    if(action==='step'&&v.atlasStep)document.getElementById('ah-step-'+key)?.scrollIntoView({block:'nearest'});
  };
  const update=()=>{
    if(!root.isConnected||root.dataset.atlasDate!==app.s.today)return;
    const now=minuteNow(app.s.zone),ruler=root.querySelector('.ah-ruler');
    const needle=ruler?.querySelector('.ah-needle');
    if(needle){
      const start=Number(ruler.dataset.start),end=Number(ruler.dataset.end);
      needle.hidden=now<start||now>=end;
      needle.style.left=100*(now-start)/(end-start)+'%';
      ruler.querySelector('time').textContent=clock(now);
    }
    for(const row of root.querySelectorAll('.ah-event[data-interval]')){
      const [from,to]=row.dataset.interval.split(',').map(Number);
      row.classList.toggle('ah-current',!app.s.busy&&!row.classList.contains('ah-past')&&now>=from&&now<to);
    }
    refreshers.set(desk,setTimeout(update,60010-Date.now()%60000));
  };
  update();
}
