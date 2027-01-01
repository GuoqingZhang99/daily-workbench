import {bindPointerDrag} from './drag-pointer.js';
import {bindFocus} from './tree-focus.js';
import {canBook,canWork,clock,dropHint,minute,prepareDrop,slotCommand} from './tree-planner.js';
export {focusButton} from './tree-focus.js';
export {canWork,slotCommand} from './tree-planner.js';

const names={project:'项目',state:'状态',title:'任务名称',priority:'优先级',time:'开始时间',minutes:'时长',due:'截止日'};
const states=['待办','进行中','待澄清','暂缓','以后再做','已完成','已取消'];
const collator=new Intl.Collator('zh-CN-u-co-pinyin',{numeric:true,sensitivity:'base'});
export const sorting={order:'default',desc:false};
export function chooseOrder(key){
  const same=key===sorting.order;
  sorting.order=same&&sorting.desc?'default':key;
  sorting.desc=same&&!sorting.desc;
}
export function ordered(d,list,minutes=t=>t.minutes){
  const {order,desc}=sorting;
  if(order==='default')return [...list];
  const read=t=>order==='minutes'?minutes(t):order==='project'?d.project(t.projectId)?.title:
    order==='state'?states.indexOf(t.done?'已完成':t.state==='等待'?'待澄清':t.state):t[order];
  return [...list].sort((a,b)=>{
    const x=read(a),y=read(b);
    if(x==null||x===''||y==null||y==='')return Number(x==null||x==='')-Number(y==null||y==='');
    return (desc?-1:1)*(typeof x==='number'?x-y:collator.compare(x,y));
  });
}
export function sortControl(extended=false){
  const selected=sorting.order+(sorting.desc?'-desc':'');
  const keys=extended?Object.keys(names):['project','state'];
  return `<label class="trial-sort"><select data-desk-sort aria-label="任务排序"><option value="default">排序</option>
    ${keys.flatMap(k=>['','-desc'].map(dir=>`<option value="${k+dir}" ${k+dir===selected?'selected':''}>${names[k]} ${dir?'↓':'↑'}</option>`)).join('')}</select></label>`;
}
export function treeOrder(nodes,tasks,day,owns){
  if(sorting.order==='default')return nodes;
  const rank=node=>tasks.findIndex(t=>owns(node,t));
  return [...nodes].sort((a,b)=>rank(a)-rank(b));
}
let layout;
function applySections(root,week){
  const columns=[...root.querySelector('.columns').children];
  if(!week){
    const taskArea=columns[0],tasks=document.createElement('section');
    tasks.className='trial-tasks';
    for(const el of [...taskArea.children])if(!el.matches('.related-projects'))tasks.append(el);
    taskArea.prepend(tasks);
  }
  const types={tasks:week?'.task-list':'.trial-tasks',projects:week?'.projects':'.related-projects',
    context:'.context',agenda:week?'.agenda':'.schedule',feedback:week?'.feedback':'.feedbacks',
    books:week?'.reading':'.trial-reading',notes:'.notes'};
  const boxes=new Map();
  for(const [key,selector] of Object.entries(types)){
    const box=root.querySelector('.columns '+selector);
    if(!box)continue;
    box.dataset.box=key;boxes.set(key,box);
    const grip=box.querySelector('h2,.pills [aria-pressed=true],.tabs [aria-pressed=true]');
    if(grip){
      grip.dataset.deskSectionDrag=key;grip.draggable=true;
      grip.title='拖动本分区，或按 Alt 加方向键移动';
      if(!grip.matches('button'))grip.tabIndex=0;
    }
  }
  const defaults=columns.map(c=>[...c.children].map(el=>el.dataset.box).filter(Boolean));
  const applied=layout?.map(arr=>arr.filter(key=>boxes.has(key)))||defaults;
  for(const [i,col] of defaults.entries())for(const key of col)if(!applied.flat().includes(key))applied[i].push(key);
  if(applied.some(a=>!a.length))return defaults;
  applied.forEach((arr,i)=>arr.forEach(key=>columns[i].append(boxes.get(key))));
  return applied;
}
function moveBox(groups,source,target,after){
  const from=groups.find(g=>g.includes(source)),to=groups.find(g=>g.includes(target));
  if(!from||!to||source===target)return;
  const pos=from.indexOf(source);from.splice(pos,1);
  if(!from.length&&from!==to){from.push(target);to.splice(to.indexOf(target),1,source)}
  else to.splice(to.indexOf(target)+Number(after),0,source);
  layout=groups;
}
export function resetLayout(){layout=null}
export function bindArrange(root,ctx){
  const {d,week=false,day,render,sorted,allowTask=true}=ctx;
  const groups=applySections(root,week);
  const sort=root.querySelector('[data-desk-sort]');
  if(sort)sort.onchange=()=>{
    const [key,dir]=sort.value.split('-');
    sorting.order=key;sorting.desc=dir==='desc';sorted?.();render();
    root.querySelector('[data-desk-sort]')?.focus({preventScroll:true});
  };
  const sources=new Map(),appointments=new Map();
  const kinds={task:'tasks',project:'projects',feedback:'feedback',note:'notes',book:'books',goal:'goals',plan:'plans'};
  const lookup=(kind,id)=>d[kinds[kind]]?.find(x=>x.id===id);
  const canSchedule=record=>record&&canBook(record.kind,record.item);
  const setRow=(el,id,kind)=>{
    const item=lookup(kind,id);
    if(!item||item.private||item.trashedAt)return;
    // A branch row sits one level inside its enclosing <section>. Its siblings
    // share the outer tree container. A task belongs to its project's children.
    const group=el.matches('.topic-row')?el.parentElement.parentElement:el.parentElement;
    group.dataset.deskList=kinds[kind];
    sources.set(el,{kind,item,group});
    el.dataset.deskRow=id;el.draggable=true;
    if(kind==='task'&&canWork(item))el.dataset.deskTask=id;
    if(!el.title)el.title='拖动或按 Alt 加上下键在同组换序'+(canSchedule(sources.get(el))?'，按 Alt 加回车排期':'');
  };
  if(allowTask)for(const el of root.querySelectorAll('.task-list .task,.action-row,.grid-line[data-task]')){
    setRow(el,el.dataset.task||el.dataset.content,'task');
  }
  for(const row of root.querySelectorAll('.topic-row,.proj-grid:not(.proj-head),.project[data-content]')){
    const id=row.dataset.node||row.dataset.content||row.querySelector('.p-title')?.dataset.cmd.split(':')[1];
    setRow(row,id,['goal','plan','project'].find(kind=>lookup(kind,id)));
  }
  for(const el of root.querySelectorAll('button.feedback,button.book,.feedback-row,.book-line,.note-row')){
    const [kind,id]=(el.dataset.cmd||el.dataset.action||'').split(':');
    setRow(el,el.dataset.content||id,kind);
  }
  // The ledger may compare a target date without changing the task list's day.
  // Replace just the schedule bindings so editing a date cannot blur a cell.
  let agenda;
  const agendaDay=()=>ctx.agendaDay?.()||day;
  function refreshAgenda(){
    for(const el of appointments.keys())sources.delete(el);
    appointments.clear();
    agenda=root.querySelector('.schedule .slots,.agenda');
    const date=agendaDay();
    agenda.dataset.deskAgenda=date;
    const slots=new Map(d.slots.filter(x=>x.date===date).map(x=>[x.id,x]));
    for(const el of agenda.querySelectorAll('.slot')){
      // An external calendar can contain several events starting at the same
      // minute. Anchor drops to the row's ID, never the first matching clock.
      const slotId=el.dataset.deskSlot||el.dataset.content||el.dataset.cmd?.slice('google:'.length);
      const slot=slots.get(slotId);
      if(!slot)continue;
      appointments.set(el,slot);
      if(slot.google)continue;
      const [kind,id]=slotCommand(slot).split(':'),item=lookup(kind,id);
      if(canBook(kind,item)&&!slot.done&&!slot.private){
        sources.set(el,{kind,item,slot});el.draggable=true;
      }
    }
    for(const el of agenda.querySelectorAll('[data-desk-slot][draggable=true]'))addGrip(el);
    bindFocus(root,{...ctx,day:date});
  }
  for(const el of root.querySelectorAll('.week [data-cmd^="day:"]'))el.dataset.dropday=el.dataset.cmd.split(':')[1];
  for(const el of root.querySelectorAll('[data-gap]'))el.dataset.deskTime=clock(+el.dataset.gap);
  function addGrip(el){
    const grip=document.createElement('span');
    grip.dataset.dragGrip='';
    grip.setAttribute('aria-hidden','true');
    grip.title=el.dataset.deskSectionDrag?'拖动分区':el.dataset.deskSlot?'拖动调整排期':
      canSchedule(sources.get(el))?'拖动换序或排期，Alt 加回车安排时间':'拖动排序';
    el.append(grip);
  }
  for(const el of root.querySelectorAll('[data-desk-row],[data-desk-section-drag]'))addGrip(el);
  refreshAgenda();
  const sameGroup=(a,b)=>{
    const x=sources.get(a),y=sources.get(b);
    return x?.group&&x.group===y?.group&&x.kind===y.kind;
  };
  const peers=el=>[...root.querySelectorAll('[data-desk-row]')].filter(other=>sameGroup(el,other));
  const selector='[data-desk-section-drag],[data-desk-row],[data-desk-slot]';
  let source=null,dest=null,after=false,when=null;
  const hint=document.createElement('div');
  hint.className='trial-drop-hint';
  function indicate({text,clash},bounds){
    hint.textContent=text;hint.toggleAttribute('data-clash',!!clash);
    root.append(hint);
    hint.style.left=Math.max(6,Math.min(innerWidth-6,bounds.right)-hint.offsetWidth)+'px';
    hint.style.top=Math.max(4,Math.min(innerHeight-hint.offsetHeight-4,bounds.top-hint.offsetHeight-4))+'px';
  }
  const clear=()=>{hint.remove();dest?.removeAttribute('data-trial-drop');dest=null;when=null};
  function finish(){source?.classList.remove('trial-source');source=null;clear()}
  function start(el){
    finish();
    if(!el.draggable)return false;
    source=el;el.classList.add('trial-source');return true;
  }
  function over(target,x,y){
    clear();if(!source)return false;
    const origin=source.dataset,record=sources.get(source);
    if(origin.deskSectionDrag)dest=target.closest('[data-box]');
    else if(canSchedule(record)&&(target.closest('[data-dropday]')||agenda.contains(target))){
      const dayCell=target.closest('[data-dropday]');
      dest=dayCell||target.closest('[data-desk-time],[data-desk-slot],[data-desk-locked]')||agenda;
      if(dest===source)return false;
      const bounds=dest.getBoundingClientRect();
      after=y>=bounds.top+bounds.height/2;
      when={date:dayCell?.dataset.dropday||agendaDay(),anchor:appointments.get(dest),after,
        minute:dest.dataset.deskTime?minute(dest.dataset.deskTime):null,end:dest.dataset.end?+dest.dataset.end:null};
      indicate(dropHint(d,record,when),bounds);
      dest.dataset.trialDrop=dayCell||dest===agenda||dest.dataset.deskTime?'area':after?'after':'before';return true;
    }else if(record?.kind==='feedback'&&allowTask&&target.closest('[data-box=tasks]')){
      dest=target.closest('[data-box=tasks]');when={convert:true};
      indicate({text:record.item.taskId?'查看关联任务':'预览跟进任务'},target.getBoundingClientRect());
      dest.dataset.trialDrop='area';return true;
    }else if(origin.deskRow){
      dest=target.closest('[data-desk-row]');
      if(!sameGroup(source,dest)){dest=null;return false}
    }
    if(!dest||dest===source||dest.dataset.box===origin.deskSectionDrag&&origin.deskSectionDrag)return false;
    const rect=dest.getBoundingClientRect();after=y>=rect.top+rect.height/2;
    dest.dataset.trialDrop=after?'after':'before';return true;
  }
  function commit(){
    const row=source,record=sources.get(row),from=source?.dataset,to=dest?.dataset,proposal=when;
    finish();if(!from||!to)return;
    if(proposal?.convert)return ctx.convert(record.item);
    if(proposal)return prepareDrop(ctx,record,proposal);
    if(from.deskSectionDrag)moveBox(groups,from.deskSectionDrag,to.box,after);
    else{
      const a=from.deskRow,b=to.deskRow;
      const list=d[kinds[record.kind]];if(!list||!b)return;
      const displayed=peers(row).map(x=>x.dataset.deskRow);
      const visible=new Set(displayed);
      if(!visible.has(a)||!visible.has(b)||a===b)return;
      // A temporary project sort must not commit every untouched row to the
      // display order. Move only the chosen project among its visible peers.
      const move=ids=>{
        ids.splice(ids.indexOf(a),1);
        ids.splice(ids.indexOf(b)+Number(after),0,a);
        return ids;
      };
      if(!ctx.reorder?.(record.kind,visible,move)){
        const ids=move(record.kind==='project'&&ctx.resetProjectSort?.()
          ?list.filter(x=>visible.has(x.id)).map(x=>x.id):displayed);
        const map=new Map(list.map(x=>[x.id,x]));
        let i=0;list.forEach((x,j)=>{if(visible.has(x.id))list[j]=map.get(ids[i++])});
      }
      if(record.kind==='task'||row.matches('.topic-row')){
        sorting.order='default';sorting.desc=false;sorted?.();
      }
    }
    render();
    const el=from.deskSectionDrag?root.querySelector(`[data-desk-section-drag="${from.deskSectionDrag}"]`):
      root.querySelector(`[data-desk-row="${from.deskRow}"]`);
    (el?.matches('button,h2')?el:el?.querySelector('button'))?.focus({preventScroll:true});
    if(el&&el.parentElement.scrollHeight>el.parentElement.clientHeight)
      el.scrollIntoView({block:'nearest',inline:'nearest',container:'nearest'});
  }
  bindPointerDrag(root,{selector,start,over,commit,finish});
  root.ondragstart=e=>{
    const el=e.target.closest(selector);if(!el||!start(el))return;
    e.dataTransfer.setData('text/plain',el.dataset.deskRow||el.dataset.deskSlot||el.dataset.deskSectionDrag);
    e.dataTransfer.effectAllowed='move';
  };
  root.ondragover=e=>{if(source&&over(e.target,e.clientX,e.clientY)){e.preventDefault();e.dataTransfer.dropEffect='move'}};
  root.ondragleave=e=>{if(!root.contains(e.relatedTarget))clear()};
  root.ondrop=e=>{if(!source)return;e.preventDefault();if(over(e.target,e.clientX,e.clientY))commit();else finish()};
  root.ondragend=finish;
  root.onkeydown=e=>{
    if(!e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.target.closest('input,select,textarea'))return;
    const handle=e.target.closest(selector);if(!handle)return;
    if(e.key==='Enter'&&canSchedule(sources.get(handle))){
      e.preventDefault();e.stopPropagation();
      return prepareDrop(ctx,sources.get(handle),{date:agenda.contains(handle)?agendaDay():day});
    }
    if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key))return;
    const k=handle.dataset.deskSectionDrag||handle.dataset.deskRow;if(!k)return;
    e.preventDefault();e.stopPropagation();
    const dir=['ArrowUp','ArrowLeft'].includes(e.key)?-1:1;
    if(handle.dataset.deskSectionDrag){
      const a=groups.findIndex(g=>g.includes(k)),index=groups[a].indexOf(k);
      const peer=e.key==='ArrowLeft'||e.key==='ArrowRight'?groups[a+dir]:null;
      const b=peer?.[Math.min(index,peer.length-1)]||(!peer&&groups[a][index+dir]);
      if(!b)return;moveBox(groups,k,b,dir>0&&!peer);render();
      root.querySelector(`[data-desk-section-drag="${k}"]`)?.focus({preventScroll:true});return;
    }
    if(e.key==='ArrowLeft'||e.key==='ArrowRight')return;
    const group=peers(handle);
    dest=group[group.indexOf(handle)+dir];if(!dest)return;
    source=handle;after=dir>0;commit();
  };
  return refreshAgenda;
}
