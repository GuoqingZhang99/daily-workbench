import {stageOf,stages} from './task-state.js';
import {statusMark,workStatus} from './work-status.js';
import {submitTaskChanges} from './stage-picker.js';
import {taskPreview} from './task-preview.js';
import {goalModel} from './goal-model.js';
import {I,h,btn,iconBtn,labels,kinds,names,active,fmt,stamp,pill,ref,meter,projectInfo,priorities,relationTitles,mono,status} from './ui.js';
import {field,area} from './editors.js';

const tip=t=>'<p class="small muted">'+h(t)+'</p>';
const stack=(title,body)=>`<section class="peek-group"><h3>${title}</h3>${body}</section>`;
const showRelated=(s,id)=>{
 const list=s.edges.filter(e=>e.src===id||e.dst===id).map(e=>({r:e,other:s.map.get(e.src===id?e.dst:e.src)})).filter(x=>x.other&&!x.other.archived&&!x.other.details.private);
 return list.map(({other,r})=>`<button type="button" class="peek-related" data-do="peek" data-id="${other.id}">${I(kinds[other.kind],16)}<span class="grow">${h(other.title)}</span>${pill(r.role==='depends'&&r.dst===id?'后续':relationTitles[r.role])}${I('right',15)}</button>`).join('')
};

export function drawer(app){
 const pane=document.querySelector('#peek');
 // A draft belongs to this tab and workspace only. Store the four editable
 // values and their baseline, never an item object or a copy of a page.
 const drafts=new Map();
 const keyOf=(s,id)=>s.workspace+'/'+id;
 const timer=(s,id)=>s.busy?.target===id?s.busy.id:null;
 const changed=(draft,s,i)=>draft.rev!==i.rev||draft.timer!==timer(s,i.id);
 const fields=i=>({state:stageOf(i),priority:i.priority,due:i.due||'',estimate:i.details.estimate||0});
 let returnFocus=null,trail=[],stampId=0,day,draftNotice;
 function notifyDraft(message){
   app.toast(message);
   draftNotice=document.querySelector('#toast')?.firstChild;
 }
 function highlight(id){
   for(const b of document.querySelectorAll('#desk [data-do=peek][aria-current=true]'))b.removeAttribute('aria-current');
   if(id)for(const b of document.querySelectorAll('#desk [data-do=peek][data-id="'+CSS.escape(id)+'"]'))b.setAttribute('aria-current','true');
 }
 function close(restore=true){
   if(!pane||pane.hidden)return;
   const draft=drafts.get(keyOf(app.s,app.v.peek));
   const current=document.querySelector('#toast:not([hidden])');
   if(restore&&draft&&!draft.saving&&(!current||current.firstChild===draftNotice)){
     notifyDraft('更改暂留在本页，重新打开任务预览可继续');
   }
   app.v.peek=null;pane.hidden=true;pane.innerHTML='';stampId++;trail=[];
   delete pane.dataset.previewKind;delete pane.dataset.peekDay;day=undefined;highlight();document.body.classList.remove('peek-open');
   let button=returnFocus;returnFocus=null;
   if(!restore)return;
   if(button&&!button.isConnected&&button.dataset.do==='peek'){
     const selector='[data-do=peek][data-id="'+CSS.escape(button.dataset.id)+'"]';
     const scope=button.classList.contains('pc-peek')?'#project-context':button.closest('.project-flow')?'.project-flow':'#desk main';
     button=document.querySelector(scope+' '+selector);
   }
   if(button?.isConnected)button.focus({preventScroll:true});
 }
 pane.addEventListener('click',event=>{
   const b=event.target.closest('a,button');
   if(!b||event.defaultPrevented)return;
   const link=b.matches('a[href^="#item/"]')&&b.hash===location.hash&&event.button===0&&
     !event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey;
   const action=b.dataset.do;
   const write=action&&!['hidepeek','peek','peekback','peekreload'].includes(action);
   const dirty=pane.querySelector('.peek-edit[data-dirty=yes]');
   // Navigation can reopen this draft. Commands must never change the same
   // task underneath it, and a link to the current page has no hashchange.
   if(dirty&&(link||write)){
     event.preventDefault();event.stopPropagation();
     notifyDraft(dirty.dataset.saving?'正在保存更改。':'预览中有未保存的更改，请先保存或放弃。');
     dirty.querySelector('[data-save]')?.focus();
   }else if(link){
     event.preventDefault();close();
   }
 });
 function open(id,back=false,fromDay){
   const {s,v}=app;
   if(!s.map.has(id))return;
   if(!v.peek){returnFocus=document.activeElement;app.ai.close()}
   else if(!back&&v.peek!==id)trail.push({id:v.peek,day});
   const validDay=v.name==='calendar'&&/^(19|20|21)\d\d-\d\d-\d\d$/.test(fromDay)&&
     Number.isFinite(Date.parse(fromDay))&&new Date(fromDay).toISOString().slice(0,10)===fromDay;
   day=validDay?fromDay:v.date||s.today;
   pane.dataset.peekDay=day;
   v.peek=id;document.body.classList.add('peek-open');pane.hidden=false;draw(true);
   pane.querySelector('[data-do=hidepeek]')?.focus({preventScroll:true})
 }
 function draw(reset=false){
  const {s,v}=app;if(!v.peek||pane.hidden)return;
  const i=s.map.get(v.peek);if(!i){close();return}
  const prior=pane.scrollTop,gen=++stampId;
  const expanded=reset?[]:[...pane.querySelectorAll('details.tp-extra')].map(el=>el.open);
  pane.dataset.previewKind=i.kind;
  highlight(i.kind==='task'?i.id:null);
  if(i.kind==='task'){
   const html=taskPreview(s,{...v,date:day},i,{back:trail.length>0});
   if(!html){close();return}
   pane.innerHTML=html;
   const edit=pane.querySelector('.peek-edit');
   if(edit)bindEdit(edit,s,i);
   if(expanded.length)pane.querySelectorAll('details.tp-extra').forEach((el,n)=>{if(expanded[n])el.open=true});
  }else{
   const d=i.details,k=i.kind,id=i.id,project=s.map.get(i.parent);
   const info=k==='project'?projectInfo(s,i):null;
   const inline=(k==='goal'||k==='plan')&&!i.archived&&!i.details.private;
   const openLabel=inline?'单项查看':'打开完整页面';
   const actionable=active(i),body=['book','note','life'].includes(k);
   const plans=s.commitments.filter(c=>c.active&&c.target===id);
   const times=s.slots.filter(x=>x.target===id);
   const why=showRelated(s,id);
   const notes=s.activities.filter(x=>x.target===id).slice(0,4);
   pane.innerHTML=`<header class="peek-title">
    ${trail.length?iconBtn('peekback','back','返回上一条'):''}${I(kinds[k])}<strong class="grow">${labels[k]}预览</strong>
    ${!i.details.private&&!i.archived?iconBtn('chatitem','ai','带着这项内容问助手',id):''}
    <a class="btn ${inline?'text':'icon'}" href="#item/${id}" title="${openLabel}" aria-label="${openLabel}">${I(inline?'peek':'expand')}${inline?'单项':''}</a>${iconBtn('hidepeek','close','关闭预览')}</header>
    <div class="peek-content">
     <div class="row wrap">${status(i)}${statusMark(s,i,'date')}${d.private?pill('仅本人','gold'):''}${d.phase?pill(d.phase):''}${project?ref(project.id,project.title,'minor'):''}</div>
     <h2>${h(i.title)}</h2>
     <div class="row wrap gap">
     ${k==='project'&&actionable?btn('progress','更新进展','edit','primary',id):''}
     ${k==='feedback'&&!i.archived?btn('decide','处理反馈','feedback','primary',id):''}
     ${body&&!i.archived?btn('body','编辑正文','edit','primary',id):''}
     ${btn('edit','属性','settings','outline',id)}
     ${actionable&&k!=='feedback'?btn('timer',s.busy?.target===id?'停止':'计时',s.busy?.target===id?'stop':'play','outline',id):''}</div>
     ${info?stack('当前成果',mono(info.fact?.result||'尚无已确认成果')+(info.fact?tip('依据 · '+info.fact.evidence+' · '+stamp(info.fact.confirmed,s.zone)):'')+`<div class="focus-next">${I('arrow')}${h(info.next||'待指定下一步')}</div>`):''}
     ${d.summary||d.criterion||d.source?stack('内容',mono(d.summary||d.criterion||d.source)):''}
     ${plans.length||times.length?stack('承诺与时段',plans.map(c=>pill((c.unit==='day'?'日 · ':'周 · ')+fmt(c.first),'green')).join(' ')+times.map(t=>btn('slotedit',h(t.day+'　'+t.time+' · '+t.minutes+' 分钟'),'clock','text',t.id)).join('')):''}
     ${body?stack('正文','<div id="peek-body" class="prose">读取中…</div>'):''}
     ${why?stack('关联资料',why):''}
     ${notes.length?stack('最近活动',notes.map(a=>`<div class="journey"><span>${fmt(a.day)} ${a.minutes?a.minutes+' 分钟':''}</span>${mono(a.note)}</div>`).join('')):''}
     ${tip('最后编辑 '+stamp(i.updated,s.zone))}</div>`;
   if(body)app.api('/bodies/'+id).then(doc=>{if(gen===stampId)pane.querySelector('#peek-body').textContent=doc.text||'还没有正文。'}).catch(e=>{if(gen===stampId)pane.querySelector('#peek-body').textContent=e.message});
  }
  pane.scrollTop=reset?0:prior;
 }
 function editState(form,draft,i){
   const busy=!!draft?.saving;
   const due=form.elements.due.value,output=form.querySelector('[data-tp-date]');
   const today=app.s.today;
   output.textContent=!due?'未设置':due===today?'今天':due.slice(0,4)===today.slice(0,4)?fmt(due):due.replaceAll('-','/');
   // The local draft can change state and deadline together. It must not
   // overwrite the persisted state or manufacture a completion timestamp.
   const preview={...i,due,state:form.elements.state.value,details:{...i.details,stage:''}};
   const mark=pane.querySelector('[data-tp-deadline]'),current=pane.querySelector('[data-tp-current-status]');
   if(mark)mark.innerHTML=statusMark(app.s,preview,'due');
   if(current)current.innerHTML=statusMark(app.s,preview,'state');
   output.classList.toggle('tp-overdue',workStatus(app.s,preview).when==='overdue');
   form.elements.due.title=due?'截止 '+due:'设置截止日期';
   if(draft)form.dataset.dirty='yes';else delete form.dataset.dirty;
   if(busy)form.dataset.saving='yes';else delete form.dataset.saving;
   form.querySelector('[data-edit-actions]').hidden=!draft;
   form.querySelector('[data-save]').disabled=!draft||busy;
   for(const field of form.querySelectorAll('[name],[data-peek-reset]'))field.disabled=busy;
   let note=form.querySelector('.reload-msg');
   if(draft&&!busy&&changed(draft,app.s,i)){
     if(!note){
       note=document.createElement('div');note.className='reload-msg';note.setAttribute('role','status');
       form.append(note);
     }
     note.textContent='任务或专注状态已有变化。保存前会显示差异，放弃修改可载入最新值。';
   }else note?.remove();
 }
 function bindEdit(form,s,i){
   const {id}=i,key=keyOf(s,id),initial=fields(i);
   const draft=drafts.get(key)||{rev:i.rev,timer:timer(s,id),initial,patch:{}};
   for(const name of Object.keys(draft.patch)){
     initial[name]=draft.initial[name];
     form.elements[name].value=draft.patch[name];
   }
   editState(form,drafts.get(key),i);
   form.onchange=form.oninput=()=>{
     if(draft.saving)return;
     const current=app.s.map.get(id);if(!current)return;
     const values=Object.fromEntries(new FormData(form));
     values.estimate=Number(values.estimate);values.priority=Number(values.priority);
     draft.patch=Object.fromEntries(Object.keys(initial).filter(n=>values[n]!==initial[n]).map(n=>[n,values[n]]));
     if(Object.keys(draft.patch).length)drafts.set(key,draft);
     else{
       drafts.delete(key);
       if(changed(draft,app.s,current))return draw()
     }
     editState(form,drafts.get(key),current);
   };
   form.querySelector('[data-peek-reset]').onclick=()=>{
     if(!draft.saving){drafts.delete(key);draw()}
   };
   form.onsubmit=async e=>{
     e.preventDefault();
     if(draft.saving||drafts.get(key)!==draft)return;
     const latest=app.s,item=latest.map.get(id);
     if(key!==keyOf(latest,id)||!item||item.archived||item.details.trashedAt||item.details.private)return close();
     const current=fields(item),patch=draft.patch,update={},actions=[];
     const keys=Object.keys(patch).filter(k=>patch[k]!==current[k]);
     if(!keys.length){drafts.delete(key);draw();return}
     if(keys.includes('due'))update.due=patch.due||null;
     if(keys.includes('priority'))update.priority=patch.priority;
     if(keys.includes('estimate'))update.details={estimate:patch.estimate};
     if(Object.keys(update).length)actions.push({op:'update',id,rev:item.rev,...update});
     // An update in the same transaction has already advanced the revision.
     if(keys.includes('state'))actions.push({op:'task-stage',id,stage:patch.state,...(actions.length?{}:{rev:item.rev})});
     const caption={state:'状态',priority:'优先级',due:'期限',estimate:'预估分钟'};
     const label=(k,v)=>k==='state'?stages[v]:k==='priority'?priorities[v]:v===''?'未设置':v;
     const notice=changed(draft,latest,item)?'<p>'+h(item.title)+' · '+(timer(latest,id)?'正在专注':'未在专注')+'</p>'+
       tip('任务或专注状态已变化。以下从最新值改为你的编辑，其余内容保留。')+
       keys.map(k=>'<p>'+caption[k]+'　'+h(label(k,current[k]))+' → '+h(label(k,patch[k]))+'</p>').join(''):'';
     const visible=()=>app.v.peek===id&&key===keyOf(app.s,id);
     async function commit(batch){
       if(drafts.get(key)!==draft||draft.saving)return false;
       draft.saving=true;
       editState(form,draft,item);
       try{
         await app.execute(batch,latest.version);
         drafts.delete(key);
         if(visible())draw()
       }catch(err){
         draft.saving=false;
         if(err.code===409)await app.refresh().catch(()=>{});
         if(visible())sync();
         throw err
       }
     }
     try{await submitTaskChanges(app,item,actions,commit,notice)}
     catch(err){app.toast(err.message)}
   };
 }
 function sync(){
   if(!pane||pane.hidden)return;
   const {s,v}=app,i=s.map.get(v.peek),form=pane.querySelector('.peek-edit');
   const draft=drafts.get(keyOf(s,v.peek));
   if(!form||!draft||!i||i.archived||i.details.private||i.details.trashedAt)return draw();
   highlight(i.id);
   editState(form,draft,i);
 }
 function handle(type,id,fromDay){
   if(type==='hidepeek')close();
   if(type==='peek')open(id,false,fromDay);
   if(type==='peekback'&&trail.length){const last=trail.pop();open(last.id,true,last.day)}
   if(type==='peekreload')pane.querySelector('[data-peek-reset]')?.click();
 }
 return {close,open,sync,handle};
}

export function milestoneBar(i){
 const steps=i.details.milestones||[];
 if(!steps.length)return '';
 return `<div class="step-meter"><span>里程碑 ${steps.filter(x=>x.completed).length} / ${steps.length}</span>
   <div>${steps.map(x=>`<i class="${x.completed?'met':''}" title="${h(x.title)}"></i>`).join('')}</div></div>`
}
export function milestones(i,s){
 const steps=i.details.milestones||[],can=active(i);
 return `<div class="step-list">${milestoneBar(i)}
 ${steps.map(x=>`<div class="data-row row"><div class="step-dot ${x.completed?'met':''}">${I(x.completed?'check':'flag',14)}</div>
 <div class="grow"><strong>${h(x.title)}</strong>${x.criterion?tip(x.criterion):''}
 ${x.completed?tip(stamp(x.completed,s.zone)+' · '+x.evidence):tip(x.due?'计划 '+fmt(x.due):'等待验收')}</div>
 ${can?`<div class="row">${x.completed?'':btn('msedit','调整','','text',i.id,'data-step="'+x.id+'"')}${btn('msaccept',x.completed?'重开':'验收','','outline small-btn',i.id,'data-step="'+x.id+'"')}</div>`:''}</div>`).join('')||tip('分开记录阶段成果与日常待办。验收后保留依据和时间。')}</div>`
}
export function milestoneEditor(app,type,id,el){
 const p=app.s.map.get(id),base=app.s.version,m=p.details.milestones?.find(x=>x.id===el.dataset.step);
 const action=type==='msadd'?'add':type==='msedit'?'edit':m?.completed?'reopen':'confirm';
 const run=o=>app.execute([{op:'milestone',project:id,rev:p.rev,milestone:m?.id,action,...o}],base);
 if(type==='msaccept'){
   if(m.completed)return app.editor.confirm('重开里程碑',mono(m.title)+tip('保留上次验收依据。项目的进展结论不会自动变化。'),()=>run({}),'确认重开','milestone');
   return app.editor.show('验收里程碑',mono(m.title)+tip(m.criterion||'确认阶段成果已经交付')+area('验收依据','evidence','',3,'required maxlength="600"'),run,'确认验收',false,'milestone')
 }
 app.editor.show(m?'调整里程碑':'新增里程碑',
   '<div class="pj-context">'+I('project',14)+'<span>'+h(p.title)+'</span></div>'+
   '<div class="columns pj-step">'+field('阶段交付','title',m?.title||'','text','required maxlength="180"')+
   field('计划日期','due',m?.due||'','date')+'</div>'+area('验收标准','criterion',m?.criterion||'',2),
   run,'保存里程碑',false,'milestone');
}
export async function insight(app,id){
 const {workspace,version}=app.s;
 const r=await app.api('/insight?id='+encodeURIComponent(id)),s=app.s,p=s.map.get(id);
 if(workspace!==s.workspace||version!==s.version||r.version!==version||r.id!==id)
   throw Error('记录刚刚更新，请重新打开统计。');
 const visible=x=>x&&!x.details?.private&&!x.details?.trashedAt;
 if(!visible(p)||!['goal','plan','project'].includes(p.kind))throw Error('当前无法查看这条记录。');
 const g=r.original;
 const rate=x=>x==null?'未定':x+'%';
 function goalMetrics(){
   // The diagnostic uses the full primary tree. Do not expose a partial
   // tree's hidden titles, totals or history if visibility changed in flight.
   const scope=new Set([id]);
   for(const kind of ['plan','project','task']){
     for(const row of r[kind+'s']){
       const current=s.map.get(row.id);
       if(!visible(current)||current.kind!==kind||row.id!==id&&!scope.has(current.parent))
         throw Error('记录的可见范围已变化，请刷新后重新查看。');
       scope.add(row.id);
     }
   }
   if(r.evidence.some(e=>!scope.has(e.target)))throw Error('操作依据已变化，请刷新后重新查看。');
   const entry=goalModel(s).byId.get(id);
   const unit=p.kind==='goal'?'规划':'项目';
   const pair=(done,total,empty)=>total?done+' / '+total:empty;
   const line=(label,n)=>`<tr><td>${label}</td><td>${pair(n.delivered,n.projects,'无项目')}</td>
     <td>${pair(n.done,n.tasks,'未拆分')}</td>
     <td>${n.completeEstimate?n.planned:n.projects||n.tasks?'未定齐':'—'}</td></tr>`;
   const raw={projects:r.projects.length,delivered:r.projects.filter(x=>x.state==='done').length,
     done:g.done,tasks:g.built,planned:g.planned,completeEstimate:g.planned>0&&!g.partial};
   const live=entry&&p.state!=='cancelled';
   const supports=live&&entry.supports.length;
   const extra=supports&&(entry.extra.projects||entry.extra.tasks);
   const expected=p.details.estimate;
   return `<div class="grid-scroll"><table class="compare" style="min-width:0">
     <thead><tr><th>统计范围</th><th>项目交付</th><th>任务完成</th><th>预定任务数</th></tr></thead>
     <tbody>${live?line('当前进度',entry.totals):''}${extra?line('其中主归属',entry.primary):''}
     ${line('原始主归属',raw)}</tbody></table></div>
     ${live?tip('直属'+unit+' · '+(expected?'预定 '+expected+' 项':'预定未填')+'，已建 '+entry.children.length+' 项，已完成 '+entry.children.filter(x=>x.state==='done').length+' 项。额外支持不占直属名额。'):tip('本条记录已取消或归档，未计入当前进度。')}
     ${tip('当前进度合并主归属与额外支持，同一项目或任务只算一次。保留已完成归档，排除已取消和未完成归档。')}
     ${supports?`<details><summary>额外支持 · ${supports} 条关联，${extra?`新增 ${entry.extra.projects} 个项目、${entry.extra.tasks} 项任务`:'已计入主归属'}</summary>
       ${entry.supports.map(({item,target,path})=>`<div class="data-row"><div>${ref(item.id,item.title)} 支持 ${ref(target.id,target.title)}</div>
         <small class="muted">主归属 · ${path.length?h(path.map(x=>x.title).join(' / ')):'未关联'}</small></div>`).join('')}</details>`:''}
     ${tip('原始统计只看主归属，包含已取消和所有归档记录。两种统计都排除回收站。')}
     <details><summary>原始项目明细 · ${raw.projects} 个</summary>
     ${tip('直属'+unit+' '+g.children+' 项，已完成 '+g.closed+' 项，已归档 '+g.archived+' 项。完成与归档可重合。')}
     ${tip('已完成任务占预定量 '+rate(g.taskProgress)+'，占已建量 '+rate(g.taskEfficiency)+'。')}
     <div class="grid-scroll"><table class="compare"><thead><tr><th>项目</th><th>任务</th><th>预定</th><th>进度</th><th>效率</th><th>里程碑</th><th>状态</th></tr></thead><tbody>${r.projects.map(j=>`<tr><td>${ref(j.id,s.map.get(j.id).title)}</td><td>${pair(j.completed,j.built,'未拆分')}</td><td>${j.expected||'—'}</td><td>${rate(j.progress)}</td><td>${rate(j.efficiency)}</td><td>${j.milestones?j.accepted+'/'+j.milestones:'—'}</td><td>${j.archived?'归档':names[j.state]}</td></tr>`).join('')}</tbody></table></div></details>`;
 }
 const project=p.kind==='project'?r.projects[0]:null;
 const summary=project?
  `<table class="compare pj-metrics"><thead><tr><th>统计依据</th><th>完成 / 数量</th><th>比例</th></tr></thead>
   <tbody><tr><td>${project.expected&&project.expected===g.built?'已建与预定任务':'已建任务'}</td><td>${g.built?g.done+'/'+g.built:'暂无'}</td><td>${rate(g.taskEfficiency)}</td></tr>
   ${project.expected&&project.expected!==g.built?`<tr><td>预定任务</td><td>${g.done}/${project.expected}</td><td>${rate(g.taskProgress)}</td></tr>`:''}
   ${project.milestones?`<tr><td>里程碑验收</td><td>${project.accepted}/${project.milestones}</td><td>${rate(Math.round(100*project.accepted/project.milestones))}</td></tr>`:''}
   <tr><td>项目状态</td><td colspan="2">${status(p)}</td></tr></tbody></table>`:
   goalMetrics();
 app.editor.show('指标来源 · '+p.title,`${summary}
   ${project?tip('按项目归属统计，含取消和归档任务。工作台排除已取消和未完成的归档任务。仅有关联的任务不重复计入。')+tip('任务全部完成后，项目仍需单独验收。'):''}
  ${g.partial?tip('部分项目没有预定量，所以不计算整体预定比例。'):''}
   <details><summary>${project?'查看任务明细':'原始任务明细'} · ${r.tasks.length}</summary>${r.tasks.map(t=>`<div class="row data-row"><div class="grow">${ref(t.id,project?t.title:s.map.get(t.id).title)}</div>${status(t)}</div>`).join('')}</details>
  <details><summary>最近的操作依据</summary>${r.evidence.map(e=>`<div class="journey"><span>${h(e.day)}</span>${mono(e.description)}</div>`).join('')}</details>`,null,'',true,'insight')
}
