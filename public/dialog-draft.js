// A full navigation can use the browser's prompt. Replacing a frame cannot:
// the shell asks the same question with a cancelable event before it does so.
export function guardDraftNavigation(hasChanges,signal){
  window.addEventListener('desk:check-drafts',event=>{
    if(hasChanges())event.preventDefault();
  },{signal});
  // A mounted layout reports to the shell's single unload prompt. An
  // independent document still owns its native prompt.
  if(window.frameElement?.ownerDocument.defaultView?.workbench?.ownsFrame?.(window))return;
  window.addEventListener('beforeunload',event=>{
    if(!hasChanges())return;
    event.preventDefault();
    event.returnValue=true;
  },{signal});
}

export function confirmDiscard(message='有未保存的修改。要放弃这些修改吗？'){
  return window.confirm(message);
}

// A task editor and the links beside it can replace the same dialog.
// Record the actual initial values, including defaults selected in code.
const originals=new WeakMap();
const snapshot=form=>JSON.stringify([...new FormData(form)]);
export function rememberDraft(form){
  originals.set(form,snapshot(form));
  form.dataset.draftGuard='';
}
export function changedDraft(form){
  return !!form&&originals.has(form)&&(snapshot(form)!==originals.get(form)||
    [...form.elements].some(field=>field.validity?.badInput));
}

// Reconciliation updates existing objects in place, including their revisions.
// Keep the actual versions that supplied the fields when this editor opened.
export function draftVersions(d,...records){
  const starting=records.filter(Boolean).map(r=>[r.id,r.rev??d.live?.currentRevision?.(r.id)]);
  return ()=>!d.live?.currentRevision||starting.every(([id,rev])=>rev!=null&&d.live.currentRevision(id)===rev);
}

export async function saveDraft(d,form,current,apply){
  const dialog=form.closest('dialog');
  if(!dialog?.open||dialog.dataset.saving)return;
  function error(text){
    // The host defers painting while a modal or inline row is being edited.
    // Leave the inputs alone until the user closes a rejected edit.
    if(!form.dataset.rejected){
      form.dataset.rejected='true';
      dialog.addEventListener('close',()=>{
        if(!dialog.open&&form.dataset.rejected)d.live?.refreshProjection?.();
      },{once:true});
    }
    let alert=form.querySelector('[role=alert]');
    if(!alert){
      alert=document.createElement('p');alert.setAttribute('role','alert');
      alert.className='error';form.querySelector('footer')?.before(alert);
      if(!alert.isConnected)form.append(alert);
    }
    alert.textContent=text;
    alert.scrollIntoView({block:'nearest'});
  }
  const stale='记录已在别处更改，输入已保留。请先复制需要的内容，重新打开查看最新记录。';
  if(!current()){error(stale);return}
  const result=apply();
  if(!result||!d.live?.flush)return result;
  dialog.dataset.saving='true';
  dialog.setAttribute('aria-busy','true');
  form.inert=true;
  try{
    if(!await d.live.flush(form)){
      error(current()?'没有确认保存，输入已保留。检查连接和最新记录后再试。':stale);
      return;
    }
    delete form.dataset.rejected;
    return result;
  }finally{
    form.inert=false;
    dialog.removeAttribute('aria-busy');
    delete dialog.dataset.saving;
  }
}

// Skipping the app's shortcut alone still lets the browser dispatch a
// dialog cancel for the Escape used to dismiss the IME candidate list.
export function guardCompositionEscape(dialog){
  let previous;
  function restore(){
    if(previous===undefined)return;
    if(previous===null)dialog.removeAttribute('closedby');
    else dialog.setAttribute('closedby',previous);
    previous=undefined;
  }
  dialog.addEventListener('keydown',event=>{
    if(event.key!=='Escape'||event.target.closest('dialog[open]')!==dialog)return;
    if(!event.isComposing&&event.keyCode!==229)return restore();
    // Leave the actual key's default action to the input method.
    if('closedBy' in dialog){
      if(previous===undefined)previous=dialog.getAttribute('closedby');
      dialog.closedBy='none';
    }else event.preventDefault();
    event.stopImmediatePropagation();
  });
  for(const type of ['keyup','compositionend','close'])dialog.addEventListener(type,restore);
}

// The host decides which controls leave the form and which only edit it.
// Capture Escape before a repeated native cancel can close without consent.
function protectUnfocused(dialog,handle,signal){
  // Saving makes the editor inert and can leave the event on the body.
  // Never redirect a key from another control or an overlaid dialog.
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&event.target===document.body&&dialog.open&&
       document.querySelectorAll('dialog[open]').length===1)handle(event);
  },{capture:true,signal});
}
export function guardFormExit(dialog,leaves,{temporary=false}={}){
  guardCompositionEscape(dialog);
  const busy=()=>!!dialog.dataset.saving;
  const changed=()=>dialog.open&&(busy()||changedDraft(dialog.querySelector('form')));
  const controller=temporary?new AbortController():null;
  if(controller)dialog.addEventListener('close',()=>controller.abort(),{once:true});
  guardDraftNavigation(changed,controller?.signal);
  dialog.addEventListener('click',e=>{
    if(!leaves(e.target)||!changed()||!busy()&&confirmDiscard())return;
    e.preventDefault();e.stopImmediatePropagation();
  },true);
  function escape(e){
    if(e.key!=='Escape'||e.isComposing||e.keyCode===229||e.defaultPrevented||!changed())return;
    if(e.target.matches('input[type=search]')&&e.target.value)return;
    e.preventDefault();e.stopImmediatePropagation();
    if(!busy()&&!e.repeat&&confirmDiscard())dialog.close();
  }
  dialog.addEventListener('keydown',escape,true);
  protectUnfocused(dialog,escape,controller?.signal);
  dialog.addEventListener('cancel',e=>{
    if(changed()&&(busy()||!confirmDiscard()))e.preventDefault();
  },true);
}

// Each stack level replaces the dialog contents. Compare the actual fields
// with their values at entry, including changes made by the time picker.
export function guardDialogDraft(dialog,{back,close}){
  guardCompositionEscape(dialog);
  function remember(){
    const form=dialog.querySelector('form');
    if(form)rememberDraft(form);
  }
  const hasChanges=()=>dialog.open&&changedDraft(dialog.querySelector('form'));
  const saving=()=>dialog.inert||dialog.matches('[aria-busy=true]')||
    !!dialog.querySelector('form[inert],form[data-saving],[data-saving]:disabled');
  function leave(exit){
    if(!saving()&&(!hasChanges()||confirmDiscard()))return exit();
  }
  guardDraftNavigation(hasChanges);
  // Repeated native cancel events can become non-cancelable. Handle an
  // unconsumed Escape on the edited dialog before the browser gets that far.
  function escape(event){
    if(event.key!=='Escape'||event.defaultPrevented||event.isComposing||event.keyCode===229||
       !dialog.open||event.target!==document.body&&event.target.closest('dialog[open]')!==dialog)return;
    if(event.target.matches('input[type=search]')&&event.target.value||
       event.target.closest('[popover]')||!saving()&&!hasChanges())return;
    event.preventDefault();event.stopImmediatePropagation();
    if(!event.repeat)leave(back);
  }
  dialog.addEventListener('keydown',escape);
  protectUnfocused(dialog,escape);
  dialog.addEventListener('cancel',event=>{
    event.preventDefault();
    leave(back);
  });
  dialog.addEventListener('click',event=>{
    if(event.target!==dialog)return;
    const r=dialog.getBoundingClientRect();
    if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)leave(close);
  });
  return {remember,leave};
}
