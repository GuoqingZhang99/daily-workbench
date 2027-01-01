// Sorting is a view preference. The native matrix and timeline continue to
// own tasks, project links, appointments, undo, and their own popup menus.
import {bindPointerDrag} from './drag-pointer.js';
import {addForBooking} from './tree-planner.js';
import {renderSchedulePicker,timeLanes,scheduleOptions,scheduleRange,scheduleWindow} from './schedule-picker.js';
import {rememberDraft,changedDraft,guardFormExit,draftVersions,saveDraft} from './dialog-draft.js';
import {previewStages,applyStage,stageAttributes,stageLabel} from './preview-stage.js';
import {isOpenTask,countsForProgress} from './dense.js';
const compareName=new Intl.Collator('zh-CN-u-co-pinyin',{numeric:true,sensitivity:'base'});
const stages=['待办','进行中','待澄清','暂缓','以后再做','已完成','已取消'];
const rank=t=>stages.indexOf(t.done?'已完成':t.state==='等待'?'待澄清':t.state);
const minutes=time=>Number(time.slice(0,2))*60+Number(time.slice(3));
const clock=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
const itemSelector='[data-mt-kind][draggable="true"]';

// Every appointment keeps its own row. Occupancy only counts busy time once.
export const busyMinutes=slots=>timeLanes(slots).busy;

// A personal task can appear on several plan, appointment and deadline days.
// Keep the same object in every view. Selecting a date must never move it.
export const taskDays=t=>t.dates?.length?t.dates:t.date?[t.date]:[];
export const onDay=(t,date)=>!!date&&taskDays(t).includes(date);
// Only day commitments count towards the plan. Keep deadline and slot rows
// available for rescheduling, including while a local day move awaits readback.
function plannedOn(t,date){
  if(t.planDate===date)return true;
  if(t.planFrom===date)return false;
  return t.dayPlans?.includes(date)??t.date===date;
}
export function dayPlan(tasks,date){
  const members=[],open=[],other=[];
  for(const t of tasks){
    if(!countsForProgress(t))continue;
    if(plannedOn(t,date)){
      members.push(t);
      if(isOpenTask(t))open.push(t);
    }else if(isOpenTask(t)&&onDay(t,date))other.push(t);
  }
  return {members,done:members.filter(t=>t.done).length,open,other};
}

// Live minutes can be one slot's length or a suggested 30-minute booking.
// The trial has no separate estimate field.
export const taskEstimate=t=>t.estimate??t.minutes??0;
export const estimateText=(t,unit=' 分')=>taskEstimate(t)?taskEstimate(t)+unit:'待估';
export function estimateTotal(tasks,format){
  let minutes=0,unknown=0;
  for(const t of tasks){
    const value=taskEstimate(t);
    if(value)minutes+=value;
    else unknown++;
  }
  const text=unknown?(minutes?format(minutes).trim()+' · '+unknown+' 项待估':'待估'):format(minutes);
  return {minutes,unknown,text};
}

export const dateFor=(t,date)=>t.planDate??(onDay(t,date)?date:t.date||taskDays(t)[0]||'');
export function setPlanDate(t,from,to){
  if(from===to)return;
  // A second change can arrive before the first transaction is read back.
  // Preserve the original source day and every unrelated plan/deadline.
  if(Array.isArray(t.dates)){
    t.planFrom??=from;
    t.planDate=to;
    t.dates=[...new Set([...t.dates.filter(day=>day!==from||day===t.due),to])].sort();
  }
  t.date=to;
}
export const byRecent=(a,b)=>(b.date||'').localeCompare(a.date||'');
export const readPercent=b=>b.pages>0?Math.min(100,100*b.page/b.pages):0;

// A save can add a revision, normalized labels or other derived fields.
// Reverse only this gesture's changes; never replace a fresh projection.
export function liveUndo(d,before,render,notify){
  const edits=[];
  for(const [kind,rows] of Object.entries(before)){
    const prior=new Map(rows.map(x=>[x.id,x]));
    for(const item of d[kind]){
      const old=prior.get(item.id);
      if(!old){edits.push({kind,id:item.id,created:true,title:item.title});continue}
      prior.delete(item.id);
      const fields=Object.keys(old).filter(key=>JSON.stringify(item[key])!==JSON.stringify(old[key]));
      if(fields.length)edits.push({kind,id:item.id,old,fields,from:item.planFrom,to:item.planDate});
    }
    for(const old of prior.values())edits.push({kind,id:old.id,old,removed:true});
  }
  // Match only a newly-created one-to-one response. Ordinary deletion never
  // breaks a relationship or changes the previous feedback decision.
  const newTasks=new Set(edits.filter(e=>e.kind==='tasks'&&e.created).map(e=>e.id));
  for(const edit of edits){
    if(edit.kind==='slots'&&edit.old?.target&&!edit.old.taskId){
      const taskId=d.slots.find(s=>s.id===edit.id)?.taskId;
      if(newTasks.has(taskId))edit.convertedTask=taskId;
    }
    if(edit.kind!=='feedback'||!edit.old||edit.old.taskId||edit.old.link||edit.old.taskIds?.length)continue;
    const taskId=d.feedback.find(f=>f.id===edit.id)?.taskId;
    if(newTasks.has(taskId))edit.followup=taskId;
  }
  // Read versions after the initial write has been acknowledged, not on undo.
  // A second window may since have replaced the slot or edited the new task.
  const revision=id=>d.live?.currentRevision?.(id);
  const saved=Promise.resolve(d.live?.flush?.()).then(ok=>{
    if(ok===false)return false;
    for(const edit of edits)edit.savedRevision=revision(edit.id);
    return true;
  });
  return async()=>{
    if(!await saved||await d.live?.flush?.()===false)return notify('保存未成功，不能撤销。');
    const actions=[];
    for(const {kind,id,old,created,removed,fields,from,to,title,followup,convertedTask,savedRevision} of edits){
      const rows=d[kind],current=rows.find(x=>x.id===id);
      if((removed?current:!current)||revision(id)!==savedRevision)return notify('内容已更新，无法撤销旧操作。');
      if(convertedTask&&current.taskId!==convertedTask)return notify('时段关联已变化，未撤销。');
      if(followup&&(current.taskId!==followup||current.status!=='跟进中'||current.taskIds?.some(id=>id!==followup)))
        return notify('反馈或跟进关系已更新，未撤销。');
      if(created){
        if(!['tasks','slots'].includes(kind))return notify('请到侧栏详情中归档这条记录。');
        if(current.title!==title)return notify('记录已修改，未撤销。');
        actions.push(()=>rows.splice(rows.indexOf(current),1));
      }else if(removed)actions.push(()=>rows.push(old));
      else actions.push(()=>{
        for(const key of fields)current[key]=old[key];
        if(convertedTask)Object.assign(current,old,{undoConversionId:convertedTask});
        if(followup)Object.assign(current,{taskId:'',link:'',taskIds:[],status:old.status,
          resolved:!!old.resolved,undoFollowupId:followup});
        if(kind==='tasks'&&to&&from!==to){
          current.planFrom=old.dayPlans?.includes(to)?'':to;
          current.planDate=old.dayPlans?.includes(from)?from:'';
        }
      });
    }
    for(const apply of actions)apply();
    d.sync();render();
    if(await d.live?.flush?.()===false)return notify('记录已变化，未撤销。');
    return true;
  };
}

// Group unassigned projects in the same list without inventing parent IDs.
export function projectGroups(d){
  const planIds=new Set(d.plans.map(p=>p.id));
  const goalIds=new Set(d.goals.map(g=>g.id));
  const plans=d.plans.map(plan=>({...plan,projects:d.projects.filter(p=>p.planId===plan.id)}));
  const loose=d.projects.filter(p=>!planIds.has(p.planId));
  if(loose.length)plans.push({title:'未关联规划',projects:loose});
  const groups=d.goals.map(goal=>({...goal,plans:plans.filter(p=>p.goalId===goal.id)}));
  const unattached=plans.filter(p=>!goalIds.has(p.goalId));
  if(unattached.length)groups.push({title:'未关联目标',plans:unattached});
  return groups;
}

// Some native pickers send a change after Escape without ever delivering
// the key to the page. Keep the original select, labels and validation, but
// browse a temporary list for fields that write immediately on change.
function bindInstantChoices(){
  const selector='select[data-instant-choice]:enabled';
  let picker;
  function open(field){
    // A manual popover has no reliable hit area outside its own box.
    // Keep the outside click in this layer, above the drawer's backdrop.
    const layer=document.createElement('div'),list=document.createElement('div');
    layer.className='mt-choice-overlay';layer.popover='manual';layer.dataset.pressShield='';layer.append(list);
    // Mobile Chromium can snap a tap on the outside margin to an option.
    let touch;
    layer.addEventListener('pointerdown',event=>{
      touch=event.pointerType==='touch'&&document.elementFromPoint(event.clientX,event.clientY);
      // Disabled buttons can blur the list without ever delivering a click.
      if(event.target.matches(':disabled'))event.preventDefault();
    },true);
    list.className='mt-choice-list';
    list.setAttribute('role','listbox');
    list.setAttribute('aria-label',field.getAttribute('aria-label')||field.labels?.[0]?.firstChild?.textContent?.trim()||'选择');
    const buttons=[];
    for(const option of field.options){
      if(option.hidden)continue;
      const row=document.createElement('button');
      row.type='button';row.tabIndex=-1;row.textContent=option.label;
      row.setAttribute('role','option');row.setAttribute('aria-selected',String(option.selected));
      row.disabled=option.matches(':disabled');
      if(!row.disabled)buttons.push(row);
      row.onclick=event=>{
        close();
        if(event.detail&&touch&&!row.contains(touch))return;
        if(!field.isConnected||!field.matches(selector)||!field.contains(option)||option.selected||option.matches(':disabled'))return;
        field.selectedIndex=option.index;
        field.dispatchEvent(new Event('change',{bubbles:true}));
      };
      list.append(row);
    }
    if(!buttons.length)return;
    const abort=new AbortController(),capture={capture:true,signal:abort.signal};
    function close(refocus=true){
      if(abort.signal.aborted)return;
      abort.abort();observer.disconnect();picker=null;
      field.removeAttribute('aria-expanded');layer.remove();
      if(refocus&&field.isConnected)field.focus({preventScroll:true});
    }
    const observer=new MutationObserver(()=>{if(!field.isConnected)close(false)});
    observer.observe(document.body,{childList:true,subtree:true});
    function place(){
      const rect=field.getBoundingClientRect(),above=rect.top-12,below=innerHeight-rect.bottom-12;
      const up=above>below&&below<Math.min(320,list.childElementCount*38+10);
      const width=Math.min(innerWidth-16,Math.max(208,rect.width));
      Object.assign(list.style,{width:width+'px',left:Math.max(8,Math.min(rect.left,innerWidth-width-8))+'px',
        maxHeight:Math.max(1,Math.min(320,up?above:below))+'px',
        top:up?'auto':rect.bottom+4+'px',bottom:up?innerHeight-rect.top+4+'px':'auto'});
    }
    (field.closest('dialog[open]')||document.body).append(layer);
    layer.showPopover();place();field.setAttribute('aria-expanded','true');
    let index=Math.max(0,buttons.findIndex(b=>b.getAttribute('aria-selected')==='true'));
    function focus(i){
      index=Math.max(0,Math.min(i,buttons.length-1));
      const row=buttons[index];row.focus({preventScroll:true});
      if(row.offsetTop<list.scrollTop)list.scrollTop=row.offsetTop;
      if(row.offsetTop+row.offsetHeight>list.scrollTop+list.clientHeight)
        list.scrollTop=row.offsetTop+row.offsetHeight-list.clientHeight;
    }
    let typed='',last=0;
    function browse(key){
      const page=Math.max(1,Math.floor(list.clientHeight/buttons[index].offsetHeight)-1);
      const next={ArrowDown:index+1,ArrowRight:index+1,ArrowUp:index-1,ArrowLeft:index-1,
        Home:0,End:buttons.length-1,PageDown:index+page,PageUp:index-page};
      if(Object.hasOwn(next,key))return focus(next[key]);
      if(key.length!==1||key===' ')return;
      const time=performance.now();typed=(time-last<700?typed:'')+key.toLowerCase();last=time;
      const match=buttons.findIndex(b=>b.textContent.trim().toLowerCase().startsWith(typed));
      if(match>=0)focus(match);
    }
    picker={list,close,browse,choose:()=>buttons[index].click()};
    // The list border and padding share the backdrop's dismissal path.
    // Keep focus here until click so the repeat guard sees the closing layer.
    layer.addEventListener('mousedown',e=>{if(e.target===layer||e.target===list)e.preventDefault()});
    layer.addEventListener('click',e=>{e.stopPropagation();if(e.target===layer||e.target===list)close()});
    field.closest('dialog')?.addEventListener('close',()=>close(false),capture);
    window.addEventListener('resize',()=>close(),capture);
    document.addEventListener('scroll',e=>{if(!layer.contains(e.target))place()},capture);
    document.addEventListener('focusin',e=>{if(!list.contains(e.target))close(false)},capture);
    focus(index);
  }
  document.addEventListener('mousedown',e=>{
    if(e.button===0&&e.target.matches(selector))e.preventDefault();
  },true);
  document.addEventListener('click',e=>{
    if(!e.target.matches(selector))return;
    e.preventDefault();e.stopImmediatePropagation();picker?.close(false);open(e.target);
  },true);
  document.addEventListener('keydown',e=>{
    if(e.defaultPrevented||e.isComposing||e.ctrlKey||e.metaKey)return;
    const key=e.key;
    if(picker?.list.contains(e.target)){
      if(key==='Tab')return picker.close();
      e.preventDefault();e.stopImmediatePropagation();
      if(key==='Escape'||key==='F4'||e.altKey&&key==='ArrowUp')picker.close();
      else if(key==='Enter'||key===' '){if(!e.repeat)picker.choose()}
      else picker.browse(key);
    }else if(e.target.matches(selector)&&(key.length===1||
      ['F4','Enter','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End','PageUp','PageDown'].includes(key))){
      e.preventDefault();e.stopImmediatePropagation();
      if(e.repeat&&(key==='Enter'||key===' '))return;
      open(e.target);if(!e.altKey)picker?.browse(key);
    }
  },true);
}

export function createOps({d,day,root,render,mutate,toast,slotIssue,esc,transfer,transferDay,markers,updateMarker,endFocus,singleTaskSlot=false,sorted}){
  bindInstantChoices();
  const orders=new Map();
  let sort='default',sequence=0;
  const get=(type,id)=>d[type]?.find(item=>item.id===id);
  const orderKey=type=>type==='tasks'?type+day():type;
  function order(kind,list){
    const positions=orders.get(orderKey(kind)),result=[...list];
    if(positions)result.sort((a,b)=>(positions.get(a.id)??Infinity)-(positions.get(b.id)??Infinity));
    if(kind!=='tasks'||sort==='default')return result;
    const sign=sort.endsWith('-desc')?-1:1;
    if(sort.startsWith('state'))return result.sort((a,b)=>sign*(rank(a)-rank(b)));
    return result.sort((a,b)=>{
      const x=d.project(a.projectId),y=d.project(b.projectId);
      if(!x||!y)return Number(!x)-Number(!y);
      return sign*compareName.compare(x.title,y.title);
    });
  }
  function control(){
    const options={default:'排序',project:'项目 ↑','project-desc':'项目 ↓',state:'状态 ↑','state-desc':'状态 ↓'};
    return `<select data-mt-sort aria-label="任务排序" title="组内排序，保持日程与项目归属不变" class="mt-sort${sort==='default'?'':' picked'}">${Object.entries(options).map(([key,label])=>`<option value="${key}" ${key===sort?'selected':''}>${label}</option>`).join('')}</select>`;
  }
  // A shortcut reads this frame's current model and order. Its rows dispatch
  // the template's normal detail commands, without changing the main view.
  function shortcut(view,{actions,button,taskInfo,progress}){
    const date=day(),project=x=>d.project(x.projectId)?.title;
    const visible=x=>!x.trashedAt&&!x.private;
    const row=(kind,x,info,extra='')=>button(kind,x.id,
      `<strong>${esc(x.title)}</strong><small>${esc(info)}</small>${extra}`);
    const taskRow=t=>row('task',t,`${stageLabel(t)} · ${taskInfo(t)} · ${project(t)||'独立任务'}`);
    const group=(title,items,format)=>items.length?
      `<h3>${esc(title)} · ${items.length}</h3>${items.map(format).join('')}`:'';
    let content='';
    if(view==='tasks'){
      const all=order('tasks',d.tasks.filter(visible));
      const current=t=>isOpenTask(t)&&onDay(t,date);
      content=group(date+' 待办',all.filter(current),taskRow)+
        group('其他待办',all.filter(t=>isOpenTask(t)&&!current(t)),taskRow)+
        group('已结束',all.filter(t=>!isOpenTask(t)),taskRow);
    }else if(view==='projects'){
      content=order('projects',d.projects.filter(visible)).map(p=>
        row('project',p,`${p.total?p.done+'/'+p.total:'未拆分'} · 下一步　${p.next?.trim()||'尚未指定'}`,progress(p))).join('');
    }else if(view==='calendar'){
      const slots=d.slots.filter(s=>visible(s)&&s.date===date&&(!s.taskId||countsForProgress(get('tasks',s.taskId))))
        .sort((a,b)=>a.start.localeCompare(b.start));
      const pending=d.tasks.filter(t=>isOpenTask(t)&&onDay(t,date)&&!slots.some(s=>s.taskId===t.id));
      content=group(date+' 日程',slots,s=>row('slot',s,`${s.start} 至 ${s.end}${s.google?(d.live?' · 日历，只读':' · 模拟日历，只读'):''}`))+
        group('未排时段',order('tasks',pending),taskRow);
    }else{
      const notes=d.notes.filter(visible).sort(byRecent);
      content=order('notes',notes).map(n=>row('note',n,[n.date,project(n)].filter(Boolean).join(' · '))).join('');
    }
    return `<div class="mt-shortcuts"><div class="mt-actions">${actions}</div>${content||'<p class="empty">暂无记录</p>'}</div>`;
  }
  const attributes=(kind,id,group='')=>({'draggable':'true','data-mt-kind':kind,'data-mt-id':id,'data-mt-group':group});
  const attr=(kind,id,group='')=>Object.entries(attributes(kind,id,group)).map(([k,v])=>k+'="'+esc(v)+'"').join(' ');
  const editable=s=>!s.google&&!s.done&&!s.private&&(!s.taskId||isOpenTask(get('tasks',s.taskId)));
  const slotAttr=s=>`data-mt-slot="${esc(s.id)}" ${editable(s)?attr('slots',s.id):'data-mt-locked'}`;
  const grip=(name,slot=false)=>`<span class="mt-grip" data-drag-grip aria-hidden="true" title="拖动${esc(name)}${slot?'调整时段，Alt + Enter 编辑':'调整顺序，Alt + ↑ ↓ 移动'}"></span>`;
  const slotGrip=s=>editable(s)?grip(s.title,true):'';
  function setSort(e){
    if(!e.target.matches('[data-mt-sort]'))return;
    sort=e.target.value;
    render();root.querySelector('[data-mt-sort]')?.focus({preventScroll:true});
  }
  root.addEventListener('change',setSort);
  function peers(el){
    return [...el.parentElement.children].filter(x=>x.dataset.mtKind===el.dataset.mtKind&&x.dataset.mtGroup===el.dataset.mtGroup);
  }
  function move(el,dest,after){
    const type=el.dataset.mtKind,key=orderKey(type);
    const ids=peers(el).map(x=>x.dataset.mtId);
    if(!ids.includes(dest.dataset.mtId)||dest===el)return;
    ids.splice(ids.indexOf(el.dataset.mtId),1);
    ids.splice(ids.indexOf(dest.dataset.mtId)+Number(after),0,el.dataset.mtId);
    const previous=[...(orders.get(key)?.keys()||[])];
    const existing=new Set(previous);
    const all=previous.concat(ids.filter(id=>!existing.has(id))),affected=new Set(ids);
    let i=0;
    const merged=all.map(id=>affected.has(id)?ids[i++]:id);
    orders.set(key,new Map(merged.map((id,index)=>[id,index])));
    const previousSort=sort;
    if(type==='tasks')sort='default';
    const restoreSort=sorted?.(type);
    render();
    toast('已调整顺序',()=>{
      orders.set(key,new Map(previous.map((id,index)=>[id,index])));
      if(type==='tasks')sort=previousSort;
      restoreSort?.();
      render();
    });
  }
  function source(el,chosen){
    if(!el)return null;
    const {mtKind:kind,mtId:id}=el.dataset;
    const item=get(kind,id);
    if(!item||item.done===true||item.google||item.resolved||item.private||item.archived||item.trashedAt||item.status==='已处理')return null;
    const taskId=kind==='tasks'?id:kind==='slots'?item.taskId:kind==='feedback'?item.taskId||item.link:null;
    const task=taskId?get('tasks',taskId):null;
    if(taskId&&!isOpenTask(task))return null;
    // Some previews keep one date/time pair on the task. Others keep the
    // original plan and allow one or more independent blocks per day.
    const date=day(),allDates=!d.live&&(kind==='feedback'||(task&&singleTaskSlot));
    const matches=kind==='slots'?[item]:d.slots.filter(s=>(allDates||s.date===date)&&(
      task?s.taskId===task.id:s.sourceKind===kind&&s.sourceId===id));
    const booked=matches.filter(editable);
    if((matches.length&&!booked.length)||(chosen&&!booked.includes(chosen)))return null;
    const slot=chosen||(booked.length===1?booked[0]:null);
    const length=slot?minutes(slot.end)-minutes(slot.start):task?.minutes||30;
    return {el,kind,item,task,slot,length,date,booked};
  }
  const otherSlots=data=>d.slots.filter(s=>s.date===data.date&&s!==data.slot&&(
    !s.taskId||countsForProgress(get('tasks',s.taskId))));
  function suggestions(data){
    return {...scheduleRange(scheduleWindow(d),data.date,d.today,d.live?.now()??0),
      minutes:data.length,slots:otherSlots(data),omit:data.slot?.date===data.date?data.slot.start:null};
  }
  function available(data,start){
    const {starts}=scheduleOptions({...suggestions(data),at:start});
    return starts.filter(n=>!slotIssue(data.date,clock(n),data.length,data.slot?.id))
      .sort((a,b)=>Math.abs(a-start)-Math.abs(b-start))[0];
  }
  function initial(data,anchor,after){
    const events=otherSlots(data);
    const start=anchor?(after?minutes(anchor.end):minutes(anchor.start)-data.length):
      events.length?Math.max(...events.map(s=>minutes(s.end))):540;
    return Math.max(0,Math.min(1440-data.length,start));
  }
  const sheet=document.createElement('dialog');
  sheet.className='mt-sheet';sheet.setAttribute('aria-labelledby','mt-heading');
  document.body.append(sheet);
  guardFormExit(sheet,el=>el.closest('[data-cancel]'));
  sheet.addEventListener('keydown',e=>e.stopPropagation());
  sheet.addEventListener('click',e=>e.stopPropagation());
  function arrange(data,anchor,after,findGap=false){
    if(data.kind==='feedback')sheet.dataset.feedbackSource=data.item.id;
    else delete sheet.dataset.feedbackSource;
    if(data.slot||data.booked.length<2){
      const at=initial(data,anchor,after);
      const {from,until}=suggestions(data);
      const chosen=findGap||!anchor||at<from||at+data.length>until?available(data,at):at;
      return propose(data,chosen);
    }
    sheet.innerHTML=`<form>
      <header><h2 id="mt-heading">选择要移动的时段</h2><button type="button" data-cancel aria-label="关闭">×</button></header>
      <h3>${esc(data.task?.title||data.item.title)}</h3>
      <p>仅移动选中的一段，其他安排保留。</p>
      <label>原时段 <select name="oldSlot" required><option value="">选择一段</option>
        ${data.booked.map(s=>`<option value="${esc(s.id)}">${esc(s.date)} ${esc(s.start)} – ${esc(s.end)}</option>`).join('')}
      </select></label>
      <footer><button type="button" data-cancel>取消</button><button type="submit">预览新时间</button></footer>
    </form>`;
    const form=sheet.querySelector('form');
    form.onclick=e=>{if(e.target.closest('[data-cancel]'))sheet.close()};
    form.onsubmit=e=>{
      e.preventDefault();e.stopPropagation();
      const selected=data.booked.find(s=>s.id===form.elements.oldSlot.value);
      const next=selected&&source(data.el,selected);
      sheet.close();
      if(!next||next.item!==data.item||next.date!==data.date)return toast('日程已变化，请重新选择');
      arrange(next,anchor,after,findGap);
    };
    sheet.showModal();form.elements.oldSlot.focus();
  }
  function propose(data,at){
    const {item,kind,slot,length,date}=data;
    const unchanged=draftVersions(d,item,data.task,slot);
    const track=kind==='feedback'&&!data.task;
    const unestimated=!slot&&data.task&&!taskEstimate(data.task);
    const syncPlan=!d.live&&singleTaskSlot&&data.task&&!d.slots.some(s=>s.taskId===data.task.id&&s!==slot);
    const movePlan=syncPlan&&data.task.date!==date;
    sheet.innerHTML=`<form>
      <header><h2 id="mt-heading">${slot?'调整日程':track?'安排跟进':'加入日程'}</h2><button type="button" data-cancel aria-label="关闭">×</button></header>
      <h3>${esc(data.task?.title||item.title)}</h3>
      <p>${slot?'原时段 '+esc(slot.date)+' '+esc(slot.start)+' – '+esc(slot.end):track?'将创建并关联跟进任务':unestimated?'任务待估，暂按 '+length+' 分钟预览':'新建 '+length+' 分钟时段'}。截止日期保留。</p>
      ${movePlan?`<p>任务计划日也将从 ${esc(data.task.date||'未安排')} 改为 ${esc(date)}。</p>`:''}
      ${track?`<label>跟进任务<input name="title" required maxlength="180" value="${esc('跟进 · '+item.title)}"></label>`:''}
      <div class="mt-inputs sp-fields"><label>日期<input name="date" type="date" readonly value="${date}"></label>
        <label>开始<input name="time" type="time" value="${at==null?'':clock(at)}" required></label></div>
      <div class="mt-result" aria-live="polite"></div>
      <footer><button type="button" data-cancel>取消</button><button type="submit">${slot?'保存调整':'确认安排'}</button></footer>
    </form>`;
    const form=sheet.querySelector('form'),time=form.elements.time;
    function preview(){
      const start=time.value,end=start?minutes(start)+length:0;
      const error=!start?'请填写开始时间':slot?.date===date&&start===slot.start?'请更改开始时间。':slotIssue(date,start,length,slot?.id);
      const fit=error?available(data,minutes(start||'09:00')):undefined;
      const box=form.querySelector('.mt-result');
      renderSchedulePicker(time,box,suggestions(data));
      box.innerHTML=`<b>${start?start+' – '+clock(end):'时间待定'}</b>
        <span>${esc(error||'可用时段')}</span>
        ${fit===undefined?'':`<button type="button" data-fit="${clock(fit)}">改到 ${clock(fit)} 的空档</button>`}`;
      form.querySelector('[type=submit]').disabled=!!error;
      box.classList.toggle('bad',!!error);
      return !error;
    }
    form.oninput=preview;
    form.onclick=e=>{
      const b=e.target.closest('button');
      if(b?.hasAttribute('data-cancel'))sheet.close();
      if(b?.dataset.fit){time.value=b.dataset.fit;preview()}
    };
    form.onsubmit=async e=>{
      e.preventDefault();e.stopPropagation();
      if(!preview())return;
      const follow=form.elements.title?.value.trim();
      if(track&&!follow){form.elements.title.focus();return}
      const start=time.value,end=clock(minutes(start)+length);
      const current=()=>{
        const next=source(data.el,slot);
        return unchanged()&&next&&next.item===item&&next.task===data.task&&next.date===date&&next.slot===slot&&
          next.booked.length===data.booked.length;
      };
      const saved=await saveDraft(d,form,current,()=>{
        const result=mutate((slot?'已调整到 ':'已安排在 ')+start,()=>{
          let t=data.task;
          if(track)t=addForBooking(d,follow,item.projectId||'',date);
          if(kind==='feedback'){item.taskId=t.id;item.status='跟进中'}
          const event=slot||{id:d.live?crypto.randomUUID():'mt'+(++sequence),taskId:t?.id||'',done:false,google:false,
            sourceKind:kind,sourceId:item.id,title:t?.title||item.title,
            projectId:kind==='projects'?item.id:t?.projectId??item.projectId??''};
          const primary=t&&slot&&t.date===slot.date&&t.time===slot.start;
          Object.assign(event,{date,start,end});
          if(d.live)event.minutes=length;
          if(!slot)d.slots.push(event);
          if(t&&(syncPlan||primary||(!t.time&&t.date===date))){
            if(movePlan)t.date=date;
            t.time=t.date===date?start:'';
          }
          d.slots.sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start));
        });
        return result!==false;
      });
      if(saved)sheet.close();
    };
    preview();rememberDraft(form);sheet.showModal();time.focus();
  }
  function previewTransfer(id,zone){
    if(!zone.day)return transfer(id,zone);
    delete sheet.dataset.feedbackSource;
    const task=get('tasks',id),to=zone.day;
    if(!isOpenTask(task))return;
    const from=transferDay?.(task)??dateFor(task,day());
    if(from===to)return;
    const onSource=()=>d.slots.filter(s=>s.taskId===id&&s.date===from&&!s.google);
    const slots=onSource();
    const before=plannedOn(task,from),already=plannedOn(task,to);
    const plan=before?(already?'移出原日计划，目的日计划保留':'日计划从 '+from+' 移到 '+to):
      already?'目的日计划已包含这项任务':'加入 '+to+' 的日计划';
    const times=slots.length?'同步移动 '+slots.length+' 个时段，时间不变。'+
      slots.map(s=>s.start+' 至 '+s.end).join('、'):'原日没有关联时段。';
    const conflict=slots.map(s=>slotIssue(to,s.start,minutes(s.end)-minutes(s.start),s.id)).find(Boolean);
    const unchanged=draftVersions(d,task,...slots);
    sheet.innerHTML=`<form>
      <header><h2 id="mt-heading">确认跨日移动</h2><button type="button" data-cancel aria-label="关闭">×</button></header>
      <h3>${esc(task.title)}</h3><p>${esc(from||'未定日')} → ${esc(to)}</p>
      <p>${esc(plan)}。周计划和截止日期不变。</p><p>${esc(times)}</p>
      ${conflict?`<p class="mt-result bad" role="alert">${esc(conflict)}</p>`:''}
      <footer><button type="button" data-cancel>取消</button>
        <button type="submit" ${conflict?'disabled':''}>确认移动</button></footer></form>`;
    const form=sheet.querySelector('form');
    form.onclick=e=>{if(e.target.closest('[data-cancel]'))sheet.close()};
    form.onsubmit=async e=>{
      e.preventDefault();e.stopPropagation();
      if(conflict)return;
      const current=()=>{
        const now=onSource();
        return unchanged()&&get('tasks',id)===task&&now.length===slots.length&&now.every(s=>slots.includes(s))&&
          plannedOn(task,from)===before&&plannedOn(task,to)===already;
      };
      if(await saveDraft(d,form,current,()=>transfer(id,{day:to})!==false))sheet.close();
    };
    sheet.showModal();form.querySelector('footer [data-cancel]').focus();
  }
  let moving=null,destination=null,tip=null;
  function reset(){
    destination?.el.classList.remove('mt-before','mt-after','mt-target');
    tip?.remove();tip=null;destination=null;
  }
  function finish(){reset();moving=null}
  function feedbackHidden(ids){
    if(moving?.dataset.mtKind==='feedback'&&ids.has(moving.dataset.mtId))finish();
    if(!ids.has(sheet.dataset.feedbackSource))return;
    delete sheet.dataset.feedbackSource;
    const form=sheet.querySelector('form');
    if(!sheet.open||!form||!changedDraft(form)){
      if(sheet.open)sheet.close();
      sheet.replaceChildren();
      return;
    }
    // The title and its initial value came from the feedback. A person may
    // have edited that suggestion or the appointment time before revocation.
    const heading=form.querySelector('h3'),input=form.elements.title;
    if(input){
      const value=input.value,initial=input.defaultValue;
      input.removeAttribute('value');
      // Remove only the generated suggestion. A short source name can
      // occur independently within a completely user-authored title.
      input.value=value.replace(initial,'');
    }
    heading.textContent='反馈已不再可见';
    form.querySelector('p').textContent='已保留输入，不能再为这条反馈安排时段。';
    form.querySelector('.mt-result')?.replaceChildren();
    form.querySelector('button[type=submit]').disabled=true;
    form.oninput=null;
    form.onsubmit=e=>e.preventDefault();
    form.onclick=e=>{if(e.target.closest('[data-cancel]'))sheet.close()};
  }
  function over(target,x,y){
    if(!moving||!target)return false;
    reset();
    const area=target.closest('[data-mt-agenda]');
    if(area){
      const data=source(moving);
      if(!data)return false;
      const row=target.closest('[data-mt-slot]')||area;
      const anchor=get('slots',row.dataset.mtSlot);
      if(anchor&&anchor===data.slot&&row===moving)return false;
      const rect=row.getBoundingClientRect();
      const after=y>rect.top+rect.height/2;
      const start=initial(data,anchor,after),{from,until}=suggestions(data);
      const at=!anchor||start<from||start+data.length>until?available(data,start):start;
      destination={el:row,type:'slot',data,anchor,after};
      row.classList.add(after?'mt-after':'mt-before');
      tip=document.createElement('div');tip.className='mt-tip';
      tip.textContent=data.booked.length>1?'选择要移动的时段':at==null?'没有可推荐的空档，松开后手动选时':(data.slot?'移动至 ':'安排在 ')+clock(at)+' – '+clock(at+data.length);
      document.body.append(tip);
      tip.style.left=Math.max(7,Math.min(innerWidth-tip.offsetWidth-8,rect.right-tip.offsetWidth))+'px';
      tip.style.top=Math.max(5,(after?rect.bottom:rect.top)-30)+'px';
      return true;
    }
    const row=target.closest(itemSelector);
    if(row&&row!==moving&&peers(moving).includes(row)&&moving.dataset.mtKind!=='slots'){
      const rect=row.getBoundingClientRect(),after=y>rect.top+rect.height/2;
      row.classList.add(after?'mt-after':'mt-before');
      destination={type:'sort',el:row,after};return true;
    }
    if(moving.dataset.mtKind==='tasks'&&transfer&&isOpenTask(get('tasks',moving.dataset.mtId))){
      const zone=target.closest('[data-quad],[data-day]');
      if(zone&&!zone.contains(moving)){
        zone.classList.add('mt-target');destination={type:'transfer',el:zone};return true;
      }
    }
    return false;
  }
  bindPointerDrag(root,{
    selector:itemSelector,
    start(el){moving=el;return true},
    over,
    commit(){
      const from=moving,to=destination;finish();
      if(!from||!to)return;
      if(to.type==='sort')move(from,to.el,to.after);
      if(to.type==='slot')arrange(to.data,to.anchor,to.after);
      if(to.type==='transfer')previewTransfer(from.dataset.mtId,to.el.dataset);
    },finish
  });
  root.addEventListener('keydown',e=>{
    if(!e.altKey||!['ArrowUp','ArrowDown','Enter'].includes(e.key))return;
    const item=e.target.closest(itemSelector);if(!item)return;
    e.preventDefault();
    if(e.key==='Enter'){
      const data=source(item);if(data)arrange(data);return;
    }
    if(item.dataset.mtKind==='slots')return;
    const list=peers(item),down=e.key==='ArrowDown',to=list[list.indexOf(item)+(down?1:-1)];
    if(to)move(item,to,down);
  });
  const stage=t=>`<button type="button" class="mt-stage" data-stage="${esc(t.state)}" ${stageAttributes(t)}>${stageLabel(t)}</button>`;
  const stageSource=t=>source(root.querySelector('[data-mt-kind="tasks"][data-mt-id="'+CSS.escape(t.id)+'"]'));
  previewStages(d,{
    render,markers,appointment:t=>stageSource(t)?.booked,
    save(t,key,label){
      mutate('状态已改为'+label,()=>{
        if(key==='done'||key==='cancelled')endFocus?.(t.id);
        applyStage(d,t,label);
      });
    },
    setMarker(t,key,value){
      mutate((value?'已标记':'已取消')+(key==='important'?'重要':'紧急'),()=>{
        if(updateMarker)updateMarker(t,key,value);else t[key]=value;
      });
    },
    arrange(t){
      const data=stageSource(t);
      if(!data)return toast('任务当前不可排期，请先重新打开');
      arrange(data,undefined,undefined,true);
    }
  });
  return {control,shortcut,order,attr,attributes,slotAttr,stage,grip,slotGrip,feedbackHidden};
}
