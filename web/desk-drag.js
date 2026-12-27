import {h,active} from './ui.js';
import {pref,writePref} from './workspace.js';
import {bindPointerDrag} from './drag-pointer.js';
import {setDeskSort} from './desk-sort.js';
import {inspectSlot,plannerContext,suggestSlot,slotCommand} from './planner.js';

// Order is a display preference. It must never change a task's owner, state,
// due date, project progress, last-edit time, or an immutable review.
const groupKey=(key,v)=>'order.'+key+(key==='tasks'?'.'+v.date:'');
const itemId=o=>o?.id??o?.item?.id??o?.task?.id;
export function manualOrder(s,key,rows,v={}){
  const saved=pref(s,groupKey(key,v),[]);
  if(!Array.isArray(saved)||!saved.length)return [...rows];
  const order=new Map(saved.map((id,index)=>[id,index]));
  return [...rows].sort((a,b)=>(order.get(itemId(a))??Infinity)-(order.get(itemId(b))??Infinity));
}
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

import {canArrange} from './task-state.js';

const kind='application/x-desk-arrange';
const minutes=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
const clock=t=>String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0');
const display=x=>x.time+' – '+clock(minutes(x.time)+x.minutes);
const selector='[data-desk-slot],[data-desk-task],[data-desk-row]';
const zoneSelector='[data-desk-slot],[data-desk-locked],[data-desk-time]';
const records=list=>[...list.querySelectorAll('[data-desk-row]')].filter(el=>el.closest('[data-desk-list]')===list&&el.getClientRects().length);
const recordId=el=>el.dataset.deskTask||el.dataset.deskRow;
const whenFor=(s,info)=>s.plannerCalendar?.visible??s.activeSlots;
const duration=t=>Math.min(1440,Math.max(1,t?.details?.estimate||30));
const outside=(ctx,day)=>!!ctx.plannerCalendar&&(day<ctx.plannerCalendar.start||day>=ctx.plannerCalendar.end);
const byTime=(a,b)=>a.time.localeCompare(b.time)||a.minutes-b.minutes;
const eligible=t=>canArrange(t)||t?.kind==='feedback'&&active(t)&&!t.details.private&&!t.details.trashedAt;
const daySlots=(ctx,day,skip)=>whenFor(ctx).filter(x=>x.day===day&&x.id!==skip&&x.busy!==false).sort(byTime);
const pickSlot=(s,id)=>s.slots.find(x=>x.id===id);
// No relationship means a new follow-up. Existing but inactive responses must
// never be interpreted as permission to silently create a replacement task.
function followupsFor(s,item){
  if(item.kind!=='feedback')return null;
  const links=s.edges.filter(e=>e.role==='responds'&&e.src===item.id);
  return links.length?links.map(e=>s.map.get(e.dst)).filter(t=>t?.kind==='task'&&canArrange(t)):null;
}
function feedbackProjects(s,item){
  return s.edges.filter(e=>e.role==='related'&&(e.src===item.id||e.dst===item.id))
    .map(e=>s.map.get(e.src===item.id?e.dst:e.src)).filter(p=>p?.kind==='project'&&canArrange(p));
}
function dataFor(s,el){
  const slot=el.dataset.deskSlot?pickSlot(s,el.dataset.deskSlot):undefined;
  const id=slot?.target||recordId(el),item=id?s.map.get(id):null;
  if(!item||item.details.private||item.details.trashedAt||item.archived)return null;
  if(el.dataset.deskSlot&&!canArrange(item))return null;
  const group=el.closest('[data-desk-list]'),followups=followupsFor(s,item);
  return {item,slot,el,group,followups,canSchedule:eligible(item)&&followups?.length!==0}
}

// The item under the pointer is a landmark. Above it, prefer the open interval
// immediately before its start. Below it, try its end. No adjacent slot is ever
// moved as a side effect. The user sees exact times before accepting a collision.
export function insertionTime(ctx,{day,length,skip,anchor,after,exact}){
  const busy=daySlots(ctx,day,skip);
  if(exact&&/^([01]\d|2[0-3]):[0-5]\d$/.test(exact))return exact;
  if(anchor){
    const start=minutes(anchor.time);
    let t=after?start+anchor.minutes:start-length;
    if(t+length>1440)t=start-length;
    if(t<0)t=0;
    return clock(t);
  }
  const last=busy.at(-1);
  if(last&&minutes(last.time)+last.minutes+length<=1440)return clock(minutes(last.time)+last.minutes);
  return suggestSlot(busy,day,length,540,1440,skip)||suggestSlot(busy,day,length,0,1440,skip)||'09:00';
}
function makeDrop(app,data,{area,target,after,day=area?.dataset.deskAgenda||app.v.date,time,minutes:amount},google){
  const {followups}=data;
  if(followups?.length>1)return {choice:'选择跟进任务'};
  const item=followups?.[0]||data.item;
  const ctx=plannerContext(app.s,google);
  const slotId=target?.dataset.deskSlot,locked=target?.dataset.deskLocked;
  const anchor=slotId?pickSlot(app.s,slotId):locked?whenFor(ctx).find(x=>x.google&&x.day===day&&x.time===locked):null;
  const booked=item.kind==='task'?app.s.activeSlots.filter(z=>z.target===item.id&&(followups||z.day===day))
    .sort((a,b)=>a.day.localeCompare(b.day)||byTime(a,b)):[];
  if(!data.slot&&!data.addSlot&&booked.length>1)return {choice:'选择要移动的时段',booked,item};
  const existing=data.slot||(booked.length===1?booked[0]:undefined);
  const length=amount||existing?.minutes||duration(item);
  time??=insertionTime(ctx,{day,length,skip:existing?.id,anchor,after,exact:target?.dataset.deskTime});
  const proposal={target:item.id,day,time,minutes:length};
  const check=inspectSlot(ctx,proposal,existing);
  return {proposal,check,item,existing};
}
function labelOf(s,slot){
  return slot.google?'Google 日历':s.map.get(slot.target)?.title||'已安排时段';
}
function suggest(ctx,next,prev){
  const busy=daySlots(ctx,next.day,prev?.id);
  const at=minutes(next.time);
  const times=new Set([0,9*60]);
  for(const x of busy){
    times.add(minutes(x.time)-next.minutes);
    times.add(minutes(x.time)+x.minutes);
  }
  const valid=[...times].filter(t=>!(prev&&prev.day===next.day&&prev.minutes===next.minutes&&t===minutes(prev.time))&&t>=0&&t+next.minutes<=1440&&busy.every(x=>minutes(x.time)+x.minutes<=t||minutes(x.time)>=t+next.minutes));
  valid.sort((a,b)=>Math.abs(a-at)-Math.abs(b-at)||a-b);
  return valid.length?clock(valid[0]):null;
}
// A drag, a keyboard shortcut and a direct feedback action use the same
// identity resolution. The original row still owns manual ordering.
function arrange(app,source,placement,options){
  const base=app.s.version;
  if(!eligible(source.item)||source.followups?.length===0)throw Error('该记录已不能安排日程');
  const drop=makeDrop(app,source,placement,options.google??app.v.google);
  const {item,existing,proposal,choice,booked}=drop;
  if(!choice)return openSheet(app,{item,slot:existing,feedback:source.followups?source.item:null},proposal,options);
  const rows=booked||source.followups;
  const name=booked?'oldSlot':'followup';
  const label=booked?'原时段':'跟进任务';
  const labels=rows.map(r=>booked?r.day+' '+display(r):r.title+' · '+(app.s.map.get(r.parent)?.title||'独立任务'));
  const values=rows.map((r,i)=>{
    const duplicate=labels.indexOf(labels[i])!==labels.lastIndexOf(labels[i]);
    return `<option value="${h(r.id)}">${h(labels[i]+(duplicate?' · '+r.id.slice(-6):''))}</option>`;
  }).join('');
  const extra=booked&&!source.followups?'<option value="new">另加一段，保留原安排</option>':'';
  app.editor.show(choice,`<strong>${h((item||source.item).title)}</strong>
    <p class="da-info">${booked?'只移动选中的一段。':'选择要安排的已有任务。'}</p>
    <label class="field"><span>${label}</span><select name="${name}" required><option value="">请选择</option>${values}${extra}</select></label>`,o=>{
    if(app.s.version!==base)throw Error('日程已变化，请重新拖放');
    const selected=rows.find(x=>x.id===o[name]);
    if(!selected&&!(extra&&o[name]==='new'))throw Error('请重新选择'+label);
    const next=booked?{...source,slot:selected,addSlot:!selected}:{...source,followups:[selected]};
    arrange(app,next,placement,options);
    return false;
  },'预览新时间');
}
export function scheduleSheet(app,source,placement={},options={}){
  if(source.item?.kind==='feedback'){
    return arrange(app,{...source,followups:followupsFor(app.s,source.item)},placement,options);
  }
  return openSheet(app,source,placement,options);
}
function openSheet(app,source,{day=app.v.date,time,minutes:amount}={},options={}){
  const {s,v}=app,base=s.version,existing=source.slot,item=source.item,google=options.google??v.google;
  if(!eligible(item))throw Error('该记录已不能安排日程');
  if(existing&&(existing.target!==item.id||existing.google||existing.readOnly))throw Error('该时段不能调整，请重新选择');
  const ctx=plannerContext(s,google);
  const feedback=item.kind==='feedback',newTitle=feedback?'跟进 · '+item.title:item.title;
  const projects=feedback?feedbackProjects(s,item):[];
  const len=amount||existing?.minutes||duration(item);
  const time0=time||insertionTime(ctx,{day,length:len,skip:existing?.id});
  const before=existing?'原安排 '+existing.day+' '+display(existing):'新增本机时段';
  const existingForItem=s.activeSlots.filter(x=>x.target===item.id&&x.day===day&&x.id!==existing?.id);
  const beforeInfo=existingForItem.length?'同一项在当天另有 '+existingForItem.length+' 段。':'';
  const parent=projects.length?`<label class="field"><span>所属项目</span><select name="parent">
    <option value="">独立任务</option>${projects.map(p=>`<option value="${h(p.id)}" ${projects.length===1?'selected':''}>${h(p.title)}</option>`).join('')}</select></label>`:'';
  const willMakeTask=feedback?`<label class="field"><span>跟进任务名称</span><input name="title" value="${h(newTitle.slice(0,240))}" required maxlength="240"></label>${parent}<p class="da-info">将创建关联任务，反馈改为跟进中。反馈正文保留在原记录。</p>`:
    source.feedback?`<p class="da-info">沿用反馈「${h(source.feedback.title)}」的跟进任务。</p>`:'';
  const body=`<div class="da-sheet"><b>${h(item.title)}</b><p class="da-info">${h(before)}。${h(beforeInfo)}期限和原计划保持不变。</p>${willMakeTask}
    <div class="da-grid">
    <label class="field"><span>日期</span><input type="date" name="day" required value="${day}"></label>
    <label class="field"><span>开始</span><input type="time" name="time" required value="${time0}"></label>
    <label class="field"><span>时长（分钟）</span><input type="number" name="minutes" min="1" max="1440" required value="${len}"></label>
    </div><div data-placement aria-live="polite"></div>
    <label class="checklabel" data-overlap hidden><input type="checkbox" name="overlap">保留重叠，不移动其他安排</label>
    ${existing?'<button type="button" class="btn text danger" data-remove-slot>移除此时段</button>':''}</div>`;
  const output=()=>document.querySelector('#editor [data-placement]');
  app.editor.show(existing?'调整日程':feedback?'安排跟进':'加入日程',body,async(o,fd,form)=>{
    if(form.dataset.committing)return false;
    const plan={target:item.id,day:o.day,time:o.time,minutes:Number(o.minutes)};
    const result=inspectSlot(ctx,plan,existing);
    if(result.error)throw Error(result.error);
    if(result.unchanged)throw Error('开始时间与时长未改变');
    if(result.overlaps.length&&!o.overlap)throw Error('当前时刻有冲突，请选择空档或明确允许重叠');
    const commands=feedback?[
      {op:'create',kind:'task',title:o.title.trim(),parent:o.parent||null},
      {op:'decide',id:item.id,state:'following',target:'$0'},
      {op:'slot',...plan,target:'$0',overlap:!!o.overlap}
    ]:[slotCommand(ctx,plan,existing,!!o.overlap)];
    // Older drags linked the task without updating the feedback state. The
    // edge already exists, so decide must not receive target a second time.
    if(source.feedback&&source.feedback.state!=='following'){
      commands.push({op:'decide',id:source.feedback.id,state:'following'});
    }
    form.dataset.committing='1';
    try{
      const receipt=await app.execute(commands,base);
      if(existing||!feedback){
        const id=existing?.id||receipt.result[0]?.id;
        const el=document.getElementById('toast');app.toast('已安排 '+plan.time+' – '+clock(minutes(plan.time)+plan.minutes));
        if(id&&el){
          const undo=document.createElement('button');undo.className='bin-undo';undo.textContent='撤销';undo.type='button';
          undo.onclick=async()=>{
            const slot=pickSlot(app.s,id);
            if(!slot||app.s.version!==receipt.version){app.toast('日程已变化，请从时间块重新调整');return}
            try{
              const restore=existing?{op:'slot',id,rev:slot.rev,day:existing.day,time:existing.time,minutes:existing.minutes,overlap:true}:{op:'slot',id,rev:slot.rev,remove:true};
              await app.execute([restore],receipt.version);app.toast('已撤销排期');
              if(options.afterSave)options.afterSave();
            }catch(err){app.toast(err.message)}
          };el.append(undo);
        }
      }
      if(options.afterSave){options.afterSave();return false}
    }finally{delete form.dataset.committing}
  },existing?'保存调整':feedback?'创建跟进并安排':'确认安排');
  const form=document.querySelector('#editor'),target=output(),overlap=form.querySelector('[data-overlap]');
  const draw=()=>{
    const fields=form.elements;
    const plan={target:item.id,day:fields.day.value,time:fields.time.value,minutes:fields.minutes.valueAsNumber};
    const info=inspectSlot(ctx,plan,existing);
    overlap.hidden=!info.overlaps?.length;
    fields.overlap.checked=false;
    if(info.error){target.textContent=info.error;return}
    const conflict=info.overlaps.length;
    const alt=conflict&&suggest(ctx,plan,existing);
    target.innerHTML=`<div class="da-confirm"><span>${h(plan.day)}</span> <strong>${display(plan)}</strong></div>`+
      (outside(ctx,plan.day)||google?.mode==='failed'?'<p class="da-warning">这一天只检查了本地时段，Google 日历未加载。</p>':'')+
      (conflict?`<div class="da-warning">${info.overlaps.map(x=>`<p>与 ${h(labelOf(s,x.slot))} ${display(x.slot)} 重叠 ${x.minutes} 分钟</p>`).join('')}
      ${alt?`<button type="button" data-fit="${alt}" class="btn outline">改到 ${alt} 的空档</button>`:''}</div>`:'<p class="da-safe">可用时段</p>');
  };
  for(const name of ['day','time','minutes'])form.elements[name].addEventListener('input',draw);
  target.onclick=e=>{const b=e.target.closest('[data-fit]');if(b){form.elements.time.value=b.dataset.fit;draw()}};
  const remove=form.querySelector('[data-remove-slot]');
  if(remove)remove.onclick=()=>app.editor.confirm('移除这个时段','<p>'+h(display(existing))+' · '+h(item.title)+'</p><p>保留任务、期限和承诺。</p>',async()=>{
    await app.execute([{op:'slot',id:existing.id,rev:existing.rev,remove:true}],base);
    if(options.afterSave){options.afterSave();return false}
  },'移除时段');
  draw();
}

function reorder(app,source,dest,after){
  const {el,group,item}=source;
  if(!group||group!==dest.closest('[data-desk-list]')||el===dest)return;
  const shown=records(group).map(recordId).filter(Boolean);
  const key=group.dataset.deskList,storage=groupKey(key,app.v);
  const old=pref(app.s,storage,[]);
  const order=arrangeIds(old,shown,item.id,recordId(dest),after);
  writePref(app.s,storage,order);
  if(key==='tasks'){
    setDeskSort(app.s,app.v,'default');
    if(app.v.atlasFilters)delete app.v.atlasFilters.sort;
  }
  group.dispatchEvent(new CustomEvent('desk:sorted',{bubbles:true,detail:{key,id:item.id}}));
  app.render();
  const fresh=document.querySelector('[data-desk-list="'+CSS.escape(key)+'"] [data-desk-row="'+item.id+'"]');
  fresh?.querySelector('button')?.focus({preventScroll:true});
  app.toast('已调整顺序');
}
const liveBindings=new WeakMap();
export function bindDeskDrag(app,root,options={}){
  if(!root)return;
  liveBindings.get(root)?.();
  const abort=new AbortController(),s=app.s,base=s.version,google=options.google??app.v.google;
  let source=null,hover=null,indicator=null;
  const listen=(type,fn,extra={})=>root.addEventListener(type,fn,{signal:abort.signal,...extra});
  function clearTarget(){
    if(hover)hover.dest?.classList.remove('da-over','da-before','da-after','da-clash','da-special');
    hover=null;
    indicator?.remove();indicator=null;
  }
  function finish(){
    clearTarget();source?.el?.classList.remove('da-original');source=null;
    root.classList.remove('da-dragging');
  }
  liveBindings.set(root,()=>{abort.abort();finish()});
  function loadElements(){
    for(const el of root.querySelectorAll(selector)){
      const data=dataFor(s,el);
      if(!data)continue;
      if(!data.group&&!data.canSchedule)continue;
      if(el.matches('[data-skip-drag]')||el.querySelector('[contenteditable="true"]'))continue;
      el.draggable=true;
      el.classList.add('da-draggable');
      if(!el.hasAttribute('title'))el.title=!data.canSchedule?'拖动或按 Alt + ↑ ↓ 调整顺序':
        el.dataset.deskSlot?'拖动调整日程，或按 Alt + Enter 编辑':'拖动可调整顺序或排期。Alt + ↑ ↓ 移动，Alt + Enter 安排时间';
    }
  }
  loadElements();
  const observer=new MutationObserver(records=>{if(records.some(x=>[...x.addedNodes].some(n=>n.nodeType===1&&(n.matches(selector)||n.querySelector(selector)))))loadElements()});
  observer.observe(root,{childList:true,subtree:true});
  abort.signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
  function start(el){
    if(!el||!el.draggable)return false;
    source=dataFor(s,el);
    if(!source)return false;
    el.classList.add('da-original');root.classList.add('da-dragging');return true;
  }
  function over(target,x,y){
    if(!source||!target||!root.contains(target))return false;
    // A view can register a specific meaning for a target (a quadrant or day).
    // The shared drag still owns cancellation, the version check and the drop.
    const offer={source:source.el,target};
    source.el.dispatchEvent(new CustomEvent('desk:offer-drop',{bubbles:true,detail:offer}));
    if(offer.accept){
      if(hover?.dest===offer.zone&&hover.accept)return true;
      clearTarget();hover={dest:offer.zone,accept:offer.accept};
      offer.zone.classList.add('da-over','da-special');
      return true;
    }
    const area=target.closest('[data-desk-agenda]');
    let dest,after,drop,show;
    if(area&&source.canSchedule){
      dest=target.closest(zoneSelector);
      if(!dest||!area.contains(dest)){
        const candidates=[...area.querySelectorAll(zoneSelector)].filter(z=>z.getClientRects().length);
        dest=candidates.reduce((best,row)=>{
          const dist=z=>Math.abs(z.getBoundingClientRect().top+z.getBoundingClientRect().height/2-y);
          return !best||dist(row)<dist(best)?row:best
        },null)||area;
      }
      if(dest===source.el||source.slot&&dest.dataset.deskSlot===source.slot.id){clearTarget();return false}
      const r=dest.getBoundingClientRect();after=dest===area||y>=r.top+r.height/2;
      drop=makeDrop(app,source,{area,target:dest,after},google);
      show=drop.choice||drop.check.error||display(drop.proposal)+(drop.check.overlaps?.length?' · 有冲突':'');
    }else{
      dest=target.closest('[data-desk-row]');
      if(!source.group||!dest||dest===source.el||dest.closest('[data-desk-list]')!==source.group){clearTarget();return false}
      const r=dest.getBoundingClientRect();after=y>=r.top+r.height/2;show=after?'放在下方':'放在上方';
    }
    if(hover?.dest===dest&&hover.after===after)return true;
    clearTarget();hover={dest,after,area,drop};
    dest.classList.add('da-over',after?'da-after':'da-before');
    if(drop?.check?.error||drop?.check?.overlaps?.length)dest.classList.add('da-clash');
    indicator=document.createElement('div');indicator.className='da-tip';indicator.textContent=show;
    (dest.closest('dialog')||document.body).append(indicator);
    const rect=dest.getBoundingClientRect(),parent=indicator.offsetParent;
    const pos=parent&&parent!==document.body?parent.getBoundingClientRect():{x:0,y:0};
    const left=Math.max(9,Math.min(innerWidth-indicator.offsetWidth-9,rect.right-indicator.offsetWidth));
    indicator.style.left=left-pos.x+'px';indicator.style.top=(Math.max(4,Math.min(innerHeight-36,(after?rect.bottom:rect.top)-32))-pos.y)+'px';
    return true;
  }
  function commit(){
    const origin=source,end=hover;finish();
    if(!origin||!end)return;
    if(base!==app.s.version){app.toast('数据刚刚更新，请重新拖放');return}
    try{
      if(end.accept){end.accept();return}
      if(end.area){
        arrange(app,origin,{area:end.area,target:end.dest,after:end.after},options);
      }else reorder(app,origin,end.dest,end.after);
    }catch(err){app.toast(err.message)}
  }
  listen('dragstart',e=>{
    if(e.target.closest('input,textarea,select,[contenteditable="true"],[data-desk-section-drag]'))return;
    if(e.dataTransfer?.types?.includes('text/desk-section'))return;
    const el=e.target.closest(selector);
    if(!start(el))return;
    e.dataTransfer.effectAllowed='copyMove';
    e.dataTransfer.setData(kind,source.item.id);
  });
  listen('dragover',e=>{
    if(!source)return;
    if(over(e.target,e.clientX,e.clientY)){e.preventDefault();e.dataTransfer.dropEffect='move'}
  });
  listen('dragleave',e=>{if(!root.contains(e.relatedTarget))clearTarget()});
  listen('dragend',finish);
  listen('drop',e=>{
    if(!source)return;
    if(over(e.target,e.clientX,e.clientY)){e.preventDefault();e.stopPropagation();commit()}
    else finish()
  });
  listen('keydown',e=>{
    if(!e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||!['ArrowUp','ArrowDown','Enter'].includes(e.key)||e.defaultPrevented)return;
    if(e.target.closest('input,select,textarea'))return;
    const el=e.target.closest(selector),origin=el&&dataFor(s,el);if(!origin)return;
    try{
      if(e.key==='Enter'){
        e.preventDefault();
        if(!origin.canSchedule)return app.toast('该记录当前不可排期');
        arrange(app,origin,{day:origin.slot?.day||app.v.date,time:origin.slot?.time},options);
      }else if(origin.group){
        const rows=records(origin.group),lower=e.key==='ArrowDown',dest=rows[rows.indexOf(el)+(lower?1:-1)];
        if(dest){e.preventDefault();reorder(app,origin,dest,lower)}
      }
    }catch(err){app.toast(err.message)}
  });
  bindPointerDrag(root,{selector,ignore:'[data-desk-section-drag]',start,over,commit,finish,signal:abort.signal});
}
