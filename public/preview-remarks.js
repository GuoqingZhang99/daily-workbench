import {bindNoteHints} from './remarks.js';

// One binding per preview document, with the real mutable example model.
// Atlas and Digest already bind their own resolver in atlas-desk.js.
const installed=new WeakSet();
const modes=new Set(['tree','ledger','week','matrix','timeline','daily']);
const targets=[
  '[data-desk-task]', '[data-task]', '.task[data-content]', '.task[data-record]',
  '[data-mt-kind="tasks"][data-mt-id]', '[data-desk-slot]', '[data-mt-slot]',
  '.event[data-act="event"][data-id]', '.event[data-act="task"][data-id]'
].join(',');
const controls=[
  'input','textarea','select','[contenteditable="true"]','[role="menu"]',
  '[data-drag-grip]','.move-grip','.check','.task-ops','.state-indicator',
  '[data-act="toggle"]','[data-act="timer"]','[data-act="menu"]',
  '[data-cmd^="check:"]','[data-action^="check:"]','[data-a="toggle"]'
].join(',');

// A linked appointment reads only its task. Clearing that note must also
// clear the hint, even if the appointment still has an older note of its own.
export function previewRemark(d,{taskId,slotId}){
  const slot=slotId&&d.slots.find(s=>s.id===slotId);
  if(slotId&&(!slot||slot.google||slot.private||slot.trashedAt))return;
  if(slot)taskId=slot.taskId;
  const source=taskId?d.tasks.find(t=>t.id===taskId):slot;
  if(!source||source.private||source.trashedAt)return;
  return {title:source.title,note:source.note??''};
}

export function installPreviewRemarks(win,mode,d){
  if(!modes.has(mode)||installed.has(win.document))return;
  if(!Array.isArray(d?.tasks)||!Array.isArray(d?.slots))return;
  installed.add(win.document);
  bindNoteHints(el=>{
    if(el.closest(controls))return;
    const anchor=el.closest(targets);
    if(!anchor)return;
    const a=anchor.dataset;
    const slotId=a.deskSlot||a.mtSlot||(a.act==='event'&&a.id);
    const taskId=a.deskTask||a.task||a.mtId||a.record||a.content||a.id;
    const hint=previewRemark(d,{taskId,slotId});
    if(hint)return {anchor,...hint};
  },win);
}
