import {stageOf} from './task-state.js';
import {bindDeskDrag} from './desk-drag.js';
import {stagePicker,closeStagePicker,changeStage} from './stage-picker.js';
import {chooseHome,rememberHome,loadHome,quickPanel,sourceMode} from './home-modes.js';
import {bindLayoutNavigation,closeMobileRail,openLayoutMenu} from './layout-navigation.js';
import {bindDeskSort} from './desk-sort.js';
import {bindProjectOrder} from './project-order.js';
import {bindProjectPriority} from './project-priority.js';
import {bindThemeEntry} from './theme-entry.js';
import {trashTask,restoreTask} from './task-trash.js';
import {bindAtlasHome} from './atlas-home.js';
import {taskDialog} from './task-actions.js';
import {readCalendar,calendarAction,bindCalendarSession,calendarBar,calendarTitles} from './google-calendar.js';
import {calendarAutoSync,sendWithRestoreCheck} from './calendar-sync.js';
import {bindToday} from './today.js';
import {bindProjectContext} from './project-context.js';
import {bindProjectTasks,openProjectRelations} from './project-tasks.js';
import {projectModel} from './project-model.js';
import {editTaskResult} from './task-result.js';
import {justCompleted} from './project-progress.js';
import {bindProjectFollowups} from './project-followups.js';
import {index,shift,monday,fmt,stamp,I,btn,h,labels,mono} from './ui.js';
import {syncLook,look,toggleNav,palette} from './studio.js';
import {isFolio,fetchFolio,folioPage,bindFolio} from './folio.js';
import {folioRoute,openFolioAssistant} from './app-edition.js';
import {apiRoot,isExample,sessionRejected,singleSession} from './desk-endpoint.js';
import {observeDesk} from './desk-events.js';
import {fetchPanorama,incompletePanorama,panoramaPage,bindPanorama,capturePanorama,restorePanorama} from './panorama.js';
import {bindFitnessPage,editTraining,isWorkout} from './fitness.js';
import {bindSettingsPage} from './settings-page.js';
import {screen,shell,bindCalendarSummary,bindReview,bindFeedback} from './screens.js';
import {editors} from './editors.js';
import {assistant} from './assistant.js';
import {bindLibrary,libraryNote} from './library.js';
import {bindPlanner,bindWeeklyGrid,calendarList,calendarSpan,openCalendarSlot} from './planner.js';
import {watchScheduleWindow} from './schedule-picker.js';
import {applyChanges} from './changes.js';
import {customize,selectProjectMode,setProjectPage} from './workspace.js';
import {drawer,insight,milestoneEditor} from './inspect.js';
import {portfolioAction,bindProjectSearch} from './portfolio.js';
import {bindTaskTools,captureTaskFocus,advanceTaskTimes} from './task-hub.js';
import {bindGoalPage,captureGoalReading,restoreGoalReading} from './goal-hub.js';
import {goalAction} from './goal-actions.js';
const desk=document.querySelector('#desk'),msg=document.querySelector('#toast'),dlg=document.querySelector('#modal');
// Keep the chosen API, session and change stream together for the lifetime
// of the page. Switching workspaces starts a new document.
const endpoint=apiRoot(),example=isExample();
let token,events,toastId,toastSource,serial=0,workspaceId,workspacePane;
const homeStates=new Map();
const app={v:{},s:null,offline:false,api,toast,navigate,openGoalPage,openLibrary,refresh,refreshCalendar,execute,render};
app.calendarView=(kind,id)=>changeCalendarView(kind,id);
app.trashTask=id=>trashTask(app,id);
app.openTask=id=>{app.drawer.close(false);return taskDialog(app,id)};
app.editor=editors(app);app.ai=assistant(app);app.drawer=drawer(app);
const views=new Map();
function toast(t,source){toastSource=source;msg.textContent=t;msg.hidden=false;clearTimeout(toastId);toastId=setTimeout(()=>msg.hidden=true,3600)}
function navigate(id){if(location.hash.slice(1)===id)route();else location.hash=id}
// Only a fixed section travels outside the workspace. Selections, drafts
// and their source record IDs stay in this document.
let libraryJump,calendarJump,reviewJump;
function openLibrary(id,{source=false}={}){
  const item=app.s?.map.get(id);
  if(!item||!['note','book','life'].includes(item.kind)||item.archived||item.details.private){
    toast('记录已变化，请重新选择。');return;
  }
  libraryJump={libraryTarget:id,librarySource:source};
  navigate('records/cards');
}
const panoramaView=v=>v.name==='panorama'||folioRoute==='folio'&&isFolio(v);
const viewKey=v=>panoramaView(v)?v.name+'/'+(v.id||''):v.name==='records'&&v.id==='cards'?'records/cards':v.name;
// Navigation remembers the controls, never a snapshot of the underlying records.
function panoramaReading(v){
  const {date,pnFocus,pnExpanded,pnSelected,pnQuery,pnScope,pnLimit}=v;
  return {date,pnFocus,pnExpanded,pnSelected,pnQuery,pnScope,pnLimit};
}
function fitnessReading(v){
  const {fitDate,fitDay,fitTab,fitFilter,fitFocus}=v;
  return {fitDate,fitDay,fitTab,fitFilter,fitFocus};
}
// The same book can occur several times in an activity list. A return
// position is identified by its row, not just the book's destination.
function reviewPosition(link){
  const section=link?.closest('[data-section]')?.dataset.section;
  for(const key of ['reading','time','training','task','version']){
    const attr='data-rv-'+key,entry=link?.closest('['+attr+']'),value=entry?.getAttribute(attr);
    if(value){
      const day=key==='time'&&entry.querySelector('time[datetime]')?.dateTime;
      const segment=day?':has(time[datetime="'+CSS.escape(day)+'"])':'';
      return {section,row:'['+attr+'="'+CSS.escape(value)+'"]'+segment};
    }
  }
  return {section,row:link?.closest('.rv-inspector')?'.rv-inspector':''};
}
function reviewReading(v,itemId){
  const root=desk.querySelector('.review-data');
  const sections=[...root?.querySelectorAll('details[data-section]')||[]].map(el=>[el.dataset.section,el.open]);
  return {itemId,tab:v.tab,date:v.date,panoramaBack:v.panoramaBack,reviewSelected:v.reviewSelected,sections,scroll:window.scrollY,
    queue:root?.querySelector('.rv-queue')?.scrollTop,
    ...(v.reviewPosition||reviewPosition(document.activeElement))};
}
function restoreReview(view,id){
  const area=desk.querySelector('.review-data');
  if(!area)return;
  const bySection=new Map([...area.querySelectorAll('details[data-section]')].map(el=>[el.dataset.section,el]));
  for(const [key,open] of view.sections||[]){
    const section=bySection.get(key);if(section)section.open=open;
  }
  const queue=area.querySelector('.rv-queue');
  if(queue&&view.queue)queue.scrollTop=view.queue;
  window.scrollTo(0,view.scroll);
  const match=id?'a[href="#item/'+CSS.escape(id)+'"]':'[data-do=review-calendar]';
  const parent=bySection.get(view.section)||area;
  const target=(view.row&&parent.querySelector(view.row+' '+match))||parent.querySelector(match);
  if(target?.getClientRects().length){
    target.focus({preventScroll:true});target.scrollIntoView({block:'nearest'});
  }
}
// Only the fixed section is a bookmark. Selection and all filters belong
// to this document's workspace, not to the URL, storage or shell messages.
const goalPage=tab=>tab==='targets'||tab==='plans'?'goals/'+tab:'goals';
let goalJump;
function openGoalPage(tab,id,section){
  const key=goalPage(tab),item=app.s?.map.get(id);
  if(key==='goals')return;
  if(!item||item.archived||item.details?.trashedAt||item.details?.private||
     !(item.kind==='goal'||tab==='plans'&&item.kind==='plan')){
    toast('目标或规划已变化，请重新选择。');return;
  }
  const byParent=tab==='plans'&&item.kind==='goal';
  goalJump={key,goalParent:byParent?id:'',goalSelected:byParent?'':id,section,single:tab==='targets'&&!section};
  return navigate(key);
}
function inlinePage(item){
  if(!item||item.archived||item.details.private||item.details.trashedAt)return '';
  if(item.kind==='goal')return 'goals/targets';
  return item.kind==='plan'?'goals/plans':'';
}
async function enterLayout(mode){
  // A menu action on a full page needs the original controls after render.
  history.pushState(null,'','#home/'+mode);
  await route();
}
const session=singleSession(async()=>{
  if(location.pathname==='/workspace-pane.html'&&(window.parent!==window.top||window.frameElement?.id!=='workspace-pane')){
    throw Error('请从工作台打开个人库。');
  }
  const r=await fetch(endpoint+'/session',{headers:{'x-desk-client':'web'},signal:AbortSignal.timeout(10000)})
    .catch(()=>{throw Error('本机会话不可用，请刷新工作台')});
  if(!r.ok)throw Error('本机会话不可用，请刷新工作台');
  const j=await r.json();
  if(!j.workspace||Boolean(j.example)!==example||workspaceId&&workspaceId!==j.workspace)
    throw Error('工作区已变化，请重新打开工作台。');
  token=j.csrf;
  if(!workspaceId)watchScheduleWindow(j.workspace,()=>{
    const {v}=app;
    if(v.name!=='calendar'||!app.s||v.applyingWindow)return;
    delete v.planWindow;
    redrawCalendar();
    dlg.querySelector('.pl-editor')?.dispatchEvent(new Event('desk:calendar'));
  });
  workspaceId=j.workspace;
  if(!workspacePane&&j.demo===false&&location.pathname==='/workspace-pane.html'&&window.parent!==window){
    const {mountWorkspacePane}=await import('./workspace-pane.js');
    workspacePane=await mountWorkspacePane(route,async()=>{
      if(!app.s||document.querySelector('dialog[open]')||desk.querySelector('textarea:focus,input:focus,[contenteditable=true]:focus'))return;
      try{
        await refresh();
        if(app.v.name==='calendar')await refreshCalendar(true);
      }catch(error){fault(error)}
    });
  }
});
async function api(path,method='GET',data,retry=true,signal){
  const timed=method==='GET'&&/^\/(?:state|changes|bodies|capabilities)(?:[/?]|$)/.test(path);
  const report=method==='GET'&&path.startsWith('/report?');
  const timeout=report?5000:timed?(path==='/capabilities'?20000:10000):0;
  const r=await fetch(endpoint+path,{method,headers:{'Content-Type':'application/json','x-desk-token':token},
    signal:timeout?AbortSignal.timeout(timeout):signal,
    body:data?JSON.stringify(data):undefined}).catch(()=>{throw Object.assign(Error(method==='GET'?'暂时无法读取本机数据，请重试。':'本机服务未连接，变更尚未确认。保留当前输入并重试。'),{code:0})});
  let obj;
  try{obj=await r.json()}
  catch(error){
    if(!report)throw error;
    throw Object.assign(Error('复盘数据暂时无法读取。'),{code:r.ok?0:r.status});
  }
  if(!r.ok){
    if(retry&&!signal?.aborted&&sessionRejected(r.status,obj)){await session();return api(path,method,data,false,signal)}
    const e=Error(obj.error||'请求失败');e.code=r.status;e.data=obj;throw e
  }
  return obj;
}
async function execute(actions,base=app.s.version){
  const send=batch=>api('/command','POST',{base,actions:batch,requestId:crypto.randomUUID()});
  const r=await sendWithRestoreCheck(app.s,app.v.google,actions,send);
  await refresh();
  const done=justCompleted(app.s,actions);
  if(done&&app.v.name!=='item'){
    toast('已完成');
    const add=document.createElement('button');
    add.type='button';add.className='tr-offer';
    add.textContent=done.details.resultRequired?'待补成果':'补充结果';
    add.dataset.do='task-result';add.dataset.id=done.id;
    add.title=done.title;msg.append(add);
  }else toast('已保存');
  return r;
}
function route(){
  const originView=app.v;
  const origin=originView.name;
  const openRecord=libraryJump,openDate=calendarJump,openReview=reviewJump;
  libraryJump=calendarJump=reviewJump=null;
  const revisiting=history.state?.deskSource?.workspace===workspaceId;
  const originItem=origin==='item'?app.s?.map.get(originView.id):null;
  const itemId=location.hash.startsWith('#item/')?location.hash.split('/')[1]:null;
  // Each list owns its filters and selected record. Following a parent
  // back to that record also restores the earlier project's breadcrumb.
  const returning=itemId&&originView.singleOrigin?.id===itemId?originView.singleOrigin:null;
  const fromGoals=returning?returning.goalReturn:origin==='goals'?goalPage(originView.id):originView.goalReturn;
  let jump=goalJump;goalJump=null;
  // Search, previews, related records and older links all use #item/<id>.
  // Resolve by kind before drawing a record. Only the fixed page is a bookmark.
  const destination=itemId&&inlinePage(app.s?.map.get(itemId));
  if(destination){
    const resume=returning?.page===destination&&views.get(destination)?.goalSelected===itemId;
    if(!resume)jump={key:destination,goalSelected:itemId,single:true};
    history.replaceState(null,'','#'+destination);
  }
  const homeCalendar=origin==='home'&&!app.v.gShowTitle?app.v.google:null;
  if(origin==='home'&&app.v.id){
    const {homeMode,daily,weekly,google,gShowTitle,gReload,...previous}=app.v;
    const draft=desk.querySelector('#quick input[name=title]')?.value||'';
    homeStates.set(app.v.id,{...previous,scroll:window.scrollY,draft});
  }
  app.drawer.close(false);
  if(origin==='goals'){
    const {goalQuery,goalFilter,goalSelected,goalParent,goalExpanded,goalFoldSession,
      listMode,singleOrigin,savedList,listReading,planPosition}=app.v;
    views.set(goalPage(app.v.id),{goalQuery,goalFilter,goalSelected,goalParent,goalExpanded,goalFoldSession,
      listMode,singleOrigin,savedList,listReading,planPosition,
      scroll:window.scrollY,goalReading:captureGoalReading(desk,app.v)});
  }else if(origin==='review'){
    views.set('review',reviewReading(originView,itemId));
  }else if(origin==='fitness'){
    views.set('fitness',{...fitnessReading(originView),scroll:window.scrollY,itemId});
  }else if(panoramaView(originView)){
    views.set(viewKey(originView),{...panoramaReading(originView),position:capturePanorama(originView,desk)});
  }else if(app.v.name)views.set(viewKey(app.v),{project:app.v.project,filter:app.v.filter,tab:app.v.tab,
    sort:app.v.sort,fbFocus:app.v.fbFocus,scroll:window.scrollY,query:app.v.query,limit:app.v.limit,
    window:app.v.window,view:app.v.view,projectView:app.v.projectView,projectQuery:app.v.projectQuery,
    group:app.v.group,expandedFilters:app.v.expandedFilters,
    useTimeline:app.v.useTimeline,lineDate:app.v.lineDate,lineRange:app.v.lineRange});
  const [routeName,...segments]=location.hash.slice(1).split('/');
  const page=routeName==='folio'?folioRoute:routeName;
  const key=page==='panorama'?segments.join('/'):segments[0];
  // An assistant bookmark opens the same panel as the personal task page.
  // The workbench itself remains mounted in the outer window.
  const assistantEntry=workspacePane&&page==='assistant';
  if(assistantEntry)history.replaceState(null,'','#tasks');
  const name=assistantEntry?'tasks':page||'home',id=name==='home'&&key!=='classic'?chooseHome(workspaceId,key):key;
  if(name==='home'&&key&&id===key&&!workspacePane)rememberHome(workspaceId,id);
  // Tasks are relative to today. A visit must not reset the date the user
  // was looking at in the calendar or pass that date to task commands.
  const selected=origin==='tasks'?app.v.returnDate:app.v.date,previousHome=homeStates.get(id);
  const source=origin==='home'?app.v.id:app.v.sourceMode;
  const calendar=name==='calendar'&&origin==='calendar'?app.v:{};
  const tab=name==='calendar'&&['day','planner','month'].includes(id)?id:'';
  app.v={...calendar,name,id,date:selected||app.s?.today,tab,project:'',filter:''};
  if(name==='records'&&id==='cards'&&openRecord)Object.assign(app.v,openRecord);
  if(name==='item'){
    if(origin==='fitness'&&isWorkout(app.s?.map.get(id)))app.v.fitReturn=fitnessReading(originView);
    if(origin==='review')app.v.reviewReturn=true;
    if(origin==='records'&&originView.id==='cards')app.v.cardsReturn=true;
  }
  if(name==='goals'){
    const key=goalPage(id);
    const previous=views.get(key);
    Object.assign(app.v,previous);
    app.v.goalFoldSession??={};
    if(jump?.key===key){
      let singleOrigin=null;
      if(jump.single&&originItem?.kind==='project'){
        singleOrigin={id:originItem.id,goalReturn:originView.goalReturn};
      }else if(jump.single&&origin==='goals'&&originView.id!==id&&desk.querySelector('.gp-split')){
        singleOrigin={id:originView.goalSelected,page:goalPage(originView.id)};
      }
      Object.assign(app.v,{goalSelected:jump.goalSelected,goalParent:jump.goalParent,
        goalQuery:'',goalFilter:'',goalReveal:jump.goalSelected,planPosition:null,scroll:0,goalReading:null,
        listMode:jump.single?false:id==='plans'?true:undefined,singleOrigin,
        savedList:jump.single?(previous?.savedList||previous):null});
      if(jump.single)app.v.goalFoldSession={};
    }
  }
  if(name==='tasks'){
    app.v.returnDate=selected===app.s?.today?undefined:selected;
    app.v.date=app.s?.today;
  }
  if(name==='calendar'){
    Object.assign(app.v,workspacePane?.takeCalendarView());
    if(openDate){app.v.date=openDate;app.v.reviewReturn=true;app.v.calendarList=false}
    const minute=app.v.initialMinute;
    if(Number.isInteger(minute)){
      const first=monday(app.v.date);
      if(tab==='planner')app.v.planScroll={week:first,minute};
      else if(tab!=='day')app.v.weekScroll={[first]:minute};
      if(tab!=='day')delete app.v.initialMinute;
    }
    app.v.checkOnEntry=true;
  }
  if(name==='calendar'&&id==='project')app.v.requestedProject=location.hash.split('/')[2];
  if(name==='calendar'&&id==='day'&&location.hash.split('/').length===3){
    const requested=location.hash.split('/')[2];
    if(/^(?:19|20|21)\d{2}-\d{2}-\d{2}$/.test(requested)&&Number.isFinite(Date.parse(requested))&&
       new Date(requested).toISOString().slice(0,10)===requested)app.v.date=requested;
  }
  if(name!=='home'){
    const saved=history.state?.deskSource;
    app.v.sourceMode=chooseHome(workspaceId,workspacePane?.mode||(saved?.workspace===workspaceId?saved.mode:source));
    const deskSource={workspace:workspaceId,mode:app.v.sourceMode};
    if(name==='item'){
      const sourcePage=saved?.workspace===workspaceId?saved.goalReturn:undefined;
      const back=['goals','goals/targets','goals/plans'].includes(sourcePage)?sourcePage:fromGoals;
      if(back)app.v.goalReturn=deskSource.goalReturn=back;
    }
    history.replaceState({...history.state,deskSource},'');
  }
  if(name==='home'){
    if(previousHome)Object.assign(app.v,previousHome);
    if(selected)app.v.date=selected;
    if(id!=='classic')app.v.google=homeCalendar;
  }
  const previous=views.get(viewKey(app.v));
  if(previous&&(name==='tasks'||name==='records'||origin==='item'&&['projects','feedback'].includes(name)))Object.assign(app.v,previous);
  if(name==='fitness'&&previous){
    Object.assign(app.v,fitnessReading(previous));
    if(origin==='item'&&originView.fitReturn)app.v.scroll=previous.scroll;
  }
  const resumeList=panoramaView(app.v)&&previous&&(revisiting||originView.panoramaBack===[name,id].filter(Boolean).join('/'));
  const resumeReview=name==='review'&&!openReview&&previous&&originView.reviewReturn;
  if(resumeReview){
    app.v.date=previous.date;app.v.tab=previous.tab;app.v.reviewSelected=previous.reviewSelected;
    app.v.panoramaBack=previous.panoramaBack;
  }
  if(resumeList)Object.assign(app.v,panoramaReading(previous));
  if(['records','review','fitness'].includes(name))Object.assign(app.v,workspacePane?.takeSectionView?.(name));
  if(name==='review'&&openReview)Object.assign(app.v,openReview);
  closeMobileRail();
  if(dlg.open)dlg.close();
  if(name==='settings'||window.innerWidth<950&&name!=='assistant')app.ai.close();
  window.scrollTo(0,0);
  const current=app.v;
  // A detail link and the controls on screen must always refer to the
  // same record, even when another tab is reconnecting. Paint known items
  // directly from this workspace, then reconcile the revision in the background.
  const cached=name==='item'&&app.s?.map?.has(id);
  if(cached)render();
  else if(name==='item')desk.innerHTML='<p class="loading" role="status">正在打开记录…</p>';
  return refresh(cached?current:null).then(()=>{
    if(current!==app.v)return;
    if(resumeReview)restoreReview(previous,previous.itemId);
    if(resumeList)restorePanorama(previous.position,desk);
    if(current.scroll)window.scrollTo(0,current.scroll);
    if(name==='goals')restoreGoalReading(desk,current.goalReading);
    if(name==='goals'&&jump?.section&&current.goalSelected===jump.goalSelected){
      const ledger=jump.section==='ledger';
      const detail=desk.querySelector('[data-gp-current="'+CSS.escape(current.goalSelected)+'"]');
      const part=detail?.querySelector(ledger?'[data-gp-ledger]':'.gp-source');
      if(part){
        if(ledger)part.open=true;
        part.scrollIntoView({block:'nearest'});
        (part.querySelector(ledger?'summary':'button')||part).focus({preventScroll:true});
      }
    }
    if(current.draft&&desk.querySelector('#quick input[name=title]')){
      desk.querySelector('#quick input[name=title]').value=current.draft;current.draft='';
    }
    if(page==='assistant')app.ai.open();
    if(page==='item'&&segments[1]==='result'){
      history.replaceState(history.state,'','#item/'+id);
      editTaskResult(app,id);
    }
  }).catch(error=>{
    if(current!==app.v)return;
    workspacePane?.unavailable();
    if(name!=='item')return fault(error);
    itemNotice(cached?'暂时无法更新，正在显示已载入的记录。':'暂时无法打开记录。');
    if(cached)return readNote(current,serial);
  })
}
function fault(e){toast(e.message);if(!app.s)desk.innerHTML='<p class="loading">'+h(e.message)+'</p>'}
function itemNotice(text){
  const host=desk.querySelector('main')||desk;
  if(host===desk)desk.replaceChildren();
  let banner=host.querySelector('.item-load-notice');
  if(!banner){
    banner=document.createElement('div');
    banner.className='item-load-notice';
    banner.setAttribute('role','status');
    host.prepend(banner);
  }
  banner.innerHTML='<span>'+h(text)+'</span>'+btn('retry-item','重试','repeat','text');
}
async function readNote(v,ticket){
  const preview=desk.querySelector('#note-preview');
  if(!preview||v!==app.v||ticket!==serial)return;
  try{
    const doc=await api('/bodies/'+v.id);
    if(ticket===serial&&preview.isConnected)preview.textContent=doc.text||'还没有正文。可在这里编辑，或通过 Obsidian 打开。';
  }catch(error){
    if(ticket!==serial||!preview.isConnected)return;
    preview.textContent=error.message;
    itemNotice('正文暂时无法读取。');
  }
}
async function refresh(painted=null,attempt=0){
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
 if(data.workspace!==workspaceId)throw Error('工作区已变化，请重新打开工作台。');
 if(painted===v&&previous&&data.version===previous.version&&data.today===previous.today&&
    JSON.stringify(data.pending)===JSON.stringify(previous.pending)){
   return readNote(v,ticket);
 }
 if(example)data.example=true;
 if(!v.date||v.name==='tasks')v.date=data.today;
 setProjectPage(data,v);
 if(v.name==='home'&&v.id!=='classic'&&!v.homeMode){
    try{v.homeMode=await loadHome(v.id)}
    catch{
      if(ticket!==serial)return;
      v.id='atlas';v.homeMode=await loadHome('atlas');toast('所选排版未载入，先显示总台。');
    }
    if(ticket!==serial||v!==app.v)return;
 }
 const home=v.name==='home'||v.name==='assistant';
 const showWeek=home&&['week','timeline'].includes(v.id);
 const [report,weekly,devices]=await Promise.all([
   v.name==='review'||home?api('/report?unit='+(home?'day':v.tab||'day')+'&day='+v.date):null,
   showWeek?api('/report?unit=week&day='+v.date):null,
   v.name==='settings'&&!example?api('/devices').then(d=>d.devices):null
 ]);
 if(ticket!==serial)return;
 if([report,weekly].some(r=>r&&r.cutoff!==data.version)){
   if(attempt<2)return refresh(null,attempt+1);
   throw Error('复盘期间数据已变化，请重试。');
 }
 const panorama=v.name==='panorama';
 if(panorama||isFolio(v)){
   let model=await (panorama?fetchPanorama:fetchFolio)(app,v,data);
   if(ticket!==serial||v!==app.v)return;
   if(!model||model.version!==data.version){
     // A second writer may have committed between /state and /report.
     // Never mix revisions or let a busy database trap navigation in a loop.
     if(attempt<2)return refresh(null,attempt+1);
     if(!panorama&&!(folioRoute==='folio'&&v.name==='periods'))throw Error('资料刚刚变化，请重试。');
     model=incompletePanorama(v,data);
   }
   model.deskState=data;
   if(panorama)v.panorama=model;
   else v.folio=model;
 }
 app.s=index(data);
 // For cold or previously unknown record links, the kind is only known
 // after the first read. Re-enter the same routing path before rendering.
 if(v.name==='item'&&inlinePage(app.s.map.get(v.id)))return route();
 if(home)v.daily=report;
 if(showWeek)v.weekly=weekly;
 if(v.name==='review')v.report=report;
 if(devices)v.devices=devices;
 if(hasCalendar(v)||calendarPanel()){
   const entering=!!v.checkOnEntry;
   delete v.checkOnEntry;
   refreshCalendar(entering).catch(fault);
 }
 const old=desk.querySelector('#quick input'),prior=desk.dataset.home===v.id?old?.value:null,focused=old&&old===document.activeElement;
 const sections=[...desk.querySelectorAll('[data-section]')].map(el=>[el.dataset.section,el.open]);
 render();
 if(ticket!==serial)return;
 if(prior&&desk.querySelector('#quick input'))desk.querySelector('#quick input').value=prior;
 if(focused)desk.querySelector('#quick input')?.focus({preventScroll:true});
 for(const [name,open] of sections){const el=desk.querySelector('[data-section="'+name+'"]');if(el)el.open=open}
 if(v.name==='item')await readNote(v,ticket);
}
function hasCalendar(v){return v.name==='calendar'||v.name==='home'&&v.id!=='classic'}
function calendarPanel(){return dlg.open&&dlg.querySelector('.quick-panel .qp-agenda')}
// Route and local writes render immediately. Only the explicit calendar
// command waits for its own result, independent of unrelated local changes.
function viewingCalendar(){
 const frame=window.frameElement;
 return !!app.s&&!example&&!app.s.demo&&(hasCalendar(app.v)||calendarPanel())&&
   (!frame||!!frame.getClientRects().length);
}
const calendarSync=calendarAutoSync({
  active:()=>viewingCalendar()&&!['hidden','off','demo'].includes(app.v.google?.mode),
  load:()=>refreshCalendar(true,true)
});
window.addEventListener('desk:calendar-enter',()=>{
 if(viewingCalendar())refreshCalendar(true).catch(fault);
});
async function refreshCalendar(force=false,automatic=false){
 const {v,s}=app,date=v.date,before=v.google;
 v.gShowTitle=calendarTitles(s);
 if(automatic&&v.google?.mode==='loading')return;
 if(force&&!automatic&&toastSource==='calendar'){clearTimeout(toastId);msg.hidden=true}
 // Background checks keep the current agenda visible until a result arrives.
 const target=automatic?{...v,gAutomatic:true}:v;
 target.gReload=force;
 const request=readCalendar(app,target,s),current=v.google;
 if(force&&!automatic&&(v.name==='calendar'&&desk.querySelector('.gc-band')||before?.enabled))redrawCalendar();
 const result=await request;
 if(v!==app.v||current!==v.google||v.date!==date||s.workspace!==app.s.workspace)return;
 v.google=result;
 dlg.querySelector('.pl-editor')?.dispatchEvent(new Event('desk:calendar'));
 calendarSync.observed(result);
 if(current!==result||before!==result){
   const band=automatic&&v.name==='calendar'&&desk.querySelector('.gc-band');
   if(band&&current?.mode===result.mode&&JSON.stringify(current.events)===JSON.stringify(result.events)){
     band.outerHTML=calendarBar(v);
   }else redrawCalendar();
 }
 return result;
}
function redrawCalendar(){
 const popup=calendarPanel();
 if(popup)popup.dispatchEvent(new Event('desk:calendar',{bubbles:true}));
 if(!hasCalendar(app.v))return;
 const quick='#quick input[name=title]',q=desk.querySelector(quick),prior=q?.value;
 const field=desk.querySelector('main input:focus,main select:focus,main textarea:focus,main [contenteditable=true]:focus');
 const label=field?.getAttribute('aria-label');
 const selector=field&&field===q?quick:field?.matches('.pl-window-form input[name]')?
   '.pl-window-form input[name="'+CSS.escape(field.name)+'"]':field?.id?'#'+CSS.escape(field.id):
   label?'main '+field.localName+'[aria-label="'+CSS.escape(label)+'"]':'';
 if(field&&(!selector||field.isContentEditable)){
   const current=app.v;
   field.addEventListener('blur',()=>setTimeout(()=>{if(current===app.v)redrawCalendar()},75),{once:true});
   return;
 }
 const start=field?.selectionStart,end=field?.selectionEnd,direction=field?.selectionDirection;
 const sections=[...desk.querySelectorAll('details[data-section]')].map(el=>[el.dataset.section,el.open]);
 render();
 const open=new Map(sections);
 for(const el of desk.querySelectorAll('details[data-section]'))if(open.has(el.dataset.section))el.open=open.get(el.dataset.section);
 const next=desk.querySelector(quick);
 if(next&&prior)next.value=prior;
 const restored=selector&&desk.querySelector(selector);
 if(restored){
   restored.value=field.value;
   restored.focus({preventScroll:true});
   if(start!=null)restored.setSelectionRange(start,end,direction);
 }
}
let releaseGoalPage,releaseProjectOrder,releasePriority;
const pendingPlannerRenders=new WeakSet();
function render(){
 // The data has already been refreshed. Preserve the browser's native drag
 // target until the drop has opened its preview against the latest state.
 const dragging=app.v.name==='calendar'&&app.v.tab==='planner'&&desk.querySelector('[data-plan-root].pl-dragging');
 if(dragging){
   if(!pendingPlannerRenders.has(dragging)){
     pendingPlannerRenders.add(dragging);
     const view=app.v;
     dragging.addEventListener('planner:dragend',()=>queueMicrotask(()=>{
       pendingPlannerRenders.delete(dragging);
       if(dragging.isConnected&&view===app.v)redrawCalendar();
     }),{once:true});
   }
   return;
 }
 releaseGoalPage?.();releaseGoalPage=null;
 releaseProjectOrder?.();releaseProjectOrder=null;
 releasePriority?.();releasePriority=null;
 closeStagePicker();
 const {s,v}=app;
 const taskFocus=v.name==='tasks'?captureTaskFocus(desk):null;
 const oldTasks=desk.querySelector('.hd-pending ul');
 const taskOffset=oldTasks?.scrollTop;
 const owner=oldTasks?.closest('[data-gp-current]');
 const goalReading=v.name==='goals'?captureGoalReading(desk,v):null;
 const field=document.activeElement;
 const plannerField=v.name==='calendar'&&v.tab==='planner'&&field?.matches('.pl-window-form input,.pl-window-form select,.pl-query input')?field:null;
 const goalFocus=v.name==='goals'&&field?.id==='gp-query'?{start:field.selectionStart,end:field.selectionEnd}:null;
 syncLook(s);
 const project=v.name==='item'&&s.map.get(v.id)?.kind==='project'?projectModel(s,v.id):undefined;
 const content=isFolio(v)?folioPage(v.folio,v)
   :v.name==='panorama'?panoramaPage(v.panorama,v):screen(s,v,project);
 desk.innerHTML=shell(s,v,content,app.offline);
 bindThemeEntry(s);
 if(!workspacePane)bindLayoutNavigation(desk,s,sourceMode(s,v),v);
 if(isFolio(v))bindFolio(app,desk,v.folio);
 if(v.name==='panorama')bindPanorama(app,desk,v.panorama);
 if(v.name==='fitness')bindFitnessPage(app,desk);
 if(v.name==='feedback')bindFeedback(app,desk);
 if(v.name==='review')bindReview(app,desk);
 if(v.name==='settings')bindSettingsPage(app,desk);
 document.body.dataset.screen=v.name;
 if(v.name==='calendar'){
   if(v.tab!=='planner')bindCalendarSummary(app,desk);
   if(v.tab==='planner'||calendarList(v)){
     bindPlanner(app,desk);
     if(plannerField){
       const next=plannerField.matches('.pl-query input')?desk.querySelector('.pl-query input'):
         desk.querySelector('.pl-window-form')?.elements.namedItem(plannerField.name);
       if(next){
         next.focus({preventScroll:true});
         if(plannerField.selectionStart!=null)
           next.setSelectionRange(plannerField.selectionStart,plannerField.selectionEnd,plannerField.selectionDirection);
       }
     }
   }
   else if(!v.tab||v.tab==='week'||v.tab==='day')bindWeeklyGrid(app,desk);
   if(v.tab==='month'&&field?.matches('.cm-board .cal-day,.cm-board [data-cm-tab]')){
     const key=field.dataset.cmTab;
     const next=key?desk.querySelector('[data-cm-tab="'+key+'"]'):
       desk.querySelector('.calendar.month [data-id="'+field.dataset.id+'"]')||desk.querySelector('.calendar.month .selected');
     if(next){
       if(!key)for(const cell of desk.querySelectorAll('.calendar.month .cal-day'))cell.tabIndex=cell===next?0:-1;
       next.focus({preventScroll:true});
     }
   }
   if(field?.id==='date-jump'&&document.activeElement===document.body){
     desk.querySelector('#date-jump')?.focus({preventScroll:true});
   }
 }
 if(v.name==='records'&&v.id==='cards')bindLibrary(app,desk);
 if(taskOffset&&owner){
   const pending=desk.querySelector('.hd-pending ul');
   const next=pending?.closest('[data-gp-current]');
   if(next&&owner.dataset.gpCurrent===next.dataset.gpCurrent)pending.scrollTop=taskOffset;
 }
 if(v.name==='item'){
   bindProjectContext(app,desk,undefined,project?.context);
   if(project){
     bindProjectTasks(app,desk,project);
     bindProjectFollowups(app,desk);
   }
 }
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
 if(v.name==='tasks')bindTaskTools(app,desk,taskFocus);
 if(v.name==='goals'){
   releaseGoalPage=bindGoalPage(app,desk,goalFocus);
   restoreGoalReading(desk,goalReading);
 }
 if(v.name==='projects'){
   bindProjectSearch(app,desk,screen);
   releaseProjectOrder=bindProjectOrder(app,desk);
   releasePriority=bindProjectPriority(app,desk);
 }
 const jump=desk.querySelector('#date-jump');if(jump)jump.onchange=e=>{
   if(!e.target.value||!jump.validity.valid)return;
   v.date=e.target.value;
   if(v.name==='calendar'&&calendarList(v))v.locateAgenda=true;
   refresh().catch(fault);
 };
}
// A change of calendar tools does not select a different date or task.
// Preserve the top clock minute, not the pixel offset of a different scale.
async function changeCalendarView(kind,id){
 const {v}=app;
 if(v.name!=='calendar')return;
 const previous=calendarSpan(v),wasPlanning=v.tab==='planner',wasList=calendarList(v);
 let span=previous,planning=wasPlanning,list=wasList;
 if(kind==='calendar-display')list=id==='agenda';
 else if(id==='planner'){
   planning=!wasPlanning;
   if(previous==='month'){span='week';list=false}
 }else if(['day','week','month'].includes(id)){
   span=id;
   if(span==='month'){planning=false;list=false}
 }else return;
 if(previous===span&&wasPlanning===planning&&wasList===list)return;
 const grid=desk.querySelector('.wg-plot,.pl-grid');
 if(grid?.clientHeight){
   const start=Number(grid.dataset.plStart??grid.dataset.wgStart);
   const end=Number(grid.dataset.plEnd??grid.dataset.wgEnd);
   const top=Math.max(0,grid.parentElement.scrollTop-(grid.closest('.wg-grid.week')?grid.offsetTop:0));
   v.calendarPosition={week:monday(v.date),minute:start+top*(end-start)/grid.clientHeight};
 }
 const first=monday(v.date);
 if(!list&&v.calendarPosition?.week===first){
   const {minute}=v.calendarPosition;
   if(planning){
     v.planScroll={week:first,minute};
     if(minute<8*60||minute>=20*60)v.planAllDay=true;
   }else if(span==='day'){
     delete v.singleScroll;v.initialMinute=minute;
   }else if(span==='week'){
     (v.weekScroll??={})[first]=minute;
   }
 }
 if(previous!==span){
   const states=v.planFilters??={};
   states[previous]={scope:v.planScope,query:v.planQuery,limit:v.planLimit};
   const prior=states[span];
   v.planScope=prior?.scope??'planned';v.planQuery=prior?.query??'';v.planLimit=prior?.limit??36;
   v.calendarPool=false;v.calendarPoolAll=false;v.planConflicts=false;
 }
 if(!planning||list!==wasList||previous!==span){delete v.planPick;delete v.planPickLength}
 if(planning&&!wasPlanning)delete v.planFolded;
 v.tab=planning?'planner':span==='week'?'':span;
 v.id=v.tab||undefined;
 v.calendarList=list;v.planSpan=span;v.planMode=list?'agenda':span;
 v.locateAgenda=list&&(!wasList||previous!==span);
 const key=v.tab?'calendar/'+v.tab:'calendar';
 if(location.hash!=='#'+key)history.replaceState(history.state,'','#'+key);
 if(previous!==span){
   v.checkOnEntry=true;
   await refresh();
 }else render();
 const focus=kind==='calendar-display'?'[data-cal-display="'+id+'"]':'.cal-toolbar [data-do=tab][data-id="'+id+'"]';
 desk.querySelector(focus)?.focus({preventScroll:true});
}
function step(d,n,mode){
 if(mode==='month'){const t=new Date(d.slice(0,7)+'-01');t.setUTCMonth(t.getUTCMonth()+n);return t.toISOString().slice(0,10)}
 return shift(d,n*(['week','planner'].includes(mode)?7:1))
}
document.addEventListener('click',async e=>{
 if(e.target.closest('#rail a, #rail button'))closeMobileRail();
 const reviewLink=e.target.closest('.review-data a[href^="#item/"],.review-data [data-do=review-calendar]');
 if(reviewLink&&app.v.name==='review'&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey)
   app.v.reviewPosition=reviewPosition(reviewLink);
 const goal=e.target.closest('[data-goal-page][data-id]');
 if(goal&&!e.defaultPrevented&&!e.button&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.shiftKey){
   e.preventDefault();return openGoalPage(goal.dataset.goalPage,goal.dataset.id,goal.dataset.goalSection)
 }
 const b=e.target.closest('[data-do]');if(!b){
   if(e.target.closest('a')&&dlg.open)dlg.close();
   return
 }
 const {do:type,id}=b.dataset,{s,v}=app;
 try{
  if(type==='goal-support'||type==='goal-parent')return await goalAction(app,type,id);
  if(type==='retry-item'&&v.name==='item'){
    b.disabled=true;
    try{await refresh()}finally{b.disabled=false}
    return;
  }
  if(type==='locate-task'){
    const row=desk.querySelector('.project-flow .pf-task[data-item="'+CSS.escape(id)+'"]');
    if(!row)return toast('关联任务已变化，请重新打开项目。');
    row.scrollIntoView({block:'center',inline:'nearest'});
    row.querySelector('.task-title')?.focus({preventScroll:true});
    return;
  }
  if(type==='trashtask')return trashTask(app,id);
  if(type==='restoretask')return await restoreTask(app,id);
  if(type==='task-result'){msg.hidden=true;return editTaskResult(app,id)}
  if(type==='stage-picker'){e.preventDefault();return stagePicker(app,b,id)}
  if(type==='task-relations'){
    if(!openProjectRelations(app,s.map.get(id)))toast('任务所属项目已变化，请重新打开任务。');
    return;
  }
  if(type==='taskdialog'){e.preventDefault();app.openTask(id);if(b.dataset.openStage==='1')dlg.querySelector('#task-actions [data-ta=menu]')?.click();return}
  if(type==='quick-panel'){app.drawer.close(false);return quickPanel(app,id)}
  if(type==='dismiss'){dlg.close();return}
  if(type==='nav')return toggleNav(app);
  if(type==='layout-menu')return openLayoutMenu(app,sourceMode(s,v),enterLayout,workspacePane);
  if(type==='open-library')return openLibrary(id,{source:b.dataset.source==='1'});
  if(type==='panorama-review'&&panoramaView(v)){
    const unit=b.dataset.unit;
    if(!['day','week','month'].includes(unit)||id!==(v.date||s.today))return;
    const from=[v.name,v.id].filter(Boolean).join('/');
    const panoramaBack=/^(?:panorama|folio|(?:panorama\/)?periods(?:\/(?:day|week|month))?)$/.test(from)?from:'panorama';
    reviewJump={date:id,tab:unit,panoramaBack};
    return navigate('review');
  }
  if(type==='create'&&id==='note'&&v.name==='records'&&v.id==='cards'&&libraryNote(app,desk))return;
  if(type==='review-calendar'&&v.name==='review'){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(id)||!Number.isFinite(Date.parse(id)))return;
    calendarJump=id;
    return navigate(b.dataset.unit==='week'?'calendar':'calendar/day');
  }
  if((type==='edit'||type==='complete-training')&&isWorkout(s.map.get(id)))
    return editTraining(app,s.map.get(id),{complete:type==='complete-training'});
  if(v.name==='item'&&(type==='schedule'||type==='slotedit')){
    const item=s.map.get(v.id);
    if(isWorkout(item)){
      if(type==='schedule'&&id===item.id)
        return openCalendarSlot(app,{item,date:item.details.on,length:item.details.trainingMinutes});
      if(type==='slotedit'&&s.activeSlots.some(x=>x.id===id&&x.target===item.id))
        return openCalendarSlot(app,{prev:id});
    }
  }
  if(type.startsWith('g-'))return await calendarAction(app,type);
  if(v.name==='calendar'&&(type==='calendar-display'||type==='tab'))return await changeCalendarView(type,id);
  if(type==='appearance')return workspacePane?workspacePane.appearance():look(app);
  if(type==='search')return await palette(app);
  if(type==='foliochat'&&v.folio)return openFolioAssistant?.(app,v.folio);
  if(type==='layout'){customize(app);return}
  if(type==='clear-project-calendar'&&v.name==='calendar'){
    delete v.calendarProject;
    const page=v.tab?'calendar/'+v.tab:'calendar';
    history.replaceState(history.state,'','#'+page);
    v.id=v.tab||undefined;
    render();return
  }
  if(type==='project-view'){
    try{selectProjectMode(s,v,id)}catch(e){toast(e.message)}
    render();return
  }
  if(['saveview','restoreview','forgetview','clearview','clearquery','bulk','loadmore','prior-range','later-range','goto-range','timeline-range'].includes(type))return portfolioAction(app,type,id);
  if(type==='taskgroup'){v.taskGroup=id;render();return}
  if(type==='focusmode'){v.focus=!v.focus;render();return}
  if(['peek','hidepeek','peekback','peekreload'].includes(type)){
    app.drawer.handle(type,id,b.dataset.peekDay||b.closest('#peek')?.dataset.peekDay);
    return;
  }
  if(type==='insight')return await insight(app,id);
  if(['msadd','msedit','msaccept'].includes(type))return milestoneEditor(app,type,id,b);
  if(type==='tab'){
    if(v.name==='tasks'&&id!==(v.tab||'list'))v.view='';
    v.tab=id;return await refresh()
  }
  if(['date','prev','next','today'].includes(type)){
    v.date=type==='date'?id:type==='today'?s.today:step(v.date,type==='prev'?-1:1,v.name==='calendar'?calendarSpan(v):v.name==='review'?v.tab||'day':'day');
    if(v.name==='calendar'&&calendarList(v))v.locateAgenda=true;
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
 if(k==='state'){
   // The browser changes a select before firing change. Keep the committed
   // value visible until the user confirms and the server accepts the change.
   e.target.value=stageOf(item);
   try{await changeStage(app,item,value)}catch(error){fault(error);await refresh()}
   return
 }
 const a={op:'update',id:item.id,rev:item.rev,[k]:k==='priority'?Number(value):value||null};
 try{await execute([a])}catch(error){fault(error);await refresh()}
});
desk.ondragover=e=>{if(e.target.closest('[data-lane]'))e.preventDefault()};
desk.ondrop=async e=>{
 const lane=e.target.closest('[data-lane]'),id=e.dataTransfer.getData('application/x-desk');if(!lane||!id)return;e.preventDefault();
 const t=app.s.map.get(id);if(!t||stageOf(t)===lane.dataset.lane)return;
 try{await changeStage(app,t,lane.dataset.lane)}catch(err){fault(err)}
};
window.addEventListener('hashchange',route);
if(!example)bindCalendarSession(()=>app.s,()=>{
 const {v}=app;
 calendarSync.observed({mode:'hidden'});
 // A picker or a draft can outlive the current calendar request.
 if(v.google?.enabled)v.google.events=[];
 v.gShowTitle=false;
 if(hasCalendar(v)||calendarPanel())refreshCalendar(true).catch(fault);
 else delete v.google;
});
function connect(){
 events?.close();
 events=observeDesk({endpoint,workspace:workspaceId,api,renew:session,
  change(version){
    if(app.offline||version>app.s?.version||!app.s){app.offline=false;refresh().catch(fault)}
  },
  proposals:()=>refresh().catch(fault),
  offline(){
   if(app.offline)return;
   app.offline=true;
   if(app.v.google)refreshCalendar(true).catch(fault);
   const label=document.querySelector('.sync');
   if(label){
     label.classList.add('bad');
     label.title='本机连接中断';
     label.replaceChildren(document.createElement('b'),label.title);
   }
  }
 });
}
function checkCalendar(){
 if(app.offline){session().then(()=>{connect();return refresh()}).catch(fault);return}
 if(document.hidden||!app.s||example)return;
 const old=app.s.today;
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:app.s.zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));
 const day=[parts.year,parts.month,parts.day].join('-');
 if(app.v.name==='tasks'&&old===day)advanceTaskTimes(app,desk);
 if(isFolio(app.v)&&old===day&&app.v.folio?.now&&!dlg.open&&
    !document.querySelector(':is(#folio,#panorama) :is(input,select,textarea):focus')&&
    app.v.folio.now.slice(0,16)!==new Date().toISOString().slice(0,16)){refresh().catch(fault);return}
 if(old!==day){
   if(app.v.date===old)app.v.date=day;
   refresh().catch(fault);return;
 }
}
window.addEventListener('focus',checkCalendar);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)checkCalendar()});
function clockTick(){
 const timers=desk.querySelectorAll('.timer-time');
 if(!timers.length||!app.s?.busy)return;
 const seconds=Math.max(0,Math.floor((Date.now()-Date.parse(app.s.busy.start_at))/1000));
 for(const el of timers)el.textContent=[Math.floor(seconds/3600),Math.floor(seconds%3600/60),seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
}
setInterval(clockTick,1000);
// Align workspace day changes with the minute used by the planner clock,
// rather than waiting until the second on which the tab was first opened.
function scheduleCalendarCheck(){
 setTimeout(()=>{scheduleCalendarCheck();checkCalendar()},60000-Date.now()%60000);
}
scheduleCalendarCheck();
if(location.pathname==='/workspace-pane.html'&&window.parent===window){
  location.replace('/'+location.hash);
}else{
  try{await session();await route();connect()}catch(e){fault(e)}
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
