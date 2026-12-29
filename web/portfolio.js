import {filteredTasks,visibleProject} from './task-scope.js';
import {workStatus,statusMark} from './work-status.js';
import {projectGrip,projectSortNote} from './ui.js';
export {filteredTasks};
import {inDependencyOrder} from './task-dependency-order.js';
import {I,h,btn,iconBtn,labels,kinds,names,priorities,active,shift,monday,fmt,week,stamp,pill,ref,empty,meter,ratio,membership,projectInfo,option,mono} from './ui.js';
import {pref,writePref} from './workspace.js';
import {field,select,area} from './editors.js';

export const savedTaskViews=s=>{
 const all=pref(s,'tasks',[]);
 return Array.isArray(all)?all.filter(t=>t&&typeof t.name==='string'&&['list','board','table'].includes(t.tab)):[]
};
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
   // Preserve the large opening target without putting controls inside a link.
   const row=e.target.closest('.ps-card,.ps-row');
   if(row&&!e.defaultPrevented&&!e.target.closest('button,a,summary,details,input,select')&&
      !row.ownerDocument.getSelection()?.toString()){
     row.querySelector('a.project-card')?.click();
     return;
   }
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
 const needsProgress=active(p)&&!info.fact&&!automatic;
 const pending=execution?.pending.length||0;
 const needsNext=active(p)&&!pending&&!finished&&!info.next;
 if(active(p)){
   if(needsProgress)reasons.push(['未确认进展',btn('progress','补进展','','text',p.id)]);
   if(info.changed)reasons.push(['依据已变化',`<a class="btn text" href="#item/${p.id}">复查依据</a>`]);
   if(pending){
     reasons.push([pending+' 项待补成果',`<a class="btn text" href="#item/${p.id}">查看任务</a>`]);
   }else if(finished){
     reasons.push([h(execution.status),`<a class="btn text" href="#item/${p.id}">查看进展</a>`]);
   }else if(needsNext)reasons.push(['<span class="sd-next">待指定下一步</span>',btn('nextstep','指定下一步','','text',p.id)]);
 }
 const follow=reasons.length?`<div class="sd-follow"><b>待跟进</b>${reasons.map(([why,action])=>`<span>${why}${action}</span>`).join('')}</div>`:'';
 const day=d=>`<time datetime="${d}">${d.slice(5).replace('-','/')}</time>`;
 const range=p.start&&p.due?day(p.start)+' 至 '+day(p.due):p.start?day(p.start)+' 开始':p.due?day(p.due)+' 到期':'起止未定';
 const due=workStatus(s,p);
 const deadline=active(p)&&p.due&&p.due<=shift(s.today,3)?
   due.when==='overdue'?'已逾期':due.when==='today'?'今天':'临近':'';
 const warning=deadline?`<span class="sd-due ${due.when==='overdue'?'sd-late':''}" title="${h(due.hint)}">${deadline}</span>`:statusMark(s,p,'due');
 const period=`<span class="sd-period" title="${p.start||'未定'} 至 ${p.due||'未定'}">
   <span class="sd-statuses"><span class="sd-state" data-state="${h(p.state)}">${h(names[p.state])}</span>${warning}</span>
   <span class="sd-dates">${range}</span></span>`;
 const calendar=`<a class="icon sd-calendar" href="#calendar/project/${p.id}" aria-label="在日历查看 ${h(p.title)}" title="在日历查看项目">${I('calendar',15)}</a>`;
 const quietStart=needsProgress&&p.state==='planned'&&p.start>s.today&&reasons.length===1;
 return {p,...info,execution,colorSlot,needsFollowup:reasons.length>0,follow,period,calendar,automatic,activityLabel,autoAt:execution?.at||'',
   needsProgress,needsNext,quietStart,finished,pending,warning,deadline};
}

// A project occupies whole calendar days. For progress the denominator is
// the project's task count, even when a week cuts through its date range.
const timelinePreference='project-timeline-range.v1';
const timelineMode=(s,v)=>(v.lineRange??pref(s,timelinePreference,'week'))==='five'?'five':'week';
const weekdays=['一','二','三','四','五','六','日'];
function timelineFrame(s,v){
 const range=timelineMode(s,v),weekly=range==='week',span=weekly?7:35;
 const start=monday(v.lineDate||s.today),end=shift(start,span-1);
 const zero=Date.parse(start);
 const index=day=>(Date.parse(day)-zero)/86400000;
 const percent=n=>n*100/span+'%';
 const columns=Array.from({length:weekly?7:5},(_,i)=>{
   const day=shift(start,i*(weekly?1:7)),today=day===s.today;
   if(!weekly)return `<span class="gantt-week"><time datetime="${day}">${fmt(day)}</time> · 周一</span>`;
   return `<time datetime="${day}" data-day="${day}"${today?' aria-current="date"':''} title="${day} 周${weekdays[i]}">
     <span><span class="gantt-prefix">周</span>${weekdays[i]}</span><b>${+day.slice(-2)}</b></time>`;
 }).join('');
 const acrossYears=start.slice(0,4)!==end.slice(0,4);
 const caption=day=>(acrossYears?day.slice(0,4)+'年':'')+fmt(day);
 return {range,span,start,end,index,percent,columns,caption:caption(start)+' 至 '+caption(end)};
}

function timelineBar({p,done,list},frame){
 const {start,end,index,percent,span}=frame;
 const a=p.start||p.due,b=p.due||p.start;
 if(!a)return btn('edit','添加日期','plus','text',p.id);
 if(b<start||a>end)return btn('goto-range',b<start?'早于本期':'晚于本期','calendar','text',b<start?b:a);
 const left=Math.max(0,index(a)),right=Math.min(span,index(b)+1);
 const known=p.start&&p.due;
 const period=known?a+' 至 '+b:(p.start?'仅有开始日 ':'仅有截止日 ')+a;
 const label=h('调整项目起止日期 · '+p.title+'，'+period+'，任务完成 '+done+'/'+list.length);
 const fill=list.length?100*done/list.length:0;
 return `<button type="button" data-do="edit" data-id="${h(p.id)}" class="gantt-bar"${list.length<10?' data-short-count':''}
   style="left:${percent(left)};width:${percent(right-left)}"
   data-label-side="${left+right>span?'left':'right'}"${a<start?' data-from-before':''}${b>end?' data-until-after':''}${known?'':' data-boundary'}
   aria-label="${label}" title="${label}"><i style="width:${fill}%" aria-hidden="true"></i><span>${done}/${list.length}</span></button>`;
}

function timelinePoints(p,frame){
 const {start,end,index,percent}=frame;
 return (p.details.milestones||[]).filter(m=>m.due>=start&&m.due<=end).map(m=>{
   const label=h(fmt(m.due)+' · '+m.title+' · '+(m.completed?'已完成':'待完成')+'里程碑');
   return `<button type="button" data-do="peek" data-id="${h(p.id)}" class="gantt-point ${m.completed?'passed':''}"
     style="left:${percent(index(m.due)+0.5)}" title="${label}" aria-label="${label}"></button>`;
 }).join('');
}

export function projectTimeline(s,v,list,blank){
 const frame=timelineFrame(s,v),weekly=frame.range==='week';
 const mode=(id,name)=>btn('timeline-range',name,'',id===frame.range?'chosen':'',id,'aria-pressed="'+(id===frame.range)+'"');
 const row=info=>{
   const t=info.p,points=timelinePoints(t,frame);
   return `<div class="gantt-row" data-project="${t.id}" draggable="true"><div class="gantt-name"><div>${projectGrip(t,info.manual)}${ref(t.id,t.title,'strong')}${info.calendar}${iconBtn('peek','peek','预览 · '+t.title,t.id)}</div>${info.period}${projectSortNote(info.sortBasis)}${info.follow}</div>
    <div class="gantt-days">${timelineBar(info,frame)}${points}</div></div>`;
 };
 return `<section class="panel gantt" data-range="${frame.range}">
   <div class="gantt-controls">
     <h2 aria-live="polite">${frame.caption}</h2>
     <div class="gantt-nav">${iconBtn('prior-range','left',weekly?'上一周':'向前四周')}${btn('goto-range','本周','','',s.today)}${iconBtn('later-range','right',weekly?'下一周':'向后四周')}</div>
     <div class="seg gantt-range" role="group" aria-label="时间线范围">${mode('week','周视图')}${mode('five','五周总览')}</div>
   </div>
   ${list.length?`<div class="gantt-legend" role="group" aria-label="时间线图例">
     <span><i class="gantt-complete"></i>已完成任务</span><span><i class="gantt-left"></i>未完成任务</span>
     <span><i class="gantt-diamond"></i>待完成里程碑</span><span><i class="gantt-diamond passed"></i>已完成里程碑</span>
     <small>横条表示项目周期，点击可调整日期</small>
   </div>
   <div class="gantt-scroll" tabindex="0" role="region" aria-label="项目时间线"><div class="gantt-body">
    <div class="gantt-row gantt-top"><b>项目 / 起止日</b><div>${frame.columns}</div></div>
    ${list.map(row).join('')}
   </div></div>`:blank}</section>`;
}

function showBatch(app){
 const {s,v}=app,base=s.version,all=filteredTasks(s,v).filter(active);
 if(!all.length)return app.editor.show('批量安排',empty('当前筛选内没有未完成任务。'));
 const projectList=s.byKind.project.filter(p=>active(p)&&!p.details.private&&!p.details.trashedAt);
 const options=[['day','加入日计划'],['week','加入周计划'],['priority','修改优先级'],['move','转移到项目'],['complete','标为完成']];
 const pageSize=150,max=30;
 const projectName=t=>visibleProject(s,t)?.title||(t.parent?'原项目不可用':'独立任务');
 const row=(t,checked=false)=>`<label class="checklabel"><input type="checkbox" name="picked" value="${h(t.id)}"${checked?' checked':''}><span>${h(t.title)} <small>${h(projectName(t))}</small></span></label>`;
 const countText=(n,shown,total)=>'已选 '+n+' / '+max+' · 已显示 '+shown+' / '+total+' 项';
 const initial=all.slice(0,pageSize);
 // Checked controls belong to the native form. Keep just the selected IDs
 // outside the current result, and reunite them before every redraw or submit.
 let retained=new Set();
 const selection=f=>new Set([...retained,...f.getAll('picked')]);
 app.editor.show('批量安排',select('操作','mode',options)+
 `<div data-mode="day week">${field('指定日期或所在周','date',v.date,'date')}</div>
 <div data-mode="priority" hidden>${select('优先级','priority',priorities.map((n,i)=>[i,n]),2)}</div>
 <div data-mode="move" hidden>${select('归入项目','project',[['','独立任务'],...projectList.map(x=>[x.id,x.title])])}</div>
 ${field('查找任务','batchQuery','','search','data-batch-search placeholder="任务名或项目名" maxlength="150" autocomplete="off"')}
 <div class="row wrap"><span class="small muted grow" role="status" data-batch-count>${countText(0,initial.length,all.length)}</span>
 <button type="button" class="btn text small-btn" data-batch-selected aria-pressed="false" disabled>只看已选</button></div>
 <div class="checklist">${initial.map(t=>row(t)).join('')}</div>
 <div${all.length>pageSize?'':' hidden'}><button type="button" class="btn outline small-btn" data-batch-more>${I('down',14)}继续显示</button></div>`,
 async(o,f)=>{
   const ids=selection(f),selected=all.filter(t=>ids.has(t.id));
   if(!ids.size||ids.size>max)throw Error('请选择 1 至 '+max+' 项任务');
   if(ids.size!==selected.length)throw Error('任务已不在本批可选范围内，请重新选择。');
   if(o.mode==='move'&&o.project&&!projectList.some(p=>p.id===o.project))throw Error('请重新选择可用的项目。');
   const ordered=o.mode==='complete'?inDependencyOrder(selected,s.edges):selected;
   const actions=ordered.flatMap(t=>{
    const id=t.id,rev=t.rev;
    if(o.mode==='priority')return t.priority===Number(o.priority)?[]:[{op:'update',id,rev,priority:Number(o.priority)}];
    if(o.mode==='move')return t.parent===(o.project||null)?[]:[{op:'update',id,rev,parent:o.project||null}];
    if(o.mode==='complete')return [{op:'state',id,rev,state:'done'}];
    return [{op:'commit',id,unit:o.mode,day:o.date}];
   });
   if(!actions.length)throw Error('所选项已经符合要求');
   const preview=await app.api('/preview','POST',{base,actions});
   if(!preview.effects.length)throw Error('没有需要更新的任务');
   function describe(effect){
     const item=s.map.get(effect.target);
     // A move can also clear a project pointer. Both preview descriptions
     // from the owner API can contain the old project's original title.
     if(item?.kind==='project'&&!visibleProject(s,{parent:item.id}))return '清除原项目的下一步';
     if(o.mode==='move'&&item?.kind==='task'&&item.parent&&!visibleProject(s,item))
       return item.title+' · '+projectName(item)+' → '+projectName({parent:o.project});
     return effect.description;
   }
   app.editor.confirm('核对 '+preview.effects.length+' 处变化',`<p class="small muted">所有改动将一起提交。关闭此窗口不会改动任务。</p>
   <ol class="effects">${preview.effects.map(e=>'<li>'+h(describe(e))+'</li>').join('')}</ol>`,
      ()=>app.execute(actions,preview.version),'确认提交');
   return false
 },'预览变化');
 const form=document.querySelector('#editor'),control=selector=>document.querySelector('#editor '+selector);
 const list=control('.checklist'),search=control('[data-batch-search]'),more=control('[data-batch-more]');
 const count=control('[data-batch-count]'),selectedOnly=control('[data-batch-selected]');
 let matches=all,limit=pageSize,only=false;
 const normalize=x=>x.normalize('NFKC').toLowerCase();
 function update(ids){
   count.textContent=countText(ids.size,Math.min(limit,matches.length),matches.length);
   selectedOnly.disabled=!ids.size;
   for(const input of list.querySelectorAll('[name=picked]'))input.disabled=!input.checked&&ids.size>=max;
 }
 function draw(extend=false){
   const ids=selection(new FormData(form));
   if(!ids.size)only=false;
   const terms=normalize(search.value).trim().split(/\s+/u).filter(Boolean);
   matches=only?all.filter(t=>ids.has(t.id)):!terms.length?all:all.filter(t=>{
     const text=normalize(t.title+' '+projectName(t));
     return terms.every(term=>text.includes(term));
   });
   const previous=limit;
   limit=extend?limit+pageSize:pageSize;
   const shown=matches.slice(0,limit);
   retained=new Set(ids);
   for(const task of shown)retained.delete(task.id);
   list.innerHTML=shown.map(t=>row(t,ids.has(t.id))).join('')||'<p class="small muted">没有匹配的任务</p>';
   more.parentElement.hidden=limit>=matches.length;
   selectedOnly.setAttribute('aria-pressed',String(only));
   selectedOnly.textContent=only?'返回结果':'只看已选';
   search.disabled=only;
   update(ids);
   if(!extend)list.scrollTop=0;
   else list.querySelectorAll('[name=picked]')[previous]?.focus();
 }
 search.oninput=e=>{if(!e.isComposing)draw()};
 search.oncompositionend=()=>draw();
 search.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)e.preventDefault()};
 more.onclick=()=>draw(true);
 selectedOnly.onclick=()=>{only=!only;draw()};
 list.onchange=()=>only?draw():update(selection(new FormData(form)));
 form.onchange=()=>{control('.form-error').hidden=true};
 control('[name=mode]').onchange=e=>{
   for(const div of document.querySelectorAll('#editor [data-mode]'))div.hidden=!div.dataset.mode.split(' ').includes(e.target.value)
 }
}

export function portfolioAction(app,type,id){
 const {s,v}=app,views=savedTaskViews(s),idx=Number(id);
 if(type==='timeline-range'||type==='prior-range'||type==='later-range'||type==='goto-range'){
   const top=document.querySelector('.gantt-scroll')?.scrollTop;
   if(type==='timeline-range'){
     if(id!=='week'&&id!=='five')return;
     v.lineRange=id;
     try{writePref(s,timelinePreference,id)}catch{app.toast('已切换时间线，当前浏览器无法保存偏好。')}
   }else{
     const step=timelineMode(s,v)==='week'?7:28;
     v.lineDate=type==='goto-range'?id:shift(v.lineDate||s.today,type==='prior-range'?-step:step);
   }
   app.render();
   const scroll=document.querySelector('.gantt-scroll');
   if(scroll&&top)scroll.scrollTop=top;
   const button=type==='goto-range'?'.gantt-nav [data-do="goto-range"]':
     '.gantt-controls [data-do="'+type+'"]'+(type==='timeline-range'?'[data-id="'+id+'"]':'');
   document.querySelector(button)?.focus({preventScroll:true});
   return;
 }
 if(type==='bulk')return showBatch(app);
 if(type==='loadmore'){v.limit=(v.limit||150)+150;app.render();return}
 if(type==='saveview'){
   app.editor.show('保存当前视图',field('视图名称','title','','text','required maxlength="32"')+tip('只在这个浏览器保存当前布局、所属项目、日期范围、状态、排序和分组。搜索文字不会保存。'),
    o=>{
     const name=o.title.trim();if(!name||views.some(a=>a.name===name))throw Error('请使用新的非空名称');
     if(views.length>=20)throw Error('已保存 20 个视图。请先移除不用的视图。');
     const view={name,tab:v.tab||'list',project:v.project,filter:v.filter,window:v.window,sort:v.sort,group:v.group||''};
     writePref(s,'tasks',[...views,view]);v.view=name;app.render()
    });
   return
 }
 if(type==='forgetview')return app.editor.confirm('移除视图',tip('移除本机的“'+views[idx].name+'”视图，任务保留。'),()=>{
    writePref(s,'tasks',views.filter((_,j)=>j!==idx));if(v.view===views[idx].name)v.view='';app.render()
 });
 if(type==='restoreview'){
   const x=views[idx];if(!x)return;
   const project=s.map.get(x.project);
   if(x.project&&x.project!=='none'&&(!project||project.kind!=='project'||project.archived||project.details.private||project.details.trashedAt))throw Error('该项目不在当前工作区');
   Object.assign(v,{view:x.name,tab:x.tab,project:x.project||'',filter:x.filter||'all',window:x.window,sort:x.sort,group:x.group||'',query:'',limit:150})
 }else if(type==='clearview')Object.assign(v,{view:'',project:'',filter:'all',window:'all',sort:'default',group:'',query:'',limit:150});
 else if(type==='clearquery'){v.query='';v.limit=150}
 app.render()
}
function tip(s){return '<p class="muted small">'+h(s)+'</p>'}
