import {I,h,active,labels,option,fmt,week,monday,shift,groupRows} from './ui.js';
import {area,field,select} from './editors.js';
import {openCalendarSlot} from './planner.js';
import {isWorkout,trainingStatus,trainingCategory as category} from './training-status.js';

export {isWorkout,trainingStatus};
const earliest='1900-01-01',latest='2199-12-31';
const workKinds=['project','goal'];
const views=[['week','本周'],['history','训练记录'],['plans','计划']];
const when=({details})=>details.on;
const newest=(a,b)=>when(b).localeCompare(when(a))||b.created.localeCompare(a.created);
const inRange=day=>day>=earliest&&day<=latest;
const dateTitle=on=>week(on)+' · '+fmt(on);
const addButton=plan=>`<button type="button" class="btn primary" data-fit="new">${I('plus',15)}${plan?'安排训练':'记录训练'}</button>`;
function entryDate(s,v){
  const at=v.fitDate||s.today;
  // A full-week list has no selected date. Prefer today over the date of
  // the last saved plan, which may still be in the future.
  if(v.fitDay)return v.fitDay;
  return v.fitTab&&v.fitTab!=='week'&&monday(at)===monday(s.today)?s.today:at;
}

function trainingLinks(s,items){
  const links=new Map(items.map(i=>[i.id,[]]));
  for(const {src,dst,role} of s.edges){
    if(role!=='related')continue;
    const from=links.has(src)?src:dst,targets=links.get(from);
    if(!targets)continue;
    const other=s.map.get(from===src?dst:src);
    if(other&&workKinds.includes(other.kind)&&!targets.includes(other))targets.push(other);
  }
  return links;
}

// Filter by record identity before aggregating. A workout linked to a goal
// and a project still contributes just once, regardless of its calendar slots.
export function trainingWeek(s,at,filter=''){
  const start=monday(at),end=shift(start,6);
  const days=Array.from({length:7},(_,n)=>({on:shift(start,n),count:0,minutes:0,planCount:0,plannedMinutes:0}));
  const byDate=new Map(days.map(day=>[day.on,day]));
  const workouts=s.byKind.life.filter(isWorkout),links=trainingLinks(s,workouts);
  const sessions=[],plans=[],choices=new Set();
  let minutes=0,plannedMinutes=0;
  for(const item of workouts){
    const connected=links.get(item.id);
    for(const link of connected)choices.add(link);
    const day=byDate.get(when(item));
    if(!day||filter&&!connected.some(x=>x.id===filter))continue;
    const time=item.details.trainingMinutes,status=trainingStatus(item,s.today,s.zone);
    if(status==='completed'){
      sessions.push(item);
      minutes+=time;
      day.minutes+=time;
      day.count++;
    }else if(status==='planned'){
      plans.push(item);
      plannedMinutes+=time;
      day.plannedMinutes+=time;
      day.planCount++;
    }
  }
  sessions.sort(newest);
  plans.sort((a,b)=>when(a).localeCompare(when(b))||newest(a,b));
  const selected=s.map.get(filter);
  if(workKinds.includes(selected?.kind))choices.add(selected);
  return {start,end,days,sessions,minutes,activeDays:days.filter(d=>d.count).length,
    plans,plannedMinutes,links,choices:[...choices].sort((a,b)=>a.title.localeCompare(b.title,'zh'))};
}

function weekLabel(start,end){
  const y=start.slice(0,4),next=end.slice(0,4);
  return y+' 年 '+fmt(start)+' 至 '+(y===next?'':next+' 年 ')+fmt(end);
}
function linkedChoices(w,filter){
  const groups=workKinds.map(kind=>{
    const rows=w.choices.filter(x=>x.kind===kind);
    return rows.length?`<optgroup label="${labels[kind]}">${rows.map(x=>option(x.id,x.title,filter)).join('')}</optgroup>`:'';
  }).join('');
  if(!groups)return '';
  return `<select data-fit-filter aria-label="按关联项目或目标筛选" title="筛选周汇总、训练记录和计划">
    ${option('','项目或目标',filter)}${groups}</select>`;
}
function bars(w,today,selected){
  const peak=Math.max(1,...w.days.map(d=>d.minutes+d.plannedMinutes));
  return w.days.map(({on,count,minutes,planCount,plannedMinutes})=>{
    const done=count?count+' 次，'+minutes+' 分钟':planCount||on>today?'未训练':'未记录';
    const caption=dateTitle(on)+' · '+done+(planCount?'，计划 '+planCount+' 次，'+plannedMinutes+' 分钟':'');
    const paint=(value,key)=>value?`<i class="fit-${key}-bar" style="height:${100*value/peak}%"></i>`:'';
    return `<button type="button" class="fit-day${planCount?' fit-with-plan':''}" data-fit="day" data-date="${on}" aria-label="${caption}"
      title="${caption}" aria-pressed="${selected===on}" ${today===on?'aria-current="date"':''} ${inRange(on)?'':'disabled'}>
      <span class="fit-caption"><span>周</span>${week(on).slice(1)} ${+on.slice(-2)}</span>
      <span class="fit-track" aria-hidden="true">${paint(plannedMinutes,'plan')}${paint(minutes,'done')}</span>
      <span class="fit-amount">${count?`<b>${minutes}</b> 分`:planCount?'':on>today?'—':'未记录'}
        ${planCount?`<small>计划 ${plannedMinutes}</small>`:''}</span>
    </button>`;
  }).join('');
}
function relatedLinks(links){
  return links.map(x=>`<a href="#item/${h(x.id)}" title="${labels[x.kind]} · ${h(x.title)}">${I(x.kind==='goal'?'target':'project',13)}<span>${h(x.title)}</span></a>`).join('');
}
function sessionRow(item,links,planned,focused){
  const {summary,trainingMinutes,trainingPlan}=item.details,id=h(item.id),title=h(item.title);
  const label=planned?'调整计划':'编辑训练';
  return `<li class="fit-entry" data-workout="${id}" data-fit-status="${planned?'planned':'completed'}">
    <strong class="fit-duration">${trainingMinutes} 分钟</strong>
    <div class="fit-copy"><button type="button" class="fit-title" data-fit="open" data-ref="${id}" title="${label} · ${title}">${title}</button>
      ${summary?`<p title="${h(summary)}">${h(summary)}</p>`:''}
      ${trainingPlan?`<small>原计划 ${fmt(trainingPlan.on)} · ${trainingPlan.trainingMinutes} 分钟</small>`:''}
      ${links.length?`<div class="fit-links">${relatedLinks(links)}</div>`:''}
    </div>
    ${planned?`<button type="button" class="fit-state fit-planned" data-fit="focus" data-ref="${id}" aria-pressed="${item.id===focused}" aria-label="查看计划安排 · ${title}">计划中 ${I('right',12)}</button>`:
      '<span class="fit-state fit-completed">已完成</span>'}
    <button class="fit-pencil" type="button" data-fit="edit" data-ref="${id}" aria-label="${label} · ${title}" title="${label}">${I('edit',15)}</button>
    <a class="fit-detail" href="#item/${id}" aria-label="查看详情 · ${title}">详情</a>
  </li>`;
}
function workoutLog(w,tab,chosen,focused,today){
  const done=tab==='plans'?[]:w.sessions,plans=tab==='history'?[]:w.plans;
  const rows=[...done,...plans].filter(item=>!chosen||when(item)===chosen.on);
  const byDay=groupRows(rows,when),pending=new Set(plans);
  const days=chosen?[chosen]:w.days.filter(d=>byDay.has(d.on));
  if(tab!=='plans')days.reverse();
  const list=days.map(d=>{
    const items=byDay.get(d.on)||[];
    const totals=[];
    if(tab!=='plans')totals.push(`共 ${d.count} 次，${d.minutes} 分钟`);
    if(d.planCount&&tab!=='history')totals.push('计划 '+d.plannedMinutes+' 分钟');
    return `<div class="fit-group" data-fit-on="${d.on}">
      <div class="fit-day-total"><h3><time datetime="${d.on}">${dateTitle(d.on)}</time></h3>
        <span class="fit-filter">${totals.join(' · ')}</span></div>
      ${items.length?`<ul>${items.map(i=>sessionRow(i,w.links.get(i.id),pending.has(i),focused)).join('')}</ul>`:''}
    </div>`;
  }).join('');
  const plan=tab==='plans'||chosen?.on>today;
  const empty=plan?'还没有训练计划':'还没有训练记录';
  const name=tab==='plans'?'待完成计划':tab==='history'?'训练记录':'当日训练';
  return `<section class="fit-log" aria-label="${name}">
    ${tab==='week'?'':`<header><h2>${name} <small>${rows.length}</small></h2>
      ${chosen?'<button type="button" class="fit-link" data-fit="all">查看全周</button>':''}</header>`}
    ${list}
    ${rows.length?'':`<div class="fit-empty"><span>${chosen?'当天':'本周'}${empty}</span></div>`}
  </section>`;
}

function bookings(s,item){
  return (s.activeSlots||[]).filter(x=>x.target===item.id&&!x.google)
    .sort((a,b)=>a.day.localeCompare(b.day)||a.time.localeCompare(b.time));
}
function planSide(s,w,plan,tab){
  const footer=tab==='history'?'<button type="button" class="fit-link" data-fit="goto" data-view="plans">查看本周训练计划 '+I('arrow',14)+'</button>':
    '<button type="button" class="fit-link" data-fit="goto" data-view="history">查看本周训练明细 '+I('arrow',14)+'</button>';
  if(!plan)return `<aside class="fit-side"><header><h2>下一次训练</h2></header>
    <p class="fit-note">本周没有待完成的训练计划。</p>
    <button type="button" class="fit-link" data-fit="new-plan">${I('plus',14)}安排训练</button>
    <div class="fit-side-footer">${footer}</div></aside>`;
  const id=h(plan.id),date=when(plan),future=date>s.today,slots=bookings(s,plan),links=w.links.get(plan.id);
  const slotRow=x=>`<div class="fit-booking">
      <a class="fit-calendar" href="#calendar/day/${x.day}" title="查看日历">${I('calendar',14)}${fmt(x.day)} ${x.time} · ${x.minutes} 分钟</a>
      <button type="button" class="fit-link" data-fit="schedule" data-ref="${id}" data-slot="${h(x.id)}">调整时段</button>
    </div>`;
  return `<aside class="fit-side" data-focus="${id}" aria-label="训练计划详情">
    <header><h2>${future?'下一次训练':'待确认训练'}</h2><time datetime="${date}">${dateTitle(date)}</time></header>
    <div class="fit-next">
      <button type="button" data-fit="open" data-ref="${id}" class="fit-title" title="${h(plan.title)}">${h(plan.title)}</button>
      <strong>${plan.details.trainingMinutes} 分钟</strong>
      <span class="fit-state fit-planned">${future?'计划中':'待确认'}</span>
    </div>
    ${plan.details.summary?`<p class="fit-summary">${h(plan.details.summary)}</p>`:''}
    <p class="fit-note">确认实际日期和时长后，计入训练周汇总。</p>
    <div class="fit-actions">
      <button type="button" class="btn ${future?'outline':'primary'}" data-fit="complete" data-ref="${id}">${future?'提前完成':'确认完成'}</button>
      <button type="button" class="btn ${future?'primary':'outline'}" data-fit="edit" data-ref="${id}">调整计划</button>
      <a class="fit-detail" href="#item/${id}">详情</a>
    </div>
    ${links.length?`<div class="fit-side-links">${relatedLinks(links)}</div>`:''}
    <div class="fit-schedule">
      <h3>日历时段</h3>
      ${slots.length?slots.map(slotRow).join(''):`<div class="fit-booking"><span>未排时段</span>
        <button type="button" class="fit-link" data-fit="schedule" data-ref="${id}">安排时段</button>
        <a class="fit-calendar" href="#calendar/day/${date}">查看日历</a></div>`}
      ${slots.some(x=>x.day!==date)?'<p class="fit-note">日历时段与计划日期不同，可单独调整。</p>':''}
    </div>
    <div class="fit-side-footer">${footer}</div>
  </aside>`;
}

export function fitnessPage(s,v){
  const at=v.fitDate||s.today,filter=workKinds.includes(s.map.get(v.fitFilter)?.kind)?v.fitFilter:'';
  const w=trainingWeek(s,at,filter);
  const tab=v.fitTab||'week',thisWeek=w.start===monday(s.today);
  const chosen=w.days.find(d=>d.on===(v.fitDay||(tab==='week'?at:'')));
  const plan=w.plans.find(i=>i.id===v.fitFocus)||w.plans.find(i=>when(i)===chosen?.on)||
    w.plans.find(i=>when(i)>=s.today)||w.plans[0];
  const newPlan=tab==='plans'||entryDate(s,v)>s.today;
  const heading=weekLabel(w.start,w.end);
  const viewTabs=views.map(([key,name])=>`<button type="button" data-fit="view" data-view="${key}"
    aria-pressed="${key===tab}">${key==='week'&&!thisWeek?'当周':name}</button>`).join('');
  return `<div class="fit-page">
    <div class="fit-board">
      <header class="fit-head">
        <h1>健身</h1>
        <div class="fit-tabs" role="group" aria-label="健身视图">${viewTabs}</div>
        <div class="fit-controls">
          ${linkedChoices(w,filter)}
          ${addButton(newPlan)}
        </div>
      </header>
      <section class="fit-metrics" aria-label="每周汇总" aria-live="polite">
        <div class="fit-total">已训练 <span><strong>${w.minutes}</strong> 分钟</span></div>
        <div class="fit-stats"><span>完成 <b>${w.sessions.length}</b> 次</span><span>训练天数 <b>${w.activeDays}</b> 天</span></div>
        <div class="fit-plan-total">待完成计划 <span><strong>${w.plannedMinutes}</strong> 分钟</span></div>
      </section>
      <div class="fit-columns">
        <div class="fit-primary">
          <div class="fit-period">
            <h2>${heading}</h2>
            <div class="fit-nav">
              <button type="button" data-fit="prev" title="上一周" aria-label="上一周" ${w.start<=earliest?'disabled':''}>${I('left',15)}</button>
              <button type="button" data-fit="today">${thisWeek?tab==='week'?'今天':'本周':'回本周'}</button>
              <button type="button" data-fit="next" title="下一周" aria-label="下一周" ${w.end>=latest?'disabled':''}>${I('right',15)}</button>
            </div>
          </div>
          <div class="fit-chart" role="group" aria-label="每日训练分钟，按日期筛选">${bars(w,s.today,chosen?.on)}</div>
          ${workoutLog(w,tab,chosen,plan?.id,s.today)}
        </div>
        ${planSide(s,w,plan,tab)}
      </div>
    </div>
    <p class="fit-foot">训练保存在 <a href="#records">生活记录</a>。周汇总按已完成训练的实际时长计算，另行计时不重复相加。</p>
  </div>`;
}

// Keep the same life record on completion. All selected relation changes
// are saved with it, leaving its body, activity log and calendar slots intact.
export function trainingActions(current,linked,values,selected){
  const title=values.title.trim(),minutes=Number(values.minutes);
  if(!title)throw Error('请填写训练内容');
  if(!Number.isSafeInteger(minutes)||minutes<1||minutes>1440)throw Error('训练时长应为 1 到 1440 的整数分钟');
  const details={category,on:values.on,summary:values.summary.trim(),trainingMinutes:minutes};
  if(values.trainingStatus)details.trainingStatus=values.trainingStatus;
  const targets=new Set(selected.filter(Boolean));
  if(!current)return [{op:'create',kind:'life',title,details,links:[...targets]}];
  const actions=[];
  if(current.title!==title||Object.entries(details).some(([k,v])=>v!==(current.details[k]??'')))
    actions.push({op:'update',id:current.id,rev:current.rev,title,details});
  for(const {id} of linked)if(!targets.delete(id))actions.push({op:'link',id:current.id,target:id,role:'related',remove:true});
  for(const target of targets)actions.push({op:'link',id:current.id,target,role:'related'});
  return actions;
}

function linkField(s,linked,kind,filter){
  const existing=linked.filter(x=>x.kind===kind);
  const options=s.byKind[kind].filter(x=>active(x)&&!existing.includes(x)).map(x=>[x.id,x.title]);
  const first=existing[0];
  if(first)options.unshift([first.id,first.title]);
  const extra=existing.slice(1).map(x=>`<label class="checklabel"><input type="checkbox" name="keep" value="${h(x.id)}" checked>保留关联 · ${h(x.title)}</label>`).join('');
  return `<div>${select('关联'+labels[kind],kind,[['','不关联'],...options],first?.id||filter||'')}${extra}</div>`;
}

function scheduleTraining(app,id,slotId){
  const {s}=app,item=s.map.get(id);
  if(trainingStatus(item,s.today,s.zone)!=='planned')return app.toast('训练计划已变化，请重新查看。');
  const existing=bookings(s,item);
  const slot=slotId?existing.find(x=>x.id===slotId):existing[0];
  if(slotId&&!slot)return app.toast('日历时段已变化，请重新查看。');
  openCalendarSlot(app,slot?{prev:slot.id}:{item,date:when(item),length:item.details.trainingMinutes});
}

export function editTraining(app,item,{complete=false,plan=false}={}){
  const {s,v}=app;
  const status=trainingStatus(item,s.today,s.zone),pending=status==='planned';
  if(complete&&!pending)throw Error('训练计划已变化，请重新查看。');
  const linked=item?trainingLinks(s,[item]).get(item.id):[];
  const slots=item?bookings(s,item):[];
  const focus=entryDate(s,v);
  const on=complete&&when(item)>s.today?s.today:item?.details.on||focus;
  const asPlan=date=>item?pending&&!complete:plan||date>s.today;
  const heading=planned=>complete?'确认完成训练':item?planned?'调整计划':'编辑训练':planned?'安排训练':'记录训练';
  const submit=planned=>complete?'确认完成':item?'保存修改':planned?'保存计划':'保存训练';
  const dateLabel=planned=>complete?'实际日期':planned?'计划日期':'训练日期';
  const minutesLabel=planned=>complete?'实际时长（分钟）':planned?'预计时长（分钟）':'时长（分钟）';
  const initial=asPlan(on),canSchedule=!slots.length&&(!item||initial);
  const hint=complete?`<p class="fit-original">原计划 ${when(item)} · ${item.details.trainingMinutes} 分钟</p>`:'';
  const booked=slots.length?`<p class="fit-original">已有时段 ${slots.map(x=>x.day+' '+x.time).join('、')}。保存训练不会移动时段。</p>`:'';
  const html=`<div class="fit-form">
    ${hint}
    ${field('训练内容','title',item?.title||'','text','required maxlength="240" placeholder="例如，慢跑 5 公里"')}
    <div class="fit-pair">
      ${field(dateLabel(initial),'on',on,'date',`required min="${earliest}" max="${item&&!initial?s.today:latest}"`)}
      ${field(minutesLabel(initial),'minutes',item?.details.trainingMinutes??'','number','required min="1" max="1440" step="1" inputmode="numeric" placeholder="分钟"')}
    </div>
    ${canSchedule?`<label class="checklabel fit-book" ${initial?'':'hidden'}><input type="checkbox" name="book" value="1">保存计划后安排日历时段</label>`:''}
    ${booked}
    <div class="fit-pair">${workKinds.map(kind=>linkField(s,linked,kind,item?'':v.fitFilter)).join('')}</div>
    ${area('备注','summary',item?.details.summary,2,'maxlength="8000" placeholder="选填"')}
  </div>`;
  app.editor.showRecord('训练',heading(initial),html,async(values,form)=>{
    const planned=asPlan(values.on);
    if(!planned&&values.on>s.today)throw Error('实际训练日期不能晚于今天。');
    const selected=[values.project,values.goal,...form.getAll('keep')];
    if(!item||complete)values.trainingStatus=planned?'planned':'completed';
    const actions=trainingActions(item,linked,values,selected);
    const receipt=actions.length?await app.execute(actions,s.version):null;
    if(v!==app.v)return;
    const id=item?.id||receipt?.result[0].id;
    if(v.name==='fitness'){
      v.fitDate=values.on;
      v.fitDay=values.on;
      if(complete||(!item&&v.fitTab==='history'&&planned))v.fitTab='week';
      v.fitFocus=planned?id:'';
      app.render();
    }
    if(planned&&values.book&&canSchedule){
      scheduleTraining(app,id);
      return false;
    }
  },submit(initial));
  if(!item&&!plan){
    const form=document.querySelector('#modal #editor'),date=form.elements.on;
    const sync=()=>{
      const planned=asPlan(date.value);
      form.querySelector('#editor-title').textContent=heading(planned);
      form.querySelector('[type=submit]').textContent=submit(planned);
      date.labels[0].querySelector('span').textContent=dateLabel(planned);
      form.elements.minutes.labels[0].querySelector('span').textContent=minutesLabel(planned);
      form.querySelector('.fit-book').hidden=!planned;
    };
    date.addEventListener('input',sync);
    date.addEventListener('change',sync);
  }
}

export function bindFitnessPage(app,desk){
  const {s,v}=app;
  const page=desk.querySelector('.fit-page');
  if(!page)return;
  const filter=page.querySelector('[data-fit-filter]');
  if(filter)filter.onchange=()=>{
    v.fitFilter=filter.value;
    v.fitFocus='';
    app.render();
    desk.querySelector('[data-fit-filter]')?.focus({preventScroll:true});
  };
  page.onclick=e=>{
    const b=e.target.closest('[data-fit]');
    if(!b||b.disabled)return;
    const action=b.dataset.fit,item=s.map.get(b.dataset.ref);
    if(action==='new'||action==='new-plan')return editTraining(app,null,{plan:action==='new-plan'||v.fitTab==='plans'});
    if(['open','edit','complete','schedule','focus'].includes(action)&&!isWorkout(item))return app.toast('训练记录已变化，请重新查看。');
    if(action==='open'||action==='edit'||action==='complete')return editTraining(app,item,{complete:action==='complete'});
    if(action==='schedule')return scheduleTraining(app,item.id,b.dataset.slot);
    v.fitFocus='';
    let selector='[data-fit="'+action+'"]';
    if(action==='focus'){
      v.fitFocus=item.id;
      selector='.fit-side [data-fit="complete"]';
    }else if(action==='view'||action==='goto'||action==='all'){
      v.fitTab=b.dataset.view||v.fitTab;
      v.fitDay='';
      if(v.fitTab==='week'&&monday(v.fitDate||s.today)===monday(s.today))v.fitDate=s.today;
      selector='[data-fit="view"][data-view="'+v.fitTab+'"]';
    }else if(action==='day'){
      v.fitDay=v.fitDay===b.dataset.date&&(v.fitTab||'week')!=='week'?'':b.dataset.date;
      if(v.fitDay&&v.fitTab==='history'&&v.fitDay>s.today)v.fitTab='week';
      selector='[data-fit="day"][data-date="'+b.dataset.date+'"]';
    }else{
      const from=v.fitDay||v.fitDate||s.today;
      v.fitDay='';
      if(action==='today')v.fitDate=s.today;
      if(action==='next'||action==='prev'){
        const date=shift(from,action==='next'?7:-7);
        v.fitDate=date>latest?latest:date<earliest?earliest:date;
      }
    }
    app.render();
    desk.querySelector('.fit-page '+selector)?.focus({preventScroll:action!=='focus'});
  };
}
