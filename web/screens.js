import {stageOf,stageLabel,stages,flagsOf,canArrange} from './task-state.js';
import {pref,writePref} from './workspace.js';
import {modeBar} from './home-modes.js';
import {atlasHome} from './atlas-home.js';
import {calendarBar,googleInCell,googleOnDay} from './google-calendar.js';
import {I,h,btn,iconBtn,mono,labels,kinds,names,priorities,active,shift,monday,fmt,week,stamp,pill,status,ref,empty,panel,meter,ratio,titleOf,membership,projectInfo,sectionNames,relationTitles,option,totals} from './ui.js';
import {bar,rail,projectTile} from './studio.js';
import {library} from './library.js';
import {planner,weeklyGrid} from './planner.js';
import {taskTools,filteredTasks,projectSummary,projectTimeline,listLimit} from './portfolio.js';
import {orderedProjects} from './desk-sort.js';
import {today} from './today.js';
import {milestones,milestoneBar} from './inspect.js';
import {projectTasks} from './project-tasks.js';
import {canEditPrerequisites} from './project-dependencies.js';
import {projectNext} from './project-next.js';
import {projectSchedule} from './project-schedule.js';
import {taskResultButton,taskResultSection} from './task-result.js';
import {progressByProject} from './project-progress.js';
import {projectModel} from './project-model.js';
import {projectFollowups} from './project-followups.js';
import {fitnessPage} from './fitness.js';
import {settingsPage} from './settings-page.js';
import {workspaceProfile as profile} from './workspace-profile.js';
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
  const drag=plan&&canArrange(t)?` draggable="true" data-wg-task="${h(t.id)}"`:'';
  return `<div class="task-row ${done?'completed':''}" data-item="${t.id}"${drag}>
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
    <div class="work-filters"><div class="tools">${toggle(current,[['list','清单'],['table','表格'],['board','看板']])}
    <select id="project-filter" aria-label="按项目筛选">${option('','所有项目',v.project)+option('none','独立任务',v.project)+s.byKind.project.map(p=>option(p.id,p.title,v.project)).join('')}</select>
    <select id="state-filter" aria-label="按状态筛选">${option('all','所有状态',v.filter)+option('openOnly','未完成',v.filter)+groups.map(k=>option(k,stages[k],v.filter)).join('')}</select></div>
    ${taskTools(s,v,result.length)}</div>
    ${current==='table'?taskTable(s,list):current==='board'?`<div class="board">${groups.filter(k=>k!=='cancelled'||group(k).length).map(k=>`<section data-lane="${k}"><h3>${stages[k]} <span>${group(k).length}</span></h3>${group(k).map(t=>`<div class="task-card" draggable="true" data-drag="${t.id}"><div class="row small muted">${h(t.parent?titleOf(s,t.parent):'独立任务')}<div class="grow"></div>${iconBtn('peek','peek','预览 · '+t.title,t.id,'peek-btn')}${iconBtn('taskmenu','more','操作',t.id)}</div>${ref(t.id,t.title,'strong')}<div class="bottom-row">${pill(priorities[t.priority],t.priority===3?'coral':'')}<small>${fmt(t.due)||'无期限'}</small></div></div>`).join('')}</section>`).join('')}</div>`:
    panel('任务清单 <span class="number">'+list.length+'</span>',list.map(t=>taskRow(s,t)).join('')||empty('当前范围没有任务'))}${listLimit(v,result.length)}`
}
function projects(s,v){
  const tab=v.tab||'active',view=v.projectView||(v.useTimeline?'line':'card');
  const normalize=text=>text.normalize('NFKC').trim().toLowerCase();
  const query=normalize(v.projectQuery||'');
  // The server lists recently edited items first. Use immutable creation
  // order, including archived projects, so the identity colours stay put.
  const colors=new Map(s.items.filter(p=>p.kind==='project')
    .sort((a,b)=>(a.created||'').localeCompare(b.created||'')||a.id.localeCompare(b.id))
    .map((p,i)=>[p.id,i]));
  const execution=progressByProject(s);
  const rows=s.byKind.project.filter(p=>tab==='all'||(tab==='done'?p.state==='done':active(p)))
    .filter(p=>!query||normalize(p.title).includes(query))
    .map(p=>projectSummary(s,p,colors.get(p.id),execution.get(p.id))).filter(row=>tab!=='need'||row.needsFollowup);
  const list=orderedProjects(s,rows);
  const blank=query?empty('当前范围没有匹配的项目','<button type="button" class="btn text" data-clear-project-query>清空搜索</button>'):
    empty(({need:'暂无待跟进的项目',active:'暂无推进中的项目',done:'暂无已完成的项目',all:'暂无项目'})[tab],
    tab==='all'?'':btn('tab','查看全部项目','','text','all'));
  const picker=(label,key,selected,choices)=>`<div class="seg" role="group" aria-label="${label}">${choices.map(([id,text])=>
    btn(key,text,'',selected===id?'chosen':'',id,'aria-pressed="'+(selected===id)+'"')).join('')}</div>`;
  const head=`<header class="page-head project-head"><h1>项目</h1><span class="project-count" aria-live="polite">${list.length} 项</span>
    <label class="project-search">${I('search',15)}<input type="search" id="project-query" aria-label="搜索项目名" placeholder="搜索项目名" maxlength="240" autocomplete="off" value="${h(v.projectQuery)}"></label>
    <div class="tools">${picker('项目范围','tab',tab,[['active','推进中'],['need','待跟进'],['done','已完成'],['all','全部']])}
    ${picker('项目视图','project-view',view,[['card','卡片'],['list','列表'],['line','时间线']])}</div>${newBtn('project')}</header>`;
  const labels=view==='list'?'<div class="project-columns"><span>项目</span><span>状态与起止日</span><span>任务进度</span><span>进展与依据</span><span>下一步</span><span>待办</span><span>操作</span></div>':'';
  const body=view==='line'?projectTimeline(s,v,list,blank):!list.length?blank:
    `<div class="${view==='list'?'project-list':'cards'}">${labels}${list.map(row=>projectCard(s,row.p,false,row)).join('')}</div>`;
  return head+`<div class="project-results">${body}</div>`;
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
// Project periods describe dates only. The planner, appointment totals and
// collision checks keep their original slot model, including Google events.
function projectPeriods(s,v,first,span){
  const date=v.date,last=shift(first,span-1);
  const days=Array.from({length:span},(_,i)=>shift(first,i));
  const requested=s.map.get(v.calendarProject);
  const focus=requested?.kind==='project'?requested:null;
  const marks=new Map(),rows=[],undated=[];
  const offset=day=>Math.round((Date.parse(day)-Date.parse(first))/86400000);
  const bounds=p=>[p.start||p.due,p.due||p.start];
  const disabled=p=>p.archived||p.state==='cancelled';
  const covers=p=>{const [a,b]=bounds(p);return a&&a<=date&&date<=b};
  for(const p of s.byKind.project){
    if(disabled(p))continue;
    const [a,b]=bounds(p);
    if(!a){undated.push(p);continue}
    if(b<first||a>last)continue;
    rows.push(p);
    for(let i=Math.max(0,offset(a)),end=Math.min(span-1,offset(b));i<=end;i++){
      const day=days[i],mark=marks.get(day)||{count:0,starts:0,ends:0};
      mark.count++;
      if(p.start===day)mark.starts++;
      if(p.due===day)mark.ends++;
      marks.set(day,mark);
    }
  }
  function badge(day,descriptionOnly=false){
    const mark=marks.get(day);
    if(!mark)return '';
    const {count,starts,ends}=mark;
    const label=[count+' 个项目',starts&&starts+' 个开始',ends&&ends+' 个截止'].filter(Boolean).join('，');
    if(descriptionOnly)return `<span class="cal-current" data-project-count="${count}">${label}</span>`;
    return `<span class="cal-period-mark" data-project-count="${count}" data-edge="${starts?'start ':''}${ends?'end':''}" title="${label}" aria-label="${label}">
      ${I('project',12)}<span><span class="cal-unit">项目 </span>${count}</span>
      ${starts?'<small>起 '+starts+'</small>':''}${ends?'<small>止 '+ends+'</small>':''}</span>`;
  }
  const short=(d,full=false)=>d.slice(!full&&d.startsWith(date.slice(0,4))?5:0).replaceAll('-','/');
  const range=(a,b)=>a.slice(0,4)===b.slice(0,4)?short(a)+' 至 '+short(b):short(a,true)+' 至 '+short(b,true);
  function periodRow(p){
    const {list,done}=projectInfo(s,p),[a,b]=bounds(p),selected=p===focus;
    const dates=!a?'未定日期':!p.start?short(b)+' 截止':!p.due?short(a)+' 开始':
      a===b?short(a)+' 当天':range(a,b);
    const status=p.archived?'已归档':p.state==='cancelled'||p.state==='done'?names[p.state]:
      p.start===date&&p.due===date?'当日起止':p.start===date?'当日开始':p.due===date?'当日截止':names[p.state];
    const visible=a&&b>=first&&a<=last&&!disabled(p);
    const from=visible?Math.max(0,offset(a)):0,to=visible?Math.min(span,offset(b)+1):0;
    const caption='任务完成 '+done+'/'+list.length;
    const progress=list.length?'<span class="cal-count-label">任务 </span>'+done+'/'+list.length:'无任务';
    return `<div class="cal-period-row" data-calendar-project="${h(p.id)}"${selected?' aria-current="true"':''}>
      <a class="cal-period-title" href="#item/${h(p.id)}" title="${h(p.title)}">${h(p.title)}</a>
      <span class="cal-period-status">${status}</span>
      <span class="cal-period-dates">${dates}</span>
      <span class="cal-period-track" aria-hidden="true">${visible?`<i style="left:${100*from/span}%;width:${100*(to-from)/span}%"></i>`:''}</span>
      ${selected?`<span class="cal-period-count" title="${caption}">${progress}</span>`:
        `<a class="cal-period-count" href="#calendar/project/${h(p.id)}" title="${caption}" aria-label="在日历查看${h(p.title)}的任务，${caption}">${progress}${I('right',12)}</a>`}
    </div>`;
  }
  function relatedTasks(p){
    const {list}=projectInfo(s,p);
    const times=new Map(),plan=new Set();
    for(const slot of s.activeSlots)if(slot.day===date&&!times.has(slot.target))times.set(slot.target,slot.time);
    for(const c of s.commitments)if(c.active&&c.unit==='day'&&c.first===date)plan.add(c.target);
    const tasks=list.map(t=>{
      const when=times.get(t.id),today=!!when||plan.has(t.id)||t.due===date;
      const note=when|| (t.due===date?'当日到期':plan.has(t.id)?'日计划':t.due?short(t.due)+' 到期':'未定期限');
      return {today,time:when||'24:00',html:`<a class="cal-period-task" href="#item/${h(t.id)}" ${canArrange(t)?'draggable="true" data-wg-task="'+h(t.id)+'"':''}>
        <span>${note}</span><b title="${h(t.title)}">${h(t.title)}</b><span>${h(stageLabel(t))}</span></a>`};
    });
    tasks.sort((a,b)=>Number(b.today)-Number(a.today)||a.time.localeCompare(b.time));
    return `<div class="cal-period-tasks"><strong>${list.length?'关联任务 '+list.length:'暂无关联任务'}</strong>
      ${disabled(p)?'<span>不计入项目周期</span>':list.length?`<span>${fmt(date)} 相关 ${tasks.filter(t=>t.today).length} 项</span>`:''}
      ${btn('clear-project-calendar','取消定位','close','text')}</div>
      ${list.length?`<div class="cal-period-list">${tasks.map(t=>t.html).join('')}</div>`:''}`;
  }
  if(!rows.length&&!undated.length&&!focus)return {html:'',badge};
  rows.sort((a,b)=>Number(covers(b))-Number(covers(a))||(a.due||a.start).localeCompare(b.due||b.start));
  const remaining=rows.filter(p=>p!==focus),waiting=undated.filter(p=>p!==focus);
  const projects=focus&&rows.includes(focus)?[focus,...remaining]:rows;
  if(!v.tab||v.tab==='week'||v.tab==='day'){
    return {badge,projects,focus,undated:waiting,focusedTasks:focus?relatedTasks(focus):''};
  }
  const list=items=>`<div class="cal-period-list">${items.map(periodRow).join('')}</div>`;
  const focused=focus?`<div class="cal-period-focus">${periodRow(focus)}${relatedTasks(focus)}</div>`:'';
  const other=!remaining.length?'':focus?`<details><summary>本期其他项目 ${remaining.length}</summary>${list(remaining)}</details>`:list(remaining);
  const pending=waiting.length?`<details><summary>未定日期 ${waiting.length}</summary>${list(waiting)}</details>`:'';
  const label=span===1?'':range(first,last);
  return {badge,projects,focus,html:`<details class="cal-periods" data-section="periods-${v.tab||'week'}-${focus?.id||'all'}"
      style="--cal-day:${100*(offset(date)+.5)/span}%" ${focus?'open':''}>
      <summary title="本期项目起止范围，不占用日程时长">${I('project',15)}<strong>项目周期</strong><span class="cal-period-total">${rows.length}</span>
        <span class="cal-period-range">${label}</span><span>${fmt(date)} · ${marks.get(date)?.count||0} 项</span>
        ${!rows.length&&waiting.length?'<span>未定日期 '+waiting.length+'</span>':''}${I('down',15)}</summary>
      ${focused}${other}${pending}
    </details>`};
}
const calendarSectionKey='calendar-section';
export function bindCalendarSummary(app,desk){
  const group=desk.querySelector('.cal-summaries');
  if(!group)return;
  const {s,v}=app;
  const panels=[...group.querySelectorAll('details[data-cal-part]')];
  const selection=()=>panels.find(el=>el.open)?.dataset.calPart||'';
  const dayPanel=group.querySelector('[data-cal-part=day] .cal-plan');
  function dayScope(all){
    v.calAllDate=all?v.date:'';
    for(const button of dayPanel.querySelectorAll('[data-cal-scope]')){
      button.setAttribute('aria-pressed',String(all===(button.dataset.calScope==='all')));
    }
    for(const row of dayPanel.querySelectorAll('[data-cal-only]')){
      row.hidden=all!==(row.dataset.calOnly==='all');
    }
    dayPanel.scrollTop=0;
  }
  for(const button of dayPanel.querySelectorAll('[data-cal-scope]')){
    button.onclick=()=>dayScope(button.dataset.calScope==='all');
  }
  // Creating a details element with the open attribute queues a toggle event.
  // Only a change since this render is a new preference.
  let last=selection();
  for(const section of panels){
    const content=section.querySelector('.panel'),part=section.dataset.calPart;
    const day=part==='week'?monday(v.date):v.date;
    // Re-reading the same calendar while a long plan is open preserves its
    // scroll offset. Moving to a different date starts at the first item.
    if(section.open&&v.calScroll?.part===part&&v.calScroll.day===day)content.scrollTop=v.calScroll.top;
    content.onscroll=()=>{
      if(section.open&&group.isConnected)v.calScroll={part,day,top:content.scrollTop};
    };
    section.ontoggle=()=>{
      if(!group.isConnected||v!==app.v)return;
      if(section.open)for(const other of panels)if(other!==section)other.open=false;
      const choice=selection();
      if(choice===last)return;
      last=choice;
      v.calPart=choice;
      if(choice!=='day'&&v.calAllDate)dayScope(false);
      // At the bottom of a large calendar the list may otherwise open
      // entirely below the screen. Leave the weekly grid in view for drops.
      group.querySelector('details[open] > .panel')?.scrollIntoView({block:'nearest'});
      try{writePref(s,calendarSectionKey,choice)}catch{app.toast('浏览器无法保存展开偏好。本次仍可展开查看。')}
    };
  }
}
function calendar(s,v){
  const d=v.date,w=monday(d),unit=v.tab||'week',m=d.slice(0,7),start=unit==='month'?monday(m+'-01'):w;
  const selectedPart=v.calPart??pref(s,calendarSectionKey,'');
  const section=(id,label,count,content,tip='')=>`<details name="cal-section" data-cal-part="${id}"${id===selectedPart?' open':''}>
    <summary${tip?' title="'+h(tip)+'"':''}><span>${label}</span><b>${count}</b>${I('down',13)}</summary>
    ${content}
  </details>`;
  const plan=(first,period)=>{
    const daily=period==='day';
    const ids=new Set(s.commitments.filter(c=>c.unit===period&&c.first===first&&c.active).map(c=>c.target));
    const selected=[...ids].map(id=>s.map.get(id)).filter(t=>t?.kind==='task'&&!t.details.trashedAt);
    const locked=s.baselines.find(b=>b.unit===period&&b.first===first);
    // One appointment can cover a task more than once. Count membership
    // by task ID, independently of calendar totals and other days' bookings.
    const booked=new Set(appointments.map(slot=>slot.target));
    const pending=new Set(selected.filter(t=>canArrange(t)&&!booked.has(t.id)).map(t=>t.id));
    const showAll=daily&&selectedPart==='day'&&v.calAllDate===d;
    const rows=selected.map(t=>{
      const line=taskRow(s,t,{date:d,plan:true});
      return daily&&!pending.has(t.id)?`<div data-cal-only="all"${showAll?'':' hidden'}>${line}</div>`:line;
    }).join('');
    const scope=daily?`<div class="cal-plan-scope" role="group" aria-label="日计划范围">
      <button type="button" data-cal-scope="unbooked" aria-pressed="${!showAll}">仅看未安排</button>
      <button type="button" data-cal-scope="all" aria-pressed="${showAll}">全部日计划 ${selected.length}</button></div>`
      :`<h2>${fmt(first)} – ${fmt(shift(first,6))}</h2>`;
    const controls=btn(daily?'plan':'weekplan','选择','plus','text',first,'title="选择整份'+(daily?'日':'周')+'计划中的任务"')+
      (locked?pill('原定 '+locked.targets.length+' 项','green'):btn('freeze','确认原计划','','outline small-btn',first,
        'data-unit="'+period+'" title="确认整份'+(daily?'日':'周')+'计划，共 '+selected.length+' 项"'));
    const noPending=daily&&selected.length&&!pending.size?
      `<div data-cal-only="unbooked"${showAll?' hidden':''}>${empty('当日没有待安排的计划任务')}</div>`:'';
    const content=`<section class="panel cal-plan"><div class="phead">${scope}<div class="cal-plan-actions">${controls}</div></div>
      ${rows||empty(daily?'当日还没有选择计划任务':'当周还没有选择计划任务')}${noPending}</section>`;
    return section(period,daily?'未安排':'周计划',(daily?pending.size:selected.length)+' 项',content,
      (daily?'当天日计划中尚未安排时段的待办。全部日计划 ':'当周计划 ')+selected.length+' 项'+(locked?'，原定 '+locked.targets.length+' 项':'，尚未确认原计划'));
  };
  const top=`<header class="page-head cal-toolbar">
    <h1>计划与日历</h1>
    <div class="cal-toolbar-date">${dateNav(d===s.today,'calendar')}<input aria-label="跳至日期" type="date" id="date-jump" min="1900-01-01" max="2199-12-31" value="${d}"></div>
    ${toggle(unit,[['day','日视图'],['week','周视图'],['month','月视图'],['planner','排期']])}
    ${btn('schedule','安排时段','plus','primary')}
  </header>${calendarBar(v)}`;
  const dayOnly=unit==='day'||unit==='planner'&&v.planMode==='day';
  const periods=projectPeriods(s,v,dayOnly?d:start,dayOnly?1:unit==='month'?42:7);
  if(unit==='planner')return top+periods.html+planner(s,v);
  const days=new Map(Array.from({length:unit==='day'?1:unit==='week'?7:42},(_,i)=>[shift(dayOnly?d:start,i),{slots:[],due:0}]));
  for(const slot of s.activeSlots)days.get(slot.day)?.slots.push(slot);
  for(const task of s.byKind.task)if(active(task)&&days.has(task.due))days.get(task.due).due++;
  const appointments=days.get(d).slots;
  const dayCell=([date,{slots,due}])=>{
    const total=slots.length?`<small class="cal-local-count"><span>本机 </span>${slots.length} 段</small>`:'';
    return `<button type="button" data-do="date" data-id="${date}" ${date===s.today?'aria-current="date"':''}
      class="cal-day ${date===d?'selected':''} ${date===s.today?'real':''} ${unit==='month'&&!date.startsWith(m)?'fade':''}">
      <span class="cal-date">${week(date)} <strong>${+date.slice(8)}</strong>${date===d?'<span class="cal-current">已选中</span>':''}</span>${periods.badge(date)}${total}
      ${googleInCell(v,date)}${due?'<small>'+due+' 到期</small>':''}</button>`;
  };
  function localRow(x){
    const title=titleOf(s,x.target),end=Number(x.time.slice(0,2))*60+Number(x.time.slice(3))+x.minutes;
    const until=String(Math.floor(end/60)).padStart(2,'0')+':'+String(end%60).padStart(2,'0');
    return `<div class="data-row cal-slot">
        <time datetime="${d}T${x.time}" aria-label="${x.time} 至 ${until}">${x.time}<span class="cal-dash"> – </span><span class="cal-end">${until}</span></time>
        <div class="grow">${ref(x.target,title,'strong')}</div><small>${x.minutes} 分钟</small>
        ${iconBtn('peek','peek','预览 · '+title,x.target,'peek-btn')}${iconBtn('slotedit','edit','更改时段 · '+title,x.id)}
      </div>`;
  }
  // Calendar events are already split at local midnight. Keep their own
  // read-only renderer; only sort the view, never merge events into slots.
  const agenda=appointments.map(slot=>({start:slot.time,html:localRow(slot)}));
  if(v.google?.enabled)for(const event of v.google.events){
    if(event.date===d)agenda.push({start:event.allDay?'':event.start,
      html:googleOnDay({google:{enabled:true,events:[event]}},d)});
  }
  agenda.sort((a,b)=>a.start.localeCompare(b.start));
  return top+`
   <div class="stack cal-overview-stack">
   ${unit!=='month'?weeklyGrid(s,v,periods):`<div class="calendar month">${Array.from(days,dayCell).join('')}</div>${periods.html}`}
   <section class="cal-summaries" aria-label="${fmt(d)} · 时间安排和计划">
    <span class="cal-summary-date">${week(d)} · ${fmt(d)}</span>
    ${section('agenda','时间安排',agenda.length+' 段',
      `<section class="panel cal-agenda">
        <div class="phead"><span>时间</span><span>内容</span><span>时长</span>
          ${btn('schedule','添加','plus','text','','aria-label="添加时段" title="添加时段"')}</div>
        ${agenda.map(x=>x.html).join('')||empty('当天没有时间块')}</section>`,
      '本机 '+appointments.length+' 段'+(agenda.length>appointments.length?'，Google '+(agenda.length-appointments.length)+' 段':''))}
    ${plan(d,'day')}${plan(w,'week')}
   </section></div>`
}
function review(s,v){
  const r=v.report,unit=v.tab||'day', date=v.date;
  const top=header('复盘','对照当初的计划，确认实际结果与下一步。','<a class="btn fx-soft" href="#periods">'+h(profile.reviewLabel)+'</a>'+dateNav(date===s.today,'review')+btn('review','写复盘','edit','primary'))+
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
function projectDetail(s,model,blocks,v){
  const {project:item,info,graph,updates,source,unavailable,linked,goal,plan}=model;
  const {id,details:d}=item,{fact,changed,done,list,planned}=info;
  const date=day=>day.slice(0,4)===s.today.slice(0,4)?fmt(day):day.replaceAll('-','/');
  const dates=[item.start?'始于 '+date(item.start):'',item.due?'截止 '+date(item.due):''].filter(Boolean);
  const subtitle=`<div class="pd-meta">
    ${dates.map(label=>'<span>'+label+'</span>').join('')}
    ${item.priority?'<span>'+h(priorities[item.priority])+'优先级</span>':''}
  </div>`;
  const controls=`<div class="pd-controls">
    ${blocks.actions}
    <a class="btn outline pd-calendar" href="#calendar/project/${h(id)}" aria-label="在日历查看" title="在日历查看">${I('calendar',15)}<span>在日历查看</span></a>
    ${iconBtn('edit','edit','编辑属性',id,'outline')}
  </div>`;
  const counts=list.length?`<span>完成 <b>${done}/${list.length}</b></span>
    <progress aria-label="已完成任务" max="${list.length}" value="${done}"></progress>`:'';
  const expected=planned&&planned!==list.length?'<span class="pd-expected">预定 '+planned+' 项</span>':'';
  const metrics=counts||expected?'<div class="pd-counts">'+counts+expected+'</div>':'';
  const summary=`<div class="pd-brief">
    ${d.criterion?'<span>验收标准</span><div>'+h(d.criterion)+'</div>':''}
    ${d.summary?'<span>说明</span><div>'+h(d.summary)+'</div>':''}
  </div>`;
  // Live task results and a manually confirmed project fact have different
  // lifetimes. Only the task rows change when a prerequisite is reopened.
  const clock=new Intl.DateTimeFormat('zh-CN',{timeZone:s.zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const fullClock=new Intl.DateTimeFormat('zh-CN',{timeZone:s.zone,month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  const when=entry=>entry.at?'<time datetime="'+h(entry.at)+'" title="'+h(stamp(entry.at,s.zone))+'">'+
    (entry.day===s.today?clock:fullClock).format(new Date(entry.at))+'</time>':'';
  const canFollow=active(item);
  const follow=(t)=>canFollow&&t&&!t.archived&&!t.details?.private&&!t.details?.trashedAt&&t.state!=='cancelled'&&
    (t.kind!=='task'||t.parent===item.id)?
    '<button class="btn text pd-follow" type="button" data-pf-follow="new" data-source="'+h(t.id)+'" aria-label="跟进 · '+h(t.title)+'">'+I('plus',12)+'跟进</button>':'';
  const taskRef=t=>'<a class="pd-task-name" href="#item/'+h(t.id)+'" title="'+h(t.title)+'">'+h(t.title)+'</a>';
  const locate=t=>t&&graph.byId.has(t.id)?iconBtn('locate-task','target','在关联任务中定位 · '+t.title,t.id,'pd-locate'):'';
  function resultProof(entry){
    if(entry.restricted)return '<span class="pd-source-alert">成果来源受限</span>';
    const note=entry.sourceItem,caption=entry.evidence||note?.title;
    const proof=note&&caption?ref(note.id,caption):h(caption);
    return proof||entry.changed?'<span class="pd-source">'+
      (proof?'依据 · '+proof:'')+(entry.changed?'<span class="pd-source-alert">依据已变化，待复查</span>':'')+'</span>':'';
  }
  const pending=new Set(updates.pending.map(t=>t.id));
  const doneDays=new Map(updates.history.filter(x=>x.kind==='done').map(x=>[x.id,x.day]));
  function resultRow(entry){
    const t=entry.item,needs=pending.has(t.id);
    const at=entry.completedAt||entry.at;
    const stampText=at?when({at,day:doneDays.get(entry.completion)})+' 完成':'已完成';
    const value=entry.result&&!entry.restricted?h(entry.result):'';
    const amount=value?'<div class="pd-outcome-value">'+value+'</div>':'';
    const meta=entry.kind==='result'?'<div class="pd-outcome-proof">'+resultProof(entry)+
      '<span>'+when(entry)+' 补充</span>'+follow(t)+'</div>':'';
    return '<div class="pd-outcome'+(needs?' pd-required':'')+'" data-outcome-task="'+h(t.id)+'">'+
      '<div class="pd-completed">'+locate(t)+taskRef(t)+
      '<small>'+stampText+'</small>'+
      (t.archived?'<small>已归档</small>':taskResultButton(s,t))+
      '</div>'+amount+meta+'</div>';
  }
  // Keep a recorded result or a required follow-up visible even after many
  // ordinary check-offs. All completed rows are still reachable here.
  const {results}=updates;
  const pinned=new Set([results[0],results.find(x=>pending.has(x.task)),results.find(x=>x.kind==='result')]);
  pinned.delete(undefined);
  if(pinned.size<2&&results[1])pinned.add(results[1]);
  const recent=results.filter(x=>pinned.has(x));
  const rest=results.filter(x=>!pinned.has(x));
  const missing=rest.filter(e=>pending.has(e.task)).length;
  const latest=updates.latest;
  const change=latest&&['reopened','cancelled'].includes(latest.kind)
    ?'<div class="pd-reopened">'+locate(latest.item)+(latest.kind==='reopened'?'重新打开':'已取消')+' '+taskRef(latest.item)+'<small>'+when(latest)+'</small></div>':'';
  const more=rest.length?'<details class="pd-results-more" data-section="project-'+h(id)+'-results">'+
    '<summary>另 '+rest.length+' 项已完成'+(missing?' · '+missing+' 项待补成果':'')+'</summary>'+rest.map(resultRow).join('')+'</details>':'';
  const auto='<div class="pd-auto" role="group" aria-label="'+h(updates.summary||'任务进展')+'">'+
    change+recent.map(resultRow).join('')+more+'</div>';
  const needsResult=active(item)&&pending.size>0;
  const caption=needsResult?pending.size+' 项待补成果':updates.status;
  const autoStatus=caption?'<span role="status" class="pd-status"'+(updates.awaitingAcceptance?' data-awaiting-acceptance':'')+
    (needsResult?' data-needs-result':'')+'>'+h(caption)+'</span>':'';
  const recordedOn=fact&&new Date(fact.confirmed).toLocaleDateString('sv-SE',{timeZone:s.zone});
  const evidence=fact&&!unavailable?`<div class="pd-proof">
    <div>${I('link',13)}<span>${linked?h(labels[source.kind])+' · '+ref(source.id,fact.evidence||source.title):h(fact.evidence||'未提供依据')}</span>${linked?locate(source):''}</div>
    <small>${stamp(fact.confirmed,s.zone)} 确认${fact.effective&&fact.effective!==recordedOn?' · 发生于 '+date(fact.effective):''}${linked&&source.kind==='task'?'':' · 不计入任务完成数'}</small>
  </div>`:'';
  const review=changed||unavailable?`<div class="pd-change">
    <div><b>${unavailable?'进展依据受限':'依据已变化，待复查'}</b>${linked?ref(source.id,'查看原记录','pd-check')+follow(source):''}</div>
    ${linked?
      '<p>最新依据 · '+h(source.title)+'</p>'+(source.details.summary?'<div class="pd-summary">'+h(source.details.summary)+'</div>':''):
      '<p>当前来源不可用，请先核实进展。</p>'}
  </div>`:'';
  const startHint=active(item)?(list.length?'完成任务后，这里会自动记录进展。':'添加并完成任务后，这里会自动记录进展。'):'';
  const manual=fact?`<div class="result pd-manual">
    <div class="pd-confirmed"><small>手动确认</small>${mono(unavailable?'进展来源不可用':fact.result)}</div>
    ${evidence}${review}
    ${fact.blocker&&!unavailable?'<p class="late">阻碍 · '+h(fact.blocker)+'</p>':''}
  </div>`:!results.length&&!change?'<div class="pd-empty-result">尚未确认进展。'+startHint+'</div>':'';
  const outcome=auto+manual;
  const eventClock=new Intl.DateTimeFormat('zh-CN',{timeZone:s.zone,hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  const eventDate=new Intl.DateTimeFormat('sv-SE',{timeZone:s.zone});
  const actions={reopened:'重新打开',cancelled:'取消任务',done:'完成任务',result:'补充成果',
    manual:'手动确认',accepted:'项目验收','project-reopened':'重开项目',
    'milestone-accepted':'验收里程碑','milestone-reopened':'重开里程碑'};
  const reversals=new Map();
  const timeline=model.timeline.map(entry=>{
    const {kind,at}=entry,instant=new Date(at),day=eventDate.format(instant);
    const verb=entry.backfill?'补录进展':actions[kind];
    const time='<time datetime="'+h(at)+'" title="'+h(stamp(at,s.zone))+'">'+
      (day===s.today?'今天':date(day))+' '+eventClock.format(instant)+'</time>';
    let content='',flag='';
    if(kind==='manual'){
      const r=entry.record,origin=!entry.restricted&&s.map.get(r.source);
      flag=entry.restricted?'来源受限':entry.changed?'依据已变化':entry.current?'最近确认':'';
      if(!entry.restricted){
        const proof=origin?ref(origin.id,r.evidence||origin.title):h(r.evidence);
        const detail=[r.effective&&r.effective!==day?'发生于 '+date(r.effective):'',proof?'依据 · '+proof:''].filter(Boolean).join(' · ');
        content='<div>'+h(r.result)+'</div>'+(detail?'<small>'+detail+'</small>':'')+
          (r.blocker?'<div class="late">阻碍 · '+h(r.blocker)+'</div>':'');
      }
    }else if(entry.item){
      content='<div>'+taskRef(entry.item)+'</div>';
      if(kind==='reopened'||kind==='cancelled')reversals.set(entry.task,kind);
      if(kind==='done'&&!entry.currentCompletion)flag=({reopened:'后已重开',cancelled:'后已取消'})[reversals.get(entry.task)]||'历史完成';
      if(kind==='result'){
        if(!entry.current)flag='历史成果';
        if(!entry.restricted)content+='<div class="pd-history-value">'+h(entry.result)+'</div>';
        content+=resultProof(entry);
      }
    }else content=h(entry.description);
    return '<div class="pd-event" data-update-kind="'+h(kind)+'">'+
      '<div class="pd-event-head">'+time+'<strong>'+h(verb)+'</strong>'+(flag?'<small>'+h(flag)+'</small>':'')+'</div>'+
      '<div class="pd-event-body">'+content+'</div></div>';
  });
  const log=(name,caption,html,n='')=>`<details class="pd-log" data-section="project-${id}-${name}">
    <summary>${I('right',14)}${caption}${n!==''?'<small>'+n+'</small>':''}</summary>${html}</details>`;
  const steps=d.milestones||[];
  const markers=active(item)?btn('msadd','添加里程碑','flag','text',id):'';
  return `<article class="project-detail">
    <div class="backline"><a href="#projects">${I('left',14)}项目列表</a>${goal?' / '+ref(goal.id,goal.title):''}${plan?' / '+ref(plan.id,plan.title):''}</div>
    <header class="page-head">
      <div class="pd-heading"><h1>${h(item.title)}</h1>${status(item)}${d.phase?pill(d.phase):''}</div>
      ${controls}
      <div class="pd-overview">${subtitle}${metrics}</div>
    </header>
    <div class="pd-grid">
      <div class="pd-main">
        ${projectTasks(s,item,graph,model,v)}
        ${blocks.context}
        <div class="pd-tracking">
          ${log('milestones','里程碑',markers+milestones(item,s),steps.length?steps.filter(x=>x.completed).length+'/'+steps.length:'')}
          ${log('activity','实际活动',blocks.activity)}
          ${timeline.length?log('timeline','进展时间线',timeline.join(''),timeline.length):''}
          ${log('history','最近变化',blocks.recent)}
        </div>
      </div>
      <aside class="pd-side">
        ${projectNext(s,item,info,graph,updates,model.next)}
        ${panel('当前进展',outcome,autoStatus,'pd-current'+(review||fact?.blocker||pending.size?' pd-attention':''))}
        ${projectFollowups(s,item,graph,updates,model)}
        ${projectSchedule(s,item,undefined,model.appointments)}
        <div class="pd-more">
          ${d.criterion||d.summary?log('brief',d.criterion?'验收与说明':'项目说明',summary):''}
          ${log('operations','更多操作',blocks.operations)}
        </div>
      </aside>
    </div>
  </article>`;
}
function detail(s,v,project){
  const i=s.map.get(v.id);
  if(!i)return empty('未找到此对象');
  if(i.details.trashedAt)return header('任务在回收站',h(i.title),btn('restoretask','恢复','back','primary',i.id)+'<a class="btn" href="#trash">查看回收站</a>');
  const {details:d,kind:k,id}=i,isTask=k==='task',p=k==='project'?project??projectModel(s,i):null;
  if(k==='project'&&!p)return empty('未找到可访问的项目');
  const parent=i.parent?s.map.get(i.parent):null;
  const connected=s.edges.filter(e=>e.src===id||e.dst===id);
  const actions=i.archived?'':(
    isTask?btn('toggle',i.state==='done'?'重开任务':'完成任务','check','primary',id)+btn('taskmenu','计划与操作','calendar','outline',id):
    p?btn('progress','更新进展','edit','primary',id)+btn('nextstep','指定下一步','arrow','outline',id):
    k==='feedback'?btn('decide','处理反馈','edit','primary',id)+btn('follow','记跟进','plus','outline',id):
    k==='book'?btn('read','记录阅读','book','primary',id):['note','life'].includes(k)?btn('body','编辑正文','edit','primary',id):'');
  const kids=(s.children.get(id)||[]).filter(c=>!c.archived);
  const acts=s.activities.filter(a=>(a.target===id||a.project===id)&&(!p||!s.map.get(a.target)?.details.private));
  const edges=connected.filter(e=>!s.map.get(e.src===id?e.dst:e.src)?.details.trashedAt).map(e=>{
    const x=s.map.get(e.src===id?e.dst:e.src),sequence=isTask&&e.role==='depends';
    const caption=sequence?(e.dst===id?'后续任务':'前置任务'):e.role==='depends'&&e.dst===id?'后续依赖':relationTitles[e.role];
    const locked=sequence&&!canEditPrerequisites(s,s.map.get(e.src));
    return row(x.details?.private?{...x,title:'私密反馈'}:x,caption,locked?'':iconBtn('unlink','close','移除关联',s.edges.indexOf(e)));
  }).join('');
  const history=s.history.filter(x=>x.target===id);
  const childKind={goal:'plan',plan:'project'}[k];
  const context=['project','book','task','note'].includes(k)||k==='life'&&profile.lifeRecord?'<div id="project-context"></div>':'';
  const activity=panel('实际活动',acts.map(a=>`<div class="journey"><span>${h(a.day)} · ${({follow:'跟进',timer:'计时',reading:'阅读',attempt:'尝试'})[a.kind]} ${a.minutes?a.minutes+' 分钟':''}</span><div>${h(a.note||titleOf(s,a.target))}</div></div>`).join('')||empty('没有活动记录'),btn('attempt','记录尝试','plus','text',id));
  const operations=panel('操作',`<div class="action-list">${['goal','plan','project'].includes(k)?btn('insight','查看指标来源','bars','',id):''}${!i.archived&&!['feedback','note','life'].includes(k)?btn('state','更改状态','circle','',id):''}
      ${isTask&&active(i)?btn('focusnote','写过程笔记','note','',id):''}
      ${!i.archived&&isTask&&i.parent&&active(i)?btn('setnext','设为项目下一步','arrow','',id):''}
      ${!i.archived&&active(i)?btn('timer',s.busy?.target===id?'结束计时':'开始计时',s.busy?.target===id?'stop':'play','',id):''}
      ${!d.private&&k!=='feedback'&&(k!=='life'||profile.lifeRecord)?'<a class="btn fx-soft" href="#record/'+h(id)+'">'+I('stack',16)+h(profile.recordLabel)+'</a>':''}
      ${!i.archived&&!d.private?btn('chatitem','与助手讨论这项内容','ai','',id):''}
      ${btn('archive',i.archived?'恢复记录':'归档','project','',id)}${isTask?btn('trashtask','移到回收站','back','danger',id):''}</div>`);
  const sequence=isTask&&parent?.kind==='project'&&!i.archived&&i.state!=='cancelled'
    ?btn('task-relations','先后关系','','text',id):'';
  const materials=p?'':panel('关联资料',edges||empty('暂无关联'),sequence+btn('link','关联','link','text',id));
  const schedule=p?'':panel('日程',s.activeSlots.filter(x=>x.target===id).map(x=>`<div class="data-row row"><span class="grow">${fmt(x.day)} ${x.time} · ${x.minutes} 分钟</span>${iconBtn('slotedit','edit','调整时间',x.id)}</div>`).join('')||empty('未安排时段'),k!=='feedback'&&active(i)?btn('schedule','安排','plus','text',id):'');
  const recent=history.slice(0,8).map(e=>`<div class="journey"><span>${stamp(e.at,s.zone)} · ${({manual:'手动',confirmed:'本人确认',obsidian:'Obsidian',markdown:'正文'})[e.actor]||'本机'}</span><div>${h(e.op==='link'?'已增加关联':e.op==='unlink'?'已解除关联':e.description)}</div></div>`).join('')||empty('暂无变化');
  if(p)return projectDetail(s,p,{actions,context,activity,operations,recent},v);
  return `<div class="backline"><a href="#${({project:'projects',task:'tasks',goal:'goals',plan:'goals',feedback:'feedback'})[k]||'records'}">${I('left',15)}${labels[k]}列表</a>${parent?' / '+ref(parent.id,parent.title):''}</div>
    ${header(h(i.title),status(i)+'　'+(i.start?'开始 '+fmt(i.start)+'　':'')+(i.due?'期限 '+fmt(i.due)+'　':'')+'优先级 '+priorities[i.priority],actions+iconBtn('edit','edit','编辑属性',id,'outline'))}
    ${context}
    <div class="home-grid"><div class="stack">
    ${isTask?taskResultSection(s,i):''}
    ${d.criterion||d.summary||d.from||d.source||d.category||d.author||d.decision||d.estimate?panel(k==='feedback'?'反馈内容':'说明',`${mono(d.criterion||d.summary||'')}${d.criterion&&d.summary?mono(d.summary):''}${d.private?pill('私密 · 不进入助手','gold'):''}${d.estimate?'<p>预定 '+d.estimate+({task:' 分钟',goal:' 项规划',plan:' 个项目',project:' 项任务'}[k]||'')+'</p>':''}<p class="muted">${[d.from,d.source,d.category,d.on&&k==='life'?fmt(d.on):'',k==='life'&&d.category==='健身训练'&&d.trainingMinutes?'训练 '+d.trainingMinutes+' 分钟':'',d.author,fmt(d.received),d.checkOn?'复查 '+fmt(d.checkOn):'',d.decision?({accepted:'采纳',partial:'部分采纳',defer:'暂缓',declined:'不采纳'})[d.decision]:''].filter(Boolean).map(h).join(' · ')}</p>`):''}
    ${k==='book'?panel('阅读进度',bookCard(s,i),i.archived?'':newBtn('note','写读书笔记',id,'text')):''}
    ${['note','life','book'].includes(k)?panel('Markdown 正文',`<div id="note-preview" class="prose">正在读取…</div>`,btn('body','编辑正文','edit','text',id)):''}
    ${childKind?panel('关联'+labels[childKind]+' <span class="number">'+kids.length+'</span>',kids.map(c=>row(c,h(c.details.criterion),status(c))).join('')||empty('尚无'+labels[childKind]),
      (k==='plan'?btn('breakdown','分段规划','calendar','text',id):'')+newBtn(childKind,'新建'+labels[childKind],id,'text')):''}
    ${activity}
    </div><div class="stack">
    ${operations}${materials}${schedule}${panel('最近变化',recent)}
    </div></div>`
}
export function screen(s,v,project){
 if(v.name==='item')return detail(s,v,project);
 return ({home,tasks,projects,goals,records,feedback,calendar,review,
   fitness:fitnessPage,settings:settingsPage,assistant:home}[v.name]||home)(s,v)
}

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
