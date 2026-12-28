import {art} from './icons.js';
import {layoutById} from './layout-catalog.js';
import {mountRailEditor} from './rail-editor.js';
import {defaults,optional,mountWorkspace} from './workspace-switch.js';

const head=document.querySelector('body > header');
const example=document.documentElement.hasAttribute('data-example-desk');
const canSwitch=document.documentElement.hasAttribute('data-example-available');
const pref='review:sidebar-open';
function activeLayout(){
  const key=location.hash.slice(1);
  return layoutById.has(key)?key:'atlas';
}
function link([route,name,icon]){
  const a=document.createElement('a');
  a.href='#'+route;
  a.title=name;
  a.innerHTML=art(icon,16)+'<span></span>';
  a.querySelector('span').textContent=name;
  return a;
}
function describeRail(rail){
  rail.dataset.personal='true';
  rail.querySelector('p').textContent=example?'示例工作区':'个人工作区';
  rail.querySelector('footer').textContent=example?'八种排版与侧栏共用示例。修改只保存到本机示例库。':document.documentElement.hasAttribute('data-live-desk')
    ?'八种排版与侧栏共用本机数据。修改后自动保存。'
    :'个人工作台和侧栏共用本机个人库。试用排版的修改只保留在当前页面。';
  const title=document.createElement('button');
  title.type='button';title.className='review-title';title.id='review-desk';
  title.innerHTML=art('today',19)+'日常工作台';
  rail.querySelector('.review-title')?.remove();rail.prepend(title);
  const sync=mountWorkspace({rail,activeLayout});
  rail.dataset.navigation='workspace-pane';
  rail.dataset.localPane='true';
  return sync;
}
function style(name){
  const address='./'+name+'.css';
  if(document.querySelector('link[href="'+address+'"]'))return;
  const css=document.createElement('link');
  css.rel='stylesheet';css.href=address;document.head.append(css);
}
function installRail(){
  const toggle=document.createElement('button');
  const rail=document.createElement('aside');
  const veil=document.createElement('button');
  toggle.type='button';toggle.id='review-toggle';toggle.setAttribute('aria-controls','review-rail');
  toggle.innerHTML=art('toggle',16)+'<span></span>';
  rail.id='review-rail';rail.setAttribute('aria-label','工作区侧栏');
  veil.type='button';veil.id='review-dismiss';veil.setAttribute('aria-label','关闭工作区侧栏');veil.tabIndex=-1;
  head.prepend(toggle);head.after(rail,veil);
  function display(on){
    rail.hidden=veil.hidden=!on;
    toggle.setAttribute('aria-expanded',String(on));
    toggle.title=on?'收起侧栏':'展开侧栏';
    toggle.setAttribute('aria-label',toggle.title);
    toggle.lastElementChild.textContent=toggle.title;
    document.body.classList.toggle('review-open',on);
  }
  // A desktop rail occupies its own column. A narrow rail covers the page,
  // so opening or dismissing it must not change the saved desktop choice.
  const overlay=matchMedia('(max-width:950px)');
  let docked=false;
  try{docked=localStorage.getItem(pref)==='1'}catch{}
  function choose(on){
    display(on);
    if(overlay.matches)return;
    docked=on;
    try{localStorage.setItem(pref,on?'1':'0')}catch{}
  }
  const resizeRail=()=>display(!overlay.matches&&docked);
  resizeRail();
  overlay.addEventListener('change',resizeRail);
  toggle.onclick=()=>choose(rail.hidden);
  veil.onclick=()=>{choose(false);toggle.focus()};
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!rail.hidden&&!document.querySelector('dialog[open]')){choose(false);toggle.focus()}
  });
  const place=()=>document.documentElement.style.setProperty('--review-top',head.offsetHeight+'px');
  new ResizeObserver(place).observe(head);place();
  return rail;
}
// An old, edited preview may still own the toggle and iframe. Reuse them
// rather than injecting another click handler or reloading the document.
function install(){
  if(document.documentElement.hasAttribute('data-live-desk')){
    let clock=head.querySelector('.clock');
    if(canSwitch&&!clock.id){
      const button=document.createElement('button');
      button.type='button';button.id='desk-workspace-switch';button.className='clock';
      button.append(...clock.childNodes);
      button.insertAdjacentHTML('beforeend',art('repeat',13));
      clock.replaceWith(button);clock=button;
    }
    clock.querySelector('span').textContent=example?'示例库':'个人库';
    clock.title=canSwitch?(example?'切换到个人库':'切换到示例库'):'八种排版与侧栏共用同一份个人数据';
    if(canSwitch)clock.setAttribute('aria-label',clock.title);
  }
  const old=document.querySelector('#review-rail');
  if(old?.dataset.navigation==='workspace-pane')return;
  if(old){
    const sheet=document.querySelector('link[href*="common-sidebar.css"]');
    if(sheet)sheet.href='./common-sidebar.css?workspace-pane';else style('common-sidebar');
  }else style('common-sidebar');
  if(old?.querySelector('#review-edit')){
    // An earlier editor owns its detached links and any unsaved dialog.
    // Upgrade those links as the editor puts them back into the rail.
    const refresh=describeRail(old);
    new MutationObserver(refresh).observe(old.querySelector('.review-links'),{childList:true});
    window.addEventListener('hashchange',refresh);
    refresh();
    return;
  }
  const rail=old||installRail();
  style('rail-editor');
  rail.innerHTML='<p></p><div class="review-links"></div>'+
    '<button type="button" id="review-edit">'+art('pencil',14)+'编辑导航</button>'+
    '<footer></footer>';
  const refresh=describeRail(rail);
  const container=rail.querySelector('.review-links'),button=rail.querySelector('#review-edit');
  container.append(...defaults.map(link));
  const extra=optional.map(link);
  const changeMode=()=>{
    const mode=activeLayout();
    button.title='编辑'+layoutById.get(mode).name+'的常驻导航';
    mountRailEditor({container,button,scope:'preview',mode,extra,onApply:refresh});
  };
  window.addEventListener('hashchange',changeMode);changeMode();
  if(!head.querySelector('[data-wb-theme]')){
    const theme=document.createElement('button');
    theme.id='review-theme';theme.type='button';theme.dataset.wbTheme='';
    theme.title='工作台配色';theme.setAttribute('aria-label',theme.title);
    theme.hidden=true;theme.innerHTML=art('theme',16);
    head.querySelector('nav').after(theme);
  }
  style('workbench-theme');
  document.dispatchEvent(new Event('review:sidebar-ready'));
  import('./preview-theme.js');
}
install();
