// Pointer capture keeps a drag in this document even when the browser host
// intercepts native HTML drag-and-drop. Leave a stationary click untouched.
const groups=new WeakMap();
// A drop near the edge is still a drop. Give the pointer time to settle
// before scrolling an appointment out from under it.
const edgeDelay=160;
export function bindPointerDrag(root,{selector,start,over,commit,finish,ignore='',signal}){
  const doc=root.ownerDocument||root,win=doc.defaultView;
  const bound=groups.get(root)||new Map();groups.set(root,bound);
  bound.get(selector)?.();
  const controller=new AbortController();
  let gesture=null,skipClick=false,animation=0,clickTimer;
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
    cancel();controller.abort();lifecycle.disconnect();win.clearTimeout(clickTimer);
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
    doc.documentElement.classList.add('desk-pointer-drag');
    try{g.el.setPointerCapture(g.id)}catch{}
    animation=win.requestAnimationFrame(edgeScroll);return true;
  }
  on(root,'pointerdown',e=>{
    // A new press starts a new interaction, including on a non-draggable
    // column heading, a confirmation button, or a newly-rendered row.
    skipClick=false;win.clearTimeout(clickTimer);
    if(gesture){cancel();return}
    if(!e.isPrimary||e.button!==0||e.defaultPrevented||e.ctrlKey||e.metaKey||e.altKey||
       e.target.closest('input,select,textarea,[contenteditable="true"],[data-skip-drag]')||
       ignore&&e.target.closest(ignore))return;
    const el=e.target.closest(selector);
    if(!el||!root.contains(el)||!el.draggable)return;
    const touch=e.pointerType==='touch'&&!e.target.closest('.move-grip,[data-drag-grip]');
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
    const ok=propose(g);release();skipClick=true;
    clickTimer=win.setTimeout(()=>{skipClick=false},420);
    if(ok)commit();else finish();
  });
  on(doc,'pointercancel',e=>{if(gesture?.id===e.pointerId)cancel()});
  on(doc,'keydown',e=>{if(e.key==='Escape'&&gesture){e.preventDefault();cancel()}});
  on(root,'touchmove',e=>{if(gesture?.active&&e.cancelable)e.preventDefault()},{passive:false});
  // Focus leaving a select or a task button also emits a capture-phase blur.
  // Only cancelling on actual window deactivation lets the next drag start.
  on(win,'blur',cancel,{capture:false});
  on(root,'click',e=>{if(skipClick&&e.detail){skipClick=false;e.preventDefault();e.stopImmediatePropagation()}});
  return dispose;
}
