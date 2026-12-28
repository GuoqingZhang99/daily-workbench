import {h,I,labels,option,panel,ref,stamp} from './ui.js';
import {taskOutcome,taskOutcomeHistory} from './project-progress.js';

const canAdd=(task,entry)=>task?.kind==='task'&&task.state==='done'&&!task.archived&&
  !task.details.trashedAt&&!task.details.private&&!!entry?.completion;
const supported=new Set(['note','book','life']);

// A result belongs to a particular completion. A reopened task can still
// show its previous results, but cannot append to a previous completion.
export function taskResultButton(s,task,quick=false){
  if(task.state!=='done')return '';
  const entry=taskOutcome(s,task);
  if(!canAdd(task,entry))return '';
  const review=entry.changed||entry.restricted;
  const filled=entry.kind==='result';
  const missing=task.details.resultRequired&&!filled;
  const text=review?'待复查':missing?'待补成果':filled?'查看成果':'补充结果';
  const label=(filled?'查看或补充结果':text)+' · '+task.title;
  const cls=review||missing?'tr-missing':filled?'tr-filled':'';
  return `<button type="button" class="tr-action ${cls}" data-do="task-result" data-id="${h(task.id)}"
    ${quick?'data-ta="result"':''} aria-haspopup="dialog" title="${h(label)}" aria-label="${h(label)}">${text}</button>`;
}

function when(s,at){
  return at?'<time datetime="'+h(at)+'">'+h(stamp(at,s.zone))+'</time>':'';
}
function record(s,entry){
  const source=entry.sourceItem;
  return `<div class="tr-entry">
    <div class="tr-meta">${when(s,entry.at)} 补充${entry.changed&&!entry.restricted?'<span class="tr-review">依据已变更，待复查</span>':''}</div>
    ${entry.restricted?'<div class="tr-proof">依据已受限，成果内容已隐藏。</div>':
      `<div class="tr-content">${h(entry.result)}</div>
       ${entry.evidence?'<div class="tr-proof">依据 · '+h(entry.evidence)+'</div>':''}
       ${source?'<div class="tr-source">'+I('link',13)+ref(source.id,source.title)+'</div>':''}`}
  </div>`;
}
function previous(s,task){
  const history=taskOutcomeHistory(s,task);
  return history.length?`<details class="tr-history"><summary>历史成果 · ${history.length}</summary>${history.map(entry=>record(s,entry)).join('')}</details>`:'';
}
export function taskResultSection(s,task){
  if(task?.kind!=='task'||task.details.trashedAt||task.details.private)return '';
  const entry=taskOutcome(s,task),history=previous(s,task);
  const required=!!task.details.resultRequired;
  if(!entry&&!history&&(!required||task.archived||task.state==='cancelled'))return '';
  const done=entry?.completedAt?'<div class="tr-meta">'+when(s,entry.completedAt)+' 完成</div>':'';
  const note=entry?.kind==='result'?record(s,entry):
    !task.archived&&task.state!=='cancelled'&&required?
      '<div class="tr-note">'+(entry?'验收项目前需补充这项成果。':'完成后需要记录成果。')+'</div>':'';
  return panel('任务成果',done+note+history,taskResultButton(s,task),'tr-section');
}

function sourceOptions(s,task){
  const near=new Set([task.id,task.parent].filter(Boolean)),related=new Set();
  for(const edge of s.edges){
    if(edge.role!=='related')continue;
    if(near.has(edge.src))related.add(edge.dst);
    if(near.has(edge.dst))related.add(edge.src);
  }
  const project=s.map.get(task.parent),fact=s.facts?.get(project?.details.progressId);
  if(fact?.source)related.add(fact.source);
  const direct=[],others=[];
  for(const row of s.items){
    if(!supported.has(row.kind)||row.archived||row.details.private||row.details.trashedAt)continue;
    (related.has(row.id)?direct:others).push(option(row.id,labels[row.kind]+' · '+row.title,''));
  }
  const group=(label,rows)=>rows.length?'<optgroup label="'+label+'">'+rows.join('')+'</optgroup>':'';
  return group('任务与项目资料',direct)+group('其他资料',others);
}

export function editTaskResult(app,taskId){
  const {s}=app,task=s.map.get(taskId);
  const entry=task?.kind==='task'?taskOutcome(s,task):null;
  if(!canAdd(task,entry)){
    app.toast('请在已完成且未归档的任务上补充结果。');
    return false;
  }
  const hasResult=entry.kind==='result',base=s.version;
  const project=s.map.get(task.parent);
  const prior=hasResult?record(s,entry):'';
  const html=`<div class="tr-editor">
    <div class="tr-task"><strong>${h(task.title)}</strong>
      <div class="tr-meta">${project?'<span>'+h(project.title)+'</span>':''}
        ${when(s,entry.completedAt)} 完成</div></div>
    ${prior}
    <label class="field"><span>${hasResult?'补充新结果':'完成结果'}${task.details.resultRequired&&!hasResult?'<small class="tr-required">验收时必需</small>':''}</span>
      <textarea name="result" rows="3" required maxlength="1400" placeholder="实际完成了什么？"></textarea></label>
    <label class="field"><span>依据说明 <small>选填</small></span>
      <input type="text" name="evidence" maxlength="800" placeholder="如报价单编号、验收意见"></label>
    <label class="field"><span>引用资料 <small>选填</small></span>
      <select name="source"><option value="">不引用资料</option>${sourceOptions(s,task)}</select></label>
    ${previous(s,task)}
  </div>`;
  app.editor.show(hasResult?'任务成果':'补充结果',html,async fields=>{
    const result=fields.result.trim(),evidence=fields.evidence.trim();
    if(!result)throw Error('请填写完成结果。');
    const action={op:'task-result',id:taskId,completion:entry.completion,result};
    if(evidence)action.evidence=evidence;
    if(fields.source)action.source=fields.source;
    await app.execute([action],base);
  },hasResult?'追加成果':'保存成果',false,'result');
  const history=document.querySelector('#modal .tr-editor .tr-history');
  history?.addEventListener('toggle',()=>{
    if(history.open)history.querySelector('.tr-entry')?.scrollIntoView({block:'nearest'});
  });
  return true;
}
