import {stageOf,stages} from './task-state.js';
import {I,h,btn,iconBtn,labels,kinds,names,active,shift,monday,fmt,week,stamp,pill,ref,empty,meter,ratio,titleOf,projectInfo,option,stateChoices,priorities,relationTitles,mono,status,membership} from './ui.js';
import {field,area,select} from './editors.js';

const tip=t=>'<p class="small muted">'+h(t)+'</p>';
const stack=(title,body)=>`<section class="peek-group"><h3>${title}</h3>${body}</section>`;
const showRelated=(s,id)=>{
 const list=s.edges.filter(e=>e.src===id||e.dst===id).map(e=>({r:e,other:s.map.get(e.src===id?e.dst:e.src)})).filter(x=>x.other&&!x.other.archived&&!x.other.details.private);
 return list.map(({other,r})=>`<button type="button" class="peek-related" data-do="peek" data-id="${other.id}">${I(kinds[other.kind],16)}<span class="grow">${h(other.title)}</span>${pill(r.role==='depends'&&r.dst===id?'后续':relationTitles[r.role])}${I('right',15)}</button>`).join('')
};

export function drawer(app){
 const pane=document.querySelector('#peek');
 let returnFocus=null,trail=[],stampId=0;
 function close(restore=true){
    if(!pane||pane.hidden)return;
    app.v.peek=null;pane.hidden=true;pane.innerHTML='';stampId++;trail=[];document.body.classList.remove('peek-open');
    // A save or an update from another tab may have replaced the source row.
    if(restore&&returnFocus&&!returnFocus.isConnected&&returnFocus.dataset.do==='peek'){
      const id=CSS.escape(returnFocus.dataset.id);
      const scope=returnFocus.classList.contains('pc-peek')?'#project-context':'.project-flow';
      returnFocus=document.querySelector(scope+' [data-do=peek][data-id="'+id+'"]');
    }
    if(restore&&returnFocus?.isConnected)returnFocus.focus({preventScroll:true});
    returnFocus=null;
 }
 // A task preview opened from its project already has the parent page's
 // hash. A normal anchor in this case would never dispatch hashchange.
 pane.addEventListener('click',event=>{
   const link=event.target.closest('a[href^="#item/"]');
   if(!link||link.hash!==location.hash||event.defaultPrevented||event.button!==0||
      event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
   event.preventDefault();
   const pending=pane.querySelector('.peek-edit[data-dirty=yes]');
   if(pending){
     app.toast('预览中有未保存的更改，请先保存或关闭预览。');
     pending.querySelector('button').focus();
     return;
   }
   close();
 });
 function open(id,back=false){
   const {s,v}=app;
   if(!s.map.has(id))return;
   if(!v.peek){returnFocus=document.activeElement;app.ai.close()}
   else if(!back&&v.peek!==id)trail.push(v.peek);
   v.peek=id;document.body.classList.add('peek-open');pane.hidden=false;draw(true);
   pane.querySelector('[data-do=hidepeek]')?.focus({preventScroll:true})
 }
 function draw(reset=false){
  const {s,v}=app;if(!v.peek||pane.hidden)return;
  const i=s.map.get(v.peek);if(!i){close();return}
  const d=i.details,k=i.kind,id=i.id,project=s.map.get(i.parent);
  const info=k==='project'?projectInfo(s,i):null;
  const prior=pane.scrollTop,gen=++stampId;
  const actionable=active(i),task=k==='task',body=['book','note','life'].includes(k);
  const plans=s.commitments.filter(c=>c.active&&c.target===id);
  const times=s.slots.filter(x=>x.target===id);
  const why=showRelated(s,id);
  const notes=s.activities.filter(x=>x.target===id).slice(0,4);
  pane.innerHTML=`<header class="peek-title">
   ${trail.length?iconBtn('peekback','back','返回上一条'):''}${I(kinds[k])}<strong class="grow">${labels[k]}预览</strong>
   ${!i.details.private&&!i.archived?iconBtn('chatitem','ai','带着这项内容问助手',id):''}
   <a class="btn icon" href="#item/${id}" title="打开完整页面" aria-label="打开完整页面">${I('expand')}</a>${iconBtn('hidepeek','close','关闭预览')}</header>
   <div class="peek-content">
    <div class="row wrap">${status(i)}${d.private?pill('仅本人','gold'):''}${d.phase?pill(d.phase):''}${project?ref(project.id,project.title,'minor'):''}</div>
    <h2>${h(i.title)}</h2>
    <div class="row wrap gap">
    ${task&&!i.archived?btn('toggle',i.state==='done'?'重开':'标记完成','check','primary',id):''}
    ${k==='project'&&actionable?btn('progress','更新进展','edit','primary',id):''}
    ${k==='feedback'&&!i.archived?btn('decide','处理反馈','feedback','primary',id):''}
    ${body&&!i.archived?btn('body','编辑正文','edit','primary',id):''}
    ${btn('edit','属性','settings','outline',id)}
    ${actionable&&k!=='feedback'?btn('timer',s.busy?.target===id?'停止':'计时',s.busy?.target===id?'stop':'play','outline',id):''}</div>
    ${info?stack('当前成果',mono(info.fact?.result||'尚无已确认成果')+(info.fact?tip('依据 · '+info.fact.evidence+' · '+stamp(info.fact.confirmed,s.zone)):'')+`<div class="focus-next">${I('arrow')}${h(info.next||'待指定下一步')}</div>`):''}
    ${d.summary||d.criterion||d.source?stack('内容',mono(d.summary||d.criterion||d.source)):''}
    ${task&&!i.archived?stack('任务安排',`<form class="peek-edit">${select('状态','state',stateChoices(i).map(t=>[t,stages[t]]),stageOf(i))}
    ${select('优先级','priority',priorities.map((t,n)=>[n,t]),i.priority)}${field('期限','due',i.due,'date')}${field('预估分钟','estimate',d.estimate||0,'number','min="0" max="10000000"')}<button class="btn primary" disabled>保存更改</button></form>
    ${actionable?`<div class="row wrap peek-acts">${btn('putday',membership(s,id,'day',v.date)?'移出 '+fmt(v.date):'加入 '+fmt(v.date),'calendar','text',id)}${project?btn('setnext','设为下一步','arrow','text',id):''}${btn('schedule','排时段','clock','text',id)}</div>`:''}`):''}
    ${plans.length||times.length?stack('承诺与时段',plans.map(c=>pill((c.unit==='day'?'日 · ':'周 · ')+fmt(c.first),'green')).join(' ')+times.map(t=>btn('slotedit',h(t.day+'　'+t.time+' · '+t.minutes+' 分钟'),'clock','text',t.id)).join('')):''}
    ${body?stack('正文','<div id="peek-body" class="prose">读取中…</div>'):''}
    ${why?stack('关联资料',why):''}
    ${notes.length?stack('最近活动',notes.map(a=>`<div class="journey"><span>${fmt(a.day)} ${a.minutes?a.minutes+' 分钟':''}</span>${mono(a.note)}</div>`).join('')):''}
    ${tip('最后编辑 '+stamp(i.updated,s.zone))}</div>`;
  pane.scrollTop=reset?0:prior;
  if(body)app.api('/bodies/'+id).then(doc=>{if(gen===stampId)pane.querySelector('#peek-body').textContent=doc.text||'还没有正文。'}).catch(e=>{if(gen===stampId)pane.querySelector('#peek-body').textContent=e.message});
  const edit=pane.querySelector('form');
  if(!edit)return;
  function changes(){
    const o=Object.fromEntries(new FormData(edit));
    const actions=[];
    if(o.due!==(i.due||'')||Number(o.priority)!==i.priority||Number(o.estimate)!==(d.estimate||0))actions.push({op:'update',id,priority:Number(o.priority),due:o.due||null,details:{estimate:Number(o.estimate)}});
    if(o.state!==stageOf(i))actions.push({op:'task-stage',id,stage:o.state});
    return actions;
  }
  edit.oninput=()=>{
    const changed=changes().length>0;
    edit.dataset.dirty=changed?'yes':'';edit.querySelector('button').disabled=!changed;
  };
  edit.onsubmit=async e=>{
    e.preventDefault();
    const actions=changes();
    if(!actions.length)return;
    edit.dataset.dirty='';edit.querySelector('button').disabled=true;
    try{await app.execute(actions,s.version)}catch(e){edit.dataset.dirty='yes';edit.querySelector('button').disabled=false;app.toast(e.message)}
  };
 }
 function sync(){
   if(!pane||pane.hidden)return;
   const pending=pane.querySelector('form[data-dirty=yes]');
   if(!pending)draw();else if(!pending.querySelector('.reload-msg')){
    pending.insertAdjacentHTML('beforeend','<div class="reload-msg">仍保留你的草稿。若其他页面已修改，提交时将重新核对版本。'+btn('peekreload','载入最新值','','text')+'</div>')
   }
 }
 function handle(type,id){
  if(type==='hidepeek')close();
  if(type==='peek')open(id);
  if(type==='peekback')open(trail.pop(),true);
  if(type==='peekreload')draw(true);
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
 const r=await app.api('/insight?id='+encodeURIComponent(id)),p=app.s.map.get(id);
 if(r.version!==app.s.version)throw Error('记录刚刚更新，请重新打开统计。');
 const g=r.original;
 const rate=x=>x==null?'未定':x+'%';
 const project=p.kind==='project'?r.projects[0]:null;
 const summary=project?
  `<table class="compare pj-metrics"><thead><tr><th>统计依据</th><th>完成 / 数量</th><th>比例</th></tr></thead>
   <tbody><tr><td>${project.expected&&project.expected===g.built?'已建与预定任务':'已建任务'}</td><td>${g.built?g.done+'/'+g.built:'暂无'}</td><td>${rate(g.taskEfficiency)}</td></tr>
   ${project.expected&&project.expected!==g.built?`<tr><td>预定任务</td><td>${g.done}/${project.expected}</td><td>${rate(g.taskProgress)}</td></tr>`:''}
   ${project.milestones?`<tr><td>里程碑验收</td><td>${project.accepted}/${project.milestones}</td><td>${rate(Math.round(100*project.accepted/project.milestones))}</td></tr>`:''}
   <tr><td>项目状态</td><td colspan="2">${status(p)}</td></tr></tbody></table>`:
  `<div class="numbers"><div><span>完成 / 已建</span><b>${g.done} / ${g.built}</b></div><div><span>占预定量</span><b>${rate(g.taskProgress)}</b></div><div><span>占已建量</span><b>${rate(g.taskEfficiency)}</b></div></div>
  <div class="grid-scroll"><table class="compare"><thead><tr><th>项目</th><th>任务</th><th>预定</th><th>进度</th><th>效率</th><th>里程碑</th><th>状态</th></tr></thead><tbody>${r.projects.map(j=>`<tr><td>${ref(j.id,j.title)}</td><td>${j.completed}/${j.built}</td><td>${j.expected||'—'}</td><td>${rate(j.progress)}</td><td>${rate(j.efficiency)}</td><td>${j.milestones?j.accepted+'/'+j.milestones:'—'}</td><td>${j.archived?'归档':names[j.state]}</td></tr>`).join('')}</tbody></table></div>`;
 app.editor.show('指标来源 · '+p.title,`${summary}
  ${tip('按项目归属统计，含取消和归档任务。工作台排除已取消和未完成的归档任务。仅有关联的任务不重复计入。')}
  ${project?tip('任务全部完成后，项目仍需单独验收。'):tip('直接下级 '+g.children+' 项。已完成 '+g.closed+' 项，已归档 '+g.archived+' 项。完成与归档分别计数。')}
  ${g.partial?tip('部分项目没有预定量，所以不计算整体预定比例。'):''}
  <details><summary>查看任务明细 · ${r.tasks.length}</summary>${r.tasks.map(t=>`<div class="row data-row"><div class="grow">${ref(t.id,t.title)}</div>${status(t)}</div>`).join('')}</details>
  <details><summary>最近的操作依据</summary>${r.evidence.map(e=>`<div class="journey"><span>${h(e.day)}</span>${mono(e.description)}</div>`).join('')}</details>`,null,'',true,'insight')
}
