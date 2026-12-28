import {active,projectInfo} from './ui.js';

// A stored edge runs from the dependent task to its prerequisite. Keep the
// inverse index for displaying successors and checking proposed new edges.
function graph(s){
  const before=new Map(),after=new Map();
  function add(map,id,other){
    if(!map.has(id))map.set(id,new Set());
    map.get(id).add(other);
  }
  function connect(src,dst,remove=false){
    if(remove){
      before.get(src)?.delete(dst);
      after.get(dst)?.delete(src);
    }else{
      add(before,src,dst);
      add(after,dst,src);
    }
  }
  for(const {src,dst,role} of s.edges||[]){
    if(role!=='depends'||s.map.get(src)?.kind!=='task'||s.map.get(dst)?.kind!=='task')continue;
    connect(src,dst);
  }
  const visible=id=>{
    const t=s.map.get(id);
    return t&&!t.details?.private&&!t.details?.trashedAt;
  };
  const neighbors=(map,id)=>[...(map.get(id)||[])].filter(visible).map(key=>s.map.get(key));
  return {before,after,visible,neighbors,connect};
}

// Use the full graph here, including edges retained in the recycle bin.
// This matches the Store's cycle check even across project boundaries.
function reachable(map,id){
  const seen=new Set(),pending=[id];
  while(pending.length){
    for(const next of map.get(pending.pop())||[]){
      if(seen.has(next))continue;
      seen.add(next);pending.push(next);
    }
  }
  return seen;
}

function unavailable(t){
  return t.details?.trashedAt?'任务已移入回收站':t.archived?'任务已归档':t.state==='cancelled'?'任务已取消':'';
}
function readOnlyReason(s,t){
  return t.state==='done'?'已完成，前置只读':s.busy?.target===t.id?'专注中，前置只读':
    t.state==='doing'?'进行中，前置只读':'';
}
function access(s,t){
  const p=s.map.get(t.parent);
  const eligible=!unavailable(t)&&(!t.parent||p?.kind==='project'&&active(p));
  const canAddAfter=eligible&&!!t.parent;
  const canAddParallel=canAddAfter&&t.state!=='done';
  const canEdit=eligible&&!readOnlyReason(s,t);
  return {canEdit,canAddBefore:canEdit&&canAddAfter,canAddAfter,canAddParallel};
}
export function canEditPrerequisites(s,task){
  return task?.kind==='task'&&access(s,task).canEdit;
}

// The general task page also accepts independent or cross-project work.
// Its single-link selector must not offer the other orientation of an
// existing path. The project editor manages both lists in one batch.
export function availableLinks(s,task,side){
  const reverse=side==='after';
  if(!['before','after'].includes(side)||task?.kind!=='task'||unavailable(task)||
      (!reverse&&!canEditPrerequisites(s,task)))return [];
  const g=graph(s),connected=g[side].get(task.id);
  const cycle=reachable(reverse?g.before:g.after,task.id);
  return s.byKind.task.filter(x=>x.id!==task.id&&!unavailable(x)&&!x.details.private&&
    !connected?.has(x.id)&&!cycle.has(x.id)&&(!reverse||canEditPrerequisites(s,x)));
}

// Longest path through this project's rows. A prerequisite in another
// project still blocks work, but does not create an empty local level.
function placeRows(g,byId){
  const pending=[],indegree=new Map(),rank=new Map();
  for(const id of new Set([...g.before.keys(),...g.after.keys()])){
    if(!g.visible(id))continue;
    const count=g.neighbors(g.before,id).length;
    if(!count)pending.push(id);
    indegree.set(id,count);
  }
  for(let i=0;i<pending.length;i++){
    const id=pending[i],next=(rank.get(id)||0)+Number(byId.has(id));
    for(const child of g.neighbors(g.after,id)){
      rank.set(child.id,Math.max(rank.get(child.id)||0,next));
      indegree.set(child.id,indegree.get(child.id)-1);
      if(!indegree.get(child.id))pending.push(child.id);
    }
  }
  const levels=[];
  for(const row of byId.values()){
    row.level=rank.get(row.task.id)||0;
    (levels[row.level]??=[]).push(row);
  }
  return levels;
}

export function projectDependencies(s,p,g=graph(s)){
  const byId=new Map(),ready=[],blocked=[];
  for(const task of projectInfo(s,p).list){
    const {id}=task,done=task.state==='done';
    const before=g.neighbors(g.before,id),after=g.neighbors(g.after,id);
    // Reopened prerequisites do not silently change a completed task.
    const blockedBy=done?[]:before.filter(t=>t.state!=='done'&&t.state!=='cancelled');
    let downstream;
    const row={task,before,after,blockedBy,done,blocked:!!blockedBy.length,
      ready:!done&&!blockedBy.length,...access(s,task),
      get downstreamIds(){return downstream??=reachable(g.after,id)},
      get parallel(){
        if(!this.ready)return [];
        const upstream=reachable(g.before,id);
        return ready.filter(r=>r.task!==task&&!upstream.has(r.task.id)&&!this.downstreamIds.has(r.task.id))
          .map(r=>r.task);
      }
    };
    byId.set(id,row);
    if(row.ready)ready.push(row);
    if(row.blocked)blocked.push(row);
  }
  const levels=placeRows(g,byId);
  return {rows:levels.flat(),levels,byId,ready,blocked};
}

function current(s,task){
  const item=s.map.get(task?.id);
  if(!item||item.kind!=='task'||item.parent!==task.parent)throw Error('任务归属已变化，请重新打开项目。');
  return item;
}
function dependency(id,target){
  return {op:'link',id,target,role:'depends'};
}
function batch(actions){
  if(actions.length>60)throw Error('一次最多保存 60 个操作，请减少本次变更。');
  return actions;
}

// Only the dependent task owns the restriction on editing its prerequisites.
// A completed prerequisite can still have new, unstarted successors.
function lock(s,t,side,other){
  if(other.parent!==t.parent)return '跨项目保留';
  return unavailable(t)||unavailable(other)||(!access(s,t).canAddAfter?'项目关系只读':
    readOnlyReason(s,side==='before'?t:other));
}

// An omitted side is unchanged. An empty selection removes only the links
// the editor can manage. Stage removals before insertions so that a deliberate
// reversal can be committed atomically without a transient cycle.
function prepare(s,t,draft={}){
  const g=graph(s),removed=[],added=[];
  for(const side of ['before','after']){
    if(!Object.hasOwn(draft,side))continue;
    const ids=draft[side],label=side==='before'?'前置':'后续';
    if(!ids||typeof ids==='string'||typeof ids[Symbol.iterator]!=='function')throw Error('请确认'+label+'任务选择。');
    const selected=new Set(ids),existing=g[side].get(t.id)||new Set();
    const link=id=>side==='before'?dependency(t.id,id):dependency(id,t.id);
    for(const id of existing){
      if(!selected.has(id)&&!lock(s,t,side,s.map.get(id)))removed.push({...link(id),remove:true});
    }
    for(const id of selected){
      if(existing.has(id))continue;
      if(id===t.id)throw Error('任务不能把自己设为'+label+'任务。');
      const other=s.map.get(id);
      if(other?.kind!=='task'||other.parent!==t.parent)throw Error('请从本项目中选择有效的'+label+'任务。');
      const reason=lock(s,t,side,other);
      if(reason)throw Error(reason+'。');
      added.push(link(id));
    }
  }
  const actions=[...removed,...added];
  for(const action of actions)g.connect(action.id,action.target,action.remove);
  // Every changed edge touches this task, including a pair of new links that
  // are each acyclic by themselves but would form a loop together.
  if(added.length&&reachable(g.after,t.id).has(t.id))throw Error('这组前置和后续会形成循环，请调整任务顺序。');
  return {g,actions};
}

export function relationChanges(s,task,draft){
  return batch(prepare(s,current(s,task),draft).actions);
}
export function dependencyChanges(s,task,ids){
  const t=current(s,task);
  if(!access(s,t).canEdit)throw Error('当前任务的前置关系只读。');
  return relationChanges(s,t,{before:ids});
}

function successors(s,t,g){
  return g.neighbors(g.after,t.id).filter(x=>x.parent===t.parent&&access(s,x).canEdit);
}
export function parallelSuccessors(s,task){
  const t=current(s,task);
  return access(s,t).canAddParallel?successors(s,t,graph(s)):[];
}

function branch(s,t,g){
  const before=g.neighbors(g.before,t.id);
  const blocked=before.some(x=>x.archived&&x.state!=='done'&&x.state!=='cancelled');
  return {parallelBefore:before.filter(x=>!unavailable(x)),parallelAfter:successors(s,t,g),
    parallelBlockedReason:blocked?'请先恢复已归档的未完成前置任务。':''};
}

export function relationChoices(s,task,draft){
  const t=current(s,task),{g}=prepare(s,t,draft),permission=access(s,t);
  const project=s.map.get(t.parent);
  const local=project?.kind==='project'?projectDependencies(s,project,g).byId:new Map();
  function choices(side,opposite){
    const selected=g[side].get(t.id),cycle=reachable(g[opposite],t.id);
    const ids=new Set([...(selected||[]),...local.keys()]);
    const result=[];
    for(const id of ids){
      if(id===t.id||!g.visible(id))continue;
      const other=s.map.get(id),chosen=!!selected?.has(id);
      if(!chosen&&unavailable(other))continue;
      const reason=lock(s,t,side,other)||(cycle.has(id)?
        (side==='before'?'已是后续，选择会形成循环':'已是前置，选择会形成循环'):'');
      result.push({task:other,selected:chosen,disabled:!!reason,reason});
    }
    return result;
  }
  return {before:choices('before','after'),after:choices('after','before'),
    canEditBefore:permission.canEdit,canEditAfter:permission.canAddAfter,...permission,
    ...branch(s,t,g),canParallelWith:local.get(t.id)?.parallel||[]};
}

// $0 is resolved by Store.apply in the same atomic command as the new task.
// A parallel branch inherits direct prerequisites and rejoins only at the
// unstarted local successors shown in the confirmation.
export function createTaskSteps(s,task,title,mode,draft){
  const t=current(s,task),name=String(title??'').trim();
  if(!name||name.length>240)throw Error('任务名称需为 1 至 240 个字符。');
  if(!['before','after','parallel'].includes(mode))throw Error('请选择新增前置、后续或并行任务。');
  const permission=access(s,t);
  const allowed={before:permission.canAddBefore,after:permission.canAddAfter,parallel:permission.canAddParallel};
  if(!allowed[mode])throw Error('当前任务不能新增此关系。');
  const {g,actions:changes}=prepare(s,t,draft);
  const actions=[{op:'create',kind:'task',title:name,parent:t.parent},...changes];
  if(mode==='before')return batch([...actions,dependency(t.id,'$0')]);
  if(mode==='after')return batch([...actions,dependency('$0',t.id)]);
  const {parallelBefore,parallelAfter,parallelBlockedReason}=branch(s,t,g);
  if(parallelBlockedReason)throw Error(parallelBlockedReason);
  for(const pre of parallelBefore)actions.push(dependency('$0',pre.id));
  for(const next of parallelAfter)actions.push(dependency(next.id,'$0'));
  return batch(actions);
}
