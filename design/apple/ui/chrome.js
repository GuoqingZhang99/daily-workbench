// The Apple shell decorates the existing workbench controls. Its server
// supplies the data-source marker; the UI never switches or opens a store.
import {art} from '/icons.js';

const $=selector=>document.querySelector(selector);
const root=document.documentElement;
const identityFor=shared=>shared?{
  name:'Apple 版',brand:'Apple 版',status:'共用数据',
  note:'与正式版共用数据，保存同步'
}:{
  name:'独立预览',brand:'日常工作台',status:'独立预览',
  note:'改动只保存在独立预览库'
};
const withName=(title,name)=>title.replace(/^(?:个人库|示例库|日常工作台|试用排版|独立预览|Apple 版)(?=\s*·|$)/,name);
const overlay=matchMedia('(max-width:950px)');
function button(title,icon){
  const node=document.createElement('button');
  node.type='button';
  node.title=title;
  node.setAttribute('aria-label',title);
  if(icon)node.innerHTML=art(icon,16);
  return node;
}
function label(node,text){
  if(node&&node.textContent!==text)node.textContent=text;
}
function describe(node,name){
  if(node.title!==name)node.title=name;
  if(node.getAttribute('aria-label')!==name)node.setAttribute('aria-label',name);
}
function visiblePane(){
  const view=$('#workspace-view');
  return view&&!view.hidden?view.querySelector('#workspace-pane'):null;
}
function send(data){
  visiblePane()?.contentWindow?.postMessage(data,location.origin);
}

function installAppearance(theme){
  const shortcut=button('切换到夜间模式','moon');
  shortcut.id='apple-surface';
  theme.after(shortcut);
  function sync(){
    const night=root.dataset.wbSurface==='dark';
    shortcut.hidden=theme.hidden;
    describe(shortcut,night?'切换到日间模式':'切换到夜间模式');
    shortcut.innerHTML=art(night?'sun':'moon',17);
  }
  shortcut.onclick=()=>{
    // Use the existing global picker so that palette, layout overrides,
    // storage events and the workspace pane follow the normal code path.
    const choice=root.dataset.wbSurface==='dark'?'light':'dark';
    theme.click();
    const picker=$('#wb-picker[open][data-wb-scope=global]');
    if(!picker)return;
    picker.querySelector(`[data-wb-choose-mode="${choice}"]`)?.click();
    picker.close();
    shortcut.focus({preventScroll:true});
  };
  new MutationObserver(sync).observe(root,{attributes:true,attributeFilter:['data-wb-surface']});
  new MutationObserver(sync).observe(theme,{attributes:true,attributeFilter:['hidden']});
  sync();
}

function install(){
  const head=$('body > header'),rail=$('#review-rail'),theme=$('#review-theme');
  if(!head||!rail||!theme||!$('#workspace-view')||root.hasAttribute('data-apple-shell'))return;
  root.setAttribute('data-apple-shell','');
  head.id='apple-chrome';
  const toggle=$('#review-toggle'),desk=$('#review-desk'),clock=head.querySelector('.clock');
  const calendar=$('#live-calendar'),again=$('#again');
  // Reuse the original controls and registered actions; no second toolbar.
  desk.innerHTML=art('today',21)+'<span></span>';
  toggle.before(desk);
  calendar.innerHTML=art('calendar',17)+'<span>日历</span>';
  describe(calendar,'打开计划与日历');
  again.insertAdjacentHTML('afterbegin',art('repeat',17));
  label(rail.querySelector('p'),'工作区');
  installAppearance(theme);
  const links=rail.querySelector('.review-links');
  function applyIdentity(){
    const shared=root.hasAttribute('data-ap-shared');
    const {name,brand,status,note}=identityFor(shared);
    label(desk.querySelector('span'),brand);
    describe(desk,shared?'Apple 版工作台':brand);
    label(clock.querySelector('span'),status);
    if(clock.title!==note)clock.title=note;
    clock.setAttribute('aria-description',note);
    label(rail.querySelector('footer'),note);
    $('#workspace-view').setAttribute('aria-label',name+'工作区');
    const home=$('#review-home');
    if(home&&!home.querySelector('svg')){
      home.innerHTML=art('arrow',15)+'<span>工作台</span>';
      describe(home,'返回工作台');
    }
    const pane=visiblePane();
    for(const frame of document.querySelectorAll('body>iframe,#workspace-pane')){
      const title=withName(frame.title,name);
      if(frame.title!==title)frame.title=title;
    }
    const title=withName(document.title,name);
    if(document.title!==title)document.title=title;
    const planner=!!pane&&location.hash==='#calendar/planner';
    const hasOwn=!!links.querySelector('a[data-route="calendar/planner"]');
    const parent=links.querySelector('a[data-route="calendar"]');
    if(parent){
      parent.toggleAttribute('data-apple-section',planner&&!hasOwn);
      if(planner&&!hasOwn)parent.setAttribute('aria-current','location');
      else if(parent.getAttribute('aria-current')==='location')parent.removeAttribute('aria-current');
    }
    calendar.toggleAttribute('data-apple-section',planner);
    describe(again,pane?'刷新当前页面数据':'刷新工作台数据');
  }
  const identity=new MutationObserver(applyIdentity);
  identity.observe(root,{attributes:true,attributeFilter:['data-ap-shared']});
  identity.observe(head,{childList:true});
  identity.observe(clock,{attributes:true,attributeFilter:['title'],childList:true,subtree:true});
  identity.observe($('title'),{childList:true});
  identity.observe(links,{childList:true});
  identity.observe($('#workspace-view'),{childList:true,attributes:true,attributeFilter:['hidden']});
  window.addEventListener('hashchange',applyIdentity);
  applyIdentity();

  again.addEventListener('click',event=>{
    if(!visiblePane())return;
    // The normal refresh handler repaints only the eight home frames.
    event.stopImmediatePropagation();
    send({type:'desk:refresh'});
    if(!matchMedia('(prefers-reduced-motion:reduce)').matches)
      again.querySelector('svg')?.animate([{transform:'rotate(0deg)'},{transform:'rotate(360deg)'}],{duration:380,easing:'ease-out'});
  },true);

  function initialRail(){
    if(overlay.matches||!rail.hidden||root.hasAttribute('data-arrived-from-view'))return;
    try{if(localStorage.getItem('review:sidebar-open')===null)toggle.click()}catch{}
  }
  initialRail();
  overlay.addEventListener('change',initialRail);
}

if($('#review-theme')&&$('#review-rail')?.dataset.navigation==='workspace-pane')install();
else document.addEventListener('review:sidebar-ready',install,{once:true});
