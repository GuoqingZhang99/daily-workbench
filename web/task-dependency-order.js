// Match checkPredecessors in server/writes.mjs. Archiving unfinished work
// hides it from the task list but does not lift its successors' restriction.
const unfinished=t=>t?.kind==='task'&&!t.details?.trashedAt&&t.state!=='done'&&t.state!=='cancelled';

// Filter the dependent side only. A prerequisite may belong to a different
// project or fall outside the current search. Never expose its ID or title.
export function taskBlockers(s,tasks=s.byKind.task){
  const visible=new Set(),blocked=new Map();
  for(const task of tasks){
    if(unfinished(task)&&!task.archived&&!task.details?.private)visible.add(task.id);
  }
  for(const {src,dst,role} of s.edges||[]){
    if(role!=='depends'||!visible.has(src)||!unfinished(s.map.get(dst)))continue;
    if(!blocked.has(src))blocked.set(src,{count:0});
    blocked.get(src).count++;
  }
  return blocked;
}

// Preserve the first available item in display order and the order of its
// revision checks. The server still checks prerequisites outside the batch.
export function inDependencyOrder(queue,edges=[]){
  if(!queue.length)return queue;
  const pending=new Map(),ordered=[];
  for(const action of queue){
    if(!pending.has(action.id))pending.set(action.id,{actions:[],requires:[]});
    pending.get(action.id).actions.push(action);
  }
  for(const {src,dst,role} of edges){
    if(role==='depends'&&pending.has(src)&&pending.has(dst))pending.get(src).requires.push(dst);
  }
  while(pending.size){
    const ready=[...pending].find(([,group])=>group.requires.every(id=>!pending.has(id)));
    if(!ready)throw Error('前置关系形成循环，无法同时结束这些工作。');
    ordered.push(...ready[1].actions);
    pending.delete(ready[0]);
  }
  return ordered;
}
