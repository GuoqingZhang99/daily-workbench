// Atlas and Digest share the same screen code for live data and isolated samples.
import {makeDesk,isOpenTask} from './dense.js';
import {art} from './icons.js';
import {menuToggle,templateTabs,fullPage,bindMenuKeys} from './template-nav.js';
import {bindPointerDrag} from './drag-pointer.js';
import {digestWindow,bindDigestWindow} from './digest-window.js';
import {createAgendaWindow} from './agenda-window.js';
import {placeDialog,rememberPosition} from './dialog-position.js';
import {guardDialogDraft} from './dialog-draft.js';
import {sortProjects} from './project-display.js';
import {addForBooking} from './tree-planner.js';
import {renderSchedulePicker,timeLanes,scheduleRange,scheduleWindow,suggestStart,scheduleOptions} from './schedule-picker.js';
import {previewStages,stageAttributes} from './preview-stage.js';
import {openPreviewTheme} from './preview-theme.js';
import {previewRemark} from './preview-remarks.js';
import {closeStatusMenu as closeStates} from './status-menu.js';
const d=makeDesk();
const digest=document.body.classList.contains('digest');
const agendaWindow=createAgendaWindow();
const $=id=>document.getElementById(id);
bindMenuKeys($('panel'));
const h=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
const get=(set,id)=>d[set].find(item=>item.id===id);
const task=id=>get('tasks',id);
const feedback=id=>get('feedback',id);
const note=id=>get('notes',id);
const book=id=>get('books',id);
const project=id=>d.project(id);
const slot=id=>get('slots',id);
const symbols={
  trash:'<path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>',
  x:'<path d="M6 6l12 12M6 18 18 6"/>',
  minus:'<path d="M5 12h14"/>',
  left:'<path d="m14 6-6 6 6 6"/>',
  grip:'<path d="M9 5v.1M9 12v.1M9 19v.1M15 5v.1M15 12v.1M15 19v.1" stroke-width="3"/>',
  pause:'<path d="M8 5v14M16 5v14" stroke-width="3"/>'
};
const glyph=(name,size=15)=>Object.hasOwn(symbols,name)?`<svg width="${size}" height="${size}" viewBox="0 0 24 24" stroke-width="1.8" stroke="currentColor" fill="none" stroke-linecap="round" aria-hidden="true">${symbols[name]}</svg>`:art(name,size);
const btn=(action,label,icon='',cls='',attrs='')=>`<button type="button" data-key="${action}" class="${cls}" ${attrs}>${icon?glyph(icon):''}<span>${h(label)}</span></button>`;
const tool=(action,icon,title,cls='',size=15,disabled=false)=>`<button type="button" data-key="${action}" class="icon ${cls}" title="${h(title)}" aria-label="${h(title)}" ${disabled?'disabled':''}>${glyph(icon,size)}</button>`;
const badge=value=>`<small class="count">${value}</small>`;
const titleOf=(id,fallback='独立任务')=>project(id)?.title||fallback;
const shade=id=>project(id)?.color||'#6084b9';
const accent=id=>`style="--tone:${shade(id)}"`;
const dot=id=>`<i class="dot" ${accent(id)}></i>`;
const fraction=(n,m)=>m?Math.round(100*n/m):0;
const meter=(n,m,id='')=>`<progress value="${n}" max="${m||1}" aria-label="进度 ${n} / ${m}" ${id?accent(id):''}></progress>`;
const hm=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
const duration=v=>v>=60?Math.floor(v/60)+' 小时'+(v%60?' '+v%60+' 分':''):v+' 分';
const local=date=>new Date(date+'T12:00:00');
const shift=(date,n)=>{const day=local(date);day.setDate(day.getDate()+n);return [day.getFullYear(),day.getMonth()+1,day.getDate()].map(a=>String(a).padStart(2,'0')).join('-')};
const short=date=>date?date.slice(5).replace('-','/'):'';
const weekday=date=>'日一二三四五六'[local(date).getDay()];
const dateLabel=date=>!date?'未排':date===d.today?'今天':date===shift(d.today,1)?'明天':date===shift(d.today,-1)?'昨天':short(date);
const statuses=[
  ['todo','待办','#687895','<circle cx="10" cy="10" r="7"/>'],
  ['active','进行中','#5356c9','<circle cx="10" cy="10" r="7"/><path d="M10 5a5 5 0 0 1 0 10z" fill="currentColor" stroke="none"/>'],
  ['question','待澄清','#a36417','<path d="M3.4 10a6.6 6.6 0 1 1 4.1 6.1L3 17l.9-4.5A6.6 6.6 0 0 1 3.4 10Z"/><path d="M8 8a2 2 0 1 1 3 1.7q-1 .6-1 1.5M10 13.5v.1"/>'],
  ['hold','暂缓','#955680','<circle cx="10" cy="10" r="7"/><path d="M8 7.5v5M12 7.5v5"/>'],
  ['later','以后再做','#63718b','<path d="M3 4h14v12H3zM3 11h4l1 2h4l1-2h4M7 7h6"/>'],
  ['done','已完成','#17785f','<circle cx="10" cy="10" r="7"/><path d="m6.5 10 2.5 2.5 4.5-5"/>'],
  ['cancel','已取消','#a94e4b','<circle cx="10" cy="10" r="7"/><path d="m7.5 7.5 5 5m0-5-5 5"/>']
];
const byCode=code=>statuses.find(s=>s[0]===code);
const stateOf=t=>t.done?byCode('done'):statuses.find(s=>s[1]===t.state)||byCode(t.state==='等待'?'question':'todo');
const isPaused=t=>['暂缓','以后再做','已取消'].includes(t.state);
const actionable=t=>isOpenTask(t)&&!isPaused(t);
const late=t=>actionable(t)&&t.due&&t.due<d.today;
function booking(id,day=v.date,onlyDay=false,at=clockAt()){
  if(!id)return;
  const linked=d.slots.filter(event=>event.taskId===id);
  if(!d.live)return linked[0];
  const today=linked.filter(event=>event.date===day).sort((a,b)=>a.start.localeCompare(b.start));
  // In start order the first unfinished interval is current or next.
  // A past date has only finished intervals, a future date only upcoming.
  const cursor=day===d.today?at:day<d.today?'24:00':'00:00';
  return today.find(event=>event.end>cursor)||today.at(-1)||(!onlyDay?linked[0]:undefined);
}
const taskTime=(t,at)=>d.live?booking(t.id,v.date,true,at)?.start||'':t.time;
const estimate=t=>d.live?t.estimate??t.minutes:t.minutes;
const estimateText=(t,unit=' 分')=>estimate(t)?estimate(t)+unit:'未估';
// Preserve the sample's existing flags once. Priority, urgency and importance
// can subsequently change without writing to one another.
for(const t of d.tasks)t.important??=t.priority===3;
const markers={
  important:{name:'重要',icon:'flag',button:'importance',badge:'flag'},
  urgent:{name:'紧急',icon:'bolt',button:'urgency',badge:'urgent'}
};
const filterNames={all:'全部标记',important:'重要',urgent:'紧急',both:'两者皆是'};
const matchesTask=t=>(!v.filter||v.filter===t.projectId)&&
  (v.marker==='all'||(v.marker==='both'?t.urgent&&t.important:t[v.marker]));
const resetFilters=()=>{v.filter='';v.marker='all';v.sort='default'};
// Keep the task, slots, links and focus history in their original collections.
// The bin changes which records are visible and which hours block scheduling.
const bin=new Map();
const liveTasks=()=>d.tasks.filter(t=>!bin.has(t.id));
const liveSlots=()=>d.slots.filter(s=>!bin.has(s.taskId)&&task(s.taskId)?.state!=='已取消');
// Free calendar events remain visible, but never reserve a scheduling interval.
const busySlots=(day,except)=>liveSlots().filter(s=>s.date===day&&s.id!==except&&s.busy!==false);
// The shared model owns progress, feedback and slots. These two layouts
// additionally keep paused tasks out of a project's next action.
const syncBase=d.sync;
d.sync=()=>{
  syncBase.call(d);
  if(d.live)return d;
  for(const p of d.projects){
    if(!p.nextId||actionable(task(p.nextId)))continue;
    const next=liveTasks().find(t=>t.projectId===p.id&&actionable(t));
    p.nextId=next?.id||'';
    p.next=next?.title||(p.total&&p.total===p.done?'确认交付':'暂无可执行项');
  }
  return d;
};
const keyDate=t=>t.done?(t.completedOn||t.date):t.date;
// Personal commitments, appointments and deadlines can span several dates.
// Completion belongs to the actual day; an open task appears at most once per day.
function onDay(t,date){
  if(!d.live)return keyDate(t)===date;
  if(t.done)return t.completedDays?.length?t.completedDays.includes(date):t.completedOn===date;
  return t.dates?.includes(date)||t.dayPlans?.includes(date)||t.date===date||t.due===date||(!t.dates&&!!booking(t.id,date,true));
}
const partNames={todos:'任务',agenda:'日程',progress:'项目进展',notes:'最近笔记',inbox:'反馈',shelf:'继续阅读'};
const icons={todos:'jobs',agenda:'calendar',progress:'projects',notes:'note',inbox:'feedback',shelf:'book'};
function defaultLayout(){
  return {left:['todos','progress','notes'],right:digest&&d.live?.nativeEdition?['inbox','agenda','shelf']:['agenda','inbox','shelf'],ratio:digest?58:61,
    rows:{todos:digest?8:9,progress:digest?4:5,notes:5,agenda:9,inbox:digest?3:5,shelf:4},hidden:[]};
}
const v={date:d.today,tab:'open',sort:'default',projectSort:'default',filter:'',marker:'all',layout:defaultLayout(),side:false,
  capture:'',type:'task',pid:'',active:'',draft:null,
  detail:'',trail:[],next:1,folded:new Set(),pinned:new Set()};
const localId=prefix=>prefix+(d.live?crypto.randomUUID():v.next++);
// Focus is a separate session, never a task status or calendar event. ms
// accumulates only while running. The start timestamp is monotonic.
const focus={id:null,since:null,ms:0,parked:new Map(),history:new Map()};
const focusActive=()=>focus.since!==null;
const focusLabel=()=>focusActive()?'专注中':'已暂停';
const rowsForDate=()=>liveTasks().filter(t=>onDay(t,v.date)&&!isPaused(t));
const openTasks=()=>rowsForDate().filter(t=>!t.done);
const finished=()=>rowsForDate().filter(t=>t.done);
const lookup=(type,id)=>({t:task,p:project,n:note,f:feedback,b:book,s:slot,g:k=>get('goals',k),l:k=>get('plans',k)})[type]?.(id);
const tabs=()=>{
  const other=liveTasks().filter(isPaused);
  const choices={open:['待办',openTasks()],done:['已完成',finished()],late:['逾期',liveTasks().filter(late)]};
  if(other.length||v.tab==='other')choices.other=['其他',other];
  for(const row of Object.values(choices))row[1]=row[1].filter(matchesTask);
  return choices;
};
const events=()=>liveSlots().filter(s=>s.date===v.date).sort((a,b)=>a.start.localeCompare(b.start));
const notes=()=>[...d.notes].sort((a,b)=>Number(v.pinned.has(b.id))-Number(v.pinned.has(a.id))||(b.date||'').localeCompare(a.date||''));
const feedbacks=()=>d.feedback.filter(f=>!f.resolved);
const linkedFeedback=(f,id)=>f.link===id||f.taskId===id||f.taskIds?.includes(id)||task(id)?.feedbackIds?.includes(f.id);
const readingUnit=b=>b.unit||'页';
const readingPosition=b=>b.page+' / '+(b.pages||'未填')+' '+readingUnit(b);
const readingAction=b=>readingUnit(b)==='页'?'更新页码':'更新进度';
const projectTasks=id=>liveTasks().filter(t=>t.projectId===id);
const completion=p=>p.total?fraction(p.done,p.total)+'%':'未拆分';
const icoForProject=p=>['bolt','folder','book','life','records','goal','nav','tag'][(Number(p.mark)-1)%8]||'projects';
const clear=()=>{closeTaskMore();$('panel').close();$('panel').replaceChildren();v.trail=[];v.active=''};
const panelDraft=guardDialogDraft($('panel'),{back:clear,close:clear});
// A forced refresh can replace the data while the dialog deliberately keeps
// its input. Compare with the record at entry, not the newer projection.
const formOrigins=new WeakMap();
const originalFields=row=>JSON.stringify([row.rev,row.dayPlans,row.body,row.link,row.taskIds]);
const feedbackPreviews=new WeakMap();
function watchFeedbackPreview(form){
  const ref=form.dataset.deskRef;
  const id=ref?.startsWith('f:')?ref.slice(2):form.dataset.source;
  if(!nativeHome||!id||!feedback(id))return;
  const key='business:feedback:'+id+':'+form.dataset.form;
  feedbackPreviews.set(form,{id,key,initial:new Map(new FormData(form))});
  const fields=nativeHome.draft(key);
  if(!fields)return;
  for(const [name,value] of Object.entries(fields)){
    const input=form.elements.namedItem(name);
    if(!input||input.tagName==='SELECT'&&![...input.options].some(o=>o.value===value))continue;
    input.value=value;
    if(name==='time')form.dataset.choseTime='true';
  }
  nativeHome.draft(key,null);
}
function keepFeedbackPreview(form,preview){
  // Save only manual changes. In particular, the original title and quoted
  // feedback do not belong in a user's new task draft.
  const changes=[...new FormData(form)].filter(([name,value])=>value!==preview.initial.get(name));
  if(changes.length)nativeHome.draft(preview.key,Object.fromEntries(changes));
}
function watchForm(form,records=[]){
  if(!form||!['edit','read','drop','place'].includes(form.dataset.form))return;
  panelDraft.remember();
  watchFeedbackPreview(form);
  formOrigins.set(form,records.filter(row=>row?.id).map(row=>({row,rev:row.rev,values:originalFields(row)})));
}
function formChanged(form){
  const records=formOrigins.get(form);
  return records?.some(({row,rev,values})=>originalFields(row)!==values||
    rev!=null&&d.live?.currentRevision&&d.live.currentRevision(row.id)!==rev);
}
function formError(form,text){
  const error=form.querySelector('p.error');
  if(error){error.textContent=text;error.scrollIntoView({block:'nearest'})}
}
// The quick form can be rebuilt after a failed write. Keep its owner only
// until that draft is submitted or the user clears its text.
let captureOwner=null;
// The bridge issues its owner-scoped notice before notifying the frame.
// Route this exact rejection straight to the open feedback form, so it
// stays readable through the refresh without a duplicate bottom message.
let feedbackWrite=null;
function identifyFeedbackFailure(_dismiss,{before,next}){
  if(!feedbackWrite)return;
  const matches=row=>row.id===feedbackWrite.id;
  feedbackWrite.failed=next.feedback.some(matches)&&!before.feedback.some(matches);
}
function deskNotice(message){
  const write=feedbackWrite;
  if(!write?.failed||!write.form.isConnected||!write.form.querySelector('p.error'))return say(message);
  write.failed=false;
  write.reported=true;
  formError(write.form,'未保存，输入已保留。'+message);
}
// Do not dismantle the active form until the owner has acknowledged its
// commands. A rejected write must leave all entered fields available.
async function saved(form,newRecordId=''){
  const quick=form.id==='capture';
  if(!quick&&form.dataset.kind==='f')feedbackWrite={form,id:newRecordId};
  const host=quick?form:$('panel');
  const trigger=document.activeElement;
  host.setAttribute('aria-busy','true');host.inert=true;
  try{
    const owner=quick?(captureOwner??={}):form;
    const ok=!d.live?.flush||await d.live.flush(owner);
    if(!ok){
      if(feedbackWrite?.form===form&&feedbackWrite.reported)return false;
      const created=form.dataset.kind==='n'&&newRecordId&&d.live?.persistedId?.(newRecordId);
      const status=created?'笔记已建立，正文尚未确认。在这里重试会更新同一条笔记。':'未保存，输入已保留。';
      formError(form,status+($('message').textContent||'请检查最新记录后重试。'));
      return false;
    }
    if(quick){v.capture='';captureOwner=null}
    return quick||form.isConnected;
  }finally{
    if(feedbackWrite?.form===form)feedbackWrite=null;
    host.inert=false;host.removeAttribute('aria-busy');
    if(trigger?.isConnected&&host.contains(trigger))trigger.focus({preventScroll:true});
  }
}
$('panel').addEventListener('cancel',e=>{
  if($('panel').inert){e.preventDefault();e.stopImmediatePropagation()}
},true);
let toastTimer,undoTask,followupUndo;
function say(message){
  undoTask=null;followupUndo=null;
  $('message').textContent=message;
  clearTimeout(toastTimer);
  toastTimer=setTimeout(()=>$('message').textContent='',2600);
}
function rememberFeedback(f){
  if(!d.live?.flush||!f||f.link||f.taskId||f.taskIds?.length)return null;
  const {status,resolved,taskId,link,taskIds=[]}=f;
  return {id:f.id,fields:{status,resolved,taskId,link,taskIds:[...taskIds]}};
}
function offerFollowupUndo(before,taskId,scheduled=false){
  if(!before)return;
  followupUndo={...before,taskId,taskRev:d.live.currentRevision(taskId),feedbackRev:d.live.currentRevision(before.id)};
  clearTimeout(toastTimer);
  $('message').innerHTML=`<span>${scheduled?'已创建跟进任务并安排时段':'已创建跟进任务'}</span>${btn('undoFollowup','撤销','','','aria-label="撤销跟进，恢复原反馈"')}`;
  toastTimer=setTimeout(()=>{followupUndo=null;$('message').replaceChildren()},8500);
}
async function undoFollowup(){
  const undo=followupUndo;
  if(!undo)return;
  const {taskId,id,taskRev,feedbackRev,fields}=undo;
  const t=task(taskId),f=feedback(id);
  if(!t||!f||!linkedFeedback(f,taskId)||taskRev!==1||!feedbackRev||
     d.live.currentRevision(taskId)!==taskRev||d.live.currentRevision(id)!==feedbackRev)
    return say('跟进任务或反馈已变化，没有撤销。');
  followupUndo=null;clearTimeout(toastTimer);
  $('message').textContent='正在撤销跟进…';
  // The command layer validates this tab's exact creation receipt, including
  // the slot revisions, before unlinking. A normal trash action never does.
  d.tasks.splice(d.tasks.indexOf(t),1);
  Object.assign(f,fields,{undoFollowupId:taskId});
  d.sync();
  if(await d.live.flush()){
    render(false);say('已撤销新建跟进，反馈恢复为'+fields.status);
  }
}
function taskMore(t,header=false){
  const title=header?'任务更多操作':'更多操作，'+t.title;
  return `<button type="button" class="icon task-more" data-key="taskMore:${t.id}" aria-label="${h(title)}" title="${h(title)}" aria-haspopup="menu" aria-expanded="false">${glyph('more',header?18:15)}</button>`;
}
let moreSession;
function closeTaskMore(){moreSession?.abort();moreSession=null}
function showTaskMore(id,trigger){
  const wasOpen=trigger.getAttribute('aria-expanded')==='true';
  closeTaskMore();closeStates();
  if(wasOpen||bin.has(id))return;
  moreSession=new AbortController();
  const {signal}=moreSession;
  const pop=document.createElement('div');
  pop.id='taskOptions';pop.popover='manual';pop.setAttribute('role','menu');
  pop.setAttribute('aria-label','任务更多操作');
  const option=(action,label,symbol,cls='')=>btn(action,label,symbol,cls,'role="menuitem" tabindex="-1"');
  const canOpenParts=!digest&&nativeHome?.ready&&revision?.partsFromRow&&trigger.closest('#columns .task-row')&&task(id);
  const existingParts=canOpenParts&&nativeHome.batch(id);
  const partsOption=canOpenParts&&(existingParts||isOpenTask(task(id)))
    ?option('partsForTask:'+id,existingParts?'查看分项':'添加分项','checklist'):'';
  pop.innerHTML=(trigger.closest('header')?'':option('t:'+id,'任务详情','peek')+option('edit:t:'+id,'编辑','pencil'))+
    partsOption+option('trashTask:'+id,'移到回收站','trash','bin-danger');
  (trigger.closest('dialog')||document.body).append(pop);
  trigger.setAttribute('aria-expanded','true');
  signal.addEventListener('abort',()=>{pop.remove();trigger.setAttribute('aria-expanded','false')});
  pop.showPopover();
  const pos=trigger.getBoundingClientRect(),pad=7,gap=4;
  const width=pop.offsetWidth,height=pop.offsetHeight;
  const below=innerHeight-pad-pos.bottom-gap,above=pos.top-pad-gap;
  let x=Math.max(pad,Math.min(innerWidth-width-pad,pos.right-width)),y=pos.bottom+gap;
  if(height>below){
    if(height<=above)y=pos.top-gap-height;
    else if(pos.left-gap-pad>=width||innerWidth-pad-pos.right-gap>=width){
      // Keep the trigger uncovered in a short viewport. A second tap on
      // the same point must close the menu, including on touchscreens.
      x=pos.left-gap-pad>=width?pos.left-gap-width:pos.right+gap;
      y=Math.max(pad,Math.min(innerHeight-pad-height,pos.top+(pos.height-height)/2));
    }else{
      pop.style.maxHeight=Math.max(0,above,below)+'px';
      pop.style.overflowY='auto';
      if(above>below)y=pos.top-gap-pop.getBoundingClientRect().height;
    }
  }
  pop.style.left=x+'px';pop.style.top=Math.max(pad,y)+'px';
  const items=[...pop.querySelectorAll('button')];
  items[0].focus({preventScroll:true});
  pop.addEventListener('keydown',e=>{
    if(e.key==='Escape'||e.key==='Tab'){
      if(e.key==='Escape')e.preventDefault();
      e.stopPropagation();closeTaskMore();trigger.focus({preventScroll:true});return;
    }
    if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
    e.preventDefault();
    const index=items.indexOf(document.activeElement);
    items[e.key==='Home'?0:e.key==='End'?items.length-1:(index+(e.key==='ArrowUp'?-1:1)+items.length)%items.length].focus();
  });
  document.addEventListener('pointerdown',e=>{if(!trigger.contains(e.target)&&!pop.contains(e.target))closeTaskMore()},{signal,capture:true});
  window.addEventListener('resize',closeTaskMore,{signal});
  document.addEventListener('scroll',e=>{if(!pop.contains(e.target))closeTaskMore()},{signal,capture:true});
}
function trashConfirm(id){
  const t=task(id),p=project(t.projectId),time=booking(id);
  const feedbackCount=d.feedback.filter(f=>linkedFeedback(f,id)).length;
  openPanel('移到回收站',`<h3>${h(t.title)}</h3>
    <p>任务将从清单、搜索和${p?'「'+h(p.title)+'」的进度统计':'当日统计'}中移出。${p?.nextId===id?'项目下一项将重新匹配。':''}</p>
    ${time?`<p>${short(time.date)}　${time.start} 至 ${time.end} 的日程会暂时隐藏，释放这段时间。</p>`:''}
    ${focus.id===id?'<p>专注将暂停。已用时间会保留，恢复后可以继续。</p>':''}
    <small>保留原状态、标记、关联资料${feedbackCount?'和 '+feedbackCount+' 条反馈':''}。可在菜单的回收站恢复。</small>
    <footer>${btn(v.trail.length?'back':'close','取消')}${btn('moveToTrash:'+id,'移到回收站','trash','bin-confirm')}</footer>`,{focus:'footer button',confirm:true});
}
function moveToTrash(id){
  const t=task(id);if(!t||bin.has(id))return;
  const p=project(t.projectId),record={wasNext:p?.nextId===id};
  if(focus.id===id){
    if(focusActive())d.live?.timer('stop',id);
    focus.parked.set(id,elapsedMs());
    focus.id=null;focus.since=null;focus.ms=0;
  }
  bin.set(id,record);t.trashedAt=new Date().toISOString();
  if(v.detail===id)v.detail='';
  d.sync();record.replacement=p?.nextId;
  if(!tabs()[v.tab]?.[1].length)v.tab='open';
  clear();render();
  clearTimeout(toastTimer);
  // The live projection omits trashed rows. Keep only the item referenced
  // by this short-lived undo button so the writer can restore its original ID.
  if(d.live)undoTask=t;
  $('message').innerHTML=`<span>已移到回收站</span>${btn('restoreTask:'+id,'撤销')}`;
  toastTimer=setTimeout(()=>{undoTask=null;$('message').replaceChildren()},8500);
}
function trashPage(only){
  if(d.live){clear();return d.live.openPage('trash')}
  const ids=[...bin.keys()].reverse().filter(id=>task(id)&&(!only||id===only));
  const rows=ids.map(id=>{
    const t=task(id),slot=booking(id);
    return `<div class="bin-row"><div><b>${h(t.title)}</b><small>${h(titleOf(t.projectId))}　${stateOf(t)[1]}　${short(t.date)} ${slot?.start||''}</small></div>
      ${btn('restoreTask:'+id,'恢复','repeat','sublink','aria-label="恢复 '+h(t.title)+'"')}</div>`;
  }).join('');
  openPanel('回收站',rows?'<small>恢复会带回原任务、关联内容和保留的日程。</small>'+rows:empty('回收站为空'));
}
function conflictingBooking(id){
  return d.slots.find(s=>s.taskId===id&&conflict(s.date,s.start,s.end,s.id));
}
function restoreConflict(id,stage){
  const t=task(id),slot=conflictingBooking(id);
  const resume=stage?'resumeBoth:'+id+':'+stage:'restoreBoth:'+id;
  openPanel('恢复后有日程重叠',`<h3>${h(t.title)}</h3>
    <p>${short(slot.date)}　${slot.start} 至 ${slot.end} 已有其他安排。继续恢复会同时保留两个时段。</p>
    <footer>${btn(v.trail.length?'back':'close','取消')}${btn(resume,'仍然恢复','','solid')}</footer>`,{focus:'footer button'});
}
function restoreTask(id,allowOverlap=false){
  if(d.live&&undoTask?.id===id&&!task(id)){
    d.tasks.push(undoTask);
    bin.set(id,{});
  }
  const record=bin.get(id);if(!record)return d.live?.openPage('trash');
  if(!task(id))return trashPage(id);
  const t=task(id),p=project(t.projectId);
  if(!allowOverlap&&t.state!=='已取消'&&conflictingBooking(id))return openPage('restoreConflict:'+id);
  bin.delete(id);delete t.trashedAt;
  if(d.live&&allowOverlap)t.allowOverlap=true;
  if(!d.live&&record.wasNext&&p&&p.nextId===record.replacement)p.nextId=id;
  d.sync();v.date=keyDate(t)||v.date;resetFilters();
  v.tab=t.done?'done':isPaused(t)?'other':'open';
  showUpdate('todos','t:'+id,'已恢复「'+t.title+'」');
}
function menu(transaction=false,drawer=false){
  const nav=(action,name,icon,amount='')=>`<button type="button" class="nav-row" data-key="${action}" ${action==='today'?'aria-current="page"':''}>${glyph(icon,16)} ${name} <small>${amount}</small></button>`;
  return `${drawer?'':`<div class="brand">${glyph('today',22)}日常工作台</div>`}${btn('add:t','快速记录','plus','solid')}
    <h3>${transaction?'事务':'总台'}操作</h3>
    ${transaction?nav('filter','筛选事务','settings')+nav('tab:late','逾期事务','clock',liveTasks().filter(late).length)+nav('list:inbox','反馈收件箱','feedback',d.feedback.length):nav('filter','任务筛选与排序','settings')}
    ${nav('layout','分区布局','layout')}${nav('theme','本模板外观','theme')}
    <h3>工作</h3>
    ${nav('today','今天','home')}${nav('list:todos','任务','jobs',liveTasks().length)}
    ${nav('list:agenda','计划与日历','calendar')}${nav('list:progress','项目','projects',d.projects.length)}
    ${nav('goals','目标与规划','goal')}
    <h3>收集与回顾</h3>
    ${nav('library','阅读与笔记','records')}${transaction?'':nav('list:inbox','反馈','feedback',d.feedback.length)}
    ${nav('review','复盘','review')}
    <h3>工作区</h3>
    ${nav('search','全部资料库','database')}
    ${nav('trash','回收站','trash',bin.size||'')}`;
}
function toolbar(){
  const keys={home:'today',tasks:'list:todos',projects:'list:progress',calendar:'list:agenda',notes:'library'};
  return `<div class="mobile-top">
    ${menuToggle(digest?'事务':'总台','data-key="menu"','icon')}
    <nav class="template-tabs" aria-label="主要页面">
      ${templateTabs(key=>`data-key="${keys[key]}"`)}
    </nav></div>
    <div class="desktop-top">${tool('menu','toggle','切换侧栏','',17)}<b>今天</b><span class="sample">${d.live?'个人工作区':'示例工作区'}</span></div>
    <button type="button" class="search" data-key="search" aria-label="搜索">${glyph('search',15)}<span>搜索任务、项目或资料</span><kbd>Ctrl K</kbd></button>
    ${btn('assistant','工作台助手','sparkles','assistant','aria-label="工作台助手"')}`;
}
function week(){
  const first=shift(v.date,-((local(v.date).getDay()+6)%7));
  return `<div class="week" role="group" aria-label="本周日期">${Array.from({length:7},(_,i)=>{
    const date=shift(first,i);
    const list=liveTasks().filter(t=>onDay(t,date)&&!isPaused(t));
    const info=list.filter(t=>!t.done).length+' 项待办，'+list.filter(t=>t.done).length+' 项已完成';
    return `<button type="button" data-key="day:${date}" aria-label="${short(date)} 星期${weekday(date)}，${info}" title="${info}" aria-pressed="${v.date===date}">
      <span>周${weekday(date)}</span><b>${local(date).getDate()}</b>
      <span class="marks">${[...new Set(list.map(t=>t.projectId))].slice(0,3).map(dot).join('')}</span></button>`;
  }).join('')}</div>`;
}
function header(){
  const dt=local(v.date);
  const periodLabel=dateLabel(v.date);
  const showDate=!d.live?.nativeEdition||periodLabel!==short(v.date);
  const titleText=showDate?periodLabel:(dt.getMonth()+1)+'月'+dt.getDate()+'日';
  return `<div class="day-title"><h1>${titleText}</h1><span>${showDate?(dt.getMonth()+1)+'月'+dt.getDate()+'日，':dt.getFullYear()!==local(d.today).getFullYear()?dt.getFullYear()+'年 ':''}星期${weekday(v.date)}</span>
    ${tool('prev','left','前一天')}${tool('next','chevron','后一天')}
    ${v.date!==d.today?btn('today','今天','','jump'):''}
    <div class="tools">${tool('layout','settings','调整布局','bordered')}${tool('theme','theme','本模板外观','bordered')}
    ${btn('add:t','添加任务','plus','solid new','aria-label="添加任务"')}</div>
  </div>${week()}`;
}

const compactName=id=>titleOf(id,'独立').split(' · ')[0];
const chosen=(value,current)=>value===current?' selected':'';
function projectsSelect(id,extra=''){
  return `<select name="project" aria-label="所属项目" ${extra}><option value="">独立</option>${d.projects.map(p=>`<option value="${p.id}"${chosen(p.id,id)}>${h(p.title)}</option>`).join('')}</select>`;
}
function capture(){
  return `<form id="capture" class="capture" autocomplete="off">
    ${glyph('plus',15)}<input name="title" required pattern=".*\\S.*" maxlength="100" aria-label="快速记录内容" value="${h(v.capture)}" placeholder="${digest?'记下任务、笔记或反馈…':'快速添加任务…'}">
    <select name="type" aria-label="记录类型">
      ${Object.entries({task:'任务',note:'笔记',feedback:'反馈'}).map(([k,label])=>`<option value="${k}"${chosen(k,v.type)}>${label}</option>`).join('')}
    </select>${projectsSelect(v.pid)}
    <button type="submit" aria-label="保存快速记录" title="保存快速记录">${glyph('arrow',15)}</button>
  </form>`;
}
const clockAt=()=>d.live?slotClock(d.live.now()):'10:45';
const now=(event,time=clockAt())=>!focus.id&&v.date===d.today&&event.start<=time&&event.end>time&&!event.done&&!isPaused(task(event.taskId)||{});
function rulerScale(list,minutes){
  const hour=Math.floor(minutes/60);
  const start=Math.min(8*60,hour*60,...list.map(item=>Math.floor(hm(item.start)/60)*60));
  const end=Math.max(21*60,(hour+1)*60,...list.map(item=>Math.ceil(hm(item.end)/60)*60));
  return {start,end,pos:time=>100*(hm(time)-start)/(end-start)};
}
const rulerTicks=({start,end})=>Array.from({length:(end-start)/60+1},(_,i)=>
  `<i>${i%2===0?String(start/60+i).padStart(2,'0'):''}</i>`).join('');
function ruler(){
  const list=events(),{byId,busy}=timeLanes(list);
  const depth=Math.max(1,...Array.from(byId.values(),item=>item.count));
  // A single appointment keeps its original thickness. Allocate extra rows
  // only inside groups that intersect, keeping a gap even for like colours.
  const track=depth>1?` data-lanes="${depth}" style="--lanes:${depth}"`:'';
  const time=clockAt(),axis=rulerScale(list,v.date===d.today?hm(time):12*60),{pos}=axis;
  const slice=ev=>{
    const group=byId.get(ev.id),layered=group?.count>1;
    const ref=layered?` data-ruler-slot="${h(ev.id)}"`:'';
    const offset=layered?`--slot-offset:${group.lane-(group.count-1)/2};`:'';
    return `<i class="slice"${ref} style="${offset}left:${pos(ev.start)}%;width:${pos(ev.end)-pos(ev.start)}%;--tone:${ev.done?'#a5b0c3':shade(ev.projectId)}"></i>`;
  };
  return `<button type="button" class="ruler" aria-label="查看当日日程" data-key="list:agenda">
    <span class="label">${glyph('clock',14)}已排 ${duration(busy)}</span>
    <span class="track"${track}><span class="ticks">${rulerTicks(axis)}</span>
      ${list.map(slice).join('')}
      ${v.date===d.today?`<i class="needle" style="left:${pos(time)}%"></i>`:''}
    </span><span class="stamp">${v.date===d.today?(d.live?'':'示例 ')+time:short(v.date)}</span></button>`;
}
// Use the agenda's workspace clock. A minute change must not remount the
// task list, a focused input, the active drag source or an open editor.
function syncRuler(minutes,time){
  const bar=$('surface').querySelector('.ruler'),needle=bar?.querySelector('.needle');
  if(!needle)return;
  const stamp=bar.querySelector('.stamp');
  if(stamp.textContent===time)return;
  const list=events(),axis=rulerScale(list,minutes),previous=rulerScale(list,hm(stamp.textContent));
  if(axis.start!==previous.start||axis.end!==previous.end){
    bar.querySelector('.ticks').innerHTML=rulerTicks(axis);
    bar.querySelectorAll('.slice').forEach((slice,i)=>{
      const ev=list[i];
      slice.style.left=axis.pos(ev.start)+'%';
      slice.style.width=(axis.pos(ev.end)-axis.pos(ev.start))+'%';
    });
  }
  needle.style.left=axis.pos(time)+'%';
  stamp.textContent=time;
}
function summaryTime(button,t,hour,deadline){
  button.title='任务摘要 · '+t.title+' · '+(hour?hour+' · ':'')+'预估 '+estimateText(t)+' · '+deadline;
  button.setAttribute('aria-label',button.title);
  button.querySelector('.na-compact-time').textContent=hour||estimateText(t);
}
function refreshTaskTimes(time){
  // Change only the clock text. A minute tick must not reorder the list,
  // replace the user's draft or change a specific appointment being edited.
  for(const wide of $('columns').querySelectorAll('.task-row .wide-when')){
    const row=wide.closest('.task-row'),t=task(row.dataset.row.slice(2));
    const hour=t&&taskTime(t,time);
    if(!hour||hour===wide.textContent)continue;
    wide.textContent=hour;
    if(!late(t))row.querySelector('.compact-when').textContent=hour;
    const button=row.querySelector('.na-time-peek');
    if(button)summaryTime(button,t,hour,wide.parentElement.title);
  }
}
if(d.live)window.addEventListener('desk:agenda-clock',({detail})=>{
  if(detail?.day!==v.date||v.date!==d.today)return;
  const {minutes}=detail;
  if(!Number.isInteger(minutes)||minutes<0||minutes>=1440)return;
  const time=slotClock(minutes);
  if(!digest)syncRuler(minutes,time);
  refreshTaskTimes(time);
  let resized;
  for(const row of document.querySelectorAll('[data-desk-agenda] .event[data-row]:not(.focus-entry)')){
    const entry=slot(row.dataset.row.slice(2));
    if(!entry)continue;
    const active=now(entry,time);
    if(active===row.classList.contains('current'))continue;
    row.classList.toggle('current',active);
    if(digest)resized??=row.closest('.agenda-scroll');
    if(!entry.google)row.querySelector('.event-link small').innerHTML=eventCaption(entry,active);
  }
  if(resized)sizeAgendaWindow(resized);
});
function check(t){
  if(isPaused(t))return `<button type="button" class="check" data-key="t:${t.id}" aria-label="查看${t.state}任务 ${h(t.title)}" title="${t.state}">${stateIcon(stateOf(t))}</button>`;
  return `<button type="button" class="check ${t.state==='进行中'?'busy':''}" data-key="check:${t.id}" role="checkbox" aria-checked="${t.done}" aria-label="${h(t.title)}" title="${t.done?'重新打开':'完成'}"><i>${t.done?glyph('check',12):''}</i></button>`;
}
const projectButton=(id,cls='')=>id?`<button type="button" class="project-tag ${cls}" title="${h(titleOf(id))}" data-key="p:${id}">${dot(id)}<span>${h(compactName(id))}</span></button>`:'<small class="project-tag">独立</small>';
const titleButton=(action,name,cls='',extra='')=>`<button type="button" data-key="${action}" class="row-title ${cls}" title="${h(name)}"><span>${h(name)}</span>${extra}</button>`;
function taskRow(t,flat=false) {
  // Colour marks a deadline only: red when overdue, amber when due today. A
  // planned date or a clock time stays neutral, with a dot when due today.
  const tint=late(t)?'red':t.due===d.today&&!t.done&&t.state!=='已取消'?'soon':'';
  const shown=d.live&&onDay(t,v.date)?v.date:keyDate(t);
  const time=taskTime(t),date=late(t)?short(t.due):time||estimateText(t);
  const badges=Object.entries(markers).filter(([key])=>t[key]).map(([,m])=>
    `<span class="${m.badge}" role="img" aria-label="${m.name}" title="${m.name}">${glyph(m.icon,13)}</span>`);
  const badge=badges.length?`<span class="task-marks">${badges.join('')}</span>`:'';
  const mode=flat?'flat':digest?'flow':'grid';
  const action=focusButton(t.id,true);
  const expanded=mode==='flow'&&v.detail===t.id;
  const quick=expanded?`<div class="inline-detail" id="detail-${t.id}">
    <div>${h(t.note||'暂无任务说明')}</div>
    <small>${stateOf(t)[1]}　预计 ${estimateText(t,' 分钟')}　${t.due?'截止 '+short(t.due):'未设截止日期'}</small>
    <div class="inline-actions">
      ${btn('t:'+t.id,'任务详情','peek')}
      ${d.feedback.filter(f=>f.link===t.id).map(f=>btn('f:'+f.id,'来源反馈','feedback')).join('')}
      ${actionable(t)&&!booking(t.id)?btn('slot:'+t.id,'安排时间','calendar'):''}
      ${t.projectId?btn('p:'+t.projectId,'查看项目','projects'):''}
      ${actionable(t)&&t.projectId&&project(t.projectId)?.nextId!==t.id?btn('promote:'+t.id,'设为下一项','flag'):''}
    </div></div>`:'';
  const movable=actionable(t)&&!bin.has(t.id);
  return `<div class="task-row ${mode} ${t.done?'done':''} ${t.state==='进行中'?'doing':''}" data-row="t:${t.id}"
    ${movable?`draggable="true" data-desk-task="${t.id}" title="拖入日程，或按 Alt + Enter 安排"`:''}>
    ${check(t)}${mode==='flow'?`<button type="button" class="row-title" data-key="step:${t.id}" aria-expanded="${expanded}" title="${h(t.title)}"><span>${h(t.title)}</span>${badge}</button>`:titleButton('t:'+t.id,t.title,'',badge)}
    ${!flat?projectButton(t.projectId):''}
    ${!flat?`<button type="button" class="status row-status ${stateOf(t)[0]==='question'?'wait':''}" data-key="rowState:${t.id}" ${stageAttributes(t)}>${stateOf(t)[1]}</button>`:''}
    <small class="when ${flat&&!isPaused(t)&&shown===t.due?tint:''}" title="${t.due?'截止 '+short(t.due):'未设截止日'}">${flat?(isPaused(t)?t.state:dateLabel(shown)):`<span class="compact-when ${late(t)?'red':tint?'due-today':''}">${date}</span><span class="wide-when">${time||'未排'}</span>`}</small>
    ${!flat?`<small class="wide-data">${estimateText(t)}</small><small class="wide-data ${tint}">${t.due?short(t.due):'未定'}</small>`:''}
    <div class="task-tools">${!flat&&actionable(t)?action:''}${taskMore(t)}</div>
    ${quick}
  </div>`;
}
const sortLabels={default:'原顺序',project:'项目 · 升序','project-desc':'项目 · 降序',status:'状态 · 升序','status-desc':'状态 · 降序',time:'开始时间',priority:'优先级',due:'截止日'};
const projectNames=new Intl.Collator('zh-CN-u-co-pinyin',{numeric:true,sensitivity:'base'});
const handOrders=new Map(),sectionOrders=new Map();
const handKey=()=>v.date+':'+v.tab;
const digestLanes=[['active','进行中','running'],['todo','接下来','upcoming'],['question','待澄清','waiting']];
const digestManual=new Set();
const digestGrouped=()=>digest&&v.tab==='open'&&v.sort==='default'&&!digestManual.has(handKey());
const digestRank=t=>digestLanes.findIndex(([code])=>code===stateOf(t)[0]);
function taskList(sort=v.sort){
  const positions=handOrders.get(handKey());
  let tasks=[...tabs()[v.tab][1]];
  if(positions)tasks.sort((a,b)=>(positions.get(a.id)??Infinity)-(positions.get(b.id)??Infinity));
  const [key,reverse]=sort.split('-'),direction=reverse?-1:1;
  if(key==='project')tasks.sort((a,b)=>{
    const x=project(a.projectId),y=project(b.projectId);
    if(!x||!y)return Number(!x)-Number(!y);
    return direction*projectNames.compare(x.title,y.title);
  });
  if(key==='status')tasks.sort((a,b)=>direction*(statuses.indexOf(stateOf(a))-statuses.indexOf(stateOf(b))));
  if(sort==='time')tasks.sort((a,b)=>(taskTime(a)||'99').localeCompare(taskTime(b)||'99'));
  if(sort==='priority')tasks.sort((a,b)=>b.priority-a.priority);
  if(sort==='due')tasks.sort((a,b)=>(a.due||'z').localeCompare(b.due||'z'));
  return tasks;
}
function moveTaskRow(id,near,after){
  // A temporary sort locates a destination. Only the dragged item changes
  // its position in the original order, just as it does for project rows.
  const list=taskList('default');
  if(digest&&v.tab==='open'&&!digestManual.has(handKey()))list.sort((a,b)=>digestRank(a)-digestRank(b));
  const rows=list.map(t=>t.id);
  if(id===near||!rows.includes(id)||!rows.includes(near))return;
  rows.splice(rows.indexOf(id),1);
  rows.splice(rows.indexOf(near)+Number(after),0,id);
  if(digest&&v.tab==='open'){
    const ranks=rows.map(key=>digestRank(task(key)));
    if(ranks.some((rank,i)=>i&&rank<ranks[i-1]))digestManual.add(handKey());
    else digestManual.delete(handKey());
  }
  const old=handOrders.get(handKey());
  const ids=d.tasks.map(t=>t.id);
  if(old)ids.sort((a,b)=>(old.get(a)??Infinity)-(old.get(b)??Infinity));
  const set=new Set(rows);let cursor=0;
  const merged=ids.map(x=>set.has(x)?rows[cursor++]:x);
  handOrders.set(handKey(),new Map(merged.map((x,i)=>[x,i])));
  v.sort='default';render();
  $('surface').querySelector(`[data-row="t:${id}"] .row-title`)?.focus({preventScroll:true});
  say('已调整任务顺序');
}
const nextSort=(sort,key)=>sort===key?key+'-desc':sort===key+'-desc'?'default':key;
const sortHints={
  title:'按中文项目名称排列',
  project:'按中文项目名称排列，独立任务始终在最后',status:statuses.map(x=>x[1]).join('、'),
  state:'按项目状态排列',done:'按已完成的任务项数排列',
  progress:'按任务完成比例排列，未拆分的项目排在最后',due:'按项目截止日期排列，未设日期的项目排在最后'
};
function sortColumn(key,label,action='sort'){
  const sort=v[action];
  const active=sort===key?'ascending':sort===key+'-desc'?'descending':'none';
  const next=active==='none'?'升序':active==='ascending'?'降序':'恢复原顺序';
  return `<span role="columnheader" aria-sort="${active}"><button class="sort-column" type="button" data-key="${action}:${key}" aria-label="${action==='projectSort'?'项目':''}${label}排序，点击${next}" title="${sortHints[key]}。点击${next}">
    ${label}<svg width="11" height="14" viewBox="0 0 11 14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M2 5l3.5-3L9 5"/><path d="M2 9l3.5 3L9 9"/></svg></button></span>`;
}
function taskHead(){
  return `<div class="tabs">${Object.entries(tabs()).map(([key,[label,tasks]])=>`<button type="button" data-key="tab:${key}" aria-label="${label} ${tasks.length}" ${key==='other'?'title="暂缓、以后再做与已取消"':''} aria-pressed="${key===v.tab}">${label}${badge(tasks.length)}</button>`).join('')}</div>
    <div class="tools">${digest?options('task-order',v.sort,Object.fromEntries(Object.entries(sortLabels).map(([k,s])=>[k,k==='default'?'排序':s.replace(' · 升序',' ↑').replace(' · 降序',' ↓')])),'任务排序'):''}${tool('filter','settings','任务筛选与排序',v.filter||v.marker!=='all'||v.sort!=='default'?'active':'')}
      ${tool('list:todos','expand','全部任务')}</div>`;
}
function manualOrder(key,list){
  const idx=sectionOrders.get(key);
  return idx?[...list].sort((a,b)=>(idx.get(a.id)??Infinity)-(idx.get(b.id)??Infinity)):list;
}
function sectionList(key,items,row,head=''){
  const limit=v.layout.rows[key],ordered=manualOrder(key,items);
  const [field,reverse]=v.projectSort.split('-');
  const list=key==='progress'&&field!=='default'?sortProjects(ordered,field,reverse?-1:1):ordered;
  const content=head+list.map(item=>row(item)).join('');
  if(list.length<=limit)return content;
  return `<div class="record-window" role="region" tabindex="0" data-section="${key}" data-limit="${limit}"
    aria-label="${partNames[key]}，共 ${list.length} 项，可上下滚动">${content}</div>`;
}
// Use the actual end of the configured rows. Feedback can wrap and Digest
// uses a second line for the next action. Both change as the splitter moves.
const sectionOffsets=new Map();
function rememberSection(list){
  // Hidden layout frames report a zero scroll position during a live update.
  if(list.clientHeight)sectionOffsets.set(list.dataset.section,list.scrollTop);
}
function sizeRecordWindow(list){
  const rows=list.querySelectorAll('[data-row]'),height=rows[Number(list.dataset.limit)]?.offsetTop;
  if(!height||list.style.maxHeight===height+'px')return;
  list.style.maxHeight=height+'px';
  list.scrollTop=sectionOffsets.get(list.dataset.section)||0;
}
const sectionObserver=new ResizeObserver(entries=>{
  for(const list of new Set(entries.map(e=>e.target.closest('.record-window')))){
    if(list?.isConnected)sizeRecordWindow(list);
  }
});
function bindRecordWindows(){
  for(const list of $('columns').querySelectorAll('.record-window')){
    sizeRecordWindow(list);
    list.addEventListener('scroll',()=>rememberSection(list),{passive:true});
    for(const row of [...list.querySelectorAll('[data-row]')].slice(0,Number(list.dataset.limit)))sectionObserver.observe(row);
  }
}
function empty(text){return `<div class="empty">${h(text)}</div>`}
function todoContent(){
  const tasks=taskList(),total=rowsForDate().length,done=finished().length;
  let html='';
  if(v.filter||v.marker!=='all'||v.sort!=='default'&&(digest||!['project','status'].includes(v.sort.split('-')[0]))){
    const summary=[v.filter?compactName(v.filter):'全部项目',v.marker==='all'?'':filterNames[v.marker],
      v.sort==='default'?'':sortLabels[v.sort]].filter(Boolean).join('　');
    html=`<div class="filtered">${btn('unfilter',summary,'x','','title="清除筛选与排序"')}</div>`;
  }
  const lane=rows=>digest?digestWindow(rows,tasks.length,v.layout.rows.todos):`<div class="todo-scroll" role="region" tabindex="0" aria-label="${tabs()[v.tab][0]} · 共 ${tasks.length} 项" style="--visible-tasks:${v.layout.rows.todos}" data-view="${h([v.date,v.tab,v.filter,v.sort,v.marker].join('/'))}">${rows}</div>`;
  if(v.tab==='other'&&v.sort==='default'){
    html+=lane(['暂缓','以后再做','已取消'].map(name=>{
      const group=tasks.filter(t=>t.state===name);
      return group.length?sub(name)+group.map(t=>taskRow(t,!digest)).join(''):'';
    }).join(''));
  }else if(digestGrouped()){
    const group=(label,rows,key)=>rows.length?`<div class="lane ${key}">${label}<small>${rows.length}</small></div>${rows.map(t=>taskRow(t)).join('')}`:'';
    html+=lane(digestLanes.map(([code,label,key])=>group(label,tasks.filter(t=>stateOf(t)[0]===code),key)).join(''));
  }else if(tasks.length){
    if(digest&&v.tab==='open'&&v.sort==='default')html+=`<div class="numbers">手动顺序${btn('regroup','按状态分组','list','minor')}</div>`;
    if(!digest)html+=`<div class="column-names" role="row"><span role="columnheader">任务</span>${sortColumn('project','项目')}${sortColumn('status','状态')}<span role="columnheader"><b class="compact-when">时刻 / 预计</b><b class="wide-when">时刻</b></span><span class="wide-data">预计</span><span class="wide-data">截止</span></div>`;
    html+=lane(tasks.map(t=>taskRow(t)).join(''));
  }
  if(!tasks.length)html+=empty(v.filter||v.marker!=='all'?'当前筛选无任务':v.tab==='open'?'没有待办任务':v.tab==='late'?'没有逾期任务':v.tab==='other'?'暂无暂缓、以后再做或已取消的任务':'暂无完成项');
  if(!digest)html+=capture();
  return html+`<div class="numbers"><span>${glyph('today',13)} 当天完成 ${done}/${total}</span>${meter(done,total)}
    ${btn('list:current',tasks.length>v.layout.rows.todos?'查看清单 · 共 '+tasks.length+' 项':'查看清单','', 'minor')}</div>`;
}
function projectRow(p,forceCompact=false){
  const full=digest&&!forceCompact;
  const next=p.next?.trim(),target=next&&p.nextId?'t:'+p.nextId:'p:'+p.id;
  return `<div class="project-row ${full?'two':''}" data-row="p:${p.id}" ${accent(p.id)}>
    <button type="button" class="project-name" data-key="p:${p.id}" title="${h(p.title)}">
      <i>${glyph(icoForProject(p),full?16:14)}</i><span>${h(p.title)}</span>
    </button>
    ${full?`<button type="button" class="next-action" data-key="${target}">${next?glyph('arrow',12):''}<span>${h(next||'未指定下一项')}</span></button>`:`<small class="status ${p.state==='等待'?'wait':''}">${p.state}</small>${titleButton(target,next||'尚未指定','wide-next')}`}
    <small class="fraction">${p.total?p.done+'/'+p.total:'—'}</small>
    <span class="ratio">${p.total?meter(p.done,p.total,p.id):''}<small>${completion(p)}</small></span>
    ${!full?`<small class="due">${short(p.due)}</small>`:''}
  </div>`;
}
function progressContent(){
  const labels=digest?'':`<div class="p-labels" role="row">${nativeHome?sortColumn('title','名称','projectSort'):'<span role="columnheader">项目</span>'}
    ${sortColumn('state','状态','projectSort')}<span role="columnheader" class="wide-next">下一项</span>
    ${sortColumn('done','完成','projectSort')}${sortColumn('progress','进度','projectSort')}
    ${sortColumn('due','截止','projectSort')}</div>`;
  return sectionList('progress',d.projects,projectRow,labels);
}
function slotHandle(event){
  if(!event)return '';
  if(!canReschedule(event)){
    return `data-desk-locked="${event.start}"`;
  }
  return `draggable="true" data-desk-slot="${event.id}" title="拖动调整时段，或按 Alt + Enter 编辑"`;
}
function canReschedule(event){
  return !!event&&!event.google&&!event.readOnly&&!event.done&&
    (!event.taskId||actionable(task(event.taskId))&&!bin.has(event.taskId));
}
function focusEntry(event){
  const item=task(focus.id);
  if(!item)return '';
  const when=event?(event.date===v.date?event.start:short(event.date)):'临时';
  const label=event?short(event.date)+' '+event.start+' – '+event.end:'临时专注，未加入日程';
  return `<div class="event focus-entry ${focusActive()?'':'resting'}" data-focus-id="${item.id}" ${slotHandle(event)}
    ${event?'data-row="s:'+event.id+'"':'data-temporary="true"'}>
    ${event?btn('s:'+event.id,when,'','event-time','title="'+label+'" aria-label="查看日程 '+label+'"'):`<time title="${label}">临时</time>`}
    <button type="button" class="event-link" data-key="t:${item.id}" title="${h(item.title)}　${label}">
      <span>${h(item.title)}</span>
      <small>${glyph(focusActive()?'timer':'pause',13)}${focusLabel()} <b data-focus-clock>${clockText(elapsedMs())}</b></small>
    </button></div>`;
}
function eventCaption(t,active){
  const label=t.google?'Google':active?d.live?'当前时段':'示例时刻':t.done?'已完成':
    `<span class="short-span">${t.end}</span><span class="full-span">${hm(t.end)-hm(t.start)} 分</span>`;
  return `<span class="full-span">${t.start} – ${t.end}　</span>${label}`;
}
function eventRow(t){
  if(focus.id&&t.taskId===focus.id&&booking(focus.id)===t)return focusEntry(t);
  const active=now(t);
  return `<div data-row="s:${t.id}" class="event ${t.done?'done':''} ${active?'current':''}" ${accent(t.projectId)} ${slotHandle(t)}>
    <time>${t.start}</time>
    <button type="button" class="event-link" data-key="s:${t.id}" title="${h(t.title)}　${t.start} – ${t.end}">
      <span>${h(t.title)}</span>
      <small>${eventCaption(t,active)}</small>
    </button></div>`;
}
function agendaRows(list,limit=list.length){
  const bound=focus.id&&booking(focus.id);
  // A cross-day reference or a temporary focus row never contributes to
  // the selected day's reserved time, slot count or collision checks.
  const extra=focus.id&&!list.includes(bound)?focusEntry(bound):'';
  const rows=extra+list.map(eventRow).join('');
  // The clock attaches to the nearest section. Keep it in the scrollable
  // coordinate system with the appointments, outside the header and footer.
  if(list.length>limit)return `<section class="placement-area agenda-scroll" data-desk-agenda="${v.date}"
    tabindex="0" aria-label="日程 · 共 ${list.length} 个时段，可上下滚动" style="--visible-slots:${limit}">${rows}</section>`;
  return `<div class="placement-area" data-desk-agenda="${v.date}">${rows||empty('将待办拖到这里安排时间')}</div>`;
}
function agendaContent(){
  const list=events(),limit=v.layout.rows.agenda,scroll=list.length>limit;
  const link=scroll?'查看日历 · 共 '+list.length+' 段':'查看日历';
  return `${agendaRows(list,limit)}
    <div class="numbers"><span>${glyph('timer',14)} ${digest?'已排 '+duration(timeLanes(list).busy):'完成 '+list.filter(t=>t.done).length+' / '+list.length+' 个时段'}</span>
    ${btn('list:agenda',link,'','minor',scroll?'title="查看日历"':'')}</div>`;
}
function inboxRow(f){
  const from=f.from||'未填来源';
  return `<div class="feed-row" data-row="f:${f.id}" ${accent(f.projectId)}>
    <button type="button" class="by" data-key="${f.projectId?'p:'+f.projectId:'f:'+f.id}" aria-label="${h(f.projectId?'查看项目 '+titleOf(f.projectId):'查看反馈')}" title="${h(from+' · '+titleOf(f.projectId,'反馈'))}">${h([...from][0])}</button>
    <button type="button" data-key="f:${f.id}" title="${h(f.title)}"><span>${h(f.title)}</span>
      ${digest?`<small><span>${h(from)}</span>${f.resolved?'已处理':f.status}　${short(f.date)}</small>`:''}</button>
    ${digest?tool(f.link?'t:'+f.link:'convert:'+f.id,bin.has(f.link)?'trash':f.link?'jobs':'plus',bin.has(f.link)?'关联任务在回收站':f.link?'已关联任务':'转为任务','',14):`<small class="${f.status==='待处理'?'pending':''}">${f.resolved?'已处理':f.status}</small>`}
  </div>`;
}
function noteRow(n){
  return `<div class="note-row" data-row="n:${n.id}" ${accent(n.projectId)}>
    ${tool('pin:'+n.id,v.pinned.has(n.id)?'pin':'note',v.pinned.has(n.id)?'取消置顶':'置顶笔记',v.pinned.has(n.id)?'pinned':'',14)}
    ${titleButton('n:'+n.id,n.title)}${n.projectId?projectButton(n.projectId):'<small>速记</small>'}<small>${dateLabel(n.date)}</small>
  </div>`;
}
function bookRow(b){
  return `<div class="book-row" data-row="b:${b.id}" ${accent(b.projectId)}>
    <button type="button" class="book-project" data-key="${b.projectId?'p:'+b.projectId:'b:'+b.id}" title="${h(titleOf(b.projectId,b.title))}" aria-label="${b.projectId?'查看项目 ':'查看书籍 '}${h(titleOf(b.projectId,b.title))}">${glyph('book',14)}</button>
    <button type="button" class="book-body" data-key="b:${b.id}">
      <span>${h(b.title)}</span><small>${h(readingPosition(b))}</small>
      ${meter(b.page,b.pages,b.projectId)}</button>${tool('read:'+b.id,'plus',readingAction(b))}
  </div>`;
}

function block(key){
  const folded=v.folded.has(key);
  const amount={progress:d.projects.length,notes:d.notes.length,agenda:events().length,inbox:feedbacks().length,shelf:d.books.length};
  const optional=({notes:'n',agenda:'s',inbox:'f'})[key];
  const actions=`<div class="tools">${optional?tool('add:'+optional,'plus','添加'+({n:'笔记',s:'日程',f:'反馈'})[optional]):''}
    ${btn('list:'+key,({progress:'全部项目',notes:'更多',agenda:'',inbox:'收件箱',shelf:'书架'})[key],'top','minor all','aria-label="全部'+partNames[key]+'"')}</div>`;
  const scroll=!folded&&key!=='agenda'&&amount[key]>v.layout.rows[key]?'<small class="scroll-hint">可滚动</small>':'';
  const header=key==='todos'?taskHead():`<button type="button" class="caption" data-key="fold:${key}" aria-expanded="${!folded}">${partNames[key]}${badge(amount[key])}${scroll}${glyph(folded?'chevron':'down',12)}</button>${actions}`;
  const content={todos:todoContent,progress:progressContent,agenda:agendaContent,
    inbox:()=>sectionList(key,feedbacks(),inboxRow)||empty('反馈均已处理'),
    notes:()=>sectionList(key,notes(),noteRow),
    shelf:()=>sectionList(key,d.books,bookRow)};
  return `<section class="zone ${key}" data-zone="${key}" aria-label="${partNames[key]}">
    <div class="zone-top">${header}</div>${!folded?content[key]():key==='agenda'&&focus.id?focusEntry(booking(focus.id)):''}</section>`;
}
function workarea(){
  const config=v.layout;
  const pane=side=>`<div class="lane-col ${side}">${config[side].filter(k=>!config.hidden.includes(k)||k==='agenda'&&focus.id).map(block).join('')}</div>`;
  return `<div id="columns" style="--ratio:${config.ratio}%">${pane('left')}
    <div id="splitter" role="separator" aria-label="调整左右分区" tabindex="0" aria-orientation="vertical" aria-valuenow="${config.ratio}" aria-valuemin="51" aria-valuemax="66"></div>
    ${pane('right')}</div>`;
}
function setupAtlasRows(savedView,offset){
  if(digest)bindDigestWindow($('surface'),[v.date,v.tab,v.filter,v.sort,v.marker]);
  const area=$('surface').querySelector('.todo-scroll');
  if(area&&area.dataset.view===savedView)area.scrollTop=offset;
  for(const row of $('columns').querySelectorAll('.project-row,.feed-row,.note-row,.book-row')){
    row.dataset.deskRef=row.dataset.row;row.draggable=true;
    row.title='拖动换序，或拖到日程安排时间';
  }
  for(const header of $('columns').querySelectorAll('.zone-top')){
    const handle=document.createElement('button');
    const key=header.parentElement.dataset.zone;
    handle.type='button';handle.className='zone-grip';handle.draggable=true;
    handle.dataset.transferZone=key;handle.dataset.key='layout';
    handle.title='拖动调整'+partNames[key]+'分区位置，点击调整布局';
    handle.setAttribute('aria-label',handle.title);handle.innerHTML=glyph('grip',15);
    header.prepend(handle);
  }
  for(const row of $('columns').querySelectorAll('[data-row][draggable="true"]')){
    const grip=document.createElement('span');
    grip.className='move-grip';grip.title=row.title;
    grip.setAttribute('aria-hidden','true');
    grip.innerHTML=glyph('grip',15);
    row.append(grip);
  }
}
function sizeAgendaWindow(list){
  // Each current appointment is 10 px taller in Digest, including overlaps.
  if(digest&&list)list.style.setProperty('--current-rows',Math.min(v.layout.rows.agenda,list.querySelectorAll('.event.current').length));
}
function render(notify=true){
  revision?.before?.();
  if(notify)d.live?.changed();
  const current=document.activeElement;
  const draft=d.live&&current.closest('#capture')?{name:current.name,start:current.selectionStart,end:current.selectionEnd}:null;
  const focused=document.activeElement.closest('[data-key]')?.dataset.key;
  const previous=$('surface').querySelector('.todo-scroll');
  const listView=previous?.dataset.view,offset=previous?.scrollTop;
  agendaWindow.capture();
  sectionObserver.disconnect();
  for(const list of $('surface').querySelectorAll('.record-window'))rememberSection(list);
  const pos=$('surface').scrollTop;
  $('desk').classList.toggle('side',v.side);
  $('rail').innerHTML=menu();
  $('top').innerHTML=toolbar();
  $('surface').innerHTML=header()+(digest?capture():ruler())+timebar()+workarea();
  revision?.tune?.();
  refreshClocks();
  bindRecordWindows();
  $('surface').scrollTop=pos;
  setupAtlasRows(listView,offset);
  const agenda=$('columns').querySelector('.agenda-scroll');
  sizeAgendaWindow(agenda);
  const active=agenda?.querySelector('[data-focus-id]');
  agendaWindow.bind(agenda,{day:v.date,active,focusId:active?.dataset.focusId||''});
  if(focused)document.querySelector(`#desk [data-key="${focused}"]`)?.focus({preventScroll:true});
  if(draft){
    const input=$('capture')?.elements.namedItem(draft.name);
    input?.focus({preventScroll:true});
    if(input&&draft.start!=null)input.setSelectionRange(draft.start,draft.end);
  }
  const separator=$('splitter');
  separator.addEventListener('pointerdown',e=>{separator.setPointerCapture(e.pointerId)});
  separator.addEventListener('pointermove',e=>{
    if(!separator.hasPointerCapture(e.pointerId))return;
    const box=$('columns').getBoundingClientRect();
    resize(100*(e.clientX-box.left)/box.width);
  });
  separator.addEventListener('keydown',e=>{
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();resize(v.layout.ratio+(e.key==='ArrowRight'?1:-1))}
  });
  revision?.paint?.();
}
function resize(value){
  v.layout.ratio=Math.max(51,Math.min(66,Math.round(value)));
  $('columns').style.setProperty('--ratio',v.layout.ratio+'%');
  $('splitter').setAttribute('aria-valuenow',v.layout.ratio);
}
function nextVisible(key='todos'){
  v.folded.delete(key);
  v.layout.hidden=v.layout.hidden.filter(k=>k!==key);
}
function showUpdate(key,id,message,created=false){
  // Only new captures get a position ahead of this list's manual order.
  // Edits keep their existing place, including when the list is filtered.
  if(created){
    const positions=key==='todos'?handOrders.get(handKey()):sectionOrders.get(key);
    if(positions)positions.set(id.slice(2),-positions.size-1);
  }
  nextVisible(key);
  clear();render();
  const item=document.querySelector(`#surface [data-row="${id}"]`);
  if(item){item.scrollIntoView({block:'nearest'});item.classList.add('recent')}
  say(message);
}
function elapsedMs(at=performance.now()){
  return focus.ms+(focusActive()?Math.max(0,at-focus.since):0);
}
function clockText(ms){
  const secs=Math.floor(ms/1000);
  return String(Math.floor(secs/60)).padStart(2,'0')+':'+String(secs%60).padStart(2,'0');
}
function focusButton(id,compact=false){
  const selected=id===focus.id,pausing=selected&&focusActive(),saved=focus.parked.has(id);
  const label=pausing?'暂停专注':selected||saved?'继续专注':'开始专注';
  const hint=saved?'继续上次专注 '+clockText(focus.parked.get(id)):label;
  const icon=pausing?'pause':'play';
  return compact?tool('timer:'+id,icon,hint,'play'+(selected?' here':saved?' saved':''),13):
    btn('timer:'+id,label,icon,'','title="'+hint+'"');
}
function timebar(primary=true){
  if(!focus.id)return '';
  const item=task(focus.id);
  if(!item)return '';
  return `<div class="timebar ${focusActive()?'':'resting'}" data-focus-id="${focus.id}">
    <strong>${glyph(focusActive()?'timer':'pause',15)}${focusLabel()}</strong>
    ${titleButton('t:'+item.id,item.title)}
    <b ${primary?'id="watch"':''} data-focus-clock>${clockText(elapsedMs())}</b>
    ${tool('pause',focusActive()?'pause':'play',focusActive()?'暂停':'继续')}
    ${btn('end','结束专注')}</div>`;
}
let tick;
function refreshClocks(){
  clearTimeout(tick);
  if(!focus.id)return;
  const ms=elapsedMs(),label=clockText(ms);
  for(const el of document.querySelectorAll('[data-focus-clock]'))el.textContent=label;
  if(focusActive())tick=setTimeout(refreshClocks,Math.ceil(1000-ms%1000));
}
document.addEventListener('visibilitychange',refreshClocks);
function openPanel(title,html,opts={}){
  closeTaskMore();
  closeStates();
  const panel=$('panel');
  panel.className=opts.cls||'';
  panel.innerHTML=`<header>${v.trail.length?tool('back','left','返回上页'):''}<h2 id="panelTitle">${h(title)}</h2>${opts.task?taskMore(opts.task,true):''}${tool('close','x','关闭窗口','',18)}</header>
    <div class="panel-inner">${html}</div>`;
  watchForm(panel.querySelector('form'),opts.watch);
  if(!panel.open)panel.showModal();
  refreshClocks();
  panel.scrollTop=0;
  placeDialog(panel,!!opts.task||!!opts.confirm,!!opts.confirm);
  const target=opts.focus?panel.querySelector(opts.focus):null;
  (target||panel.querySelector('header button')).focus({preventScroll:true});
}
function options(name,current,values,label){
  return `<select name="${name}" aria-label="${label}">${Object.entries(values).map(([value,label])=>`<option value="${value}"${chosen(value,current)}>${label}</option>`).join('')}</select>`;
}
const formEnd=label=>`<footer>${btn(v.trail.length?'back':'close','取消')}<button class="solid">${label}</button></footer>`;
const sub=name=>`<h4>${h(name)}</h4>`;
const rows=(set,kind,meta=()=>false)=>set.map(item=>`<button type="button" class="record" data-key="${kind}:${item.id}">${dot(item.projectId||item.id)}
  <span>${h(item.title)}</span><small>${h(meta(item)||'')}</small>${glyph('chevron',13)}</button>`).join('');
function hierarchy(p){
  if(!p)return '';
  const plan=get('plans',p.planId);
  if(!plan)return '';
  const goal=get('goals',plan.goalId);
  return `<div class="crumbs">${goal?btn('g:'+goal.id,goal.title)+' '+glyph('chevron',11)+' ':''}${btn('l:'+plan.id,plan.title)}</div>`;
}
const activityHeading=p=>['任务动态',p.autoStamp].filter(Boolean).join(' · ');
function projectProgress(p){
  const due=p.due?'截止 '+short(p.due):'未设截止日期';
  if(!d.live||!p.autoProgress)return `<p>${h(p.progress||'尚未记录进展')}</p><small>${h(p.source)}　${due}</small>`;
  // Task activity is a read-only summary. Only the manual entry owns evidence.
  const manual=p.progress?`<p class="manual-progress"><small>${h(['手动进展',p.updated].filter(Boolean).join(' · '))}</small><br>${h(p.progress)}</p>`:'';
  const source=p.progress&&p.source?'依据　'+p.source:'';
  const changed=source&&p.sourceChanged&&p.sourceId?'依据已变化，待复查':'';
  return `<p class="project-activity"><small>${h(activityHeading(p))}</small><br>${h(p.autoProgress)}</p>
    ${manual}<small class="progress-evidence">${h([source,changed,due].filter(Boolean).join('　'))}</small>`;
}
function stateIcon([code,label,color,path]){
  return `<svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="${color}" stroke-width="1.65" stroke-linejoin="round" stroke-linecap="round">${path}</svg>`;
}
function markerControls(t){
  return Object.entries(markers).map(([key,m])=>{
    const on=!!t[key],action=key+':'+t.id;
    return `<button type="button" data-key="${action}" class="${m.button}" aria-pressed="${on}" aria-label="${m.name}" title="${on?'取消'+m.name+'标记':'标为'+m.name}">${glyph(m.icon,15)}</button>`;
  }).join('');
}
function taskMetadata(t){
  const entry=stateOf(t),slot=booking(t.id);
  const selector=`<button type="button" id="stateTrigger" data-key="states:${t.id}" aria-label="切换状态，当前${entry[1]}" aria-haspopup="menu" aria-expanded="false" aria-controls="statePicker">
    ${stateIcon(entry)}${entry[1]}${glyph('down',12)}
  </button>`;
  const date=slot?`<button type="button" class="schedule-link" data-key="s:${slot.id}" aria-label="已排期，查看日程">${glyph('calendar',13)}${dateLabel(slot.date)} ${slot.start}</button>`:dateLabel(d.live&&onDay(t,v.date)?v.date:t.date);
  return `<div class="statline task-meta">${selector}<span>${date}</span><span>${estimateText(t,' 分钟')}</span>${t.due?' <span>截止 '+short(t.due)+'</span>':''}<span class="marker-tools">${markerControls(t)}</span></div>
    <span class="state-live" role="status" id="stateSignal"></span>`;
}
const legacyStage={open:'todo',doing:'active',question:'question',waiting:'hold',backlog:'later',done:'done',cancelled:'cancel'};
function scheduleKey(t,linked){
  return linked?'s:'+linked.id:'fromState:'+t.id;
}
const stagePopup=previewStages(d,{
  appointment:t=>booking(t.id),
  save(t,key){setTaskState(t.id,legacyStage[key])},
  setMarker(t,key){toggleMarker(t.id,key)},
  arrange(t,slot){openPage(scheduleKey(t,slot))},
  commandKey(t,type,key,slot){
    return type==='stage'?'choose:'+t.id+':'+legacyStage[key]:type==='flag'?key+':'+t.id:scheduleKey(t,slot)
  }
});
function showStates(id,focus){
  closeTaskMore();stagePopup($('stateTrigger'),task(id),focus,()=>$('stateTrigger'));
}
function setTaskState(id,code,allowOverlap=false){
  const t=task(id),label=byCode(code)[1];
  if(!t)return;
  if(code==='done'&&nativeHome&&!nativeHome.confirmFinish(t))return;
  if(!allowOverlap&&t.state==='已取消'&&code!=='cancel'&&conflictingBooking(id))return openPage('restoreConflict:'+id+':'+code);
  if(d.live&&allowOverlap)t.allowOverlap=true;
  const already=t.done;
  t.done=code==='done';
  t.state=t.done?'完成':label;
  t.completedOn=t.done?(already?t.completedOn||t.date:d.today):'';
  if(d.live&&t.done&&!already)t.completedDays=[...new Set([...(t.completedDays||[]),d.today])];
  const logged=!actionable(t)&&(focus.id===id||focus.parked.has(id))?finishSession(id):'';
  d.sync();
  if(v.tab==='other'&&!liveTasks().some(isPaused))v.tab=t.done?'done':'open';
  if(v.tab==='late'&&!liveTasks().some(late))v.tab='open';
  if(v.detail===id)v.detail='';
  closeStates();render();refreshPanel();
  const message='状态已改为'+label+(isPaused(t)?'，可在其他和全部任务中查看':'')+(logged?'，已记录专注 '+logged:'');
  if($('stateSignal')){
    $('stateSignal').textContent=message;
    $('stateTrigger').focus({preventScroll:true});
  }else say(message);
}
function toggleMarker(id,key){
  const t=task(id),m=markers[key],on=!t[key];
  t[key]=on;render();
  const flag=document.querySelector('.task-meta .'+m.button);
  if(!flag)return;
  flag.setAttribute('aria-pressed',String(on));
  flag.title=on?'取消'+m.name+'标记':'标为'+m.name;
  $('stateSignal').textContent=on?'已标为'+m.name:'已取消'+m.name+'标记';
  if(!$('statePicker'))flag.focus({preventScroll:true});
}
document.addEventListener('keydown',e=>{
  if(e.target.id==='stateTrigger'&&(e.key==='ArrowDown'||e.key==='ArrowUp')){
    e.preventDefault();showStates(e.target.dataset.key.split(':')[1],e.key==='ArrowDown'?'first':'last');
  }
},true);
function detail(kind,id){
  if(kind==='t'&&bin.has(id))return trashPage(id);
  const item=lookup(kind,id);
  if(!item)return;
  const p=project(item.projectId);
  const heading={t:'任务详情',p:'项目详情',s:'日程详情',n:'笔记',b:'阅读',f:'反馈详情',g:'目标',l:'规划'};
  let html=kind==='p'?hierarchy(item):p?`<div class="crumbs">${btn('p:'+p.id,p.title,'projects')}</div>`:'';
  html+=`<h3>${h(item.title)}</h3>`;
  if(kind==='p'){
    const all=projectTasks(id);
    const progress=item.total?`已完成 ${item.done}/${item.total} ${meter(item.done,item.total,id)} `:'';
    html+=`<div class="statline">${item.state}　${progress}${completion(item)}</div>
      ${d.live?.projectButton(item.id,'sublink')||''}
      ${projectProgress(item)}
      ${sub('下一项')}${item.nextId&&item.next?.trim()?btn('t:'+item.nextId,item.next,'arrow','sublink'):h(item.next?.trim()||'尚未指定')}
      ${sub('项目任务')}${all.map(t=>taskRow(t,true)).join('')}
      ${btn('add:t:'+id,'添加项目任务','plus','sublink')}
      ${sub('资料与反馈')}${rows(d.notes.filter(n=>n.projectId===id),'n',()=> '笔记')}
      ${rows(d.feedback.filter(f=>f.projectId===id),'f',f=>f.status)}
      ${rows(d.books.filter(b=>b.projectId===id),'b',readingPosition)}`;
  }else if(kind==='t'){
    const sources=d.feedback.filter(f=>linkedFeedback(f,id));
    const open=isOpenTask(item);
    html+=`${taskMetadata(item)}
      <p>${h(item.note)}</p>
      <div class="actions">${btn('check:'+id,open?'完成任务':'重新打开','check','solid')}
        ${open?focusButton(id):''}${btn('edit:t:'+id,'编辑','pencil')}</div>
      ${open&&!booking(id)?btn('slot:'+id,'加入日程','calendar','sublink'):''}
      ${actionable(item)&&p&&p.nextId!==id?btn('promote:'+id,'设为项目下一项','flag','sublink'):''}
      ${sources.length?sub('来源反馈')+rows(sources,'f',f=>f.status):''}
      ${p?sub('项目资料')+rows(d.notes.filter(n=>n.projectId===p.id),'n')+rows(d.feedback.filter(f=>f.projectId===p.id&&!linkedFeedback(f,id)),'f',f=>f.status):''}`;
  }else if(kind==='n'){
    html+=`<small>${h(item.date)}</small><p class="body-copy">${h(item.body)}</p>
      <div class="actions">${btn('edit:n:'+id,'编辑笔记','pencil','solid')}${btn('pin:'+id,v.pinned.has(id)?'取消置顶':'置顶','pin')}${btn('from:'+id,'提取任务','plus')}</div>`;
  }else if(kind==='b'){
    html+=`<div class="statline">读到 ${h(readingPosition(item))} ${meter(item.page,item.pages,item.projectId)} ${item.pages?fraction(item.page,item.pages)+'%':''}</div>
      <div class="actions">${btn('read:'+id,readingAction(item),'book','solid')}${btn('add:n:'+(item.projectId||'')+(d.live?':'+id:''),'添加读书笔记','plus')}</div>
      ${sub('项目笔记')}${rows(d.notes.filter(n=>n.bookId===id||item.projectId&&n.projectId===item.projectId),'n',n=>short(n.date))}`;
  }else if(kind==='f'){
    const links=[...new Set([item.link,item.taskId,...(item.taskIds||[])].filter(id=>id&&task(id)))];
    html+=`<small>${h(item.from)}　${short(item.date)}　${item.resolved?'已处理':item.status}</small>
      <p class="body-copy">${h(item.body)}</p><div class="actions">
      ${!links.length?btn('convert:'+id,'转为任务','plus','solid'):links.length===1?btn('t:'+links[0],bin.has(links[0])?'在回收站查看关联任务':'查看关联任务',bin.has(links[0])?'trash':'jobs','solid'):''}
      ${btn('resolve:'+id,item.resolved?'重新打开':'标为已处理','check')}</div>
      ${links.length>1?sub('关联任务　'+links.length)+rows(links.map(task),'t',t=>stateOf(t)[1]):''}`;
  }else if(kind==='s'){
    html+=`<p>${short(item.date)}　${item.start} – ${item.end}　${duration(hm(item.end)-hm(item.start))}</p>
      ${item.google?'<small>'+(d.live?'只读':'模拟')+' Google 日历事件</small>':''}
      ${canReschedule(item)?btn('adjustSlot:'+item.id,'调整时段','clock','sublink'):''}
      ${item.taskId&&task(item.taskId)?taskRow(task(item.taskId),true)+btn('t:'+item.taskId,'打开关联任务','jobs','sublink'):rows(d.books.filter(b=>d.live?b.id===item.sourceId:b.title===item.title),'b',readingPosition)}`;
  }else if(kind==='g')html+=rows(d.plans.filter(a=>a.goalId===id),'l',()=> '规划');
  else html+=rows(d.projects.filter(a=>a.planId===id),'p',completion);
  openPanel(heading[kind],html,{task:kind==='t'?item:null});
}
function listPage(key){
  let html='',label=partNames[key];
  switch(key){
    case 'current':label=tabs()[v.tab][0];html=taskList().map(t=>taskRow(t,true)).join('');break;
    case 'todos':html=`<div class="actions">${btn('add:t','添加任务','plus','solid')}${btn('filter','筛选今日任务','settings')}</div>`+
      [['当前待办',openTasks().filter(t=>!late(t))],['逾期',liveTasks().filter(late)],...['暂缓','以后再做','已取消'].map(state=>[state,liveTasks().filter(t=>t.state===state)]),['其他待办',liveTasks().filter(t=>actionable(t)&&!late(t)&&!onDay(t,v.date))],['已完成',liveTasks().filter(t=>t.done)]].filter(([,list])=>list.length).map(([key,list])=>sub(key+'　'+list.length)+list.map(t=>taskRow(t,true)).join('')).join('');break;
    case 'agenda':html=`<div class="actions">${btn('add:s','添加日程','plus','solid')}${short(v.date)}　星期${weekday(v.date)}</div>`+
      agendaRows(events())+sub('未安排时段')+openTasks().filter(t=>!events().some(o=>o.taskId===t.id)).map(t=>taskRow(t,true)).join('');break;
    case 'progress':html=d.projects.map(p=>projectRow(p,true)).join('')+btn('goals','查看目标与规划','goal','sublink');break;
    case 'inbox':html=[['未结反馈',feedbacks()],['已处理',d.feedback.filter(f=>f.resolved)]]
      .filter(([,list])=>list.length).map(([name,list])=>sub(name+'　'+list.length)+list.map(inboxRow).join('')).join('');break;
    case 'notes':html=notes().map(noteRow).join('');break;
    case 'shelf':html=d.books.map(bookRow).join('');break;
  }
  const page={todos:'tasks',progress:'projects',agenda:'calendar',notes:'notes'}[key];
  openPanel(label,fullPage(d,page)+(html||empty('暂无记录')));
}
function review(ai=false){
  const summary=`<div class="statline">${short(v.date)}　完成 ${finished().length} / ${rowsForDate().length} ${meter(finished().length,rowsForDate().length)}</div>`;
  let html=summary;
  if(!ai&&v.date===d.today){
    if(focus.id)html+=timebar(false);
    const parked=[...focus.parked].filter(([id])=>!bin.has(id));
    const history=[...focus.history.keys()].filter(id=>!bin.has(id));
    if(parked.length){
      html+=sub('可继续的专注')+parked.map(([id,ms])=>
        `<div class="saved-focus">${titleButton('t:'+id,task(id).title)}<small>${clockText(ms)}</small>${focusButton(id)}</div>`).join('');
    }
    if(history.length){
      html+=sub('已记录的专注')+rows(history.map(task),'t',t=>clockText(focus.history.get(t.id)));
    }
  }
  if(ai){
    const f=feedbacks().find(f=>!f.link&&f.projectId);
    const t=f&&liveTasks().find(t=>t.projectId===f.projectId&&actionable(t));
    html+=`<small>本地规则演示</small>${sub('反馈与任务')}
      ${f?`<p>${h(f.body)}</p>${rows([f],'f',o=>o.from)}
      ${t?rows([t],'t',o=>o.state):''}${btn('convert:'+f.id,'预览跟进任务','sparkles','solid')}`:'暂无待跟进反馈。'}`;
  }
  html+=sub('当天完成')+(finished().map(t=>taskRow(t,true)).join('')||empty('暂无完成记录'))+
    sub('需要跟进')+(liveTasks().filter(late).map(t=>taskRow(t,true)).join('')||empty('暂无逾期任务'));
  openPanel(ai?'工作台助手':'当天复盘',html);
}

function scheduleBounds(day,except){
  const now=d.live?d.live.now():hm(clockAt());
  return {...scheduleRange(scheduleWindow(d),day,d.today,now),slots:busySlots(day,except)};
}
function firstAvailable(day,minutes,except){
  if(!day)return '';
  const at=suggestStart({...scheduleBounds(day,except),minutes});
  return at==null?'':slotClock(at);
}
function edit(kind,obj={},source='',bookId=''){
  const pid=d.live?obj.projectId??v.pid:obj.projectId||v.pid;
  const selectedPlan=d.live&&obj.dayPlans
    ?obj.dayPlans.includes(v.date)?v.date:obj.dayPlans[0]||''
    :d.live&&obj.id?obj.date||'':obj.date||v.date;
  const minutes=d.live&&obj.id?estimate(obj)||'':obj.minutes||30;
  const priorities={1:'低',2:'普通',3:'高'};
  if(d.live&&obj.priority===0)priorities[0]='未定';
  const label={t:'任务',n:'笔记',f:'反馈',s:'日程'}[kind];
  const src=feedback(source)||note(source);
  const start=kind==='s'?firstAvailable(v.date,30):'';
  const end=start?slotClock(hm(start)+30):'';
  const desc=src?`<blockquote>${h(src.body)}<small>${h(src.from||src.title)}</small></blockquote>`:'';
  const form=`<form data-form="edit" data-kind="${kind}" data-id="${obj.id||''}" data-source="${source}" data-book="${bookId}">
    ${desc}<label>${label}名称<input name="title" value="${h(obj.title||src?.title||'')}" maxlength="100" required pattern=".*\\S.*"></label>
    <label>所属项目${projectsSelect(src?.projectId??pid)}</label>
    ${kind==='n'?`<label>正文<textarea name="body" rows="6" maxlength="8000">${h(obj.body)}</textarea></label>`:''}
    ${kind==='f'?'<label>来自<input name="from" required maxlength="24"></label><label>反馈原文<textarea name="body" rows="4"></textarea></label>':''}
    ${kind==='t'?`<div class="pair"><label>计划日期<input name="date" type="date" ${d.live&&obj.id?'':'required'} value="${selectedPlan}"></label>
      <label>截止日期<input name="due" type="date" value="${obj.due||''}"></label></div>
      <div class="pair"><label>预估分钟<input type="number" name="minutes" ${d.live&&obj.id?'':'required'} min="1" max="720" value="${minutes}"></label>
      <label>优先级${options('priority',String(obj.priority??2),priorities,'优先级')}</label></div>
      <label>说明<textarea name="note" maxlength="1500" rows="3">${h(obj.note||note(source)?.body||'')}</textarea></label>`:''}
    ${kind==='s'?`<label>日期<input name="date" type="date" required value="${v.date}"></label>
      <div class="pair"><label>开始<input name="start" type="time" required value="${start}"></label>
      <label>结束<input name="end" type="time" required value="${end}"></label></div>`:''}
    <p role="alert" class="error"></p>
    ${formEnd(src?'确认创建':obj.id?'保存':'添加'+label)}</form>`;
  openPanel(src?'跟进任务预览':(obj.id?'编辑':'添加')+label,form,{focus:'input',watch:[obj,src,book(bookId)]});
}
function placement(id){
  const t=task(id);
  if(!isOpenTask(t))return;
  dropDialog({dataset:{deskTask:id,createSlot:'true'}},v.date,null,true);
}
function running(id){
  if(focus.id===id){pause();return}
  if(focus.id){openPage('switchFocus:'+id);return}
  activate(id);
}
function switchFocus(id){
  const previous=task(focus.id);
  openPanel('切换专注',`<h3>${h(task(id).title)}</h3>
    <p>「${h(previous.title)}」已专注 <b data-focus-clock>${clockText(elapsedMs())}</b>。切换时保留这段时间，之后可以继续。</p>
    ${focus.parked.has(id)?`<small>将从 ${clockText(focus.parked.get(id))} 继续计时。</small>`:''}
    <footer>${btn(v.trail.length?'back':'close','取消')}${btn('activate:'+id,'保留并切换','','solid')}</footer>`);
}
function activate(id){
  if(!isOpenTask(task(id)))return;
  const at=performance.now();
  if(focusActive())d.live?.timer('stop',focus.id);
  if(focus.id)focus.parked.set(focus.id,elapsedMs(at));
  focus.id=id;
  focus.ms=focus.parked.get(id)||0;
  focus.parked.delete(id);
  focus.since=at;
  d.live?.timer('start',id);
  clear();render();
  $('surface').scrollTop=0;
}
function pause(){
  if(!focus.id)return;
  if(focusActive()){focus.ms=elapsedMs();focus.since=null}
  else focus.since=performance.now();
  d.live?.timer(focusActive()?'start':'stop',focus.id);
  clear();render();
}
function finishSession(id){
  const ms=id===focus.id?elapsedMs():focus.parked.get(id);
  if(id===focus.id&&focusActive())d.live?.timer('stop',id);
  focus.history.set(id,(focus.history.get(id)||0)+ms);
  focus.parked.delete(id);
  if(id===focus.id){focus.id=null;focus.since=null;focus.ms=0}
  return clockText(ms);
}
function layout(){
  const config=v.draft;
  const label=(key,side,i)=>`<div class="config">
    <label><input type="checkbox" data-toggle="${key}" ${config.hidden.includes(key)?'':'checked'}>${partNames[key]}</label>
    <div class="size">${tool('less:'+key,'minus','减少'+partNames[key]+'行数','',13,config.rows[key]<=2)}<small>${config.rows[key]} 行</small>${tool('more:'+key,'plus','增加'+partNames[key]+'行数','',13,config.rows[key]>=16)}</div>
    <div>${tool('up:'+key,'up','上移'+partNames[key],'',16,i===0)}${tool('down:'+key,'down','下移'+partNames[key],'',16,i===config[side].length-1)}${tool('move:'+key,side==='left'?'arrow':'left','移动到另一栏','',15)}</div>
  </div>`;
  const body=`<form data-form="layout">
    <small>各分区的行数决定列表高度，超出时可在列表内滚动。</small>
    <div class="slider"><label for="width">左栏宽度</label><input id="width" name="ratio" min="51" max="66" type="range" value="${config.ratio}"><span>${config.ratio}%</span></div>
    ${['left','right'].map(side=>sub(side==='left'?'左栏':'右栏')+config[side].map((k,i)=>label(k,side,i)).join('')).join('')}
    <p class="error" role="alert"></p>
    <footer>${btn('reset','恢复默认','repeat')}<button class="solid">应用布局</button></footer>
  </form>`;
  openPanel('调整布局',body);
}
function lookupResults(text){
  const q=text.trim().toLowerCase();
  $('found').innerHTML=[['projects','p','项目'],['tasks','t','任务'],['notes','n','笔记'],['feedback','f','反馈'],['books','b','书籍']].map(([key,kind,label])=>{
    const items=(key==='tasks'?liveTasks():d[key]).filter(o=>(o.title+' '+(o.body||o.note||'')).toLowerCase().includes(q));
    return items.length?sub(label+'　'+items.length)+rows(items,kind,o=>project(o.projectId)?compactName(o.projectId):''):'';
  }).join('')||empty('没有匹配结果');
}
function openPage(key,remember=true){
  if(remember&&v.active&&$('panel').open&&key!==v.active)v.trail.push(v.active);
  v.active=key;
  const [type,part,pid,bookId]=key.split(':');
  const id=type==='s'?key.slice(2):part;
  switch(type){
    case 'menu':openPanel(digest?'事务菜单':'总台菜单',menu(digest,true),{cls:'menu-panel'});break;
    case 'trash':trashPage(id);break;
    case 'trashTask':trashConfirm(id);break;
    case 'restoreConflict':restoreConflict(id,pid);break;
    case 'list':listPage(id);break;
    case 'search':openPanel('搜索工作区','<input id="term" type="search" aria-label="关键词" placeholder="搜索任务、项目、笔记和反馈"><div id="found"></div>',{focus:'#term'});lookupResults('');break;
    case 'assistant':if(d.live){clear();d.live.openAssistant()}else review(true);break;
    case 'switchFocus':switchFocus(id);break;
    case 'review':review();break;
    case 'goals':openPanel('目标与规划',d.goals.map(g=>`<div class="goal">${btn('g:'+g.id,g.title,'goal','sublink')}${rows(d.plans.filter(l=>l.goalId===g.id),'l',l=>d.projects.filter(p=>p.planId===l.id).length+' 个项目')}</div>`).join(''));break;
    case 'library':openPanel('阅读与笔记',fullPage(d,'notes')+sub('继续阅读')+d.books.map(bookRow).join('')+sub('笔记')+notes().map(noteRow).join(''));break;
    case 'read':{
      const b=book(id),unit=readingUnit(b);
      openPanel('阅读进度',`<form data-form="read" data-id="${id}"><h3>${h(b.title)}</h3>
        <label>${unit==='页'?'当前页码':'当前进度（'+h(unit)+'）'}${b.pages?'，共 '+b.pages+' '+h(unit):''}
          <input name="page" type="number" value="${b.page}" min="0" ${b.pages?'max="'+b.pages+'"':''} required></label>
        <p role="alert" class="error"></p>${formEnd('保存进度')}</form>`,{focus:'input',watch:[b]});break;
    }
    case 'layout':v.draft=structuredClone(v.layout);layout();break;
    case 'filter':openPanel('任务筛选与排序',`<form data-form="filter">
      <label>所属项目${projectsSelect(v.filter).replace('>独立<','>全部项目<')}</label>
      <label>任务标记${options('marker',v.marker,filterNames,'任务标记')}</label>
      <label>排序依据${options('sort',v.sort,sortLabels,'排序依据')}</label>
      ${formEnd('应用筛选')}</form>`);break;
    case 'fromState':
    case 'slot':placement(id);break;
    case 'add':edit(id,{projectId:pid},'',bookId);break;
    case 'edit':edit(id,lookup(id,pid));break;
    case 'convert':if(feedback(id).link)detail('t',feedback(id).link);else edit('t',{},id);break;
    case 'from':edit('t',{},id);break;
    default:detail(type,id);
  }
}
function day(date){
  v.date=date;v.tab='open';resetFilters();clear();render();$('surface').scrollTop=0;
}
function updateLayout(type,key){
  const a=v.draft,side=a.left.includes(key)?'left':'right',list=a[side],i=list.indexOf(key);
  if(type==='more'||type==='less')a.rows[key]+=type==='more'?1:-1;
  if(type==='move'){list.splice(i,1);a[side==='left'?'right':'left'].push(key)}
  if(type==='up'||type==='down'){list.splice(i,1);list.splice(i+(type==='up'?-1:1),0,key)}
  layout();
  $('panel').querySelector(`[data-key="${type}:${key}"]:not([disabled])`)?.focus();
}
function refreshPanel(){
  if($('panel').open&&v.active)openPage(v.active,false);
}
// Track the opening point only until the next deliberate interaction.
let taskPoint;
const forgetPoint=()=>{taskPoint=null};
for(const type of ['wheel','keydown','input','resize','pointercancel'])window.addEventListener(type,forgetPoint,true);
$('panel').addEventListener('scroll',forgetPoint);
window.addEventListener('pointermove',e=>{
  if(taskPoint&&Math.hypot(taskPoint.x-e.clientX,taskPoint.y-e.clientY)>taskPoint.radius)forgetPoint();
},true);
// A parts list scrolls into view. The same physical point might now be a
// handoff link, or Chromium might snap a touch to one beside it. Identify
// the original toggle on pointerdown, before that adjustment is made.
window.addEventListener('pointerdown',e=>{
  const old=taskPoint;
  if(!old?.part)return;
  if($('panel').open||!e.isPrimary||e.button!==0||Math.hypot(old.x-e.clientX,old.y-e.clientY)>old.radius)return forgetPoint();
  old.repeat=[...$('surface').querySelectorAll('.na-task-summary:not([hidden]) [aria-expanded=true]')].find(b=>
    b.dataset.naId===old.part&&(!old.toggle||b.dataset.naAction===old.toggle));
  if(old.repeat)e.preventDefault();
},true);
window.addEventListener('click',e=>{
  const old=taskPoint;
  forgetPoint();
  if(!e.detail)return;
  if(old?.repeat?.isConnected){
    e.preventDefault();e.stopImmediatePropagation();
    if(old.toggle)old.repeat.click();
    return;
  }
  const key=e.target.closest?.('[data-key]')?.dataset.key;
  const toggle=e.target.closest?.('.na-task-summary [data-na-action=parts],.na-task-summary [data-na-action=add-parts]');
  const part=key?.startsWith('partsForTask:')?key.slice('partsForTask:'.length):
    toggle?.getAttribute('aria-expanded')==='false'?toggle.dataset.naId:'';
  if(!$('panel').open&&(part||key?.startsWith('t:'))){
    taskPoint={key,part,toggle:toggle?.dataset.naAction,x:e.clientX,y:e.clientY,radius:e.pointerType==='touch'?8:4};
  }else if(old&&old.key===v.active&&$('panel').open&&Math.hypot(old.x-e.clientX,old.y-e.clientY)<=old.radius){
    e.preventDefault();e.stopImmediatePropagation();panelDraft.leave(clear);
  }
},true);
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-key]');
  if(!b)return;
  const key=b.dataset.key,[type,id]=key.split(':');
  switch(type){
    case 'taskMore':showTaskMore(id,b);break;
    case 'partsForTask':closeTaskMore();revision?.partsFromRow?.(id);break;
    case 'undoFollowup':undoFollowup();break;
    case 'moveToTrash':moveToTrash(id);break;
    case 'restoreTask':restoreTask(id);break;
    case 'restoreBoth':restoreTask(id,true);break;
    case 'resumeBoth':clear();setTaskState(id,key.split(':')[2],true);break;
    case 'close':panelDraft.leave(clear);break;
    case 'back':panelDraft.leave(()=>v.trail.length?openPage(v.trail.pop(),false):clear());break;
    case 'menu':openPage(key);break;
    case 'today':day(d.today);break;
    case 'next':case 'prev':day(shift(v.date,type==='next'?1:-1));break;
    case 'day':day(id);break;
    case 'tab':if(digest&&v.active==='menu')clear();v.tab=id;render();break;
    case 'regroup':digestManual.delete(handKey());render();break;
    case 'sort':{
      v.sort=nextSort(v.sort,id);
      render();break;
    }
    case 'projectSort':{
      v.projectSort=nextSort(v.projectSort,id);
      render(false);
      const list=$('columns').querySelector('.progress .record-window');
      if(list)list.scrollTop=0;
      break;
    }
    case 'step':v.detail=v.detail===id?'':id;render();if(v.detail)$('detail-'+id)?.scrollIntoView({block:'nearest'});break;
    case 'unfilter':resetFilters();render();break;
    case 'states':showStates(id);break;
    case 'adjustSlot':{
      const existing=slot(key.slice('adjustSlot:'.length));
      if(canReschedule(existing))dropDialog({dataset:{deskSlot:existing.id}},existing.date,hm(existing.start));
      break;
    }
    case 'fitDrop':{
      const form=b.closest('form');form.elements.time.value=id+':'+key.split(':')[2];previewDrop(form);break;
    }
    case 'choose':setTaskState(id,key.split(':')[2]);break;
    case 'important':
    case 'urgent':toggleMarker(id,type);break;
    case 'check':setTaskState(id,isOpenTask(task(id))?'done':'todo');break;
    case 'timer':running(id);break;
    case 'activate':activate(id);break;
    case 'pause':pause();break;
    case 'end':
      if(focus.id){
        const duration=finishSession(focus.id);
        clear();render();say('已记录专注 '+duration+'，可在今天的复盘查看');
      }
      break;
    case 'pin':v.pinned.has(id)?v.pinned.delete(id):v.pinned.add(id);render();refreshPanel();break;
    case 'fold':v.folded.has(id)?v.folded.delete(id):v.folded.add(id);render();break;
    case 'resolve':
      // The persistent inbox requires a decision and outcome to close a record.
      if(d.live){clear();d.live.openFeedback(id);break}
      feedback(id).resolved=!feedback(id).resolved;clear();render();say(feedback(id).resolved?'反馈已处理':'反馈已重新打开');break;
    case 'promote':project(task(id).projectId).nextId=id;d.sync();clear();render();say('已设为项目下一项');break;
    case 'theme':if($('panel').open)clear();openPreviewTheme(b);break;
    case 'reset':v.draft=defaultLayout();layout();break;
    case 'more':case 'less':case 'move':case 'up':case 'down':updateLayout(type,id);break;
    default:openPage(key);
  }
});

// A drag changes the selected day's calendar, never the task's plan or due date.
const slotClock=minutes=>String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0');
function dropSource(el,day=v.date){
  if(!el)return null;
  if(el.dataset.deskRef){
    const ref=el.dataset.deskRef,[kind,rid]=ref.split(':'),item=lookup(kind,rid);
    if(!item)return null;
    const follow=kind==='f'&&item.link?task(item.link):null;
    if(kind==='f'&&item.link&&(!follow||bin.has(follow.id)||!actionable(follow)))return null;
    const existing=!el.dataset.createSlot&&liveSlots().find(o=>o.date===day&&(o.ref===ref||follow&&o.taskId===follow.id));
    return {id:follow?.id||'',ref,item,name:follow?.title||item.title,existing,
      minutes:existing?hm(existing.end)-hm(existing.start):follow&&estimate(follow)||30};
  }
  const existing=el.dataset.deskSlot?slot(el.dataset.deskSlot):
    !el.dataset.createSlot&&liveSlots().find(o=>o.date===day&&o.taskId===el.dataset.deskTask);
  const t=task(el.dataset.deskTask||existing?.taskId);
  if(existing&&!canReschedule(existing)||t&&(bin.has(t.id)||!actionable(t)&&!el.dataset.createSlot))return null;
  if(!t&&!existing)return null;
  return {id:t?.id||'',name:t?.title||existing.title,existing,
    minutes:existing?hm(existing.end)-hm(existing.start):estimate(t)||30};
}
function planDrop(day,source,minutes){
  const end=minutes+source.minutes;
  const existing=source.existing;
  const blocked=busySlots(day,existing?.id);
  const conflict=blocked.find(o=>hm(o.start)<end&&hm(o.end)>minutes);
  const unchanged=existing?.date===day&&hm(existing.start)===minutes&&hm(existing.end)===end;
  let error='';
  if(!day||!Number.isInteger(minutes)||minutes<0||end>1440)error='请选择当天有效的日期和时间';
  else if(!Number.isInteger(source.minutes)||source.minutes<1)error='请填写本段分钟数';
  else if(unchanged)error='时段未更改';
  else if(conflict)error='与「'+conflict.title+'」'+conflict.start+' – '+conflict.end+' 重叠';
  const omit=existing?.date===day&&hm(existing.end)-hm(existing.start)===source.minutes?existing.start:null;
  const options={...scheduleBounds(day,existing?.id),minutes:source.minutes,omit};
  const fit=error&&day&&!unchanged?scheduleOptions({...options,at:minutes}).starts
    .sort((a,b)=>Math.abs(a-minutes)-Math.abs(b-minutes))[0]:null;
  return {start:slotClock(minutes),end:slotClock(end),error,options,fit:Number.isInteger(fit)?slotClock(fit):''};
}
function previewDrop(form){
  const day=form.elements.namedItem('day')?.value??form.elements.date.value;
  const source=dropSource(form,day);
  const target=form.querySelector('.drop-summary');
  if(!source){target.textContent='这条记录已不能安排';form.querySelector('footer .solid').disabled=true;return null}
  source.minutes=Number(form.elements.minutes.value);
  const input=form.elements.time.value;
  const result=planDrop(day,source,input?hm(input):NaN);
  renderSchedulePicker(form.elements.time,target,result.options);
  const t=task(source.id);
  const part=Number.isInteger(source.minutes)&&source.minutes>0?'本次安排 '+source.minutes+' 分钟':'请填写本次时长';
  const total=t?(estimate(t)?'任务总预估 '+estimate(t)+' 分钟':'任务未估时'):
    source.ref?.startsWith('f:')&&d.live?'新跟进任务未估时':'';
  form.querySelector('.slot-total').textContent=(total?total+'，':'')+part;
  target.innerHTML=`<b>${input&&source.minutes?h(input)+' – '+h(result.end):'请选择时间'}</b>
    ${result.error?`<span class="${result.error==='时段未更改'?'':'error'}">${h(result.error)}</span>`:'<span>时段可用</span>'}
    ${result.fit?btn('fitDrop:'+result.fit,'改到 '+result.fit+' 的空档','clock','sublink',`data-fit="${result.fit}"`):''}`;
  form.querySelector('footer .solid').disabled=!!result.error;
  return result.error?null:{...result,...source,day};
}
function dropDialog(el,day,at,place=false){
  const source=dropSource(el,day);
  if(!source)return;
  const {name,existing,minutes,id}=source;
  const fromCalendar=$('panel').open&&v.active==='list:agenda';
  if(!place){
    if($('panel').open&&v.active)v.trail.push(v.active);else v.trail=[];
    v.active='drop';
  }
  const description=existing?'原时段 '+short(existing.date)+' '+existing.start+' – '+existing.end:
    source.ref?.startsWith('f:')&&!id?'新建关联跟进任务并安排时段'+(d.live?'，不加入日计划。':''):'新增一个时段';
  const field=existing?`data-desk-slot="${h(existing.id)}"`:source.ref?
    `data-desk-ref="${h(source.ref)}" data-create-slot="true"`:`data-desk-task="${h(id)}" data-create-slot="true"`;
  const initial=at==null?existing?.start||firstAvailable(day,minutes):slotClock(Math.max(0,Math.min(1440-minutes,at)));
  openPanel(existing?'调整日程':'加入日程',`<form data-form="${place?'place':'drop'}" data-id="${h(id)}" ${field} data-day="${day}" data-calendar="${fromCalendar}">
    <h3>${h(name)}</h3>
    <p>${h(description)}${id?'，保留原日计划和截止日。':''}</p>
    <p class="slot-total"></p>
    <div class="pair sp-fields"><label>安排日期<input type="date" name="${place?'date':'day'}" required value="${day}"></label>
    <label>开始时间<input type="time" name="time" required value="${initial}"></label></div>
    <label>本段时长（分钟）<input type="number" name="minutes" min="1" max="1440" required value="${minutes}"></label>
    <div class="drop-summary" role="status"></div>
    <p role="alert" class="error"></p>
    ${formEnd(existing?'保存调整':place?'确定安排':'确认安排')}</form>`,
    {focus:'input[name=time]',watch:[existing,task(id),source.item]});
  previewDrop($('panel').querySelector('form'));
}
async function confirmDrop(form){
  const result=previewDrop(form);
  if(!result)return;
  const {existing,start,end,id,day,minutes}=result;
  let taskId=id;
  let previous=null;
  if(result.ref?.startsWith('f:')&&!taskId){
    previous=rememberFeedback(result.item);
    const follow=addForBooking(d,result.name,result.item.projectId,day);
    taskId=follow.id;
    if(d.live)follow.feedbackId=result.item.id;
    Object.assign(result.item,{link:taskId,status:'跟进中'});
  }
  const ev=existing||{id:localId('sLocal'),taskId,done:false,google:false,ref:result.ref,
    title:result.name,projectId:result.item?.projectId||(result.ref?.startsWith('p:')?result.item.id:'')};
  Object.assign(ev,{start,end,date:day,minutes});
  if(!existing)d.slots.push(ev);
  const t=task(taskId);
  if(t&&!d.live)t.time=t.date===day?start:'';
  d.sync();
  if(!await saved(form))return;
  v.date=day;
  nextVisible('agenda');
  if(v.active==='fromState:'+id){
    render();openPage(v.trail.pop()||'t:'+id,false);
    if($('stateSignal'))$('stateSignal').textContent='已排期 '+short(day)+' '+start;
    $('stateTrigger')?.focus({preventScroll:true});
  }else if(form.dataset.calendar==='true'){
    render();openPage(v.trail.pop()||'list:agenda',false);
  }else{clear();render()}
  const surface=form.dataset.calendar==='true'?$('panel'):$('surface');
  const row=surface.querySelector(`[data-row="s:${ev.id}"]`);
  row?.scrollIntoView({block:'nearest'});row?.classList.add('recent');
  say((existing?'已调整到 ':'已安排在 ')+start+' – '+end);
  offerFollowupUndo(previous,taskId,true);
}
function moveRecord(el,row,after){
  if(el.dataset.deskTask)return moveTaskRow(el.dataset.deskTask,row.dataset.row.slice(2),after);
  const group=el.closest('.zone');
  const key=group.dataset.zone;
  // Moving a project under a temporary sort must not save that sort as
  // the new manual order of all the other projects.
  const order=key==='progress'?manualOrder(key,d.projects).map(p=>p.id):
    [...group.querySelectorAll('[data-desk-ref]')].map(r=>r.dataset.row.slice(2));
  const id=el.dataset.row.slice(2);
  order.splice(order.indexOf(id),1);order.splice(order.indexOf(row.dataset.row.slice(2))+Number(after),0,id);
  const previous=sectionOrders.get(key);
  if(previous)for(const prior of previous.keys())if(!order.includes(prior))order.push(prior);
  sectionOrders.set(key,new Map(order.map((key,index)=>[key,index])));
  if(key==='progress')v.projectSort='default';
  render(false);
  $('columns').querySelector(`[data-row="${el.dataset.row}"]`)?.scrollIntoView({block:'nearest'});
  say('已调整'+partNames[key]+'顺序');
}
function bindDrop(){
  const selector='[draggable=true][data-desk-task],[draggable=true][data-desk-slot],[draggable=true][data-desk-ref]';
  // Feedback can be reordered even after its follow-up stops accepting slots.
  const canDrag=el=>el?.dataset.deskRef||dropSource(el);
  let source=null,proposal=null,tip=null;
  const clearTarget=()=>{
    proposal?.row.classList.remove('hover-before','hover-after','drop-conflict');
    proposal=null;tip?.remove();tip=null;
  };
  const stop=()=>{clearTarget();source?.classList.remove('moving-row');source=null};
  function appointmentAt(area,target,y){
    const hit=target.closest('.event[data-row]');
    if(hit)return hit;
    const rows=[...area.querySelectorAll('.event[data-row]')];
    if(!area.classList.contains('agenda-scroll'))return rows.at(-1)||area;
    // Header, footer and clock gutter drops refer to a visible appointment.
    // The final DOM child may still be several hours below the viewport.
    const view=area.getBoundingClientRect();
    let last;
    for(const row of rows){
      const box=row.getBoundingClientRect();
      if(box.bottom<=view.top)continue;
      if(box.top>=view.bottom)break;
      if(y<box.bottom)return row;
      last=row;
    }
    return last||area;
  }
  function over(target,y){
    if(!source||!target)return false;
    const dest=target.closest('.todos .task-row,[data-desk-ref]');
    if(dest&&source.closest('.zone')&&source.closest('.zone')===dest.closest('.zone')&&dest!==source){
      const box=dest.getBoundingClientRect(),after=y>box.top+box.height/2;
      clearTarget();proposal={row:dest,after,reorder:true};
      dest.classList.add(after?'hover-after':'hover-before');return true;
    }
    const area=target.closest('[data-desk-agenda]')||target.closest('.zone.agenda')?.querySelector('[data-desk-agenda]');
    if(!area||area.closest('dialog')!==source.closest('dialog')){clearTarget();return false}
    const day=area.dataset.deskAgenda,data=dropSource(source,day);
    if(!data)return false;
    const row=appointmentAt(area,target,y);
    if(row===source){clearTarget();return false}
    const rect=row.getBoundingClientRect();
    const after=y>rect.top+rect.height/2;
    const anchor=row.dataset.row?slot(row.dataset.row.slice(2)):null;
    const free=anchor?'':firstAvailable(day,data.minutes,data.existing?.id);
    const at=anchor?(after?hm(anchor.end):hm(anchor.start)-data.minutes):free?hm(free):null;
    const start=at==null?null:Math.max(0,Math.min(1440-data.minutes,at));
    const info=start==null?null:planDrop(day,data,start);
    clearTarget();proposal={day,row,start};
    row.classList.add(after?'hover-after':'hover-before');
    if(info?.error)row.classList.add('drop-conflict');
    tip=document.createElement('div');tip.className='drop-preview';
    tip.textContent=info?(data.existing?'移动至 ':'新增 ')+info.start+' – '+info.end+(info.error?'　需调整':''):'松开后选择时间';
    (area.closest('dialog')||document.body).append(tip);
    const offset=tip.offsetParent?.getBoundingClientRect()||{left:0,top:0};
    tip.style.left=Math.max(4,Math.min(innerWidth-tip.offsetWidth-5,rect.right-tip.offsetWidth)-offset.left)+'px';
    tip.style.top=Math.max(4,(after?rect.bottom:rect.top)-offset.top-30)+'px';
    return true;
  }
  document.addEventListener('dragstart',e=>{
    const el=e.target.closest(selector);
    if(!canDrag(el))return;
    source=el;source.classList.add('moving-row');
    e.dataTransfer.setData('text/atlas-arrange',el.dataset.row);
    e.dataTransfer.effectAllowed='move';
  });
  document.addEventListener('dragover',e=>{
    if(over(e.target,e.clientY)){e.preventDefault();e.dataTransfer.dropEffect='move'}
  });
  function commit(){
    if(!source||!proposal){stop();return}
    const {day,start,row,after,reorder}=proposal,el=source;stop();
    if(reorder)moveRecord(el,row,after);
    else dropDialog(el,day,start);
  }
  bindPointerDrag(document,{selector,start(el){
    if(!canDrag(el))return false;
    source=el;source.classList.add('moving-row');return true;
  },over:(target,x,y)=>over(target,y),commit,finish:stop});
  document.addEventListener('drop',e=>{
    if(!over(e.target,e.clientY)){stop();return}
    e.preventDefault();commit();
  });
  document.addEventListener('dragend',stop);
  document.addEventListener('keydown',e=>{
    if(!e.altKey||e.key!=='Enter')return;
    const el=e.target.closest(selector),data=dropSource(el);
    if(!data)return;
    e.preventDefault();
    const current=el.dataset.deskSlot&&data.existing;
    dropDialog(el,current?.date||v.date,current?hm(current.start):null);
  });
}
bindDrop();
{
  let zone,near,edge;
  const reset=()=>{near?.removeAttribute('data-landing');zone=null;near=null};
  bindPointerDrag(document,{selector:'[data-transfer-zone]',
    start(el){zone=el.closest('.zone');return !!zone},
    over(target,x,y){
      near?.removeAttribute('data-landing');near=target.closest('.zone');
      if(!near||near===zone)return false;
      const r=near.getBoundingClientRect();edge=y>r.top+r.height/2;
      near.dataset.landing=edge?'after':'before';return true
    },
    commit(){
      const key=zone.dataset.zone,next=near.dataset.zone;
      const a=v.layout.left.includes(key)?v.layout.left:v.layout.right;
      const b=v.layout.left.includes(next)?v.layout.left:v.layout.right;
      const i=a.indexOf(key);
      if(a!==b&&a.filter(k=>!v.layout.hidden.includes(k)).length===1){
        a[i]=next;b[b.indexOf(next)]=key;
      }else{a.splice(i,1);b.splice(b.indexOf(next)+Number(edge),0,key)}
      reset();render();say('已调整分区位置');
    },finish:reset});
}
document.addEventListener('change',e=>{
  if(e.target.name==='task-order'){v.sort=e.target.value;render()}
});
function conflict(date,start,end,except=''){
  return busySlots(date,except).some(o=>o.start<end&&o.end>start);
}
async function submitItem(form,values){
  const {kind,id,source}=form.dataset;
  const title=values.title.trim();
  if(!title)return;
  const projectId=values.project||'';
  const date=values.date||v.date;
  const error=msg=>form.querySelector('.error').textContent=msg;
  if(kind==='s'){
    if(values.end<=values.start)return error('结束时间应晚于开始时间');
    if(conflict(date,values.start,values.end))return error('与已有日程重叠，请选择其他时段');
    const ev={id:localId('extra'),title,projectId,date,start:values.start,end:values.end,taskId:'',google:false};
    d.slots.push(ev);
    if(!await saved(form))return;
    v.date=date;showUpdate('agenda','s:'+ev.id,'已添加日程');
  }
  if(kind==='t'){
    // A live estimate or plan date does not implicitly move a booked slot.
    const linked=!d.live&&id&&d.slots.find(o=>o.taskId===id);
    if(linked){
      const end=hm(linked.start)+Number(values.minutes);
      if(end>=1440)return error('时段超出当天，请调整预估分钟');
      const time=String(Math.floor(end/60)).padStart(2,'0')+':'+String(end%60).padStart(2,'0');
      if(conflict(date,linked.start,time,linked.id))return error('关联日程与已有时段重叠，请调整日期或用时');
      linked.date=date;linked.end=time;
    }
    const t=id?task(id):d.addTask(title,projectId,date);
    if(!t)return;
    Object.assign(t,{title,projectId});
    if(!d.live||!id)t.date=date;
    else if(values.date!==form.elements.date.defaultValue){
      t.planFrom=form.elements.date.defaultValue;
      t.date=t.planDate=values.date;
    }
    if(values.minutes!==undefined){
      Object.assign(t,{due:values.due,minutes:Number(values.minutes),priority:Number(values.priority),note:values.note});
      if(d.live)t.estimate=Number(values.minutes);
    }
    const previous=rememberFeedback(feedback(source));
    if(feedback(source)){
      Object.assign(feedback(source),{link:t.id,status:'跟进中'});
      if(d.live)t.feedbackId=source;
    }
    if(d.live&&note(source))Object.assign(t,{sourceId:source,sourceKind:'notes'});
    d.sync();
    if(!id){d.tasks.unshift(...d.tasks.splice(d.tasks.indexOf(t),1))}
    if(!await saved(form))return;
    v.date=keyDate(t)||v.date;resetFilters();v.tab=t.done?'done':isPaused(t)?'other':'open';
    showUpdate('todos','t:'+t.id,id?'已更新任务':'已添加任务',!id);
    offerFollowupUndo(previous,t.id);
  }
  if(kind==='n'){
    let n=id?note(id):{id:localId('nLocal')};
    if(!n)return;
    Object.assign(n,{title,body:values.body||'',projectId,date:d.live&&id?n.date:d.today});
    if(d.live&&form.dataset.book)n.bookId=form.dataset.book;
    if(!id){
      if(d.live?.stageNewNote){
        try{n=d.live.stageNewNote(form,n)}
        catch(error){formError(form,error.message);return}
      }else d.notes.unshift(n);
    }
    if(!await saved(form,id?'':n.id))return;
    showUpdate('notes','n:'+n.id,id?'已更新笔记':'已添加笔记',!id);
  }
  if(kind==='f'){
    const f={id:localId('fLocal'),date:d.today,from:values.from||'速记',body:values.body||'',status:'待处理',title,projectId};
    d.feedback.unshift(f);
    if(!await saved(form,f.id))return;
    showUpdate('inbox','f:'+f.id,'已添加反馈',true);
  }
}
document.addEventListener('submit',async e=>{
  e.preventDefault();
  const form=e.target;
  if(form.closest('[aria-busy=true]'))return;
  if(formChanged(form))return formError(form,'这条记录在别处已更改。本次没有保存，输入已保留。请复制需要的内容，重新打开查看最新记录。');
  const values=Object.fromEntries(new FormData(form));
  if(form.id==='capture'){
    form.dataset.kind=({task:'t',note:'n',feedback:'f'})[v.type];
    submitItem(form,values);
    return;
  }
  const id=form.dataset.id;
  switch(form.dataset.form){
    case 'drop':case 'place':confirmDrop(form);break;
    case 'filter':v.filter=values.project;v.marker=values.marker;v.sort=values.sort;nextVisible('todos');clear();render();break;
    case 'layout':{
      const cfg=v.draft;
      if([cfg.left,cfg.right].some(col=>!col.some(k=>!cfg.hidden.includes(k)))){
        form.querySelector('.error').textContent='左右两栏各需保留至少一个分区。';return;
      }
      v.layout=cfg;clear();render();say('已应用布局');break;
    }
    case 'read':
      book(id).page=Number(values.page);
      if(await saved(form))showUpdate('shelf','b:'+id,'已更新至 '+values.page+' '+readingUnit(book(id)));
      break;
    case 'edit':submitItem(form,values);break;
  }
});
document.addEventListener('input',e=>{
  const el=e.target;
  const form=el.form;
  if(['drop','place'].includes(form?.dataset.form)){
    if(el.name==='time')form.dataset.choseTime='true';
    if((el.name==='day'||el.name==='date')&&!form.dataset.choseTime&&!form.dataset.deskSlot)
      form.elements.time.value=firstAvailable(el.value,Number(form.elements.minutes.value));
    previewDrop(form);
  }
  if(form?.dataset.kind==='s'){
    if(el.name==='start'||el.name==='end')form.dataset.choseTime='true';
    if(el.name==='date'&&!form.dataset.choseTime){
      const start=firstAvailable(el.value,30);
      form.elements.start.value=start;
      form.elements.end.value=start?slotClock(hm(start)+30):'';
    }
  }
  if(el.id==='term')lookupResults(el.value);
  if(el.closest('#capture')){
    const data=Object.fromEntries(new FormData($('capture')));
    v.capture=data.title;v.pid=data.project;v.type=data.type;
    if(!data.title.trim())captureOwner=null;
  }
  if(el.id==='width'){
    v.draft.ratio=Number(el.value);
    el.nextElementSibling.textContent=el.value+'%';
  }
  if(el.dataset.toggle){
    const key=el.dataset.toggle;
    v.draft.hidden=v.draft.hidden.filter(k=>k!==key);
    if(!el.checked)v.draft.hidden.push(key);
  }
});
document.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'&&!$('panel').open){e.preventDefault();openPage('search')}
});
function receiveTimer(timer){
  if(!timer||!isOpenTask(task(timer.id))){
    // A user pause is a stopped database timer, with a local resume action.
    if(focusActive()||!isOpenTask(task(focus.id)))Object.assign(focus,{id:null,since:null,ms:0});
    return;
  }
  const elapsed=Math.max(0,Date.now()-timer.startedAt);
  const ms=focus.id===timer.id?Math.max(elapsedMs(),elapsed):elapsed;
  focus.parked.delete(timer.id);
  Object.assign(focus,{id:timer.id,since:performance.now(),ms});
}
// Visibility changes cannot wait for the normal, edit-safe repaint. The
// bridge has already removed these IDs from this frame's visible model.
function feedbackHidden(ids){
  if(!ids.size)return;
  const panel=$('panel'),form=panel.querySelector('form'),preview=feedbackPreviews.get(form);
  const hidden=key=>{
    const [kind,id]=key.split(':');
    return ['f','convert','resolve'].includes(kind)&&ids.has(id);
  };
  v.trail=v.trail.filter(key=>!hidden(key));
  const affectedPreview=preview&&ids.has(preview.id);
  const affectedPanel=panel.open&&(affectedPreview||hidden(v.active));
  if(affectedPanel){
    if(affectedPreview)keepFeedbackPreview(form,preview);
    clear();
  }else if(panel.open&&v.active==='search')lookupResults($('term').value);
  else if(panel.open&&!form&&(v.active==='menu'||v.active==='list:inbox'||
      [...panel.querySelectorAll('[data-key]')].some(b=>hidden(b.dataset.key))))refreshPanel();
  if(followupUndo&&ids.has(followupUndo.id)){
    followupUndo=null;
    if($('message').querySelector('[data-key=undoFollowup]'))$('message').replaceChildren();
  }
  const affectedInline=revision?.feedbackHidden?.(ids);
  render(false);
  if((affectedPanel||affectedInline)&&!$('message').hasChildNodes())say('反馈已不再可见，已收起相关内容');
}
function receiveDesk(){
  for(const id of bin.keys())if(!task(id)?.trashedAt)bin.delete(id);
  for(const tracked of [focus.history,focus.parked]){
    for(const id of tracked.keys())if(!task(id))tracked.delete(id);
  }
  if(focus.id&&!isOpenTask(task(focus.id)))receiveTimer(null);
  if(v.filter&&!project(v.filter))v.filter='';
  if(v.pid&&!project(v.pid))v.pid='';
  if(v.detail&&!task(v.detail))v.detail='';
  render(false);
  const panel=$('panel');
  if(!panel.open||!v.active||panel.querySelector('form,input,textarea'))return;
  const [kind,id]=v.active.split(':');
  if(['t','n','p','f','b','g','l'].includes(kind)&&!lookup(kind,id))clear();
  else if(kind==='s'&&!slot(v.active.slice(2)))clear();
  else if(['t','n','p','f','b','g','l','s','list','review','library','goals','menu'].includes(kind))refreshPanel();
}
const nativeHome=d.live?.nativeEdition;
if(nativeHome)document.documentElement.classList.add('native-'+(digest?'digest':'atlas'));
const revision=nativeHome?(digest?(()=>{
// Keep the native task rows, selection, project links and drag handles.
// A callback belongs to its task, piece, feedback or standalone matter.
// Inbox decisions and review dates stay on the original feedback record.
const state={tray:'',record:'',feed:'',editing:'',mode:'note',history:'',busy:false,returnFocus:null,viewDay:'',allDates:false,
  visit:null,afterSave:null,inboxReturn:null,renaming:'',filters:new Map()};
const saved=k=>nativeHome.draft('business:'+k)||{};
const hasContent=draft=>!!(draft.text||draft.step||draft.person||draft.nextStep||draft.at&&['wait','check'].includes(draft.mode));
const draftTimes=new Map();
function draftTime(k){
  if(!draftTimes.has(k)){
    const draft=saved(k);
    draftTimes.set(k,hasContent(draft)?draft.touched||1:0);
  }
  return draftTimes.get(k);
}
function store(k,value){
  nativeHome.draft('business:'+k,value);
  if(value&&hasContent(value))draftTimes.set(k,value.touched||1);
  else draftTimes.delete(k);
}
const entryKey=(kind,id)=>kind+':'+id;
const pieceKey=(taskId,pieceId)=>entryKey('piece',encodeURIComponent(taskId)+':'+encodeURIComponent(pieceId));
const recordKey=m=>m.kind==='task'&&m.pieceId?pieceKey(m.refId,m.pieceId):entryKey(m.kind,m.kind==='matter'?m.id:m.refId);
const subject=i=>i.pieceId?i.pieceLabel+' · '+i.title:i.title;
// An open follow-up is independent of both the batch cursor and task state.
// Keep old task-level drafts at their original keys.
const selectedPieces=new Map();
const remembered=id=>'selected-piece:'+id;
function selectedItem(root){
  if(!root.parts?.length)return root;
  const id=selectedPieces.get(root.t.id)??saved(remembered(root.t.id)).pieceId;
  return root.parts.find(part=>part.pieceId===id)||root;
}
const selectItem=i=>selectedPieces.set(i.t.id,i.pieceId||'');
// The displayed work day and the wall clock may legitimately be different.
// Compute relative labels from the workspace clock, once per day.
let relativeDays=new Map();
const displayDate=day=>relativeDays.get(day)||short(day);
const dateTime=at=>at?[displayDate(at.slice(0,10)),at.slice(11,16)].filter(Boolean).join(' '):'';
const isoNow=()=>nativeHome.now().slice(0,16);
const icon=(type,size=14)=>glyph(type,size);
function action(code,label,symbol='',cls='',id='',attrs=''){
  return `<button type="button" class="dg-act ${cls}" data-dg="${code}" data-dg-ref="${h(id)}" ${attrs}>${symbol?icon(symbol):''}<span>${h(label)}</span></button>`;
}
const closeButton=(code,name)=>`<button type="button" class="dg-act dg-close" data-dg="${code}" title="${h(name)}" aria-label="${h(name)}">${icon('x',15)}</button>`;
const active=(bool)=>`aria-expanded="${bool}"`;
const stampTitle=at=>h((at||'').replace('T',' '));
function indexData(){
  const data=nativeHome.data||{},all=new Map(),byId=new Map(),links=new Map();
  const now=isoNow();
  const localDay=now.slice(0,10);
  if(relativeDays.get(localDay)!=='今天'){
    relativeDays=new Map([[shift(localDay,-1),'昨天'],[localDay,'今天'],[shift(localDay,1),'明天']]);
  }
  function add(k,title,p,t,f,m,piece=null){
    const done=t?t.done||t.state==='已取消':f?f.resolved:m.state==='done';
    const waiting=!done&&m?.state==='waiting';
    // A local call-back and the review date on a feedback record can coexist.
    const original=done?'':f?.checkOn||'';
    const check=done?'':m?.checkAt||'';
    const first=original&&(!check||original<check)?original:check;
    const item={k,title,p,t,f,m,done,waiting,check,first,original,ready:!!first&&first<=now,logs:[],...piece};
    all.set(k,item);
    if(m)byId.set(m.id,item);
    return item;
  }
  const extras=new Map((data.matters||[]).map(m=>[recordKey(m),m]));
  for(const t of liveTasks()){
    const k=entryKey('task',t.id);
    const root=add(k,t.title,t.projectId,t,null,extras.get(k));
    const batch=data.execution?.byTask?.[t.id]?.batch;
    if(!batch?.items?.length)continue;
    root.batch=nativeHome.batch(t.id);
    const labels=new Map((root.batch?.reviewIds||[]).map((id,n)=>[id,root.batch.reviewLabels?.[n]]));
    if(root.batch?.currentId)labels.set(root.batch.currentId,root.batch.currentLabel);
    if(root.batch?.nextId)labels.set(root.batch.nextId,root.batch.nextLabel);
    root.parts=batch.items.map((part,n)=>{
      const key=pieceKey(t.id,part.id);
      const label=labels.get(part.id)||String(part.label||'').trim()||'第 '+(n+1)+' '+(batch.unit||'项');
      return add(key,t.title,t.projectId,t,null,extras.get(key),{root,pieceId:part.id,pieceLabel:label});
    });
  }
  for(const f of d.feedback){
    const k=entryKey('feedback',f.id);
    add(k,f.title,f.projectId,null,f,extras.get(k));
    for(const id of new Set([...(f.taskIds||[]),f.link].filter(Boolean))){
      if(!links.has(id))links.set(id,[]);
      links.get(id).push(f);
    }
  }
  for(const m of data.matters||[]){
    if(m.kind==='matter')add(recordKey(m),m.title,m.projectId,null,null,m);
    if(m.kind!=='task'||!m.pieceId||byId.has(m.id))continue;
    // Historical entries survive replacement of a batch. Never reassign one
    // by position or title to an unrelated item bearing the same label.
    const root=all.get(taskKey(m.refId));
    if(root)add(recordKey(m),root.title,root.p,root.t,null,m,{root,pieceId:m.pieceId,pieceLabel:m.pieceLabel||'原分项',retired:true});
  }
  // Filter out references no longer visible to this workspace.
  const entries=(data.entries||[]).filter(e=>byId.has(e.matterId)).slice().reverse().sort((a,b)=>b.at.localeCompare(a.at));
  for(const e of entries)byId.get(e.matterId).logs.push(e);
  const visible=[...all.values()];
  const resume=visible.filter(i=>!i.done&&draftTime(i.k)).sort((a,b)=>draftTime(b.k)-draftTime(a.k));
  const pending=visible.filter(i=>!i.done&&(i.waiting||i.first||i.m?.nextStep))
    .sort((a,b)=>(a.first||'~').localeCompare(b.first||'~'));
  for(const i of pending)if(i.root)i.root.followed??=i;
  const loose=visible.filter(i=>!i.t&&!i.f).sort((a,b)=>Number(a.done)-Number(b.done)||(b.logs[0]?.at||'').localeCompare(a.logs[0]?.at||''));
  const today=entries.filter(e=>e.at.slice(0,10)===v.date);
  // Inbox order is independent of the task filter, like the native inbox.
  const inbox=manualOrder('inbox',feedbacks()).map(f=>all.get(feedbackKey(f.id)));
  return {all,byId,links,entries,pending,due:pending.filter(i=>i.ready),loose,today,inbox,localDay,resume};
}
const taskKey=id=>entryKey('task',id);
const feedbackKey=id=>entryKey('feedback',id);
const progressOf=i=>!i.done&&i.m?.nextStep||'';
function nearestFollow(i){
  const part=i.followed;
  if(!part)return i;
  if(!i.first&&!i.waiting&&!i.m?.nextStep)return part;
  return (part.first||'~')<(i.first||'~')?part:i;
}
function relatedText(i,data){
  if(i.done)return [];
  const f=i.t?data.links.get(i.t.id)?.find(f=>!f.resolved):null;
  const batch=i.batch;
  const recent=i.logs[0];
  const active=nearestFollow(i);
  if(active.waiting)return [active.pieceLabel,'等 '+(active.m.waitingFor||'对方')+' 回复',active.check&&dateTime(active.check)+' 再查'];
  if(active.check)return [active.pieceLabel,dateTime(active.check)+' 再查',active.m?.nextStep];
  if(active.pieceId)return [active.pieceLabel,active.m?.nextStep];
  if(batch?.review)return [batch.summary,batch.reviewLabel];
  if(batch)return [batch.summary,batch.nextLabel&&'接着办 '+batch.nextLabel];
  if(progressOf(i))return [recent&&dateTime(recent.at),i.m.nextStep];
  if(recent)return [dateTime(recent.at),recent.text||recent.action];
  if(f)return [f.from,f.title];
  if(i.t){
    const resume=nativeHome.data.execution?.byTask?.[i.t.id]?.resume;
    if(resume)return ['上次停在',resume];
    if(i.t.note&&['active','question'].includes(stateOf(i.t)[0]))return [i.t.note.slice(0,200)];
  }
  return [];
}
function trace(i,data){
  const bits=relatedText(i,data);
  const active=nearestFollow(i);
  const hasDraft=draftTime(i.k)||i.parts?.some(part=>draftTime(part.k));
  if(!bits.length&&!hasDraft)return '';
  const text=bits.filter(Boolean).join(' · ');
  return `<div class="dg-trace${active.ready?' dg-attention':''}" title="${h(text)}">
    ${hasDraft?'<b>草稿</b>':''}
    ${text?`${icon(active.waiting?'contact':active.check?'remind':'arrow',12)}<span>${h(text)}</span>`:''}</div>`;
}
const sidebarFirst=i=>!!i.original&&i.first===i.original;
function followLabel(i){
  if(sidebarFirst(i))return '侧栏复查日';
  if(i.waiting)return '等 '+(i.m.waitingFor||'对方')+' 回复';
  return i.m?.nextStep||'本次再查';
}
const followTime=i=>i.first?dateTime(i.first):i.waiting?'待回复':'接着办';
const followSubject=i=>sidebarFirst(i)&&i.f.from?i.f.from+' · '+i.title:subject(i);
function firstAction(data){
  const first=data.pending[0];
  if(!first){
    return data.inbox.length?action('open-inbox','查看未结反馈 '+data.inbox.length,'feedback','dg-inbox-link','inbox',
      active(state.tray==='inbox')+' aria-controls="dg-record-tray"'):'';
  }
  const when=followTime(first);
  const who=followLabel(first),title=followSubject(first);
  const hint=[when,who,title].filter(Boolean).join(' · ');
  return `<button type="button" class="dg-act dg-head-follow${first.ready?' dg-attention':''}" data-dg="follow"
      data-dg-ref="${h(first.k)}" title="${h(hint)}" aria-label="办理 ${h(hint)}">
    ${when?`<time>${h(when)}</time>`:''}<span>${h(who)}</span><span>${h(title)}</span>${icon('chevron',12)}</button>`;
}
function toolbar(data){
  if(!nativeHome.ready)return '';
  const due=data.due.length;
  const history=data.today.length?'经手 '+data.today.length:'经手记录';
  const count=data.loose.filter(i=>!i.done).length;
  const current=kind=>state.tray===kind;
  const tab=(k,name,symbol='',cls='')=>action('tray',name,symbol,cls,k,active(current(k)));
  return tab('journal',history,'clock')+
    (data.resume.length?tab('resume','接着办 '+data.resume.length,'pencil'):'')+
    (data.pending.length?tab('pending',due?'该跟进 '+due:'待跟进 '+data.pending.length,due?'remind':'contact',due?'dg-attention':''):'')+
    firstAction(data)+(count?tab('loose','临时 '+count):'')+
    tab('new',saved('capture').title?'续写':'记一笔','pencil','dg-primary');
}
function feedMeta(i){
  const status=i.f.status,received=i.f.date?displayDate(i.f.date)+'收到':'';
  const arranged=i.waiting||i.first||i.m?.nextStep;
  const who=arranged?followLabel(i):'定下一步',when=i.first?dateTime(i.first):'';
  const next=[who,when].filter(Boolean).join(' · ');
  return `<span>${h(i.f.from||'未填来源')}</span><span>${h(status)}</span>
    ${!arranged&&received?`<span class="dg-received">${h(received)}</span>`:''}
    <span class="dg-next-action${arranged?' dg-scheduled':''}${i.ready?' dg-attention':''}" title="${h(next)}"><b>${h(who)}</b>${when?`<time> · ${h(when)}</time>`:''}</span>`;
}
function newEntry(){
  const quick=saved('capture');
  const at=quick.at||((v.date<d.today?v.date:d.today)+'T'+isoNow().slice(11));
  const mode=quick.mode||'now';
  return `<form class="dg-quick-form" data-dg-form="capture" data-press-layer="digest:capture" autocomplete="off">
    <input class="dg-main-input" name="title" type="text" required maxlength="180" value="${h(quick.title||'')}" aria-label="临时事项" placeholder="刚交了材料，或现在要去办的事…">
    <div class="dg-choices">${[['now','现在办'],['later','稍后办'],['done','补记已办']].map(([value,label])=>`<label><input type="radio" name="mode" value="${value}"${mode===value?' checked':''}>${label}</label>`).join('')}</div>
    <label class="dg-at"${mode==='done'?'':' hidden'}>办理时间<input type="datetime-local" name="at" max="${h(isoNow())}" value="${h(at)}"${mode==='done'?' required':' disabled'}></label>
    <button class="dg-act dg-save" type="submit">记下</button>
  </form>`;
}
const groupNames=['现在该我处理','等回复','到点再查','已办理'];
const recordGroup=i=>i.done?3:i.ready?0:i.waiting?1:i.m?.nextStep&&!i.check?0:i.first?2:0;
const originOf=i=>i.t?'task':i.f?'feedback':'matter';
const originNames={task:'任务',feedback:'反馈',matter:'临时事'};
const filterFor=tray=>state.filters.get(tray)||{query:'',source:''};
const normalize=s=>s.trim().toLocaleLowerCase('zh-CN');
function trayRows(data,tab,filter){
  const base=tab==='journal'?(state.allDates?data.entries:data.today).map(event=>({item:data.byId.get(event.matterId),event})):
    (data[tab]||[]).map(item=>({item}));
  const query=normalize(filter.query);
  const rows=base.filter(({item:i,event})=>{
    if(filter.source&&filter.source!==(tab==='inbox'?i.f.status:originOf(i)))return false;
    if(!query)return true;
    const searchable=[subject(i),i.f?.from,i.m?.waitingFor,i.m?.nextStep,project(i.p)?.title,event?.text,event?.note];
    if(i.t)for(const link of data.links.get(i.t.id)||[])searchable.push(link.from);
    if(tab==='resume')searchable.push(saved(i.k).person);
    return searchable.some(value=>value&&normalize(value).includes(query));
  });
  if(tab==='pending'||tab==='loose')rows.sort((a,b)=>recordGroup(a.item)-recordGroup(b.item));
  return {rows,total:base.length};
}
function trayFilter(tab,counts){
  const {query,source}=filterFor(tab);
  const kinds=tab==='inbox'?{'':'全部状态','待处理':'待处理','跟进中':'跟进中','待验证':'待验证'}:
    tab==='loose'?null:{'':'全部来源',...originNames};
  if(!counts.total&&!query&&!source)return '';
  const picker=kinds?`<select data-dg-source aria-label="${tab==='inbox'?'反馈状态':'事项来源'}">
      ${Object.entries(kinds).map(([value,label])=>`<option value="${h(value)}"${source===value?' selected':''}>${label}</option>`).join('')}
    </select>`:'';
  return `<div class="dg-filter" role="search" aria-label="在当前清单中查找">
    <label>${icon('search',14)}<input type="search" data-dg-search aria-label="联系人、来源或事项" placeholder="联系人、来源或事项" value="${h(query)}" autocomplete="off"></label>
    ${picker}<span class="dg-count" aria-live="polite">${counts.rows.length} / ${counts.total}</span>
    ${action('reset-filter','清除','','dg-reset','',query||source?'':'hidden')}
  </div>`;
}
function updateTrayFilter(query,source){
  const tray=$('surface').querySelector('.dg-tray');
  const list=tray?.querySelector('.dg-loglist');
  if(!list||!state.tray)return;
  const next={query,source};
  state.filters.set(state.tray,next);
  const data=indexData(),counts=trayRows(data,state.tray,next);
  list.outerHTML=trayList(data,counts);
  tray.querySelector('.dg-count').textContent=counts.rows.length+' / '+counts.total;
  tray.querySelector('.dg-reset').hidden=!query&&!source;
  measureInbox();
}
function trayList(data,counts=trayRows(data,state.tray,filterFor(state.tray))){
  const {tray}=state;
  const strip=(i,at,name,hint='',summary='',eventId='')=>`<button type="button" class="dg-row-link" data-dg="inspect" data-dg-ref="${h(i.k)}"${eventId?` data-dg-event="${h(eventId)}"`:''} aria-expanded="${state.record===i.k}" title="${h([at,name,subject(i),hint].filter(Boolean).join(' · '))}">
    <time class="${i.ready&&!i.done?'dg-attention':''}">${h(at)}</time>
    <span class="dg-event-name">${h(name)}</span>
    <span class="dg-event-summary">${summary||h(subject(i))+(hint?`<small> · ${h(hint)}</small>`:'')}</span>${icon('chevron',12)}</button>`;
  let rows='';
  if(tray==='inbox'){
    rows=counts.rows.map(({item:i})=>{
      const at=i.first?dateTime(i.first)+(sidebarFirst(i)?'':' 再查'):i.f.date?displayDate(i.f.date)+'收到':'';
      const planned=i.waiting||i.first||i.m?.nextStep;
      const step=planned?followLabel(i):'定下一步';
      const summary=`<span class="dg-inbox-subject">${h(subject(i))}</span>`+
        `<small class="dg-inbox-state">${h(i.f.status)}</small>`+
        `<small class="dg-inbox-step${planned?' dg-planned':''}">${h(step)}</small>`;
      return strip(i,at,i.f.from||'未填来源',[i.f.status,step].filter(Boolean).join(' · '),summary);
    }).join('');
  }else if(tray==='journal'){
    rows=counts.rows.map(({item:i,event:e})=>strip(i,state.allDates?dateTime(e.at):e.at.slice(11,16),e.action,e.text===i.title?'':e.text,'',e.id)).join('');
  }else if(tray==='resume'){
    rows=counts.rows.map(({item:i})=>{
      const draft=saved(i.k);
      const action={reply:'收到答复',note:'记进展',wait:'等回复',check:'再查',review:'复查',advance:'办完这一步',done:'办妥'};
      return strip(i,originNames[originOf(i)],action[draft.mode]||'草稿',draft.person||draft.nextStep||draft.step||draft.text);
    }).join('');
  }else if(tray==='pending'||tray==='loose'){
    const groups=groupNames.map(()=>[]);
    for(const {item} of counts.rows)groups[recordGroup(item)].push(item);
    rows=groups.map((items,group)=>{
      if(!items.length)return '';
      const lines=items.map(i=>{
        const at=i.first?dateTime(i.first):i.logs.length?dateTime(i.logs[0].at):'—';
        const name=i.done?'已办':sidebarFirst(i)?'侧栏复查日':i.waiting?'等 '+(i.m.waitingFor||'回复'):i.check?'本次再查':i.m?.nextStep?'接着办':originNames[originOf(i)];
        return strip(i,at,name,i.m?.nextStep||i.f?.from);
      }).join('');
      return `<h3 class="dg-log-label">${groupNames[group]}<small>${items.length}</small></h3>${lines}`;
    }).join('');
  }
  const empty={journal:state.allDates?'还没有经手记录':'当天还没有经手记录',pending:'目前没有需要跟进的事情',loose:'没有单独登记的临时事',inbox:'暂无未结反馈',resume:'没有未提交的草稿',item:'该事项当前不可用'};
  const scope=tray==='inbox'?`role="group" aria-label="全部日期的未结反馈，共 ${counts.total} 条，显示 ${counts.rows.length} 条"`:'';
  return `<div class="dg-loglist" ${scope} data-dg-scroller="${h(tray+(tray==='journal'&&state.allDates?'*':''))}">${rows||`<p>${counts.total?'没有匹配的事项':empty[tray]||''}</p>`}</div>`;
}
const renameKey=i=>'rename:'+i.m.id;
function matterTitle(i){
  const heading=`<strong>${h(i.title)}</strong>`;
  if(i.t||i.f)return heading;
  const key=renameKey(i),draft=saved(key);
  if(state.renaming!==i.k)return heading+action('rename',draft.title!=null?'继续改名':'改名','pencil','',i.k);
  return `<form class="dg-rename" data-dg-form="${h(key)}" data-dg-rename="${h(i.k)}" data-original="${h(draft.original??i.title)}" data-press-layer="digest:rename:${h(i.k)}" autocomplete="off">
    <input name="title" aria-label="临时事项名称" required maxlength="180" value="${h(draft.title??i.title)}">
    <button type="submit" class="dg-act dg-save">保存名称</button>
    ${closeButton('stop-rename','暂存并收起改名')}
  </form>`;
}
function trayHTML(data){
  if(!state.tray)return '';
  const title={journal:state.allDates?'全部经手':displayDate(v.date)+'经手',inbox:'未结反馈 '+data.inbox.length,pending:'待跟进 '+data.pending.length,loose:'临时事',new:'记一笔',item:'办理详情',resume:'接着办 '+data.resume.length};
  const selected=data.all.get(state.record);
  const choices=['journal','pending','loose'];
  if(data.inbox.length||state.tray==='inbox')choices.splice(1,0,'inbox');
  if(data.resume.length||state.tray==='resume')choices.push('resume');
  const counts=!selected&&state.tray!=='new'?trayRows(data,state.tray,filterFor(state.tray)):null;
  const nav=state.tray==='new'?'<strong>记一笔</strong>':choices.map(k=>action('tray',title[k],'','',k,active(state.tray===k))).join('');
  return `<div class="dg-tray-head">${nav}
      <span class="dg-space"></span>${state.tray==='journal'&&!selected&&data.entries.length>data.today.length?action('dates',state.allDates?'只看当天':'全部日期'):''}
      ${state.tray==='inbox'&&!selected?'<small class="dg-scroll-hint" hidden>可滚动</small>':''}
      ${closeButton('hide-tray','收起办理记录')}
    </div>
    ${state.tray==='new'?newEntry():selected?
      `<div class="dg-standalone">${state.tray!=='item'?action('list-back',state.tray==='inbox'?'返回清单':'返回','left','dg-back'):''}${matterTitle(selected)}
      ${selected.t?btn('t:'+h(selected.t.id),'任务详情','peek'):selected.f?btn('f:'+h(selected.f.id),'反馈详情','feedback'):''}
      </div>${work(selected,data,true)}`:trayFilter(state.tray,counts)+trayList(data,counts)}`;
}
function history(i,full=false){
  const list=i.logs;
  const entries=full||state.history===i.k?list:list.slice(0,2);
  if(!entries.length)return '';
  return `<div class="dg-history" data-dg-scroller="${h(i.k)}">${entries.map(e=>`<div><time datetime="${h(e.at)}" title="${stampTitle(e.at)}">${h(dateTime(e.at))}</time><span><b>${h(e.action)}</b>${e.text&&e.text!==i.title?'　'+h(e.text):''}${e.note?`<small>${h(e.note)}</small>`:''}</span></div>`).join('')}
    ${!full&&list.length>2?action('history',list.length===entries.length?'收起记录':'查看全部 '+list.length+' 条','down','dg-light',i.k,active(entries.length===list.length)):''}</div>`;
}
// An edit may survive a switch to another template, tab, or day. Retain
// the original follow-up independently of the current workspace revision.
// A new progress note is append-only and never replaces an arrangement.
function followRevision(m){
  return m?JSON.stringify([m.id,m.state,m.waitingFor||'',m.checkAt||'',m.nextStep||'',m.doneAt||'']):'';
}
function currentArrangement(i){
  if(i.done)return '已办妥';
  const status=i.waiting?'等 '+(i.m.waitingFor||'对方')+' 回复':progressOf(i)||'办理中';
  return status+(i.check?' · '+dateTime(i.check)+' 再查':'');
}
function draftMode(i,draft){
  const mode=draft.mode;
  if(!['wait','check','reply','note','done','review','advance'].includes(mode))return 'note';
  if(mode==='reply'&&!i.waiting||mode==='review'&&(i.waiting||!i.check)||mode==='done'&&(i.t||i.f)||
     mode==='advance'&&(!progressOf(i)||i.waiting||i.check))return 'note';
  return mode;
}
function editor(i){
  const draft=saved(i.k),mode=state.mode;
  const waiting=mode==='wait',checking=mode==='check';
  const at=isoNow();
  const initial=i.check&&i.check>at?(i.check.includes('T')?i.check:i.check+'T09:00'):shift(at.slice(0,10),1)+'T09:00';
  const label={note:'记下进展',wait:'保存跟进',check:'安排再查',reply:'记录答复',review:'记录结果',advance:'确认已办',done:'确认办妥'}[mode];
  const placeholder={note:'这次办到了哪一步？',wait:'已经交代的内容（可选）',check:'补充说明（可选）',reply:'对方怎样答复？',review:'这次复查的结果？',advance:'这一步的结果（可选）',done:'办理结果（可选）'}[mode];
  const who=i.m?.waitingFor||(!['自己','我'].includes(i.f?.from)&&i.f?.from)||'';
  return `<form class="dg-edit" data-dg-form="${h(i.k)}" data-press-layer="digest:edit:${mode}:${h(i.k)}" data-mode="${mode}" data-dg-base="${h(draft.base??followRevision(i.m))}" autocomplete="off"${i.t?` data-dg-owner="${h(i.t.id)}" data-dg-piece="${h(i.pieceId||'')}"`:''}>
    ${waiting||checking?`<div class="dg-fields">
      ${waiting?`<label>等谁回复<input name="person" maxlength="80" required value="${h(draft.person??who)}" placeholder="填写联系人"></label>`:
      `<label>下一步<input name="step" maxlength="160" required value="${h(draft.step??progressOf(i))}" placeholder="到时要做什么"></label>`}
      <label>${i.f?'本次再查':'再查时间'}<input type="datetime-local" name="at" required value="${h(draft.at||initial)}"></label>
    </div>`:''}
    ${mode==='reply'?`<label class="dg-reply-step">下一步<input name="nextStep" maxlength="160" aria-label="收到答复后的下一步" value="${h(draft.nextStep||'')}" placeholder="接下来做什么（可选）"></label>`:''}
    <div class="dg-entry">
      <input name="text" maxlength="1000" aria-label="办理说明" value="${h(draft.text||'')}" placeholder="${placeholder}"${['note','reply','review'].includes(mode)?' required':''}>
      <button type="submit" class="dg-act dg-save">${label}</button>
      ${closeButton('cancel-editor','暂存并收起')}
    </div>
  </form>`;
}
function pieceControl(i){
  if(i.retired)return `<div class="dg-batch">原分项 · ${h(i.pieceLabel)}</div>`;
  const root=i.root||i,{parts,batch}=root;
  if(!batch||!parts?.length)return '';
  const suggested=nearestFollow(root).pieceId||batch.reviewIds?.[0]||batch.nextId||(!batch.complete&&batch.currentId);
  const next=parts.find(part=>part.pieceId===suggested);
  const quick=!i.done&&!i.pieceId&&next?action('batch','跟进 '+next.pieceLabel,'pencil','dg-piece-link',next.k,
    `title="跟进 ${h(next.pieceLabel)}"`):'';
  const option=item=>{
    const suffix=i.k===item.k?'':hasContent(saved(item.k))?' · 草稿':item.waiting?' · 等回复':item.check?' · 再查':'';
    return `<option value="${h(item.k)}"${i.k===item.k?' selected':''}>${h((item.pieceLabel||'整项任务')+suffix)}</option>`;
  };
  return `<div class="dg-batch">
    <span class="dg-batch-total">${h(batch.summary)}</span>
    <label class="dg-piece-label${i.pieceLabel?.length>8?' dg-piece-long':''}">跟进对象
      <select data-dg-scope="${h(root.t.id)}" aria-label="跟进对象" title="${h(i.pieceLabel||'整项任务')}">
        ${option(root)}${parts.map(option).join('')}
      </select>
    </label>${quick}
  </div>`;
}
const viewScope=()=>JSON.stringify([v.date,v.tab,v.sort,v.filter,v.marker,state.allDates]);
function recordOrder(data,source,filter){
  if(source==='tasks'){
    return [...$('columns').querySelectorAll('.todos .flow[data-row]')].map(row=>taskKey(row.dataset.row.slice(2)));
  }
  return [...new Set(trayRows(data,source,filter).rows.map(row=>row.item.k))];
}
function captureOrder(data,item,form){
  if(!item||!form)return null;
  const external=form.closest('.dg-tray');
  const source=state.visit?.key===item.k?state.visit.source:external&&state.tray!=='item'?state.tray:
    item.f?'inbox':item.t?'tasks':'loose';
  const filter=(state.visit?.key===item.k&&state.visit.filter)||filterFor('');
  const keys=recordOrder(data,source,filter),index=keys.indexOf(source==='tasks'&&item.root?item.root.k:item.k);
  return index<0?null:{key:item.k,source,filter,scope:viewScope(),following:keys.slice(index+1)};
}
function nextRecord(i,data){
  const plan=state.afterSave;
  if(!plan||plan.key!==i.k||plan.scope!==viewScope()||state.editing===i.k)return null;
  const current=new Set(recordOrder(data,plan.source,plan.filter));
  for(const key of plan.following){
    const entry=data.all.get(key);
    if(entry&&!entry.done&&current.has(key))return entry;
  }
  return null;
}
const nextLabel=i=>[i.f?.from||project(i.p)?.title,subject(i)].filter(Boolean).join(' · ');
function upcomingText(i){
  return [i.waiting&&i.m.waitingFor?'等 '+i.m.waitingFor+' 回复':'',progressOf(i)&&'下一步 '+progressOf(i),
    i.check?'本次再查 '+dateTime(i.check):'',i.original?'侧栏复查日 '+displayDate(i.original):''].filter(Boolean).join(' · ');
}
function work(i,data,external=false){
  i=selectedItem(i);
  const {k,t,f}=i;
  const buttons=[];
  const editing=state.editing===k;
  const option=(mode,label,symbol='')=>action('edit-'+mode,label,symbol,'',k,active(editing&&mode===state.mode));
  const draft=saved(k),hasDraft=hasContent(draft);
  if(!i.done){
    buttons.push(option(hasDraft&&!editing?'draft':'note',hasDraft&&!editing?'继续草稿':'记进展','pencil'));
    if(i.waiting)buttons.push(option('reply','收到答复'));
    else if(i.m?.checkAt)buttons.push(option('review','已复查'));
    else if(progressOf(i))buttons.push(option('advance','办完这一步'));
    buttons.push(option('wait',i.waiting?'继续等':'等回复'));
    if(!i.waiting)buttons.push(option('check','下次再查'));
    if(!t&&!f)buttons.push(option('done','办妥'));
  }else if(!t&&!f)buttons.push(action('reopen','重新办理','repeat','',k));
  if(f&&!i.done)buttons.push(btn('resolve:'+h(f.id),'核实反馈','check'));
  if(f&&!external)buttons.push(btn('f:'+h(f.id),'详情','peek','dg-details','title="查看反馈原文和办理历史"'));
  if(!external&&state.visit?.tray&&state.visit.key===k)buttons.push(action('list-back','返回清单','left','dg-back'));
  if(t&&!i.done)buttons.push(action('execute','去精排','arrow','dg-forward',k));
  const following=nextRecord(i,data);
  const last=f&&i.logs[0];
  const next=upcomingText(i);
  const sources=f?(f.taskIds?.length?f.taskIds:f.link?[f.link]:[]).filter(id=>task(id)&&!bin.has(id)):[];
  return `<div class="dg-work" data-dg-key="${h(k)}" data-press-layer="digest:work:${h(i.root?.k||k)}">
    ${external&&t?.note?`<p>${h(t.note)}</p>`:''}
    ${external&&f?`<div class="dg-origin">${h(f.from||'未填来源')}${f.date?' · <time datetime="'+h(f.date)+'">'+h(displayDate(f.date))+'</time>收到':''}</div>`:''}
    ${sources.length?`<div class="dg-related">跟进任务${sources.map(id=>btn('t:'+h(id),task(id).title,'jobs')).join('')}</div>`:''}
    ${pieceControl(i)}
    ${next&&(!f||external||i.original||i.check||progressOf(i))?`<div class="dg-upcoming${i.ready?' dg-attention':''}">${icon(i.check||i.original?'remind':'arrow',14)}<span>${h(next)}</span></div>`:''}
    ${!f?history(i):last?`<div class="dg-last"><time datetime="${h(last.at)}">${h(dateTime(last.at))}</time><span>${h(last.action)}${last.text?' · '+h(last.text):''}</span></div>`:''}
    ${buttons.length?`<div class="dg-options">${buttons.join('')}</div>`:''}
    ${editing&&!i.done?editor(i):''}
    ${following?`<div class="dg-saved-next"><span role="status">已保存</span>
      <button class="dg-next" type="button" data-press-layer="digest:next:${h(k)}" data-dg="next-item" data-dg-ref="${h(k)}" data-dg-target="${h(following.k)}" title="${h(nextLabel(following))}">
       下一件<span>${h(nextLabel(following))}</span>${icon('chevron',13)}</button></div>`:''}
  </div>`;
}
function feedbackSummary(row,i){
  const main=row.querySelector('button:nth-child(2)'),meta=main.querySelector('small');
  if(meta)meta.innerHTML=feedMeta(i);
  const opened=state.feed===i.k;
  main.dataset.dg='toggle-title';main.dataset.dgRef=i.k;
  let button=row.querySelector('.dg-feed');
  if(!button){
    row.insertAdjacentHTML('beforeend',action('toggle-feed','跟进','down','dg-feed',i.k));
    button=row.querySelector('.dg-feed');
  }
  for(const el of [main,button]){
    el.setAttribute('aria-expanded',String(opened));
    if(opened)el.dataset.pressLayer='digest:close:'+i.k;
    else delete el.dataset.pressLayer;
    if(opened)el.setAttribute('aria-controls','dg-pane-'+i.f.id);
    else el.removeAttribute('aria-controls');
  }
  button.querySelector('span').textContent=opened?'收起':'跟进';
  button.title=opened?'收起办理区':'展开办理区';
  button.setAttribute('aria-label',(opened?'收起':'跟进')+'，'+i.title);
  row.classList.toggle('dg-open',opened);
}
// Extend only this template's native feedback dialog. Its original actions,
// related tasks, close and back behavior remain owned by the shared desk.
const panel=$('panel');
new MutationObserver(()=>{
  if(!panel.open||!v.active?.startsWith('f:')||panel.querySelector('.dg-detail-history'))return;
  const i=indexData().all.get(feedbackKey(v.active.slice(2)));
  const actions=panel.querySelector('.panel-inner > .actions');
  if(!i||!actions)return;
  if(!i.done)actions.insertAdjacentHTML('afterbegin',action('resume-feedback','继续办理','pencil','dg-resume',i.k));
  actions.insertAdjacentHTML('afterend',`<section class="dg-detail-history">
    <h4>办理历史${i.logs.length?' · '+i.logs.length:''}</h4>
    ${history(i,true)||'<small>暂无办理记录</small>'}
  </section>`);
}).observe(panel,{childList:true});
function callbacks(data){
  const {pending,due}=data;
  if(!pending.length)return '';
  const name=due.length?'现在该我处理 '+due.length:'待跟进 '+pending.length;
  const visible=due.length?due:pending;
  return `<div class="dg-due${due.length?' dg-due-now':''}">
    <div class="dg-due-top">${icon('remind',14)}<strong>${name}</strong>
      ${action('tray',due.length||pending.length>2?'全部跟进 '+pending.length:'跟进清单','top','','pending',active(state.tray==='pending'))}</div>
    ${visible.slice(0,2).map(i=>{
      const who=followLabel(i);
      const when=followTime(i),label=followSubject(i);
      return `<button type="button" class="dg-due-row" data-dg="follow" data-dg-ref="${h(i.k)}" title="${h([when,who,label].join(' · '))}">
        <time class="${i.ready?'dg-attention':''}">${h(when)}</time>
        <span>${h(who)}</span><span>${h(label)}</span>${icon('chevron',12)}
      </button>`;
    }).join('')}
  </div>`;
}
function prepareInbox(area,data){
  const zone=area.querySelector('.inbox');
  if(!zone||v.folded.has('inbox'))return;
  const cap=zone.querySelector('.zone-top .caption');
  if(!cap)return;
  zone.querySelector('.dg-due')?.remove();
  const noFeedback=!!zone.querySelector('.empty');
  zone.classList.toggle('dg-no-feedback',noFeedback);
  cap.firstChild.textContent=noFeedback?(data.pending.length?'待跟进':'反馈'):'未结反馈';
  if(!noFeedback&&!cap.querySelector('.dg-scope')){
    cap.querySelector('.count')?.insertAdjacentHTML('beforebegin','<small class="dg-scope">全部日期</small>');
  }
  if(noFeedback)cap.querySelector('.count')?.replaceChildren(String(data.pending.length));
  zone.querySelector('.zone-top').insertAdjacentHTML('afterend',callbacks(data));
}
function extraTasks(area,data){
  const empty=area.querySelector('.todos .empty');
  if(!empty||v.tab!=='open'||v.filter||v.marker!=='all')return;
  const candidates=[...data.all.values()].filter(i=>i.t&&!i.pieceId&&actionable(i.t))
    .sort((a,b)=>Number(b.ready)-Number(a.ready)||(a.t.due||'~').localeCompare(b.t.due||'~')).slice(0,3);
  if(!candidates.length)return;
  empty.classList.add('dg-unplanned');
  empty.innerHTML=`<div>当天没有待办<span>其他未完成任务</span></div>${candidates.map(i=>`
    <button type="button" data-dg="outside" data-dg-ref="${h(i.k)}">${dot(i.p)}
      <span>${h(i.title)}</span><small>${i.t.due?h(displayDate(i.t.due))+' 截止':h(stateOf(i.t)[1])}</small>${icon('chevron',12)}
    </button>`).join('')}`;
}
function tune(){
  const area=$('surface'),capt=$('capture');
  if(!area||!capt)return;
  if(state.viewDay!==v.date){state.viewDay=v.date;state.allDates=false;state.afterSave=null;state.visit=null}
  // Native headings, controls and storage remain in the host form.
  capt.insertAdjacentHTML('beforeend','<div class="dg-tools"></div>');
  capt.insertAdjacentHTML('afterend','<section id="dg-record-tray" class="dg-tray" aria-label="办理记录" hidden></section>');
  for(const lane of area.querySelectorAll('.todos .lane')){
    const title=document.createElement('span');
    title.className='dg-lane-label';
    title.append(...lane.childNodes);
    lane.append(title);
  }
  const list=area.querySelector('.todos .digest-window');
  if(list){
    let cap=list.querySelector('.lane');
    if(!cap){
      cap=document.createElement('div');cap.className='lane dg-plain';
      cap.innerHTML='<span class="dg-lane-label">事项</span>';list.prepend(cap);
    }
    cap.classList.add('dg-first');
    cap.insertAdjacentHTML('beforeend','<span class="dg-p-col">项目</span><span>状态</span><span class="dg-time-col">时间</span><span class="dg-length-col">预估</span><span class="dg-end-col">截止</span>');
  }
  for(const row of area.querySelectorAll('.todos .task-row.flow')){
    const id=row.dataset.row.slice(2),t=task(id);
    if(!t)continue;
    const projectLink=row.querySelector('button.project-tag');
    if(projectLink)projectLink.setAttribute('aria-label','查看项目 '+projectLink.title);
    row.querySelector('.row-title')?.insertAdjacentHTML('beforeend',`<i class="dg-disclose">${icon('chevron',12)}</i>`);
    if(row.querySelector('.inline-detail')){
      const detail=row.querySelector('.inline-detail');
      row.querySelector('.row-title').dataset.pressLayer='digest:close:'+taskKey(id);
      if(focus.id)row.classList.add('dg-timed');
      if(!t.note)detail.querySelector('div:first-child')?.remove();
      const actions=detail.querySelector('.inline-actions');
      const involved=d.feedback.filter(f=>f.link===id||f.taskIds?.includes(id));
      for(const f of involved){
        const own=[...actions.querySelectorAll('[data-key]')].find(b=>b.dataset.key==='f:'+f.id);
        if(own){
          own.querySelector('span').textContent=f.title;
          own.title='来源反馈 · '+f.title;
        }else actions.insertAdjacentHTML('beforeend',btn('f:'+h(f.id),f.title,'feedback','','title="来源反馈"'));
      }
      detail.insertAdjacentHTML('beforeend',`<div class="dg-task-record" data-dg-item="${h(taskKey(id))}"></div>`);
    }
  }
  decorate();
}
let nextCallback='',displayedDay='';
function notices(area,data){
  displayedDay=data.localDay;
  nextCallback=data.pending.find(i=>i.first&&!i.ready)?.first||'';
  area.querySelector('.dg-tools').innerHTML=toolbar(data);
  prepareInbox(area,data);
}
// Reaching a review time can move the row to a different group. Follow the
// record, not its former row number, in both the minute tick and desk repaint.
function rememberAction(){
  const trigger=document.activeElement;
  if(!trigger?.matches('button[data-dg]'))return;
  const slot=['.dg-loglist','.dg-tools','.dg-due','.dg-tray-head'].find(s=>trigger.closest(s));
  if(!slot)return;
  const old=trigger.closest(slot),group=old.dataset.dgScroller;
  const buttons=parent=>[...parent.querySelectorAll('button[data-dg]')];
  const {dg,dgRef}=trigger.dataset,same=el=>el.dataset.dg===dg&&el.dataset.dgRef===dgRef;
  const all=buttons(old),index=all.indexOf(trigger),occurrence=all.filter(same).indexOf(trigger);
  const offset=trigger.getBoundingClientRect().top-old.getBoundingClientRect().top;
  const restore=rememberPosition(trigger);
  return ()=>{
    if(trigger.isConnected||document.activeElement!==document.body||panel.open||!document.hasFocus())return;
    const list=$('surface').querySelector(slot);
    if(!list||list.dataset.dgScroller!==group||!list.clientHeight)return;
    const rows=buttons(list),matches=rows.filter(same);
    const focus=matches[occurrence]||matches[0]||rows[Math.min(index,rows.length-1)]||
      list.closest('.dg-tray')?.querySelector('.dg-close');
    if(!focus)return;
    if(group&&list.contains(focus)){
      const at=focus.getBoundingClientRect().top-list.getBoundingClientRect().top;
      const desired=Math.max(0,Math.min(offset,list.clientHeight-focus.offsetHeight));
      list.scrollTop+=at-desired;
    }
    restore(focus,{scroll:false});
  };
}
// Use the native minute signal. Do not replace form fields, the active draft
// or the input method's composition just because a callback became due.
window.addEventListener('desk:agenda-clock',()=>{
  if(!nativeHome.ready)return;
  const now=isoNow(),rollover=displayedDay!==now.slice(0,10);
  if(!rollover&&(!nextCallback||nextCallback>now))return;
  const area=$('surface');
  if(!area?.querySelector('.dg-tools'))return;
  const data=indexData(),resume=rememberAction();
  notices(area,data);
  const list=area.querySelector('.dg-tray .dg-loglist');
  if(list&&(rollover||['pending','loose','inbox'].includes(state.tray))){
    const y=list.scrollTop;
    list.outerHTML=trayList(data);
    area.querySelector('.dg-tray .dg-loglist').scrollTop=y;
  }
  for(const el of area.querySelectorAll('.dg-upcoming')){
    const item=data.all.get(el.closest('.dg-work').dataset.dgKey);
    el.classList.toggle('dg-attention',!!item?.ready);
    if(rollover&&item)el.querySelector('span').textContent=upcomingText(item);
  }
  for(const el of area.querySelectorAll('.task-row .dg-trace')){
    const item=data.all.get(taskKey(el.closest('.task-row').dataset.row.slice(2)));
    el.classList.toggle('dg-attention',!!(item&&nearestFollow(item).ready));
    if(rollover&&item&&el.querySelector('span')){
      el.querySelector('span').textContent=el.title=relatedText(item,data).filter(Boolean).join(' · ');
    }
  }
  if(rollover){
    for(const time of document.querySelectorAll('.dg-history time,.dg-last time,.dg-origin time'))time.textContent=dateTime(time.dateTime);
    const label=area.querySelector('.dg-tray-head [data-dg-ref=journal] span');
    if(label&&!state.allDates)label.textContent=displayDate(v.date)+'经手';
  }
  for(const row of area.querySelectorAll('.inbox .feed-row')){
    const i=data.all.get(feedbackKey(row.dataset.row.slice(2))),meta=row.querySelector('button:nth-child(2) small');
    if(i&&meta)meta.innerHTML=feedMeta(i);
  }
  measureInbox();resume?.();
});
function decorate(){
  const area=$('surface');
  if(!area)return;
  const data=indexData(),tools=area.querySelector('.dg-tools'),tray=area.querySelector('.dg-tray');
  if(!tools||!tray)return;
  if(!nativeHome.ready){
    tools.innerHTML=nativeHome.error?`<span class="dg-warning" role="alert">${h(nativeHome.error)}</span>${action('retry-home','重试','repeat','dg-primary')}`:'<span role="status">正在读取办理记录</span>';
    return;
  }
  notices(area,data);
  tray.hidden=!state.tray;
  tray.innerHTML=trayHTML(data);
  for(const row of area.querySelectorAll('.todos .task-row.flow')){
    const i=data.all.get(taskKey(row.dataset.row.slice(2)));
    row.querySelector('.dg-trace')?.remove();
    if(!i)continue;
    const host=row.querySelector('.dg-task-record');
    if(host)host.innerHTML=work(i,data);
    else row.insertAdjacentHTML('beforeend',trace(i,data));
  }
  for(const row of area.querySelectorAll('.inbox .feed-row')){
    const i=data.all.get(feedbackKey(row.dataset.row.slice(2)));
    if(!i)continue;
    feedbackSummary(row,i);
    const selected=state.feed===i.k;
    const pane=row.querySelector('.dg-feed-content');
    if(!selected)pane?.remove();
    if(selected){
      const html=work(i,data);
      if(pane)pane.innerHTML=html;
      else row.insertAdjacentHTML('beforeend',`<div class="dg-feed-content" id="dg-pane-${h(i.f.id)}">${html}</div>`);
    }
  }
  extraTasks(area,data);
}

// Keep edits local to each source. Host refreshes can replace both columns
// while a status menu changes, time advances or another view saves a task.
const places=new Map();
function snapshot(form,e){
  const k=form.dataset.dgForm,src=saved(k);
  const fields=Object.fromEntries(new FormData(form));
  if(form.dataset.dgRename)fields.original=form.dataset.original;
  if(form.dataset.mode){
    fields.mode=form.dataset.mode;
    fields.base=form.dataset.dgBase;
    fields.touched=Date.now();
  }
  const target=e?.target;
  if(target?.name&&target.selectionStart!=null){
    fields.field=target.name;fields.caret=target.selectionStart;fields.end=target.selectionEnd;
  }
  store(k,{...src,...fields});
  if(form.dataset.dgOwner)store(remembered(form.dataset.dgOwner),{pieceId:form.dataset.dgPiece});
}
function before(){
  const root=$('surface');
  if(!root)return;
  state.repaintFocus=rememberAction();
  const activeEl=document.activeElement;
  if(activeEl?.matches('[data-dg-search],[data-dg-source]')){
    state.filterFocus={search:activeEl.hasAttribute('data-dg-search'),start:activeEl.selectionStart,end:activeEl.selectionEnd};
  }
  for(const el of root.querySelectorAll('[data-dg-scroller]'))if(el.clientHeight)places.set(el.dataset.dgScroller,el.scrollTop);
  if(places.size>40)places.delete(places.keys().next().value);
  if(activeEl?.form?.dataset.dgForm&&root.contains(activeEl)){
    state.returnFocus={k:activeEl.form.dataset.dgForm,field:activeEl.name,start:activeEl.selectionStart,end:activeEl.selectionEnd};
  }
}
function fieldFor(k){
  return [...$('surface').querySelectorAll('[data-dg-form]')].find(form=>form.dataset.dgForm===k);
}
let savedNotice=null;
function showSaved(text){
  say(text);
  savedNotice=$('message').firstChild;
}
function restore(k,name,scroll){
  const form=fieldFor(k);
  if(!form)return;
  // A former success can obscure the next phone editor. A newer warning
  // or an undo button has a different node and must remain untouched.
  if(savedNotice?.parentNode===$('message'))savedNotice.remove();
  savedNotice=null;
  const old=saved(k),el=form.elements.namedItem(name||old.field)||form.elements.namedItem(k==='capture'?'title':'text');
  if(!el)return;
  if(scroll)form.scrollIntoView({block:'nearest'});
  el.focus({preventScroll:true});
  if(scroll)el.scrollIntoView({block:'nearest',inline:'nearest'});
  if(el.selectionStart!=null)el.setSelectionRange(old.caret??el.value.length,old.end??el.value.length);
}
function measureInbox(){
  if(state.tray!=='inbox')return;
  const list=$('surface').querySelector('[data-dg-scroller=inbox]');
  const hint=list?.parentElement.querySelector('.dg-scroll-hint');
  if(hint)hint.hidden=list.scrollHeight<=list.clientHeight+1;
}
window.addEventListener('resize',measureInbox);
function paint(){
  const area=$('surface');
  if(!area)return;
  measureInbox();
  for(const el of area.querySelectorAll('[data-dg-scroller]'))el.scrollTop=places.get(el.dataset.dgScroller)||0;
  const old=state.returnFocus;state.returnFocus=null;
  const filter=state.filterFocus;state.filterFocus=null;
  if(filter&&!panel.open&&document.activeElement===document.body){
    const field=area.querySelector(filter.search?'[data-dg-search]':'[data-dg-source]');
    field?.focus({preventScroll:true});
    if(filter.search&&field&&filter.start!=null)field.setSelectionRange(filter.start,filter.end);
  }
  if(old){
    const el=fieldFor(old.k)?.elements.namedItem(old.field);
    if(el){
      el.focus({preventScroll:true});
      if(old.start!=null&&el.selectionStart!=null)el.setSelectionRange(old.start,old.end);
    }
  }
  const resume=state.repaintFocus;state.repaintFocus=null;
  resume?.();
}
function sync(){
  before();
  const surface=$('surface'),list=surface?.querySelector('.digest-window[tabindex]');
  if(!surface)return;
  const top=surface.scrollTop,y=list?.scrollTop;
  decorate();paint();
  // Changing the height of a row before the last visible one needn't
  // resize the last row itself; measure the native row limit once more.
  if(list?.clientHeight){
    const end=list.querySelectorAll('[data-row]')[Number(list.dataset.visibleRows)-1];
    if(end)list.style.maxHeight=Math.ceil(end.getBoundingClientRect().bottom-list.getBoundingClientRect().top+list.scrollTop)+'px';
    list.scrollTop=y;
  }
  surface.scrollTop=top;
}
function reveal(el){
  if(!el)return;
  const scroller=el.closest('.digest-window,.record-window');
  const surface=$('surface'),timer=surface.querySelector(':scope > .timebar');
  const fit=Math.min(scroller?.clientHeight||Infinity,surface.clientHeight-(timer?.offsetHeight||0)-24);
  if(el.offsetHeight>fit)el.scrollIntoView({block:'start'});
  else el.scrollIntoView({block:'nearest'});
}
function showTray(tab,k=''){
  if(state.record!==k)state.renaming='';
  state.tray=tab;state.record=k;
  sync();
  if(tab)reveal($('surface').querySelector('.dg-tray'));
}
function closeInbox(){
  const restore=state.inboxReturn;
  state.inboxReturn=null;state.visit=null;state.afterSave=null;
  showTray('');
  const trigger=$('capture').querySelector('.dg-inbox-link,.dg-head-follow')||$('capture').querySelector('[data-dg-ref="journal"]');
  if(restore)restore(trigger);
  else trigger?.focus({preventScroll:true});
}
function browseInbox(trigger){
  if(state.visit?.tray==='inbox'&&(state.record||state.feed)){leaveVisit();return}
  if(state.tray==='inbox'&&!state.record){closeInbox();return}
  // The count opens the same ordered list even when the layout hides the
  // entire feedback section. Selecting a row is a separate, explicit step.
  state.inboxReturn=rememberPosition(trigger);
  state.feed='';state.visit=null;state.afterSave=null;
  state.filters.delete('inbox');
  showTray('inbox');
  const list=$('surface').querySelector('.dg-loglist');
  const first=[...list.querySelectorAll('.dg-row-link')].find(el=>el.getBoundingClientRect().top>=list.getBoundingClientRect().top-1);
  (first||list.querySelector('button')||$('surface').querySelector('.dg-tray .dg-close'))?.focus({preventScroll:true});
}
const inboxRowFor=k=>[...$('columns').querySelectorAll('.inbox .feed-row')].find(row=>feedbackKey(row.dataset.row.slice(2))===k);
function visitFrom(trigger,source,key){
  const remember=trigger&&rememberPosition(trigger);
  const inTray=trigger?.closest('.dg-tray'),inTools=trigger?.closest('.dg-tools');
  const row=trigger?.closest('.feed-row,.task-row')?.dataset.row;
  const action=trigger?.dataset.dg,ref=trigger?.dataset.dgRef,event=trigger?.dataset.dgEvent;
  const anchor=()=>{
    const region=inTray?$('surface').querySelector('.dg-tray'):inTools?$('capture'):
      row?[...$('columns').querySelectorAll('.feed-row,.task-row')].find(el=>el.dataset.row===row):null;
    const controls=region?[...region.querySelectorAll('[data-dg]')]:[];
    return controls.find(b=>b.dataset.dg===action&&b.dataset.dgRef===ref&&b.dataset.dgEvent===event)||
      (trigger?.isConnected?trigger:null)||region?.querySelector('.dg-head-follow,.dg-inbox-link,[data-dg="toggle-title"],.row-title')||
      region?.querySelector('[data-dg-search]')||region?.querySelector('button')||
      $('capture').querySelector('input');
  };
  const tray=inTray?state.tray:'',record=inTray?state.record:'';
  return {key,source,remember,anchor,tray,record,filter:filterFor(tray),day:v.date,tab:v.tab,detail:v.detail};
}
function focusFeed(i){
  const row=inboxRowFor(i.k);
  if(!row){
    // A hidden or folded inbox stays that way. The same editor is reachable
    // in the record tray without silently changing a chosen layout.
    state.feed='';showTray(state.visit?.tray||'item',i.k);
    $('surface').querySelector('.dg-standalone button')?.focus({preventScroll:true});return;
  }
  state.record='';state.tray='';state.feed=i.k;
  sync();
  const win=row.closest('.record-window');
  if(win)sizeRecordWindow(win);
  reveal(row);
  row.querySelector('[data-dg="toggle-title"]')?.focus({preventScroll:true});
}
function visitItem(i,trigger,source,origin=null){
  state.afterSave=null;
  // A filtered queue can contain both tasks and feedback. Keep the original
  // queue, filter and scroll target when continuing to a different kind.
  state.visit=origin?{...origin,key:i.k,taskId:''}:visitFrom(trigger,source,i.k);
  if(origin?.taskId&&!i.t&&origin.day===v.date&&v.detail===origin.taskId){
    v.tab=origin.tab;v.detail=origin.detail!==origin.taskId?origin.detail:'';render(false);
  }
  if(i.f){focusFeed(i);return}
  state.feed='';
  if(i.t){state.visit.taskId=i.t.id;focusTask(i.t.id,{pieceId:i.pieceId||''});return}
  showTray(['loose','journal','resume'].includes(source)?source:'pending',i.k);
  $('surface').querySelector('.dg-standalone button')?.focus({preventScroll:true});
}
function leaveVisit(){
  const visit=state.visit;
  state.visit=null;state.afterSave=null;state.feed='';
  state.tray=visit?.tray||'';state.record=visit?.record||'';
  if(visit?.day===v.date&&visit.taskId&&v.detail===visit.taskId){
    v.tab=visit.tab;v.detail=visit.detail!==visit.taskId?visit.detail:'';render(false);
  }else sync();
  const list=$('columns').querySelector('.inbox .record-window');
  if(list)sizeRecordWindow(list);
  const target=visit?.anchor();
  if(visit?.remember)visit.remember(target,{scroll:visit.day===v.date});
  else target?.focus({preventScroll:true});
}
function cancelEditor(){
  const k=state.editing,mode=state.mode;
  state.editing='';sync();
  const container=[...$('surface').querySelectorAll('.dg-work')].find(el=>el.dataset.dgKey===k);
  const back=container?.querySelector('[data-dg="edit-'+mode+'"]')||container?.querySelector('.dg-options button');
  back?.focus({preventScroll:true});
  if(back)reveal(back);
}
function focusTask(id,options={}){
  const t=task(id);
  if(!t||bin.has(id))return;
  const root=taskKey(id);
  const fallback=state.visit?.taskId===id&&state.visit.tray||'item';
  const piece=options?.pieceId&&indexData().all.get(pieceKey(id,options.pieceId));
  if(options?.pieceId&&!piece)say('原分项已变化，已定位整项任务');
  if(piece?.retired){showTray(fallback,piece.k);return}
  if(piece)selectItem(piece);
  else if(options?.pieceId!==undefined)selectedPieces.set(id,'');
  const k=piece?.k||root;
  const canFind=tabs()[v.tab]?.[1]?.includes(t);
  const scope=Object.entries(tabs()).find(([,entry])=>entry[1].includes(t))?.[0];
  const current=$('surface').querySelector('.zone.todos');
  if(!current||!scope||v.folded.has('todos')){
    showTray(fallback,k);return;
  }
  if(!canFind)v.tab=scope;
  state.tray='';state.record='';v.detail=id;
  render(false);
  const row=$('detail-'+id)?.closest('.task-row');
  if(!row){showTray(fallback,k);return}
  reveal(row);
  (row.querySelector('.dg-options button')||row.querySelector('.inline-actions button'))?.focus({preventScroll:true});
  // Entering a different day first reconciles the task model, then the
  // row-limit observer measures the new window. Both may replace the first
  // scroll target. Use the live row after that layout has settled.
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
    const current=$('detail-'+id)?.closest('.task-row');
    if(!current||!current.offsetHeight||v.detail!==id||$('panel').open)return;
    const list=current.closest('.digest-window'),bounds=list.getBoundingClientRect(),rect=current.getBoundingClientRect();
    const top=$('surface').querySelector(':scope > .timebar')?.getBoundingClientRect().bottom||0;
    if(rect.top<Math.max(top,bounds.top)-1||rect.bottom>bounds.bottom+1)reveal(current);
    // A long journal can be taller than a phone in landscape. Keep the
    // actual focused action reachable even if only part of the row fits.
    const anchor=document.activeElement;
    if(current.contains(anchor))anchor.scrollIntoView({block:'nearest',inline:'nearest'});
  }));
}
function entryAction(i,mode,values){
  const person=values.person?.trim(),step=values.step?.trim(),at=values.at;
  const next=values.nextStep?.trim()||'';
  const text=values.text?.trim()||'';
  const now=isoNow();
  if(['note','reply','review'].includes(mode)&&!text)throw Error('请填写办理说明');
  if(mode==='wait'&&!person)throw Error('请填写等谁回复');
  if(mode==='check'&&!step)throw Error('请填写下一步');
  if((mode==='wait'||mode==='check')&&(!at||at<=now))throw Error('请选择将来的再查时间');
  const label={note:'记下进展',reply:'收到答复',wait:'等回复',check:'下次再查',review:'已复查',advance:'完成下一步',done:'办妥',reopen:'重新办理'}[mode];
  if(!label||((mode==='done'||mode==='reopen')&&(i.t||i.f)))throw Error('请重新选择事项');
  if(i.done!==(mode==='reopen')||mode==='reply'&&!i.waiting||mode==='review'&&(!i.m?.checkAt||i.waiting))throw Error('事项状态已变化，请重新选择');
  if(mode==='advance'&&(!progressOf(i)||i.check||i.waiting))throw Error('下一步已变化，请重新选择');
  return draft=>{
    let m=draft.matters.find(m=>recordKey(m)===i.k);
    if(mode!=='note'&&followRevision(m)!==followRevision(i.m))throw Error('跟进安排已更新。已保留草稿，请查看后再保存。');
    const scope=i.pieceId?{pieceId:i.pieceId,pieceLabel:i.pieceLabel}:{};
    if(!m){
      if(!i.t&&!i.f)throw Error('该事项已变化，请重新选择');
      if(i.pieceId&&!draft.execution?.byTask?.[i.t.id]?.batch?.items?.some(row=>row.id===i.pieceId))throw Error('原分项已变化，请重新选择');
      m={id:nativeHome.uid(),kind:i.t?'task':'feedback',refId:(i.t||i.f).id,title:i.title,projectId:i.p||'',
        day:v.date,state:'open',waitingFor:'',nextStep:'',checkAt:'',doneAt:'',...scope};
      // Keep the legacy unscoped record last among matters for this task.
      const parent=i.pieceId?draft.matters.findIndex(row=>recordKey(row)===i.root.k):-1;
      if(parent<0)draft.matters.push(m);
      else draft.matters.splice(parent,0,m);
    }
    let note='';
    if(mode==='wait'||mode==='check'){
      m.state=mode==='wait'?'waiting':'open';
      m.waitingFor=mode==='wait'?person:'';
      m.nextStep=mode==='check'?step:'';
      m.checkAt=at;
      note=(mode==='wait'?'等 '+person+' 回复':step)+' · '+at.replace('T',' ')+' 再查';
    }else if(mode!=='note'){
      if(mode==='reply')note=[m.waitingFor&&'来自 '+m.waitingFor,next&&'下一步 '+next].filter(Boolean).join(' · ');
      if(mode==='advance')note=m.nextStep;
      m.state=mode==='done'?'done':'open';m.waitingFor='';m.nextStep=mode==='reply'?next:'';m.checkAt='';
      m.doneAt=mode==='done'?now:'';
    }
    draft.entries.push({id:nativeHome.uid(),matterId:m.id,at:now,action:label,text,note,...scope});
  };
}
function stopRename(){
  state.renaming='';sync();
  $('surface').querySelector('.dg-standalone [data-dg=rename]')?.focus({preventScroll:true});
}
async function saveTitle(form){
  if(state.busy)return;
  const key=form.dataset.dgForm,k=form.dataset.dgRename;
  const title=form.elements.title.value.trim(),original=form.dataset.original;
  if(!title){say('请填写临时事项名称');form.elements.title.focus();return}
  const item=indexData().all.get(k);
  if(item?.m?.kind!=='matter'){say('该事项当前不可用');return}
  if(title===item.title){store(key,null);stopRename();return}
  if(original!==item.title&&!window.confirm('当前名称已改为「'+item.title+'」。仍要使用刚填写的名称吗？'))return;
  const at=isoNow(),sent=JSON.stringify(saved(key));
  state.busy=true;
  const submit=form.querySelector('[type=submit]');
  submit.disabled=true;
  try{
    const ok=await nativeHome.save(draft=>{
      const m=draft.matters.find(m=>m.kind==='matter'&&m.id===item.m.id);
      if(!m||m.title!==item.title)throw Error('名称已有更新，输入已保留。请查看后再保存。');
      draft.entries.push({id:nativeHome.uid(),matterId:m.id,at,action:'修改名称',text:title,note:'原名 '+m.title});
      m.title=title;
    });
    if(!ok)return;
    if(sent===JSON.stringify(saved(key))){
      store(key,null);
      if(state.renaming===k)state.renaming='';
    }
    sync();
    if(state.record===k&&!state.renaming)$('surface').querySelector('.dg-standalone [data-dg=rename]')?.focus({preventScroll:true});
    showSaved('已更新临时事项名称');
  }finally{state.busy=false;submit.disabled=false}
}
async function saveRecord(k,mode,values,form){
  if(state.busy){say('正在保存上一条记录');return}
  const data=indexData(),order=captureOrder(data,data.all.get(k),form);
  let edit,id='';
  if(k==='capture'){
    const title=values.title?.trim(),done=mode==='done',now=isoNow(),at=done?values.at:now;
    if(!title){say('请写下事项');return}
    if(!at||at>now){say('办理时间不能晚于现在');return}
    id=nativeHome.uid();
    const m={id,kind:'matter',refId:'',title,projectId:'',state:done?'done':'open',waitingFor:'',checkAt:'',nextStep:'',
      day:done?at.slice(0,10):v.date,doneAt:done?at:''};
    edit=draft=>{
      draft.matters.unshift(m);
      draft.entries.push({id:nativeHome.uid(),matterId:id,at,action:done?'补记已办':mode==='later'?'稍后办理':'开始办理',text:title,note:''});
    };
  }else{
    const item=data.all.get(k);
    if(!item){say('该事项已变化，请重新选择');return}
    try{edit=entryAction(item,mode,values)}catch(e){say(e.message);return}
    if(form&&mode!=='note'&&form.dataset.dgBase!==followRevision(item.m)){
      const message='这份草稿写好后，跟进安排已更新。现在是「'+currentArrangement(item)+'」。\n仍要把本次输入应用到最新安排吗？取消会保留草稿。';
      if(!window.confirm(message)){say('已保留草稿，最新安排未改动');return}
    }
  }
  state.busy=true;
  const send=form?.querySelector('[type=submit]');
  if(send)send.disabled=true;
  const old=JSON.stringify(saved(k));
  let ok;
  try{ok=await nativeHome.save(edit)}
  finally{state.busy=false;if(send)send.disabled=false}
  if(!ok)return;
  const unchanged=old===JSON.stringify(saved(k));
  if(unchanged){
    store(k,null);
    const owner=form?.dataset.dgOwner;
    if(owner&&saved(remembered(owner)).pieceId===form.dataset.dgPiece)store(remembered(owner),null);
  }
  if(k==='capture'&&state.tray==='new'){
    if(!unchanged)sync();
    else if(mode==='later')showTray('');
    else showTray('loose',entryKey('matter',id));
  }else{
    const here=unchanged&&state.editing===k&&state.mode===mode&&!!fieldFor(k);
    const focus=here&&(!document.activeElement||document.activeElement===document.body||form?.contains(document.activeElement));
    if(here){state.editing='';state.afterSave=order}
    sync();
    const target=here&&[...$('surface').querySelectorAll('.dg-work')].find(el=>el.dataset.dgKey===k);
    if(focus){
      const anchor=target?.querySelector('.dg-next')||target?.querySelector('.dg-options button');
      if(anchor){anchor.focus({preventScroll:true});reveal(anchor)}
    }
    // The saved marker shares one row with the optional next action. Avoid
    // obscuring that choice with the desk's fixed bottom notification.
    if(target&&target.querySelector('.dg-saved-next')){say('');return}
  }
  showSaved(k==='capture'?(mode==='done'?'已补记办理结果':'临时事已记下'):mode==='wait'||mode==='check'?'已记下跟进时间':'已保存办理记录');
}
function trackDraft(e){
  if(e.target.matches('[data-dg-search],[data-dg-source]')){
    if(e.isComposing||e.type!==(e.target.matches('select')?'change':'input'))return;
    const filters=e.target.closest('.dg-filter');
    updateTrayFilter(filters.querySelector('[data-dg-search]').value,filters.querySelector('[data-dg-source]')?.value||'');
    return;
  }
  const form=e.target.closest('form[data-dg-form]');
  if(!form)return;
  snapshot(form,e);
  if(form.dataset.dgForm==='capture'&&e.target.name==='mode'){
    const host=form.querySelector('.dg-at'),date=form.elements.namedItem('at');
    host.hidden=e.target.value!=='done';date.required=!host.hidden;date.disabled=host.hidden;
  }
}
document.addEventListener('input',trackDraft,true);
document.addEventListener('change',trackDraft,true);
document.addEventListener('change',e=>{
  const field=e.target.closest?.('select[data-dg-scope]');
  if(!field||!$('surface').contains(field))return;
  const next=indexData().all.get(field.value);
  if(!next?.t||next.t.id!==field.dataset.dgScope){say('分项已变化，请重新选择');sync();return}
  const host=field.closest('.dg-tray')||field.closest('.dg-task-record');
  selectItem(next);
  if(state.visit?.taskId===next.t.id)state.visit.key=next.k;
  if(host?.classList.contains('dg-tray'))state.record=next.k;
  sync();
  host?.querySelector('select[data-dg-scope]')?.focus({preventScroll:true});
},true);
document.addEventListener('focusout',e=>{
  const form=e.target.closest?.('form[data-dg-form]');
  if(!form||!e.target.name||e.target.selectionStart==null)return;
  const k=form.dataset.dgForm,draft=saved(k);
  if(Object.keys(draft).length)store(k,{...draft,field:e.target.name,caret:e.target.selectionStart,end:e.target.selectionEnd});
},true);
document.addEventListener('submit',e=>{
  const form=e.target.closest?.('form[data-dg-form]');
  if(!form)return;
  e.preventDefault();e.stopImmediatePropagation();
  if(form.dataset.dgRename){saveTitle(form);return}
  const values=Object.fromEntries(new FormData(form));
  saveRecord(form.dataset.dgForm,form.dataset.mode||values.mode,values,form);
},true);
document.addEventListener('keydown',e=>{
  if(e.isComposing||panel.open)return;
  if(e.target.matches('[data-dg-search]')){
    if(e.key==='Enter'){
      e.preventDefault();e.stopImmediatePropagation();
      $('surface').querySelector('.dg-loglist .dg-row-link')?.focus();
      return;
    }
    if(e.key==='Escape'&&e.target.value){
      e.preventDefault();e.stopImmediatePropagation();
      e.target.value='';updateTrayFilter('',filterFor(state.tray).source);return;
    }
  }
  const form=e.target.closest?.('form[data-dg-form]');
  if(!form&&e.key==='Escape'&&(e.target.closest?.('.feed-row.dg-open,.dg-tray')||
      state.visit?.taskId&&e.target.closest?.('.task-row')?.dataset.row==='t:'+state.visit.taskId)){
    e.stopImmediatePropagation();e.preventDefault();
    if(state.tray==='inbox'&&!state.record)closeInbox();
    else if(state.visit&&(!e.target.closest('.dg-tray')||state.record===state.visit.key))leaveVisit();
    else showTray('');
    return;
  }
  if(!form)return;
  if(e.key==='Enter'&&e.altKey){e.stopImmediatePropagation();e.preventDefault();return}
  if(e.key!=='Escape')return;
  e.stopImmediatePropagation();e.preventDefault();
  if(form.dataset.dgForm==='capture')showTray('');
  else if(form.dataset.dgRename)stopRename();
  else cancelEditor();
},true);
// Expanding the last visible task can scroll its title away from the pointer.
// A repeat at the same spot should still close that row. Only protect a
// stationary press after a disclosure, never a move, drag or keyboard press.
let opening=null;
const cancelPress=()=>{opening=null};
function moved(e){
  return opening&&Math.hypot(e.clientX-opening.x,e.clientY-opening.y)>opening.radius;
}
for(const name of ['pointermove','pointerdown']){
  document.addEventListener(name,e=>{if(moved(e))cancelPress()},{capture:true,passive:true});
}
for(const name of ['wheel','pointercancel','keydown','touchmove','visibilitychange']){
  document.addEventListener(name,cancelPress,{capture:true,passive:true});
}
window.addEventListener('blur',cancelPress);
document.addEventListener('click',e=>{
  const previous=opening;
  const repeat=previous&&e.detail&&!moved(e)&&performance.now()-previous.time<950;
  cancelPress();
  if(repeat){
    const title=previous.task?$('detail-'+previous.task)?.closest('.task-row')?.querySelector('.row-title'):
      $('columns')?.querySelector('.feed-row.dg-open .dg-feed');
    if(title?.getAttribute('aria-expanded')==='true'&&(previous.task||title.dataset.dgRef===previous.feed)&&!title.contains(e.target)){
      e.preventDefault();e.stopImmediatePropagation();title.click();return;
    }
  }
  const title=e.target.closest?.('.digest-window .row-title[data-key^="step:"],.inbox .dg-feed,.inbox [data-dg="toggle-title"]');
  if(title?.dataset.key?.startsWith('step:')){
    const id=title.dataset.key.slice(5);
    if(state.visit?.taskId===id&&title.getAttribute('aria-expanded')==='true'){
      e.preventDefault();e.stopImmediatePropagation();leaveVisit();return;
    }
    if(state.visit?.taskId)state.visit=null;
    state.afterSave=null;
  }
  if(e.detail&&title?.getAttribute('aria-expanded')==='false'){
    opening={x:e.clientX,y:e.clientY,radius:e.pointerType==='touch'?8:4,time:performance.now(),
      task:title.dataset.key?.startsWith('step:')?title.dataset.key.slice(5):'',feed:title.dataset.dgRef};
  }
  const b=e.target.closest?.('[data-dg]');
  if(b?.dataset.dg==='resume-feedback'&&panel.contains(b)){
    e.stopImmediatePropagation();e.preventDefault();
    const item=indexData().all.get(b.dataset.dgRef);
    if(!item?.f||item.done){say('反馈已变化，请重新查看');return}
    clear();
    if(state.feed===item.k||state.record===item.k)focusFeed(item);
    else visitItem(item,document.activeElement,'inbox');
    if(fieldFor(item.k))restore(item.k,'',true);
    return;
  }
  if(!b||!$('surface').contains(b))return;
  e.preventDefault();e.stopImmediatePropagation();
  const code=b.dataset.dg,k=b.dataset.dgRef;
  if(code==='retry-home'){
    b.disabled=true;
    nativeHome.retry().finally(()=>{if(b.isConnected)b.disabled=false});
    return;
  }
  if(code==='reset-filter'){
    const fields=b.closest('.dg-filter');
    const query=fields.querySelector('[data-dg-search]'),picker=fields.querySelector('[data-dg-source]');
    query.value='';if(picker)picker.value='';
    updateTrayFilter('','');query.focus({preventScroll:true});return;
  }
  const data=indexData(),i=data.all.get(k);
  if(code==='open-inbox'||code==='tray'&&k==='inbox'){browseInbox(b);return}
  if(code==='tray'){
    const same=state.tray===k&&!state.record;
    showTray(same?'':k);
    if(!same&&k==='new')restore('capture','title',true);
    return;
  }
  if(code==='hide-tray'){
    if(state.tray==='inbox'&&!state.record)closeInbox();
    else if(state.visit&&state.record===state.visit.key)leaveVisit();
    else showTray('');
    return;
  }
  if(code==='dates'){state.allDates=!state.allDates;sync();return}
  if(code==='list-back'){
    if(state.visit?.tray)leaveVisit();
    else showTray(state.tray);
    return;
  }
  if(code==='cancel-editor'){cancelEditor();return}
  if(code==='stop-rename'){stopRename();return}
  if(!i)return;
  if(code==='rename'&&i.m?.kind==='matter'){
    state.renaming=k;state.editing='';state.afterSave=null;sync();
    restore(renameKey(i),'title',true);return;
  }
  if(code==='outside'){showTray(state.record===k?'':'item',state.record===k?'':k);return}
  if(code==='next-item'){
    const next=nextRecord(i,data);
    if(!next||next.k!==b.dataset.dgTarget){state.afterSave=null;sync();say('清单已更新，请重新选择');return}
    const source=state.afterSave.source;
    const origin=state.visit?.tray&&state.visit.key===k&&state.visit.source===source?state.visit:null;
    const anchor=b.closest('.feed-row')?.querySelector('[data-dg="toggle-title"]')||
      b.closest('.task-row')?.querySelector('.row-title')||b;
    if(source==='resume'){state.editing=next.k;state.mode=draftMode(next,saved(next.k))}
    visitItem(next,anchor,source,origin);
    if(source==='resume')restore(next.k,null,true);
    return;
  }
  if(code==='inspect'){
    const resume=state.tray==='resume'&&hasContent(saved(k));
    if(resume){state.editing=k;state.mode=draftMode(i,saved(k))}
    visitItem(i,b,state.tray);
    if(resume)restore(k,null,true);
    return;
  }
  if(code==='follow'){visitItem(i,b,'pending');return}
  if(code==='toggle-feed'||code==='toggle-title'){
    if(state.feed===k)leaveVisit();
    else visitItem(i,b,'inbox');
    return;
  }
  if(code==='reopen'){saveRecord(k,'reopen',{});return}
  if(code==='history'){state.history=state.history===k?'':k;sync();return}
  if(code==='execute'){nativeHome.jump('daily',i.t.id,v.date,i.pieceId?{pieceId:i.pieceId}:{});return}
  if(code==='batch'||code.startsWith('edit-')){
    const draft=saved(k);
    let mode=code==='batch'?(hasContent(draft)?'draft':'note'):code.slice(5);
    if(mode==='draft')mode=draftMode(i,draft);
    if(state.editing===k&&state.mode===mode&&code!=='batch'){cancelEditor();return}
    if(code==='batch'){
      if(!i.pieceId||!i.t)return;
      selectItem(i);
      if(state.visit?.taskId===i.t.id)state.visit.key=i.k;
      if(b.closest('.dg-tray'))state.record=i.k;
      if(!hasContent(draft)){
        const text='跟进'+i.pieceLabel+'，';
        store(k,{text,field:'text',caret:text.length,end:text.length,mode:'note'});
        store(remembered(i.t.id),{pieceId:i.pieceId});
      }
    }
    state.editing=k;state.renaming='';state.mode=mode;state.afterSave=null;sync();
    restore(k,code==='edit-draft'?draft.field:mode==='wait'?'person':mode==='check'?'step':'text',true);
  }
},true);
function hideFeedback(ids){
  // Drafts already live under the source ID. Remove access to the editor,
  // without changing the draft or any other open matter.
  const hidden=k=>k?.startsWith('feedback:')&&ids.has(k.slice(9));
  const affected=hidden(state.feed)||hidden(state.record);
  if(hidden(state.feed))state.feed='';
  if(hidden(state.record)){
    state.record='';
    if(state.tray==='item')state.tray='';
  }
  if(hidden(state.visit?.key)){
    if(!state.tray&&state.visit.tray)state.tray=state.visit.tray;
    state.visit=null;
  }
  if(hidden(state.editing))state.editing='';
  if(hidden(state.history))state.history='';
  if(hidden(state.afterSave?.key))state.afterSave=null;
  return affected;
}
return {before,tune,paint,sync,focus:focusTask,feedbackHidden:hideFeedback};


})():(()=>{
// The native screen owns all records and actions. This layer has only
// transient selection and derives its summaries from the same desk model.
const surface=$('surface');
let selected='',expanded=false,shownDay='',showingTab='';
const detailOffsets=new Map();
const narrowDay=window.matchMedia('(max-width:719px)');
let dayReturn=null,dayPick=null;
let partsFor='',partOffset=0,addingFor='';
let inlineSide='',inlinePosition=null,summaryInvoker=null;
let projectQuery='',projectCaret=null,projectPosition=null;
const savingParts=new Set();
const namesKey=id=>'names:'+id;
const naButton=(key,id,body,help,cls='',piece='')=>
  `<button type="button" class="${cls}" data-na-action="${key}" data-na-id="${h(id)}"${piece?' data-na-piece="'+h(piece)+'"':''} aria-label="${h(help)}" title="${h(help)}">${body}</button>`;
const naClose=(key,label)=>naButton(key,'',glyph('x',15),label,'na-close');
const timeText=entry=>entry.start+'–'+entry.end;
const present=id=>id&&!bin.has(id)&&task(id);
const taskNodes=()=>[...surface.querySelectorAll('.todos .task-row[data-row]')];
const inPlan=t=>d.live?t.dayPlans?.includes(v.date):t.date===v.date;
// A deadline or a booked interval can put a task on this date without
// adding it to the plan. Only a confirmed baseline can establish a change.
function planSource(t,slots){
  const original=d.live.originalDayIds?.(v.date);
  const wasPlanned=Array.isArray(original)?original.includes(t.id):null;
  if(inPlan(t))return wasPlanned===false?'追加到日计划':'已选入日计划';
  if(wasPlanned)return '已移出日计划';
  if(slots.length)return '有时段，未选入日计划';
  if(!t.done&&t.due===v.date)return '仅到期，未选入日计划';
  return '未选入日计划';
}
const slotName=s=>task(s.taskId)?.title||s.title||'日程';
const inProgress=t=>!t.done&&isOpenTask(t)&&!isPaused(t);
const jumpButtons=t=>['daily','digest'].map((mode,i)=>{
  const name=i?'事务':'精排';
  return naButton(mode,t.id,glyph(i?'feedback':'checklist',14)+'去'+name,'在'+name+'中查看「'+t.title+'」','na-handoff');
}).join('');

// Intersections are measured on the original time scale, including meetings
// that don't belong to a task. Count three simultaneous rows only once.
function analyze(time=clockAt()){
  const list=events(),day=v.date,today=day===d.today,passed=day<d.today;
  const intervals=[],clashes=new Set(),byTask=new Map();
  let previous=null;
  for(const event of list){
    if(event.taskId){
      if(!byTask.has(event.taskId))byTask.set(event.taskId,[]);
      byTask.get(event.taskId).push(event);
    }
    if(event.busy===false||event.done||passed||today&&event.end<=time||
      event.taskId&&!isOpenTask(present(event.taskId)))continue;
    if(previous&&previous.end>event.start){
      const start=hm(event.start),end=Math.min(hm(event.end),hm(previous.end));
      if(end>start){
        const tail=intervals.at(-1);
        if(tail&&tail.end>=start)tail.end=Math.max(tail.end,end);
        else intervals.push({start,end});
        clashes.add(previous.id);clashes.add(event.id);
      }
    }
    if(!previous||previous.end<event.end)previous=event;
  }
  // The selected date, not the current table filter, determines scope. A
  // deadline or a slot by itself never makes the task a day commitment.
  const dated=openTasks().filter(isOpenTask),decisions=[],projects=new Set();
  const scheduled=list.filter(s=>!s.done&&(!s.taskId||isOpenTask(present(s.taskId))));
  for(const s of scheduled)if(s.projectId)projects.add(s.projectId);
  if(!passed)for(const t of dated){
    if(t.projectId)projects.add(t.projectId);
    const slots=byTask.get(t.id)||[],conflict=slots.filter(s=>clashes.has(s.id));
    const due=t.due===day,blocking=nativeHome.blockerCount(t.id);
    const estimateMinutes=estimate(t);
    const reserved=inPlan(t)?timeLanes(slots).busy:0;
    const need=inPlan(t)?Math.max(0,estimateMinutes-reserved):0;
    const unknown=inPlan(t)&&!estimateMinutes;
    if(conflict.length||due||blocking||need||unknown)
      decisions.push({t,conflict,due,blocking,need,unknown,reserved});
  }
  decisions.sort((a,b)=>Number(!!b.conflict.length)-Number(!!a.conflict.length)||
    Number(b.due)-Number(a.due)||Number(!!b.blocking)-Number(!!a.blocking));
  const evidence=passed?[]:d.projects.filter(p=>p.sourceChanged&&
    (p.due===day||projects.has(p.id))&&!['已完成','已取消'].includes(p.state));
  const next=passed?null:scheduled.find(s=>!today||s.end>time);
  return {list,intervals,clashes,byTask,decisions,evidence,next,dated,time,today,passed};
}
function guidance(model){
  const {intervals,next,decisions,evidence,time,today,passed}=model;
  if(intervals.length){
    const mins=intervals.reduce((sum,g)=>sum+g.end-g.start,0);
    const first=intervals[0];
    if(intervals.length>1)return {kind:'alert',text:intervals.length+' 处重叠',detail:'共 '+duration(mins)};
    return {kind:'alert',text:'重叠 '+duration(mins),detail:slotClock(first.start)+'–'+slotClock(first.end)};
  }
  if(passed){
    const count=rowsForDate().length;
    return {kind:'past',text:count?'完成 '+finished().length+' / '+count+' 项':model.list.length+' 个时段'};
  }
  if(next&&today&&next.start<=time)return {kind:'live',text:'至 '+next.end,detail:slotName(next)};
  if(next)return {kind:'next',text:'下一项 '+next.start,detail:slotName(next)};
  if(decisions.length)return {kind:'plan',text:decisions.length+' 项待处理'};
  if(evidence.length)return {kind:'plan',text:evidence.length+' 项依据提醒'};
  return {kind:'empty',text:model.list.length?'没有后续日程':'没有时段'};
}
function signalMarkup({kind,text}){
  return `<span class="na-kind na-${kind}">${h(text)}</span>
    <span class="na-subject">· 当天摘要</span>${glyph(expanded?'up':'down',14)}`;
}
function taskDecision({t,conflict,due,blocking,need,unknown,reserved},today){
  const reasons=[
    conflict.length&&'时段重叠',
    due&&(today?'今天到期':'当天到期'),
    blocking&&blocking+' 项前置未完成',
    unknown?'未估时':need&&(reserved?'还需安排 ':'待排 ')+duration(need)
  ].filter(Boolean).join(' · ');
  return `<div class="na-task-line na-decision" data-na-decision="${h(t.id)}" data-na-item="t:${h(t.id)}">
    <div class="na-reasons">
      ${naButton('inspect',t.id,'<span>'+h(t.title)+'</span>',t.title,'na-subject-link')}
      <small>${h(reasons)}</small>
    </div>
    ${naButton('peek',t.id,'摘要'+glyph('chevron',12),'查看「'+t.title+'」摘要','na-inline')}
  </div>`;
}
function renderEvidence(model){
  const {list,clashes,decisions,evidence,passed,today,time,intervals}=model;
  const lined=(label,items,cap=5,showCount=true,detail='')=>items.length?`<section class="na-fact">
    <div class="na-fact-title">
      <h3>${h(label)}${showCount?' <small>共 '+items.length+' 项</small>':''}</h3>
      ${detail?'<span class="na-breakdown">'+h(detail)+'</span>':''}
      <button type="button" class="na-inline" data-na-action="more" hidden></button>
    </div>
    <div class="na-fact-list" aria-label="${h(label)}" role="group" data-na-limit="${cap}">
      <div class="na-fact-body">${items.join('')}</div>
    </div>
  </section>`:'';
  const eventLine=s=>btn('s:'+s.id,slotName(s),'','na-subject-link',`title="${h(slotName(s)+' · '+timeText(s))}"`);
  // Linked tasks already carry their collision and matching slots. Only
  // non-task events get their own conflict row.
  const rows=list.filter(s=>clashes.size?!s.taskId&&clashes.has(s.id):
    passed||(!decisions.length&&!evidence.length&&!s.done&&(!today||s.end>time)&&
      (!s.taskId||isOpenTask(present(s.taskId)))));
  const agenda=rows.map(s=>`<div class="na-task-line" data-na-item="s:${h(s.id)}">
    <time>${h(timeText(s))}</time>${eventLine(s)}
    ${present(s.taskId)?naButton('peek',s.taskId,'摘要'+glyph('chevron',12),'查看关联任务摘要','na-inline'):
      `<small>${s.google?'只读':'日程'}</small>`}
    </div>`);
  const projectRows=evidence.map(p=>`<div class="na-task-line na-project-fact" data-na-project="${h(p.id)}">
    ${btn('p:'+p.id,p.title,'','na-subject-link',`title="${h(p.title)}"`)}
    <small>${p.sourceId?'依据已变化，待复查':'依据不可用'}</small>
  </div>`);
  // Each task has one decision row, even when both conditions apply. The
  // extra count covers only issues outside that union, e.g. a prerequisite.
  const gaps=decisions.filter(row=>row.need),unknown=decisions.filter(row=>row.unknown).length;
  const due=decisions.filter(row=>row.due).length,both=gaps.filter(row=>row.due).length;
  const other=decisions.length-(due+gaps.length-both);
  const breakdown=[due&&due+' 项到期',gaps.length&&gaps.length+' 项待排',
    both&&'其中 '+both+' 项重合',other&&(due||gaps.length)&&'另 '+other+' 项'].filter(Boolean).join(' · ');
  const primary=decisions.length?lined('待处理任务',decisions.map(row=>taskDecision(row,today)),5,true,breakdown):
    lined(clashes.size?'重叠的日程':passed?'当天日程':'接下来的日程',agenda);
  const summaryLine=(label,value)=>`<div class="na-task-line na-time-fact"><span>${h(label)}</span><small>${h(value)}</small></div>`;
  const stats=intervals.map(range=>summaryLine('重叠 '+duration(range.end-range.start),
    slotClock(range.start)+'–'+slotClock(range.end)));
  if(decisions.length)stats.push(...agenda);
  if(gaps.length)stats.push(summaryLine('待排时长',duration(gaps.reduce((sum,row)=>sum+row.need,0))));
  if(unknown)stats.push(summaryLine('未估时',unknown+' 项'));
  const info=lined('时段与估时',stats,3,false)+lined('项目进展',projectRows,3);
  const side=info||primary?`<div class="na-context">${info}</div>`:'';
  const cutoff=dateLabel(v.date);
  return `<div class="na-evidence-head">
    <strong>${h(cutoff===short(v.date)?cutoff:cutoff+' · '+short(v.date))}</strong>
    ${btn('list:agenda','全部日程','calendar','na-inline')}${btn('list:todos','全部任务','jobs','na-inline')}
    ${naClose('signal','收起当天摘要')}</div>
    ${primary||side?`<div class="na-evidence-grid">${primary}${side}</div>`:''}`;
}
function updateBand(model){
  const band=surface.querySelector('.na-clockline');
  if(!band)return;
  const trigger=band.querySelector('.na-signal');
  const plain=!model.list.length&&!model.decisions.length&&!model.evidence.length;
  band.classList.toggle('na-unbooked',!model.list.length);
  band.classList.toggle('na-plain',plain);
  trigger.hidden=plain;
  if(plain){expanded=false;dayReturn=null;clearDayPick()}
  if(!model.list.length){
    const label=band.querySelector('.ruler .label');
    const replacement=glyph('calendar',15)+(plain?'当天没有安排时段':'')+'<span class="na-show-agenda">查看日程</span>'+glyph('top',13);
    if(label.innerHTML!==replacement)label.innerHTML=replacement;
    surface.querySelector('.zone.agenda')?.classList.add('na-empty-schedule');
  }
  const signal=guidance(model),markup=signalMarkup(signal);
  if(trigger.innerHTML!==markup)trigger.innerHTML=markup;
  trigger.setAttribute('aria-expanded',String(expanded));
  // Calendar consent can change while a focused draft defers the repaint.
  // Mark only the hint that actually contains a provider's event title.
  if(model.next?.google&&['live','next'].includes(signal.kind))trigger.dataset.naSlot=model.next.id;
  else delete trigger.dataset.naSlot;
  trigger.title=[signal.text,signal.detail].filter(Boolean).join(' · ')+'，'+(expanded?'收起':'展开')+'当天摘要';
  trigger.setAttribute('aria-label',trigger.title);
  const bySlot=new Map(model.list.map(item=>[item.id,item]));
  const currentTasks=new Set(),affected=new Set();
  for(const item of model.list){
    if(now(item,model.time))currentTasks.add(item.taskId);
    if(model.clashes.has(item.id))affected.add(item.taskId);
  }
  for(const [index,slice] of [...band.querySelectorAll('.slice')].entries()){
    const item=model.list[index];if(!item)continue;
    slice.dataset.naSlot=item.id;
    slice.dataset.naRef=item.taskId||item.target||item.id;
    slice.classList.toggle('na-live-slot',now(item,model.time));
    slice.classList.toggle('na-conflict',model.clashes.has(item.id));
    slice.classList.toggle('na-elapsed',item.done||model.passed||model.today&&item.end<=model.time);
    if(!slice.hasAttribute('data-ruler-slot'))slice.title=slotName(item)+'　'+timeText(item);
  }
  for(const row of surface.querySelectorAll('.agenda .event[data-row]:not(.focus-entry)')){
    const item=bySlot.get(row.dataset.row.slice(2));if(!item)continue;
    row.dataset.naRef=item.taskId||item.target||item.id;
    row.classList.toggle('na-conflict',model.clashes.has(item.id));
    row.classList.toggle('na-elapsed',model.passed||model.today&&item.end<=model.time);
    row.querySelector('time')?.setAttribute('data-na-end',item.end);
  }
  for(const row of taskNodes()){
    const id=row.dataset.row.slice(2);
    row.classList.toggle('na-current-task',currentTasks.has(id));
    row.classList.toggle('na-conflict',affected.has(id));
  }
}
function rememberFacts(){
  for(const list of surface.querySelectorAll('.na-fact-list'))detailOffsets.set(list.ariaLabel,list.scrollTop);
}
function factButton(list){
  const button=list.previousElementSibling.querySelector('[data-na-action=more]');
  button.hidden=list.scrollHeight<=list.clientHeight+1;
  if(button.hidden)return;
  const bottom=list.scrollTop+list.clientHeight>=list.scrollHeight-1;
  const word=bottom?'回到开头':'查看更多';
  if(button.textContent!==word)button.innerHTML=word+glyph(bottom?'up':'down',13);
}
function fitFacts(list){
  if(!list.isConnected||!list.clientWidth)return;
  const limit=Math.min(Number(list.dataset.naLimit),narrowDay.matches?3:5);
  const rows=list.querySelectorAll('.na-fact-body > .na-task-line');
  const detail=list.querySelector('.na-task-summary');
  // Grid tracks share the height of the longest reason, including on
  // phones. Both ends of the list therefore show complete rows.
  const height=rows.length>limit?Math.ceil(rows[0].getBoundingClientRect().height*limit+(detail?.offsetHeight||0))+'px':'';
  if(list.style.maxHeight!==height)list.style.maxHeight=height;
  factButton(list);
}
const factsWidth=new ResizeObserver(entries=>{
  for(const entry of entries){
    const list=entry.target.closest('.na-fact-list');
    if(list)fitFacts(list);
  }
});
function daySource(){
  if(!dayPick)return null;
  const row=[...surface.querySelectorAll('.na-evidence [data-na-item]')].find(el=>el.dataset.naItem===dayPick.item);
  return row?.querySelector('[data-na-action="'+dayPick.action+'"]');
}
function clearDayPick(){
  if(!dayPick)return;
  dayPick=null;selected='';summaryInvoker=null;
}
function closeDayItem(model){
  const {restore}=dayPick,source=daySource();
  clearDayPick();
  updateTask(model);
  restore(source||surface.querySelector('.na-signal'));
}
function highlightDayRow(row,on){
  row.classList.toggle('na-picked',on);
  for(const button of row.querySelectorAll('[data-na-action]')){
    button.setAttribute('aria-expanded',String(on));
    button.setAttribute('aria-controls','naTaskSummary');
    if(button.dataset.naAction!=='peek')continue;
    button.innerHTML=(on?'收起':'摘要')+glyph(on?'up':'chevron',12);
    const label=(on?'收起':'查看')+'「'+task(button.dataset.naId)?.title+'」摘要';
    button.title=label;button.setAttribute('aria-label',label);
  }
}
// The detail pane is shared by the task table and day overview. Move it
// out before replacing the overview, keeping the editor and its draft.
function detachDayPane(){
  const box=surface.querySelector('.na-evidence');
  const pane=box?.querySelector('.na-task-summary');
  if(!pane)return;
  const list=pane.closest('.na-fact-list');
  factsWidth.unobserve(pane);
  box.after(pane);
  const row=box.querySelector('.na-picked');
  if(row)highlightDayRow(row,false);
  if(list){list.firstElementChild.style.gridTemplateRows='';fitFacts(list)}
}
function placeDayPane(pane,trigger){
  const row=trigger.closest('[data-na-item]');
  highlightDayRow(row,true);
  if(narrowDay.matches){
    // Keep all reminder rows equally tall. Only the inserted detail gets
    // an auto-sized track, so the original three rows remain accessible.
    const body=row.parentElement,list=body.parentElement;
    const count=[...body.children].indexOf(row)+1;
    body.style.gridTemplateRows='repeat('+count+', 1fr) auto';
    row.after(pane);fitFacts(list);factsWidth.observe(pane);
  }else{
    const side=surface.querySelector('.na-evidence .na-context');
    side.append(pane);
  }
}
function revealDayStart(toggle){
  const first=surface.querySelector('.na-evidence .na-task-line');
  if(!first)return;
  const viewport=surface.getBoundingClientRect();
  if(first.getBoundingClientRect().bottom<=viewport.bottom)return;
  // A keyboard opening may reveal the first row below the fold. A pointer
  // opening must leave the toggle at the same physical position.
  surface.scrollTop+=Math.max(0,toggle.getBoundingClientRect().top-viewport.top-4);
}
narrowDay.addEventListener('change',()=>{
  const trigger=daySource(),pane=surface.querySelector('.na-evidence .na-task-summary');
  if(!trigger||!pane)return;
  const active=pane.contains(document.activeElement)?document.activeElement:null;
  detachDayPane();placeDayPane(pane,trigger);
  active?.focus({preventScroll:true});
});
function updateEvidence(model){
  const box=surface.querySelector('.na-evidence');
  if(!box)return;
  detachDayPane();
  factsWidth.disconnect();
  box.hidden=!expanded;
  if(!expanded){box.replaceChildren();return}
  box.innerHTML=renderEvidence(model);
  for(const row of box.querySelectorAll('[data-na-item]'))highlightDayRow(row,false);
  for(const list of box.querySelectorAll('.na-fact-list')){
    fitFacts(list);
    list.scrollTop=detailOffsets.get(list.ariaLabel)||0;
    list.addEventListener('scroll',()=>factButton(list),{passive:true});
    factsWidth.observe(list);
  }
  const pane=surface.querySelector('.na-task-summary');
  const trigger=daySource();
  if(dayPick&&!trigger){clearDayPick();updateTask(model)}
  if(trigger&&pane&&!pane.hidden)placeDayPane(pane,trigger);
}

const workLog=id=>nativeHome.data?.execution?.byTask?.[id];
const piecesOf=id=>workLog(id)?.batch?.items||[];
function pieceList(t,info){
  return `<div class="na-pieces" role="group" aria-label="分项名称与状态">
    ${piecesOf(t.id).map((piece,i)=>{
      const current=piece.id===info.currentId;
      const name=String(current?info.currentLabel:piece.label||'').trim()||
        (info.named?'未命名分项':'第 '+(i+1)+' '+info.unit);
      const status=piece.state==='done'?(info.named?'已完成':'已处理'):piece.state==='review'?'待复核':
        piece.id===info.nextId?'接着做':'未处理';
      return `<div class="na-piece"${current?' aria-current="true"':''}>
        ${naButton('daily',t.id,'<span>'+h(name)+'</span>', '在精排查看「'+name+'」','na-piece-title',piece.id)}
        <small class="${piece.state==='review'?'na-review':''}">${status}</small>
        ${naButton('digest',t.id,'去事务'+glyph('chevron',12),'在事务跟进「'+name+'」','na-inline',piece.id)}
      </div>`;
    }).join('')}
  </div>`;
}
// Named items can be added without opening a second editor. Numbered runs
// keep the original unit and numbering controls in the execution view.
function addPartsMarkup(t,info){
  if(!nativeHome.ready||!isOpenTask(t))return '';
  const count=naButton('count-parts',t.id,info?'追加编号':'按数量生成',
    info?'在精排追加编号分项':'在精排按数量生成分项','na-inline');
  if(info&&!info.named)return count;
  const text=nativeHome.draft(namesKey(t.id))||'';
  const editing=addingFor===t.id;
  const label=editing?'收起输入':text?'继续添加':'添加分项';
  const toggle=`<button type="button" class="na-inline" data-na-action="add-parts" data-na-id="${h(t.id)}"
    aria-expanded="${editing}">${glyph(editing?'up':'plus',14)}${label}</button>`;
  return toggle+(info?'':count);
}
function namesMarkup(t,info){
  if(addingFor!==t.id||!isOpenTask(t)||info&&!info.named)return '';
  const text=nativeHome.draft(namesKey(t.id))||'',saving=savingParts.has(t.id);
  return `<div class="na-add-names" aria-busy="${saving}">
    <textarea class="na-names" data-na-id="${h(t.id)}" rows="3" placeholder="分项名称，一行一项"
      aria-label="分项名称，一行一项"${saving?' readonly':''}>\n${h(text)}</textarea>
    <button type="button" data-na-action="save-parts" data-na-id="${h(t.id)}"
      ${saving||!text.trim()?'disabled':''}>${saving?'添加中':'添加'}</button>
  </div>`;
}
function batchMarkup(t){
  if(!nativeHome.ready||nativeHome.error){
    return `<div class="na-parts-unavailable" role="status">
      分项暂时无法读取。${nativeHome.draft(namesKey(t.id))?'输入已保留。':''}${naButton('retry-parts',t.id,'重试','重新读取分项','na-inline')}
    </div>`;
  }
  const info=nativeHome.batch(t.id);
  if(!info){
    const resume=workLog(t.id)?.resume;
    return (resume?'<span class="na-resume">'+h(resume)+'</span>':'')+addPartsMarkup(t,info)+namesMarkup(t,info);
  }
  const open=partsFor===t.id;
  const forward=(id,label,kind)=>naButton('daily',t.id,'<span>'+h(label)+'</span>',
    '在精排'+kind+'「'+label+'」','na-part-shortcut',id);
  const next=isOpenTask(t)&&!info.complete&&info.nextId&&info.nextLabel?
    '<span class="na-part-group">继续 '+forward(info.nextId,info.nextLabel,'继续')+'</span>':'';
  const review=info.reviewIds.slice(0,2).map((id,i)=>forward(id,info.reviewLabels[i],'复核')).join('');
  const total=info.complete?'分项已全部处理 · '+info.total+' '+info.unit:info.summary;
  return `<div class="na-batch-title">
    <span>${h(total)}</span>
    <button type="button" class="na-inline" data-na-action="parts" data-na-id="${h(t.id)}"
      aria-expanded="${open}">${open?'收起分项':'查看分项'}${glyph(open?'up':'down',13)}</button>
    ${addPartsMarkup(t,info)}
  </div>
  ${next}${review?`<span class="na-part-group na-review" title="${h(info.reviewLabel)}">待复核 ${review}${info.review>2?' 等 '+info.review+' '+h(info.unit):''}</span>`:''}
  ${namesMarkup(t,info)}${open?pieceList(t,info):''}`;
}
async function addNames(id){
  const t=present(id),field=surface.querySelector('.na-names');
  if(!t||!isOpenTask(t)||selected!==id||field?.dataset.naId!==id||savingParts.has(id))return;
  const text=field.value;
  if(!text.trim())return;
  savingParts.add(id);
  const save=field.parentElement.querySelector('button');
  field.readOnly=true;save.disabled=true;save.textContent='添加中';
  field.parentElement.setAttribute('aria-busy','true');
  let saved=false;
  try{
    saved=await nativeHome.addNames(id,text);
    if(saved){
      if(nativeHome.draft(namesKey(id))===text){
        nativeHome.draft(namesKey(id),null);
        if(addingFor===id)addingFor='';
      }
      showBatchCounts();
    }
  }finally{
    savingParts.delete(id);
    if(selected===id&&present(id)){
      const retain=field.isConnected&&(document.activeElement===document.body||field.parentElement.contains(document.activeElement));
      refreshParts(present(id));
      if(retain)surface.querySelector(saved?'[data-na-action=add-parts]':'.na-names')?.focus({preventScroll:true});
    }
  }
}
function restoreParts(){
  const list=surface.querySelector('.na-pieces');
  if(list)list.scrollTop=partOffset;
}
function refreshParts(t){
  const holder=surface.querySelector('.na-batch');
  if(!holder)return;
  const active=holder.contains(document.activeElement)?document.activeElement.dataset:null;
  partOffset=holder.querySelector('.na-pieces')?.scrollTop||0;
  const body=batchMarkup(t);
  holder.innerHTML=body;holder.hidden=!body;
  restoreParts();
  if(active){
    const target=[...holder.querySelectorAll('[data-na-action]')].find(b=>
      b.dataset.naAction===active.naAction&&b.dataset.naPiece===active.naPiece);
    (target||holder.querySelector('[data-na-action=parts]'))?.focus({preventScroll:true});
  }
}
function showBatchCounts(){
  for(const row of taskNodes()){
    const title=row.querySelector('.row-title');
    if(!title)continue;
    const batch=nativeHome.ready&&!nativeHome.error&&nativeHome.batch(row.dataset.row.slice(2));
    if(batch)title.dataset.naBatch=batch.done+'/'+batch.total+' '+batch.unit;
    else delete title.dataset.naBatch;
  }
}
function taskSummary(t,model){
  const slots=model.byTask.get(t.id)||[];
  const reserved=timeLanes(slots).busy,expected=estimate(t);
  const parts=[titleOf(t.projectId,'独立任务'),stateOf(t)[1],expected?'预估 '+duration(expected):'未估时'];
  if(slots.length)parts.push('已排 '+duration(reserved));
  if(expected&&inProgress(t)&&inPlan(t)&&!model.passed)parts.push(expected>reserved?'待排 '+duration(expected-reserved):'已排足');
  if(t.due)parts.push(dateLabel(t.due)+'截止');
  if(inProgress(t)){
    const blocked=nativeHome.blockerCount(t.id);
    if(blocked)parts.push(blocked+' 项前置未完成');
  }
  const feedback=d.feedback.filter(f=>!f.resolved&&linkedFeedback(f,t.id));
  const records=d.notes.filter(n=>n.taskId===t.id||n.taskIds?.includes(t.id));
  const extra=batchMarkup(t);
  return `<div class="na-summary-title">
    ${btn('t:'+t.id,t.title,'','na-subject-link',`title="${h(t.title)}"`)}
    ${jumpButtons(t)}${naClose('close-task','收起任务摘要')}
    </div>
    <p class="na-summary-meta"><span class="na-plan-source">${h(planSource(t,slots))}</span> · ${parts.map(s=>'<span>'+h(s)+'</span>').join(' · ')}</p>
    <div class="na-batch"${extra?'':' hidden'}>${extra}</div>
    ${slots.length||feedback.length||records.length?`<div class="na-summary-links">
      ${slots.map(s=>btn('s:'+s.id,timeText(s),'clock','na-inline')).join('')}
      ${feedback.map(f=>btn('f:'+f.id,f.title,'feedback','na-inline',`title="${h(f.title)}"`)).join('')}
      ${records.map(n=>btn('n:'+n.id,n.title,'note','na-inline',`title="${h(n.title)}"`)).join('')}
     </div>`:''}`;
}
function updateTask(model,reveal=false,trigger=null){
  detachDayPane();
  const t=present(selected),summary=surface.querySelector('.na-task-summary');
  if(!summary)return;
  const rows=taskNodes(),visible=rows.find(row=>row.dataset.row==='t:'+selected);
  const list=surface.querySelector('.todos .todo-scroll');
  const direct=visible&&trigger?.matches('.na-time-peek,.na-summary-toggle,.task-more');
  const anchor=direct?visible:!t&&inlineSide?rows.find(r=>r.classList.contains('na-selected-task')):null;
  const origin=anchor?.getBoundingClientRect();
  if(reveal||!visible)inlineSide='';
  if(!t){selected='';clearDayPick()}
  if(!t||partsFor!==t.id){partsFor='';partOffset=0}
  if(!t||addingFor!==t.id)addingFor='';
  summary.hidden=!t;
  if(t){
    summary.innerHTML=taskSummary(t,model);
    const fromDay=daySource();
    if(fromDay){
      placeDayPane(summary,fromDay);
    }else if(visible){
      list.after(summary);
      // Keep a repeated tap on the same control. If the ordinary position
      // below the table would scroll the screen, open inside the existing
      // task window instead. At the bottom use the space above the row.
      if(direct){
        const pane=surface.getBoundingClientRect(),area=list.getBoundingClientRect();
        const box=summary.getBoundingClientRect();
        if(innerWidth<=540||box.bottom>pane.bottom-8){
          const above=origin.top-Math.max(pane.top,area.top);
          const below=Math.min(pane.bottom,area.bottom)-origin.bottom;
          inlineSide=below<box.height+12&&above>below?'before':'after';
        }
      }
      if(inlineSide){
        visible[inlineSide](summary);
        if(!reveal&&inlinePosition?.view===list.dataset.view)list.scrollTop=inlinePosition.top;
      }
      if(reveal&&!direct)visible.scrollIntoView({block:'nearest'});
    }else surface.querySelector('.na-clockline').after(summary);
    restoreParts();
  }else{
    summary.replaceChildren();
    if(list?.contains(summary))list.after(summary);
  }
  if(anchor)list.scrollTop+=anchor.getBoundingClientRect().top-origin.top;
  for(const row of rows){
    row.classList.toggle('na-selected-task',!!t&&row===visible);
    row.querySelector('.na-time-peek')?.setAttribute('aria-expanded',String(!!t&&!dayPick&&row===visible));
  }
  const toggle=surface.querySelector('.na-summary-toggle');
  if(toggle)toggle.setAttribute('aria-expanded',String(!!t&&!dayPick));
  if(reveal&&t){
    summaryInvoker=trigger;
    if(!direct&&!dayPick)summary.scrollIntoView({block:'nearest'});
    const keepTrigger=dayPick||direct&&!trigger.matches('.task-more');
    const focus=keepTrigger?trigger:summary.querySelector('.na-subject-link');
    focus?.focus({preventScroll:true});
  }
}
function focusTask(id,options={}){
  if(!present(id))return;
  clearDayPick();dayReturn=null;
  const linked=options?.pieceId&&piecesOf(id).some(p=>p.id===options.pieceId);
  if(linked){partsFor=id;partOffset=0}
  selected=id;expanded=false;
  const model=analyze();
  updateBand(model);updateEvidence(model);updateTask(model,true);
  if(linked){
    const row=[...surface.querySelectorAll('.na-piece-title')].find(b=>b.dataset.naPiece===options.pieceId);
    row?.scrollIntoView({block:'nearest'});row?.focus({preventScroll:true});
  }
}
function partsFromRow(id){
  const t=present(id),info=nativeHome.batch(id);
  if(!t||!info&&!isOpenTask(t))return;
  clearDayPick();
  selected=id;partsFor=info?id:'';addingFor=info?'':id;partOffset=0;
  const row=taskNodes().find(node=>node.dataset.row==='t:'+id);
  updateTask(analyze(),true,row?.querySelector('.task-more'));
  const target=surface.querySelector(info?'.na-pieces .na-piece-title':'.na-names');
  if(target){
    (info?target.closest('.na-pieces'):target.parentElement).scrollIntoView({block:'nearest'});
    target.focus({preventScroll:true});
    if(!info)target.setSelectionRange(target.value.length,target.value.length);
  }
}
// The same task zone can move to the right column or become a single
// column on a phone. Choose its compact layout from the actual space.
function arrangeTable(zone){
  if(!zone?.clientWidth)return;
  const list=zone.querySelector('.todo-scroll');
  const narrow=(zone.clientWidth<406||innerWidth<=540)&&!!list?.querySelector('.task-row.grid');
  zone.classList.toggle('na-stack',narrow);
  for(const button of zone.querySelectorAll('.column-names button.sort-column')){
    const word=button.firstChild,base=button.dataset.key==='sort:project'?'项目':'状态';
    const title=(narrow?'按':'')+base;
    if(word?.nodeType===Node.TEXT_NODE&&word.nodeValue!==title)word.nodeValue=title;
  }
  for(const deadline of zone.querySelectorAll('[data-na-due]')){
    const label=narrow&&zone.clientWidth>275?deadline.dataset.naDue:deadline.dataset.naDate;
    if(deadline.textContent!==label)deadline.textContent=label;
  }
  // A two-line title can add height. Keep exactly the configured number
  // of complete rows in view, including after a column moves or resizes.
  if(!list)return;
  const rows=list.querySelectorAll('.task-row'),limit=v.layout.rows.todos;
  let maxHeight='';
  if(narrow&&rows.length){
    const height=Array.from(rows).slice(0,limit).reduce((px,row)=>px+row.getBoundingClientRect().height,0);
    maxHeight=Math.ceil(height)+'px';
  }
  if(list.style.maxHeight!==maxHeight)list.style.maxHeight=maxHeight;
}
const tableWidth=new ResizeObserver(entries=>{
  for(const entry of entries)if(entry.target.isConnected)arrangeTable(entry.target);
});
window.matchMedia('(max-width:540px)').addEventListener('change',()=>arrangeTable(surface.querySelector('.todos')));
// Filtering keeps the original, already sorted row nodes and their drag
// handles. It never edits d.projects or redraws a task someone is writing.
function bindProjectSearch(){
  const zone=surface.querySelector('.zone.progress');
  const header=zone?.querySelector('.zone-top');
  if(!header||v.folded.has('progress')||!d.projects.length)return;
  const list=zone.querySelector('.record-window'),host=list||zone;
  const normalize=text=>text.normalize('NFKC').trim().toLocaleLowerCase();
  const rows=[...zone.querySelectorAll('.project-row')].map(el=>({
    el,title:normalize(el.querySelector('.project-name span').textContent)
  }));
  const count=header.querySelector('.caption .count'),hint=header.querySelector('.scroll-hint');
  count.setAttribute('aria-live','polite');
  header.querySelector('.tools').insertAdjacentHTML('afterbegin',`<label class="na-project-search">
    ${glyph('search',13)}<input type="search" id="naProjectSearch" aria-label="搜索项目" placeholder="搜索项目" autocomplete="off">
  </label>`);
  const input=header.querySelector('input');
  input.value=projectQuery;
  const empty=document.createElement('div');
  empty.className='empty na-no-projects';
  empty.textContent='没有匹配的项目';
  function filter(changed){
    const query=normalize(input.value),offset=list?.scrollTop||0;
    if(query&&!projectPosition)projectPosition={sort:v.projectSort,offset};
    projectQuery=input.value;
    const fragment=document.createDocumentFragment();
    for(const {el,title} of rows){
      if(title.includes(query))fragment.append(el);
      else el.remove();
    }
    const result=fragment.childElementCount;
    empty.remove();
    host.append(result?fragment:empty);
    count.textContent=query?result+' / '+rows.length:String(rows.length);
    const scrollable=result>v.layout.rows.progress;
    if(hint)hint.hidden=!scrollable;
    if(list){
      list.setAttribute('aria-label','项目进展，共 '+result+' 项'+(scrollable?'，可上下滚动':''));
      for(const row of [...list.querySelectorAll('.project-row')].slice(0,v.layout.rows.progress))sectionObserver.observe(row);
      sizeRecordWindow(list);
      list.scrollTop=!changed?offset:!query&&projectPosition?.sort===v.projectSort?projectPosition.offset:0;
    }
    if(!query)projectPosition=null;
  }
  input.addEventListener('input',()=>filter(true));
  input.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||e.isComposing||!input.value)return;
    e.preventDefault();input.value='';filter(true);
  });
  if(projectQuery)filter(false);
  if(projectCaret){
    input.focus({preventScroll:true});input.setSelectionRange(...projectCaret);
  }
}
function tune(){
  const ruler=surface.querySelector('.ruler');
  if(!ruler)return;
  const wrap=document.createElement('div');
  wrap.className='na-clockline';
  ruler.before(wrap);
  wrap.append(ruler);
  wrap.insertAdjacentHTML('beforeend',naButton('signal','','','查看当天摘要','na-signal'));
  wrap.insertAdjacentHTML('afterend','<div class="na-evidence" hidden></div><div id="naTaskSummary" class="na-task-summary" aria-label="任务摘要" hidden></div>');
  for(const day of surface.querySelectorAll('.week [data-key^="day:"]')){
    const date=day.dataset.key.slice(4);
    const pending=liveTasks().filter(t=>onDay(t,date)&&inProgress(t)).length;
    const marks=day.querySelector('.marks');
    if(!marks)continue;
    marks.innerHTML=pending?`<span class="na-daily-count">${pending}项<span>待办</span></span>`:'<span class="na-daily-none">—</span>';
    marks.setAttribute('aria-hidden','true');
  }
  const appointments=surface.querySelector('.zone.agenda .placement-area');
  if(appointments?.querySelector('.event')){
    appointments.insertAdjacentHTML('beforebegin',`<div class="na-agenda-head" aria-hidden="true">
      <span class="na-window">时段</span><span class="na-from">开始</span>
      <span>事项</span><span class="na-window">时长</span><span class="na-from">结束</span></div>`);
  }
  const tasks=surface.querySelector('.todos');
  for(const record of surface.querySelectorAll('.project-row,.feed-row,.note-row,.book-row')){
    record.dataset.naRef=record.dataset.row.slice(2);
  }
  if(!tasks)return;
  if(!rowsForDate().length)tasks.classList.add('na-empty-tasks');
  const first=tasks.querySelector('.task-row');
  if(first)tasks.querySelector('.zone-top .tools')?.insertAdjacentHTML('afterbegin',
    naButton('toolbar','',glyph('peek',15)+'<span>任务摘要</span>','查看任务摘要','na-summary-toggle'));
  for(const row of taskNodes()){
    const t=task(row.dataset.row.slice(2)),time=row.querySelector('small.when');
    if(!time||!t||!row.classList.contains('grid'))continue;
    row.dataset.naRef=t.id;
    const b=document.createElement('button');
    b.type='button';b.className='na-time-peek';
    b.dataset.naAction='peek';b.dataset.naId=t.id;
    const compact=document.createElement('span');
    compact.className='na-compact-time';
    const deadline=row.querySelector('small.wide-data + small.wide-data');
    if(deadline){
      deadline.dataset.naDate=deadline.textContent;
      deadline.dataset.naDue=t.due?dateLabel(t.due)+'截止':'未设截止';
    }
    time.before(b);b.append(time,compact);
    summaryTime(b,t,taskTime(t),time.title);
  }
  arrangeTable(tasks);tableWidth.observe(tasks);
}
function before(){
  tableWidth.disconnect();
  factsWidth.disconnect();rememberFacts();
  const active=document.activeElement;
  projectCaret=active?.id==='naProjectSearch'?[active.selectionStart,active.selectionEnd]:null;
  const list=inlineSide&&surface.querySelector('.todos .todo-scroll');
  inlinePosition=list?{view:list.dataset.view,top:list.scrollTop}:null;
  partOffset=surface.querySelector('.na-pieces')?.scrollTop||0;
  if(shownDay!==v.date){selected='';expanded=false;dayReturn=null;clearDayPick();detailOffsets.clear()}
  if(showingTab!==v.tab&&!dayPick)selected='';
  shownDay=v.date;showingTab=v.tab;
}
function paint(){
  const model=analyze();
  bindProjectSearch();
  updateBand(model);updateEvidence(model);updateTask(model);showBatchCounts();
}
function sync(){
  showBatchCounts();
  const t=present(selected);
  if(t)refreshParts(t);
}
// Hover or focus a row, its time block, or its counterpart in the other
// column. Matching native IDs keep repeated titles and time slots distinct.
function traceRecord(e){
  if(e.pointerType==='touch')return;
  const host=e.target.closest('[data-na-ref]');
  if(!host||!surface.contains(host))return;
  const leaving=e.type==='pointerout'||e.type==='focusout';
  if(leaving&&host.contains(e.relatedTarget))return;
  const ref=host.dataset.naRef;
  for(const node of surface.querySelectorAll('[data-na-ref]')){
    node.classList.toggle('na-peer',!leaving&&node!==host&&node.dataset.naRef===ref);
  }
}
for(const type of ['pointerover','pointerout','focusin','focusout'])surface.addEventListener(type,traceRecord);
surface.addEventListener('input',e=>{
  const field=e.target.closest('.na-names');
  if(!field)return;
  const id=field.dataset.naId;
  nativeHome.draft(namesKey(id),field.value||null);
  field.parentElement.querySelector('button').disabled=savingParts.has(id)||!field.value.trim();
});
surface.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||event.defaultPrevented||event.isComposing||$('panel').open)return;
  const toggle=event.target.closest(':is(.na-time-peek,.na-summary-toggle)[aria-expanded=true]');
  if(toggle){event.preventDefault();toggle.click();return}
  const host=event.target.closest('.na-task-summary,.na-evidence,.na-signal');
  if(!host)return;
  const pane=dayPick?surface.querySelector('.na-task-summary'):host.closest('.na-task-summary');
  const dismiss=pane?pane.querySelector('[data-na-action=add-parts][aria-expanded=true]')||
    pane.querySelector('[data-na-action=parts][aria-expanded=true]')||pane.querySelector('.na-close'):
    expanded?surface.querySelector('.na-signal'):null;
  if(dismiss){event.preventDefault();dismiss.click()}
});
document.addEventListener('click',e=>{
  const source=e.target.closest('[data-na-action]');
  if(!source||!surface.contains(source))return;
  e.preventDefault();e.stopPropagation();
  const {naAction:key,naId:id,naPiece:pieceId}=source.dataset;
  if(key==='retry-parts'){
    const hadFocus=document.activeElement===source;
    source.disabled=true;
    nativeHome.retry().then(ok=>{
      if(!ok)say('暂时无法读取分项，请稍后重试。');
    }).catch(()=>say('暂时无法读取分项，请稍后重试。')).finally(()=>{
      if(source.isConnected)source.disabled=false;
      if(hadFocus&&selected===id&&document.hasFocus()&&document.activeElement===document.body){
        const control=surface.querySelector('.na-batch button:enabled')||surface.querySelector('.na-task-summary .na-close');
        control?.focus({preventScroll:true});
      }
    });
    return;
  }
  if(key==='more'){
    const list=source.closest('.na-fact').querySelector('.na-fact-list');
    const bounds=list.getBoundingClientRect();
    const next=[...list.querySelectorAll('.na-fact-body > .na-task-line')].find(row=>row.getBoundingClientRect().bottom>bounds.bottom+1);
    list.scrollTop=next?list.scrollTop+next.getBoundingClientRect().top-bounds.top:0;
    return;
  }
  if(key==='parts'){
    const t=present(id);if(!t)return;
    partsFor=partsFor===id?'':id;
    refreshParts(t);
    const list=surface.querySelector('.na-pieces');
    if(list)list.scrollIntoView({block:'nearest'});
    return;
  }
  if(key==='add-parts'){
    const t=present(id);if(!t||!isOpenTask(t))return;
    addingFor=addingFor===id?'':id;
    refreshParts(t);
    const field=surface.querySelector('.na-names');
    if(field){
      field.parentElement.scrollIntoView({block:'nearest'});
      field.focus({preventScroll:true});
      field.setSelectionRange(field.value.length,field.value.length);
    }else surface.querySelector('[data-na-action=add-parts]')?.focus({preventScroll:true});
    return;
  }
  if(key==='save-parts'){addNames(id);return}
  if(key==='count-parts'){
    if(present(id))nativeHome.jump('daily',id,v.date,{openParts:true,format:'numbered'});
    return;
  }
  if(key==='daily'||key==='digest'){
    if(present(id))nativeHome.jump(key,id,v.date,pieceId?{pieceId}:{});
    return;
  }
  const model=analyze();
  if(key==='signal'){
    if(dayPick)return closeDayItem(model);
    const toggle=surface.querySelector('.na-signal');
    if(!expanded)dayReturn=rememberPosition(toggle);
    expanded=!expanded;detailOffsets.clear();
    updateBand(model);updateEvidence(model);
    if(expanded){if(!e.detail)revealDayStart(toggle)}
    else{dayReturn?.(toggle);dayReturn=null}
    return;
  }
  const reminder=source.closest('.na-evidence [data-na-item]');
  if(reminder&&(key==='peek'||key==='inspect')){
    const item=reminder.dataset.naItem;
    if(dayPick?.item===item)return closeDayItem(model);
    if(!present(id))return;
    dayPick={item,action:key,restore:rememberPosition(source)};
    selected=id;updateTask(model,true,source);
    return;
  }
  if(dayPick&&key==='close-task')return closeDayItem(model);
  if(dayPick)clearDayPick();
  const list=surface.querySelector('.todos .todo-scroll');
  const lead=list&&taskNodes().find(row=>row.getBoundingClientRect().bottom>list.getBoundingClientRect().top+3);
  const head=lead&&task(lead.dataset.row.slice(2));
  const target=key==='toolbar'?head?.id:id;
  if(key==='close-task'||target===selected||key==='toolbar'&&selected){
    const row=taskNodes().find(el=>el.dataset.row==='t:'+selected);
    const returnTo=summaryInvoker?.isConnected?summaryInvoker:row?.querySelector('.na-time-peek');
    summaryInvoker=null;
    selected='';updateTask(model,false,source);
    if(!source.isConnected){
      const control=returnTo||surface.querySelector('.na-summary-toggle')||surface.querySelector('.na-signal');
      control?.focus({preventScroll:true});control?.scrollIntoView({block:'nearest'});
    }
  }else if(present(target)){
    selected=target;updateTask(model,true,source);
  }
},true);
window.addEventListener('desk:agenda-clock',e=>{
  if(e.detail?.day!==v.date||v.date!==d.today||!surface.querySelector('.na-clockline'))return;
  const minutes=e.detail.minutes;
  if(!Number.isInteger(minutes)||minutes<0||minutes>=1440)return;
  const model=analyze(slotClock(minutes));updateBand(model);
  if(expanded&&!surface.querySelector('.na-evidence')?.contains(document.activeElement)){
    rememberFacts();
    updateEvidence(model);
  }
});
return {before,tune,paint,sync,focus:focusTask,partsFromRow};

})()):null;
render(false);
d.live?.attach({
  render:receiveDesk,feedbackHidden,day:()=>v.date,setDay:next=>{v.date=next||d.today},
  focus:receiveTimer,notify:deskNotice,onWriteFailure:identifyFeedbackFailure,closeProject:clear
});

import {bindNoteHints} from './remarks.js';
bindNoteHints(el=>{
  if(nativeHome&&el.closest('.dg-work,.dg-tray,.dg-act,.inline-detail,.na-evidence,.na-task-summary,[data-na-action]'))return;
  if(el.closest('input,textarea,select,[role=menu],[data-key^="check:"],[data-key^="timer:"]'))return;
  const progress=d.live&&el.closest('.project-name,.fraction,.ratio');
  if(progress){
    const row=progress.closest('.project-row[data-row]');
    const p=row&&project(row.dataset.row.slice(2));
    if(p?.autoProgress)return {anchor:progress,title:p.title,note:activityHeading(p)+'\n'+p.autoProgress};
  }
  const bar=el.closest('[data-ruler-slot]');
  if(bar){
    const id=bar.dataset.rulerSlot,event=slot(id),hint=previewRemark(d,{slotId:id});
    if(hint)return {anchor:bar,title:event.start+' – '+event.end+'　'+hint.title,note:hint.note};
    return;
  }
  const anchor=el.closest('[data-row^="t:"],[data-row^="s:"],[data-focus-id]');
  if(!anchor)return;
  const key=anchor.dataset.row||'',id=key.slice(2),slotId=key.startsWith('s:')?id:'';
  const taskId=anchor.dataset.focusId||(slotId?slot(slotId)?.taskId:id);
  if(bin.has(taskId))return;
  const hint=previewRemark(d,{taskId,slotId});
  if(hint)return {anchor,...hint};
});

nativeHome?.attach(revision);
