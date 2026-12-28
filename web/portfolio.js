import {stageOf} from './task-state.js';
import {I,h,btn,iconBtn,labels,kinds,names,priorities,active,shift,monday,fmt,week,stamp,pill,ref,empty,meter,ratio,titleOf,membership,projectInfo,option,mono} from './ui.js';
import {pref,writePref} from './workspace.js';
import {field,select,area} from './editors.js';

const priority=(a,b)=>b.priority-a.priority;
const due=(a,b)=>(a.due||'z').localeCompare(b.due||'z');
const ordered=(a,b)=>Number(active(b))-Number(active(a))||priority(a,b)||due(a,b);
const sorts={default:ordered,date:(a,b)=>due(a,b)||priority(a,b),priority,added:(a,b)=>b.created.localeCompare(a.created),edited:(a,b)=>b.updated.localeCompare(a.updated)};
const orderChoices=[['default','按行动顺序'],['date','按截止日期'],['priority','按优先级'],['added','最近创建'],['edited','最近修改']];
const dateChoices=[['all','所有日期'],['today','选入当日'],['week','本周计划'],['due','今日到期'],['late','已逾期'],['noslot','本周无时段']];
const getViews=s=>{
 const all=pref(s,'tasks',[]);
 return Array.isArray(all)?all.filter(t=>t&&typeof t.name==='string'&&['list','board','table'].includes(t.tab)):[]
};
export function filteredTasks(s,v){
 const days=new Set(s.commitments.filter(c=>c.unit==='day'&&c.first===v.date&&c.active).map(c=>c.target));
 const first=monday(v.date),end=shift(first,7);
 const weeks=new Set(s.commitments.filter(c=>c.unit==='week'&&c.first===first&&c.active).map(c=>c.target));
 const booked=new Set(s.activeSlots.filter(c=>c.day>=first&&c.day<end).map(c=>c.target));
 const match=({today:t=>days.has(t.id),week:t=>weeks.has(t.id),due:t=>t.due===s.today,late:t=>active(t)&&t.due&&t.due<s.today,noslot:t=>active(t)&&!booked.has(t.id)})[v.window]||(()=>true);
 const needle=(v.query||'').toLowerCase().trim();
 return s.byKind.task.filter(t=>(!v.project||v.project===t.parent||v.project==='none'&&!t.parent)&&
  (!v.filter||v.filter==='all'||(v.filter==='openOnly'?active(t):v.filter===stageOf(t)))&&match(t)&&
  (!needle||[t.title,t.details.summary,t.details.owner,t.details.quadrant].some(x=>String(x||'').toLowerCase().includes(needle))))
 .sort(Object.hasOwn(sorts,v.sort)?sorts[v.sort]:ordered);
}
export function taskTools(s,v,total){
 const views=getViews(s);
 return `<div class="task-tools row wrap">
   <form id="query-tasks" role="search"><input name="query" type="search" maxlength="150" placeholder="查找标题、备注、负责人" value="${h(v.query||'')}" aria-label="搜索任务"><button class="icon" aria-label="开始搜索">${I('search',16)}</button></form>
   <select id="task-date-filter" aria-label="日期范围">${dateChoices.map(([k,t])=>option(k,t,v.window)).join('')}</select>
   <select id="task-sort" aria-label="任务排序">${orderChoices.map(([k,t])=>option(k,t,v.sort)).join('')}</select>
   <div class="grow"></div>${btn('bulk','批量安排','list','outline small-btn')+btn('saveview','保存视图','saved','outline small-btn')}
  </div>
  <div class="saved-views row wrap">${btn('clearview','全部任务','','small-btn '+(v.view?'':'tinted'))}
  ${views.map((a,n)=>`<div class="saved-pair ${v.view===a.name?'tinted':''}">${btn('restoreview',h(a.name),'','small-btn',n)}${iconBtn('forgetview','close','移除视图 '+a.name,n)}</div>`).join('')}
  <span class="small muted">共 ${total} 项</span>${v.query?btn('clearquery','<span>'+h(v.query)+'</span>','close','tag','','aria-label="清除搜索：'+h(v.query)+'" title="'+h(v.query)+'"'):''}</div>`
}
export function listLimit(v,n){
 const max=v.limit||150;
 return n>max?`<div class="load-next">${btn('loadmore','已显示 '+max+' 项，继续加载','down','outline')}</div>`:''
}

// Keep the live input (and its IME session, selection and undo history) in
// place. Project order and commands are delegated above this results region.
export function bindProjectSearch(app,desk,screen){
 const input=desk.querySelector('#project-query'),results=desk.querySelector('.project-results');
 if(!input||!results)return;
 const count=desk.querySelector('.project-count');
 function search(){
   if(input.value===(app.v.projectQuery||''))return;
   app.v.projectQuery=input.value;
   const page=document.createElement('template');
   page.innerHTML=screen(app.s,app.v);
   count.textContent=page.content.querySelector('.project-count').textContent;
   results.replaceChildren(...page.content.querySelector('.project-results').childNodes);
 }
 input.oninput=e=>{if(!e.isComposing)search()};
 input.oncompositionend=search;
 results.addEventListener('click',e=>{
   if(!e.target.closest('[data-clear-project-query]'))return;
   input.value='';search();input.focus({preventScroll:true});
 });
}

// A project can need two independent actions. Use the same reasons to filter
// and to render every view, including the date range view.
export function projectSummary(s,p,colorSlot,execution){
 const info=projectInfo(s,p),reasons=[];
 const finished=execution?.total>0&&execution.done===execution.total;
 const recent=execution?.latest;
 const automatic=recent?execution.summary:'';
 const eventLabel=recent?.kind==='cancelled'?'已取消':recent?.kind==='reopened'?'已重开':'已完成';
 const activityLabel=recent?eventLabel+' · '+recent.item.title:'';
 if(active(p)){
   if(!info.fact&&!automatic)reasons.push(['未确认进展',btn('progress','补进展','','text',p.id)]);
   if(info.changed)reasons.push(['依据已变化',`<a class="btn text" href="#item/${p.id}">复查依据</a>`]);
   if(execution?.pending.length){
     reasons.push([execution.pending.length+' 项待补成果',`<a class="btn text" href="#item/${p.id}">查看任务</a>`]);
   }else if(finished){
     reasons.push([h(execution.status),`<a class="btn text" href="#item/${p.id}">查看进展</a>`]);
   }else if(!info.next)reasons.push(['<span class="sd-next">待指定下一步</span>',btn('nextstep','指定下一步','','text',p.id)]);
 }
 const follow=reasons.length?`<div class="sd-follow"><b>待跟进</b>${reasons.map(([why,action])=>`<span>${why}${action}</span>`).join('')}</div>`:'';
 const day=d=>`<time datetime="${d}">${d.slice(5).replace('-','/')}</time>`;
 const range=p.start&&p.due?day(p.start)+' 至 '+day(p.due):p.start?day(p.start)+' 开始':p.due?day(p.due)+' 到期':'起止未定';
 const deadline=active(p)&&p.due&&p.due<=shift(s.today,3)?
   p.due<s.today?'已逾期':p.due===s.today?'今天':'临近':'';
 const warning=deadline?`<span class="sd-due ${deadline==='已逾期'?'sd-late':''}" title="${p.due} 到期">${deadline}</span>`:'';
 const period=`<span class="sd-period" title="${p.start||'未定'} 至 ${p.due||'未定'}">
   <span class="sd-statuses"><span class="sd-state" data-state="${h(p.state)}">${h(names[p.state])}</span>${warning}</span>
   <span class="sd-dates">${range}</span></span>`;
 const calendar=`<a class="icon sd-calendar" href="#calendar/project/${p.id}" aria-label="在日历查看 ${h(p.title)}" title="在日历查看项目">${I('calendar',15)}</a>`;
 return {p,...info,colorSlot,needsFollowup:reasons.length>0,follow,period,calendar,automatic,activityLabel,autoAt:execution?.at||''};
}

export function projectTimeline(s,v,list,blank){
 const start=monday(v.lineDate||v.date),span=35,end=shift(start,span-1);
 const scale=d=>Math.round((Date.parse(d)-Date.parse(start))/86400000);
 const bar=(from,to)=>`left:${Math.max(0,scale(from))*100/span}%;width:${(Math.min(span,scale(to)+1)-Math.max(0,scale(from)))*100/span}%`;
 const row=info=>{
   const t=info.p,a=t.start||t.due,b=t.due||t.start,visible=a&&b>=start&&a<=end;
   return `<div class="gantt-row" data-project="${t.id}"><div class="gantt-name"><div>${ref(t.id,t.title,'strong')}${info.calendar}${iconBtn('peek','peek','预览 · '+t.title,t.id)}</div>${info.period}${info.follow}</div>
    <div class="gantt-days">${visible?`<button data-do="edit" data-id="${t.id}" class="gantt-bar ${t.state==='done'?'is-done':''}" style="${bar(a,b)}" data-label-side="${scale(a)>span/2?'left':'right'}" aria-label="调整项目起止日期 · ${h(t.title)}，任务完成 ${info.done}/${info.list.length}" title="调整项目起止日期 · ${h(t.title)}"><i style="width:${info.list.length?info.done/info.list.length*100:0}%"></i><span>${info.done}/${info.list.length}</span></button>`:
       a?btn('goto-range',b<start?'早于本期':'晚于本期','calendar','text',a):btn('edit','添加日期','plus','text',t.id)}
    ${(t.details.milestones||[]).filter(m=>m.due>=start&&m.due<=end).map(m=>`<button type="button" data-do="peek" data-id="${t.id}" class="gantt-point ${m.completed?'passed':''}" style="left:${(scale(m.due)+0.5)*100/span}%" title="${fmt(m.due)+' · '+h(m.title)}" aria-label="里程碑 ${h(m.title)}"></button>`).join('')}</div></div>`
 };
 return `<section class="panel gantt"><div class="phead"><h2>${fmt(start)} 至 ${fmt(end)}</h2>
   ${iconBtn('prior-range','left','向前四周')}${btn('goto-range','本周','','outline small-btn',s.today)}${iconBtn('later-range','right','向后四周')}</div>
   ${list.length?`<div class="gantt-scroll"><div class="gantt-body">
    <div class="gantt-row gantt-top"><b>项目 / 起止日</b><div>${Array.from({length:5},(_,i)=>`<span>${fmt(shift(start,i*7))} · 周一</span>`).join('')}</div></div>
    ${list.map(row).join('')}
   </div></div><small>条形为项目起止范围，深色段为已建任务完成比例。菱形代表计划中的里程碑日期。点条形调整项目，任务日期保持原值。</small>`:blank}</section>`
}

function showBatch(app){
 const {s,v}=app,base=s.version,all=filteredTasks(s,v).filter(active),projectList=s.byKind.project.filter(active);
 if(!all.length)return app.editor.show('批量安排',empty('当前筛选内没有未完成任务。'));
 const options=[['day','加入日计划'],['week','加入周计划'],['priority','修改优先级'],['move','转移到项目'],['complete','标为完成']];
 const choices=all.slice(0,150);
 const render=()=>app.editor.show('批量安排',select('操作','mode',options)+
 `<div data-mode="day week">${field('指定日期或所在周','date',v.date,'date')}</div>
 <div data-mode="priority" hidden>${select('优先级','priority',priorities.map((n,i)=>[i,n]),2)}</div>
 <div data-mode="move" hidden>${select('归入项目','project',[['','独立任务'],...projectList.map(x=>[x.id,x.title])])}</div>
 <div class="small muted">仅列出当前结果的前 150 个未完成任务。一次可选 1 至 30 项。</div>
 <div class="checklist">${choices.map(x=>`<label class="checklabel"><input type="checkbox" name="picked" value="${x.id}"><span>${h(x.title)} <small>${x.parent?h(titleOf(s,x.parent)):'独立任务'}</small></span></label>`).join('')}</div>`,
 async(o,f)=>{
   const selected=f.getAll('picked').map(id=>s.map.get(id));
   if(!selected.length||selected.length>30)throw Error('请选择 1 至 30 项任务');
   const actions=selected.flatMap(t=>{
    const id=t.id,rev=t.rev;
    if(o.mode==='priority')return t.priority===Number(o.priority)?[]:[{op:'update',id,rev,priority:Number(o.priority)}];
    if(o.mode==='move')return t.parent===(o.project||null)?[]:[{op:'update',id,rev,parent:o.project||null}];
    if(o.mode==='complete')return [{op:'state',id,rev,state:'done'}];
    return [{op:'commit',id,unit:o.mode,day:o.date}];
   });
   if(!actions.length)throw Error('所选项已经符合要求');
   const preview=await app.api('/preview','POST',{base,actions});
   if(!preview.effects.length)throw Error('没有需要更新的任务');
   app.editor.confirm('核对 '+preview.effects.length+' 处变化',`<p class="small muted">所有改动将一起提交。关闭此窗口不会改动任务。</p>
   <ol class="effects">${preview.effects.map(e=>'<li>'+h(e.description)+'</li>').join('')}</ol>`,
      ()=>app.execute(actions,preview.version),'确认提交');
   return false
 },'预览变化');
 render();
 document.querySelector('#editor [name=mode]').onchange=e=>{
   for(const div of document.querySelectorAll('#editor [data-mode]'))div.hidden=!div.dataset.mode.split(' ').includes(e.target.value)
 }
}

export function portfolioAction(app,type,id){
 const {s,v}=app,views=getViews(s),idx=Number(id);
 if(type==='prior-range'||type==='later-range'||type==='goto-range'){
   v.lineDate=type==='goto-range'?id:shift(v.lineDate||v.date,type==='prior-range'?-28:28);app.render();return
 }
 if(type==='bulk')return showBatch(app);
 if(type==='loadmore'){v.limit=(v.limit||150)+150;app.render();return}
 if(type==='saveview'){
   app.editor.show('保存当前视图',field('视图名称','title','','text','required maxlength="32"')+tip('只在这个浏览器保存当前布局、所属项目、日期范围、状态和排序。搜索文字不会保存。'),
    o=>{
     const name=o.title.trim();if(!name||views.some(a=>a.name===name))throw Error('请使用新的非空名称');
     if(views.length>=20)throw Error('已保存 20 个视图。请先移除不用的视图。');
     const view={name,tab:v.tab||'list',project:v.project,filter:v.filter,window:v.window,sort:v.sort};
     writePref(s,'tasks',[...views,view]);v.view=name;v.query='';app.render()
    });
   return
 }
 if(type==='forgetview')return app.editor.confirm('移除视图',tip('移除本机的“'+views[idx].name+'”视图，任务保留。'),()=>{
    writePref(s,'tasks',views.filter((_,j)=>j!==idx));if(v.view===views[idx].name)v.view='';app.render()
 });
 if(type==='restoreview'){
   const x=views[idx];if(!x)return;
   if(x.project&&x.project!=='none'&&!s.map.has(x.project))throw Error('该项目不在当前工作区');
   Object.assign(v,{view:x.name,tab:x.tab,project:x.project||'',filter:x.filter||'all',window:x.window,sort:x.sort,query:'',limit:150})
 }else if(type==='clearview')Object.assign(v,{view:'',project:'',filter:'all',window:'all',sort:'default',query:'',limit:150});
 else if(type==='clearquery'){v.query='';v.limit=150}
 app.render()
}
function tip(s){return '<p class="muted small">'+h(s)+'</p>'}

// The workbench rebuilds the task DOM after each confirmed edit. Remember
// positions only in this tab and only while the result scope is unchanged.
const scrollByDesk=new WeakMap();
function bindTaskScroll(app,desk){
  const {s,v}=app;
  const scope=JSON.stringify([s.workspace,v.date,v.project,v.filter,v.window,v.sort,v.query]);
  let state=scrollByDesk.get(app);
  if(state?.scope!==scope){
    state={scope,positions:new Map()};
    scrollByDesk.set(app,state);
  }
  for(const area of desk.querySelectorAll('main .grid-scroll,main .board [data-lane]')){
    const key=area.dataset.lane||'table',saved=state.positions.get(key);
    if(saved)area.scrollTo(saved);
    area.addEventListener('scroll',()=>{
      if(area.isConnected)state.positions.set(key,{top:area.scrollTop,left:area.scrollLeft});
    },{passive:true});
  }
}

export function bindTaskTools(app,desk){
  const v=app.v;
  bindTaskScroll(app,desk);
  for(const [id,key] of [['project-filter','project'],['state-filter','filter'],['task-date-filter','window'],['task-sort','sort']]){
    const field=desk.querySelector('#'+id);
    if(field)field.onchange=e=>{v[key]=e.target.value;v.view='';v.limit=150;app.render()}
  }
  const form=desk.querySelector('#query-tasks');
  if(form)form.onsubmit=e=>{e.preventDefault();v.query=form.elements.query.value.trim();v.limit=150;app.render()};
}
