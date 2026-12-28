// Each layout owns its geometry. Keep transient scroll and focus state in
// that document only, including when a background refresh replaces its rows.
export function createAgendaWindow(){
  const places=new Map();
  let list,key,focus,resize,changes;
  function capture(){
    if(!list?.clientHeight)return;
    const {scrollTop,scrollHeight,clientHeight}=list;
    places.set(key,{top:scrollTop,bottom:scrollTop>0&&scrollHeight-clientHeight-scrollTop<1,
      focus,focused:document.activeElement===list});
    if(places.size>30)places.delete(places.keys().next().value);
  }
  function reveal(target,id){
    if(!list.clientHeight||!target||!list.contains(target)){if(!target)focus='';return}
    if(id&&focus===id)return;
    focus=id;
    const item=target.getBoundingClientRect(),view=list.getBoundingClientRect();
    if(item.top<view.top)list.scrollTop+=item.top-view.top;
    else if(item.bottom>view.bottom)list.scrollTop+=item.bottom-view.bottom;
  }
  function bind(next,{day,active,focusId}={}){
    resize?.disconnect();changes?.disconnect();
    list?.removeEventListener('scroll',capture);
    list=next;key=day;
    if(!list)return;
    const saved=places.get(key);
    focus=saved?.focus||'';
    function current(){
      if(next!==list)return;
      const node=list.querySelector('[data-live-focus][data-focus-id]');
      reveal(node,node?.dataset.focusId||'');
      capture();
    }
    function restore(){
      if(next!==list||!list.clientHeight)return;
      resize?.disconnect();
      list.scrollTop=saved?.bottom?list.scrollHeight:saved?.top||0;
      const node=list.querySelector('[data-live-focus][data-focus-id]')||active;
      reveal(node,node?.dataset.focusId||focusId||'');
      if(saved?.focused&&document.activeElement===document.body)list.focus({preventScroll:true});
      capture();
    }
    list.addEventListener('scroll',capture,{passive:true});
    // The outline, table and scheduling layouts can mark focus in place.
    changes=new MutationObserver(current);
    changes.observe(list,{subtree:true,attributes:true,attributeFilter:['data-live-focus','data-focus-id']});
    if(list.clientHeight)restore();
    else{resize=new ResizeObserver(restore);resize.observe(list)}
  }
  return {capture,bind};
}
