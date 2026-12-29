import {I,active,btn,h,iconBtn,panel} from './ui.js';
import {canArrange} from './task-state.js';
import {statusMark,workStatus} from './work-status.js';

const visible=x=>x&&!x.archived&&!x.details?.trashedAt&&!x.details?.private&&x.state!=='cancelled';
const short=day=>day.slice(5).replace('-','/');
const minute=time=>Number(time.slice(0,2))*60+Number(time.slice(3,5));
const compare=(a,b)=>a.day.localeCompare(b.day)||a.time.localeCompare(b.time);

// Only primary ownership contributes to this project. Preserve the original
// slot IDs: coincident tasks and multiple bookings of one task are distinct.
export function projectAppointments(s,p,now=new Date()){
  if(p?.kind!=='project'||!visible(p))return [];
  const clock=new Intl.DateTimeFormat('en-GB',{timeZone:s.zone,hourCycle:'h23',hour:'2-digit',minute:'2-digit'});
  const at=minute(clock.format(now)),rows=[],seen=new Set();
  for(const slot of s.activeSlots){
    if(slot.google||seen.has(slot.id))continue;
    const owner=s.map.get(slot.target);
    if(!visible(owner)||!(owner.id===p.id||owner.kind==='task'&&owner.parent===p.id))continue;
    seen.add(slot.id);
    const past=slot.day<s.today||slot.day===s.today&&minute(slot.time)+slot.minutes<=at;
    rows.push({slot,owner,past});
  }
  return rows.sort((a,b)=>compare(a.slot,b.slot));
}

// Make a single lookup for the entire task list. Use the current/next
// appointment, or the latest elapsed one if no future booking exists.
export function taskAppointments(s,p,now,appointments=projectAppointments(s,p,now)){
  const times=new Map();
  for(const {slot,owner,past} of appointments){
    if(owner.kind!=='task')continue;
    const entry=times.get(owner.id);
    if(!entry)times.set(owner.id,{slot,past,extra:0});
    else{
      entry.extra++;
      if(entry.past)Object.assign(entry,{slot,past});
    }
  }
  return times;
}

function subject(title,mark){
  return mark?`<span class="pd-slot-work">${title}${mark}</span>`:title;
}

function slotLine(s,{slot,owner}){
  const name=owner.kind==='project'?'项目时段':owner.title;
  const when=slot.day+' '+slot.time,label=when+' · '+owner.title;
  const title=owner.kind==='project'
    ?'<span class="pd-slot-title grow" title="'+h(owner.title)+'">'+name+'</span>'
    :'<a class="pd-slot-title grow" href="#item/'+h(owner.id)+'" title="'+h(name)+'">'+h(name)+'</a>';
  return `<div class="pd-slot" data-slot-id="${h(slot.id)}" data-target="${h(owner.id)}">
    <a class="pd-slot-time" href="#calendar/day/${h(slot.day)}" title="${h(label)}">${h(short(slot.day))} ${h(slot.time)}</a>
    ${subject(title,statusMark(s,owner,'both'))}<small>${h(slot.minutes)} 分</small>
    ${canArrange(owner)?iconBtn('slotedit','edit','调整时段 · '+label,slot.id):''}</div>`;
}

function deadlines(s,p){
  if(!active(p))return [];
  const dates=(p.details.milestones||[]).filter(m=>m.due&&!m.completed);
  if(p.due)dates.push({due:p.due,title:'项目截止'});
  return dates.sort((a,b)=>a.due.localeCompare(b.due)).map(d=>{
    const owner=d.id?{kind:'milestone',state:'open',due:d.due}:p;
    const {date,when}=workStatus(s,owner),mark=statusMark(s,owner,'due');
    const title=`<span class="pd-slot-title grow" title="${h(d.title)}">${h(d.title)}</span>`;
    let label=d.id?'<small>里程碑</small>':mark;
    if(!d.id&&when==='future'){
      const days=(Date.parse(d.due)-Date.parse(s.today))/86400000;
      label=`<small>${days===1?'明天':'余 '+days+' 天'}</small>`;
    }
    return `<div class="pd-slot pd-deadline" data-deadline="${h(d.id||p.id)}">
      <a class="pd-slot-time${when==='overdue'?' late':''}" href="#calendar/day/${h(d.due)}" title="${h(d.due)}">${h(date)}</a>
      ${d.id?subject(title,mark):title}${label}
      ${d.id?btn('msedit','','edit','icon',p.id,'data-step="'+h(d.id)+'" aria-label="调整里程碑 · '+h(d.title)+'"'):''}</div>`;
  });
}

export function projectSchedule(s,p,now,appointments){
  if(!visible(p))return '';
  const all=appointments??projectAppointments(s,p,now);
  const upcoming=all.filter(x=>!x.past),past=all.filter(x=>x.past).reverse();
  const dates=deadlines(s,p);
  const line=entry=>slotLine(s,entry);
  const section=(key,label,lines)=>lines.length?
    `<details class="pd-log pd-slots-more" data-section="project-${h(p.id)}-${key}">
      <summary>${I('right',14)}${label} · ${lines.length}${key==='past'?'<small>显示当前状态</small>':''}</summary>${lines.join('')}</details>`:'';
  const count=all.length?'<span class="number" title="预约时段总数">'+all.length+'</span>':'';
  const add=active(p)?btn('schedule','安排','plus','text',p.id):'';
  const body=all.length||dates.length?
    '<div class="pd-slots">'+upcoming.slice(0,3).map(line).join('')+
      section('upcoming','更多安排',upcoming.slice(3).map(line))+
      dates.slice(0,2).join('')+section('deadlines','更多期限',dates.slice(2))+
      section('past','已过时段',past.map(line))+'</div>':
    '<p class="pd-slot-empty">暂无日程</p>';
  return panel('近期日程 '+count,body,add,'pd-schedule');
}
