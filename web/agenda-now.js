// Home agendas list appointments in order, without a proportional time grid.
// Anchor the marker to a row boundary so it never strikes through a title.
const agendas='.zone.agenda [data-desk-agenda],.schedule > .slots,section.agenda:not(.zone),section [data-mt-agenda],#schedule > .events';
const minute=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
const pad=n=>String(n).padStart(2,'0');

function appointmentId(el){
  const a=el.dataset;
  if(a.row?.startsWith('s:'))return a.row.slice(2);
  if(a.mtSlot||a.deskSlot)return a.mtSlot||a.deskSlot;
  if(a.act==='event')return a.id;
  if(a.deskLocked){
    const command=a.cmd||el.querySelector('[data-action]')?.dataset.action;
    if(command?.startsWith('google:'))return command.slice(7);
  }
}

// The clock gutter is narrower than a timetable. Make the label fit between
// the actual neighbouring glyphs, including the clickable start of a gap.
function labelOffset(y,upper,lower){
  function bounds(row){
    if(!row||row.hasAttribute('data-agenda-now'))return;
    const clock=row.querySelector('time,.st,.event-time');
    if(!clock)return;
    const range=clock.ownerDocument.createRange();
    range.selectNodeContents(clock);
    return range.getBoundingClientRect();
  }
  const above=bounds(upper),below=bounds(lower);
  const low=above?above.bottom+7-y:-5,high=below?below.top-7-y:5;
  const offset=low>high?(low+high)/2:Math.max(low,Math.min(0,high));
  return Math.round(Math.max(-5,Math.min(5,offset)));
}

function placement(list,data,at){
  const today=new Map(data.slots.filter(x=>x.date===data.today).map(x=>[x.id,x]));
  let past,next,active=false;
  for(const row of list.children){
    const slot=today.get(appointmentId(row));
    if(!slot||!row.getClientRects().length)continue;
    if(minute(slot.start)>at){next=row;break}
    past=row;
    if(minute(slot.end)>at)active=true;
  }
  const above=past?.getBoundingClientRect(),below=next?.getBoundingClientRect();
  // Explicit gap buttons stay usable. Do not put the line through their text.
  const lower=past?past.nextElementSibling:next||list.querySelector('.empty,.quiet,.gap');
  const y=above?above.bottom+Math.min(2,((below?.top??above.bottom)-above.bottom)/2):
    below?.top??(lower||list).getBoundingClientRect().top+1;
  const card=(past||next)?.querySelector('.event-link,.event-info,.event,.sb');
  const left=list.getBoundingClientRect().left;
  return {y,left,x:Math.max(left+40,card?.getBoundingClientRect().left??left+44),
    offset:labelOffset(y,past||lower?.previousElementSibling,lower),
    position:active?'active':past?(next?'gap':'after'):(next?'before':'empty')};
}

export function installAgendaNow(win,{data,day,now,example=false}){
  const doc=win.document;
  if(!doc?.head||!win.MutationObserver)return;
  const sheet=doc.createElement('link');
  sheet.rel='stylesheet';sheet.href=new URL('./agenda-now.css',import.meta.url).href;
  doc.head.append(sheet);
  const line=doc.createElement('span'),time=doc.createElement('time');
  line.className='agenda-now';line.dataset.agendaNow='';
  line.append(time);
  let frame,timer,section,lastDay,lastMinute;
  function schedule(){
    if(!frame)frame=win.requestAnimationFrame(paint);
  }
  const size=new win.ResizeObserver(schedule);
  function mount(target){
    if(target===section&&line.parentNode===target)return;
    size.disconnect();line.remove();
    section?.removeAttribute('data-agenda-clock');
    section=target;
    if(section){
      section.dataset.agendaClock='';
      section.append(line);
      size.observe(section);
    }
  }
  function paint(){
    frame=0;
    if(win.frameElement&&!win.frameElement.getClientRects().length){
      mount(null);return;
    }
    const at=Math.floor(now());
    if(!Number.isFinite(at)||at<0||at>=1440){mount(null);return}
    // The atlas ruler shares this minute tick, including when the agenda
    // panel itself is folded. Neither clock needs to re-render a task list.
    if(data.today!==lastDay||at!==lastMinute){
      lastDay=data.today;lastMinute=at;
      win.dispatchEvent(new win.CustomEvent('desk:agenda-clock',{detail:{day:lastDay,minutes:at}}));
    }
    // Wait for positioning rules on the first load. Rendering a bare time
    // in a flex or grid agenda, even briefly, would change its flow.
    if(!sheet.sheet)return;
    const list=day()===data.today&&doc.querySelector(agendas);
    const host=list&&list.closest('section');
    if(!host||host.closest('dialog')||!list.getClientRects().length){
      mount(null);return;
    }
    mount(host);
    const {x,y,left,position,offset}=placement(list,data,at),box=host.getBoundingClientRect();
    const value=pad(Math.floor(at/60))+':'+pad(at%60);
    line.style.top=Math.round(y-box.top-host.clientTop+host.scrollTop)+'px';
    line.style.left=Math.round(left-box.left-host.clientLeft)+'px';
    line.style.setProperty('--agenda-indent',Math.round(x-left)+'px');
    time.style.top=offset+'px';
    line.dataset.position=position;
    if(time.dateTime!==value){
      time.dateTime=value;
      time.textContent=value;
      time.setAttribute('aria-label',(example?'示例日程，':'')+'当前时间 '+value);
    }
  }
  function tick(){
    win.clearTimeout(timer);schedule();
    timer=win.setTimeout(tick,60020-win.Date.now()%60000);
  }
  // Layouts replace their own panels after an edit. Observe only structural
  // changes, not ticking focus counters, ordinary typing or this overlay.
  const changes=new win.MutationObserver(records=>{
    const changed=records.some(r=>r.type==='attributes'||
      [...r.addedNodes,...r.removedNodes].some(n=>n!==line&&n.nodeType===1));
    if(!changed)return;
    // The app can replace an entire panel on the last frame of a date
    // change. Reattach before the next paint, even in a suspended iframe.
    if(!line.isConnected&&sheet.sheet){
      win.cancelAnimationFrame(frame);
      paint();
    }else schedule();
  });
  changes.observe(doc.body,{childList:true,subtree:true,attributes:true,attributeFilter:['data-mobile','hidden']});
  // Parent navigation toggles display:none on the frame without changing
  // the child document, e.g. when returning to a previously hidden layout.
  if(win.frameElement){
    changes.observe(win.frameElement,{attributes:true,attributeFilter:['class','hidden']});
    changes.observe(win.frameElement.parentElement,{attributes:true,attributeFilter:['class']});
  }
  sheet.addEventListener('load',schedule);
  win.addEventListener('resize',schedule);
  win.addEventListener('focus',tick);
  win.addEventListener('pageshow',tick);
  doc.addEventListener('visibilitychange',tick);
  win.addEventListener('pagehide',event=>{
    if(event.persisted)return;
    changes.disconnect();size.disconnect();win.clearTimeout(timer);win.cancelAnimationFrame(frame);
    win.removeEventListener('resize',schedule);win.removeEventListener('focus',tick);
    win.removeEventListener('pageshow',tick);
    doc.removeEventListener('visibilitychange',tick);sheet.removeEventListener('load',schedule);
    mount(null);
  });
  tick();
}
