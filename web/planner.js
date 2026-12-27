import {I,h,active,shift,monday,fmt,week,labels,names,option,ref,priorities} from './ui.js';

const mins=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
const hh=n=>String(n).padStart(2,'0');
const time=n=>hh(Math.floor(n/60))+':'+hh(n%60);
const duration=n=>n>=60?Math.floor(n/60)+' 小时'+(n%60?' '+n%60+' 分':''):n+' 分';
const range=x=>x.time+'–'+time(mins(x.time)+x.minutes);
const order=(a,b)=>a.time.localeCompare(b.time)||b.minutes-a.minutes||a.id.localeCompare(b.id);
const dateOK=s=>/^(19|20|21)\d\d-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const validTime=s=>/^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const enabled=i=>active(i)&&['task','book','project','note','life'].includes(i.kind);
const localSlots=s=>s.activeSlots??s.slots.filter(slot=>{
  const i=s.map.get(slot.target);
  return i&&!i.archived&&i.state!=='cancelled';
});
const occupied=s=>s.plannerCalendar?.busy??localSlots(s);

// The planner has a display projection and a separate occupied-time projection.
// Retain local item indices, edit handles and task identities exactly as supplied.
export function plannerContext(s,google){
  if(google?.enabled!==true||!Array.isArray(google.events))return s;
  const external=[];
  for(const row of google.events){
    if(!row||!dateOK(row.date)||!validTime(row.start)||(!validTime(row.end)&&row.end!=='24:00'))continue;
    const minutes=mins(row.end)-mins(row.start);
    if(minutes<=0)continue;
    external.push({google:true,readOnly:true,id:'google:'+row.id,day:row.date,time:row.start,minutes,
      title:String(row.title||'Google 日历'),allDay:!!row.allDay,busy:row.busy!==false});
  }
  const visible=[...localSlots(s),...external];
  return {...s,plannerCalendar:{visible,busy:visible.filter(x=>x.busy!==false),start:google.start,end:google.end}};
}
function outsideCalendar(s,day){
  const calendar=s.plannerCalendar;
  return !!calendar&&(day<calendar.start||day>=calendar.end);
}
const estimate=i=>i?.kind==='task'&&i.details.estimate>0&&i.details.estimate<=1440?i.details.estimate:0;
const owner=(s,i)=>i?.kind==='project'?i.title:i?.parent?s.map.get(i.parent)?.title||'未分配':i?.kind==='task'?'独立任务':labels[i?.kind];
const interval=(a,b)=>Math.max(0,Math.min(a.end,b.end)-Math.max(a.start,b.start));
const asSpan=x=>({start:mins(x.time),end:mins(x.time)+x.minutes});
const step=15;
const align=n=>Math.ceil(n/step)*step;
const defaultWindow=Object.freeze({start:540,end:1080});
const viewMode=v=>['day','agenda'].includes(v.planMode)?v.planMode:'week';
const windowText=w=>time(w.start)+'–'+time(w.end);
const windowOf=v=>{
  const w=v.planWindow;
  return Number.isInteger(w?.start)&&Number.isInteger(w?.end)&&w.start>=0&&w.start<w.end&&w.end<=1440?w:defaultWindow;
};

function currentMinute(zone) {
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:zone,hourCycle:'h23',hour:'2-digit',minute:'2-digit'}).formatToParts();
  const get=k=>Number(parts.find(x=>x.type===k).value);
  return get('hour')*60+get('minute');
}
function suggestion(s,day,minutes,skip,w=defaultWindow) {
  if(day<s.today)return null;
  const now=day===s.today?currentMinute(s.zone):0;
  return suggestSlot(occupied(s),day,minutes,Math.max(now,w.start),w.end,skip);
}

// Occupancy counts each wall-clock minute once, including in a three-way overlap.
export function measureDay(slots){
  const {busy,overlap}=measureWindow(slots,{start:0,end:1440});
  return {busy,overlap};
}

// Restrict only the capacity estimate, never the underlying calendar. Edges
// with the same timestamp are consolidated before deciding if a gap exists.
export function measureWindow(slots,{start,end}=defaultWindow){
  if(!Number.isInteger(start)||!Number.isInteger(end)||start<0||start>=end||end>1440)throw Error('可用时间范围无效。');
  const edges=[];
  for(const x of slots){
    if(x.busy===false)continue;
    const span=asSpan(x),lo=Math.max(span.start,start),hi=Math.min(span.end,end);
    if(lo<hi)edges.push([lo,1],[hi,-1]);
  }
  edges.sort((a,b)=>a[0]-b[0]);
  let busy=0,overlap=0,depth=0,at=start,longest=0;
  const clashes=[];
  edges.push([end,0]);
  for(let i=0;i<edges.length;){
    const point=edges[i][0];
    if(depth>0)busy+=point-at;
    else longest=Math.max(longest,point-at);
    if(depth>1&&point>at){
      overlap+=point-at;
      const last=clashes.at(-1);
      if(last?.end===at)last.end=point;
      else clashes.push({start:at,end:point});
    }
    while(i<edges.length&&edges[i][0]===point)depth+=edges[i++][1];
    at=point;
  }
  return {busy,overlap,free:end-start-busy,total:end-start,longest,clashes};
}

// Split each visually intersecting group into as few side-by-side tracks as
// possible. Minimum hit area for a short appointment never changes its minutes.
export function packDay(slots,stop=1440){
  const blocks=slots.map(x=>{
    const {start,end}=asSpan(x),top=Math.min(start,stop-22);
    return {x,start,end,top,bottom:Math.max(end,top+22),conflict:false};
  }).sort((a,b)=>a.top-b.top||a.start-b.start||b.end-a.end);
  let lastEnd=-1,latest=null;
  for(const block of blocks){
    if(block.x.busy===false)continue;
    if(block.start<lastEnd){block.conflict=true;latest.conflict=true}
    if(block.end>lastEnd){lastEnd=block.end;latest=block}
  }
  const lanes=[];
  let after=-1,first=0;
  function seal(until){
    for(let j=first;j<until;j++)blocks[j].width=lanes.length;
    first=until;lanes.length=0;
  }
  for(const [i,b] of blocks.entries()){
    if(b.top>=after)seal(i);
    const free=lanes.findIndex(end=>end<=b.top);
    b.lane=free<0?lanes.length:free;lanes[b.lane]=b.bottom;
    after=Math.max(after,b.bottom);
  }
  seal(blocks.length);
  return blocks;
}

export function weekModel(s,date,full=false,window=defaultWindow){
  const first=monday(date),last=shift(first,6);
  const days=Array.from({length:7},(_,j)=>({day:shift(first,j),slots:[],committed:new Set(),reminders:[]}));
  const lookup=new Map(days.map(d=>[d.day,d])),booked=new Map(),planned=new Set();
  let start=full?0:Math.min(480,Math.floor(window.start/60)*60);
  let end=full?1440:Math.max(1200,Math.ceil(window.end/60)*60);
  for(const x of s.plannerCalendar?.visible??localSlots(s)){
    if(!lookup.has(x.day))continue;
    if(!x.allDay){
      const span=asSpan(x);
      start=Math.min(start,Math.floor(span.start/60)*60);
      end=Math.max(end,Math.ceil(span.end/60)*60);
    }
    if(!x.google&&(!booked.has(x.target)||x.day<booked.get(x.target).day||x.day===booked.get(x.target).day&&order(x,booked.get(x.target))<0))
      booked.set(x.target,x);
    lookup.get(x.day).slots.push(x);
  }
  for(const c of s.commitments){
    if(!c.active||!lookup.has(c.first))continue;
    planned.add(c.target);
    if(c.unit==='day')lookup.get(c.first).committed.add(c.target);
  }
  const deps=new Map();
  for(const e of s.edges)if(e.role==='depends'){
    const prev=s.map.get(e.dst);
    if(prev&&!['done','cancelled'].includes(prev.state)){
      if(!deps.has(e.src))deps.set(e.src,[]);
      deps.get(e.src).push(prev.title);
    }
  }
  let busy=0,overlap=0,count=0,googleCount=0,free=0,inWindow=0;
  for(const d of days){
    d.slots.sort(order);
    const measured=measureWindow(d.slots,{start:0,end:1440});
    d.busy=measured.busy;d.overlap=measured.overlap;d.clashes=measured.clashes;
    d.window=measureWindow(d.slots,window);
    inWindow+=d.window.busy;free+=d.window.free;
    d.googleCount=d.slots.filter(x=>x.google).length;
    d.allDay=d.slots.filter(x=>x.allDay).map(x=>({x,conflict:x.busy&&d.overlap>0}));
    d.blocks=packDay(d.slots.filter(x=>!x.allDay),end);
    if(d.allDay.some(b=>b.x.busy))for(const block of d.blocks)block.conflict=block.x.busy!==false;
    count+=d.slots.length-d.googleCount;googleCount+=d.googleCount;busy+=d.busy;overlap+=d.overlap;
  }
  const activeTasks=s.byKind.task.filter(active).sort((a,b)=>
    Number(planned.has(b.id))-Number(planned.has(a.id))||
    (a.due||'z').localeCompare(b.due||'z')||b.priority-a.priority||a.title.localeCompare(b.title,'zh'));
  const tasks=activeTasks.filter(t=>!booked.has(t.id));
  const overdue=activeTasks.filter(t=>t.due&&t.due<s.today)
    .sort((a,b)=>a.due.localeCompare(b.due)||b.priority-a.priority);
  for(const d of days){
    const today=new Set(d.slots.filter(x=>!x.google).map(x=>x.target));
    d.reminders=activeTasks.filter(t=>(t.due===d.day||d.committed.has(t.id))&&!today.has(t.id));
  }
  // ID and creation order, independent of project titles and translations.
  const tones=new Map([...(s.byKind.project||[])].sort((a,b)=>String(a.created).localeCompare(String(b.created))||a.id.localeCompare(b.id))
    .map((p,i)=>[p.id,['pine','blue','apricot','lilac'][i%4]]));
  return {first,last,start,end,days,lookup,planned,deps,tasks,count,googleCount,busy,overlap,overdue,booked,tones,window,
    inWindow,free,total:free+inWindow};
}

export function inspectSlot(s,candidate,existing=null,window=defaultWindow){
  if(!dateOK(candidate.day)||!validTime(candidate.time))return {error:'请选择有效日期与开始时间。'};
  if(!Number.isInteger(candidate.minutes)||candidate.minutes<1||candidate.minutes>1440)return {error:'时长须为 1 至 1,440 分钟的整数。'};
  const span=asSpan(candidate);
  if(span.end>1440)return {error:'安排超过了当天 24:00。请提前开始，或将工作分成两段。'};
  const rows=occupied(s).filter(x=>x.day===candidate.day&&x.id!==existing?.id);
  const overlaps=rows.map(x=>({slot:x,minutes:interval(asSpan(x),span)}))
    .filter(x=>x.minutes>0).sort((a,b)=>order(a.slot,b.slot));
  const proposed=[...rows,candidate];
  const after=measureDay(proposed),capacity=measureWindow(proposed,window);
  return {overlaps,after,capacity,from:existing,unchanged:existing&&existing.day===candidate.day&&
    existing.time===candidate.time&&existing.minutes===candidate.minutes};
}

// Suggest a single free interval on the chosen day. Never move existing blocks.
export function suggestSlot(slots,day,minutes,from=540,until=1080,ignoreId){
  if(!dateOK(day)||!Number.isInteger(minutes)||minutes<1||!Number.isInteger(from)||!Number.isInteger(until)||
    from<0||from>=until||until>1440)return null;
  let cursor=align(from);
  const busy=slots.filter(x=>x.busy!==false&&x.day===day&&x.id!==ignoreId).map(asSpan).sort((a,b)=>a.start-b.start);
  for(const x of busy){
    if(cursor+minutes<=x.start)break;
    if(cursor<x.end)cursor=align(x.end);
  }
  return cursor+minutes<=until?time(cursor):null;
}

export function slotCommand(s,candidate,existing,allowOverlap=false){
  if(existing?.google||candidate.google)throw Error('Google 日历为只读，不能在这里调整。');
  const item=s.map.get(candidate.target);
  if(!enabled(item))throw Error('安排对象已变更，请重新选择。');
  if(existing&&existing.target!==item.id)throw Error('移动时段不能更换对象。');
  const p=inspectSlot(s,candidate,existing);
  if(p.error)throw Error(p.error);
  if(p.unchanged)throw Error('时段没有变化。');
  if(p.overlaps.length&&!allowOverlap)throw Error('此处与其他时段重叠。请换时间或明确允许重叠。');
  return {op:'slot',...(existing?{id:existing.id,rev:existing.rev}:{target:item.id}),
    day:candidate.day,time:candidate.time,minutes:candidate.minutes,overlap:!!(p.overlaps.length&&allowOverlap)};
}


const icon=(key,size=15)=>I(key,size);
const e=s=>h(s);
const googleName=x=>x.title.startsWith('Google 日历')?x.title:'Google 日历 · '+x.title;
const itemName=(s,x)=>x.google?googleName(x):s.map.get(x.target)?.title||'未知安排';
const countLabel=(local,google)=>google?'本地 '+local+' 段 · Google '+google+' 段':local+' 段';
const googleStatus=x=>x.busy?'忙碌':'空闲';
const poolLabel=t=>t.details.estimate>1440?'待拆分':estimate(t)?duration(estimate(t)):'未估时';

const tone=(m,t)=>{
  if(m.color==='priority')return ['neutral','pine','blue','apricot'][t?.priority||0]||'neutral';
  return m.tones.get(t?.kind==='project'?t.id:t?.parent)||({book:'apricot',note:'lilac',life:'blue',task:'pine'})[t?.kind]||'neutral';
};
const paint=(m,t)=>'data-pl-tone="'+tone(m,t)+'"';
const priority=t=>{
  const level=t?.priority||0;
  if(!level)return '';
  return `<span class="pl-level pl-p${level}" title="${priorities[level]}优先级" aria-label="${priorities[level]}优先级"><i aria-hidden="true"></i>${priorities[level]}</span>`;
};
const statusFor=(t,s)=>{
  if(!t?.due||!active(t))return '';
  const label=t.due<s.today?'逾期 '+fmt(t.due):t.due===s.today?'今天到期':fmt(t.due)+' 到期';
  return `<span class="${t.due<s.today?'pl-hot':'pl-due'}">${label}</span>`;
};
const weekView=(s,v)=>{
  const model=weekModel(s,v.date,!!v.planAllDay,windowOf(v));
  model.color=v.planColor==='priority'?'priority':'project';
  model.reminderLimit=v.planReminderLimit||{};
  return model;
};
function poolRow(s,m,t,booked){
  const blocked=m.deps.has(t.id);
  const shared=booked?'data-plan="edit" data-pl-id="'+e(booked.id)+'"':'data-plan="capture" data-pl-task="'+e(t.id)+'"';
  const note=booked?'已排 '+fmt(booked.day)+' '+booked.time:poolLabel(t);
  return `<button type="button" class="pl-card" draggable="true" ${paint(m,t)} ${shared} aria-label="${booked?'调整':'安排'} ${e(t.title)}">
    <span class="pl-muted pl-owner">${icon('project',13)}${e(owner(s,t))}</span>
    <strong>${e(t.title)}</strong>
    <span class="pl-marks">${priority(t)}${statusFor(t,s)}
      ${blocked?'<span class="pl-hot">有前置</span>':t.state==='waiting'?'<span>等待</span>':''}
      ${m.planned.has(t.id)?'<span class="pl-tag">已选计划</span>':''}
      <span class="pl-est">${note}</span>
    </span>
  </button>`;
}
function taskCards(s,v,m){
  const query=(v.planQuery||'').trim().toLocaleLowerCase();
  const inOverdue=v.planScope==='overdue';
  const available=(inOverdue?m.overdue:m.tasks).filter(t=>{
    if(v.planScope==='planned'&&!m.planned.has(t.id))return false;
    if(v.planScope==='due'&&(!t.due||t.due>m.last))return false;
    return (t.title+' '+owner(s,t)).toLocaleLowerCase().includes(query);
  });
  let minutes=0,unknown=0,booked=0;
  const grouped=new Map();
  for(const t of available){
    const placed=m.booked.has(t.id);
    if(placed)booked++;
    else if(estimate(t))minutes+=t.details.estimate;
    else unknown++;
    const label=inOverdue?(placed?'已排时段':'仍待安排'):
      t.due&&t.due<s.today?'已逾期':t.due===s.today?'今天到期':m.planned.has(t.id)?'本周计划':'其他待排';
    if(!grouped.has(label))grouped.set(label,[]);
    grouped.get(label).push(t);
  }
  const order=inOverdue?['仍待安排','已排时段']:['已逾期','今天到期','本周计划','其他待排'];
  const limit=v.planLimit||36;
  let seen=0;
  const cards=order.map(name=>{
    const section=grouped.get(name);
    if(!section||seen>=limit)return '';
    const slice=section.slice(0,limit-seen);
    seen+=slice.length;
    return `<div class="pl-group-title"><span class="${name==='已逾期'?'pl-hot':''}">${name}</span><b>${section.length}</b></div>
      ${slice.map(t=>poolRow(s,m,t,m.booked.get(t.id))).join('')}`;
  }).join('');
  return `<div class="pl-pool-summary" aria-live="polite">${available.length} 项${minutes?' · 预计 '+duration(minutes):''}${unknown?' · '+unknown+' 项待估':''}${booked?' · 已排 '+booked+' 项':''}</div>
    <div class="pl-cards">${cards||'<p class="pl-empty">'+(query?'没有匹配的任务。':inOverdue?'没有逾期任务。':'本周没有匹配的待排任务。')+'</p>'}
    ${available.length>limit?'<button type="button" class="btn text" data-plan="more">显示更多</button>':''}</div>`;
}
function drawer(s,v,m){
  const due=m.tasks.filter(t=>t.due&&t.due<=m.last).length;
  const overdue=v.planScope==='overdue';
  const tab=(key,label,n,selected)=>`<button type="button" data-plan="pool-tab" data-pl-scope="${key}" aria-pressed="${selected}">${label}<b>${n}</b></button>`;
  return `<aside class="pl-pool" id="plan-pool" aria-label="待排与逾期" ${v.planFolded?'hidden':''}>
    <div class="pl-bar"><h2>任务抽屉</h2><button type="button" class="pl-link pl-right" data-plan="create">${icon('plus')}新任务</button></div>
    <div class="pl-pool-tabs">${tab('all','本周待排',m.tasks.length,!overdue)}${tab('overdue','逾期',m.overdue.length,overdue)}</div>
    <div class="pl-filters">
      <label class="pl-query">${icon('search')}<input aria-label="搜索待排任务" type="search" placeholder="任务或项目" value="${e(v.planQuery)}" maxlength="160"></label>
      <select aria-label="筛选待排任务" class="pl-scope">
        ${option('all','全部待排',v.planScope)}
        ${option('planned','已选日周计划',v.planScope)}
        ${option('due','本周末前到期 · '+due,v.planScope)}
        ${option('overdue','已逾期 · '+m.overdue.length,v.planScope)}
      </select>
    </div>
    <div class="pl-results">${taskCards(s,v,m)}</div>
  </aside>`;
}
function slotBlock(s,b,m){
  const x=b.x,item=s.map.get(x.target),canMove=enabled(item);
  const flags=[b.conflict?'pl-collision':'',!canMove?'pl-past':'',x.minutes<56?'pl-short':''].join(' ');
  const info=[b.conflict?'时间重叠':'',range(x),itemName(s,x),owner(s,item),item?.priority?priorities[item.priority]+'优先级':''].filter(Boolean).join(' · ');
  const top=(b.top-m.start)/(m.end-m.start)*100,height=(b.bottom-b.top)/(m.end-m.start)*100;
  const position=`--top:${top}%;--tall:${height}%;--left:${b.lane/b.width*100}%;--width:${100/b.width}%`;
  if(x.google){
    const label=e(info+' · '+googleStatus(x)+' · 只读');
    return `<div class="pl-block pl-google ${b.conflict?'pl-collision':''} ${x.minutes<56?'pl-short':''}" data-pl-tone="google" style="${position}" role="note" aria-label="${label}" title="${label}">
      <span class="pl-slot-name">${icon('lock',12)} ${e(googleName(x))}</span>
      ${x.minutes>=36?'<small>'+range(x)+' · '+googleStatus(x)+'</small>':''}</div>`;
  }
  return `<button type="button" class="pl-block ${flags}" ${paint(m,item)} style="${position}" draggable="${canMove}" data-plan="edit" data-pl-id="${e(x.id)}" title="${e(info)}" aria-label="${e(week(x.day)+' '+info)}">
    <span class="pl-slot-name">${priority(item)}${e(itemName(s,x))}</span>
    ${x.minutes>=36?'<small class="pl-slot-time"><span>'+x.time+'</span><span>–'+time(mins(x.time)+x.minutes)+'</span></small>':''}
    ${x.minutes>=70?'<small class="pl-slot-owner">'+e(owner(s,item))+'</small>':''}
    ${canMove&&x.minutes>=30?'<span class="pl-start-grip" aria-hidden="true" draggable="true" title="上下拖动调整开始时间"></span><span class="pl-grip" aria-hidden="true" draggable="true" title="上下拖动调整结束时间"></span>':''}
  </button>`;
}
function meter(used,total){
  return `<span class="pl-meter" aria-hidden="true"><i style="width:${Math.round(1000*used/total)/10}%"></i></span>`;
}
function dayHeading(s,v,d){
  const caption=week(d.day)+' '+fmt(d.day)+'，占用 '+duration(d.busy)+'，窗口内余 '+duration(d.window.free)+(d.overlap?'，重叠 '+duration(d.overlap):'');
  return `<button type="button" data-plan="date" data-pl-day="${d.day}" class="pl-day ${d.day===s.today?'pl-real':''}" aria-pressed="${d.day===v.date}" aria-label="${caption}" title="${caption}">
    <span>${week(d.day)}</span><b>${Number(d.day.slice(8))}</b>
    <small class="${d.overlap?'pl-hot':''}">${d.overlap?'重叠 '+d.overlap+'′':d.window.free?'余 '+time(d.window.free):'已排满'}</small>
    ${meter(d.window.busy,d.window.total)}
  </button>`;
}
function strip(s,v,m){
  return `<div class="pl-gridhead"><span>可用</span>${m.days.map(d=>dayHeading(s,v,d)).join('')}</div>`;
}
function timeline(s,v,m){
  const hours=(m.end-m.start)/60;
  const days=viewMode(v)==='day'?[m.lookup.get(v.date)]:m.days;
  const percent=n=>(n-m.start)/(m.end-m.start)*100+'%';
  const allDay=days.some(d=>d.allDay.length)?`<div class="pl-all-days"><span>全天</span>${days.map(d=>
    `<div class="${d.day===v.date?'pl-focus':''}">${d.allDay.map(({x})=>`<div class="pl-google" data-pl-tone="google" title="${e(googleName(x))} · ${googleStatus(x)} · 只读">${icon('lock',12)} ${e(googleName(x))} · ${googleStatus(x)}</div>`).join('')}</div>`
  ).join('')}</div>`:'';
  return `<div class="pl-gridbox">
    ${strip(s,v,m)}
    ${allDay}
    <div class="pl-panel-scroll">
      <div class="pl-grid" style="--hours:${hours};--pl-from:${percent(m.window.start)};--pl-to:${percent(m.window.end)}">
        <div class="pl-axis" aria-hidden="true">${Array.from({length:hours},(_,i)=>'<span>'+time(m.start+i*60)+'</span>').join('')}</div>
        ${days.map(d=>`<div class="pl-day-column ${d.day===v.date?'pl-focus':''}" data-pl-col="${d.day}">
          <button class="pl-place" type="button" data-plan="place" aria-label="在${fmt(d.day)}安排时段"></button>
          ${d.day===s.today?'<span aria-hidden="true" class="pl-now" hidden></span>':''}
          ${d.blocks.map(b=>slotBlock(s,b,m)).join('')}
        </div>`).join('')}
      </div>
    </div>
  </div>`;
}

function dayAgenda(s,m,d,{list=false}={}){
  const events=[...d.allDay,...d.blocks].map(b=>{
    if(b.x.google)return `<div class="pl-agenda-item pl-google" data-pl-tone="google">
      <time>${b.x.allDay?'全天':range(b.x)}</time>
      <div class="pl-agenda-text"><strong>${e(googleName(b.x))}</strong>
        <small>${googleStatus(b.x)}${b.conflict?'<b class="pl-hot">时间重叠</b>':''}</small>
      </div><span>${icon('lock',13)} 只读</span></div>`;
    const t=s.map.get(b.x.target),canMove=enabled(t);
    return `<div class="pl-agenda-item ${b.conflict?'pl-alert':''}" ${paint(m,t)} draggable="${canMove}" data-pl-id="${e(b.x.id)}">
      <time>${range(b.x)}</time>
      <div class="pl-agenda-text">
        <div>${priority(t)}${ref(b.x.target,itemName(s,b.x))}</div>
        <small>${e(owner(s,t))} · ${duration(b.x.minutes)} ${b.conflict?'<b class="pl-hot">时间重叠</b>':''} ${statusFor(t,s)}</small>
      </div>
      <button type="button" class="pl-link" data-plan="edit" data-pl-id="${e(b.x.id)}">${canMove?'调整':'查看'}</button>
    </div>`;
  }).join('');
  const reminder=t=>{
    const reason=[d.committed.has(t.id)?'日计划':'',t.due===d.day?'到期':''].filter(Boolean).join(' · ');
    const another=m.booked.get(t.id);
    return `<div class="pl-agenda-item pl-reminder" ${paint(m,t)}>
      <span>${reason}</span><div class="pl-agenda-text"><div>${priority(t)}${ref(t.id,t.title)}</div>
      <small>${e(owner(s,t))} · ${another?'已排 '+fmt(another.day)+' '+another.time:poolLabel(t)}</small></div>
      <button type="button" class="pl-link" data-plan="capture" data-pl-task="${e(t.id)}" data-pl-on="${d.day}">${another?'另排':'安排'}</button>
    </div>`;
  };
  const limit=m.reminderLimit[d.day]||16;
  const unslotted=d.reminders.length?`<details class="pl-reminders" ${!list||d.reminders.length<5||limit>16?'open':''}>
    <summary>当天未排时段 · ${d.reminders.length} 项</summary>${d.reminders.slice(0,limit).map(reminder).join('')}
    ${d.reminders.length>limit?'<button type="button" data-plan="reminder-more" class="pl-link" data-pl-on="'+d.day+'">显示更多 · 剩余 '+(d.reminders.length-limit)+' 项</button>':''}</details>`:'';
  return `<section class="pl-agenda ${d.day===s.today?'pl-today':''}" data-pl-agenda="${d.day}">
    <div class="pl-bar"><h3>${fmt(d.day)} · ${week(d.day)}</h3>
      <span class="pl-muted">${countLabel(d.slots.length-d.googleCount,d.googleCount)}${d.busy?' · 占用 '+duration(d.busy):''}</span>
      ${d.overlap?'<span class="pl-hot">重叠 '+duration(d.overlap)+'</span>':''}
      <button type="button" class="pl-link pl-right" data-plan="new" data-pl-on="${d.day}" aria-label="在${fmt(d.day)}添加时段">${icon('plus')}安排时段</button>
    </div>
    ${events||(!unslotted?'<div class="pl-empty">'+(list?'暂无安排，可拖入任务。':'未排时段，点时间轴或从任务抽屉安排。')+'</div>':'')}
    ${unslotted}
  </section>`;
}
function conflictPanel(s,v,m){
  if(!v.planConflicts||!m.overlap||viewMode(v)==='day'&&!m.lookup.get(v.date).overlap)return '';
  return `<div class="pl-conflict-strip" aria-label="重叠明细">
    ${m.days.filter(d=>d.overlap&&(viewMode(v)!=='day'||d.day===v.date)).map(d=>`<div>
      <strong>${fmt(d.day)} ${week(d.day)}</strong>
      <span>${d.clashes.map(r=>time(r.start)+'–'+time(r.end)).join('、')}</span>
      <div>${[...d.allDay,...d.blocks].filter(b=>b.conflict).map(b=>b.x.google?
        `<span class="pl-google-conflict">${icon('lock',12)} ${e(googleName(b.x))} · ${b.x.allDay?'全天':range(b.x)} · 只读</span>`:
        `<button type="button" data-plan="edit" data-pl-id="${e(b.x.id)}" class="pl-link">${e(itemName(s,b.x))} · ${range(b.x)} ${icon('edit',12)}</button>`).join('')}</div>
    </div>`).join('')}
  </div>`;
}
function capacity(s,v,m,mode){
  const d=m.lookup.get(v.date);
  const {busy,free,total,longest}=mode==='day'?d.window:{...m,busy:m.inWindow};
  const raw=mode==='day'?d.busy:m.busy;
  const outside=raw-busy;
  const label=mode==='day'?'当日':'全周';
  const desc=label+' '+windowText(m.window)+' 内占用 '+duration(busy)+'，剩余 '+duration(free);
  const win=`<button type="button" class="pl-window-button" data-plan="window" aria-expanded="${!!v.planWindowOpen}" title="调整可用时间">
    ${icon('clock',14)}${windowText(m.window)} ${icon('settings',13)}</button>`;
  return `<div class="pl-capacity" aria-label="${desc}">${win}
    <span class="pl-cap-label">${label}已排 <b>${duration(busy)}</b></span>
    ${meter(busy,total)}<span class="pl-cap-free">空余 <b>${duration(free)}</b></span>
    ${longest!==undefined?'<span class="pl-muted">最长空档 '+duration(longest)+'</span>':''}
    ${outside?'<span class="pl-muted">另有 '+duration(outside)+' 在范围外</span>':''}
  </div>
  ${v.planWindowOpen?`<form class="pl-window-form">
    <label>每日从 <input type="time" required name="from" value="${time(m.window.start)}"></label>
    <label>至 <input type="time" required name="until" value="${time(m.window.end===1440?0:m.window.end)}"></label>
    <button type="submit" class="btn primary small-btn">应用</button>
    <button type="button" class="pl-link" data-plan="window-reset">恢复默认</button>
    <p role="status">按本周七天的时间范围估算，包含已经过去的时段。重叠只计一次。结束 00:00 表示当天结束。仅影响本次页面的空档推荐与统计。</p>
  </form>`:''}`;
}
function scheduleHeader(s,v,m,mode){
  const d=m.lookup.get(v.date);
  const day=mode==='day';
  const count=day?d.slots.length-d.googleCount:m.count,overlap=day?d.overlap:m.overlap;
  const title=day?fmt(d.day)+' · '+week(d.day):fmt(m.first)+' 至 '+fmt(m.last);
  const tab=(key,label)=>`<button type="button" data-plan="mode" data-pl-mode="${key}" aria-pressed="${mode===key}">${label}</button>`;
  return `<div class="pl-bar pl-weektitle">
    <button type="button" class="pl-drawer-btn" data-plan="drawer" aria-controls="plan-pool" aria-expanded="${!v.planFolded}" title="${v.planFolded?'展开':'收起'}任务抽屉">
      ${icon('menu',16)}<span>待排 ${m.tasks.length}</span>${m.overdue.length?'<small class="pl-hot">逾期 '+m.overdue.length+'</small>':''}
    </button>
    <h2>${title}</h2>
    <span class="pl-muted">${countLabel(count,day?d.googleCount:m.googleCount)}</span>
    ${overlap?'<button type="button" class="pl-flag" data-plan="conflicts" aria-expanded="'+!!v.planConflicts+'">重叠 '+duration(overlap)+'</button>':''}
    <div class="pl-modes pl-right" role="group" aria-label="排期视图">${tab('day','按日')}${tab('week','按周')}${tab('agenda','日程列表')}</div>
  </div>`;
}

export function planner(s,v){
  s=plannerContext(s,v.google);
  if(v.planFolded===undefined)v={...v,planFolded:!!globalThis.matchMedia?.('(max-width: 680px)').matches};
  const m=weekView(s,v),mode=viewMode(v),list=mode==='agenda';
  const d=m.lookup.get(v.date);
  const content=list?`<div class="pl-list">${m.days.map(day=>dayAgenda(s,m,day,{list})).join('')}</div>`:
    timeline(s,v,m)+dayAgenda(s,m,d);
  return `<section class="pl-shell" data-plan-root data-pl-view="${mode}" aria-label="周排期工作区">
    ${scheduleHeader(s,v,m,mode)}
    <div class="pl-layout ${v.planFolded?'pl-folded':''}">
      ${drawer(s,v,m)}
      <div class="pl-week">
        ${capacity(s,v,m,mode)}
        ${conflictPanel(s,v,m)}
        <div class="pl-legend">
          <span title="工作区时区">${e(s.zone)}</span>
          ${s.plannerCalendar?`<span class="pl-google-key">${icon('lock',13)} Google 日历只读${(mode==='day'?[d]:m.days).some(x=>outsideCalendar(s,x.day))?'，部分日期未读取':''}</span>`:''}
          <span class="pl-hint">${list?'拖到另一天，可预览改期。':'拖放对齐 15 分钟，按住 Alt 精调至 5 分钟。'}</span>
          <label class="pl-color pl-right">着色
            <select aria-label="排期着色" data-pl-color>
              ${option('project','项目',m.color)}${option('priority','优先级',m.color)}
            </select>
          </label>
          ${list?'':'<button type="button" class="pl-link" data-plan="range">'+(v.planAllDay?'聚焦日程':'显示全天')+'</button>'}
        </div>
        ${content}
      </div>
    </div>
  </section>`;
}


function commitVersion(app,s){
  if(app.s.workspace!==s.workspace||app.s.version!==s.version)throw Error('工作区刚刚有变更。请关闭当前预览后按最新日程调整。');
}
const digits=(name,label,value,type,props='')=>`<label class="field"><span>${label}</span><input type="${type}" name="${name}" required ${props} value="${e(value)}"></label>`;
function preview(s,m,item,form,prev,result){
  if(!item)return '<p class="pl-muted">选择本周要做的事情，即可检查冲突。</p>';
  if(result.error)return '<p class="pl-hot">'+e(result.error)+'</p>';
  const conflicts=result.overlaps;
  const warnings=[];
  if(outsideCalendar(s,form.day))warnings.push('所选日期未读取 Google 日历，仅检查本地日程。');
  const p=s.map.get(item.parent);
  if(form.day<s.today||(form.day===s.today&&mins(form.time)<currentMinute(s.zone)))warnings.push('所选开始时间已过，请确认是否补记。');
  if(item.start&&form.day<item.start)warnings.push('早于开始日期 '+item.start);
  if(item.due&&form.day>item.due)warnings.push('超过原期限 '+item.due);
  if(p?.kind==='project'&&p.due&&form.day>p.due)warnings.push('超过项目期限 '+p.due);
  if(m.deps.has(item.id))warnings.push('前置未完成：'+m.deps.get(item.id).join('、'));
  const plans=s.commitments.filter(c=>c.active&&c.target===item.id);
  const dayEntries=plans.filter(c=>c.unit==='day').map(c=>c.first).sort();
  const elsewhere=dayEntries.filter(d=>d!==form.day);
  const retained=prev&&prev.day!==form.day&&dayEntries.includes(prev.day);
  const label=retained?'原日计划仍在 '+prev.day:elsewhere.length&&!dayEntries.includes(form.day)?'已有日计划 '+elsewhere.slice(-2).join('、'):'';
  const note=label?label+'。':'';
  const prior=prev?prev.day+' '+range(prev):'新增时段';
  return `<div class="pl-diff"><div class="pl-muted">${prior}</div>
      <strong>${icon('arrow')} ${form.day} ${range(form)} · ${duration(form.minutes)}</strong>
      <p class="pl-muted">当天总占用 ${duration(result.after.busy)} · ${item.due?'期限 '+item.due:'无期限'}</p>
      <p class="pl-muted">${windowText(m.window)} 内空余 ${duration(result.capacity.free)} · 最长空档 ${duration(result.capacity.longest)}</p>
    </div>
    ${conflicts.length?`<div class="pl-conflicts"><strong>与 ${conflicts.length} 个时段重叠</strong>
        ${conflicts.map(({slot,minutes})=>'<p>'+range(slot)+' · '+e(itemName(s,slot))+' · 重叠 '+duration(minutes)+'</p>').join('')}</div>`:
      '<p class="pl-clear">'+icon('check')+(outsideCalendar(s,form.day)?' 与本地时段没有冲突':' 此时段没有冲突')+'</p>'}
    ${warnings.map(label=>'<p class="pl-hot">'+e(label)+'</p>').join('')}
    <p class="pl-muted">${note}这里只改日程，不改变期限、日周承诺和任务状态。</p>`;
}

function editSlot(app,s,v,m,{item=null,prev=null,date=v.date,at=null,length=null}={}){
  const current=prev?s.map.get(prev.target):item;
  const remove=()=>app.editor.confirm('移除这个时间块？',
    '<p>'+e(itemName(s,prev))+'</p><p class="pl-muted">'+prev.day+' '+range(prev)+' · 任务、期限和日周承诺都会保留。</p>',
    ()=>{commitVersion(app,s);return app.execute([{op:'slot',id:prev.id,rev:prev.rev,remove:true}],s.version)},'确认移除');
  if(prev&&!enabled(current)){
    const body=`<p>${e(itemName(s,prev))} · ${e(current?.archived?'已归档':names[current?.state])}</p>
       <p>${prev.day} ${range(prev)}</p><p class="pl-muted">该项已经结束，可保留历史时段或只撤下安排。</p>
       <button type="button" data-plan="remove" class="btn outline">移除此时段</button>`;
    app.editor.show('查看时段',body);
    document.querySelector('#modal [data-plan="remove"]').onclick=remove;
    return;
  }
  const choices=current?[]:s.items.filter(enabled).sort((a,b)=>Number(b.kind==='task')-Number(a.kind==='task'));
  if(!current&&!choices.length){
    app.editor.show('安排时段','<p>还没有可以排期的任务或活动。</p><button class="btn primary" type="button" data-plan="create">新建任务</button>');
    document.querySelector('#modal [data-plan="create"]').onclick=()=>app.editor.action('create','task');
    return;
  }
  const minutes=length||prev?.minutes||estimate(current)||30;
  const day=date;
  const proposed=at||prev?.time||suggestion(s,day,minutes,null,m.window)||'';
  const caption=prev?'移动或调整时段':'安排时段';
  const formHTML=`<div class="pl-editor">
      ${current?`<div><strong>${e(current.title)}</strong><p class="pl-muted">${e(owner(s,current))}${!prev&&!estimate(current)?' · 未给当次时长，暂按 30 分钟预览':''}</p></div>`:
        `<label class="field"><span>安排对象</span><select name="target" required>${option('','请选择任务或活动','')+choices.map(t=>option(t.id,labels[t.kind]+' · '+t.title+(t.parent?' / '+owner(s,t):''))).join('')}</select></label>`}
      ${digits('day','日期',day,'date')}
      <div class="pl-pair">${digits('time','开始时间',proposed,'time')}${digits('minutes','时长（分钟）',minutes,'number','min="1" max="1440" step="1"')}</div>
      <div class="pl-bar">
        ${[30,60,90].map(n=>`<button type="button" data-plan="length" data-value="${n}" class="btn outline small-btn">${n} 分</button>`).join('')}
        <button type="button" data-plan="gap" class="btn text pl-right">${icon('clock')}找空档</button>
      </div>
      <p class="pl-muted pl-gap-status" role="status">找空档仅查所选日 ${windowText(m.window)}，跳过已过去的时间。${proposed?'':'暂无连续空档，可换日或手动选时。'}</p>
      <div class="pl-preview" aria-live="polite"></div>
      <label class="checklabel pl-allow" hidden><input name="overlap" type="checkbox">仍安排在此处，允许以上重叠</label>
      ${prev?'<button type="button" data-plan="remove" class="btn text danger">移除此时段</button>':''}
    </div>`;
  const toValue=o=>({target:current?.id||o.target,minutes:Number(o.minutes),day:o.day,time:o.time});
  app.editor.show(caption,formHTML,async o=>{
    const candidate=toValue(o);
    commitVersion(app,s);
    const currentView=plannerContext(app.s,app.v.google);
    const externalConflicts=context=>(inspectSlot(context,candidate,prev,m.window).overlaps||[])
      .filter(row=>row.slot.google).map(({slot})=>[slot.id,slot.time,slot.minutes]);
    if(JSON.stringify(externalConflicts(s))!==JSON.stringify(externalConflicts(currentView)))
      throw Error('Google 日历的忙碌时间已变化，请重新打开排期预览。');
    const command=slotCommand(currentView,candidate,prev,!!o.overlap);
    await app.execute([command],s.version);
    if(app.v===v&&v.date!==candidate.day){
      v.date=candidate.day;
      try{await app.refresh()}catch{app.toast('时段已保存。请刷新日程查看结果。')}
    }
  },prev?'确认调整':'确认安排');
  const form=document.querySelector('#modal #editor'),q=sel=>form.querySelector(sel);
  const input=k=>form.elements.namedItem(k);
  const update=()=>{
    const candidate=toValue(Object.fromEntries(new FormData(form)));
    const item=s.map.get(candidate.target),r=inspectSlot(s,candidate,prev,m.window);
    q('.pl-preview').innerHTML=preview(s,m,item,candidate,prev,r);
    input('overlap').checked=false;
    q('.pl-allow').hidden=!item||!r.overlaps?.length;
    input('overlap').required=!q('.pl-allow').hidden;
    q('[type=submit]').disabled=!!(r.error||r.unchanged||!enabled(item));
    if(r.unchanged)q('.pl-preview').insertAdjacentHTML('beforeend','<p class="pl-muted">调整日期、开始时间或时长后即可确认。</p>');
  };
  const gap=q('.pl-gap-status');
  const initial=gap.textContent;
  form.oninput=e=>{
    if(e.target.name==='overlap')return;
    if(e.target.name==='target')input('minutes').value=estimate(s.map.get(e.target.value))||30;
    gap.textContent=initial;
    update();
  };
  form.querySelectorAll('[data-plan="length"]').forEach(b=>b.onclick=()=>{
    input('minutes').value=b.dataset.value;
    gap.textContent=initial;update();
  });
  q('[data-plan="gap"]').onclick=()=>{
    const slot=suggestion(s,input('day').value,Number(input('minutes').value),prev?.id,m.window);
    gap.textContent=slot?'已找到当日 '+windowText(m.window)+' 的首个可用空档，请确认。':'没有尚未开始的连续空档。可缩短时长、换日或手动选时。';
    if(slot){input('time').value=slot;update()}
  };
  if(prev)q('[data-plan="remove"]').onclick=remove;
  update();
}


// One binding per mounted root. The application replaces this subtree on every
// snapshot; no handlers are attached to document or to the global drag target.
const bound=new WeakSet();
export function bindPlanner(app,desk){
  const root=desk.querySelector('[data-plan-root]');
  if(!root||bound.has(root))return;
  bound.add(root);
  const {v}=app,s=plannerContext(app.s,v.google),m=weekView(s,v),find=sel=>root.querySelector(sel);
  v.planFolded??=find('.pl-pool').hidden;
  const refs=new Map(localSlots(s).map(r=>[r.id,r]));
  const results=find('.pl-results'),timeline=find('.pl-panel-scroll'),grid=find('.pl-grid');
  const query=find('.pl-query input'),scope=find('.pl-scope');
  const renderPool=()=>{
    results.innerHTML=taskCards(s,v,m);
    root.querySelectorAll('[data-pl-scope]').forEach(b=>b.setAttribute('aria-pressed',
      String((b.dataset.plScope==='overdue')===(v.planScope==='overdue'))));
  };
  query.oninput=()=>{v.planQuery=query.value;v.planLimit=36;renderPool()};
  scope.onchange=()=>{v.planScope=scope.value;v.planLimit=36;renderPool()};
  if(timeline){
    const initial=v.planAllDay?480:m.start;
    timeline.scrollTop=v.planScroll?.week===m.first?v.planScroll.y:(initial-m.start)*grid.clientHeight/(m.end-m.start);
    const gutter=(timeline.offsetWidth-timeline.clientWidth)+'px';
    find('.pl-gridhead').style.marginRight=gutter;
    if(find('.pl-all-days'))find('.pl-all-days').style.marginRight=gutter;
    timeline.onscroll=()=>{if(root.isConnected)v.planScroll={week:m.first,y:timeline.scrollTop}};
  }
  const marker=find('.pl-now');
  if(marker)followClock(marker,s.zone,m.start,m.end);
  const rerender=()=>app.refresh().catch(err=>app.toast(err.message));
  const redraw=()=>app.render();
  find('[data-pl-color]').onchange=ev=>{v.planColor=ev.target.value;redraw()};
  const windowForm=find('.pl-window-form');
  if(windowForm)windowForm.onsubmit=ev=>{
    ev.preventDefault();
    const start=mins(windowForm.elements.from.value),end=mins(windowForm.elements.until.value)||1440;
    if(!Number.isInteger(start)||start>=end){
      windowForm.querySelector('[role=status]').textContent='结束时间应晚于开始时间。跨日时请以 00:00 作为当天结束。';
      return;
    }
    v.planWindow={start,end};v.planWindowOpen=false;v.planScroll=null;redraw();
  };
  const point=(event,col,offset=0,last=null)=>{
    const box=col.getBoundingClientRect();
    const raw=m.start+(event.clientY-box.top)*(m.end-m.start)/box.height-offset;
    const grain=event.altKey?5:step;
    return Math.max(m.start,Math.min(last??m.end-grain,Math.round(raw/grain)*grain));
  };
  const selectDate=date=>{v.date=date;return rerender()};
  root.onclick=ev=>{
    const btn=ev.target.closest('[data-plan]');if(!btn)return;
    const action=btn.dataset.plan;
    if(action==='capture')editSlot(app,s,v,m,{item:s.map.get(btn.dataset.plTask),date:btn.dataset.plOn||v.date});
    if(action==='edit')editSlot(app,s,v,m,{prev:refs.get(btn.dataset.plId),date:refs.get(btn.dataset.plId).day});
    if(action==='new')editSlot(app,s,v,m,{date:btn.dataset.plOn||v.date});
    if(action==='create')app.editor.action('create','task');
    if(action==='place'){
      const col=btn.closest('[data-pl-col]'),date=col.dataset.plCol;
      editSlot(app,s,v,m,{date,at:ev.detail?time(point(ev,col)):null});
    }
    if(action==='range'){v.planAllDay=!v.planAllDay;v.planScroll=null;redraw()}
    if(action==='window'){v.planWindowOpen=!v.planWindowOpen;redraw()}
    if(action==='window-reset'){v.planWindow=null;v.planWindowOpen=false;v.planScroll=null;redraw()}
    if(action==='drawer'){v.planFolded=!v.planFolded;redraw()}
    if(action==='mode'){v.planMode=btn.dataset.plMode;redraw()}
    if(action==='date')selectDate(btn.dataset.plDay);
    if(action==='conflicts'){v.planConflicts=!v.planConflicts;redraw()}
    if(action==='pool-tab'){scope.value=btn.dataset.plScope;scope.onchange()}
    if(action==='reminder-more'){
      const day=btn.dataset.plOn;
      v.planReminderLimit={...v.planReminderLimit,[day]:(m.reminderLimit[day]||16)+16};
      redraw();
    }
    if(action==='more'){
      const old=find('.pl-cards').scrollTop;v.planLimit=(v.planLimit||36)+36;
      renderPool();find('.pl-cards').scrollTop=old;
    }
  };
  let drag=null;
  const guide=document.createElement('span');
  guide.className='pl-guide';
  guide.setAttribute('aria-hidden','true');
  if(grid)grid.onpointermove=e=>{
    const col=e.target.closest('[data-pl-col]');
    if(!col||drag||e.pointerType!=='mouse'||!e.target.closest('.pl-place')){guide.remove();return}
    const minute=point(e,col);
    guide.style.top=(minute-m.start)/(m.end-m.start)*100+'%';
    guide.textContent=time(minute);
    if(guide.parentNode!==col)col.appendChild(guide);
  };
  if(grid)grid.onpointerleave=()=>guide.remove();
  if(timeline)timeline.onwheel=()=>guide.remove();
  const ghost=document.createElement('div');
  ghost.className='pl-ghost';
  let highlighted=null;
  const highlight=el=>{
    if(highlighted===el)return;
    highlighted?.classList.remove('pl-drop-target');
    el?.classList.add('pl-drop-target');
    highlighted=el;
  };
  const finish=()=>{drag=null;ghost.remove();highlight(null);root.classList.remove('pl-dragging')};
  root.ondragstart=e=>{
    const from=e.target.closest('[data-pl-id][draggable=true],[data-pl-task]');
    if(!from||!e.dataTransfer)return;
    const prev=refs.get(from.dataset.plId),item=s.map.get(prev?.target||from.dataset.plTask);
    if(!enabled(item)){e.preventDefault();return}
    const length=prev?.minutes||estimate(item)||30;
    const rect=from.getBoundingClientRect();
    const offset=prev&&from.classList.contains('pl-block')?Math.max(0,Math.min(length,(e.clientY-rect.top)*length/rect.height)):0;
    const resize=prev&&(e.target.closest('.pl-grip')?'end':e.target.closest('.pl-start-grip')?'start':null);
    drag={item,prev,length,offset,resize};
    guide.remove();
    e.dataTransfer.effectAllowed='move';
    e.dataTransfer.setData('application/x-desk-time',prev?.id||item.id);
    root.classList.add('pl-dragging');
  };
  const placement=(e,col,d)=>{
    if(d.resize){
      if(col.dataset.plCol!==d.prev.day)return null;
      if(d.resize==='start'){
        const end=mins(d.prev.time)+d.prev.minutes;
        return {start:point(e,col,0,end-1),end};
      }
      const start=mins(d.prev.time),end=Math.max(start+1,point(e,col,0,m.end));
      return {start,end};
    }
    const start=point(e,col,d.offset);
    return {start,end:start+d.length};
  };
  root.ondragover=e=>{
    if(!drag)return;
    const col=e.target.closest('[data-pl-col]');
    const section=!drag.resize&&e.target.closest('[data-pl-day],[data-pl-agenda]');
    highlight(section||null);
    if(section){
      ghost.remove();e.preventDefault();
      if(e.dataTransfer)e.dataTransfer.dropEffect='move';
      return;
    }
    const span=col&&placement(e,col,drag);
    if(!span){ghost.remove();return}
    e.preventDefault();
    if(e.dataTransfer)e.dataTransfer.dropEffect='move';
    const {start,end}=span,day=m.lookup.get(col.dataset.plCol);
    const clash=end>1440||day.slots.some(x=>x.busy!==false&&x.id!==drag.prev?.id&&interval(span,asSpan(x))>0);
    ghost.textContent=(drag.resize==='end'?'至 '+time(end):time(start)+'–'+time(end))+(clash?' · 检查':'');
    ghost.classList.toggle('pl-ghost-alert',clash);
    ghost.style.top=(start-m.start)/(m.end-m.start)*100+'%';
    ghost.style.height=(Math.min(end,m.end)-start)/(m.end-m.start)*100+'%';
    if(ghost.parentNode!==col)col.appendChild(ghost);
    const rect=timeline.getBoundingClientRect();
    if(e.clientY<rect.top+28)timeline.scrollTop-=16;
    if(e.clientY>rect.bottom-28)timeline.scrollTop+=16;
  };
  root.ondragend=finish;
  root.ondrop=e=>{
    if(!drag)return;
    e.preventDefault();
    const col=e.target.closest('[data-pl-col]'),d=drag;
    finish();
    const section=!d.resize&&e.target.closest('[data-pl-day],[data-pl-agenda]');
    if(section){
      const date=section.dataset.plDay||section.dataset.plAgenda;
      if(!m.lookup.has(date))return;
      editSlot(app,s,v,m,{item:d.item,prev:d.prev,date,at:d.prev?.time,length:d.length});
      return;
    }
    const span=col&&placement(e,col,d);
    if(!span)return;
    const date=col.dataset.plCol;
    editSlot(app,s,v,m,{item:d.item,prev:d.prev,date,at:time(span.start),length:span.end-span.start});
  };
}

function followClock(marker,zone,start,end){
  if(!marker.isConnected)return;
  const minute=currentMinute(zone);
  marker.hidden=minute<start||minute>=end;
  marker.style.top=(minute-start)/(end-start)*100+'%';
  setTimeout(()=>followClock(marker,zone,start,end),60000-Date.now()%60000);
}
