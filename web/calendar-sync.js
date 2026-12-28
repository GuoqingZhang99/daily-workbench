// The host stays local; no externally reachable webhook or persisted events.
// The timer is armed by a successful load or failure, never by an unused tab.
export const calendarInterval = 30000;

// A cancelled or recycled task keeps its appointments in SQLite. They are
// intentionally absent from the visible agenda. On reactivation check those
// saved times against the current read-only layer, not the displayed rows.
function restoringOverlap(state,google,actions){
  if(!google?.enabled||!google.events?.length)return;
  const restoring=new Set();
  for(const a of actions){
    if(!a.id||!['task-restore','task-stage','state','update'].includes(a.op))continue;
    const task=state.items.find(t=>t.id===a.id);
    if(task?.kind!=='task')continue;
    if(a.op==='task-restore'&&task.details.trashedAt&&!task.details.recycle?.archived&&task.state!=='cancelled'||
       a.op==='update'&&task.archived&&a.archived===false&&task.state!=='cancelled'||
       (a.op==='state'||a.op==='task-stage')&&task.state==='cancelled'&&(a.stage??a.state)!=='cancelled')
      restoring.add(a.id);
  }
  if(!restoring.size)return;
  const minute=s=>Number(s.slice(0,2))*60+Number(s.slice(3));
  return state.slots.find(x=>restoring.has(x.target)&&x.day>=state.today&&google.events.some(g=>
    g.date===x.day&&g.busy!==false&&minute(x.time)<minute(g.end)&&minute(g.start)<minute(x.time)+x.minutes));
}

// Google approval only acknowledges the visible external conflict. Local
// conflicts still require a separate, version-checked server response.
export async function sendWithRestoreCheck(state,google,actions,send,ask=message=>window.confirm(message)){
  const slot=restoringOverlap(state,google,actions);
  if(slot&&!ask('恢复任务后，'+slot.day+' '+slot.time+' 的原时段会与 Google 日历的忙碌时间重叠。仍要恢复吗？'))
    throw Error('已取消恢复，原安排未改变。');
  try{return await send(actions)}
  catch(err){
    if(!err.data?.restoring||actions.length!==1||actions[0].allowOverlap||
       !ask(err.message+'。仍要恢复并允许这些安排重叠吗？'))throw err;
    return send([{...actions[0],allowOverlap:true}]);
  }
}

export function calendarAutoSync({active,load,events=window,page=document,now=Date.now,
    schedule=setTimeout,cancel=clearTimeout}){
  let timeout,previous=null,pending=false,failures=0,closed=false,lastWake=-Infinity,queued=false;
  const clear=()=>{if(timeout!==undefined)cancel(timeout);timeout=undefined};
  const arm=delay=>{
    clear();
    if(closed||!active())return;
    timeout=schedule(()=>void check(false),delay);
    timeout?.unref?.();
  };
  function observed(result){
    if(closed||!result||previous===result)return;
    previous=result;
    if(result.mode==='hidden'||result.mode==='demo'||result.mode==='off'){
      clear();failures=0;return;
    }
    if(result.mode!=='live'&&result.mode!=='failed')return;
    failures=result.mode==='failed'?Math.min(4,failures+1):0;
    const delay=failures?Math.min(60000,10000*2**(failures-1)):calendarInterval;
    arm(delay);
  }
  async function check(wake=true){
    if(closed||!active())return;
    if(wake&&now()-lastWake<800)return;
    if(wake)lastWake=now();
    if(pending){if(wake)queued=true;return}
    clear();pending=true;
    let result;
    try{result=await load()}
    catch{result={mode:'failed'}}
    finally{pending=false}
    if(closed)return;
    if(result)observed(result);
    if(queued){queued=false;arm(250)}
    else if(timeout===undefined&&(!result||result.mode==='live'||result.mode==='failed'))arm(calendarInterval);
  }
  const wake=()=>{if(!page.hidden)void check(true)};
  const online=()=>{lastWake=-Infinity;wake()};
  const restore=event=>{if(event.persisted)online()};
  const listeners=[[events,'online',online],[events,'pageshow',restore],[events,'focus',wake],[page,'visibilitychange',wake]];
  for(const [target,name,handler] of listeners)target.addEventListener?.(name,handler);
  return {observed,check,close(){
    closed=true;clear();
    for(const [target,name,handler] of listeners)target.removeEventListener?.(name,handler);
    previous=null;
  }};
}
