// A desk task has one displayed start, but it can own several appointments.
// Diff the actual blocks by ID. Never infer an edit from a task's time label.
const locked = s => s?.google || s?.readOnly || s?.id?.startsWith('google:');
const minute = t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t) ? +t.slice(0,2)*60 + +t.slice(3) : NaN;
function interval(row,old) {
  const start=minute(row.start);
  // Most layout editors update the endpoints and leave the projected
  // minutes untouched. Only use a duration-only edit when both ends match.
  const resized=old&&row.minutes!=null&&row.start===old.start&&row.end===old.end&&row.minutes!==old.minutes;
  const end=row.end==null||resized?start+row.minutes:row.end==='24:00'?1440:minute(row.end);
  if(!Number.isInteger(start)||!Number.isInteger(end)||end<=start||end>1440)
    throw Error('结束时间应晚于开始时间，跨日安排请分成两段。');
  return {day:row.date,time:row.start,minutes:end-start};
}
const intersects=(a,b)=>a.day===b.day&&minute(a.time)<minute(b.time)+b.minutes&&minute(b.time)<minute(a.time)+a.minutes;
export function checkCalendarSlots(plans,external){
  if(plans.some(plan=>external.some(row=>row.busy!==false&&intersects(plan,row))))
    throw Object.assign(Error('所选时间与 Google 日历的忙碌时段重叠，请重新选择时间。'),
      {code:422,data:{overlap:true}});
}
const unchanged=(a,b)=>a.day===b.day&&a.time===b.time&&a.minutes===b.minutes;
function byId(slots){
  const map=new Map();
  for(const s of slots){
    if(typeof s.id!=='string'||!s.id||s.id.startsWith('$')||map.has(s.id))
      throw Error('日程标识缺失或重复，请重新加载工作台。');
    map.set(s.id,s);
  }
  return map;
}

function newTarget(row,after,ctx,followups,resolve){
  const {add,state}=ctx;
  // Atlas supplies a compact reference. Other layouts use sourceKind/sourceId.
  const kind=row.sourceKind||row.ref?.split(':',1)[0];
  const source=row.sourceId||row.ref?.slice(row.ref.indexOf(':')+1);
  if(kind==='f'||kind==='feedback'){
    // New feedback starts private. A hidden title cannot become a task name.
    const id=resolve(source,'feedback');
    const f=after.feedback?.find(f=>f.id===source);
    if(id.startsWith('$')||!f||f.private||f.archived||f.resolved)throw Error('请从反馈页确认可见范围后再安排跟进。');
    if(row.taskId||f.taskId||f.link)return resolve(row.taskId||f.taskId||f.link,'task');
    if(followups.has(source))return followups.get(source);
    const edges=state.edges.filter(e=>e.src===id&&e.role==='responds');
    if(edges.length)throw Error('反馈已有跟进任务，请选择要安排的任务。');
    const task=add({op:'create',kind:'task',title:('跟进 · '+f.title).slice(0,240),
      parent:f.projectId?resolve(f.projectId,'project'):null});
    add({op:'decide',id,target:task,state:'following'});
    followups.set(source,task);
    return task;
  }
  if(row.taskId)return resolve(row.taskId,'task');
  if(source||row.target)return resolve(source||row.target,'task','project','note','book','life');
  // A standalone event is an activity, even when filed under a project.
  // Its title must not overwrite the project's title.
  return add({op:'create',kind:'life',title:row.title,details:{on:row.date},
    ...(row.projectId?{links:[resolve(row.projectId,'project')]}:{})});
}

export function slotCommands(before,after,ctx){
  const {state,add,ref,register}=ctx;
  const prior=byId(before.slots),next=byId(after.slots);
  const saved=byId(state.slots),items=new Map(state.items.map(i=>[i.id,i]));
  function resolve(id,...kinds){
    if(typeof id!=='string'||!id||id.startsWith('$'))throw Error('无效的排程对象。');
    const key=ref(id),item=items.get(key);
    if(/^\$\d+$/.test(key))return key;
    if(!item||item.archived||item.details?.private||item.details?.trashedAt||!kinds.includes(item.kind))
      throw Error('排程对象不可用或已设为私密。');
    return key;
  }
  const activeTasks=new Set(after.tasks.filter(t=>!t.trashedAt&&!t.archived&&
    !['cancelled','已取消','已作废'].includes(t.state)).map(t=>ref(t.id)));
  const oldTasks=new Set(before.tasks.map(t=>ref(t.id)));
  // An edited or hidden external row must not erase its original busy time.
  const external=ctx.calendar??[...new Map([...next,...prior]).values()]
    .filter(s=>locked(s)&&s.busy!==false).map(row=>interval(row));
  const removals=[],moves=[],inserts=[],followups=new Map();
  const allow=ctx.allowOverlap===true;
  // Converting a block replaces the database interval, without changing
  // the visual row. Its exact inverse must restore the former owner before
  // the newly-created task goes to the recycle bin, all in one transaction.
  for(const row of next.values())if(row.undoConversionId){
    const task=ref(row.undoConversionId),receipt=ctx.conversions?.get(task);
    const slot=saved.get(ref(row.id)),old=prior.get(row.id);
    const original=receipt&&items.get(receipt.source),created=items.get(task);
    const plans=state.commitments.filter(c=>c.active&&c.target===task).map(c=>c.unit+':'+c.first).sort();
    if(!receipt||!old||!slot||locked(row)||locked(old)||!original||!created||
       slot.id!==receipt.slot||slot.target!==task||slot.rev!==receipt.slotRev||old.taskId!==task||
       !oldTasks.has(task)||activeTasks.has(task)||created.rev!==receipt.taskRev||created.state!=='open'||
       original.rev!==receipt.sourceRev||row.taskId||row.target!==receipt.source||row.sourceId!==receipt.source||
       row.date!==receipt.day||row.start!==receipt.time||interval(row).minutes!==receipt.minutes||
       JSON.stringify(plans)!==JSON.stringify(receipt.plans)||
       state.slots.some(s=>s.target===task&&s.id!==slot.id)||
       state.activities?.some(a=>a.target===task)||
       state.edges.some(e=>e.src===task||e.dst===task)||
       state.items.some(i=>i.kind==='project'&&i.details.nextId===task))
      throw Error('任务、来源或时段已有变化，已保留现有安排。');
    removals.push({op:'slot',id:slot.id,rev:slot.rev,remove:true});
    inserts.push(row);
  }
  for(const [id,old] of prior){
    if(locked(old)||locked(next.get(id)))continue;
    const current=next.get(id),prev=saved.get(ref(id));
    // Trash/restore and archiving preserve the original slots in the store.
    if(prev&&oldTasks.has(prev.target)&&!activeTasks.has(prev.target))continue;
    if(current&&old.start===current.start&&old.end===current.end&&old.minutes===current.minutes&&old.date===current.date&&
       old.taskId===current.taskId&&old.title===current.title&&old.target===current.target)continue;
    if(!prev||old.rev!=null&&old.rev!==prev.rev)
      throw Object.assign(Error('日程已变化，请刷新后重试。'),{code:409});
    const target=items.get(prev.target);
    if(!target||target.archived||target.details.trashedAt||target.details.private)continue;
    const action={op:'slot',id:prev.id,rev:prev.rev};
    if(!current){removals.push({...action,remove:true});continue}
    const assigned=current.taskId||current.target;
    if(assigned&&ref(assigned)!==prev.target){
      // Only an explicit conversion of a non-task block to a new task can
      // change its owner. The store's move operation always retains the owner.
      if(old.taskId||!current.taskId||!resolve(current.taskId,'task').startsWith('$'))
        throw Error('调整时段不能更换关联对象，请重新安排。');
      removals.push({...action,remove:true});
      inserts.push(current);
      continue;
    }
    if(target.kind==='life'&&current.title!==old.title&&current.title!==target.title){
      // The same activity can also be updated through notes in this batch.
      const update=ctx.mergeUpdate||add;
      update({op:'update',id:target.id,rev:target.rev,title:current.title});
    }
    const plan=interval(current,old);
    if(!unchanged(plan,prev))moves.push({prev,plan,action});
  }
  for(const [id,row] of next){
    if(prior.has(id)||locked(row))continue;
    // A restored task may expose an old, previously hidden slot.
    const prev=saved.get(ref(id));
    if(prev){
      if(unchanged(interval(row),prev)&&(!row.taskId||ref(row.taskId)===prev.target))continue;
      throw Error('时段标识已存在，请刷新后重试。');
    }
    inserts.push(row);
  }
  function write(action,plan){
    // External events are not persisted. Local collisions are checked again
    // by the transaction, including records outside the projected desk.
    if(!allow)checkCalendarSlots([plan],external);
    return add({...action,...plan,overlap:allow});
  }
  for(const action of removals)add(action);
  // Vacate the old positions first when a batch is shifted along a day.
  // Never grant implicit overlap permission to break a circular move.
  while(moves.length){
    const ready=moves.findIndex(m=>!moves.some(n=>n!==m&&intersects(m.plan,n.prev)));
    const [{action,plan}]=moves.splice(Math.max(ready,0),1);
    write(action,plan);
  }
  for(const row of inserts){
    const target=newTarget(row,after,ctx,followups,resolve);
    register(row.id,write({op:'slot',target},interval(row)));
  }
}
