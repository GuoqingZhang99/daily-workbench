import {I,h,active,shift,monday,fmt,week,labels,names,option,ref,priorities,projectInfo} from './ui.js';
import {defaultScheduleWindow as defaultWindow,renderSchedulePicker,scheduleRange,scheduleStep,
  scheduleWindow,saveScheduleWindow,suggestStart,reserveCoverage} from './schedule-picker.js';
import {stageLabel,canArrange} from './task-state.js';
import {calendarSetting,readCalendar} from './google-calendar.js';
import {workspaceMinute} from './task-scope.js';
import {bindPointerDrag} from './drag-pointer.js';

const mins=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
const hh=n=>String(n).padStart(2,'0');
const time=n=>hh(Math.floor(n/60))+':'+hh(n%60);
const duration=n=>n>=60?Math.floor(n/60)+' 小时'+(n%60?' '+n%60+' 分':''):n+' 分';
const range=x=>x.time+'–'+time(mins(x.time)+x.minutes);
const order=(a,b)=>a.time.localeCompare(b.time)||b.minutes-a.minutes||a.id.localeCompare(b.id);
const dateOK=s=>/^(19|20|21)\d\d-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const validTime=s=>/^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const enabled=canArrange;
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
// Work estimates may span several days. A single appointment may not.
const workMinutes=i=>i?.kind==='task'&&Number.isInteger(i.details?.estimate)&&i.details.estimate>0?i.details.estimate:0;
export const estimate=i=>i?.details?.estimate<=1440?workMinutes(i):0;
const owner=(s,i)=>i?.kind==='project'?i.title:i?.parent?s.map.get(i.parent)?.title||'未分配':i?.kind==='task'?'独立任务':labels[i?.kind];
const interval=(a,b)=>Math.max(0,Math.min(a.end,b.end)-Math.max(a.start,b.start));
const asSpan=x=>({start:mins(x.time),end:mins(x.time)+x.minutes});
const viewMode=v=>['day','agenda'].includes(v.planMode)?v.planMode:'week';
// Time range, representation and planning tools are independent. The old
// planner bookmark remains a shortcut to the week with tools expanded.
export function calendarSpan(v){
  if(v.tab==='month')return 'month';
  if(v.tab==='day')return 'day';
  return (v.tab==='planner'||v.tab==null)&&(v.planMode==='day'||v.planMode==='agenda'&&v.planSpan==='day')?'day':'week';
}
export const calendarList=v=>v.tab==='planner'?v.planMode==='agenda':v.tab!=='month'&&!!v.calendarList;
const windowText=w=>time(w.start)+'–'+time(w.end);
const windowOf=(v,s)=>scheduleWindow(s,v.planWindow);

// Occupancy counts each wall-clock minute once, including in a three-way overlap.
export function measureDay(slots){
  const {busy,overlap}=measureWindow(slots,{start:0,end:1440});
  return {busy,overlap};
}

// Restrict only the capacity estimate, never the underlying calendar. Edges
// with the same timestamp are consolidated before deciding if a gap exists.
export function measureWindow(slots,{start,end}=defaultWindow,gaps){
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
    else if(point>at){
      longest=Math.max(longest,point-at);
      gaps?.push({start:at,end:point});
    }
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
  return assignTracks(blocks);
}

// Repack the already time-sorted blocks for the rendered scale. Only the
// label rectangles change. Real endpoints and conflict flags stay intact.
export function layoutTimedLabels(blocks,{start=0,end=1440,hour,minHeight=20,preferredHeight=minHeight}){
  const minimum=Math.min(end-start,minHeight*60/hour);
  const labels=blocks.map(block=>{
    const top=Math.max(start,Math.min(block.start,end-minimum));
    return {...block,top,bottom:Math.min(end,Math.max(block.end,top+minimum))};
  });
  assignTracks(labels);
  // A second line may use empty space, never displace a neighbour or create
  // a new lane. At midnight extend upwards only if that space is free.
  if(preferredHeight>minHeight){
    const desired=preferredHeight*60/hour;
    let previous=start;
    for(const [i,b] of labels.entries()){
      if(b.width===1&&b.end-b.start<30&&b.bottom-b.top<desired){
        const top=Math.min(b.start,end-desired);
        if(top>=previous&&top+desired<=(labels[i+1]?.top??end)){
          b.top=top;b.bottom=top+desired;
        }
      }
      previous=Math.max(previous,b.bottom);
    }
  }
  return labels;
}

// A group ends at the first label whose top no longer intersects the group.
// Keep indices into the actual slots so a narrow presentation retains IDs.
export function crowdedLabelGroups(labels,columnWidth,minWidth=24){
  const groups=[];
  for(let first=0;first<labels.length;){
    const {top,width}=labels[first];
    let last=first,bottom=labels[first].bottom;
    while(last+1<labels.length&&labels[last+1].top<bottom){
      bottom=Math.max(bottom,labels[++last].bottom);
    }
    if(width>1&&columnWidth/width<minWidth)groups.push({first,last,top,bottom});
    first=last+1;
  }
  return groups;
}

function assignTracks(blocks){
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

export function weekModel(s,date,full=false,window=defaultWindow,scope='week'){
  // The detailed planner's full-day option only changes its hours. A calendar
  // day also restricts booking, overlap and load calculations to that date.
  const single=scope==='day';
  const first=single?date:monday(date),last=single?date:shift(first,6);
  const days=Array.from({length:single?1:7},(_,j)=>({day:shift(first,j),slots:[],committed:new Set(),reminders:[]}));
  const lookup=new Map(days.map(d=>[d.day,d])),booked=new Map(),appointments=new Map();
  const planned=new Set(),weekPlanned=new Set();
  let start=full?0:Math.min(480,Math.floor(window.start/60)*60);
  let end=full?1440:Math.max(1200,Math.ceil(window.end/60)*60);
  for(const x of s.plannerCalendar?.visible??localSlots(s)){
    if(!lookup.has(x.day))continue;
    if(!x.allDay){
      const span=asSpan(x);
      start=Math.min(start,Math.floor(span.start/60)*60);
      end=Math.max(end,Math.ceil(span.end/60)*60);
    }
    lookup.get(x.day).slots.push(x);
  }
  for(const c of s.commitments){
    if(!c.active||!lookup.has(c.first))continue;
    planned.add(c.target);
    if(c.unit==='week'&&c.first===first)weekPlanned.add(c.target);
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
    // Keep the first local booking for the original queue. Coverage needs
    // every booking of the same item in chronological order.
    for(const x of d.slots){
      if(x.google)continue;
      if(!booked.has(x.target)){
        booked.set(x.target,x);
        appointments.set(x.target,[]);
      }
      appointments.get(x.target).push(x);
    }
    const measured=measureWindow(d.slots,{start:0,end:1440});
    d.busy=measured.busy;d.overlap=measured.overlap;d.clashes=measured.clashes;
    d.gaps=[];
    d.window=measureWindow(d.slots,window,d.gaps);
    inWindow+=d.window.busy;free+=d.window.free;
    d.googleCount=d.slots.filter(x=>x.google).length;
    d.allDay=d.slots.filter(x=>x.allDay).map(x=>({x,conflict:x.busy&&d.overlap>0}));
    d.blocks=packDay(d.slots.filter(x=>!x.allDay),end);
    if(d.allDay.some(b=>b.x.busy))for(const block of d.blocks)block.conflict=block.x.busy!==false;
    count+=d.slots.length-d.googleCount;googleCount+=d.googleCount;busy+=d.busy;overlap+=d.overlap;
  }
  const activeTasks=s.byKind.task.filter(canArrange).sort((a,b)=>
    (a.due||'z').localeCompare(b.due||'z')||b.priority-a.priority||a.title.localeCompare(b.title,'zh'));
  // Keep the original queue's plan-first order, without letting other days'
  // commitments reorder the selected day's coverage rows.
  const queue=[...activeTasks].sort((a,b)=>Number(planned.has(b.id))-Number(planned.has(a.id)));
  const tasks=queue.filter(t=>!booked.has(t.id));
  const overdue=queue.filter(t=>t.due&&t.due<s.today)
    .sort((a,b)=>a.due.localeCompare(b.due)||b.priority-a.priority);
  for(const d of days){
    const today=new Set(d.slots.filter(x=>!x.google).map(x=>x.target));
    d.reminders=queue.filter(t=>(t.due===d.day||d.committed.has(t.id))&&!today.has(t.id));
  }
  // ID and creation order, independent of project titles and translations.
  const tones=new Map([...(s.byKind.project||[])].sort((a,b)=>String(a.created).localeCompare(String(b.created))||a.id.localeCompare(b.id))
    .map((p,i)=>[p.id,['pine','blue','apricot','lilac'][i%4]]));
  return {first,last,start,end,days,lookup,planned,weekPlanned,deps,tasks,count,googleCount,busy,overlap,overdue,booked,tones,window,
    activeTasks,appointments,
    inWindow,free,total:free+inWindow};
}

// Coverage measures time reserved for one task, never time actually worked.
// Include elapsed reservations and those outside the preferred hours. Two
// overlapping bookings of the same task cover their shared minutes only once.
export function taskCoverage(s,m,task,minute=workspaceMinute(s),day=null){
  const item=s.map.get(typeof task==='string'?task:task?.id);
  if(item?.kind!=='task'||!canArrange(item))return null;
  const date=day??(m.days.length===1?m.first:null);
  const planned=(date?m.lookup.get(date).committed:m.weekPlanned).has(item.id);
  const rows=m.appointments.get(item.id)??[];
  const slots=date?rows.filter(slot=>slot.day===date):rows;
  return {task:item,planned,...reserveCoverage(slots,{estimate:workMinutes(item),today:s.today,minute})};
}

// A necessary condition for unsplit work. For each duration, the gaps large
// enough must have room for every task at least that long. Passing this check
// does not guarantee that a joint placement exists.
function cannotFitTogether(durations,gaps){
  if(durations.length<2||gaps.length<2)return false;
  durations.sort((a,b)=>b-a);
  let required=0;
  for(const [i,size] of durations.entries()){
    required+=size;
    if(size===durations[i+1])continue;
    let rooms=0,usable=0;
    for(const gap of gaps){
      const length=gap.end-gap.start;
      if(length<size)continue;
      rooms+=Math.floor(length/size);
      usable+=length;
    }
    if(rooms<i+1||usable<required)return true;
  }
  return false;
}

// A day may be selected on the full weekly model. Membership, appointment
// coverage and remaining gaps must all refer to exactly that same scope.
export function plannerCapacity(s,m,minute=workspaceMinute(s),day=null){
  const days=day?[m.lookup.get(day)]:m.days;
  const scope=days.length===1?'day':'week';
  const first=days[0].day,last=days.at(-1).day;
  const period=last<s.today?'past':first>s.today?'future':'current';
  const remaining=new Map(),gaps=[];
  let free=0,longest=0,gap=null;
  for(const d of days){
    let available=0;
    if(d.day>=s.today)for(const span of d.gaps){
      const start=d.day===s.today?Math.max(minute,span.start):span.start;
      const length=span.end-start;
      if(length<=0)continue;
      available+=length;
      const interval={day:d.day,start,end:span.end};
      gaps.push(interval);
      if(length>longest){longest=length;gap=interval}
    }
    remaining.set(d.day,available);
    free+=available;
  }
  const coverage=new Map(),planned=[],others=[],tasks=[],review=[],split=[],durations=[];
  const groups={unbooked:[],partial:[],covered:[],unknown:[]};
  let needed=0,unknown=0,estimated=0,booked=0;
  for(const task of m.activeTasks){
    const row=taskCoverage(s,m,task,minute,day);
    if(!row)continue;
    coverage.set(task.id,row);
    if(!row.planned){others.push(task);continue}
    planned.push(task);
    groups[row.status].push(task);
    if(row.review)review.push(task);
    if(!row.estimate)unknown++;
    estimated+=row.estimate;
    booked+=row.booked;
    if(period==='past')continue;
    if(!row.booked||row.remaining>0)tasks.push(task);
    if(row.remaining>0){
      needed+=row.remaining;
      durations.push(row.remaining);
      if(row.remaining>longest)split.push(task);
    }
  }
  const balance=free-needed;
  const fragmented=balance>=0&&!split.length&&cannotFitTogether(durations,gaps);
  // A fully booked window can reach its end without losing another free
  // minute. A week still has working hours left until its last day ends.
  const windowEnded=last===s.today&&minute>=m.window.end;
  return {scope,first,last,period,minute,windowEnded,free,longest,gap,gaps,remaining,coverage,allTasks:planned.concat(others),planned,tasks,
    unbooked:groups.unbooked,partial:groups.partial,covered:groups.covered,unestimated:groups.unknown,
    review,estimated,booked,minutes:needed,needed,unknown,balance,split,fragmented};
}

function slotError(candidate){
  if(!dateOK(candidate.day)||!validTime(candidate.time))return {error:'请选择有效日期与开始时间。'};
  if(!Number.isInteger(candidate.minutes)||candidate.minutes<1||candidate.minutes>1440)return {error:'时长须为 1 至 1,440 分钟的整数。'};
  if(asSpan(candidate).end>1440)return {error:'安排超过了当天 24:00。请提前开始，或将工作分成两段。'};
}
function slotOverlaps(rows,candidate){
  const span=asSpan(candidate);
  return rows.map(x=>({slot:x,minutes:interval(asSpan(x),span)}))
    .filter(x=>x.minutes>0).sort((a,b)=>order(a.slot,b.slot));
}
export function inspectSlot(s,candidate,existing=null,window=defaultWindow){
  const invalid=slotError(candidate);
  if(invalid)return invalid;
  const rows=occupied(s).filter(x=>x.day===candidate.day&&x.id!==existing?.id);
  const overlaps=slotOverlaps(rows,candidate);
  const proposed=[...rows,candidate];
  const after=measureDay(proposed),capacity=measureWindow(proposed,window);
  return {overlaps,after,capacity,from:existing,unchanged:existing&&existing.day===candidate.day&&
    existing.time===candidate.time&&existing.minutes===candidate.minutes};
}

// Suggest a single free interval on the chosen day. Never move existing blocks.
export function suggestSlot(slots,day,minutes,from=defaultWindow.start,until=defaultWindow.end,ignoreId,step=defaultWindow.step){
  if(!dateOK(day))return null;
  const start=suggestStart({slots,day,minutes,from,until,ignoreId,step});
  return start===null?null:time(start);
}

export function slotCommand(s,candidate,existing,allowOverlap=false){
  if(existing?.google||candidate.google)throw Error('Google 日历为只读，不能在这里调整。');
  const item=s.map.get(candidate.target);
  if(!enabled(item))throw Error('安排对象已变更，请重新选择。');
  if(existing&&existing.target!==item.id)throw Error('移动时段不能更换对象。');
  const p=inspectSlot(s,candidate,existing);
  if(p.error)throw Error(p.error);
  if(p.unchanged)throw Error('时段没有变化。');
  if(sameBooking(candidate,p,existing))throw Error('同一事项在该时间已有安排，请选择其他事项或时间。');
  if(p.overlaps.length&&allowOverlap!==true)throw Error('此处与其他时段重叠。请换时间或明确允许重叠。');
  return slotWrite(candidate,existing,p.overlaps.length>0);
}
const slotWrite=(candidate,existing,overlap)=>({op:'slot',...(existing?{id:existing.id,rev:existing.rev}:{target:candidate.target}),
  day:candidate.day,time:candidate.time,minutes:candidate.minutes,overlap});


const icon=(key,size=15)=>I(key,size);
const e=s=>h(s);
const googleName=x=>x.title.startsWith('Google 日历')?x.title:'Google 日历 · '+x.title;
const googleTitle=x=>googleName(x).replace(/^Google 日历 · (?=\S)/,'');
const itemName=(s,x)=>x.google?googleName(x):s.map.get(x.target)?.title||'未知安排';
const countLabel=(local,google)=>google?'本地 '+local+' 段 · Google '+google+' 段':local+' 段';
const googleStatus=x=>x.busy?'忙碌':'空闲';
function poolLabel(t){
  const n=workMinutes(t);
  return n?duration(n)+(n>1440?' · 待拆分':''):'未估时';
}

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
  const model=weekModel(s,v.date,!!v.planAllDay,windowOf(v,s));
  model.capacity=plannerCapacity(s,model,undefined,calendarSpan(v)==='day'?v.date:null);
  model.color=v.planColor==='priority'?'priority':'project';
  model.reminderLimit=v.planReminderLimit||{};
  return model;
};
// Browsing and arranging read the very same plan, active records and window.
// A single-day overview only needs one plotting column. The planner also
// needs the neighbouring dates for its week strip and drag targets.
export function calendarModel(state,v){
  const s=plannerContext(state,v.google);
  if(v.tab==='planner'||calendarList(v))return weekView(s,v);
  const daily=calendarSpan(v)==='day';
  const m=weekModel(s,v.date,true,windowOf(v,s),daily?'day':'week');
  m.capacity=plannerCapacity(s,m,undefined,daily?v.date:null);
  return m;
}
const coverageLabels={unbooked:'未安排',partial:'部分安排',covered:'已覆盖',unknown:'已排，待估时'};
function splitWarning(c){
  if(!c.split.length)return '';
  if(c.windowEnded)return '工作时段已过，需改期';
  return c.free?'待拆分或改期，连续空档不足':'可用时段已满，需改期';
}
function poolRow(s,m,t,warning){
  const {booked,estimate,remaining,status,review,planned}=m.capacity.coverage.get(t.id);
  // A card always creates another booking. Only an appointment moves an existing slot.
  const length=remaining>0&&remaining<=1440?remaining:30;
  const attrs=`data-pl-task="${e(t.id)}" data-pl-minutes="${length}"`;
  const note=booked?`已排 ${booked} 分 / ${estimate?'预计 '+estimate+' 分':'未估时'}`:
    estimate?'预计 '+(warning?duration(estimate):poolLabel(t)):'未估时';
  const rest=status==='partial'?'剩 '+remaining+' 分':booked?'可再排':'';
  const action=booked?'再安排':'安排';
  const marks=[m.deps.has(t.id)?'有前置':t.state==='waiting'?'等待':'',review?'需复查':''].filter(Boolean);
  const label=[action+' '+t.title,coverageLabels[status],note+(warning?' · '+warning:''),rest,...marks].filter(Boolean).join('，');
  return `<div class="pl-task-row">
    <button type="button" class="pl-card" draggable="true" ${paint(m,t)} data-plan="capture" ${attrs}
      data-pl-coverage="${status}" data-pl-review="${review}" aria-label="${e(label)}">
      <span class="pl-muted pl-owner">${icon('project',13)}${e(owner(s,t))}</span>
      <strong>${e(t.title)}</strong>
      <span class="pl-marks">${priority(t)}${statusFor(t,s)}
        ${marks.map(mark=>`<span class="pl-hot">${mark}</span>`).join('')}
        ${!planned?'<span class="pl-tag">计划外</span>':''}
        <span class="pl-est">${note}${rest?' · <b>'+rest+'</b>':''}</span>
      </span>
      ${warning?'<span class="pl-split-warning">'+warning+'</span>':''}
    </button>
    <button type="button" class="pl-pick-task" data-plan="pick-task" ${attrs} aria-label="为${e(t.title)}选时段">选时段</button>
  </div>`;
}
function planPeriod(m){
  const {scope,first}=m.capacity,day=scope==='day';
  return {day,name:day?'日计划':'周计划',first,
    members:day?m.lookup.get(first).committed:m.weekPlanned};
}
function planStatus(m){
  const {name,members}=planPeriod(m),c=m.capacity;
  if(!members.size)return name+'还没有任务';
  if(!c.planned.length)return name+'中的任务都已结束';
  if(c.unestimated.length)return name+'中的待办已有时段';
  return name+'中的待办已覆盖预计时长';
}
function poolFilters(m){
  const c=m.capacity,{day,name}=planPeriod(m),past=c.period==='past';
  return [
    ['planned',past?name+'中仍未完成':name+'待排',past?c.planned:c.tasks],
    ['unbooked','未安排',c.unbooked],['partial','部分安排',c.partial],['covered','已覆盖',c.covered],
    ['review','需复查',c.review],['unknown','待估时',c.planned.filter(t=>!c.coverage.get(t.id).estimate)],
    ['noslot',day?'当日无时段':'本周无时段',c.allTasks.filter(t=>!c.coverage.get(t.id).booked)],
    ['due',day?'当日及之前到期':'周末及之前到期',c.allTasks.filter(t=>t.due&&t.due<=c.last)],
    ['overdue','逾期',m.overdue],['all','全部任务',c.allTasks]
  ];
}
function emptyPool(m,scope,label,query){
  if(query)return '没有匹配的任务。';
  if(scope==='planned')return planStatus(m)+'。';
  if(scope==='all')return '还没有待办任务。';
  return '没有「'+label+'」的任务。';
}
function taskCards(s,v,m,filters=poolFilters(m)){
  const query=(v.planQuery||'').trim().toLocaleLowerCase();
  const [scope,label,tasks]=filters.find(([key])=>key===v.planScope)||filters[0];
  const available=query?tasks.filter(t=>(t.title+' '+owner(s,t)).toLocaleLowerCase().includes(query)):tasks;
  const grouped=new Map(),c=m.capacity;
  const split=new Set(c.split),warning=splitWarning(c);
  let minutes=0,unknown=0;
  for(const t of available){
    const {status,remaining}=c.coverage.get(t.id);
    if(remaining==null)unknown++;
    else minutes+=remaining;
    if(!grouped.has(status))grouped.set(status,[]);
    grouped.get(status).push(t);
  }
  const limit=v.planLimit||36;
  let seen=0;
  const cards=Object.entries(coverageLabels).map(([status,name])=>{
    const section=grouped.get(status);
    if(!section||seen>=limit)return '';
    const slice=section.slice(0,limit-seen);
    seen+=slice.length;
    return `<div class="pl-group-title"><span>${name}</span><b>${section.length}</b></div>
      ${slice.map(t=>poolRow(s,m,t,split.has(t)?warning:'')).join('')}`;
  }).join('');
  // Keep the selected plan's load distinct from search results and the backlog.
  const showMinutes=c.period!=='past'&&['planned','unbooked','partial'].includes(scope);
  return `<div class="pl-pool-summary" aria-live="polite">${available.length} 项${minutes&&showMinutes?' · 还需安排 '+duration(minutes):''}${unknown?' · '+unknown+' 项待估':''}</div>
    <div class="pl-cards">${cards||'<p class="pl-empty">'+emptyPool(m,scope,label,query)+'</p>'}
    ${available.length>limit?'<button type="button" class="btn text" data-plan="more">显示更多</button>':''}</div>`;
}
function drawer(s,v,m){
  const c=m.capacity,{day,name,first,members}=planPeriod(m),filters=poolFilters(m);
  const baseline=s.baselines?.find(b=>b.unit===c.scope&&b.first===first);
  const selected=filters.some(([key])=>key===v.planScope)?v.planScope:'planned';
  const other=filters.findIndex(([key])=>key==='noslot');
  const choices=rows=>rows.map(([key,label,items])=>option(key,label+' · '+items.length,selected)).join('');
  return `<aside class="pl-pool" id="plan-pool" aria-label="${name}与待排任务" ${v.planFolded?'hidden':''}>
    <div class="pl-bar"><h2>${day?'当日计划':'本周计划'} · ${members.size} 项</h2>
      <button type="button" class="pl-link pl-right" data-plan="create">${icon('plus')}新任务</button>
      <button type="button" class="pl-drawer-close" data-plan="close-pool" aria-label="收起任务栏">${icon('close',16)}</button></div>
    <div class="pl-plan-actions">
      <button type="button" class="pl-link" data-do="${day?'plan':'weekplan'}" data-id="${first}" aria-haspopup="dialog">选择${name}</button>
      ${baseline?`<span class="pl-muted">原定 ${baseline.targets.length} 项</span>`:
        `<button type="button" class="pl-link" data-do="freeze" data-unit="${c.scope}" data-id="${first}" title="确认整份${name}，共 ${members.size} 项" aria-haspopup="dialog">确认原计划</button>`}
    </div>
    <div class="pl-filters">
      <label class="pl-query">${icon('search')}<input aria-label="搜索待排任务" type="search" placeholder="任务或项目" value="${e(v.planQuery)}" maxlength="160"></label>
      <select aria-label="筛选待排任务" class="pl-scope">
        <optgroup label="${name}">${choices(filters.slice(0,other))}</optgroup>
        <optgroup label="全部待办">${choices(filters.slice(other))}</optgroup>
      </select>
    </div>
    <div class="pl-results">${taskCards(s,v,m,filters)}</div>
  </aside>`;
}
function plannerRect(m,{top,bottom,lane=0,width=1}){
  const span=m.end-m.start;
  return `--top:${(top-m.start)/span*100}%;--tall:${(bottom-top)/span*100}%;--left:${lane/width*100}%;--width:${100/width}%`;
}
function slotBlock(s,b,m){
  const x=b.x,item=s.map.get(x.target),canMove=enabled(item);
  const flags=[b.conflict?'pl-collision':'',!canMove?'pl-past':'',x.minutes<56?'pl-short':''].join(' ');
  const info=[b.conflict?'时间重叠':'',range(x),itemName(s,x),owner(s,item),item?.priority?priorities[item.priority]+'优先级':''].filter(Boolean).join(' · ');
  const position=plannerRect(m,b);
  if(x.google){
    const label=e(info+' · '+googleStatus(x)+' · 只读');
    return `<div class="pl-block pl-google ${b.conflict?'pl-collision':''} ${x.minutes<56?'pl-short':''}" data-pl-tone="google" style="${position}" role="note" aria-label="${label}" title="${label}">
      <span class="pl-slot-name">${icon('lock',12)} ${e(googleTitle(x))}</span>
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
function dayReading(s,d,capacity){
  // A day view keeps the other six dates for navigation. Never label an
  // earlier gap as bookable when today's remaining minutes are out of scope.
  const showBusy=d.day<s.today||d.day===s.today&&!capacity?.remaining.has(d.day);
  const free=capacity?.remaining.get(d.day)??d.window.free;
  const hint=showBusy?'范围内已排 '+duration(d.window.busy):'可排 '+duration(free);
  const caption=week(d.day)+' '+fmt(d.day)+'，占用 '+duration(d.busy)+'，'+hint+(d.overlap?'，重叠 '+duration(d.overlap):'');
  const short=n=>n<60?n+'分':n%60?Math.floor(n/60)+':'+hh(n%60):n/60+'时';
  const scheduled=d.window.busy?'占'+short(d.window.busy):'未占用';
  const text=d.overlap?'重叠'+d.overlap+'′':showBusy?scheduled:free?'余'+short(free):'无空档';
  return {caption,text};
}
const weekendMark=day=>[0,6].includes(new Date(day).getUTCDay())?' data-pl-weekend':'';
function dayHeading(s,v,d,capacity){
  const {caption,text}=dayReading(s,d,capacity);
  return `<button type="button" data-plan="date" data-pl-day="${d.day}"${weekendMark(d.day)} class="pl-day ${d.day===s.today?'pl-real':''}" ${d.day===s.today?'aria-current="date"':''} aria-pressed="${d.day===v.date}" aria-label="${caption}" title="${caption}">
    <span>${week(d.day)}</span><b>${Number(d.day.slice(8))}</b>
    <small class="${d.overlap?'pl-hot':''}">${text}</small>
    ${meter(d.window.busy,d.window.total)}
  </button>`;
}
function strip(s,v,m){
  return `<div class="pl-gridhead"><span>时段</span>${m.days.map(d=>dayHeading(s,v,d,m.capacity)).join('')}</div>`;
}
function allDayEvent({x}){
  const name=googleName(x),title=googleTitle(x);
  const status=title===(x.busy?'已占用':'空闲')?'':' · '+googleStatus(x);
  const label=e(name+status+' · 只读');
  const source=name===title?'':'<span class="pl-slot-source">Google 日历 · </span>';
  return `<div class="pl-google" data-pl-tone="google" role="note" aria-label="${label}" title="${label}">${icon('lock',12)} ${source}${e(title)}${status}</div>`;
}
function timeline(s,v,m){
  const hours=(m.end-m.start)/60;
  const days=viewMode(v)==='day'?[m.lookup.get(v.date)]:m.days;
  const percent=n=>(n-m.start)/(m.end-m.start)*100+'%';
  const allDay=days.some(d=>d.allDay.length)?`<div class="pl-all-days"><span>全天</span>${days.map(d=>
    `<div class="${d.day===v.date?'pl-focus':''}">${d.allDay.map(allDayEvent).join('')}</div>`
  ).join('')}</div>`:'';
  return `<div class="pl-gridbox">
    ${strip(s,v,m)}
    ${allDay}
    <div class="pl-panel-scroll" tabindex="0" role="region" aria-label="排期时间轴，可上下滚动查看日程">
      <div class="pl-grid" data-pl-start="${m.start}" data-pl-end="${m.end}" style="--hours:${hours};--pl-from:${percent(m.window.start)};--pl-to:${percent(m.window.end)}">
        <div class="pl-axis">${Array.from({length:hours},(_,i)=>'<span>'+time(m.start+i*60)+'</span>').join('')}</div>
        ${days.map(d=>`<div class="pl-day-column ${d.day===v.date?'pl-focus':''}" data-pl-col="${d.day}"${weekendMark(d.day)}${d.day===s.today?' data-pl-today':''}>
          <button class="pl-place" type="button" data-plan="place" aria-label="在${fmt(d.day)}安排时段"></button>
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
  const daily=calendarSpan(v)==='day';
  if(!v.planConflicts||!m.overlap||daily&&!m.lookup.get(v.date).overlap)return '';
  return `<div class="pl-conflict-strip" aria-label="重叠明细">
    ${m.days.filter(d=>d.overlap&&(!daily||d.day===v.date)).map(d=>`<div>
      <strong>${fmt(d.day)} ${week(d.day)}</strong>
      <span>${d.clashes.map(r=>time(r.start)+'–'+time(r.end)).join('、')}</span>
      <div>${[...d.allDay,...d.blocks].filter(b=>b.conflict).map(b=>b.x.google?
        `<span class="pl-google-conflict">${icon('lock',12)} ${e(googleName(b.x))} · ${b.x.allDay?'全天':range(b.x)} · 只读</span>`:
        `<button type="button" data-plan="edit" data-pl-id="${e(b.x.id)}" class="pl-link">${e(itemName(s,b.x))} · ${range(b.x)} ${icon('edit',12)}</button>`).join('')}</div>
    </div>`).join('')}
  </div>`;
}
function balanceText(c){
  const label=c.balance<0?'超出':c.unknown?'扣除已估任务后剩余':'预计剩余';
  return `${label} <b>${duration(Math.abs(c.balance))}</b>`;
}
function loadMeter(c){
  // Compare the outstanding estimates with the time still bookable. A
  // shortfall is a fraction of demand, spare time a fraction of capacity.
  if(!c.minutes)return '';
  const fit=Math.min(c.free,c.minutes),difference=Math.abs(c.balance);
  const title='待排 '+duration(c.minutes)+'，可排 '+duration(c.free);
  return `<span class="pl-load-meter${c.balance<0?' pl-over':''}" aria-hidden="true" title="${title}">
    <i style="flex-grow:${fit}" ${fit?'':'hidden'}></i><i style="flex-grow:${difference}" ${difference?'':'hidden'}></i>
  </span>`;
}
function gapText(c){
  if(c.windowEnded)return '工作时段已过，已无可用空档';
  const g=c.gap;
  return g?'最长空档 '+(c.scope==='day'?'':week(g.day)+' ')+windowText(g)+' · '+duration(c.longest):'已无可用空档';
}
function splitText(c){
  if(c.fragmented)return '空档分散，无法逐项完整排入，需拆分或改期';
  if(!c.gap)return c.split.length?c.split.length+' 项需改期':'';
  return c.split.length?c.split.length+' 项超过最长空档':'';
}
function planLoad(m){
  const c=m.capacity,{name}=planPeriod(m);
  if(!c.tasks.length)return c.planned.length?`<span>${name}已有时段 ${c.planned.length} 项</span>`:'';
  return `<button type="button" class="pl-cap-load" data-plan="week-pool" aria-controls="plan-pool" title="查看${name}中未安排和部分安排的任务">
    ${name}待排 ${c.tasks.length} 项${c.minutes?' <b>'+duration(c.minutes)+'</b>':''}${icon('right',13)}
  </button>`;
}
function periodCapacity(s,v,m,win){
  const c=m.capacity,past=c.period==='past',{day,name}=planPeriod(m);
  const selected=m.lookup.get(c.first),period=day?'全日':'全周';
  const current=day?'今日':'本周',when=c.period==='current'?current:period;
  const {busy,free,total}=day?selected.window:{busy:m.inWindow,free:m.free,total:m.total};
  const outside=(day?selected.busy:m.busy)-busy;
  const occupied=`${period}已排 <b>${duration(busy)}</b>`;
  const main=past?`<span>${day?'此日':'此周'}已结束</span><span>${occupied}</span>`:`
    <span class="pl-cap-free">${when}可排 <b>${duration(c.free)}</b></span>
    ${loadMeter(c)}
    ${planLoad(m)}
    ${c.unknown?'<span class="pl-cap-unknown">'+c.unknown+' 项待估，未计入时长</span>':''}
    ${c.minutes?'<span class="pl-cap-balance'+(c.balance<0?' pl-hot':'')+'">'+balanceText(c)+'</span>':''}`;
  const partial=s.plannerCalendar&&(day?[selected]:m.days).some(d=>outsideCalendar(s,d.day));
  const localOnly=['loading','failed'].includes(v.google?.mode);
  return `<div class="pl-capacity pl-cap-${c.scope}" data-period="${c.period}" role="group" aria-label="${day?'日':'周'}排期容量">
    <div class="pl-cap-main">${main}</div>
    ${past?'':`<div class="pl-cap-notes">
      ${c.period==='current'?'<span>从'+week(s.today)+' <time class="pl-cap-now">'+time(c.minute)+'</time> 起</span>':''}
      <span class="pl-cap-gap">${gapText(c)}</span>
      <span class="pl-cap-split pl-hot">${splitText(c)}</span>
      <button type="button" class="pl-cap-review" data-plan="pool-tab" data-pl-scope="review" aria-controls="plan-pool"
        title="时段已结束，任务仍未完成" ${c.review.length?'':'hidden'}>${c.review.length} 项需复查</button>
      ${localOnly||day&&partial?'<span>仅按本地安排计算</span>':partial?'<span>部分日期未读取，仅计本地安排</span>':''}
    </div>`}
    ${win}
    <details class="pl-cap-details" data-section="planner-capacity">
      <summary>${period}详情 ${icon('down',14)}</summary>
      <div class="pl-cap-history">
        <span>${period}可用范围 <b>${duration(total)}</b></span>
        <span>${occupied}</span>
        <span>${period}空余 <b>${duration(free)}</b></span>
        ${outside?'<span>另有 '+duration(outside)+' 在范围外</span>':''}
        <p>每天 ${windowText(m.window)}，重叠时段只计一次。${c.period==='current'?period+'空余含已过去的时间。':''}</p>
        ${s.plannerCalendar?'<p>Google 日历只读。只扣除已读取的忙碌时段。'+(past&&partial?'部分日期未读取。':'')+'</p>':''}
        ${past?'':`<p>待排时长只计${name}中未完成的任务。逐项从预计时长中扣除${day?'当天':'当周'}已排时长，含已结束的时段。已排时长不代表实际投入。</p>`}
      </div>
    </details>
  </div>`;
}
function capacity(s,v,m){
  const win=`<button type="button" class="pl-window-button" data-plan="window" aria-expanded="${!!v.planWindowOpen}" title="调整可用时间">
    ${icon('clock',14)}${windowText(m.window)} ${icon('settings',13)}</button>`;
  const summary=periodCapacity(s,v,m,win);
  const from=v.planWindowDraft?.from??time(m.window.start);
  const until=v.planWindowDraft?.until??time(m.window.end===1440?0:m.window.end);
  const snap=v.planWindowDraft?.step??m.window.step??15;
  return summary+(v.planWindowOpen?`<form class="pl-window-form">
    <label>每日从 <input type="time" required name="from" data-applied="${time(m.window.start)}" value="${e(from)}"></label>
    <label>至 <input type="time" required name="until" data-applied="${time(m.window.end%1440)}" value="${e(until)}"></label>
    <label>时间刻度 <select name="step" data-applied="${m.window.step??15}">${option(15,'15 分钟',snap)}${option(5,'5 分钟',snap)}</select></label>
    <button type="submit" class="btn primary small-btn">应用</button>
    <button type="button" class="pl-link" data-plan="window-reset">恢复默认</button>
    <p role="status">每天使用同一范围，结束 00:00 表示当天结束。时间刻度用于拖放和推荐，手动输入可精确到分钟。</p>
  </form>`:'');
}
const drawerKey=s=>'desk:'+s.workspace+':planner-dock';
function dockLeft(s,v){
  if(v.planLeft!=null)return v.planLeft;
  try{return localStorage.getItem(drawerKey(s))==='left'}catch{return false}
}

function scheduleHeader(s,v,m,mode,tools){
  const d=m.lookup.get(v.date),day=calendarSpan(v)==='day',list=mode==='agenda';
  const count=day?d.slots.length-d.googleCount:m.count,overlap=day?d.overlap:m.overlap;
  const title=day?fmt(d.day)+' · '+week(d.day):fmt(m.first)+' 至 '+fmt(m.last);
  const density=v.calendarDensity??calendarDensity(s),n=m.capacity.tasks.length;
  const scale=list?'':`<label class="pl-color pl-density" title="调整每小时的显示高度"><span>密度</span>
    <select aria-label="周视图密度" data-pl-density>${option('relaxed','舒展',density)}${option('compact','紧凑',density)}</select>
  </label>`;
  const dock=dockLeft(s,v)?'将任务栏移到右侧':'将任务栏移到左侧';
  return `<div class="pl-bar pl-weektitle">
    <h2>${title}</h2>
    <span class="pl-muted">${countLabel(count,day?d.googleCount:m.googleCount)}</span>
    ${overlap?'<button type="button" class="pl-flag" data-plan="conflicts" aria-expanded="'+!!v.planConflicts+'">重叠 '+duration(overlap)+'</button>':''}
    <div class="pl-legend">
      <label class="pl-color">着色
        <select aria-label="排期着色" data-pl-color>
          ${option('project','项目',m.color)}${option('priority','优先级',m.color)}
        </select>
      </label>
      ${scale}
      ${list?'':'<button type="button" class="pl-link" data-plan="range" aria-pressed="'+!!v.planAllDay+'">'+(v.planAllDay?'聚焦日程':'显示全天')+'</button>'}
    </div>
    ${tools?`<div class="pl-panel-tools">
      <button type="button" data-plan="advice" aria-haspopup="dialog" title="从空档选择排期，可请本机模型推荐">${I('ai',15)}AI 排期</button>
      <button type="button" class="pl-drawer-btn" data-plan="drawer" aria-controls="plan-pool" aria-expanded="${!v.planFolded}" title="${v.planFolded?'展开':'收起'}任务栏">
        ${icon('menu',15)}<span>待排 ${n}</span>
        <span class="pl-fold-summary" ${v.planFolded?'':'hidden'}>${m.capacity.period==='past'?'已结束':'可排 '+duration(m.capacity.free)}</span>
      </button>
      <button type="button" data-plan="dock" title="${dock}" aria-label="${dock}" aria-pressed="${dockLeft(s,v)}">${icon('layout',16)}</button>
    </div>`:''}
  </div>`;
}

export function planner(s,v,prepared){
  s=plannerContext(s,v.google);
  const tools=v.tab==='planner'||v.tab==null||!calendarList(v);
  const list=!tools||viewMode(v)==='agenda',mode=list?'agenda':calendarSpan(v);
  const m=prepared||weekView(s,v),d=m.lookup.get(v.date),daily=calendarSpan(v)==='day';
  const density=v.calendarDensity??calendarDensity(s);
  const picked=tools&&s.map.get(v.planPick);
  const selected=enabled(picked)?picked:null;
  const content=list?`<div class="pl-list" role="region" tabindex="0" aria-label="${daily?'当日':'本周'}日程列表，可上下滚动">${(daily?[d]:m.days).map(day=>dayAgenda(s,m,day,{list})).join('')}</div>`:
    timeline(s,v,m)+dayAgenda(s,m,d);
  return `<section class="pl-shell${tools?'':' pl-list-only'}${tools&&dockLeft(s,v)?' pl-left':''}" data-plan-root data-pl-view="${mode}" data-plan-span="${daily?'day':'week'}" data-plan-all-day="${!!v.planAllDay}" data-plan-density="${e(density)}"
    data-window-start="${m.window.start}" data-window-end="${m.window.end}" data-window-step="${m.window.step}" aria-label="${tools?'周排期工作区':'日程列表'}">
    ${scheduleHeader(s,v,m,mode,tools)}
    ${tools?`<div class="pl-picking" role="status" ${selected?'':'hidden'}>
      <strong class="pl-picked-name">${selected?e(selected.title):''}</strong>
      <span class="pl-picked-time">${selected?duration(v.planPickLength||30):''}</span>
      <span class="pl-picked-hint">点选空档</span>
      <button type="button" class="pl-link" data-plan="pick-direct">选时间</button>
      <button type="button" class="pl-link" data-plan="cancel-pick" aria-label="取消选时段">${icon('close',15)}</button>
    </div>`:''}
    <div class="pl-layout ${!tools||v.planFolded?'pl-folded':''}">
      <div class="pl-week">
        ${conflictPanel(s,v,m)}
        ${content}
      </div>
      ${tools?`<aside class="pl-inspector" aria-label="排期与待排任务">
        <div class="pl-cap-shell">${capacity(s,v,m)}</div>
        ${drawer(s,v,m)}
        <button type="button" class="pl-drawer-veil" data-plan="close-pool" aria-label="收起任务面板" tabindex="-1" hidden></button>
      </aside>`:''}
    </div>
  </section>`;
}

function commitVersion(app,s){
  if(app.s.workspace!==s.workspace||app.s.version!==s.version)throw Error('工作区刚刚有变更。请关闭当前预览后按最新日程调整。');
}
const digits=(name,label,value,type,props='')=>`<label class="field"><span>${label}</span><input type="${type}" name="${name}" required ${props} value="${e(value)}"></label>`;
function sameBooking(form,result,prev){
  if(prev?.day===form.day&&prev.time===form.time)return false;
  return result.overlaps?.some(({slot})=>!slot.google&&slot.target===form.target&&slot.time===form.time);
}
const dayMember=(s,id,day)=>s.commitments.some(c=>c.target===id&&c.active&&c.unit==='day'&&c.first===day);
const sameDaySlots=(s,prev)=>localSlots(s).filter(x=>x.target===prev.target&&x.day===prev.day&&x.id!==prev.id).sort(order);

// A cross-date change has two independent dimensions: which local slots
// to move, and whether to carry an existing daily commitment. Never create
// a commitment just because an appointment exists.
export function calendarSlotPreview(s,candidate,prev=null,
  {scope='slot',anchor=null,window=defaultWindow,parallel=false}={}){
  const item=s.map.get(candidate.target),invalid=slotError(candidate);
  if(invalid)return invalid;
  if(prev?.google||candidate.google)return {error:'Google 日历为只读，不能在这里调整。'};
  if(!enabled(item))return {error:'请先选择可安排的任务或活动。'};
  if(prev&&prev.target!==item.id)return {error:'移动时段不能更换对象。'};
  const moving=prev&&prev.day!==candidate.day;
  if(!['slot','plan','all'].includes(scope)||!moving&&scope!=='slot')return {error:'请重新选择改期范围。'};
  const movePlan=scope!=='slot'&&item.kind==='task'&&dayMember(s,item.id,prev.day);
  if(scope==='plan'&&!movePlan)return {error:'原日期没有这项日计划，请只移动时段。'};
  if(movePlan&&s.busy?.target===item.id)return {error:'正在计时。移动日计划前请先结束计时，或仅移动此时段。'};
  const rest=scope==='all'?sameDaySlots(s,prev):[];
  if(rest.length+1+Number(movePlan)>60)return {error:'一次最多可调整 60 项，请缩小改期范围。'};
  const rows=[{original:prev,next:candidate},...rest.map(original=>({
    original,next:{target:item.id,day:candidate.day,time:original.time,minutes:original.minutes}
  }))];
  // Evaluate in the same order as the transaction. Each earlier move is
  // already present when validating later ones, including internal clashes.
  const occupiedDay=occupied(s).filter(x=>x.day===candidate.day&&x.id!==prev?.id);
  const overlaps=[];
  let duplicate=false;
  for(const row of rows){
    row.overlaps=slotOverlaps(occupiedDay,row.next);
    if(sameBooking(row.next,row,row.original))duplicate=true;
    for(const hit of row.overlaps)overlaps.push({...hit,from:row.next.time});
    occupiedDay.push({...row.next,id:row.original?.id||''});
  }
  const after=measureDay(occupiedDay);
  const {from,until}=scheduleRange(window,candidate.day,s.today,candidate.day===s.today?workspaceMinute(s):0);
  const capacity=from<until?measureWindow(occupiedDay,{start:from,end:until}):{free:0,longest:0};
  const unchanged=!!prev&&!moving&&prev.time===candidate.time&&prev.minutes===candidate.minutes;
  const alongside=!prev&&!duplicate&&overlaps.length>0&&!overlaps.some(({slot})=>slot.google||slot.target===item.id)&&
    (anchor?anchor.day===candidate.day&&anchor.time===candidate.time&&overlaps.some(({slot})=>slot.id===anchor.id):parallel===true);
  // Busy-only reads can use different IDs from the event list. Approval
  // covers the displayed external intervals, including each affected row.
  const key=JSON.stringify([item.id,candidate.day,scope,movePlan,
    rows.map(({original,next})=>[original?.id,original?.rev,next.time,next.minutes]),
    overlaps.map(({slot:x,from})=>[from,x.google?null:x.id,x.time,x.minutes,!!x.google])]);
  return {rows,overlaps,movePlan,duplicate,unchanged,parallel:alongside,key,after,capacity};
}

function commandsForPreview(plan,allowOverlap){
  if(plan.error)throw Error(plan.error);
  if(plan.unchanged)throw Error('时段没有变化。');
  if(plan.duplicate)throw Error('同一事项在该时间已有安排，请选择其他事项或时间。');
  if(plan.overlaps.length&&!plan.parallel&&allowOverlap!==true)throw Error('请先确认重叠安排或调整时间。');
  const actions=plan.rows.map(({next,original,overlaps})=>slotWrite(next,original,overlaps.length>0));
  if(plan.movePlan){
    const {next,original}=plan.rows[0];
    actions.push({op:'defer',id:next.target,from:original.day,to:next.day,moveSlots:false});
  }
  return actions;
}
export function calendarSlotCommands(s,candidate,prev=null,options={}){
  return commandsForPreview(calendarSlotPreview(s,candidate,prev,options),options.allowOverlap);
}
function preview(s,m,item,form,prev,result,checked){
  if(!item)return '<p class="pl-muted">选择任务或活动后可查看安排和冲突。</p>';
  if(result.error)return '<p class="pl-hot">'+e(result.error)+'</p>';
  const {overlaps,parallel,rows,movePlan}=result;
  const warnings=[];
  const p=s.map.get(item.parent);
  if(form.day<s.today||(form.day===s.today&&rows.some(({next})=>mins(next.time)<workspaceMinute(s))))
    warnings.push('所选开始时间已过，请确认是否补记。');
  if(item.start&&form.day<item.start)warnings.push('早于开始日期 '+item.start);
  if(item.due&&form.day>item.due)warnings.push('超过原期限 '+item.due);
  if(p?.kind==='project'&&p.due&&form.day>p.due)warnings.push('超过项目期限 '+p.due);
  if(m.deps.has(item.id))warnings.push('前置未完成：'+m.deps.get(item.id).join('、'));
  const moving=prev&&prev.day!==form.day;
  const dayEntries=s.commitments.filter(c=>c.active&&c.target===item.id&&c.unit==='day').map(c=>c.first).sort();
  const elsewhere=dayEntries.filter(d=>d!==form.day);
  const label=movePlan?(dayEntries.includes(form.day)?'当天计划合并到 ':'当天计划移至 ')+form.day:
    moving&&dayEntries.includes(prev.day)?'原日计划仍在 '+prev.day:
    elsewhere.length&&!dayEntries.includes(form.day)?'已有日计划 '+elsewhere.slice(-2).join('、'):'';
  const prior=prev?prev.day+' '+range(prev):'新增时段';
  const counts=rows.length>1?' · 共 '+rows.length+' 段':'';
  const note=movePlan?'周计划、已确认的原计划、截止日和状态不变。':'只改日程，日周计划、原计划、截止日和状态不变。';
  const free=windowPreviewLabel(s,form.day,result.capacity);
  const hits=google=>{
    const lines=overlaps.filter(x=>!!x.slot.google===google).map(({slot,minutes,from})=>'<p>'+
      (rows.length>1?from+' 与 ':'')+range(slot)+' · '+(slot.google?'Google 日历 · 只读':e(itemName(s,slot)))+' · 重叠 '+minutes+' 分钟</p>').join('');
    return lines?'<div '+(google?'data-google-overlap':'data-local-overlap')+'>'+lines+'</div>':'';
  };
  return `<div class="pl-diff"><div class="pl-muted">${prior}${counts}</div>
      <strong>${icon('arrow')} ${form.day} ${range(form)} · ${duration(form.minutes)}</strong>
      ${rows.length>1?'<p class="pl-other-moves">一并移动 · '+rows.slice(1).map(r=>range(r.next)).join('、')+'</p>':''}
      <div class="pl-time-summary pl-muted"><span>占用 ${duration(result.after.busy)}</span><span>${free}</span>${item.due?'<span>截止 '+e(item.due)+'</span>':''}</div>
    </div>
    ${result.duplicate?'<p class="pl-hot">同一事项在该时间已有安排，请选择其他事项或时间。</p>':''}
    ${overlaps.length?`<div class="pl-conflicts${parallel?' pl-alongside':''}"><strong>${parallel?'与以下时段并排':overlaps.length+' 处时间重叠'}</strong>
        ${hits(false)}${hits(true)}</div>`:
      checked==='loading'?'':'<p class="pl-clear">'+icon('check')+(checked==='live'?' 已检查本机和 Google 日历，没有冲突':' 本机时段无冲突')+'</p>'}
    ${warnings.map(label=>'<p class="pl-hot">'+e(label)+'</p>').join('')}
    ${result.unchanged?'<p class="pl-muted">调整日期、开始时间或时长后即可确认。</p>':''}
    <p class="pl-muted">${label?label+'。':''}${note}</p>`;
}

function windowPreviewLabel(s,date,capacity){
  if(date<s.today)return '这一天已结束';
  return (date===s.today?'从现在可排 ':'当天可排 ')+duration(capacity.free)+' · 最长空档 '+duration(capacity.longest);
}

function moveRange(s,prev){
  if(!prev)return '';
  const member=dayMember(s,prev.target,prev.day),rest=sameDaySlots(s,prev).length;
  if(!member&&!rest)return '';
  return `<label class="field pl-range-scope" hidden><span>改期范围</span>
    <select name="moveScope" disabled>
      ${option('slot','仅移动此时段','slot')}
      ${member?option('plan','此时段和当天计划','slot'):''}
      ${rest?option('all',(member?'当天全部时段和日计划':'当天全部时段')+' · '+(rest+1)+' 段','slot'):''}
    </select></label>`;
}

const includesDate=(layer,day)=>layer?.enabled&&(!layer.start||day>=layer.start)&&(!layer.end||day<layer.end);
const calendarNotes={
  loading:'正在检查 Google 日历忙闲…',failed:'Google 日历读取失败，仅检查本机安排。',
  hidden:'Google 日历已隐藏，仅检查本机安排。',off:'Google 日历未连接，仅检查本机安排。',
  unavailable:'所选日期未读取 Google 日历，仅检查本机安排。',demo:'仅检查本机演示日程。'
};

// Supplemental reads are scoped to this dialog and never request titles.
// A stale response cannot change a newer date, another preview or the grid.
export function calendarReader(app,s,v,refresh){
  let extra;
  function layerFor(day){
    if(!dateOK(day))return {mode:'invalid'};
    if(s.demo||s.example)return {mode:'demo'};
    const current=v.google;
    try{if(localStorage.getItem(calendarSetting(s))==='off')return {mode:'hidden'}}catch{}
    if(extra?.source===current&&includesDate(extra?.layer,day))return extra.layer;
    if(['off','hidden','failed'].includes(current?.mode)||includesDate(current,day))return current;
    if(!app.api)return {mode:'off'};
    const week=monday(day);
    if(extra?.week!==week||extra.source!==current){
      const pending=extra={week,source:current,layer:{mode:'loading'}};
      readCalendar(app,{date:day,google:current,gShowTitle:false},s).then(layer=>{
        if(extra!==pending||app.v!==v)return;
        pending.layer=layer;
        refresh(day);
      });
    }
    return extra.layer;
  }
  function get(day){
    const layer=layerFor(day);
    const mode=includesDate(layer,day)?'live':layer?.mode==='live'?'unavailable':layer?.mode||'off';
    return {mode,google:mode==='live'?layer:null};
  }
  async function recheck(day){
    const source=v.google,prior=extra;
    const layer=await readCalendar(app,{date:day,gReload:true,gShowTitle:false},s);
    if(app.v!==v||v.google!==source||extra!==prior)return false;
    if(!includesDate(layer,day)||!Array.isArray(layer.events))
      throw Error('Google 日历暂时无法复查，未保存。请稍后重试。');
    // Reuse this reading in the open form, without replacing the titled
    // calendar in the background or changing a user's selected date.
    extra={week:monday(day),source,layer};
    return true;
  }
  return {get,recheck};
}

// All calendar entry points resolve the current IDs and share this preview.
export function openCalendarSlot(app,{item,prev,anchor,date,at,length,preselect}={}){
  const {v,s}=app;
  const id=x=>typeof x==='string'?x:x?.id;
  const resolve=x=>localSlots(s).find(slot=>slot.id===id(x));
  const current=item?s.map.get(id(item)):null,original=prev?resolve(prev):null,other=anchor?resolve(anchor):null;
  if((item&&!enabled(current))||(preselect&&!enabled(s.map.get(preselect)))||(prev&&!original)||(anchor&&!other))
    throw Error('安排对象或时段已变化，请重新选择。');
  const view=plannerContext(s,v.google);
  return editSlot(app,view,v,calendarModel(s,v),{
    item:current,prev:original,anchor:other,date:date??original?.day??other?.day??v.date,
    at:Number.isInteger(at)?time(at):at??other?.time,length,preselect
  });
}

function editSlot(app,s,v,m,{item=null,prev=null,anchor=null,date=prev?.day||v.date,at=null,length=null,preselect=''}={}){
  const current=prev?s.map.get(prev.target):item;
  const another='<button type="button" class="btn text pl-parallel" data-plan="parallel">'+icon('plus',14)+'同时间再安排</button>';
  const alongside=()=>editSlot(app,s,v,m,{date:prev.day,at:prev.time,anchor:prev});
  const remove=()=>app.editor.confirm('移除这个时间块？',
    '<p>'+e(itemName(s,prev))+'</p><p class="pl-muted">'+prev.day+' '+range(prev)+' · 任务、期限和日周承诺都会保留。</p>',
    ()=>{commitVersion(app,s);return app.execute([{op:'slot',id:prev.id,rev:prev.rev,remove:true}],s.version)},'确认移除');
  if(prev&&!enabled(current)){
    const body=`<p>${e(itemName(s,prev))} · ${e(current?.archived?'已归档':names[current?.state])}</p>
       <p>${prev.day} ${range(prev)}</p><p class="pl-muted">该项已经结束，可保留历史时段或只撤下安排。</p>
       <div class="pl-bar">${another}<button type="button" data-plan="remove" class="btn outline">移除此时段</button></div>`;
    app.editor.show('查看时段',body);
    document.querySelector('#modal [data-plan="parallel"]').onclick=alongside;
    document.querySelector('#modal [data-plan="remove"]').onclick=remove;
    return;
  }
  const choices=current?[]:s.items.filter(i=>enabled(i)&&i.id!==anchor?.target).sort((a,b)=>Number(b.kind==='task')-Number(a.kind==='task'));
  if(!current&&!choices.length){
    app.editor.show('安排时段','<p>还没有可以排期的任务或活动。</p><button class="btn primary" type="button" data-plan="create">新建任务</button>');
    document.querySelector('#modal [data-plan="create"]').onclick=()=>app.editor.action('create','task');
    return;
  }
  const base=app.s;
  function bookingMinutes(item,day){
    if(!workMinutes(item)||!dateOK(day))return 30;
    const daily=calendarSpan(v)==='day',week=monday(day);
    const coverage=m.capacity?.coverage?.get(item.id);
    let remaining;
    if(coverage&&(daily?day===v.date:week===m.first))remaining=coverage.remaining;
    else{
      const reserved=localSlots(s).filter(row=>row.target===item.id&&(daily?row.day===day:monday(row.day)===week));
      remaining=reserveCoverage(reserved,{estimate:workMinutes(item),today:s.today,minute:workspaceMinute(s)}).remaining;
    }
    return remaining>0&&remaining<=1440?remaining:30;
  }
  const minutes=length??prev?.minutes??bookingMinutes(current||s.map.get(preselect),date);
  const explicit=Number.isInteger(at)?time(at):at||prev?.time;
  let automatic=!explicit,chosenLength=length!=null||!!prev;
  const caption=prev?'移动或调整时段':anchor?'同时间再安排':'安排时段';
  const formHTML=`<div class="pl-editor">
      ${anchor?`<div class="pl-anchor">保留原安排 <strong>${e(itemName(s,anchor))}</strong> · ${fmt(anchor.day)} ${range(anchor)}</div>`:''}
      ${current?`<div class="pl-item-summary"><div><strong>${e(current.title)}</strong><p class="pl-muted">${e(owner(s,current))}${!prev&&!estimate(current)&&!chosenLength?' · 暂按 30 分钟预览':''}</p></div>${prev?another:''}</div>`:
        `<label class="field"><span>安排对象</span><select name="target" required>${option('','请选择任务或活动',preselect)+choices.map(t=>option(t.id,labels[t.kind]+' · '+t.title+(t.parent?' / '+owner(s,t):''),preselect)).join('')}</select></label>`}
      <div class="pl-day-scope">${digits('day','日期',date,'date','min="1900-01-01" max="2199-12-31"')}${moveRange(s,prev)}</div>
      <div class="pl-pair">${digits('time','开始时间',explicit||'','time')}${digits('minutes','时长（分钟）',minutes,'number','min="1" max="1440" step="1"')}</div>
      <div class="pl-bar">
        ${[30,60,90].map(n=>`<button type="button" data-plan="length" data-value="${n}" class="btn outline small-btn">${n} 分</button>`).join('')}
        <button type="button" data-plan="gap" class="btn text pl-right">${icon('clock')}找空档</button>
      </div>
      <p class="pl-muted pl-gap-status" role="status"></p>
      <p class="pl-muted pl-google-check" role="status" hidden></p>
      <div class="pl-preview" aria-live="polite" data-schedule-preview></div>
      <label class="checklabel pl-allow" hidden><input name="overlap" type="checkbox"><span></span></label>
      ${prev?'<button type="button" data-plan="remove" class="btn text danger">移除此时段</button>':''}
    </div>`;
  let shown,submitting=false;
  app.editor.show(caption,formHTML,async()=>{
    if(submitting)return false;
    commitVersion(app,s);
    const initial=read(),{candidate,key,mode}=initial,allowed=overlap.checked;
    const changed=()=>{
      update();
      throw Error('日历忙闲或时段已有变化，请检查最新预览后再确认。');
    };
    if(!key||key!==shown||mode==='loading')changed();
    submitting=true;
    try{
      let plan=initial.plan;
      if(mode==='live'){
        status.hidden=false;
        status.textContent='正在复查 Google 日历忙闲…';
        q('.pl-clear')?.remove();
        const checked=await calendar.recheck(candidate.day);
        if(!activeForm())return false;
        commitVersion(app,s);
        const latest=read();
        if(!checked||key!==shown||key!==latest.key||allowed!==overlap.checked)changed();
        plan=latest.plan;
      }
      await app.execute(commandsForPreview(plan,allowed),s.version);
    }
    finally{submitting=false}
    if(app.v===v&&v.name==='calendar'&&v.date!==candidate.day){
      v.date=candidate.day;
      try{await app.refresh()}catch{app.toast('时段已保存。请刷新日程查看结果。')}
    }
  },prev?'确认调整':'确认安排');
  const form=document.querySelector('#modal #editor'),q=sel=>form.querySelector(sel);
  const input=k=>form.elements.namedItem(k);
  const scope=input('moveScope'),gap=q('.pl-gap-status'),status=q('.pl-google-check');
  const overlap=input('overlap'),submit=q('[type=submit]'),picker=q('[data-plan=gap]');
  const approval=q('.pl-allow');
  q('.modal-foot').prepend(approval);
  const activeForm=()=>app.v===v&&form.isConnected&&form.closest('dialog')?.open;
  const calendar=calendarReader(app,base,v,day=>{
    if(activeForm()&&dateOK(input('day').value)&&monday(input('day').value)===monday(day))update(automatic);
  });
  function read(recommend=false){
    const day=input('day').value,minutes=input('minutes').valueAsNumber;
    if(scope){
      const visible=dateOK(day)&&day!==prev.day;
      scope.disabled=!visible;
      scope.closest('label').hidden=!visible;
      if(!visible)scope.value='slot';
    }
    const {mode,google}=calendar.get(day);
    const context=plannerContext(base,google);
    const window=windowOf(v,s);
    const range=scheduleRange(window,day,s.today,day===s.today?workspaceMinute(s):0);
    const slots=occupied(context).filter(x=>x.day===day&&x.id!==prev?.id);
    if(scope?.value==='all')slots.push(...sameDaySlots(s,prev).map(row=>({...row,day})));
    const best=mode!=='loading'&&dateOK(day)?suggestStart({...range,minutes,slots}):null;
    if(recommend&&automatic)input('time').value=best==null?'':time(best);
    const candidate={target:current?.id||input('target')?.value,day,minutes,time:input('time').value};
    const plan=calendarSlotPreview(context,candidate,prev,{
      scope:scope?.value||'slot',window,anchor,parallel:!prev&&!current
    });
    const key=plan.key&&mode+':'+plan.key;
    return {context,candidate,mode,plan,key,slots,range,best,window};
  }
  function update(recommend=false,requested=false){
    const {context,candidate,mode,plan,key,slots,range,best,window}=read(recommend);
    const {day,minutes}=candidate,selected=s.map.get(candidate.target);
    const loading=mode==='loading',conflicts=!!plan.overlaps?.length;
    renderSchedulePicker(input('time'),q('.pl-bar'),{
      slots,minutes,...range,omit:prev?.day===day&&prev.minutes===minutes?prev.time:null
    });
    picker.disabled=loading||!dateOK(day);
    gap.textContent=requested&&best!=null?'已找到当日 '+windowText(window)+' 的可用空档，请确认。':
      !loading&&dateOK(day)&&best==null&&minutes>0&&minutes<=1440?
        '没有尚未开始的连续空档。可缩短时长、换日或手动选时。':
        '找空档仅查所选日 '+windowText(window)+'，跳过已过去的时间。';
    status.hidden=mode==='live'||mode==='invalid';
    status.textContent=calendarNotes[mode]||'';
    q('.pl-preview').innerHTML=preview(context,m,selected,candidate,prev,plan,mode);
    if(!key||key!==shown)overlap.checked=false;
    shown=key;
    const needsConsent=conflicts&&!plan.parallel&&!plan.duplicate;
    approval.hidden=!needsConsent;
    approval.querySelector('span').textContent='允许 '+(plan.overlaps?.length||0)+' 处重叠'+
      (plan.overlaps?.some(({slot})=>slot.google)?'，含 Google 只读忙时':'');
    overlap.disabled=!needsConsent;
    overlap.required=needsConsent;
    submit.textContent=plan.parallel?'确认并排':prev?'确认调整':'确认安排';
    submit.disabled=!!(submitting||loading||plan.duplicate||plan.error||plan.unchanged||needsConsent&&!overlap.checked);
  }
  form.oninput=event=>{
    const {name}=event.target;
    if(name==='minutes')chosenLength=true;
    if(name==='time')automatic=false;
    if(!chosenLength&&(name==='target'||name==='day')){
      input('minutes').value=bookingMinutes(current||s.map.get(input('target')?.value),input('day').value);
    }
    update(name!=='overlap');
  };
  form.onchange=()=>update();
  form.addEventListener('desk:submit-end',()=>{
    if(!activeForm())return;
    update();
    if(!q('.form-error')?.hidden)q('.pl-clear')?.remove();
  });
  q('.pl-editor').addEventListener('desk:calendar',()=>update(automatic));
  form.querySelectorAll('[data-plan="length"]').forEach(b=>b.onclick=()=>{
    chosenLength=true;
    input('minutes').value=b.dataset.value;
    update(true);
  });
  picker.onclick=()=>{
    const {best}=read();
    if(best!=null){automatic=true;input('time').value=time(best)}
    update(false,true);
  };
  if(prev){
    q('[data-plan="parallel"]').onclick=alongside;
    q('[data-plan="remove"]').onclick=remove;
  }
  update(true);
}


// The last booking or working window can end while free time is unchanged.
// Keep the search, draft hours, active drag and list position intact.
function refreshPoolCards(root,s,v,m){
  const results=root.querySelector('.pl-results');
  if(!results||!root.isConnected)return;
  const list=results.querySelector('.pl-cards'),scroll=list.scrollTop,focus=document.activeElement;
  const keep=results.contains(focus)&&focus.dataset.plTask;
  results.innerHTML=taskCards(s,v,m);
  results.querySelector('.pl-cards').scrollTop=scroll;
  if(keep)results.querySelector(`[data-plan="${focus.dataset.plan}"][data-pl-task="${CSS.escape(keep)}"]`)?.focus({preventScroll:true});
}
function updateCapacity(root,s,m,minute,v){
  if(minute===m.capacity.minute)return;
  const prior=m.capacity,find=sel=>root.querySelector(sel);
  const c=plannerCapacity(s,m,minute,prior.scope==='day'?prior.first:null);
  find('.pl-cap-now').textContent=time(minute);
  m.capacity=c;
  if(prior.review.length!==c.review.length){
    const button=find('.pl-cap-review');
    button.hidden=!c.review.length;
    button.textContent=c.review.length+' 项需复查';
    find('.pl-scope option[value="review"]').textContent='需复查 · '+c.review.length;
  }
  if(c.split.length!==prior.split.length||splitWarning(c)!==splitWarning(prior)||
     c.allTasks.some(t=>c.coverage.get(t.id).review!==prior.coverage.get(t.id).review)){
    const refresh=()=>refreshPoolCards(root,s,v,m);
    if(root.classList.contains('pl-dragging'))root.addEventListener('planner:dragend',refresh,{once:true});
    else refresh();
  }
  if(c.free===prior.free&&c.windowEnded===prior.windowEnded)return;
  find('.pl-cap-free b').textContent=duration(c.free);
  const folded=find('.pl-fold-summary');
  if(folded)folded.textContent='可排 '+duration(c.free);
  find('.pl-cap-gap').textContent=gapText(c);
  find('.pl-cap-split').textContent=splitText(c);
  const balance=find('.pl-cap-balance');
  if(balance){
    find('.pl-load-meter').outerHTML=loadMeter(c);
    balance.classList.toggle('pl-hot',c.balance<0);
    balance.innerHTML=balanceText(c);
  }
  const day=find('[data-pl-day="'+s.today+'"]');
  if(day){
    const {text,caption}=dayReading(s,m.lookup.get(s.today),c);
    day.title=caption;day.setAttribute('aria-label',caption);
    day.querySelector('small').textContent=text;
  }
}

// Use the rendered scale for hit areas, never for occupancy or saved times.
// A small title can extend past the true stripe, including upwards at midnight.
function plannerLabels(s,timeline,m){
  const columns=[...timeline.querySelectorAll('[data-pl-col]')].map(col=>({
    col,blocks:m.lookup.get(col.dataset.plCol).blocks,nodes:[...col.querySelectorAll('.pl-block')]
  }));
  return (hour,compact)=>{
    for(const column of columns){
      const {col,blocks,nodes}=column,pixels=col.clientWidth;
      if(!pixels||column.hour===hour&&column.pixels===pixels)continue;
      column.hour=hour;column.pixels=pixels;
      const minHeight=Math.min(20,hour/2);
      const labels=layoutTimedLabels(blocks,{start:m.start,end:m.end,hour,minHeight,
        preferredHeight:compact?minHeight:32});
      for(const group of col.querySelectorAll('.pl-packed'))group.remove();
      labels.forEach((b,i)=>{
        const node=nodes[i],extended=b.top<b.start||b.bottom>b.end;
        node.hidden=false;
        node.toggleAttribute('data-pl-shared',b.width>1);
        node.toggleAttribute('data-pl-tight',pixels/b.width<48);
        node.toggleAttribute('data-pl-extended',extended);
        node.style.cssText=plannerRect(m,b);
        if(extended){
          node.style.setProperty('--pl-mark-top',(b.start-b.top)*hour/60+'px');
          node.style.setProperty('--pl-mark-height',(b.end-b.start)*hour/60+'px');
        }
      });
      // Below one readable character per lane, show the first name and
      // remaining count. No appointment, edit target or time is discarded.
      for(const group of crowdedLabelGroups(labels,pixels)){
        const {first,last}=group,slot=labels[first],name=itemName(s,slot.x);
        for(let i=first;i<=last;i++)nodes[i].hidden=true;
        const button=document.createElement('button');
        button.type='button';button.className='pl-block pl-packed';
        button.dataset.plan='packed';button.dataset.plPacked=col.dataset.plCol;
        button.dataset.plMinute=slot.start;
        button.dataset.plTone=nodes[first].dataset.plTone;
        button.style.cssText=plannerRect(m,group);
        button.title=button.ariaLabel=name+' 等 '+(last-first+1)+' 段，查看当天日程';
        button.innerHTML=`<strong>${e(name)}</strong><b>+${last-first}</b>`;
        col.append(button);
      }
    }
  };
}

// The scroll position belongs to a minute of the selected week. Retaining a
// pixel offset would change that minute when switching density or opening a
// panel, and repeated resizes would compound rounding errors.
function bindPlannerTimeline(app,root,timeline,m){
  const {s,v}=app,box=timeline.closest('.pl-gridbox');
  const density=root.querySelector('[data-pl-density]');
  const heading=box.querySelector('.pl-gridhead'),allDay=box.querySelector('.pl-all-days');
  const hours=(m.end-m.start)/60;
  const placeLabels=plannerLabels(s,timeline,m);
  // An isolated midnight entry should not push every daytime task below the
  // fold. Include an earlier or later window when the user selected one.
  function firstAppointment(days){
    const from=Math.min(7*60,m.window.start),until=Math.max(21*60,m.window.end);
    let first,daytime;
    for(const day of days)for(const {start} of day.blocks){
      if(first==null||start<first)first=start;
      if(start>=from&&start<until&&(daytime==null||start<daytime))daytime=start;
    }
    return daytime??first??m.window.start;
  }
  const weekStart=firstAppointment(m.days),dayStart=firstAppointment([m.lookup.get(v.date)]);
  let hour,applied,frame;
  function remember(){
    if(!root.isConnected||!hour||timeline.scrollTop===applied)return;
    applied=timeline.scrollTop;
    v.planScroll={week:m.first,minute:m.start+applied*60/hour};
  }
  function fit(){
    if(!root.isConnected)return dispose();
    remember();
    // Both resize handles should start outside the drag auto-scroll zone.
    const narrow=box.clientWidth<=560,edge=narrow?9:28;
    const top=timeline.getBoundingClientRect().top+window.scrollY;
    // A short window may need to scroll the page down to the time grid. In
    // compact mode keep all nine working hours visible together in that grid.
    const compact=density.value==='compact',minHour=39;
    const viewport=Math.max(compact?9*minHour+2*edge:320,Math.round(window.innerHeight-top)-(narrow?37:49));
    hour=compact?Math.min(112,Math.floor((viewport-2*edge)/9)):120;
    const initial=compact?m.window.start:narrow||viewMode(v)==='day'?dayStart:weekStart;
    const minute=v.planScroll?.week===m.first?v.planScroll.minute:null;
    const y=minute==null?(initial-m.start)*hour/60-edge:(minute-m.start)*hour/60;
    box.style.setProperty('--pl-scroll',Math.min(viewport,hour*hours)+'px');
    box.style.setProperty('--pl-hour',hour+'px');
    placeLabels(hour,compact);
    timeline.scrollTop=Math.round(y);
    applied=timeline.scrollTop;
    const gutter=timeline.offsetWidth-timeline.clientWidth+'px';
    heading.style.marginRight=gutter;
    if(allDay)allDay.style.marginRight=gutter;
  }
  function schedule(){
    if(!root.isConnected)return dispose();
    if(!frame)frame=requestAnimationFrame(()=>{frame=null;fit()});
  }
  function dispose(){
    observer.disconnect();
    if(frame)cancelAnimationFrame(frame);
    window.removeEventListener('resize',schedule);
  }
  const observer=new ResizeObserver(schedule);
  for(const el of (root.closest('main')||root).querySelectorAll(
    '.cal-toolbar,.cal-periods,.gc-band,.gc-demo,.pl-weektitle,.pl-picking,.pl-layout > :not(.pl-week),.pl-week > :not(.pl-gridbox,.pl-agenda),.pl-gridhead,.pl-all-days'
  ))observer.observe(el);
  window.addEventListener('resize',schedule);
  timeline.onscroll=remember;
  density.onchange=()=>{
    v.calendarDensity=root.dataset.planDensity=density.value;
    fit();
    if(!saveCalendarDensity(s,density.value))app.toast('已切换周视图密度，浏览器未能保存偏好。');
  };
  fit();
}

// One binding per mounted root. The application replaces this subtree on every
// snapshot; no handlers are attached to document or to the global drag target.
const bound=new WeakSet();
export function bindPlanner(app,desk){
  const root=desk.querySelector('[data-plan-root]');
  if(!root||bound.has(root))return;
  bound.add(root);
  const {v}=app,s=plannerContext(app.s,v.google),m=weekView(s,v),find=sel=>root.querySelector(sel);
  const refs=new Map(localSlots(s).map(r=>[r.id,r]));
  const results=find('.pl-results'),timeline=find('.pl-panel-scroll'),grid=find('.pl-grid');
  const query=find('.pl-query input'),scope=find('.pl-scope'),pool=find('.pl-pool');
  const layout=find('.pl-layout'),toggle=find('[data-plan="drawer"]'),veil=find('.pl-drawer-veil');
  const rerender=()=>app.refresh().catch(err=>app.toast(err.message));
  const redraw=()=>app.render();
  const list=find('.pl-list');
  let compact=false;
  function drawerOpen(open,restore=false){
    if(!pool)return;
    v.planFolded=!open;
    pool.hidden=!open;
    layout.classList.toggle('pl-folded',!open);
    toggle.setAttribute('aria-expanded',String(open));
    toggle.title=(open?'收起':'展开')+'任务栏';
    find('.pl-fold-summary').hidden=open;
    veil.hidden=!compact||!open;
    if(restore)toggle.focus({preventScroll:true});
  }
  function fitPanel(){
    if(!root.isConnected)return;
    const narrow=root.clientWidth<=850;
    if(pool&&(narrow!==v.planCompact||v.planFolded===undefined)){
      const changed=v.planCompact!==undefined&&v.planCompact!==narrow;
      compact=v.planCompact=narrow;
      root.classList.toggle('pl-compact',compact);
      if(changed||v.planFolded===undefined)drawerOpen(!narrow&&!v.planPick);
    }
    const remaining=el=>window.innerHeight-el.getBoundingClientRect().top-window.scrollY-16;
    root.style.setProperty('--pl-panel-height',Math.max(narrow?410:220,remaining(layout))+'px');
    if(list)list.style.setProperty('--pl-list-height',Math.max(180,remaining(list))+'px');
  }
  const renderPool=()=>{results.innerHTML=taskCards(s,v,m)};
  const filterTasks=key=>{
    drawerOpen(true);
    v.planQuery=query.value='';
    scope.value=key;scope.onchange();scope.focus({preventScroll:true});
  };
  // Point to an actual free interval for the selected day. The suggestion
  // opens the same preview as tapping the grid and never reserves anything.
  function showGap(locate=false){
    const hint=find('.pl-picked-hint'),previous=find('.pl-suggested-gap');
    if(!hint||!v.planPick)return previous?.remove();
    if(!grid){hint.textContent='点日期旁的安排时段';return}
    const col=find('.pl-day-column.pl-focus'),day=v.date,minutes=v.planPickLength;
    const loading=v.google?.mode==='loading';
    const start=loading?null:suggestStart({
      ...scheduleRange(m.window,day,s.today,workspaceMinute(s)),day,minutes,slots:occupied(s)
    });
    if(!col||start==null){
      previous?.remove();
      hint.textContent=loading?'正在检查日历':'当天无整段，可换日或缩短时长';
      return;
    }
    const label=time(start)+' 可排';
    hint.textContent=label+'，也可另选';
    const button=previous||document.createElement('button');
    button.type='button';button.className='pl-suggested-gap';
    button.dataset.plan='pick-gap';button.dataset.plMinute=start;button.dataset.plOn=day;
    button.setAttribute('aria-label',button.title=fmt(day)+' '+time(start)+'–'+time(start+minutes)+' 预览安排');
    button.innerHTML='<span>'+label+'</span>';
    button.style.top=(start-m.start)*100/(m.end-m.start)+'%';
    button.style.height=minutes*100/(m.end-m.start)+'%';
    if(!previous)col.append(button);
    if(locate)requestAnimationFrame(()=>{
      if(!button.isConnected)return;
      // A short phone can expose only the top of an otherwise tall grid.
      // Keep the selection and the start of its free slot on screen together.
      const bar=find('.pl-picking');
      if(window.innerHeight-timeline.getBoundingClientRect().top<160)
        bar.scrollIntoView({block:'start'});
      const rect=button.getBoundingClientRect(),frame=timeline.getBoundingClientRect();
      const visible=Math.max(0,Math.min(frame.bottom,window.innerHeight)-frame.top);
      if(rect.top<frame.top||rect.bottom>frame.top+visible){
        timeline.scrollTop+=rect.top-frame.top-Math.max(0,Math.min((visible-rect.height)/2,60));
      }
      if(button.getBoundingClientRect().top>=window.innerHeight-32)
        button.scrollIntoView({block:'center',inline:'nearest'});
    });
  }
  const choose=task=>{
    const bar=find('.pl-picking');
    if(!bar)return;
    const item=task&&s.map.get(task.dataset.plTask);
    if(!enabled(item)){
      delete v.planPick;delete v.planPickLength;bar.hidden=true;showGap();return;
    }
    v.planPick=item.id;v.planPickLength=Number(task.dataset.plMinutes)||30;
    bar.hidden=false;
    find('.pl-picked-name').textContent=item.title;
    find('.pl-picked-name').title=item.title;
    find('.pl-picked-time').textContent=duration(v.planPickLength);
    drawerOpen(false);
    showGap(true);
    if(grid)timeline.focus({preventScroll:true});
    else find('[data-plan=pick-direct]').focus({preventScroll:true});
    bar.scrollIntoView({block:'nearest'});
  };
  if(pool){
    compact=root.clientWidth<=850;
    root.classList.toggle('pl-compact',compact);
    if(v.planPick&&!enabled(s.map.get(v.planPick)))choose(null);
    drawerOpen(!v.planPick&&!(v.planFolded??compact));
    v.planCompact=compact;
    query.oninput=()=>{v.planQuery=query.value;v.planLimit=36;renderPool()};
    scope.onchange=()=>{v.planScope=scope.value;v.planLimit=36;renderPool()};
    root.onkeydown=event=>{
      if(event.key!=='Escape'||event.defaultPrevented)return;
      if(compact&&!pool.hidden){event.preventDefault();drawerOpen(false,true)}
      else if(v.planPick){event.preventDefault();choose(null);drawerOpen(true,true)}
    };
  }
  const resize=new ResizeObserver(fitPanel);
  for(const el of [root,find('.pl-weektitle'),desk.querySelector('.cal-context'),desk.querySelector('.cal-toolbar')])if(el)resize.observe(el);
  const life=new MutationObserver(()=>{
    if(!root.isConnected){resize.disconnect();life.disconnect();window.removeEventListener('resize',fitPanel)}
  });
  life.observe(desk,{childList:true});
  window.addEventListener('resize',fitPanel);
  fitPanel();
  if(timeline)bindPlannerTimeline(app,root,timeline,m);
  if(v.planPick)showGap(true);
  const live=pool&&m.capacity?.period==='current';
  let lastMinute;
  if(grid||live)followClock(grid||root,s,m,live?minute=>{
    updateCapacity(root,s,m,minute,v);
    if(lastMinute!==undefined&&lastMinute!==minute&&v.planPick&&v.date===s.today)showGap();
    lastMinute=minute;
  }:null);
  find('[data-pl-color]').onchange=ev=>{v.planColor=ev.target.value;redraw()};
  const windowForm=find('.pl-window-form');
  const applyWindow=value=>{
    v.planWindow=value??defaultWindow;
    v.planWindowDraft=null;v.planWindowOpen=false;v.planScroll=null;
    v.applyingWindow=true;
    const saved=saveScheduleWindow(s,value);
    delete v.applyingWindow;
    if(!saved)app.toast('已在当前页应用，浏览器无法保存可用时间偏好。');
    else delete v.planWindow;
    redraw();
  };
  if(windowForm){
    const draft=()=>Object.fromEntries(new FormData(windowForm));
    const status=windowForm.querySelector('[role=status]'),hint=status.textContent;
    function readWindow({from,until,step}){
      if(!validTime(from)||!validTime(until))return null;
      const start=mins(from),end=mins(until)||1440;
      return start<end?{start,end,step:Number(step)}:null;
    }
    windowForm.oninput=windowForm.onchange=()=>{
      v.planWindowDraft=draft();
      if(status.classList.contains('pl-hot')&&readWindow(v.planWindowDraft)){
        status.classList.remove('pl-hot');
        status.textContent=hint;
      }
    };
    windowForm.onsubmit=ev=>{
      ev.preventDefault();
      const value=readWindow(draft());
      if(!value){
        status.classList.add('pl-hot');
        status.textContent='结束时间应晚于开始时间。跨日时请以 00:00 作为当天结束。';
        return;
      }
      applyWindow(value);
    };
  }
  const point=(event,col,offset=0,last=null,origin=0)=>{
    const box=col.getBoundingClientRect();
    const raw=m.start+(event.clientY-box.top)*(m.end-m.start)/box.height-offset;
    const grain=scheduleStep(m.window,event.altKey);
    return Math.max(m.start,Math.min(last??m.end-(origin?1:grain),origin+Math.round((raw-origin)/grain)*grain));
  };
  const selectDate=date=>{v.date=date;return rerender()};
  function createAt(date,at){
    const item=s.map.get(v.planPick),length=v.planPickLength;
    if(item)choose(null);
    openCalendarSlot(app,{item,date,at,length});
  }
  root.onclick=ev=>{
    const btn=ev.target.closest('[data-plan]');if(!btn)return;
    const action=btn.dataset.plan;
    if(action==='advice'){
      const target=v.planPick||find('.pl-card[data-pl-task]')?.dataset.plTask;
      return import('./planning-advice.js').then(({openPlanningAdvice})=>{
        if(app.v===v&&btn.isConnected&&!document.querySelector('#modal[open]'))openPlanningAdvice(app,target);
      }).catch(err=>app.toast(err.message));
    }
    if(action==='capture')return openCalendarSlot(app,{item:btn.dataset.plTask,date:btn.dataset.plOn||v.date,length:Number(btn.dataset.plMinutes)||undefined});
    if(action==='pick-task')return choose(btn);
    if(action==='cancel-pick'){choose(null);drawerOpen(true,true);return}
    if(action==='pick-direct')return createAt(v.date);
    if(action==='pick-gap')return createAt(btn.dataset.plOn,Number(btn.dataset.plMinute));
    if(action==='edit')return openCalendarSlot(app,{prev:btn.dataset.plId});
    if(action==='new')return createAt(btn.dataset.plOn||v.date);
    if(action==='create')return app.editor.action('create','task');
    if(action==='place'){
      const col=btn.closest('[data-pl-col]');
      return createAt(col.dataset.plCol,ev.detail?point(ev,col):undefined);
    }
    if(action==='range'){v.planAllDay=!v.planAllDay;redraw()}
    if(action==='window'){v.planWindowOpen=!v.planWindowOpen;redraw()}
    if(action==='window-reset')return applyWindow(null);
    if(action==='drawer')drawerOpen(v.planFolded);
    if(action==='close-pool')drawerOpen(false,true);
    if(action==='dock'){
      const left=v.planLeft=!root.classList.contains('pl-left');
      root.classList.toggle('pl-left',left);btn.setAttribute('aria-pressed',String(left));
      btn.title=left?'将任务栏移到右侧':'将任务栏移到左侧';
      btn.setAttribute('aria-label',btn.title);drawerOpen(true);
      try{localStorage.setItem(drawerKey(s),left?'left':'right')}catch{app.toast('本次已换边，浏览器未能保存偏好。')}
    }
    if(action==='week-pool')filterTasks('planned');
    if(action==='pool-tab')filterTasks(btn.dataset.plScope);
    if(action==='packed'){
      const single=viewMode(v)==='day'||grid.clientWidth<=560;
      v.date=btn.dataset.plPacked;
      v.planScroll={week:m.first,minute:Math.max(m.start,Number(btn.dataset.plMinute)-15)};
      if(single){v.planMode='agenda';v.calendarList=true;v.locateAgenda=true}
      else{v.planMode=v.planSpan='day';v.planScope='planned'}
      redraw();
      if(!single)desk.querySelector('.pl-panel-scroll')?.focus({preventScroll:true});
    }
    if(action==='date')selectDate(btn.dataset.plDay);
    if(action==='conflicts'){v.planConflicts=!v.planConflicts;redraw()}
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
  if(list){
    const key=calendarSpan(v)==='day'?v.date:m.first;
    const day=list.querySelector('[data-pl-agenda="'+v.date+'"]');
    // Scroll just the list. Jumping the entire document hides the calendar
    // controls on weekends and shifts focus away from the selected view.
    if(day&&(v.locateAgenda||v.agendaScroll?.key!==key)){
      list.scrollTop=day.getBoundingClientRect().top-list.getBoundingClientRect().top;
    }else list.scrollTop=v.agendaScroll?.top??0;
    delete v.locateAgenda;
    const remember=()=>{if(list.isConnected)v.agendaScroll={key,top:list.scrollTop}};
    list.onscroll=remember;remember();
  }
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
  const finish=()=>{
    if(!drag)return;
    drag=null;ghost.remove();highlight(null);root.classList.remove('pl-dragging');
    root.dispatchEvent(new Event('planner:dragend'));
  };
  root.ondragstart=e=>{
    const from=e.target.closest('[data-pl-id][draggable=true],[data-pl-task]');
    if(!from||!e.dataTransfer)return;
    const prev=refs.get(from.dataset.plId),item=s.map.get(prev?.target||from.dataset.plTask);
    if(!enabled(item)){e.preventDefault();return}
    const length=prev?.minutes||Number(from.dataset.plMinutes)||estimate(item)||30;
    const rect=grid?.getBoundingClientRect();
    const offset=prev&&rect&&from.classList.contains('pl-block')?
      m.start+(e.clientY-rect.top)*(m.end-m.start)/rect.height-mins(prev.time):0;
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
    const start=point(e,col,d.offset,d.prev?m.end-1:null,d.prev?mins(d.prev.time):0);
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
    // A calendar read or a date rollover can arrive while the pointer still
    // owns the old grid. Use the drop target's date and the newest busy times.
    if(app.v!==v||app.s.workspace!==s.workspace||app.s.version!==s.version){
      app.toast('工作区刚刚有变更，请按最新日程重新拖动。');return;
    }
    const latest=plannerContext(app.s,v.google);
    const section=!d.resize&&e.target.closest('[data-pl-day],[data-pl-agenda]');
    if(section){
      const date=section.dataset.plDay||section.dataset.plAgenda;
      if(!m.lookup.has(date))return;
      editSlot(app,latest,v,m,{item:d.item,prev:d.prev,date,at:d.prev?.time,length:d.length});
      return;
    }
    const span=col&&placement(e,col,d);
    if(!span)return;
    const date=col.dataset.plCol;
    editSlot(app,latest,v,m,{item:d.item,prev:d.prev,date,at:time(span.start),length:span.end-span.start});
  };
}

// Keep the line visible on occupied slots without striking through their text.
// Bound the gaps by each label's clipped box, including side-by-side bookings.
function clockLine(col,y){
  const gaps=[],edge=col.getBoundingClientRect().left+col.clientLeft;
  const range=document.createRange();
  for(const block of col.querySelectorAll('.wg-event,.pl-block')){
    const b=block.getBoundingClientRect();
    if(y<b.top||y>b.bottom)continue;
    for(const label of block.querySelectorAll('strong,time,small,.pl-slot-name,.pl-packed b,.wg-owner,.wg-note,.wg-edit')){
      const box=label.getBoundingClientRect();
      if(y<box.top-1||y>box.bottom+1||!box.width)continue;
      range.selectNodeContents(label);
      const text=range.getBoundingClientRect();
      gaps.push([Math.max(box.left,text.left)-edge-3,Math.min(box.right,text.right)+3-edge]);
    }
  }
  if(!gaps.length)return '';
  const ink='var(--calendar-now)',stops=[];
  let from=0;
  for(const [left,right] of gaps.sort((a,b)=>a[0]-b[0])){
    if(left>from)stops.push(ink+' '+from+'px '+left+'px');
    stops.push('transparent '+Math.max(from,left)+'px '+right+'px');
    from=Math.max(right,from);
  }
  return 'linear-gradient(90deg,'+stops.join(',')+','+ink+' '+from+'px 100%)';
}

function followClock(grid,{zone,example,today},{start,end},onMinute){
  const axis=grid.querySelector('.pl-axis,.wg-times'),ticks=axis?[...axis.children]:[];
  const line=document.createElement('i'),label=document.createElement('time');
  line.className=axis?.matches('.pl-axis')?'pl-now':'wg-now';
  line.setAttribute('aria-hidden','true');
  label.className='calendar-clock';label.hidden=true;
  if(example)label.dataset.example='示例';
  axis?.append(label);
  const clock=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  function paint(){
    const p=Object.fromEntries(clock.formatToParts(new Date()).map(x=>[x.type,x.value]));
    const date=example?today:[p.year,p.month,p.day].join('-'),minute=+p.hour*60+Number(p.minute);
    // The app refreshes the snapshot across midnight. Never use Monday's
    // minute against the previous Sunday while that refresh is in flight.
    if(date===today)onMinute?.(minute);
    if(!axis)return;
    const col=grid.querySelector('[data-pl-col="'+date+'"],[data-wg-day="'+date+'"]');
    if(!col?.clientWidth||minute<start||minute>=end){
      line.remove();label.hidden=true;
      for(const tick of ticks)tick.classList.remove('clock-covered');
      return;
    }
    if(line.parentElement!==col)col.append(line);
    const pos=(minute-start)/(end-start)*100+'%',value=time(minute);
    line.style.top=pos;
    label.style.top='clamp(12px,'+pos+',100% - 12px)';
    label.hidden=false;label.dateTime=value;label.textContent=value;
    label.setAttribute('aria-label',(example?'示例时刻 ':'当前时间 ')+value);
    const box=label.getBoundingClientRect();
    for(const tick of ticks){
      const r=tick.getBoundingClientRect();
      tick.classList.toggle('clock-covered',r.top<box.bottom+1&&r.top+14>box.top-1);
    }
    line.style.setProperty('--line-fill',clockLine(col,line.getBoundingClientRect().top));
  }
  const size=new ResizeObserver(paint);
  for(const col of grid.querySelectorAll('[data-pl-col],[data-wg-day]'))size.observe(col);
  function tick(){
    if(!grid.isConnected){size.disconnect();return}
    paint();
    setTimeout(tick,60000-Date.now()%60000);
  }
  tick();
}

// The calendar overview and the detailed planner share the same occupied
// minutes, lane assignment, edit preview and conflict rules.
const overviewHours=Object.freeze({start:7*60,end:21*60});
const wgPosition=(n,m)=>100*(n-m.start)/(m.end-m.start)+'%';
const weeklyRect=(m,top,bottom,lane,width)=>
  'top:'+wgPosition(top,m)+';height:'+100*(bottom-top)/(m.end-m.start)+'%;'+
  'left:'+100*lane/width+'%;width:'+100/width+'%';

function weeklyEvent(s,v,m,{x,start,end,lane,width,conflict}){
  const item=x.google?null:s.map.get(x.target),related=v.calendarProject&&
    (item?.parent===v.calendarProject||x.target===v.calendarProject);
  const label=x.google?googleName(x):itemName(s,x);
  const description=[range(x),label,x.google?googleStatus(x)+' · 只读':owner(s,item),
    conflict?'时间重叠':'',item?.state==='done'?'已完成':'',item?.details?.summary].filter(Boolean).join(' · ');
  const style=weeklyRect(m,start,end,lane,width);
  const band=x.google?'google':tone(m,item);
  const state=[related?'wg-related':'',conflict?'wg-conflict':'',item?.state==='done'?'wg-done':'',x.busy===false?'wg-free':''].join(' ');
  if(m.days.length===1){
    const source=x.google?'只读':owner(s,item);
    const marker=x.google?icon('lock',12):item?.state==='done'?icon('check',12):'';
    const controls=x.google?'data-wg-google':'draggable="'+!!enabled(item)+'" data-wg-slot="'+e(x.id)+'"';
    const edit=x.google?'':`<button type="button" class="wg-edit" data-wg-edit="${e(x.id)}" data-skip-drag
        title="${enabled(item)?'调整时段':'查看时段'}" aria-label="${enabled(item)?'调整时段':'查看时段'} · ${e(label)}">${icon(enabled(item)?'edit':'right',14)}</button>`;
    return `<div ${controls} class="wg-event ${state}" data-wg-tone="${band}" style="${style}" title="${e(description)}">
      <div class="wg-ink">
        <button type="button" class="wg-detail" data-wg-detail="${e(x.id)}" aria-expanded="false" aria-controls="wg-day-detail"
          aria-label="${e(description)}">
          <time>${x.time}<span>–${time(end)}</span></time>
          <strong>${marker}${e(label)}</strong>
          ${source&&source!==label?`<span class="wg-owner">${e(source)}</span>`:''}
          <small>${duration(x.minutes)}</small>
          ${item?.details?.summary?`<span class="wg-note">${e(item.details.summary)}</span>`:''}
        </button>${edit}
      </div>
    </div>`;
  }
  const tag=x.google?'div':'button';
  const controls=x.google?'tabindex="0" role="note" data-wg-google':'type="button" draggable="'+!!enabled(item)+'" data-wg-slot="'+e(x.id)+'"';
  return `<${tag} ${controls} class="wg-event ${state}" data-wg-tone="${band}" style="${style}"
    title="${e(description)}" aria-label="${fmt(x.day)} ${e(description)}">
    <span class="wg-ink"><span class="wg-text">
      <strong>${x.google?icon('lock',12):item?.state==='done'?icon('check',12):''}${e(label)}</strong>
      <time>${x.time}<span class="wg-end">–${time(end)}</span></time>
    </span></span></${tag}>`;
}

function weeklyPeriods(s,v,m,periods,mobile){
  const {projects=[],focus,undated=[],focusedTasks=''}=periods;
  if(!projects.length&&!undated.length&&!focus)return '';
  const count=m.days.length,short=Math.min(count,3);
  const dateRange=(from,n)=>[m.days[from].day,m.days[from+n-1].day];
  const [first,last]=dateRange(0,count),[a,b]=dateRange(mobile,short);
  const covers=(p,lo,hi)=>(p.start||p.due)<=hi&&(p.due||p.start)>=lo;
  const inNarrow=projects.filter(p=>covers(p,a,b)).length;
  const cell=(day,base,n)=>Math.min(n,Math.max(1,1+Math.round((Date.parse(day)-Date.parse(base))/86400000)));
  const range=(p,first,n)=>{
    const left=cell(p.start||p.due,first,n),right=cell(p.due||p.start,first,n);
    return left+' / '+(right+1);
  };
  function band(p){
    const {done,list}=projectInfo(s,p),track=projects.includes(p),selected=focus?.id===p.id;
    const state=p.archived?'已归档':p.state==='done'||p.state==='cancelled'?names[p.state]:
      p.start===v.date&&p.due===v.date?'当日起止':p.start===v.date?'当日开始':p.due===v.date?'当日截止':names[p.state];
    const dates=p.start&&p.due?p.start+' 至 '+p.due:p.start?p.start+' 开始':p.due?p.due+' 截止':'未定日期';
    const hint=[p.title,state,dates,'任务 '+done+'/'+list.length].join(' · ');
    const compact=track&&covers(p,a,b);
    const placement=track?'--wg-wide-span:'+range(p,first,count)+';--wg-narrow-span:'+range(p,a,short):'';
    const progress=list.length?done+'/'+list.length:'—';
    return `<div data-calendar-project="${e(p.id)}" class="wg-period-entry${!compact&&track&&!selected?' wg-outside':''}"${selected?' aria-current="true"':''}>
      <a class="cal-period-count" href="#calendar/project/${p.id}" aria-label="${e('在日历查看 '+hint)}" title="${e('查看关联任务 · '+hint)}">${progress}</a>
      <div class="wg-period-track" style="${placement}">
        <a href="#item/${p.id}" class="cal-period-title wg-project${track?'':' wg-undated'}"
          data-wg-tone="${tone(m,p)}" title="${e(hint)}" aria-label="${e(hint)}">
          ${p.state==='done'?icon('check',12):p.start&&p.start<first?icon('left',12):''}<span>${e(p.title)}</span>
          ${p.due&&p.due>last?icon('right',12):''}
        </a>
        <span class="cal-current">${e(state)} · ${e(dates)}</span>
      </div>
    </div>`;
  }
  const total=focus?e(focus.title):`<span class="wg-n-wide">${projects.length} 个</span><span class="wg-n-short">${inNarrow} 个</span>`;
  const other=projects.filter(p=>p!==focus);
  const backfill=undated.length?`<details class="wg-undated-group"><summary>未定日期 ${undated.length}</summary>${undated.map(band).join('')}</details>`:'';
  return `<details class="cal-periods wg-periods" data-section="periods-${v.tab||'week'}-${focus?.id||'all'}" ${focus?'open':''}>
    <summary data-wg-action="periods" title="色带表示项目起止范围，不占用日程。点击左边的完成数查看任务。">
      ${icon('project',14)}<strong>项目周期</strong><span class="wg-total">${total}</span>
      <span class="wg-label-closed">展开</span><span class="wg-label-open">收起</span>${icon('down',14)}
    </summary>
    <div class="wg-period-body">
      <div class="wg-caption"><span>任务</span><span>项目起止 · 点名称打开项目，点完成数看任务</span></div>
      ${focus?`<div class="cal-period-focus">${band(focus)}${focusedTasks}</div>`:''}
      ${focus&&other.length?`<details><summary>其他项目 ${other.length}</summary>${other.map(band).join('')}</details>`:other.map(band).join('')}
      ${backfill}
    </div>
  </details>`;
}

// Very short and concurrent visits cannot always fit their names on the
// clock. Use the same day's slots, including each occurrence of a task.
function slotPopover(s,d){
  const id='wg-slot-list-'+d.day;
  const rows=d.slots.map(x=>{
    const item=x.google?null:s.map.get(x.target);
    const title=x.google?googleName(x):itemName(s,x);
    const note=x.google?googleStatus(x)+' · 只读':[owner(s,item),item?.state==='done'?'已完成':''].filter(Boolean).join(' · ');
    const content=`<time>${x.allDay?'全天':range(x)}</time><span>${e(title)}<small>${e(note)}</small></span>`;
    return x.google?`<div class="wg-slot-row" role="note">${content}${icon('lock',13)}</div>`:
      `<button type="button" class="wg-slot-row" data-slot-open="${e(x.id)}">${content}${icon('right',13)}</button>`;
  }).join('');
  return `<section popover="auto" class="wg-due-list wg-slot-list" id="${id}" aria-labelledby="${id}-title">
    <header><strong id="${id}-title">${fmt(d.day)} · ${week(d.day)}日程</strong><span>${d.slots.length} 段</span>
      <button type="button" aria-label="关闭日程清单" popovertarget="${id}" popovertargetaction="hide">${icon('close',15)}</button>
    </header>
    <div class="wg-slot-rows" tabindex="0">${rows}</div>
  </section>`;
}

function duePopover(s,date,items){
  const id='wg-due-list-'+date;
  return `<section popover="auto" class="wg-due-list" id="${id}" aria-labelledby="${id}-title">
    <header><strong id="${id}-title">${fmt(date)} · 到期任务</strong><span>${items.length} 项</span>
      <button type="button" aria-label="关闭到期清单" popovertarget="${id}" popovertargetaction="hide">${icon('close',15)}</button>
    </header>
    <div class="wg-due-tasks">${items.map(item=>`<button type="button" data-do="peek" data-id="${e(item.id)}" data-peek-day="${e(date)}"
      title="${e(item.title)} · ${e(owner(s,item))}">
      <span>${e(item.title)}</span><small>${e(owner(s,item))}</small>
      <span class="wg-stage">${e(stageLabel(item))}</span>${icon('right',13)}
    </button>`).join('')}</div>
  </section>`;
}

// Both calendar views remember density per workspace, independently of
// their dates, work-hour windows and scroll positions.
const densityKey=s=>'desk:'+s.workspace+':calendar-week-density';
export function calendarDensity(s){
  try{if(localStorage.getItem(densityKey(s))==='compact')return 'compact'}catch{}
  return 'relaxed';
}
export function saveCalendarDensity(s,value){
  if(value!=='relaxed'&&value!=='compact')return false;
  try{localStorage.setItem(densityKey(s),value);return true}catch{return false}
}

function quickTasks(s,m,all){
  const c=m.capacity,items=all?c.allTasks:c.tasks;
  if(!items.length)return all?'没有可安排的任务':c.period==='past'?'已结束，可在排期中复查。':'计划中暂无待排任务';
  return items.map(t=>{
    const coverage=c.coverage.get(t.id),left=coverage.remaining;
    const label=coverage.booked?(left?'续 '+left+' 分':'再排'):poolLabel(t);
    const length=left>0&&left<=1440?left:30;
    return `<button type="button" draggable="true" data-wg-task="${e(t.id)}" data-wg-minutes="${length}"
      data-wg-tone="${tone(m,t)}" title="${e(t.title)} · ${e(owner(s,t))} · ${label}">
      ${icon('grip',13)}<span>${e(t.title)}</span><small>${label}</small></button>`;
  }).join('');
}
export function weeklyGrid(state,v,periods,prepared){
  const single=v.tab==='day';
  const s=plannerContext(state,v.google),m=prepared||calendarModel(state,v);
  const mobile=Math.min(4,Math.max(0,m.days.findIndex(d=>d.day===v.date)-1));
  const shown=i=>i>=mobile&&i<mobile+3?'':'wg-outside';
  const selected=d=>d.day===v.date?'wg-active':'';
  const panels=[];
  const titles=m.days.map((d,i)=>{
    const count=d.slots.length-d.googleCount,items=s.byKind.task.filter(t=>active(t)&&t.due===d.day),due=items.length;
    if(due)panels.push(duePopover(s,d.day,items));
    const caption=[fmt(d.day),week(d.day),count&&'本地 '+count+' 段',d.googleCount&&'Google '+d.googleCount+' 段',
      due&&due+' 项任务到期'].filter(Boolean).join(' · ');
    let counts=[
      count&&'<span class="cal-local-count">'+count+' 段</span>',
      d.googleCount&&'<span class="gc-day" aria-label="Google '+d.googleCount+' 段"><span>Google </span>'+d.googleCount+'</span>'
    ].filter(Boolean).join('');
    if(counts){
      panels.push(slotPopover(s,d));
      counts=`<button type="button" data-slot-list="${d.day}" aria-expanded="false"
        popovertarget="wg-slot-list-${d.day}" aria-controls="wg-slot-list-${d.day}"
        aria-label="查看${fmt(d.day)}的 ${d.slots.length} 段日程" title="查看当天完整日程">${counts}</button>`;
    }
    const meta=[
      counts,
      due&&`<button type="button" class="wg-due" data-wg-due="${d.day}" aria-expanded="false"
        popovertarget="wg-due-list-${d.day}" aria-controls="wg-due-list-${d.day}"
        aria-label="${fmt(d.day)} · ${due} 到期" title="查看${fmt(d.day)}到期的 ${due} 项任务">${due} 到期</button>`
    ].filter(Boolean).join('');
    return `<div class="cal-day ${shown(i)} ${d.day===s.today?'real':''} ${d.day===v.date?'selected':''}"
      data-id="${d.day}" ${d.day===s.today?'aria-current="date"':''} title="${e(caption)}">
      <button type="button" data-do="date" data-id="${d.day}" class="wg-date-pick" ${d.day===s.today?'aria-current="date"':''}>
        <span class="cal-date">${week(d.day)} <strong>${+d.day.slice(8)}</strong>${d.day===v.date?'<span class="cal-current">已选中</span>':''}</span>
        ${periods.badge(d.day,true)}
      </button>
      ${meta?'<span class="wg-meta">'+meta+'</span>':''}
    </div>`;
  }).join('');
  const fullDays=single&&m.days[0].allDay.length?`<div class="wg-row wg-whole"><span>全天</span><div>
    ${m.days[0].allDay.map(({x})=>`<button type="button" data-wg-google data-wg-detail="${e(x.id)}" aria-expanded="false" aria-controls="wg-day-detail">
      ${icon('lock',12)}${e(googleName(x))}</button>`).join('')}</div></div>`
    :m.days.some(d=>d.allDay.length)?`<div class="wg-row wg-whole"><span>全天</span>${m.days.map((d,i)=>
    `<div class="${shown(i)} ${selected(d)}">${d.allDay.length?
      `<span data-wg-google tabindex="0" title="${e(d.allDay.map(({x})=>googleName(x)+' · '+googleStatus(x)+' · 只读').join('\n'))}">${icon('lock',12)}${e(d.allDay[0].x.title)}${d.allDay.length>1?' +'+(d.allDay.length-1):''}</span>`:''}</div>`).join('')}</div>`:'';
  const hours=(m.end-m.start)/60;
  const axis=Array.from({length:hours+1},(_,i)=>`<span style="top:${100*i/hours}%">${time(m.start+i*60)}</span>`).join('');
  const columns=m.days.map((d,i)=>`<div class="wg-col ${shown(i)} ${selected(d)}" data-wg-day="${d.day}">
    <button type="button" class="wg-blank" aria-label="在${fmt(d.day)}添加时段"></button>
    ${d.blocks.map(b=>weeklyEvent(s,v,m,b)).join('')}
    </div>`).join('');
  const pending=quickTasks(s,m,v.calendarPoolAll);
  const nudge=(amount,dir)=>{
    // Move the three-day window, not the selected weekday. Clamp at the
    // edges of each loaded Google week, so Sunday is never skipped.
    const index=amount<0?(mobile===0?-1:Math.max(0,mobile-2)):(mobile===4?7:Math.min(6,mobile+4));
    return `<button type="button" data-id="${shift(m.first,index)}" data-do="date"
      aria-label="${amount<0?'向前':'向后'}三天">${icon(dir,15)}</button>`;
  };
  const scope=single?'当日':'本周';
  const density=single?'':v.calendarDensity??calendarDensity(s);
  const scale=single?'':`<label class="wg-density" title="调整每小时的显示高度">
    <select aria-label="周视图密度" data-wg-action="density">${option('relaxed','舒展',density)}${option('compact','紧凑',density)}</select>${icon('down',11)}
  </label>`;
  return `<section class="calendar ${single?'day wg-single':'week'} wg-grid" data-week-grid ${single?'':'data-wg-density="'+e(density)+'"'} aria-label="${scope}日程" style="--wg-hours:${hours}">
    <div class="wg-row wg-head"><div class="wg-gutter">
      <button type="button" data-wg-action="pool" aria-controls="wg-task-pool" aria-expanded="false" title="${scope}计划未排或部分安排的任务，可拖入下方日程"><small>${single?'当天':'当周'}待排</small> <b>${m.capacity.tasks.length}</b>${icon('down',11)}</button>
      ${scale}
      ${single?'':`<span class="wg-short">${nudge(-3,'left')}${nudge(3,'right')}</span>`}</div>${titles}</div>
    <div class="wg-pool" id="wg-task-pool" hidden><button type="button" data-wg-action="all" aria-pressed="${!!v.calendarPoolAll}">${v.calendarPoolAll?'返回计划':'全部任务'}</button>
      <span>${v.calendarPoolAll?'全部待办':scope+'计划'} · 拖入或点选</span><div>${pending}</div></div>
    ${weeklyPeriods(s,v,m,periods,mobile)}
    ${fullDays}
    ${single?'<div id="wg-day-detail" role="region" aria-label="时段详情" hidden></div>':''}
    <div class="wg-scroll" ${single?'':'tabindex="0" role="region" aria-label="周日程时间轴，可上下滚动查看全天"'}>
      <div class="wg-row wg-plot" data-wg-start="${m.start}" data-wg-end="${m.end}"><div class="wg-times">${axis}</div>${columns}</div>
    </div>
    ${panels.join('')}
  </section>`;
}
export function bindWeeklyGrid(app,desk){
  const root=desk.querySelector('[data-week-grid]');
  if(!root)return;
  const surface=root.parentElement,v=app.v,s=plannerContext(app.s,v.google);
  const single=v.tab==='day';
  const m=calendarModel(app.s,v),slots=new Map(localSlots(s).map(x=>[x.id,x]));
  const pool=root.querySelector('.wg-pool'),picker=root.querySelector('[data-wg-action=pool]');
  const periods=root.querySelector('.cal-periods');
  for(const trigger of root.querySelectorAll('[data-wg-due],[data-slot-list]')){
    const panel=trigger.popoverTargetElement;
    const dismiss=()=>panel.hidePopover();
    let lifecycle;
    const place=()=>{
      const r=trigger.getBoundingClientRect();
      if(!r.width||r.bottom<=0||r.top>=innerHeight){dismiss();return}
      const above=innerHeight-r.bottom<210&&r.top>innerHeight-r.bottom;
      panel.style.setProperty('--wg-due-center',(r.left+r.width/2)+'px');
      panel.style.top=above?'auto':(r.bottom+6)+'px';
      panel.style.bottom=above?(innerHeight-r.top+6)+'px':'auto';
      panel.style.maxHeight=Math.min(350,(above?r.top:innerHeight-r.bottom)-16)+'px';
    };
    panel.addEventListener('beforetoggle',ev=>{
      const opening=ev.newState==='open';
      trigger.setAttribute('aria-expanded',String(opening));
      lifecycle?.abort();
      if(!opening)return;
      lifecycle=new AbortController();
      const {signal}=lifecycle;
      place();
      window.addEventListener('blur',dismiss,{signal});
      window.addEventListener('resize',place,{signal});
      document.addEventListener('scroll',ev=>{if(!panel.contains(ev.target))place()},{signal,capture:true});
    });
    // Let the normal data-do handler open the same task in the workspace drawer.
    panel.addEventListener('click',ev=>{
      if(ev.target.closest('[data-do=peek]'))dismiss();
      const row=ev.target.closest('[data-slot-open]');
      if(!row)return;
      const prev=slots.get(row.dataset.slotOpen);
      dismiss();
      if(prev)editSlot(app,s,v,m,{prev,date:prev.day});
    });
  }
  // Only a user-selected day change gets a transition, not calendar polling.
  if(v.calendarHeadDate&&v.calendarHeadDate!==v.date)root.querySelector('.wg-head .selected')?.classList.add('wg-date-enter');
  v.calendarHeadDate=v.date;
  function showPool(open){
    v.calendarPool=open;pool.hidden=!open;picker.setAttribute('aria-expanded',String(open));
  }
  showPool(!!v.calendarPool);
  const all=pool.querySelector('[data-wg-action=all]');
  all.onclick=()=>{
    v.calendarPoolAll=!v.calendarPoolAll;
    all.setAttribute('aria-pressed',String(v.calendarPoolAll));
    all.textContent=v.calendarPoolAll?'返回计划':'全部任务';
    pool.querySelector(':scope > span').textContent=(v.calendarPoolAll?'全部待办':single?'当日计划':'本周计划')+' · 拖入或点选';
    const rows=pool.querySelector(':scope > div');
    rows.innerHTML=quickTasks(s,m,v.calendarPoolAll);rows.scrollTop=rows.scrollLeft=0;
  };
  if(periods){
    const expanded=()=>root.querySelectorAll('[data-wg-action=periods]').forEach(button=>button.setAttribute('aria-expanded',String(periods.open)));
    periods.ontoggle=expanded;
    expanded();
  }
  const pane=root.querySelector('.wg-scroll'),plot=root.querySelector('.wg-plot');
  const columns=[...plot.querySelectorAll('.wg-col')].map(col=>({
    col,blocks:m.lookup.get(col.dataset.wgDay).blocks,nodes:[...col.querySelectorAll('.wg-event')]
  }));
  const placeLabels=()=>{
    const hour=plot.getBoundingClientRect().height*60/(m.end-m.start);
    if(!hour)return;
    for(const {col,blocks,nodes} of columns){
      const columnWidth=col.clientWidth;
      if(!columnWidth)continue;
      const preferredHeight=root.dataset.wgDensity==='relaxed'?30:20;
      const labels=layoutTimedLabels(blocks,{start:m.start,end:m.end,hour,preferredHeight});
      for(const group of col.querySelectorAll('[data-wg-packed]'))group.remove();
      labels.forEach(({top,bottom,lane,width,start,end},i)=>{
        const node=nodes[i],padded=top!==start||bottom!==end;
        node.hidden=false;
        node.classList.toggle('wg-padded',padded);
        node.style.cssText=weeklyRect(m,top,bottom,lane,width);
        if(padded){
          node.style.setProperty('--wg-real-top',((start-top)*hour/60)+'px');
          node.style.setProperty('--wg-real-height',((end-start)*hour/60)+'px');
        }
      });
      // At very high density there is not even room for one character in
      // each lane. Name the group and reuse the day's full appointment list.
      for(const {first,last,top,bottom} of crowdedLabelGroups(labels,columnWidth)){
        for(let i=first;i<=last;i++)nodes[i].hidden=true;
        const group=document.createElement('button'),name=itemName(s,labels[first].x);
        group.type='button';group.className='wg-event wg-packed';
        group.dataset.wgPacked=col.dataset.wgDay;
        group.dataset.wgTone=nodes[first].dataset.wgTone;
        group.style.cssText=weeklyRect(m,top,bottom,0,1);
        group.title=group.ariaLabel=name+' 等 '+(last-first+1)+' 段，查看当天完整日程';
        group.innerHTML=`<span class="wg-ink"><strong>${e(name)}</strong><small>+${last-first}</small></span>`;
        col.append(group);
      }
    }
  };
  const scaleObserver=new ResizeObserver(placeLabels);
  for(const {col} of columns)scaleObserver.observe(col);
  placeLabels();
  // Match the actual time canvas on platforms with non-overlay scrollbars.
  const alignColumns=()=>root.style.setProperty('--wg-scrollbar',pane.offsetWidth-pane.clientWidth+'px');
  alignColumns();
  new ResizeObserver(alignColumns).observe(pane);
  if(single){
    const day=m.days[0],first=day.blocks.find(b=>!b.x.google)||day.blocks[0];
    const initial=first?Math.max(0,Math.floor(first.start/60)*60-15):overviewHours.start;
    const y=v.singleScroll?.date===v.date?v.singleScroll.y:(v.initialMinute??initial)*plot.clientHeight/(m.end-m.start);
    pane.scrollTop=y;
    if(v.initialMinute!=null&&plot.clientHeight){
      v.singleScroll={date:day.day,y:pane.scrollTop};
      delete v.initialMinute;
    }
    pane.onscroll=()=>{if(root.isConnected)v.singleScroll={date:day.day,y:pane.scrollTop}};
    const detail=root.querySelector('#wg-day-detail');
    const buttons=[...root.querySelectorAll('[data-wg-detail]')];
    const select=id=>{
      const x=day.slots.find(x=>x.id===id);
      for(const el of buttons)el.setAttribute('aria-expanded',String(el.dataset.wgDetail===x?.id));
      detail.hidden=!x;
      v.slotDetail=x?{day:day.day,id}:null;
      if(!x){detail.replaceChildren();return}
      const item=x.google?null:s.map.get(x.target),source=x.google?'Google 日历 · '+googleStatus(x)+' · 只读':owner(s,item);
      const span=x.allDay?'全天':range(x)+' · '+duration(x.minutes);
      const summary=item?.details?.summary;
      detail.innerHTML=`<div class="wg-inspect"><strong>${e(itemName(s,x))}</strong>
        <button type="button" data-wg-collapse aria-label="收起时段详情">${icon('close',14)}</button></div>
        <div class="wg-inspect"><span>${span}</span><span>${e(source)}</span>
          ${x.google?'':ref(item.id,'原记录')+'<button type="button" data-wg-edit="'+e(x.id)+'">'+(enabled(item)?'调整时段':'查看时段')+'</button>'+
            '<button type="button" data-wg-parallel="'+e(x.id)+'">'+icon('plus',14)+'同时间再安排</button>'}</div>
        ${summary?'<p>'+e(summary)+'</p>':''}`;
    };
    if(v.slotDetail?.day===day.day)select(v.slotDetail.id);
    else v.slotDetail=null;
    root.addEventListener('click',ev=>{
      const control=ev.target.closest('[data-wg-detail],[data-wg-collapse],[data-wg-edit],[data-wg-parallel]');
      if(!control)return;
      if(control.dataset.wgParallel){
        const anchor=slots.get(control.dataset.wgParallel);
        if(anchor)editSlot(app,s,v,m,{anchor,date:anchor.day,at:anchor.time});
        return;
      }
      if(control.dataset.wgEdit){
        const prev=slots.get(control.dataset.wgEdit);
        if(prev)editSlot(app,s,v,m,{prev});
        return;
      }
      const id=control.dataset.wgDetail,prev=v.slotDetail?.id;
      select(id===prev?null:id);
      if(control.hasAttribute('data-wg-collapse'))buttons.find(el=>el.dataset.wgDetail===prev)?.focus({preventScroll:true});
    });
  }else{
    // Reserve room for the day/agenda summaries. Opening the task pool or
    // project bands changes the space above the timeline without moving it.
    const fit=()=>root.style.setProperty('--wg-before',Math.round(pane.getBoundingClientRect().top+window.scrollY)+'px');
    const layout=new ResizeObserver(fit);
    for(const el of desk.querySelectorAll('.cal-toolbar,.gc-band,.gc-demo,.wg-head,.wg-pool,.wg-periods,.wg-whole'))layout.observe(el);
    fit();
    const positions=v.weekScroll??={},span=m.end-m.start;
    // The scrollport has space above and below midnight for its tick labels.
    // Measure the top visible minute from the actual canvas, not its padding.
    const position=()=>m.start+Math.max(0,pane.scrollTop-plot.offsetTop)*span/plot.clientHeight;
    let applied;
    function scrollToMinute(minute){
      pane.scrollTop=minute<=m.start?0:Math.round(plot.offsetTop+(minute-m.start)*plot.clientHeight/span);
      applied=pane.scrollTop;
    }
    // Don't let an isolated overnight event hide the normal workday. Restrict
    // the choice to visible days when the mobile window shows just three.
    const visible=m.days.filter(d=>root.querySelector('[data-wg-day="'+d.day+'"]').clientWidth);
    const events=visible.flatMap(d=>d.blocks).sort((a,b)=>a.start-b.start);
    const daytime=b=>b.start>=overviewHours.start&&b.start<overviewHours.end;
    const first=events.find(b=>b.x.day===v.date&&daytime(b))||events.find(daytime)||events[0];
    const initial=first?Math.max(0,Math.floor(first.start/30)*30-15):overviewHours.start;
    scrollToMinute(positions[m.first]??initial);
    if(v.google?.mode!=='loading'&&plot.clientHeight)positions[m.first]??=position();
    pane.onscroll=()=>{
      if(!root.isConnected||!plot.clientHeight||pane.scrollTop===applied)return;
      applied=pane.scrollTop;
      positions[m.first]=position();
      if(!moving)clear();
    };
    const density=root.querySelector('[data-wg-action=density]');
    density.onchange=()=>{
      const minute=position();
      v.calendarDensity=root.dataset.wgDensity=density.value;
      scrollToMinute(minute);
      positions[m.first]=position();
      if(!saveCalendarDensity(s,density.value))app.toast('已切换周视图密度，浏览器未能保存偏好。');
    };
  }
  followClock(plot,s,m);
  const hover=document.createElement('div');
  hover.className='wg-hover';
  let moving=null,proposal=null,offset=0;
  const selector='[data-wg-task][draggable=true],[data-wg-slot][draggable=true]';
  const offsetAt=(el,y)=>{
    const slot=slots.get(el?.dataset.wgSlot);
    if(!slot)return 0;
    // The last label can be shifted up to fit. Grab relative to the real
    // start line so a horizontal drag keeps the original time offset.
    const box=plot.getBoundingClientRect();
    return (y-box.top)*(m.end-m.start)/box.height+m.start-mins(slot.time);
  };
  let precise=false;
  surface.addEventListener('pointermove',ev=>{precise=ev.altKey},true);
  const at=(col,y,skip=0,fine=precise)=>{
    const box=col.getBoundingClientRect();
    const raw=m.start+(y-box.top)*(m.end-m.start)/box.height-skip;
    // Preserve an off-grid minute when dragging horizontally, including 23:59.
    const grain=scheduleStep(m.window,fine);
    const origin=moving?.prev?mins(moving.prev.time):0;
    return Math.max(m.start,Math.min(m.end-(moving?.prev?1:grain),origin+grain*Math.round((raw-origin)/grain)));
  };
  const clear=()=>{hover.remove();proposal=null};
  const finish=()=>{moving=null;offset=0;clear();surface.classList.remove('wg-dragging')};
  function start(el){
    const prev=slots.get(el.dataset.wgSlot),item=s.map.get(prev?.target||el.dataset.wgTask);
    if(!enabled(item)||prev?.google)return false;
    const booked=prev||el.dataset.wgMinutes?[]:localSlots(s).filter(x=>x.target===item.id&&x.day===v.date);
    const existing=prev||(booked.length===1?booked[0]:null);
    moving={prev:existing,item,booked,minutes:existing?.minutes||Number(el.dataset.wgMinutes)||estimate(item)||30,offset:prev?offset:0};
    surface.classList.add('wg-dragging');
    return true;
  }
  function over(target,x,y){
    const col=target.closest('.wg-col');
    if(!col){clear();return false}
    const anchor=moving&&!moving.prev&&!moving.booked.length?slots.get(target.closest('[data-wg-slot]')?.dataset.wgSlot):null;
    const date=col.dataset.wgDay,n=anchor?mins(anchor.time):at(col,y,moving?.offset),end=n+(moving?.minutes||30);
    const busy=m.lookup.get(date).slots.some(row=>row.busy!==false&&row.id!==moving?.prev?.id&&interval({start:n,end},asSpan(row))>0);
    proposal={date,at:time(n),anchor};
    hover.classList.toggle('wg-warn',(!anchor&&busy)||end>1440);
    hover.textContent=(anchor?'并排 ':busy||end>1440?'! ':'+ ')+time(n);
    hover.style.top=wgPosition(n,m);hover.style.height=100*(Math.min(end,m.end)-n)/(m.end-m.start)+'%';
    if(hover.parentElement!==col)col.append(hover);
    return true;
  }
  function commit(){
    const source=moving,where=proposal;finish();
    if(!source||!where)return;
    if(source.booked.length>1){
      const choices=source.booked.map(x=>option(x.id,range(x),'')).join('');
      app.editor.show('选择要移动的时段',`<p>${e(source.item.title)}</p><label class="field">原时段<select name="oldSlot" required>${choices}${option('new','另加一段','')}</select></label>`,o=>{
        commitVersion(app,s);
        const prev=source.booked.find(x=>x.id===o.oldSlot);
        editSlot(app,s,v,m,{item:source.item,prev,...where});return false;
      },'预览新时间');
    }else editSlot(app,s,v,m,{item:source.item,prev:source.prev,length:source.minutes,...where});
  }
  root.onclick=ev=>{
    const button=ev.target.closest('button');
    if(!button)return;
    clear();
    if(button.dataset.wgPacked)return root.querySelector('[data-slot-list="'+button.dataset.wgPacked+'"]').click();
    if(button.dataset.wgAction==='pool')return showPool(pool.hidden);
    if(button.dataset.wgSlot)return editSlot(app,s,v,m,{prev:slots.get(button.dataset.wgSlot)});
    if(button.dataset.wgTask)return editSlot(app,s,v,m,{item:s.map.get(button.dataset.wgTask),length:Number(button.dataset.wgMinutes)||undefined});
    if(button.classList.contains('wg-blank')){
      const col=button.closest('.wg-col');
      editSlot(app,s,v,m,{date:col.dataset.wgDay,at:ev.detail?time(at(col,ev.clientY,0,ev.altKey)):null});
    }
  };
  plot.onpointermove=ev=>{
    if(moving||ev.pointerType==='touch'||ev.buttons)return;
    if(ev.target.closest('.wg-blank'))over(ev.target,ev.clientX,ev.clientY);
    else clear();
  };
  plot.onpointerleave=()=>{if(!moving)clear()};
  surface.addEventListener('pointerdown',ev=>{offset=offsetAt(ev.target.closest(selector),ev.clientY)},true);
  bindPointerDrag(surface,{selector,start,over,commit,finish,ignore:'[data-do],input,select'});
  surface.ondragstart=ev=>{
    const el=ev.target.closest(selector);
    if(!el)return;
    offset=offsetAt(el,ev.clientY);
    if(!start(el)){ev.preventDefault();return}
    ev.dataTransfer.effectAllowed='move';
    ev.dataTransfer.setData('application/x-desk-time',moving.prev?.id||moving.item.id);
  };
  surface.ondragover=ev=>{precise=ev.altKey;if(moving&&over(ev.target,ev.clientX,ev.clientY))ev.preventDefault()};
  surface.ondrop=ev=>{
    if(!moving)return;
    ev.preventDefault();
    precise=ev.altKey;
    if(over(ev.target,ev.clientX,ev.clientY))commit();else finish();
  };
  surface.ondragend=finish;
}

// One Monday-based, six-week projection. Adjacent-month cells participate in
// every layer, but only appointments contribute occupied minutes.
export function monthModel(state,v){
  const first=monday(v.date.slice(0,7)+'-01'),last=shift(first,41);
  const days=Array.from({length:42},(_,i)=>({
    day:shift(first,i),events:[],due:[],projects:[],starting:[],ending:[],milestones:[],
    localCount:0,googleCount:0,busy:0,overlap:0
  }));
  const lookup=new Map(days.map(d=>[d.day,d]));
  const projects=state.byKind.project||[];
  // Match weekModel's identity-based colours, including projects outside
  // this month. Reordering or renaming a project must not change its tone.
  const palette={tones:new Map(projects.slice()
    .sort((a,b)=>String(a.created).localeCompare(String(b.created))||a.id.localeCompare(b.id))
    .map((p,i)=>[p.id,['pine','blue','apricot','lilac'][i%4]]))};
  const google=v.google;
  const live=!state.demo&&!state.example&&google?.enabled===true&&Array.isArray(google.events)&&
    (!google.mode||google.mode==='live');
  const s=live?plannerContext(state,google):state;
  const slots=live?s.plannerCalendar.visible:localSlots(state);
  for(const slot of slots){
    const cell=lookup.get(slot.day);
    if(!cell)continue;
    if(slot.google){
      if(!live||outsideCalendar(s,slot.day))continue;
      const title=v.gShowTitle===true?slot.title:slot.busy?'Google 日历 · 已占用':'Google 日历 · 空闲';
      cell.events.push({...slot,title,owner:'Google 日历',tone:'google',done:false});
      cell.googleCount++;
    }else{
      const item=state.map.get(slot.target);
      if(!item||item.archived||item.state==='cancelled'||item.details?.trashedAt||item.details?.private)continue;
      cell.events.push({...slot,title:item.title,owner:owner(state,item),tone:tone(palette,item),done:item.state==='done'});
      cell.localCount++;
    }
  }
  for(const task of state.byKind.task)if(active(task))lookup.get(task.due)?.due.push(task);
  // A milestone has its own deadline, even when its project is undated
  // or the project's entire span is outside the displayed weeks.
  const visible=projects.filter(p=>!p.archived&&p.state!=='cancelled');
  for(const project of visible){
    for(const step of project.details?.milestones??[]){
      lookup.get(step.due)?.milestones.push({project,step});
    }
  }
  // The same inclusive bounds and focus order as projectPeriods. A single
  // known endpoint covers that date alone, never the rest of the month.
  const covers=(p,date)=>(p.start||p.due)<=date&&date<=(p.due||p.start);
  const periods=visible.filter(p=>(p.start||p.due)&&
    (p.start||p.due)<=last&&(p.due||p.start)>=first);
  periods.sort((a,b)=>Number(b.id===v.calendarProject)-Number(a.id===v.calendarProject)||
    Number(covers(b,v.date))-Number(covers(a,v.date))||(a.due||a.start).localeCompare(b.due||b.start));
  for(const cell of days){
    cell.projects=periods.filter(p=>covers(p,cell.day));
    cell.starting=cell.projects.filter(p=>p.start===cell.day);
    cell.ending=cell.projects.filter(p=>p.due===cell.day);
    cell.milestones.sort((a,b)=>Number(!!a.step.completed)-Number(!!b.step.completed));
    cell.events.sort((a,b)=>Number(!!b.allDay)-Number(!!a.allDay)||order(a,b));
    const {busy,overlap}=measureDay(cell.events);
    cell.busy=busy;cell.overlap=overlap;
  }
  return {first,last,days,lookup};
}
