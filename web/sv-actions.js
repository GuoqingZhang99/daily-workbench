import {art} from './desk-icons.js';
import {h,shift,option,fmt,active} from './ui.js';
import {changeStage} from './stage-picker.js';
import {bindSectionLayout} from './sv-layout.js';
import {writePref} from './workspace.js';
import {strategyModel,densityKey,quadrants,quadrantOf,quadrantActions,stages,stageOf,validDay,usable,
  quickActions,moveActions,gapCommand,clock,estimate} from './sv-model.js';

const label=(title,body)=>`<label class="field"><span>${title}</span>${body}</label>`;
const select=(name,values,value)=>`<select name="${name}">${values.map(([key,text])=>option(key,text,value)).join('')}</select>`;
function filters(app,m,redraw){
 const f=m.config;
 const projects=[['','全部项目'],...m.projects.map(p=>[p.id,p.title])];
 app.editor.show('筛选与显示',label('来源项目',select('project',projects,f.project))+
  label('标记',select('mark',[['','全部标记'],['important','重要'],['urgent','紧急'],['both','重要且紧急']],f.mark))+
  label('预计时长',select('duration',[['','不限'],['short','30 分钟以内'],['long','超过 30 分钟']],f.duration))+
  label('任务行距',select('density',[['','标准'],['compact','紧凑'],['roomy','舒展']],f.density))+
  (m.timeline?
   `<label class="checklabel"><input type="checkbox" name="hideCompletedSlots" ${f.hideCompletedSlots?'checked':''}>收起已完成时段</label>
     <label class="checklabel"><input type="checkbox" name="hideChart" ${f.hideChart?'checked':''}>隐藏周甘特图</label>`:
   `<label class="checklabel"><input type="checkbox" name="showDone" ${f.showDone?'checked':''}>在待办中显示当日已完成任务</label>`),
  values=>redraw({project:values.project,mark:values.mark,duration:values.duration,density:values.density,
    hierarchy:'',quickParent:null,showDone:!!values.showDone,hideCompletedSlots:!!values.hideCompletedSlots,hideChart:!!values.hideChart}),
  '应用筛选');
}
function gapDialog(app,m,from,length){
 const list=m.work.open.filter(t=>usable(t)&&m.inScope(t)&&!m.scheduled.has(t.id)&&(!estimate(t)||estimate(t)<=length));
 if(!list.length){app.toast('没有时长合适的待排任务。');return;}
 const start=clock(from),end=clock(from+length);
 const size=t=>estimate(t)||Math.min(30,length);
 const items=list.map(t=>[t.id,t.title+(estimate(t)?' · '+estimate(t)+' 分钟':' · 未估时')]);
 app.editor.show('安排空档',`<p class="small muted">${fmt(m.day)}　${start} 至 ${end}，可用 ${length} 分钟</p>`+
  label('选择待排任务',select('target',items,list[0].id))+
  `<div class="columns">${label('开始时间',`<input type="time" name="time" value="${start}" required>`)}
   ${label('时长（分钟）',`<input type="number" name="minutes" min="1" max="${length}" value="${size(list[0])}" required>`)}</div>
   <p class="small muted">仅增加本地时段，保留原期限和日计划。</p>`,async values=>{
    if(app.v!==m.v||app.s.workspace!==m.s.workspace||app.s.version!==m.s.version)throw Error('工作台已更新，请重新选择空档。');
    const n=Number(values.time.slice(0,2))*60+Number(values.time.slice(3));
    if(!list.some(t=>t.id===values.target)||n<from||n+Number(values.minutes)>from+length)throw Error('请将时段安排在所选空档内。');
    const command=gapCommand(app.s,app.v,values.target,m.day,values.time,values.minutes);
    await app.execute([command],m.s.version);
  },'确认安排');
 const form=document.querySelector('#modal #editor');
 form.elements.target.onchange=()=>{form.elements.minutes.value=size(m.s.map.get(form.elements.target.value));};
}
function menuContent(t,m){
 const q=quadrantOf(t),stage=stageOf(t),closed=!active(t);
 const control=(name,value,title,isOn)=>`<button type="button" role="menuitemradio" data-sv="${name}" data-id="${h(t.id)}" data-value="${value}" aria-checked="${isOn}">
   ${h(title)}${isOn?art('check',13):''}</button>`;
 const action=(name,label,symbol,id=t.id)=>`<button type="button" role="menuitem" data-do="${name}" data-id="${h(id)}">${art(symbol,14)}${h(label)}</button>`;
 const busy=m.s.busy?.target===t.id;
 return `<div class="sv-caption">任务状态</div><div role="group" aria-label="选择状态" class="sv-stages">
  ${Object.entries(stages).map(([key,name])=>control('stage',key,name,stage===key)).join('')}</div>
  ${closed?'':`<div class="sv-caption">移动到象限</div><div role="group" aria-label="选择象限" class="sv-quads">
    ${quadrants.map((name,i)=>control('quadrant',i,name,q===i)).join('')}</div>`}
  <div class="sv-commands">${action('taskdialog','打开详情','peek')}
  ${!closed&&(!m.s.busy||busy)?action('timer',busy?'结束计时':'开始专注',busy?'stop':'play'):''}
  ${!closed?action('schedule','安排时段','clock'):''}
  ${!closed&&!busy?`<button type="button" role="menuitem" data-sv="move" data-id="${h(t.id)}">${art('calendar',14)}调整计划日期</button>`:''}
  ${t.parent&&usable(m.s.map.get(t.parent))?`<button type="button" role="menuitem" data-sv="scope" data-id="${h(t.parent)}">${art('projects',14)}聚焦所属项目</button>`:''}
  <button type="button" role="menuitem" data-sv="trash" data-id="${h(t.id)}">${art('stop',14)}移到回收站</button></div>`;
}

export function bindStrategyViews(app,desk){
 const root=desk.querySelector('.strategy-views');
 if(!root||root.dataset.svBound)return;
 root.dataset.svBound='true';
 bindSectionLayout(app,root);
 const {s,v}=app,m=strategyModel(s,v),menu=root.querySelector('[data-sv-menu]');
 const state=v.strategy??={};
 let drag='',opener=null,running=false;
 const one=selector=>root.querySelector(selector);
 const get=id=>s.map.get(id);
 function redraw(patch={}){
  if(app.v!==v)return;
  if('density' in patch&&patch.density!==m.config.density){
   try{writePref(s,densityKey(v.id),patch.density)}catch(error){app.toast(error.message)}
  }
  const a=document.activeElement?.dataset;
  const scroll=window.scrollY;
  Object.assign(state,patch);
  app.render();
  if(a?.sv){
   const replacement=[...desk.querySelectorAll('[data-sv]')].find(el=>el.dataset.sv===a.sv&&el.dataset.id===a.id&&el.dataset.value===a.value&&el.getClientRects().length);
   replacement?.focus({preventScroll:true});
  }
  window.scrollTo(0,scroll);
 }
 function live(){
  if(app.v!==v||app.s.workspace!==s.workspace||app.s.version!==s.version||!root.isConnected)throw Error('工作台已更新，请使用最新内容重试。');
 }
 async function execute(commands){
  live();
  if(!commands.length)return;
  if(running)throw Error('正在保存，请稍候。');
  running=true;
  try{await app.execute(commands,s.version);}finally{running=false;}
 }
 async function perform(fn){
  try{await fn();}catch(error){
   app.toast(error.message||'操作未完成');
   if(error.code===409&&app.v===v)try{await app.refresh();}catch{app.toast('无法读取最新数据，请检查连接。');}
  }
 }
 const pickDay=async(day,restore=false)=>{
  if(!validDay(day))throw Error('日期超出范围，请使用 1900 至 2199 年的日期。');
  const old=v.date;
  v.date=day;state.group='pending';state.quickDay='';
  try{await app.refresh();}catch(error){if(app.v===v)v.date=old;throw error;}
  if(restore)desk.querySelector('.strategy-views [data-sv-day][aria-pressed=true]')?.focus({preventScroll:true});
 };
 const relocate=(id,from,to)=>execute(moveActions(s,v,id,from,to));
 function openMove(t,from){
  const scheduled=m.s.activeSlots.filter(x=>x.day===from&&x.target===t.id);
  const planned=s.commitments.some(c=>c.active&&c.unit==='day'&&c.target===t.id&&c.first===from);
  const text=planned||scheduled.length?`移动 ${fmt(from)} 的${[planned?'日计划':'',scheduled.length?scheduled.length+' 个时段':''].filter(Boolean).join('和')}，截止日期保持不变。`:'加入所选日期的日计划，保留原截止日。';
  app.editor.show('调整计划日期',`<strong>${h(t.title)}</strong><p class="small muted">${text}</p>`+
    label('新日期',`<input type="date" name="day" value="${shift(m.day,1)}" min="1900-01-01" max="2199-12-31" required>`),
    async values=>{if(values.day===from)throw Error('请选择不同的日期。');await relocate(t.id,from,values.day);},'确认调整');
 }
 function openMenu(b,t){
  if(menu.matches(':popover-open'))menu.hidePopover();
  opener=b;
  menu.innerHTML=menuContent(t,m);
  menu.showPopover();
  const r=b.getBoundingClientRect(),w=menu.offsetWidth,height=menu.offsetHeight;
  menu.style.left=Math.max(8,Math.min(r.right-w,innerWidth-w-8))+'px';
  menu.style.top=Math.max(8,Math.min(r.bottom+4+height>innerHeight?r.top-height-4:r.bottom+4,innerHeight-height-8))+'px';
  menu.querySelector('[aria-checked=true]')?.focus({preventScroll:true});
 }
 const changeQuadrant=async(id,q)=>{
  await execute(quadrantActions(get(id),q));
  if(app.v===v)desk.querySelector(`.sv-tasks [data-sv-task="${CSS.escape(id)}"] [data-do="taskdialog"]`)?.focus({preventScroll:true});
 };
 const applyStage=(t,stage)=>{
  if(!Object.hasOwn(stages,stage)||stageOf(t)===stage)return;
  live();return changeStage(app,t,stage,s.version);
 };
 function setScope(id,hierarchy=false){
  const active=m.focused?.id===id;
  return redraw({project:!active&&!hierarchy?id:'',hierarchy:!active&&hierarchy?id:'',group:'pending',quickParent:null});
 }
 async function action(b){
  const {sv,id,value}=b.dataset,t=get(id);
  switch(sv){
   case 'date':return pickDay(id);
   case 'tab':return redraw({group:id});
   case 'mode':return redraw({mode:id});
   case 'filter':return filters(app,m,redraw);
   case 'clear':return redraw({project:'',duration:'',mark:'',hierarchy:'',quickParent:null});
   case 'projectFilter':return redraw({projectFilter:id,evidence:''});
   case 'toggle':return applyStage(t,t.state==='done'?'open':'done');
   case 'menu':return openMenu(b,t);
   case 'trash':return app.trashTask(id);
   case 'stage':return applyStage(t,value);
   case 'move':return openMove(t,opener?.closest('[data-sv-task]')?.dataset.from||m.day);
   case 'quadrant':return changeQuadrant(id,Number(value));
   case 'scope':return setScope(id);
   case 'hierarchy':return setScope(id,true);
   case 'select':return redraw({evidence:state.evidence===id?'':id});
   case 'sort':return redraw({sort:m.config.sort==='due'?'plan':'due',explicitSort:true});
   case 'focus':return redraw({zen:!state.zen});
   case 'expand':return redraw({expanded:!state.expanded});
   case 'gap':return gapDialog(app,m,+id,+value);
   case 'quick':{
    const form=one('[data-sv-quick]');form.elements.quadrant.value=id;state.quickQuadrant=id;
    form.elements.title.focus();break;
   }
  }
 }
 root.addEventListener('click',e=>{
  const b=e.target.closest('button');
  if(!b)return;
  if(menu.contains(b)&&menu.matches(':popover-open'))menu.hidePopover();
  if(b.dataset.sv)perform(()=>action(b));
 });
 root.addEventListener('desk:sorted',e=>{
  if(e.detail.key==='projects')state.explicitSort=false;
 });
 const quick=one('[data-sv-quick]');
 quick.oninput=quick.onchange=()=>{
  state.draft=quick.elements.title.value;
  state.quickParent=quick.elements.parent.value;
  state.quickDay=quick.elements.day?.value||'';
  state.quickQuadrant=quick.elements.quadrant?.value;
 };
 quick.onsubmit=event=>{
  event.preventDefault();
  perform(async()=>{
   const values=Object.fromEntries(new FormData(quick));
   const date=values.day||m.day;
   const actions=quickActions({title:values.title,parent:values.parent,day:date,quadrant:values.quadrant?Number(values.quadrant):undefined});
   const prior={...state};
   Object.assign(state,{draft:'',group:'pending'});
   quick.querySelector('[type=submit]').disabled=true;
   try{
    await execute(actions);
    if(app.v===v)desk.querySelector('[data-sv-quick] [name=title]')?.focus({preventScroll:true});
   }catch(error){Object.assign(state,prior);quick.querySelector('[type=submit]').disabled=false;throw error;}
  });
 };
 function highlight(target){
  const r=target?.closest?.('[data-sv-task],[data-sv-project]');
  const pid=r?.dataset.svProject||r?.dataset.owner;
  for(const el of root.querySelectorAll('[data-sv-project]'))el.classList.toggle('sv-linked',!!pid&&pid===el.dataset.svProject);
  const lane=target?.closest?.('[data-sv-lane]');
  const caption=one('[data-sv-hover]'),normal=one('[data-sv-caption]');
  if(caption&&normal){
   caption.hidden=!lane;normal.hidden=!!lane;
   if(lane)caption.textContent=lane.title;
  }
  const q=target?.closest?.('[data-sv-dropquad]');
  for(const box of root.querySelectorAll('[data-sv-dropquad]')){
   const col=q===box?r?.dataset.deadline:null;
   if(col!==undefined&&col!==null&&Number(col)>=0)box.style.setProperty('--sv-hot',col);else box.style.removeProperty('--sv-hot');
   box.classList.toggle('sv-hot',box.style.getPropertyValue('--sv-hot')!=='');
  }
 }
 root.onpointerover=e=>highlight(e.target);
 root.onpointerleave=()=>highlight(null);
 root.addEventListener('focusin',e=>highlight(e.target));
 root.onkeydown=e=>{
  if(e.isComposing||e.target.closest('select,input,textarea'))return;
  if(menu.contains(e.target)){
   if(e.key==='Escape'){e.preventDefault();menu.hidePopover();opener?.focus();return;}
   if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){
    e.preventDefault();const buttons=[...menu.querySelectorAll('button')],i=buttons.indexOf(document.activeElement);
    buttons[e.key==='Home'?0:e.key==='End'?buttons.length-1:(i+(e.key==='ArrowUp'?-1:1)+buttons.length)%buttons.length]?.focus();
   }
   return;
  }
  if(e.key==='Escape'){
   if(state.zen)redraw({zen:false});else if(m.focused)setScope(m.focused.id);
   return;
  }
  const dir={ArrowLeft:-1,ArrowRight:1,ArrowUp:-2,ArrowDown:2}[e.key];
  if(!dir)return;
  if(e.target.closest('[data-sv-day]')&&Math.abs(dir)===1){
   e.preventDefault();perform(()=>pickDay(shift(e.target.closest('[data-sv-day]').dataset.id,dir),true));return;
  }
  const lane=e.target.closest('[data-sv-lane]');
  if(lane&&Math.abs(dir)===2){
   e.preventDefault();const lanes=[...root.querySelectorAll('[data-sv-lane]')];
   lanes[(lanes.indexOf(lane)+Math.sign(dir)+lanes.length)%lanes.length]?.focus();return;
  }
  const row=e.target.closest('[data-sv-task][draggable=true]');
  if(!row)return;
  const id=row.dataset.svTask,q=quadrantOf(get(id));
  if(e.altKey&&e.shiftKey&&!m.timeline){
   e.preventDefault();const next=q+dir;
   if(next>=0&&next<4&&(Math.abs(dir)===2||Math.floor(q/2)===Math.floor(next/2)))perform(()=>changeQuadrant(id,next));
  }else if(e.shiftKey&&!e.altKey&&Math.abs(dir)===1){
   e.preventDefault();perform(()=>relocate(id,row.dataset.from,shift(row.dataset.from,dir)));
  }
 };
 const zoneFor=(target,item)=>{
  if(!item||!active(get(item.id)))return null;
  const zone=target.closest('[data-sv-dropquad],[data-sv-day]');
  if(!zone||zone.disabled||!root.contains(zone))return null;
  if(zone.hasAttribute('data-sv-dropquad')&&+zone.dataset.svDropquad===quadrantOf(get(item.id)))return null;
  return zone;
 };
 const acceptZone=(zone,{id,from})=>perform(()=>zone.hasAttribute('data-sv-day')?
   relocate(id,from,zone.dataset.id):changeQuadrant(id,+zone.dataset.svDropquad));
 const dropZone=e=>zoneFor(e.target,drag);
 root.addEventListener('desk:offer-drop',e=>{
  const {source,target}=e.detail;
  if(!source.dataset.svTask)return;
  const item={id:source.dataset.svTask,from:source.dataset.from};
  const zone=zoneFor(target,item);
  if(zone)Object.assign(e.detail,{zone,accept:()=>acceptZone(zone,item)});
 });
 const clearDrop=()=>root.querySelectorAll('.sv-drop').forEach(n=>n.classList.remove('sv-drop'));
 root.ondragstart=e=>{
  const row=e.target.closest('[data-sv-task][draggable=true]');
  if(!row||!e.dataTransfer||!active(get(row.dataset.svTask)))return;
  drag={id:row.dataset.svTask,from:row.dataset.from};
  e.dataTransfer.effectAllowed='move';
  e.dataTransfer.setData('application/x-workbench-task',drag.id);
 };
 root.ondragover=e=>{
  const zone=dropZone(e);if(!zone)return;
  e.preventDefault();clearDrop();zone.classList.add('sv-drop');
 };
 root.ondragend=()=>{clearDrop();drag='';};
 root.ondrop=e=>{
  const zone=dropZone(e);if(!zone)return;
  e.preventDefault();clearDrop();const {id,from}=drag;drag='';
  acceptZone(zone,{id,from});
 };
}
