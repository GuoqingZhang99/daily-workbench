import {mountTheme,openTheme} from './workbench-theme.js';
import {layoutById} from './layout-catalog.js';

const heights={tree:[28,30,34],ledger:[28,30,34],matrix:[26,28,32]};
const template=url=>layoutById.get(url.pathname.split('/').pop().replace(/\.html$/,''));
const layout=template(location);
const entry=(layout,doc,selected)=>({...layout,selected,root:doc.documentElement,rows:heights[layout.id]});
// Week, timeline and daily expose their own two-state spacing switches.
const spacingKey='desk:preview:workbench-spacing.v1.'+layout?.id;
export function roomyRows(){
  try{return localStorage.getItem(spacingKey)==='roomy'}catch{return false}
}
export function rememberRows(roomy){
  try{localStorage.setItem(spacingKey,roomy?'roomy':'normal')}catch{}
}
function views(){
  if(layout)return [entry(layout,document,true)];
  const result=[];
  for(const frame of document.querySelectorAll('iframe[src]')){
    const url=new URL(frame.src,location.href);
    if(url.origin!==location.origin||!template(url))continue;
    const doc=frame.contentDocument;
    if(!doc?.head||doc.location.pathname!==url.pathname)continue;
    result.push(entry(template(url),doc,frame.classList.contains('show')&&frame.getClientRects().length>0));
  }
  return result;
}
let controller,lastTheme;
function globalChanged({palette,mode}){
  if(lastTheme?.palette===palette&&lastTheme.mode===mode)return;
  lastTheme={palette,mode};
  document.dispatchEvent(new Event('review:theme'));
}
export function bindPreviewTheme(){
  const button=document.querySelector('#review-theme[data-wb-theme]');
  if(!button)return false;
  const surface=document.getElementById('review-surface');
  controller=mountTheme({button,surface,preview:true,views,onApply:globalChanged});
  button.hidden=false;
  return true;
}

// Standalone previews use the same scope as the eight-layout review shell.
// The shell owns the only dialog when embedded, including the global modes.
const frame=window.frameElement;
const inReview=!!frame?.ownerDocument.querySelector('#review-theme');
export function openPreviewTheme(trigger){
  if(inReview)frame.dispatchEvent(new CustomEvent('review:appearance',{bubbles:true,detail:trigger}));
  else openTheme(trigger,true);
}
if(layout){
  const css=document.createElement('link');
  css.rel='stylesheet';css.href='./workbench-theme.css';css.dataset.wbFrame='';
  document.head.append(css);
  if(!inReview)controller=mountTheme({preview:true,views});
}else{
  document.addEventListener('review:appearance',event=>openTheme(event.detail,true));
  document.addEventListener('review:sidebar-ready',bindPreviewTheme);
  document.addEventListener('load',event=>{
    if(event.target instanceof HTMLIFrameElement)controller?.apply();
  },true);
  window.addEventListener('hashchange',()=>controller?.apply());
  bindPreviewTheme();
}
