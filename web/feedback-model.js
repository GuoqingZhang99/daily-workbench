import {active,fmt,groupRows} from './ui.js';

const decisions={accepted:'采纳',partial:'部分采纳',defer:'暂缓',declined:'不采纳'};
export const feedbackDecision=key=>decisions[key]||'';

// A review is due on a workspace day, independent of the browser's clock.
export function feedbackCheck(item,day){
  if(!active(item))return 'closed';
  const on=item.details.checkOn;
  return !on?'none':on<day?'overdue':on===day?'today':'future';
}

export function feedbackStep(state,pendingCount,completedCount=0){
  if(state==='closed')return pendingCount?'还有 '+pendingCount+' 项任务需单独处理。':'需要继续跟进时，可重新打开反馈。';
  if(state==='inbox')return '决定如何处理，需要时安排跟进任务。';
  if(pendingCount)return '完成剩余 '+pendingCount+' 项任务后，反馈转为待验证。';
  if(state==='verify')return '核实处理结果，写明结果后关闭。';
  return completedCount?'任务已完成，可以转入待验证。':'记录回访结果，或安排跟进任务。';
}

// Only outgoing responds edges participate in the transition to verification.
// Unlike pending work, an archived completion remains evidence for that transition.
function responses(s){
  return {
    edges:groupRows(s.edges.filter(e=>e.role==='responds'),e=>e.src),
    notes:groupRows(s.activities.filter(a=>a.kind==='follow'),a=>a.target)
  };
}

export function feedbackProgress(s,item,{edges,notes}=responses(s)){
  const linked=[...new Set((edges.get(item.id)||[]).map(e=>s.map.get(e.dst)))]
    .filter(t=>t?.kind==='task'&&!t.details.trashedAt);
  const pending=linked.filter(active),completed=linked.filter(t=>t.state==='done');
  const check=feedbackCheck(item,s.today),on=item.details.checkOn;
  const checkLabel=check==='overdue'?'逾期 '+(Date.parse(s.today)-Date.parse(on))/86400000+' 天':
    check==='today'?'今天':fmt(on)||(check==='closed'?'—':'未设日期');
  return {item,linked,pending,completed,check,checkLabel,
    step:feedbackStep(item.state,pending.length,completed.length),
    decision:feedbackDecision(item.details.decision),
    followups:(notes.get(item.id)||[]).sort((a,b)=>b.day.localeCompare(a.day))};
}

function newest(a,b){
  return (b.details.received||'').localeCompare(a.details.received||'')||
    (b.created||'').localeCompare(a.created||'');
}
function nextReview(a,b){
  // A retained review date on a closed record is historical, never an alert.
  return Number(!active(a))-Number(!active(b))||
    Number(!a.details.checkOn)-Number(!b.details.checkOn)||
    (a.details.checkOn||'').localeCompare(b.details.checkOn||'')||
    Number(b.state==='verify')-Number(a.state==='verify')||newest(a,b);
}

export function feedbackInbox(s,v){
  const counts={active:0,inbox:0,following:0,verify:0,closed:0,all:0};
  const tab=Object.hasOwn(counts,v.tab)?v.tab:'active',sort=v.sort==='received'?'received':'checkOn';
  const items=s.byKind.feedback.filter(item=>{
    counts.all++;
    counts[item.state]++;
    if(active(item))counts.active++;
    return tab==='all'||(tab==='active'?active(item):item.state===tab);
  });
  items.sort(sort==='received'?newest:nextReview);
  const groups=responses(s);
  const rows=items.map(item=>feedbackProgress(s,item,groups));
  const focus=rows.find(row=>row.item.id===v.fbFocus);
  return {tab,sort,counts,rows,focus,selected:focus||rows[0]};
}
