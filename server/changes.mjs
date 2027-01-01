// Browser owner only. A paired device must use restrictedState(), never this
// projection: journal, reviews and pending proposals may contain private data.
import {range} from './domain.mjs';
import {privacyProjection,maskHistory,maskProgress,maskReview,visiblePending,taskUpdates,projectUpdates,
  itemColumns,readItem,activityColumns,readActivity} from './read.mjs';

const maxBatches=128, maxAffected=120, maxHistory=250;
const reset=reason=>({mode:'reset',reason});
function cursor(value){
  if(typeof value==='string'&&/^(0|[1-9]\d*)$/.test(value))value=Number(value);
  return Number.isSafeInteger(value)&&value>=0?value:null;
}

// Keep these sort keys in lockstep with read.summary. A moved slot may be
// deleted; a changed link may have been stored in the opposite direction.
// Replace EVERY row in the indicated scope, including an empty set of rows.
const specs={
  items:      ['item','updated DESC,rowid DESC',['id'],readItem],
  edges:      ['edge','rowid',['src','dst']],
  progress:   ['progress','confirmed DESC,rowid DESC',['project']],
  activities: ['activity','at DESC,rowid DESC',['target'],readActivity],
  bodies:     ['body','rowid',['target']],
  slots:      ['slot','day,time,rowid',['target']],
  commitments:['commitment','joined,rowid',['target']],
  baselines:  ['baseline','created DESC,rowid',[],r=>({...r,targets:JSON.parse(r.targets)})],
  reviews:    ['review','confirmed DESC,rowid DESC',[],r=>({...r,snapshot:JSON.parse(r.snapshot)})]
};

// Events name the owning item rather than the fact that changed. This table
// maps each journal opcode to the side tables that must be replaced with it.
// Items themselves always use the whole batch's affected set so implicit
// next-step and feedback transitions cannot be omitted.
const scopes={
  create:[],update:[],state:[],next:[],repeat:[],milestone:[],folio:[],'home-details':[],
  'feedback-check':[],decide:[],'task-result':[],
  link:['edges'],unlink:['edges'],progress:['progress'],backfill:['progress'],
  attempt:['activities'],reading:['activities'],follow:['activities'],
  start:['activities'],stop:['activities'],body:['bodies'],
  slot:['slots'],unslot:['slots'],commit:['commitments'],
  freeze:['baselines'],review:['reviews'],'review-decision':[]
};

function subset(store,key,targets,append,completedOn){
  const [table,order,cols,decode]=specs[key];
  const total=store.get('SELECT count(*) AS n FROM '+table).n;
  const args=[],inSet=' IN (SELECT value FROM json_each(?))';
  let where='1';
  if(cols.length){
    const ids=JSON.stringify(targets);
    where=cols.map(col=>{args.push(ids);return 't.'+col+inSet}).join(' OR ');
  }else if(append!==null){
    // Baselines and confirmed reviews are immutable append-only facts.
    where='t.rowid IN (SELECT rowid FROM '+table+' ORDER BY rowid DESC LIMIT ?)';
    args.push(append);
  }
  // The browser doesn't know SQLite rowids. Send final positions instead.
  // For one task, counting preceding timestamps avoids sorting every item.
  const columns=key==='items'&&completedOn?itemColumns:key==='activities'?activityColumns:'t.*';
  const sql=key==='items'&&targets.length<=4?
    `SELECT (SELECT count(*) FROM item p WHERE p.updated>t.updated
          OR (p.updated=t.updated AND p.rowid>t.rowid)) AS ordinal,${columns}
       FROM item t WHERE ${where} ORDER BY ordinal`:
    `WITH ranks AS (
       SELECT rowid AS rid, row_number() OVER(ORDER BY ${order})-1 AS ordinal FROM ${table}
     )
     SELECT ranks.ordinal,${columns} FROM ranks JOIN ${table} t ON t.rowid=ranks.rid
     WHERE ${where} ORDER BY ranks.ordinal`;
  const rows=store.all(sql,...args).map(({ordinal,...row})=>[ordinal,decode?decode(row,completedOn):row]);
  return {total,rows};
}

function readChanges(store,options){
  const after=cursor(options.after),version=store.epoch();
  if(options.workspace!==store.workspace)return reset('workspace');
  if(after===null||after>version||version-after>maxBatches)return reset('version');
  if(after>0&&!store.get('SELECT 1 AS ok FROM event_batch WHERE version=?',after))return reset('version');

  const hasSeq=options.seq!=null;
  const seq=hasSeq?cursor(options.seq):null;
  if(hasSeq&&(seq===null||seq>0&&!store.get('SELECT 1 AS ok FROM journal WHERE seq=?',seq)))return reset('sequence');
  const today=store.today(),day=options.day||today;
  const {first,last}=range('month',day), week=range('week',day).first;
  const reply={mode:'delta',workspace:store.workspace,after,version,zone:store.zone,
    demo:store.demo,today,period:{first,last,week},seq,pending:visiblePending(store),affected:[],parts:{}};
  // An AI preview can appear, expire, or be rejected without a business write.
  if(after===version){
    if(hasSeq&&seq!==store.get('SELECT coalesce(max(seq),0) AS n FROM journal').n)return reset('sequence');
    return reply;
  }
  const batches=store.all('SELECT version,actor,affected FROM event_batch WHERE version>? ORDER BY version',after);
  if(batches.length!==version-after)return reset('gap');
  const affected=new Set();
  for(const b of batches){
    if(b.actor==='restore')return reset('restore');
    let ids;
    try{ids=JSON.parse(b.affected)}catch{return reset('batch')}
    if(!Array.isArray(ids)||ids.some(id=>typeof id!=='string'||!id))return reset('batch');
    for(const id of ids)affected.add(id);
    if(affected.size>maxAffected)return reset('large');
  }
  reply.affected=[...affected];
  const sections=new Map();
  if(hasSeq){
    // seq tracks the latest journal row in the actual browser snapshot.
    // Grouping by time would conflate batches that share one millisecond.
    const rows=store.all('SELECT * FROM journal WHERE seq>? ORDER BY seq DESC LIMIT ?',seq,maxHistory+1);
    if(rows.length>maxHistory||rows.length<batches.length||rows[0].seq!==seq+rows.length)return reset('sequence');
    const seen=new Set();
    for(const row of rows){
      if(!Object.hasOwn(scopes,row.op))return reset('opcode');
      const global=row.op==='freeze'||row.op==='review'||row.op==='folio'||row.op==='home-details';
      if(global?row.target!==null:!affected.has(row.target))return reset('scope');
      if(!global)seen.add(row.target);
      for(const section of scopes[row.op])sections.set(section,(sections.get(section)||0)+1);
    }
    if(seen.size!==affected.size)return reset('scope');
    reply.history=rows;
  }else{
    // Compatibility with clients that only have an event_batch version.
    // Owner-less operations can share a batch with ordinary task updates.
    // Their entire collections must be refreshed without a journal cursor.
    reply.history=store.all('SELECT * FROM journal ORDER BY seq DESC LIMIT ?',maxHistory);
    for(const k of Object.keys(specs))if(k!=='items')sections.set(k,null);
  }
  if(affected.size)sections.set('items',null);
  // A feedback visibility edit changes earlier journal entries, review
  // snapshots and legacy progress rows owned by *other* records. Fetch a
  // fresh view rather than leaving pre-change content in a tab's cache.
  if(after>0&&affected.size){
    const updated=hasSeq?reply.history.filter(r=>r.op==='update').map(r=>r.target):reply.affected;
    // A client without a cursor already receives the full history and review
    // collection. Only the ID-scoped legacy progress can still be stale.
    if(updated.length&&store.get(`SELECT id FROM item WHERE kind='feedback'
      AND id IN (SELECT value FROM json_each(?))
      ${hasSeq?'':'AND id IN (SELECT source FROM progress WHERE source IS NOT NULL)'} LIMIT 1`,
      JSON.stringify(updated)))return reset('visibility');
  }
  const policy=privacyProjection(store);
  reply.history=maskHistory(store,reply.history,policy);
  if(!hasSeq||reply.history.some(r=>r.op==='state'||r.op==='task-result')){
    reply.taskUpdates=taskUpdates(store,seq??0);
  }
  if(!hasSeq||reply.history.some(r=>['state','progress','backfill','milestone'].includes(r.op))){
    reply.projectUpdates=projectUpdates(store,seq??0);
  }
  // Trash and restore are updates. When present, the map replaces dates for
  // the affected IDs only, even if none of them still has a completion.
  if(affected.size&&(!hasSeq||reply.history.some(r=>r.op==='state'||r.op==='update')))reply.completedOn={};
  for(const [name,count] of sections){
    const patch=subset(store,name,reply.affected,count,reply.completedOn);
    if(name==='progress'||name==='reviews'){
      const redact=name==='progress'?maskProgress:maskReview;
      patch.rows=patch.rows.map(([at,row])=>[at,redact(row,policy)]);
    }
    if(name==='items'&&patch.rows.length!==affected.size)return reset('missing');
    reply.parts[name]=patch;
  }
  return reply;
}

export function changes(store,options={}){
  return store.snapshot(()=>readChanges(store,options));
}
