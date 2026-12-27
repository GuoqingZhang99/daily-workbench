// A view supplies its own current task, schedule and commands. Only the
// interaction and placement of this popover belong here.
if(typeof document!=='undefined'&&!document.querySelector('link[data-status-menu]')){
  const style=document.createElement('link');
  style.rel='stylesheet';style.dataset.statusMenu='';style.href=new URL('./status-menu.css',import.meta.url).href;
  document.head.append(style);
}
const symbols={
  open:'<circle cx="10" cy="10" r="7"/>',
  doing:'<circle cx="10" cy="10" r="7"/><path d="M10 5a5 5 0 0 1 0 10z" fill="currentColor" stroke="none"/>',
  question:'<path d="M3.4 10a6.6 6.6 0 1 1 4.1 6.1L3 17l.9-4.5A6.6 6.6 0 0 1 3.4 10Z"/><path d="M8 8a2 2 0 1 1 3 1.7q-1 .6-1 1.5M10 13.5v.1"/>',
  waiting:'<circle cx="10" cy="10" r="7"/><path d="M8 7v6m4-6v6"/>',
  backlog:'<path d="M3 4h14v12H3zM3 11h4l1 2h4l1-2h4M7 7h6"/>',
  done:'<circle cx="10" cy="10" r="7"/><path d="m6.5 10 2.5 2.5 4.5-5"/>',
  cancelled:'<circle cx="10" cy="10" r="7"/><path d="m7.5 7.5 5 5m0-5-5 5"/>',
  check:'<path d="m3.5 10 4 4 9-9" stroke-width="2"/>',
  important:'<path d="M4 17V3c4-3 8 3 12 0v9c-4 3-8-3-12 0"/>',
  urgent:'<path d="m11 2-8 10h6l-1 6 9-11h-7z"/>',
  calendar:'<rect x="3" y="4" width="14" height="13" rx="2"/><path d="M3 8h14M7 2v4m6-4v4"/>',
  chevron:'<path d="m8 5 5 5-5 5"/>'
};
function icon(key){
  return `<svg aria-hidden="true" class="sm-${key}" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${symbols[key]||symbols.open}</svg>`;
}
let active;
export function closeStatusMenu(refocus=false){active?.close(refocus)}
export function showStatusMenu(options){
  const {trigger,labels,current,flags,schedule,select,flag,commandKey,focus='selected'}=options;
  if(active?.trigger===trigger){closeStatusMenu(true);return}
  closeStatusMenu();
  const pop=document.createElement('div');
  const abort=new AbortController(),capture={capture:true,signal:abort.signal};
  pop.className='desk-stage-menu';pop.id=options.id||'desk-stage-popover';
  pop.setAttribute('role','menu');pop.setAttribute('aria-label','任务状态和标记');
  pop.setAttribute('popover','manual');
  const rows=[];
  function option(parent,type,key,label,checked){
    const button=document.createElement('button');
    button.className='sm-option';button.type='button';button.tabIndex=-1;
    button.setAttribute('role','menuitem'+(type==='stage'?'radio':type==='flag'?'checkbox':''));
    if(type!=='schedule')button.setAttribute('aria-checked',String(!!checked));
    button.setAttribute('data-select-'+type,key);
    if(commandKey)button.dataset.key=commandKey(type,key);
    button.innerHTML=icon(key)+'<span></span>'+icon(type==='schedule'?'chevron':'check');
    button.querySelector('span').textContent=label;
    rows.push(button);parent.append(button);return button;
  }
  for(const [key,label] of Object.entries(labels))option(pop,'stage',key,label,key===current);
  const markers=document.createElement('div');markers.className='sm-markers';
  markers.setAttribute('role','group');markers.setAttribute('aria-label','独立标记');pop.append(markers);
  option(markers,'flag','important','重要',flags.important);
  option(markers,'flag','urgent','紧急',flags.urgent);
  if(schedule){
    const b=option(pop,'schedule','calendar',schedule.label||'安排日程');
    if(schedule.title)b.title=schedule.title;
    if(schedule.time){
      const t=document.createElement('small');t.textContent=schedule.time;b.lastElementChild.before(t);
    }
    b.classList.add('sm-schedule');
  }
  const error=document.createElement('div');error.hidden=true;error.setAttribute('role','alert');pop.append(error);
  let anchor=trigger;
  const place=()=>{
    if(!anchor?.isConnected)anchor=options.resolveAnchor?.();
    if(!anchor?.getClientRects().length)return close(false);
    if(active?.close===close)active.trigger=anchor;
    anchor.setAttribute('aria-expanded','true');anchor.setAttribute('aria-controls',pop.id);
    const r=anchor.getBoundingClientRect(),pad=8,gap=4;
    const edge=anchor.closest('.todo-scroll,.ah-list-window,.taskrows')?.getBoundingClientRect();
    if(r.bottom<=Math.max(0,edge?.top||0)||r.top>=Math.min(innerHeight,edge?.bottom||innerHeight))return close(false);
    const roomAbove=r.top-pad-gap,roomBelow=innerHeight-r.bottom-pad-gap;
    const natural=pop.scrollHeight+2,above=roomBelow<natural&&roomAbove>roomBelow;
    const max=Math.max(0,above?roomAbove:roomBelow);
    pop.style.maxHeight=Math.min(max,innerHeight-2*pad)+'px';
    const x=Math.min(r.left,innerWidth-pop.offsetWidth-pad);
    const y=above?r.top-gap-pop.offsetHeight:r.bottom+gap;
    pop.style.left=Math.max(pad,x)+'px';pop.style.top=Math.max(pad,y)+'px';
  };
  function close(refocus){
    if(abort.signal.aborted)return;
    abort.abort();observer.disconnect();
    if(pop.matches(':popover-open'))pop.hidePopover();
    pop.remove();
    if(anchor){
      anchor.removeAttribute('aria-controls');anchor.setAttribute('aria-expanded','false');
      if(refocus&&anchor.isConnected)anchor.focus({preventScroll:true});
    }
    if(active?.close===close)active=null;
  }
  const observer=new ResizeObserver(place);
  active={trigger,close};
  (trigger.closest('dialog[open]')||document.body).append(pop);
  if(pop.showPopover)pop.showPopover();
  observer.observe(pop);
  // Some layouts batch a redraw until pointer release. A replaced row needs
  // a fresh anchor even if the menu itself hasn't changed size.
  const redraw=new MutationObserver(()=>{if(!anchor?.isConnected)place()});
  redraw.observe(document.body,{childList:true,subtree:true});
  abort.signal.addEventListener('abort',()=>redraw.disconnect(),{once:true});
  window.addEventListener('resize',place,capture);
  document.addEventListener('scroll',e=>{if(!pop.contains(e.target))place()},capture);
  document.addEventListener('pointerdown',e=>{if(!pop.contains(e.target)&&!anchor?.contains(e.target))close(false)},capture);
  const focusItem=b=>{
    b.focus({preventScroll:true});
    if(b.offsetTop<pop.scrollTop)pop.scrollTop=b.offsetTop;
    if(b.offsetTop+b.offsetHeight>pop.scrollTop+pop.clientHeight)pop.scrollTop=b.offsetTop+b.offsetHeight-pop.clientHeight;
  };
  document.addEventListener('keydown',e=>{
    const key=e.key;
    if(key==='Escape'||key==='Tab'){
      if(key==='Escape'){e.preventDefault();e.stopImmediatePropagation()}
      close(true);return;
    }
    const i=rows.indexOf(document.activeElement);
    const side=key==='ArrowRight'||key==='ArrowLeft';
    if(side&&!markers.contains(document.activeElement))return;
    if(!side&&!['ArrowDown','ArrowUp','Home','End'].includes(key))return;
    e.preventDefault();e.stopImmediatePropagation();
    const target=side?markers.children[Number(key==='ArrowRight')]:
      key==='Home'?rows[0]:key==='End'?rows.at(-1):rows[(i+(key==='ArrowDown'?1:-1)+rows.length)%rows.length];
    focusItem(target);
  },capture);
  pop.addEventListener('click',async e=>{
    const button=e.target.closest('button');
    if(!button||button.disabled)return;
    e.stopPropagation();
    const {selectStage,selectFlag,selectSchedule}=button.dataset;
    if(selectSchedule){close(false);return schedule.run()}
    if(selectStage===current){close(true);return}
    for(const b of rows)b.disabled=true;
    try{
      if(selectFlag){
        const next=button.getAttribute('aria-checked')!=='true';
        await flag(selectFlag,next);
        if(!pop.isConnected)return;
        button.setAttribute('aria-checked',String(next));place();
        for(const b of rows)b.disabled=false;
        focusItem(button);
      }else{
        await select(selectStage);
        close(true);
      }
    }catch(err){
      if(!pop.isConnected)return options.report?.(err);
      error.textContent=err.message;error.hidden=false;
      if(err.code!==409)for(const b of rows)b.disabled=false;
      place();
    }
  });
  place();
  const target=focus==='first'?rows[0]:focus==='last'?rows.at(-1):focus==='important'||focus==='urgent'?
    markers.querySelector('[data-select-flag="'+focus+'"]'):pop.querySelector('[data-select-stage][aria-checked=true]');
  focusItem(target||rows[0]);
}
