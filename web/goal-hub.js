// One workspace and one roll-up. Page choice only affects how the same records
// are displayed. Record identifiers never enter the outer workbench address.
import {art} from './desk-icons.js';
import {I,h,btn,iconBtn,ref,option,active,names,labels,priorities,groupRows} from './ui.js';
import {stageLabel} from './task-state.js';
import {statusMark} from './work-status.js';
import {goalModel} from './goal-model.js';
import {targetDetail,targetModes,targetCollection} from './goal-targets.js';
import {pendingTasks,recordFolds} from './goal-detail.js';
import {recordPanels} from './record-panels.js';
import {planCollection,planDetail} from './goal-plans.js';
import {nextPlanSort,nextTargetSort,planSortKey,targetSortKey,sortedPlans,validSort} from './goal-sort.js';
import {goalFolds} from './goal-folds.js';
import {pref,writePref} from './workspace.js';

const pages=[['','总览','layout'],['targets','目标','goal'],['plans','规划','calendar']];
const tabOf=v=>pages.some(([id])=>id===v.id)?v.id:'';
const norm=x=>String(x||'').normalize('NFKC').toLowerCase().trim();
const terms=v=>norm(v.goalQuery).split(/\s+/u).filter(Boolean);
const matches=(query,fields)=>{
  const text=norm(fields.filter(Boolean).join(' '));
  return query.every(word=>text.includes(word));
};
const describe=i=>[i.title,i.details.criterion,i.details.summary,i.details.phase];
const byCreation=(a,b)=>(a.created||'').localeCompare(b.created||'')||a.id.localeCompare(b.id);
const ratio=(n,total)=>Math.round(100*n/total)+'%';
const fraction=(n,total,empty='未拆分')=>total?n+' / '+total:empty;
const meter=(n,total)=>total?`<span class="gp-meter" aria-hidden="true"><i style="width:${Math.min(100,100*n/total)}%"></i></span>`:'';
const state=item=>`<span class="gp-status" data-state="${h(item.state)}"${item.archived?' data-archived':''}><i></i>${
  item.kind==='task'?stageLabel(item):h(names[item.state]||item.state)}${item.archived?' · 已归档':''}</span>`;
const statusLine=(s,item)=>`<span class="gp-status-line">${state(item)}${statusMark(s,item,'date')}</span>`;
const add=(kind,parentId,label)=>btn('create',h(label),'plus','gp-link',kind,'data-parent="'+h(parentId)+'"');
const peek=item=>iconBtn('peek','peek','预览 · '+item.title,item.id,'gp-icon peek-btn');
const toPage=(page,id,label)=>`<a class="gp-jump" href="#goals/${page}" data-goal-page="${page}"
  data-id="${h(id)}" title="${h(label)}">${h(label)}</a>`;
const jump=(item,caption=item.title)=>item.archived||item.kind==='project'||item.kind==='task'
  ?ref(item.id,caption,'gp-jump'):toPage(item.kind==='goal'?'targets':'plans',item.id,caption);
const tintMark=(item,ui)=>`<span class="gp-emblem" data-color="${ui.tint(item)}">${art(item.kind==='goal'?'goal':'calendar',16)}</span>`;
const details=item=>`<a class="gp-full gp-link" href="#item/${h(item.id)}" title="打开完整记录">详情 ${I('arrowup',13)}</a>`;
function openSingle(item){
  const caption='单项查看 · '+h(item.title);
  return `<a class="gp-entry" data-hierarchy-link="${item.kind}" href="#item/${h(item.id)}"
    aria-label="${caption}" title="${caption}">单项${I('right',12)}</a>`;
}
const amount=(key,label,n,total)=>`<span data-gp-stat="${key}">${label} <b>${fraction(n,total,'暂无')}</b></span>`;

function tools(s,m){
  const indexes=new Map(m.goals.slice().sort(byCreation).map((x,i)=>[x.id,i]));
  const tint=item=>{
    let root=item;
    while(root&&root.kind!=='goal')root=m.byId.get(root.id)?.parent;
    return root?(indexes.get(root.id)??0)%8:8;
  };
  const date=day=>!day?'未定':day.slice(0,4)===s.today.slice(0,4)?day.slice(5).replace('-','/'):day.replaceAll('-','/');
  function heading({item:i,parent},origin){
    const from=s.map.get(origin?.id);
    const path=from&&['project','plan','goal'].includes(from.kind)&&!from.archived&&!from.details.private&&!from.details.trashedAt?
      `<a class="gt-origin" href="#${origin.page||'item/'+h(from.id)}" title="${h(from.title)}">${I('left',14)}返回${labels[from.kind]}</a>`:'';
    const owner=i.kind==='plan'?`<span class="hd-owner">
      ${parent?`<a class="hd-parent" href="#item/${h(parent.id)}" title="所属目标 · ${h(parent.title)}">${h(parent.title)}</a>`:'独立规划'}
      ${btn('goal-parent',parent?'更改归属':'关联目标','link','gp-link',i.id)}</span>`:'';
    const period=i.start&&i.due?date(i.start)+' 至 '+date(i.due):
      i.due?date(i.due)+' 截止':i.start?date(i.start)+' 开始':'';
    return `<header class="gp-heading">${path}
      <div class="gp-title-row"><h2 tabindex="-1">${h(i.title)}</h2>${state(i)}
        <div class="gp-tools">${btn('edit','编辑','edit','gp-button',i.id)}
        ${btn('state','更改状态','circle','gp-button',i.id)}</div></div>
      ${owner||period||i.priority?`<div class="gp-meta">${owner}${period?`<span>${I('calendar',14)}${h(period)}</span>${statusMark(s,i,'due')}`:''}
        ${i.priority?'<span>'+h(priorities[i.priority])+'优先级</span>':''}</div>`:''}</header>`;
  }
  function criterion({item:i}){
    const d=i.details;
    return `<div class="gp-criterion"><strong>成果标准</strong>${d.criterion?
      '<span>'+h(d.criterion)+'</span>':btn('edit','补充标准','plus','gp-link',i.id)}
      ${d.summary&&d.summary!==d.criterion?'<details><summary>说明</summary><p>'+h(d.summary)+'</p></details>':''}
      </div>`;
  }
  const excluded=entry=>{
    const included=new Set(entry.children.map(i=>i.id));
    const kind=entry.item.kind==='goal'?'plan':'project';
    const rows=(s.children.get(entry.item.id)||[]).filter(i=>i.kind===kind&&!included.has(i.id)&&
      !i.details.private&&!i.details.trashedAt);
    if(!rows.length)return '';
    return `<details class="gp-excluded" data-section="gp-excluded-${h(entry.item.id)}">
      <summary>未计入进度的${labels[kind]} · ${rows.length}</summary>
      ${rows.map(i=>`<div title="${h(i.title)}">${ref(i.id,i.title,'gp-jump')}<span>${
        i.archived?'已归档':i.state==='cancelled'?'已取消':labels[entry.item.kind]+'已取消'}</span></div>`).join('')}
    </details>`;
  };
  return {add,peek,state,date,tint,meter,toPage,heading,criterion,excluded,contributions:entry=>contributions(s,m,entry,jump)};
}

function sources(s,entry,sourceLink){
  const {item,supports,extra}=entry;
  const more=extra.projects+extra.tasks;
  const description=supports.length?(more?`增加 ${extra.projects} 个项目、${extra.tasks} 项任务`:'已计入现有工作，不重复累计'):'';
  const links=supports.map(({item:source,target,path})=>{
    const origin=path.length?path.map(i=>i.title).join(' / '):'独立'+labels[source.kind];
    const via=item.id!==target.id?' · 经'+labels[target.kind]+'「'+target.title+'」':'';
    return `<div class="gp-source-line" data-support-id="${h(source.id)}">
      <span>${labels[source.kind]}</span><div>${sourceLink(source)}<small>主归属 · ${h(origin+via)}</small></div>
      ${statusLine(s,source)}${peek(source)}</div>`;
  }).join('');
  return `<section class="gp-source"><div class="gp-subhead"><h3>额外支持${supports.length?'<small>'+supports.length+'</small>':''}</h3>
    ${description?'<span>'+description+'</span>':''}${active(item)?btn('goal-support',supports.length?'管理支持':'添加支持',supports.length?'link':'plus','gp-link',item.id):''}
    </div>${links||'<p>其他工作也可为此'+labels[item.kind]+'贡献进度，原归属不变。</p>'}</section>`;
}

function contributions(s,model,entry,sourceLink,inline){
  const {totals:t,primary,projects,tasks,supports,item}=entry;
  const ownedProjects=new Set(projects.map(p=>p.id));
  const byProject=groupRows(tasks,task=>ownedProjects.has(task.parent)?task.parent:'other');
  const record=task=>`<div class="gp-proof-line" data-gp-task="${h(task.id)}">${ref(task.id,task.title,'gp-jump')}${statusLine(s,task)}${peek(task)}</div>`;
  function projectLine(p){
    const rows=byProject.get(p.id)||[],done=rows.filter(t=>t.state==='done').length;
    return `<details class="gp-proof-project" data-section="gp-${h(item.id)}-${h(p.id)}">
      <summary>${I('right',13)}<strong>${h(p.title)}</strong>${statusLine(s,p)}<small>${fraction(done,rows.length)}</small></summary>
      <div class="gp-proof-origin">${model.byId.get(p.id)?.parent?h(model.byId.get(p.id).parent.title):'独立项目'}${details(p)}</div>
      ${rows.map(record).join('')}</details>`;
  }
  const extra=byProject.get('other')||[];
  const items=projects.length+tasks.length;
  const hasEstimate=t.completeEstimate&&t.planned>0;
  const ratioInfo=hasEstimate?`${t.done} / ${t.planned} · ${ratio(t.done,t.planned)}`:'未定齐';
  const activity=items?`<details data-gp-ledger data-section="gp-ledger-${h(item.id)}">
    <summary>${I('right',14)}查看统计明细</summary>
    <div class="gp-proof">
      ${supports.length?`<div class="gp-primary">仅主归属 · 交付 ${fraction(primary.delivered,primary.projects,'无项目')} · 任务 ${fraction(primary.done,primary.tasks,'无任务')}</div>`:''}
      <div class="gp-primary">按已建任务 ${t.tasks?ratio(t.done,t.tasks):'未拆分'} · 占预定量 ${ratioInfo}</div>
      ${projects.map(projectLine).join('')}
      ${extra.length?'<p>单独计入的任务</p>'+extra.map(record).join(''):''}
    </div></details>`:'';
  return `<section class="gp-contributions"><div class="gp-subhead"><h3>执行进度</h3>
    <span>${supports.length?'含额外支持，按记录去重':'按主归属统计'}</span>
    ${inline?btn('insight','查看指标来源','bars','gp-link',item.id):''}</div>
    <div class="gp-metrics">
      ${amount('projects','项目交付',t.delivered,t.projects)}
      ${amount('tasks','任务完成',t.done,t.tasks)}${meter(t.done,t.tasks)}
      ${t.tasks?'<strong>'+ratio(t.done,t.tasks)+'</strong>':''}
      ${items&&(!hasEstimate||t.planned!==t.tasks)?'<span class="gp-estimate">占预定量 '+ratioInfo+'</span>':''}
    </div>${activity}${inline?pendingTasks(s,entry,inline):''}${sources(s,entry,sourceLink)}</section>`;
}

const overviewFilters=[['','全部'],['independent','未归属'],['supported','额外支持']];
function controls(v,choices){
  return `<div class="gp-filters" role="group" aria-label="筛选范围">${choices.map(([value,label,n])=>
    `<button type="button" data-gp-filter="${value}" aria-pressed="${(v.goalFilter||'')===value}">${h(label)}${
      n!=null?'<small>'+n+'</small>':''}</button>`).join('')}</div>`;
}
const filterEmpty=(text,clear=true)=>`<div class="gp-empty"><strong>${h(text)}</strong>
  ${clear?'<button type="button" class="gp-link" data-gp-reset>清除条件</button>':''}</div>`;

// Each incoming edge belongs here exactly once. The same project can also
// contribute indirectly to a parent goal without creating another edge.
function supportOverview(s,all,query){
  const visible=all.filter(({item,target,path})=>matches(query,[item.title,target.title,...path.map(i=>i.title)]));
  if(!visible.length)return filterEmpty(query.length?'没有匹配的支持关系':'暂无额外支持。在目标或规划页点「添加支持」，可计入其他工作的进度。');
  return `<div class="gp-support-view">
    <div class="gp-support-head"><span>提供支持的工作 · ${visible.length}</span><span>主归属</span><span>同时支持</span></div>
    ${visible.map(({item,target,path})=>`<div class="gp-support-row">
      <div><small>${labels[item.kind]}</small><div class="gp-support-work">${jump(item)}${statusLine(s,item)}</div>${peek(item)}</div>
      <div><small>主归属</small>${path.length?path.map(i=>jump(i)).join(' / '):'独立'+labels[item.kind]}</div>
      <div><small>支持${labels[target.kind]}</small>${jump(target)}</div>
      ${active(target)?btn('goal-support','管理支持','link','gp-link',target.id):state(target)}
    </div>`).join('')}</div>`;
}

// Keep the overview a map of primary ownership. The counts link to the same
// unions shown on the two detail pages, even for work outside this branch.
function overview(s,v,m,ui,fold){
  const query=terms(v),isIndependent=v.goalFilter==='independent',isSupported=v.goalFilter==='supported';
  const plans=groupRows(m.plans,p=>m.byId.get(p.id).parent?.id||'');
  const projects=groupRows(m.projects,p=>m.byId.get(p.id).parent?.id||'');
  const unassigned=m.independentPlans.length+m.independentProjects.length;
  const supportRows=[...m.goals,...m.plans].flatMap(i=>m.byId.get(i.id).supports.filter(link=>link.target.id===i.id));
  const nav=controls(v,overviewFilters.map(([key,label])=>[key,label,key==='independent'?unassigned:
    key==='supported'&&supportRows.length?supportRows.length:null]));
  const projectLink=`<a class="gp-link" href="#projects">项目库${I('right',14)}</a>`;
  if(isSupported)return `<div class="gp-overview"><div class="gp-toolbar">${nav}
    <div class="gp-tools">${projectLink}</div></div>${supportOverview(s,supportRows,query)}</div>`;
  let shownGoals=0,shownProjects=0,shownPlans=0;
  function toggle(item,open,content=''){
    const id=h(item.id),title=h(item.title);
    return `<button type="button" class="gp-fold" data-gp-fold="${id}" aria-expanded="${open}"
      aria-controls="gp-children-${id}" aria-label="${open?'收起':'展开'}${labels[item.kind]} · ${title}"
      title="${open?'收起':'展开'} · ${title}">${I('down',14)}${content}</button>`;
  }
  function contributionLink(entry){
    const {item,supports}=entry;
    if(!supports.length)return '';
    return `<a class="gp-support-badge" data-goal-page="${item.kind==='goal'?'targets':'plans'}"
      data-id="${h(item.id)}" data-goal-section="source" href="#goals/${item.kind==='goal'?'targets':'plans'}"
      title="查看额外支持来源">${I('link',12)}额外支持 ${supports.length}</a>`;
  }
  function projectRow(p){
    shownProjects++;
    const {primary:a}=m.byId.get(p.id);
    return `<div class="gp-project" data-gp-project="${h(p.id)}">
      <a class="gp-project-name" href="#item/${h(p.id)}" title="${h(p.title)}">${art('folder',15)}<span>${h(p.title)}</span></a>
      ${state(p)}
      <span class="gp-project-work" title="任务完成">${meter(a.done,a.tasks)}${fraction(a.done,a.tasks)}</span>
      <span class="gp-deadline">${statusMark(s,p,'date')||'—'}</span>
      ${peek(p)}${!m.byId.get(p.id).parent?btn('goal-parent','归入规划','','gp-link',p.id):''}
    </div>`;
  }
  function planRow(plan,goal){
    const children=projects.get(plan.id)||[],entry=m.byId.get(plan.id);
    const fields=[...(goal?describe(goal):[]),...describe(plan)];
    const included=matches(query,fields);
    const list=included?children:children.filter(p=>matches(query,[...fields,...describe(p)]));
    if(!included&&!list.length)return '';
    shownPlans++;
    const id=h(plan.id),open=list.length>0&&fold.open(plan.id),t=entry.totals;
    const due=statusMark(s,plan,'date');
    return `<div class="gp-branch" data-plan-id="${id}">
      <div class="gp-phase">
        <div class="gp-name">${list.length?toggle(plan,open):'<span class="gp-leaf" aria-hidden="true"></span>'}
          ${jump(plan)}${peek(plan)}${active(plan)?btn('create','','plus','gp-icon','project','data-parent="'+id+'" title="添加项目" aria-label="添加项目 · '+h(plan.title)+'"'):''}</div>
        <div class="gp-meta">${state(plan)}${open?due:''}
          ${!goal?btn('goal-parent','归入目标','','gp-link',plan.id):''}${contributionLink(entry)}${openSingle(plan)}</div>
      </div>
      ${open?'':`<div class="gp-plan-progress">
        <span>${t.projects?'已交付 <b>'+fraction(t.delivered,t.projects)+'</b>':'暂无项目'}</span>
        <span class="gp-plan-work">${meter(t.done,t.tasks)}${t.tasks?'<span>任务</span>':''}${fraction(t.done,t.tasks,'暂无任务')}</span>
        <span class="gp-deadline">${due||'—'}</span>
      </div>`}
      <div id="gp-children-${id}" class="gp-project-list"${open?'':' hidden'}>${list.map(projectRow).join('')}</div></div>`;
  }
  function goalRow(goal){
    const entry=m.byId.get(goal.id),t=entry.totals;
    if(isIndependent)return '';
    const rows=(plans.get(goal.id)||[]).map(plan=>planRow(plan,goal)).filter(Boolean);
    if(!rows.length&&!matches(query,describe(goal)))return '';
    const id=h(goal.id),open=rows.length>0&&fold.open(goal.id);
    const label=tintMark(goal,ui)+'<span class="gp-goal-label">'+h(goal.title)+'</span>';
    shownGoals++;
    return `<section class="tree gp-tree" data-goal-id="${id}" data-color="${ui.tint(goal)}" aria-label="${h(goal.title)}">
      <div class="gp-goal-summary">
        <div class="gp-name">${rows.length?toggle(goal,open,label):`<span class="gp-static" title="${h(goal.title)}">${label}</span>`}
          ${peek(goal)}${active(goal)?btn('create','','plus','gp-icon','plan',`data-parent="${id}" title="添加规划" aria-label="添加规划 · ${h(goal.title)}"`):''}
          ${toPage('targets',goal.id,'查看目标')}
        </div>
        <div class="gp-meta">${state(goal)}<span class="gp-plan-count">规划 ${rows.length}</span>
          ${statusMark(s,goal,'date')}${contributionLink(entry)}</div>
        <a class="gp-rollup" href="#goals/targets" data-goal-page="targets" data-id="${id}" data-goal-section="ledger" title="查看目标的执行进度和统计来源">${
          amount('projects','项目交付',t.delivered,t.projects)}${amount('tasks','任务完成',t.done,t.tasks)}${meter(t.done,t.tasks)}</a>
        ${open&&goal.details.criterion?`<p class="gp-purpose" title="${h(goal.details.criterion)}">${h(goal.details.criterion)}</p>`:''}
      </div>
      <div id="gp-children-${id}" class="gp-branches"${open?'':' hidden'}>${rows.join('')}</div>
    </section>`;
  }
  const primary=m.goals.map(goalRow).join('');
  function detached(title,children,visible){
    if(!children)return '';
    return `<section class="tree gp-tree gp-detached"${visible?'':' hidden'}><h3>${h(title)}</h3><div class="gp-branches">${children}</div></section>`;
  }
  const loose=isIndependent||!primary,depth=fold.level;
  const detachedPlans=detached('独立规划',m.independentPlans.map(p=>planRow(p,null)).join(''),loose||depth!=='goals');
  const looseProjects=m.independentProjects.filter(p=>matches(query,describe(p)));
  const detachedProjects=detached('独立项目',looseProjects.length?'<div class="gp-project-list">'+looseProjects.map(projectRow).join('')+'</div>':'',
    loose||depth==='all'||depth==='mixed');
  const body=primary+detachedPlans+detachedProjects;
  const levels=[['goals','仅目标'],['plans','至规划'],['all','全部展开']];
  const switches=shownPlans||shownGoals&&shownProjects?`<div class="gp-levels" role="group" aria-label="展开层级">
    ${levels.filter(([id])=>!loose||id!=='goals').map(([id,label])=>
      `<button type="button" data-gp-level="${id}" aria-pressed="${id===depth}">${label}</button>`).join('')}
  </div>`:'';
  const reduced=query.length||isIndependent;
  const count=(key,label,value)=>`<span>${label} <small data-gp-total="${key}">${value}</small></span>`;
  const total=!reduced&&m.summary.tasks?`任务完成 ${m.summary.done} / <b data-gp-total="tasks">${m.summary.tasks}</b>`:'任务进度';
  return `<div class="gp-overview" data-gp-depth="${depth}">
    <div class="gp-toolbar">${nav}
      <div class="gp-tools">${switches}${projectLink}</div>
    </div>
    <div class="gp-map-head">${count('goals','目标',shownGoals)}${count('plans','规划',shownPlans)}
      <div>${count('projects','项目',shownProjects)}<span>${total}</span><span>${depth==='goals'?'操作':'截止'}</span></div>
    </div>
    ${body||filterEmpty(query.length?'没有匹配的目标、规划或项目':isIndependent?'所有规划和项目均已归属':'从一个目标或一项独立规划开始',!!(query.length||v.goalFilter))}
  </div>`;
}

function displaySwitch(isPlan,multiple){
  const kind=isPlan?'plan':'target';
  const mode=(id,label)=>`<button type="button" data-${kind}-mode="${id}" aria-pressed="${multiple===(id==='all')}">${label}</button>`;
  return `<div class="gt-modes${isPlan?' gpl-modes':''}" role="group" aria-label="${isPlan?'规划':'目标'}显示方式">
    ${mode('single','单项查看')}${mode('all','全部显示')}</div>`;
}

function singleRecord(s,v,m,ui,rows,isPlan){
  const label=isPlan?'规划':'目标';
  const item=rows.find(i=>i.id===v.goalSelected)||rows[0];
  const owner=i=>m.byId.get(i.id).parent?.title||'独立规划';
  const fullTitle=i=>isPlan?i.title+' · '+owner(i):i.title;
  function line(i){
    const {children,blocking}=m.byId.get(i.id);
    const count=children.length,done=count-blocking.length;
    const summary=count?(isPlan?'项目交付 ':'规划完成 ')+fraction(done,count):active(i)?'待拆分':'暂无下级';
    const meta=isPlan?`<span class="gpl-owner-label" title="${h(owner(i))}">${h(owner(i))}</span>`:statusMark(s,i,'date');
    return `<button type="button" data-gp-pick="${h(i.id)}" aria-pressed="${item.id===i.id}" title="${h(fullTitle(i))}">
      ${tintMark(i,ui)}<span class="gp-select-name">${h(i.title)}</span>${state(i)}
      <span class="gp-select-caption">${meta}<span>${h(summary)}</span></span></button>`;
  }
  const selected=rows.indexOf(item);
  const picker=`<nav class="gp-picker" aria-label="切换${label}">
    <select aria-label="选择${label}" data-gp-select>${option('all','全部显示 · '+rows.length+' 项',item.id)}${rows.map((i,n)=>
      option(i.id,(n+1)+' / '+rows.length+'　'+fullTitle(i),item.id)).join('')}</select>
    ${[[-1,'left','上一'],[1,'right','下一']].map(([move,icon,caption])=>{
      const to=rows[selected+move];
      return `<button type="button" class="gp-icon" aria-label="${caption}项${label}" ${to?'data-gp-pick="'+h(to.id)+'"':'disabled'}>${I(icon,15)}</button>`;
    }).join('')}</nav>`;
  const single={...ui,heading:entry=>ui.heading(entry,v.singleOrigin),
    contributions:entry=>contributions(s,m,entry,jump,ui)};
  const blocks=recordPanels(s,item);
  return `<div class="gp-split">
    <nav class="gp-list${isPlan?' gpl-single-list':''}" aria-label="${label}列表">${rows.map(line).join('')}</nav>${picker}
    <article class="gp-detail gp-single ${isPlan?'gpl-single':'gt-single'}" data-gp-current="${h(item.id)}" aria-label="${h(item.title)}">
      ${(isPlan?planDetail:targetDetail)(s,v,m,item,single)}
      <div class="gt-records">
        <div>${recordFolds(item.id,blocks,['materials','activity'])}</div>
        <div>${recordFolds(item.id,blocks,['recent','operations'])}</div>
      </div>
    </article>
   </div>`;
}

function choices(s,v,m,ui,isPlan){
  const label=isPlan?'规划':'目标',query=terms(v);
  const scope=isPlan?m.plans:m.goals;
  const narrowed=scope.filter(i=>{
    const {parent,children,projects,supports}=m.byId.get(i.id);
    if(isPlan&&v.goalParent&&(v.goalParent==='none'?parent:parent?.id!==v.goalParent))return false;
    if(!query.length)return true;
    return matches(query,[...describe(i),parent?.title,...children.map(c=>c.title),
      ...projects.map(p=>p.title),...supports.map(e=>e.item.title)]);
  });
  const filters=[
    ['','全部',()=>true],['active','推进中',active],
    ['missing','待拆分',i=>active(i)&&m.byId.get(i.id).children.length<(i.details.estimate||1)],
    ['done','已完成',i=>i.state==='done']
  ];
  const rows=narrowed.filter((filters.find(([k])=>k===v.goalFilter)||filters[0])[2]);
  // The snapshot arrives in last-edited order. Keep a plan on its original
  // line when its own title or a project changes.
  if(isPlan)rows.sort((a,b)=>byCreation(b,a));
  const filter=controls(v,filters.map(([key,name,fn])=>[key,name,narrowed.filter(fn).length]));
  const rootFilter=isPlan?`<select class="gp-parent-picker" aria-label="按所属目标筛选">
    ${option('','所有目标',v.goalParent)}${option('none','独立规划',v.goalParent)}
    ${m.goals.map(i=>option(i.id,i.title,v.goalParent)).join('')}
    ${v.goalParent&&v.goalParent!=='none'&&!m.goals.some(i=>i.id===v.goalParent)?option(v.goalParent,'原目标已不可用',v.goalParent):''}</select>`:'';
  const emptyView=()=>filterEmpty(!scope.length?'还没有'+label+'，可从右上角新建':'当前范围没有匹配的'+label,scope.length>0);
  const fold=goalFolds(s,v,m,rows.map(i=>i.id));
  // Links can temporarily request one presentation without changing the
  // saved preference. Keyboard and pointer mode switches update it explicitly.
  const multiple=v.listMode??fold.multiple;
  const switcher=displaySwitch(isPlan,multiple);
  if(isPlan){
    const toggle=(key,title)=>`<button type="button" class="gp-link" data-plan-level="${key}" aria-pressed="${fold.level===key}">${title}</button>`;
    const buttons=multiple&&rows.length?`<div class="gpl-levels" role="group" aria-label="规划展开方式">${toggle('all','全部展开')}${toggle('plans','全部收起')}</div>`:'';
    const toolbar=`<div class="gp-toolbar gpl-toolbar">${filter}${rootFilter}${switcher}${buttons}</div>`;
    const order=validSort('plan',v.planSort??pref(s,planSortKey,'default'));
    const ordered=sortedPlans(rows,m,order);
    if(!multiple)return toolbar+(ordered.length?singleRecord(s,v,m,ui,ordered,true):emptyView());
    const list=ordered.length?planCollection(s,v,m,ordered,ui,fold,order):emptyView();
    const loose=m.independentProjects.length?`<details class="gp-unassigned" data-section="gp-unassigned">
      <summary>${I('right',14)}未归属项目 · ${m.independentProjects.length}</summary>
      ${m.independentProjects.map(p=>`<div>${jump(p)}${statusLine(s,p)}${btn('goal-parent','归入规划','','gp-link',p.id)}</div>`).join('')}</details>`:'';
    return toolbar+list+loose;
  }
  const order=multiple?validSort('target',v.targetSort??pref(s,targetSortKey,'default')):'default';
  const modes=targetModes(multiple,fold.level==='plans'?'none':fold.level,rows.length,order,switcher);
  const toolbar=`<div class="gp-toolbar gt-toolbar">${filter}${modes}</div>`;
  if(!rows.length)return toolbar+emptyView();
  return toolbar+(multiple?targetCollection(s,v,m,rows,ui,fold,order):singleRecord(s,v,m,ui,rows,false));
}
function body(s,v){
  const model=goalModel(s),ui=tools(s,model),tab=tabOf(v);
  if(!tab)for(const list of [model.goals,model.plans,model.projects,model.independentPlans,model.independentProjects]){
    list.sort((a,b)=>byCreation(b,a));
  }
  return tab?choices(s,v,model,ui,tab==='plans'):overview(s,v,model,ui,goalFolds(s,v,model));
}
export function goalPageView(s,v){
  const tab=tabOf(v);
  const tabs=pages.map(([key,label,icon])=>`<a href="#goals${key?'/'+key:''}" ${tab===key?'aria-current="page"':''}>
    ${art(icon,15)}<span>${label}</span></a>`).join('');
  const create=(kind,cls='primary')=>btn('create','新建'+labels[kind],'plus','gp-create '+cls,kind,'data-parent=""');
  const call=tab==='plans'?create('plan'):(tab?'':create('plan','gp-button'))+create('goal');
  return `<div class="gp-hub" data-gp-page="${tab||'overview'}">
    <header class="gp-head">
      <h1>目标与规划</h1>
      <nav class="gp-tabs" aria-label="目标与规划页面">${tabs}</nav>
      <label class="gp-search">${I('search',16)}<input type="search" id="gp-query" aria-label="搜索目标、规划或项目"
        maxlength="150" autocomplete="off" placeholder="搜索目标、规划或项目" value="${h(v.goalQuery)}"></label>
      <div class="gp-new">${call}</div>
    </header>
    <div class="gp-body">${body(s,v)}</div>
  </div>`;
}

// Reconcile vertical position against the same record after the snapshot
// changes. A pixel offset alone drifts when a section above changes height.
export function captureGoalReading(desk,v){
  if(v.name!=='goals'||v.goalReveal||window.scrollY<1)return;
  const plans=v.id==='plans',targets=v.id==='targets';
  const root=desk.querySelector(plans?'.gpl-collection':targets?'.gt-collection':'.gp-overview');
  if(!root)return;
  const fields=plans?['data-gp-current','data-gpl-project']:targets?['data-gp-current','data-gt-plan']:['data-goal-id','data-plan-id','data-gp-project'];
  const selector=fields.map(key=>'['+key+']').join(',');
  const line=innerHeight*.42;
  let nearest,score=Infinity;
  for(const el of root.querySelectorAll(selector)){
    const {top,bottom}=el.getBoundingClientRect();
    if(bottom<=36||top>=innerHeight)continue;
    const distance=Math.abs(top-line);
    if(distance>=score)continue;
    const key=fields.find(name=>el.hasAttribute(name));
    score=distance;nearest={selector:'['+key+'="'+CSS.escape(el.getAttribute(key))+'"]',top};
  }
  return nearest;
}

export function restoreGoalReading(desk,anchor){
  if(!anchor)return;
  const row=desk.querySelector('.gp-body '+anchor.selector);
  if(!row?.getClientRects().length)return;
  const delta=row.getBoundingClientRect().top-anchor.top;
  if(Math.abs(delta)>.5)window.scrollBy(0,delta);
}

// Keep the directory aligned with the visible article. Because the shell
// rebuilds its main element on an update, never retain observers on old rows.
function planDirectory(root,v){
  const articles=()=>[...root.querySelectorAll('.gpl-collection [data-gp-current]')];
  let raf=0,flashTimer,scrollPin;
  function activate(id){
    const button=root.querySelector('[data-plan-jump="'+CSS.escape(id)+'"]');
    if(!button)return;
    // The directory follows scrolling. Scrolling up to the mode controls
    // must not change the record explicitly chosen for single view.
    v.planPosition=id;
    const current=root.querySelector('[data-plan-jump][aria-current=true]');
    if(current!==button){
      current?.removeAttribute('aria-current');
      button.setAttribute('aria-current','true');
    }
    const picker=root.querySelector('[data-plan-locate]');
    if(picker&&picker.value!==id)picker.value=id;
    const nav=button.closest('.gpl-directory');
    if(nav?.clientHeight){
      const box=nav.getBoundingClientRect(),r=button.getBoundingClientRect();
      if(r.bottom>box.bottom)nav.scrollTop+=r.bottom-box.bottom;
      else if(r.top<box.top)nav.scrollTop+=r.top-box.top;
    }
  }
  function track(){
    raf=0;
    const list=articles();
    if(!list.length)return;
    // Browsers clamp a jump near the end of a short list. Keep the explicit
    // selection until the reader actually moves, even if it cannot sit on top.
    if(scrollPin!=null&&Math.abs(window.scrollY-scrollPin)<2)return;
    scrollPin=null;
    if(window.scrollY<=1&&document.documentElement.scrollHeight<=innerHeight+1)return;
    const end=window.scrollY>0&&window.scrollY+innerHeight>=document.documentElement.scrollHeight-2;
    const threshold=Math.max(68,innerHeight*.18);
    let current=list[0];
    for(const row of list){
      if(row.getBoundingClientRect().top>threshold)break;
      current=row;
    }
    if(end)current=list.at(-1);
    activate(current.dataset.gpCurrent);
  }
  const queue=()=>{if(!raf)raf=requestAnimationFrame(track)};
  window.addEventListener('scroll',queue,{passive:true});
  window.addEventListener('resize',queue,{passive:true});
  function locate(id){
    const row=root.querySelector('[data-gp-current="'+CSS.escape(id)+'"]');
    if(!row)return;
    root.querySelector('.gpl-flash')?.classList.remove('gpl-flash');
    row.classList.add('gpl-flash');
    clearTimeout(flashTimer);flashTimer=setTimeout(()=>row.classList.remove('gpl-flash'),1250);
    const heading=row.querySelector('[data-plan-fold]');
    heading?.focus({preventScroll:true});
    const rect=row.getBoundingClientRect();
    if(rect.top<76||rect.bottom>innerHeight)row.scrollIntoView({block:'start',behavior:'instant'});
    scrollPin=window.scrollY;
    activate(id);
  }
  return {activate,locate,pin(){scrollPin=window.scrollY},destroy(){
    window.removeEventListener('scroll',queue);window.removeEventListener('resize',queue);
    clearTimeout(flashTimer);cancelAnimationFrame(raf);
  }};
}

// Selection and search stay in this tab. Each page's own order is shared by
// the column buttons, the compact picker, and every filtered subset.
export function bindGoalPage(app,desk,focus){
  const root=desk.querySelector('.gp-hub'),{v,s}=app;
  if(!root)return;
  const search=root.querySelector('#gp-query'),result=root.querySelector('.gp-body');
  const expanded=v.goalExpanded??=new Set(),plans=v.id==='plans',targets=v.id==='targets';
  const directory=plans?planDirectory(root,v):null;
  const sortKind=plans?'plan':targets?'target':null;
  const sortKey=plans?planSortKey:targetSortKey;
  const sortField=sortKind+'Sort',sortPicker='[data-'+sortKind+'-sort-select]';
  const sortButton=field=>'[data-'+sortKind+'-sort="'+CSS.escape(field)+'"]';
  function showSelected(){
    const list=result.querySelector('.gp-list');
    const selected=list?.querySelector('[aria-pressed=true]');
    if(!list?.clientHeight||!selected)return;
    const box=list.getBoundingClientRect(),row=selected.getBoundingClientRect();
    if(row.bottom>box.bottom)list.scrollTop+=row.bottom-box.bottom;
    else if(row.top<box.top)list.scrollTop+=row.top-box.top;
  }
  function restore(){
    for(const details of result.querySelectorAll('details[data-section]')){
      if(expanded.has(details.dataset.section))details.open=true;
    }
    const current=result.querySelector('[data-gp-current]');
    if(current?.closest('.gp-split')){
      v.goalSelected=current.dataset.gpCurrent;
      showSelected();
    }else if(plans){
      const selected=result.querySelector('[data-plan-jump][aria-current=true]');
      if(selected)directory.activate(selected.dataset.planJump);
    }
    const create=root.querySelector('.gp-new [data-id=plan]');
    if(create){
      const parent=s.map.get(v.goalParent);
      create.dataset.parent=plans&&parent?.kind==='goal'&&active(parent)?parent.id:'';
    }
  }
  const paint=(selector,reset=false)=>{
    const scrollArea=plans&&result.querySelector('.gpl-directory')?'.gpl-directory':'.gp-list';
    const offset=result.querySelector(scrollArea)?.scrollTop||0;
    const anchor=selector&&result.querySelector(selector),y=anchor?.getBoundingClientRect().top;
    result.innerHTML=body(s,v);
    const next=result.querySelector(scrollArea);
    if(next&&!reset)next.scrollTop=offset;
    restore();
    const control=selector&&result.querySelector(selector);
    if(control){
      if(!reset&&y!=null&&window.scrollY>0)window.scrollBy(0,control.getBoundingClientRect().top-y);
      control.focus({preventScroll:true});
    }
    directory?.pin();
  };
  function changeFold(fn){
    const nodes=result.querySelectorAll(plans||targets?'[data-gp-current]':'[data-goal-id],[data-plan-id]');
    const ids=Array.from(nodes,el=>el.dataset.gpCurrent||el.dataset.goalId||el.dataset.planId);
    const fold=goalFolds(s,v,goalModel(s),ids);
    fn(fold);
    if(!fold.persistent&&!v.goalQuery&&!v.goalFilter&&!v.goalParent)app.toast('当前浏览器无法保存偏好，本页仍会保留折叠选择。');
  }
  function changeSort(order,selector){
    try{
      writePref(s,sortKey,order);
      delete v[sortField];
    }catch{
      v[sortField]=order;
      app.toast('排序已应用，当前浏览器无法保存偏好。');
    }
    // Start at the first result even if the sticky header was used halfway
    // down the page. Expanded rows and their inner sections are ID-based.
    if(plans)v.planPosition=v.goalSelected='';
    paint(selector,true);
    if(root.getBoundingClientRect().top<0)root.scrollIntoView({block:'start',behavior:'instant'});
    directory?.pin();
  }
  function setMode(multiple,id){
    // A direct link temporarily selects a record even if the active search
    // excluded it. Only an explicit mode change updates the saved preference.
    const list=multiple&&v.savedList;
    if(list){
      v.goalQuery=search.value=list.goalQuery||'';
      v.goalFilter=list.goalFilter||'';
      v.goalParent=list.goalParent||'';
      v.goalFoldSession=list.goalFoldSession;
    }
    if(plans&&multiple)v.planPosition=list?.planPosition||v.goalSelected;
    if(!multiple&&result.querySelector('.gt-collection,.gpl-collection'))v.listReading=captureGoalReading(desk,v);
    v.listMode=undefined;
    v.savedList=null;
    if(multiple)v.singleOrigin=null;
    if(id)v.goalSelected=id;
    changeFold(f=>f.setMultiple(multiple));
    const anchor=multiple&&(list?.goalReading||v.listReading);
    paint(id?'.gp-heading h2':'[data-'+sortKind+'-mode="'+(multiple?'all':'single')+'"]',true);
    if(anchor&&result.querySelector(anchor.selector)){
      restoreGoalReading(desk,anchor);
      directory?.pin();
      return;
    }
    if(root.getBoundingClientRect().top<0)root.scrollIntoView({block:'start'});
  }
  function locate(id){
    if(!id||!directory)return;
    v.planPosition=v.goalSelected=id;
    changeFold(fold=>fold.reveal(id));
    paint();
    directory.locate(id);
  }
  if(plans&&v.goalReveal&&result.querySelector('.gpl-collection')){
    const id=v.goalReveal;delete v.goalReveal;
    locate(id);
  }else if(sortKind&&v.goalReveal){
    const id=v.goalReveal;delete v.goalReveal;
    if(result.querySelector('.gt-collection')){
      changeFold(f=>f.reveal(id));
      const selector='[data-target-fold="'+CSS.escape(id)+'"]';
      paint(selector,true);
      result.querySelector(selector)?.closest('article')?.scrollIntoView({block:'start'});
    }else{
      restore();
      result.querySelector('.gp-heading h2')?.focus({preventScroll:true});
    }
  }else restore();
  if(focus){
    search.focus({preventScroll:true});search.setSelectionRange(focus.start,focus.end);
  }
  function filter(){
    if(search.value===(v.goalQuery||''))return;
    if(sortKind)v.savedList=v.listReading=null;
    v.goalQuery=search.value;
    paint(null,true);
  }
  search.oninput=e=>{if(!e.isComposing)filter()};
  search.oncompositionend=filter;
  search.onsearch=filter;
  search.onkeydown=e=>{
    if(e.key==='Escape'&&search.value&&!e.isComposing){
      e.preventDefault();e.stopPropagation();search.value='';filter();
    }
  };
  result.addEventListener('toggle',event=>{
    const d=event.target;
    if(!d.dataset.section||!d.isConnected)return;
    if(d.open)expanded.add(d.dataset.section);else expanded.delete(d.dataset.section);
  },true);
  result.addEventListener('change',event=>{
    const el=event.target;
    if(el.matches('[data-gp-select]')){
      if(el.value==='all')return setMode(true);
      v.goalSelected=el.value;paint('[data-gp-select]');
    }else if(el.matches('.gp-parent-picker')){
      v.savedList=v.listReading=null;
      v.goalParent=el.value;paint('.gp-parent-picker',true);
    }else if(sortKind&&el.matches(sortPicker)){
      changeSort(el.value,sortPicker);
    }else if(el.matches('[data-plan-locate]'))locate(el.value);
  });
  result.addEventListener('click',event=>{
    const b=event.target.closest('button');
    if(!b||!result.contains(b))return;
    const {gpFilter,gpPick,gpFold,gpLevel,planFold,planLevel,planJump}=b.dataset;
    const {targetFold,targetLevel}=b.dataset;
    const mode=b.dataset[sortKind+'Mode'],pick=b.dataset[sortKind+'Pick'];
    if(sortKind&&b.dataset[sortField]){
      const field=b.dataset[sortField],next=plans?nextPlanSort:nextTargetSort;
      changeSort(next(field+'-'+b.dataset.direction,field),sortButton(field));
    }else if(sortKind&&(mode||pick)){
      setMode(mode==='all',pick);
    }else if(targets&&targetFold){
      changeFold(f=>f.toggle(targetFold));
      paint('[data-target-fold="'+CSS.escape(targetFold)+'"]');
    }else if(targets&&targetLevel){
      changeFold(f=>f.setLevel(targetLevel==='all'?'all':'plans'));
      paint('[data-target-level="'+targetLevel+'"]');
    }else if(b.hasAttribute('data-gp-reset')){
      if(sortKind)v.savedList=v.listReading=null;
      v.goalQuery=v.goalFilter=v.goalParent=search.value='';
      paint(null,true);search.focus({preventScroll:true});
    }else if(gpFilter!==undefined){
      if(sortKind)v.savedList=v.listReading=null;
      v.goalFilter=gpFilter;paint('[data-gp-filter="'+gpFilter+'"]',true);
    }else if(gpPick){
      const mobile=!!b.closest('.gp-picker');
      v.goalSelected=gpPick;
      paint(mobile?'[data-gp-select]':'[data-gp-pick="'+CSS.escape(gpPick)+'"]');
      if(root.getBoundingClientRect().top<0)root.scrollIntoView({block:'start'});
    }else if(gpFold||planFold){
      if(planFold)v.planPosition=v.goalSelected=planFold;
      changeFold(fold=>fold.toggle(gpFold||planFold));
      paint('['+(planFold?'data-plan-fold':'data-gp-fold')+'="'+CSS.escape(gpFold||planFold)+'"]');
    }else if(gpLevel||planLevel){
      changeFold(fold=>fold.setLevel(gpLevel||planLevel));
      paint('['+(planLevel?'data-plan-level':'data-gp-level')+'="'+(gpLevel||planLevel)+'"]');
    }else if(b.hasAttribute('data-plan-directory')){
      changeFold(fold=>fold.setDirectory(!fold.directory));
      paint('[data-plan-directory]');
    }else if(planJump||b.hasAttribute('data-plan-here')){
      locate(planJump||result.querySelector('[data-plan-locate]')?.value);
    }
  });
  if(!sortKind)return;
  function receive(event){
    if(event.key!==null&&event.key!=='desk:'+s.workspace+':'+sortKey)return;
    delete v[sortField];
    if(!result.querySelector(sortPicker)&&!(plans&&result.querySelector('.gp-split')))return;
    const focused=document.activeElement;
    const pick=focused?.matches(sortPicker)?sortPicker:null;
    const field=focused?.dataset[sortField];
    const reading=captureGoalReading(desk,v);
    paint(field?sortButton(field):pick);
    restoreGoalReading(desk,reading);
  }
  window.addEventListener('storage',receive);
  return ()=>{window.removeEventListener('storage',receive);directory?.destroy()};
}
