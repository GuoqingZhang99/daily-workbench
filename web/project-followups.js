import {I,active,btn,h,iconBtn,names,option,panel} from './ui.js';
import {stageLabel} from './task-state.js';
import {taskAppointments} from './project-schedule.js';
import {projectProgress} from './project-progress.js';

const visible=i=>i&&!i.archived&&!i.details.private&&!i.details.trashedAt&&i.state!=='cancelled';
const shortDate=day=>day.slice(5).replace('-','/');
const dueFirst=(a,b)=>(a.due||a.details.checkOn||'~').localeCompare(b.due||b.details.checkOn||'~');

// An existing feedback action is itself the follow-up. Do not show a second
// copy of its feedback until verification, or set a flag during a read.
export function followupModel(s,p,progress=projectProgress(s,p)){
  const tasks=(s.children.get(p.id)||[]).filter(t=>t.kind==='task'&&visible(t)&&active(t));
  const feedback=new Map(progress.feedback.filter(f=>visible(f)&&active(f)).map(f=>[f.id,f]));
  const sources=new Map(),relations=new Map(),covered=new Set();
  const addSource=(id,label)=>{
    const item=s.map.get(id);
    if(!visible(item)||!['task','book','note','life','feedback'].includes(item.kind))return;
    if(item.kind==='task'&&item.parent!==p.id||item.kind==='feedback'&&!feedback.has(id))return;
    if(!sources.has(id))sources.set(id,{item,label});
  };
  const fact=s.facts.get(p.details.progressId);
  if(fact&&!fact.privateSource&&fact.project===p.id)addSource(fact.source,'进展依据');
  for(const {task,source,restricted} of progress.results){
    addSource(task,'已完成任务');
    if(!restricted)addSource(source,'成果依据');
  }
  for(const id of feedback.keys())addSource(id,'反馈');
  const ids=new Set(tasks.map(t=>t.id));
  for(const e of s.edges){
    if(e.role!=='related'&&e.role!=='responds')continue;
    // The store canonicalizes related edges by ID. Either endpoint may be
    // an open task, including a completed source that was later reopened.
    for(const task of [e.src,e.dst]){
      if(!ids.has(task))continue;
      const other=task===e.src?e.dst:e.src,source=s.map.get(other);
      if(!visible(source)||source.kind==='project'||source.kind==='task'&&source.parent!==p.id)continue;
      if(!relations.has(task))relations.set(task,new Map());
      // Only an explicit response closes the loop when the task is done.
      if(e.role==='responds'||!relations.get(task).has(other))relations.get(task).set(other,e.role);
    }
  }
  const rows=[];
  for(const task of tasks){
    const linked=relations.get(task.id)||new Map();
    const answered=[...linked].filter(([id,role])=>role==='responds'&&feedback.has(id)).map(([id])=>feedback.get(id));
    if(task.details.followUp===false||!task.details.followUp&&!answered.length)continue;
    answered.forEach(f=>covered.add(f.id));
    const originals=[...linked].filter(([id,role])=>role==='related'&&s.map.get(id).kind!=='feedback')
      .map(([id])=>s.map.get(id));
    rows.push({item:task,sources:[...answered,...originals]});
  }
  for(const f of feedback.values())if(!covered.has(f.id))rows.push({item:f,sources:[]});
  rows.sort((a,b)=>dueFirst(a.item,b.item));
  return {project:p.id,tasks,sources,relations,rows};
}

function linkedTo(model,id,source){
  if(!id||!model.tasks.find(t=>t.id===id)?.details.followUp)return false;
  if(!source)return true;
  const role=model.relations.get(id)?.get(source);
  return model.sources.get(source)?.item.kind==='feedback'?role==='responds':role==='related';
}

// Keep same-project task membership, source and feedback decisions in one
// command. An external change after opening the form invalidates its base.
export function followupActions(s,p,model,{task,source,title,due,distinct}){
  if(!active(p)||!visible(p))throw Error('项目已结束，请先重新打开项目。');
  if(p.kind!=='project'||model.project!==p.id)throw Error('项目已变化，请重新打开跟进窗口。');
  const existing=task&&model.tasks.find(t=>t.id===task&&t.parent===p.id&&s.map.get(t.id)===t);
  if(task&&!existing)throw Error('请选择本项目尚未完成的任务。');
  const origin=source&&model.sources.get(source)?.item;
  if(source&&!origin)throw Error('来源已变化，请重新打开跟进窗口。');
  if(task&&source===task)throw Error('任务不能作为自己的跟进来源。');
  const actions=[],target=task||'$0';
  if(existing){
    if(!existing.details.followUp)actions.push({op:'update',id:task,rev:existing.rev,details:{followUp:true}});
  }else{
    const name=title?.trim();
    if(!name||name.length>240)throw Error('请输入 1 至 240 个字符的跟进事项。');
    if(!distinct&&model.tasks.some(t=>t.title===name))throw Error('已有同名任务，可关联已有或确认另建一项。');
    actions.push({op:'create',kind:'task',parent:p.id,title:name,due:due||null,details:{followUp:true}});
  }
  const relation=model.relations.get(task)?.get(source);
  if(origin?.kind==='feedback'&&relation!=='responds'){
    actions.push({op:'decide',id:source,rev:origin.rev,target,state:'following'});
  }else if(origin&&origin.kind!=='feedback'&&!relation){
    actions.push({op:'link',id:target,target:source,role:'related'});
  }
  if(!actions.length)throw Error('任务已在跟进中，无需重复关联。');
  return actions;
}

function action(key,label,icon,caption,source='',id=''){
  const attrs=`data-pf-follow="${key}" data-source="${h(source)}" data-target="${h(id)}"`;
  return `<button type="button" class="btn text${label?'':' icon'}" ${attrs} title="${h(caption)}" aria-label="${h(caption)}">${I(icon,14)}${h(label)}</button>`;
}

function rowHTML(s,row,timing,canLink,canWrite){
  const {item,sources}=row,task=item.kind==='task',id=h(item.id),name=h(item.title);
  const start=timing&&!timing.past?timing.slot:null;
  const date=task?item.due:item.details.checkOn;
  const when=date?`<small class="${date<s.today?'late':''}">${shortDate(date)} ${task?'截止':'复查'}</small>`:'';
  const original=i=>`<a class="fu-origin" href="#item/${h(i.id)}" title="查看来源 · ${h(i.title)}">${I('link',11)}${h(i.title)}</a>`;
  const source=sources.length?original(sources[0]):'';
  const more=sources.length>1?`<details class="fu-extra" data-section="follow-sources-${id}">
    <summary>另 ${sources.length-1} 个来源</summary>${sources.slice(1).map(original).join('')}</details>`:'';
  const title=`<div class="fu-body"><a class="fu-title" title="${name}" href="#item/${id}">${name}</a>
    ${source||when?'<div class="fu-ref">'+when+source+'</div>':''}${more}</div>`;
  if(!task)return `<div class="fu-row" data-follow-feedback="${id}">${title}
    ${btn('decide',h(names[item.state]),'','text fu-state',item.id,'aria-label="处理反馈 · '+name+'"')}
    ${canWrite&&item.state!=='verify'?
      (canLink?action('link','','link','关联任务 · '+item.title,item.id):'')+
      action('new','','plus','新建跟进 · '+item.title,item.id):''}</div>`;
  return `<div class="fu-row" data-follow-task="${id}">${title}
    ${btn('stage-picker',h(stageLabel(item)),'','text fu-state',item.id,'aria-label="更改状态 · '+name+'" aria-haspopup="menu"')}
    ${start?btn('slotedit',shortDate(start.day)+' '+start.time,'','text fu-at',start.id,'title="调整跟进时间 · '+name+'"'):
      iconBtn('schedule','calendar','安排跟进时间 · '+item.title,item.id)}
    ${action('stop','','close','停止跟进 · '+item.title,'',item.id)}</div>`;
}

export function projectFollowups(s,p,graph,progress,model){
  if(!visible(p))return '';
  const {tasks,rows}=model?.followups??followupModel(s,p,progress),canLink=!!tasks.length,canWrite=active(p);
  if(!canWrite&&!rows.length)return '';
  const tools=canWrite?(canLink?action('link','关联','link','关联已有任务'):'')+action('new','跟进','plus','新建跟进任务'):'';
  const times=rows.length?model?.taskTimes??taskAppointments(s,p):null;
  const render=row=>rowHTML(s,row,times.get(row.item.id),canLink,canWrite);
  const body=rows.slice(0,3).map(render).join('')+(rows.length>3?
    `<details class="pd-log pd-slots-more" data-section="project-${h(p.id)}-followups"><summary>${I('right',14)}另 ${rows.length-3} 项</summary>${rows.slice(3).map(render).join('')}</details>`:'');
  return panel('需要跟进'+(rows.length?' <span class="number">'+rows.length+'</span>':''),
    `<div data-follow-project="${h(p.id)}">${body}</div>`,tools,'pd-followups');
}

function editFollowup(app,p,model,mode,source){
  const s=app.s,base=s.version,link=mode==='link';
  if(source&&!model.sources.has(source))return app.toast('来源已变化，请刷新后重试。');
  const sourceOptions=[option('','项目本身',source),...[...model.sources.values()].map(({item,label})=>
    option(item.id,label+' · '+item.title,source))].join('');
  const html=`<div class="pd-followup-form">
    <div class="fu-tabs">${[['new','新建跟进'],['link','关联已有']].map(([k,name])=>
      `<button type="button" data-fu-tab="${k}" aria-pressed="${k===mode}" ${k==='link'&&!model.tasks.length?'disabled':''}>${name}</button>`).join('')}</div>
    <div data-fu-pane="new" ${link?'hidden':''}>
      <label class="field"><span>跟进事项</span><input name="title" placeholder="例如，确认最终交付日期" required maxlength="240" ${link?'disabled':''}></label>
      <label class="field"><span>截止日期 · 可选</span><input name="due" type="date" ${link?'disabled':''}></label>
    </div>
    <label class="field" data-fu-pane="link" ${link?'':'hidden'}><span>本项目的未完成任务</span>
      <select name="task" required ${link?'':'disabled'}>${option('','请选择任务','')}${model.tasks.map(t=>option(t.id,t.title,'')).join('')}</select></label>
    <label class="field"><span>跟进来源</span><select name="source">${sourceOptions}</select></label>
    <p class="fu-hint" role="status"></p>
    <label class="checklabel" data-fu-duplicate hidden><input type="checkbox" name="distinct" disabled><span>确认另建一项同名任务</span></label>
    <label class="checklabel"><input type="checkbox" name="arrange"><span>保存后安排跟进时间</span></label>
  </div>`;
  app.editor.show('项目跟进',html,async values=>{
    const actions=followupActions(s,p,model,values);
    const response=await app.execute(actions,base);
    if(values.arrange&&app.v.id===p.id&&app.s.workspace===s.workspace){
      const target=values.task||response.result[0].id;
      await app.editor.action('schedule',target);
      return false;
    }
  },link?'确认关联':'创建跟进',false,'followup');
  const root=document.querySelector('#modal .pd-followup-form'),form=root.closest('form');
  const {task,title}=form.elements,submit=form.querySelector('[type=submit]');
  let approvedName='';
  const permission=form.elements.distinct;
  function update(){
    const id=form.elements.source.value;
    const duplicate=model.tasks.some(t=>t.title===title.value.trim());
    const isFeedback=model.sources.get(id)?.item.kind==='feedback';
    const enabled=mode==='link';
    submit.textContent=enabled?'确认关联':'创建跟进';
    for(const el of task.options)el.disabled=!!el.value&&el.value===id;
    if(task.value&&task.value===id)task.value='';
    const already=enabled&&linkedTo(model,task.value,id);
    if(enabled||approvedName!==title.value.trim())permission.checked=false;
    approvedName=title.value.trim();
    permission.disabled=enabled||!duplicate;
    root.querySelector('[data-fu-duplicate]').hidden=permission.disabled;
    submit.disabled=enabled?already:duplicate&&!permission.checked;
    const hint=root.querySelector('.fu-hint');
    hint.textContent=already?'这项任务已在跟进中，无需重复关联。':
      !enabled&&duplicate?'已有同名任务，可直接关联。':isFeedback?
      '反馈转为跟进中，行动完成后等待验证。':enabled?'保留原任务的截止日期和日程。':'安排时间与截止日期分别保存。';
  }
  for(const tab of root.querySelectorAll('[data-fu-tab]'))tab.onclick=()=>{
    mode=tab.dataset.fuTab;
    for(const el of root.querySelectorAll('[data-fu-tab]'))el.setAttribute('aria-pressed',String(el===tab));
    for(const pane of root.querySelectorAll('[data-fu-pane]')){
      pane.hidden=pane.dataset.fuPane!==mode;
      for(const field of pane.querySelectorAll('select,input'))field.disabled=pane.hidden;
    }
    if(mode==='link'&&!task.value)task.value=model.tasks.find(t=>t.title===title.value.trim())?.id||'';
    form.querySelector('.form-error').hidden=true;
    update();(mode==='link'?task:title).focus();
  };
  root.addEventListener('input',update);
  update();
}

export function bindProjectFollowups(app,desk){
  const panel=desk.querySelector('[data-follow-project]'),detail=panel?.closest('.project-detail');
  if(!detail)return;
  detail.addEventListener('click',event=>{
    const control=event.target.closest('[data-pf-follow]');
    if(!control)return;
    // The old article may still be visible while another record is loading.
    // Never attach its action to the incoming route or ignore the click.
    const {s}=app,p=s.map.get(panel.dataset.followProject);
    if(app.v.name!=='item'||app.v.id!==panel.dataset.followProject)
      return app.toast('页面正在切换，请返回原项目后再跟进。');
    if(!visible(p)||!active(p))return app.toast('项目已结束或不可用，请先恢复项目。');
    const {pfFollow:mode,source,target}=control.dataset,model=followupModel(s,p);
    if(mode==='stop'){
      const t=model.tasks.find(x=>x.id===target);
      if(!t)return app.toast('跟进任务已变化，请重新打开项目。');
      app.editor.show('停止跟进',`<div class="pd-followup-form">移出「${h(t.title)}」？任务、日程和来源关联都会保留。</div>`,
        ()=>app.execute([{op:'update',id:t.id,rev:t.rev,details:{followUp:false}}],s.version),'停止跟进',false,'followup');
    }else editFollowup(app,p,model,mode,source);
  });
}
