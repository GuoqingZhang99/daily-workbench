import {I,h,btn,iconBtn,empty,fmt} from './ui.js';
import {stageLabel,canArrange} from './task-state.js';
import {taskAppointments} from './project-schedule.js';
import {taskResultButton} from './task-result.js';
import {projectDependencies,relationChoices,relationChanges,createTaskSteps} from './project-dependencies.js';
import {projectGraph,bindProjectGraph} from './project-graph.js';
import {projectDates,bindProjectDates} from './project-dates.js';
import {pref,writePref} from './workspace.js';

const titles=tasks=>tasks.map(t=>t.title).join('、');
const branchIcon='<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"><circle cx="5" cy="12" r="2.6"/><circle cx="19" cy="5" r="2.6"/><circle cx="19" cy="19" r="2.6"/><path d="M8 12h1q3 0 3-3V8q0-3 3-3h1M8 12h1q3 0 3 3v1q0 3 3 3h1"/></svg>';
const shortDate=d=>d?d.slice(5).replace('-','/'):'—';

function requirement({blockedBy}){
  return blockedBy.length?'等待「'+titles(blockedBy)+'」完成后，才能开始、专注或完成。':'';
}

function timing(s,t,entry){
  if(!entry){
    if(!canArrange(t))return '<span class="pf-time pf-unset">—</span>';
    return '<button class="pf-time pf-unset" type="button" data-do="schedule" data-id="'+h(t.id)+'" aria-label="安排时段 · '+h(t.title)+'" title="安排时段">未排</button>';
  }
  const {slot,extra,past}=entry;
  const day=slot.day===s.today?'今天':shortDate(slot.day);
  const caption=slot.day+' '+slot.time+' · '+slot.minutes+' 分钟'+(extra?'，另有 '+extra+' 段':'');
  return '<a class="pf-time'+(past?' pf-past':'')+'" data-pf-slot="'+h(slot.id)+'" href="#calendar/day/'+h(slot.day)+
    '" title="'+h(caption)+'" aria-label="查看日历 · '+h(t.title)+' · '+h(caption)+'">'+h(day)+' '+h(slot.time)+
    (extra?'<small aria-hidden="true">+'+extra+'</small>':'')+'</a>';
}

export function taskControls(s,row){
  const {task:t,before,after,blockedBy,done}=row;
  const open=!t.archived,waiting=!done&&blockedBy.length>0;
  const hint=requirement(row),id=h(t.id),label=h(t.title);
  const role=waiting?'等待 '+blockedBy.length:after.length?'后续 '+after.length:
    before.length?(done?'前置 '+before.length:'前置已齐'):'设关系';
  const status=open?'<button type="button" class="pf-stage" data-do="stage-picker" data-id="'+id+'" aria-haspopup="menu">'+h(stageLabel(t))+'</button>':'<span class="pf-stage">已归档</span>';
  const key=waiting?' data-pf-rel="'+id+'"':' data-do="toggle" data-id="'+id+'"';
  const round='<button type="button" class="round pr'+t.priority+(done?' checked':'')+'"'+key+(open?'':' disabled')+
    ' aria-label="'+(waiting?'查看前置 ':done?'重开任务 ':'完成任务 ')+label+'" title="'+h(hint||(done?'重开任务':'完成任务'))+'">'+
    (done?I('check',13):waiting?I('lock',12):'')+'</button>';
  const detail=[hint,before.length?'前置 · '+titles(before):'',after.length?'后续 · '+titles(after):'','点击查看或调整任务关系'].filter(Boolean).join('\n');
  const relation='<button class="pf-relation" data-pf-rel="'+id+'" type="button" title="'+h(detail)+'" aria-label="任务关系 · '+label+'" aria-description="'+h(detail)+'" aria-haspopup="dialog">'+
    branchIcon+'<span>'+role+'</span></button>';
  const name='<a class="task-title" href="#item/'+id+'" title="'+label+'">'+label+'</a>';
  const result=taskResultButton(s,t);
  return {round,name,relation,status,result,waiting,open};
}

function taskLine(s,row,appointment){
  const {task:t,done}=row,id=h(t.id);
  const {round,name,relation,status,result,waiting,open}=taskControls(s,row);
  return '<div class="task-row pf-task'+(done?' completed':'')+(waiting?' pf-wait':'')+'" data-item="'+id+'" data-state="'+h(t.state)+'">'+
    round+(result?'<span class="pf-name">'+name+result+'</span>':name)+relation+status+timing(s,t,appointment)+
    '<span class="due'+(t.due&&t.due<s.today&&!done?' late':'')+'" title="'+h(t.due?fmt(t.due)+' 到期':'没有截止日期')+'">'+shortDate(t.due)+'</span>'+
    iconBtn('peek','peek','预览 · '+t.title,t.id,'peek-btn')+
    (open?iconBtn('taskmenu','more','任务操作 · '+t.title,t.id,'pf-more'):'')+'</div>';
}

function levelTitle(levels,rows,index){
  const joined=rows.some(r=>r.before.length>1);
  const fork=rows.filter(r=>!r.done).length>1;
  if(!index){
    if(rows.some(r=>r.blocked))return rows.some(r=>r.ready)?'起始任务':'等待前置';
    if(rows.every(r=>r.done))return levels.length===1?'':'已完成';
    return (levels.length===1?'':'先做')+(fork?(levels.length===1?'可并行':' · 可并行'):'');
  }
  if(joined)return '汇合'+(fork?' · 可并行':'');
  return fork?(rows.some(r=>r.blocked)?'前置完成后可并行':'可并行'):'后续';
}

const modes=new Map([['list','列表'],['flow','任务流程'],['timeline','时间线']]);
const orders=new Map([['ready','可执行优先'],['due','截止日期'],['priority','优先级'],['slot','排期'],['title','任务名称']]);
const preferences=new WeakMap();
function taskView(s,p,view){
  const old=preferences.get(view);
  if(old?.id===p.id&&old.workspace===s.workspace)return old;
  const key='project-tasks:'+p.id,stored=pref(s,key,null);
  const state={id:p.id,workspace:s.workspace,key,mode:modes.has(stored?.mode)?stored.mode:'flow',
    sort:orders.has(stored?.sort)?stored.sort:'ready',graph:stored?.graph===true,scroll:{}};
  if(view)preferences.set(view,state);
  return state;
}

function orderedTasks(rows,appointments,sort){
  const rank=r=>r.done?4:r.blocked?3:r.task.state==='waiting'?2:r.task.state==='doing'?0:1;
  const due=r=>r.task.due||'9999-12-31z';
  const when=r=>{
    const slot=appointments.get(r.task.id)?.slot;
    return slot?slot.day+slot.time:'9999-12-31z';
  };
  const compare={
    ready:(a,b)=>rank(a)-rank(b)||due(a).localeCompare(due(b))||b.task.priority-a.task.priority,
    priority:(a,b)=>b.task.priority-a.task.priority,
    due:(a,b)=>due(a).localeCompare(due(b)),
    slot:(a,b)=>when(a).localeCompare(when(b)),
    title:(a,b)=>a.task.title.localeCompare(b.task.title,'zh-CN',{numeric:true})
  };
  return [...rows].sort(compare[sort]);
}

function viewBar({mode,graph,sort},hasTasks){
  const buttons=[...modes].map(([key,label])=>
    '<button type="button" data-pf-view="'+key+'" aria-pressed="'+(key===mode)+'">'+label+'</button>').join('');
  let tool='';
  if(hasTasks&&mode==='flow')tool='<button type="button" class="pf-graph-toggle" data-pf-graph-toggle aria-expanded="'+graph+'">'+
    branchIcon+'依赖图'+I('down',12)+'</button>';
  if(hasTasks&&mode==='list')tool='<select data-pf-sort aria-label="关联任务排序">'+
    [...orders].map(([key,label])=>'<option value="'+key+'"'+(key===sort?' selected':'')+'>'+label+'</option>').join('')+'</select>';
  return '<div class="pf-views"><div class="pf-modes" role="group" aria-label="关联任务视图">'+buttons+'</div>'+tool+'</div>';
}

export function projectTasks(s,p,graph=projectDependencies(s,p),model,view){
  const state=taskView(s,p,view),{mode}=state;
  const {rows,levels,blocked}=graph,appointments=model?.taskTimes??taskAppointments(s,p);
  const multi=mode==='flow'&&levels.length>1;
  const line=r=>taskLine(s,r,appointments.get(r.task.id));
  const list=()=>mode==='list'?orderedTasks(rows,appointments,state.sort).map(line).join(''):levels.map((group,i)=>{
    const caption=levelTitle(levels,group,i);
    const title=caption?'<div class="pf-band"><b>'+String(i+1).padStart(2,'0')+'</b><span>'+caption+'</span><small>'+group.length+' 项</small></div>':'';
    return '<div class="pf-level">'+title+group.map(line).join('')+'</div>';
  }).join('');
  const extra=blocked.length?'<span class="pf-waiting">'+blocked.length+' 项等待前置</span>':'';
  const add=!p.archived&&!['done','cancelled'].includes(p.state)?btn('create','新建任务','plus','text','task','data-parent="'+h(p.id)+'"'):'';
  const columns='<div class="pf-cols" aria-hidden="true"><span>任务</span><span>先后关系</span><span>状态</span><span>排期</span><span>截止</span></div>';
  const graphView=mode==='flow'&&state.graph?projectGraph(s,p,graph):'';
  const content=mode==='timeline'?projectDates(s,p,graph,model,taskControls):
    rows.length?'<div class="pf-list'+(multi?' pf-linked':'')+'" tabindex="0" role="region" aria-label="'+
      (mode==='flow'?'按前置关系排列的任务':'关联任务列表')+'">'+columns+list()+'</div>':empty('暂无关联任务');
  return '<section class="panel project-flow" data-pf-project="'+h(p.id)+'" data-pf-mode="'+mode+'"><div class="phead"><h2>关联任务 <span class="number">'+rows.length+'</span></h2>'+extra+add+'</div>'+
    viewBar(state,rows.length>0)+graphView+content+'</section>';
}

// Replace only this pane. Switching layout must not discard a note, a
// conversation or the current scroll position in another project section.
export function bindProjectTasks(app,desk,model){
  const root=desk.querySelector('[data-pf-project]');
  if(!root)return;
  const {s,v}=app,p=s.map.get(root.dataset.pfProject);
  const list=root.querySelector('.pf-list'),state=taskView(s,p,v),mode=state.mode;
  if(list){
    list.scrollTop=state.scroll[mode]||0;
    list.onscroll=()=>{state.scroll[mode]=list.scrollTop};
  }
  function switchView(patch,selector){
    if(v!==app.v||s!==app.s||!root.isConnected)return;
    Object.assign(state,patch);
    try{writePref(s,state.key,{mode:state.mode,graph:state.graph,sort:state.sort})}
    catch{app.toast('本次切换已生效，浏览器无法记住偏好。')}
    root.outerHTML=projectTasks(s,p,model?.graph,model,v);
    bindProjectTasks(app,desk,model);
    desk.querySelector('.project-flow '+selector)?.focus({preventScroll:true});
  }
  if(mode==='timeline')bindProjectDates(app,root);
  else if(mode==='flow'&&state.graph&&root.querySelector('.pf-graph'))bindProjectGraph(app,root);
  const sort=root.querySelector('[data-pf-sort]');
  if(sort)sort.onchange=()=>{
    if(!orders.has(sort.value))return;
    state.scroll.list=0;
    switchView({sort:sort.value},'[data-pf-sort]');
  };
  root.onclick=event=>{
    const target=event.target.closest('[data-pf-view]')?.dataset.pfView;
    if(modes.has(target))return target===mode?undefined:switchView({mode:target},'[data-pf-view="'+target+'"]');
    if(event.target.closest('[data-pf-graph-toggle]'))return switchView({graph:!state.graph},'[data-pf-graph-toggle]');
    const button=event.target.closest('[data-pf-rel]');if(!button)return;
    openProjectRelations(app,app.s.map.get(button.dataset.pfRel));
  };
}

// Use the same control from the task page and the project pane. The item may
// have moved since the page was painted; always resolve it on the current state.
export function openProjectRelations(app,task){
  const s=app.s,t=s.map.get(task?.id),project=s.map.get(t?.parent);
  if(t?.kind!=='task'||project?.kind!=='project'||project.details?.trashedAt)return false;
  if(!projectDependencies(s,project).byId.has(t.id))return false;
  openRelations(app,s,t);
  return true;
}

const kinds={before:'前置',after:'后续',parallel:'并行'};
const selected=choices=>choices.filter(x=>x.selected);
const canChoose=(choices,side)=>side==='before'?choices.canEditBefore:choices.canEditAfter;
function relationGroup(view,side){
  const label=kinds[side],parallel=side==='parallel',enabled=!parallel&&canChoose(view,side);
  const add=parallel?view.canAddParallel:side==='before'?view.canAddBefore:view.canAddAfter;
  const heading=parallel?'可并行':label+'任务';
  return '<section data-pf-panel="'+side+'" class="pf-group pf-'+side+'-picker">'+
    '<div class="pf-choice-title"><strong>'+heading+'</strong><span data-pf-count></span>'+
      (enabled?'<button type="button" data-pf-choose="'+side+'" aria-label="选择已有'+label+'任务" aria-expanded="false">'+I('link',13)+'选择已有</button>':'')+
      (add?'<button type="button" data-pf-mode="'+side+'" aria-label="新增'+label+'任务" aria-pressed="false">'+I('plus',13)+'新建</button>':'')+'</div>'+
    '<div data-pf-selected></div><div data-pf-picker hidden></div></section>';
}

function linkPill(t,reason,side,waiting){
  const title=h(t.title),id=h(t.id);
  const readOnly=reason?'<small>'+I('lock',11)+h(reason)+'</small>':'';
  const remove=side&&!reason?'<button type="button" data-pf-remove="'+id+'" data-pf-side="'+side+'" aria-label="解除'+kinds[side]+' · '+title+'" title="解除'+kinds[side]+'关系">'+I('close',13)+'</button>':'';
  return '<span class="pf-tag'+(waiting?' pf-hold':'')+'"><a href="#item/'+id+'" title="'+title+'">'+
    (t.state==='done'?I('check',12):'')+title+'</a>'+readOnly+remove+'</span>';
}

function createSummary(view,task,mode){
  if(mode==='before')return '「'+h(task.title)+'」将等待这项新任务完成。';
  if(mode==='after')return task.state==='done'?'当前任务已完成，新任务可直接开始。':'新任务将等待「'+h(task.title)+'」完成。';
  if(view.parallelBlockedReason)return h(view.parallelBlockedReason);
  const prior=view.parallelBefore.length?titles(view.parallelBefore):'无需等待';
  const next=view.parallelAfter.length?titles(view.parallelAfter):'无';
  return '<div>共同前置　'+h(prior)+'</div><div>共同后续　'+h(next)+'</div>'+
    (view.parallelAfter.length?'共同后续将同时等待这两项完成。':'');
}

function openRelations(app,s,task){
  const base=s.version;
  let view=relationChoices(s,task),picker='',creating='';
  const draft={before:new Set(selected(view.before).map(x=>x.task.id)),after:new Set(selected(view.after).map(x=>x.task.id))};
  const initial={before:new Set(draft.before),after:new Set(draft.after)};
  const edited=()=>['before','after'].some(side=>draft[side].size!==initial[side].size||
    [...draft[side]].some(id=>!initial[side].has(id)));
  const directions=['before','after','parallel'];
  const content='<div class="pf-editor">'+
    '<div class="pf-modal-title">'+branchIcon+'<strong>'+h(task.title)+'</strong><small>'+stageLabel(task)+'</small></div>'+
    directions.map(side=>relationGroup(view,side)).join('')+
    '<section class="pf-new" hidden><label for="pf-add-title"></label>'+
      '<button type="button" data-pf-cancel>取消新增</button>'+
      '<input id="pf-add-title" type="text" name="title" aria-label="新任务名称" placeholder="新任务名称" maxlength="240" required disabled>'+
      '<div class="pf-matches" hidden></div><p data-pf-summary></p></section></div>';
  const save=async values=>{
    const actions=creating?createTaskSteps(s,task,values.title,creating,draft):relationChanges(s,task,draft);
    if(!actions.length)return;
    const {result}=await app.execute(actions,base);
    const id=creating&&result?.[0]?.id;
    if(id&&app.v.name==='item'&&app.v.id===task.parent){
      document.querySelector('.project-flow .pf-task[data-item="'+CSS.escape(id)+'"]')?.scrollIntoView({block:'nearest'});
    }
  };
  app.editor.show('任务先后关系',content,view.canEditBefore||view.canEditAfter?save:null,'保存关系');
  const dialog=document.querySelector('#modal'),root=dialog.querySelector('.pf-editor');
  const submit=dialog.querySelector('[type=submit]'),add=root.querySelector('.pf-new'),field=add.querySelector('input');
  const group=side=>root.querySelector('[data-pf-panel="'+side+'"]');

  function matchingTasks(){
    if(!submit)return;
    const matches=add.querySelector('.pf-matches'),text=field.value.trim().toLowerCase();
    const options=text&&creating&&creating!=='parallel'?view[creating].filter(x=>
      x.task.parent===task.parent&&x.task.title.toLowerCase().includes(text)):[];
    const exact=options.filter(x=>x.task.title.toLowerCase()===text);
    const choices=exact.length?exact:options.slice(0,3);
    matches.hidden=!choices.length;
    matches.innerHTML=choices.map(x=>{
      const caption=x.selected?'已关联':x.reason||'关联已有';
      return '<button type="button" data-pf-use="'+h(x.task.id)+'" '+(x.disabled||x.selected?'disabled':'')+
        ' title="'+h(x.task.title)+'"><span>'+h(x.task.title)+'</span><small>'+h(caption)+'</small></button>';
    }).join('');
    matches.toggleAttribute('data-exact',!!exact.length);
    submit.textContent=!creating?'保存关系':exact.length?'仍然新建':'新建并保存';
    submit.disabled=creating==='parallel'&&!!view.parallelBlockedReason;
  }
  field.oninput=matchingTasks;
  field.onkeydown=e=>{
    if(e.key!=='Enter'||e.isComposing||!add.querySelector('.pf-matches[data-exact]'))return;
    // A matching name must not turn the form's implicit submit into a
    // duplicate create. Let the user choose from the actual task IDs.
    e.preventDefault();
    (add.querySelector('[data-pf-use]:enabled')||submit).focus();
  };

  function summary(){
    for(const side of directions){
      const panel=group(side),parallel=side==='parallel';
      const rows=parallel?view.canParallelWith.map(task=>({task})):selected(view[side]);
      panel.hidden=parallel&&!rows.length&&!view.canAddParallel;
      const canEdit=!parallel&&canChoose(view,side);
      const pending=x=>side==='before'&&task.state!=='done'&&!['done','cancelled'].includes(x.task.state);
      const waiting=rows.filter(pending).length;
      panel.querySelector('[data-pf-count]').textContent=(waiting?'等待 '+waiting+' 项':rows.length||'')+
        (!canEdit&&!parallel?' 只读':'');
      const choose=panel.querySelector('[data-pf-choose]');
      choose?.setAttribute('aria-expanded',String(picker===side));
      const create=panel.querySelector('[data-pf-mode]');
      if(create){
        create.setAttribute('aria-pressed',String(creating===side));
        create.disabled=!!creating&&creating!==side;
      }
      const pos=panel.querySelector('[data-pf-selected]');
      pos.hidden=picker===side||!rows.length;
      pos.classList.toggle('pf-block',!!waiting);
      if(!pos.hidden)pos.innerHTML=rows.map(x=>linkPill(x.task,x.reason,parallel?'':side,pending(x))).join('');
    }
    add.hidden=!creating;
    field.disabled=!creating;
    if(creating){
      add.querySelector('label').textContent='新增'+kinds[creating]+'任务';
      const hint=add.querySelector('[data-pf-summary]');
      hint.dataset.pfSummary=creating;
      hint.innerHTML=createSummary(view,task,creating);
    }
    matchingTasks();
    dialog.querySelector('.form-error').hidden=true;
  }

  function showChoices(side){
    if(picker){
      const old=group(picker).querySelector('[data-pf-picker]');
      old.hidden=true;old.replaceChildren();
    }
    picker=side;
    summary();
    if(!picker)return;
    const target=group(picker).querySelector('[data-pf-picker]');
    const opposite=draft[side==='before'?'after':'before'];
    // An existing successor is already visible in its own group. Do not
    // present it again as a disabled candidate for the opposite relation.
    const options=view[side].filter(x=>!opposite.has(x.task.id));
    const available=options.filter(x=>!x.disabled);
    const linked=selected(options).filter(x=>x.disabled);
    target.hidden=false;
    target.innerHTML=linked.map(x=>linkPill(x.task,x.reason)).join('')+
      '<input class="pf-search" type="search" placeholder="搜索本项目任务" aria-label="搜索可选'+kinds[side]+'任务">'+
      '<div class="pf-choices">'+available.map(x=>'<label class="pf-option">'+
        '<input type="checkbox" name="'+side+'" value="'+h(x.task.id)+'" '+(x.selected?'checked':'')+'>'+
        '<span>'+h(x.task.title)+'</span><small>'+stageLabel(x.task)+'</small></label>').join('')+
        '<p data-pf-empty hidden></p></div>';
    const search=target.querySelector('.pf-search'),noMatch=target.querySelector('[data-pf-empty]');
    const items=[...target.querySelectorAll('.pf-option')];
    function filter(){
      let count=0;
      const text=search.value.trim().toLowerCase(),matches=x=>x.task.title.toLowerCase().includes(text);
      items.forEach((item,i)=>{item.hidden=!matches(available[i]);if(!item.hidden)count++});
      noMatch.hidden=!!count;
      if(!count){
        const blocked=text&&view[side].find(x=>!x.selected&&x.disabled&&matches(x));
        noMatch.textContent=blocked?blocked.task.title+' · '+blocked.reason:
          text?'没有匹配的任务':'当前没有可选的'+kinds[side]+'任务';
      }
    }
    search.oninput=filter;
    search.onkeydown=e=>{if(e.key==='Enter')e.preventDefault()};
    filter();
    search.focus();
  }

  function change(side,id,checked){
    if(checked)draft[side].add(id);else draft[side].delete(id);
    view=relationChoices(s,task,draft);
    summary();
  }
  root.onchange=e=>{
    const box=e.target.closest('.pf-option input');
    if(box)change(box.name,box.value,box.checked);
  };
  root.onclick=e=>{
    if(e.target.closest('a')&&(edited()||field.value.trim())){
      e.preventDefault();e.stopPropagation();
      const warning=dialog.querySelector('.form-error');
      warning.textContent='请先保存关系，再打开其他任务。';warning.hidden=false;
      return;
    }
    const button=e.target.closest('button');
    if(!button)return;
    const {pfChoose,pfMode,pfRemove,pfSide,pfUse}=button.dataset;
    if(pfChoose)return showChoices(picker===pfChoose?'':pfChoose);
    if(pfUse){
      const side=creating;
      field.value='';creating='';
      change(side,pfUse,true);
      showChoices('');
      group(side).querySelector('[data-pf-choose]')?.focus();
    }else if(pfRemove){
      change(pfSide,pfRemove,false);
      if(picker)showChoices(picker);
      group(pfSide).querySelector('[data-pf-choose]')?.focus();
    }else if(button.hasAttribute('data-pf-cancel')){
      const previous=creating;
      field.value='';creating='';summary();
      group(previous).querySelector('[data-pf-mode]')?.focus();
    }else if(pfMode){
      if(picker===pfMode&&!creating)field.value=group(picker).querySelector('.pf-search').value.trim();
      creating=pfMode;showChoices('');field.focus();
    }
  };
  summary();
}
