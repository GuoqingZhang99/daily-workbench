import {recordCommands,recordLinks} from './desk-record-commands.js';
import {taskCommands} from './desk-task-commands.js';
import {slotCommands} from './desk-slot-commands.js';

// Store.apply resolves $N against the result of action N, including actions
// that do not create anything. Splitting a batch would invalidate these IDs.
const maxActions=60;

// A life entry can be edited from both a note and its appointment. Those
// views share a revision, so apply one patch or reject contradictory edits.
function mergeFields(previous,patch){
  const fields={...previous};
  for(const [key,value] of Object.entries(patch)){
    if(key==='details')fields.details=mergeFields(previous.details||{},value);
    else if(Object.hasOwn(previous,key)&&previous[key]!==value)
      throw Error('同一条记录在两处有不同的修改，请统一内容后再保存。');
    else fields[key]=value;
  }
  return fields;
}

// A layout's sort order may put a dependent before its prerequisite. Keep
// commands on each item together, including their successive revision checks.
function inDependencyOrder(queue,edges){
  if(queue.length<2)return queue;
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

export function buildDeskCommands(before,after,state,{stop,start,allowOverlap=false}={}){
  const actions=[],last=[],bodies=[],notices=[],bindings=new Map();
  let count=0;
  function enqueue(queue,action){
    if(++count>maxActions)
      throw new RangeError(`一次最多保存 ${maxActions} 个操作，请分次修改。`);
    queue.push(action);
  }
  const add=action=>{enqueue(actions,action);return '$'+(actions.length-1)};
  const ref=id=>bindings.get(id)??id;
  const ctx={
    state,add,ref,allowOverlap:allowOverlap===true,
    mergeUpdate(action){
      const i=actions.findIndex(a=>a.op==='update'&&a.id===action.id&&a.rev===action.rev);
      if(i<0)return add(action);
      actions[i]=mergeFields(actions[i],action);
      return '$'+i;
    },
    register(localId,alias){
      if(bindings.has(localId)&&bindings.get(localId)!==alias)throw Error('新增记录的临时编号重复，请重新操作。');
      bindings.set(localId,alias);
    },
    body(id,text){bodies.push({id,text})},
    notice(text){notices.push(text)},
    finish(action){enqueue(last,action)}
  };

  // Stopping a timer leaves the item's revision intact. Links and slots
  // still need open targets, so complete or recycle them only afterwards.
  if(stop)add({op:'activity',type:'stop',id:stop});
  recordCommands(before,after,ctx);
  taskCommands(before,after,ctx);
  recordLinks(before,after,ctx);
  slotCommands(before,after,ctx);
  actions.push(...inDependencyOrder(last,state.edges||[]));
  if(start)add({op:'activity',type:'start',id:ref(start)});

  // Markdown is saved separately, after the caller resolves $N to a UUID.
  return {actions,bindings:Object.fromEntries(bindings),
    bodies:bodies.map(({id,text})=>({id:ref(id),text})),notices};
}
