import {range,day,itemRow,localDay,offset} from './domain.mjs';

const asRow=r=>({...r,snapshot:JSON.parse(r.snapshot)});

// Historical progress could cite feedback before the source list was narrowed.
// Visibility follows the source today, even for an immutable review snapshot.
export function privacyProjection(s){
  const feedback=new Set(s.all("SELECT id FROM item WHERE kind='feedback' AND json_extract(details,'$.private')=1").map(r=>r.id));
  const facts=new Set(),projects=new Set();
  if(feedback.size)for(const p of s.all('SELECT id,project FROM progress WHERE source IN (SELECT value FROM json_each(?))',JSON.stringify([...feedback]))){
    facts.add(p.id);projects.add(p.project);
  }
  return {feedback,facts,projects};
}
export function maskHistory(s,rows,policy=privacyProjection(s)){
  return rows.map(row=>{
    // Older relation events store two unstructured titles and only one ID.
    // Do not infer the second party from a title that might have been renamed.
    if(row.op==='link'||row.op==='unlink')return {...row,description:row.op==='link'?'已建立资料关联':'已解除资料关联'};
    if(policy.feedback.has(row.target))return {...row,description:'私密反馈记录已更新'};
    if((row.op==='progress'||row.op==='backfill')&&policy.projects.has(row.target))
      return {...row,description:row.op==='progress'?'更新项目进展':'补录历史进展'};
    return row;
  });
}
export function maskProgress(row,policy){
  if(!policy.facts.has(row.id))return row;
  // Keep the slot in ordered deltas and the original confirmation date.
  // Do not reveal a former source's ID, its title or the quoted evidence.
  return {id:row.id,project:row.project,effective:row.effective,confirmed:row.confirmed,
    actor:row.actor,result:'进展依据已转为私密',evidence:'来源受限',blocker:'',
    source:null,source_rev:null,source_hash:null,privateSource:true};
}
export function maskReview(review,policy){
  if(!policy.facts.size||!Array.isArray(review.snapshot?.progress))return review;
  return {...review,snapshot:{...review.snapshot,progress:review.snapshot.progress.filter(p=>!policy.facts.has(p.id))}};
}
export function visiblePending(s,policy){
  const pending=s.pending();
  if(!pending.length)return pending;
  const {feedback}=policy||privacyProjection(s);
  if(!feedback.size)return pending;
  const restricted=a=>[a.id,a.project,a.target,a.source,a.parent,a.nextId,a.feedback,...(a.links||[])].some(id=>feedback.has(id));
  return pending.filter(p=>!p.actions.some(restricted)&&!p.summary.some(restricted));
}
export function report(s,unit,at){
  const period=range(unit,day(at)),{first,last}=period;
  const plan=unit==='month'?null:s.get('SELECT * FROM baseline WHERE unit=? AND first=?',unit,first);
  const original=plan?JSON.parse(plan.targets):[];
  const planned=unit==='month'?[]:s.all('SELECT * FROM commitment WHERE unit=? AND first=?',unit,first);
  const deliveredRows=s.all(`WITH ranked AS (
    SELECT j.*,i.kind,i.title,row_number() OVER(PARTITION BY j.target ORDER BY j.seq DESC) AS pos
    FROM journal j JOIN item i ON j.target=i.id
    WHERE i.kind IN ('task','project') AND j.day BETWEEN ? AND ? AND j.op='state')
    SELECT * FROM ranked WHERE pos=1 AND state='done' ORDER BY seq DESC`,first,last);
  const final=deliveredRows.filter(e=>e.kind==='task');
  const completedProjects=deliveredRows.filter(e=>e.kind==='project').map(e=>({id:e.target,title:e.title,plan:e.parent,day:e.day,evidence:e.description}));
  const actual=final.map(e=>e.target);
  // Timestamps can coincide inside one batch. The sequence of freeze and join
  // events, scoped by period, distinguishes late additions from old removals.
  const key=unit+':'+first;
  const sealed=plan&&s.get("SELECT seq FROM journal WHERE op='freeze' AND state=?",key);
  const addedAfter=sealed
    ? s.all("SELECT DISTINCT target FROM journal WHERE op='commit' AND state=? AND seq>?",key,sealed.seq)
    : planned.filter(c=>!plan||c.active||c.changed>plan.created);
  const origIds=new Set(original.map(t=>t.id)),addedIds=new Set(addedAfter.map(c=>c.target)),done=new Set(actual);
  const activities=s.all('SELECT id,target,kind,minutes,project,start_at,end_at FROM activity WHERE day BETWEEN ? AND ? AND (kind<>? OR end_at IS NOT NULL)',first,last,'timer');
  const timed=s.all("SELECT * FROM activity WHERE kind='timer' AND end_at IS NOT NULL AND day<=?",last);
  let totalMs=0;
  for(const t of timed){
    const start=Date.parse(t.start_at),end=Date.parse(t.end_at);
    if(localDay(end,s.zone)<first)continue;
    const split=date=>{
      if(localDay(start,s.zone)>=date)return start;
      if(localDay(end,s.zone)<date)return end;
      let lo=start,hi=end;
      while(hi-lo>1){const mid=Math.floor((lo+hi)/2);if(localDay(mid,s.zone)<date)lo=mid;else hi=mid}
      return hi;
    };
    totalMs+=Math.max(0,split(offset(last,1))-split(first));
  }
  const realMins=activities.filter(e=>e.kind!=='timer').reduce((v,e)=>v+e.minutes,0);
  const progress=s.all(`SELECT p.id,p.project,p.result,p.evidence,p.blocker,p.effective FROM progress p
    LEFT JOIN item src ON src.id=p.source WHERE p.effective BETWEEN ? AND ?
    AND coalesce(json_extract(src.details,'$.private'),0)=0 ORDER BY p.effective DESC,p.confirmed DESC`,first,last);
  const records=s.all("SELECT id,kind,title FROM item WHERE kind IN ('note','life') AND json_extract(details,'$.on') BETWEEN ? AND ?",first,last);
  const ids=[...new Set([...actual,...planned.map(c=>c.target),...origIds])];
  const names=Object.fromEntries(ids.map(id=>[id,s.item(id).title]));
  return {...period,zone:s.zone,cutoff:s.epoch(),generated:s.now(),baselineAt:plan?.created||null,
    original,planned,actual,names,completedProjects,done:actual.filter(id=>origIds.has(id)),missed:[...origIds].filter(id=>!done.has(id)),
    added:actual.filter(id=>!origIds.has(id)&&addedIds.has(id)),
    spontaneous:actual.filter(id=>!addedIds.has(id)&&!origIds.has(id)),
    delivered:final.map(e=>({id:e.target,project:e.parent,day:e.day})),
    minutes:realMins+Math.round(totalMs/60000),timerMinutes:Math.round(totalMs/60000),manualMinutes:realMins,
    attempts:activities.filter(e=>e.kind==='attempt').length,readings:activities.filter(e=>e.kind==='reading').length,
    followups:activities.filter(e=>e.kind==='follow').length,progress,records};
}

// These are immutable task events, not a second set of project conclusions.
// The sequence, rather than wall time, orders same-millisecond bulk edits.
// Use the full journal on initial load; ordinary deltas add only the suffix.
export function taskUpdates(s,after=0){
  const rows=s.all(`SELECT j.seq,j.target AS task,j.parent AS project,j.at,j.day,j.actor,
      j.op,j.state,r.completion,r.result,r.evidence,r.source,r.source_rev,r.source_hash
    FROM journal j JOIN item t ON t.id=j.target AND t.kind='task'
    LEFT JOIN task_result r ON r.seq=j.seq AND r.task=j.target
    WHERE j.seq>? AND (
      (j.op='state' AND (j.state IN ('done','cancelled') OR j.was IN ('done','cancelled'))) OR
      (j.op='task-result' AND r.seq IS NOT NULL)
    ) ORDER BY j.seq DESC`,after);
  return rows.map(r=>{
    const {seq,task,project,at,day,actor}=r;
    const event={seq,id:r.op+':'+seq,task,project,at,day,actor};
    if(r.op==='task-result')return {...event,id:'result:'+seq,kind:'result',
      completion:'state:'+r.completion,result:r.result,evidence:r.evidence,
      source:r.source,sourceRev:r.source_rev,sourceHash:r.source_hash};
    const kind=r.state==='done'?'done':r.state==='cancelled'?'cancelled':'reopened';
    return {...event,kind,completion:kind==='done'?event.id:null};
  });
}

// Only decisions belong in the project timeline. Do not copy the complete
// journal or quote a progress description: its evidence may now be private.
export function projectUpdates(s,after=0){
  const rows=s.all(`SELECT j.seq,j.target AS project,j.at,j.day,j.actor,j.op,j.state,
      CASE WHEN j.op IN ('state','milestone') THEN j.description END AS description
    FROM journal j JOIN item p ON p.id=j.target AND p.kind='project'
    WHERE j.seq>? AND (
      j.op IN ('progress','backfill') OR
      (j.op='state' AND (j.state='done' OR (j.was='done' AND j.state IN ('planned','active','paused')))) OR
      (j.op='milestone' AND (j.description GLOB '验收里程碑 · *' OR j.description GLOB '重开里程碑 · *'))
    ) ORDER BY j.seq DESC`,after);
  const manual=new Map();
  const events=rows.map(({seq,project,at,day,actor,op,state,description})=>{
    const kind=op==='state'?(state==='done'?'accepted':'project-reopened'):
      op==='milestone'?(description.startsWith('验收')?'milestone-accepted':'milestone-reopened'):'manual';
    const event={id:kind+':'+seq,kind,seq,project,at,day,actor};
    if(kind!=='manual')return {...event,description};
    event.backfill=op==='backfill';
    if(!manual.has(project))manual.set(project,[]);
    manual.get(project).push(event);
    return event;
  });
  // Each append-only progress insert has precisely one progress/backfill
  // journal entry in the same transaction. Both orders survive tied clocks.
  // A delta needs only the most recent matching rows for affected projects.
  if(manual.size){
    const ids=[...manual.keys()];
    const sql='SELECT project,id FROM progress'+
      (after?' WHERE project IN (SELECT value FROM json_each(?))':'')+' ORDER BY rowid DESC';
    const positions=new Map();
    for(const {project,id} of s.all(sql,...(after?[JSON.stringify(ids)]:[]))){
      const i=positions.get(project)||0,entry=manual.get(project)?.[i];
      if(entry){entry.recordId=id;positions.set(project,i+1)}
    }
  }
  return events;
}

// Read the latest state transition via j_target(target, seq) in the same
// query as the items. A later edit is not a completion, and day can be
// different from the date of the write (e.g. an imported task).
export const itemColumns=`t.*,CASE WHEN t.state='done' AND t.kind IN ('goal','plan','project','task') THEN (
    SELECT CASE WHEN j.state='done' AND date(j.day,'+0 days')=j.day THEN j.day END
    FROM journal j WHERE j.target=t.id AND j.op='state' ORDER BY j.seq DESC LIMIT 1
  ) END AS completed_day`;
export function readItem({completed_day,...row},completedOn){
  const item=itemRow(row);
  if(completed_day&&!item.details.trashedAt&&!item.details.private)completedOn[item.id]=completed_day;
  return item;
}

export function summary(s,at){
  const {first,last}=range('month',at),wk=range('week',at);
  const policy=privacyProjection(s),completedOn={};
  const result={version:s.epoch(),workspace:s.workspace,zone:s.zone,today:s.today(),demo:s.demo,
    items:s.all(`SELECT ${itemColumns} FROM item t ORDER BY t.updated DESC,t.rowid DESC`).map(row=>readItem(row,completedOn)),
    completedOn,
    edges:s.all('SELECT * FROM edge ORDER BY rowid'),
    taskUpdates:taskUpdates(s),
    projectUpdates:projectUpdates(s),
    progress:s.all('SELECT * FROM progress ORDER BY confirmed DESC,rowid DESC').map(p=>maskProgress(p,policy)),
    activities:s.all('SELECT * FROM activity ORDER BY at DESC,rowid DESC'),
    bodies:s.all('SELECT * FROM body ORDER BY rowid'),
    slots:s.all('SELECT * FROM slot ORDER BY day,time,rowid'),
    commitments:s.all('SELECT * FROM commitment ORDER BY joined,rowid'),
    baselines:s.all('SELECT * FROM baseline ORDER BY created DESC,rowid').map(b=>({...b,targets:JSON.parse(b.targets)})),
    reviews:s.all('SELECT * FROM review ORDER BY confirmed DESC,rowid DESC').map(r=>maskReview(asRow(r),policy)),
    history:maskHistory(s,s.all('SELECT * FROM journal ORDER BY seq DESC LIMIT 250'),policy),
    pending:visiblePending(s,policy),period:{first,last,week:wk.first}};
  return result;
}

export function restrictedState(state){
  const allowed=state.items.filter(i=>!i.details.private&&!i.details.trashedAt),ids=new Set(allowed.map(x=>x.id));
  const progress=state.progress.filter(p=>!p.privateSource&&ids.has(p.project)&&(!p.source||ids.has(p.source)));
  const progressIds=new Set(progress.map(p=>p.id));
  // Keep the owner's series key for deduplication even while its root is hidden.
  const references=[['progressId',progressIds],['nextId',ids],['series',ids]];
  const items=allowed.map(i=>{
    let details=i.details;
    for(const [key,visible] of references){
      if(details[key]&&!visible.has(details[key]))details={...details,[key]:null};
    }
    return details===i.details?i:{...i,details};
  });
  const {workspace,version,today,zone,demo}=state;
  return {workspace,version,today,zone,demo,items,
    edges:state.edges.filter(e=>ids.has(e.src)&&ids.has(e.dst)),
    progress,
    bodies:state.bodies.filter(b=>ids.has(b.target)),
    slots:state.slots.filter(s=>ids.has(s.target)),
    commitments:state.commitments.filter(c=>ids.has(c.target))};
}
