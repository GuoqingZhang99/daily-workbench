import {I,h,option} from './ui.js';
import {pref,writePref} from './workspace.js';

const names={tasks:'任务',projects:'项目进度',context:'当前项目',agenda:'日程',feedback:'待处理反馈',books:'继续阅读',notes:'最近记录'};
const defaults={
  tree:[['tasks','notes'],['context','agenda','feedback','books']],
  ledger:[['tasks','projects','notes'],['agenda','feedback','books']],
  week:[['tasks','projects','notes'],['agenda','feedback','books']]
};
const tabs=['tasks','agenda','projects','feedback','notes','books'];
const storage=mode=>'home.sections.'+mode+'.v1';
const info=key=>'拖动'+names[key]+'分区，或按 Alt + 方向键移动，Alt + Enter 选择位置';
export const grab=key=>`data-desk-section-drag="${key}" draggable="true" aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight Alt+Enter" title="${info(key)}"`;
export const handle=(key,body)=>`<button type="button" class="tv-handle" ${grab(key)} aria-label="移动${names[key]}分区">${I('grip',13)}${body}</button>`;
export const rowGrip=`<span aria-hidden="true" data-drag-grip class="tv-row-grip">${I('grip',15)}</span>`;
export const resetButton='<button type="button" class="btn text" data-reset-sections>恢复默认分区</button>';

export function sectionOrder(mode,saved=null){
  const base=defaults[mode],all=base.flat(),seen=new Set();
  const keep=key=>all.includes(key)&&!seen.has(key)&&seen.add(key);
  const normalize=value=>Array.isArray(value)?value.filter(keep):[];
  const columns=base.map((_,i)=>normalize(saved?.columns?.[i]));
  base.forEach((col,i)=>columns[i].push(...col.filter(keep)));
  seen.clear();
  const mobile=normalize(saved?.mobile);
  mobile.push(...(mode==='week'?tabs:all).filter(keep));
  return {columns:columns.every(col=>col.length)?columns:base.map(a=>a.slice()),mobile};
}
export function moveSection(order,key,target,after,mobile=false,visible=()=>true){
  const next=structuredClone(order);
  const groups=mobile?[next.mobile]:next.columns;
  const from=groups.find(c=>c.includes(key)),to=groups.find(c=>c.includes(target));
  if(key===target||!from||!to||!visible(key)||!visible(target))return next;
  const index=from.indexOf(key);
  from.splice(index,1);
  // Moving the last visible section swaps the two sections. Hidden modules
  // retain their places when turned back on in display settings.
  if(from!==to&&!from.some(visible)){
    from.splice(index,0,target);to.splice(to.indexOf(target),1,key);
  }else to.splice(to.indexOf(target)+Number(after),0,key);
  return next;
}
export function resetSections(app){
  writePref(app.s,storage(app.v.id),sectionOrder(app.v.id));
  app.render();app.toast('已恢复当前排版的默认分区');
}
export function wireReset(app){
  const button=document.querySelector('#editor [data-reset-sections]');
  if(button)button.onclick=()=>{
    try{resetSections(app);button.closest('dialog')?.close()}catch(error){app.toast(error.message)}
  };
}

export function bindSections(app,root){
  const mode=app.v.id,layout=root.querySelector('[data-tv-sections]');
  const columns=[...layout.children],saved=pref(app.s,storage(mode),null);
  const lookup=()=>new Map([...layout.querySelectorAll('section[data-box]')].map(el=>[el.dataset.box,el]));
  const order=sectionOrder(mode,saved);
  const mobile=()=>root.getBoundingClientRect().width<=(mode==='week'?570:574);
  const tabs=root.querySelector('.wh-switch');
  const visible=k=>!!root.querySelector(`section[data-box="${k}"]`);
  // Order is a browser preference. Moving nodes preserves active drafts, live
  // timers and all handlers, including the workbench's separate row drags.
  function apply(next){
    const records=lookup();
    const both=next.columns.every(group=>group.some(k=>records.has(k)));
    const displayed=both?next.columns:defaults[mode];
    displayed.forEach((group,i)=>{
      for(const key of group)if(records.has(key))columns[i].append(records.get(key));
    });
    order.columns=displayed.map(group=>[...group]);order.mobile=next.mobile.slice();
    order.mobile.forEach((key,i)=>{
      records.get(key)?.style.setProperty('--tv-place',String(i));
      const tab=tabs?.querySelector(`[data-mobile-box="${key}"]`);
      if(tab)tabs.append(tab);
    });
  }
  apply(order);
  const grip=el=>el?.closest?.('[data-desk-section-drag],[data-mobile-box]');
  const id=el=>el?.dataset.deskSectionDrag||el?.dataset.mobileBox;
  function save(key,target,after,reset=false){
    if(!root.isConnected||mode!==app.v.id)throw Error('页面已变化，请重新选择分区。');
    const next=reset?sectionOrder(mode):moveSection(order,key,target,after,mobile(),visible);
    writePref(app.s,storage(mode),next);
    apply(next);
    const button=mobile()&&tabs?tabs.querySelector(`[data-mobile-box="${key}"]`):
      root.querySelector(`[data-desk-section-drag="${key}"]`);
    button?.focus({preventScroll:true});button?.scrollIntoView({block:'nearest',inline:'nearest'});
    app.toast(reset?'已恢复当前排版的默认分区':'已调整'+names[key]+'的位置');
  }
  const move=(...args)=>{try{save(...args)}catch(error){app.toast(error.message)}};
  function position(key){
    const locations=(mobile()?order.mobile:order.columns.flat()).filter(k=>k!==key&&visible(k));
    const values=locations.flatMap(k=>[['before:'+k,'在「'+names[k]+'」之前'],['after:'+k,'在「'+names[k]+'」之后']]);
    values.push(['reset','恢复当前排版的默认分区']);
    app.editor.show('移动分区',`<p>${h(names[key])}</p>
       <label class="field"><span>放置位置</span><select name="where">${values.map(([k,v])=>option(k,v,'')).join('')}</select></label>
       <small>窄窗顺序与桌面分栏分别保存。移出最后一个可见分区时，会与目标分区交换。</small>`,({where})=>{
      const [how,k]=where.split(':');save(key,k,how==='after',how==='reset');
    },'应用位置');
  }
  const mime='text/desk-section';
  let source='',target=null,after=false,pointer=null,ignoreClick=false;
  function clear(){
    if(target)target.removeAttribute('data-tv-drop');
    target=null;
  }
  function stop(){
    source='';pointer=null;clear();root.removeAttribute('data-tv-dragging');
  }
  function destination(el,y,x){
    const next=el?.closest?.('[data-mobile-box],section[data-box]');
    const key=next?.dataset.mobileBox||next?.dataset.box;
    if(!source||!key||key===source||!root.contains(next)){clear();return false}
    const r=next.getBoundingClientRect();
    const horizontal=!!next.dataset.mobileBox;
    const trailing=horizontal?x>=r.x+r.width/2:y>=r.y+r.height/2;
    if(target!==next||after!==trailing){
      clear();target=next;after=trailing;
      target.dataset.tvDrop=horizontal?(after?'right':'left'):(after?'after':'before');
    }
    return true;
  }
  function drop(){
    const key=source,near=target?.dataset.mobileBox||target?.dataset.box;
    stop();if(key&&near)move(key,near,after);
  }
  root.addEventListener('click',e=>{
    const el=grip(e.target);if(!el)return;
    if(ignoreClick){e.preventDefault();e.stopImmediatePropagation();return}
    if(el.matches('.tv-handle')){
      e.stopImmediatePropagation();position(id(el));
    }
  },true);
  root.addEventListener('keydown',e=>{
    const el=grip(e.target);if(!el||e.isComposing||!e.altKey)return;
    if(e.key==='Enter'){e.preventDefault();e.stopImmediatePropagation();position(id(el));return}
    if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key))return;
    e.preventDefault();e.stopImmediatePropagation();
    const key=id(el),small=mobile();
    const lists=(small?[order.mobile]:order.columns).map(a=>a.filter(visible));
    const col=lists.findIndex(c=>c.includes(key));if(col<0)return;
    const index=lists[col].indexOf(key);
    const step=e.key==='ArrowDown'||e.key==='ArrowRight'?1:-1;
    const within=small||e.key==='ArrowUp'||e.key==='ArrowDown';
    const other=lists[col+step];
    const near=within?lists[col][index+step]:other?.[Math.min(index,other.length-1)];
    if(near)move(key,near,within&&step>0);
  },true);
  root.addEventListener('dragstart',e=>{
    const el=grip(e.target);if(!el||!e.dataTransfer)return;
    source=id(el);e.stopPropagation();
    e.dataTransfer.setData(mime,source);e.dataTransfer.effectAllowed='move';
    root.dataset.tvDragging=source;
  });
  root.addEventListener('dragover',e=>{
    if(!source)return;
    e.stopPropagation();
    if(destination(e.target,e.clientY,e.clientX)){e.preventDefault();e.dataTransfer.dropEffect='move'}
  });
  root.addEventListener('dragleave',e=>{if(source&&!root.contains(e.relatedTarget))clear()});
  root.addEventListener('drop',e=>{
    if(!source)return;
    e.preventDefault();e.stopPropagation();
    if(e.dataTransfer?.getData(mime)===source&&destination(e.target,e.clientY,e.clientX))drop();
    else stop();
  });
  root.addEventListener('dragend',stop);
  root.addEventListener('pointerdown',e=>{
    const el=grip(e.target);
    if(!el||e.pointerType!=='touch')return;
    pointer={id:e.pointerId,x:e.clientX,y:e.clientY,el};el.setPointerCapture(e.pointerId);
  });
  root.addEventListener('pointermove',e=>{
    if(pointer?.id!==e.pointerId)return;
    if(!source){
      if(Math.hypot(pointer.x-e.clientX,pointer.y-e.clientY)<8)return;
      source=id(pointer.el);root.dataset.tvDragging=source;
    }
    destination(document.elementFromPoint(e.clientX,e.clientY),e.clientY,e.clientX);
    if(e.clientY<90)window.scrollBy(0,-14);
    if(e.clientY>innerHeight-44)window.scrollBy(0,14);
  });
  root.addEventListener('pointerup',e=>{
    if(pointer?.id!==e.pointerId)return;
    if(source){ignoreClick=true;setTimeout(()=>ignoreClick=false,360);drop()}
    pointer=null;
  });
  root.addEventListener('pointercancel',e=>{if(pointer?.id===e.pointerId)stop()});
}
