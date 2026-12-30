import {deskModel} from './desk-model.js';
import {buildDeskCommands} from './desk-commands.js';
import {bindCalendarSession,calendarTitles,readCalendar} from './google-calendar.js';
import {calendarAutoSync,sendWithRestoreCheck} from './calendar-sync.js';
import {apiRoot,isExample,sessionRejected,singleSession} from './desk-endpoint.js';
import {observeDesk} from './desk-events.js';
import {installAgendaNow} from './agenda-now.js';
import {justCompleted} from './project-progress.js';

const lists=['goals','plans','projects','tasks','slots','notes','feedback','books'];
const take=data=>JSON.parse(JSON.stringify(Object.fromEntries(lists.map(key=>[key,data[key]]))));
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const currentTimer=s=>s.activities.find(x=>x.kind==='timer'&&!x.end_at);
const validDay=value=>/^\d{4}-\d{2}-\d{2}$/.test(value);
const endStage=t=>t.done||['已取消','已作废','已完成','完成'].includes(t.state);
const queuedId=(value,results)=>/^\$\d+$/.test(value)?results[Number(value.slice(1))]?.id:value;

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
    '[data-id^="google:"],[data-v^="slot:google:"]';
  for(const el of f.doc.querySelectorAll(buttons)){
    const text=f.doc.createTreeWalker(el,4); // SHOW_TEXT
    for(let node=text.nextNode();node;node=text.nextNode()){
      if(labels.has(node.data.trim()))node.data=fallback;
    }
    for(const name of ['title','aria-label'])if(el.hasAttribute(name))el.setAttribute(name,fallback);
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
        'trashedAt','trash','pinnedAt','feedbackId','slotId','taskId','ref','link','undoFollowupId']){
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
    const res=await fetch(endpoint+path,{method,headers:{'Content-Type':'application/json','x-desk-token':csrf},
      signal:path.startsWith('/state?')?AbortSignal.timeout(10000):undefined,
      body:data?JSON.stringify(data):undefined}).catch(()=>{throw Error('连接中断，改动尚未确认。')});
    const result=await res.json();
    if(!res.ok&&retry&&sessionRejected(res.status,result)){await session();return api(path,method,data,false)}
    if(!res.ok)throw Object.assign(Error(result.error||'未能保存，请重试。'),{code:res.status,data:result});
    const version=res.headers?.get('X-Workbench-Version');
    if(version&&(path==='/events?once=1'||result.workspace===workspace&&!!result.example===example))checkRelease(version);
    return result;
  }
  const minuteInZone=()=>{
    const now=new Intl.DateTimeFormat('en-GB',{hourCycle:'h23',timeZone:state.zone,hour:'2-digit',minute:'2-digit'}).format(new Date());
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
  function hasDraft(doc){
    return !doc||doc.readyState!=='complete'||
      (doc.defaultView&&!doc.defaultView.dispatchEvent(new Event('desk:check-drafts',{cancelable:true})))||
      !!doc.querySelector('dialog[open],.inline-form,[contenteditable=true],input:focus,textarea:focus,select:focus,.completion-offer')||
      [...doc.querySelectorAll('textarea,input:not([type]),input[type=text],input[type=search],input[type=password]')]
        .some(el=>el.value!=='');
  }
  function reloadSafe(){
    return !writing&&!currentTimer(state)&&!state.pending?.length&&!hasDraft(document)&&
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
    if(f.waiting||f.scheduled||f.painting){f.stale=true;return}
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
      const changed=force||!equal(nextWithoutClock(next),f.before)||f.day!==day||f.timer!==timer?.id||d.today!==clockDay;
      if(changed){
        reconcile(d,next);
        if(f.timer!==timer?.id||force){
          f.hooks.focus?.(active?{id:active.id,startedAt:Date.parse(timer.start_at)}:null);
        }
        f.hooks.render({external});
        putDraft(f.doc,draft);
      }
      f.before=take(d);f.version=state.version;f.calendar=calendarVersion;
      f.accepted.clear();f.acceptedDays.clear();
      f.day=selected(f);f.timer=timer?.id;f.stale=false;
    }finally{f.painting=false}
  }
  function nextWithoutClock(model){return Object.fromEntries(lists.map(k=>[k,model[k]]))}
  function redraw(source){
    for(const f of frames.values()){
      try{paint(f,{external:source!==f})}catch(err){f.stale=true;notify('页面更新失败，请刷新。');console.error(err)}
    }
  }
  async function read(source){
    const fresh=await api('/state?desk=1');
    if(fresh.workspace!==workspace||!!fresh.example!==example)throw Error('工作区已变化，请刷新。');
    if(state&&fresh.version<state.version)return;
    const dayChanged=state?.today!==fresh.today;
    state=fresh;redraw(source);
    if(dayChanged)announceDay([...frames.values()].find(f=>f.hooks&&f.frame.classList.contains('show')));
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
  let calendarRequest=0;
  const calendarSync=calendarAutoSync({
    active:()=>!example&&!!shown()&&!['hidden','off','demo'].includes(google?.mode),
    load:()=>refreshCalendar(shown()?.hooks?.day?.()||state.today,true,true)
  });
  function updateCalendar(next,clearLabels=false){
    // Polling can discover a lost grant before another tab announces it.
    if(clearLabels)for(const frame of frames.values())clearCalendarLabels(frame);
    if(!equal(next,calendar)){calendar=next;++calendarVersion;redraw()}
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
  async function commit(f,prev,next,timer){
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
    const batch=buildDeskCommands(before,after,state,{start,stop});
    const {actions,bindings,bodies,notices}=batch;
    if(!actions.length&&!bodies.length){for(const label of notices)notify(label);return}
    const version=state.version;
    const undo=prepareSlotUndo(f,actions,after,state);
    const priorRows=new Map([...state.items,...state.slots].map(x=>[x.id,x.rev]));
    const known=new Map(lists.flatMap(key=>before[key].map(x=>[x.id,x.rev])));
    const send=batch=>api('/command','POST',{base:version,actions:batch,requestId:crypto.randomUUID()});
    const response=actions.length?await sendWithRestoreCheck(state,google,actions,send):null;
    f.undoSlot=undo&&response?{...undo,version:response.version}:null;
    const results=response?.result||[];
    for(const result of results)if(result?.id&&Number.isInteger(result.rev))f.accepted.set(result.id,result.rev);
    for(const [i,action] of actions.entries()){
      if(action.op==='slot'&&!action.remove&&results[i]?.id)f.accepted.set(results[i].id,(action.rev??0)+1);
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
      if(real)f.alias.set(key,real);
    }
    for(const request of bodies){
      const id=queuedId(request.id,results);
      const previous=state.bodies.find(b=>b.target===id);
      if(!id||previous&&!Object.hasOwn(state.noteBodies||{},id))throw Error('正文尚未载入，请在阅读与笔记里检查原文。');
      await api('/bodies/'+encodeURIComponent(id),'PUT',{text:request.text,hash:previous?.hash||null});
    }
    for(const label of notices)notify(label);
    await read(f);
    if(response?.version===state.version){
      if(onCompleted&&visible(f)){
        const task=justCompleted(state,actions);
        if(task)onCompleted(task);
      }
      for(const {id,rev} of [...state.items,...state.slots]){
        if(known.get(id)===priorRows.get(id)&&priorRows.get(id)!==rev)f.accepted.set(id,rev);
      }
    }
  }
  function capture(f){
    if(!f.hooks||f.painting||f.invalid)return;
    const next=take(f.data),before=f.before,timer=f.pendingTimer;
    f.pendingTimer=null;
    const date=selected(f);
    if(visible(f)){
      announceDay(f);
      if(date!==f.day)refreshCalendar(date).catch(e=>notify(e.message));
    }
    if(!timer&&equal(next,before)){
      if(f.stale||f.day!==date)paint(f,{external:f.stale});
      return;
    }
    f.before=next;
    ++writing;++f.waiting;
    const sequence=f.sequence;
    queue=queue.then(async()=>{
      try{
        if(f.sequence===sequence)await commit(f,before,next,timer);
      }catch(e){
        ++f.sequence;
        f.invalid=true;
        const message=e.message||'保存失败，请检查输入。';
        notify(message);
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
  function mount(win){
    const frame=win.frameElement;
    if(!frame||!allowed(frame)||frame.contentWindow!==win||
        !win.location.pathname.endsWith('.html')||win.location.search!=='?desk=1')throw Error('无效的工作台窗口。');
    const f={frame,doc:win.document,alias:new Map(),accepted:new Map(),acceptedDays:new Map(),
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
      workspace,
      calendarChecked:day=>Boolean(google?.enabled&&google.mode==='live'&&day>=google.start&&day<google.end),
      now:minuteInZone,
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
        installAgendaNow(win,{data:d,day:()=>selected(f),now:minuteInZone,example});
        const active=currentTimer(state);
        if(active&&d.tasks.some(t=>t.id===active.target)){
          f.painting=true;f.timer=active.id;
          try{hooks.focus?.({id:active.target,startedAt:Date.parse(active.start_at)});hooks.render({external:true})}
          finally{f.painting=false;f.before=take(d)}
        }
        f.doc.addEventListener('dragstart',e=>{
          f.nativeDrag=true;
          queueMicrotask(()=>{if(e.defaultPrevented)f.nativeDrag=false});
        },true);
        const releaseDrag=()=>{
          f.nativeDrag=false;
          if(f.stale)win.setTimeout(()=>schedule(f),0);
        };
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
    await read();
    if(releaseReady)return;
    const f=[...frames.values()].find(visible);
    if(f){paint(f,{force:true});await refreshCalendar(selected(f),true)}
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
    if(writing){event.preventDefault();event.returnValue=''}
  });
  const localDate=new Intl.DateTimeFormat('sv-SE',{timeZone:state.zone,year:'numeric',month:'2-digit',day:'2-digit'});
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
  return {mount,reload,foreground,flush};
}
