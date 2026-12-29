import {active,h,I} from './ui.js';
import {statusMark} from './work-status.js';
import {sortedTargets,sortColumns,compactSort} from './goal-sort.js';

// Compare the estimate with the plans actually created, independently of
// completion. Support from another goal is explained by contributions().
function planSummary(entry,ui){
  const count=entry.children.length, done=count-entry.blocking.length;
  const estimate=entry.item.details.estimate;
  const progress=count?`<span class="gt-ratio">已完成 <b>${done} / ${count}</b>${ui.meter(done,count)}</span>`:'';
  if(!estimate||entry.item.state==='cancelled')return progress;
  const gap=estimate-count;
  const difference=gap>0&&active(entry.item)?`<span class="gt-gap">待建 ${gap} 项</span>`:
    gap<0?`<span>多建 ${-gap} 项</span>`:'';
  return `${progress}<span>预定 ${estimate} 项</span>${difference}`;
}

function planRow(s,plan,model,ui){
  const {delivered,projects}=model.byId.get(plan.id).primary;
  const title=plan.archived?h(plan.title):ui.toPage('plans',plan.id,plan.title);
  const count=projects?`${delivered} / ${projects}`:active(plan)?'未拆分':'无项目';
  return `<li class="gt-row" data-gt-plan="${h(plan.id)}" data-item="${h(plan.id)}">
    <span class="gt-name" title="${h(plan.title)}">${title}</span>
    <div class="gt-meta">
      <span class="gt-state">${plan.archived?'已完成 · 归档':ui.state(plan)}</span>
      <span class="gt-date">${statusMark(s,plan,'date')||'未设期限'}</span>
      <span class="gt-projects"><span>直属项目交付 </span>${count}</span>
    </div>
    <a class="gt-detail gp-link" href="#item/${h(plan.id)}" aria-label="${plan.archived?'归档规划':'单项查看'} · ${h(plan.title)}">${plan.archived?'归档':'单项'}${I('right',13)}</a>
  </li>`;
}

export function targetDetail(s,v,model,goal,ui){
  const entry=model.byId.get(goal.id),plans=entry.children;
  const summary=planSummary(entry,ui);
  const header=`<header class="gt-head"><h3>直属规划</h3>
    ${summary?`<div class="gt-counts">${summary}</div>`:''}
    ${active(goal)?ui.add('plan',goal.id,'添加规划'):''}
  </header>`;
  const excluded=ui.excluded(entry);
  const rows=plans.length?`<div class="gt-row gt-columns" aria-hidden="true">
    <span>规划</span><span>状态</span><span>截止</span><span>直属项目交付</span>
  </div>
  <ul class="gt-list">${plans.map(p=>planRow(s,p,model,ui)).join('')}</ul>`:
    excluded?'':'<p class="gt-empty">暂无直属规划。</p>';
  return ui.heading(entry)+ui.criterion(entry)+
    `<section class="gt-plans" aria-label="直属规划">${header}${rows}${excluded}</section>`+
    ui.contributions(entry);
}

export function targetModes(multiple,level,count,order,switcher){
  const toggle=(id,title)=>`<button type="button" class="gp-link" data-target-level="${id}" aria-pressed="${level===id}"
      ${count?'':'disabled'}>${title}</button>`;
  return `<div class="gt-view-options">
    ${switcher}
    ${multiple?compactSort('target',order):''}
    ${multiple?`<div class="gt-levels" role="group" aria-label="目标展开方式">${toggle('all','全部展开')}${toggle('none','全部收起')}</div>`:''}
  </div>`;
}

export function targetCollection(s,v,m,rows,ui,fold,order){
  // Only the summary replaces the single goal header. The plans, evidence
  // and actions below it continue to use the same records and controls.
  const bodyUI={...ui,heading:()=>''};
  const metric=(key,label,short,done,total)=>{
    const value=total?done+' / '+total:'—';
    const caption=label+' '+(total?value:'暂无');
    return `<span class="gt-number" data-gt-stat="${key}" title="${caption}">
      <span>${short}</span>${key==='tasks'?ui.meter(done,total):''}${value}</span>`;
  };
  const list=sortedTargets(rows,m,order).map(g=>{
    const {children,blocking,totals:t}=m.byId.get(g.id);
    const open=fold.open(g.id),id=h(g.id),title=h(g.title);
    const key='gt-'+encodeURIComponent(g.id);
    return `<article class="gp-detail" data-gp-current="${id}" id="${key}" aria-labelledby="${key}-title">
      <header class="gt-summary gp-title-row">
        <h2><button type="button" data-target-fold="${id}" aria-expanded="${open}" aria-controls="${key}-body"
          aria-label="${open?'收起':'展开'}目标 · ${title}" title="${title}">${I('right',15)}<span id="${key}-title">${title}</span></button></h2>
        <button type="button" class="gt-change" data-do="state" data-id="${id}"
          aria-label="更改状态 · ${title}" title="更改状态 · ${title}">${ui.state(g)}${I('down',12)}</button>
        <div class="gt-facts">
          <span class="gt-limit">${statusMark(s,g,'date')||'未设期限'}</span>
          ${metric('plans','规划完成','规划',children.length-blocking.length,children.length)}
          ${metric('projects','项目交付','交付',t.delivered,t.projects)}
          ${metric('tasks','任务完成','任务',t.done,t.tasks)}
        </div>
        <div class="gt-summary-tools">
          <button type="button" class="gp-link" data-target-pick="${id}" title="单项查看 · ${title}" aria-label="单项查看 · ${title}">${I('peek',14)}<span>单项</span></button>
          <button type="button" class="gp-icon" data-do="edit" data-id="${id}" title="编辑目标 · ${title}" aria-label="编辑目标 · ${title}">${I('edit',15)}</button>
        </div>
      </header>
      <div class="gt-body" data-target-body="${id}" role="group" id="${key}-body" aria-labelledby="${key}-title"${open?'':' hidden'}>
        ${open?targetDetail(s,v,m,g,bodyUI):''}
      </div>
    </article>`;
  });
  return `<div class="gt-collection">
    <div class="gt-summary-head" role="group" aria-label="目标排序">${sortColumns('target',order)}</div>
    ${list.join('')}
  </div>`;
}
