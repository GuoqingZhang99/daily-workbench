import {art} from './icons.js';
import {canWork,h,primarySlot,trialDialog} from './tree-planner.js';

// One example desk per frame. Only running segments contribute elapsed time.
let active=null,interval;
const elapsed=()=>active.ms+(active.since==null?0:performance.now()-active.since);
function timeText(ms){
  const sec=Math.floor(ms/1000);
  return [Math.floor(sec/3600),Math.floor(sec/60)%60,sec%60].map(n=>String(n).padStart(2,'0')).join(':');
}
function pause(){
  if(active.since==null)return;
  active.ms=elapsed();active.since=null;
  active.task.focusMs=active.ms;
}
function stop(){
  pause();active=null;clearInterval(interval);
}
function start(task){
  if(active)stop();
  active={task,ms:task.focusMs||0,since:performance.now()};
}
function controlState(t){
  const here=active?.task===t,running=here&&active.since!=null;
  const label=(running?'暂停':here||t.focusMs?'继续':'开始')+'专注，'+t.title;
  const icon=running?'<i class="trial-pause"></i>':art('play',13);
  return {running,label,icon};
}
export function focusButton(t){
  if(!canWork(t))return '<span class="trial-focus" aria-hidden="true"></span>';
  const {running,label,icon}=controlState(t);
  return `<button type="button" class="trial-focus" data-skip-drag data-trial-focus="${h(t.id)}"
    title="${h(label)}" aria-label="${h(label)}" aria-pressed="${running}">${icon}</button>`;
}
function tick(){
  if(!active)return;
  const value=timeText(elapsed());
  for(const clock of document.querySelectorAll('[data-focus-clock]'))if(clock.textContent!==value)clock.textContent=value;
}

export function bindFocus(root,{d,notice}){
  if(active&&!canWork(active.task))stop();
  const agenda=root.querySelector('[data-box=agenda]');
  const tasks=new Map(d.tasks.map(t=>[t.id,t]));
  function toggle(t){
    if(!canWork(t))return;
    if(active&&active.task!==t){
      trialDialog('切换专注',`<p>「${h(active.task.title)}」已专注 <b data-focus-clock>${timeText(elapsed())}</b>。</p>
        <p>保留这段时间，切换到「${h(t.title)}」。</p>`,'保留并切换',(_,close)=>{
        close();start(t);paint(t.id);
      });
      return;
    }
    if(!active)start(t);
    else if(active.since==null)active.since=performance.now();
    else pause();
    paint(t.id);
  }
  function paint(restore){
    clearInterval(interval);
    const focused=document.activeElement;
    const action=focused?.dataset.trialTimer;
    root.querySelector('.trial-timebar')?.remove();
    agenda.querySelector('[data-temporary]')?.remove();
    const marked=agenda.querySelector('[data-live-focus]');
    if(marked){
      marked.querySelector('.trial-echo')?.remove();
      marked.classList.remove('focus-entry');delete marked.dataset.liveFocus;delete marked.dataset.focusId;
    }
    for(const button of root.querySelectorAll('button[data-trial-focus]')){
      const t=tasks.get(button.dataset.trialFocus);
      if(!canWork(t))continue;
      // Preserve row elements, edit drafts and scroll positions while timing.
      if(button.dataset.trialFocus===restore||button.hasAttribute('data-trial-current')||active?.task===t){
        const {running,label,icon}=controlState(t);
        button.innerHTML=icon;button.title=label;
        button.setAttribute('aria-label',label);
        button.setAttribute('aria-pressed',String(running));
      }
      button.toggleAttribute('data-trial-current',active?.task===t);
      button.onclick=()=>toggle(t);
    }
    if(!active)return;
    const {task:t,since}=active,paused=since==null;
    const label=paused?'已暂停':'专注中';
    const echo=`<span class="trial-echo">${label} <b data-focus-clock></b></span>`;
    const bar=document.createElement('div');
    bar.className='trial-timebar';bar.dataset.focusId=t.id;
    bar.innerHTML=`${art('timer',16)}<strong title="${h(t.title)}">${h(t.title)}</strong>${echo}
      <button type="button" data-trial-timer="toggle">${paused?'继续':'暂停'}</button>
      <button type="button" data-trial-timer="stop" aria-label="结束专注">结束</button>`;
    root.querySelector('.columns').before(bar);
    bar.querySelector('[data-trial-timer=toggle]').onclick=()=>toggle(t);
    bar.querySelector('[data-trial-timer=stop]').onclick=()=>{
      stop();paint(t.id);
      root.querySelector(`[data-trial-focus="${CSS.escape(t.id)}"]`)?.focus({preventScroll:true});
      notice('已记录专注 '+timeText(t.focusMs)+'，任务状态不变');
    };
    if(action)bar.querySelector(`[data-trial-timer="${action}"]`)?.focus({preventScroll:true});
    const slot=primarySlot(d,t);
    const entry=slot?agenda.querySelector(`[data-desk-slot="${CSS.escape(slot.id)}"]`):document.createElement('div');
    if(entry){
      entry.classList.add('focus-entry');entry.dataset.liveFocus=t.id;entry.dataset.focusId=t.id;
      if(slot)entry.querySelector('.event').insertAdjacentHTML('beforeend',echo);
      else{
        entry.dataset.temporary='';
        entry.innerHTML=`<strong title="${h(t.title)}">临时专注 · ${h(t.title)}</strong>${echo}`;
        agenda.querySelector('.heading,.section-head').after(entry);
      }
    }
    tick();
    if(!paused)interval=setInterval(tick,250);
  }
  paint();
}
