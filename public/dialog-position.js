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

export function placeDialog(dialog,task=false){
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
  for(const el of dialog.querySelectorAll('button,a[href],select,input,textarea,[role=button]')){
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
