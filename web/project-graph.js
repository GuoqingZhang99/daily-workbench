import {h,I} from './ui.js';
import {stageLabel} from './task-state.js';
import {statusMark} from './work-status.js';
import {projectDependencies,relationChanges,relationChoices} from './project-dependencies.js';

const width=142,pitch=198;
const names=items=>items.map(t=>t.title).join('、');

function card(s,row,graph,canConnect,position=''){
  const {task:t,blockedBy,done,before,after,canAddAfter}=row;
  const id=h(t.id),label=h(t.title),waiting=blockedBy.length;
  const state=t.archived?'已归档':waiting?'等 '+waiting+' 项':s.busy?.target===t.id?'专注中':
    t.state==='open'?'可开始':stageLabel(t);
  const outside=[...before,...after].filter(x=>!graph.byId.has(x.id));
  const count=outside.filter(x=>x.parent!==t.parent).length;
  const detail=[waiting?'等待 '+names(blockedBy):'',before.length?'前置 · '+names(before):'',
    after.length?'后续 · '+names(after):''].filter(Boolean).join('\n');
  const more=outside.length?'<button type="button" data-pf-rel="'+id+'" title="'+h(detail)+
    '" aria-label="查看图外关系 · '+label+'">'+(count?'外部 '+count:'图外 '+outside.length)+'</button>':'';
  const port=canConnect&&canAddAfter?'<button type="button" class="pg-port" data-pg-port="'+id+
    '" aria-label="连接后续 · '+label+'" title="拖到后续任务，或点选后续" aria-pressed="false">'+I('plus',12)+'</button>':'';
  return '<div class="pg-node" data-pg-node="'+id+'" data-pg-state="'+(waiting?'blocked':done?'done':'open')+'"'+position+'>'+
    '<a href="#item/'+id+'" title="'+label+'">'+label+'</a>'+
    '<div class="pg-state" title="'+h(detail||state)+'">'+I(waiting?'lock':done?'check':'circle',12)+
    '<span>'+h(state)+'</span>'+more+'</div>'+statusMark(s,t,'date')+port+'</div>';
}

function wire(src,dst,offset,lane,canConnect){
  const from=src.row.task,to=dst.row.task;
  const locked=!src.row.canAddAfter||!dst.row.canAddBefore;
  const waiting=dst.row.blockedBy.some(t=>t.id===from.id);
  const label=h(from.title+' → '+to.title+(waiting?' · 等待前置':'')+(locked?' · 只读':''));
  const x=src.x+width+(canConnect&&src.row.canAddAfter?8:0),y=src.center,u=dst.x-4,v=dst.center+offset;
  // A direct link may skip a whole column. Route it above the intervening
  // cards, leaving the target arrow visible even when several edges join.
  const path=lane==null?`M${x} ${y} C${x+21} ${y} ${u-21} ${v} ${u} ${v}`:
    `M${x} ${y} q12 0 12 -12 V${lane+8} q0 -8 8 -8 H${u-21} q8 0 8 8 V${v-12} q0 12 13 12`;
  return '<g data-pg-edge data-from="'+h(from.id)+'" data-to="'+h(to.id)+'" class="pg-edge'+(waiting?' pg-wait':'')+
    '" role="button" aria-label="'+label+'" '+(locked?'aria-disabled="true"':'tabindex="0"')+'><title>'+label+'</title>'+
    '<path class="pg-hit" d="'+path+'"/><path class="pg-stroke" d="'+path+'"/>'+
    '<path class="pg-arrow" d="M'+(u-6)+' '+(v-4)+'l6 4 -6 4"/></g>';
}

export function projectGraph(s,p,graph){
  if(!graph.rows.length)return '';
  // Reserve one compact date line only when the graph needs it. Wires and
  // ports use the same card height, including when a task gains a deadline.
  const height=graph.rows.some(r=>r.task.due)?88:70,step=height+16;
  const canConnect=graph.rows.length>1&&graph.rows.some(row=>row.canAddBefore);
  const local=t=>graph.byId.has(t.id),separate=[];
  let skips=0;
  const levels=graph.levels.map(group=>group.filter(row=>{
    const prev=row.before.filter(local);
    for(const t of prev)if(row.level-graph.byId.get(t.id).level>1)skips++;
    if(prev.length||row.after.some(local))return true;
    separate.push(row);
    return false;
  })).filter(group=>group.length);
  const size=Math.max(0,...levels.map(group=>group.length));
  const lanes=Math.min(8,skips);
  const top=14+lanes*9,positions=new Map();
  for(const [i,group] of levels.entries()){
    // Keep forks together without changing the shared task list's order.
    const center=row=>{
      const parents=row.before.map(t=>positions.get(t.id)).filter(Boolean);
      return parents.length?parents.reduce((a,b)=>a+b.y,0)/parents.length:Infinity;
    };
    group.sort((a,b)=>center(a)-center(b));
    const start=top+Math.min(size-group.length,2)*step/2;
    group.forEach((row,j)=>{
      const y=start+j*step;
      positions.set(row.task.id,{row,x:14+i*pitch,y,center:y+height/2});
    });
  }
  const w=levels.length?width+34+(levels.length-1)*pitch:0;
  const tall=top+size*step;
  let n=0;
  const wires=[...positions.values()].map(dst=>{
    const incoming=dst.row.before.filter(local).map(t=>positions.get(t.id)).sort((a,b)=>a.y-b.y);
    return incoming.map((src,i)=>{
      const offset=incoming.length===1?0:Math.round((i/(incoming.length-1)-.5)*26);
      const skip=dst.row.level-src.row.level>1;
      return wire(src,dst,offset,skip?10+9*(n++%lanes):null,canConnect);
    }).join('');
  }).join('');
  const connected=w?'<div class="pg-map" style="width:'+w+'px;height:'+tall+'px">'+
    '<svg class="pg-wires" width="'+w+'" height="'+tall+'" fill="none" aria-label="前置指向后续">'+wires+'</svg>'+
    [...positions.values()].map(({row,x,y})=>card(s,row,graph,canConnect,' style="left:'+x+'px;top:'+y+'px"')).join('')+'</div>':'';
  const others=separate.length?'<div class="pg-separate">'+(w?'<span>无项目内连线</span>':'')+
    separate.map(row=>card(s,row,graph,canConnect)).join('')+'</div>':'';
  const help=canConnect?'拖动或点选 ＋'+(w?'，点线修改':' 连到后续'):w?'关系只读':'暂无项目内连线';
  return '<section class="pf-graph" aria-label="任务依赖图" data-pg-project="'+h(p.id)+'" style="--pg-width:'+width+'px;--pg-height:'+height+'px">'+
    '<div class="pg-tools"><span class="pg-direction">前置 → 后续</span><span role="status">'+help+'</span>'+
    '<div class="pg-actions" hidden><button type="button" data-pg-edit="before">换前置</button>'+
    '<button type="button" data-pg-edit="after">换后续</button><button type="button" data-pg-edit="remove">解除</button></div>'+
    '<button type="button" data-pg-cancel hidden>取消</button>'+
    '<div class="pg-pan" hidden><button type="button" data-pg-pan="-1" aria-label="向左滚动依赖图">'+I('left',15)+'</button>'+
    '<button type="button" data-pg-pan="1" aria-label="向右滚动依赖图">'+I('right',15)+'</button></div></div>'+
    '<div class="pg-scroll" tabindex="0" role="region" aria-label="可滚动的依赖图"><div class="pg-canvas">'+connected+others+
    '<svg class="pg-preview" aria-hidden="true" fill="none"><path/></svg></div></div></section>';
}

// The side being changed is always relative to the fixed task. In particular,
// "after" lets relationChanges invert the arrows for storage in one batch.
function change(s,project,{fixed,side,old},target){
  const p=s.map.get(project),rows=p?.kind==='project'&&projectDependencies(s,p).byId;
  if(!rows||![fixed,old,target].filter(Boolean).every(id=>rows.has(id)))throw Error('项目任务已变化，请重新选择。');
  const row=rows.get(fixed),ids=new Set(row[side].map(x=>x.id));
  if(old&&!ids.delete(old))throw Error('原连线已变化，请重新选择。');
  if(target){
    if(target===old||ids.has(target))throw Error('这两个任务已经相连。');
    ids.add(target);
  }
  const changes=relationChanges(s,row.task,{[side]:ids});
  if(changes.length!==Number(!!old)+Number(!!target))throw Error('连线只读或已变化，请重新选择。');
  return changes;
}

const scrollByView=new WeakMap();
export function bindProjectGraph(app,root){
  const box=root.querySelector('.pf-graph');
  if(!box)return;
  const project=box.dataset.pgProject,view=app.v,{version,workspace}=app.s;
  const scroller=box.querySelector('.pg-scroll'),canvas=box.querySelector('.pg-canvas');
  const status=box.querySelector('[role=status]'),help=status.textContent;
  const menu=box.querySelector('.pg-actions'),cancel=box.querySelector('[data-pg-cancel]');
  const preview=box.querySelector('.pg-preview path');
  const nodes=new Map([...box.querySelectorAll('[data-pg-node]')].map(el=>[el.dataset.pgNode,el]));
  const pan=box.querySelector('.pg-pan');
  const remember=()=>scrollByView.set(view,{left:scroller.scrollLeft,top:scroller.scrollTop});
  function updatePan(){
    const end=scroller.scrollWidth-scroller.clientWidth;
    pan.hidden=end<=1;
    pan.firstElementChild.disabled=scroller.scrollLeft<1;
    pan.lastElementChild.disabled=scroller.scrollLeft>=end-1;
  }
  scroller.scrollTo(scrollByView.get(view)||{});
  scroller.onscroll=()=>{remember();updatePan()};
  const resize=new ResizeObserver(()=>box.isConnected?updatePan():resize.disconnect());
  resize.observe(scroller);
  let draft,selected,drag,frame,moved=false;
  function reset(message=help){
    cancelAnimationFrame(frame);
    draft=selected=drag=null;
    preview.removeAttribute('d');
    box.querySelectorAll('[data-active],[data-drop],[data-target]').forEach(el=>{
      el.removeAttribute('data-active');el.removeAttribute('data-drop');el.removeAttribute('data-target');
    });
    box.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');
    menu.hidden=cancel.hidden=true;
    status.title=status.textContent=message;
  }
  function moveTarget(delta){
    const targets=[...box.querySelectorAll('.pg-node[data-target]>a')];
    const i=targets.indexOf(document.activeElement);
    if(!targets.length)return cancel.focus();
    const next=(i<0?(delta>0?0:-1):i+delta)+targets.length;
    targets[next%targets.length].focus();
  }
  function cancelEdit(){
    const origin=selected||nodes.get(draft?.fixed)?.querySelector('.pg-port');
    reset();
    (origin||scroller).focus({preventScroll:true});
  }
  function begin(fixed,side='after',old,keyboard=false){
    const task=app.s.map.get(fixed);
    draft={fixed,side,old};
    const options=relationChoices(app.s,task)[side];
    for(const {task,disabled,selected} of options){
      const node=nodes.get(task.id);
      if(node&&!disabled&&!selected)node.dataset.target='';
    }
    cancel.hidden=false;
    nodes.get(fixed).dataset.active='';
    nodes.get(fixed).querySelector('.pg-port')?.setAttribute('aria-pressed','true');
    const label=side==='after'?'后续':'前置';
    status.title=status.textContent=box.querySelector('[data-target]')?
      (keyboard?'方向键选':'选择')+label+' · '+task.title:'没有可选的'+label+'任务';
    if(keyboard)moveTarget(1);
  }
  function confirm(edit,target){
    reset();
    const {fixed,old,side}=edit;
    function checked(){
      if(app.v!==view||app.s.version!==version||app.s.workspace!==workspace)
        throw Error('工作区已更新，请重新选择连线。');
      return change(app.s,project,edit,target);
    }
    try{checked()}catch(error){reset(error.message);app.toast(error.message);return}
    const row=(label,id)=>{
      const [a,b]=side==='after'?[fixed,id]:[id,fixed];
      const from=app.s.map.get(a),to=app.s.map.get(b);
      return '<div class="pg-confirm"><small>'+label+'</small><strong>'+h(from.title)+'</strong>'+
        I('arrow',15)+'<strong>'+h(to.title)+'</strong></div>';
    };
    const content=(old?row('解除',old):'')+(target?row('连接',target):'');
    const command=target?old?'改接连线':'添加前置':'解除连线';
    app.editor.show(command,content,async()=>{
      const changes=checked();
      remember();
      await app.execute(changes,version);
      // The replaced view is inert until the confirmation dialog closes.
      document.querySelector('#modal[open]')?.addEventListener('close',()=>{
        if(app.v!==view)return;
        const panel=document.querySelector('.pf-graph .pg-scroll');
        const id=target&&side==='after'?target:fixed;
        const link=panel?.querySelector('[data-pg-node="'+CSS.escape(id)+'"]>a');
        if(!panel||!link)return;
        const r=panel.getBoundingClientRect(),item=link.getBoundingClientRect();
        const visible=item.left>=r.left&&item.right<=r.right&&item.top>=r.top&&item.bottom<=r.bottom;
        (visible?link:panel).focus({preventScroll:true});
      },{once:true});
    },'确认'+command,false,'link');
  }
  function select(edge){
    reset();
    if(edge.hasAttribute('aria-disabled'))return reset('此连线只读');
    selected=edge;
    edge.dataset.active='';
    const {from,to}=edge.dataset;
    status.title=status.textContent=app.s.map.get(from).title+' → '+app.s.map.get(to).title;
    menu.hidden=cancel.hidden=false;
    menu.querySelector('button').focus({preventScroll:true});
  }
  box.onclick=e=>{
    if(moved&&e.detail){moved=false;e.preventDefault();e.stopPropagation();return}
    const step=e.target.closest('[data-pg-pan]')?.dataset.pgPan;
    if(step){scroller.scrollBy(Number(step)*pitch,0);return}
    const node=e.target.closest('[data-pg-node]'),edge=e.target.closest('[data-pg-edge]');
    if(e.target.closest('[data-pg-cancel]'))return cancelEdit();
    const action=e.target.closest('[data-pg-edit]')?.dataset.pgEdit;
    if(action&&selected){
      const {from,to}=selected.dataset;
      if(action==='remove')return confirm({fixed:from,side:'after',old:to});
      menu.hidden=true;
      return action==='before'?begin(to,action,from,!e.detail):begin(from,action,to,!e.detail);
    }
    if(draft&&node){
      e.preventDefault();e.stopPropagation();
      return confirm(draft,node.dataset.pgNode);
    }
    if(edge)return select(edge);
    reset();
    if(e.target.closest('[data-pg-port]'))begin(node.dataset.pgNode,'after',null,!e.detail);
  };
  box.onkeydown=e=>{
    if(e.key==='Escape')return cancelEdit();
    if(draft&&!drag&&e.key.startsWith('Arrow')){
      e.preventDefault();
      return moveTarget(['ArrowRight','ArrowDown'].includes(e.key)?1:-1);
    }
    if(draft&&e.key===' '&&e.target.matches('.pg-node>a')){e.preventDefault();return e.target.click()}
    const edge=e.target.closest('[data-pg-edge]');
    if(edge&&['Enter',' '].includes(e.key)){e.preventDefault();select(edge)}
  };
  // Pointer capture keeps the drag alive when the graph scrolls. Hit testing
  // uses viewport coordinates, including when the workbench is in an iframe.
  function paint(){
    if(!drag||!box.isConnected)return;
    const {x,y}=drag,r=scroller.getBoundingClientRect();
    const speed=(p,a,b)=>p<a+18?-10:p>b-18?10:0;
    scroller.scrollBy(speed(x,r.left,r.right),speed(y,r.top,r.bottom));
    const start=nodes.get(draft.fixed).getBoundingClientRect(),base=canvas.getBoundingClientRect();
    const x0=start.right-base.left,y0=start.top+start.height/2-base.top;
    preview.setAttribute('d',`M${x0} ${y0} C${x0+40} ${y0} ${x-base.left-40} ${y-base.top} ${x-base.left} ${y-base.top}`);
    box.querySelector('[data-drop]')?.removeAttribute('data-drop');
    const over=document.elementFromPoint(x,y)?.closest('[data-pg-node]');
    if(over&&canvas.contains(over))over.dataset.drop='';
    frame=requestAnimationFrame(paint);
  }
  box.onpointerdown=e=>{
    moved=false;
    if(draft||!e.isPrimary||e.button!==0)return;
    const handle=e.target.closest('[data-pg-port],[data-pg-edge]:not([aria-disabled])');
    if(!handle)return;
    reset();
    handle.setPointerCapture(e.pointerId);
    drag={handle,id:e.pointerId,x:e.clientX,y:e.clientY};
  };
  box.onpointermove=e=>{
    if(drag?.id!==e.pointerId)return;
    if(!moved&&Math.hypot(drag.x-e.clientX,drag.y-e.clientY)<5)return;
    drag.x=e.clientX;drag.y=e.clientY;
    if(moved)return;
    moved=true;
    const {pgPort,from,to}=drag.handle.dataset;
    begin(pgPort||from,'after',to);
    if(to)drag.handle.dataset.active='';
    paint();
  };
  box.onpointerup=e=>{
    if(drag?.id!==e.pointerId)return;
    drag=null;
    if(!moved)return;
    const node=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-pg-node]');
    if(node&&canvas.contains(node))confirm(draft,node.dataset.pgNode);
    else reset();
  };
  box.onpointercancel=box.onlostpointercapture=e=>{if(drag?.id===e.pointerId)reset()};
}
