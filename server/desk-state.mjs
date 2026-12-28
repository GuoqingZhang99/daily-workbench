import {isOpen,Problem} from './domain.mjs';

// A full journal read is needed here. The owner's recent history is limited
// to 250 entries, and later edits or scheduling do not change a completion day.
function completedTasks(store){
  return store.all(`WITH ranked AS (
    SELECT j.target,j.day,j.seq,j.state,
      row_number() OVER (PARTITION BY j.target,j.day ORDER BY j.seq DESC) AS pos
    FROM journal j JOIN item i ON i.id=j.target
    WHERE j.op='state' AND i.kind='task'
      AND json_extract(i.details,'$.trashedAt') IS NULL
      AND coalesce(json_extract(i.details,'$.private'),0)=0
  )
  SELECT target,day FROM ranked WHERE pos=1 AND state='done' ORDER BY day DESC,seq DESC`);
}

// Only include whole notes. The caller can distinguish an unavailable body
// from an intentionally empty one and still use the ordinary body metadata.
const maxFiles=128,maxNoteBytes=256*1024,maxTotalBytes=2*1024*1024;
function noteBodies(store,state){
  const allowed=new Set(state.items.filter(i=>i.kind==='note'&&isOpen(i)&&
    !i.details.private&&!i.details.trashedAt).map(i=>i.id));
  const recent=state.bodies.filter(b=>b.status==='ok'&&allowed.has(b.target))
    .sort((a,b)=>b.updated.localeCompare(a.updated)).slice(0,maxFiles);
  const notes=Object.create(null);
  let remaining=maxTotalBytes;
  for(const row of recent){
    let body;
    try{
      // Reuse the existing path, body_id and file hash checks. Do not scan
      // or update the index during a read of the desk.
      body=store.bodies.read(row.target);
    }catch(err){
      if((err instanceof Problem&&err.code===409)||err.syscall)continue;
      throw err;
    }
    if(body.status!=='ok'||body.hash!==row.hash)continue;
    const bytes=Buffer.byteLength(body.text);
    if(bytes>maxNoteBytes||bytes>remaining)continue;
    notes[row.target]=body.text;
    remaining-=bytes;
  }
  return notes;
}

export function deskState(store,at){
  return store.snapshot(()=>{
    const state=store.state(at);
    return {...state,taskCompletions:completedTasks(store),noteBodies:noteBodies(store,state)};
  });
}
