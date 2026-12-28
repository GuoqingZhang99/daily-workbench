// A read-only view of task execution. The project's manually confirmed
// conclusion (progressId) has its own evidence and is never rewritten here.
const visible=x=>x&&!x.details?.trashedAt&&!x.details?.private;
const usable=t=>visible(t)&&t.kind==='task'&&(!t.archived||t.state==='done');
const held=t=>t.state!=='done'&&t.state!=='cancelled';
const owner=t=>t.parent??null;
function append(map,key,value){
  if(!map.has(key))map.set(key,[]);
  map.get(key).push(value);
}

function entry(e,item,done,items,bodies){
  const source=e.source?items.get(e.source):null;
  const restricted=!!(e.privateSource||e.restricted||e.source&&(!visible(source)||source.archived));
  const body=bodies.get(e.source);
  const changed=restricted||!!source&&(source.rev!==e.sourceRev||!!body&&body.status!=='ok'||
    (body?.hash??null)!==(e.sourceHash??null));
  return {
    id:e.id,seq:e.seq,task:item.id,item,project:owner(item),kind:e.kind,at:e.at,day:e.day,actor:e.actor,
    completion:e.completion??null,completedAt:done?.at||'',current:false,
    result:restricted?'':e.result||'',evidence:restricted?'':e.evidence||'',
    source:restricted?null:e.source??null,sourceItem:restricted?null:source,
    sourceRev:restricted?null:e.sourceRev??null,sourceHash:restricted?null:e.sourceHash??null,
    changed,restricted
  };
}

// Read events in the store's journal order. Timestamps may tie. A result
// belongs to one completion of one task in one project, never to a title.
function indexUpdates(s,items){
  const events=s.taskUpdates||[],bodies=new Map((s.bodies||[]).map(b=>[b.target,b]));
  const byId=new Map(),latestDone=new Map(),current=new Map();
  const history=new Map(),results=new Map(),earlier=new Map();
  for(const e of events){
    if(e.kind!=='done')continue;
    if(!latestDone.has(e.task))latestDone.set(e.task,e);
    byId.set(e.id,e);
  }
  for(const e of events){
    const t=items.get(e.task);
    if(!usable(t))continue;
    const done=byId.get(e.completion);
    if(e.kind==='result'&&done?.task!==t.id)continue;
    const here=(e.project??null)===owner(t);
    const completed=t.state==='done'&&done&&done===latestDone.get(t.id);
    // After a move, the task stays completed. Its former project's
    // evidence and history must not travel with it.
    if(!here&&!(completed&&e.kind==='done'&&!current.has(t.id)))continue;
    const row=entry(e,t,done,items,bodies);
    if(here)append(history,owner(t),row);
    if(completed&&!current.has(t.id)&&(e.kind==='result'||e.kind==='done')){
      row.current=true;
      current.set(t.id,row);
      append(results,owner(t),row);
    }else if(e.kind==='result')append(earlier,t.id,row);
  }
  return {current,results,history,earlier};
}

// UI snapshots get a new item map after each read, including a delta.
// Cache by that map, so an entire task table only indexes the journal once.
const updateCache=new WeakMap();
function updates(s,items=s.map||new Map(s.items.map(i=>[i.id,i]))){
  const cached=updateCache.get(items);
  if(cached&&cached.events===s.taskUpdates&&cached.bodies===s.bodies)return cached.index;
  const index=indexUpdates(s,items);
  updateCache.set(items,{events:s.taskUpdates,bodies:s.bodies,index});
  return index;
}
export function taskOutcome(s,task){
  return updates(s).current.get(task.id)||null;
}
export function taskOutcomeHistory(s,task){
  return updates(s).earlier.get(task.id)||[];
}

// Offer an action only for the user's own single completion. Bulk edits,
// remote changes and already recorded results never open a form by themselves.
export function justCompleted(s,actions){
  const completed=actions.filter(a=>a.op==='task-stage'&&a.stage==='done'||a.op==='state'&&a.state==='done');
  if(completed.length!==1)return null;
  const id=completed[0].id,task=s.map?s.map.get(id):s.items.find(x=>x.id===id);
  return usable(task)&&!task.archived&&task.state==='done'&&taskOutcome(s,task)?.kind==='done'?task:null;
}

function workspace(s){
  const items=s.map||new Map(s.items.map(t=>[t.id,t]));
  const tasks=new Map(),before=new Map(),feedback=new Map();
  const busy=s.busy?.target||(s.activities||[]).find(a=>a.kind==='timer'&&!a.end_at)?.target;
  for(const item of items.values()){
    if(usable(item)&&item.state!=='cancelled')append(tasks,owner(item),item);
  }
  function relate(f,x){
    if(f?.kind!=='feedback'||!visible(f)||f.archived||f.state==='closed')return;
    const project=x?.kind==='project'?x.id:usable(x)&&x.state!=='cancelled'?owner(x):null;
    if(!project)return;
    if(!feedback.has(project))feedback.set(project,new Set());
    feedback.get(project).add(f);
  }
  for(const edge of s.edges||[]){
    const a=items.get(edge.src),b=items.get(edge.dst);
    if(edge.role==='depends'&&a?.kind==='task'&&b?.kind==='task'&&visible(a)&&visible(b)){
      // An unfinished archived prerequisite still blocks execution.
      append(before,a.id,b);
    }else if(edge.role==='related'||edge.role==='responds'){
      relate(a,b);relate(b,a);
    }
  }
  return {...updates(s,items),items,tasks,before,feedback,busy};
}

// Checking direct blockers alone is insufficient when an indirect ancestor
// is reopened after a task in the middle of the chain was completed.
function independent(ready,before){
  const ids=new Set(ready.map(t=>t.id)),pending=[...ids],seen=new Set();
  while(pending.length){
    const id=pending.pop();
    if(seen.has(id))continue;
    seen.add(id);
    for(const parent of before.get(id)||[]){
      if(ids.has(parent.id))return false;
      pending.push(parent.id);
    }
  }
  return true;
}

function statusOf(p,{done,total,pending,ready,parallel,awaitingAcceptance,blocked}){
  if(p.archived)return '项目已归档';
  if(p.state==='done')return '项目已验收';
  if(p.state==='cancelled')return '项目已取消';
  if(p.state==='paused')return '项目已暂停';
  if(awaitingAcceptance)return '待项目验收';
  if(total&&total===done&&!pending.length)return '待验收里程碑';
  if(parallel)return ready.length+' 项可并行';
  if(ready.length===1&&ready[0].state==='doing')return '1 项进行中';
  if(ready.length)return ready.length+' 项可推进';
  if(blocked)return blocked+' 项等待前置';
  return total>done?total-done+' 项暂未开始':'';
}

function summarize(p,data){
  const {latest,done,total,pending,feedback}=data;
  const status=statusOf(p,data);
  const parts=[];
  if(latest){
    const verb=latest.kind==='reopened'?'已重开':latest.kind==='cancelled'?'已取消':'已完成';
    parts.push(verb+'「'+latest.item.title+'」');
  }else if(done)parts.push('已完成 '+done+'/'+total+' 项');
  if(status)parts.push(status);
  if(pending.length)parts.push(pending.length+' 项待补成果');
  if(feedback.length)parts.push(feedback.length+' 条反馈待跟进');
  return {...data,status,summary:parts.join('，'),at:latest?.at||''};
}

function derive(w,p,graph){
  const history=w.history.get(p.id)||[],results=w.results.get(p.id)||[];
  const tasks=w.tasks.get(p.id)||[],pending=[],ready=[];
  const closed=p.archived||['paused','cancelled','done'].includes(p.state);
  let done=0,blocked=0;
  for(const task of tasks){
    if(task.state==='done'){
      done++;
      if(task.details?.resultRequired&&w.current.get(task.id)?.kind!=='result')pending.push(task);
      continue;
    }
    const row=graph?.byId?.get(task.id);
    if(row?row.blocked:(w.before.get(task.id)||[]).some(held))blocked++;
    else if(!closed&&(task.state==='open'||task.state==='doing'))ready.push(task);
  }
  const rank=t=>t.id===w.busy?0:t.state==='doing'?1:2;
  ready.sort((a,b)=>rank(a)-rank(b)||(a.due||'~').localeCompare(b.due||'~')||b.priority-a.priority);
  const total=tasks.length,feedback=[...(w.feedback.get(p.id)||[])];
  const latest=history.find(e=>e.current||e.kind==='reopened'&&held(e.item)||
    e.kind==='cancelled'&&e.item.state==='cancelled')||null;
  const awaitingAcceptance=!closed&&total>0&&done===total&&!pending.length&&
    !(p.details?.milestones||[]).some(m=>!m.completed);
  const parallel=ready.length>1&&independent(ready,w.before);
  return summarize(p,{done,total,ready,blocked,pending,parallel,awaitingAcceptance,feedback,latest,results,history});
}

export function projectProgress(s,p,graph){
  return derive(workspace(s),p,graph);
}
export function progressByProject(state){
  const w=workspace(state),result=new Map();
  for(const p of w.items.values()){
    if(p.kind==='project'&&visible(p))result.set(p.id,derive(w,p));
  }
  return result;
}

// Keep the completion and every later supplement as separate actions. The
// newest result supersedes its previous text without invalidating the check.
export function projectTimeline(s,p,updates=projectProgress(s,p)){
  if(!visible(p))return [];
  const current=new Set(updates.results.map(e=>e.completion));
  const rows=updates.history.map(e=>({...e,currentCompletion:!!e.completion&&current.has(e.completion)}));
  const confirmed=new Map();
  for(const e of s.projectUpdates||[]){
    if(e.project!==p.id)continue;
    if(e.kind==='manual')confirmed.set(e.recordId,e);
    else if(['accepted','project-reopened','milestone-accepted','milestone-reopened'].includes(e.kind))
      rows.push(e);
  }
  const items=s.map||new Map(s.items.map(i=>[i.id,i]));
  const bodies=new Map((s.bodies||[]).map(b=>[b.target,b]));
  for(const fact of s.progress||[]){
    if(fact.project!==p.id)continue;
    const event=confirmed.get(fact.id);
    const source=fact.source?items.get(fact.source):null,body=bodies.get(fact.source);
    const restricted=!!(fact.privateSource||fact.source&&!visible(source));
    const changed=restricted||!!source&&(source.archived||source.rev!==fact.source_rev||
      !!body&&body.status!=='ok'||(body?.hash??null)!==(fact.source_hash??null));
    const record=restricted?{id:fact.id,project:fact.project,effective:fact.effective,
      confirmed:fact.confirmed,actor:fact.actor,privateSource:true}:fact;
    rows.push({id:event?.id||'manual:'+fact.id,kind:'manual',project:p.id,record,
      at:fact.confirmed,day:fact.effective,actor:fact.actor,seq:event?.seq,backfill:!!event?.backfill,
      current:p.details?.progressId===fact.id,sourceItem:restricted||source?.archived?null:source,
      restricted,changed});
  }
  // Legacy imported facts can lack a journal sequence. Their recorded
  // confirmation time is the only chronological evidence available.
  if(rows.every(e=>Number.isSafeInteger(e.seq)))rows.sort((a,b)=>b.seq-a.seq);
  else rows.sort((a,b)=>b.at.localeCompare(a.at)||(b.seq||0)-(a.seq||0));
  return rows;
}
