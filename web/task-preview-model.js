import {active,membership,relationTitles} from './ui.js';
import {canArrange} from './task-state.js';
import {visibleProject,workspaceMinute,endsAt} from './task-scope.js';
import {taskBlockers} from './task-dependency-order.js';

const visible=item=>item&&!item.archived&&!item.details?.private&&!item.details?.trashedAt;

function parentOf(s,item,kind){
  const parent=item?.parent&&s.map.get(item.parent);
  return parent?.kind===kind&&visible(parent)?parent:null;
}

// A project can have several tasks with the same name and shared references.
// Follow only edges incident to this task, including independent work.
function links(s,id){
  const before=new Map(),after=new Map(),related=new Map();
  for(const {src,dst,role} of s.edges||[]){
    if(src!==id&&dst!==id||src===dst)continue;
    const item=s.map.get(src===id?dst:src);
    if(!visible(item))continue;
    if(role==='depends'){
      if(item.kind==='task')(src===id?before:after).set(item.id,item);
      continue;
    }
    if(!Object.hasOwn(relationTitles,role))continue;
    // Explicit follow-up or support takes precedence over a generic link.
    if(role==='related'&&related.has(item.id))continue;
    const label=role==='supports'&&dst===id?'受支持':relationTitles[role];
    related.set(item.id,{item,role:label});
  }
  for(const other of related.keys())if(before.has(other)||after.has(other))related.delete(other);
  return {before:[...before.values()],after:[...after.values()],related:[...related.values()]};
}

// Day/week membership follows the editor's date. An appointment has elapsed
// only according to the workspace clock, independent of the viewed day.
function bookings(s,id,now){
  const at=workspaceMinute(s,now),seen=new Set(),upcoming=[],past=[];
  for(const slot of s.activeSlots??s.slots??[]){
    if(slot.target!==id||slot.google||slot.private||slot.deleted||slot.trashedAt||
       !visible(slot)||!slot.id||seen.has(slot.id))continue;
    seen.add(slot.id);
    const elapsed=slot.day<s.today||slot.day===s.today&&endsAt(slot)<=at;
    (elapsed?past:upcoming).push(slot);
  }
  const compare=(a,b)=>a.day.localeCompare(b.day)||a.time.localeCompare(b.time);
  upcoming.sort(compare);
  past.sort((a,b)=>compare(b,a));
  return {upcoming,past};
}

export function taskPreviewModel(s,v,t,now=new Date()){
  const task=s.map.get(typeof t==='string'?t:t?.id);
  if(task?.kind!=='task'||task.details?.private||task.details?.trashedAt)return null;
  const {id}=task,project=visibleProject(s,task);
  const plan=parentOf(s,project,'plan'),goal=parentOf(s,plan,'goal');
  const nextId=project?.details?.nextId,next=nextId&&s.map.get(nextId);
  const pinned=next?.kind==='task'&&next.parent===project.id&&canArrange(next)?next:null;
  const currentNext=nextId?pinned?.title||'':project?.details?.nextText?.trim()||'';
  const isNext=pinned?.id===id;
  const canSetNext=!!project&&active(project)&&canArrange(task)&&!isNext;
  const day=v?.date||s.today;
  const plans=(s.commitments||[]).filter(c=>c.target===id&&c.active&&(c.unit==='day'||c.unit==='week'));
  const inDay=membership({commitments:plans},id,'day',day),inWeek=membership({commitments:plans},id,'week',day);
  // The count includes unfinished archived or hidden prerequisites. Only the
  // visible neighbors above may supply titles or navigation destinations.
  const blockedCount=taskBlockers(s,[task]).get(id)?.count||0;
  return {project,plan,goal,day,inDay,inWeek,isNext,currentNext,blockedCount,
    ...links(s,id),...bookings(s,id,now),plans,focus:s.busy?.target===id,canSetNext};
}
