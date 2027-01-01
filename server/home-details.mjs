import {isDeepStrictEqual} from 'node:util';
import {canonical,check,day,hash,str} from './domain.mjs';

export const emptyHomeDetails=()=>({
  execution:{currentId:'',byTask:{},orderByDay:{}},matters:[],entries:[]
});

const valid=ok=>check(ok,'跟进或执行记录格式无效，请重新读取。',422);
const available=ok=>check(ok,'关联记录不可用，请重新选择。',422);
const object=value=>value&&typeof value==='object'&&!Array.isArray(value);
const text=value=>typeof value==='string'&&!value.includes('\0');
const identifier=value=>text(value)&&value.length<=150&&value.trim()===value&&value!==''&&!Object.hasOwn(Object.prototype,value);
function fields(row,names){
  valid(object(row)&&Object.keys(row).every(k=>names.includes(k)));
}
function stamp(value,dateOnly=false){
  valid(text(value)&&(dateOnly&&value.length===10||/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value)));
  day(value.slice(0,10));
}

// Only task, feedback and project references belong to the item table. Piece
// IDs are scoped to a task. A follow-up's identity is stable across renames.
function references(data){
  fields(data,['execution','matters','entries']);
  const {execution,matters,entries}=data;
  fields(execution,['currentId','byTask','orderByDay']);
  const {currentId,byTask,orderByDay}=execution;
  valid(object(byTask)&&object(orderByDay)&&Array.isArray(matters)&&Array.isArray(entries));
  const refs=new Map(),pieces=new Map();
  function link(id,kind){
    valid(identifier(id)&&(!refs.has(id)||refs.get(id)===kind));
    refs.set(id,kind);
  }
  if(currentId!=='')link(currentId,'task');
  for(const [id,log] of Object.entries(byTask)){
    link(id,'task');
    fields(log,['resume','savedAt','batch']);
    if('resume' in log)valid(text(log.resume));
    if('savedAt' in log)stamp(log.savedAt);
    if(!('batch' in log))continue;
    fields(log.batch,['mode','unit','items','cursor']);
    const {items,cursor,mode,unit}=log.batch;
    valid(Array.isArray(items)&&Number.isSafeInteger(cursor)&&cursor>=1&&cursor<=items.length);
    // Early numbered checklists had no explicit mode.
    valid(mode===undefined||mode==='numbered'||mode==='named');
    valid(unit===undefined||text(unit)&&unit.trim()&&unit.length<=8);
    const ids=new Set();
    for(const piece of items){
      fields(piece,['id','label','state','note']);
      valid(identifier(piece.id)&&!ids.has(piece.id)&&['pending','review','done'].includes(piece.state));
      if('note' in piece)valid(text(piece.note));
      if('label' in piece)valid(text(piece.label));
      if(mode==='named')valid(piece.label?.trim());
      ids.add(piece.id);
    }
    pieces.set(id,ids);
  }
  for(const [date,ids] of Object.entries(orderByDay)){
    day(date);
    valid(Array.isArray(ids)&&new Set(ids).size===ids.length);
    for(const id of ids)link(id,'task');
  }
  const known=new Map(),scopes=new Set(),logs=new Set();
  for(const m of matters){
    fields(m,['id','kind','refId','projectId','title','state','day','waitingFor','nextStep','checkAt','doneAt',
      'pieceId','pieceLabel','beforeClose']);
    valid(identifier(m.id)&&!known.has(m.id)&&['task','feedback','matter'].includes(m.kind));
    valid(Object.values(m).every(text));
    valid(text(m.title)&&m.title.trim()&&['open','waiting','done'].includes(m.state));
    day(m.day);
    if(m.checkAt)stamp(m.checkAt,true);
    if(m.doneAt)stamp(m.doneAt);
    if(m.projectId)link(m.projectId,'project');
    if(m.kind==='matter')valid(!m.refId);
    else link(m.refId,m.kind);
    if(m.pieceId)available(m.kind==='task'&&pieces.get(m.refId)?.has(m.pieceId));
    const key=JSON.stringify([m.kind,m.refId||m.id,m.pieceId||'']);
    valid(!scopes.has(key));
    scopes.add(key);known.set(m.id,m);
  }
  for(const entry of entries){
    fields(entry,['id','matterId','at','action','text','note','pieceId','pieceLabel']);
    valid(Object.values(entry).every(text)&&identifier(entry.id)&&!logs.has(entry.id));
    valid(known.has(entry.matterId)&&known.get(entry.matterId).pieceId===entry.pieceId);
    valid(text(entry.action)&&entry.action.trim()&&text(entry.text));
    stamp(entry.at);
    logs.add(entry.id);
  }
  return refs;
}

// Historical references may become hidden after archiving, recycling or a
// change to feedback visibility. They must still point to a real item.
function hiddenItems(db,refs){
  const hidden=new Set();
  if(!refs.size)return hidden;
  const rows=db.prepare("SELECT id,kind,archived,json_extract(details,'$.private') AS restricted,"+
    "json_extract(details,'$.trashedAt') AS trashed FROM item WHERE id IN (SELECT value FROM json_each(?))")
    .all(JSON.stringify([...refs.keys()]));
  available(rows.length===refs.size);
  for(const row of rows){
    available(row.kind===refs.get(row.id));
    if(row.archived||row.restricted||row.trashed!=null)hidden.add(row.id);
  }
  return hidden;
}
export function validateHomeDetails(db,data){
  hiddenItems(db,references(data));
  return data;
}
function stored(db){
  const row=db.prepare('SELECT rev,data FROM home_details WHERE id=1').get();
  if(!row){
    // An older desk has neither the row nor its journal history. Treat a
    // missing saved row as damage, so that a new PUT cannot hide that loss.
    check(!db.prepare("SELECT 1 FROM journal WHERE op='home-details' LIMIT 1").get(),
      '首页跟进与执行记录缺失，请先检查备份。',409);
    return {rev:0,data:emptyHomeDetails()};
  }
  valid(Number.isSafeInteger(row.rev)&&row.rev>=1);
  return {rev:row.rev,data:JSON.parse(row.data)};
}
// Full contents are reserved for an explicit owner archive or a restore.
export function readHomeDetails(db){
  const row=stored(db);
  validateHomeDetails(db,row.data);
  return row;
}

const hiddenMatter=(hidden,m)=>hidden.has(m.refId)||hidden.has(m.projectId);
function visibleData(data,hidden){
  if(!hidden.size)return data;
  const {currentId,byTask,orderByDay}=data.execution;
  const matters=data.matters.filter(m=>!hiddenMatter(hidden,m)),ids=new Set(matters.map(m=>m.id));
  return {execution:{
    currentId:hidden.has(currentId)?'':currentId,
    byTask:Object.fromEntries(Object.entries(byTask).filter(([id])=>!hidden.has(id))),
    orderByDay:Object.fromEntries(Object.entries(orderByDay)
      .map(([date,list])=>[date,list.filter(id=>!hidden.has(id))]).filter(([,list])=>list.length))
  },matters,entries:data.entries.filter(e=>ids.has(e.matterId))};
}

// A PUT replaces only the visible projection. Keep the original positions of
// hidden rows while allowing the user to reorder the rest of the daily queue.
function weave(original,updated,hidden){
  const out=[];
  let index=0;
  for(const row of original){
    if(hidden(row))out.push(row);
    else if(index<updated.length)out.push(updated[index++]);
  }
  return out.concat(updated.slice(index));
}
function preserveHidden(old,next,hidden){
  if(!hidden.size)return next;
  const {currentId,byTask,orderByDay}=old.execution,newLog=next.execution;
  const hiddenIds=new Set(old.matters.filter(m=>hiddenMatter(hidden,m)).map(m=>m.id));
  const order={...newLog.orderByDay};
  for(const [date,list] of Object.entries(orderByDay)){
    if(list.some(id=>hidden.has(id)))order[date]=weave(list,order[date]||[],id=>hidden.has(id));
  }
  const saved=Object.entries(byTask).filter(([id])=>hidden.has(id));
  return {execution:{
    currentId:newLog.currentId||(hidden.has(currentId)?currentId:''),
    byTask:{...newLog.byTask,...Object.fromEntries(saved)},orderByDay:order
  },matters:weave(old.matters,next.matters,m=>hiddenIds.has(m.id)),
    entries:weave(old.entries,next.entries,e=>hiddenIds.has(e.matterId))};
}

// Editing a follow-up must never reassign an earlier reply to another record.
// Existing checklists can be extended, and their labels and notes can change.
function checkHistory(before,after){
  const retained=ok=>check(ok,'已有的跟进或分项不能移除或改换归属，请重新读取。',422);
  const matters=new Map(after.matters.map(m=>[m.id,m]));
  for(const m of before.matters){
    const next=matters.get(m.id);
    retained(next&&next.kind===m.kind&&next.refId===m.refId&&next.pieceId===m.pieceId);
  }
  retained(after.entries.length>=before.entries.length&&
    before.entries.every((entry,i)=>isDeepStrictEqual(entry,after.entries[i])));
  for(const [id,log] of Object.entries(before.execution.byTask)){
    const next=after.execution.byTask[id];
    retained(next);
    if(log.batch)retained(next.batch&&log.batch.items.every((piece,i)=>piece.id===next.batch.items[i]?.id));
  }
}

function packDetails(s,rev,data,digest){
  const version=hash(canonical([s.workspace,rev,digest]));
  return {version,data,workspace:s.workspace,workspaceVersion:s.epoch()};
}
function current(s){
  const row=stored(s.db);
  const hidden=hiddenItems(s.db,references(row.data));
  const data=visibleData(row.data,hidden);
  const digest=hash(canonical(data));
  return {row,hidden,digest,pack:packDetails(s,row.rev,data,digest)};
}

export function homeStore(s,verb,body){
  if(verb==='GET')return s.snapshot(()=>current(s).pack);
  check(verb==='PUT','请求方法无效',405);
  fields(body,['version','data','requestId','base']);
  const {data,version,base}=body;
  valid(text(version)&&version.length>0&&version.length<=150);
  if(base!==undefined)valid(Number.isSafeInteger(base)&&base>=0);
  const refs=references(data);
  const request=body.requestId===undefined?null:str(body.requestId,120,true);
  // The entire visible list comes back on every edit. Hash it once for the
  // receipt, unchanged-data comparison and new revision.
  const content=hash(canonical(data));
  const digest=request&&hash(canonical({op:'home-details',version,base,content}));
  let changed;
  const result=s.transaction(()=>{
    const {row,hidden,pack,digest:previous}=current(s);
    if(request){
      const receipt=s.get('SELECT digest FROM receipt WHERE request=?',request);
      if(receipt){
        check(receipt.digest===digest,'请求号与上次内容不一致',409);
        // Visibility may have changed since the original acknowledgement.
        return {...pack,replay:true};
      }
    }
    check(version===pack.version&&(base===undefined||base===pack.workspaceVersion),
      '跟进或工作区已更新，请重新读取。',409,{current:pack.workspaceVersion});
    available(!hiddenItems(s.db,refs).size);
    let response=pack;
    if(content!==previous){
      checkHistory(pack.data,data);
      const next=preserveHidden(row.data,data,hidden);
      if(hidden.size)validateHomeDetails(s.db,next);
      s.run('INSERT INTO home_details(id,rev,data) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET rev=excluded.rev,data=excluded.data',
        row.rev+1,JSON.stringify(next));
      s.actor='manual';s.effects=[];
      s.record(null,'home-details','更新首页跟进与执行记录');
      changed=s.commit();
      response=hidden.size?current(s).pack:packDetails(s,row.rev+1,data,content);
    }
    if(request)s.run('INSERT INTO receipt(request,digest,result) VALUES(?,?,?)',request,digest,
      JSON.stringify({version:response.version,workspaceVersion:response.workspaceVersion}));
    return response;
  });
  if(changed!==undefined)s.onChange(changed);
  return result;
}
