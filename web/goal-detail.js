import {I,active,h,ref} from './ui.js';
import {statusMark} from './work-status.js';
import {taskBlockers} from './task-dependency-order.js';

function fold(id,key,title,body){
  if(!body)return '';
  return `<details class="hd-more" data-hd-section="${key}" data-section="hd-${key}-${h(id)}">
    <summary>${I('right',14)}${title}</summary>${body}</details>`;
}

// Use the same deduplicated tasks as the progress total. Reordering this
// small view never changes a project's next action or its task sequence.
export function pendingTasks(s,entry,ui){
  const tasks=entry.tasks.filter(active);
  if(!tasks.length)return '';
  const blocked=taskBlockers(s,tasks);
  const rows=tasks.map(task=>{
    const owner=s.map.get(task.parent);
    const project=owner?.kind==='project'&&!owner.archived&&!owner.details.private&&!owner.details.trashedAt?owner:null;
    const next=project?.details.nextId===task.id;
    const wait=blocked.has(task.id);
    const rank=task.state==='doing'?0:wait||task.state==='waiting'?4:
      task.due&&task.due<=s.today?1:next?2:3;
    return {task,project,next,wait,rank};
  }).sort((a,b)=>a.rank-b.rank||(a.task.due||'9999-12-31').localeCompare(b.task.due||'9999-12-31')||
    b.task.priority-a.task.priority);
  const row=({task,project,next,wait})=>{
    const flag=wait?'<small class="hd-blocked">等待前置</small>':next?'<small>下一步</small>':'';
    const link=project?ref(project.id,project.title,'gp-jump'):task.parent?'—':'独立任务';
    return `<li data-pending-task="${h(task.id)}">
      <span class="hd-task-title" title="${h(task.title)}">${flag}${ref(task.id,task.title,'gp-jump')}</span>
      <span class="hd-project" title="${h(project?.title||'')}">${link}</span>
      <button type="button" class="hd-stage" data-do="stage-picker" data-id="${h(task.id)}"
        aria-haspopup="menu" title="更改状态 · ${h(task.title)}">${ui.state(task)}</button>
      <span class="hd-due">${statusMark(s,task,'date')||'未设期限'}</span>${ui.peek(task)}
    </li>`;
  };
  return `<section class="hd-pending" aria-label="未完成任务">
    <div class="gp-subhead"><h3>未完成任务<small>${tasks.length}</small></h3>
      ${entry.extra.tasks?'<span>含额外支持</span>':''}
      ${tasks.length>5?'<span class="hd-scroll">可滚动查看</span>':''}</div>
    <ul aria-label="未完成任务列表"${tasks.length>4?' tabindex="0"':''}>${rows.map(row).join('')}</ul>
  </section>`;
}

// Only the selected record builds these sections.
export function recordFolds(id,blocks,keys){
  const titles={materials:'关联资料',activity:'实际活动',operations:'更多操作',recent:'最近变化'};
  return keys.map(key=>fold(id,key,titles[key],blocks[key])).join('');
}
