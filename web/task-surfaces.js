import {h, I, btn, iconBtn, option, priorities} from './ui.js';
import {canArrange, stages, stageOf} from './task-state.js';
import {workStatus} from './work-status.js';

const taskLink=t=>`<a class="tk-item-link strong" href="#item/${h(t.id)}" draggable="false" title="${h(t.title)}">${h(t.title)}</a>`;
const preview=t=>iconBtn('peek','peek','预览 · '+t.title,t.id,'peek-btn');
export function taskAppointment(s,t,{nextSlots},style='tk-time',emptyStyle='tk-add'){
  if(!canArrange(t))return '';
  const slot=nextSlots.get(t.id);
  if(slot){
    const prefix=slot.day.slice(0,4)===s.today.slice(0,4)?slot.day.slice(5).replace('-','/'):slot.day;
    const label=h(slot.day===s.today?slot.time:prefix+' '+slot.time);
    return btn('slotedit',label,'',style,slot.id,
      `aria-label="调整时段 · ${h(t.title)} · ${label}" title="调整时段 · ${h(slot.day)} ${h(slot.time)}"`);
  }
  const label=h('安排时段 · '+t.title);
  return btn('schedule',I('plus',13)+'安排','',style+' '+emptyStyle,t.id,`aria-label="${label}" title="${label}"`);
}

export function taskTable(s,items,context){
  const {limit=150,project,marks,due}=context;
  const rows=items.slice(0,limit).map(t=>{
    const label=h(t.title),key=stageOf(t);
    const deadline=t.due?workStatus(s,t).hint:'设置期限';
    return `<tr data-task="${h(t.id)}" data-stage="${h(key)}">
      <td><div class="tk-title-text">${taskLink(t)}${marks(t)}</div>${preview(t)}</td>
      <td>${project(t)}</td>
      <td><select aria-label="${label} 状态" data-cell="state">${Object.entries(stages).map(([k,v])=>option(k,v,key)).join('')}</select></td>
      <td><select aria-label="${label} 优先级" data-cell="priority" data-priority="${h(t.priority)}">${priorities.map((name,i)=>option(i,name,t.priority)).join('')}</select></td>
      <td><div class="tk-date-field">
        <input type="date" aria-label="${label} 期限" aria-description="${h(deadline)}" title="${h(deadline)}" data-cell="due" value="${h(t.due)}">
        <span aria-hidden="true">${due(t)}${I('calendar',14)}</span>
      </div></td>
      <td>${t.details.estimate?h(t.details.estimate)+' 分钟':'—'}</td>
      <td>${taskAppointment(s,t,context)||'—'}</td>
    </tr>`;
  }).join('');
  return `<section class="panel grid-scroll tk-grid" aria-label="任务表格" tabindex="0">
    <table class="task-table" aria-label="任务">
      <colgroup><col class="tk-name-col"><col><col class="tk-state-col"><col class="tk-priority-col"><col class="tk-date-col"><col class="tk-estimate-col"><col class="tk-time-col"></colgroup>
      <thead><tr>${['任务','所属项目','状态','优先级','期限','预估','下一时段'].map(label=>`<th scope="col">${label}</th>`).join('')}</tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </section>`;
}

function card(s,t,context){
  const {project,stage,due,marks}=context;
  const priority=t.priority?`<span class="tk-priority" data-priority="${h(t.priority)}">${priorities[t.priority]}优先级</span>`:'';
  const info=priority+marks(t)+(t.due?due(t):'');
  return `<article class="task-card" draggable="true" data-drag="${h(t.id)}">
    <div class="tk-card-top">${project(t)}${preview(t)}${iconBtn('taskmenu','more','操作 · '+t.title,t.id)}</div>
    ${taskLink(t)}
    ${info?`<div class="tk-card-info">${info}</div>`:''}
    <div class="tk-card-bottom">${stage(t)}${taskAppointment(s,t,context)}</div>
  </article>`;
}

export function taskBoard(s,items,context){
  // A global slice would hide whole lanes when the first page has one status.
  const {limit=150}=context;
  const keys=Object.keys(stages),groups=new Map(keys.map(k=>[k,[]]));
  for(const t of items)groups.get(stageOf(t)).push(t);
  const jump=(key,dir)=>key?`<button type="button" class="tk-lane-jump" data-jump-lane="${key}"
    aria-label="转到${stages[key]}列" title="转到${stages[key]}列">${I(dir,14)}</button>`:'';
  return `<div class="board tk-board" role="region" aria-label="任务看板，左右切换状态列">
    ${keys.map((key,i)=>{
      const all=groups.get(key),count=all.length;
      const more=count>limit?btn('loadmore','还有 '+(count-limit)+' 项','down','tk-lane-more','',
        `aria-label="继续加载${stages[key]}任务，剩余 ${count-limit} 项"`):'';
      return `<section data-lane="${key}" tabindex="0" aria-label="${stages[key]}，共 ${count} 项">
        <h3><i aria-hidden="true"></i>${stages[key]} <span>${count}</span>
          ${jump(keys[i-1],'left')}${jump(keys[i+1],'right')}</h3>
        ${count?all.slice(0,limit).map(t=>card(s,t,context)).join(''):'<div class="tk-lane-empty">拖动任务到这里</div>'}
        ${more}
      </section>`;
    }).join('')}
  </div>`;
}

// Native focus scrolling can leave the edited control under the pinned cells.
function revealCell(e){
  const cell=e.target.closest('td');
  if(!cell)return;
  const grid=e.currentTarget,area=grid.getBoundingClientRect(),field=e.target.getBoundingClientRect();
  const head=grid.querySelector('th').getBoundingClientRect();
  if(cell.cellIndex>0){
    if(field.left<head.right+2)grid.scrollLeft+=field.left-head.right-2;
    else if(field.right>area.right-3)grid.scrollLeft+=field.right-area.right+3;
  }
  if(field.top<head.bottom+2)grid.scrollTop+=field.top-head.bottom-2;
  else if(field.bottom>area.bottom-3)grid.scrollTop+=field.bottom-area.bottom+3;
}

export function bindTaskSurfaces(root){
  root.querySelector('.tk-hub .tk-grid')?.addEventListener('focusin',revealCell);
  const board=root.querySelector('.tk-hub .tk-board');
  if(!board)return;
  const lanes=[...board.querySelectorAll('[data-lane]')];
  function navigate(lane){
    if(!lane)return;
    board.scrollLeft+=lane.getBoundingClientRect().left-board.getBoundingClientRect().left;
    lane.focus({preventScroll:true});
  }
  board.addEventListener('click',e=>{
    const key=e.target.closest('[data-jump-lane]')?.dataset.jumpLane;
    if(key)navigate(lanes.find(lane=>lane.dataset.lane===key));
  });
  board.addEventListener('keydown',e=>{
    if(e.altKey||e.ctrlKey||e.metaKey||!['ArrowLeft','ArrowRight'].includes(e.key))return;
    const lane=e.target.closest('[data-lane]');
    if(!lane)return;
    e.preventDefault();
    navigate(e.key==='ArrowLeft'?lane.previousElementSibling:lane.nextElementSibling);
  });
  // Keep all writes in the existing desk drop handler, including empty lanes.
  let target;
  const clear=()=>{target?.classList.remove('tk-drop');target=null};
  board.addEventListener('dragover',e=>{
    if(!e.dataTransfer.types.includes('application/x-desk'))return;
    const lane=e.target.closest('[data-lane]');
    if(lane!==target){clear();target=lane;target?.classList.add('tk-drop')}
    const {left,right}=board.getBoundingClientRect();
    if(e.clientX<left+30)board.scrollLeft-=32;
    else if(e.clientX>right-30)board.scrollLeft+=32;
  });
  board.addEventListener('dragleave',e=>{if(!board.contains(e.relatedTarget))clear()});
  board.addEventListener('drop',clear);
  board.addEventListener('dragend',clear);
}
