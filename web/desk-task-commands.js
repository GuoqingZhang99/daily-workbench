import {asQuadrant, flagsOf, stageOf, stages} from './task-state.js';

const labels=new Map(Object.entries(stages).map(([key,label])=>[label,key]));
labels.set('完成','done');
labels.set('等待','question');
labels.set('已作废','cancelled');
const changed=(before,after,key)=>Object.hasOwn(after,key)&&after[key]!==before?.[key];
const closed=stage=>stage==='done'||stage==='cancelled';
const editable=['title','projectId','note','due','estimate','minutes','important','urgent',
  'priority','stage','state','done','date','planDate','planFrom'];
function conflict(){
  throw Object.assign(Error('任务已变化，请刷新后再修改。'),{code:409});
}
function taskIndex(tasks){
  const rows=new Map();
  for(const t of tasks){
    if(!t.id||typeof t.id!=='string'||t.id.startsWith('$')||rows.has(t.id))
      throw Error('任务编号无效或重复，请重新加载工作台。');
    rows.set(t.id,t);
  }
  return rows;
}
function parentId(projectId,ctx){
  if(!projectId)return null;
  // Only the assembler can issue a reference to an earlier action.
  if(typeof projectId!=='string'||projectId.startsWith('$'))throw Error('项目编号无效，请重新选择。');
  return ctx.ref(projectId);
}

// The templates edit the Chinese label, the checkbox or the stage code.
// The other two fields can still contain the old projection.
function nextStage(before,after,current){
  let value;
  if(!before)value=after.done?'done':after.state||after.stage||'open';
  else if(changed(before,after,'state'))value=after.state;
  else if(changed(before,after,'stage'))value=after.stage;
  else if(changed(before,after,'done'))value=after.done?'done':'open';
  else return current;
  const stage=labels.get(value)||value;
  if(!Object.hasOwn(stages,stage))throw Error('无法识别任务状态，请重新选择。');
  return stage;
}

function newTask(t,ctx){
  const priority=Number(t.priority??2);
  const details={estimate:Number(t.estimate??t.minutes??30)};
  if(t.note)details.summary=t.note.trim();
  if(t.important!=null||t.urgent!=null){
    details.quadrant=asQuadrant({important:t.important??priority===3,urgent:t.urgent});
  }
  const id=ctx.add({op:'create',kind:'task',title:t.title.trim(),
    parent:parentId(t.projectId,ctx),due:t.due||null,priority,details});
  ctx.register(t.id,id);
  return {id,kind:'task',rev:1,state:'open',details,priority};
}

function editTask(before,t,item,write,ctx){
  const patch={},details={};
  if(changed(before,t,'title')&&t.title.trim()!==item.title)patch.title=t.title.trim();
  if(changed(before,t,'projectId')){
    const parent=parentId(t.projectId,ctx);
    if(parent!==item.parent)patch.parent=parent;
  }
  if(changed(before,t,'due')&&(t.due||null)!==item.due)patch.due=t.due||null;
  if(changed(before,t,'note')&&(t.note||'').trim()!==(item.details.summary||'')){
    details.summary=(t.note||'').trim();
  }
  // A timed row displays the length of its selected interval in minutes.
  // Its independent estimate is only edited through the estimate field.
  const estimate=changed(before,t,'estimate')?Number(t.estimate||0):
    changed(before,t,'minutes')&&!before.time&&!t.time?Number(t.minutes):undefined;
  if(estimate!==undefined&&estimate!==(item.details.estimate??0))details.estimate=estimate;

  // The native importance action also records/restores the previous priority.
  // Apply it first so an explicit simultaneous priority edit wins exactly once.
  const flags=flagsOf(item);
  let priority=item.priority,hasQuadrant=!!item.details.quadrant;
  for(const flag of ['important','urgent']){
    if(!changed(before,t,flag)||t[flag]===flags[flag])continue;
    write({op:'task-flag',flag,value:t[flag]});
    hasQuadrant=true;
    if(flag==='important'){
      if(t.important)priority=3;
      else if(priority===3)priority=item.details.priorImportancePriority??2;
    }
  }
  if(changed(before,t,'priority')&&Number(t.priority)!==priority){
    patch.priority=Number(t.priority);
    // Older tasks infer importance from priority until a flag is set. Pin
    // the displayed flags only if a priority edit would otherwise flip one.
    if(!hasQuadrant&&typeof t.important==='boolean'&&t.important!==(patch.priority===3))
      details.quadrant=asQuadrant(flags);
  }
  if(Object.keys(details).length)patch.details=details;
  if(Object.keys(patch).length)write({op:'update',...patch});
}

function planChanges(before,t,id,active,ctx){
  const add=day=>ctx.add({op:'commit',id,day,unit:'day'});
  const remove=day=>ctx.add({op:'commit',id,day,unit:'day',active:false});
  const explicit=changed(before,t,'planDate');
  if(before&&!explicit&&!changed(before,t,'date'))return;
  // A projection can show a deadline or an appointment even without a day
  // commitment. An explicit planDate can add that same day to the plan.
  const from=explicit?t.planFrom??before?.date:before?.date;
  const to=explicit?t.planDate:t.date;
  // Commitments have their own rows and do not advance the task revision.
  // Check just the selected source. Other days can change independently.
  if(from&&Array.isArray(before?.dayPlans)&&before.dayPlans.includes(from)!==active.has(from))conflict();
  if(active.has(from)){
    if(from===to)return;
    if(to)ctx.add({op:'defer',id,from,to,moveSlots:false});
    else remove(from);
  }else if(to&&!active.has(to)){
    add(to);
  }
}

export function taskCommands(before,after,ctx){
  const old=taskIndex(before.tasks),next=taskIndex(after.tasks);
  const current=new Map(ctx.state.items.map(item=>[item.id,item]));
  const plans=new Map();
  for(const row of ctx.state.commitments||[]){
    if(row.unit!=='day'||!row.active)continue;
    if(!plans.has(row.target))plans.set(row.target,new Set());
    plans.get(row.target).add(row.first);
  }
  const finish=action=>ctx.finish?ctx.finish(action):ctx.add(action);
  for(const t of next.values()){
    const prior=old.get(t.id);
    old.delete(t.id);
    if(prior&&!!prior.trashedAt===!!t.trashedAt&&!!prior.archived===!!t.archived&&
      !editable.some(key=>changed(prior,t,key)))continue;
    let item=current.get(ctx.ref(t.id));
    if(prior&&(!item||prior.rev!=null&&prior.rev!==item.rev))conflict();
    if(item&&item.kind!=='task')conflict();
    if(!item)item=newTask(t,ctx);
    else if(!prior&&!item.details.trashedAt&&!item.archived)conflict();
    const {id}=item;
    let rev=item.rev;
    const write=(action,last=false)=>{
      const command={...action,id,rev:rev++};
      if(last)finish(command);else ctx.add(command);
    };
    const overlap=ctx.allowOverlap===true||t.allowOverlap===true&&!prior?.allowOverlap?{allowOverlap:true}:{};
    const active=plans.get(id)||new Set();
    if(item.details.trashedAt){
      if(t.trashedAt)continue;
      if(prior&&!prior.trashedAt)conflict();
      write({op:'task-restore',...overlap,...(t.detach===true?{detach:true}:{})});
      if(!prior||item.details.recycle?.archived)continue;
      for(const row of item.details.recycle?.plan||[])if(row.unit==='day')active.add(row.first);
      // Continue diffing against what the restore command already changed.
      item={...item,archived:false,parent:t.detach===true?null:item.parent};
    }else if(item.archived&&!t.archived){
      if(prior&&!prior.archived)conflict();
      const parent=prior&&changed(prior,t,'projectId')?parentId(t.projectId,ctx):item.parent;
      write({op:'update',archived:false,...overlap,...(parent!==item.parent?{parent}:{})});
      if(!prior)continue;
      item={...item,archived:false,parent};
    }
    if(prior)editTask(prior,t,item,write,ctx);
    const currentStage=stageOf(item),stage=nextStage(prior,t,currentStage);
    const changeStage=()=>write({op:'task-stage',stage,...overlap},closed(stage));
    if(stage!==currentStage&&!closed(stage))changeStage();
    if(!t.trashedAt&&!t.archived)planChanges(prior,t,id,active,ctx);
    // Scheduling and attaching a feedback action both require an open task.
    if(stage!==currentStage&&closed(stage))changeStage();
    if(t.trashedAt)write({op:'task-trash'},true);
    else if(t.archived&&!item.archived)write({op:'update',archived:true},true);
  }
  // Some layouts remove a row from the array. The database keeps the item,
  // its relationships, appointments and original commitments for undo.
  for(const t of old.values()){
    const item=current.get(ctx.ref(t.id));
    if(item?.kind==='task'&&!item.details.trashedAt){
      if(t.rev!=null&&t.rev!==item.rev)conflict();
      finish({op:'task-trash',id:item.id,rev:item.rev});
    }
  }
}
