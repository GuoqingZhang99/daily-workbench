import {mountGrid} from './grid.js';
import {bindInspector} from './inspector.js';

const dockKey='isolated:weekly:task-panel';
let stageObserver;
document.addEventListener('desk:planner-mounted',event=>{
  const shell=event.target;
  if(!shell.matches('[data-plan-root]')||shell.querySelector('.ap-side'))return;
  const desk=shell.closest('#desk');
  if(!desk)return;
  // Move the already-bound elements. Preserve the original controls, their
  // event handlers, unsaved form values, drag state and calendar model.
  const side=document.createElement('aside'),cap=document.createElement('div');
  side.className='ap-side';side.setAttribute('aria-label','排期与待排任务');
  cap.className='ap-cap';
  const drawer=shell.querySelector('.pl-pool');
  drawer.before(side);side.append(cap,drawer);
  cap.append(shell.querySelector('.pl-capacity'));
  const form=shell.querySelector('.pl-window-form');
  if(form)cap.append(form);
  if(event.detail.autoDrawer&&shell.clientWidth<=850&&!drawer.hidden)shell.querySelector('[data-plan=drawer]').click();
  mountPlanner(shell,desk,event.detail.capacity);
});
new MutationObserver(()=>{
  if(!document.querySelector('[data-plan-root]'))stageObserver?.disconnect();
}).observe(document.getElementById('desk'),{childList:true});
const icon='<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><rect x="2.6" y="4.2" width="18.8" height="15.6" rx="3"/><path d="M15.5 5v14M7 12h5m-2.4-2.4L12 12l-2.4 2.4"/></svg>';
function button(title){
  const b=document.createElement('button');b.type='button';b.title=title;b.setAttribute('aria-label',title);return b;
}
function mountPlanner(shell,desk,capacity){
  stageObserver?.disconnect();
  const $=q=>desk.querySelector(q);
  const header=$('.cal-toolbar'),title=header.querySelector('h1'),date=$('#date-jump');
  const [y,m]=date.value.split('-');
  title.setAttribute('aria-label','计划与日历');
  title.dataset.month=y+'年'+Number(m)+'月';
  const label=document.createElement('label');
  label.className='ap-date';label.title='跳至日期';
  label.innerHTML='<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke-width="1.7" stroke="currentColor" stroke-linecap="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18M7 14h2m3 0h1m3 0h1M7 17h1m4 0h1"/></svg>';
  date.before(label);label.append(date);
  const context=document.createElement('div');
  context.className='ap-context';
  const band=$('.gc-band, .gc-demo'),periods=$('details.cal-periods');
  header.querySelector('.cal-toolbar-date').after(context);
  if(band)context.append(band);
  if(periods)context.append(periods);
  // Keep the synchronization status accessible even when the compact
  // toolbar can only fit the switch and the refresh control.
  function calendarStatus(){
    const bar=context.querySelector('.gc-band'), caption=bar?.querySelector('.gc-caption');
    if(!bar||!caption)return;
    const status=caption.textContent.trim(), toggle=bar.querySelector('.gc-toggle');
    if(toggle)toggle.title=status;
    const stamp=status.match(/\d\d:\d\d:\d\d/)?.[0];
    if(bar.dataset.googleMode==='live'&&stamp){
      const refresh=bar.querySelector('.gc-reload');
      if(refresh){refresh.dataset.apChecked=stamp;refresh.title='刷新 · '+status}
    }
    bar.dataset.apStatus=status;
  }
  calendarStatus();
  new MutationObserver(calendarStatus).observe(context,{childList:true});
  const titleBar=shell.querySelector('.pl-weektitle');
  const toggle=titleBar.querySelector('[data-plan=drawer]');
  const dock=button('切换任务栏位置');
  dock.dataset.apDock='';dock.innerHTML=icon;
  const panelTools=document.createElement('div');
  panelTools.className='ap-panel-tools';
  panelTools.append(toggle,dock);
  titleBar.append(panelTools);
  let left=false;try {left=localStorage.getItem(dockKey)==='left'}catch{}
  function paintDock(){
    shell.classList.toggle('ap-left',left);
    const label=left?'将任务栏移到右侧':'将任务栏移到左侧';
    dock.title=label;dock.setAttribute('aria-label',label);
    dock.setAttribute('aria-pressed',String(left));
  }
  dock.onclick=()=>{
    if(toggle.getAttribute('aria-expanded')==='false')toggle.click();
    left=!left;
    try {localStorage.setItem(dockKey,left?'left':'right')}catch{}
    paintDock();
    shell.querySelector('[data-ap-dock]')?.focus({preventScroll:true});
  };
  paintDock();
  function fit(){
    const width=shell.clientWidth;
    shell.classList.toggle('ap-stacked',width<=850);
    const layout=shell.querySelector('.pl-layout');
    const offset=layout.getBoundingClientRect().top+window.scrollY;
    shell.style.setProperty('--ap-available',Math.max(356,window.innerHeight-offset)+'px');
  }
  fit();
  stageObserver=new ResizeObserver(fit);
  for(const el of [shell,header,context,titleBar,document.documentElement])stageObserver.observe(el);
  bindInspector(shell,capacity);
  mountGrid(shell);
}
