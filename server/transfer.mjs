import {check,day,Problem,uid} from './domain.mjs';

const keyPrefix='transfer/tasks/v1/';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const lifetime=30*86400000;
const allowed=['state','priority','due'];

function record(value,keys,required=keys){
  check(value&&typeof value==='object'&&!Array.isArray(value)&&
    [Object.prototype,null].includes(Object.getPrototypeOf(value))&&
    Object.keys(value).every(k=>keys.includes(k))&&required.every(k=>Object.hasOwn(value,k)),
    '离线包格式或字段不受支持');
}
function validId(id){
  check(typeof id==='string'&&uuid.test(id),'无效的离线包或任务标识');
}

// Do not serialize the workspace and strip fields later. Select exactly the
// columns that may leave this computer. Host-only issuance records never grant
// access to the service and are not part of a restored workspace.
export function makePacket(store){
  return store.transaction(()=>{
    const items=store.all(
      "SELECT t.id,t.title,t.rev,t.state,t.priority,t.due,p.title AS project FROM item t "+
      "LEFT JOIN item p ON p.id=t.parent AND p.kind='project' AND coalesce(json_extract(p.details,'$.private'),0)=0 "+
      "WHERE t.kind='task' AND t.archived=0 AND coalesce(json_extract(t.details,'$.private'),0)=0 "+
      "ORDER BY t.priority DESC, t.due IS NULL, t.due, t.id"
    );
    const packetId=uid(),created=new Date(store.now()).toISOString();
    const expires=new Date(Date.parse(created)+lifetime).toISOString();
    const workspace=store.workspace,version=store.epoch();
    const members=items.map(t=>[t.id,t.rev]);
    store.run("DELETE FROM meta WHERE key GLOB ? AND json_extract(value,'$.expires')<=?",keyPrefix+'*',created);
    store.run('INSERT INTO meta(key,value) VALUES(?,?)',keyPrefix+packetId,JSON.stringify({workspace,expires,members}));
    return {format:'desk-tasks-v1',workspace,packetId,created,expires,version,items};
  });
}

function validateEdits(packet){
  record(packet,['format','workspace','packetId','edits']);
  check(packet.format==='desk-edits-v1','请选择离线端生成的修改包');
  validId(packet.workspace);
  validId(packet.packetId);
  check(Array.isArray(packet.edits)&&packet.edits.length<=10000,'修改清单格式无效或过长');
  const seen=new Set();
  for(const edit of packet.edits){
    record(edit,['id','rev','changes']);
    validId(edit.id);
    check(!seen.has(edit.id),'同一个任务不能在修改包中出现两次');
    seen.add(edit.id);
    check(Number.isSafeInteger(edit.rev)&&edit.rev>0,'任务版本无效');
    const c=edit.changes;
    record(c,allowed,[]);
    check(Object.keys(c).length>0,'请移除缺少修改内容的任务');
    if(Object.hasOwn(c,'state'))check(['open','done'].includes(c.state),'只可标记完成或重开已完成的任务');
    if(Object.hasOwn(c,'priority'))check(Number.isInteger(c.priority)&&c.priority>=0&&c.priority<=3,'优先级必须是 0 到 3 的整数');
    if(Object.hasOwn(c,'due')&&c.due!==null)day(c.due);
  }
}

function previewRow(store,members,edit){
  const {id,rev}=edit;
  const row={id,title:'不可用任务',conflict:false,reason:'',changes:{},before:{},actions:[]};
  const conflict=reason=>({...row,reason,conflict:true,actions:[]});
  if(!members.has(id))return conflict('该任务不在本机原始导出范围内');
  const item=store.get("SELECT title,rev,state,priority,due FROM item WHERE id=? AND kind='task' AND archived=0 AND coalesce(json_extract(details,'$.private'),0)=0",id);
  if(!item)return conflict('该任务已归档、移除或不可用');
  row.title=item.title;
  for(const field of allowed)if(Object.hasOwn(edit.changes,field)){
    row.before[field]=item[field];
    if(edit.changes[field]!==item[field])row.changes[field]=edit.changes[field];
  }
  if(members.get(id)!==rev)return conflict('提交的版本与原始任务包不符');
  if(item.rev!==rev)return conflict('主机已修改此任务或这项修改已导入，请重新导出');
  if(!Object.keys(row.changes).length)return conflict('没有实际变化');
  const {state,...fields}=row.changes;
  if(state==='open'&&item.state!=='done')return conflict('只有已完成的任务可以重开');
  if(state==='done'&&item.state==='cancelled')return conflict('已取消任务须先在主机恢复');
  // Only the first command checks the original revision. The second command,
  // if present, runs under the same transaction and observes the first write.
  if(Object.keys(fields).length)row.actions.push({op:'update',id,rev,...fields});
  if(state)row.actions.push({op:'state',id,...(row.actions.length?{}:{rev}),state});
  try{
    // Use the normal domain checks for prerequisites, dates and active timers.
    // None of the simulated events, private record IDs or effects leave here.
    store.transaction(()=>store.apply(row.actions,'preview'),true);
  }catch(e){
    if(e instanceof Problem)return conflict(e.message);
    throw e;
  }
  return row;
}

export function previewPacket(store,packet){
  validateEdits(packet);
  const {workspace,packetId,edits}=packet;
  check(workspace===store.workspace,'修改包属于另一个工作区，或主机已恢复为新的工作区',409);
  const rec=store.get('SELECT value FROM meta WHERE key=?',keyPrefix+packetId);
  check(rec,'本机没有对应的导出记录，或原任务包已过期',409);
  const issued=JSON.parse(rec.value);
  check(issued.workspace===workspace&&Date.parse(issued.expires)>Date.parse(store.now()),'原任务包已过期，请重新导出',409);
  const version=store.epoch(),members=new Map(issued.members);
  const priorActor=store.actor,priorEffects=store.effects;
  try{
    const rows=edits.map(edit=>previewRow(store,members,edit));
    check(store.epoch()===version,'预览期间工作区已变化，请重新比较',409);
    return {packetId,version,rows};
  }finally{
    store.actor=priorActor;
    store.effects=priorEffects;
  }
}
