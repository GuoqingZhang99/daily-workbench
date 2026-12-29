export const projectSortDefaults=Object.freeze({
  active:Object.freeze({key:'start',desc:false}),
  need:Object.freeze({key:'follow',desc:false}),
  done:Object.freeze({key:'accepted',desc:true}),
  all:Object.freeze({key:'manual',desc:false})
});

const names=new Intl.Collator('zh-CN-u-co-pinyin',{numeric:true,sensitivity:'base'});
const priority=p=>p.priority>0?p.priority:null;
const day=value=>typeof value==='string'&&/^\d{4}-\d\d-\d\d$/.test(value)&&
  Number.isFinite(Date.parse(value))&&new Date(value).toISOString().startsWith(value)?value:null;
const short=(s,date)=>date.slice(0,4)===s.today?.slice(0,4)?date.slice(5).replace('-','/'):date.replaceAll('-','/');
const clocks=new Map();
function eventDate(s,label,on,at){
  const date=day(on);
  if(!date)return null;
  const result={value:date,label:label+' · '+short(s,date)};
  // A past completion can be imported today, and a manual confirmation can
  // be recorded days later. Only a same-day timestamp supplies a clock time.
  if(typeof at!=='string'||!/T\d\d:\d\d.*(?:Z|[+-]\d\d:?\d\d)$/i.test(at))return result;
  const time=Date.parse(at);
  if(!Number.isFinite(time))return result;
  const zone=s.zone||'UTC';
  if(!clocks.has(zone))clocks.set(zone,new Intl.DateTimeFormat('sv-SE',{
    timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'
  }));
  const local=clocks.get(zone).format(time);
  if(local.startsWith(date)){
    result.time=time;
    result.label+=' '+local.slice(-5);
  }
  return result;
}

// projectUpdates is newest journal sequence first and replaced on change.
// Index it once for both sorting and rendering, never scan the recent feed.
const decisions=new WeakMap();
function accepted(s,p){
  const on=p.state==='done'&&day(s.completedOn?.[p.id]);
  if(!on)return null;
  const events=s.projectUpdates;
  if(!events?.length)return eventDate(s,'验收',on);
  if(!decisions.has(events)){
    const last=new Map();
    for(const e of events){
      if((e.kind==='accepted'||e.kind==='project-reopened')&&!last.has(e.project))last.set(e.project,e);
    }
    decisions.set(events,last);
  }
  const event=decisions.get(events).get(p.id);
  return eventDate(s,'验收',on,event?.kind==='accepted'&&(!event.day||event.day===on)?event.at:null);
}

function recent(s,{p,fact,changed,execution}){
  let last=null;
  function consider(label,on,at){
    if(last&&on<last.value)return;
    const value=eventDate(s,label,on,at);
    if(value&&(!last||value.value>last.value||(value.time??-Infinity)>(last.time??-Infinity)))last=value;
  }
  const source=fact?.source?s.map?.get(fact.source):null;
  if(fact&&!fact.privateSource&&(!fact.project||fact.project===p.id)&&
    (!p.details?.progressId||p.details.progressId===fact.id)&&
    (!fact.source||source&&!source.archived&&!source.details?.private&&!source.details?.trashedAt)){
    consider(changed?'确认待复查':'人工确认',fact.effective,fact.confirmed);
  }
  // A supplement replaces the completion as the current outcome. Keep the
  // underlying check-off date as well, but never borrow a former owner's event.
  const live=new Set(execution?.results?.map(e=>e.completion).filter(Boolean));
  const events=execution?.history??execution?.results??(execution?.latest?[execution.latest]:[]);
  for(const e of events){
    if(e.kind!=='done'&&e.kind!=='result'||e.project&&e.project!==p.id)continue;
    if(e.current===false&&!(e.kind==='done'&&live.has(e.completion)))continue;
    if(e.restricted||e.item?.details?.private||e.item?.details?.trashedAt)continue;
    const label=e.kind==='done'?'任务完成':e.changed?'成果待复查':'任务成果';
    consider(label,e.day,e.at);
  }
  return last;
}

function follow(s,row){
  const {p,execution:x}=row;
  if(row.needsFollowup===false||p.archived||['done','cancelled'].includes(p.state))return null;
  const finished=x?.total>0&&x.done===x.total;
  if(x?.pending?.length)return {value:1,label:'待补成果'};
  if(x?.awaitingAcceptance||finished&&p.state!=='paused')return {value:0,label:x.status||'待项目验收'};
  if(row.changed)return {value:2,label:'依据已变化'};
  if(finished)return {value:3,label:'项目已暂停'};
  if(!row.next)return {value:3,label:'待指定下一步'};
  if(row.fact||row.automatic)return null;
  const start=day(p.start);
  return start&&start>s.today?{value:5,label:'未到开始日'}:{value:4,label:'未确认进展'};
}

function basis(s,row,key){
  const {p}=row;
  switch(key){
    case 'title':return {value:p.title,label:p.title};
    case 'start':
    case 'due':{
      const date=day(p[key]);
      return date?{value:date,label:(key==='start'?'开始 ':'截止 ')+short(s,date)}:null;
    }
    case 'priority':return priority(p)?{value:p.priority,label:'优先级 '+['','低','中','高'][p.priority]}:null;
    case 'progress':{
      const n=row.list.length;
      return n?{value:row.done/n,label:'完成 '+row.done+'/'+n+' · '+Math.round(100*row.done/n)+'%'}:null;
    }
    case 'accepted':return accepted(s,p);
    case 'recent':return recent(s,row);
    case 'follow':return follow(s,row);
    default:return null;
  }
}
const missing={start:'未定开始日',due:'无截止日',priority:'优先级未定',progress:'未拆分',
  accepted:'无验收日期',recent:'暂无进展',follow:'无需跟进'};
export function projectSortBasis(s,row,key){
  const name=typeof key==='string'?key:key?.key;
  return basis(s,row,name)?.label??(Object.hasOwn(missing,name)?missing[name]:'');
}

// Within each date only rows with trustworthy times exchange positions.
// Treating an unknown time as equal to every known time in the comparator
// would make the comparison non-transitive.
function orderTimes(rows,direction){
  for(let start=0;start<rows.length;){
    let end=start+1;
    while(end<rows.length&&rows[start].value===rows[end].value)end++;
    if(end>start){
      const timed=rows.slice(start,end).filter(x=>x.time!=null).sort((a,b)=>direction*(a.time-b.time));
      let next=0;
      for(let i=start;i<end;i++)if(rows[i].time!=null)rows[i]=timed[next++];
    }
    start=end;
  }
}

export function sortProjects(s,rows,sort){
  const key=sort?.key,direction=key!=='follow'&&sort?.desc===true?-1:1;
  if(!key||key==='manual'||rows.length<2)return [...rows];
  const ranked=rows.map(row=>({row,...basis(s,row,key),due:key==='follow'?day(row.p.due):null}));
  ranked.sort((a,b)=>{
    if(a.value==null||b.value==null)return Number(a.value==null)-Number(b.value==null);
    const cmp=key==='title'?names.compare(a.value,b.value):a.value<b.value?-1:a.value>b.value?1:0;
    if(cmp)return direction*cmp;
    const x=a.row.p,y=b.row.p;
    if(key==='follow'){
      const left=a.due,right=b.due;
      if(!left||!right)return Number(!left)-Number(!right);
      if(left!==right)return left<right?-1:1;
    }
    // Even for latest-deadline-first, higher priority wins the tie.
    return key==='due'||key==='follow'?(priority(y)??0)-(priority(x)??0):0;
  });
  if(key==='accepted'||key==='recent')orderTimes(ranked,direction);
  return ranked.map(x=>x.row);
}
