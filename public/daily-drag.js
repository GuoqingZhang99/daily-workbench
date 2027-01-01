import {bindPointerDrag} from './drag-pointer.js';
import {createOps} from './matrix-timeline-ops.js';

const names={work:'任务',projects:'项目进展',notes:'最近笔记',schedule:'日程',feedback:'未结反馈',books:'继续阅读'};
const initial=()=>({left:['work','projects','notes'],right:['schedule','feedback','books'],mobile:['work','schedule','projects','feedback','books','notes']});
const mobile=matchMedia('(max-width:599px)');
const toMinutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
const keyOf=el=>el.dataset.record||el.dataset.id||el.querySelector('.p-title')?.dataset.id;
const labels=['调整顺序，或拖到日程','拖动调整日程'];

// Use the same proposal, conflict and reorder path as the matrix and timeline.
// This adapter only bridges the compact view's own DOM, sorting and dialog stack.
export function dailyDrag({root,dialog,d,day,periods,render,refresh,notify,h,open,back,manual}){
  let layout=initial(),lastKind;
  const snapshot=()=>JSON.stringify([d.tasks,d.slots,d.feedback]);
  const find=(kind,id)=>d[kind].find(t=>t.id===id);
  // Both the drag proposal and the feedback detail can create a follow-up.
  // Remove only that task and its optional slot. The command layer verifies
  // the creating frame's original relationship and acknowledged revisions.
  function undoFollowup(original,taskId,slotId=''){
    if(!original||original.taskId||original.link||original.taskIds?.length)return;
    return ()=>{
      const receipt=find('feedback',original.id),task=find('tasks',taskId);
      const slot=slotId&&find('slots',slotId);
      if(!task||task.rev>1||task.state!=='待办'||receipt?.taskId!==task.id||receipt.status!=='跟进中'||
        receipt.taskIds?.some(id=>id!==task.id)||d.slots.some(s=>s!==slot&&s.taskId===task.id)||
        slotId&&(!slot||slot.taskId!==taskId||slot.done||slot.google||slot.readOnly))return false;
      Object.assign(receipt,{link:original.link||'',taskId:original.taskId||'',taskIds:original.taskIds||[],
        status:original.status,resolved:original.resolved,undoFollowupId:task.id});
      if(slot)d.slots.splice(d.slots.indexOf(slot),1);
      d.tasks.splice(d.tasks.indexOf(task),1);
      refresh();return true;
    };
  }
  function undoBooking(before){
    // A successful save enriches the rows with revision numbers and plan dates.
    // Compare only the chosen time block. Never replace the current database view.
    const [tasks,slots,feedback]=JSON.parse(before);
    const prior=new Map(slots.map(s=>[s.id,s]));
    const same=(a,b)=>a&&b&&a.date===b.date&&a.start===b.start&&a.end===b.end&&a.taskId===b.taskId;
    const row=d.slots.find(s=>!same(s,prior.get(s.id)));
    if(!row)return;
    const committed={...row},old=prior.get(row.id);
    if(!old&&row.sourceKind==='feedback'&&!tasks.some(t=>t.id===row.taskId)){
      return undoFollowup(feedback.find(f=>f.id===row.sourceId),row.taskId,row.id);
    }
    const expected=(old?.rev||0)+1;
    return ()=>{
      const current=find('slots',committed.id);
      if(!same(current,committed)||current.done||current.google||current.readOnly)return false;
      const rev=d.live?.currentRevision?.(committed.id);
      if(rev!=null&&rev!==expected)return false;
      if(old){
        const minutes=toMinutes(old.end)-toMinutes(old.start);
        if(issue(old.date,old.start,minutes,old.id))return false;
        Object.assign(current,{date:old.date,start:old.start,end:old.end,minutes});
      }else d.slots.splice(d.slots.indexOf(current),1);
      refresh();return true;
    };
  }
  function issue(date,start,minutes,skip){
    const at=toMinutes(start),end=at+minutes;
    if(!Number.isFinite(end)||at<0||end>1440)return '这个安排超出当天。';
    const busy=periods(date).find(s=>s.id!==skip&&s.busy!==false&&at<toMinutes(s.end)&&end>toMinutes(s.start));
    if(busy)return '与 '+busy.start+' 至 '+busy.end+' 的「'+busy.title+'」重叠。'+(busy.google?d.live?'这是 Google 日历的只读占用。':'这是 Google 日历的模拟占用。':'');
    return '';
  }
  function remember(e){lastKind=e.target.closest?.('[data-mt-kind]')?.dataset.mtKind}
  document.addEventListener('pointerdown',remember,true);
  document.addEventListener('keydown',remember,true);
  const ops=createOps({
    root:document,d,day,esc:h,slotIssue:issue,toast:notify,singleTaskSlot:!d.live,
    render(){
      if(lastKind==='tasks')manual();
      render();
    },
    mutate(message,apply){
      const before=snapshot();
      apply();
      for(const f of d.feedback)if(f.taskId&&!f.link){f.link=f.taskId;f.status='跟进中'}
      const reverse=d.live&&undoBooking(before);
      refresh();
      if(reverse)return notify(message,reverse);
      const after=snapshot();
      notify(message,()=>{
        if(snapshot()!==after)return false;
        [d.tasks,d.slots,d.feedback]=JSON.parse(before);
        refresh();return true;
      });
    }
  });
  function decorate(el,kind,id){
    const item=find(kind,id);if(!item)return;
    if(kind==='slots')el.dataset.mtSlot=id;
    const linkedTask=kind==='tasks'?item:kind==='slots'&&item.taskId?find('tasks',item.taskId):null;
    if(item.done===true||item.google||item.resolved||linkedTask?.state==='已取消'){
      if(kind==='slots')el.dataset.mtLocked='';
      return;
    }
    for(const [key,value] of Object.entries(ops.attributes(kind,id)))el.setAttribute(key,value);
    const grip=document.createElement('span');
    grip.dataset.dragGrip='';grip.className='daily-grip';grip.setAttribute('aria-hidden','true');
    grip.title=labels[Number(kind==='slots')]+'。Alt + Enter 安排时间';
    el.append(grip);
    if(!el.hasAttribute('title'))el.title=grip.title;
  }
  function prepareCalendar(){
    for(const el of dialog.querySelectorAll('.daily-agenda [data-act="event"]'))decorate(el,'slots',el.dataset.id);
    for(const el of dialog.querySelectorAll('.daily-wait [data-act="task"]'))decorate(el,'tasks',el.dataset.id);
  }
  function paint(){
    const split=root.querySelector('.split');
    const sections=new Map([...split.querySelectorAll('section[id]')].map(node=>[node.id,node]));
    for(const column of ['left','right']){
      const lane=split.querySelector('.'+column);
      for(const key of layout[column]){
        const section=sections.get(key),heading=section.querySelector('.sec,.filter');
        section.style.setProperty('--compact-order',layout.mobile.indexOf(key)+1);
        lane.insertBefore(section,lane.querySelector('.review'));
        const control=document.createElement('button');
        control.className='daily-section-grip';control.type='button';control.draggable=true;control.dataset.dragGrip='';
        control.dataset.dailySection=key;
        control.title='移动'+names[key]+'分区';
        control.setAttribute('aria-label',control.title);
        control.setAttribute('aria-haspopup','dialog');
        control.setAttribute('aria-keyshortcuts','Alt+ArrowUp Alt+ArrowDown Alt+Enter');
        heading.append(control);
      }
    }
    for(const row of split.querySelectorAll('.task[data-record]'))decorate(row,'tasks',keyOf(row));
    for(const row of split.querySelectorAll('.project-row'))decorate(row,'projects',keyOf(row));
    for(const row of split.querySelectorAll('.receipt'))decorate(row,row.closest('section').id,keyOf(row));
    sections.get('schedule').dataset.mtAgenda='';
    for(const row of split.querySelectorAll('.event[data-act="event"]'))decorate(row,'slots',row.dataset.id);
  }
  function redraw(key){
    render();
    const handle=root.querySelector('[data-daily-section="'+key+'"]');
    handle?.focus({preventScroll:true});handle?.scrollIntoView({block:'nearest'});
  }
  function move(key,target,after){
    if(!key||!target||key===target)return;
    const side=id=>mobile.matches?'mobile':layout.left.includes(id)?'left':'right';
    const from=layout[side(key)],to=layout[side(target)],i=from.indexOf(key);
    if(from!==to&&from.length===1){
      from[i]=target;to[to.indexOf(target)]=key;
    }else{
      from.splice(i,1);
      to.splice(to.indexOf(target)+Number(after),0,key);
    }
    redraw(key);
  }
  function choose(key){
    const rows=mobile.matches?layout.mobile:layout.left.concat(layout.right);
    open('移动'+names[key]+'分区',()=>`<div class="daily-positions">
      ${rows.filter(id=>id!==key).map(id=>`<div><span>${names[id]}</span>
        <button type="button" data-before="${id}">放在上方</button>
        <button type="button" data-after="${id}">放在下方</button></div>`).join('')}
      <button type="button" data-daily-reset>恢复默认布局</button></div>`);
    dialog.querySelector('.daily-positions').onclick=e=>{
      const button=e.target.closest('button');if(!button)return;
      back();
      if(button.hasAttribute('data-daily-reset')){layout=initial();redraw(key);return}
      move(key,button.dataset.before||button.dataset.after,!!button.dataset.after);
    };
  }
  root.addEventListener('click',e=>{
    const control=e.target.closest('[data-daily-section]');
    if(control)choose(control.dataset.dailySection);
  });
  root.addEventListener('keydown',e=>{
    const control=e.target.closest('[data-daily-section]');
    if(!control||!e.altKey)return;
    const key=control.dataset.dailySection;
    if(e.key==='Enter'){e.preventDefault();choose(key);return}
    if(!['ArrowUp','ArrowDown'].includes(e.key))return;
    const lane=mobile.matches?layout.mobile:layout.left.includes(key)?layout.left:layout.right;
    const down=e.key==='ArrowDown';
    e.preventDefault();move(key,lane[lane.indexOf(key)+(down?1:-1)],down);
  });
  let moving,dest,after;
  function clear(){if(dest)delete dest.dataset.dailyLanding;dest=null}
  bindPointerDrag(root,{
    selector:'[data-daily-section]',
    start(el){moving=el.dataset.dailySection;return true},
    over(target,x,y){
      clear();
      const box=target.closest('.split section[id]');
      if(!box||box.id===moving)return false;
      dest=box;
      const rect=box.getBoundingClientRect();
      after=y>=rect.top+rect.height/2;
      dest.dataset.dailyLanding=after?'after':'before';
      return true;
    },
    commit(){const id=dest?.id;clear();move(moving,id,after)},
    finish:clear
  });
  return {paint,prepareCalendar,order:ops.order,issue,undoFollowup,feedbackHidden:ops.feedbackHidden};
}
