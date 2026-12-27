// Hover and focus reveal the same current text. Never request a note body,
// calendar description or private data in response to pointer movement.
export function bindNoteHints(resolve,win=window){
 const {document,Element,Node,MutationObserver}=win;
 let current,tip,timer,described,oldDescription,titles=[],blocked=false;
 const hide=()=>{
   win.clearTimeout(timer);tip?.remove();tip=null;
   if(described){
     if(oldDescription==null)described.removeAttribute('aria-describedby');
     else described.setAttribute('aria-describedby',oldDescription);
   }
   for(const [el,title] of titles)if(el.isConnected&&!el.hasAttribute('title'))el.title=title;
   titles=[];described=null;current=null;
 };
 const show=(e,keyboard=false)=>{
   if(blocked||e.buttons||e.pointerType==='touch'||!(e.target instanceof Element))return;
   const result=resolve(e.target);
   if(!result?.anchor||!result.title){hide();return}
   const anchor=result.anchor;
   if(current===anchor)return;
   hide();current=anchor;
   for(let el=e.target;el&&anchor.contains(el);el=el.parentElement){
     if(el.title){titles.push([el,el.title]);el.removeAttribute('title')}
   }
   const draw=()=>{
     if(!anchor.isConnected||!anchor.getClientRects().length||blocked||current!==anchor){hide();return}
     const rect=anchor.getBoundingClientRect();
     const panel=document.createElement('div');
     panel.id='desk-note-hover';panel.setAttribute('role','tooltip');
     panel.setAttribute('popover','manual');
     panel.style.cssText='position:fixed;inset:auto;margin:0;box-sizing:border-box;z-index:5000;max-width:min(350px,calc(100vw - 16px));width:max-content;padding:10px 13px;border-radius:10px;box-shadow:0 4px 18px #16244a22;border:1px solid #dae1ed;background:#fff;color:#20314c;pointer-events:none;text-align:left;overflow-wrap:anywhere;line-height:1.6;font:13px/1.65 "Microsoft YaHei UI",system-ui,sans-serif';
     const label=document.createElement('strong');
     label.textContent=result.title;
     label.style.cssText='display:block;font-weight:610;overflow:hidden;white-space:nowrap;text-overflow:ellipsis';
     const body=document.createElement('div');
     body.textContent=result.note?.trim()||'暂无备注';
     body.style.cssText='display:-webkit-box;white-space:pre-wrap;-webkit-box-orient:vertical;-webkit-line-clamp:7;max-height:min(153px,37vh);overflow:hidden;margin-top:4px;color:#4f5e76';
     panel.append(label,body);
     (anchor.closest('dialog[open]')||document.body).append(panel);tip=panel;
     if(panel.showPopover)panel.showPopover();
     const w=panel.offsetWidth,y=panel.offsetHeight,x=keyboard?rect.left:e.clientX;
     const top=rect.bottom+y+14<win.innerHeight?rect.bottom+7:Math.max(6,rect.top-y-7);
     panel.style.top=top+'px';panel.style.left=Math.max(8,Math.min(win.innerWidth-w-8,x-18))+'px';
     described=keyboard?e.target:anchor;
     oldDescription=described.getAttribute('aria-describedby');
     described.setAttribute('aria-describedby',[oldDescription,panel.id].filter(Boolean).join(' '));
   };
   timer=win.setTimeout(draw,keyboard?90:270);
 };
 const leave=e=>{if(current&&(!(e.relatedTarget instanceof Node)||!current.contains(e.relatedTarget)))hide()};
 document.addEventListener('pointerover',show);
 document.addEventListener('pointerout',leave);
 document.addEventListener('focusin',e=>{if(e.target.matches(':focus-visible'))show(e,true)});
 document.addEventListener('focusout',leave);
 document.addEventListener('pointerdown',hide,true);
 document.addEventListener('dragstart',()=>{blocked=true;hide()},true);
 // Native dragstart can be cancelled by the pointer-based reorder handler.
 // In that case the browser only sends pointerup, never dragend.
 const release=()=>{blocked=false;hide()};
 for(const type of ['dragend','drop','pointerup','pointercancel'])document.addEventListener(type,release,true);
 document.addEventListener('keydown',e=>{if(e.key==='Escape')hide()},true);
 document.addEventListener('scroll',hide,true);
 win.addEventListener('resize',hide);win.addEventListener('blur',release);
 new MutationObserver(()=>{if(current&&!current.isConnected)hide()}).observe(document.body,{childList:true,subtree:true});
 return hide;
}
