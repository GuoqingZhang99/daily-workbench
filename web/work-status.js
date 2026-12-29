import {stageOf} from './task-state.js';

// A booking describes reserved time. Its end never finishes a task or makes
// it overdue. Only a local calendar date is compared with the due date.
const labels={open:'未完成',doing:'进行中',waiting:'暂缓',question:'待澄清',backlog:'以后再做',
  active:'进行中',planned:'待启动',paused:'暂停',done:'已完成',cancelled:'已取消'};
const iso=day=>typeof day==='string'&&/^\d{4}-\d\d-\d\d$/.test(day)&&Number.isFinite(Date.parse(day))&&
  new Date(day).toISOString().startsWith(day)?day:'';
const difference=(a,b)=>(Date.parse(a)-Date.parse(b))/86400000;
const short=(date,today)=>date.slice(0,4)===today.slice(0,4)?date.slice(5).replace('-','/'):date.replaceAll('-','/');

export function workStatus(s,item){
  const state=item.kind==='task'?stageOf(item):item.state;
  const label=Object.hasOwn(labels,state)?labels[state]:'未完成';
  const today=iso(s.today),due=iso(item.due),date=due?short(due,today):'';
  const day=state==='done'?iso(s.completedOn?.[item.id]):'';
  let when='none',timing='';
  if(state==='cancelled')when='cancelled';
  else if(state==='done'){
    when='done';
    if(day&&due){
      const late=difference(day,due);
      when=late>0?'late':'ontime';
      timing=late>0?'晚 '+late+' 天完成':'按时完成';
    }
  }else if(due&&today&&!item.archived){
    const late=difference(today,due);
    when=late>0?'overdue':late===0?'today':'future';
    timing=late>0?'逾期 '+late+' 天':late===0?'今天到期':'';
  }
  const hint=['当前状态 '+label,due?'截止 '+due:'',day?'完成于 '+day:'',timing].filter(Boolean).join(' · ');
  return {state,label,due,day,when,date,timing,hint};
}

// Date and text are separate so narrow cells can wrap at the boundary.
// Only fixed labels and validated ISO dates are interpolated here.
export function statusMark(s,item,mode='both'){
  const {state,label,when,timing,date,hint}=workStatus(s,item);
  const showState=mode==='state'||mode==='both';
  const status=showState?'<span class="ws-state">'+label+'</span>':'';
  const stamp=mode==='date'&&date?'<span class="ws-date">'+date+'</span>':'';
  const text=mode==='both'&&when==='ontime'?'按时':mode==='both'&&when==='late'?timing.slice(0,-2):timing;
  const info=mode!=='state'&&text?'<span class="ws-deadline">'+text+'</span>':'';
  if(!stamp&&!status&&!info)return '';
  const key=Object.hasOwn(labels,state)?state:'open';
  return '<span class="ws-mark" data-when="'+when+'" data-work-state="'+key+'" title="'+hint+'">'+
    status+stamp+info+'</span>';
}
