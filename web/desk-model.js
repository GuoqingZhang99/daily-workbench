import {flagsOf,stageOf,stages} from './task-state.js';
import {progressByProject} from './project-progress.js';

const colors=['#795cca','#25856d','#bf762c','#4178bd','#b85f81','#4b77a0',
  '#897441','#5b9376','#9772c1','#278a96','#bd7754','#716e9e'];
const icons=['bolt','folder','book','jobs','chart','note','image','travel','home','database','habits','review'];
const status={active:'进行中',planned:'待启动',paused:'等待',done:'已完成',cancelled:'已取消',
  inbox:'待处理',following:'跟进中',verify:'待验证',closed:'已关闭',reading:'在读',unread:'想读'};
const owners={project:['projects','p'],book:['books','b'],note:['notes','n'],life:['notes','n'],feedback:['feedback','f']};
const list=(index,key)=>index.get(key)??[];
function append(index,key,value){
  if(!index.has(key))index.set(key,[]);
  index.get(key).push(value);
}
const unique=values=>[...new Set(values.filter(Boolean))];
const dates=values=>unique(values).sort();
const base=x=>({id:x.id,title:x.title,rev:x.rev});
const work=x=>({...base(x),state:status[x.state],rawState:x.state,priority:x.priority,
  start:x.start||'',due:x.due||'',criterion:x.details.criterion||'',estimate:x.details.estimate||0});
const pad=n=>String(n).padStart(2,'0');
const clock=n=>pad(Math.floor(n/60))+':'+pad(n%60);
const minutes=s=>Number(s.slice(0,2))*60+Number(s.slice(3));
const bySlot=(a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start);
const displayable=x=>!x.archived&&!x.details.private&&!x.details.trashedAt;

// Colour follows the record, even if a title, list position or sort changes.
function style(project){
  let value=0;
  for(const ch of project.id)value=(31*value+ch.charCodeAt(0))>>>0;
  const i=value%colors.length;
  const short=project.title.split(' · ').at(-1).trim()||project.title;
  return {color:colors[i],icon:icons[i],mark:pad(i+1),short};
}

// The full list is supplied by the desk endpoint. Older state responses have
// only a bounded journal. Keep just the last transition for each local date.
function completions(state){
  const out=new Map();
  if(Array.isArray(state.taskCompletions)){
    for(const {target,day} of state.taskCompletions)append(out,target,day);
    return out;
  }
  const last=new Map();
  for(const row of state.history||[]){
    if(row.op!=='state'||!row.target)continue;
    const key=row.target+'/'+row.day,previous=last.get(key);
    if(!previous||previous.seq<row.seq)last.set(key,row);
  }
  for(const row of last.values())if(row.state==='done')append(out,row.target,row.day);
  return out;
}

function slotsFor(state,calendar,visible,projectFor){
  const slots=[],byTask=new Map();
  for(const row of state.slots||[]){
    const x=visible.get(row.target);
    if(!x||x.state==='cancelled')continue;
    const [sourceKind,letter]=owners[x.kind]||[];
    if(x.kind!=='task'&&!sourceKind)continue;
    const taskId=x.kind==='task'?x.id:'';
    const slot={id:row.id,rev:row.rev,target:x.id,taskId,title:x.title,projectId:projectFor(x),
      date:row.day,start:row.time,end:clock(minutes(row.time)+row.minutes),minutes:row.minutes,
      done:x.state==='done',google:false,readOnly:false};
    if(taskId)append(byTask,x.id,slot);
    else Object.assign(slot,{sourceKind,sourceId:x.id,ref:letter+':'+x.id});
    slots.push(slot);
  }
  const external=new Set();
  for(const x of calendar){
    if(!x?.id||external.has(x.id)||!/^\d{4}-\d{2}-\d{2}$/.test(x.day)||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(x.time)||!Number.isInteger(x.minutes)||x.minutes<=0)continue;
    const end=minutes(x.time)+x.minutes;
    if(!Number.isInteger(end)||end>1440)continue;
    external.add(x.id);
    // External event objects may contain provider data and descriptions.
    // Only carry the display fields supplied by the local calendar adapter.
    slots.push({id:'google:'+x.id,taskId:'',target:'',projectId:'',title:!x.private&&x.title||'Google 日历',
      date:x.day,start:x.time,end:clock(end),minutes:x.minutes,done:false,
      google:true,readOnly:true,busy:x.busy!==false,allDay:!!x.allDay});
  }
  for(const rows of byTask.values())rows.sort(bySlot);
  return {slots:slots.sort(bySlot),byTask};
}

function projectFact(p,facts,visible,bodies){
  const fact=facts.get(p.details.progressId);
  if(!fact||fact.project!==p.id)return {progress:'',source:'',sourceId:'',updated:'',effective:'',confirmed:'',sourceChanged:false,blocker:''};
  const source=visible.get(fact.source),body=bodies.get(fact.source);
  const restricted=fact.privateSource||(fact.source&&!source);
  const changed=!!source&&(source.rev!==fact.source_rev||!!body&&body.status!=='ok'||
    (body?.hash||null)!==(fact.source_hash||null));
  return {progress:restricted?'进展依据受限':fact.result,source:restricted?'来源受限':fact.evidence,
    sourceId:restricted?'':source?.id||'',sourceChanged:!!restricted||changed,
    updated:fact.effective,effective:fact.effective,confirmed:fact.confirmed||'',blocker:restricted?'':fact.blocker||''};
}

// Map a single immutable owner-state snapshot into the eight layouts. A task
// has one identity, even when several dates, appointments or feedback links
// refer to it. Selecting a different day never changes the actual deadline.
export function deskModel(state,{day=state.today,calendar=[]}={}){
  const items=state.items.filter(displayable),visible=new Map(items.map(x=>[x.id,x]));
  const of=kind=>items.filter(x=>x.kind===kind);
  const parent=(x,kind)=>visible.get(x.parent)?.kind===kind?x.parent:'';
  const related=new Map(),responses=new Map(),feedbackFor=new Map();
  const taskLinks=new Map(),bookLinks=new Map();
  for(const {src,dst,role} of state.edges||[]){
    const a=visible.get(src),b=visible.get(dst);
    if(!a||!b)continue;
    if(role==='related'){
      for(const [from,to] of [[a,b],[b,a]]){
        if(to.kind==='project')append(related,from.id,to.id);
        if(to.kind==='task')append(taskLinks,from.id,to.id);
        if(to.kind==='book')append(bookLinks,from.id,to.id);
      }
    }else if(role==='responds'&&a.kind==='feedback'&&b.kind==='task'){
      append(responses,src,dst);
      append(feedbackFor,dst,src);
    }
  }
  const projectFor=x=>x.kind==='project'?x.id:x.kind==='task'?parent(x,'project'):list(related,x.id)[0]||'';
  const linked=x=>({projectId:projectFor(x),projectIds:unique(list(related,x.id))});
  const {slots,byTask}=slotsFor(state,calendar,visible,projectFor);
  const daily=new Map(),weekly=new Map(),rank=new Map(),doneOn=completions(state);
  for(const c of state.commitments||[]){
    if(!c.active||visible.get(c.target)?.kind!=='task')continue;
    if(c.unit==='week')append(weekly,c.target,c.first);
    if(c.unit!=='day')continue;
    append(daily,c.target,c.first);
    if(c.first===day&&!rank.has(c.target))rank.set(c.target,rank.size);
  }
  const tasks=of('task').map(t=>{
    const rows=list(byTask,t.id),dayPlans=dates(list(daily,t.id)),weekPlans=dates(list(weekly,t.id));
    const planned=dates([...dayPlans,...rows.map(row=>row.date)]);
    const shown=dates([...planned,t.due]);
    const completedDays=dates(list(doneOn,t.id));
    const completedOn=completedDays.includes(day)?day:completedDays.at(-1)||'';
    const date=shown.includes(day)?day:planned.find(x=>x>=day)||planned.at(-1)||t.due||'';
    const slot=rows.find(x=>x.date===date),estimate=t.details.estimate||0;
    const stage=stageOf(t),done=stage==='done';
    const feedbackIds=unique(list(feedbackFor,t.id));
    return {...base(t),projectId:projectFor(t),dayPlans,weekPlans,dates:shown,date,
      completedDays,completedOn:done?completedOn:'',done,stage,state:done?'完成':stages[stage],
      time:slot?.start||'',slotId:slot?.id||'',minutes:slot?.minutes||estimate||30,estimate,
      due:t.due||'',priority:t.priority,note:t.details.summary||'',...flagsOf(t),
      ...(Number.isInteger(t.details.priorImportancePriority)?{priorPriority:t.details.priorImportancePriority}:{}),
      feedbackIds,feedbackId:feedbackIds[0]||''};
  });
  // Keep the order in which tasks were chosen for the day, followed by
  // appointments and due-only work. A layout may add its own local sort.
  tasks.sort((a,b)=>Number(b.date===day)-Number(a.date===day)||
    (rank.get(a.id)??Infinity)-(rank.get(b.id)??Infinity)||a.date.localeCompare(b.date)||
    (a.time||'24:00').localeCompare(b.time||'24:00'));

  const plans=of('plan').map(p=>({...work(p),goalId:parent(p,'goal')}));
  const goals=of('goal').map(work);
  const facts=new Map((state.progress||[]).map(x=>[x.id,x]));
  const bodies=new Map((state.bodies||[]).map(x=>[x.target,x]));
  const counts=new Map();
  for(const t of state.items){
    if(t.kind!=='task'||!t.parent||t.details.private||t.details.trashedAt||t.state==='cancelled'||
       t.archived&&t.state!=='done')continue;
    if(!counts.has(t.parent))counts.set(t.parent,{total:0,done:0,archivedDone:0});
    const n=counts.get(t.parent);n.total++;
    if(t.state==='done')n.done++;
    if(t.archived)n.archivedDone++;
  }
  // Auto summaries are projections only. Editing a project must never turn
  // its computed status into a new manual confirmation.
  const activity=progressByProject(state);
  const clock=new Intl.DateTimeFormat('en-GB',{month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:state.zone||'UTC'});
  function stamp(at){
    if(!at||!Number.isFinite(Date.parse(at)))return '';
    const {month,day,hour,minute}=Object.fromEntries(clock.formatToParts(new Date(at)).map(p=>[p.type,p.value]));
    return month+'/'+day+' '+hour+':'+minute;
  }
  const projects=of('project').map(p=>{
    const t=visible.get(p.details.nextId);
    const next=t?.kind==='task'&&t.parent===p.id&&!['cancelled','done'].includes(t.state)?t:null;
    const dynamic=activity.get(p.id),autoAt=dynamic?.at||'';
    return {...work(p),...style(p),planId:parent(p,'plan'),phase:p.details.phase||'',
      autoProgress:autoAt?dynamic.summary:'',autoAt,autoStamp:stamp(autoAt),
      ...(counts.get(p.id)||{done:0,total:0,archivedDone:0}),
      nextId:next?.id||'',next:next?.title||(!p.details.nextId&&p.details.nextText)||'',
      ...projectFact(p,facts,visible,bodies)};
  });
  const notes=items.filter(x=>x.kind==='note'||x.kind==='life').map(n=>{
    const details=n.details,summary=details.summary||'';
    const body=Object.hasOwn(state.noteBodies||{},n.id)?state.noteBodies[n.id]:summary;
    const taskIds=unique(list(taskLinks,n.id)),bookIds=unique(list(bookLinks,n.id));
    const taskId=taskIds[0]||'';
    return {...base(n),...linked(n),kind:n.kind,date:details.on||'',body,summary,
      taskIds,taskId,link:taskId,bookIds,bookId:bookIds[0]||'',
      ...(details.trainingMinutes?{trainingMinutes:details.trainingMinutes}:{}),
      source:details.source||'',category:details.category||''};
  });
  const books=of('book').map(b=>({...base(b),...linked(b),page:b.details.position||0,
    pages:b.details.pages||0,unit:b.details.unit||'页',author:b.details.author||'',
    state:b.state==='paused'?'暂停':status[b.state]}));
  const feedback=of('feedback').map(f=>{
    const taskIds=unique(list(responses,f.id));
    const taskId=taskIds.find(id=>!['done','cancelled'].includes(visible.get(id).state))||taskIds[0]||'';
    const links=linked(f);
    return {...base(f),...links,projectId:links.projectId||(taskId?projectFor(visible.get(taskId)):''),
      taskId,taskIds,link:taskId,from:f.details.from||'',date:f.details.received||'',
      body:f.details.summary||'',status:status[f.state],resolved:f.state==='closed',
      checkOn:f.details.checkOn||'',decision:f.details.decision||''};
  });
  return {today:state.today,tasks,projects,plans,goals,notes,books,feedback,slots};
}
