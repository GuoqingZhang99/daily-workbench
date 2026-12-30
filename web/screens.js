import {stageLabel,flagsOf,canArrange} from './task-state.js';
import {statusMark} from './work-status.js';
import {pref,writePref} from './workspace.js';
import {modeBar} from './home-modes.js';
import {atlasHome} from './atlas-home.js';
import {calendarBar,googleOnDay} from './google-calendar.js';
import {I,h,btn,iconBtn,mono,labels,names,priorities,active,shift,monday,fmt,week,stamp,pill,status,ref,empty,panel,meter,ratio,titleOf,projectInfo,sectionNames} from './ui.js';
import {recordPanels,recordRow as row,readingPosition} from './record-panels.js';
import {bar,rail} from './studio.js';
import {projectColumns,projectSurface} from './project-surfaces.js';
import {library} from './library.js';
import {planner,weeklyGrid,calendarSpan,calendarList,calendarModel,monthModel} from './planner.js';
import {projectTimeline} from './portfolio.js';
import {taskPage,taskHeader} from './task-hub.js';
import {goalPageView} from './goal-hub.js';
import {goalChild} from './goal-model.js';
import {projectListing} from './project-order.js';
import {projectSortControl} from './project-sort-control.js';
import {today} from './today.js';
import {milestones} from './inspect.js';
import {projectTasks} from './project-tasks.js';
import {projectNext} from './project-next.js';
import {projectSchedule} from './project-schedule.js';
import {taskResultButton,taskResultSection} from './task-result.js';
import {projectModel} from './project-model.js';
import {projectFollowups} from './project-followups.js';
import {fitnessPage} from './fitness.js';
import {feedbackInbox} from './feedback-model.js';
import {trainingStatus} from './training-status.js';
import {settingsPage} from './settings-page.js';
import {workspaceProfile as profile} from './workspace-profile.js';
const newBtn=(kind,title='新建'+labels[kind],parent='',cls='primary')=>btn('create',h(title),'plus',cls,kind,'data-parent="'+parent+'"');
const toggle=(v,opts,key='tab')=>`<div class="seg">${opts.map(([id,n])=>btn(key,h(n),'',v===id?'chosen':'',id)).join('')}</div>`;
const dateNav=(today,where)=>`<div class="date-nav">${iconBtn('prev','left','上一期')}${btn('today',today?'今天':'回今天','','',where)}${iconBtn('next','right','下一期')}</div>`;
const header=(title,sub,tools='')=>`<header class="page-head"><div><h1>${title}</h1><p>${sub}</p></div><div class="row gap wrap">${tools}</div></header>`;
export function shell(s,route,body,offline){
  const r=route.name,selected=r==='item'&&route.fitReturn?'fitness':
    r==='item'?({project:'projects',task:'tasks',goal:'goals',plan:'goals',feedback:'feedback'})[s.map.get(route.id)?.kind]||'records':r;
  return rail(s,selected,offline,route,sectionNames)+`<div class="main">
      ${modeBar(s,route)}${bar(s,selected,offline,route,sectionNames)}
      <main>${body}</main>
    </div>`;
}
function taskRow(s,t,{date=s.today,why=[],plan=false,historic=false}={}){
  const p=t.parent?s.map.get(t.parent):null,done=t.state==='done',showDue=t.due&&t.state!=='cancelled';
  if(historic)return `<div class="task-row completed" data-item="${t.id}"><span class="round checked">${I('check',14)}</span><div class="grow">${ref(t.id,t.title,'task-title')}</div>${!done?pill('当前'+stageLabel(t)):''}${iconBtn('peek','peek','预览 · '+t.title,t.id,'peek-btn')}</div>`;
  const slot=s.activeSlots.filter(x=>x.target===t.id&&x.day===date);
  const note=[p?.title||'独立任务',slot.length?slot.map(x=>x.time).join(' / '):'',why.filter(x=>x!=='时段').join(' · ')].filter(Boolean);
  const drag=plan&&canArrange(t)?` draggable="true" data-wg-task="${h(t.id)}"`:'';
  return `<div class="task-row ${done?'completed':''}" data-item="${t.id}"${drag}>
    <button class="round ${done?'checked':''} pr${t.priority}" data-do="toggle" data-id="${t.id}" title="${done?'重新打开':'完成任务'}" aria-label="${done?'重开':'完成'} ${h(t.title)}">${done?I('check',14):''}</button>
    <div class="grow"><div class="row wrap">${ref(t.id,t.title,'task-title')}${flagsOf(t).important&&!done?pill('重要','coral'):''}${flagsOf(t).urgent&&!done?pill('紧急','gold'):''}<button type="button" aria-haspopup="menu" data-do="stage-picker" data-id="${t.id}" class="state-inline">${status(t)}</button></div>
    <div class="task-meta">${note.map(h).join('<i>·</i>')}</div></div>
    ${showDue?`<span class="due">${statusMark(s,t,'date')}</span>`:''}
    ${!plan?iconBtn('peek','peek','预览 · '+t.title,t.id,'peek-btn'):''}
    ${active(t)?(plan?iconBtn('schedule','calendar','安排时段',t.id):iconBtn('taskmenu','more','任务操作',t.id)) : ''}
  </div>`
}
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
function tasks(s,v){return taskPage(s,v)}
function projects(s,v){
  const view=v.projectView||(v.useTimeline?'line':'card');
  const {scope:tab,query,list,sort}=projectListing(s,v);
  const blank=query?empty('当前范围没有匹配的项目','<button type="button" class="btn text" data-clear-project-query>清空搜索</button>'):
    empty(({need:'暂无待跟进的项目',active:'暂无推进中的项目',done:'暂无已完成的项目',all:'暂无项目'})[tab],
    tab==='all'?'':btn('tab','查看全部项目','','text','all'));
  const picker=(label,key,selected,choices)=>`<div class="seg" role="group" aria-label="${label}">${choices.map(([id,text])=>
    btn(key,text,'',selected===id?'chosen':'',id,'aria-pressed="'+(selected===id)+'"')).join('')}</div>`;
  const head=`<header class="page-head project-head"><h1>项目</h1><span class="project-count" aria-live="polite">${list.length} 项</span>
    <label class="project-search">${I('search',15)}<input type="search" id="project-query" aria-label="搜索项目名" placeholder="搜索项目名" maxlength="240" autocomplete="off" value="${h(v.projectQuery)}"></label>
    <div class="tools">${picker('项目范围','tab',tab,[['active','推进中'],['need','待跟进'],['done','已完成'],['all','全部']])}
    ${picker('项目视图','project-view',view,[['card','卡片'],['list','列表'],['line','时间线']])}
    ${projectSortControl(tab,sort)}</div>${newBtn('project')}</header>`;
  const labels=view==='list'?projectColumns():'';
  const body=view==='line'?projectTimeline(s,v,list,blank):!list.length?blank:
    `<div class="${view==='list'?'project-list':'cards'}">${labels}${list.map(row=>projectSurface(s,row,view)).join('')}</div>`;
  return head+`<div class="project-results">${body}</div>`;
}
function goals(s,v){return goalPageView(s,v)}

function feedbackRow({item,check,checkLabel,pending,linked},selected,open){
  const {id,title,state,details:d}=item,count=pending.length;
  const trigger=`data-fb-open="${h(id)}" aria-controls="fb-progress" aria-expanded="${open}"`;
  const action=state==='verify'?'验证':state==='closed'?'重开':'处理';
  const showCount=linked.length||state==='following';
  return `<div class="fb-row data-row" data-feedback="${h(id)}" data-state="${h(state)}" data-check="${check}"
    data-private="${!!d.private}" data-selected="${selected}" data-open="${open}" data-pending="${count}">
    <span class="fb-check" title="${d.checkOn?'复查日 '+h(d.checkOn):'未设复查日'}">${checkLabel}</span>
    <button type="button" class="fb-title" ${trigger} title="${h(title)}">
      <strong>${h(title)}</strong>
      <span class="fb-meta">${d.private?' <span class="fb-private">'+I('lock',12)+'仅本人</span>':''}
        <span>${h(d.from||'未填来源')}</span>${d.received?'<time datetime="'+h(d.received)+'">'+fmt(d.received)+'收到</time>':''}</span>
    </button>
    <span class="fb-state">${names[state]}</span>
    ${showCount?`<button type="button" class="fb-count" ${trigger} data-pending="${count}"
      title="查看跟进任务和处理进度">${count} 项未完</button>`:''}
    ${btn('decide',action,'','fb-handle',id)}
    ${iconBtn('peek','peek','预览 · '+title,id,'peek-btn')}
  </div>`;
}

function feedbackTask(s,t){
  const project=s.map.get(t.parent);
  return `<li class="fb-task" data-task="${h(t.id)}">
    <div>${ref(t.id,t.title,'fb-task-title')}
      <div>${project?ref(project.id,project.title,'fb-project'):'独立任务'}${t.due?' · '+fmt(t.due)+'到期':''}</div>
    </div>
    <span>${h(stageLabel(t))}${t.archived?' · 已归档':''}</span>
  </li>`;
}

function feedbackSide(s,{item,pending,linked,step,decision,followups},open){
  const {id,title,state,details:d}=item;
  const past=linked.filter(t=>!active(t));
  const tasks=items=>`<ul>${items.map(t=>feedbackTask(s,t)).join('')}</ul>`;
  const log=a=>`<div class="fb-note"><time datetime="${h(a.day)}">${fmt(a.day)}</time><span>${h(a.note)}</span></div>`;
  const action=state==='verify'?'验证结果':state==='closed'?'重新打开':'处理反馈';
  const decide=btn('decide',action,'',state==='following'?'outline':'primary',id);
  const follow=state==='closed'?'':btn('follow','记跟进','',state==='following'?'primary':'outline',id);
  return `<aside class="fb-side" id="fb-progress" aria-label="处理进度" data-feedback="${h(id)}" data-state="${h(state)}" data-open="${open}">
    <header><h2>处理进度</h2>
      <span>${d.checkOn?'复查日 '+fmt(d.checkOn):'未设复查日'}</span>
      <button type="button" class="fb-collapse" data-fb-close="${h(id)}" aria-label="收起处理进度">${I('close',16)}</button>
    </header>
    <div class="fb-subject"><strong>${h(title)}</strong><a class="fb-detail-link" href="#item/${h(id)}">详情${I('right',14)}</a></div>
    <div class="fb-source">${[d.private?'仅本人':'',d.from,d.received&&fmt(d.received)+'收到',decision].filter(Boolean).map(h).join(' · ')}</div>
    ${d.summary?`<details class="fb-original"><summary>查看反馈原文</summary>${mono(d.summary)}</details>`:''}
    <p class="fb-next"><span class="fb-state">${names[state]}</span>${step}</p>
    ${pending.length?tasks(pending):''}
    ${past.length?`<details class="fb-past"${pending.length?'':' open'}><summary>其他跟进任务 · ${past.length}</summary>${tasks(past)}</details>`:''}
    <div class="fb-actions">
      ${state==='following'?follow+decide:decide+follow}
      ${state==='closed'?'':btn('edit','调整复查日','','outline',id,'data-check-on="1"')}
    </div>
    ${followups.length?`<section class="fb-followups"><h3>跟进记录 <span>${followups.length}</span></h3>${log(followups[0])}
      ${followups.length>1?`<details><summary>更早的 ${followups.length-1} 条记录</summary>${followups.slice(1).map(log).join('')}</details>`:''}
    </section>`:''}
  </aside>`;
}

function feedback(s,v){
  const {tab,sort,counts,rows,focus,selected}=feedbackInbox(s,v);
  const tabs=Object.keys(counts).map(key=>{
    const label=key==='active'?'未关闭':key==='all'?'全部':names[key];
    return btn('tab',label+'<span>'+counts[key]+'</span>','',tab===key?'chosen':'',key,'aria-pressed="'+(tab===key)+'"');
  });
  const cut=rows.indexOf(selected)+1;
  const list=row=>feedbackRow(row,row===selected,row===focus);
  // Keep the selected row and its actions adjacent in the tab order on both layouts.
  return `<div class="fb-page"><section class="fb-board" aria-label="反馈收件箱">
    <header class="fb-head"><h1>反馈</h1><div class="fb-tabs" role="group" aria-label="筛选反馈">${tabs.join('')}</div>
      <select data-fb-sort aria-label="反馈排序"><option value="checkOn">按复查日</option>
        <option value="received"${sort==='received'?' selected':''}>按收到日</option></select>
      ${newBtn('feedback','收集反馈')}
    </header>
    ${selected?`<div class="fb-content">
      <div class="fb-list"><div class="fb-list-head"><h2>复查日</h2><span>未完成任务 · 下一步</span></div>
        ${rows.slice(0,cut).map(list).join('')}</div>
      ${feedbackSide(s,selected,!!focus)}
      <div class="fb-tail">${rows.slice(cut).map(list).join('')}</div>
    </div>`:empty(counts.all?'暂无符合条件的反馈':'还没有反馈')}
  </section></div>`;
}

export function bindFeedback(app,desk){
  const page=desk.querySelector('.fb-page'),{v}=app;
  const sort=page.querySelector('[data-fb-sort]');
  const first=page.querySelector('.fb-side[data-open=false]');
  if(first){
    // The first item is previewed automatically only when two columns fit.
    const sync=()=>{
      const visible=first.getClientRects().length>0;
      for(const b of page.querySelectorAll('.fb-row[data-selected=true] [data-fb-open]'))
        b.setAttribute('aria-expanded',String(visible));
    };
    sync();
    const observer=new ResizeObserver(()=>first.isConnected?sync():observer.disconnect());
    observer.observe(first);
  }
  sort.onchange=()=>{
    v.sort=sort.value;
    v.fbFocus='';
    app.render();
    desk.querySelector('[data-fb-sort]')?.focus({preventScroll:true});
  };
  page.onkeydown=e=>{
    if(e.key==='Escape'&&e.target.closest('.fb-side,.fb-row[data-open=true]')){
      const close=page.querySelector('[data-fb-close]');
      if(close?.getClientRects().length)close.click();
    }
  };
  page.onclick=e=>{
    const action=e.target.closest('[data-do]');
    if(action){
      if(action.dataset.do==='tab')v.fbFocus='';
      return;
    }
    const trigger=e.target.closest('[data-fb-open],[data-fb-close]');
    const row=e.target.closest('.fb-row');
    if(!row&&!trigger)return;
    const id=row?.dataset.feedback||trigger.dataset.fbClose;
    const inline=getComputedStyle(page.querySelector('.fb-content')).display==='block';
    const collapse=!row||inline&&v.fbFocus===id;
    const anchor=collapse?v.fbAnchor:row.getBoundingClientRect().top;
    v.fbFocus=collapse?'':id;
    v.fbAnchor=collapse?undefined:anchor;
    app.render();
    const current=desk.querySelector('.fb-row[data-feedback="'+CSS.escape(id)+'"]');
    if(!current)return;
    current.querySelector(trigger?.matches('.fb-count')?'.fb-count':'.fb-title')?.focus({preventScroll:true});
    if(inline){
      // Switching between rows removes an earlier inline panel. Keep the
      // clicked row in view and leave room for its actions below.
      const top=collapse?anchor:Math.min(anchor,Math.max(8,window.innerHeight-340));
      if(top==null)current.scrollIntoView({block:'nearest'});
      else window.scrollBy(0,current.getBoundingClientRect().top-Math.max(8,top));
    }
  };
}
function records(s,v){
  const tab=v.tab||'all';
  const cards=v.id==='cards';
  const title=`<div class="record-head"><header class="page-head">
    <h1>阅读与笔记</h1>
    <div class="sd-library-switch" role="navigation" aria-label="切换阅读视图">
      <a ${cards?'':'class="on" aria-current="page"'} href="#records">${I('list',15)}全部记录</a>
      <a ${cards?'class="on" aria-current="page"':''} href="#records/cards">${I('peek',15)}卡片工作区</a>
    </div>
    <div class="record-actions">${newBtn('life','记生活','','text')+newBtn('book','添加书籍','','outline')+newBtn('note')}</div>
  </header></div>`;
  if(cards)return title+library(s,v);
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
      <span class="cal-period-dates">${dates} ${statusMark(s,p,'due')}</span>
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
        <span>${note}</span><b title="${h(t.title)}">${h(t.title)}</b>${statusMark(s,t,'both')}</a>`};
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
  if(v.tab!=='planner'&&v.tab!=='month'&&!calendarList(v)){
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
  if(app.v.tab==='month')bindCalendarMonth(app,desk);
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
// The month is for finding a date, then inspecting that day's work.
// Project dates and deadlines are reminders, never booked minutes.
function calendarMonth(s,v,model,localRow){
  const date=v.date,month=date.slice(0,7),chosen=model.lookup.get(date);
  const title=month.slice(0,4)+'年'+Number(month.slice(5))+'月';
  const weekdays=Array.from('一二三四五六日',(label,i)=>
    `<span class="cm-weekday${i>4?' cm-weekend':''}" aria-hidden="true">周${label}</span>`).join('');
  const minutes=n=>n<60?n+' 分钟':Math.floor(n/60)+' 小时'+(n%60?' '+n%60+' 分':'');
  const stamp=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
  // A dated milestone can belong to a project without a planned period.
  // Both the cell and its inspector count that project once.
  const projectCount=row=>new Set([...row.projects.map(p=>p.id),...row.milestones.map(m=>m.project.id)]).size;
  function cell(row,index){
    const {day,events,googleCount,due,milestones,starting,ending}=row;
    const count=projectCount(row);
    const selected=day===date,today=day===s.today,muted=!day.startsWith(month);
    const caption=[day.slice(0,4)+'年'+fmt(day)+' '+week(day),today&&'今天',
      events.length+' 段日程',googleCount&&'含 Google '+googleCount+' 段',due.length&&due.length+' 项任务到期',
      count&&count+' 个项目',starting.length&&starting.length+' 个开始',ending.length&&ending.length+' 个截止',
      milestones.length&&milestones.length+' 个里程碑'].filter(Boolean).join('，');
    // Show the earliest two useful landmarks. The full list stays in the
    // inspector, including simultaneous appointments and off-period milestones.
    const marks=[];
    function mark(key,tone,lead,text,done){
      if(marks.length<2)marks.push(`<span class="cm-event${key?' '+key:''}${done?' cm-done':''}" data-pl-tone="${tone}" title="${h(lead+' '+text)}"><time>${lead}</time><span>${h(text)}</span></span>`);
    }
    if(milestones.length)mark('cm-milestone','apricot','◆',milestones[0].step.title,milestones[0].step.completed);
    if(ending.length)mark('cm-cutoff','apricot','截止',ending[0].title,ending[0].state==='done');
    const shown=events.slice(0,2-marks.length);
    for(const event of shown)mark('',event.tone,event.allDay?'全天':event.time,event.title,event.done);
    const more=events.length+milestones.length+ending.length-marks.length;
    const edge=milestones.length?
      `<span class="cm-edge-mark${milestones.every(m=>m.step.completed)?' cm-done':''}" title="里程碑">◆</span>`:
      ending.length?`<span class="cm-edge-mark" title="项目截止">${I('flag',10)}</span>`:'';
    const project=count?`<span class="cm-project" data-project-count="${count}" title="项目 ${count} 个">${I('project',11)}${count}</span>`:'';
    const extra=more>0?`<span class="cm-extra" data-cm-more="${shown.length<events.length?'agenda':'projects'}" title="另有 ${more} 项日程或项目节点">+${more}</span>`:'';
    return `<button type="button" class="cal-day${selected?' selected':''}${today?' real':''}${muted?' fade':''}${index%7>4?' cm-weekend':''}"
      data-do="date" data-id="${day}" aria-label="${caption}" aria-pressed="${selected}" tabindex="${selected?0:-1}" ${today?'aria-current="date"':''}>
      <span class="cm-date-line"><span class="cal-date"><strong>${Number(day.slice(8))}</strong></span>
        <span class="cm-counts">${googleCount?`<small class="gc-day" aria-label="Google · ${googleCount} 段"><span>G</span> ${googleCount}</small>`:''}${due.length?`<span class="cm-due">${due.length} 到期</span>`:''}</span></span>
      <span class="cm-rows">${marks.join('')}</span>
      <span class="cm-foot">${extra}${project}</span>
      <span class="cm-mobile" aria-hidden="true">${events.length?`<span class="cm-n">${events.length}</span>`:''}${due.length?`<span class="cm-due">${due.length}</span>`:''}${edge}</span>
    </button>`;
  }
  const {events,due,projects,milestones,overlap,busy,ending}=chosen;
  const dayLabel=fmt(date)+' · '+week(date);
  const reminder=(item,name,note,cls,action)=>`<div class="cm-item ${cls}">
    <button class="cm-peek" type="button" data-do="peek" data-id="${h(item.id)}" data-peek-day="${date}">
      <strong>${h(name)}</strong><small>${h(note)}</small>
    </button>${action}</div>`;
  const appointments=events.map(x=>{
    if(!x.google)return localRow(x);
    const end=Number(x.time.slice(0,2))*60+Number(x.time.slice(3))+x.minutes;
    return googleOnDay({google:{enabled:true,events:[{...x,date,start:x.time,end:stamp(end)}]}},date);
  }).join('');
  const tasks=due.map(t=>{
    const label=[stageLabel(t),s.map.get(t.parent)?.title].filter(Boolean).join(' · ');
    return reminder(t,t.title,label,'',canArrange(t)?iconBtn('schedule','calendar','安排时段 · '+t.title,t.id,'cm-arrange'):'');
  }).join('');
  const steps=milestones.map(({project,step})=>reminder(project,'◆ '+step.title,
    (step.completed?'已完成':'待完成')+' · '+project.title,'cm-milestone'+(step.completed?' cm-done':''),
    ref(project.id,'查看项目'))).join('');
  const dates=projects.map(p=>{
    const boundary=p.due===date&&p.start===date?'当日起止':p.due===date?'当日截止':p.start===date?'当日开始':'';
    const range=p.start&&p.due&&p.start!==p.due?fmt(p.start)+' 至 '+fmt(p.due):fmt(p.start||p.due);
    return reminder(p,p.title,[boundary||names[p.state],range].filter(Boolean).join(' · '),
      p.due===date?'cm-cutoff':'',ref(p.id,'详情'));
  }).join('');
  const projectList=(steps?'<h4>里程碑</h4>'+steps:'')+(dates?(steps?'<h4>项目周期</h4>':'')+dates:'');
  const totalProjects=projectCount(chosen);
  const panels=[
    ['agenda','日程',events.length,appointments,'当天没有时间块',[events.length&&'占用 '+minutes(busy),overlap&&'重叠 '+minutes(overlap),chosen.googleCount&&'Google 只读'].filter(Boolean).join(' · ')],
    ['due','到期',due.length,tasks,'没有未完成的到期任务',due.length?'按任务截止日列出，仅显示未完成项':''],
    ['projects','项目',totalProjects,projectList,'当天没有项目周期或里程碑',totalProjects?'截止 '+ending.length+' · 里程碑 '+milestones.length+' · 不占用时段':'']
  ];
  const tab=v.monthSection||(!events.length&&(milestones.length||ending.length)?'projects':!events.length&&due.length?'due':'agenda');
  const cells=model.days.map(cell).join('');
  return `<section class="cm-board" aria-label="${title}月历">
    <div class="cm-field">
      <div class="cm-heading"><strong>${title}</strong><div class="cm-legend">
        <span class="cm-key-local">日程</span><span class="cm-key-due">到期</span>
        <span class="cm-key-project">项目</span><span class="cm-key-step">里程碑</span>
      </div></div>
      <div class="calendar month" role="group" aria-label="${title}，方向键移动，回车选日">${weekdays}${cells}</div>
    </div>
    <aside class="cm-detail" aria-label="${dayLabel} 当日详情">
      <header class="cm-detail-head"><strong aria-live="polite">${dayLabel}</strong>
        <button type="button" class="cm-open-day" aria-label="查看${fmt(date)}日视图" title="查看日视图">${I('expand',14)}</button>
        ${btn('schedule','添加','plus','cm-add','','aria-label="在'+fmt(date)+'添加时段"')}</header>
      <div class="cm-tabs" role="group" aria-label="当日内容">${panels.map(([key,name,count])=>
        `<button type="button" data-cm-tab="${key}" aria-controls="cm-panel-${key}" aria-pressed="${tab===key}"><span>${name}</span><b>${count}</b></button>`).join('')}</div>
      ${panels.map(([key,,,,,note])=>note?`<p class="cm-note" data-cm-note="${key}" ${tab===key?'':'hidden'}>${note}</p>`:'').join('')}
      <div class="cm-scroll" role="region" tabindex="0" aria-label="${dayLabel} 事项">
        ${panels.map(([key,name,,contents,empty])=>`<div class="cm-panel${key==='agenda'?' cal-agenda':''}" data-cm-section="${key}" id="cm-panel-${key}"
          aria-label="${name}" ${tab===key?'':'hidden'}>${contents||`<p class="cm-empty">${empty}</p>`}</div>`).join('')}
      </div>
    </aside>
  </section>`;
}

function bindCalendarMonth(app,desk){
  const root=desk.querySelector('.cm-board');
  if(!root)return;
  const {v}=app,list=root.querySelector('.cm-scroll'),cells=[...root.querySelectorAll('.cal-day')];
  const tabs=[...root.querySelectorAll('[data-cm-tab]')];
  function setTab(value){
    v.monthSection=value;
    for(const tab of tabs)tab.setAttribute('aria-pressed',String(tab.dataset.cmTab===value));
    for(const el of root.querySelectorAll('[data-cm-section],[data-cm-note]'))
      el.hidden=(el.dataset.cmSection||el.dataset.cmNote)!==value;
    // Stop any momentum from the previous list, including a PageDown that
    // is still animating when the tabs are switched.
    list.scrollTop=0;
    list.scrollTo({top:0,behavior:'smooth'});
    v.monthScroll=null;
  }
  for(const tab of tabs)tab.onclick=()=>setTab(tab.dataset.cmTab);
  root.querySelector('.cm-open-day').onclick=()=>app.calendarView('tab','day').catch(error=>app.toast(error.message));
  const current=()=>tabs.find(t=>t.getAttribute('aria-pressed')==='true').dataset.cmTab;
  if(v.monthScroll?.day===v.date&&v.monthScroll.section===current())list.scrollTop=v.monthScroll.top;
  list.onscroll=()=>{if(root.isConnected)v.monthScroll={day:v.date,section:current(),top:list.scrollTop}};
  const grid=root.querySelector('.calendar.month');
  // A date is a single keyboard stop. Pointing at one of its markers also
  // selects the corresponding list without introducing buttons in buttons.
  grid.addEventListener('click',event=>{
    const date=event.target.closest('.cal-day');
    if(!date)return;
    const target=event.target;
    if(target.closest('.cm-project,.cm-milestone,.cm-cutoff,.cm-edge-mark'))v.monthSection='projects';
    else if(target.closest('.cm-due'))v.monthSection='due';
    else if(target.closest('.cm-event,.cm-n,.gc-day'))v.monthSection='agenda';
    else if(target.closest('.cm-extra'))v.monthSection=target.closest('.cm-extra').dataset.cmMore;
    v.monthScroll=null;
  });
  grid.onkeydown=event=>{
    const index=cells.indexOf(event.target);
    if(index===-1||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
    const step={ArrowUp:-7,ArrowDown:7,ArrowLeft:-1,ArrowRight:1,Home:-(index%7),End:6-index%7}[event.key];
    if(!Number.isInteger(step))return;
    event.preventDefault();
    const next=cells[index+step];
    if(!next)return;
    for(const cell of cells)cell.tabIndex=cell===next?0:-1;
    next.focus();
  };
}

function calendar(s,v){
  const d=v.date,w=monday(d),unit=calendarSpan(v),m=d.slice(0,7),start=unit==='month'?monday(m+'-01'):w;
  const planning=v.tab==='planner',list=calendarList(v),dayOnly=unit==='day';
  const view=calendarModel(s,v),N=view.capacity.tasks.length;
  const selectedPart=v.calPart??pref(s,calendarSectionKey,'');
  const appointments=s.activeSlots.filter(slot=>slot.day===d);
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
    return section(period,daily?'当天未安排':'周计划',(daily?pending.size:selected.length)+' 项',content,
      (daily?'当天日计划中尚未安排时段的待办。全部日计划 ':'当周计划 ')+selected.length+' 项'+(locked?'，原定 '+locked.targets.length+' 项':'，尚未确认原计划'));
  };
  const periods=projectPeriods(s,v,dayOnly?d:start,dayOnly?1:unit==='month'?42:7);
  const rangeScope=dayOnly?'当天':'当周';
  const top=`<header class="page-head cal-toolbar" data-cal-span="${unit}" data-window-start="${view.window.start}"
    data-window-end="${view.window.end}" data-window-step="${view.window.step}">
    <h1>计划与日历</h1>
    <div class="cal-toolbar-date">${dateNav(d===s.today,'calendar')}<input aria-label="跳至日期" type="date" id="date-jump" min="1900-01-01" max="2199-12-31" value="${d}"></div>
    <div class="seg cal-span" role="group" aria-label="日期范围">${[['day','日视图'],['week','周视图'],['month','月视图']].map(([id,label])=>
      btn('tab',label,'',unit===id?'chosen':'',id,'aria-pressed="'+(unit===id)+'"')).join('')}</div>
    ${unit==='month'?'':`<div class="seg cal-display" role="group" aria-label="显示方式">
      ${btn('calendar-display',I('calendar',14)+'<span>时间轴</span>','',list?'':'chosen','grid','data-cal-display="grid" title="时间轴" aria-label="时间轴" aria-pressed="'+!list+'"')}
      ${btn('calendar-display',I('list',14)+'<span>列表</span>','',list?'chosen':'','agenda','data-cal-display="agenda" title="日程列表" aria-label="日程列表" aria-pressed="'+list+'"')}
    </div>`}
    ${btn('tab','<span>排期</span><small>'+rangeScope+'待排</small><b>'+N+'</b>','layout','cal-planning'+(planning?' chosen':''),'planner',
      'aria-pressed="'+planning+'" title="'+(planning?'退出排期':unit==='month'?'安排选中日期所在周':'打开排期')+' · '+rangeScope+'待排 '+N+' 项" aria-label="排期 · '+rangeScope+'待排 '+N+' 项"')}
    ${btn('schedule','<span>安排时段</span>','plus','primary','','aria-label="安排时段" title="安排时段"')}
  </header><div class="cal-context">${calendarBar(v)}${planning||list?periods.html||'':''}</div>`;
  if(planning)return top+planner(s,v,view);
  function localRow(x){
    const title=titleOf(s,x.target),end=Number(x.time.slice(0,2))*60+Number(x.time.slice(3))+x.minutes;
    const owner=s.map.get(x.target);
    const mark=owner?.kind==='task'||owner?.kind==='project'?statusMark(s,owner,'both'):'';
    const until=String(Math.floor(end/60)).padStart(2,'0')+':'+String(end%60).padStart(2,'0');
    return `<div class="data-row cal-slot">
        <time datetime="${d}T${x.time}" aria-label="${x.time} 至 ${until}">${x.time}<span class="cal-dash"> – </span><span class="cal-end">${until}</span></time>
        <div class="grow">${ref(x.target,title,'strong')}${mark}</div><small>${x.minutes} 分钟</small>
        ${iconBtn('peek','peek','预览 · '+title,x.target,'peek-btn')}${iconBtn('slotedit','edit','更改时段 · '+title,x.id)}
      </div>`;
  }
  if(unit==='month')return top+`<div class="stack cal-overview-stack">
    ${calendarMonth(s,v,monthModel(s,v),localRow)}${periods.html}
    <section class="cal-summaries cm-plans" aria-label="${fmt(d)}的日周计划">
      <span class="cal-summary-date">${week(d)} · ${fmt(d)}</span>
      ${plan(d,'day')}${plan(w,'week')}
    </section></div>`;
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
   ${list?planner(s,v,view):weeklyGrid(s,v,periods,view)}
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
const reviewOrigins={original:'原计划',added:'临时追加',planned:'当期计划'};
function reviewDates(first,last=first){
  const cross=first.slice(0,4)!==last.slice(0,4);
  const label=d=>(cross?d.slice(0,4)+'年':'')+fmt(d);
  return label(first)+(first===last?'':' 至 '+label(last));
}
function reviewCalendar({unit,day},caption){
  const period=unit==='week'?'week':'day';
  return btn('review-calendar',h(caption),'','rv-link',day,'data-unit="'+period+'" title="查看 '+h(day)+(unit==='slot'?' 的时段':' 所在的计划')+'"');
}
function reviewDestination(entry,report,live){
  const {id,reason,destination:dest,completedOn}=entry;
  if(reason==='carried'&&dest){
    const slot=dest.unit==='slot',next=dest.day===shift(report.last,1);
    const period=dest.unit==='week'?'周':'日';
    const label=slot?'另有时段':next&&report.unit===dest.unit?(period==='周'?'已转下周':'已转次日'):'已加入'+period+'计划';
    return `<span class="rv-tag rv-done">${label}</span>${reviewCalendar(dest,fmt(dest.day)+(slot?' '+dest.time+' 看时段':' 看计划'))}`;
  }
  const later=completedOn&&completedOn>report.last;
  const done=later&&report.unit==='week'&&completedOn<=shift(report.last,7)?'下周完成':
    later&&completedOn===shift(report.last,1)?'次日完成':later?'之后完成':'已完成';
  const text={pending:'待决定',done,cancelled:'已取消',archived:'已归档',trashed:'在回收站',skipped:'暂不延续'}[reason];
  const undo=live&&reason==='skipped'?`<button type="button" data-rv-undo="${h(id)}" class="rv-link" aria-label="撤回暂不延续 · ${h(entry.title)}">撤回</button>`:'';
  const laterPlan=reason==='skipped'&&dest?reviewCalendar(dest,fmt(dest.day)+
    (dest.unit==='slot'?' '+dest.time+' 已排时段':dest.unit==='week'?' 已入周计划':' 已入日计划')):'';
  return `<span class="rv-tag ${reason==='pending'?'rv-wait':reason==='done'?'rv-done':''}">${text}${reason==='done'&&completedOn?' · '+fmt(completedOn):''}</span>${laterPlan?`<span class="rv-later-plan">${laterPlan}${undo}</span>`:undo}`;
}
function reviewEffort(r){
  const minutes=kind=>r.timeEntries.filter(x=>x.kind===kind).reduce((n,x)=>n+x.minutes,0);
  return [['专注',r.timerMinutes],['阅读',minutes('reading')],['尝试',minutes('attempt')],['跟进',minutes('follow')]]
    .filter(([,n])=>n>0).map(([name,n])=>name+' '+n+' 分').join(' · ')||'暂无计时或手动用时';
}
function reviewInspector(s,r,entry){
  const weekly=r.unit==='week',unit=weekly?'周':'日',next=shift(r.last,1);
  const first=next<s.today?(weekly?monday(s.today):s.today):next;
  const last=weekly?shift(first,6):first;
  const target=weekly?(first===next?'下周':'本周'):first===s.today?'今天':'明天';
  const effort=`<button type="button" data-rv-effort class="rv-link" aria-controls="rv-activities">${I('clock',15)}<span>${reviewEffort(r)}</span>${I('down',14)}</button>`;
  if(!entry)return `<h3>${weekly?'本周安排':'当日收尾'}</h3><p>没有需要决定的任务。</p>${effort}`;
  const item=s.map.get(entry.id),owner=s.map.get(item?.parent);
  const origin=entry.origin==='added'?'本'+unit+'临时追加':entry.origin==='original'?'原计划内':'本'+unit+'计划内';
  return `<div class="rv-head"><h3>${h(entry.title)}</h3>${ref(entry.id,'原任务','rv-link')}</div>
    <p>${origin}${owner?' · '+h(owner.title):''}${item?.due?' · 截止 '+h(item.due):''}</p>
    <div class="rv-target"><div class="rv-head"><b>加入${unit}计划</b><span>${reviewDates(first,last)}</span></div>
      <p>沿用原任务、截止日和已有时段。可稍后在日历里排时间。</p></div>
    <div class="rv-actions">
      <button type="button" class="btn primary" data-rv-carry="${h(entry.id)}" data-dest="${first}">加入${target}</button>
      <button type="button" class="btn outline" data-rv-skip="${h(entry.id)}" title="保留原任务，本期暂不安排">暂不延续</button>
    </div>${effort}`;
}
function reviewActivities(r){
  const readings=r.readingEntries||[],sessions=r.trainingEntries||[];
  const timers=r.timeEntries.filter(x=>x.kind==='timer');
  const entries=r.timeEntries.filter(x=>x.kind!=='reading'&&x.kind!=='timer');
  const minutes=n=>`<span>${n} 分钟</span>`;
  const row=(x,kind,name,meta='')=>`<li data-rv-${kind}="${h(x.id)}"><time datetime="${h(x.day)}">${fmt(x.day)}</time>
    <div>${name}${meta?'<small>'+h(meta)+'</small>':''}</div>${minutes(x.minutes)}</li>`;
  const title=x=>x.target?ref(x.target,x.title):h(x.title);
  const section=(name,rows)=>rows.length?`<h4>${name}</h4><ul class="rv-entries">${rows.join('')}</ul>`:'';
  const counts='尝试 '+r.attempts+' 次 · 跟进反馈 '+r.followups+' 次';
  return `<details id="rv-activities" class="rv-fold" data-rv-activities data-section="review-${r.unit}-${r.first}-activities" ${r.unit==='month'?'open':''}>
    <summary>${I('right',14)}<strong>投入明细</strong><span>${r.minutes} 分钟</span></summary>
    <p>计时 ${r.timerMinutes} 分钟 · 手动记录 ${r.manualMinutes} 分钟</p>
    ${section('专注计时',timers.map(x=>row(x,'time',title(x))))}
    ${section('阅读 · '+readings.length+' 次',readings.map(x=>row(x,'reading',title(x),readingPosition(x.position,x.unit))))}
    ${section('其他手动用时',entries.map(x=>row(x,'time',title(x),x.kind==='attempt'?'尝试':'跟进')))}
    <p>${counts}</p>
    ${sessions.length?section('训练 · '+r.trainingMinutes+' 分钟，单独统计',sessions.map(x=>row(x,'training',ref(x.id,x.title)))):''}
    </details>`;
}
function reviewVersions(s,r){
  const versions=s.reviews.filter(x=>x.unit===r.unit&&x.first===r.first).sort((a,b)=>b.version-a.version);
  const earlier=new Map();
  for(const x of s.reviews){
    if(x.unit!==r.unit||x.first>=r.first)continue;
    if(!earlier.has(x.first)||earlier.get(x.first).version<x.version)earlier.set(x.first,x);
  }
  const past=Array.from(earlier.values()).sort((a,b)=>b.first.localeCompare(a.first)).slice(0,6);
  const saved=versions.map((x,index)=>{
    const p=x.snapshot;
    const action=p.action;
    const status=(p.resolved||[]).map(entry=>`<li><span>${h(entry.title)}</span>${reviewDestination(entry,p,false)}</li>`).join('');
    const original=p.baselineAt||p.original.length?`<p>原定：${p.original.map(t=>h(t.title)).join('、')||'0 项'}</p>`:'';
    return `<details class="group" name="rv-saved" data-rv-version="${x.version}" data-section="review-saved-${h(x.id)}">
      <summary>${index?'':'最新 · '}第 ${x.version} 版 · ${stamp(x.confirmed,s.zone)} · 当时完成 ${p.actual.length} 项</summary>
      ${mono(x.reflection)}<p>下一步 · ${h(x.followup||'尚未指定')}</p>
      ${action?`<div data-rv-action>新行动　${ref(action.id,action.title)} ${action.day?reviewCalendar({unit:'day',day:action.day},fmt(action.day)+' 日计划'):'未排期'}</div>`:''}
      <p>当时验收：${(p.completedProjects||[]).map(t=>h(t.title)).join('、')||'未记录'}</p>
      <p>当时完成：${p.actual.map(id=>h(p.names[id])).join('、')||'无'}</p>${original}
      ${p.pending?.length?'<p>当时待决定 · '+p.pending.map(t=>h(t.title)).join('、')+'</p>':''}
      ${status?'<ul class="rv-saved-outcomes">'+status+'</ul>':''}</details>`;
  }).join('');
  const latest=versions[0]?.snapshot;
  const compare=latest?`<p class="rv-compare">最新保存 ${latest.actual.length} 项、${latest.minutes} 分钟　当前 ${r.actual.length} 项、${r.minutes} 分钟</p>
    ${latest.pending&&latest.pending.length!==r.pending.length?`<p>待决定 · 保存时 ${latest.pending.length} 项，当前 ${r.pending.length} 项</p>`:''}`:'';
  return `<section class="rv-history"><h3>已确认的复盘</h3>${compare}${saved||'<p>保存后可查看每一版的结果和决定。</p>'}
    ${past.length?'<h4>往期决定</h4>'+past.map(x=>`<div class="rv-prior">${btn('date',h(x.first),'','rv-link',x.first)}
       <p>${h(x.followup||x.reflection)}</p><small>第 ${x.version} 版</small></div>`).join(''):''}
  </section>`;
}
function review(s,v){
  const r=v.report,unit=v.tab||'day',date=v.date;
  if(!r)return header('复盘','读取本期数据…');
  const month=unit==='month',weekly=unit==='week',future=r.first>s.today;
  const planned=!month&&r.baselineAt,range=reviewDates(r.first,r.last),key='review-'+unit+'-'+r.first;
  const pending=r.pending||[],resolved=r.resolved||[];
  const selected=pending.find(x=>x.id===v.reviewSelected)||pending[0];
  const missed=new Set(r.missed),outcomes=new Map([...pending,...resolved].map(t=>[t.id,t]));
  const context=month?'按当月发生日期统计':planned?'原计划 '+r.original.length+' 项':'本期未确认原计划';
  const period=weekly?'周':month?'月':'日';
  const totals=[['实际完成',r.actual.length+' 项']];
  if(planned)totals.push(['原计划兑现',r.original.length?r.done.length+' / '+r.original.length:'无原定任务'],
    [r.last<s.today?'历史未兑现':'原计划尚未完成',r.missed.length+' 项']);
  if(!month&&!future)totals.push(['仍需决定',pending.length+' 项']);
  if(month)totals.push(['验收项目',r.completedProjects.length+' 个'],['本月进展',r.progress.length+' 条']);
  totals.push(['实际投入',r.minutes+' 分钟'],['阅读记录',r.readings+' 次']);
  const top=`<header class="rv-toolbar"><h1>复盘</h1>
    ${toggle(unit,[['day','每日'],['week','每周'],['month','每月']])}
    <div class="date-nav">${iconBtn('prev','left','上一期')}<input type="date" id="date-jump" value="${h(date)}" aria-label="复盘日期">
      ${iconBtn('next','right','下一期')}${btn('today',date===s.today?'今天':'回今天','','','review')}</div>
    ${future?'':btn('review','写复盘','edit','primary','','title="写'+period+'复盘"')}</header>
    <div class="phead"><h2>${range}</h2><span>${future?'周期开始后可以写复盘。':context}</span>
      ${v.panoramaBack?`<a class="rv-link" href="#${h(v.panoramaBack)}">${I('left',13)}返回全景工作区</a>`:
        `<a class="rv-link" href="#periods">${h(profile.reviewLabel)}${I('arrowup',13)}</a>`}</div>`;
  if(future)return `<article class="rv-page review-data" data-review-unit="${unit}">${top}
    <p class="rv-future">请先在日历安排本期计划。</p></article>`;
  const queue=`<section class="rv-queue">
    <div class="rv-head"><h3>需要决定 <span class="rv-tag ${pending.length?'rv-wait':''}">${pending.length}</span></h3>
      ${pending.length?btn('carry','安排未完成事项','','rv-link'):'<small>已处理完毕</small>'}</div>
    ${pending.map(t=>`<button type="button" class="rv-line" data-rv-select="${h(t.id)}" aria-controls="rv-inspector" aria-pressed="${selected.id===t.id}">
      <span>${reviewOrigins[t.origin]}</span><strong>${h(t.title)}</strong><span class="rv-tag rv-wait">待决定</span><span class="rv-link">决定去向 ${I('right',13)}</span>
    </button>`).join('')}
  </section>`;
  const outcome=t=>`<div class="rv-line" data-rv-task="${h(t.id)}"><span>${reviewOrigins[t.origin]}</span>
    ${ref(t.id,t.title,'rv-task')}${reviewDestination(t,r,true)}</div>`;
  const remainder=resolved.filter(t=>!missed.has(t.id));
  const missedLabel=r.last<s.today?'原计划未兑现':'原计划尚未完成';
  const history=!planned?'':!r.missed.length?'<div class="rv-finished" data-review-count="missed"><span>'+missedLabel+'</span><b>0 项</b></div>':
    `<details class="rv-fold" data-section="${key}-missed" data-rv-adaptive open>
      <summary data-review-count="missed"><span>${missedLabel}</span><b>${r.missed.length} 项</b>${I('right',14)}</summary>
      <div data-review-list="missed">${r.missed.map(id=>outcome(outcomes.get(id))).join('')}</div></details>`;
  const other=remainder.length?`<details class="rv-fold" data-section="${key}-resolved" data-rv-adaptive open>
    <summary>${I('right',14)}<strong>其他已处理事项</strong><span>${remainder.length} 项</span></summary>
    <div data-review-list="resolved">${remainder.map(outcome).join('')}</div></details>`:'';
  const groups=planned?[['done','原定并完成'],['added','追加后完成'],['spontaneous','计划外完成']]:[['actual','实际完成']];
  const done=`<details class="rv-fold rv-completed" data-section="${key}-completed" ${pending.length?'data-rv-adaptive':''} open>
    <summary>${I('right',14)}<strong>已完成任务</strong><span>${r.actual.length} 项</span></summary>
    ${groups.map(([kind,label])=>`<div class="rv-finish-row"><div class="rv-finished"${planned?' data-review-count="'+kind+'"':''}><span>${label}</span><b>${r[kind].length} 项</b></div>
      ${r[kind].length?`<div class="rv-links" data-review-list="${kind}">${r[kind].map(id=>ref(id,r.names[id],'chiplink')).join('')}</div>`:''}</div>`).join('')}
  </details>`;
  const projects=r.completedProjects.map(p=>row(s.map.get(p.id),h(p.evidence),pill('已验收','green'))).join('')+
    r.progress.map(p=>row(s.map.get(p.project),h(p.result)+(p.blocker?'<p class="rv-blocker">阻碍 · '+h(p.blocker)+'</p>':''))).join('');
  const notes=r.records.filter(x=>!x.trainingStatus).map(x=>row(x,labels[x.kind])).join('');
  const deliveries=`<section class="rv-delivery"><div class="rv-head"><h3>${month?'本月交付与进展':'项目结果与记录'}</h3>
    <span>验收项目 ${r.completedProjects.length} 个</span></div>
    ${projects||(!notes||month?'<p>本期没有已确认的项目进展。</p>':'')}${notes}</section>`;
  const decisions=`<div class="rv-grid">${queue}
    <aside class="rv-inspector" id="rv-inspector" tabindex="-1" aria-label="决定去向">${reviewInspector(s,r,selected)}</aside>
    <div class="rv-outcomes">${history}${other}${done}</div></div>`;
  return `<article class="rv-page review-data" data-review-unit="${unit}">
    ${top}<div class="numbers rv-counts">${totals.map(([k,n])=>`<div><span>${k}</span><b>${n}</b></div>`).join('')}</div>
    ${month?'':decisions}
    <div class="rv-evidence"><div>${deliveries}${month?done:''}</div>
      <div>${reviewActivities(r)}${reviewVersions(s,r)}</div></div>
  </article>`;
}
export function bindReview(app,desk){
  const root=desk.querySelector('.rv-page'),{s,v}=app;
  if(!root)return;
  const r=v.report,inspector=root.querySelector('.rv-inspector');
  const compact=()=>root.clientWidth<=680;
  if(compact())for(const section of root.querySelectorAll('[data-rv-adaptive]'))section.open=false;
  root.addEventListener('click',async event=>{
    const button=event.target.closest('button');
    if(!button||button.disabled)return;
    const {rvSelect,rvCarry,rvSkip,rvUndo,rvEffort}=button.dataset;
    if(rvSelect){
      const item=r.pending.find(t=>t.id===rvSelect);
      if(!item)return;
      v.reviewSelected=item.id;
      for(const row of root.querySelectorAll('[data-rv-select]'))row.setAttribute('aria-pressed',String(row===button));
      inspector.innerHTML=reviewInspector(s,r,item);
      if(compact()||event.detail===0)inspector.focus({preventScroll:true});
      inspector.querySelector('.rv-actions').scrollIntoView({block:'nearest'});
    }else if(rvEffort!=null){
      const section=root.querySelector('[data-rv-activities]');
      section.open=true;
      section.querySelector('summary').focus({preventScroll:true});
      section.scrollIntoView({block:'nearest'});
    }else if(rvCarry||rvSkip||rvUndo){
      if(root.hasAttribute('aria-busy'))return;
      root.setAttribute('aria-busy','true');
      try{
        await app.editor.action('carry',rvCarry||rvSkip||rvUndo,button);
        if(app.v!==v)return;
        const next=desk.querySelector('[data-rv-select][aria-pressed=true]')||desk.querySelector('.rv-inspector');
        next?.focus({preventScroll:true});
        next?.scrollIntoView({block:'nearest'});
      }catch(error){
        app.toast(error.message);
        if(error.code===409)await app.refresh().catch(e=>app.toast(e.message));
      }finally{root.removeAttribute('aria-busy')}
    }
  });
}
const goalCaptions={'goals':'总览','goals/targets':'目标','goals/plans':'规划'};
function backToGoals(v){
 if(!Object.hasOwn(goalCaptions,v.goalReturn))return '';
 return '<a href="#'+v.goalReturn+'">'+I('left',14)+'返回'+goalCaptions[v.goalReturn]+'</a>';
}
function projectDetail(s,model,blocks,v){
  const {project:item,info,graph,updates,source,unavailable,linked,goal,plan}=model;
  const {id,details:d}=item,{fact,changed,done,list,planned}=info;
  const stateLabel=h('更改状态 · 当前'+names[item.state]);
  const projectState=item.archived?status(item):`<button type="button" class="pd-state" data-do="state" data-id="${h(id)}"
    aria-haspopup="dialog" aria-label="${stateLabel}" title="${stateLabel}">${status(item)}</button>`;
  const date=day=>day.slice(0,4)===s.today.slice(0,4)?fmt(day):day.replaceAll('-','/');
  const dates=[item.start?'始于 '+date(item.start):'',item.due?'截止 '+date(item.due):''].filter(Boolean);
  const subtitle=`<div class="pd-meta">
    ${dates.map(label=>'<span>'+label+'</span>').join('')}
    ${statusMark(s,item,'due')}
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
  const running=s.busy?.target===id,occupied=s.busy&&!running;
  const focus=active(item)?`<div class="pd-focus">
    ${btn('timer',running?'结束专注 <span class="timer-time"></span>':'项目专注',running?'stop':'play','',id,
      'aria-describedby="pd-focus-note"'+(running?' aria-label="结束专注" aria-haspopup="dialog"':occupied?' disabled':''))}
    <span class="pd-focus-note" id="pd-focus-note">记录未归到具体任务的时间${occupied?'<span>另有活动正在计时，请先结束当前计时</span>':''}</span>
  </div>`:'';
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
    <div class="backline">${v.goalReturn?backToGoals(v)+' / ':''}<a href="#projects">${I('left',14)}项目列表</a>${goal?' / '+ref(goal.id,goal.title):''}${plan?' / '+ref(plan.id,plan.title):''}</div>
    <header class="page-head">
      <div class="pd-heading"><h1>${h(item.title)}</h1>${projectState}${d.phase?pill(d.phase):''}</div>
      ${controls}
      <div class="pd-overview">${subtitle}${metrics}${focus}</div>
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
  const blocks=recordPanels(s,i);
  const workout=trainingStatus(i,s.today,s.zone),plannedTraining=workout==='planned';
  const workbench=btn('open-library',k==='book'?'打开阅读':'打开笔记','peek','outline',id);
  const actions=i.archived||isTask?'':(
    p?btn('progress','更新进展','edit','primary',id)+btn('nextstep','指定下一步','arrow','outline',id):
    k==='feedback'?(i.state==='closed'?btn('decide','重开反馈','edit','primary',id):
      btn('follow','记跟进','plus','primary',id)+btn('decide',i.state==='verify'?'验证结果':'处理反馈','edit','outline',id)):
    workout?(plannedTraining?btn('complete-training',d.on>s.today?'提前完成':'确认完成','check','primary',id):'')+
      btn('edit',plannedTraining?'编辑训练计划':'编辑训练','edit',plannedTraining?'outline':'primary',id):
    k==='book'?workbench+btn('read','记录阅读','book','primary',id):
    k==='note'?workbench+(d.excerpt?btn('open-library','查看出处','book','text',id,'data-source="1"'):'')+
      btn('body','编辑正文','edit','primary',id):k==='life'?btn('body','编辑正文','edit','primary',id):'');
  const context=['project','book','task','note'].includes(k)||k==='life'&&profile.lifeRecord?'<div id="project-context"></div>':'';
  if(p)return projectDetail(s,p,{actions,context,...blocks},v);
  const section=({task:'tasks',goal:'goals/targets',plan:'goals/plans',feedback:'feedback'})[k]||'records';
  const library=v.fitReturn?`<a href="#fitness">${I('left',15)}返回健身</a>`:
    v.cardsReturn?`<a href="#records/cards">${I('left',15)}返回卡片工作区</a>`:
    `<a href="#${section}">${I('left',15)}${labels[k]}列表</a>`;
  const back=backToGoals(v);
  const childKind={goal:'plan',plan:'project'}[k];
  const kids=childKind?(s.children.get(id)||[]).filter(goalChild):[];
  const parent=i.parent?s.map.get(i.parent):null;
  const schedule=childKind?'':panel('日程',s.activeSlots.filter(x=>x.target===id).map(x=>`<div class="data-row row"><span class="grow">${fmt(x.day)} ${x.time} · ${x.minutes} 分钟</span>${iconBtn('slotedit','edit','调整时间',x.id)}</div>`).join('')||empty('未安排时段'),!isTask&&k!=='feedback'&&active(i)?btn('schedule','安排','plus','text',id):'');
  const links=v.reviewReturn?`<a href="#review">${I('left',15)}返回复盘</a> / ${library}`:
    childKind?back||library:(isTask&&back?back+' / ':'')+library;
  if(k==='feedback'){
    const visibility=d.private?pill('仅本人 · 不进入助手','gold'):pill('非私密');
    return `<article class="fb-detail">
      <div class="backline">${links}</div>
      ${header(h(i.title),status(i)+' '+visibility,actions+iconBtn('edit','edit','编辑属性',id,'outline'))}
      <div class="home-grid"><div class="stack">${blocks.info}${blocks.tasks}${blocks.activity}</div>
        <div class="stack">${blocks.operations}${blocks.materials}
        ${s.activeSlots.some(x=>x.target===id)?schedule:''}${panel('最近变化',blocks.recent)}</div>
      </div></article>`;
  }
  const subtitle=workout?
    pill(plannedTraining?'计划中':'已训练',plannedTraining?'gold':'green')+'　'+fmt(d.on)+' · '+
      (plannedTraining?'预计 ':'')+d.trainingMinutes+' 分钟'+(d.trainingPlan?'　原计划 '+fmt(d.trainingPlan.on)+' · '+d.trainingPlan.trainingMinutes+' 分钟':''):
    status(i)+'　'+(i.start?'开始 '+fmt(i.start)+'　':'')+(i.due?'期限 '+fmt(i.due)+' '+statusMark(s,i,'due')+'　':'')+
    (['note','life','book'].includes(k)?'':'优先级 '+priorities[i.priority]);
  return `<div class="backline${childKind?' gp-record-path':''}">${links}${parent?' / '+ref(parent.id,parent.title):''}</div>
    ${isTask?taskHeader(s,i,subtitle):header(h(i.title),subtitle,actions+(workout?'':iconBtn('edit','edit','编辑属性',id,'outline')))}
    ${context}
    <div class="home-grid"><div class="stack">
    ${isTask?taskResultSection(s,i):''}
    ${workout?(d.summary?panel('训练备注',mono(d.summary)):''):d.criterion||d.summary||d.from||d.source||d.category||d.author||d.decision||!isTask&&d.estimate?panel(k==='feedback'?'反馈内容':'说明',`${mono(d.criterion||d.summary||'')}${d.criterion&&d.summary?mono(d.summary):''}${d.private?pill('私密 · 不进入助手','gold'):''}${!isTask&&d.estimate?'<p>预定 '+d.estimate+({goal:' 项规划',plan:' 个项目',project:' 项任务'}[k]||'')+'</p>':''}<p class="muted">${[d.from,d.source,d.category,d.on&&k==='life'?fmt(d.on):'',d.author,fmt(d.received),d.checkOn?'复查 '+fmt(d.checkOn):'',d.decision?({accepted:'采纳',partial:'部分采纳',defer:'暂缓',declined:'不采纳'})[d.decision]:''].filter(Boolean).map(h).join(' · ')}</p>`):''}
    ${k==='book'?panel('阅读进度',bookCard(s,i)+(i.archived?'':`<div class="row wrap gap">
      ${btn('read','补录历史','','text small-btn',id,'data-backfill="1"')}
      ${btn('read','更正书签','','text small-btn',id,'data-correct="1"')}</div>`),i.archived?'':newBtn('note','写读书笔记',id,'text')):''}
    ${['note','life','book'].includes(k)?panel('Markdown 正文',`<div id="note-preview" class="prose">正在读取…</div>`,btn('body','编辑正文','edit','text',id)):''}
    ${childKind?panel('直属'+labels[childKind]+' <span class="number">'+kids.length+'</span>',kids.map(c=>row(c,h(c.details.criterion),status(c))).join('')||empty('尚无'+labels[childKind]),
      active(i)?(k==='plan'?btn('breakdown','分段规划','calendar','text',id):'')+newBtn(childKind,'新建'+labels[childKind],id,'text'):''):''}
    ${blocks.activity}
    </div><div class="stack">
    ${blocks.operations}${blocks.materials}${schedule}${panel('最近变化',blocks.recent)}
    </div></div>`
}
export function screen(s,v,project){
 if(v.name==='item')return detail(s,v,project);
 return ({home,tasks,projects,goals,records,feedback,calendar,review,
   fitness:fitnessPage,settings:settingsPage,assistant:home}[v.name]||home)(s,v)
}
