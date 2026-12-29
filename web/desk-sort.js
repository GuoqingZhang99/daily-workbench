import {stageOf,stages} from './task-state.js';
import {pref,writePref} from './workspace.js';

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
export const projectOrderKey='project-order';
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
