// The three task views share one query, one schedule and one set of actions.
import {h,I,btn,iconBtn,option,active,groupRows} from './ui.js';
import {art} from './desk-icons.js';
import {stageOf,stageLabel,stages,flagsOf,canArrange} from './task-state.js';
import {taskScope,quickFilters,visibleProject,workspaceMinute,endsAt} from './task-scope.js';
import {taskBlockers} from './task-dependency-order.js';
import {statusMark} from './work-status.js';
import {taskAppointment,taskBoard,taskTable,bindTaskSurfaces} from './task-surfaces.js';
import {savedTaskViews,listLimit} from './portfolio.js';

const layouts=[['list','清单','list'],['table','表格','grid'],['board','看板','board']];
const scopes=[
  ['all','全部','所有状态及日期'],['openOnly','未完成','不含已完成和已取消'],
  ['focusDay','今天','今天日计划或今天有时段的未完成任务'],
  ['unscheduled','未安排','今天日计划中还没有今天时段的未完成任务'],
  ['late','逾期','早于今天到期的未完成任务'],['done','已完成','所有已完成任务']
];
const dates=[['all','所有日期'],['focusDay','今日待办'],['unscheduled','今天未安排'],['today','今日日计划'],
  ['week','本周计划'],['due','今日到期'],['late','已逾期'],['noslot','本周无时段'],['nodue','无截止日']];
const orders=[['default','默认排序'],['date','按截止日期'],['slot','按下一时段'],['project','按项目'],
  ['status','按状态'],['priority','按优先级'],['added','最近创建'],['edited','最近修改']];
const groups=[['','不分组'],['project','按项目分组'],['status','按状态分组']];
const states=[['all','所有状态'],['openOnly','未完成'],...Object.entries(stages)];
const options=(entries,selected)=>entries.map(([key,label])=>option(key,label,selected)).join('');
const isList=v=>!v.tab||v.tab==='list';
const quickKey=v=>scopes.find(([k])=>quickFilters[k].filter===(v.filter||'all')&&quickFilters[k].window===(v.window||'all'))?.[0];
const filterCount=v=>[v.project,v.filter&&v.filter!=='all',v.window&&v.window!=='all',
  v.sort&&v.sort!=='default',isList(v)&&v.group].filter(Boolean).length;

function top(s,v,{count,tabs,chips}){
  const name=layouts.find(([key])=>key===v.tab)?.[1]||'清单';
  const project=v.project&&v.project!=='none'&&visibleProject(s,{parent:v.project});
  const views=savedTaskViews(s);
  return `<div class="tk-top">
    <header class="tk-heading"><h1>任务</h1><span class="tk-total" aria-live="polite" aria-atomic="true">${count}</span></header>
    <div class="tk-views" role="group" aria-label="任务视图">${layouts.map(([key,label,icon])=>
      btn('tab',art(icon,15)+'<span>'+label+'</span>','','tk-view',key,'aria-pressed="'+(label===name)+'"')).join('')}</div>
    <form id="query-tasks" role="search" aria-label="筛选任务">
      <button aria-label="开始搜索" type="submit">${I('search',16)}</button>
      <input type="search" placeholder="搜索任务" title="可用空格组合标题、项目、备注和负责人" value="${h(v.query)}" name="query" maxlength="150" aria-label="搜索任务" autocomplete="off">
    </form>
    <div class="tk-actions">
      ${btn('bulk',art('checklist',16)+'<span>批量安排</span>','','tk-minor','','aria-label="批量安排" title="批量安排"')}
      ${btn('saveview',art('bookmarked',16)+'<span>保存视图</span>','','tk-minor','','aria-label="保存视图" title="保存视图"')}
    </div>
    ${btn('create','新建任务','plus','primary tk-create','task','data-parent="'+h(project?.id)+'"')}
    <button type="button" data-task-filters aria-expanded="${!!v.expandedFilters}" aria-controls="tk-choices" title="项目、状态、日期与排序">
      ${art('settings',15)}<span>筛选与排序</span>${filterCount(v)?'<b>'+filterCount(v)+'</b>':''}
    </button>
    <div class="tk-quick" role="group" aria-label="快捷筛选">${tabs}</div>
    <div class="tk-choices" id="tk-choices">
      <label class="tk-project-filter"><span>项目</span><select id="project-filter" aria-label="按项目筛选">${
        option('','所有项目',v.project)+option('none','独立任务',v.project)+s.byKind.project.filter(p=>!p.details.private&&!p.details.trashedAt).map(p=>option(p.id,p.title,v.project)).join('')+
        (v.project&&v.project!=='none'&&!project?option(v.project,'原项目已不可用',v.project):'')}</select></label>
      <label class="tk-state-filter"><span>状态</span><select id="state-filter" aria-label="按状态筛选">${options(states,v.filter)}</select></label>
      <div class="tk-details"><label class="tk-date-filter"><span>日期</span><select id="task-date-filter" aria-label="日期范围">${options(dates,v.window)}</select></label>
      <label class="tk-order-filter"><span>排序</span><select id="task-sort" aria-label="任务排序">${options(orders,v.sort)}</select></label>
      ${isList(v)?`<label class="tk-group-filter"><span>分组</span><select id="task-group" aria-label="清单分组">${options(groups,v.group)}</select></label>`:''}</div>
    </div>
  </div>
  ${views.length?`<div class="tk-saved" role="group" aria-label="已保存的视图">${art('bookmarked',15)}${views.map((a,n)=>
    `<span class="tk-saved-pair">${btn('restoreview',h(a.name),'','',n,'aria-pressed="'+(v.view===a.name)+'" title="'+h(a.name)+'"')+iconBtn('forgetview','close','移除视图 '+a.name,n)}</span>`).join('')}</div>`:''}
  <div class="tk-conditions">${chips}</div>`;
}

function quickTabs(v,counts){
  const current=quickKey(v);
  return scopes.map(([key,label,hint])=>`<button type="button" data-task-scope="${key}" aria-pressed="${key===current}"
    title="${hint}" aria-label="${label}，${counts[key]} 项">${label}<small>${counts[key]}</small></button>`).join('');
}
function conditions(s,v){
  const choices=[];
  const add=(key,label)=>choices.push(`<button type="button" class="tk-chip" data-remove-filter="${key}"
    title="${h(label)}" aria-label="移除${h(label)}"><span>${h(label)}</span>${I('close',12)}</button>`);
  if(v.project)add('project',v.project==='none'?'独立任务':visibleProject(s,{parent:v.project})?.title||'原项目已不可用');
  const quick=quickKey(v);
  if(quick==='focusDay'||quick==='unscheduled'){
    const description=quick==='unscheduled'?'今日日计划中尚未安排今天时段的任务':'今天已选入日计划或已排时段的未完成任务';
    choices.push('<span class="tk-hint">'+description+'</span>');
  }
  if(!quick){
    if(v.filter&&v.filter!=='all')add('filter',states.find(([key])=>key===v.filter)?.[1]);
    if(v.window&&v.window!=='all')add('window',dates.find(([key])=>key===v.window)?.[1]);
  }
  if(v.sort&&v.sort!=='default')add('sort',orders.find(([key])=>key===v.sort)?.[1]);
  if(isList(v)&&v.group)add('group',groups.find(([key])=>key===v.group)?.[1]);
  if(v.query?.trim())choices.push(btn('clearquery','<span>'+h(v.query)+'</span>'+I('close',12),'','tk-chip','',
    'aria-label="清除搜索：'+h(v.query)+'" title="'+h(v.query)+'"'));
  if(!choices.length&&!v.view)return '';
  return choices.join('')+btn('clearview','重置','','tk-reset','','title="清除筛选、搜索、排序和分组" aria-label="全部任务"');
}

function rowContext(s,v,{items,nextSlots}){
  const blockers=taskBlockers(s,items);
  const projectIndex=new Map(s.items.filter(p=>p.kind==='project').sort((a,b)=>(a.created||'').localeCompare(b.created||'')||a.id.localeCompare(b.id)).map((p,i)=>[p.id,i]));
  function project(t){
    const p=visibleProject(s,t);
    if(!p)return `<span class="tk-project tk-independent">${t.parent?'原项目已不可用':'独立任务'}</span>`;
    return `<a class="tk-project" href="#item/${h(p.id)}" title="${h(p.title)}"><i class="tk-project-dot" data-hue="${projectIndex.get(p.id)%10}"></i><span class="tk-project-name">${h(p.title)}</span></a>`;
  }
  function marks(t){
    if(!active(t))return '';
    const {important,urgent}=flagsOf(t),wait=blockers.get(t.id);
    const flag=(label,icon,cls)=>`<span role="img" title="${label}" aria-label="${label}" class="${cls}">${art(icon,14)}</span>`;
    return !important&&!urgent&&!wait?'':`<span class="tk-marks">${important?flag('重要','flag','tk-important'):''}${urgent?flag('紧急','bolt','tk-urgent'):''}${wait?`<button type="button" data-do="task-relations" data-id="${h(t.id)}" aria-label="等待 ${wait.count} 项前置 · ${h(t.title)}" title="等待 ${wait.count} 项前置，查看依赖" class="tk-blocked">${art('lock',13)}${wait.count}</button>`:''}</span>`;
  }
  function stage(t){
    return `<button type="button" aria-haspopup="menu" data-do="stage-picker" data-id="${h(t.id)}"
      class="tk-stage state-inline" data-stage="${stageOf(t)}" title="更改状态 · ${h(t.title)}"><i></i><span>${stageLabel(t)}</span></button>`;
  }
  function due(t){
    return t.due?'<span class="tk-due">'+statusMark(s,t,'date')+'</span>':'<span class="tk-due tk-missing">—</span>';
  }
  return {limit:v.limit||150,project,stage,marks,due,blockers,nextSlots};
}

function listRow(s,t,ctx){
  const id=h(t.id),name=h(t.title),done=t.state==='done',cancel=t.state==='cancelled',running=s.busy?.target===t.id;
  const edit=canArrange(t),schedule=taskAppointment(s,t,ctx,'tk-appointment','tk-new-slot');
  const timer=running?'结束专注':'开始专注';
  const preview=[t.title,t.details.summary].filter(Boolean).join('\n');
  return `<div class="task-row tk-row${done?' completed':''}${running?' is-focusing':''}" data-item="${id}" data-stage="${stageOf(t)}">
    <button type="button" class="tk-check${done?' checked':''}" data-do="${cancel?'stage-picker':'toggle'}" data-id="${id}"
      aria-label="${done?'重开':cancel?'更改已取消的任务':'完成'} ${name}" title="${done?'重新打开':cancel?'选择任务状态':'完成任务'}">${done?I('check',13):cancel?I('close',13):''}</button>
    <div class="tk-name"><a class="task-title tk-item-link" href="#item/${id}" title="${h(preview)}">${name}</a>${ctx.marks(t)}</div>
    ${ctx.project(t)}${ctx.stage(t)}
    <span class="tk-timing">${schedule}</span>
    <span class="tk-estimate">${t.details.estimate?h(t.details.estimate)+' 分':'—'}</span>
    ${ctx.due(t)}
    <span class="tk-row-actions">${running||edit?iconBtn('timer',running?'stop':'play',timer+' · '+t.title,t.id,'tk-timer'):''}
      ${iconBtn('peek','peek','预览 · '+t.title,t.id,'peek-btn')+iconBtn('taskmenu','more','任务操作',t.id,'tk-more')}</span></div>`;
}

function listView(s,v,items,ctx){
  const col=(key,label)=>`<button type="button" data-task-sort="${key}" aria-pressed="${v.sort===key}" title="${v.sort===key?'恢复默认排序':'按'+label+'排序'}">${label}${I('down',13)}</button>`;
  const head=`<div class="tk-columns"><span></span><span>任务</span>${col('project','项目')}${col('status','状态')}${col('slot','下一时段')}<span>预估</span>${col('date','截止')}<span></span></div>`;
  const render=rows=>rows.slice(0,ctx.limit).map(t=>listRow(s,t,ctx)).join('')+listLimit(v,rows.length);
  if(!['project','status'].includes(v.group))return head+render(items);
  const byStatus=v.group==='status';
  const buckets=groupRows(items,t=>byStatus?stageOf(t):t.parent||'none');
  return head+[...buckets].map(([key,rows])=>{
    const label=byStatus?stages[key]:visibleProject(s,rows[0])?.title||(key==='none'?'独立任务':'原项目已不可用');
    return `<details class="tk-group" data-section="tk-${v.group}-${h(key)}" open><summary>${I('down',14)}${h(label)} <small>${rows.length}</small></summary>${render(rows)}</details>`;
  }).join('');
}

function content(s,v){
  const result=taskScope(s,v),{items}=result,ctx=rowContext(s,v,result);
  let body;
  if(!items.length){
    const narrowed=filterCount(v)||v.query;
    const text=narrowed?'没有符合条件的任务':'当前范围没有任务';
    const action=narrowed?btn('clearview','清除条件','','text'):btn('create','新建第一项任务','plus','text','task');
    body=`<div class="tk-empty${v.tab==='board'?' board':''}">${I('list',22)}<strong>${text}</strong>${action}</div>`;
  }else if(v.tab==='table')body=taskTable(s,items,ctx)+listLimit(v,items.length);
  else if(v.tab==='board')body=taskBoard(s,items,ctx);
  else body=listView(s,v,items,ctx);
  let nextEnd=1440;
  for(const slot of result.nextSlots.values())if(slot.day===s.today)nextEnd=Math.min(nextEnd,endsAt(slot));
  return {body,count:items.length+' 项',tabs:quickTabs(v,result.counts),chips:conditions(s,v),nextEnd};
}
export function taskPage(s,v){
  const result=content(s,v);
  return `<div class="tk-hub" data-expanded="${!!v.expandedFilters}">
    <div class="work-filters">${top(s,v,result)}</div>
    <div class="tk-results" data-next-end="${result.nextEnd}">${result.body}</div></div>`;
}

// Keep the primary actions above the record panels on narrow screens too.
export function taskHeader(s,t,subtitle){
  const {id,archived}=t,running=s.busy?.target===id;
  const timing=active(t)?btn('timer',running?'结束计时':'开始计时',running?'stop':'play','outline',id)+
    btn('schedule','安排时段','calendar','outline',id):'';
  const work=archived?'':btn('state','更改状态','circle','outline',id)+timing;
  const edit=btn('edit','编辑任务','edit','outline',id);
  const finish=archived?'':btn('taskmenu','计划与操作','list','outline',id)+
    btn('toggle',t.state==='done'?'重开任务':'完成任务',t.state==='done'?'back':'check','primary',id);
  return `<header class="page-head tk-detail-head">
    <div><h1>${h(t.title)}</h1><p>${subtitle}　<span class="tk-estimate">${t.details.estimate?'预估 '+h(t.details.estimate)+' 分钟':'未估时'}</span></p></div>
    <div class="tk-detail-controls" role="group" aria-label="任务操作">${work}${edit}${finish}</div>
  </header>`;
}

// Advance appointments without refetching records or disturbing an active
// edit. The regular desk clock also checks this when returning to the tab.
export function advanceTaskTimes(app,desk){
  const results=desk.querySelector('.tk-results');
  if(!results||!results.getClientRects().length||results.matches(':focus-within')||
     desk.querySelector('#query-tasks:focus-within')||document.querySelector('dialog[open],#desk-stage-popover'))return;
  if(Number(results.dataset.nextEnd)<=workspaceMinute(app.s))app.render();
}

// The parent redraws on edits and on updates from another tab. Keep the
// focused control by record identity, never by row number after a re-sort.
export function captureTaskFocus(desk){
  const field=document.activeElement;
  if(!desk.contains(field)||!field.closest('.tk-hub'))return;
  const row=field.closest('[data-task],[data-item],[data-drag]');
  const key=row&&['task','item','drag'].find(k=>row.dataset[k]);
  const rowSelector=key?'[data-'+key+'="'+CSS.escape(row.dataset[key])+'"] ':'';
  const fieldKey=['data-cell','data-task-scope','data-task-sort','data-task-filters','data-do'].find(k=>field.hasAttribute(k));
  if(field.type==='search')return {selector:'#query-tasks input',value:field.value,start:field.selectionStart,end:field.selectionEnd};
  if(field.id)return {selector:'#'+CSS.escape(field.id)};
  if(fieldKey){
    const id=field.dataset.id;
    const selector='['+fieldKey+'="'+CSS.escape(field.getAttribute(fieldKey))+'"]'+(id?'[data-id="'+CSS.escape(id)+'"]':'');
    return {selector:rowSelector+selector};
  }
}

function restoreFocus(root,focus){
  const control=focus&&root.querySelector(focus.selector);
  if(!control||!control.getClientRects().length||document.querySelector('dialog[open]'))return;
  control.focus({preventScroll:true});
  if(focus.value!==undefined&&focus.value===control.value)control.setSelectionRange(focus.start,focus.end);
}

// Each view can own a scroll region. Filter changes start at the top, while
// edits, layout changes and sidebar round trips keep the same position.
const positions=new WeakMap();
function bindResults(app,root){
  const {s,v}=app;
  const key=JSON.stringify([s.workspace,v.date,v.project,v.filter,v.window,v.sort,v.group,v.query]);
  let memory=positions.get(app);
  if(memory?.key!==key){
    memory={key,offsets:new Map()};
    positions.set(app,memory);
  }
  for(const el of root.querySelectorAll('.grid-scroll,.board,.board [data-lane]')){
    const name=el.dataset.lane||(el.matches('.board')?'board':'table');
    const saved=memory.offsets.get(name);
    if(saved)el.scrollTo(saved);
    el.addEventListener('scroll',()=>{
      if(el.isConnected)memory.offsets.set(name,{left:el.scrollLeft,top:el.scrollTop});
    },{passive:true});
  }
  bindTaskSurfaces(root.parentElement);
}

export function bindTaskTools(app,desk,focus){
  const root=desk.querySelector('.tk-hub'),{v}=app;
  if(!root)return;
  bindResults(app,root);
  restoreFocus(root,focus);
  // A tall set of open filters should scroll away on a short screen.
  const toolbar=root.querySelector('.work-filters');
  const form=root.querySelector('#query-tasks'),input=form.elements.query;
  function sizeToolbar(){
    if(!root.isConnected){pin.disconnect();return}
    input.placeholder=input.clientWidth>=150?'搜索任务、项目或备注':'搜索任务';
    root.toggleAttribute('data-pinned',isList(v)&&toolbar.offsetHeight<window.innerHeight*.38);
    root.style.setProperty('--toolbar-height',(toolbar.offsetHeight+9)+'px');
  }
  const pin=new ResizeObserver(sizeToolbar);
  sizeToolbar();
  pin.observe(toolbar);
  const update=patch=>{
    Object.assign(v,patch,{view:'',limit:150});
    window.scrollTo(0,0);
    app.render();
  };
  for(const [id,key] of [['project-filter','project'],['state-filter','filter'],
    ['task-date-filter','window'],['task-sort','sort'],['task-group','group']]){
    const field=root.querySelector('#'+id);
    if(field)field.onchange=()=>update({[key]:field.value});
  }
  root.addEventListener('click',event=>{
    const b=event.target.closest('button');
    if(!b)return;
    if(b.hasAttribute('data-task-filters')){
      v.expandedFilters=!v.expandedFilters;
      b.setAttribute('aria-expanded',String(v.expandedFilters));
      root.dataset.expanded=String(v.expandedFilters);
    }
    if(b.dataset.taskScope)update(quickFilters[b.dataset.taskScope]);
    if(b.dataset.taskSort)update({sort:v.sort===b.dataset.taskSort?'default':b.dataset.taskSort});
    if(b.dataset.removeFilter)update({[b.dataset.removeFilter]:''});
  });
  // Keep the actual search input mounted for IME, undo and caret position.
  function search(){
    if((v.query||'')===input.value)return;
    v.query=input.value;v.limit=150;
    const result=content(app.s,v);
    root.querySelector('.tk-total').textContent=result.count;
    root.querySelector('.tk-quick').innerHTML=result.tabs;
    root.querySelector('.tk-conditions').innerHTML=result.chips;
    const area=root.querySelector('.tk-results');
    area.innerHTML=result.body;
    area.dataset.nextEnd=result.nextEnd;
    window.scrollTo(0,0);
    bindResults(app,root);
  }
  input.oninput=event=>{if(!event.isComposing)search()};
  input.oncompositionend=search;
  input.onsearch=search;
  input.onkeydown=e=>{
    if(e.key!=='Escape'||e.isComposing||!input.value)return;
    e.preventDefault();e.stopPropagation();input.value='';search();
  };
  form.onsubmit=e=>{e.preventDefault();search();input.focus({preventScroll:true})};
}
