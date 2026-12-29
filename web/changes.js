// Merge a delta into the same owner snapshot used to request it. No mutation
// of that snapshot, and no reuse of its derived indexes or editor drafts.
const owners={
  items:['id'],edges:['src','dst'],progress:['project'],activities:['target'],
  bodies:['target'],slots:['target'],commitments:['target'],baselines:[],reviews:[]
};
const validInt=n=>Number.isSafeInteger(n)&&n>=0;
function mergePart(previous,patch,keys,affected,replace){
  if(!patch||!validInt(patch.total)||!Array.isArray(patch.rows))return null;
  const touches=r=>keys.some(key=>affected.has(r[key]));
  const rest=keys.length?previous.filter(r=>!touches(r)):replace?[]:previous;
  if(rest.length+patch.rows.length!==patch.total)return null;
  const merged=Array(patch.total);
  let last=-1;
  for(const record of patch.rows){
    if(!Array.isArray(record)||record.length!==2)return null;
    const [at,row]=record;
    if(!validInt(at)||at<=last||at>=merged.length||!row||typeof row!=='object')return null;
    if(keys.length&&!touches(row))return null;
    merged[at]=row;last=at;
  }
  let j=0;
  for(let i=0;i<merged.length;i++)if(merged[i]===undefined)merged[i]=rest[j++];
  return merged;
}

function mergeCompletedOn(previous={},dates,affected){
  if(dates===undefined)return previous;
  if(!dates||typeof dates!=='object'||Array.isArray(dates)||
    Object.entries(dates).some(([id,day])=>!affected.has(id)||typeof day!=='string'||!/^\d{4}-\d\d-\d\d$/.test(day)))return null;
  let result=previous;
  for(const id of affected){
    const day=dates[id];
    if(previous[id]===day)continue;
    if(result===previous)result={...previous};
    if(day===undefined)delete result[id];
    else result[id]=day;
  }
  return result;
}

export function applyChanges(state,payload){
  if(!state||state.deviceScope||payload?.mode!=='delta')return null;
  const {workspace,after,version,zone,today,demo,period,seq,pending,parts}=payload;
  if(workspace!==state.workspace||after!==state.version||demo!==state.demo||zone!==state.zone||
    !validInt(version)||!validInt(after)||version<after||!period||!today||!parts||
    !Array.isArray(payload.affected)||!Array.isArray(state.history)||!Array.isArray(pending)||
    Object.keys(parts).some(k=>!Object.hasOwn(owners,k)))return null;
  if(seq!==null&&(!validInt(seq)||seq!==(state.history[0]?.seq??0)))return null;
  const affected=new Set(payload.affected);
  if(affected.size!==payload.affected.length||affected.has(null))return null;
  let history=state.history;
  if(version>after){
    const added=payload.history;
    if(!Array.isArray(added)||!added.length||added.length>250)return null;
    if(affected.size&&parts.items?.rows?.length!==affected.size)return null;
    if(seq===null&&(!parts.reviews||!parts.baselines))return null;
    if(seq!==null&&added.some((e,n)=>e?.seq!==seq+added.length-n))return null;
    history=seq===null?added:[...added,...history].slice(0,250);
  }else if(affected.size||Object.keys(parts).length||payload.history)return null;

  const completedOn=mergeCompletedOn(state.completedOn,payload.completedOn,affected);
  if(!completedOn)return null;
  const raw={version,workspace,zone,today,demo,pending,period,history,completedOn};
  for(const [name,ops] of [['taskUpdates',['state','task-result']],['projectUpdates',['state','progress','backfill','milestone']]]){
    if(!Array.isArray(state[name]))return null;
    if(version>after&&(seq===null||payload.history.some(e=>ops.includes(e.op)))){
      const events=payload[name];
      if(!Array.isArray(events)||events.some((e,i)=>!validInt(e?.seq)||e.seq<=(seq??0)||
        (i>0&&e.seq>=events[i-1].seq)||e.seq>history[0].seq))return null;
      raw[name]=seq===null?events:[...events,...state[name]];
    }else raw[name]=state[name];
  }
  for(const [key,fields] of Object.entries(owners)){
    if(!Array.isArray(state[key]))return null;
    const rows=Object.hasOwn(parts,key)
      ? mergePart(state[key],parts[key],fields,affected,seq===null)
      : state[key];
    if(!rows)return null;
    raw[key]=rows;
  }
  return raw;
}
