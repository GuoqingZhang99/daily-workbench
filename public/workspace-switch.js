import {layouts,layoutById} from './layout-catalog.js';
import {workspaceProfile as profile} from './workspace-profile.js';

export const defaults=[
  ['tasks','任务','jobs'],['calendar','计划与日历','calendar'],['projects','项目','projects'],
  ['goals','目标与规划','goal'],['records/cards','阅读与笔记','records'],['fitness','健身','training'],['feedback','反馈','feedback'],
  ['review','复盘','review'],['panorama','全景工作区','overview'],[profile.route,profile.title,'layout'],
  ['database',profile.labels.database,'database'],['trash','回收站','repeat'],['settings','设置与数据','settings']
];
export const optional=[
  ['calendar/planner','周排期','calendar'],['records','阅读与记录','book'],['periods','复盘中心','today'],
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

export function mountWorkspace({rail,activeLayout}){
  const supported=document.documentElement.hasAttribute('data-workspace-pane');
  const example=document.documentElement.hasAttribute('data-example-desk');
  const library=example?'示例库':'个人库';
  const nav=document.querySelector('body > header nav');
  const clock=document.querySelector('body > header .clock'),label=clock?.querySelector('span');
  const homeLabel=label?.textContent,homeHint=clock?.title;
  const home=document.createElement('button');
  home.id='review-home';home.type='button';home.textContent='工作台';
  home.title=example?'返回示例工作台':'返回个人工作台';home.setAttribute('aria-label',home.title);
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
  let pane,ready=false,route='',pending='',initial='',timeout,focus;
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
      if(key===route)a.setAttribute('aria-current','page');
      else a.removeAttribute('aria-current');
    }
    if(route){
      document.title=library+' · '+workspaceTitle(route,location.hash.slice(1));
      if(pane)pane.title=document.title;
    }
    if(route==='calendar')calendar.setAttribute('aria-current','page');
    else calendar.removeAttribute('aria-current');
  }
  function close(restore=true){
    if(!route)return;
    address();
    clearTimeout(timeout);
    route=pending='';view.hidden=true;home.remove();
    if(label){label.textContent=homeLabel;clock.title=homeHint}
    document.title=document.querySelector('body > iframe.show')?.title||
      (document.documentElement.hasAttribute('data-live-desk')?'日常工作台':'试用排版')+' · '+layoutById.get(activeLayout()).name;
    document.body.classList.remove('workspace-active');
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
  function load(key=route){
    pane?.remove();
    pane=document.createElement('iframe');
    pane.id='workspace-pane';pane.title=library+' · '+pages.get(route);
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
    loading();
    pane.contentWindow.postMessage({type:'desk:open',route,mode:activeLayout()},location.origin);
  }
  function sendTheme(){
    if(!ready)return;
    const {wbPalette:palette,wbMode:mode}=document.documentElement.dataset;
    if(palette&&mode)pane.contentWindow.postMessage({type:'desk:theme',palette,mode},location.origin);
  }
  document.addEventListener('review:theme',sendTheme);
  function open(key){
    key=workspaceBookmark(key)||key;
    const section=entrySection(key);
    if(!section)return;
    if(!route)focus=document.querySelector('body > iframe.show')?.returnFocus;
    route=section;
    address(workspaceBookmark(key)||section);
    view.hidden=false;
    if(!home.isConnected)(again||calendar).after(home);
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
    if(editing||!control||control.disabled){
      const note=document.createElement('div');
      note.className='trial-notice';note.setAttribute('role','status');
      note.textContent=editing?'已保留输入，请先完成当前编辑。':'当前视图中没有可用的操作。';
      document.querySelector('.trial-notice')?.remove();
      document.body.append(note);setTimeout(()=>note.remove(),4000);
      return;
    }
    frame.touched=true;
    control.click();
  }
  // Changing libraries is a full page load. Never carry a record ID, a
  // provider callback or a draft from one store into the other.
  const changeLibrary=document.getElementById('desk-workspace-switch');
  async function switchTo(section){
    if(!changeLibrary||changeLibrary.disabled)return;
    const editing=[...document.querySelectorAll('iframe')].some(frame=>{
      const doc=frame.contentDocument;
      if(!doc)return false;
      if(doc.querySelector('dialog[open] form,.inline-form,[contenteditable=true]:focus'))return true;
      return [...doc.querySelectorAll('textarea,input[name=title],input[name=quick],input[name=t]')]
        .some(el=>el.value.trim()&&el.value!==el.defaultValue);
    });
    if(editing&&!window.confirm('还有未提交的输入，切换工作区会放弃草稿。继续切换吗？'))return;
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
  });
  function dismissNarrow(){
    if(!rail.hidden&&matchMedia('(max-width:950px)').matches)document.getElementById('review-toggle')?.click();
  }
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
