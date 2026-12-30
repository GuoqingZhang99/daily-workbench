import {art} from './desk-icons.js';
import {active,h,fmt,week,shift,option,names} from './ui.js';
import {manualOrder} from './desk-drag.js';
import {canArrange} from './task-state.js';
import {sortDeskTasks,deskSortControl} from './desk-sort.js';
import {sectionHandle} from './sv-layout.js';
import {strategyModel,quadrants,quadrantOf,dueColumn,stageOf,stages,estimate,validDay,availableIntervals,
  duration,short,minute,clock,diff,usable,overlay} from './sv-model.js';
export {bindStrategyViews} from './sv-actions.js';

const svg=(key,size=15)=>art(key,size);
const ell=text=>`<span class="sv-cut">${h(text)}</span>`;
const count=n=>`<small class="sv-count">${n}</small>`;
const pressed=on=>`aria-pressed="${!!on}"`;
const title=text=>text?` title="${h(text)}" aria-label="${h(text)}"`:'';
const control=(op,id,body,cls='',hint='',props='')=>`<button type="button" class="${cls}" data-sv="${op}" data-id="${h(id)}"${title(hint)} ${props}>${body}</button>`;
const action=(op,id,body,cls='',hint='',props='')=>`<button type="button" class="${cls}" data-do="${op}" data-id="${h(id)}"${title(hint)} ${props}>${body}</button>`;
const jump=(route,text,pic='chevron')=>`<a class="sv-link" href="#${h(route)}">${h(text)}${svg(pic,13)}</a>`;
const icon=(op,id,key,hint)=>action(op,id,svg(key),'sv-icon',hint);
const colors=(m,t)=>`style="--sv-tone:${m.color(t)}"`;
const boxes={'sv-projects':'projects','sv-agenda':'agenda','sv-inbox':'feedback','sv-books':'books','sv-notes':'notes','sv-upcoming':'upcoming','sv-inspector':'evidence','sv-goals':'goals'};
const section=(caption,n,tools,body,cls='')=>{
 const box=boxes[cls],list=['projects','feedback','books','notes'].includes(box)?` data-desk-list="${box}"`:'';
 return `<section class="sv-section ${cls}" data-box="${box}" aria-label="${h(caption)}"><header class="sv-header"><h2>${sectionHandle(box,caption)}</h2>${n!=null?count(n):''}<div class="sv-tools">${tools}</div></header><div${list}>${body}</div></section>`;
};
const empty=(text,extra='')=>`<div class="sv-empty">${h(text)}${extra}</div>`;
const marker=()=>'<i class="sv-dot"></i>';
const grab=(name,schedule=true)=>`<span data-drag-grip class="sv-row-grip" tabindex="0" role="img"
  aria-label="拖动${h(name)}，Alt 加上下键移动${schedule?'，Alt 加回车排期':''}" title="拖动排序，Alt + ↑ ↓ 移动。${schedule?'Alt + Enter 排期。':''}"
  aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown${schedule?' Alt+Enter':''}"></span>`;
const slotGrip='<i class="sv-row-grip" data-drag-grip aria-hidden="true" title="拖动调整时段，Alt + Enter 编辑"></i>';
const stageSymbols={open:'circle',doing:'play',question:'feedback',waiting:'clock',backlog:'bookmarked',done:'check',cancelled:'stop'};
const dueLabel=t=>t.due?'截止 '+fmt(t.due):'未设置截止日';
function meter(done,total){
 const percentage=total?done*100/total:0;
 return `<span class="sv-meter" role="img" aria-label="已完成 ${done} / ${total}" style="--sv-pct:${percentage}%;--sv-segment:${total>1&&total<16?100/total:100}%"><i></i></span>`;
}
function heading(m){
 const {day,s,config:f}=m,now=day===s.today;
 const selected=!!(f.project||f.mark||f.duration||f.hierarchy);
 const dateButton=(amount,label)=>control('date',shift(day,amount),svg('chevron'),'sv-icon'+(amount<0?' sv-prev':''),label,validDay(shift(day,amount))?'':'disabled');
 return `<header class="sv-head"><h1>${now?'今天':fmt(day)}</h1><span>${now?fmt(day)+'，':''}星期${week(day).at(-1)}</span>
   ${dateButton(-1,'前一天')}${dateButton(1,'后一天')}${now?'':control('date',s.today,'回今天','sv-link')}
   <div class="sv-tools">${control('filter','',svg(m.timeline?'toggle':'settings'),'sv-box'+(selected?' sv-active':''),'筛选与显示')}
    ${action('appearance','',svg('theme'),'sv-box sv-theme','外观')}
    ${action('create','task',svg('plus')+'<span>添加任务</span>','sv-main-button','添加任务',m.selected?`data-parent="${h(m.selected.id)}"`:'')}
   </div></header>`;
}
function weekStrip(m){
 const max=Math.max(1,...m.days.map(day=>day.minutes||day.count));
 return `<div class="sv-days" role="group" aria-label="选择日期">${m.days.map(({date,label,count:n,minutes})=>
   control('date',date,`<span>${label}</span><b>${Number(date.slice(-2))}</b>${m.timeline?`<small>${n||''}</small>`:`<i style="width:${n?Math.max(4,36*(minutes||n)/max):0}px"></i>`}`,
    'sv-day',`${date} ${label}，${n} 项任务${minutes?'，已估时 '+duration(minutes):''}`,
    `data-sv-day ${pressed(date===m.day)} ${date===m.s.today?'aria-current="date"':''} ${validDay(date)?'':'disabled'}`)).join('')}</div>`;
}
function gantt(m){
 const {config:f,projects,days}=m;
 const height=f.expanded?26:5,total=height*projects.length+6;
 const x=n=>Number((n*100/7).toFixed(4))+'%';
 const grid=days.slice(1).map((_,i)=>`<line x1="${x(i+1)}" x2="${x(i+1)}" y1="0" y2="${total}" stroke="#e5e9f2"/>`).join('');
 const lanes=projects.map((p,i)=>{
  const y=height*i+(f.expanded?23:5),color=m.color(p),deadline=p.due?diff(p.due,m.first):null;
  const scope=m.focused&&!m.inScope(p)?'sv-dim':'',entries=m.index.get(p.id),due=m.deadlines.get(p.id)||[];
  const start=p.start?diff(p.start,m.first):null;
  const range=start!==null&&deadline!==null&&start<7&&deadline>=0&&start<=deadline?
    `<line x1="${x(Math.max(start,0))}" x2="${x(Math.min(7,deadline+.9))}" y1="${y}" y2="${y}" stroke="${color}" opacity=".26"/>`:'';
  const bars=days.map(({date},j)=>{
    const n=entries?.get(date);
    const part=(w,opacity)=>`<rect x="${x(j+.06)}" y="${y-1.55}" width="${x(w*.78)}" height="3.1" rx="1.5" fill="${color}" opacity="${opacity}"/>`;
    return (n?part(1,.36)+(n.done?part(n.done/n.total,1):''):'')+(due.includes(date)?
      `<circle cx="${x(j+.91)}" cy="${y}" r="2.2" fill="${date<m.s.today?'#bc4c35':color}"/>`:'');
  }).join('');
  const diamond=deadline!==null&&deadline>=0&&deadline<7?`<svg x="${x(deadline+.89)}" y="${y}" overflow="visible"><path d="M0 -4.4 4.4 0 0 4.4 -4.4 0Z" fill="${color}" stroke="white"/></svg>`:'';
  const info=m.stats.get(p.id);
  const text=`${p.title}　完成 ${info.done}/${info.total}　${dueLabel(p)}${info.next||info.nextText?'　下一步 '+(info.next?.title||info.nextText):''}`;
  return {lines:`<g class="${scope}" data-sv-project="${h(p.id)}">${range}${bars}${diamond}</g>`,
    button:control('scope',p.id,f.expanded?ell(p.title):'','sv-lane '+scope,text,
      `data-sv-lane data-sv-project="${h(p.id)}" ${pressed(m.selected===p)} style="--sv-tone:${color};top:${i*height+(f.expanded?1:2.5)}px;height:${height}px" tabindex="${f.expanded?0:-1}"`)};
 });
 const chart=!f.hideChart&&projects.length>0;
 return `<section class="sv-strip" aria-label="本周任务与项目"><div class="sv-chart-wrap">
   <i class="sv-selected-column" style="left:${x(diff(m.day,m.first))}"></i>${weekStrip(m)}
   ${chart?`<div class="sv-chart ${f.expanded?'sv-expanded':''}" style="height:${total}px">
     <svg width="100%" height="${total}" aria-hidden="true">${grid}${lanes.map(l=>l.lines).join('')}</svg>${lanes.map(l=>l.button).join('')}</div>`:''}
  </div><div class="sv-chart-key"><span data-sv-hover hidden class="sv-cut"></span><span data-sv-caption class="sv-cut">
   ${m.focused?`聚焦　${h(m.focused.title)}`:chart?'<i></i>已完成　<i></i>待完成　<i></i>任务期限　<i></i>项目期限':'本周日程'}
   </span>
   ${m.selected?icon('peek',m.selected.id,'peek','查看项目详情'):''}
   ${m.focused?control('clear','','取消聚焦','sv-link'):''}
   ${chart?control('expand','',(f.expanded?'收起':'展开')+svg(f.expanded?'up':'down',13),'sv-link','切换项目甘特图',`aria-expanded="${!!f.expanded}"`):''}
  </div></section>`;
}
function check(t){
 const closed=t.state==='done';
 return control('toggle',t.id,`<i>${closed?svg('check',11):''}</i>`,'sv-check', (closed?'重新打开 ':'完成 ')+t.title,`role="checkbox" aria-checked="${closed}"`);
}
const rest=n=>n>0?`<p class="sv-rest">还有 ${n} 条</p>`:'';
function taskRow(m,t,mode='list',date=''){
 const q=quadrantOf(t),p=m.owner(t),stage=stageOf(t),activeTask=active(t),slot=m.scheduled.get(t.id)?.[0];
 const col=dueColumn(t,m.s.today),due=t.due&&activeTask&&t.due<=m.s.today;
 const durationLabel=estimate(t)?estimate(t)+'分':'未估';
 const when=slot?slot.time:durationLabel;
 const timer=m.s.busy?.target===t.id;
 const other=m.s.busy&&!timer;
 const from=date||m.day;
 const hint=[t.title,p?.title||'独立任务',stages[stage],dueLabel(t),durationLabel,quadrants[q]].join('，');
 const owner=p?control('scope',p.id,marker()+ell(p.title.split(' · ')[0]),'sv-owner','聚焦 '+p.title):'<span class="sv-owner">独立</span>';
 const marks=(q<2?svg('flag',12):'')+(q%2===0?svg('bolt',12):'');
 const titleButton=action('taskdialog',t.id,ell(t.title)+(mode==='matrix'?'':marks),'sv-task-title',hint);
 const lead=mode==='lead',compact=mode==='matrix',cols=m.timeline&&!lead&&!compact;
 const rank=stages[stage]||'';
 const stageButton=action('stage-picker',t.id,`<i aria-hidden="true">${svg(stageSymbols[stage]||'circle',13)}</i><span>${h(rank)}</span>`,'sv-stage','任务状态 · '+rank+' · '+t.title,'aria-haspopup="menu"');
 const timerButton=activeTask?action('timer',t.id,svg(timer?'stop':'play',14),'sv-icon sv-run'+(timer?' sv-timing':''),
   (other?'请先结束其他专注，再开始专注 ':timer?'结束专注 ':'开始专注 ')+t.title,other?'disabled':''):'';
 return `<div class="sv-task sv-${mode} ${cols?'sv-cols ':''}${t.state==='done'?'sv-done':''}" data-sv-task="${h(t.id)}" data-from="${h(from)}"
   data-desk-row="${h(t.id)}" ${activeTask?`data-desk-task="${h(t.id)}"`:''}
   data-owner="${h(p?.id)}" data-stage="${h(stage)}" data-quadrant="${q}" data-deadline="${col}"
   draggable="${activeTask}" ${compact&&activeTask?'title="拖到象限或按 Alt + Shift + 方向键调整标记。Shift + 左右键移动日计划，Alt + Enter 安排时段。"':''} style="--sv-tone:${m.color(t)};--sv-position:${100*(col+.5)/6}%">
   ${grab(t.title,activeTask)}${check(t)}
   ${lead?`<div class="sv-lead-copy">${titleButton}<div>${owner}${stageButton}<small>${svg('clock',12)} ${slot?slot.time+' 至 '+clock(minute(slot.time)+slot.minutes):durationLabel}</small>
     ${due?`<small class="${t.due===m.s.today?'sv-soon':'sv-red'}" title="截止 ${short(t.due)}">${t.due===m.s.today?'今天到期':'已逾期'}</small>`:''}</div></div>`:
     cols?`${titleButton}<span class="sv-stage-col">${stageButton}</span><div class="sv-meta">${owner}${marks&&`<span class="sv-marks" aria-hidden="true">${marks}</span>`}
      ${due?`<small class="sv-due ${t.due===m.s.today?'sv-soon':'sv-red'}" title="截止 ${short(t.due)}">${t.due===m.s.today?'今天到期':'已逾期'}</small>`:''}</div><small class="sv-time${date?' sv-date':''}" title="${h(dueLabel(t))}">${date?short(date):when}</small>`:
     `${titleButton}${!compact&&(due||!m.timeline&&t.due)?`<small class="${due?(t.due===m.s.today?'sv-soon ':'sv-red '):''}sv-due" title="截止 ${short(t.due)}">${t.due===m.s.today?'今天到期':short(t.due)+' 到期'}</small>`:''}
     ${owner}${stageButton}
     <small class="sv-time" title="${h(dueLabel(t))}">${compact?durationLabel:when}</small>`}
   <span class="sv-row-tools">
    ${timerButton}
    ${control('menu',t.id,svg('more',15),'sv-icon','任务操作 '+t.title,'aria-haspopup="menu"')}</span>
  </div>`;
}
function matrix(m){
 const rows=m.matrixRows;
 const heading=['重要 · 紧急','重要 · 不急','次要 · 紧急','次要 · 不急'];
 return `<div class="sv-matrix">${quadrants.map((name,i)=>{
  const pocket=rows.filter(t=>quadrantOf(t)===i).sort((a,b)=>Number(!active(a))-Number(!active(b))||(a.due||'z').localeCompare(b.due||'z')||b.priority-a.priority);
  const group=sortDeskTasks(m.s,m.v,manualOrder(m.s,'tasks',pocket,m.v));
  const live=group.filter(active),minutes=live.reduce((sum,t)=>sum+estimate(t),0);
  const axis=i<2?`<div class="sv-axis" title="彩点标记截止日期，未设日期的任务不显示彩点">${['逾期','今天','明天','后天','3天','更晚'].map(t=>`<span>${t}</span>`).join('')}</div>`:'';
  return `<div class="sv-quadrant" data-sv-dropquad="${i}" role="group" aria-label="${name}">
    ${axis}<div class="sv-quadrant-head"><h3>${heading[i]}</h3>
    <small class="sv-cut">${live.length?live.length+' 项'+(minutes?' '+duration(minutes):''):group.length?group.length+' 已完成':''}</small>
    ${control('quick',i,svg('plus',13),'sv-icon','添加到'+name)}</div>
    <div data-desk-list="tasks">${group.map(t=>taskRow(m,t,'matrix')).join('')||empty('暂无任务')}</div></div>`;
 }).join('')}</div>`;
}
function taskList(m){
 const ordered=items=>sortDeskTasks(m.s,m.v,items);
 if(!m.timeline&&m.config.mode==='matrix')return matrix(m);
 if(!m.matrixRows.length)return empty('当前范围暂无任务',action('plan',m.day,'调整计划','sv-link'));
 if(!m.timeline)return `<div data-desk-list="tasks">${ordered(manualOrder(m.s,'tasks',m.matrixRows,m.v)).map(t=>taskRow(m,t)).join('')}</div>`;
 const list=m.rows;
 if(m.currentGroup!=='pending')return `<div data-desk-list="tasks">${ordered(list).map(t=>taskRow(m,t,'list',m.currentGroup==='late'?t.due:'')).join('')}</div>`;
 const today=new Set(m.work.open.map(t=>t.id));
 const top=list.filter(t=>t.state==='doing'&&today.has(t.id));
 const timed=manualOrder(m.s,'tasks',list.filter(t=>t.state!=='doing'&&m.scheduled.has(t.id))
   .sort((a,b)=>m.scheduled.get(a.id)[0].time.localeCompare(m.scheduled.get(b.id)[0].time)),m.v);
 const open=list.filter(t=>t.state!=='doing'&&today.has(t.id)&&!m.scheduled.has(t.id));
 const later=list.filter(t=>!today.has(t.id));
 const group=(title,items,showDate=false)=>{
   const minutes=items.reduce((n,t)=>n+estimate(t),0);
   return items.length?`<div class="sv-group">${title}<i></i>${minutes?duration(minutes):items.length+' 项'}</div>
     <div data-desk-list="tasks">${ordered(items).map(t=>taskRow(m,t,'list',showDate?m.dateOf(t):'')).join('')}</div>`:'';
 };
 return (top.length?`<div data-desk-list="tasks">${ordered(top).map(t=>taskRow(m,t,'lead')).join('')}</div>`:'')+group('已排时段',timed)+group('随时可做',open)+group('其他日期与待排',later,true);
}
function quick(m){
 const f=m.config,pid=f.quickParent??m.selected?.id??'';
 return `<form class="sv-quick" data-sv-quick>${svg('plus',15)}
  <input name="title" autocomplete="off" maxlength="240" required aria-label="快速添加任务" placeholder="添加任务" value="${h(f.draft)}">
  ${m.timeline?'':`<select name="quadrant" aria-label="任务象限">${quadrants.map((t,i)=>option(String(i),t,String(f.quickQuadrant??0))).join('')}</select>`}
  <select name="parent" aria-label="所属项目">${option('','独立',pid)}${m.projects.map(p=>option(p.id,p.title,pid)).join('')}</select>
  ${m.timeline?`<select name="day" aria-label="计划日期">${[0,1,2].map(n=>shift(m.day,n)).filter(validDay).map(day=>option(day,day===m.s.today?'今天':short(day),f.quickDay||m.day)).join('')}</select>`:''}
  <button type="submit" title="保存任务" aria-label="保存任务">${svg('arrow',15)}</button></form>`;
}
function tasks(m){
 const {config:f,groups,day}=m;
 const buttons=[['pending','待办'],['done','已完成'],['late','逾期']].map(([key,label])=>
  control('tab',key,label+count(groups[key].length),'sv-tab','',pressed(key===m.currentGroup))).join('');
 const modes=m.timeline?'':`<div class="sv-switch">${control('mode','matrix',svg('grid',15),'','四象限',pressed(f.mode==='matrix'))}${control('mode','list',svg('list',15),'','清单',pressed(f.mode==='list'))}</div>`;
 const tags=[!m.timeline&&m.focused?.title,f.duration==='short'?'30 分钟以内':f.duration?'超过 30 分钟':'',({important:'重要',urgent:'紧急',both:'重要且紧急'})[f.mark]].filter(Boolean);
 return `<section class="sv-section sv-tasks" data-box="tasks" aria-label="任务">
  <div class="sv-tabs">${f.zen?'':sectionHandle('tasks')}${buttons}<div class="sv-tools">${deskSortControl(m.s,m.v)}${modes}${control('focus','',svg('expand',13)+(f.zen?'总览':'专注视图'),'sv-link',f.zen?'退出专注视图':'专注视图',pressed(f.zen))}</div></div>
  ${tags.length?`<div class="sv-filtered">${ell(tags.join(' · '))}${control('clear','','清除筛选','sv-link')}</div>`:''}
  ${taskList(m)}${quick(m)}
  <div class="sv-summary">${svg('today',14)}日计划 ${m.done}/${m.chosen.length} ${meter(m.done,m.chosen.length)}
   ${m.v.daily?.minutes?`<small>投入 ${duration(m.v.daily.minutes)}</small>`:''}${action('plan',day,'调整计划','sv-link')}</div>
 </section>`;
}
function evidence(m,p){
 const info=m.stats.get(p.id),fact=info.fact;
 return `<div class="sv-evidence" data-sv-evidence="${h(p.id)}" ${colors(m,p)}>
   <p>${h(fact?.result||'尚未确认进展')}</p>
   ${fact?`<div><b>依据</b><span>${h(fact.evidence)}</span></div>
     <div><b>来源</b>${info.source?action('peek',info.source.id,ell(info.source.title),'sv-link',info.source.title):'<small>手动记录</small>'}
     <small>${short(fact.effective)}${info.changed?' · 来源已更新':''}</small></div>`:''}
   <div><b>下一步</b>${info.next?check(info.next)+action('taskdialog',info.next.id,ell(info.next.title),'sv-task-title',info.next.title):
    action('nextstep',p.id,ell(info.nextText||'指定下一项'),'sv-link')}</div>
   <div><b>截止</b><span>${p.due?fmt(p.due):'未设置'}</span> <small>完成 ${info.done}/${info.total}</small></div>
   <div class="sv-evidence-tools">${action('progress',p.id,'记录进展')+action('nextstep',p.id,'下一步')}
    ${action('create','task',svg('plus',13)+'任务','','添加项目任务',`data-parent="${h(p.id)}"`)}
    ${jump('item/'+p.id,'详情')}</div></div>`;
}
function projects(m){
 const {config:f,timeline}=m;
 const filter=timeline?control('sort','',f.sort==='due'?'按期限':'按规划','sv-link','切换项目排列'):
  `<div class="sv-switch">${[['all','全部'],['running','进行中'],['pending','待推进']].map(([key,name])=>control('projectFilter',key,name,'','',pressed(key===f.projectFilter))).join('')}</div>`;
 const rows=m.filtered.map(p=>{
  const info=m.stats.get(p.id),next=info.next?.title||info.nextText||'指定下一项';
  const on=timeline?m.selected===p:f.evidence===p.id;
  const label=timeline?'下一步 '+next:info.fact?.result||'尚未确认进展';
  const body=`${timeline?`<i class="sv-project-icon">${svg('folder',13)}</i>`:marker()}<strong class="sv-cut">${h(p.title)}</strong>
     <small class="sv-cut">${h(label)}</small><small class="sv-cut sv-long">${h(timeline?info.fact?.result||'尚未确认进展':'下一步 '+next)}</small>
     ${meter(info.done,info.total)}<small class="sv-fraction">${info.done}/${info.total}</small>
     ${timeline?`<small class="sv-project-deadline ${p.due&&diff(p.due,m.s.today)<=5?'sv-red':''}">${short(p.due)}</small>`:''}`;
  return `<div class="sv-project" data-sv-project="${h(p.id)}" data-desk-row="${h(p.id)}" ${colors(m,p)}>
   ${grab(p.title)}
   ${control(timeline?'scope':'select',p.id,body,'sv-project-line',p.title+'，'+label+'，完成 '+info.done+'/'+info.total,
      `aria-expanded="${on}"`)}
    ${on?`<div class="sv-inline">${evidence(m,p)}</div>`:''}</div>`;
 }).join('');
 return section('项目进度',m.filtered.length,filter+jump('projects','全部项目'),rows||empty('暂无进行中的项目',action('create','project','新建项目','sv-link')),'sv-projects');
}
function agenda(m){
 const {s,day,slots,usage}=m;
 const gapRows=new Map(availableIntervals(slots).map(g=>[g.before,g]));
 const list=slots.filter(row=>!m.config.hideCompletedSlots||row.google||s.map.get(row.target)?.state!=='done');
 const events=list.map(row=>{
   const t=s.map.get(row.target),google=row.google,p=google?null:m.owner(t),gap=gapRows.get(row.id);
   const free=!m.timeline&&gap?control('gap',gap.start,svg('plus',12)+'空档 '+duration(gap.length),'sv-gap','',`data-value="${gap.length}" data-desk-time="${clock(gap.start)}"`):'';
   const name=google?row.title:t.title,when=row.allDay?'全天':row.time;
   const current=!google&&s.busy?.target===t.id;
   const extra=google?'Google 只读':current?'专注中':duration(row.minutes);
   const inner=`${!google&&canArrange(t)?slotGrip:''}<time>${h(when)}</time><span>${google?svg('lock',12):''}${ell(name)}<small>${extra}</small></span>`;
   const classes='sv-event'+(google?' sv-google':t.state==='done'?' sv-past':current?' sv-current':'')+(!google&&!m.inScope(t)?' sv-dim':'');
   const attrs=`data-sv-project="${h(p?.id)}" ${google?`data-desk-locked="${h(row.time)}"`:`data-desk-slot="${h(row.id)}"`} style="--sv-tone:${google?'#4878ba':m.color(t)}"`;
   const hint=`${name}　${row.time} 至 ${clock(minute(row.time)+row.minutes)}${google?'　Google 日历只读，'+(row.busy?'忙碌':'空闲'):''}`;
   return free+(google?`<div class="${classes}" role="note" ${attrs} ${title(hint)}>${inner}</div>`:action('slotedit',row.id,inner,classes,hint,attrs));
 }).join('');
 const timer=s.map.get(s.busy?.target);
 const focus=usable(timer)&&day===s.today?`<div class="sv-timer">${icon('timer',timer.id,'stop','结束专注')}
  ${action(timer.kind==='task'?'taskdialog':'peek',timer.id,ell(timer.title),'sv-task-title')}<b class="timer-time"></b></div>`:'';
 const google=overlay(s,m.v);
 const tools=(!s.demo&&m.v.google&&m.v.google.mode!=='hidden'?icon('g-refresh','','repeat','刷新 Google 日历'):'')+
  icon('schedule','','plus','安排时段')+`<a class="sv-icon" href="#calendar/planner" title="打开日历排期" aria-label="打开日历排期">${svg('calendar')}</a>`;
 const note=!s.demo&&m.v.google?.mode==='failed'?'Google 读取失败，仅显示本地日程':google?'Google 日历已连接，外部时段只读':'';
 return section('日程',list.length,tools,focus+`<div class="sv-events" data-desk-agenda="${day}">${events||empty('当天暂无可见时段')}</div>
  <div class="sv-totals">${svg('timer',14)}已排 ${duration(usage.busy)} ${usage.overlap?`<span class="sv-red">重叠 ${duration(usage.overlap)}</span>`:''}</div>
  ${note?`<small class="sv-note">${note}</small>`:''}`,'sv-agenda');
}
function resources(m){
 const feedback=m.feedback.slice(0,8).map(t=>{
  const from=t.details.from||'未填来源';
  return `<div class="sv-feedback" data-desk-row="${h(t.id)}" ${colors(m,t)}>
    ${grab(t.title)}
    <i>${h([...from][0])}</i>${action('peek',t.id,ell(t.title)+`<small class="sv-cut">${h(from)} · ${h(names[t.state])} ${short(t.details.checkOn||t.details.received)}</small>`,'sv-feedback-title',t.title)}
    ${icon('decide',t.id,'checklist','处理反馈 '+t.title)}</div>`;
 }).join('');
 const books=m.books.slice(0,4).map(t=>`<div class="sv-book" data-desk-row="${h(t.id)}" ${colors(m,t)}>
   ${grab(t.title)}
   ${icon('peek',t.id,'book','预览 '+t.title)}${action('peek',t.id,ell(t.title),'sv-task-title',t.title)}
   <small>${h(t.details.position||0)} / ${h(t.details.pages||'未定')}</small>${icon('read',t.id,'plus','记录阅读 '+t.title)}</div>`).join('');
 return section('未结反馈',m.feedback.length,jump('feedback','收件箱'),feedback+rest(m.feedback.length-8)||empty('暂无未结反馈'),'sv-inbox')+
  section('继续阅读',m.books.length,jump('records','书架'),books||empty('暂无在读书籍'),'sv-books');
}
function orderedUpcoming(m){
 // A saved task order may span several days. Keep it within each date and
 // give the drag handler a separate list per date, including on reload.
 const byDay=new Map();
 for(const {t,date} of m.upcoming){
   if(!byDay.has(date))byDay.set(date,[]);
   byDay.get(date).push(t);
 }
 let remaining=12,html=m.upcoming.length?'<div class="sv-next-head" aria-hidden="true"><span>任务</span><span>状态</span><span>项目</span><span>日期</span></div>':'';
 for(const date of [...byDay.keys()].sort()){
   const tasks=sortDeskTasks(m.s,m.v,byDay.get(date)).slice(0,remaining);
   html+=`<div data-desk-list="tasks" data-sv-upcoming="${date}">${tasks.map(t=>taskRow(m,t,'future',date)).join('')}</div>`;
   remaining-=tasks.length;
   if(!remaining)break;
 }
 return html+rest(m.upcoming.length-12);
}
function supplemental(m){
 const p=m.filtered.find(p=>p.id===m.config.evidence)||m.filtered[0];
 const focus=!m.timeline&&p?section('进度依据',null,icon('peek',p.id,'peek','查看项目详情'),`<h3 class="sv-cut">${h(p.title)}</h3>${evidence(m,p)}`,'sv-inspector'):'';
 const upcoming=m.timeline?section('接下来七天',m.upcoming.length,jump('tasks','全部任务'),orderedUpcoming(m)||empty('未来七天暂无安排'),'sv-upcoming'):'';
 const notes=section('最近记录',m.notes.length,jump('records/cards','全部笔记'),m.notes.slice(0,8).map(t=>
  `<div class="sv-record" data-desk-row="${h(t.id)}" ${colors(m,t)}>${grab(t.title)}
   ${action('peek',t.id,marker()+ell(t.title)+`<small>${short(t.details.on)}</small>`,'sv-record-line',t.title)}</div>`).join('')||empty('暂无记录'),'sv-notes');
 const hierarchy=m.s.byKind.goal.filter(p=>usable(p)&&active(p)).map(g=>{
  const plans=m.s.byKind.plan.filter(l=>l.parent===g.id&&usable(l)&&active(l));
  return control('hierarchy',g.id,svg('goal',15)+ell(g.title),'sv-goal',g.title,pressed(m.focused===g))+
   plans.map(l=>control('hierarchy',l.id,ell(l.title)+count(m.projects.filter(p=>p.parent===l.id).length),'sv-plan',l.title,pressed(m.focused===l))).join('');
 }).join('');
 return focus+upcoming+notes+section('目标与规划',null,jump('goals','全部'),hierarchy||empty('尚无目标与规划'),'sv-goals');
}
export function strategyViews(s,v){
 const m=strategyModel(s,v);
 return `<div class="strategy-views" data-sv-view="${m.timeline?'timeline':'matrix'}" data-sv-density="${h(m.config.density||'normal')}">
  ${heading(m)}${m.timeline?gantt(m):weekStrip(m)}
  <div class="sv-layout ${m.config.zen?'sv-zen':''}">
    <div class="sv-primary">${tasks(m)}${projects(m)}</div>
    <div class="sv-secondary">${agenda(m)}${resources(m)}</div>
    <div class="sv-extra">${supplemental(m)}</div>
  </div>
  <div popover="auto" role="menu" aria-label="任务操作" data-sv-menu></div>
 </div>`;
}
