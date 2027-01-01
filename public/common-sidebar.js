import {art} from './icons.js';
import {layoutById,layoutAtAddress} from './layout-catalog.js';
import {mountRailEditor} from './rail-editor.js';
import {calendarDay,groups,optional,mountWorkspace} from './workspace-switch.js';

const head=document.querySelector('body > header');
const example=document.documentElement.hasAttribute('data-example-desk');
const canSwitch=document.documentElement.hasAttribute('data-example-available');
const pref='review:sidebar-open';
const activeLayout=()=>layoutAtAddress();
function link([route,name,icon]){
  const a=document.createElement('a');
  a.href='#'+route;
  a.title=name;
  a.innerHTML=art(icon,16)+'<span></span>';
  a.querySelector('span').textContent=name;
  return a;
}
// Calendar arithmetic stays on UTC date strings. Only the initial fallback
// uses the computer's local day, until the workspace publishes its own clock.
function mountMonth(rail){
  const minimum='1900-01-01',maximum='2199-12-31',dayMs=86400000;
  const format=t=>new Date(t).toISOString().slice(0,10);
  const bound=value=>value<minimum?minimum:value>maximum?maximum:value;
  const asMonth=date=>date.slice(0,7)+'-01';
  const offset=t=>(new Date(t).getUTCDay()+6)%7;
  const monday=t=>t-offset(t)*dayMs;
  const now=new Date();
  let today=bound(format(Date.UTC(now.getFullYear(),now.getMonth(),now.getDate())));
  let selected='',monthAt=asMonth(today);
  const current=()=>selected||today;
  const weekdays='一二三四五六日';

  function button(label,icon){
    const el=document.createElement('button');
    el.type='button';el.title=label;el.setAttribute('aria-label',label);
    if(icon)el.innerHTML=art(icon,14);
    return el;
  }
  const month=document.createElement('section');
  month.className='apple-month';month.setAttribute('aria-label','跳转日历日期');
  const bar=document.createElement('div');
  bar.className='apple-month-title';
  const heading=document.createElement('strong');
  heading.setAttribute('aria-live','polite');
  const prev=button('上个月','chevron'),next=button('下个月','chevron'),back=button('回到今天');
  back.textContent='今天';bar.append(heading,prev,back,next);
  const grid=document.createElement('div');
  grid.className='apple-month-days';month.append(bar,grid);

  // Scroll all navigation, including the editor and footer, independently
  // of the date picker. Moving existing nodes preserves the rail editor.
  const scroll=document.createElement('div');
  scroll.className='review-scroll';
  rail.querySelector('p').before(month,scroll);
  while(scroll.nextSibling)scroll.append(scroll.nextSibling);

  function render(focusDay=''){
    const date=new Date(monthAt),year=date.getUTCFullYear(),index=date.getUTCMonth();
    heading.textContent=year+'年'+(index+1)+'月';
    prev.disabled=monthAt===asMonth(minimum);
    next.disabled=monthAt===asMonth(maximum);
    const start=monday(Date.parse(current())),limit=Date.UTC(year,index+1,1);
    const tabStop=focusDay||(asMonth(current())===monthAt?current():monthAt);
    const cells=document.createDocumentFragment();
    for(const name of weekdays){
      const label=document.createElement('span');
      label.textContent=name;cells.append(label);
    }
    for(let week=monday(+date);week<limit;week+=7*dayMs){
      const row=document.createElement('div');
      row.className='apple-month-row';
      if(week===start)row.classList.add('apple-week-band');
      for(let i=0;i<7;i++){
        const day=new Date(week+i*dayMs),key=format(day);
        const cell=button(`${day.getUTCFullYear()}年${day.getUTCMonth()+1}月${day.getUTCDate()}日 周${weekdays[i]}`);
        cell.textContent=day.getUTCDate();cell.dataset.day=key;
        cell.disabled=key<minimum||key>maximum;
        cell.tabIndex=key===tabStop?0:-1;
        if(day.getUTCMonth()!==index)cell.classList.add('apple-outside');
        if(week===start)cell.classList.add('apple-this-week');
        if(key===today)cell.setAttribute('aria-current','date');
        cell.setAttribute('aria-pressed',String(key===current()));
        row.append(cell);
      }
      cells.append(row);
    }
    const focused=grid.contains(document.activeElement);
    grid.replaceChildren(cells);
    if(focused)grid.querySelector('[tabindex="0"]')?.focus({preventScroll:true});
  }
  function move(step){
    const d=new Date(monthAt);
    monthAt=asMonth(bound(format(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+step,1))));
    render();
  }
  function pick(day){
    if(!calendarDay(day))return;
    // Selection is confirmed by update(), so a blocked navigation (for
    // example, an open draft) can't leave the rail on an unaccepted date.
    if(day===current()&&monthAt!==asMonth(day)){monthAt=asMonth(day);render()}
    rail.dispatchEvent(new CustomEvent('desk:pick-date',{detail:day}));
  }
  prev.onclick=()=>move(-1);
  next.onclick=()=>move(1);
  back.onclick=()=>pick(today);
  grid.addEventListener('click',e=>pick(e.target.closest('button[data-day]')?.dataset.day));
  grid.addEventListener('keydown',e=>{
    const day=e.target.dataset.day;
    if(e.ctrlKey||e.metaKey||e.altKey||!calendarDay(day))return;
    const i=offset(day);
    const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7,Home:-i,End:6-i}[e.key];
    if(!Number.isInteger(delta))return;
    e.preventDefault();
    const nextDay=bound(format(Date.parse(day)+delta*dayMs));
    monthAt=asMonth(nextDay);render(nextDay);
  });
  function update({today:clock,date}={}){
    const prior=current(),priorToday=today;
    if(calendarDay(clock))today=clock;
    if(calendarDay(date))selected=date;
    if(prior===current()&&priorToday===today)return;
    if(prior!==current())monthAt=asMonth(current());
    render();
  }
  render();
  return {update};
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
  const month=mountMonth(rail);
  const sync=mountWorkspace({rail,activeLayout,month});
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
  for(const group of groups){
    if(!group.folded){
      const title=document.createElement(group.name?'h3':'hr');
      title.textContent=group.name;container.append(title,...group.links.map(link));
      continue;
    }
    const fold=document.createElement('details'),title=document.createElement('summary');
    title.textContent=group.name;fold.append(title,...group.links.map(link));container.append(fold);
  }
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
  if(document.documentElement.hasAttribute('data-live-desk')&&!head.querySelector('#review-surface')){
    const surface=document.createElement('button');
    surface.id='review-surface';surface.type='button';surface.hidden=true;
    head.querySelector('#review-theme').after(surface);
  }
  style('workbench-theme');
  document.dispatchEvent(new Event('review:sidebar-ready'));
  import('./preview-theme.js');
}
install();
