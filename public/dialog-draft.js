// A full navigation can use the browser's prompt. Replacing a frame cannot:
// the shell asks the same question with a cancelable event before it does so.
export function guardDraftNavigation(hasChanges){
  window.addEventListener('desk:check-drafts',event=>{
    if(hasChanges())event.preventDefault();
  });
  window.addEventListener('beforeunload',event=>{
    if(!hasChanges())return;
    event.preventDefault();
    event.returnValue=true;
  });
}

export function confirmDiscard(message='有未保存的修改。要放弃这些修改吗？'){
  return window.confirm(message);
}

// Each stack level replaces the dialog contents. Compare the actual fields
// with their values at entry, including changes made by the time picker.
export function guardDialogDraft(dialog,{back,close}){
  const initial=new WeakMap();
  const snapshot=form=>JSON.stringify([...new FormData(form)]);
  function remember(){
    const form=dialog.querySelector('form');
    if(!form)return;
    initial.set(form,snapshot(form));
    form.dataset.draftGuard='';
  }
  function hasChanges(){
    const form=dialog.open&&dialog.querySelector('form[data-draft-guard]');
    return !!form&&(snapshot(form)!==initial.get(form)||
      [...form.elements].some(field=>field.validity?.badInput));
  }
  function leave(exit){
    if(!hasChanges()||confirmDiscard())return exit();
  }
  guardDraftNavigation(hasChanges);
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
