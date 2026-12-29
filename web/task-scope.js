import {active,monday,shift} from './ui.js';
import {canArrange,stageOf,stages} from './task-state.js';

// Quick filters replace the two dropdowns only. Project and search stay in
// effect, so each badge is the size of the result that clicking it will show.
export const quickFilters=Object.freeze({
  all:{filter:'all',window:'all'},
  openOnly:{filter:'openOnly',window:'all'},
  focusDay:{filter:'all',window:'focusDay'},
  unscheduled:{filter:'all',window:'unscheduled'},
  late:{filter:'all',window:'late'},
  done:{filter:'done',window:'all'}
});
const quickKeys=Object.keys(quickFilters);
const visible=item=>item&&!item.archived&&!item.details?.private&&!item.details?.trashedAt;
export function visibleProject(s,task){
  const p=task.parent&&s.map.get(task.parent);
  return p?.kind==='project'&&visible(p)?p:null;
}

const normalize=value=>String(value??'').normalize('NFKC').toLowerCase();
function matchesSearch(s,t,terms){
  if(!terms.length)return true;
  const text=normalize([t.title,t.details?.summary,t.details?.owner,t.details?.quadrant,
    visibleProject(s,t)?.title].join(' '));
  return terms.every(term=>text.includes(term));
}

const minute=time=>Number(time.slice(0,2))*60+Number(time.slice(3,5));
const slotOrder=(a,b)=>a.day.localeCompare(b.day)||a.time.localeCompare(b.time);
export function workspaceMinute(s,now=new Date()){
  const clock=new Intl.DateTimeFormat('en-GB',{timeZone:s.zone||'UTC',hourCycle:'h23',hour:'2-digit',minute:'2-digit'});
  return minute(clock.format(now));
}
export const endsAt=slot=>minute(slot.time)+slot.minutes;

// Daily membership is independent of the wall clock and the currently open
// calendar date. A task can be booked twice, and a book can occupy a slot.
// Preserve every appointment for the agenda, but count the task IDs once.
export function dayTaskScope(s,date=s.today){
  const planned=new Set(),booked=new Set(),slots=[];
  for(const c of s.commitments){
    if(!c.active||c.unit!=='day'||c.first!==date)continue;
    const owner=s.map.get(c.target);
    if(visible(owner)&&owner.kind==='task')planned.add(c.target);
  }
  for(const slot of s.activeSlots){
    if(slot.day!==date||slot.google||slot.private)continue;
    const owner=s.map.get(slot.target);
    if(!visible(owner)||owner.state==='cancelled')continue;
    slots.push(slot);
    if(owner.kind==='task'&&active(owner))booked.add(slot.target);
  }
  return {planned,booked,slots};
}

function schedule(s,now){
  const first=monday(s.today),end=shift(first,7);
  const {planned,booked}=dayTaskScope(s);
  const weekly=new Set(),bookedWeek=new Set(),next=new Map();
  for(const c of s.commitments){
    if(c.active&&c.unit==='week'&&c.first===first)weekly.add(c.target);
  }
  const at=workspaceMinute(s,now);
  for(const slot of s.activeSlots){
    if(slot.google||slot.private)continue;
    const owner=s.map.get(slot.target);
    if(owner?.kind!=='task'||!canArrange(owner))continue;
    // An elapsed appointment still counts as scheduled, even if the task
    // remains open. Only the next-slot column looks at the current minute.
    if(slot.day>=first&&slot.day<end)bookedWeek.add(slot.target);
    if(slot.day<s.today||slot.day===s.today&&endsAt(slot)<=at)continue;
    const prior=next.get(slot.target);
    if(!prior||slotOrder(slot,prior)<0)next.set(slot.target,slot);
  }
  return {planned,weekly,booked,bookedWeek,next};
}

const projectNames=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'});
const stageKeys=Object.keys(stages);
const priority=(a,b)=>b.priority-a.priority;
const due=(a,b)=>(a.due||'z').localeCompare(b.due||'z');
const ordered=(a,b)=>Number(active(b))-Number(active(a))||priority(a,b)||due(a,b);
function comparator(s,sort,nextSlots){
  switch(sort){
    case 'date':return (a,b)=>due(a,b)||priority(a,b);
    case 'priority':return priority;
    case 'added':return (a,b)=>b.created.localeCompare(a.created);
    case 'edited':return (a,b)=>b.updated.localeCompare(a.updated);
    case 'status':return (a,b)=>stageKeys.indexOf(stageOf(a))-stageKeys.indexOf(stageOf(b))||ordered(a,b);
    case 'project':return (a,b)=>{
      const p=visibleProject(s,a),q=visibleProject(s,b);
      return Number(!!q)-Number(!!p)||(p&&q&&projectNames.compare(p.title,q.title))||ordered(a,b);
    };
    case 'slot':return (a,b)=>{
      const x=nextSlots.get(a.id),y=nextSlots.get(b.id);
      return Number(!!y)-Number(!!x)||(x&&y&&slotOrder(x,y))||ordered(a,b);
    };
    default:return ordered;
  }
}

function matches({filter,window},stage,open,dates){
  return (!filter||filter==='all'||(filter==='openOnly'?open:stage===filter))&&
    (!Object.hasOwn(dates,window)||dates[window]);
}

// This page always uses the workspace day, even after looking at a different
// date in the calendar. Membership, deadlines and appointments are distinct.
export function taskScope(s,v={},now=new Date()){
  const {planned,weekly,booked,bookedWeek,next}=schedule(s,now);
  const terms=normalize(v.query).trim().split(/\s+/u).filter(Boolean);
  const items=[],counts=Object.fromEntries(quickKeys.map(k=>[k,0])),nextSlots=new Map();
  for(const t of s.byKind.task){
    if(!visible(t)||v.project&&(v.project==='none'?!!t.parent:v.project!==t.parent))continue;
    if(!matchesSearch(s,t,terms))continue;
    const open=active(t),stage=stageOf(t),today=planned.has(t.id),scheduled=booked.has(t.id);
    const dates={
      today,week:weekly.has(t.id),
      focusDay:open&&(today||scheduled),unscheduled:open&&today&&!scheduled,
      due:open&&t.due===s.today,late:open&&!!t.due&&t.due<s.today,
      nodue:open&&!t.due,noslot:open&&!bookedWeek.has(t.id)
    };
    for(const key of quickKeys)if(matches(quickFilters[key],stage,open,dates))counts[key]++;
    if(!matches(v,stage,open,dates))continue;
    items.push(t);
    if(open&&next.has(t.id))nextSlots.set(t.id,next.get(t.id));
  }
  items.sort(comparator(s,v.sort,nextSlots));
  return {items,counts,nextSlots};
}

export const filteredTasks=(s,v,now)=>taskScope(s,v,now).items;
