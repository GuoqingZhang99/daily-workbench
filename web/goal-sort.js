import {option} from './ui.js';

export const planSortKey='plan-sort.v1';
export const targetSortKey='target-sort.v1';

const states=['active','planned','paused','done','cancelled'];
const goalNames=new Intl.Collator('zh-CN-u-co-pinyin',{numeric:true,sensitivity:'base'});
const state={label:'状态',hint:'进行中、筹备、暂停、已完成、已取消',value:({item})=>{
  const position=states.indexOf(item.state);
  return position<0?null:position;
}};
const due={hint:'按截止日，未设截止日置后',value:e=>e.item.due||null};
const projects={label:'项目交付',hint:'按已交付项目占比，无项目置后',high:true,
  value:({totals:t})=>t.projects?t.delivered/t.projects:null};
const tasks={label:'任务完成',hint:'按已完成任务占比，无任务置后',high:true,
  value:({totals:t})=>t.tasks?t.done/t.tasks:null};
const plans={label:'规划完成',hint:'按已完成直属规划占比，无直属规划置后',high:true,
  value:({children,blocking})=>children.length?(children.length-blocking.length)/children.length:null};
const goal={label:'所属目标',hint:'按目标名称，独立规划置后',value:e=>e.parent?.title||null};

const directions=field=>field.high?['desc','asc']:['asc','desc'];
function definition(name,fields){
  const choices=Object.entries(fields).flatMap(([key,field])=>directions(field).map(dir=>key+'-'+dir));
  return {name,fields,choices};
}
const pages={
  plan:definition('规划',{state,goal,due:{...due,label:'周期',compact:'周期 · 截止日'},projects,tasks}),
  target:definition('目标',{state,due:{...due,label:'截止',compact:'截止日'},plans,projects,tasks})
};

export function validSort(kind,order){
  return pages[kind].choices.includes(order)?order:'default';
}
function next(kind,order,key){
  const {fields}=pages[kind];
  if(!Object.hasOwn(fields,key))return 'default';
  const [first,second]=directions(fields[key]).map(dir=>key+'-'+dir);
  return order===first?second:order===second?'default':first;
}
export const nextPlanSort=(order,field)=>next('plan',order,field);
export const nextTargetSort=(order,field)=>next('target',order,field);

// Preserve each page's incoming order for ties and for the third click.
// A zero rate is meaningful. A missing denominator always sorts last.
function sorted(kind,rows,model,order){
  const [field,dir]=validSort(kind,order).split('-');
  if(field==='default')return rows;
  const read=pages[kind].fields[field].value;
  const ranked=rows.map(item=>{
    const entry=model.byId.get(item.id);
    return {item,value:entry?read(entry):null};
  });
  ranked.sort(({value:a},{value:b})=>{
    if(a==null||b==null)return Number(a==null)-Number(b==null);
    const result=field==='goal'?goalNames.compare(a,b):a<b?-1:a>b?1:0;
    return dir==='desc'?-result:result;
  });
  return ranked.map(r=>r.item);
}
export const sortedPlans=(rows,model,order)=>sorted('plan',rows,model,order);
export const sortedTargets=(rows,model,order)=>sorted('target',rows,model,order);

export function sortColumns(kind,order){
  const {name,fields}=pages[kind];
  const [selected,direction]=validSort(kind,order).split('-');
  const buttons=Object.entries(fields).map(([field,{label,hint}])=>{
    const dir=field===selected?direction:'none';
    const choice=next(kind,order,field);
    const current=dir==='none'?'未排序':dir==='desc'?'降序':'升序';
    const action=choice==='default'?'恢复默认顺序':choice.endsWith('desc')?'降序排列':'升序排列';
    const description=hint+'。当前'+current+'，点击'+action;
    return `<button type="button" data-${kind}-sort="${field}" data-direction="${dir}" aria-pressed="${dir!=='none'}"
      title="${description}" aria-description="${description}">${label}<svg aria-hidden="true" width="11" height="14"
        viewBox="0 0 12 16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.6">
        <path d="m2.5 6 3.5-3.5L9.5 6"/><path d="m2.5 10 3.5 3.5L9.5 10"/></svg></button>`;
  });
  return `<span>${name}</span>${buttons.join('')}<span>操作</span>`;
}

export function compactSort(kind,order){
  const {name,choices,fields}=pages[kind];
  const selected=validSort(kind,order);
  const items=choices.map(choice=>{
    const [field,dir]=choice.split('-');
    const label=fields[field].compact||fields[field].label;
    return option(choice,label+(dir==='asc'?' ↑':' ↓'),selected);
  });
  return `<select data-${kind}-sort-select aria-label="${name}排序">${option('default','默认排序',selected)}${items.join('')}</select>`;
}
