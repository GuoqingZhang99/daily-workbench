import {isOpenTask,countsForProgress} from './dense.js';
import {renderSchedulePicker,scheduleRange,scheduleWindow,suggestStart} from './schedule-picker.js';
import {rememberDraft,guardFormExit,draftVersions,saveDraft} from './dialog-draft.js';

// Tree, ledger and week use the same booking rules. Building a preview
// holds references only and never edits the workspace.
export const h=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const minute=time=>time?Number(time.slice(0,2))*60+Number(time.slice(3)):0;
export const clock=n=>[Math.floor(n/60),n%60].map(v=>String(v).padStart(2,'0')).join(':');
export const canWork=isOpenTask;
// Project.done is a count of completed tasks, not a completion flag.
export function canBook(kind,item){
  if(kind==='task')return canWork(item);
  return ['project','note','book','feedback'].includes(kind)&&!!item&&!item.private&&!item.trashedAt&&!item.archived&&
    !['已关闭','已取消','已完成','已作废'].includes(item.state);
}
export const linkedTask=(d,f)=>d.tasks.find(t=>t.id===f.taskId||t.feedbackId===f.id);
export const daySlots=(d,date)=>d.slots.filter(s=>s.date===date&&(!s.taskId||countsForProgress(d.tasks.find(t=>t.id===s.taskId))));
export const bookingLength=slot=>minute(slot.end)-minute(slot.start);
const when=slot=>slot.date+' '+slot.start+' 至 '+slot.end;

// The booking owns its date and length. Neither is a task commitment or
// an estimate. The standalone demonstration stores its date on the task.
export function addForBooking(d,title,projectId,date){
  const t=d.addTask(title,projectId,d.live?'':date);
  if(d.live){t.estimate=0;t.dayPlans=[]}
  return t;
}

// Forms may defer a normal repaint. A revoked source must leave the DOM
// immediately. Keep only edits, in this frame, keyed by source and action.
const feedbackForms=new WeakMap(),pausedFeedback=new Map();
export function watchFeedbackDraft(form,id,action){
  const key=action+':'+id;
  feedbackForms.set(form,{id,key,initial:new Map(new FormData(form))});
  const changes=pausedFeedback.get(key);
  if(!changes)return;
  for(const [name,value] of changes){
    const input=form.elements.namedItem(name);
    if(input&&(!input.options||[...input.options].some(option=>option.value===value)))input.value=value;
  }
  pausedFeedback.delete(key);
  form.dispatchEvent(new Event('input',{bubbles:true}));
}
export function hideFeedbackDrafts(ids){
  let affected=false;
  for(const form of document.querySelectorAll('dialog[open] form')){
    const source=feedbackForms.get(form);
    if(!source||!ids.has(source.id))continue;
    const changes=[...new FormData(form)].filter(([name,value])=>value!==source.initial.get(name));
    if(changes.length)pausedFeedback.set(source.key,changes);
    const dialog=form.closest('dialog');
    dialog.close();dialog.replaceChildren();
    affected=true;
  }
  return affected;
}

export function slotCommand(slot){
  if(slot.google)return 'google:'+slot.id;
  if(slot.taskId)return 'task:'+slot.taskId;
  const kind={books:'book',projects:'project',notes:'note',feedback:'feedback'}[slot.sourceKind];
  return kind&&slot.sourceId?kind+':'+slot.sourceId:'';
}

export function conflictAt(d,date,start,duration,skip=()=>false){
  if(!date||!start||!Number.isInteger(duration)||duration<=0)return '请填写日期、时间和时长。';
  const a=minute(start),b=a+duration;
  if(a<0||b>1440)return '结束时间超过当日，请缩短时长或提前开始。';
  const hit=daySlots(d,date).find(s=>s.busy!==false&&!skip(s)&&a<minute(s.end)&&b>minute(s.start));
  if(!hit)return '';
  // A booking dialog can outlive a change to the calendar title preference.
  const source=hit.google?' Google 日历':'「'+hit.title+'」';
  return `与${source} ${hit.start} 至 ${hit.end} 重叠，请换个时间。`;
}

// Cancelling removes the time from the busy set but keeps each original
// appointment. Reopening must recheck the whole set, even on other days.
export function reopenConflict(d,task,editedSlot){
  if(task?.state!=='已取消')return '';
  for(const slot of d.slots){
    if(slot.taskId!==task.id||slot===editedSlot)continue;
    const issue=conflictAt(d,slot.date,slot.start,bookingLength(slot),s=>s.taskId===task.id);
    if(issue)return `无法恢复原时段 ${when(slot)}，${issue}`;
  }
  return '';
}
export function primarySlot(d,task,day=task.date){
  const slots=d.slots.filter(s=>!s.google&&s.taskId===task.id);
  if(d.live)return slots.find(s=>s.date===day&&s.id===task.slotId)||
    slots.find(s=>s.date===day&&s.start===task.time)||slots.find(s=>s.date===day);
  return slots.find(s=>s.date===task.date&&s.start===task.time)||slots[0];
}

// Retain the selected block's identity so that moving one block never removes
// its siblings, including other appointments linked to the same task.
export function assignTask(d,task,date,time,minutes,slot=primarySlot(d,task),slotOnly=false){
  // A change to an appointment never moves a separate daily commitment.
  if(!d.live||!slotOnly)Object.assign(task,{date,time,minutes});
  if(!time){
    if(slot&&d.slots.includes(slot))d.slots.splice(d.slots.indexOf(slot),1);
    if(d.live)return;
    const remaining=primarySlot(d,task);
    if(remaining)Object.assign(task,{date:remaining.date,time:remaining.start,minutes:bookingLength(remaining)});
    return;
  }
  const booking=slot||{id:d.live?crypto.randomUUID():'slot-'+task.id,taskId:task.id,google:false};
  Object.assign(booking,{date,start:time,end:clock(minute(time)+minutes),title:task.title,projectId:task.projectId,done:task.done});
  if(d.live)booking.minutes=minutes;
  if(!slot)d.slots.push(booking);
  return booking;
}

// A transient dialog avoids taking over either host's editor or dialog stack.
export function trialDialog(title,body,confirm,submit){
  const dialog=document.createElement('dialog');
  dialog.className='trial-sheet';dialog.setAttribute('aria-label',title);
  dialog.innerHTML=`<form><h2>${h(title)}</h2>${body}
    <p class="error" role="alert"></p>
    <footer><button type="button" class="plain" data-trial-cancel>取消</button>
    <button type="submit" class="primary">${h(confirm)}</button></footer></form>`;
  const form=dialog.querySelector('form');
  const close=()=>{dialog.close();dialog.remove()};
  dialog.oncancel=e=>{if(!e.defaultPrevented){e.preventDefault();close()}};
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});
  dialog.onkeydown=e=>e.stopPropagation();
  form.querySelector('[data-trial-cancel]').onclick=close;
  form.onsubmit=e=>{
    e.preventDefault();
    if(dialog.open)submit(Object.fromEntries(new FormData(form)),close);
  };
  document.body.append(dialog);dialog.showModal();
  return form;
}

function availableTimes(d,date,minutes,slot){
  const window=scheduleWindow(d);
  return {...scheduleRange(window,date,d.today,d.live?.now()??0),minutes,
    slots:daySlots(d,date).filter(s=>s!==slot&&s.busy!==false)};
}
export function freeTime(d,date,minutes,slot){
  const start=suggestStart(availableTimes(d,date,minutes,slot));
  return start==null?'':clock(start);
}

function proposalFor(d,origin,dest){
  let {kind,item,slot}=origin;
  if(kind==='feedback'){
    if(item.private||!d.feedback.includes(item))return {error:'这条反馈已不可见。'};
    const linked=linkedTask(d,item);
    if(linked){kind='task';item=linked}
    else if(item.taskId)return {error:'关联任务不可用，已保留原反馈。'};
  }
  if(!canBook(kind,item))return {error:'请先重新打开该记录。'};
  if(!slot){
    const appointments=d.slots.filter(s=>!s.google&&slotCommand(s)===kind+':'+item.id);
    if(appointments.length>1)return {item,appointments};
    slot=appointments[0];
  }
  const minutes=slot?bookingLength(slot):item.minutes||30;
  const {anchor,after,date,end}=dest;
  const at=anchor?Math.max(0,after?minute(anchor.end):minute(anchor.start)-minutes):dest.minute;
  return {date,minute:at,end,slot,kind,item,minutes};
}

export function dropHint(d,origin,dest){
  const proposal=proposalFor(d,origin,dest);
  const {error,appointments,slot,minute:at,date,minutes}=proposal;
  if(error)return {text:error,clash:true};
  if(appointments)return {text:'松开后选择要移动的时段'};
  if(at==null)return {text:date+'　松开后预览时间'};
  const clash=!!conflictAt(d,date,clock(at),minutes,s=>s===slot);
  const text=clock(at)+' 至 '+clock(at+minutes)+(clash?'　时间冲突':'');
  return {text,clash};
}

export function prepareDrop(ctx,origin,dest){
  const proposal=proposalFor(ctx.d,origin,dest);
  const {item,kind,appointments,error}=proposal;
  if(error)return ctx.notice(error);
  if(!appointments){
    if(kind==='task'&&ctx.plan)return ctx.plan({...proposal,task:item});
    return previewBooking(ctx,proposal);
  }
  trialDialog('选择要移动的时段',`<p>${h(item.title)}</p><label>原时段<select name="oldSlot" required>
    <option value="">选择一段</option>${appointments.map(s=>`<option value="${h(s.id)}">${h(when(s))}</option>`).join('')}</select></label>`,
    '预览新时间',(values,close)=>{
      const selected=appointments.find(s=>s.id===values.oldSlot);
      if(selected){close();prepareDrop(ctx,{...origin,slot:selected},dest)}
    });
}

function previewBooking(ctx,{date,minute:at,minutes,slot,kind,item,end}){
  const {d,week,jump,notice}=ctx;
  const current=draftVersions(d,item,slot);
  const follow=kind==='feedback';
  const range=availableTimes(d,date,minutes,slot);
  const keepOriginal=slot&&(slot.date===date||minute(slot.start)>=range.from&&minute(slot.start)+minutes<=range.until);
  const start=at==null?(keepOriginal?slot.start:freeTime(d,date,minutes,slot)):clock(at);
  const before=slot?'原安排 '+when(slot):'新增时段';
  const title=follow?'安排跟进任务':slot?'调整日程':'安排时间';
  const form=trialDialog(title,`<strong>${h(item.title)}</strong>
    ${follow?`<p>来自 ${h(item.from)}，确认后创建关联任务并保留原反馈。${d.live?'只排时段，不加入日计划。':''}</p>
      <blockquote>${h(item.body)}</blockquote>
      <label>跟进任务名称<input name="title" required maxlength="160" value="${h('跟进 · '+item.title)}"></label>`:''}
    <p>${h(before)}。${kind==='task'?(slot?'仅移动这一时段。':'只新增时段。')+'日计划和截止日期不变。':''}${kind==='task'&&!slot&&item.estimate===0?'任务待估，预填 '+minutes+' 分钟。':''}${end!=null?'空档至 '+clock(end)+'。':''}</p>
    <div class="trial-fields sp-fields">
      <label>日期<input name="date" type="date" required min="1900-01-01" max="2099-12-31" value="${date}"></label>
      <label>开始时间<input name="time" type="time" required value="${start}"></label>
      <label>本段时长（分钟）<input name="minutes" type="number" required min="1" max="1440" value="${minutes}"></label>
    </div><output class="hint" aria-live="polite"></output>`,follow?'确认创建并排期':'确认排期',async(v,close)=>{
      if(!draw())return;
      const previous=slot&&{...slot};
      let task=kind==='task'?item:null;
      let priorTask;
      const booking=await saveDraft(d,form,current,()=>{
        let booking;
        if(follow){
          task=addForBooking(d,v.title.trim(),item.projectId,v.date);
          task.feedbackId=item.id;
          Object.assign(item,{taskId:task.id,status:'跟进中'});
        }
        priorTask=task&&{date:task.date,time:task.time,minutes:task.minutes};
        if(task)booking=assignTask(d,task,v.date,v.time,+v.minutes,slot,true);
        else{
          booking=slot||{id:d.live?crypto.randomUUID():'slot-'+item.id,google:false,done:false};
          Object.assign(booking,{sourceKind:kind+'s',sourceId:item.id,projectId:kind==='project'?item.id:item.projectId,
            title:item.title,taskId:'',date:v.date,start:v.time,end:clock(minute(v.time)+Number(v.minutes))});
          // Use the same target identity as a reloaded slot. A second drag
          // can happen before a saved project booking is projected again.
          if(d.live)Object.assign(booking,{target:item.id,minutes:+v.minutes});
          if(!slot)d.slots.push(booking);
        }
        d.sync();return booking;
      });
      if(!booking)return;
      close();
      jump(v.date,week?'slots':task);
      const undo=()=>{
        if(previous){
          // Preserve the revision and the owner returned by the last save.
          if(d.live)Object.assign(booking,{date:previous.date,start:previous.start,end:previous.end,minutes:bookingLength(previous)});
          else Object.assign(booking,previous);
        }
        else if(d.slots.includes(booking))d.slots.splice(d.slots.indexOf(booking),1);
        if(task&&!d.live)Object.assign(task,priorTask);
        d.sync();jump(ctx.day,week?'slots':null);
      };
      notice(follow?'已建立关联任务并排期。撤销只取消时段。':'已安排 '+v.time+(task?'，截止日期不变':''),undo);
    });
  function draw(){
    const v=Object.fromEntries(new FormData(form));
    renderSchedulePicker(form.elements.time,form.querySelector('output'),availableTimes(d,v.date,+v.minutes,slot));
    const error=!canBook(kind,item)?'记录已结束。':follow&&(item.taskId||linkedTask(d,item))?'该反馈已有跟进任务。':
      follow&&!v.title.trim()?'请填写跟进任务名称。':conflictAt(d,v.date,v.time,+v.minutes,s=>s===slot);
    form.querySelector('[role="alert"]').textContent=error;
    form.querySelector('output').textContent=v.date&&v.time&&+v.minutes>0?
      `拟安排 ${v.date}　${v.time} 至 ${clock(minute(v.time)+Number(v.minutes))}`:'';
    form.querySelector('[type=submit]').disabled=!!error||!form.checkValidity();
    return !error&&form.checkValidity();
  }
  form.oninput=draw;draw();
  rememberDraft(form);
  if(follow)watchFeedbackDraft(form,item.id,'booking');
  const dialog=form.closest('dialog');
  guardFormExit(dialog,el=>el.closest('[data-trial-cancel]'),{temporary:true});
}
