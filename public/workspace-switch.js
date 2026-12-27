import {layouts,layoutById} from './layout-catalog.js';

export const defaults=[
  ['tasks','任务','jobs'],['calendar','计划与日历','calendar'],['projects','项目','projects'],
  ['goals','目标与规划','goal'],['records/cards','阅读与笔记','records'],['feedback','反馈','feedback'],
  ['review','复盘','review'],['folio','全景工作区','layout'],['database','全部资料','database'],['trash','回收站','repeat'],
  ['settings','设置与数据','settings']
];
export const optional=[
  ['calendar/planner','周排期','calendar'],['records','阅读与记录','book'],['periods','复盘中心','today'],
  ['monitor','待跟进','goal'],['domains','领域看板','records'],['rules','规则与操作','rules'],
  ...layouts.map(m=>['home/'+m.id,'工作台 · '+m.name,'layout'])
];
const routes=new Map([...defaults,...optional].map(([route,name])=>[route,name]));

export const pages=new Map([...routes].filter(([key])=>!key.startsWith('home/')));

// Only the fixed Obsidian destinations and canonical record IDs may enter
// via a bookmark. Messages between windows use section names only.
const destinations=new Set(['settings/google','settings/ollama']);
export function entrySection(key){
  if(pages.has(key))return key;
  if(key==='assistant')return 'tasks';
  if(destinations.has(key))return key.split('/')[0];
  if(typeof key==='string'&&/^(?:item|record)\/[\da-fA-F]{8}-(?:[\da-fA-F]{4}-){3}[\da-fA-F]{12}$/.test(key))return 'database';
  return '';
}
export function messageFields(data,...keys){
  return data&&typeof data==='object'&&Object.keys(data).length===keys.length+1&&
    Object.hasOwn(data,'type')&&keys.every(key=>Object.hasOwn(data,key));
}

// The trial controls use different action names from the old data-backed
// layouts. Only the catalog index crosses the window boundary.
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
  const nav=document.querySelector('body > header nav');
  const clock=document.querySelector('body > header .clock'),label=clock?.querySelector('span');
  const previewLabel=label?.textContent,previewHint=clock?.title;
  const home=document.createElement('button');
  home.id='review-home';home.type='button';home.textContent='工作台';
  home.title='返回试用排版';home.setAttribute('aria-label',home.title);
  const calendar=document.createElement('button');
  calendar.id='live-calendar';calendar.type='button';calendar.textContent='个人日历';
  calendar.title='在这里打开个人库的计划与日历';
  document.getElementById('live-calendar')?.remove();
  document.getElementById('again').before(calendar);
  const view=document.createElement('section');
  view.id='workspace-view';view.hidden=true;view.setAttribute('aria-label','个人工作区');
  view.innerHTML='<div id="workspace-status" role="status"><span></span><button type="button" id="workspace-retry">重试</button></div>';
  document.body.append(view);
  const status=view.querySelector('#workspace-status'),retry=view.querySelector('button');
  let pane,ready=false,route='',pending='',initial='',timeout,focus;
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
    if(route)document.title='个人库 · '+pages.get(route);
    if(route==='calendar')calendar.setAttribute('aria-current','page');
    else calendar.removeAttribute('aria-current');
  }
  function close(restore=true){
    if(!route)return;
    clearTimeout(timeout);
    route=pending='';view.hidden=true;home.remove();
    if(label){label.textContent=previewLabel;clock.title=previewHint}
    document.title='试用排版 · '+layoutById.get(activeLayout()).name;
    document.body.classList.remove('workspace-active');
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
    timeout=setTimeout(()=>message('暂时无法打开个人库，请重试。',true),8000);
  }
  function load(key=route){
    pane?.remove();
    pane=document.createElement('iframe');
    pane.id='workspace-pane';pane.title='个人库 · '+pages.get(route);
    pane.referrerPolicy='no-referrer';
    // Restoring overlapping slots requires confirmation. Reference links
    // may open a separate tab, but the pane cannot replace the workbench.
    pane.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms allow-downloads allow-modals allow-popups allow-popups-to-escape-sandbox');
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
    const section=entrySection(key);
    if(!section)return;
    if(!route)focus=document.querySelector('body > iframe.show')?.returnFocus;
    route=section;
    view.hidden=false;
    if(!home.isConnected)document.getElementById('again').after(home);
    document.body.classList.add('workspace-active');
    sync();
    if(!supported){message('当前版本需刷新浏览器才能在这里切换。试用内容仍在工作台，刷新后会清空。');return}
    if(label){label.textContent='个人库';clock.title='当前内容来自个人库，修改会保存在个人库中'}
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
      [...doc?.querySelectorAll('input:not([type]),input[type=text],textarea')||[]].some(field=>field.value!==field.defaultValue);
    close();
    if(editing||!control||control.disabled){
      const note=document.createElement('div');
      note.className='trial-notice';note.setAttribute('role','status');
      note.textContent=editing?'已保留试用输入，请先完成当前编辑。':'当前视图中没有可用的操作。';
      document.querySelector('.trial-notice')?.remove();
      document.body.append(note);setTimeout(()=>note.remove(),4000);
      return;
    }
    frame.touched=true;
    control.click();
  }
  window.addEventListener('message',event=>{
    if(!pane||event.origin!==location.origin||event.source!==pane.contentWindow)return;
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
    if(!messageFields(data,'route')||!pages.has(data.route))return;
    if(data.type==='desk:ready'&&!ready){
      ready=true;sendTheme();
      if(!route)return;
      if(!initial||(!initial.startsWith('item/')&&data.route!==route)||new URL(pane.src).searchParams.get('layout')!==activeLayout()){
        request();return;
      }
    }else if(data.type!=='desk:route'||!ready||!route||(pending&&pending!==data.route))return;
    clearTimeout(timeout);
    pending=initial='';route=data.route;
    pane.title='个人库 · '+pages.get(route);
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
    const key=location.hash.slice(1);
    close(false);
    if(!entrySection(key)&&key!=='home'&&!routes.has(key))return;
    let mode=key.startsWith('home/')?key.slice(5):'';
    if(!mode)try{mode=localStorage.getItem('daily-workbench:last-layout')}catch{}
    history.replaceState(null,'','#'+(layoutById.has(mode)?mode:'atlas'));
    if(entrySection(key))open(key);
  }
  window.addEventListener('hashchange',enter);
  enter();
  return sync;
}
