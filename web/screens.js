import {stageOf,stageLabel,stages,flagsOf} from './task-state.js';
import {modeBar} from './home-modes.js';
import {atlasHome} from './atlas-home.js';
import {calendarBar,googleInCell,googleOnDay} from './google-calendar.js';
import {connectionsPanel} from './connections.js';
import {I,h,btn,iconBtn,mono,labels,kinds,names,priorities,active,shift,monday,fmt,week,stamp,pill,status,ref,empty,panel,meter,ratio,titleOf,membership,projectInfo,sectionNames,relationTitles,option,totals} from './ui.js';
import {bar,rail,projectTile} from './studio.js';
import {library} from './library.js';
import {planner} from './planner.js';
import {taskTools,filteredTasks,projectTimeline,listLimit} from './portfolio.js';
import {today} from './today.js';
import {milestones,milestoneBar} from './inspect.js';
const newBtn=(kind,title='新建'+labels[kind],parent='',cls='primary')=>btn('create',h(title),'plus',cls,kind,'data-parent="'+parent+'"');
const toggle=(v,opts,key='tab')=>`<div class="seg">${opts.map(([id,n])=>btn(key,h(n),'',v===id?'chosen':'',id)).join('')}</div>`;
const dateNav=(today,where)=>`<div class="date-nav">${iconBtn('prev','left','上一期')}${btn('today',today?'今天':'回今天','','',where)}${iconBtn('next','right','下一期')}</div>`;
const header=(title,sub,tools='')=>`<header class="page-head"><div><h1>${title}</h1><p>${sub}</p></div><div class="row gap wrap">${tools}</div></header>`;
const row=(item,meta='',right='',icon='')=>`<div class="row data-row">${I(icon||kinds[item.kind])}<div class="grow">${ref(item.id,item.title,'strong')}${meta?'<div class="muted small">'+meta+'</div>':''}</div>${iconBtn('peek','peek','预览 · '+item.title,item.id,'peek-btn')}${right}</div>`;
const pendingFB=s=>s.byKind.feedback.filter(active);
const pendingProjects=s=>s.byKind.project.filter(active);
export function shell(s,route,body,offline){
  const r=route.name,selected=r==='item'?({project:'projects',task:'tasks',goal:'goals',plan:'goals',feedback:'feedback'})[s.map.get(route.id)?.kind]||'records':r;
  return rail(s,selected,offline,route,sectionNames)+`<div class="main">
      ${modeBar(s,route)}${bar(s,selected,offline,route,sectionNames)}
      <main>${body}</main>
    </div>`;
}
function taskRow(s,t,{date=s.today,why=[],plan=false,historic=false}={}){
  const p=t.parent?s.map.get(t.parent):null,done=t.state==='done',showDue=t.due&&active(t);
  if(historic)return `<div class="task-row completed" data-item="${t.id}"><span class="round checked">${I('check',14)}</span><div class="grow">${ref(t.id,t.title,'task-title')}</div>${!done?pill('当前'+stageLabel(t)):''}${iconBtn('peek','peek','预览 · '+t.title,t.id,'peek-btn')}</div>`;
  const slot=s.activeSlots.filter(x=>x.target===t.id&&x.day===date);
  const note=[p?.title||'独立任务',slot.length?slot.map(x=>x.time).join(' / '):'',why.filter(x=>x!=='时段').join(' · ')].filter(Boolean);
  return `<div class="task-row ${done?'completed':''}" data-item="${t.id}">
    <button class="round ${done?'checked':''} pr${t.priority}" data-do="toggle" data-id="${t.id}" title="${done?'重新打开':'完成任务'}" aria-label="${done?'重开':'完成'} ${h(t.title)}">${done?I('check',14):''}</button>
    <div class="grow"><div class="row wrap">${ref(t.id,t.title,'task-title')}${flagsOf(t).important&&!done?pill('重要','coral'):''}${flagsOf(t).urgent&&!done?pill('紧急','gold'):''}<button type="button" aria-haspopup="menu" data-do="stage-picker" data-id="${t.id}" class="state-inline">${status(t)}</button></div>
    <div class="task-meta">${note.map(h).join('<i>·</i>')}</div></div>
    ${showDue?`<span class="due ${t.due<s.today?'late':''}">${t.due===s.today?'今天到期':(t.due<s.today?'逾期 ':'')+fmt(t.due)}</span>`:''}
    ${!plan?iconBtn('peek','peek','预览 · '+t.title,t.id,'peek-btn'):''}
    ${active(t)?(plan?iconBtn('schedule','calendar','安排时段',t.id):iconBtn('taskmenu','more','任务操作',t.id)) : ''}
  </div>`
}
const projectCard=projectTile;
function weekStrip(s,date){
  return `<div class="week-strip">${Array.from({length:7},(_,i)=>shift(monday(date),i)).map(d=>{
    const slots=s.activeSlots.filter(x=>x.day===d);const events=s.commitments.filter(x=>x.unit==='day'&&x.active&&x.first===d);
    return `<button type="button" class="daypick ${d===date?'selected':''} ${d===s.today?'real':''}" data-do="date" data-id="${d}">
    <span>${week(d)}</span><b>${Number(d.slice(-2))}</b><small>${slots.length?'<i></i>':''}${events.length?'<i></i>':''}</small></button>`
  }).join('')}</div>`;
}
function bookCard(s,b){
  const d=b.details;
  return `<div class="book-card"><div class="book-spine">${I('book',22)}</div><div class="grow">${ref(b.id,b.title,'strong')}<div class="small muted">${h(d.author||names[b.state])} · ${d.position||0} / ${d.pages||'—'} ${h(d.unit||'页')}</div>${meter(d.position||0,d.pages,'gold')}</div>${iconBtn('peek','peek','预览 · '+b.title,b.id,'peek-btn')}${iconBtn('read','plus','记录阅读',b.id)}</div>`;
}
function home(s,v){
  if(v.homeMode)return v.homeMode.view(s,v);
  return v.name==='home'&&v.id==='atlas'?atlasHome(s,v):today(s,v,{bookCard});
}
function tasks(s,v){
  const current=v.tab||'list';
  const result=filteredTasks(s,v),list=result.slice(0,v.limit||150);
  const groups=Object.keys(stages);
  const group=k=>list.filter(t=>stageOf(t)===k);
  return `${header('任务','选择工作范围，切换清单、表格和看板。',newBtn('task','新建任务',v.project==='none'?'':v.project))}
    <div class="tools">${toggle(current,[['list','清单'],['table','表格'],['board','看板']])}
    <select id="project-filter" aria-label="按项目筛选">${option('','所有项目',v.project)+option('none','独立任务',v.project)+s.byKind.project.map(p=>option(p.id,p.title,v.project)).join('')}</select>
    <select id="state-filter" aria-label="按状态筛选">${option('all','所有状态',v.filter)+option('openOnly','未完成',v.filter)+groups.map(k=>option(k,stages[k],v.filter)).join('')}</select></div>
    ${taskTools(s,v,result.length)}
    ${current==='table'?taskTable(s,list):current==='board'?`<div class="board">${groups.filter(k=>k!=='cancelled'||group(k).length).map(k=>`<section data-lane="${k}"><h3>${stages[k]} <span>${group(k).length}</span></h3>${group(k).map(t=>`<div class="task-card" draggable="true" data-drag="${t.id}"><div class="row small muted">${h(t.parent?titleOf(s,t.parent):'独立任务')}<div class="grow"></div>${iconBtn('peek','peek','预览 · '+t.title,t.id,'peek-btn')}${iconBtn('taskmenu','more','操作',t.id)}</div>${ref(t.id,t.title,'strong')}<div class="bottom-row">${pill(priorities[t.priority],t.priority===3?'coral':'')}<small>${fmt(t.due)||'无期限'}</small></div></div>`).join('')}</section>`).join('')}</div>`:
    panel('任务清单 <span class="number">'+list.length+'</span>',list.map(t=>taskRow(s,t)).join('')||empty('当前范围没有任务'))}${listLimit(v,result.length)}`
}
function projects(s,v){
  const tab=v.tab||'active';
  const list=s.byKind.project.filter(x=>tab==='all'||(tab==='active'?active(x):tab==='need'?active(x)&&(!projectInfo(s,x).next||!projectInfo(s,x).fact):x.state===tab));
  return `${header('项目','查看已确认的成果与下一步，独立跟踪任务和里程碑。',newBtn('project'))}
    <div class="tools">${toggle(tab,[['active','推进中'],['need','待补进展'],['done','已完成'],['all','全部']])}<div class="grow"></div>${toggle(v.useTimeline?'line':'card',[['card','卡片'],['line','时间线']],'project-view')}</div>
    ${v.useTimeline?projectTimeline(s,v,list):'<div class="cards">'+(list.map(p=>projectCard(s,p)).join('')||empty('这里还没有项目',newBtn('project','添加一个项目','','text')))+'</div>'}`
}
function goals(s){
  const goals=s.byKind.goal, plans=s.byKind.plan;
  const block=i=>{
    const children=(s.children.get(i.id)||[]).filter(j=>!j.archived);
    const target=i.details.estimate,agg=totals(s,i);
    return `<div class="tree">${row(i,h(i.details.criterion||'尚未填入成果标准'),status(i))}
      <div class="tree-stats"><span>项目交付 ${agg.delivered} / ${agg.projects}</span><span>任务完成 ${agg.done} / ${agg.tasks}</span><span>占已建量 ${ratio(agg.done,agg.tasks)}</span><span>占预定量 ${agg.completeEstimate?ratio(agg.done,agg.planned):'未定齐'}</span></div>
      <div class="tree-children"><div class="row wrap small muted">${i.kind==='goal'?'规划':'项目'} · 已完成 ${children.filter(j=>j.state==='done').length} / ${children.length} ${target?' · 预定 '+target:''}<div class="grow"></div>${newBtn(i.kind==='goal'?'plan':'project',i.kind==='goal'?'添加规划':'添加项目',i.id,'text')}</div>
        ${children.map(ch=>ch.kind==='plan'?block(ch):row(ch,fmt(ch.due),status(ch))).join('')}</div></div>`
  };
  return header('目标与规划','按主归属查看层级，额外支持的目标通过关联反查。',newBtn('plan','新建规划','','outline')+newBtn('goal'))+
    `<div class="stack">${goals.map(g=>panel('目标',block(g))).join('')||panel('目标',empty('先记下想达成的结果。',newBtn('goal','添加目标','','text')))}
    ${plans.some(p=>!p.parent)?panel('独立规划',plans.filter(p=>!p.parent).map(block).join('')):''}
    ${s.byKind.project.some(p=>!p.parent)?panel('独立项目',s.byKind.project.filter(p=>!p.parent).map(i=>row(i,'',status(i))).join('')):''}</div>`
}

function feedback(s,v){
  const tab=v.tab||'active';
  const list=s.byKind.feedback.filter(i=>tab==='active'?active(i):tab==='all'||i.state===tab);
  return header('反馈','先保留对方的意见，再决定是否创建任务或继续跟进。',newBtn('feedback','收集反馈'))+
    `<div class="tools">${toggle(tab,[['active','未关闭'],['inbox','待处理'],['following','跟进中'],['verify','待验证'],['closed','已关闭'],['all','全部']])}</div>`+
    panel('反馈收件箱',list.map(i=>row(i,(i.details.private?'仅本人 · ':'')+h(i.details.from||'未填来源')+' · '+fmt(i.details.received)+(i.details.checkOn?' · '+fmt(i.details.checkOn)+' 复查':''),status(i)+btn('decide','处理','','outline small-btn',i.id))).join('')||empty('暂无符合条件的反馈'));
}
function records(s,v){
  const tab=v.tab||'all';
  const title=header('阅读与记录','书籍、笔记和生活记录都可以独立保存。',newBtn('life','记生活','','outline')+newBtn('book','添加书籍','','outline')+newBtn('note'))+
    `<div class="sd-library-switch"><a class="${v.id==='cards'?'':'on'}" href="#records">${I('list',16)}全部记录</a><a class="${v.id==='cards'?'on':''}" href="#records/cards">${I('peek',16)}卡片工作区</a></div>`;
  if(v.id==='cards')return title+library(s,v);
  return title+`<div class="tools">${toggle(tab,[['all','全部'],['book','阅读'],['note','笔记'],['life','生活']])}</div>
    <div class="stack">${['book','note','life'].filter(k=>tab==='all'||tab===k).map(k=>panel(labels[k]+' <span class="number">'+s.byKind[k].length+'</span>',
    s.byKind[k].map(i=>k==='book'?bookCard(s,i):row(i,fmt(i.details.on)+'　'+h(i.details.source||i.details.category||''),iconBtn('body','edit','编辑正文',i.id))).join('')||empty('尚未添加'+labels[k],newBtn(k,'添加','','text')))).join('')}</div>`
}
function calendar(s,v){
  const d=v.date,w=monday(d),unit=v.tab||'week',m=d.slice(0,7),start=unit==='month'?monday(m+'-01'):w;
  const appointments=s.activeSlots.filter(x=>x.day===d);
  const plan=(first,period)=>{
    const selected=s.commitments.filter(c=>c.unit===period&&c.first===first&&c.active).map(c=>s.map.get(c.target));
    const locked=s.baselines.find(b=>b.unit===period&&b.first===first);
    return panel((period==='day'?fmt(first)+' 日计划':fmt(first)+' 当周计划'),selected.map(t=>taskRow(s,t,{date:d,plan:true})).join('')||empty('还没有选定任务'),
      btn(period==='day'?'plan':'weekplan','选择','plus','text',first)+
      (locked?pill('已定 '+locked.targets.length+' 项','green'):btn('freeze','确认原计划','','outline small-btn',first,'data-unit="'+period+'"')))
  };
  const top=header('计划与日历',d.slice(0,4)+' 年 '+fmt(d)+'　'+week(d),dateNav(d===s.today,'calendar')+btn('schedule','安排时段','plus','primary'))+
   `<div class="tools">${toggle(unit,[['week','周视图'],['month','月视图'],['planner','排期']])}<input aria-label="跳至日期" type="date" id="date-jump" value="${d}"></div>`+calendarBar(v);
  if(unit==='planner')return top+planner(s,v);
  return top+`
   <div class="stack"><div class="calendar ${unit}">${Array.from({length:unit==='week'?7:42},(_,i)=>shift(start,i)).map(date=>{
     const slots=s.activeSlots.filter(x=>x.day===date),due=s.byKind.task.filter(t=>active(t)&&t.due===date);
     return `<button data-do="date" data-id="${date}" class="cal-day ${date===d?'selected':''} ${date===s.today?'real':''} ${unit==='month'&&!date.startsWith(m)?'fade':''}"><span>${week(date)} <strong>${+date.slice(8)}</strong></span>${unit==='week'?slots.slice(0,4).map(x=>'<div><b>'+x.time+'</b>'+h(titleOf(s,x.target))+'</div>').join(''):slots.length?'<div>'+slots.length+' 时段</div>':''}${googleInCell(v,date)}${due.length?'<small>'+due.length+' 到期</small>':''}</button>`
   }).join('')}</div>
   ${panel(fmt(d)+' · 时间安排',googleOnDay(v,d)+appointments.map(x=>row(s.map.get(x.target),x.time+' · '+x.minutes+' 分钟',iconBtn('slotedit','edit','更改时段',x.id),'clock')).join('')||empty('当天没有时间块'),btn('schedule','添加时段','plus','text'))}
   <div class="twins">${plan(d,'day')}${plan(w,'week')}</div></div>`
}
function review(s,v){
  const r=v.report,unit=v.tab||'day', date=v.date;
  const top=header('复盘','对照当初的计划，确认实际结果与下一步。','<a class="btn fx-soft" href="#periods">复盘中心</a>'+dateNav(date===s.today,'review')+btn('review','写复盘','edit','primary'))+
    `<div class="tools">${toggle(unit,[['day','每日'],['week','每周'],['month','每月']])}<input type="date" id="date-jump" value="${date}" aria-label="复盘日期"></div>`;
  if(!r)return top+'<p>读取本期数据…</p>';
  const versions=s.reviews.filter(x=>x.first===r.first&&x.unit===unit);
  const namesFor=arr=>arr.map(id=>ref(id,r.names[id],'chiplink')).join('')||'<span class="muted">暂无</span>';
  const tot=r.original.length;
  const history=versions.map(x=>`<details class="group"><summary>第 ${x.version} 版 · ${stamp(x.confirmed,s.zone)} · 当时完成 ${x.snapshot.actual.length} 项</summary>${mono(x.reflection)}<p>下一步 · ${h(x.followup||'尚未指定')}</p><p>当时验收：${(x.snapshot.completedProjects||[]).map(t=>h(t.title)).join('、')||'未记录'}</p><p>当时完成：${x.snapshot.actual.map(id=>h(x.snapshot.names[id])).join('、')||'无'}</p><p>原定：${x.snapshot.original.map(t=>h(t.title)).join('、')||'未设'}</p></details>`).join('');
  return top+`<div class="stack"><section class="panel"><div class="phead"><h2>${fmt(r.first)}${r.first===r.last?'':' 至 '+fmt(r.last)}</h2>${pill('当前统计','green')}</div><div class="numbers">
    ${[['实际完成',r.actual.length+' 项'],['验收项目',(r.completedProjects?.length||0)+' 个'],[unit==='month'?'本月进展':'原计划兑现',unit==='month'?r.progress.length+' 条':r.baselineAt?r.done.length+' / '+tot:'未确认'],['实际投入',r.minutes+' 分钟'],['阅读记录',r.readings+' 次']].map(([k,n])=>`<div><span>${k}</span><b>${n}</b></div>`).join('')}</div></section>
    <div class="twins">${panel('计划与实际',`<div class="review-data">${r.baselineAt?'原定并完成'+namesFor(r.done)+'临时追加后完成'+namesFor(r.added)+'计划外完成'+namesFor(r.spontaneous)+'未兑现'+namesFor(r.missed):'<p>按发生日期统计。'+(unit==='month'?'月度不跨周重复汇总。':'本期未确认原计划。')+'</p>'+namesFor(r.actual)}</div>`)}
    ${panel('项目结果与记录',(r.completedProjects||[]).map(p=>row(s.map.get(p.id),h(p.evidence),pill('已验收','green'))).join('')+r.progress.map(p=>row(s.map.get(p.project),h(p.result),'')).join('')+r.records.map(i=>row(i,labels[i.kind])).join('')||empty('没有已确认的进展或记录'))}</div>
    ${unit!=='month'?panel('延续到下期',`<div class="row wrap"><div class="grow muted">本次尝试 ${r.attempts} 次 · 跟进反馈 ${r.followups} 次 · 计时 ${r.timerMinutes} 分钟 · 手动记录 ${r.manualMinutes} 分钟</div>${btn('carry','安排未完成事项','arrow','outline')}</div>`):''}
    ${panel('已确认的复盘',history||empty('保存后会保留当时的结果，之后改期不影响这份记录。'))}
    ${panel('往期决定',s.reviews.filter(x=>x.unit===unit&&x.first<r.first).slice(0,6).map(x=>`<div class="data-row"><strong>${h(x.first)}</strong><p>${h(x.followup||x.reflection)}</p></div>`).join('')||empty('暂无往期复盘'))}</div>`
}
function detail(s,v){
  const i=s.map.get(v.id);
  if(!i)return empty('未找到此对象');
  if(i.details.trashedAt)return header('任务在回收站',h(i.title),btn('restoretask','恢复','back','primary',i.id)+'<a class="btn" href="#trash">查看回收站</a>');
  const {details:d,kind:k,id}=i,isTask=k==='task',p=k==='project'?projectInfo(s,i):null;
  const parent=i.parent?s.map.get(i.parent):null;
  const connected=s.edges.filter(e=>e.src===id||e.dst===id);
  const actions=i.archived?'':(
    isTask?btn('toggle',i.state==='done'?'重开任务':'完成任务','check','primary',id)+btn('taskmenu','计划与操作','calendar','outline',id):
    p?btn('progress','更新进展','edit','primary',id)+btn('nextstep','指定下一步','arrow','outline',id):
    k==='feedback'?btn('decide','处理反馈','edit','primary',id)+btn('follow','记跟进','plus','outline',id):
    k==='book'?btn('read','记录阅读','book','primary',id):['note','life'].includes(k)?btn('body','编辑正文','edit','primary',id):'');
  const kids=(s.children.get(id)||[]).filter(c=>!c.archived);
  const acts=s.activities.filter(a=>a.target===id||a.project===id);
  const edges=connected.filter(e=>!s.map.get(e.src===id?e.dst:e.src)?.details.trashedAt).map(e=>{const x=s.map.get(e.src===id?e.dst:e.src);return row(x.details?.private?{...x,title:'私密反馈'}:x,e.role==='depends'&&e.dst===id?'后续依赖':relationTitles[e.role],iconBtn('unlink','close','移除关联',s.edges.indexOf(e)))}).join('');
  const history=s.history.filter(x=>x.target===id);
  const childKind={goal:'plan',plan:'project',project:'task'}[k];
  const journey=s.progress.filter(r=>r.project===id).map(r=>`<div class="journey"><span>${fmt(r.effective)} · ${stamp(r.confirmed,s.zone)} 确认 ${d.progressId===r.id?pill('当前','green'):''}</span><div>${h(r.result)}</div><small>依据 · ${h(r.evidence)} ${r.source?ref(r.source,s.map.get(r.source)?.details.private?'私密来源':titleOf(s,r.source)):''}</small>${r.blocker?'<p>阻碍 · '+h(r.blocker)+'</p>':''}</div>`).join('');
  return `<div class="backline"><a href="#${({project:'projects',task:'tasks',goal:'goals',plan:'goals',feedback:'feedback'})[k]||'records'}">${I('left',15)}${labels[k]}列表</a>${parent?' / '+ref(parent.id,parent.title):''}</div>
    ${header(h(i.title),status(i)+'　'+(i.start?'开始 '+fmt(i.start)+'　':'')+(i.due?'期限 '+fmt(i.due)+'　':'')+'优先级 '+priorities[i.priority],actions+iconBtn('edit','edit','编辑属性',id,'outline'))}
    ${['project','book','task','note','life'].includes(k)?'<div id="project-context"></div>':''}
    <div class="home-grid"><div class="stack">
    ${p?panel('当前进展',`<div class="result">${mono(p.fact?.result||'尚未确认进展')}<div class="muted small">${p.fact?('来源 · '+h(p.fact.evidence)+'　'+stamp(p.fact.confirmed,s.zone)+' 确认'):'待填写结果、时间和依据'}</div>${p.changed?pill('依据已变化，待复查','gold'):''}${p.fact?.blocker?'<p class="late">阻碍 · '+h(p.fact.blocker)+'</p>':''}</div>
    <div class="focus-next">${I('arrow')}<span>下一步</span>${d.nextId?ref(d.nextId,p.next):h(p.next||'待指定')}</div>
    <div class="numbers"><div><span>任务完成</span><b>${p.done} / ${p.list.length}</b></div><div><span>占预定量</span><b>${ratio(p.done,p.planned)}</b></div><div><span>占已建量</span><b>${ratio(p.done,p.list.length)}</b></div></div>`,pill(d.phase||'项目','green')):''}
    ${d.criterion||d.summary||d.from||d.source||d.category||d.author||d.decision||d.estimate?panel(k==='feedback'?'反馈内容':'说明',`${mono(d.criterion||d.summary||'')}${d.criterion&&d.summary?mono(d.summary):''}${d.private?pill('私密 · 不进入助手','gold'):''}${d.estimate?'<p>预定 '+d.estimate+({task:' 分钟',goal:' 项规划',plan:' 个项目',project:' 项任务'}[k]||'')+'</p>':''}<p class="muted">${[d.from,d.source,d.category,d.author,fmt(d.received),d.checkOn?'复查 '+fmt(d.checkOn):'',d.decision?({accepted:'采纳',partial:'部分采纳',defer:'暂缓',declined:'不采纳'})[d.decision]:''].filter(Boolean).map(h).join(' · ')}</p>`):''}
    ${k==='book'?panel('阅读进度',bookCard(s,i),i.archived?'':newBtn('note','写读书笔记',id,'text')):''}
    ${['note','life','book'].includes(k)?panel('Markdown 正文',`<div id="note-preview" class="prose">正在读取…</div>`,btn('body','编辑正文','edit','text',id)):''}
    ${childKind?panel('关联'+labels[childKind]+' <span class="number">'+kids.length+'</span>',kids.map(c=>childKind==='task'?taskRow(s,c):row(c,h(c.details.criterion),status(c))).join('')||empty('尚无'+labels[childKind]),
      (k==='plan'?btn('breakdown','分段规划','calendar','text',id):'')+newBtn(childKind,'新建'+labels[childKind],id,'text')):''}
    ${p?panel('里程碑',milestones(i,s),active(i)?btn('msadd','添加里程碑','flag','text',id):''):''}
    ${p?panel('进展时间线',journey||empty('尚无进展记录')):''}
    ${panel('实际活动',acts.map(a=>`<div class="journey"><span>${h(a.day)} · ${({follow:'跟进',timer:'计时',reading:'阅读',attempt:'尝试'})[a.kind]} ${a.minutes?a.minutes+' 分钟':''}</span><div>${h(a.note||titleOf(s,a.target))}</div></div>`).join('')||empty('没有活动记录'),btn('attempt','记录尝试','plus','text',id))}
    </div><div class="stack">
     ${panel('操作',`<div class="action-list">${['goal','plan','project'].includes(k)?btn('insight','查看指标来源','bars','',id):''}${!i.archived&&!['feedback','note','life'].includes(k)?btn('state','更改状态','circle','',id):''}
      ${isTask&&active(i)?btn('focusnote','写过程笔记','note','',id):''}
      ${!i.archived&&isTask&&i.parent&&active(i)?btn('setnext','设为项目下一步','arrow','',id):''}
      ${!i.archived&&active(i)?btn('timer',s.busy?.target===id?'结束计时':'开始计时',s.busy?.target===id?'stop':'play','',id):''}
      ${!d.private&&i.kind!=='feedback'?'<a class="btn fx-soft" href="#record/'+h(id)+'">'+I('stack',16)+'在全景工作区查看</a>':''}
      ${!i.archived&&!d.private?btn('chatitem','与助手讨论这项内容','ai','',id):''}
      ${btn('archive',i.archived?'恢复记录':'归档','project','',id)}${isTask?btn('trashtask','移到回收站','back','danger',id):''}</div>`)}
    ${panel('关联资料',edges||empty('暂无关联'),(p?newBtn('note','笔记',id,'text')+newBtn('feedback','反馈',id,'text'):'')+btn('link','关联','link','text',id))}
    ${panel('日程',s.activeSlots.filter(x=>x.target===id).map(x=>`<div class="data-row row"><span class="grow">${fmt(x.day)} ${x.time} · ${x.minutes} 分钟</span>${iconBtn('slotedit','edit','调整时间',x.id)}</div>`).join('')||empty('未安排时段'),k!=='feedback'&&active(i)?btn('schedule','安排','plus','text',id):'')}
    ${panel('最近变化',history.slice(0,8).map(e=>`<div class="journey"><span>${stamp(e.at,s.zone)} · ${({manual:'手动',confirmed:'本人确认',obsidian:'Obsidian',markdown:'正文'})[e.actor]||'本机'}</span><div>${h(e.op==='link'?'已增加关联':e.op==='unlink'?'已解除关联':e.description)}</div></div>`).join('')||empty('暂无变化'))}
    </div></div>`
}
function settings(s,v){
 return header('设置与数据',s.demo?'当前显示虚构示例。':'任务和笔记保存在本机个人库。Google 日历和本机助手可按需连接。')+`<div class="stack">
 ${connectionsPanel(s,v)}
 ${panel('工作区',`<div class="setting-line"><div><strong>${s.demo?'示例数据 · 独立数据库':'本机个人库'}</strong><p>${h(s.zone)} · 版本 ${s.version} · 共 ${s.items.length} 条记录</p></div></div>
 <div class="setting-line"><div><strong>Markdown 目录</strong><p class="wrap-path">${h(v.paths?.vault||'正在读取目录…')}</p></div>${btn('scan','检查变化','review','outline')}</div>`)}
 ${panel('Obsidian 与 AI 设备配对',`<p class="muted">每台设备使用独立令牌。本机 Ollama 无需配对。AI 设备可读取部分字段、提交提案。Obsidian 还可以新建、安排或完成任务。提案需本人确认。</p>${(v.devices||[]).map(dev=>`<div class="row data-row"><b class="grow">${h(dev.name)} · ${dev.scope==='agent'?'仅提案':'Obsidian'}</b>${btn('revoke','撤销','','outline',dev.id)}</div>`).join('')}`,s.demo?'':btn('pair','配对设备','plus','outline'))}
 ${panel('离线处理任务',`<p class="muted">另一台电脑无需启动服务。下载离线编辑器与任务包，在对方设备打开编辑器、载入任务包，修改后把生成的文件带回这里。任务与项目标题是明文。</p>
 <div class="row gap wrap"><a class="btn outline" href="/api/offline-editor" download>下载离线编辑器</a>${btn('out','导出任务包','list','outline')}${btn('in','比较修改包','review','primary')}</div>`)}
 ${panel('备份与迁移',`<p class="muted">导出包含私密记录，请在受信位置保存。本机备份是明文，包含正文与结构化数据，不包含设备令牌。</p><div class="row wrap gap">${btn('backup','创建本地备份','project','primary')} <a class="btn outline" href="/api/export" download>导出 JSON</a></div>`)}
 ${panel('已归档',s.items.filter(i=>i.archived&&!i.details.trashedAt).map(i=>row(i,labels[i.kind],btn('archive','恢复','','text',i.id))).join('')||empty('暂无已归档记录'))}
 ${panel('最近操作',s.history.slice(0,24).map(e=>`<div class="row data-row"><div class="grow">${h(e.op==='link'?'已增加关联':e.op==='unlink'?'已解除关联':e.description)}</div><span class="muted small">${stamp(e.at,s.zone)}</span></div>`).join(''))}
 </div>`
}
export function screen(s,v){return ({home,tasks,projects,goals,records,feedback,calendar,review,item:detail,settings,assistant:home}[v.name]||home)(s,v)}

function taskTable(s,items){
 if(!items.length)return panel('任务表格',empty('当前范围没有任务'));
 return `<section class="panel grid-scroll"><table class="task-table">
 <thead><tr><th>任务</th><th>所属项目</th><th>状态</th><th>优先级</th><th>期限</th><th>预估</th><th>下一时段</th></tr></thead><tbody>
 ${items.map(t=>{
   const slot=s.activeSlots.find(x=>x.target===t.id&&x.day>=s.today);
   return `<tr data-task="${t.id}"><td>${ref(t.id,t.title,'strong')}${iconBtn('peek','peek','预览 · '+t.title,t.id,'peek-btn')}</td>
     <td>${t.parent?ref(t.parent,titleOf(s,t.parent)):'独立任务'}</td>
     <td><select aria-label="${h(t.title)} 状态" data-cell="state">${Object.keys(stages).map(k=>option(k,stages[k],stageOf(t))).join('')}</select></td>
     <td><select aria-label="${h(t.title)} 优先级" data-cell="priority">${priorities.map((p,j)=>option(j,p,t.priority)).join('')}</select></td>
     <td><input type="date" aria-label="${h(t.title)} 期限" data-cell="due" value="${h(t.due)}"></td>
     <td>${t.details.estimate?t.details.estimate+' 分钟':'—'}</td>
     <td>${slot?btn('slotedit',fmt(slot.day)+' '+slot.time,'','text',slot.id):active(t)?btn('schedule','安排','plus','text',t.id):'—'}</td></tr>`
 }).join('')}</tbody></table></section>`
}
