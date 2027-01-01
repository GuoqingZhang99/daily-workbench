import {taskBlockers as nativeTaskBlockers} from './task-dependency-order.js';
import {deskModel} from './desk-model.js';
import {buildDeskCommands} from './desk-commands.js';
import {checkCalendarSlots} from './desk-slot-commands.js';
import {stageOf} from './task-state.js';
import {bindCalendarSession,calendarTitles,readCalendar} from './google-calendar.js';
import {calendarAutoSync,sendWithRestoreCheck} from './calendar-sync.js';
import {apiRoot,isExample,sessionRejected,singleSession} from './desk-endpoint.js';
import {observeDesk} from './desk-events.js';
import {installAgendaNow} from './agenda-now.js';
import {justCompleted,progressByProject as previewProgress} from './project-progress.js';

const lists=['goals','plans','projects','tasks','slots','notes','feedback','books'];
const take=data=>JSON.parse(JSON.stringify(Object.fromEntries(lists.map(key=>[key,data[key]]))));
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const currentTimer=s=>s.activities.find(x=>x.kind==='timer'&&!x.end_at);
const validDay=value=>/^\d{4}-\d{2}-\d{2}$/.test(value);
const endStage=t=>t.done||['已取消','已作废','已完成','完成'].includes(t.state);
const queuedId=(value,results)=>/^\$\d+$/.test(value)?results[Number(value.slice(1))]?.id:value;
const visibleFeedback=row=>row.kind==='feedback'&&!row.archived&&!row.details.private&&!row.details.trashedAt;

// A visibility change takes effect even when a normal repaint would have
// to wait for a draft. Remove only the linked history from this projection.
function forgetFeedbackHistory(data,ids){
  const hidden=new Set(data.matters.filter(m=>m.kind==='feedback'&&ids.has(m.refId)).map(m=>m.id));
  if(!hidden.size)return;
  data.matters=data.matters.filter(m=>!hidden.has(m.id));
  data.entries=data.entries.filter(e=>!hidden.has(e.matterId));
}
function forgetFeedback(model,ids){
  for(let i=model.feedback.length-1;i>=0;i--){
    const row=model.feedback[i];if(!ids.has(row.id))continue;
    // Older dialog renderers may still hold a reference to this exact row.
    Object.assign(row,{private:true,title:'',body:'',from:'',decision:''});
    model.feedback.splice(i,1);
  }
  for(const task of model.tasks){
    if(task.feedbackIds?.some(id=>ids.has(id)))task.feedbackIds=task.feedbackIds.filter(id=>!ids.has(id));
    if(ids.has(task.feedbackId))task.feedbackId=task.feedbackIds?.[0]||'';
  }
  for(let i=model.slots.length-1;i>=0;i--){
    const slot=model.slots[i];
    if(ids.has(slot.target)||!slot.taskId&&ids.has(slot.sourceId))model.slots.splice(i,1);
  }
}

// Moving a previously shared block out of a busy period must be reversible.
// Retain just that one position for the next edit. New simultaneous bookings
// still use the calendar's explicit confirmation, including external clashes.
function prepareSlotUndo(f,actions,after,state){
  const slots=actions.filter(a=>a.op==='slot');
  if(slots.length!==1)return null;
  const a=slots[0],old=f.undoSlot?.position;
  const original=a.id&&state.slots.find(x=>x.id===a.id);
  const owner=original?.target||a.target;
  const sameID=old&&(old.id===a.id||!a.id&&after.slots.some(x=>x.id===old.id));
  if(old&&f.undoSlot.version===state.version&&sameID&&owner===old.target&&!a.remove&&
      a.day===old.day&&a.time===old.time&&a.minutes===old.minutes&&f.undoSlot.shared){
    a.overlap=true;
  }
  if(!original)return null;
  const start=x=>Number(x.time.slice(0,2))*60+Number(x.time.slice(3));
  const shared=state.slots.some(x=>x.id!==original.id&&x.day===original.day&&
    start(x)<start(original)+original.minutes&&start(original)<start(x)+x.minutes);
  return {position:original,shared};
}

// The calendar layer returns local-day slices with a start and an end
// (including 24:00). Duration is supplied only by some offline fixtures.
export function calendarSlices(events){
  const minute=t=>t==='24:00'?1440:/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t)?
    60*Number(t.slice(0,2))+Number(t.slice(3)):NaN;
  return events.flatMap((e,i)=>{
    const start=minute(e.start),length=e.end?minute(e.end)-start:e.minutes;
    if(!validDay(e.date)||!Number.isInteger(start)||!Number.isInteger(length)||
        length<=0||start+length>1440)return [];
    return [{id:e.id||e.key||e.date+'-'+e.start+'-'+i,day:e.date,time:e.start,
      minutes:length,allDay:!!e.allDay,busy:e.busy!==false,
      title:e.private?'Google 日历':e.title||'Google 日历'}];
  });
}

// Normal repaints wait for a draft, an open drawer or a drag to finish.
// A visibility change cannot wait. Forget projected labels in place and
// touch only the read-only event controls, never editable user content.
function clearCalendarLabels(f){
  const labels=new Set(),fallback='Google 日历';
  for(const data of [f.data,f.before])for(const slot of data?.slots||[]){
    if(!slot.google)continue;
    labels.add(slot.title);
    slot.title=fallback;
  }
  if(!labels.size)return;
  const buttons='[data-key^="s:google:"],[data-cmd^="google:"],[data-action^="google:"],'+
    '[data-action^="near-time:s:google:"],[data-na-slot^="google:"],[data-ruler-slot^="google:"],'+
    '[data-id^="google:"],[data-v^="slot:google:"]';
  for(const el of f.doc.querySelectorAll(buttons)){
    const text=f.doc.createTreeWalker(el,4); // SHOW_TEXT
    for(let node=text.nextNode();node;node=text.nextNode()){
      if(labels.has(node.data.trim()))node.data=fallback;
    }
    for(const name of ['title','aria-label'])if(el.hasAttribute(name)){
      let value=el.getAttribute(name);
      for(const title of labels)if(title&&title!==fallback)value=value.replaceAll(title,fallback);
      el.setAttribute(name,value);
    }
  }
  for(const panel of f.doc.querySelectorAll('dialog,aside#detail')){
    if(!panel.textContent.includes(fallback))continue;
    for(const heading of panel.querySelectorAll('h2,h3')){
      if(labels.has(heading.textContent.trim()))heading.textContent=fallback;
    }
  }
}

// Aliases belong to one frame and survive only until it reloads. Change keys
// and references, never titles, note text, or user-supplied descriptions.
function translate(data,map){
  if(!map.size)return data;
  for(const list of lists)for(const row of data[list]){
    for(const [key,value] of Object.entries(row)){
      if(key==='id'||key==='target'||key==='link'||key.endsWith('Id')){
        if(map.has(value))row[key]=map.get(value);
      }else if(key.endsWith('Ids')&&Array.isArray(value)){
        row[key]=value.map(id=>map.get(id)||id);
      }else if(key==='ref'&&typeof value==='string'&&value.includes(':')){
        const pos=value.indexOf(':')+1,id=value.slice(pos);
        if(map.has(id))row[key]=value.slice(0,pos)+map.get(id);
      }
    }
  }
  return data;
}

function reconcile(data,next){
  data.today=next.today;
  for(const key of lists){
    const items=data[key],byId=new Map(items.map(x=>[x.id,x]));
    const values=next[key].map(row=>{
      const item=byId.get(row.id)||{};
      // One-shot schedule permissions and hints never carry over to a new edit.
      for(const k of ['planFrom','planDate','allowOverlap','priorPriority','sourceId','sourceKind',
        'trashedAt','trash','pinnedAt','feedbackId','slotId','taskId','ref','link','undoFollowupId','undoConversionId']){
        if(!Object.hasOwn(row,k))delete item[k];
      }
      return Object.assign(item,row);
    });
    // Several existing layouts hold a reference to the original array.
    items.length=0;
    for(const item of values)items.push(item);
  }
}
function projectHelpers(d){
  d.project=id=>d.projects.find(p=>p.id===id);
  d.sync=()=>{
    for(const p of d.projects){
      const rows=d.tasks.filter(t=>t.projectId===p.id&&!t.trashedAt&&!['已取消','已作废'].includes(t.state));
      p.total=rows.length+(p.archivedDone||0);
      p.done=rows.filter(t=>t.done).length+(p.archivedDone||0);
      if(p.nextId){
        const next=rows.find(t=>t.id===p.nextId&&!endStage(t));
        p.nextId=next?.id||'';p.next=next?.title||'';
      }
    }
    for(const x of d.slots){
      const t=x.taskId&&d.tasks.find(t=>t.id===x.taskId);
      if(t){x.done=t.done;x.title=t.title;x.projectId=t.projectId}
    }
    return d;
  };
  d.toggle=id=>{
    const t=d.tasks.find(x=>x.id===id);if(!t)return null;
    t.done=!t.done;t.state=t.done?'完成':'待办';t.completedOn=t.done?d.today:'';
    d.sync();d.live.changed();return t;
  };
  d.addTask=(title,projectId='',date=d.today)=>{
    title=String(title??'').trim();if(!title)return null;
    const t={id:crypto.randomUUID(),title,projectId,date,time:'',minutes:30,
      priority:2,due:'',done:false,state:'待办',note:''};
    d.tasks.push(t);d.sync();d.live.changed();return t;
  };
}

function inlineDraft(doc){
  const field=doc.activeElement;
  if(!field?.matches('input:not([type]),input[type=text],input[type=search],textarea'))return null;
  return {field,id:field.id,name:field.name,form:field.form?.id,
    value:field.value,start:field.selectionStart,end:field.selectionEnd};
}
function putDraft(doc,previous){
  if(!previous||previous.field.isConnected)return;
  const {id,name,value,form,start,end}=previous;
  const field=id?doc.getElementById(id):name&&[...doc.getElementsByName(name)].find(x=>x.form?.id===form);
  if(!field||field.type!==previous.field.type)return;
  field.value=value;
  if(doc.hasFocus()&&doc.activeElement===doc.body)field.focus({preventScroll:true});
  if(start!=null)field.setSelectionRange(start,end);
}

export async function openWorkbench({notify,openPage,onCompleted,initialDay,openShortcut}){
  const endpoint=apiRoot(),example=isExample();
  let csrf,workspace,state,writing=0,queue=Promise.resolve(),busyRead,latest=-1;
  let release,releaseReady=false,reconnecting=false;
  let calendar=[],calendarDate='',calendarVersion=0,google;
  const frames=new Map();
  const writeNotices=new WeakMap();
  const allowed=frame=>frame.localName==='iframe'&&frame.parentNode===document.body&&
    frame.id!=='workspace-pane'&&frame.contentWindow?.location.origin===location.origin;
  const session=singleSession(async()=>{
    const res=await fetch(endpoint+'/session',{headers:{'x-desk-client':'web'},signal:AbortSignal.timeout(10000)});
    if(!res.ok)throw Error('工作台连接失败，请刷新。');
    const x=await res.json();
    if(!x.daily||x.demo||!!x.example!==example||!x.workspace||workspace&&workspace!==x.workspace)throw Error('工作区已变化，请重新打开工作台。');
    workspace=x.workspace;csrf=x.csrf;
  });
  async function api(path,method='GET',data,retry=true){
    const lost=()=>{throw Object.assign(Error('连接中断，改动尚未确认。'),{connectionLost:true})};
    const res=await fetch(endpoint+path,{method,headers:{'Content-Type':'application/json','x-desk-token':csrf},
      signal:path.startsWith('/state?')||path==='/home-details'?AbortSignal.timeout(10000):undefined,
      body:data?JSON.stringify(data):undefined}).catch(lost);
    const result=await res.json().catch(lost);
    if(!res.ok&&retry&&sessionRejected(res.status,result)){await session();return api(path,method,data,false)}
    if(!res.ok)throw Object.assign(Error(result.error||'未能保存，请重试。'),{code:res.status,data:result});
    const version=res.headers?.get('X-Workbench-Version');
    if(version&&(path==='/events?once=1'||result.workspace===workspace&&!!result.example===example))checkRelease(version);
    return result;
  }
  const minuteInZone=(instant=new Date())=>{
    const now=new Intl.DateTimeFormat('en-GB',{hourCycle:'h23',timeZone:state.zone,hour:'2-digit',minute:'2-digit'}).format(instant);
    return Number(now.slice(0,2))*60+Number(now.slice(3,5));
  };
  function selected(f){
    const day=f.hooks?.day?.();
    return validDay(day)?day:state.today;
  }
  let lastDay='';
  function announceDay(f){
    const today=state.today,date=f?selected(f):initialDay||today;
    if(lastDay===today+date)return;
    lastDay=today+date;
    window.dispatchEvent(new CustomEvent('desk:home-date',{detail:{today,date}}));
  }
  function projection(f){
    const model=deskModel(state,{day:selected(f),calendar});
    return translate(model,new Map([...f.alias].map(([k,v])=>[v,k])));
  }
  const visible=f=>f.frame.classList.contains('show')&&f.frame.getClientRects().length!==0;
  // Clock ticks can move the marker during a drag. Replacing the list would
  // release the browser's pointer capture and discard the pending drop.
  const dragging=f=>f.nativeDrag||f.doc.documentElement?.classList.contains('desk-pointer-drag');
  const pendingDraft=doc=>doc?.defaultView&&!doc.defaultView.dispatchEvent(new Event('desk:check-drafts',{cancelable:true}));
  function hasDraft(doc){
    return !doc||doc.readyState!=='complete'||pendingDraft(doc)||
      !!doc.querySelector('dialog[open],.inline-form,[contenteditable=true],input:focus,textarea:focus,select:focus,.completion-offer')||
      [...doc.querySelectorAll('textarea,input:not([type]),input[type=text],input[type=search],input[type=password]')]
        .some(el=>el.value!=='');
  }
  function reloadSafe(){
    return !writing&&!extensionPending&&!currentTimer(state)&&!state.pending?.length&&!hasDraft(document)&&
      ![...frames.values()].some(f=>f.openingProject||f.pendingTimer||f.scheduled||dragging(f))&&
      [...document.querySelectorAll('iframe')].every(frame=>!hasDraft(frame.contentDocument));
  }
  function checkRelease(version){
    if(!release){release=version;return}
    if(release===version||releaseReady)return;
    releaseReady=true;
    // Even a hidden workspace pane can own an unsent chat or proposal.
    if(!document.hidden&&!document.getElementById('workspace-pane')&&reloadSafe())return location.reload();
    const offer=document.createElement('button');
    offer.id='desk-update';offer.type='button';
    offer.style.cssText='flex:none;background:var(--wb-chosen,#e6e9ff);color:var(--wb-fg,#373bb2);font-size:12px';
    offer.textContent='新版已就绪，保存后刷新';
    offer.onclick=()=>{
      if(!reloadSafe())return notify('请先保存各排版的输入并处理未确认的操作。');
      if(document.getElementById('workspace-pane')&&!window.confirm('刷新将关闭当前页面和助手对话。确认已保存所需内容？'))return;
      location.reload();
    };
    document.querySelector('body > header').after(offer);
  }
  function paint(f,{external=false,force=false}={}){
    if(!f.hooks||!allowed(f.frame)||f.frame.contentDocument!==f.doc)return;
    if(f.waiting||f.scheduled||f.painting||f.awaitingRead){f.stale=true;return}
    const d=f.data,day=selected(f),clockDay=state.today;
    if(!force&&(dragging(f)||releaseReady&&hasDraft(f.doc)||f.doc.querySelector('dialog[open]:not([data-progress-readonly]),.inline-form,[contenteditable=true]:focus')||
       f.doc.querySelector('input:focus,textarea:focus')?.value&&f.doc.hasFocus())){
      f.stale=true;return;
    }
    if(!force&&!f.stale&&f.version===state.version&&f.calendar===calendarVersion&&f.day===day&&d.today===clockDay)return;
    f.painting=true;
    try{
      if(d.today!==clockDay&&day===d.today)f.hooks.setDay?.(clockDay);
      const draft=inlineDraft(f.doc),next=projection(f);
      const timer=currentTimer(state);
      const active=timer&&next.tasks.find(t=>(f.alias.get(t.id)||t.id)===timer.target);
      const changed=force||f.feedbackChanged||f.calendar!==calendarVersion||d.live?.previewFive&&f.version!==state.version||!equal(nextWithoutClock(next),f.before)||f.day!==day||f.timer!==timer?.id||d.today!==clockDay;
      if(changed){
        reconcile(d,next);
        if(f.timer!==timer?.id||force){
          f.hooks.focus?.(active?{id:active.id,startedAt:Date.parse(timer.start_at)}:null);
        }
        f.hooks.render({external});
        putDraft(f.doc,draft);
      }
      f.before=take(d);f.version=state.version;f.calendar=calendarVersion;
      f.accepted.clear();f.acceptedDays.clear();f.savedSlots.clear();
      f.day=selected(f);f.timer=timer?.id;f.stale=false;f.feedbackChanged=false;
    }finally{f.painting=false}
  }
  function nextWithoutClock(model){return Object.fromEntries(lists.map(k=>[k,model[k]]))}
  function redraw(source){
    for(const f of frames.values()){
      try{paint(f,{external:source!==f})}catch(err){f.stale=true;notify('页面更新失败，请刷新。');console.error(err)}
    }
  }
  function hideUnavailableFeedback(previous){
    if(!previous||previous.version===state.version)return;
    const removed=new Set(previous.items.filter(visibleFeedback).map(row=>row.id));
    for(const row of state.items)if(visibleFeedback(row))removed.delete(row.id);
    if(!removed.size)return;
    forgetFeedbackHistory(extensionPack.data,removed);
    for(const f of frames.values()){
      const ids=new Set(f.data.feedback.map(row=>row.id).filter(id=>removed.has(f.alias.get(id)||id)));
      if(!ids.size)continue;
      forgetFeedback(f.data,ids);
      if(f.before)forgetFeedback(f.before,ids);
      homeViews.get(f)?.forgetFeedback(ids);
      f.feedbackChanged=true;
      f.hooks?.feedbackHidden?.(ids);
    }
  }
  async function read(source){
    const waiting=[...frames.values()].filter(f=>f.awaitingRead);
    const fresh=await api('/state?desk=1');
    if(fresh.workspace!==workspace||!!fresh.example!==example)throw Error('工作区已变化，请刷新。');
    if(state&&fresh.version<state.version)return;
    for(const f of waiting)if(fresh.version>=f.awaitingRead)f.awaitingRead=0;
    const dayChanged=state?.today!==fresh.today;
    const previous=state;state=fresh;
    hideUnavailableFeedback(previous);
    redraw(source);
    if(dayChanged)announceDay([...frames.values()].find(f=>f.hooks&&f.frame.classList.contains('show')));
    if(!extensionPending&&extensionPack.workspaceVersion!==state.version)await loadExtras();
  }
  async function update(){
    if(busyRead||writing)return busyRead;
    busyRead=(async()=>{
      // A notification may arrive after SQLite took the snapshot but
      // before the browser received it. Drain that notification as well.
      let target;
      do{
        target=latest;
        await read();
      }while(!writing&&latest>target&&latest>state.version);
    })().catch(e=>notify(e.message)).finally(()=>{busyRead=null});
    return busyRead;
  }
  function watch(){
    observeDesk({endpoint,workspace,api,renew:session,offline(){reconnecting=!!release},change(next){
      latest=Math.max(latest,next);
      // A new server emits the same data revision after a code-only update.
      if(reconnecting||next>state.version)update();
      reconnecting=false;
    }});
  }
  const app={api};
  const shown=()=>[...frames.values()].find(f=>visible(f)&&f.hooks);
  let calendarRequest=0,calendarStatus='';
  const calendarSync=calendarAutoSync({
    active:()=>!example&&!!shown()&&!['hidden','off','demo'].includes(google?.mode),
    load:()=>refreshCalendar(shown()?.hooks?.day?.()||state.today,true,true)
  });
  function updateCalendar(next,clearLabels=false){
    // Polling can discover a lost grant before another tab announces it.
    if(clearLabels)for(const frame of frames.values())clearCalendarLabels(frame);
    const status=[google?.mode,google?.start,google?.end,google?.titlesUnavailable].join('/');
    const changed=!equal(next,calendar);
    if(!changed&&status===calendarStatus)return;
    calendarStatus=status;
    if(changed){calendar=next;++calendarVersion;redraw()}
    for(const f of frames.values()){
      if(!f.hooks?.calendarChanged)continue;
      // The editor owns the fields. Refresh only the read-only intervals its
      // gap calculation uses while the ordinary repaint is deferred.
      if(changed&&f.stale){
        const rows=projection(f).slots.filter(slot=>slot.google);
        for(const model of [f.before,f.data]){
          const kept=model.slots.filter(slot=>!slot.google);
          model.slots.splice(0,model.slots.length,...kept,...structuredClone(rows));
        }
      }
      f.hooks.calendarChanged();
    }
  }
  async function refreshCalendar(day,force=false,automatic=false){
    if(example||!day||!force&&calendarDate===day)return;
    const ticket=++calendarRequest;
    calendarDate=day;
    const view={date:day,google,gReload:force,gAutomatic:automatic,gShowTitle:calendarTitles(state)};
    const current=await readCalendar(app,view,state);
    if(calendarDate!==day||ticket!==calendarRequest)return;
    const lostTitles=current.titlesUnavailable&&!google?.titlesUnavailable;
    google=current;
    calendarSync.observed(current);
    updateCalendar(current.enabled?calendarSlices(current.events||[]):[],!current.enabled||lostTitles);
    return current;
  }
  async function verifyCalendar(actions){
    const slots=actions.filter(a=>a.op==='slot'&&!a.remove);
    if(!slots.length||example||['off','hidden','demo'].includes(google?.mode))return;
    // Only check the weeks being written. A different week needs busy times
    // only and must not replace the events shown on the selected day.
    const days=[...new Set(slots.map(s=>s.day))].sort();
    const previouslyChecked=days.filter(day=>google?.enabled&&google.start<=day&&day<google.end);
    let checked;
    for(const day of days){
      if(checked?.enabled&&checked.start<=day&&day<checked.end)continue;
      if(day===calendarDate||google?.start<=day&&day<google?.end){
        checked=await refreshCalendar(calendarDate||day,true);
      }else{
        const ticket=calendarRequest;
        checked=await readCalendar(app,{date:day,gReload:true,gShowTitle:false},state);
        if(ticket!==calendarRequest)checked=null;
      }
      if(!checked)throw Error('日历正在更新，输入已保留。请查看最新时段后重试。');
      if(previouslyChecked.includes(day)&&(!checked.enabled||!(checked.start<=day&&day<checked.end))){
        throw Error('Google 日历暂时无法复查，本次未保存。输入已保留，请检查日程后重新确认。');
      }
      if(checked.enabled)checkCalendarSlots(slots,calendarSlices(checked.events));
    }
  }
  function rememberFollowups(receipts,actions,results,original,current){
    for(const [key,value] of receipts){
      const target=current.items.find(x=>x.id===key),feedback=current.items.find(x=>x.id===value.id);
      if(!target||target.rev!==value.taskRev||feedback?.rev!==value.feedbackRev)receipts.delete(key);
    }
    for(const a of actions){
      if(a.op!=='decide'||!a.target||!/^\$\d+$/.test(a.target))continue;
      const create=actions[Number(a.target.slice(1))];
      if(create?.op!=='create'||create.kind!=='task')continue;
      const old=original.get(a.id),newId=queuedId(a.target,results);
      const target=current.items.find(i=>i.id===newId),card=current.items.find(i=>i.id===a.id);
      if(!old||!target||!card||card.state!=='following')continue;
      receipts.set(newId,{id:a.id,state:old.state,taskRev:target.rev,feedbackRev:card.rev,
        slots:current.slots.filter(s=>s.target===newId).map(s=>[s.id,s.rev]),
        commitments:current.commitments.filter(c=>c.active&&c.target===newId).map(c=>c.unit+':'+c.first).sort()
      });
    }
  }
  function rememberConversions(f,before,after,bindings,results,prior){
    const receipts=f.conversions;
    const items=new Map(state.items.map(x=>[x.id,x]));
    for(const [id,r] of receipts)if(items.get(id)?.rev!==r.taskRev)receipts.delete(id);
    for(const row of after.slots){
      if(!row.taskId||!bindings[row.taskId]||!bindings[row.id])continue;
      const old=before.slots.find(s=>s.id===row.id&&!s.taskId&&!s.google&&s.target);
      if(!old)continue;
      const task=items.get(queuedId(bindings[row.taskId],results));
      const slot=state.slots.find(s=>s.id===queuedId(bindings[row.id],results));
      const source=items.get(old.target);
      if(!task||!source||slot?.target!==task.id||prior.get(source.id)!==source.rev)continue;
      receipts.set(task.id,{source:source.id,sourceRev:source.rev,taskRev:task.rev,
        slot:slot.id,slotRev:slot.rev,day:old.date,time:old.start,minutes:old.minutes,
        plans:state.commitments.filter(c=>c.active&&c.target===task.id).map(c=>c.unit+':'+c.first).sort()});
    }
  }
  async function submitBatch(f,base,actions){
    // A response can be lost after SQLite committed. Retain the exact same
    // request ID and base for an unchanged retry. The store returns its
    // saved receipt before checking the (now older) base.
    const prior=f.interrupted;
    const request=prior&&equal(prior.actions,actions)?prior:
      {base,actions:structuredClone(actions),requestId:crypto.randomUUID()};
    const send=()=>api('/command','POST',request);
    try{
      let reply;
      try{reply=await send()}
      catch(err){
        if(!err.connectionLost)throw err;
        // With an advanced base this can only replay or reject, never create
        // another record. Do not silently retry a failed, uncommitted write.
        try{await read()}catch{throw err}
        if(state.version<=request.base)throw err;
        reply=await send();
      }
      f.interrupted=null;
      return reply;
    }catch(err){
      if(err.connectionLost)f.interrupted=request;
      else if(request===prior)f.interrupted=null;
      throw err;
    }
  }
  async function commit(f,prev,next,timer){
    if(f.awaitingRead){
      await read();
      if(f.awaitingRead)throw Error('上次修改已保存，仍在等待刷新。请稍后再保存本次修改。');
    }
    const before=translate(structuredClone(prev),f.alias),after=translate(structuredClone(next),f.alias);
    // A dialog can stay open for consecutive edits. Use only this client's
    // acknowledged revisions, never borrow a revision from a concurrent tab.
    for(const key of lists)for(const row of before[key]){
      const rev=f.accepted.get(row.id);
      if(rev!==undefined)row.rev=rev;
      if(key==='tasks'&&f.acceptedDays.has(row.id))row.dayPlans=f.acceptedDays.get(row.id);
    }
    const running=currentTimer(state)?.target,id=f.alias.get(timer?.id)||timer?.id;
    const target=running&&after.tasks.find(t=>t.id===running);
    const finished=target?endStage(target)||target.trashedAt:before.tasks.some(t=>t.id===running);
    const start=timer?.kind==='start'&&running!==id?id:null;
    const stop=running&&(start||finished||timer?.kind==='stop'&&id===running)?running:null;
    // A reversible conversion carries the original feedback state. Deleting
    // an ordinary task must never trigger this path.
    const followups=f.followupReceipts;
    const originalFeedback=new Map(state.items.filter(i=>i.kind==='feedback').map(i=>[i.id,i]));
    const batch=buildDeskCommands(before,after,state,{start,stop,followups,conversions:f.conversions,calendar});
    const {actions,bindings,bodies,notices}=batch;
    if(!actions.length&&!bodies.length){for(const label of notices)notify(label);return}
    const version=state.version;
    if(f.data.live?.flush){
      checkPredecessorsForEdit(actions);
      checkProjectEffects(actions,before);
      checkDeskSchedule(actions,before,f.savedSlots);
    }
    await checkPartCompletion(f,actions,after);
    const undo=prepareSlotUndo(f,actions,after,state);
    const priorRows=new Map([...state.items,...state.slots].map(x=>[x.id,x.rev]));
    const known=new Map(lists.flatMap(key=>before[key].map(x=>[x.id,x.rev])));
    const send=batch=>submitBatch(f,version,batch);
    const submit=async()=>{
      await verifyCalendar(actions);
      return sendWithRestoreCheck(state,google,actions,send);
    };
    const reverse=actions.filter(a=>a.op==='link'&&a.role==='responds'&&a.remove&&followups.get(a.target)?.id===a.id);
    for(const s of after.slots)if(s.undoConversionId)reverse.push({target:s.undoConversionId});
    let response=null;
    if(reverse.length){
      response=await serialHomeChange(async()=>{
        // The extra task logs have an independent revision. No native
        // task field changes when someone records a reply or an execution
        // checkpoint, so a task revision alone cannot authorize its undo.
        const latest=await readDetails();
        publishExtras(latest);
        const {execution,matters}=latest.data;
        for(const {target:id} of reverse){
          if(Object.hasOwn(execution.byTask,id)||execution.currentId===id||
             Object.values(execution.orderByDay).some(list=>list.includes(id))||
             matters.some(m=>m.kind==='task'&&m.refId===id)){
            throw Error('这项任务已有办理记录、分项或执行安排，已保留任务和原关联。');
          }
        }
        return submit();
      });
    }else if(actions.length)response=await submit();
    if(response)f.writtenVersion=response.version;
    f.undoSlot=undo&&response?{...undo,version:response.version}:null;
    const results=response?.result||[];
    for(const result of results)if(result?.id&&Number.isInteger(result.rev))f.accepted.set(result.id,result.rev);
    for(const [i,action] of actions.entries()){
      if(action.op==='slot'&&results[i]?.id){
        const key=results[i].id;
        if(action.remove){f.savedSlots.delete(key);f.accepted.delete(key)}
        else{
          const rev=(action.rev??0)+1;
          f.accepted.set(key,rev);
          // The start, end and cached minutes in a still-open editor do not
          // necessarily change in lockstep. Compare the next edit to the
          // interval acknowledged in THIS frame, never a concurrent read.
          f.savedSlots.set(key,{day:action.day,time:action.time,minutes:action.minutes,rev});
        }
      }
      if(!(action.op==='commit'&&action.unit==='day'||action.op==='defer'))continue;
      const target=queuedId(action.id,results);
      // The acknowledged membership is what this transaction requested.
      // A different tab might move the task again before our next GET.
      const planned=new Set(f.acceptedDays.get(target)||before.tasks.find(t=>t.id===target)?.dayPlans||[]);
      if(action.op==='defer'){planned.delete(action.from);planned.add(action.to)}
      else if(action.active===false)planned.delete(action.day);
      else planned.add(action.day);
      f.acceptedDays.set(target,[...planned].sort());
    }
    for(const [key,ref] of Object.entries(bindings)){
      const real=queuedId(ref,results);
      // A converted slot is inserted twice (to task, then back to event).
      // Keep the original view ID, without accumulating alias-to-alias links.
      if(real)f.alias.set([...f.alias].find(([,id])=>id===key)?.[0]??key,real);
    }
    if(Object.keys(bindings).length)homeViews.get(f)?.rekeyDrafts();
    for(const request of bodies){
      const id=queuedId(request.id,results);
      const previous=state.bodies.find(b=>b.target===id);
      if(!id||previous&&!Object.hasOwn(state.noteBodies||{},id))throw Error('正文尚未载入，请在阅读与笔记里检查原文。');
      try{
        const url='/bodies/'+encodeURIComponent(id);
        try{await api(url,'PUT',{text:request.text,hash:previous?.hash||null})}
        catch(err){
          if(!err.connectionLost)throw err;
          const saved=await api(url).catch(()=>null);
          if(!saved||saved.target!==id||saved.text!==request.text||!saved.hash)throw err;
        }
        f.partialNotes.delete(id);
      }catch(err){
        const savedRev=f.accepted.get(id)??priorRows.get(id);
        if(savedRev!=null)f.partialNotes.set(id,{rev:savedRev,hash:previous?.hash??null});
        throw err;
      }
    }
    for(const label of notices)notify(label);
    // The write itself was acknowledged. A failed refresh must not offer
    // to create the same task again, or paint the pre-save snapshot.
    try{await read(f)}
    catch(err){
      if(!err.connectionLost&&!(err.code>=500))throw err;
      f.awaitingRead=response?.version||state.version||1;
      f.stale=true;
      notify('已保存。暂时无法读取最新内容，连接恢复后请刷新。');
      return true;
    }
    // A successful drop and its undo can both finish while the editor is
    // holding the view open. Keep only this frame's acknowledged revisions
    // on those rows, so a newly opened editor does not inherit a stale rev.
    if(f.savedSlots.size){
      const current=new Map(state.slots.map(s=>[s.id,s.rev]));
      for(const model of [f.data,f.before])for(const row of model.slots){
        const key=f.alias.get(row.id)||row.id,receipt=f.savedSlots.get(key);
        if(receipt&&current.get(key)===receipt.rev&&row.date===receipt.day&&row.start===receipt.time)
          row.rev=receipt.rev;
      }
    }
    if(response?.version===state.version){
      rememberFollowups(followups,actions,results,originalFeedback,state);
      rememberConversions(f,before,after,bindings,results,priorRows);
      if(onCompleted&&visible(f)){
        const task=justCompleted(state,actions);
        if(task)onCompleted(task);
      }
      const own=new Map();
      for(const {id,rev} of [...state.items,...state.slots]){
        if(known.get(id)===priorRows.get(id)&&priorRows.get(id)!==rev){
          f.accepted.set(id,rev);
          own.set(id,rev);
        }
      }
      // The drawer may stay open after creating a follow-up. Its source and
      // the newly bound task must carry their own receipt into the next edit.
      if(own.size)for(const model of [f.data,f.before])for(const key of lists){
        if(key==='slots')continue;
        for(const row of model[key]){
          const id=f.alias.get(row.id)||row.id;
          if(own.has(id))row.rev=own.get(id);
        }
      }
    }
    return true;
  }
  function capture(f,owner){
    if(!f.hooks||f.painting||f.invalid)return;
    const next=take(f.data),before=f.before,timer=f.pendingTimer;
    f.pendingTimer=null;
    const date=selected(f);
    if(visible(f)){
      announceDay(f);
      if(date!==f.day)refreshCalendar(date).catch(e=>notify(e.message));
    }
    if(!timer&&equal(next,before)){
      // A dialog can postpone painting until after its own write succeeds.
      // Only a newer outside change should dismiss that write's undo action.
      if(f.stale||f.day!==date)paint(f,{external:f.stale&&
        (state.version!==f.writtenVersion||f.calendar!==calendarVersion)});
      return;
    }
    f.before=next;
    ++writing;++f.waiting;
    const sequence=f.sequence;
    queue=queue.then(async()=>{
      try{
        if(f.sequence===sequence){
          const written=await commit(f,before,next,timer);
          if(written&&owner){
            writeNotices.get(owner)?.();
            writeNotices.delete(owner);
          }
        }
      }catch(e){
        ++f.sequence;
        f.invalid=true;
        const message=e.message||'保存失败，请检查输入。';
        // Retrying this form can dismiss just its own error, never a newer notice.
        const dismiss=notify(message);
        if(typeof dismiss==='function'){
          if(owner)writeNotices.set(owner,dismiss);
          f.hooks?.onWriteFailure?.(dismiss,{before,next});
        }
        // A layout may have displayed optimistic “已撤销”. Replace it
        // whenever another edit prevents the rollback from being committed.
        f.hooks?.notify?.(message);
        try{await read()}catch{notify('暂时无法确认本机数据，请检查连接。')}
      }finally{
        --f.waiting;--writing;
        if(!f.waiting){
          const force=f.invalid;f.invalid=false;
          if(!f.scheduled)paint(f,{force});
        }
        if(!writing&&latest>state.version)update();
      }
    }).catch(e=>{notify(e.message);console.error(e)});
  }
  function schedule(f){
    if(!f.hooks||f.scheduled||f.painting||f.invalid)return;
    f.scheduled=true;
    queueMicrotask(()=>{
      f.scheduled=false;
      try{capture(f)}catch(e){notify(e.message)}
    });
  }
  // Opening a record replaces the workspace pane. Keep any unfinished
  // editor in that pane and the two project drawers' quick-add fields intact.
  function projectDraft(button){
    const draft=button.closest('dialog,#detail')?.querySelector('form[data-form=related] [name=title],form[data-form=ptask] [name=t]');
    if(draft?.value.trim())return '请先提交或清空待添加的项目任务。';
    const pane=document.getElementById('workspace-pane')?.contentDocument;
    if(pane&&(pane.querySelector('dialog[open] form,.inline-form,[contenteditable=true]:focus')||
       [...pane.querySelectorAll('textarea,input[name=title],input[name=quick],input[name=t]')]
         .some(el=>el.value.trim()&&el.value!==el.defaultValue)))return '其他页面还有未提交的输入，请先完成编辑。';
  }
// The execution log and follow-ups belong to the same work area as the
// ordinary records. The three editors share one version, across all layouts.
const homeKinds=new Set(['atlas','digest','daily']);
const homeViews = new Map();
// Lock just the commit, not the preceding flush. Both tabs can finish
// pending task saves before waiting for the extension's own write window.
function serialHomeChange(work){
 const locks=window.navigator?.locks;
 return locks?.request?locks.request('desk:home-write:'+workspace,work):work();
}
const blankExtension=()=>({execution:{currentId:'',byTask:{},orderByDay:{}},entries:[],matters:[]});
let extensionPack={version:'',workspaceVersion:-1,data:blankExtension()}, extensionLoading, extensionPending=0, extensionQueue=Promise.resolve(), handoff;
let extensionError='',dismissExtensionError;
// Counts respect the ordinary task page's visibility rules. A hidden
// prerequisite may still block progress, but its title is not exposed here.
const prerequisites=new WeakMap();
function nativeBlockerCount(id,completed,reopened){
 let index=prerequisites.get(state);
 if(!index){
   const map=new Map(state.items.map(i=>[i.id,i]));
   index={map,counts:nativeTaskBlockers({map,edges:state.edges},state.items)};
   prerequisites.set(state,index);
 }
 if(!completed&&!reopened)return index.counts.get(id)?.count||0;
 // Evaluate the prospective batch with the same visibility and dependency
 // rules. A hidden task cannot be treated as a completion in this table.
 const {visible}=fiveData(),task=visible.get(id);
 if(task?.kind!=='task')return 0;
 const map=new Map(index.map);
 for(const [ids,stage] of [[completed,'done'],[reopened,'open']])for(const key of ids||[]){
   const row=visible.get(key);
   if(row?.kind==='task')map.set(key,{...row,state:stage});
 }
 return nativeTaskBlockers({map,edges:state.edges},[{...task,state:'open'}]).get(id)?.count||0;
}
// Both homes use the same line parser. Keep original punctuation, numbering
// and spacing unless the author explicitly asks to remove list markers.
function splitNativeNames(text,clean=false){
 return String(text??'').split(/\r\n|[\r\n\u2028\u2029]/).map(raw=>{
   if(!clean)return raw;
   return raw.replace(/^\s*(?:[-+*•]\s+|\d+[.)]\s+)(?:\[[ xX]\]\s+)?/u,'')
     .replace(/^\s*\[[ xX]\]\s+/u,'');
 }).filter(name=>name.trim());
}
function extendNativeBatch(log,prior,{mode,unit,names,amount}){
 const batch=log.batch,named=mode==='named';
 if(!named&&mode!=='numbered')throw Error('请选择分项的创建方式。');
 if(!!batch!==!!prior||batch&&(batch.items.length!==prior.items.length||
    batch.items.some((r,i)=>r.id!==prior.items[i].id||r.state!==prior.items[i].state)||
    batch.unit!==prior.unit||batch.mode!==prior.mode)){
   throw Error('分项已有更新，输入已保留，请查看后再添加。');
 }
 if(batch&&named!==(batch.mode==='named'))throw Error('请按此任务已有的分项格式追加。');
 const start=batch?.items.length||0,measure=batch?.unit||(named?'项':String(unit||'').trim());
 const length=named?names?.length:amount;
 if(!measure||measure.length>8)throw Error('请填写计数单位，最多 8 个字。');
 if(named&&(!Array.isArray(names)||!length||names.some(n=>typeof n!=='string'||!n.trim())))
   throw Error('请至少写一个分项名称。');
 if(!Number.isInteger(length)||length<1||!named&&length>2000)throw Error('每次可生成 1 到 2000 项。');
 const added=Array.from({length},(_,i)=>({
   id:crypto.randomUUID(),label:named?names[i]:'第 '+(start+i+1)+' '+measure,state:'pending',note:''
 }));
 if(!batch){log.batch={mode,unit:measure,cursor:1,items:added};return}
 // Preserve existing notes, item IDs, the old mode (including absent mode),
 // and the continuation point. When only review items remain, keep them
 // flagged independently while resuming at the first newly actionable item.
 if(!batch.items.some(item=>item.state==='pending'))batch.cursor=start+1;
 log.batch.items=batch.items.concat(added);
}
// The queue position belongs to the day. This cursor belongs to one task.
// Older numbered runs have no mode field, and are never rewritten on read.
function nativePartsSnapshot(batch){
 const items=batch?.items;
 if(!Array.isArray(items)||!items.length)return null;
 const named=batch.mode==='named',unit=batch.unit||(named?'项':'份'),total=items.length;
 const cursor=Math.min(total,Math.max(1,Number(batch.cursor)||1));
 const label=i=>String(items[i]?.label||'').trim()||'第 '+(i+1)+' '+unit;
 const reviewIds=[],reviewLabels=[];
 let done=0,firstPending=-1;
 for(const [i,piece] of items.entries()){
   if(piece.state==='done')done++;
   else if(piece.state==='review'){reviewLabels.push(label(i));reviewIds.push(piece.id)}
   else if(firstPending===-1)firstPending=i;
 }
 const review=reviewIds.length,complete=done===total;
 const next=items[cursor-1]?.state==='pending'?cursor-1:firstPending;
 const reviewLabel=reviewLabels.slice(0,2).join('、')+(review>2?' 等':'');
 const summary=(named?'已完成 ':'已处理 ')+done+'/'+total+' '+unit+(review?' · '+review+' '+unit+'待复核':'');
 return {mode:named?'named':'numbered',named,unit,total,cursor,done,review,complete,summary,
    pending:total-done-review,reviewIds,reviewLabels,reviewLabel,
    currentId:items[cursor-1].id,currentLabel:label(cursor-1),
    nextId:next<0?'':items[next].id,nextLabel:next<0?'':label(next)};
}
function translateExtras(source,map){
  if(!map.size)return structuredClone(source);
  const key=k=>map.get(k)??k;
  const data=structuredClone(source);
  const log=data.execution;
  log.currentId=key(log.currentId);
  log.byTask=Object.fromEntries(Object.entries(log.byTask).map(([id,info])=>[key(id),info]));
  for(const [day,ids] of Object.entries(log.orderByDay))log.orderByDay[day]=ids.map(key);
  for(const m of data.matters){
    if(m.kind!=='matter'&&m.refId)m.refId=key(m.refId);
    if(m.projectId)m.projectId=key(m.projectId);
  }
  return data;
}
function checkedDetails(pack){
 const data=pack?.data,log=data?.execution;
 const record=value=>value&&typeof value==='object'&&!Array.isArray(value);
 if(pack?.workspace!==workspace||pack.example!==example||!Number.isSafeInteger(pack.workspaceVersion)||
    typeof pack.version!=='string'||!pack.version||typeof log?.currentId!=='string'||
    !record(log.byTask)||!record(log.orderByDay)||
    !Array.isArray(data.matters)||!Array.isArray(data.entries)){
   throw Error('跟进和分项数据与当前工作区不匹配，请刷新。');
 }
 return pack;
}
async function readDetails(){
 return checkedDetails(await api('/home-details'));
}
function publishExtras(pack,origin){
 if(pack.workspaceVersion<extensionPack.workspaceVersion)return;
 const changed=pack.version!==extensionPack.version||!!extensionError;
 extensionPack=pack;extensionError='';
 if(typeof dismissExtensionError==='function')dismissExtensionError();
 dismissExtensionError=undefined;
 if(changed)for(const [f,local] of homeViews)local.receive(f===origin);
}
async function loadExtras(){
 if(extensionLoading)return extensionLoading;
 extensionLoading=(async()=>{
   try{
     let pack=await readDetails();
     // A delayed read must not put a hidden task or an old checklist back
     // after this tab has already learned about a newer workspace version.
     if(pack.workspaceVersion<state.version)pack=await readDetails();
     if(pack.workspaceVersion<state.version)return false;
     publishExtras(pack);
     return true;
   }catch{
     if(!extensionError){
       extensionError='未能读取办理记录和分项。请刷新后重试。';
       dismissExtensionError=notify(extensionError);
       for(const local of homeViews.values())local.receive(false);
     }
     return false;
   }finally{extensionLoading=null}
 })();
 return extensionLoading;
}
async function saveDetails(request){
 const send=async()=>checkedDetails(await api('/home-details','PUT',request));
 try{return await send()}
 catch(error){
   if(!error.connectionLost)throw error;
   // Only replay after the version has advanced. The exact request ID and
   // base will then recover the receipt or reject, never repeat an edit.
   const latest=await readDetails();
   if(latest.workspaceVersion<=request.base)throw error;
   return send();
 }
}
function enterNative(f){
 const local=homeViews.get(f);
 if(!local||!visible(f)||!f.hooks)return;
 local.sync();
 if(!handoff||handoff.target!==local.kind||!local.attached)return;
 const next=handoff;handoff=null;
 if(f.doc.querySelector('dialog[open]')){notify('请先处理已打开的窗口。');return}
 if(next.day&&selected(f)!==next.day){
    f.painting=true;
    try{f.hooks.setDay(next.day);f.hooks.render({external:false});announceDay(f)}
    finally{f.painting=false}
 }
 local.focus(next.id,next.options);
}
function homeExtension(f,win){
 const kind=win.location.pathname.split('/').pop().replace(/\.html$/,'');
 if(!homeKinds.has(kind))return null;
 let ui=null,dirty=false,rev='',data=blankExtension();
 const reverse=()=>new Map([...f.alias].map(([alias,real])=>[real,alias]));
 const ns='home-v2:'+workspace+':'+kind+':';
 const draftCache=new Map(),draftKeys=new Set();
 // References in draft keys must survive the one-time conversion of a
 // newly created row's frame ID to the permanent workspace ID. Only the
 // reference component is translated; piece IDs and typed content are not.
 function storedKey(key){
   const parts=key.split(':');
   const at=['execution','names'].includes(parts[0])?1:
     parts[0]==='business'&&['task','piece','feedback','selected-piece'].includes(parts[1])?2:0;
   if(at&&f.alias.has(parts[at]))parts[at]=f.alias.get(parts[at]);
   return ns+parts.join(':')
 }
 function rekeyDrafts(){
   for(const k of draftKeys){
     const from=ns+k,to=storedKey(k);
     if(from===to)continue;
     if(draftCache.has(from)){draftCache.set(to,draftCache.get(from));draftCache.delete(from)}
     try{
       const value=sessionStorage.getItem(from);
       if(value!=null){
         if(sessionStorage.getItem(to)===null)sessionStorage.setItem(to,value);
         sessionStorage.removeItem(from);
       }
       draftKeys.delete(k)
     }catch{}
   }
 }
 const message=text=>f.hooks?.notify?f.hooks.notify(text):notify(text);
 function adopt(){
   data=translateExtras(extensionPack.data,reverse());rev=extensionPack.version;dirty=false;
 }
 // Keep the revision paired with the values displayed in each frame. While
 // someone is typing, an incoming refresh must not silently advance the
 // revision attached to their existing editor.
 const local={kind,rekeyDrafts,get attached(){return !!ui},
   forgetFeedback(ids){forgetFeedbackHistory(data,ids)},
   receive(own){
     if(own||!ui){adopt();return}
     dirty=true;
     if(visible(f)&&f.hooks)this.sync();
   },
   sync(force=false){
     if(!dirty||!ui)return;
     if(!force&&(dragging(f)||f.doc.querySelector('dialog[open],input:focus,textarea:focus,select:focus,[contenteditable=true]:focus')))return;
     adopt();ui.sync?.()
   },
   focus(id,options){ui?.focus?.(reverse().get(id)??id,options)}
 };
 homeViews.set(f,local);adopt();
 win.addEventListener('pagehide',()=>homeViews.delete(f),{once:true});
 win.addEventListener('focus',()=>{if(visible(f))local.sync()});
 function requireDetails(){
   if(rev&&!extensionError)return true;
   message(extensionError||'正在读取办理记录和分项，请稍后重试。');
   void loadExtras();
   return false;
 }
 function save(update){
   if(!requireDetails())return Promise.resolve(false);
   const sequence=f.sequence;
   ++extensionPending;
   const work=async()=>{
     try{
       await flush();
       if(f.invalid||sequence!==f.sequence||f.frame.contentDocument!==f.doc)throw Error('请先完成原任务的保存。');
       if(rev!==extensionPack.version){
         local.sync();
         throw Error('另一页面已更新。已保留本次输入，请查看最新内容后再保存。');
       }
       const next=structuredClone(data);
       if(update(next)===false)return false;
       const request={version:rev,data:translateExtras(next,f.alias),base:state.version,requestId:crypto.randomUUID()};
       const allowed=new Set(state.items.filter(visibleFeedback).map(row=>row.id));
       if(request.data.matters.some(m=>m.kind==='feedback'&&!allowed.has(m.refId)))
         throw Error('该反馈已不可用，未保存本次操作。');
       const pack=await serialHomeChange(()=>saveDetails(request));
       publishExtras(pack,f);
       try{await read(f)}catch{message('已保存。暂时无法读取最新内容，连接恢复后请刷新。')}
       return true
     }catch(error){
       if(error.code===409){
          try{await read()}catch{message('暂时无法读取最新记录，输入已保留。')}
          await loadExtras();
          local.sync();
       }
       message(error.message||'本次内容没有保存。');return false
     }finally{
       --extensionPending;
       if(!extensionPending&&extensionPack.workspaceVersion<state.version)void loadExtras();
     }
   };
   const result=extensionQueue.then(work,work);extensionQueue=result;return result;
 }
 return {
   get ready(){return !!rev&&!extensionError},get data(){return data},
   get error(){return extensionError},retry:loadExtras,
   uid:()=>crypto.randomUUID(),
   now(){
     const instant=new Date(),m=minuteInZone(instant);
     return workspaceDay(instant)+'T'+
      String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
   },
   draft(key,value){
      const path=storedKey(key);
      if(arguments.length>1){
        if(value==null)draftKeys.delete(key);else if(path===ns+key)draftKeys.add(key);
      }
      try{
       if(arguments.length===1)return draftCache.has(path)?draftCache.get(path):JSON.parse(sessionStorage.getItem(path)||'null');
       if(value==null)sessionStorage.removeItem(path);else sessionStorage.setItem(path,JSON.stringify(value));
       draftCache.delete(path);
      }catch{if(arguments.length===1)return draftCache.get(path)??null;draftCache.set(path,value)}
   },
   blockerCount(id){return nativeBlockerCount(f.alias.get(id)||id)},
   batch(id){return nativePartsSnapshot(data.execution.byTask[id]?.batch)},
   confirmFinish(t){
     if(!t||t.done)return true;
     if(!requireDetails())return false;
     if(dirty){local.sync();message('分项已有更新，请查看后再确认完成。');return false}
     const info=nativePartsSnapshot(data.execution.byTask[t.id]?.batch);
     if(!info||info.complete)return true;
     const pending=info.pending?info.pending+' '+info.unit+'未处理':'';
     const held=info.review?info.review+' '+info.unit+'待复核':'';
     const yes=win.confirm('还有 '+[pending,held].filter(Boolean).join('，')+'。仍要完成整个「'+t.title+'」吗？分项记录会保留。');
     if(yes)f.partApprovals.set(f.alias.get(t.id)||t.id,rev);
     return yes;
   },
   splitNames:splitNativeNames,extendBatch:extendNativeBatch,
   addNames(id,text){
     const prior=data.execution.byTask[id]?.batch,names=splitNativeNames(text);
     return save(next=>{
       const t=f.data.tasks.find(item=>item.id===id);
       if(!t||t.done||t.trashedAt||t.stage==='cancelled')throw Error('这项任务当前不能添加分项。');
       const log=next.execution.byTask[id]??={};
       extendNativeBatch(log,prior,{mode:'named',names});
     });
   },
   save,attach(view){ui=view;dirty=false;requestAnimationFrame(()=>enterNative(f))},
   async jump(target,id,day,options={}){
     if(!homeKinds.has(target)||!requireDetails())return;
     const sequence=f.sequence;
     await flush();await extensionQueue;
     if(!visible(f)||f.invalid||f.sequence!==sequence)return;
     // A piece ID is never a task alias. Looking at an exception must not
     // implicitly move the work cursor or mark any item complete.
     handoff={target,id:f.alias.get(id)||id,day,options:{
       openParts:options?.openParts===true,
       format:options?.format==='numbered'?'numbered':'',
       pieceId:typeof options?.pieceId==='string'?options.pieceId:''
     }};
     if(kind===target){enterNative(f);return}
     location.hash=target;
   }
 }
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden)update()});

// All eight layouts share acknowledgements. Five use the compact toolbar.
const fiveKinds=new Set(['tree','ledger','week','matrix','timeline']);
const fiveIndex=new WeakMap();
function fiveData(){
  if(fiveIndex.has(state))return fiveIndex.get(state);
  const visible=new Map(state.items.filter(it=>!it.archived&&!it.details.private&&
    !it.details.trashedAt&&['goal','plan','project','task'].includes(it.kind)).map(x=>[x.id,x]));
  const links=[],bySource=new Map(),blocked=new Map();
  for(const {role,src,dst} of state.edges||[]){
    if(role!=='supports')continue;
    const item=visible.get(src),target=visible.get(dst);
    if(!item||!target||item.state==='cancelled'||target.state==='cancelled'||item.parent===dst||
      item.kind==='goal'||target.kind!=='goal'&&!(target.kind==='plan'&&item.kind!=='plan'))continue;
    links.push({src,dst});
    if(!bySource.has(src))bySource.set(src,new Set());
    bySource.get(src).add(dst);
  }
  for(const item of visible.values()){
    if(item.kind!=='task'||!item.parent||!nativeBlockerCount(item.id))continue;
    blocked.set(item.parent,(blocked.get(item.parent)||0)+1);
  }
  const versions=new Map(state.items.filter(i=>!i.archived&&!i.details.private&&!i.details.trashedAt).map(i=>[i.id,i.rev]));
  for(const slot of state.slots)if(versions.has(slot.target))versions.set(slot.id,slot.rev);
  const data={visible,links,bySource,blocked,versions};
  fiveIndex.set(state,data);
  return data;
}
function fiveBridge(f,win){
  const kind=win.location.pathname.split('/').pop().replace(/\.html$/,'');
  const primary=homeKinds.has(kind);
  if(!primary&&!fiveKinds.has(kind))return {};
  if(!primary)win.document.documentElement.dataset.previewFive=kind;
  const real=ref=>f.alias.get(ref)??ref;
  const local=()=>{
    const back=new Map([...f.alias].map(([view,id])=>[id,view]));
    return id=>back.get(id)??id;
  };
  return {
    previewFive:!primary,
    blockerCount(ref,completedIds,reopenedIds){
      const ids=set=>set?new Set([...set].map(real)):null;
      return nativeBlockerCount(real(ref),ids(completedIds),ids(reopenedIds));
    },
    currentTimerId(){
      const id=currentTimer(state)?.target;
      return fiveData().visible.get(id)?.kind==='task'?local()(id):'';
    },
    originalDayIds(day){
      const baseline=state.baselines.find(row=>row.unit==='day'&&row.first===day);
      return baseline?baseline.targets.map(t=>t.id).filter(id=>fiveData().visible.get(id)?.kind==='task').map(local()):null;
    },
    recordedSeconds(ref){
      const id=real(ref);
      if(fiveData().visible.get(id)?.kind!=='task')return 0;
      let ms=0;
      for(const a of state.activities)if(a.target===id&&a.kind==='timer'&&a.end_at&&!a.private){
        const elapsed=Date.parse(a.end_at)-Date.parse(a.start_at);
        if(elapsed>0)ms+=elapsed;
      }
      return Math.floor(ms/1000);
    },
    currentRevision(ref){return fiveData().versions.get(real(ref))??null},
    // Compare only the visible path used by a project picker. Editing an
    // ancestor's description does not change the user's choice.
    currentProjectPath(ref){
      const {visible}=fiveData(),key=local(),path=[];
      let item=visible.get(real(ref));
      for(const expected of ['project','plan','goal']){
        if(item?.kind!==expected)break;
        const parent=visible.get(item.parent);
        path.push({id:key(item.id),title:item.title,missingParent:!!item.parent&&!parent});
        item=parent;
      }
      return path;
    },
    persistedId(ref){
      const id=real(ref);
      return fiveData().versions.has(id)?id:'';
    },
    // Creating metadata and saving a Markdown body use two existing
    // endpoints. Bind retries to this exact form, never to a title match.
    stageNewNote(form,values){
      const pending=f.noteForms.get(form);
      const id=pending&&f.alias.get(pending);
      if(id){
        const receipt=f.partialNotes.get(id);
        const existing=f.data.notes.find(n=>n.id===pending);
        const hash=state.bodies.find(b=>b.target===id)?.hash??null;
        const current=fiveData().versions.get(id);
        if(!receipt||!existing||receipt.rev!==current||receipt.hash!==hash){
          throw Error('笔记已在其他地方更改，保留了输入。请打开已建的笔记查看最新内容。');
        }
        return Object.assign(existing,values,{id:pending});
      }
      if(pending&&f.data.notes.some(n=>n.id===pending))throw Error('这份笔记正在保存，请稍后查看。');
      if(!values?.id||(!String(values.title||'').trim()&&!String(values.body||'').trim())){
        throw Error('请先填写笔记标题或正文。');
      }
      f.noteForms.set(form,values.id);
      f.data.notes.unshift(values);
      return values;
    },
    missingParent(ref){
      const {visible}=fiveData(),item=visible.get(real(ref));
      return Boolean(item?.parent&&!visible.has(item.parent));
    },
    supportLinks(){
      const key=local();
      return fiveData().links.map(({src,dst})=>({src:key(src),dst:key(dst)}));
    },
    deliveryInfo(ref){
      const data=fiveData(),id=real(ref),p=data.visible.get(id);
      if(p?.kind!=='project')return null;
      data.byProject??=previewProgress(state);
      const info=data.byProject.get(id);
      if(!info)return null;
      const key=local(),get=x=>data.visible.get(x);
      const ids=list=>list.filter(t=>get(t.id)).map(t=>key(t.id));
      const plan=get(p.parent),primary=plan?.kind==='plan'?plan.parent:null;
      const goals=new Map();
      for(const src of [p,plan]){
        if(!src||src.state==='cancelled')continue;
        for(const dest of data.bySource.get(src.id)||[]){
          const target=get(dest),goal=target?.kind==='plan'?get(target.parent):target;
          if(goal?.kind!=='goal'||goal.id===primary||goal.state==='cancelled')continue;
          goals.set(goal.id,{id:key(goal.id),title:goal.title});
        }
      }
      const blocked=data.blocked.get(id)||0;
      const ready=info.ready.filter(t=>!nativeBlockerCount(t.id));
      const status=ready.length===info.ready.length?info.status:
        ready.length?ready.length+' 项可推进':blocked+' 项等待前置';
      return {
        status,blocked,pendingIds:ids(info.pending),readyIds:ids(ready),pendingCount:info.pending.length,
        milestones:(p.details.milestones||[]).map(m=>({title:m.title,date:m.due||'',completed:!!m.completed})),
        supportGoals:[...goals.values()]
      };
    },
    // Repaint after the user has left a rejected dialog. Keep any draft
    // owned by the underlying table, and never redraw in the middle of a drag.
    refreshProjection(){
      if(!f.hooks||f.invalid||f.painting||f.waiting||f.awaitingRead||f.scheduled||
          dragging(f)||f.doc.querySelector('dialog[open]')||!equal(take(f.data),f.before))return false;
      paint(f,{force:true,external:true});
      return true;
    },
    // Repainting clears f.invalid. The sequence retains the failed result.
    async flush(owner){
      if(f.invalid||f.painting||!f.hooks)return false;
      const seq=f.sequence;
      capture(f,owner&&typeof owner==='object'?owner:undefined);
      await queue;
      return f.sequence===seq&&!f.invalid&&f.frame.contentDocument===f.doc;
    }
  };
}
// Moving or closing a task can also clear a project's designated next
// action. That choice belongs to the project and has its own revision.
function checkProjectEffects(actions,before){
  const touched=actions.filter(a=>a.op==='update'&&(Object.hasOwn(a,'parent')||a.archived)||
    a.op==='task-trash'||a.op==='task-stage'&&['done','cancelled'].includes(a.stage));
  if(!touched.length)return;
  const tasks=new Map(before.tasks.map(t=>[t.id,t]));
  const projects=new Map(before.projects.map(p=>[p.id,p]));
  const snapshot=fiveData().visible;
  for(const action of touched){
    const task=tasks.get(action.id);
    if(!task)continue;
    const moving=Object.hasOwn(action,'parent')&&action.parent!==task.projectId;
    for(const id of new Set([task.projectId,action.parent])){
      const saved=projects.get(id),current=snapshot.get(id);
      if(!saved||saved.rev==null||saved.rev===current?.rev)continue;
      if(moving||saved.nextId===task.id||current?.details.nextId===task.id)
        throw Error('项目或下一步已有变化。请重新查看项目归属和下一步后再保存。');
    }
  }
}
// Match the server's dependency rule before sending a change, including
// explicit completions of prerequisites earlier in this very batch.
function checkPredecessorsForEdit(actions){
  if(!actions.some(a=>a.op==='activity'&&a.type==='start'||a.op==='task-stage'&&['doing','done'].includes(a.stage)))return;
  const records=new Map(state.items.map(i=>[i.id,i]));
  for(const a of actions){
    const next=a.op==='task-stage'?a.stage:a.op==='state'?a.state:null;
    if(a.op==='activity'&&a.type==='start'||['doing','done'].includes(next)){
      const waiting=state.edges.filter(edge=>edge.src===a.id&&edge.role==='depends').map(edge=>records.get(edge.dst))
        .filter(t=>t&&!t.details?.trashedAt&&!['done','cancelled'].includes(t.state));
      if(waiting.length){
        const label=waiting.find(t=>!t.archived&&!t.details?.private);
        throw Error(label?'请先完成前置任务「'+label.title+'」':'还有 '+waiting.length+' 项未完成的前置任务，请先处理。');
      }
    }
    if(a.op==='task-trash')records.delete(a.id);
    else if(next&&records.has(a.id))records.set(a.id,{...records.get(a.id),state:next});
  }
}
// A dialog freezes its own display, but the owner may already have read
// another window's newer state. Inserting a slot normally validates the slot
// only. A preview also depends on its task's estimate and existing coverage.
function checkDeskSchedule(actions,before,acknowledged){
  const relevant=actions.filter(a=>['slot','commit','defer'].includes(a.op));
  if(!relevant.length)return;
  const allBySlot=new Map(state.slots.map(s=>[s.id,s.target]));
  const targets=new Set(relevant.map(a=>a.op==='slot'?a.target||allBySlot.get(a.id):a.id));
  const known=new Map([...before.projects,...before.tasks].filter(t=>targets.has(t.id)).map(t=>[t.id,t]));
  if(!known.size)return;
  const current=fiveData().visible;
  const oldRows=new Map(),liveRows=new Map();
  for(const b of before.slots){
    const target=b.taskId||b.target||b.sourceId;
    if(!b.google&&known.has(target)){
      const receipt=acknowledged.get(b.id);
      oldRows.set(b.id,{target,day:b.date,time:b.start,minutes:b.minutes,rev:b.rev,...receipt});
    }
  }
  for(const b of state.slots)if(known.has(b.target))liveRows.set(b.id,b);
  for(const [id,t] of known){
    const owner=current.get(id);
    if(t.rev==null||t.rev===owner?.rev)continue;
    // Moving a named interval uses its own revision. A concurrent title or
    // note edit cannot grant us the newer task revision, nor move the slot.
    if(owner?.kind==='task'&&t.stage===stageOf(owner)&&t.estimate===(owner.details.estimate||0)&&
       t.due===(owner.due||'')&&t.projectId===(owner.parent||'')&&
       relevant.every(a=>a.op==='slot'&&a.id&&!a.remove))continue;
    throw Error('关联任务或项目已有变化，本次未保存。请确认最新记录后再安排。');
  }
  const changed=oldRows.size!==liveRows.size||Array.from(oldRows).some(([id,old])=>{
    const fresh=liveRows.get(id);
    return !fresh||old.target!==fresh.target||old.time!==fresh.time||old.day!==fresh.day||
      old.minutes!==fresh.minutes||old.rev!=null&&fresh.rev!==old.rev;
  });
  if(changed)throw Error('已有时段发生变化，本次未保存。请查看最新安排后重试。');
}
async function checkPartCompletion(f,actions,after){
  const completed=actions.filter(a=>a.op==='task-stage'&&a.stage==='done'||a.op==='state'&&a.state==='done');
  const approvals=f.partApprovals;f.partApprovals=new Map();
  if(!completed.length)return;
  // A second window can create or edit a checklist after this frame opened.
  // No record is written until the native completion has been confirmed.
  if(extensionPending)throw Error('分项还在保存，请稍后再完成任务。');
  const fresh=await readDetails();
  publishExtras(fresh);
  const alerts=[];
  for(const a of completed){
    if(approvals.get(a.id)===fresh.version)continue;
    const t=after.tasks.find(x=>x.id===a.id);
    const parts=t&&nativePartsSnapshot(fresh.data.execution.byTask[a.id]?.batch);
    if(!parts||parts.complete)continue;
    const left=[parts.pending?parts.pending+' '+parts.unit+'未处理':'',
      parts.review?parts.review+' '+parts.unit+'待复核':''].filter(Boolean).join('，');
    alerts.push('「'+t.title+'」还有 '+left);
  }
  if(!alerts.length)return;
  const question=alerts.slice(0,4).join('\n')+
    (alerts.length>4?'\n另有 '+(alerts.length-4)+' 项任务也有未完分项。':'')+
    '\n仍要完成'+(alerts.length===1?'这项任务':'所选任务')+'吗？分项记录会保留。';
  if(!visible(f)||!f.frame.contentWindow.confirm(question))throw Error('已取消本次操作，任务和分项保持不变。');
}

  function mount(win){
    const frame=win.frameElement;
    if(!frame||!allowed(frame)||frame.contentWindow!==win||
        !win.location.pathname.endsWith('.html')||win.location.search!=='?desk=1')throw Error('无效的工作台窗口。');
    const f={frame,doc:win.document,alias:new Map(),accepted:new Map(),acceptedDays:new Map(),
      savedSlots:new Map(),followupReceipts:new Map(),conversions:new Map(),noteForms:new WeakMap(),partialNotes:new Map(),partApprovals:new Map(),
      sequence:0,waiting:0,day:state.today,version:state.version,calendar:calendarVersion};
    const d=f.data=projection(f);
    const id=ref=>f.alias.get(ref)||ref;
    async function openProject(button){
      const ref=button.dataset.openProject,sequence=f.sequence;
      const host=button.closest('dialog,#detail')||f.doc;
      const present=()=>visible(f)&&allowed(frame)&&frame.contentDocument===f.doc;
      if(!ref||!present()||f.openingProject)return;
      const warn=message=>{notify(message);f.hooks.notify?.(message)};
      const unavailable='该项目已不可用，请返回项目列表。';
      function canContinue(){
        if(!present())return false;
        if(host===f.doc&&f.doc.querySelector('dialog[open]'))return false;
        if(f.sequence!==sequence||f.invalid){
          warn('上次修改未确认。请检查当前内容后重试。');return false;
        }
        if(f.waiting){warn('正在保存新修改，请稍后重试。');return false}
        // A live update may replace a read-only panel's children. Follow
        // the same visible record, never a subsequently opened drawer.
        if(!button.isConnected||!button.getClientRects().length){
          const replacement=[...host.querySelectorAll('button[data-open-project]')].find(el=>
            el.dataset.openProject===ref&&el.getClientRects().length&&!el.form);
          if(!replacement)return false;
          button=replacement;
        }
        return button.dataset.openProject===ref;
      }
      if(!d.projects.some(p=>p.id===ref))return warn(unavailable);
      const draft=projectDraft(button);
      if(draft)return warn(draft);
      f.openingProject=true;
      const original=button;
      original.disabled=true;
      try{
        // Resolve a temporary ID only after its create command is accepted.
        capture(f);await queue;
        if(!canContinue())return;
        await read();
        if(!present())return;
        const target=id(ref),record=state.items.find(x=>x.id===target);
        if(record?.kind!=='project'||record.archived||record.details.private||record.details.trashedAt||
           !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(target)){
          return warn(unavailable);
        }
        if(!canContinue())return;
        const pending=projectDraft(button);
        if(pending)return warn(pending);
        f.hooks.closeProject();
        openPage('item/'+target);
      }catch(error){
        if(present())warn(error.message||'暂时无法打开完整项目，请重试。');
      }finally{original.disabled=false;f.openingProject=false}
    }
    const live={
      nativeEdition:homeExtension(f,win),
      ...fiveBridge(f,win),
      workspace,
      calendarChecked:day=>Boolean(google?.enabled&&google.mode==='live'&&day>=google.start&&day<google.end),
      now:minuteInZone,
      // A modal can keep its old data projection across midnight. Read the
      // workspace clock without refreshing the editor or changing its date.
      currentDay:()=>localDate.format(new Date()),
      changed:()=>schedule(f),
      timer(kind,taskId){
        if(!['start','stop'].includes(kind))return;
        f.pendingTimer={kind,id:taskId};schedule(f);
      },
      openAssistant:()=>openPage('assistant'),
      openFeedback:ref=>openPage('item/'+id(ref)),
      projectButton(ref,style){
        const button=f.doc.createElement('button');
        button.type='button';button.dataset.openProject=ref;button.className=style;
        button.textContent='查看完整项目';
        return button.outerHTML;
      },
      openPage,
      fullPage:!!openShortcut,
      attach(hooks){
        f.hooks=hooks;
        if(initialDay&&frame.classList.contains('show')){
          const changed=initialDay!==selected(f);
          if(changed)hooks.setDay?.(initialDay);
          initialDay='';
          if(changed)paint(f,{force:true});
        }
        f.day=selected(f);f.before=take(d);
        f.doc.addEventListener('click',event=>{
          const button=event.target.closest?.('button[data-open-project],button[data-full-page]');
          if(!button||button.form||!hooks.closeProject)return;
          event.preventDefault();event.stopPropagation();
          if(button.hasAttribute('data-full-page')){
            if(!openShortcut||!visible(f)||!button.closest('dialog[open]'))return;
            return openShortcut(button.dataset.fullPage,selected(f),hooks.closeShortcut||hooks.closeProject);
          }
          void openProject(button);
        },true);
        installAgendaNow(win,{data:d,day:()=>f.hooks?.agendaDay?.()||selected(f),now:minuteInZone,example});
        const active=currentTimer(state);
        if(active&&d.tasks.some(t=>t.id===active.target)){
          f.painting=true;f.timer=active.id;
          try{hooks.focus?.({id:active.target,startedAt:Date.parse(active.start_at)});hooks.render({external:true})}
          finally{f.painting=false;f.before=take(d)}
        }
        const releaseDrag=()=>{
          f.nativeDrag=null;
          if(f.stale)win.setTimeout(()=>schedule(f),0);
        };
        f.doc.addEventListener('dragstart',event=>{
          // A pointer drag may cancel the browser drag in a later listener.
          // Native dispatch can run a microtask before that listener, and a
          // cancelled dragstart never receives dragend.
          f.nativeDrag=event;
          win.setTimeout(()=>{
            if(f.nativeDrag===event&&event.defaultPrevented)releaseDrag();
          },0);
        },true);
        f.doc.addEventListener('dragend',releaseDrag,true);
        f.doc.addEventListener('drop',releaseDrag,true);
        win.addEventListener('blur',releaseDrag);
        for(const event of ['change','click','submit','drop','pointerup','pointercancel','keydown','focusout','close']){
          f.doc.addEventListener(event,()=>{win.setTimeout(()=>schedule(f),0)},true);
        }
        if(visible(f)){
          announceDay(f);
          refreshCalendar(selected(f)).catch(e=>notify(e.message));
        }
      }
    };
    Object.defineProperty(d,'live',{value:live});
    projectHelpers(d);
    frames.set(frame,f);
    win.addEventListener('pagehide',()=>{if(frames.get(frame)===f)frames.delete(frame)},{once:true});
    return d;
  }
  function foreground(){
    for(const f of homeViews.keys())if(visible(f))enterNative(f);
    for(const f of frames.values())if(visible(f)&&f.hooks){
      announceDay(f);
      schedule(f);
      if(calendarDate!==selected(f))refreshCalendar(selected(f)).catch(e=>notify(e.message));
    }
  }
  const flush=async()=>{
    for(const f of frames.values())if(f.hooks)capture(f);
    await queue;
  };
  async function reload(){
    if(releaseReady)return document.getElementById('desk-update')?.click();
    await flush();
    await extensionQueue;
    await read();
    if(releaseReady)return;
    const f=[...frames.values()].find(visible);
    if(f){
      homeViews.get(f)?.sync();
      const pending=pendingDraft(f.doc);
      // Reading the latest server state is safe while editing; replacing the
      // active form with that snapshot would both lose input and rebase it.
      const editor=f.doc.querySelector('dialog[open] form:not([data-progress-readonly]),.inline-form,[contenteditable=true]:focus');
      if(pending||editor){
        f.stale=true;
        f.hooks?.draftRefresh?.(projection(f));
        notify('已读取最新数据。未提交的输入已保留。');
      }else paint(f,{force:true});
      await refreshCalendar(selected(f),true);
    }
  }
  await session();await read();watch();
  window.addEventListener('desk:show-home',()=>{
    // Select the visible day before scheduling any follow-up redraw. The
    // return visit needs only one request, including a direct calendar link.
    calendarSync.check();foreground();update();
  });
  window.addEventListener('focus',()=>{foreground();update()});
  if(!example)bindCalendarSession(()=>state,()=>{
    calendarDate='';++calendarRequest;google=undefined;
    calendarSync.observed({mode:'hidden'});
    updateCalendar([],true);foreground();
  });
  window.addEventListener('beforeunload',event=>{
    if(!writing&&!extensionPending&&![...frames.values()].some(f=>pendingDraft(f.doc)))return;
    // The secondary workspace pane still owns its editor's native prompt.
    if(pendingDraft(document.getElementById('workspace-pane')?.contentDocument))return;
    event.preventDefault();event.returnValue='';
  });
  const localDate=new Intl.DateTimeFormat('sv-SE',{timeZone:state.zone,year:'numeric',month:'2-digit',day:'2-digit'});
  // A sample's date may be unrelated to the browser clock. Measure calendar
  // days from one fixed pair, never from a snapshot that has already advanced.
  const firstClockDay=localDate.format(new Date());
  const dateOffset=Date.parse(state.today)-Date.parse(firstClockDay);
  function workspaceDay(instant){
    const day=localDate.format(instant);
    return day===firstClockDay?state.today:new Date(Date.parse(day)+dateOffset).toISOString().slice(0,10);
  }
  setInterval(async()=>{
    if(document.hidden)return;
    if(!example&&localDate.format(new Date())!==state.today)await update();
    for(const f of frames.values()){
      if(!visible(f)||!f.hooks)continue;
      if(!writing&&!dragging(f)&&!(releaseReady&&hasDraft(f.doc))&&!f.doc.querySelector('dialog[open],input:focus,textarea:focus,select:focus,[contenteditable=true]:focus')){
        f.painting=true;
        try{f.hooks.render({external:false})}finally{f.painting=false}
      }
    }
    foreground();
  },60000);
  return {mount,reload,foreground,flush,ownsFrame:win=>frames.get(win.frameElement)?.doc===win.document};
}
