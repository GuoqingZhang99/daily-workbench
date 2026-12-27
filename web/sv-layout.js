import {I,h,option} from './ui.js';
import {pref,writePref} from './workspace.js';

// Order is local to one appearance of a workspace. Viewport changes never
// rewrite a saved desktop layout, and no module move is a data command.
const names={tasks:'任务',projects:'项目进度',agenda:'日程',feedback:'待处理反馈',books:'继续阅读',notes:'最近记录',goals:'目标与规划',upcoming:'接下来七天',evidence:'进度依据'};
const phone=['tasks','agenda','projects','feedback','books','upcoming','notes','goals','evidence'];
export const sectionHandle=(key,label='')=>`<button type="button" class="sv-grip" data-desk-section-drag="${key}" draggable="true" aria-label="移动${names[key]}分区" title="拖动分区，按 Alt + 方向键移动，或点击选择位置">${I('grip',13)}${h(label)}</button>`;

export function layoutOrder(saved,defaults){
 const all=new Set(defaults.flat());
 const seen=new Set();
 const keep=key=>all.has(key)&&!seen.has(key)&&seen.add(key);
 const columns=defaults.map((_,i)=>Array.isArray(saved?.columns?.[i])?saved.columns[i].filter(keep):[]);
 defaults.forEach((col,i)=>columns[i].push(...col.filter(keep)));
 const usable=columns.every(c=>c.some(key=>key!=='evidence'));
 seen.clear();
 const mobile=Array.isArray(saved?.mobile)?saved.mobile.filter(keep):[];
 mobile.push(...phone.filter(keep),...defaults.flat().filter(keep));
 return {columns:usable?columns:defaults.map(c=>[...c]),mobile};
}
export function placeSection(layout,key,near,after,small=false){
 const next=structuredClone(layout);
 const all=small?[next.mobile]:next.columns;
 const from=all.find(group=>group.includes(key)),to=all.find(group=>group.includes(near));
 if(!from||!to||key===near)return next;
 const i=from.indexOf(key);
 from.splice(i,1);
 // The evidence panel only exists in a wide pane. Never strand a narrower
 // viewport with a blank column. Swap when moving its last visible module.
 if(from!==to&&!from.some(id=>id!=='evidence')){
  if(near==='evidence')return structuredClone(layout);
  from.splice(i,0,near);to.splice(to.indexOf(near),1,key);
 }else to.splice(to.indexOf(near)+Number(after),0,key);
 return next;
}

export function bindSectionLayout(app,root){
 const layout=root.querySelector('.sv-layout');
 if(!layout||layout.classList.contains('sv-zen'))return;
 const key='strategy.'+app.v.id+'.sections',columns=[...layout.children];
 const defaults=columns.map(col=>[...col.children].map(section=>section.dataset.box));
 const records=new Map([...layout.querySelectorAll('section[data-box]')].map(section=>[section.dataset.box,section]));
 const order=layoutOrder(pref(app.s,key,null),defaults);
 const small=()=>root.getBoundingClientRect().width<=554;
 const visible=k=>records.get(k)?.getClientRects().length>0;
 const grip=el=>el?.closest?.('[data-desk-section-drag]');
 function apply(config){
  config.columns.forEach((list,i)=>{
   for(const name of list)columns[i].append(records.get(name));
  });
  for(const [i,name] of config.mobile.entries())records.get(name).style.setProperty('--sv-order',i);
 }
 apply(order);
 function commit(moved,near,after,reset=false){
  if(!root.isConnected)throw Error('布局已变化，请重新移动分区。');
  const next=reset?layoutOrder(null,defaults):placeSection(order,moved,near,after,small());
  writePref(app.s,key,next);
  Object.assign(order,next);
  apply(order);
  const handle=records.get(moved).querySelector('[data-desk-section-drag]');
  handle.focus({preventScroll:true});
  handle.scrollIntoView({block:'nearest',inline:'nearest'});
  app.toast(reset?'已恢复默认分区':'已调整分区');
 }
 function position(moved){
  const choices=[];
  for(const name of (small()?order.mobile:order.columns.flat()).filter(visible)){
   if(name===moved)continue;
   choices.push(['before:'+name,'在「'+names[name]+'」上方'],['after:'+name,'在「'+names[name]+'」下方']);
  }
  choices.push(['reset','恢复当前视图的默认分区']);
  app.editor.show('移动分区',`<p>${h(names[moved])}</p>
   <label class="field"><span>放置位置</span><select name="where">${choices.map(([k,label])=>option(k,label,'')).join('')}</select></label>
   <p class="small muted">只调整当前排版。窄屏顺序与桌面分栏分别保存。移出一栏最后一个分区时，与目标分区交换。</p>`,
   values=>{const [direction,target]=values.where.split(':');commit(moved,target,direction==='after',direction==='reset');},'应用位置');
 }
 const attempt=(...args)=>{try{commit(...args);}catch(e){app.toast(e.message);}};
 let source='',target=null,after=false,pointer=null,blockClick=false;
 const clear=()=>{
  target?.classList.remove('sv-drop-before','sv-drop-after');
  target=null;
 };
 const cancel=()=>{clear();source='';pointer=null;layout.classList.remove('sv-positioning');};
 function preview(el,y){
  const dest=el?.closest?.('section[data-box]');
  if(!source||!dest||!layout.contains(dest)||dest.dataset.box===source){clear();return false;}
  const r=dest.getBoundingClientRect();
  const bottom=y>r.top+Math.min(50,r.height/2);
  if(target!==dest||after!==bottom){
   clear();target=dest;after=bottom;
   target.classList.add(after?'sv-drop-after':'sv-drop-before');
  }
  return true;
 }
 function drop(){
  const near=target?.dataset.box,moved=source;
  cancel();if(near&&moved)attempt(moved,near,after);
 }
 layout.addEventListener('click',e=>{
  const b=grip(e.target);
  if(!b)return;
  e.preventDefault();e.stopPropagation();
  if(!blockClick)position(b.dataset.deskSectionDrag);
 });
 layout.addEventListener('keydown',e=>{
  const b=grip(e.target);
  if(!b||!e.altKey||e.isComposing||!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key))return;
  e.preventDefault();e.stopPropagation();
  const key=b.dataset.deskSectionDrag;
  const groups=(small()?[order.mobile]:order.columns).map(col=>col.filter(visible));
  const column=groups.findIndex(c=>c.includes(key));
  const up=e.key==='ArrowUp',down=e.key==='ArrowDown',idx=groups[column].indexOf(key);
  let near;
  if(up||down)near=groups[column][idx+(up?-1:1)];
  else {
   const other=groups[column+(e.key==='ArrowLeft'?-1:1)];
   if(other?.length)near=other[Math.min(idx,other.length-1)];
  }
  if(near)attempt(key,near,down);
 });
 layout.addEventListener('dragstart',e=>{
  const b=grip(e.target);if(!b||!e.dataTransfer)return;
  source=b.dataset.deskSectionDrag;
  e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/desk-section',source);
  layout.classList.add('sv-positioning');
 });
 layout.addEventListener('dragover',e=>{
  if(!source)return;
  if(preview(e.target,e.clientY)){e.preventDefault();e.dataTransfer.dropEffect='move';}
 });
 layout.addEventListener('dragleave',e=>{if(!layout.contains(e.relatedTarget))clear();});
 layout.addEventListener('drop',e=>{
  if(!source)return;
  e.preventDefault();e.stopPropagation();
  preview(e.target,e.clientY);drop();
 });
 layout.addEventListener('dragend',cancel);
 layout.addEventListener('pointerdown',e=>{
  const b=grip(e.target);if(!b||e.pointerType!=='touch')return;
  pointer={id:e.pointerId,x:e.clientX,y:e.clientY,button:b};
  b.setPointerCapture(e.pointerId);
 });
 layout.addEventListener('pointermove',e=>{
  if(pointer?.id!==e.pointerId)return;
  if(!source){
   if(Math.hypot(e.clientX-pointer.x,e.clientY-pointer.y)<8)return;
   source=pointer.button.dataset.deskSectionDrag;layout.classList.add('sv-positioning');
  }
  preview(document.elementFromPoint(e.clientX,e.clientY),e.clientY);
  if(e.clientY<95)window.scrollBy(0,-15);
  if(e.clientY>innerHeight-50)window.scrollBy(0,15);
 });
 layout.addEventListener('pointerup',e=>{
  if(pointer?.id!==e.pointerId)return;
  if(source){blockClick=true;setTimeout(()=>{blockClick=false;},400);drop();}
  pointer=null;
 });
 layout.addEventListener('pointercancel',e=>{if(pointer?.id===e.pointerId)cancel();});
}
