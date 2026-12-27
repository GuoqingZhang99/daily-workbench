import {art} from './desk-icons.js';

export function taskWindow(html,total,limit){
  return `<div class="ah-taskrows ah-list-window" role="region" aria-label="任务列表" data-visible-rows="${limit}"
    style="--ah-rows:${limit}" ${total>limit?'tabindex="0" aria-describedby="ah-range"':''}>${html}</div>`;
}
export function windowControls(total,limit){
  if(total<=limit)return '';
  return `<span class="ah-pages" title="可在任务列表内上下滚动">
    <button type="button" data-ah-page="-1" aria-label="向上滚动任务列表" disabled>${art('up',14)}</button>
    <span id="ah-range">1–${limit} / ${total}</span>
    <button type="button" data-ah-page="1" aria-label="向下滚动任务列表">${art('down',14)}</button></span>`;
}

const windows=new WeakMap();
const scope=v=>JSON.stringify([v.date,v.taskGroup||'pending',v.atlasFilters?.project||'',
  v.atlasFilters?.mark||'all',v.atlasFilters?.sort||'rank']);

// A refresh replaces every row. Keep the first visible task as the anchor
// within a tab, while a hard reload needs only a numerical offset.
export function bindTaskWindow(app,desk,root){
  windows.get(desk)?.();
  if(root.dataset.home!=='atlas')return;
  const {v,s}=app;
  const area=root.querySelector('.ah-tasks'),list=area?.querySelector('.ah-list-window');
  const key=scope(v),storage='desk:'+s.workspace+':atlas-task-window';
  let previous=v.atlasTaskScroll;
  if(!previous){
    try{
      const saved=JSON.parse(sessionStorage.getItem(storage));
      if(saved?.key===key&&Number.isFinite(saved.index)&&saved.index>=0)previous=saved;
    }catch{}
  }
  if(previous?.key!==key)previous=null;
  v.atlasTaskScroll=previous||{key,index:0};
  if(!list)return;

  const controls=area.querySelector('.ah-pages'),limit=Number(list.dataset.visibleRows);
  const rows=list.children,total=rows.length;
  let height=rows[0].getBoundingClientRect().height;
  const getIndex=id=>Array.prototype.findIndex.call(rows,node=>node.dataset.item===id);
  function save(){
    if(!list.isConnected||!height)return;
    // Chromium can dispatch scroll before ResizeObserver when a shorter
    // row clamps the bottom offset. Let the observer restore the old index
    // with the new row height instead of persisting a fractional jump.
    if(Math.abs(list.scrollHeight-total*height)>1)return;
    const index=list.scrollTop/height,at=Math.floor(index);
    v.atlasTaskScroll={key,index,anchor:rows[at]?.dataset.item};
    try{sessionStorage.setItem(storage,JSON.stringify({key,index}))}catch{}
    if(controls){
      const start=Math.min(total-limit,Math.max(0,Math.round(index)));
      const text=`${start+1}–${start+limit} / ${total}`;
      const range=controls.querySelector('#ah-range');
      if(range.textContent!==text)range.textContent=text;
      controls.firstElementChild.disabled=list.scrollTop<1;
      controls.lastElementChild.disabled=list.scrollHeight-list.scrollTop-list.clientHeight<1;
    }
  }
  function restore(saved){
    if(!height)return;
    area.style.setProperty('--ah-scrollbar',list.offsetWidth-list.clientWidth+'px');
    let index=saved?.index||0;
    if(index>0&&saved.anchor){
      const position=getIndex(saved.anchor);
      if(position>=0)index=position+(index%1);
    }
    if(saved?.moved){
      const position=getIndex(saved.moved);
      if(position>=0)index=Math.max(position-limit+1,Math.min(position,index));
    }
    list.scrollTop=index*height;
    save();
  }
  list.addEventListener('scroll',save,{passive:true});
  area.addEventListener('desk:sorted',e=>{
    // Manual ordering can replace an explicit sort. Preserve its viewport
    // instead of treating this as a newly selected sort in the column header.
    v.atlasTaskScroll={key:scope(v),index:list.scrollTop/height,moved:e.detail.id};
  });
  controls?.addEventListener('click',e=>{
    const button=e.target.closest('[data-ah-page]');
    if(!button||button.disabled)return;
    list.scrollBy(0,Number(button.dataset.ahPage)*list.clientHeight);
    save();
  });
  restore(previous);
  const observer=new ResizeObserver(()=>{
    if(!list.isConnected){observer.disconnect();return}
    const size=rows[0].getBoundingClientRect().height;
    if(!size)return;
    height=size;restore(v.atlasTaskScroll);
  });
  observer.observe(list);
  windows.set(desk,()=>observer.disconnect());
}
