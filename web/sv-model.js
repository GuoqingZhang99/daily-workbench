import {active,monday,shift,projectInfo,week} from './ui.js';
import {opening,pref} from './workspace.js';
import {measureDay,plannerContext,inspectSlot,slotCommand} from './planner.js';
import {manualOrder} from './desk-drag.js';
import {stages,stageOf,quadrants,flagsOf,asQuadrant,setFlag} from './task-state.js';
export {stages,stageOf,quadrants};

export const usable=t=>!!t&&!t.archived&&!t.details?.private&&!t.details?.trashedAt;
const isTask=t=>usable(t)&&t.kind==='task';
export const validDay=d=>/^(19|20|21)\d\d-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
export const minute=hm=>Number(hm.slice(0,2))*60+Number(hm.slice(3));
export const clock=m=>[Math.floor(m/60),m%60].map(n=>String(n).padStart(2,'0')).join(':');
export const short=d=>d?d.slice(5).replace('-','/'):'未定';
export const duration=n=>n<60?n+' 分钟':Math.floor(n/60)+' 小时'+(n%60?' '+n%60+' 分':'');
export const estimate=t=>Number(t.details.estimate)||0;
export const diff=(a,b)=>Math.round((Date.parse(a)-Date.parse(b))/86400000);
export const palette=['#7558bf','#25846a','#b26b23','#3973b9','#b75378','#4c7295','#866c37','#4b836a','#9161b7','#237f90','#b16341','#6c689f'];

// Deadline and priority are distinct. An explicit quadrant always wins.
export function quadrantOf(t){
 return quadrants.indexOf(asQuadrant(flagsOf(t)));
}
export function dueColumn(t,today){
 if(!t.due)return -1;
 return Math.min(5,Math.max(0,diff(t.due,today)+1));
}
export function quadrantActions(t,quadrant){
 if(!isTask(t)||!active(t)||!Number.isInteger(quadrant)||!quadrants[quadrant])throw Error('请选择进行中的任务和有效象限。');
 const before=quadrantOf(t),actions=[];
 // task-flag remembers the previous priority. Both flags belong in one batch.
 for(const [flag,mask] of [['important',2],['urgent',1]]){
  if((before&mask)===(quadrant&mask))continue;
  actions.push({...setFlag(t,flag,!(quadrant&mask)),rev:t.rev+actions.length});
 }
 return actions;
}
export function quickActions({title,parent,day,quadrant}){
 const text=String(title||'').trim();
 if(!text||text.length>240)throw Error('任务名称需要 1 至 240 个字符。');
 if(!validDay(day))throw Error('请选择有效计划日期。');
 const task={op:'create',kind:'task',title:text,parent:parent||null};
 if(quadrant!==undefined){
  if(!Number.isInteger(quadrant)||!quadrants[quadrant])throw Error('请选择有效象限。');
  task.priority=quadrant<2?3:2;task.details={quadrant:quadrants[quadrant]};
 }
 return [task,{op:'commit',id:'$0',unit:'day',day}];
}
export function overlay(s,v){
 const g=v.google;
 return !s.demo&&g?.enabled===true&&(!g.mode||g.mode==='live')&&Array.isArray(g.events)?g:null;
}
export function context(s,v){return plannerContext(s,overlay(s,v));}
function covered(s,v,day){
 const g=overlay(s,v);
 if(g&&(day<g.start||day>=g.end))throw Error('目标日期超出已读取的 Google 日历范围，请切换到对应周后安排。');
 if(!s.demo&&v.google?.mode==='loading')throw Error('日历读取中，请稍后再安排。');
}
export function gapCommand(s,v,taskId,day,start,minutes){
 const t=s.map.get(taskId);
 if(!isTask(t)||!active(t))throw Error('任务已变化，请重新选择。');
 covered(s,v,day);
 const data=context(s,v),candidate={target:taskId,day,time:start,minutes:Number(minutes)};
 const check=inspectSlot(data,candidate);
 if(check.error)throw Error(check.error);
 if(check.overlaps.length)throw Error(check.overlaps.some(x=>x.slot.google)?'与 Google 日历忙碌时段重叠，请调整时间。':'与本地时段重叠，请调整时间。');
 return slotCommand(data,candidate);
}
export function moveActions(s,v,id,from,to){
 const t=s.map.get(id);
 if(!isTask(t)||!active(t)||!validDay(to)||!validDay(from))throw Error('请选择有效任务和计划日期。');
 if(s.busy?.target===id)throw Error('请先结束这项任务的专注计时。');
 if(from===to)return [];
 const assigned=d=>s.commitments.some(x=>x.active&&x.unit==='day'&&x.target===id&&x.first===d);
 const local=s.activeSlots.filter(x=>x.target===id&&x.day===from);
 // A due-only task has no commitment to move. Add a day commitment, keeping
 // its existing deadline and every other day or week commitment untouched.
 if(!local.length&&!assigned(from))return assigned(to)?[]:[{op:'commit',id,unit:'day',day:to}];
 if(local.length){
  covered(s,v,to);
  const ctx=context(s,v);
  for(const row of local){
   const preview=inspectSlot(ctx,{day:to,time:row.time,minutes:row.minutes},row);
   if(preview.error)throw Error(preview.error);
   if(preview.overlaps.length){
    const google=preview.overlaps.some(r=>r.slot.google);
    throw Error(`${short(to)} ${row.time} 与${google?' Google 日历':'本地日程'}重叠，请先调整时段。`);
   }
  }
 }
 return [{op:'defer',id,from,to,moveSlots:true}];
}
export function availableIntervals(slots,min=60){
 const list=slots.filter(x=>x.busy!==false).sort((a,b)=>a.time.localeCompare(b.time));
 let end=null;
 const gaps=[];
 for(const row of list){
  const start=minute(row.time);
  if(end!==null&&start-end>=min)gaps.push({start:end,length:start-end,before:row.id});
  end=Math.max(end||0,start+row.minutes);
 }
 return gaps;
}

export const densityKey=mode=>'strategy.'+mode+'.density';
export function strategyModel(s,v){
 const timeline=v.id==='timeline',day=validDay(v.date)?v.date:s.today;
 const density=pref(s,densityKey(v.id),'');
 const ui=v.strategy||{},config={mode:'matrix',group:'pending',showDone:true,projectFilter:'all',
   density:['compact','roomy'].includes(density)?density:'',
   duration:'',project:'',mark:'',expanded:false,hideCompletedSlots:false,sort:'due',...ui};
 const work=opening(s,{...v,date:day});
 const projects=s.byKind.project.filter(p=>usable(p)&&active(p));
 const owners=new Map(),colors=new Map(projects.map((p,i)=>[p.id,palette[i%palette.length]]));
 const index=new Map(),deadlines=new Map(),datesByTask=new Map(),scheduled=new Map();
 const first=monday(day),end=shift(first,6),nextWeek=shift(day,7);
 const dates=Array.from({length:7},(_,i)=>shift(first,i));
 const taskByDay=new Map(dates.map(date=>[date,new Map()]));
 const stats=new Map();
 for(const p of projects){
  const info=projectInfo(s,p),tasks=info.list.filter(t=>!t.details.trashedAt&&!t.details.private);
  const done=tasks.filter(t=>t.state==='done').length;
  const next=s.map.get(p.details.nextId);
  const fact=info.fact,source=s.map.get(fact?.source);
  const canShow=fact&&fact.project===p.id&&!fact.privateSource&&(!fact.source||usable(source));
  stats.set(p.id,{done,total:tasks.length,percent:tasks.length?Math.round(done*100/tasks.length):null,
    next:isTask(next)&&next.parent===p.id&&active(next)?next:null,
    nextText:p.details.nextId?'':p.details.nextText||'',fact:canShow?fact:null,
    source:canShow&&usable(source)?source:null,changed:!!canShow&&!!info.changed});
 }
 for(const e of s.edges){
  if(e.role!=='related')continue;
  const a=s.map.get(e.src),b=s.map.get(e.dst);
  if(!usable(a)||!usable(b))continue;
  if(a.kind==='project'&&!owners.has(b.id))owners.set(b.id,a);
  if(b.kind==='project'&&!owners.has(a.id))owners.set(a.id,b);
 }
 const owner=t=>{
  if(!usable(t))return null;
  if(t.kind==='project')return t;
  const p=s.map.get(t.parent);
  if(usable(p)&&p.kind==='project')return p;
  return t.kind==='task'?null:owners.get(t.id)||null;
 };
 const color=t=>colors.get(owner(t)?.id)||'#67849f';
 const selected=projects.find(p=>p.id===config.project);
 const hierarchy=s.map.get(config.hierarchy);
 const inScope=t=>{
  const p=owner(t);
  if(selected)return p?.id===selected.id;
  if(usable(hierarchy)&&['goal','plan'].includes(hierarchy.kind)){
   const plan=s.map.get(p?.parent);
   return plan?.id===hierarchy.id||plan?.parent===hierarchy.id;
  }
  return true;
 };
 const focused=selected||(usable(hierarchy)&&['goal','plan'].includes(hierarchy.kind)?hierarchy:null);
 const filter=t=>isTask(t)&&inScope(t)&&(!config.duration||(config.duration==='short'?estimate(t)>0&&estimate(t)<=30:estimate(t)>30))&&
   (!config.mark||(config.mark==='important'?quadrantOf(t)<2:config.mark==='urgent'?quadrantOf(t)%2===0:quadrantOf(t)===0));
 const register=(t,date)=>{
  if(!isTask(t)||t.state==='cancelled'||!date)return;
  const items=taskByDay.get(date);
  if(items)items.set(t.id,t);
  if(!datesByTask.has(t.id))datesByTask.set(t.id,new Set());
  datesByTask.get(t.id).add(date);
 };
 const add=(map,key,item)=>{if(!map.has(key))map.set(key,[]);map.get(key).push(item);};
 for(const t of s.byKind.task){
  if(!isTask(t)||t.state==='cancelled')continue;
  if(t.due&&active(t)){
   register(t,t.due);
   if(t.due>=first&&t.due<=end)add(deadlines,t.parent,t.due);
  }
 }
 for(const entry of s.commitments)if(entry.active&&entry.unit==='day')register(s.map.get(entry.target),entry.first);
 const allSlots=context(s,v).plannerCalendar?.visible||s.activeSlots;
 const slots=[];
 for(const row of allSlots){
  const t=s.map.get(row.target);
  if(!row.google&&!usable(t))continue;
  if(!row.google)register(t,row.day);
  if(row.day===day){
   slots.push(row);
   if(!row.google)add(scheduled,row.target,row);
  }
 }
 slots.sort((a,b)=>a.time.localeCompare(b.time)||b.minutes-a.minutes);
 for(const rows of scheduled.values())rows.sort((a,b)=>a.time.localeCompare(b.time));
 // The chart shows the whole week even when only one day is selected. Keep
 // actual deliveries separate from plan dates used for scheduling and moving.
 const deliveries=new Map();
 if(timeline){
  const report=v.weekly;
  if(report?.first===first&&report.cutoff===s.version){
   for(const entry of report.delivered){
    const t=s.map.get(entry.id),items=taskByDay.get(entry.day);
    if(!items||!isTask(t)||t.state==='cancelled')continue;
    items.set(t.id,t);
    deliveries.set(t.id,entry);
   }
  }
 }else for(const t of work.done)register(t,day);
 const days=dates.map(date=>{
  const items=[...taskByDay.get(date).values()];
  for(const t of items){
   const event=deliveries.get(t.id);
   const completedHere=event?.day===date;
   // Moving a task later must not move its historical delivery to the new project.
   const project=completedHere?event.project:t.parent;
   if(!index.has(project))index.set(project,new Map());
   const byDay=index.get(project);
   const size=byDay.get(date)||{total:0,done:0};
   size.total++;
   if(timeline?completedHere:t.state==='done')size.done++;
   byDay.set(date,size);
  }
  return {date,label:week(date),count:items.length,minutes:items.reduce((n,t)=>n+estimate(t),0)};
 });
 const chosen=[...work.chosen].filter(id=>isTask(s.map.get(id)));
 const completed=new Set(work.done.filter(isTask).map(t=>t.id));
 const groups={pending:work.open.filter(filter),done:work.done.filter(filter),late:work.late.filter(filter)};
 const dateOf=t=>{
  const entries=[...(datesByTask.get(t.id)||[])].sort();
  return entries.includes(day)?day:entries.find(x=>x>=day)||entries.at(-1)||null;
 };
 const pendingOther=s.byKind.task.filter(t=>timeline&&focused&&active(t)&&filter(t)&&!work.open.includes(t)&&!completed.has(t.id));
 if(timeline&&focused){
  groups.pending.push(...pendingOther);
  groups.done=s.byKind.task.filter(t=>filter(t)&&t.state==='done');
  groups.late=s.byKind.task.filter(t=>filter(t)&&active(t)&&t.due&&t.due<s.today);
 }
 for(const key of Object.keys(groups))groups[key]=manualOrder(s,'tasks',groups[key],v);
 const currentGroup=Object.hasOwn(groups,config.group)?config.group:'pending';
 const rows=groups[currentGroup];
 const matrixRows=!timeline&&config.showDone&&currentGroup==='pending'?[...rows,...groups.done]:rows;
 const upcoming=[];
 for(const [id,dates] of datesByTask){
  const t=s.map.get(id);
  if(!active(t)||!inScope(t))continue;
  const due=[...dates].filter(x=>x>day&&x<=nextWeek).sort()[0];
  if(due)upcoming.push({t,date:due});
 }
 upcoming.sort((a,b)=>a.date.localeCompare(b.date)||b.t.priority-a.t.priority);
 let filtered=projects.filter(p=>config.projectFilter==='running'?p.state==='active':
   config.projectFilter==='pending'?p.state!=='active':true);
 if(timeline&&config.sort==='due')filtered.sort((a,b)=>(a.due||'z').localeCompare(b.due||'z'));
 if(timeline&&config.sort==='plan')filtered.sort((a,b)=>(s.map.get(a.parent)?.title||'').localeCompare(s.map.get(b.parent)?.title||'','zh'));
 if(!timeline||!config.explicitSort)filtered=manualOrder(s,'projects',filtered,v);
 const lists=kind=>s.byKind[kind].filter(t=>usable(t)&&inScope(t));
 const notes=[...lists('note'),...lists('life')].sort((a,b)=>b.updated.localeCompare(a.updated));
 const feedback=lists('feedback').filter(active).sort((a,b)=>(a.details.checkOn||'z').localeCompare(b.details.checkOn||'z'));
 const books=lists('book').filter(active).sort((a,b)=>Number(b.state==='reading')-Number(a.state==='reading'));
 return {s,v,day,timeline,config,work,projects,filtered,owner,color,inScope,selected,focused,stats,
   index,deadlines,days,first,datesByTask,dateOf,slots,scheduled,usage:measureDay(slots),groups,currentGroup,rows,matrixRows,
   chosen,done:chosen.filter(id=>completed.has(id)).length,completed,upcoming:manualOrder(s,'tasks',upcoming.map(o=>({...o,id:o.t.id})),v),
   notes:manualOrder(s,'notes',notes,v),feedback:manualOrder(s,'feedback',feedback,v),books:manualOrder(s,'books',books,v)};
}
