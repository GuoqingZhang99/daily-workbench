import {active,h,I,option,ref,btn} from './ui.js';
import {stageLabel} from './task-state.js';
import {projectDependencies} from './project-dependencies.js';
import {projectProgress,taskOutcome} from './project-progress.js';

// Eligibility follows current state. A recent completion only affects order.
function classify(row,busy){
  const {task,blockedBy}=row;
  if(blockedBy.length)return {kind:'blocked',label:'等待前置'};
  if(task.state!=='open'&&task.state!=='doing')return {kind:'waiting',label:stageLabel(task)};
  if(task.id===busy)return {kind:'focus',label:'专注中'};
  return task.state==='doing'?{kind:'doing',label:'进行中'}:{kind:'ready',label:'可开始'};
}

// If a pinned task is waiting, show actions that can unlock it first.
function upstream(graph,entry){
  const seen=new Set(),queue=[...entry.blockedBy];
  while(queue.length){
    const t=queue.pop();
    if(seen.has(t.id))continue;
    seen.add(t.id);
    const prior=graph.byId.get(t.id);
    if(prior)queue.push(...prior.blockedBy);
  }
  return seen;
}

const order={focus:0,doing:1,ready:2,blocked:3,waiting:4};
const actionable=x=>x.kind==='ready'||x.kind==='doing'||x.kind==='focus';
const visibleCount=3;
export function nextModel(s,p,graph=projectDependencies(s,p)){
  const {nextId,nextText}=p.details;
  const entries=graph.rows.filter(row=>active(row.task)&&!row.task.details?.trashedAt&&!row.task.details?.private)
    .map(row=>({task:row.task,blockedBy:row.blockedBy,...classify(row,s.busy?.target)}));
  const selected=entries.find(x=>x.task.id===nextId);
  const text=nextId?'':nextText?.trim()||'';
  const needed=selected?.blockedBy.length?upstream(graph,selected):new Set();
  const last=s.history?.find(e=>e.op==='state'&&e.state==='done'&&graph.byId.get(e.target)?.done);
  const unlocked=new Set(last?graph.byId.get(last.target).after.map(t=>t.id):[]);
  const rank=x=>needed.has(x.task.id)?0:unlocked.has(x.task.id)?1:2;
  entries.sort((a,b)=>order[a.kind]-order[b.kind]||rank(a)-rank(b)||
    (a.task.due||'~').localeCompare(b.task.due||'~')||b.task.priority-a.task.priority);
  const suggest=active(p)&&p.state!=='paused'&&!text&&(!selected||!actionable(selected));
  const choices=suggest?entries.filter(actionable):[];
  const deferred=suggest?entries.filter(x=>x!==selected&&x.kind==='waiting'&&graph.byId.get(x.task.id).before.length):[];
  // Verify each displayed pair; for a long list report only the number
  // available. A reopened ancestor can be ready alongside its old successor.
  const parallel=choices.length>1&&choices.length<=visibleCount&&choices.slice(1).every((entry,i)=>{
    const others=graph.byId.get(entry.task.id).parallel;
    return choices.slice(0,i+1).every(x=>others.some(t=>t.id===x.task.id));
  });
  return {entries,selected,text,choices,parallel,deferred};
}

const prerequisiteNames=entry=>entry.blockedBy.map(t=>t.title).join('、');
const describe=entry=>entry.blockedBy.length?'等待「'+prerequisiteNames(entry)+'」完成':entry.label;
function choice({task,kind,label}){
  const adopt='设为下一步 · '+task.title;
  const caption=kind==='ready'&&task.details.estimate?task.details.estimate+' 分':label;
  return `<div class="pd-next-choice" data-kind="${kind}">${ref(task.id,task.title)}
    <small>${h(caption)}</small>
    <button type="button" class="btn text" data-do="setnext" data-id="${h(task.id)}" title="${h(adopt)}" aria-label="${h(adopt)}">设为下一步</button></div>`;
}

// Finishing the task list only changes the suggested action. These buttons
// open the same confirmation forms as the task and project controls.
function closingStep(s,item,progress){
  if(!progress.total||progress.done!==progress.total)return '';
  const action=(label,op,title,id,extra='')=>
    '<strong>'+h(label)+'</strong>'+btn(op,title,'','text pd-next-action',id,extra);
  const pending=progress.pending.find(t=>!t.archived)||progress.pending[0];
  if(pending){
    if(pending.archived)return action(pending.title,'archive','恢复任务',pending.id);
    if(!taskOutcome(s,pending)?.completion)return ref(pending.id,'核对完成记录 · '+pending.title);
    return action(pending.title,'task-result','补充成果',pending.id);
  }
  const milestone=item.details.milestones?.find(m=>!m.completed);
  if(milestone)return action(milestone.title,'msaccept','验收里程碑',item.id,'data-step="'+h(milestone.id)+'"');
  return progress.awaitingAcceptance?action('核对交付结果','state','验收项目',item.id):'';
}

export function projectNext(s,item,info,graph,progress,next){
  const {selected,text,choices,parallel,deferred}=next??nextModel(s,item,graph);
  if(!item.details.nextId&&!text&&active(item)&&item.state!=='paused'&&!choices.length){
    const step=closingStep(s,item,progress||projectProgress(s,item,graph));
    if(step)return `<section class="pd-next"><div class="focus-next">${I('arrow',15)}<span>下一步</span>${step}</div></section>`;
  }
  const label=active(item)?item.details.nextId?'指定任务不可用':'待指定':'无下一步';
  const current=selected?ref(selected.task.id,selected.task.title):'<strong>'+h(text||label)+'</strong>';
  const state=selected?`<small data-kind="${selected.kind}">${h(selected.label)}</small>`:'';
  const direct=choices.length>0&&choices.length<=visibleCount&&selected?.blockedBy.length===choices.length&&
    choices.every(({task})=>selected.blockedBy.some(t=>t.id===task.id));
  const reason=selected?.blockedBy.length&&!direct?
    `<div class="pd-next-reason" title="${h(describe(selected))}">等待 ${selected.blockedBy.slice(0,2).map(t=>ref(t.id,t.title)).join('、')}${selected.blockedBy.length>2?' 等 '+selected.blockedBy.length+' 项':''}</div>`:'';
  const more=choices.length>visibleCount?`<details class="pd-next-more" data-section="project-${h(item.id)}-suggestions"><summary>另 ${choices.length-visibleCount} 项</summary>${choices.slice(visibleCount).map(choice).join('')}</details>`:'';
  const count=choices.length+' 项',availability=parallel?'可并行':'可执行';
  const caption=direct?'前置任务 · '+count+availability:availability+' · '+count;
  const suggestions=choices.length?`<div class="pd-next-suggestions"><div class="pd-next-caption">${caption}</div>
    ${choices.slice(0,visibleCount).map(choice).join('')}${more}</div>`:'';
  const held=deferred.length?`<div class="pd-next-reason" data-deferred>前置已满足，${deferred.slice(0,2).map(x=>ref(x.task.id,x.task.title)+'（'+h(x.label)+'）').join('、')}${deferred.length>2?'等 '+deferred.length+' 项':''}</div>`:'';
  return `<section class="pd-next"><div class="focus-next">${I('arrow',15)}<span>下一步</span>${current}${state}</div>${reason}${suggestions}${held}</section>`;
}

// Group options without changing task labels. Saving still uses the task ID.
export function nextPicker(s,p){
  const {entries}=nextModel(s,p),groups=new Map();
  for(const entry of entries){
    if(!groups.has(entry.label))groups.set(entry.label,[]);
    groups.get(entry.label).push(entry);
  }
  const options=[...groups].map(([label,group])=>`<optgroup label="${h(label)}">${group.map(({task})=>option(task.id,task.title,p.details.nextId)).join('')}</optgroup>`).join('');
  const html=`<label class="field"><span>从未完成任务选择</span><select name="nextId" aria-describedby="next-availability">
      <option value="">使用下方文字或留空</option>${options}</select></label>
    <p id="next-availability" class="muted small" role="status"></p>`;
  function bind(form){
    const select=form.elements.nextId,hint=form.querySelector('#next-availability');
    const update=()=>{
      const chosen=entries.find(x=>x.task.id===select.value);
      hint.textContent=chosen?describe(chosen)+(chosen.blockedBy.length?'，可以先指定。':''):'';
      hint.hidden=!chosen;
    };
    select.addEventListener('change',update);
    update();
  }
  return {html,bind};
}
