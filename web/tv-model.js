import {active,projectInfo} from './ui.js';
import {opening} from './workspace.js';
import {plannerContext,measureDay} from './planner.js';
import {manualOrder} from './desk-drag.js';
import {getDeskSort,sortDeskTasks} from './desk-sort.js';
import {stages,stageOf as stage,flagsOf as flags,taskStep,setFlag} from './task-state.js';

export {stages,stage,flags};
export const columns={project:'项目',state:'状态',priority:'优先级',time:'安排',minutes:'预计',due:'截止'};
export const available=t=>!!t&&!t.archived&&!t.details?.private&&!t.details?.trashedAt;
export const minute=time=>Number(time.slice(0,2))*60+Number(time.slice(3,5));
export const clock=n=>[Math.floor(n/60),n%60].map(v=>String(v).padStart(2,'0')).join(':');
export const span=n=>n<60?n+' 分钟':Math.floor(n/60)+' 小时'+(n%60?' '+n%60+' 分':'');
const compare=(a,b)=>(a.time||'').localeCompare(b.time||'')||b.minutes-a.minutes;
export const calendar=(s,g)=>plannerContext(s,!s.demo&&g?.enabled&&(!g.mode||g.mode==='live')?g:null).plannerCalendar?.visible||s.activeSlots;
export const projectOf=(s,item)=>{
  const p=s.map.get(item?.parent);
  return available(p)&&p.kind==='project'?p:null;
};
export function facts(s,p){
  if(!p)return null;
  const info=projectInfo(s,p),fact=info.fact;
  const source=s.map.get(fact?.source),next=s.map.get(p.details.nextId);
  const safe=fact&&!fact.privateSource&&(!fact.source||available(source));
  return {done:info.done,total:info.list.length,
    next:available(next)?next:null,nextText:p.details.nextId?(available(next)?next.title:''):p.details.nextText,
    source:safe&&source?source:null,result:safe?fact.result:'',evidence:safe?fact.evidence:'',
    changed:!!(safe&&info.changed),date:safe?fact.effective:''};
}
export function makeView(s,v,state){
  const daily=opening(s,v);
  const projects=manualOrder(s,'projects',s.byKind.project.filter(t=>available(t)&&active(t)),v);
  const tasks=s.byKind.task.filter(available);
  const slots=calendar(s,v.google).filter(x=>x.day===v.date&&(x.google||available(s.map.get(x.target)))).sort(compare);
  const timed=new Map();
  for(const x of slots)if(!x.google){
    if(!timed.has(x.target))timed.set(x.target,[]);
    timed.get(x.target).push(x);
  }
  const query=(state.query||'').trim().toLocaleLowerCase();
  const filter=t=>available(t)&&t.kind==='task'&&
    (!state.project||t.parent===state.project||state.project==='none'&&!projectOf(s,t))&&
    (!state.onlyNext||daily.next.has(t.id))&&
    (!state.mark||(state.mark==='both'?flags(t).important&&flags(t).urgent:flags(t)[state.mark]))&&
    (!query||[t.title,t.details.summary,projectOf(s,t)?.title].some(x=>x?.toLocaleLowerCase().includes(query)));
  const sets={pending:daily.open.filter(filter),done:daily.done.filter(filter),late:daily.late.filter(filter),all:tasks.filter(filter)};
  const group=Object.hasOwn(sets,state.group)?state.group:'pending';
  const sort=getDeskSort(s,v);
  const visible=sortDeskTasks(s,v,manualOrder(s,'tasks',sets[group],v),sort);
  const picked=visible.find(t=>t.id===state.selected)||visible[0];
  const selectedProject=projectOf(s,picked);
  const colors=['#7759c6','#268371','#bd792c','#4674c1','#b75c81','#557799','#258692','#8d61b7'];
  const palette=new Map(projects.map((p,i)=>[p.id,colors[i%colors.length]]));
  const color=t=>palette.get(t?.kind==='project'?t.id:t?.parent)||'#5774a3';
  const feedback=s.byKind.feedback.filter(t=>available(t)&&active(t)).sort((x,y)=>(x.details.checkOn||'z').localeCompare(y.details.checkOn||'z'));
  const books=s.byKind.book.filter(t=>available(t)&&active(t)).sort((x,y)=>Number(y.state==='reading')-Number(x.state==='reading'));
  const notes=s.items.filter(i=>available(i)&&['note','life'].includes(i.kind));
  return {s,v,state,group,sort,visible,daily,sets,timed,slots,projects,
    feedback:manualOrder(s,'feedback',feedback,v),books:manualOrder(s,'books',books,v),
    notes:manualOrder(s,'notes',notes,v),color,picked,selectedProject,busy:measureDay(slots).busy};
}

// Parent links are authoritative. Supporting links must not duplicate a task.
// A project may stand alone, and tasks need not belong to any project.
export function outline(s,tasks){
  const roots=new Map();
  for(const task of tasks){
    const path=[];
    let child=task;
    for(const kind of ['project','plan','goal']){
      const parent=s.map.get(child.parent);
      if(!available(parent)||parent.kind!==kind)break;
      path.unshift(parent);child=parent;
    }
    if(!path.length)path.push({id:'standalone',kind:'standalone',title:'独立任务'});
    let nodes=roots,node;
    for(const item of path){
      if(!nodes.has(item.id))nodes.set(item.id,{item,children:new Map(),tasks:[],count:0});
      node=nodes.get(item.id);node.count++;nodes=node.children;
    }
    node.tasks.push(task);
  }
  return roots;
}
export function rowValues(t){
  return {title:t.title,parent:t.parent||'',state:stage(t),due:t.due||'',priority:String(t.priority),
    minutes:String(t.details.estimate??0),summary:t.details.summary||''};
}
export function editCommands(t,values){
  const original=rowValues(t);
  const changes={};
  const title=values.title.trim();
  if(!title)throw Error('请填写任务名称。');
  if(title!==t.title)changes.title=title;
  if(values.parent!==original.parent)changes.parent=values.parent||null;
  if(values.due!==original.due)changes.due=values.due||null;
  if(values.priority!==original.priority)changes.priority=Number(values.priority);
  const details={};
  if(values.summary!==original.summary)details.summary=values.summary;
  if(Number(values.minutes)!==Number(original.minutes))details.estimate=Number(values.minutes);
  if(Object.keys(details).length)changes.details=details;
  const commands=[];
  if(Object.keys(changes).length)commands.push({op:'update',id:t.id,rev:t.rev,...changes});
  if(values.state!==stage(t)){
    if(!Object.hasOwn(stages,values.state))throw Error('请选择有效的状态。');
    commands.push({op:'task-stage',id:t.id,stage:values.state,rev:t.rev+commands.length});
  }
  return commands;
}
export function batchCommands(tasks,values){
  return tasks.flatMap(t=>{
    const id=t.id,rev=t.rev;
    switch(values.kind){
      case 'project':return (t.parent||'')===values.parent?[]:[{op:'update',id,rev,parent:values.parent||null}];
      case 'priority':return t.priority===Number(values.priority)?[]:[{op:'update',id,rev,priority:Number(values.priority)}];
      case 'due':return (t.due||'')===values.due?[]:[{op:'update',id,rev,due:values.due||null}];
      case 'state':return stage(t)===values.stage?[]:[taskStep(t,values.stage)];
      case 'flag':{
        const value=values.value==='yes';
        return flags(t)[values.flag]===value?[]:[setFlag(t,values.flag,value)];
      }
      case 'day':case 'week':return [{op:'commit',id,day:values.day,unit:values.kind}];
      default:throw Error('请选择批量操作。');
    }
  });
}

const overlaps=(a,b)=>a.day===b.day&&minute(a.time)<minute(b.time)+b.minutes&&minute(b.time)<minute(a.time)+a.minutes;
export function checkSchedule(s,google,commands){
  const moved=new Set(commands.filter(x=>x.op==='slot'&&x.id).map(x=>x.id));
  const taken=calendar(s,google).filter(x=>x.busy!==false&&(x.google||!moved.has(x.id)));
  for(const x of commands){
    if(x.op!=='slot'||x.remove)continue;
    const hit=taken.find(y=>overlaps(x,y));
    if(hit){
      const name=hit.google?'Google 日历':'本地日程';
      throw Error(`${x.day} ${x.time} 与${name} ${hit.time} 至 ${clock(minute(hit.time)+hit.minutes)} 重叠，请换个时间。`);
    }
    taken.push(x);
  }
}
// Reposition one local slot from the selected day, never every occurrence.
// Validate the final timetable before allowing temporary overlaps *inside*
// a single transaction that moves a set of adjacent slots in a new order.
export function scheduleCommands(s,v,tasks,values){
  const day=values.day,source=v.date,gap=Number(values.gap);
  if(!/^\d{4}-\d\d-\d\d$/.test(day)||!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(values.time))throw Error('请填写排期日期和开始时间。');
  if(!Number.isInteger(gap)||gap<0||gap>1440)throw Error('请检查任务间隔。');
  if(new Set(tasks.map(x=>x.id)).size!==tasks.length)throw Error('请勿重复选择任务。');
  let start=minute(values.time);
  const rows=tasks.map(t=>{
    if(!active(t)||!available(t))throw Error('所选任务已结束或不可用。');
    if(s.busy?.target===t.id)throw Error('请先结束正在进行的专注，再调整时段。');
    const prior=s.activeSlots.filter(x=>x.target===t.id&&x.day===source);
    if(prior.length>1)throw Error('「'+t.title+'」当天有多个时段，请到日历逐段调整。');
    const original=prior[0];
    const minutes=Number(values.length)||original?.minutes||Number(t.details.estimate)||30;
    if(!Number.isInteger(minutes)||minutes<=0||start+minutes>1440)throw Error('排期超出当天，请缩短时长或减少所选任务。');
    const entry={time:clock(start),minutes,day};
    const command=original?{op:'slot',id:original.id,rev:original.rev,...entry}:{op:'slot',target:t.id,...entry};
    const same=original&&original.day===day&&original.time===entry.time&&original.minutes===minutes;
    start+=minutes+gap;
    return {t,original,command,same};
  });
  const commands=rows.filter(r=>!r.same).map(r=>r.command);
  checkSchedule(s,v.google,commands);
  for(const x of commands){
    if(rows.some(r=>r.original&&!r.same&&r.original.id!==x.id&&overlaps(x,r.original)))x.overlap=true;
  }
  return {commands,rows};
}
export function inverseSlots(s,commands,result){
  const inverse=commands.map((a,i)=>{
    const written=result.result[i];
    const prior=a.id&&s.slots.find(x=>x.id===a.id);
    return prior?{op:'slot',id:written.id,rev:written.rev,day:prior.day,time:prior.time,minutes:prior.minutes}:
      {op:'slot',id:written.id,rev:written.rev,remove:true};
  }).reverse();
  // The reverse transaction may also cross a not-yet-moved neighbour. As in
  // the forward direction, checkSchedule validates the complete final set.
  for(const x of inverse){
    if(!x.remove&&commands.some((a,i)=>result.result[i].id!==x.id&&overlaps(x,a)))x.overlap=true;
  }
  return inverse;
}
