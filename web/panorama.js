import {I, h, btn, iconBtn, ref, labels, kinds, names, active, option,
  projectInfo, totals, fmt, stamp, shift, monday, week, index, groupRows} from './ui.js';
import {stageLabel, canArrange} from './task-state.js';
import {dayTaskScope} from './task-scope.js';
import {workStatus,statusMark} from './work-status.js';
import {taskBin} from './task-trash.js';

const pages = ['folio', 'domains', 'monitor', 'periods', 'database', 'rules'];
const titles = {folio:'全景工作区',domains:'领域看板',monitor:'待跟进',periods:'复盘中心',
  database:'全部资料',rules:'规则与操作',record:'记录详情',trash:'回收站'};
const units = {day:'日', week:'周', month:'月'};
// The overview lives under #panorama in both editions. Some sections also
// appear as standalone sidebar entries.
function routeFor(v){
  if(v.name!=='panorama')return {name:v.name,id:v.id,path:key=>key};
  const [page,id]=(v.id||'').split('/');
  const name=pages.includes(page)||page==='record'?page:'folio';
  return {name,id,path:key=>key==='folio'?'panorama':'panorama/'+key};
}
const kindOf = id => Object.hasOwn(labels, id) ? id : '';
const caption = item => item.details.private ? '私密反馈' : item.title;
const link = item => ref(item.id, caption(item), 'pn-link');
const go = (page, title) => `<a class="pn-go" href="#${h(page)}">${h(title)}${I('right',14)}</a>`;
const create = (kind, title, parent='') => btn('create', h(title), 'plus', 'pn-action', kind, `data-parent="${h(parent)}"`);
const hint = text => `<p class="pn-hint">${h(text)}</p>`;
const meta = (...parts) => parts.filter(Boolean).join(' · ');
const status = x => x.archived ? '已归档' : x.kind==='task' ? stageLabel(x) : names[x.state];
const edit = x => iconBtn('edit', 'edit', '编辑'+labels[x.kind]+' · '+caption(x), x.id);
const titleDate = (date, today) => date.slice(0,4)===today.slice(0,4) ? fmt(date) : date;
function due(s,x){
  if(!x.due||x.archived||x.state==='cancelled')return '';
  const {when,timing}=workStatus(s,x);
  return when==='today'?timing:meta('期限 '+titleDate(x.due,s.today),timing);
}
const byDue = (a,b) => (a.due||'z').localeCompare(b.due||'z') || b.priority-a.priority;

function reviewRange(v,data){
  const {name,id}=routeFor(v);
  const day=v.date||data.today;
  if(name==='periods'&&id==='week'){
    const first=monday(day);
    return {unit:id,first,last:shift(first,6)};
  }
  if(name==='periods'&&id==='month'){
    const first=day.slice(0,8)+'01';
    return {unit:id,first,last:shift(shift(first,32).slice(0,8)+'01',-1)};
  }
  return {unit:'day',first:day,last:day};
}

// The date controls and the saved versions use the workspace snapshot.
// A missing report never gets synthetic metrics or enables a write editor.
export function incompletePanorama(v,data){
  return {mode:'builtin',version:data.version,now:new Date().toISOString(),deskState:data,
    period:reviewRange(v,data),report:null,reportError:'复盘数据暂未载入。'};
}

// Keep the reference to the same snapshot that app.js indexes after its version check.
export async function fetchPanorama(app,v,data){
  const model=incompletePanorama(v,data);
  if(!['folio','periods'].includes(routeFor(v).name))return {...model,reportError:''};
  const {unit,first,last}=model.period;
  let report;
  try{
    report=await app.api('/report?'+new URLSearchParams({unit,day:v.date||data.today}));
  }catch(error){
    const status=error?.code??error?.status;
    const networkFailure=status===0||status==null&&error instanceof TypeError;
    if(!networkFailure&&!(status>=500&&status<600))throw error;
  }
  if(app.s?.workspace&&app.s.workspace!==data.workspace||
     report?.workspace&&report.workspace!==data.workspace)throw Error('工作区已变化，请重新打开工作台。');
  if(!report)return model;
  if(report.cutoff!==model.version||report.unit!==unit||report.first!==first||report.last!==last)return null;
  return {...model,report,reportError:''};
}

function panel(title, icon, body, tools='', count=null){
  return `<section class="pn-panel"><header><h2>${I(icon,17)}${h(title)}${count===null?'':`<small>${count}</small>`}</h2>
    ${tools}</header>${body}</section>`;
}
function list(items, draw, empty, limit=Infinity, target='', unit='项'){
  if(!items.length)return hint(empty);
  return items.slice(0,limit).map(draw).join('') + (items.length>limit && target
    ? `<div class="pn-more">${go(target,'查看全部 '+items.length+' '+unit)}</div>` : '');
}
function columns(left, right, cls=''){
  return `<div class="pn-columns ${cls}"><div>${left}</div><div>${right}</div></div>`;
}
function row(item, note, tools='', before=I(kinds[item.kind],16),slotId=''){
  return `<div class="pn-row" data-item="${h(item.id)}"${slotId?' data-pn-slot="'+h(slotId)+'"':''}>${before}<div class="pn-copy" title="${h(caption(item))}">${link(item)}
    ${note?`<small>${h(note)}</small>`:''}</div>${tools}</div>`;
}
function dateTools(s,v,report){
  const day=v.date||s.today, unit=report?.unit||'day';
  const prev=shift(report?.first||day,-1), next=shift(report?.last||day,1);
  return `<div class="pn-date">
    ${prev>='1900-01-01'?iconBtn('date','left','上一'+units[unit],prev):''}
    <input id="date-jump" aria-label="选择日期" type="date" min="1900-01-01" max="2199-12-31" value="${h(day)}">
    ${next<='2199-12-31'?iconBtn('date','right','下一'+units[unit],next):''}
    ${day===s.today?'<span>'+week(day)+'</span>':btn('today','回今天','','pn-action')}</div>`;
}

function taskRow(s,t,reason=''){
  const start=s.busy?.target===t.id ? iconBtn('timer','stop','结束计时 · '+t.title,t.id) :
    `<button type="button" class="pn-toggle" data-do="toggle" data-id="${h(t.id)}" aria-label="完成 ${h(t.title)}">${I('check',13)}</button>`;
  return row(t,meta(s.map.get(t.parent)?.title,reason,due(s,t)),
    btn('stage-picker',h(stageLabel(t)),'','pn-state',t.id,'aria-haspopup="menu"')+
    iconBtn('taskmenu','more','安排任务 · '+t.title,t.id), start);
}
function strategyRow(s,x){
  const a=totals(s,x), child=x.kind==='goal'?'plan':'project';
  return row(x,meta(labels[x.kind],s.map.get(x.parent)?.title,'项目交付 '+a.delivered+'/'+a.projects,'任务完成 '+a.done+'/'+a.tasks,due(s,x)),
    active(x)?create(child,labels[child],x.id):edit(x));
}
function projectRow(s,p){
  const {list,done,fact,next,changed}=projectInfo(s,p);
  const target=s.map.get(p.details.nextId), parent=s.map.get(p.parent);
  const source=s.map.get(fact?.source);
  const hidden=fact?.privateSource||source?.details.private;
  const proof=hidden?'来源受限':!fact?.source?h(fact?.evidence||'手动填写'):
    !source||source.details.trashedAt?'原资料已不可用':link(source);
  const confirmed=fact?.confirmed?stamp(fact.confirmed,s.zone)+' 确认':'';
  return `<article class="pn-project" data-item="${h(p.id)}">
    <div class="pn-row">${I('project',16)}<div class="pn-copy" title="${h(p.title)}">${link(p)} ${statusMark(s,p,'due')}</div>
      <small>任务完成 ${done}/${list.length}</small>${create('task','任务',p.id)}</div>
    ${parent?`<div class="pn-line"><span>规划</span><div>${link(parent)}</div></div>`:''}
    <div class="pn-line"><span>进展</span><div>${hidden?'进展依据已转为私密':h(fact?.result||'尚未确认')}${!hidden&&changed?'<strong> · 依据已变化</strong>':''}</div>
      ${iconBtn('progress','edit','更新进展 · '+p.title,p.id)}</div>
    ${fact?`<div class="pn-line pn-source"><span>依据</span><div>${proof}</div>${confirmed?`<time datetime="${h(fact.confirmed)}">${h(confirmed)}</time>`:''}</div>`:''}
    <div class="pn-line"><span>下一步</span><div>${target?link(target):h(next||'尚未指定')}</div>
      ${iconBtn('nextstep','arrow','指定下一步 · '+p.title,p.id)}</div>
  </article>`;
}
function recordRow(x){
  const d=x.details;
  if(x.archived)return row(x,'已归档',btn('archive','恢复','','pn-action',x.id));
  if(x.kind==='book')return row(x,meta(status(x),d.author,(d.position||0)+' / '+(d.pages||'未定')+' '+(d.unit||'页')),
    iconBtn('read','plus','记录阅读 · '+x.title,x.id));
  if(x.kind==='feedback')return row(x,meta(status(x),d.checkOn?'复查 '+d.checkOn:d.received),
    btn('decide','处理','','pn-action',x.id));
  return row(x,meta(d.on,d.category||d.source),iconBtn('body','edit','编辑正文 · '+x.title,x.id));
}
function appointment(s,slot,showDay=false){
  const target=s.map.get(slot.target);
  const time=showDay?slot.day+' '+slot.time:slot.time;
  const editable=canArrange(target);
  const tools=editable?iconBtn('slotedit','edit','调整时段 · '+time,slot.id):
    iconBtn('unslot','close','移除此时段 · '+time,slot.id);
  return row(target,meta(slot.minutes+' 分钟',!editable&&status(target)),tools,`<time>${h(time)}</time>`,slot.id);
}
function reviewUnavailable(message){
  return `<div class="pn-report-notice">
    <span role="status">${h(message)}</span>
    <button type="button" class="btn pn-action" data-pn-retry aria-label="重试加载复盘">重试</button>
  </div>`;
}
export function panoramaScope(s,date=s.today){
  const {planned,booked,slots}=dayTaskScope(s,date);
  // Walk the ID index once. Repeated appointments belong in the agenda only.
  const scheduled=[],others=[];
  for(const t of s.map.values()){
    if(t.kind!=='task'||!canArrange(t))continue;
    (planned.has(t.id)||booked.has(t.id)?scheduled:others).push(t);
  }
  scheduled.sort(byDue);
  return {tasks:scheduled.concat(others.sort(byDue)),scheduled,slots,planned,booked};
}
function overview(s,r,path,date,error,focus){
  const {tasks,scheduled,slots,planned,booked}=panoramaScope(s,date);
  const count=(key,label,n,unit,target)=>`<button type="button" data-pn-focus="${key}" aria-pressed="${focus===key}"
    aria-controls="${target}" title="${focus===key?'恢复概览':'展开'+label}">
    <span>${label}</span><strong>${n}</strong><small>${unit}</small>${I('down',14)}</button>`;
  const counts=`<div class="pn-counts" role="group" aria-label="展开清单">
    ${count('all','全部待办',tasks.length,'项','pn-tasks')}
    ${count('scheduled','当日已安排待办',scheduled.length,'项','pn-tasks')}
    ${count('slots','当天预约',slots.length,'段','pn-slots')}</div>`;
  const selected=focus==='scheduled',expandTasks=selected||focus==='all',expandSlots=focus==='slots';
  const reason=t=>meta(planned.has(t.id)&&'日计划',booked.has(t.id)&&'已排期');
  const taskList=list(selected?scheduled:tasks,t=>taskRow(s,t,reason(t)),
    selected?'当天没有已安排的待办。':'新建任务后，可以直接安排时间或标记完成。',expandTasks?Infinity:5,'tasks');
  const available=s.items.some(canArrange);
  const appointments=list(slots,x=>appointment(s,x),
    available?'当天还没有预约。':'先建一项任务或记录，再安排时间。',expandSlots?Infinity:5,'calendar','段');
  const details=(id,body,note)=>`<div id="${id}">${note?`<p class="pn-scope-note">${note}</p>`:''}${body}</div>`;
  const queue=panel(selected?'当日已安排待办':'待办清单','list',details('pn-tasks',taskList,
    selected?'已选入日计划或已有本机预约，每项任务只列一次。':expandTasks&&'全库未完成的任务，当日已安排的排在前面。'),
    (tasks.length?btn('plan','选日计划','','pn-action',date):'')+go('tasks','任务'));
  const agenda=panel('当天预约','clock',details('pn-slots',appointments,
    expandSlots&&'按本机时段计，含已完成任务和阅读。'),
    (available?btn('schedule','安排时段','plus','pn-action'):'')+go('calendar','日历'));
  const strategy=s.items.filter(x=>active(x)&&['goal','plan'].includes(x.kind));
  const goals=panel('目标与规划','target',list(strategy,x=>strategyRow(s,x),'写下想达成的目标，或从一份独立规划开始。',4,'goals'),
    create('goal','目标')+create('plan','规划')+go('goals','层级'),strategy.length);
  const projects=s.byKind.project.filter(active);
  const work=panel('项目','project',list(projects,x=>projectRow(s,x),'添加项目后，在这里确认进展和下一步。',4,'projects'),
    create('project','项目')+go('projects','全部'),projects.length);
  const books=s.byKind.book.filter(active);
  const records=s.items.filter(x=>!x.archived&&['note','life'].includes(x.kind));
  const library=panel('阅读','book',list(books,recordRow,'添加书籍后，可以记录读到哪一页。',3,path('database/book')),
    create('book','书籍')+go(path('database/book'),'书目'),books.length)
    +panel('笔记与生活','note',list(records,recordRow,'记录想法或当天发生的事。',4,'records'),
    create('note','笔记')+create('life','生活')+go('records','全部'),records.length);
  const pending=s.byKind.feedback.filter(active);
  const inbox=panel('反馈','feedback',list(pending,recordRow,'没有待处理的反馈。',3,'feedback'),
    create('feedback','反馈')+go('feedback','全部'),pending.length);
  const review=panel('当天复盘','review',r?metrics(r):reviewUnavailable(error),
    (r?writeReview(s,r):'')+go(path('periods'),'复盘中心'));
  return counts+columns(queue+goals+work+inbox,agenda+review+library,'pn-overview');
}

function domains(s){
  const work=s.items.filter(x=>!x.archived&&['goal','plan'].includes(x.kind));
  const plans=panel('目标与规划','target',list(work,x=>strategyRow(s,x),'暂无目标或规划。'),create('goal','目标')+create('plan','规划'));
  const group=(kind,title,field,add)=>{
    const records=s.byKind[kind];
    const groups=groupRows(records,x=>field(x)||'未分类');
    const body=Array.from(groups,([key,items])=>`<h3>${h(key)}<small>${items.length}</small></h3>${items.map(recordRow).join('')}`).join('');
    return panel(title,kinds[kind],body||hint('暂无'+labels[kind]+'记录。'),create(kind,add),records.length);
  };
  return columns(plans+group('book','阅读状态',status,'书籍'),
    group('note','笔记来源',x=>x.details.source,'笔记')+group('life','生活类别',x=>x.details.category,'生活'));
}
function monitor(s){
  const dueTasks=s.byKind.task.filter(t=>active(t)&&t.due&&t.due<=s.today).sort(byDue);
  const projects=s.byKind.project.filter(p=>{
    if(!active(p))return false;
    const {fact,next,changed}=projectInfo(s,p);
    return !fact||!next||changed;
  });
  const feedback=s.byKind.feedback.filter(x=>active(x)&&(x.state==='verify'||x.details.checkOn&&x.details.checkOn<=s.today));
  return columns(
    panel('今天到期和已逾期','flag',list(dueTasks,x=>taskRow(s,x),'没有到期任务。'),go('tasks','任务'),dueTasks.length)+
    panel('需要补充或复查进展','project',list(projects,x=>projectRow(s,x),'各项目都已记录进展和下一步。'),go('projects','项目'),projects.length),
    panel('到期复查和待验证','feedback',list(feedback,recordRow,'没有到期或待验证的反馈。'),go('feedback','反馈'),feedback.length));
}

function metrics(r){
  const figures=[['完成任务',r.actual.length],['验收项目',r.completedProjects.length],['投入分钟',r.minutes],['阅读次数',r.readings]];
  return `<dl class="pn-metrics">${figures.map(([label,value])=>`<div><dt>${label}</dt><dd>${value}</dd></div>`).join('')}</dl>`;
}
function writeReview(s,r){
  return r.first<=s.today ? btn('review','写复盘','edit','pn-action') : hint('周期开始后可以写复盘。');
}
function periods(s,r,path,period,error){
  const tabs=Object.entries(units).map(([key,title])=>
    `<a href="#${path('periods/'+key)}" ${key===period.unit?'aria-current="page"':''}>${title}复盘</a>`).join('');
  const nav=`<nav class="pn-tabs" aria-label="复盘周期">${tabs}</nav>`;
  const range=period.first===period.last?period.first:period.first+' 至 '+period.last;
  const history=reviewHistory(s,period.unit,period.first);
  if(!r)return nav+columns(panel(range,'review',reviewUnavailable(error)),history);
  const summary=panel(range,'review',metrics(r),writeReview(s,r));
  const entries=(ids,empty)=>list(ids.map(id=>s.map.get(id)).filter(Boolean),x=>row(x,labels[x.kind]),empty);
  const baseline=r.baselineAt?hint('原计划兑现 '+(r.original.length?r.done.length+' / '+r.original.length:'无原定任务'))+
    (r.missed.length?'<h3>原定未完成</h3>'+entries(r.missed,''):''):hint('本期还没有确认原计划。');
  const carry=r.missed.concat(r.planned.filter(c=>c.active).map(c=>c.target)).some(id=>active(s.map.get(id)));
  const actual=panel('完成任务','check',entries(r.actual,'本期没有完成任务。')+
    (r.unit==='month'?'':baseline),carry?btn('carry','安排未完成事项','arrow','pn-action'):'');
  const facts=panel('验收和进展','project',
    r.completedProjects.map(x=>row(s.map.get(x.id),meta('已验收',x.day,x.evidence))).join('')+
    r.progress.map(x=>row(s.map.get(x.project),meta(x.effective,x.result))).join('')||hint('本期没有验收或进展。'));
  const notes=panel('笔记与生活','note',list(r.records,x=>recordRow(s.map.get(x.id)),'本期没有新增记录。'));
  return nav+columns(summary+actual+facts,history+notes);
}
function reviewHistory(s,unit,first){
  const versions=s.reviews.filter(x=>x.unit===unit);
  return panel('已保存的'+units[unit]+'复盘','saved',list(versions,x=>`<details class="pn-version" data-section="pn-${h(x.id)}">
    <summary>${h(x.first)} · 第 ${x.version} 版 · 完成 ${x.snapshot.actual.length} 项</summary>
    <p>${h(x.reflection)}</p>${x.followup?`<p>下一步 · ${h(x.followup)}</p>`:''}
    <small>${h(stamp(x.confirmed,s.zone))} 确认</small>
    ${x.first!==first?btn('date','查看该期','calendar','pn-action',x.first):''}</details>`,'还没有保存复盘。'),'',versions.length);
}

function rules(s,v,packageAvailable,path){
  const day=v.date||s.today;
  const plan=unit=>{
    const first=unit==='week'?monday(day):day;
    const chosen=s.commitments.filter(c=>c.active&&c.first===first&&c.unit===unit).map(c=>s.map.get(c.target));
    const fixed=s.baselines.find(x=>x.unit===unit&&x.first===first);
    const action=unit==='day'?'plan':'weekplan';
    const controls=s.byKind.task.some(active)||chosen.length
      ? btn(action,'选择'+units[unit]+'计划','','pn-action',day) : create('task','新建任务');
    const freeze=!fixed&&chosen.length&&chosen.every(active)
      ?btn('freeze','确认原计划','','pn-action',first,`data-unit="${unit}"`):'';
    const text=fixed?'已确认 '+fixed.targets.length+' 项。后续调整会保留原计划。':
      chosen.some(t=>!active(t))?'确认前请移出已结束的任务。':'确认后保留当时的清单，复盘时可对照完成情况。';
    return panel(units[unit]+'计划 · '+first,'calendar',
      list(chosen,x=>row(x,status(x)),'当前没有计划任务。')+hint(text),controls+freeze);
  };
  const guide=(title,body,target,action)=>`<div class="pn-rule"><h3>${h(title)}</h3>${hint(body)}${go(target,action)}</div>`;
  const actions=panel('工作台怎样更新记录','link',
    guide('项目下一步','选作下一步的任务完成或移出项目后，下一步会留空。打开项目可另选任务或直接填写。','projects','查看项目')+
    guide('反馈跟进','跟进中的反馈至少有一项关联任务完成，且没有未完成的跟进任务时，转入待验证。',path('monitor'),'查看待跟进')+
    guide('预约与期限','调整预约只移动该时段。任务期限在任务详情中单独修改。','calendar/planner','打开周排期')+
    guide('周期复盘','每次保存都会新增一个版本，保留当时的任务完成数和决定。',path('periods'),'打开复盘中心'));
  const note=packageAvailable||v.name==='panorama'?'这里显示个人库的日计划、周计划和内置规则。':'可通过本地定义包扩展资料类型和视图。日计划和周计划由本人选择、确认。';
  return columns(plan('day')+plan('week'),actions+hint(note));
}

function dataRow(s,x,path){
  const note=meta(labels[x.kind],status(x),s.map.get(x.parent)?.title,due(s,x));
  return row(x,note,(x.archived?btn('archive','恢复','','pn-action',x.id):edit(x))+go(path('record/'+x.id),'关联'));
}
function databaseRows(s,v,{id,path}){
  const kind=kindOf(id), needle=(v.pnQuery||'').trim().toLocaleLowerCase();
  const found=s.items.filter(x=>{
    if(x.details.trashedAt || kind&&x.kind!==kind)return false;
    if(v.pnScope==='archive'&&!x.archived || v.pnScope==='current'&&x.archived)return false;
    if(!needle)return true;
    const d=x.details;
    const fields=d.private?[caption(x)]:[x.title,d.author,d.category,d.source,d.phase,d.summary,d.criterion];
    return fields.some(text=>text?.toLocaleLowerCase().includes(needle));
  });
  const limit=v.pnLimit||60;
  return `<div class="pn-tally" role="status">共 ${found.length} 条</div>`+
    list(found,x=>dataRow(s,x,path),'当前范围没有符合条件的资料。',limit)+
    (found.length>limit?`<button type="button" class="pn-action btn" data-pn-more>再显示 ${Math.min(60,found.length-limit)} 条</button>`:'');
}
function database(s,v,route){
  const kind=kindOf(route.id);
  const tabs=Object.entries({'':'全部',...labels}).map(([key,title])=>
    `<a href="#${route.path('database'+(key?'/'+key:''))}" ${key===kind?'aria-current="page"':''}>${title}</a>`).join('');
  return `<section class="pn-panel">
    <nav class="pn-tabs" aria-label="资料类型">${tabs}</nav>
    <div class="pn-search">
      <input type="search" aria-label="搜索资料" placeholder="搜索标题、摘要或分类" value="${h(v.pnQuery)}">
      <select aria-label="归档范围">${option('','全部状态',v.pnScope)+option('current','未归档',v.pnScope)+option('archive','已归档',v.pnScope)}</select>
      ${create(kind||'note',kind?'新建'+labels[kind]:'新建资料')}
    </div><div data-pn-results>${databaseRows(s,v,route)}</div></section>`;
}

function record(s,id,path){
  const x=s.map.get(id);
  if(!x)return panel('未找到资料','search',hint('当前个人库中没有这条记录。'),go(path('database'),'浏览全部资料'));
  if(x.details.trashedAt)return taskBin(s);
  const d=x.details, parent=s.map.get(x.parent);
  const nearby=new Set(s.edges.flatMap(e=>e.src===id?[e.dst]:e.dst===id?[e.src]:[]));
  const items=[...nearby].map(key=>s.map.get(key)).filter(y=>y&&!y.details.trashedAt);
  const main=panel(caption(x),kinds[x.kind],
    hint(meta(labels[x.kind],status(x),due(s,x)))+
    (!d.private&&(d.criterion||d.summary)?`<p class="pn-note">${h(d.criterion||d.summary)}</p>`:'')+
    (parent?`<div class="pn-line"><span>所属${labels[parent.kind]}</span>${link(parent)}</div>`:''),
    (!x.archived?edit(x):'')+go('item/'+x.id,'打开原记录'));
  const relations=panel('关联资料','link',list(items,y=>dataRow(s,y,path),'没有关联资料。'),
    x.archived?'':btn('link','关联','plus','pn-action',x.id),items.length);
  const children=s.children.get(id)||[];
  const sub=children.length?panel('下级工作','stack',children.map(y=>dataRow(s,y,path)).join(''),'',children.length):'';
  const appointments=s.activeSlots.filter(slot=>slot.target===id);
  const schedule=panel('预约','clock',list(appointments,a=>appointment(s,a,true),'暂无预约。'),
    canArrange(x)?btn('schedule','安排时段','plus','pn-action',id):'');
  return columns(main+sub,relations+schedule);
}

export function panoramaPage(model,v){
  const s=model.deskState, r=model.report;
  if(!s.map)index(s);
  const route=routeFor(v),{name,id,path}=route;
  const period=model.period||r||reviewRange(v,s);
  const current=name==='record'?'database':name;
  const nav=pages.map(key=>`<a href="#${path(key)}" ${key===current?'aria-current="page"':''}>${key==='folio'?'总览':titles[key]}</a>`).join('');
  const content={
    folio:()=>overview(s,r,path,period.first,model.reportError,v.pnFocus), domains:()=>domains(s), monitor:()=>monitor(s),
    periods:()=>periods(s,r,path,period,model.reportError), rules:()=>rules(s,v,model.packageAvailable,path), database:()=>database(s,v,route),
    record:()=>record(s,id,path), trash:()=>taskBin(s)
  };
  const date=['folio','periods','rules'].includes(name)?dateTools(s,v,period):'';
  const add=name==='folio'?btn('create','新建任务','plus','primary','task'):'';
  return `<div id="panorama"><header class="pn-head"><h1>${h(titles[name])}</h1>${date}${add}</header>
    <nav class="pn-nav" aria-label="全景工作区">${nav}</nav>${content[name]()}</div>`;
}

export function bindPanorama(app,desk,model){
  // The shared review and carry editors read the displayed period from app.v.
  const {v,s}=app;
  if(model.report)v.report=model.report;
  else delete v.report;
  const root=desk.querySelector('#panorama');
  const route=routeFor(v);
  const retry=root?.querySelector('[data-pn-retry]');
  if(retry)retry.onclick=async()=>{
    if(retry.disabled||retry.isConnected===false||app.v!==v)return;
    retry.disabled=true;
    retry.setAttribute('aria-busy','true');
    try{await app.refresh()}
    catch(error){if(app.v===v)app.toast(error.message)}
    finally{
      retry.disabled=false;
      retry.removeAttribute('aria-busy');
    }
  };
  const counts=root?.querySelector('.pn-counts');
  root?.querySelector('.pn-overview')?.addEventListener('click',event=>{
    const item=event.target.closest('a[href^="#item/"]');
    if(item)v.pnSourceSlot=item.closest('[data-pn-slot]')?.dataset.pnSlot;
  });
  if(counts)counts.onclick=e=>{
    const button=e.target.closest('[data-pn-focus]');
    if(!button||app.v!==v)return;
    const key=button.dataset.pnFocus;
    v.pnFocus=v.pnFocus===key?'':key;
    app.render();
    desk.querySelector(`[data-pn-focus="${key}"]`)?.focus({preventScroll:true});
  };
  if(!root || route.name!=='database')return;
  const query=root.querySelector('input[type=search]'), scope=root.querySelector('select');
  const results=root.querySelector('[data-pn-results]');
  const update=()=>{results.innerHTML=databaseRows(s,v,route)};
  query.oninput=scope.onchange=()=>{
    v.pnQuery=query.value;
    v.pnScope=scope.value;
    v.pnLimit=60;
    update();
  };
  results.onclick=e=>{
    if(!e.target.closest('[data-pn-more]'))return;
    const old=v.pnLimit||60;
    v.pnLimit=old+60;
    update();
    results.querySelectorAll('.pn-row .pn-link')[old]?.focus({preventScroll:true});
  };
}
