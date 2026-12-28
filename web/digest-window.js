// Group headings and expanded notes have their own height. Render every task
// first, then measure the end of the requested row instead of dropping rows
// before grouping (which could hide an entire state).
export function digestWindow(html,total,limit,expanded=false){
  if(!total)return html;
  const capped=total>limit&&!expanded;
  return `<div class="digest-window ah-taskrows" data-visible-rows="${limit}" role="region"
    aria-label="事务列表，共 ${total} 项${capped?'，可上下滚动':''}"
    ${capped?'tabindex="0" style="overflow-y:auto;overflow-x:hidden;scrollbar-width:thin;overscroll-behavior-y:contain"':''}>${html}</div>`;
}

const windows=new WeakMap();
export function bindDigestWindow(host,scope){
  const old=windows.get(host);
  old?.observer.disconnect();
  windows.delete(host);
  const list=host.querySelector('.digest-window[tabindex]');
  if(!list)return;
  const rows=list.querySelectorAll('[data-row],[data-desk-row]');
  const limit=Number(list.dataset.visibleRows),end=rows[limit-1];
  if(!end||rows.length<=limit)return;
  const key=JSON.stringify(scope);
  const view={key,offset:old?.key===key?old.offset:0};
  const resize=()=>{
    if(!list.isConnected){view.observer.disconnect();return}
    const height=end.getBoundingClientRect().bottom-list.getBoundingClientRect().top+list.scrollTop;
    if(height<=0)return;
    const target=Math.ceil(height)+'px';
    if(list.style.maxHeight!==target)list.style.maxHeight=target;
    list.scrollTop=view.offset;
  };
  list.addEventListener('scroll',()=>{view.offset=list.scrollTop},{passive:true});
  view.observer=new ResizeObserver(resize);
  windows.set(host,view);
  view.observer.observe(list);
  view.observer.observe(end);
  resize();
}
