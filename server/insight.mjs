import {maskHistory} from './read.mjs';
import {check, listOf, str, itemRow} from './domain.mjs';

// Owner-only previews and evidence. Do not use this query for third-party clients.
export function trial(store, {base,actions}){
  check(base===store.epoch(),'预览基于旧数据，请刷新后重选。',409);
  const allowed=['state','commit','update','defer','slot','next','create','link','milestone','task-stage','task-flag'];
  for(const action of listOf(actions,60))check(allowed.includes(action?.op),'该动作暂不能批量预览');
  const before={actor:store.actor,effects:store.effects};
  try{
    return store.transaction(()=>{
      check(base===store.epoch(),'已有其他更改，请刷新再预览。',409);
      const {effects}=store.apply(actions,'manual');
      return {version:base,effects};
    },true);
  }finally{Object.assign(store,before)}
}
const percentage=(a,b)=>b>0?Math.round(a/b*10000)/100:null;
const plain=t=>({id:t.id,title:t.title,state:t.state,archived:t.archived,priority:t.priority,due:t.due});
const countWhere=(a,b)=>a.filter(b).length;
const projectSnapshot=(i,tasks)=>{
  const n=tasks.length,c=countWhere(tasks,x=>x.state==='done'),p=i.details.estimate||0;
  const milestones=i.details.milestones||[];
  return {
    ...plain(i),start:i.start,expected:p,built:n,completed:c,
    progress:percentage(c,p),efficiency:n?Math.round(c/n*1000)/10:null,
    // Imported semantics use both checkboxes and a separate status. Local state is the
    // only completion value. No guessed value is supplied for an empty denominator.
    allCreatedDone:n>0&&c===n,reachedExpected:p>0&&c===p,
    milestones:milestones.length,accepted:countWhere(milestones,x=>!!x.completed),
    forecastDates:n&&i.start?tasks.filter(t=>t.due).map(t=>t.due).sort():[]
  };
};
export function inspectWork(s,rawId){
  return s.snapshot(()=>readWork(s,rawId));
}
function readWork(s,rawId){
  const id=str(rawId,100,true);
  const item=s.item(id);
  check(['project','plan','goal'].includes(item.kind),'请选择目标、规划或项目');
  const owned=s.all(`WITH RECURSIVE tree(id) AS (
    SELECT ? UNION SELECT item.id FROM item INNER JOIN tree ON item.parent=tree.id
      WHERE json_extract(item.details,'$.trashedAt') IS NULL
  ) SELECT item.* FROM item JOIN tree ON item.id=tree.id ORDER BY item.created, item.rowid`,id).map(itemRow);
  const projectRows=owned.filter(i=>i.kind==='project'),tasks=owned.filter(i=>i.kind==='task');
  const borrowed=s.all(`SELECT DISTINCT i.id,i.title,i.kind FROM item i JOIN edge e ON i.id=e.src
    WHERE e.dst=? AND e.role='supports' AND json_extract(i.details,'$.trashedAt') IS NULL`,id);
  const summary=projectRows.map(i=>projectSnapshot(i,tasks.filter(t=>t.parent===i.id)));
  const planned=summary.reduce((a,p)=>a+p.expected,0),done=summary.reduce((a,p)=>a+p.completed,0);
  const partial=summary.some(i=>!i.expected);
  const direct=owned.filter(i=>i.parent===id);
  const planRows=owned.filter(i=>i.kind==='plan');
  // Aggregate direct children separately from the full task tree.
  const archived=countWhere(direct,x=>x.archived),closed=countWhere(direct,x=>x.state==='done');
  const original={built:tasks.length,done,planned,partial,taskProgress:partial?null:percentage(done,planned),
    taskEfficiency:item.kind==='project'?summary[0].efficiency:percentage(done,tasks.length),children:direct.length,closed,archived,
    byArchive:percentage(archived,item.details.estimate),byDelivery:percentage(closed,item.details.estimate)};
  const ids=JSON.stringify(owned.map(i=>i.id));
  // A next-action event stores the project id and two free-text titles, not
  // the task id. A recycled task may since have moved or been renamed. Keep
  // the audit event but mask its text for affected projects through recycling.
  const evidence=s.all(`WITH recycled AS (
       SELECT i.id, (SELECT max(seq) FROM journal WHERE target=i.id) AS last_seq
       FROM item i WHERE i.kind='task' AND json_extract(i.details,'$.trashedAt') IS NOT NULL
     ), affected AS (
       SELECT j.parent,max(r.last_seq) AS through_seq FROM recycled r JOIN journal j ON j.target=r.id
       WHERE j.parent IS NOT NULL GROUP BY j.parent
     )
     SELECT seq,at,day,actor,op,target,was,state,parent,
       CASE WHEN op='next' AND seq <= (SELECT through_seq FROM affected WHERE affected.parent=event.target)
         THEN '项目下一步已调整' ELSE description END AS description
     FROM journal event
     WHERE target IN (SELECT value FROM json_each(?)) AND op IN ('progress','backfill','milestone','state','next','start','stop','attempt','commit','update','create','slot','unslot')
     ORDER BY seq DESC LIMIT 100`,ids);
  return {version:s.epoch(),id,original,projects:summary,plans:planRows.map(plain),
    tasks:tasks.map(plain),related:borrowed,evidence:maskHistory(s,evidence)};
}
