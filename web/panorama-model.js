import {active,groupRows,index,projectInfo,shift} from './ui.js';
import {canArrange} from './task-state.js';
import {dayTaskScope} from './task-scope.js';
import {backLinks} from './project-context.js';
import {feedbackCheck} from './feedback-model.js';

function indexed(state){
  const s={activities:[],commitments:[],progress:[],edges:[],bodies:[],...state};
  return s.map instanceof Map?s:index(s);
}
const visible=item=>item&&!item.details?.private&&!item.details?.trashedAt;
const byDue=(a,b)=>(a.due||'z').localeCompare(b.due||'z')||(b.priority||0)-(a.priority||0);
const byTime=(a,b)=>a.day.localeCompare(b.day)||a.time.localeCompare(b.time);

export function panoramaDate(s,date=s.today){
  return typeof date==='string'&&/^(19|20|21)\d\d-\d\d-\d\d$/.test(date)&&Number.isFinite(Date.parse(date))&&
    new Date(date).toISOString().slice(0,10)===date?date:s.today;
}

function localSlots(s,slots){
  const seen=new Set();
  return slots.filter(slot=>{
    const item=s.map.get(slot.target);
    if(slot.google||slot.private||!visible(item)||item.archived||item.state==='cancelled')return false;
    if(slot.id&&seen.has(slot.id))return false;
    if(slot.id)seen.add(slot.id);
    return true;
  }).sort(byTime);
}

// One active task may be planned, booked more than once, or both. Preserve
// the individual appointment IDs for editing and the grouped rows for display.
export function panoramaScope(state,selected){
  const s=indexed(state),date=panoramaDate(s,selected);
  const {planned,booked,slots:entries}=dayTaskScope(s,date);
  const slots=localSlots(s,entries),scheduled=[],others=[];
  for(const task of s.map.values()){
    if(task.kind!=='task'||!canArrange(task))continue;
    (planned.has(task.id)||booked.has(task.id)?scheduled:others).push(task);
  }
  scheduled.sort(byDue);
  const agenda=Array.from(groupRows(slots,x=>x.target),([id,slots])=>({item:s.map.get(id),slots}));
  return {date,tasks:scheduled.concat(others.sort(byDue)),scheduled,slots,planned,booked,agenda};
}

// Index the entire calendar once. Only an appointment's owner or a task's
// primary project receives its minutes. A reference never transfers ownership.
function projectRows(s,date){
  const slots=localSlots(s,s.activeSlots),byProject=new Map();
  for(const slot of slots){
    const owner=s.map.get(slot.target);
    const project=owner.kind==='project'?owner.id:owner.kind==='task'?owner.parent:null;
    if(!project)continue;
    if(!byProject.has(project))byProject.set(project,[]);
    byProject.get(project).push(slot);
  }
  const through=shift(date,3);
  function row(project,via=[]){
    const info=projectInfo(s,project);
    const fact=info.fact?.project===project.id?info.fact:null;
    const source=fact?.source?s.map.get(fact.source):null;
    const restricted=!!(fact?.privateSource||fact?.source&&!visible(source));
    const candidate=s.map.get(project.details.nextId);
    const next=candidate?.kind==='task'&&candidate.parent===project.id&&canArrange(candidate)?candidate:null;
    const nextText=project.details.nextId?'':project.details.nextText||'';
    const due=active(project)&&project.due;
    return {project,via,tasks:info.list,total:info.list.length,done:info.done,next,nextText,
      fact:restricted?null:fact,source:restricted?null:source,restricted,
      slots:project.archived||project.state==='cancelled'?[]:byProject.get(project.id)||[],
      changed:!!(fact&&!restricted&&info.changed),overdue:!!due&&due<date,near:!!due&&due>=date&&due<=through};
  }
  return {slots,row};
}

export function panoramaAttention(state,selected){
  const s=indexed(state),scope=panoramaScope(s,selected),{date}=scope;
  const {row}=projectRows(s,date),projects=[],feedback=[];
  for(const item of s.map.values()){
    if(!visible(item)||!active(item))continue;
    if(item.kind==='project')projects.push(row(item));
    if(item.kind==='feedback'&&(item.state==='verify'||['today','overdue'].includes(feedbackCheck(item,date))))
      feedback.push(item);
  }
  const changed=projects.filter(p=>p.changed);
  const groups=Array.from(groupRows(changed,p=>p.source.id),([id,projects])=>({source:s.map.get(id),projects}))
    .sort((a,b)=>b.projects.length-a.projects.length);
  const affected=groups.flatMap(group=>group.projects);
  const risk=p=>p.overdue||p.near||p.changed;
  const risks=projects.filter(risk).sort((a,b)=>byDue(a.project,b.project));
  const followups=projects.filter(p=>risk(p)||!p.fact||!p.next&&!p.nextText);
  const dueTasks=scope.tasks.filter(t=>t.due&&t.due<=date).sort(byDue);
  feedback.sort((a,b)=>(a.details.checkOn||'z').localeCompare(b.details.checkOn||'z'));
  return {...scope,groups,projects,affected,risks,followups,dueTasks,feedback,
    verify:feedback.filter(item=>item.state==='verify')};
}

export function panoramaRecord(state,id,selected){
  const s=indexed(state),item=s.map.get(id);
  if(!visible(item))return null;
  const date=panoramaDate(s,selected),owner=s.map.get(item.parent);
  const parent=visible(owner)?owner:null;
  const children=(s.children.get(id)||[]).filter(visible);
  const related=new Map(),routes=new Map();
  const project=(p,via)=>{
    if(!visible(p)||p.kind!=='project'||p.id===id)return;
    if(!routes.has(p.id))routes.set(p.id,new Set());
    routes.get(p.id).add(via);
  };
  const link=x=>{
    if(!visible(x)||x.id===id)return;
    if(x.kind==='project')project(x,'direct');
    else related.set(x.id,x);
  };
  if(item.kind==='task')project(parent,'parent');
  for(const edge of s.edges){
    if(edge.src!==id&&edge.dst!==id)continue;
    const other=s.map.get(edge.src===id?edge.dst:edge.src);
    link(other);
    if(visible(other)&&other.kind==='task'&&['related','responds'].includes(edge.role))
      project(s.map.get(other.parent),'task');
  }
  // All visible past citations belong in the record's history. Only the
  // current pinned progress can raise a change on the attention screen.
  const progress=s.progress.filter(x=>!x.privateSource);
  for(const fact of progress){
    if(fact.source===id)project(s.map.get(fact.project),'source');
    if(fact.project===id)link(s.map.get(fact.source));
  }
  for(const update of s.taskUpdates||[]){
    if(update.kind!=='result'||update.source!==id)continue;
    const task=s.map.get(update.task);
    if(!visible(task))continue;
    link(task);
    project(s.map.get(task.parent),'task');
  }
  // Preserve the linked book/note paths already offered on the original record.
  for(const key of backLinks({...s,progress},item).projects.keys()){
    if(!routes.has(key))project(s.map.get(key),'indirect');
  }
  const calendar=projectRows(s,date);
  const projects=Array.from(routes,([key,via])=>calendar.row(s.map.get(key),[...via]));
  const slots=item.kind==='project'?calendar.row(item).slots:calendar.slots.filter(x=>x.target===id);
  return {item,date,parent,children,related:[...related.values()],projects,slots};
}
