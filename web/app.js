import {stageOf} from './task-state.js';
import {bindDeskDrag} from './desk-drag.js';
import {stagePicker,closeStagePicker,changeStage} from './stage-picker.js';
import {chooseHome,rememberHome,loadHome,quickPanel,sourceMode} from './home-modes.js';
import {bindLayoutNavigation,closeMobileRail,openLayoutMenu} from './layout-navigation.js';
import {bindDeskSort} from './desk-sort.js';
import {bindThemeEntry} from './theme-entry.js';
import {trashTask,restoreTask} from './task-trash.js';
import {bindAtlasHome} from './atlas-home.js';
import {taskDialog} from './task-actions.js';
import {readCalendar,calendarAction,bindCalendarSession} from './google-calendar.js';
import {bindConnections} from './connections.js';
import {bindToday} from './today.js';
import {bindProjectContext} from './project-context.js';
import {index,shift,monday,fmt,stamp,I,btn,h,labels,mono} from './ui.js';
import {syncLook,look,toggleNav,palette} from './studio.js';
import {isFolio,fetchFolio,folioPage,bindFolio} from './folio.js';
import {screen,shell} from './screens.js';
import {editors} from './editors.js';
import {assistant} from './assistant.js';
import {bindLibrary} from './library.js';
import {bindPlanner} from './planner.js';
import {applyChanges} from './changes.js';
import {customize} from './workspace.js';
import {drawer,insight,milestoneEditor} from './inspect.js';
import {portfolioAction,bindTaskTools} from './portfolio.js';
const desk=document.querySelector('#desk'),msg=document.querySelector('#toast'),dlg=document.querySelector('#modal');
let token,events,toastId,toastSource,serial=0,workspaceId,workspacePane;
const homeStates=new Map();
const app={v:{},s:null,offline:false,api,toast,navigate,refresh,refreshCalendar,execute,render};
app.trashTask=id=>trashTask(app,id);
app.openTask=id=>{app.drawer.close(false);return taskDialog(app,id)};
app.editor=editors(app);app.ai=assistant(app);app.drawer=drawer(app);
const views=new Map();
function toast(t,source){toastSource=source;msg.textContent=t;msg.hidden=false;clearTimeout(toastId);toastId=setTimeout(()=>msg.hidden=true,3600)}
function navigate(id){if(location.hash.slice(1)===id)route();else location.hash=id}
async function enterLayout(mode){
  // A menu action on a full page needs the original controls after render.
  history.pushState(null,'','#home/'+mode);
  await route();
}
async function session(){
  if(location.pathname==='/workspace-pane.html'&&(window.parent!==window.top||window.frameElement?.id!=='workspace-pane')){
    throw Error('请从工作台打开个人库。');
  }
  const r=await fetch('/api/session',{headers:{'x-desk-client':'web'}});
  if(!r.ok)throw Error('本机会话不可用，请刷新工作台');const j=await r.json();token=j.csrf;workspaceId=j.workspace;
  if(!workspacePane&&j.demo===false&&location.pathname==='/workspace-pane.html'&&window.parent!==window){
    const {mountWorkspacePane}=await import('./workspace-pane.js');
    workspacePane=await mountWorkspacePane(route);
  }
}
async function api(path,method='GET',data,retry=true){
  const r=await fetch('/api'+path,{method,headers:{'Content-Type':'application/json','x-desk-token':token},body:data?JSON.stringify(data):undefined}).catch(()=>{throw Error('本机服务未连接，变更尚未确认。保留当前输入并重试。')});
  if(r.status===401&&retry){await session();return api(path,method,data,false)}
  const obj=await r.json();if(!r.ok){const e=Error(obj.error||'请求失败');e.code=r.status;e.data=obj;throw e}return obj;
}
async function execute(actions,base=app.s.version){
  const send=batch=>api('/command','POST',{base,actions:batch,requestId:crypto.randomUUID()});
  let r;
  try{r=await send(actions)}
  catch(err){
    if(!err.data?.restoring||actions.length!==1||!window.confirm(err.message+'。仍要恢复并允许这些安排重叠吗？'))throw err;
    r=await send([{...actions[0],allowOverlap:true}]);
  }
  await refresh();toast('已保存');return r;
}
function route(){
  const origin=app.v.name;
  const homeCalendar=origin==='home'&&!app.v.gShowTitle?app.v.google:null;
  if(origin==='home'&&app.v.id){
    const {homeMode,daily,google,gShowTitle,gReload,...previous}=app.v;
    const draft=desk.querySelector('#quick input[name=title]')?.value||'';
    homeStates.set(app.v.id,{...previous,scroll:window.scrollY,draft});
  }
  app.drawer.close(false);
  if(app.v.name)views.set(app.v.name,{project:app.v.project,filter:app.v.filter,tab:app.v.tab,
    sort:app.v.sort,scroll:window.scrollY,query:app.v.query,limit:app.v.limit,
    window:app.v.window,view:app.v.view,useTimeline:app.v.useTimeline,lineDate:app.v.lineDate});
  const [page,key]=location.hash.slice(1).split('/');
  // An assistant bookmark opens the same panel as the personal task page.
  // The workbench itself remains mounted in the outer window.
  const assistantEntry=workspacePane&&page==='assistant';
  if(assistantEntry)history.replaceState(null,'','#tasks');
  const name=assistantEntry?'tasks':page||'home',id=name==='home'&&key!=='classic'?chooseHome(workspaceId,key):key;
  if(name==='home'&&key&&id===key&&!workspacePane)rememberHome(workspaceId,id);
  const selected=app.v.date,previousHome=homeStates.get(id);
  const source=origin==='home'?app.v.id:app.v.sourceMode;
  const calendar=name==='calendar'&&origin==='calendar'?app.v:{};
  const tab=name==='calendar'&&['planner','month'].includes(id)?id:'';
  app.v={...calendar,name,id,date:selected||app.s?.today,tab,project:'',filter:''};
  if(name!=='home'){
    const saved=history.state?.deskSource;
    app.v.sourceMode=chooseHome(workspaceId,workspacePane?.mode||(saved?.workspace===workspaceId?saved.mode:source));
    history.replaceState({...history.state,deskSource:{workspace:workspaceId,mode:app.v.sourceMode}},'');
  }
  if(name==='home'){
    if(previousHome)Object.assign(app.v,previousHome);
    if(selected)app.v.date=selected;
    if(id!=='classic')app.v.google=homeCalendar;
  }
  const previous=views.get(app.v.name);
  if(origin==='item'&&previous&&['tasks','projects','records','feedback'].includes(name))Object.assign(app.v,previous);
  closeMobileRail();
  if(dlg.open)dlg.close();
  if(name==='settings'||window.innerWidth<950&&name!=='assistant')app.ai.close();
  window.scrollTo(0,0);
  const current=app.v;
  return refresh().then(()=>{
    if(current!==app.v)return;
    if(current.scroll)window.scrollTo(0,current.scroll);
    if(current.draft&&desk.querySelector('#quick input[name=title]')){
      desk.querySelector('#quick input[name=title]').value=current.draft;current.draft='';
    }
    if(page==='assistant')app.ai.open()
  }).catch(fault)
}
function fault(e){toast(e.message);if(!app.s)desk.innerHTML='<p class="loading">'+h(e.message)+'</p>'}
async function refresh(){
 const ticket=++serial,v=app.v;
 const previous=app.s;
 const date=v.date||previous?.today;
 let data;
 if(previous){
   const params=new URLSearchParams({after:previous.version,workspace:previous.workspace,day:date,seq:previous.history[0]?.seq||0});
   try{data=applyChanges(previous,await api('/changes?'+params))}
   catch(e){if(e.code!==404)throw e}
 }
 if(ticket!==serial)return;
 if(!data)data=await api('/state'+(date?'?day='+date:''));
 if(ticket!==serial)return;
 if(!v.date)v.date=data.today;
 if(v.name==='home'&&v.id!=='classic'&&!v.homeMode){
    try{v.homeMode=await loadHome(v.id)}
    catch{
      if(ticket!==serial)return;
      v.id='atlas';v.homeMode=await loadHome('atlas');toast('所选排版未载入，先显示总台。');
    }
    if(ticket!==serial||v!==app.v)return;
 }
 const home=v.name==='home'||v.name==='assistant';
 const report=v.name==='review'||home?await api('/report?unit='+(home?'day':v.tab||'day')+'&day='+v.date):null;
 const settings=v.name==='settings'?await Promise.all([api('/paths'),api('/devices').then(d=>d.devices)]):null;
 if(ticket!==serial)return;
 if(isFolio(v)){
   const model=await fetchFolio(app,v,data);
   if(ticket!==serial)return;
   if(!model||model.version!==data.version)return refresh();
   if(v.name==='trash')model.deskState=data;
   v.folio=model;
 }
 if(report&&report.cutoff!==data.version)return refresh();
 app.s=index(data);
 if(home)v.daily=report;
 if(v.name==='review')v.report=report;
 if(settings)[v.paths,v.devices]=settings;
 if(hasCalendar(v)||calendarPanel())refreshCalendar().catch(fault);
 const old=desk.querySelector('#quick input'),prior=desk.dataset.home===v.id?old?.value:null,focused=old&&old===document.activeElement;
 const sections=[...desk.querySelectorAll('[data-section]')].map(el=>[el.dataset.section,el.open]);
 render();
 if(ticket!==serial)return;
 if(prior&&desk.querySelector('#quick input'))desk.querySelector('#quick input').value=prior;
 if(focused)desk.querySelector('#quick input')?.focus({preventScroll:true});
 for(const [name,open] of sections){const el=desk.querySelector('[data-section="'+name+'"]');if(el)el.open=open}
 if(v.name==='item'&&desk.querySelector('#note-preview')){
   try{const doc=await api('/bodies/'+v.id);if(ticket===serial)desk.querySelector('#note-preview').textContent=doc.text||'还没有正文。可在这里编辑，或通过 Obsidian 打开。'}
   catch(e){if(ticket===serial)desk.querySelector('#note-preview').textContent=e.message}
 }
}
function hasCalendar(v){return v.name==='calendar'||v.name==='home'&&v.id!=='classic'}
function calendarPanel(){return dlg.open&&dlg.querySelector('.quick-panel .qp-agenda')}
// Route and local writes render immediately. Only the explicit calendar
// command waits for its own result, independent of unrelated local changes.
async function refreshCalendar(force=false){
 const {v,s}=app,date=v.date;
 if(force&&toastSource==='calendar'){clearTimeout(toastId);msg.hidden=true}
 v.gReload=force;
 const request=readCalendar(app,v,s),current=v.google;
 if(force)redrawCalendar();
 const result=await request;
 if(v!==app.v||current!==v.google||v.date!==date||s.workspace!==app.s.workspace)return;
 v.google=result;
 if(current!==result)redrawCalendar();
 return result;
}
function redrawCalendar(){
 const popup=calendarPanel();
 if(popup)popup.dispatchEvent(new Event('desk:calendar',{bubbles:true}));
 if(!hasCalendar(app.v))return;
 const quick='#quick input[name=title]',q=desk.querySelector(quick),prior=q?.value;
 const field=desk.querySelector('main input:focus,main select:focus,main textarea:focus,main [contenteditable=true]:focus');
 const label=field?.getAttribute('aria-label');
 const selector=field&&field===q?quick:field?.id?'#'+CSS.escape(field.id):
   label?'main '+field.localName+'[aria-label="'+CSS.escape(label)+'"]':'';
 if(field&&(!selector||field.isContentEditable)){
   const current=app.v;
   field.addEventListener('blur',()=>setTimeout(()=>{if(current===app.v)redrawCalendar()},75),{once:true});
   return;
 }
 const start=field?.selectionStart,end=field?.selectionEnd;
 render();
 const next=desk.querySelector(quick);
 if(next&&prior)next.value=prior;
 const restored=selector&&desk.querySelector(selector);
 if(restored){
   restored.value=field.value;
   restored.focus({preventScroll:true});
   if(start!=null)restored.setSelectionRange(start,end);
 }
}
function render(){
 closeStagePicker();
 const {s,v}=app;
 syncLook(s);
 desk.innerHTML=shell(s,v,isFolio(v)?folioPage(v.folio,v):screen(s,v),app.offline);
 bindThemeEntry(s);
 if(!workspacePane)bindLayoutNavigation(desk,s,sourceMode(s,v),v);
 if(isFolio(v))bindFolio(app,desk,v.folio);
 document.body.dataset.screen=v.name;
 if(v.name==='settings')bindConnections(app,desk);
 if(v.name==='calendar'&&v.tab==='planner')bindPlanner(app,desk);
 if(v.name==='records'&&v.id==='cards')bindLibrary(app,desk);
 if(v.name==='item')bindProjectContext(app,desk);
 if(v.name==='home'&&v.homeMode){
   desk.dataset.home=v.id;
   const pane=desk.querySelector('main > :first-child');if(pane)pane.dataset.homeMode=v.id;
   v.homeMode.bind(app,desk);
   bindDeskDrag(app,desk.querySelector('main'));
   bindDeskSort(app,desk);
 }else if(v.name==='home'&&v.id==='atlas')bindAtlasHome(app,desk);
 else if(v.name==='home'||v.name==='assistant')bindToday(app,desk);
 if(v.name!=='home')delete desk.dataset.home;
 app.drawer.sync();
 workspacePane?.rendered(s,v);
 app.ai.draw();
 if(s.busy){
  const t=desk.querySelector('.topline');
  t.insertAdjacentHTML('beforeend',btn('timer','<span class="timer-time"></span><span class="timer-item">'+h(s.map.get(s.busy.target)?.details.private?'私密反馈':s.map.get(s.busy.target)?.title)+'</span>','stop','tag running',s.busy.target,'aria-label="结束计时"'));
  clockTick()
 }
 const quick=desk.querySelector('#quick');
 if(quick){
  quick.onchange=()=>{
    v.quickKind=quick.elements.kind.value;v.quickProject=quick.elements.context.value;
    quick.elements.title.placeholder=v.quickKind==='task'?'添加任务':'记录'+labels[v.quickKind]+(v.quickKind==='feedback'?'（默认私密）':'');
  };
  quick.onchange();
  quick.onsubmit=async e=>{
  e.preventDefault();const title=quick.querySelector('input').value.trim();if(!title)return;
  const {kind,context}=Object.fromEntries(new FormData(quick)),day=v.date;
  const actions=kind==='task'?[{op:'create',kind,title,parent:context||null},{op:'commit',id:'$0',unit:'day',day}]
   :[{op:'create',kind,title,links:context?[context]:[],details:kind==='feedback'?{received:day,private:true}:{on:day}}];
  const current=()=>app.v===v&&v.date===day?desk.querySelector('#quick'):null;
  quick.querySelector('input').value='';
  let saved;
  try{saved=await execute(actions,s.version)}catch(err){
    const fields=current()?.elements;
    if(fields&&fields.kind.value===kind&&fields.context.value===context&&!fields.title.value)fields.title.value=title;
    fault(err);return
  }
  current()?.dispatchEvent(new CustomEvent('desk:captured',{detail:{kind,id:saved.result[0].id}}));
 };
 }
 if(v.name==='tasks')bindTaskTools(app,desk);
 const jump=desk.querySelector('#date-jump');if(jump)jump.onchange=e=>{if(e.target.value){v.date=e.target.value;refresh().catch(fault)}};
}
function step(d,n,mode){
 if(mode==='month'){const t=new Date(d.slice(0,7)+'-01');t.setUTCMonth(t.getUTCMonth()+n);return t.toISOString().slice(0,10)}
 return shift(d,n*(['week','planner'].includes(mode)?7:1))
}
document.addEventListener('click',async e=>{
 if(e.target.closest('#rail a, #rail button'))closeMobileRail();
 const b=e.target.closest('[data-do]');if(!b){
   if(e.target.closest('a')&&dlg.open)dlg.close();
   return
 }
 const {do:type,id}=b.dataset,{s,v}=app;
 try{
  if(type==='trashtask')return trashTask(app,id);
  if(type==='restoretask')return await restoreTask(app,id);
  if(type==='stage-picker'){e.preventDefault();return stagePicker(app,b,id)}
  if(type==='taskdialog'){e.preventDefault();app.openTask(id);if(b.dataset.openStage==='1')dlg.querySelector('#task-actions [data-ta=menu]')?.click();return}
  if(type==='quick-panel'){app.drawer.close(false);return quickPanel(app,id)}
  if(type==='dismiss'){dlg.close();return}
  if(type==='nav')return toggleNav(app);
  if(type==='layout-menu')return openLayoutMenu(app,sourceMode(s,v),enterLayout,workspacePane);
  if(type.startsWith('g-'))return await calendarAction(app,type);
  if(type==='appearance')return workspacePane?workspacePane.appearance():look(app);
  if(type==='search')return await palette(app);
  if(type==='layout'){customize(app);return}
  if(type==='project-view'){v.useTimeline=id==='line';render();return}
  if(['saveview','restoreview','forgetview','clearview','clearquery','bulk','loadmore','prior-range','later-range','goto-range'].includes(type))return portfolioAction(app,type,id);
  if(type==='taskgroup'){v.taskGroup=id;render();return}
  if(type==='focusmode'){v.focus=!v.focus;render();return}
  if(['peek','hidepeek','peekback','peekreload'].includes(type)){app.drawer.handle(type,id);return}
  if(type==='insight')return await insight(app,id);
  if(['msadd','msedit','msaccept'].includes(type))return milestoneEditor(app,type,id,b);
  if(type==='tab'){
    if(v.name==='calendar')return navigate(id==='week'?'calendar':'calendar/'+id);
    v.tab=id;return await refresh()
  }
  if(['date','prev','next','today'].includes(type)){
    v.date=type==='date'?id:type==='today'?s.today:step(v.date,type==='prev'?-1:1,v.name==='calendar'?v.tab==='planner'&&v.planMode==='day'?'day':v.tab||'week':v.name==='review'?v.tab||'day':'day');
    return await refresh()
  }
  if(['chat','chatitem','newchat','approve','reject','closechat','unref','example'].includes(type)){
    if(type==='chat'||type==='chatitem')app.drawer.close(false);
    closeMobileRail();return await app.ai.handle(type,id)
  }
  await app.editor.action(type,id,b)
 }catch(err){fault(err);if(err.code===409)refresh().catch(fault)}
});
document.addEventListener('keydown',e=>{
 if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'&&!dlg.open){e.preventDefault();palette(app).catch(fault)}
 if(e.key==='Escape'&&!document.querySelector('dialog[open]')){closeMobileRail();app.ai.close();app.drawer.close()}
});
for(const query of ['(max-width:950px)','(max-width:1120px)']){
  matchMedia(query).addEventListener('change',()=>{
    closeMobileRail();
    if(app.s)syncLook(app.s);
  });
}
desk.ondragstart=e=>{const el=e.target.closest('[data-drag]');if(el)e.dataTransfer.setData('application/x-desk',el.dataset.drag)};
desk.addEventListener('change',async e=>{
 const k=e.target.dataset.cell;if(!k)return;
 const item=app.s.map.get(e.target.closest('[data-task]').dataset.task),value=e.target.value;
 if(k==='state'){try{await changeStage(app,item,value)}catch(error){fault(error);await refresh()}return}
 const a={op:k==='state'?'state':'update',id:item.id,rev:item.rev,[k]:k==='priority'?Number(value):value||null};
 try{await execute([a])}catch(error){fault(error);await refresh()}
});
desk.ondragover=e=>{if(e.target.closest('[data-lane]'))e.preventDefault()};
desk.ondrop=async e=>{
 const lane=e.target.closest('[data-lane]'),id=e.dataTransfer.getData('application/x-desk');if(!lane||!id)return;e.preventDefault();
 const t=app.s.map.get(id);if(!t||stageOf(t)===lane.dataset.lane)return;
 try{await changeStage(app,t,lane.dataset.lane)}catch(err){fault(err)}
};
window.addEventListener('hashchange',route);
async function connect(renew=true){
 events?.close();if(renew)await session();
 events=new EventSource('/api/events');
 events.addEventListener('change',e=>{if(app.offline||Number(e.data)!==app.s?.version){app.offline=false;refresh().catch(fault)}});
 events.addEventListener('proposals',()=>refresh().catch(fault));
 events.onerror=()=>{
   if(app.offline)return;
   app.offline=true;
   if(app.v.google)refreshCalendar(true).catch(fault);
   const label=document.querySelector('.sync');
   if(label){
     label.classList.add('bad');
     label.title='本机连接中断';
     label.replaceChildren(document.createElement('b'),label.title);
   }
 };
}
function checkCalendar(){
 if(app.offline){connect().then(refresh).catch(fault);return}
 if(document.hidden||!app.s)return;
 const old=app.s.today;
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:app.s.zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts().map(x=>[x.type,x.value]));
 const day=[parts.year,parts.month,parts.day].join('-');
 if(isFolio(app.v)&&old===day&&app.v.folio?.now&&!dlg.open&&
    !document.querySelector(':is(#folio,#panorama) :is(input,select,textarea):focus')&&
    app.v.folio.now.slice(0,16)!==new Date().toISOString().slice(0,16)){refresh().catch(fault);return}
 if(old!==day){
   if(app.v.date===old)app.v.date=day;
   refresh().catch(fault);return;
 }
 if(hasCalendar(app.v)&&['live','failed'].includes(app.v.google?.mode)&&Date.now()-app.v.google.received>300000&&!dlg.open&&!document.querySelector('main input:focus,main select:focus'))refreshCalendar(true).catch(fault);
}
window.addEventListener('focus',checkCalendar);
function clockTick(){
 const timers=desk.querySelectorAll('.timer-time');
 if(!timers.length||!app.s?.busy)return;
 const seconds=Math.max(0,Math.floor((Date.now()-Date.parse(app.s.busy.start_at))/1000));
 for(const el of timers)el.textContent=[Math.floor(seconds/3600),Math.floor(seconds%3600/60),seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
}
setInterval(clockTick,1000);
setInterval(checkCalendar,60000);
if(location.pathname==='/workspace-pane.html'&&window.parent===window){
  location.replace('/'+location.hash);
}else{
  try{await session();bindCalendarSession(app);await route();await connect(false)}catch(e){fault(e)}
}

import {bindNoteHints} from './workspace-remarks.js';
bindNoteHints(el=>{
  if(!app.s||el.closest('input,textarea,select,[contenteditable=true],[role=menu],[data-do=stage-picker],[data-do=timer],[data-do=taskmenu],[data-do=toggle],[data-do=trashtask],[data-do=peek]'))return;
  const anchor=el.closest('[data-desk-slot],[data-desk-task],[data-desk-row],[data-item],[data-drag],[data-task],[data-note-for],[data-temporary]');
  if(!anchor||anchor.hasAttribute('data-google-readonly'))return;
  const a=anchor.dataset;
  const slot=a.deskSlot&&app.s.slots.find(x=>x.id===a.deskSlot);
  const id=slot?.target||a.deskTask||a.deskRow||a.item||a.drag||a.task||a.noteFor||(anchor.hasAttribute('data-temporary')&&app.s.busy?.target);
  const t=app.s.map.get(id);
  if(!t||t.details.private||t.details.trashedAt||(!slot&&t.kind!=='task'))return;
  return {anchor,title:t.title,note:t.details.summary||t.details.criterion||''};
});
