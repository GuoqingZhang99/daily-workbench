import {measureWindow,taskCoverage} from './planner.js';
import {scheduleRange,scheduleStep,suggestStart} from './schedule-picker.js';
import {canArrange} from './task-state.js';
import {workspaceMinute} from './task-scope.js';

const limit=8,maxParts=4;
const minuteOf=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
const clock=n=>[Math.floor(n/60),n%60].map(x=>String(x).padStart(2,'0')).join(':');
const length=g=>g.end-g.start;
const sum=rows=>rows.reduce((n,row)=>n+length(row),0);
const empty=(reason,minutes=0)=>({reason,minutes,candidates:[]});

// Recommendations and the final check must see the same dates, commitments,
// local slots and Google busy intervals. A day view can use a full week model.
function availability(s,m,{taskId,slotId='',original,minutes,minute=workspaceMinute(s),split=true}){
  const task=s.map.get(taskId);
  if(task?.kind!=='task'||!canArrange(task))return empty('任务已结束或不可安排，请重新选择。');
  const {first,last}=m.capacity??m;
  const coverage=taskCoverage(s,m,task,minute,first===last?first:null);
  const source=slotId&&m.appointments.get(taskId)?.find(x=>x.id===slotId);
  if(slotId){
    if(!source||source.google||source.readOnly||source.day<first||source.day>last||
        original&&['id','target','rev','day','time','minutes'].some(k=>original[k]!=null&&original[k]!==source[k]))
      return empty('原时段已变化，请重新选择要移动的时段。');
    if(source.day<s.today||source.day===s.today&&minuteOf(source.time)<minute)
      return empty('原时段已开始，请选择尚未开始的时段。');
    minutes=source.minutes;
  }else if(coverage.remaining!=null){
    if(!coverage.remaining)return empty('本期时段已覆盖预计时长。如需调整，请选择已有时段改期。');
    minutes=coverage.remaining;
  }
  if(!Number.isSafeInteger(minutes)||minutes<1)return empty('请填写本次要安排的分钟数。');
  if(last<s.today)return empty('所选日期已过，请切换到今天或以后的日期。',minutes);
  if(task.start&&task.start>last)return empty('任务从 '+task.start+' 开始，请选择之后的日期。',minutes);

  const days=new Map(),gaps=[],calendar=s.plannerCalendar;
  for(const {day,slots} of m.days){
    if(day<first||day>last||day<s.today||task.start&&day<task.start)continue;
    if(calendar&&(day<calendar.start||day>=calendar.end))continue;
    const {from,until}=scheduleRange(m.window,day,s.today,minute);
    if(from>=until)continue;
    // Load includes elapsed busy minutes inside the same availability window.
    // Only the selected booking is removed when moving it.
    const open=[];
    const rows=source?.day===day?slots.filter(x=>x.id!==slotId):slots;
    days.set(day,measureWindow(rows,m.window,open).busy);
    for(const g of open)if(g.end>from)gaps.push({day,start:Math.max(from,g.start),end:g.end});
  }
  const project=s.map.get(task.parent);
  const due=[task.due,project?.kind==='project'&&project.due].filter(Boolean).sort()[0];
  return {minutes,gaps,days,due,source,split:!source&&split,step:scheduleStep(m.window)};
}

// Use the same grid and exact-fit fallback as the manual time picker. The
// interval here is already known to be free, so no slot data goes to the model.
function firstStart(g,minutes,step){
  return suggestStart({slots:[],from:g.start,until:g.end,minutes,step});
}
function wholeStarts(g,{minutes,step,source}){
  const first=firstStart(g,minutes,step);
  if(first===null)return [];
  const end=g.end-minutes;
  const last=Math.floor(end/step)*step;
  const starts=new Set([first,last,10*60,13*60,16*60]);
  if(source?.day===g.day){
    const start=minuteOf(source.time);
    starts.add(Math.floor((start-minutes)/step)*step);
    starts.add(Math.ceil((start+minutes)/step)*step);
    starts.add(first+step);
    if(first===start&&last<=first){starts.add(g.start);starts.add(end)}
    starts.delete(start);
  }
  return [...starts].filter(t=>t>=g.start&&t<=end);
}

// Keep the largest four gaps in each prefix. A feasible split exists exactly
// when their sum reaches the demand. Balance the shortest gaps first, leaving
// enough capacity (and at least one minute) for each remaining part.
function splitParts(gaps,{minutes,step}){
  const chosen=[];
  for(const g of gaps){
    chosen.push(g);
    chosen.sort((a,b)=>length(b)-length(a));
    if(chosen.length>maxParts)chosen.pop();
    if(chosen.length<2||sum(chosen)<minutes)continue;
    while(chosen.length>2&&sum(chosen.slice(0,-1))>=minutes)chosen.pop();
    let left=minutes;
    const parts=chosen.reverse().map((gap,i)=>{
      const remaining=chosen.slice(i+1),fair=left/(remaining.length+1);
      const unit=fair>=step?step:1;
      const desired=Math.round(fair/unit)*unit;
      const low=Math.max(1,left-sum(remaining));
      const high=Math.min(length(gap),left-remaining.length);
      const size=Math.max(low,Math.min(high,desired));
      left-=size;
      return {day:gap.day,time:clock(firstStart(gap,size,step)),minutes:size};
    });
    return parts.sort((a,b)=>a.day.localeCompare(b.day)||a.time.localeCompare(b.time));
  }
  return [];
}

export function planningOptions(s,m,opts={}){
  const plan=availability(s,m,opts);
  if(plan.reason)return plan;
  const {minutes,gaps,days,source,step,due,split}=plan;
  const proposals=[];
  function offer(parts){
    const dates=new Set(parts.map(p=>p.day));
    const load=[...dates].reduce((total,day)=>total+days.get(day),0);
    const start=parts[0],late=!!due&&parts.at(-1).day>due;
    const near=source?.day===start.day&&Math.abs(minuteOf(start.time)-minuteOf(source.time))<minutes;
    proposals.push({parts,load,start,late,near,offGrid:minuteOf(start.time)%step!==0});
  }
  for(const gap of gaps)for(const at of wholeStarts(gap,plan))
    offer([{day:gap.day,time:clock(at),minutes}]);
  if(split&&minutes>=2){
    // A fragmented day before the deadline may beat a continuous slot after it.
    const bySize=[...gaps].sort((a,b)=>length(b)-length(a));
    const parts=splitParts(gaps,plan);
    const necessary=!proposals.length||parts.at(-1)?.day<=due&&proposals.every(p=>p.late);
    if(parts.length&&(necessary||parts.every(p=>p.minutes>=step)))offer(parts);
    const balanced=splitParts(bySize,plan);
    if(balanced.length&&balanced.every(p=>p.minutes>=step)&&JSON.stringify(parts)!==JSON.stringify(balanced))offer(balanced);
  }
  if(!proposals.length){
    if(!gaps.length)return empty('所选日期没有可用空档，请调整日期或可用时间。',minutes);
    if(!split)return empty('没有能连续安排 '+minutes+' 分钟的空档。'+
      (source?'请调整日期或可用时间。':'可尝试允许拆分。'),minutes);
    return empty('最多拆成四段仍排不下 '+minutes+' 分钟，请扩大日期范围或调整可用时间。',minutes);
  }

  // Preserve alternatives for different preferences instead of filling the
  // shortlist with adjacent starts in one morning. Never send local IDs.
  const shortlist=new Set();
  for(const late of [false,true]){
    const rows=proposals.filter(p=>p.late===late).sort((a,b)=>Number(a.near)-Number(b.near)||
      a.parts.length-b.parts.length||a.start.day.localeCompare(b.start.day)||
      Number(a.offGrid)-Number(b.offGrid)||a.start.time.localeCompare(b.start.time));
    if(!rows.length)continue;
    const pick=row=>{if(row&&shortlist.size<limit)shortlist.add(row)};
    pick(rows[0]);
    pick(rows.find(p=>p.parts.length>1));
    // Give each feasible date a chance. Stagger the preferred hour across
    // dates rather than suggesting the same first slot seven times.
    const dates=[...days.keys()].sort((a,b)=>days.get(a)-days.get(b));
    let n=0;
    for(const day of dates){
      if(day===rows[0].start.day)continue;
      const options=rows.filter(p=>p.start.day===day&&p.parts.length===1);
      if(!options.length)continue;
      const target=[13,16,10][n++%3]*60;
      const distance=p=>Math.abs(minuteOf(p.start.time)-target);
      pick(options.reduce((a,b)=>distance(a)<=distance(b)?a:b));
    }
    for(const hour of [10,13,16])pick(rows.find(p=>p.start.time===clock(hour*60)));
    for(const row of rows)pick(row);
  }
  return {minutes,reason:'',candidates:[...shortlist].map(({parts,load})=>({parts,load}))};
}

// A lawful preview need not stay in the top eight after the clock advances.
// Check the actual intervals instead of selecting a replacement on submit.
export function validatePlanningOption(s,m,opts,candidate){
  const plan=availability(s,m,opts);
  if(plan.reason)return plan.reason;
  const {minutes,gaps,source,split}=plan,parts=candidate?.parts;
  if(!Array.isArray(parts)||!parts.length||parts.length>(split?maxParts:1))return '建议的时段数有变化，请重新获取建议。';
  let total=0,lastDay='',end=0;
  for(const part of parts){
    if(!part||typeof part.time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(part.time)||
      !Number.isSafeInteger(part.minutes)||part.minutes<1)return '建议的时段无效，请重新获取建议。';
    const start=minuteOf(part.time);
    if(lastDay>part.day||lastDay===part.day&&start<end)return '建议中的时段顺序错误或互相重叠。';
    end=start+part.minutes;
    if(!gaps.some(g=>g.day===part.day&&g.start<=start&&end<=g.end))
      return '空档已经变化，请按最新日程重新获取建议。';
    if(source?.day===part.day&&source.time===part.time)return '该时段没有变化。';
    total+=part.minutes;
    lastDay=part.day;
  }
  return total===minutes?'':'待安排时长已经变化，请重新获取建议。';
}
