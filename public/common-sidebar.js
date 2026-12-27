import {art} from './icons.js';
import {layoutById} from './layout-catalog.js';
import {mountRailEditor} from './rail-editor.js';
import {defaults,optional,mountWorkspace} from './workspace-switch.js';

const head=document.querySelector('body > header');
const pref='daily-workbench:sidebar-open';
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
  rail.querySelector('p').textContent='个人工作区';
  rail.querySelector('footer').textContent='在个人工作区所做的修改会保存到个人库。试用内容只留在工作台。';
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
  function choose(on){
    display(on);
    try{localStorage.setItem(pref,on?'1':'0')}catch{}
  }
  let initial=matchMedia('(min-width:1060px)').matches;
  try{const value=localStorage.getItem(pref);if(value!==null)initial=value==='1'}catch{}
  display(initial);
  toggle.onclick=()=>choose(rail.hidden);
  veil.onclick=()=>{choose(false);toggle.focus()};
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!rail.hidden&&!document.querySelector('dialog[open]')){choose(false);toggle.focus()}
  });
  const place=()=>document.documentElement.style.setProperty('--review-top',head.offsetHeight+'px');
  new ResizeObserver(place).observe(head);place();
  return rail;
}
function install(){
  const rail=installRail();
  style('common-sidebar');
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
  document.dispatchEvent(new Event('review:sidebar-ready'));
  import('./preview-theme.js');
}
install();
