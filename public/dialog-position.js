// Task details open synchronously from several different command dispatchers.
// Only use a pointer during its own click. Keyboard and background repaints
// have no opening point, and normal clicks on the new controls stay enabled.
let activation;
window.addEventListener('click',e=>{activation=e},true);
window.addEventListener('click',()=>{activation=null});

function reset(dialog){
  for(const name of ['translate','inset-block','max-height'])dialog.style.removeProperty(name);
}
function closed({target}){
  if(!target.open)reset(target);
}

// Inline details can rebuild a row and its scrollable ancestors. The caller
// owns the record identity and supplies its replacement after the redraw.
function scrollParents(node){
  const parents=[];
  for(let el=node?.parentElement;el&&el!==document.scrollingElement;el=el.parentElement){
    const style=getComputedStyle(el);
    if(el.scrollTop||el.scrollLeft||/auto|scroll/.test(style.overflow))
      parents.push(el);
  }
  return parents;
}

export function rememberPosition(trigger){
  if(!trigger?.isConnected||trigger.ownerDocument!==document)return ()=>false;
  const x=scrollX,y=scrollY;
  const saved=scrollParents(trigger).map(el=>({el,left:el.scrollLeft,top:el.scrollTop}));
  return (target=trigger,{scroll=true}={})=>{
    if(document.hidden||!document.hasFocus())return false;
    const active=document.activeElement;
    if(active!==target&&active?.matches('input,textarea,select,[contenteditable=true]'))return false;
    const valid=target?.isConnected&&target.ownerDocument===document&&target.getClientRects().length&&
      !target.matches(':disabled')&&!target.closest('[inert],[hidden]')&&getComputedStyle(target).visibility==='visible';
    if(document.querySelector('dialog[open]')&&!target?.closest('dialog[open]'))return false;
    const chain=valid?scrollParents(target):[];
    if(scroll){
      const remaining=new Set(chain);
      for(const {el,left,top} of saved){
        const next=el.isConnected?el:[...remaining].find(n=>el.id?n.id===el.id:
          n.tagName===el.tagName&&el.classList[0]&&n.classList.contains(el.classList[0]));
        if(!next||valid&&!remaining.has(next))continue;
        remaining.delete(next);
        if(next.scrollTop!==top||next.scrollLeft!==left)next.scrollTo({left,top,behavior:'instant'});
      }
      if(scrollX!==x||scrollY!==y)window.scrollTo({left:x,top:y,behavior:'instant'});
    }
    if(!valid)return false;
    const rect=target.getBoundingClientRect();
    if(rect.bottom<=0||rect.top>=innerHeight||rect.right<=0||rect.left>=innerWidth)return false;
    target.focus({preventScroll:true});
    return document.activeElement===target;
  };
}

export function placeDialog(dialog,task=false,whole=false){
  const style=dialog.style;
  if(task&&dialog.open&&!activation?.eventPhase)return;
  reset(dialog);
  if(!task||!activation?.detail)return;
  const {clientX:x,clientY:y}=activation;
  const box=dialog.getBoundingClientRect();
  // Some drawers animate in from the side. Measure both the entry and
  // resting positions, so an immediate second tap is safe too.
  const matrix=getComputedStyle(dialog).transform;
  const transform=matrix==='none'?{e:0,f:0}:new DOMMatrixReadOnly(matrix);
  // Chromium can snap a tap on empty space to a nearby button.
  const gap=activation.pointerType==='touch'?24:10;
  const zones=[];
  // A menu can leave its opener on the backdrop even over empty panel space.
  const regions=whole?[dialog]:dialog.querySelectorAll('button,a[href],select,input,textarea,[role=button]');
  for(const el of regions){
    const r=el.getBoundingClientRect();
    if(!r.width||!r.height||x<r.left-Math.max(0,transform.e)-gap||x>r.right-Math.min(0,transform.e)+gap)continue;
    zones.push([y-r.bottom+Math.min(0,transform.f)-gap,y-r.top+Math.max(0,transform.f)+gap]);
  }
  const clear=dy=>zones.every(([lo,hi])=>dy<=lo||dy>=hi);
  if(clear(0))return;
  dialog.addEventListener('close',closed,{once:true});
  const offsets=zones.flat().sort((a,b)=>Math.abs(a)-Math.abs(b));
  const shift=offsets.find(dy=>box.top+dy>=8&&box.bottom+dy<=innerHeight-8&&clear(dy));
  if(shift!=null){
    // Keep the whole panel on screen even if the viewport shrinks.
    style.translate='0 clamp(min(0px, 50% - 50dvh + 8px), '+shift+'px, max(0px, 50dvh - 50% - 8px))';
  }else{
    // When controls fill the panel, dock on the roomier side of the tap.
    // Use the existing scrolling body instead of adding space above the title.
    const above=y>=innerHeight/2;
    const room=Math.max(y,innerHeight-y)-gap-8;
    style.insetBlock=above?'8px auto':'auto 8px';
    style.maxHeight='min(calc(100dvh - 16px), '+room+'px)';
  }
}
