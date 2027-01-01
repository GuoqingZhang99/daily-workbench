// Pointer capture keeps a drag in this document even when the browser host
// intercepts native HTML drag-and-drop. Leave a stationary click untouched.
const groups=new WeakMap();
const handles='.move-grip,.zone-grip,[data-drag-grip]';
const presses=new WeakMap();

// A small grip can be retargeted to an adjacent checkbox. Use the original
// contact point. The list and even its drag binding can change before click.
function watchPresses(doc){
  if(presses.has(doc))return presses.get(doc);
  const win=doc.defaultView,state={};
  presses.set(doc,state);
  const clear=()=>{state.last=state.press=state.layer=null};
  function protectFrameEdge(last){
    // At the top edge Chromium can redirect the next tap to a link in the
    // parent. Check the original touch, never the adjusted click coordinate.
    const frame=win.frameElement;
    if(!frame||last.type!=='touch'||last.y>24||!last.layer.hasAttribute('data-press-shield'))return;
    const host=frame.ownerDocument;
    const stop=()=>host.removeEventListener('touchstart',guard,true);
    function guard(event){
      const point=event.touches[0],box=frame.getBoundingClientRect();
      if(state.layer!==last||last.layer.isConnected||event.touches.length!==1||
         win.performance.now()-last.at>=650||host.elementFromPoint(point.clientX,point.clientY)!==frame||
         Math.hypot(point.clientX-box.left-last.x,point.clientY-box.top-last.y)>5)return stop();
      event.preventDefault();
    }
    host.addEventListener('touchstart',guard,{capture:true,passive:false});
    win.setTimeout(stop,650);
  }
  win.addEventListener('pointerdown',event=>{
    if(!event.isPrimary||event.button!==0)return clear();
    const {clientX:x,clientY:y,pointerId:id,pointerType:type}=event;
    const raw=doc.elementFromPoint(x,y);
    const grip=raw?.closest(handles)||event.target.closest(handles);
    // Record the actual layer before a native dismissal or rerender.
    // Keep the original deadline across a burst, never renew it on a repeat.
    const layer=event.target.closest('dialog[open],[popover],[data-press-layer]');
    // Inline editors can redraw the same record in a replacement node.
    // Their stable key distinguishes that case from leaving the editor.
    const scope=layer?.dataset.pressLayer;
    const prev=state.layer;
    const through=prev&&(prev.scope?prev.scope!==scope:prev.layer!==layer)&&prev.type===type&&
      Math.hypot(prev.x-x,prev.y-y)<=5&&win.performance.now()-prev.at<650?prev:null;
    state.layer=through;
    // The outer drawer can close on mousedown, before click. Only a departed
    // full-viewport choice layer opts into shielding that same-point repeat.
    const shield=!grip&&through?.layer.hasAttribute('data-press-shield')&&!through.layer.isConnected;
    if(shield)event.preventDefault();
    state.press={x,y,id,type,grip,raw,layer,scope,through,shield};
    if(grip)state.last=null;
  },true);
  win.addEventListener('pointermove',event=>{
    const {last,layer}=state;
    if(last&&Math.hypot(last.x-event.clientX,last.y-event.clientY)>6)state.last=null;
    if(layer&&Math.hypot(layer.x-event.clientX,layer.y-event.clientY)>5)state.layer=null;
  },true);
  for(const type of ['pointercancel','keydown','wheel'])win.addEventListener(type,clear,true);
  win.addEventListener('blur',clear);
  win.addEventListener('click',event=>{
    const contact=state.press;
    state.press=null;
    if(!contact||!event.detail){state.last=null;return}
    const handleAction=contact.grip?.matches('button')&&contact.grip.contains(event.target);
    if(contact.shield||contact.dragged||contact.grip&&!handleAction){
      event.preventDefault();event.stopImmediatePropagation();state.last=null;return;
    }
    // An outside pointerdown can close a popover after the task row has moved.
    const prior=contact.through;
    const button=event.target.closest('button,[data-complete-id]');
    // A second piece completion has its own named confirmation below.
    const pieceChange=prior?.scope&&state.last?.piece&&button?.dataset.completeId;
    if(prior&&!pieceChange&&(!prior.layer.isConnected||(prior.scope?
       prior.scope!==prior.layer.dataset.pressLayer||!prior.layer.getClientRects().length:
       !prior.layer.matches('dialog[open],:popover-open')))&&
       event.target.closest('button,a[href],[role=button],[role=menuitem]')){
      event.preventDefault();event.stopImmediatePropagation();state.last=null;return;
    }
    if(contact.layer){
      state.layer={layer:contact.layer,scope:contact.scope,x:contact.x,y:contact.y,type:contact.type,at:win.performance.now()};
      protectFrameEdge(state.layer);
    }
    const key=button&&completionId(button),prev=state.last;
    state.last=null;
    // A tap on a deadline or an estimate is informational. A neighbouring
    // task control may run only if it actually contained that touch.
    if(contact.type==='touch'&&contact.raw&&button&&!button.contains(contact.raw)&&
       (key||button.matches('[data-trial-focus],[data-pick],[data-cmd="pick-all"],[data-key^="timer:"],[data-act="timer"],[data-act="focus"],[data-a="play"],[data-act="menu"],[data-a="more"]'))){
      event.preventDefault();event.stopImmediatePropagation();return;
    }
    if(!key)return;
    const {x,y,type}=contact;
    // Start the repeat interval when the first change has been painted.
    // A busy frame can take longer to redraw than the user's second press.
    if(prev&&prev.key!==key&&prev.type===type&&win.performance.now()-prev.at<1000&&Math.hypot(prev.x-x,prev.y-y)<=5){
      const row=button.closest('[data-desk-task],[data-task],[data-row],[data-mt-id],[data-content],[data-record]');
      const title=row?.querySelector('.row-title,.pick,.task-title,.tt,.task-name,.col-title')?.textContent?.trim()
        ||button.getAttribute('aria-label')||button.title||button.textContent.trim();
      if(!win.confirm('原位置已换成另一项。确认操作「'+title+'」吗？')){
        // Dismissing a prompt is not consent to the next tap in a burst.
        // Start again on dismissal, even when the prompt was open for seconds.
        state.last={...prev,at:win.performance.now()};
        event.preventDefault();event.stopImmediatePropagation();return;
      }
    }
    const last=state.last={x,y,type,at:win.performance.now(),key,piece:!!button.dataset.completeId};
    win.requestAnimationFrame(()=>{if(!button.isConnected)last.at=win.performance.now()});
  },true);
  return state;
}
function completionId(button){
  const {completeId,key,cmd,action,act,a,id,v}=button.dataset;
  if(completeId)return completeId;
  if(key?.startsWith('check:'))return key.slice(6);
  if(cmd?.startsWith('tick:'))return cmd.slice(5);
  if(action?.startsWith('toggle:'))return action.slice(7);
  if(act==='toggle')return id;
  if(a==='toggle')return v;
}
// A drop near the edge is still a drop. Give the pointer time to settle
// before scrolling an appointment out from under it.
const edgeDelay=160;
export function bindPointerDrag(root,{selector,start,over,commit,finish,ignore='',signal}){
  const doc=root.ownerDocument||root,win=doc.defaultView;
  const state=watchPresses(doc);
  const bound=groups.get(root)||new Map();groups.set(root,bound);
  bound.get(selector)?.();
  const controller=new AbortController();
  let gesture=null,animation=0;
  const lifecycle=new win.MutationObserver(()=>{if(!root.isConnected)dispose()});
  if(root!==doc)lifecycle.observe(doc,{childList:true,subtree:true});
  const on=(node,type,fn,extra={})=>node.addEventListener(type,fn,{capture:true,signal:controller.signal,...extra});
  const release=()=>{
    const g=gesture;gesture=null;
    if(!g)return;
    win.clearTimeout(g.timer);win.cancelAnimationFrame(animation);animation=0;
    if(g.el.hasPointerCapture?.(g.id))g.el.releasePointerCapture(g.id);
    g.el.classList.remove('pointer-moving');
    doc.documentElement.classList.remove('desk-pointer-drag');
  };
  function cancel(){
    const active=gesture?.active;
    release();
    if(active)finish();
  }
  function dispose(){
    cancel();controller.abort();lifecycle.disconnect();
    if(bound.get(selector)===dispose)bound.delete(selector);
  }
  bound.set(selector,dispose);signal?.addEventListener('abort',dispose,{once:true});
  const locate=g=>doc.elementFromPoint(g.x,g.y);
  function propose(g){
    const target=locate(g);
    return !!(target&&root.contains(target)&&over(target,g.x,g.y));
  }
  function edgeScroll(now){
    const g=gesture;if(!g?.active)return;
    if(!g.el.isConnected){cancel();return}
    let edgeTarget=null;
    for(let node=locate(g);node;node=node.parentElement){
      if(node.scrollHeight<=node.clientHeight+1)continue;
      const viewport=node===doc.scrollingElement;
      if(!viewport&&!/(auto|scroll)/.test(win.getComputedStyle(node).overflowY))continue;
      const {top,bottom}=viewport?{top:0,bottom:win.innerHeight}:node.getBoundingClientRect();
      const edge=Math.min(32,(bottom-top)*0.18);
      const dy=g.y<top+edge?-1:g.y>bottom-edge?1:0;
      if(!dy||(dy<0?node.scrollTop<=0:node.scrollTop+node.clientHeight>=node.scrollHeight-1))continue;
      edgeTarget=node;
      if(node!==g.edgeTarget||dy!==g.edgeDir){
        g.edgeDir=dy;g.edgeSince=now;
      }else if(now-g.edgeSince>=edgeDelay){
        const old=node.scrollTop;node.scrollTop+=dy*7;
        if(node.scrollTop!==old)propose(g);
      }
      break;
    }
    g.edgeTarget=edgeTarget;
    animation=win.requestAnimationFrame(edgeScroll);
  }
  function begin(g){
    if(gesture!==g||!g.el.isConnected||!start(g.el)){cancel();return false}
    g.active=true;g.el.classList.add('pointer-moving');
    if(state.press?.id===g.id)state.press.dragged=true;
    doc.documentElement.classList.add('desk-pointer-drag');
    // A first touch drag can start before the template has keyboard focus.
    // Focus the window, not a row that could scroll into view.
    const frame=win.frameElement;
    if(!doc.hasFocus()&&!doc.hidden&&frame?.matches('iframe.show')&&
       frame.ownerDocument.hasFocus()&&frame.getClientRects().length)win.focus();
    try{g.el.setPointerCapture(g.id)}catch{}
    animation=win.requestAnimationFrame(edgeScroll);return true;
  }
  on(root,'pointerdown',e=>{
    // A new press starts a new interaction, including on a non-draggable
    // column heading, a confirmation button, or a newly-rendered row.
    const target=state.press?.grip||e.target;
    if(gesture){cancel();return}
    if(!e.isPrimary||e.button!==0||e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||
       target.closest('input,select,textarea,[contenteditable="true"],[data-skip-drag]')||
       ignore&&target.closest(ignore))return;
    const el=target.closest(selector);
    if(!el||!root.contains(el)||!el.draggable)return;
    const touch=e.pointerType==='touch'&&!target.closest(handles);
    const g=gesture={id:e.pointerId,el,x:e.clientX,y:e.clientY,touch,active:false};
    if(touch)g.timer=win.setTimeout(()=>begin(g),380);
  });
  // Only replace the native gesture that originated in this binding. Keyboard
  // activation, external drags, section handles and simulated drops stay valid.
  on(root,'dragstart',e=>{
    if(gesture){e.preventDefault();e.stopImmediatePropagation()}
  });
  on(doc,'pointermove',e=>{
    const g=gesture;if(!g||g.id!==e.pointerId)return;
    if(!g.active){
      if(Math.hypot(e.clientX-g.x,e.clientY-g.y)<5)return;
      if(g.touch){cancel();return}
      if(!begin(g))return;
    }
    e.preventDefault();g.x=e.clientX;g.y=e.clientY;
    propose(g);
  },{passive:false});
  on(doc,'pointerup',e=>{
    const g=gesture;if(!g||g.id!==e.pointerId)return;
    if(!g.active){release();return}
    g.x=e.clientX;g.y=e.clientY;
    const ok=propose(g);release();
    if(ok)commit();else finish();
  });
  on(doc,'pointercancel',e=>{if(gesture?.id===e.pointerId)cancel()});
  on(doc,'keydown',e=>{if(e.key==='Escape'&&gesture){e.preventDefault();cancel()}});
  on(root,'touchmove',e=>{if(gesture?.active&&e.cancelable)e.preventDefault()},{passive:false});
  // Focus leaving a select or a task button also emits a capture-phase blur.
  // Only cancelling on actual window deactivation lets the next drag start.
  on(win,'blur',cancel,{capture:false});
  return dispose;
}
