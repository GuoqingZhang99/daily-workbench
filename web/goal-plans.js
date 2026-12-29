import {I,h,active,iconBtn,names,option,priorities} from './ui.js';
import {progressByProject} from './project-progress.js';
import {statusMark,workStatus} from './work-status.js';
import {sortColumns,compactSort} from './goal-sort.js';
export {planSortKey,nextPlanSort,sortedPlans} from './goal-sort.js';

const first=p=>p.start||p.due;
const last=p=>p.due||p.start;
const byDate=(a,b)=>first(a).localeCompare(first(b))||last(a).localeCompare(last(b));

// Only the plan's own projects occupy its stages. A support link may
// contribute to the totals below, but never consumes a planned project.
function counts({item,primary}){
  const expected=item.details.estimate,created=primary.projects;
  const number=(label,n)=>`<span>${label} <b>${h(n)}</b></span>`;
  const gap=expected-created;
  return `<div class="gpl-counts">${expected?number('预定',expected):'<span>预定未填</span>'}
    ${number('已建',created)}${expected?number(gap<0?'多建':'待建',Math.abs(gap)):''}
    ${number('已交付',primary.delivered)}</div>`;
}

function hint(s,p,entry,progress,bodies){
  const {nextId,nextText,progressId,phase}=p.details;
  if(active(p)){
    const next=nextId?entry.children.find(t=>t.id===nextId&&active(t))?.title:nextText;
    if(next)return '下一步 · '+next;
  }
  const fact=s.facts?.get(progressId),source=fact?.source&&s.map.get(fact.source);
  const visible=fact?.project===p.id&&!fact.privateSource&&
    (!fact.source||source&&!source.archived&&!source.details.private&&!source.details.trashedAt);
  const event=progress?.latest;
  if(visible&&(!event||fact.confirmed>event.at)){
    const body=bodies.get(fact.source);
    if(source&&(source.rev!==fact.source_rev||body&&body.status!=='ok'||
      (body?.hash??null)!==(fact.source_hash??null)))return '进展依据已变化';
    return '进展 · '+fact.result;
  }
  if(event){
    if(event.result&&!event.changed)return '成果 · '+event.result;
    const action=event.kind==='reopened'?'已重开':event.kind==='cancelled'?'已取消':'已完成';
    return action+' · '+event.item.title;
  }
  return phase||'';
}

// Fit the two known bounds, including projects outside the plan period.
// Never substitute today's date for a missing endpoint.
function scale(plan,dated,today,ui){
  let from=first(plan)||first(dated[0]),to=last(plan)||last(dated[0]);
  for(const p of dated){
    if(first(p)<from)from=first(p);
    if(last(p)>to)to=last(p);
  }
  const start=Date.parse(from),span=Date.parse(to)-start;
  const x=day=>span?(Date.parse(day)-start)*100/span:50;
  const current=from<=today&&today<=to;
  const mark=current?`<i class="gpl-today" style="left:${x(today)}%"></i>`:'';
  const middle=current&&x(today)>40&&x(today)<60?`<span class="gpl-now" style="left:${x(today)}%">今天</span>`:'';
  const ticks=from===to?`<span class="gpl-single">${ui.date(from)}</span>`:
    `<span>${ui.date(from)}</span>${middle}<span>${ui.date(to)}</span>`;
  const top=`<div class="gpl-axis"><span>项目与进展</span><div class="gpl-ticks">${ticks}</div></div>`;
  function bar(p){
    const a=x(first(p)),b=x(last(p));
    const type=a!==b?'range':p.start&&p.due?'day':p.due?'end':'start';
    return `<span class="gpl-track" aria-hidden="true">${mark}
      <i class="gpl-${type}" style="left:${a}%;width:${b-a}%"></i></span>`;
  }
  return {top,bar};
}

function period(s,p,axis,ui,label){
  const {start,due}=p;
  const dates=start&&due?start===due?ui.date(start):ui.date(start)+' 至 '+ui.date(due):
    start?ui.date(start)+' 开始':due?ui.date(due)+(label?'':' 截止'):'';
  const body=(axis?axis.bar(p):'')+`<span class="gpl-dates">${dates}${statusMark(s,p,'due')}</span>`;
  if(!active(p))return `<div class="gpl-period">${body}</div>`;
  const action=(dates?'调整日期':'设置日期')+' · '+p.title+(dates?' · '+dates:'')+(label?' · '+label:'');
  return `<button type="button" class="gpl-period" data-do="edit" data-id="${h(p.id)}"
    aria-label="${h(action)}" title="${h(action)}">${dates?body:I('calendar',14)+'设置日期'}</button>`;
}

// Share these indexes across all expanded plans in one render. A collection
// of collapsed summaries only reads the existing goal model.
function execution(s){
  return {progress:progressByProject(s),bodies:new Map((s.bodies||[]).map(b=>[b.target,b]))};
}

function work(s,model,entry,ui,data){
  const {item:plan,children:projects}=entry;
  const dated=projects.filter(first).sort(byDate),undated=projects.filter(p=>!first(p));
  const axis=dated.length?scale(plan,dated,s.today,ui):null;
  function row(p){
    const note=hint(s,p,model.byId.get(p.id),data.progress.get(p.id),data.bodies);
    const owner='更改所属规划 · '+h(p.title);
    const move=p.archived?'':`<button type="button" class="gp-link" data-do="goal-parent" data-id="${h(p.id)}"
      aria-label="${owner}" title="${owner}">归属</button>`;
    const {when,timing}=workStatus(s,p);
    return `<div class="gpl-row${when==='overdue'?' gpl-late':''}" data-gpl-project="${h(p.id)}" data-item="${h(p.id)}" data-gpl-state="${h(p.state)}">
      <div class="gpl-info">
        <div class="gpl-name"><span>${p.archived?'已交付 · 归档':ui.state(p)}</span><a href="#item/${h(p.id)}" title="${h(p.title)}">${h(p.title)}</a></div>
        ${note?`<div class="gpl-hint" title="${h(note)}">${h(note)}</div>`:''}
      </div>
      ${period(s,p,first(p)?axis:null,ui,timing)}
      <div class="gpl-tools">${ui.peek(p)}${move}</div>
    </div>`;
  }
  const actions=active(plan)?`<div class="gpl-add">
    <button type="button" class="gp-link" data-do="breakdown" data-id="${h(plan.id)}">${I('calendar',14)}分段规划</button>
    ${ui.add('project',plan.id,'添加项目')}</div>`:'';
  return `${ui.criterion(entry)}
    <section class="gpl-work" aria-label="规划的直属项目">
      <div class="gpl-head"><h3>直属项目</h3>${counts(entry)}${actions}</div>
      ${axis?axis.top+dated.map(row).join(''):''}
      ${undated.length?`<div class="gpl-undated">未排期 · ${undated.length}</div>${undated.map(row).join('')}`:''}
      ${!projects.length?'<div class="gpl-empty">暂无直属项目</div>':''}${ui.excluded(entry)}
    </section>${ui.contributions(entry)}`;
}

export function planDetail(s,v,model,plan,ui){
  const entry=model.byId.get(plan.id);
  return ui.heading(entry)+work(s,model,entry,ui,entry.children.length?execution(s):null);
}

const key=(id,part='plan')=>'gpl-'+part+'-'+encodeURIComponent(id);

function navigation(rows,m,current,shown,order){
  const label=shown?'收起规划目录':'展开规划目录';
  const items=rows.map(p=>{
    const parent=m.byId.get(p.id).parent;
    const name=p.title+' · '+(parent?.title||'独立规划')+' · '+names[p.state];
    return `<button type="button" data-plan-jump="${h(p.id)}" aria-controls="${key(p.id)}"
      ${p.id===current?'aria-current="true"':''} aria-label="定位 · ${h(name)}" title="${h(name)}">
      <i data-state="${h(p.state)}"></i><span>${h(p.title)}</span></button>`;
  });
  return `<div class="gpl-navigation">
    <button type="button" class="gpl-directory-toggle" data-plan-directory aria-controls="gpl-directory"
      aria-expanded="${shown}" aria-label="${label}" title="${label}">${I('list',16)}<span>规划目录</span>${I('left',14)}</button>
    <nav id="gpl-directory" class="gpl-directory" aria-label="规划目录"${shown?'':' hidden'}>${items.join('')}</nav>
    <div class="gpl-locator">
      <button type="button" class="gp-link" data-plan-here title="展开并定位所选规划" aria-label="定位所选规划">${I('target',14)}定位</button>
      <select data-plan-locate aria-label="定位规划">${rows.map((p,i)=>{
        const parent=m.byId.get(p.id).parent;
        return option(p.id,(i+1)+' / '+rows.length+'　'+p.title+' · '+(parent?.title||'独立规划'),current);
      }).join('')}</select>
      ${compactSort('plan',order)}
    </div></div>`;
}

function planPeriod(p,ui){
  if(p.start&&p.due)return p.start===p.due?ui.date(p.start):ui.date(p.start)+' 至 '+ui.date(p.due);
  return p.start?ui.date(p.start)+' 开始':p.due?ui.date(p.due)+' 截止':'未排期';
}

function summary(s,entry,ui,open){
  const {item:p,parent,totals:t}=entry,id=h(p.id),title=h(p.title);
  const period=planPeriod(p,ui);
  const timing=workStatus(s,p).timing;
  const amount=(done,count)=>count?done+' / '+count:'—';
  const description='项目交付 '+amount(t.delivered,t.projects)+'，任务完成 '+amount(t.done,t.tasks)+
    (entry.supports.length?'，含额外支持':'');
  const caption=h([names[p.state],parent?.title||'独立规划',period,timing,description].filter(Boolean).join('，'));
  return `<header class="gpl-summary gp-title-row">
    <h2><button type="button" data-plan-fold="${id}" aria-expanded="${open}" aria-controls="${key(p.id,'body')}"
      aria-label="${open?'收起':'展开'}规划 · ${title}" aria-description="${caption}"
      title="${title} · ${caption}">${I('right',16)}<span id="${key(p.id,'title')}">${title}</span></button></h2>
    ${ui.state(p)}
    <div class="gp-path">${parent?ui.toPage('targets',parent.id,parent.title):'<span>独立规划</span>'}</div>
    <span class="gpl-cycle" title="${h(period)}"><span>${h(period)}</span>${statusMark(s,p,'due')}</span>
    <span class="gpl-project-total" title="${description}"><span>交付</span>${I('project',13)}${amount(t.delivered,t.projects)}</span>
    <span class="gpl-task-total" title="${description}"><span>任务</span>${I('check',13)}${ui.meter(t.done,t.tasks)}${amount(t.done,t.tasks)}</span>
    <div class="gpl-plan-tools">
      <button type="button" class="gp-link" data-plan-pick="${id}" aria-label="单项查看 · ${title}" title="单项查看 · ${title}">${I('peek',14)}<span>单项</span></button>
      ${iconBtn('edit','edit','编辑规划 · '+p.title,p.id,'gp-icon')}
    </div>
  </header>`;
}

function planActions({item,parent}){
  const id=h(item.id);
  return `<div class="gpl-plan-actions">
    ${item.priority?`<span>${h(priorities[item.priority])}优先级</span>`:''}
    <button type="button" class="gp-link" data-do="goal-parent" data-id="${id}">${parent?'更改归属':'关联目标'}</button>
    <button type="button" class="gp-link" data-do="state" data-id="${id}">更改状态</button>
  </div>`;
}

export function planCollection(s,v,m,rows,ui,fold,order){
  const current=rows.find(p=>p.id===(v.planPosition||v.goalSelected))?.id||rows[0]?.id;
  let data;
  const list=rows.map(p=>{
    const entry=m.byId.get(p.id),open=fold.open(p.id),titleId=key(p.id,'title');
    if(open&&entry.children.length)data??=execution(s);
    return `<article class="gp-detail" data-gp-current="${h(p.id)}" id="${key(p.id)}" aria-labelledby="${titleId}">
      ${summary(s,entry,ui,open)}
      <div class="gpl-body" role="group" data-plan-body="${h(p.id)}" id="${key(p.id,'body')}" aria-labelledby="${titleId}"${open?'':' hidden'}>
        ${open?planActions(entry)+work(s,m,entry,ui,data):''}
      </div></article>`;
  });
  return `<div class="gpl-browser" data-directory="${fold.directory?'open':'closed'}">
    ${navigation(rows,m,current,fold.directory,order)}
    <div class="gpl-collection">
      <div class="gpl-columns" role="group" aria-label="规划排序">${sortColumns('plan',order)}</div>
      ${list.join('')}
    </div></div>`;
}
