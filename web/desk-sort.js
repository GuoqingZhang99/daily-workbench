import {stageOf,stages} from './task-state.js';
import {pref,writePref} from './workspace.js';
import {bindPointerDrag} from './drag-pointer.js';

// Sort preferences affect each layout separately. The task objects and their
// manual order remain shared, even when one view is grouped by time or project.
const fields={project:'项目',state:'状态',title:'任务名称',priority:'优先级',time:'开始时间',minutes:'预估时长',due:'截止日'};
const states=Object.keys(stages);
const collator=new Intl.Collator('zh-CN-u-co-pinyin',{numeric:true,sensitivity:'base'});
const sortKey=v=>'task-sort.'+v.id;
export function getDeskSort(s,v){
  const saved=v.deskSort??pref(s,sortKey(v),null);
  return saved&&Object.hasOwn(fields,saved.order)?{order:saved.order,desc:saved.desc===true}:{order:'default',desc:false};
}
export function setDeskSort(s,v,order,desc=false){
  const value=Object.hasOwn(fields,order)?{order,desc:!!desc}:{order:'default',desc:false};
  writePref(s,sortKey(v),value);v.deskSort=value;
}
export function sortDeskTasks(s,v,list,sort=getDeskSort(s,v)){
  const rows=[...list],{order,desc}=sort;
  if(!Object.hasOwn(fields,order)||rows.length<2)return rows;
  const starts=new Map();
  if(order==='time')for(const slot of s.activeSlots||[]){
    if(slot.day===v.date&&(!starts.has(slot.target)||slot.time<starts.get(slot.target)))starts.set(slot.target,slot.time);
  }
  const read={
    project:t=>s.map.get(t.parent)?.title,
    state:t=>states.indexOf(stageOf(t)),
    title:t=>t.title,priority:t=>t.priority,time:t=>starts.get(t.id),
    minutes:t=>Number(t.details?.estimate)||null,due:t=>t.due
  }[order];
  return rows.sort((a,b)=>{
    const x=read(a),y=read(b),ax=x==null||x==='',by=y==null||y==='';
    // Tasks without a project, time, duration or due date are last both ways.
    if(ax||by)return Number(ax)-Number(by);
    return (desc?-1:1)*(typeof x==='number'?x-y:collator.compare(x,y));
  });
}
export function deskSortControl(s,v){
  const {order,desc}=getDeskSort(s,v);
  const values=['project','state',...(v.id==='ledger'?['title','priority','time','minutes','due']:[])];
  const options=values.flatMap(k=>[false,true].map(rev=>`<option value="${k}${rev?'-desc':''}" ${order===k&&desc===rev?'selected':''}>${fields[k]} ${rev?'↓':'↑'}</option>`));
  return `<label class="desk-sort${order==='default'?'':' sorted'}" title="列表排序，不改变日程时间或分组"><select data-desk-sort aria-label="任务排序"><option value="default">排序</option>${options.join('')}</select></label>`;
}
export function bindDeskSort(app,root){
  for(const control of root.querySelectorAll('[data-desk-sort]')){
    control.onchange=()=>{
      const [order,direction]=control.value.split('-');
      try{
        setDeskSort(app.s,app.v,order,direction==='desc');
        app.render();
        root.querySelector('[data-desk-sort]')?.focus({preventScroll:true});
      }catch(error){app.toast(error.message)}
    };
  }
}

// The project library has one workspace preference across cards and rows.
// Never derive order from the title. Newly added projects keep their natural
// order ahead of those the user has already arranged.
const projectOrderKey='project-order';
export function orderedProjects(s,list){
  const saved=pref(s,projectOrderKey,[]);
  const rank=new Map();
  if(Array.isArray(saved))for(const id of saved){
    if(typeof id==='string'&&!rank.has(id))rank.set(id,rank.size);
  }
  return [...list].sort((a,b)=>(rank.get(a.p.id)??-1)-(rank.get(b.p.id)??-1));
}

// In a filtered list, only rearrange the corresponding slots in the full
// order. Projects hidden by a filter must not jump around when it is cleared.
export function arrangeIds(order,shown,moved,near,after){
  const base=Array.isArray(order)?order:[];
  const scope=new Set(shown);
  const sorted=[...new Set(shown)].filter(x=>x!==moved);
  const idx=sorted.indexOf(near);
  if(idx<0||!scope.has(moved))return base;
  sorted.splice(idx+Number(after),0,moved);
  const all=[...new Set(base.concat(shown))];let cursor=0;
  return all.map(k=>scope.has(k)?sorted[cursor++]:k);
}

const projectRow='article.sd-project[data-project]';
const listenProjects=new WeakSet();
const projectRows=root=>[...root.querySelectorAll(projectRow)];
function reflectProjectOrder(s,root){
  const rows=projectRows(root);
  if(rows.length<2)return;
  const parent=rows[0].parentElement;
  const focus=root.ownerDocument.activeElement;
  const reordered=orderedProjects(s,rows.map(el=>({p:{id:el.dataset.project},el})));
  // Keep open tasks, scroll offsets, focus, filters and unsaved form drafts.
  let cursor=rows[0];
  for(const {el} of reordered){
    if(el!==cursor)parent.insertBefore(el,cursor);
    cursor=el.nextElementSibling;
  }
  if(parent.contains(focus)&&root.ownerDocument.activeElement!==focus)focus.focus({preventScroll:true});
}

export function bindProjectOrder(app,desk){
  const main=desk.querySelector('main');
  if(!main)return;
  if(!listenProjects.has(desk)){
    listenProjects.add(desk);
    desk.ownerDocument.defaultView.addEventListener('storage',ev=>{
      if(app.v.name==='projects'&&(ev.key===null||ev.key==='desk:'+app.s.workspace+':'+projectOrderKey))
        reflectProjectOrder(app.s,desk);
    });
  }
  let moving,mark,after;
  function clear(){
    if(mark)delete mark.dataset.projectDrop;
    mark=null;
  }
  function finish(){clear();moving=null}
  function save(source,near,past,keyboard=false){
    if(!source.isConnected||!near.isConnected||source.parentElement!==near.parentElement)return;
    const all=orderedProjects(app.s,app.s.items.filter(p=>p.kind==='project').map(p=>({p})))
      .map(row=>row.p.id);
    // Another tab may have just changed the order. Apply this one move
    // relative to that latest preference rather than replaying stale rows.
    const shown=new Set(projectRows(main).map(el=>el.dataset.project));
    const order=arrangeIds(all,all.filter(id=>shown.has(id)),source.dataset.project,near.dataset.project,past);
    if(all.every((id,i)=>order[i]===id))return;
    try{writePref(app.s,projectOrderKey,order)}
    catch(error){app.toast(error.message);return}
    reflectProjectOrder(app.s,main);
    if(keyboard){
      const button=source.querySelector('[data-project-grip]');
      button.focus({preventScroll:true});
      button.scrollIntoView({block:'nearest'});
      app.toast('已移至第 '+(projectRows(main).indexOf(source)+1)+' 位');
    }
  }
  main.addEventListener('click',event=>{
    if(event.target.closest('[data-project-grip]'))app.toast('拖动六点手柄，或用方向键移动项目');
  });
  main.addEventListener('keydown',event=>{
    if(event.ctrlKey||event.metaKey||event.altKey||!event.target.closest('[data-project-grip]'))return;
    const rows=projectRows(main),from=event.target.closest(projectRow),i=rows.indexOf(from);
    const to={ArrowUp:i-1,ArrowLeft:i-1,ArrowDown:i+1,ArrowRight:i+1,Home:0,End:rows.length-1}[event.key];
    if(to===undefined||i<0)return;
    event.preventDefault();
    if(rows[to])save(from,rows[to],to>i,true);
  });
  bindPointerDrag(main,{
    selector:projectRow,
    ignore:'button:not([data-project-grip]),a:not(.project-card),details,.sd-follow,.sd-project-actions,[data-do]',
    start(el){moving=el;return true},
    over(target,x,y){
      clear();
      const group=moving.parentElement;
      if(!group||!group.contains(target))return false;
      let near=target.closest(projectRow);
      // A pointer between grid cells still refers to one of the neighbours.
      if(!near&&target===group){
        let closest=18;
        for(const row of projectRows(group)){
          if(row===moving)continue;
          const r=row.getBoundingClientRect();
          const gap=Math.hypot(Math.max(r.left-x,0,x-r.right),Math.max(r.top-y,0,y-r.bottom));
          if(gap<closest){closest=gap;near=row}
        }
      }
      if(!near||near===moving||near.parentElement!==group)return false;
      const r=near.getBoundingClientRect(),grid=group.classList.contains('cards')&&group.clientWidth>r.width*1.8;
      const fraction=grid?(x-r.left)/r.width:(y-r.top)/r.height;
      after=Math.abs(fraction-.5)<.1?!!(moving.compareDocumentPosition(near)&Node.DOCUMENT_POSITION_FOLLOWING):fraction>.5;
      mark=near;mark.dataset.projectDrop=grid?(after?'right':'left'):(after?'bottom':'top');
      return true;
    },
    commit(){save(moving,mark,after);finish()},
    finish
  });
}
