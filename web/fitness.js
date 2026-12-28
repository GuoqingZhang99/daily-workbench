import {I,h,active,labels,ref,fmt,week,monday,shift} from './ui.js';
import {area,field,select} from './editors.js';

const category='健身训练';
const earliest='1900-01-01',latest='2199-12-31';
const duration=n=>Number.isSafeInteger(n)&&n>0&&n<=1440;
const isWorkout=i=>i.kind==='life'&&!i.archived&&i.details.category===category&&duration(i.details.trainingMinutes);
const workKinds=['project','goal'];

// Use the recorded local date, never the creation timestamp or appointment.
// One life item can be linked to several things but counts only once.
export function trainingWeek(s,at){
  const start=monday(at),end=shift(start,6);
  const days=Array.from({length:7},(_,n)=>({on:shift(start,n),count:0,minutes:0}));
  const byDate=new Map(days.map(day=>[day.on,day]));
  const sessions=[];
  let minutes=0;
  for(const item of s.byKind.life){
    const day=byDate.get(item.details.on);
    if(!day||!isWorkout(item))continue;
    const time=item.details.trainingMinutes;
    sessions.push(item);
    minutes+=time;
    day.minutes+=time;
    day.count++;
  }
  sessions.sort((a,b)=>b.details.on.localeCompare(a.details.on)||b.created.localeCompare(a.created));
  return {start,end,days,sessions,minutes,activeDays:days.filter(d=>d.count).length};
}

function trainingLinks(s,items){
  const links=new Map(items.map(i=>[i.id,[]]));
  for(const {src,dst,role} of s.edges){
    if(role!=='related')continue;
    const from=links.has(src)?src:dst,targets=links.get(from);
    if(!targets)continue;
    const other=s.map.get(from===src?dst:src);
    if(other&&workKinds.includes(other.kind))targets.push(other);
  }
  return links;
}

function weekLabel(start,end){
  const y=start.slice(0,4),next=end.slice(0,4);
  return y+' 年 '+fmt(start)+' 至 '+(y===next?'':next+' 年 ')+fmt(end);
}
const addButton=()=>`<button type="button" class="btn primary" data-fit="new">${I('plus',16)}记录训练</button>`;
function bars(w,today,selected){
  const peak=Math.max(1,...w.days.map(d=>d.minutes));
  return w.days.map(({on,count,minutes})=>{
    const caption=fmt(on)+' '+week(on)+' · '+(count?count+' 次，'+minutes+' 分钟':'没有训练');
    const day=on.slice(-2);
    return `<button type="button" class="fit-day" data-fit="day" data-date="${on}" aria-label="${caption}"
        title="${caption}" aria-pressed="${selected===on}" ${today===on?'aria-current="date"':''} ${on>latest?'disabled':''}>
      <b>${minutes||'—'}</b>
      <span class="fit-track${minutes?'':' fit-zero'}"><span style="height:${Math.round(100*minutes/peak)}%"></span></span>
      <span class="fit-caption">${week(on)} <strong>${+day}</strong></span>
    </button>`;
  }).join('');
}
function sessionRow(item,links){
  const {on,summary,trainingMinutes}=item.details;
  return `<li class="fit-entry" data-workout="${h(item.id)}">
    <time datetime="${on}">${fmt(on)}<span>${week(on)}</span></time>
    <div class="fit-copy">${ref(item.id,item.title,'fit-title')}
      ${summary?`<p title="${h(summary)}">${h(summary)}</p>`:''}
    </div>
    <div class="fit-links">${links.map(x=>`<a href="#item/${h(x.id)}" title="${labels[x.kind]} · ${h(x.title)}">${I(x.kind==='goal'?'target':'project',14)}<span>${h(x.title)}</span></a>`).join('')}</div>
    <strong class="fit-duration">${trainingMinutes} 分钟</strong>
    <button class="btn icon" type="button" data-fit="edit" data-ref="${h(item.id)}" aria-label="编辑训练 · ${h(item.title)}" title="编辑训练">${I('edit',16)}</button>
  </li>`;
}

export function fitnessPage(s,v){
  const w=trainingWeek(s,v.fitDate||s.today),thisWeek=w.start===monday(s.today);
  const chosen=w.days.find(d=>d.on===v.fitDay);
  const visible=chosen?w.sessions.filter(i=>i.details.on===chosen.on):w.sessions;
  const links=trainingLinks(s,visible);
  return `<div class="fit-page">
    <header class="page-head"><div><h1>健身</h1><p>${weekLabel(w.start,w.end)}</p></div>
      <div class="fit-controls">
        <div class="date-nav">
          <button class="btn icon" type="button" data-fit="prev" title="上一周" aria-label="上一周" ${w.start<=earliest?'disabled':''}>${I('left',16)}</button>
          <button class="btn" type="button" data-fit="today">${thisWeek?'本周':'回本周'}</button>
          <button class="btn icon" type="button" data-fit="next" title="下一周" aria-label="下一周" ${w.end>=latest?'disabled':''}>${I('right',16)}</button>
        </div>${addButton()}
      </div>
    </header>
    <section class="fit-overview" aria-label="每周汇总">
      <div class="fit-metrics">
        <h2>${thisWeek?'本周':'当周'}训练</h2>
        <div class="fit-total"><strong>${w.minutes}</strong> 分钟</div>
        <div class="fit-stats"><span>共 <b>${w.sessions.length}</b> 次</span><span>训练 <b>${w.activeDays}</b> 天</span></div>
      </div>
      <div class="fit-chart" role="group" aria-label="每日训练分钟，按日期筛选">${bars(w,s.today,v.fitDay)}</div>
    </section>
    <section class="fit-log" aria-label="训练记录">
      <header><h2>训练记录 <small>${visible.length}</small></h2>
        ${chosen?`<span class="fit-filter">${fmt(chosen.on)} · ${chosen.minutes} 分钟</span>
          <button type="button" class="btn text" data-fit="all">查看全周</button>`:
          '<span>选择上方日期查看当天记录</span>'}
      </header>
      ${visible.length?`<ul>${visible.map(i=>sessionRow(i,links.get(i.id))).join('')}</ul>`:
        `<div class="fit-empty">${I('bars',24)}<span>${chosen?'这一天':'这一周'}还没有训练记录</span>
          <button type="button" class="btn text" data-fit="new">${I('plus',15)}记一条训练</button></div>`}
    </section>
    <p class="fit-foot">记录也保存在 <a href="#records">阅读与记录</a> 的生活分类。每次训练只统计一次，归档后不计入汇总。</p>
  </div>`;
}

// Change only training fields and the project / goal relations the user selected.
// The transaction preserves every other relationship and the item's Markdown body.
export function trainingActions(current,linked,values,selected){
  const title=values.title.trim(),minutes=Number(values.minutes);
  if(!title)throw Error('请填写训练内容');
  if(!duration(minutes))throw Error('训练时长应为 1 到 1440 的整数分钟');
  const details={category,on:values.on,summary:values.summary.trim(),trainingMinutes:minutes};
  const targets=new Set(selected.filter(Boolean));
  if(!current)return [{op:'create',kind:'life',title,details,links:[...targets]}];
  const actions=[];
  if(current.title!==title||Object.entries(details).some(([k,v])=>v!==(current.details[k]??'')))
    actions.push({op:'update',id:current.id,rev:current.rev,title,details});
  for(const {id} of linked)if(!targets.delete(id))actions.push({op:'link',id:current.id,target:id,role:'related',remove:true});
  for(const target of targets)actions.push({op:'link',id:current.id,target,role:'related'});
  return actions;
}

function editTraining(app,item){
  const {s,v}=app;
  const linked=item?trainingLinks(s,[item]).get(item.id):[];
  // A record may have extra relationships from the general editor.
  const fieldFor=kind=>{
    const existing=linked.filter(x=>x.kind===kind);
    const options=s.byKind[kind].filter(x=>active(x)&&!existing.includes(x)).map(x=>[x.id,x.title]);
    const first=existing[0];
    if(first)options.unshift([first.id,first.title]);
    const extra=existing.slice(1).map(x=>`<label class="checklabel"><input type="checkbox" name="keep" value="${h(x.id)}" checked>保留关联 · ${h(x.title)}</label>`).join('');
    return `<div>${select('关联'+labels[kind],kind,[['','不关联'],...options],first?.id||'')}${extra}</div>`;
  };
  const focus=v.fitDate||s.today;
  const on=item?.details.on||v.fitDay||(monday(focus)===monday(s.today)?s.today:focus);
  const html=`<div class="fit-form">
    ${field('训练内容','title',item?.title||'','text','required maxlength="240" placeholder="例如，慢跑 5 公里"')}
    <div class="fit-pair">
      ${field('训练日期','on',on,'date',`required min="${earliest}" max="${latest}"`)}
      ${field('时长（分钟）','minutes',item?.details.trainingMinutes??'','number','required min="1" max="1440" step="1" inputmode="numeric" placeholder="分钟"')}
    </div>
    <div class="fit-pair">${workKinds.map(fieldFor).join('')}</div>
    ${area('备注','summary',item?.details.summary,3,'maxlength="8000" placeholder="选填"')}
  </div>`;
  app.editor.show(item?'编辑训练':'记录训练',html,async(values,form)=>{
    const selected=[values.project,values.goal,...form.getAll('keep')];
    const actions=trainingActions(item,linked,values,selected);
    if(!actions.length)return;
    await app.execute(actions,s.version);
    if(v!==app.v)return;
    v.fitDate=values.on;
    if(v.fitDay)v.fitDay=values.on;
    app.render();
  },item?'保存修改':'保存训练');
}

export function bindFitnessPage(app,desk){
  const {s,v}=app;
  const page=desk.querySelector('.fit-page');
  if(!page)return;
  page.onclick=e=>{
    const b=e.target.closest('[data-fit]');
    if(!b||b.disabled)return;
    const action=b.dataset.fit;
    if(action==='new')return editTraining(app);
    if(action==='edit'){
      const item=s.map.get(b.dataset.ref);
      if(item&&isWorkout(item))editTraining(app,item);
      return;
    }
    if(action==='day')v.fitDay=v.fitDay===b.dataset.date?'':b.dataset.date;
    else{
      v.fitDay='';
      if(action==='today')v.fitDate=s.today;
      if(action==='next'||action==='prev'){
        const date=shift(v.fitDate||s.today,action==='next'?7:-7);
        v.fitDate=date>latest?latest:date<earliest?earliest:date;
      }
    }
    app.render();
    const selector=action==='day'?`[data-date="${b.dataset.date}"]`:`[data-fit="${action==='all'?'today':action}"]`;
    desk.querySelector('.fit-page '+selector)?.focus({preventScroll:true});
  };
}
