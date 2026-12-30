import {layouts,layoutById} from './layout-catalog.js';
import {workspaceProfile as profile} from './workspace-profile.js';

// The default rail keeps this order. A rail the user has edited is stored as
// their own flat list and never picks up these groups.
export const groups=[
  {name:'日常',links:[['tasks','任务','jobs'],['calendar','计划与日历','calendar'],['projects','项目','projects'],['feedback','反馈','feedback']]},
  {name:'记录',links:[['records/cards','阅读与笔记','records'],['fitness','健身','training'],['review','复盘','review']]},
  {name:'规划',links:[['goals','目标与规划','goal']]},
  {name:'更多',folded:true,links:[['panorama','全景工作区','overview'],[profile.route,profile.title,'layout'],
    ['database',profile.labels.database,'database']]},
  {name:'',links:[['trash','回收站','trash'],['settings','设置与数据','settings']]}
];
export const defaults=groups.flatMap(group=>group.links);
export const optional=[
  ['calendar/planner','周排期','calendar'],['records','阅读与笔记 · 列表','book'],['periods','复盘中心','today'],
  ['monitor',profile.labels.monitor,'goal'],['domains',profile.labels.domains,'records'],['rules',profile.labels.rules,'rules'],
  ...layouts.map(m=>['home/'+m.id,'工作台 · '+m.name,'layout'])
];
const routes=new Map([...defaults,...optional].map(([route,name])=>[route,name]));

export const pages=new Map([...routes].filter(([key])=>!key.startsWith('home/')));
// Entry links may contain an ID. Only fixed page names may be echoed back
// from the page to the shell and shown in the browser address bar.
// All three goal views share one rail selection. Only these two additional
// fixed paths can appear in the outer address or a navigation message.
const goalTabs=new Map([['goals/targets','目标'],['goals/plans','规划']]);
const destinations=new Set(['settings/google','settings/ollama',...goalTabs.keys(),...profile.bookmarks]);
export function workspaceTitle(route,bookmark){
  const title=pages.get(route),tab=route==='goals'&&goalTabs.get(bookmark);
  return tab?title+' · '+tab:title;
}
export function workspaceBookmark(key){
  if(typeof key!=='string')return '';
  const path=key.replace(/\/$/,'');
  if(pages.has(path)||destinations.has(path))return path;
  if(/^calendar\/(day|month|week)$/.test(path))return path;
  if(/^periods\/(?:day|week|month)$/.test(path))return path;
  if(profile.route==='folio'&&/^database\/(?:items|goal|plan|project|task|book|note|life|feedback)$/.test(path))return path;
  const [section,tab]=path.split('/');
  if((section===profile.route||section==='folio')&&
     (path===section||path===section+'/'+tab&&/^areas(?:-(?:work|reading|life|review))?$/.test(tab)))return path;
  if(/^panorama\/(?:domains|monitor|rules|periods(?:\/(?:day|week|month))?|database(?:\/(?:goal|plan|project|task|book|note|life|feedback))?)$/.test(path))return path;
  return '';
}
export function entrySection(key){
  const bookmark=workspaceBookmark(key);
  if(pages.has(bookmark))return bookmark;
  if(bookmark){
    const section=bookmark.split('/')[0];
    return section==='folio'?profile.route:section;
  }
  if(key==='assistant')return 'tasks';
  if(typeof key==='string'&&/^calendar\/day\/(?:19|20|21)\d{2}-\d{2}-\d{2}$/.test(key))return 'calendar';
  if(typeof key==='string'&&/^calendar\/project\/[\da-fA-F]{8}-(?:[\da-fA-F]{4}-){3}[\da-fA-F]{12}$/.test(key))return 'calendar';
  if(typeof key!=='string')return '';
  if(/^item\/[\da-fA-F]{8}-(?:[\da-fA-F]{4}-){3}[\da-fA-F]{12}\/result$/.test(key))return 'tasks';
  if(/^(?:item|record|panorama\/record)\/[\da-fA-F]{8}-(?:[\da-fA-F]{4}-){3}[\da-fA-F]{12}$/.test(key))return key.startsWith('panorama/')?'panorama':'database';
  return '';
}
export function messageFields(data,...keys){
  return data&&typeof data==='object'&&Object.keys(data).length===keys.length+1&&
    Object.hasOwn(data,'type')&&keys.every(key=>Object.hasOwn(data,key));
}

// The sidebar sends a catalog index, never a selector or a record field.
const trialControls=new Map([
  ['atlas',['[data-key="layout"]','[data-key="filter"]']],
  ['tree',['[data-cmd="expand"]','[data-cmd="collapse"]','[data-cmd="layout"]']],
  ['ledger',['[data-cmd="cols"]','[data-cmd="multi"]','[data-cmd="search"]']],
  ['week',['[data-action="settings"]','[data-action="project-filter"]']],
  ['digest',['[data-key="filter"]','[data-key="tab:late"]']],
  ['matrix',['[data-act="matrixMode"][data-v="matrix"]','[data-act="matrixMode"][data-v="list"]','[data-act="matrixFilter"]']],
  ['timeline',['[data-a="exp"]','[data-a="psort"]','[data-a="disp"]']],
  ['daily',['[data-act="density"]','[data-act="tab"][data-id="week"]']]
]);
export function trialControl(mode,index){
  if(!Number.isInteger(index)||index<0||!layoutById.get(mode)?.commands[index])return;
  return trialControls.get(mode)?.[index];
}

export function calendarDay(value){
  return typeof value==='string'&&/^(19|20|21)\d\d-\d\d-\d\d$/.test(value)&&
    Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
}
function sectionEditorBusy(doc){
  return doc?.defaultView&&!doc.defaultView.dispatchEvent(new Event('desk:check-editor',{cancelable:true}));
}
function guardedDraft(doc){
  return doc?.defaultView&&!doc.defaultView.dispatchEvent(new Event('desk:check-drafts',{cancelable:true}));
}
function unfinished(doc,replacePane=false){
  if(!doc)return false;
  // Replacing a pane does not fire beforeunload. Include its hidden drafts.
  if(replacePane&&guardedDraft(doc))return true;
  if(doc.querySelector('dialog[open] form[data-draft-guard]')&&sectionEditorBusy(doc))return true;
  if(doc.querySelector('dialog[open] form:not([data-draft-guard])')&&(!doc.defaultView?.frameElement?.sectionMode||sectionEditorBusy(doc)))return true;
  if(doc.querySelector('.inline-form:not([data-draft-guard]),[contenteditable=true]:focus'))return true;
  if([...doc.querySelectorAll('.pl-window-form [data-applied]')].some(el=>el.value!==el.dataset.applied))return true;
  return [...doc.querySelectorAll('textarea:not([data-lib-text],[data-lib-draft]),input[name=title],input[name=quick],input[name=t]')]
    .some(el=>!el.readOnly&&!el.closest('dialog:not([open]),[data-draft-guard]')&&el.value!==el.defaultValue);
}
function needsDiscardPrompt(){
  // A single browser prompt covers every frame when the whole page leaves.
  const docs=[...document.querySelectorAll('iframe')].map(frame=>frame.contentDocument);
  return docs.some(doc=>unfinished(doc))&&!docs.some(guardedDraft);
}
function notice(text,delay=4000){
  const line=document.createElement('div');
  line.className='trial-notice';line.setAttribute('role','status');line.textContent=text;
  document.querySelector('.trial-notice:not(.completion-offer)')?.remove();
  document.body.append(line);setTimeout(()=>line.remove(),delay);
}
function calendarRoute(key){
  return key==='calendar'||key==='calendar/planner';
}
// Non-calendar sections reuse the mode slot. Keep this a closed set of
// coordinates; neither a selected record nor an arbitrary filter can enter it.
function sectionView(key,mode){
  if(typeof mode!=='string')return;
  const [type,a,b,c,extra]=mode.split(':');
  if(extra!==undefined)return;
  if(key==='fitness'&&type==='fitness'&&calendarDay(a)&&
     ['week','history','plans'].includes(c)&&(b===''||calendarDay(b))){
    // Epoch day zero was Thursday. A three-day offset puts Monday at zero.
    const weekIndex=day=>Math.floor((Date.parse(day)/86400000+3)/7);
    if(b&&weekIndex(a)!==weekIndex(b))return;
    return {fitDate:a,fitDay:b,fitTab:c};
  }
  if(c!==undefined)return;
  if(key==='review'&&type==='review'&&calendarDay(a)&&['day','week','month'].includes(b))
    return {date:a,tab:b};
  if(!['all','book','note','life'].includes(a))return;
  if(key==='records'&&type==='records'&&b===undefined)return {tab:a};
  if(key==='records/cards'&&type==='cards'&&['kind','month','related','none'].includes(b))
    return {libraryKind:a,libraryGroup:b};
}
// The optional companion renderer runs on the same loopback host. The two
// origins cannot share session storage. Carry only bounded view coordinates
// in a one-use fragment, then restore the ordinary bookmark before loading.
export function readViewPosition(fragment){
  const [key,coords,extra]=fragment.split('~');
  if(extra!==undefined||!coords||coords.length>90)return;
  const [layout,rail,day,minute,mode,density,full,home,from,until,step,other]=coords.split(',');
  const view=sectionView(key,mode);
  if(other!==undefined||!layoutById.has(layout)||(!workspaceBookmark(key)&&key!==layout)||
     !['','1','0'].includes(rail)||day&&!calendarDay(day)||
     minute&&(!/^\d{1,4}$/.test(minute)||Number(minute)>1440)||
     !(view||['','day','week','agenda','agenda-day'].includes(mode)||
       key==='calendar/month'&&['month-agenda','month-due','month-projects'].includes(mode))||
     !['','relaxed','compact'].includes(density)||
     step!==undefined&&!['','5','15'].includes(step)||
     !['1','0'].includes(full)||home&&!calendarDay(home))return;
  if(view&&(day||minute||density||full!=='0'||from||until||step))return;
  if((from||until)&&(!/^\d{1,4}$/.test(from)||!/^\d{1,4}$/.test(until)||
     Number(from)>=Number(until)||Number(until)>1440))return;
  const calendar=calendarRoute(entrySection(key))&&day?{date:day}:null;
  if(calendar){
    if(key==='calendar/month'&&mode.startsWith('month-'))calendar.monthSection=mode.slice(6);
    if(density)calendar.calendarDensity=density;
    if(minute)calendar.initialMinute=Number(minute);
    if(from)calendar.planWindow={start:Number(from),end:Number(until),...(step?{step:Number(step)}:{})};
    if(mode==='agenda'||mode==='agenda-day'){
      calendar.calendarList=true;calendar.planSpan=mode==='agenda-day'?'day':'week';
      calendar.locateAgenda=true;
    }
    if(key==='calendar/planner'){
      calendar.planMode=calendar.calendarList?'agenda':mode||'week';
      calendar.planAllDay=full==='1';
    }
  }
  return {key,layout,rail,calendar,home:home||'',...(view?{section:{key,view}}:{})};
}
export let initialLayoutDay='';
// Supplied only by the data-backed shell. Offline layouts have no workspace
// destination and must never fall through to the personal library.
export let openShortcut;
async function viewReady(){
  try{
    const result=await fetch('/?view-check=1',{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(2500)});
    if(!result.ok)return false;
    if(result.headers.get('content-type')?.startsWith('application/json'))return (await result.json()).ready===true;
    // A desk already running during the upgrade serves its normal HTML.
    return (await result.text()).includes('data-live-desk');
  }catch{return false}
}
function mountViewSwitch({rail,activeLayout,currentPane,currentDay}){
  const ports=profile.viewPorts,root=document.documentElement;
  if(!ports||!root.hasAttribute('data-live-desk')||root.hasAttribute('data-example-desk')||
     location.protocol!=='http:'||location.hostname!=='127.0.0.1')return;
  const apple=root.hasAttribute('data-ap-shared');
  if(Number(location.port)!==(apple?ports.apple:ports.regular))return;
  const target=apple?ports.regular:ports.apple,overlay=matchMedia('(max-width:950px)');
  const initial=readViewPosition(location.hash.slice(1));
  if(initial){
    history.replaceState({deskLayout:initial.layout},'','#'+initial.key);
    initialLayoutDay=initial.home;
    if(initial.rail&&!overlay.matches&&rail.hidden===(initial.rail==='1'))document.getElementById('review-toggle').click();
    root.dataset.arrivedFromView='';
  }
  const button=document.createElement('button'),name=apple?profile.viewNames.regular:profile.viewNames.apple;
  button.type='button';button.id='desk-view-switch';
  button.setAttribute('aria-label','切换到'+name);
  button.title='切换到'+name+' · 共用当前工作区数据';
  button.innerHTML='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h17l-4-4m5 14H4l4 4"/></svg><span></span>';
  button.lastElementChild.textContent=name;
  document.querySelector('body>header .clock').before(button);
  button.onclick=async()=>{
    if(button.disabled)return;
    button.disabled=true;
    try{
      if(!await viewReady())return notice(name+'暂未连接，已保留当前页面。请检查本机服务后重试。',5500);
      if(needsDiscardPrompt()&&
         !window.confirm('还有未保存的编辑。放弃这些编辑并切换界面吗？'))return;
      await window.workbench?.flush();
      const layout=activeLayout(),key=workspaceBookmark(location.hash.slice(1))||layout;
      const frame=currentPane();
      const page=calendarRoute(entrySection(key))?frame?.contentDocument:null;
      const date=page?.querySelector('#date-jump')?.value;
      const grid=page?.querySelector('.wg-plot,.pl-grid');
      const start=Number(grid?.dataset.wgStart??grid?.dataset.plStart);
      const end=Number(grid?.dataset.wgEnd??grid?.dataset.plEnd);
      const pad=grid?.closest('.wg-grid.week')?grid.offsetTop:0;
      const minute=grid?.clientHeight?Math.round(start+Math.max(0,grid.parentElement.scrollTop-pad)*(end-start)/grid.clientHeight):'';
      const planner=page?.querySelector('[data-plan-root]');
      const range=planner??page?.querySelector('.cal-toolbar');
      const monthTab=page?.querySelector('[data-cm-tab][aria-pressed=true]')?.dataset.cmTab;
      const mode=sectionView(key,frame?.sectionMode)?frame.sectionMode:
        monthTab?'month-'+monthTab:planner?.dataset.plView==='agenda'&&planner.dataset.planSpan==='day'?'agenda-day':planner?.dataset.plView;
      const density=planner?.dataset.planDensity??page?.querySelector('[data-wg-action=density]')?.value;
      const coords=[layout,overlay.matches?'':Number(!rail.hidden),date,minute,mode,
        density,Number(planner?.dataset.planAllDay==='true'),currentDay(),range?.dataset.windowStart,range?.dataset.windowEnd,range?.dataset.windowStep].join(',');
      const destination=new URL('/',location.origin);
      destination.port=String(target);
      destination.hash=key+'~'+coords;
      if(!readViewPosition(destination.hash.slice(1)))destination.hash=key;
      location.assign(destination.href);
    }finally{button.disabled=false}
  };
  return initial;
}
export function mountWorkspace({rail,activeLayout,month}){
  const supported=document.documentElement.hasAttribute('data-workspace-pane');
  const example=document.documentElement.hasAttribute('data-example-desk');
  const library=example?'示例库':'个人库';
  const nav=document.querySelector('body > header nav');
  const clock=document.querySelector('body > header .clock'),label=clock?.querySelector('span');
  const homeLabel=label?.textContent,homeHint=clock?.title;
  const home=document.createElement('button');
  home.id='review-home';home.type='button';home.innerHTML='<span>返回原排版</span>';
  // Eight layout tabs belong to the home view. On a section page they wait
  // behind one button, next to the way back to the layout in use.
  const chooser=document.createElement('button');
  chooser.id='review-layouts';chooser.type='button';chooser.textContent='切换排版';
  nav.id||='layout-tabs';chooser.setAttribute('aria-controls',nav.id);
  function chooseLayout(on){
    document.body.classList.toggle('choosing-layout',on);
    chooser.setAttribute('aria-expanded',String(on));
    chooser.title=on?'收起八套排版':'选择另一套排版';
  }
  chooseLayout(false);
  const calendar=document.createElement('button');
  calendar.id='live-calendar';calendar.type='button';calendar.textContent=example?'示例日历':'个人日历';
  calendar.title='在这里打开'+library+'的计划与日历';
  document.getElementById('live-calendar')?.remove();
  const again=document.getElementById('again');
  if(again)again.before(calendar);
  else nav.parentElement.append(calendar);
  const view=document.createElement('section');
  view.id='workspace-view';view.hidden=true;view.setAttribute('aria-label',example?'示例工作区':'个人工作区');
  view.innerHTML='<div id="workspace-status" role="status"><span></span><button type="button" id="workspace-retry">重试</button></div>';
  document.body.append(view);
  const status=view.querySelector('#workspace-status'),retry=view.querySelector('button');
  let pane,ready=false,route='',pending='',initial='',timeout,focus,calendarStart;
  let homeDay,shown='',resumeFocus;
  const initialView=mountViewSwitch({rail,activeLayout,currentPane:()=>pane,currentDay:()=>homeDay?.date});
  calendarStart=initialView?.calendar;
  let sectionStart=initialView?.section;
  window.addEventListener('desk:home-date',event=>{
    homeDay=event.detail;
    if(!calendarRoute(route))month?.update(homeDay);
  });
  function address(bookmark=''){
    if(!document.documentElement.hasAttribute('data-live-desk'))return;
    if(!bookmark&&!workspaceBookmark(location.hash.slice(1)))return;
    const mode=activeLayout();
    history.replaceState({...history.state,deskLayout:mode},'','#'+(bookmark||mode));
  }
  function sync(){
    for(const a of rail.querySelectorAll('a[href]')){
      const key=a.hash.slice(1);
      if(!routes.has(key))continue;
      // An older editor can put detached external links back in the rail.
      a.setAttribute('href','#'+key);
      a.removeAttribute('target');a.removeAttribute('referrerpolicy');
      a.querySelector('span + svg')?.remove();
      a.dataset.route=key;
      if(key===route){
        a.setAttribute('aria-current','page');
        // Reveal the open page once. The user may then fold the group again.
        const fold=a.closest('details');
        if(fold&&shown!==route)fold.open=true;
        shown=route;
      }else a.removeAttribute('aria-current');
    }
    if(!route)shown='';
    if(route){
      document.title=library+' · '+workspaceTitle(route,location.hash.slice(1));
      if(pane)pane.title=document.title;
    }
    if(route==='calendar')calendar.setAttribute('aria-current','page');
    else calendar.removeAttribute('aria-current');
  }
  function close(restore=true){
    if(!route)return;
    resumeFocus=null;
    address();
    clearTimeout(timeout);
    route=pending='';view.hidden=true;home.remove();chooser.remove();chooseLayout(false);
    if(label){label.textContent=homeLabel;clock.title=homeHint}
    document.title=document.querySelector('body > iframe.show')?.title||
      (document.documentElement.hasAttribute('data-live-desk')?'日常工作台':'试用排版')+' · '+layoutById.get(activeLayout()).name;
    document.body.classList.remove('workspace-active');
    if(homeDay)month?.update(homeDay);
    window.dispatchEvent(new Event('desk:show-home'));
    sync();
    if(restore&&focus?.isConnected){
      focus.ownerDocument.defaultView.focus();
      focus.focus({preventScroll:true});
    }
    focus=null;
  }
  function message(text,canRetry=false){
    clearTimeout(timeout);
    status.hidden=false;retry.hidden=!canRetry;
    status.querySelector('span').textContent=text;
    if(pane)pane.inert=true;
  }
  function loading(){
    message('正在打开'+pages.get(route)+'…');
    timeout=setTimeout(()=>message('暂时无法打开'+pages.get(route)+'，请确认本机工作台已启动后重试。',true),8000);
  }
  function passView(){
    // Keep the target day in this tab only. A calendar selection is a view
    // change, never an edit or part of a shareable sidebar bookmark.
    if(calendarRoute(route)&&calendarStart)pane.calendarStart=calendarStart;
    calendarStart=null;
    if(sectionStart?.key===route)pane.sectionStart=sectionStart;
    sectionStart=null;
  }
  function load(key=route){
    pane?.remove();
    pane=document.createElement('iframe');
    pane.id='workspace-pane';pane.title=library+' · '+pages.get(route);
    // Hiding the pane clears document.activeElement. Remember the actual
    // editor control while it has focus, without copying its draft.
    pane.addEventListener('load',({currentTarget:frame})=>{
      frame.contentDocument?.addEventListener('focusin',({target})=>{
        frame.editorFocus=target.closest('#modal[open] form')?target:null;
      });
    });
    passView();
    pane.addEventListener('desk:calendar-date',event=>{
      if(event.currentTarget===pane&&!view.hidden)month?.update(event.detail);
    });
    pane.referrerPolicy='no-referrer';
    // Restoring overlapping slots requires confirmation. Reference links
    // may open a separate tab, but the pane cannot replace the workbench.
    pane.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms allow-downloads allow-modals allow-popups');
    ready=false;initial=key;pending=route;
    loading();
    pane.src='/workspace-pane.html?layout='+activeLayout()+'#'+key;
    view.append(pane);
  }
  function request(){
    pending=route;initial='';
    passView();
    loading();
    pane.contentWindow.postMessage({type:'desk:open',route,mode:activeLayout()},location.origin);
  }
  function sendTheme(){
    if(!ready)return;
    const {wbPalette:palette,wbMode:mode}=document.documentElement.dataset;
    if(palette&&mode)pane.contentWindow.postMessage({type:'desk:theme',palette,mode},location.origin);
  }
  document.addEventListener('review:theme',sendTheme);
  function open(key,shortcut){
    key=workspaceBookmark(key)||key;
    const section=entrySection(key);
    if(!section)return;
    // Reusing the pane closes its modal without a page unload. The reading
    // workspace keeps ordinary card drafts in memory across this navigation.
    const doc=pane?.contentDocument,form=doc?.querySelector('#modal[open] form');
    // A task detail uses #item/<id> inside the pane but belongs to Tasks
    // in the shell. Reopening that section must resume the same editor.
    const resume=section===key&&form&&pane.currentSection===key;
    if(!resume){
      const task=form?.hasAttribute('data-task-editor');
      if(task&&form.querySelector('[type=submit]:disabled'))return notice('任务正在保存，请稍后再切换页面。');
      if((task||pane?.sectionMode&&!sectionView(key,pane.sectionMode))&&sectionEditorBusy(doc)){
        if(!window.confirm('当前页面还有未保存的编辑。放弃编辑并切换页面吗？'))return;
      }else if(shortcut&&unfinished(doc))return notice('其他页面还有未提交的输入，请先完成编辑。');
    }
    if(shortcut){
      shortcut.close();
      if(!resume&&key==='calendar'&&calendarDay(shortcut.day))calendarStart={date:shortcut.day};
      if(!resume&&key==='records/cards')sectionStart={key,view:{libraryKind:'note'}};
      dismissNarrow();
    }
    resumeFocus=resume&&(form.contains(pane.editorFocus)?pane.editorFocus:form.querySelector('input:enabled:not([type=hidden]),textarea:enabled,select:enabled,button:enabled'));
    if(!route)focus=document.querySelector('body > iframe.show')?.returnFocus;
    if(!route&&key==='calendar/planner'&&activeLayout()==='week'&&calendarDay(homeDay?.date)){
      calendarStart??={date:homeDay.date,planMode:'week',planSpan:'week'};
    }
    route=section;
    if(!calendarRoute(route)&&homeDay)month?.update(homeDay);
    address(workspaceBookmark(key)||section);
    view.hidden=false;
    if(!home.isConnected)nav.before(home,chooser);
    chooseLayout(false);
    home.title='返回'+layoutById.get(activeLayout()).name;home.setAttribute('aria-label','返回原排版 · '+layoutById.get(activeLayout()).name);
    document.body.classList.add('workspace-active');
    sync();
    if(!supported){message('当前版本需刷新浏览器才能在这里切换。刷新前请先保存当前编辑。');return}
    if(label&&clock.id!=='desk-workspace-switch'){label.textContent=library;clock.title='当前内容来自'+library+'，修改会保存在'+library+'中'}
    if(!pane||section!==key)load(key.toLowerCase());
    else if(ready)request();
    else{pending=route;initial='';loading()}
  }
  function applyTrialControl(selector){
    const frame=document.querySelector('body > iframe.show');
    const doc=frame?.contentDocument;
    const control=doc?.querySelector(selector);
    // Let an unfinished edit keep its selection and text, even for a
    // command that would otherwise re-render the underlying template.
    const editing=doc?.querySelector('dialog[open],.inline-form')||
      [...doc?.querySelectorAll('input:not([type]),input[type=text],textarea')||[]].some(field=>{
        if(field.closest('[hidden]'))return false;
        const capture=field.matches('[name=title],[name=t],[name=quick]')||field.closest('#capture,#quick');
        return capture?!!field.value.trim():field.value!==field.defaultValue;
      });
    close();
    if(editing||!control||control.disabled)return notice(editing?'已保留输入，请先完成当前编辑。':'当前视图中没有可用的操作。');
    frame.touched=true;
    control.click();
  }
  // Changing libraries is a full page load. Never carry a record ID, a
  // provider callback or a draft from one store into the other.
  const changeLibrary=document.getElementById('desk-workspace-switch');
  async function switchTo(section){
    if(!changeLibrary||changeLibrary.disabled)return;
    if(needsDiscardPrompt()&&!window.confirm('还有未提交的输入，切换工作区会放弃草稿。继续切换吗？'))return;
    changeLibrary.disabled=true;
    try{
      await window.workbench?.flush();
      const destination=pages.has(section)?section:activeLayout();
      location.assign((example?'/':'/?example=1')+'#'+destination);
    }finally{changeLibrary.disabled=false}
  }
  if(changeLibrary)changeLibrary.onclick=()=>switchTo(route);
  window.addEventListener('message',event=>{
    if(!pane||event.origin!==location.origin||event.source!==pane.contentWindow)return;
    if(example&&event.data?.type==='desk-personal-settings'&&messageFields(event.data)){
      if(route==='settings'&&!view.hidden)switchTo('settings');
      return;
    }
    const data=event.data;
    if(ready&&route&&!pending&&data?.type==='desk:layout'&&messageFields(data,'mode','index')&&data.mode===activeLayout()){
      const selector=trialControl(data.mode,data.index);
      if(selector)applyTrialControl(selector);
      return;
    }
    if(ready&&route&&!pending&&messageFields(data)){
      if(data.type==='desk:home')close();
      if(data.type==='desk:appearance')document.getElementById('review-theme')?.click();
      if(data.type==='desk:edit-rail')document.getElementById('review-edit')?.click();
      return;
    }
    if(!data)return;
    if(data.type==='desk:unavailable'&&messageFields(data,'route')&&pending&&pending===data.route){
      message(pages.get(pending)+'暂时无法读取本机数据，请重试。',true);
      return;
    }
    if(!pages.has(data.route))return;
    if(!messageFields(data,'route')&&!(messageFields(data,'route','bookmark')&&data.bookmark&&
        workspaceBookmark(data.bookmark)===data.bookmark&&entrySection(data.bookmark)===data.route))return;
    if(data.type==='desk:ready'&&!ready){
      ready=true;sendTheme();
      if(!route)return;
      if(!initial||(!initial.startsWith('item/')&&data.route!==route)||new URL(pane.src).searchParams.get('layout')!==activeLayout()){
        request();return;
      }
    }else if(data.type!=='desk:route'||!ready||!route||(pending&&pending!==data.route))return;
    clearTimeout(timeout);
    pending=initial='';route=data.route;
    address(data.bookmark||route);
    status.hidden=true;pane.inert=false;
    sync();
    if(resumeFocus?.isConnected&&resumeFocus.closest('#modal[open] form')){
      pane.contentWindow.focus();
      resumeFocus.focus({preventScroll:true});
    }
    resumeFocus=null;
  });
  function dismissNarrow(){
    if(!rail.hidden&&matchMedia('(max-width:950px)').matches)document.getElementById('review-toggle')?.click();
  }
  if(supported&&document.documentElement.hasAttribute('data-live-desk')){
    // Reuse the sidebar, even when a customized rail hides the destination.
    // The originating layout remains mounted with its scroll position and drafts.
    openShortcut=(name,day,closeShortcut)=>{
      if(route||!['tasks','projects','calendar','notes'].includes(name))return;
      open(name==='notes'?'records/cards':name,{day,close:closeShortcut});
    };
  }
  rail.addEventListener('desk:pick-date',event=>{
    const day=event.detail;
    if(!calendarDay(day))return;
    const doc=pane?.contentDocument;
    const jump=calendarRoute(route)&&!pending&&doc?.querySelector('#date-jump');
    if(doc?.querySelector('#modal[open] form[data-task-editor] [type=submit]:disabled'))return notice('任务正在保存，请稍后再切换日期。');
    if(unfinished(doc,!jump)){
      if(!window.confirm('日历或当前页面还有未保存的编辑。放弃这些编辑并切换日期吗？'))return;
      for(const dialog of doc.querySelectorAll('dialog[open]'))dialog.close();
    }
    dismissNarrow();
    if(jump){
      jump.value=day;
      jump.dispatchEvent(new Event('change',{bubbles:true}));
      return;
    }
    calendarStart={date:day};
    open('calendar/month');
  });
  rail.addEventListener('click',event=>{
    const a=event.target.closest('a[href]');
    if(!a)return;
    event.preventDefault();
    const key=a.hash.slice(1);
    if(!routes.has(key))return;
    dismissNarrow();
    if(pages.has(key))open(key);
    else{
      const mode=key.slice(5);
      if(layoutById.has(mode))nav.querySelector('a[href="#'+mode+'"]')?.click();
    }
  });
  rail.addEventListener('auxclick',event=>{if(event.target.closest('a'))event.preventDefault()});
  rail.querySelector('#review-desk').onclick=()=>{dismissNarrow();close()};
  calendar.onclick=()=>{dismissNarrow();open('calendar')};
  home.onclick=()=>close();
  chooser.onclick=()=>{
    chooseLayout(chooser.getAttribute('aria-expanded')!=='true');
    if(document.body.classList.contains('choosing-layout'))nav.querySelector('a[aria-current=page]')?.focus();
  };
  document.addEventListener('keydown',event=>{
    if(event.key!=='Escape'||!document.body.classList.contains('choosing-layout')||document.querySelector('dialog[open]'))return;
    chooseLayout(false);chooser.focus();
  });
  retry.onclick=()=>load(initial||route);
  nav.addEventListener('click',event=>{
    const a=event.target.closest('a[href]');
    if(a&&!event.defaultPrevented&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.shiftKey)close(a.hash===location.hash);
  });
  function enter(){
    const url=new URL(location.href),raw=url.hash.slice(1),key=workspaceBookmark(raw)||raw;
    const section=entrySection(key);
    // A layout opened via its URL need not be the saved preference. Keep
    // that live layout under a detail page without changing the preference.
    const current=section&&nav.querySelector('a[aria-current="page"]')?.hash.slice(1);
    close(false);
    // Historical scope parameters never select a different store or renderer.
    if(url.searchParams.has('scope'))url.searchParams.delete('scope');
    let mode=key.startsWith('home/')?key.slice(5):key;
    if(layoutById.has(current))mode=current;
    else if(section&&layoutById.has(history.state?.deskLayout))mode=history.state.deskLayout;
    if(!layoutById.has(mode))try{mode=localStorage.getItem('review:last-home')}catch{}
    url.hash=layoutById.has(mode)?mode:'atlas';
    if(url.href!==location.href)history.replaceState(history.state,'',url);
    if(section)open(key);
  }
  window.addEventListener('hashchange',enter);
  enter();
  return sync;
}
