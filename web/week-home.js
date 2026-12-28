import {active,h,fmt,shift,monday,week,option,names} from './ui.js';
import {art} from './desk-icons.js';
import {opening,pref,writePref} from './workspace.js';
import {canArrange,flagsOf,stageLabel} from './task-state.js';
import {changeStage} from './stage-picker.js';
import {manualOrder} from './desk-drag.js';
import {renderSchedulePicker} from './schedule-picker.js';
import {deskSortControl,sortDeskTasks} from './desk-sort.js';
import {bindSections,grab,handle,rowGrip,resetButton,wireReset} from './tv-layout.js';
import {plannerContext,measureDay,inspectSlot,suggestSlot,slotCommand} from './planner.js';
import {available,facts,minute,clock,span,projectOf} from './tv-model.js';

const windowStart=480,windowEnd=1260;
const settingsKey='week-home.v1';
const tones=['#725bc3','#25856d','#bb772d','#4674c1','#b75c81','#576786','#258692'];
const compact=n=>n<60?n+'分':Math.floor(n/60)+'时'+(n%60?n%60+'分':'');
const tone=c=>`style="--wh-tone:${c}"`;
const pressed=on=>`aria-pressed="${!!on}"`;
const cut=t=>`<span class="wh-cut">${h(t)}</span>`;
const badge=n=>`<em>${n}</em>`;
const attrs=hint=>hint?`title="${h(hint)}" aria-label="${h(hint)}"`:'';
const action=(op,id,html,cls='',label='',extra='')=>`<button type="button" data-do="${op}" data-id="${h(id)}" class="${cls}" ${attrs(label)} ${extra}>${html}</button>`;
const control=(op,id,html,cls='',label='',extra='')=>`<button type="button" data-week="${op}" data-id="${h(id)}" class="${cls}" ${attrs(label)} ${extra}>${html}</button>`;
const jump=(url,text,cls='wh-link')=>`<a class="${cls}" href="#${h(url)}">${h(text)}${art('chevron',13)}</a>`;
const empty=text=>`<p class="wh-empty">${h(text)}</p>`;
const meter=(done,total)=>`<progress value="${done}" max="${total||1}" aria-label="完成 ${done} / ${total} 项"></progress>`;
const estimate=t=>Number(t?.details?.estimate)||30;
const order=(a,b)=>a.time.localeCompare(b.time)||b.minutes-a.minutes;
const calendar=(s,v)=>plannerContext(s,!s.demo&&v.google?.enabled&&(!v.google.mode||v.google.mode==='live')?v.google:null);
const totalSlots=ctx=>ctx.plannerCalendar?.visible||ctx.activeSlots;
const dayRows=(ctx,day)=>totalSlots(ctx).filter(x=>x.day===day&&(x.google||available(ctx.map.get(x.target)))).sort(order);

// Merge overlaps before measuring the daily load. An externally visible
// appointment marked "free" remains in the agenda but does not close a gap.
export function dayIntervals(rows){
  let at=windowStart;
  const gaps=[];
  for(const x of rows.filter(x=>x.busy!==false).sort(order)){
    const start=minute(x.time),end=start+x.minutes;
    if(start>at&&at<windowEnd)gaps.push({start:at,end:Math.min(start,windowEnd)});
    at=Math.max(at,end);
  }
  if(at<windowEnd)gaps.push({start:at,end:windowEnd});
  return {gaps,...measureDay(rows)};
}
export function weekLoads(s,v){
  const first=monday(v.date),ctx=calendar(s,v);
  // A deadline is a reminder, not a second booking. Check all dates, including
  // the days just outside the selected week, before falling back to it.
  const booked=new Set(s.activeSlots.map(x=>x.target));
  const plans=s.commitments.filter(c=>c.active&&c.unit==='day');
  const assigned=new Set(plans.map(c=>c.target));
  const delivered=v.weekly?.first===first?v.weekly.delivered:null;
  return Array.from({length:7},(_,index)=>{
    const day=shift(first,index),rows=dayRows(ctx,day);
    const targets=new Set(plans.filter(c=>c.first===day).map(c=>c.target));
    for(const row of rows)if(!row.google)targets.add(row.target);
    for(const t of s.byKind.task)if(t.due===day&&active(t)&&!booked.has(t.id)&&!assigned.has(t.id))targets.add(t.id);
    if(delivered){
      for(const x of delivered)if(x.day===day)targets.add(x.id);
    }else if(v.daily?.first===day)for(const id of v.daily.actual)targets.add(id);
    const tasks=[...targets].map(id=>s.map.get(id)).filter(t=>available(t)&&t.kind==='task'&&t.state!=='cancelled');
    const untimed=tasks.filter(t=>!booked.has(t.id)&&active(t)).reduce((n,t)=>n+estimate(t),0);
    const {gaps,busy,overlap}=dayIntervals(rows);
    return {day,rows,gaps,busy,overlap,tasks,untimed,total:busy+untimed};
  });
}
function model(s,v){
  const prefs=pref(s,settingsKey,{});
  const st=v.weekHome??={day:v.date,tab:'pending',project:'',pick:'',section:'tasks',
    wide:!!prefs.wide,readable:!!prefs.readable,expanded:new Set(),undo:null};
  if(st.day!==v.date)Object.assign(st,{day:v.date,pick:'',tab:'pending',section:'tasks'});
  const tasks=opening(s,v),load=weekLoads(s,v),today=load.find(x=>x.day===v.date);
  const projects=manualOrder(s,'projects',s.byKind.project.filter(p=>available(p)&&active(p)),v);
  if(st.project&&st.project!=='none'&&!projects.some(p=>p.id===st.project))st.project='';
  const matches=t=>available(t)&&t.kind==='task'&&(!st.project||t.parent===st.project||st.project==='none'&&!projectOf(s,t));
  const groups={pending:tasks.open.filter(matches),done:tasks.done.filter(matches),late:tasks.late.filter(matches)};
  const timed=new Map();
  for(const x of today.rows)if(!x.google&&!timed.has(x.target))timed.set(x.target,x);
  const selected=s.map.get(st.pick);
  if(!canArrange(selected)||timed.has(st.pick))st.pick='';
  const colors=new Map(projects.map((p,i)=>[p.id,tones[i%tones.length]]));
  const color=t=>colors.get(t?.kind==='project'?t.id:t?.parent)||'#4776b5';
  const safe=key=>s.byKind[key].filter(t=>available(t)&&active(t));
  const lists={
    tasks:sortDeskTasks(s,v,manualOrder(s,'tasks',groups[st.tab],v)),
    projects:projects.filter(p=>!st.project||p.id===st.project),
    notes:manualOrder(s,'notes',s.items.filter(x=>available(x)&&['note','life'].includes(x.kind)),v),
    books:manualOrder(s,'books',safe('book').sort((a,b)=>Number(b.state==='reading')-Number(a.state==='reading')),v),
    feedback:manualOrder(s,'feedback',safe('feedback').sort((a,b)=>(a.details.checkOn||'z').localeCompare(b.details.checkOn||'z')),v)
  };
  return {s,v,st,groups,lists,projects,load,today,selected:st.pick?selected:null,timed,color,tasks,matches};
}
function header(m){
  const {v,s,st}=m,now=v.date===s.today;
  return `<header class="wh-header"><h1>${now?'今天':fmt(v.date)}</h1>
   <span>${now?fmt(v.date)+'，':''}星期${week(v.date).slice(1)}</span>
   ${action('prev','',art('chevron',15),'wh-icon wh-prev','前一天')+action('next','',art('chevron',15),'wh-icon','后一天')}
   ${now?'':action('today','home','今天','wh-link','回今天')}
   <div class="wh-tools">
     ${control('settings','',art('settings',16),'wh-icon','显示设置')}
     ${action('create','task',art('plus',16)+'<span>添加任务</span>','wh-add','添加任务')}
   </div>
  </header><div class="wh-strip" role="group" aria-label="每周任务量与预计时长">${m.load.map(x=>{
    const pct=n=>100*n/Math.max(480,x.total);
    const tip=`${fmt(x.day)} ${week(x.day)}，${x.tasks.length} 项任务，已排 ${span(x.busy)}，未排任务预计 ${span(x.untimed)}`;
    return action('date',x.day,`<span>${week(x.day)} <b>${+x.day.slice(-2)}</b></span>
      <i aria-hidden="true"><i style="width:${pct(x.busy)}%"></i><i style="width:${pct(x.untimed)}%"></i></i>
      <small>${x.tasks.length}项<span>${compact(x.total)}</span></small>`,'wh-day',tip,pressed(x.day===v.date));
  }).join('')}</div>
  <div class="wh-switch">${[['tasks','任务'],['agenda','日程'],['projects','项目'],['feedback','反馈'],['notes','笔记'],['books','阅读']].map(([k,label])=>control('section',k,label,'','',pressed(st.section===k)+` data-mobile-box="${k}" draggable="true"`)).join('')}</div>`;
}
function taskLine(m,t){
  const p=projectOf(m.s,t),slot=m.timed.get(t.id),done=t.state==='done',flags=flagsOf(t);
  const busy=m.s.busy?.target===t.id;
  const mark=(flags.important?`<i role="img" aria-label="重要">${art('flag',12)}</i>`:'')+
    (flags.urgent?`<i class="wh-flash" role="img" aria-label="紧急">${art('bolt',13)}</i>`:'');
  return `<div class="wh-task ${done?'wh-done':''} ${t.id===m.st.pick?'wh-picked':''}" data-item="${t.id}" data-desk-row="${t.id}"
    ${canArrange(t)&&!busy?`data-desk-task="${t.id}"`:''} ${tone(m.color(t))}>
    ${rowGrip}${control('check',t.id,`<i>${done?art('check',11):''}</i>`,'wh-check'+(t.state==='doing'?' wh-started':''),t.title,`role="checkbox" aria-checked="${done}"`)}
    ${action('taskdialog',t.id,cut(t.title)+mark,'wh-task-title',t.title+(t.due?'，截止 '+fmt(t.due):''))}
    ${p?action('peek',p.id,'<i></i>'+cut(p.title.split(' · ').at(-1)),'wh-owner',p.title):'<small class="wh-owner">独立任务</small>'}
    ${action('stage-picker',t.id,h(stageLabel(t)),'wh-stage','切换任务状态，当前'+stageLabel(t),'aria-haspopup="menu"')}
    ${done?`<small class="wh-place">${slot?.time||compact(t.details.estimate||0)}</small>`:
      control(slot?'slot':'pick',slot?.id||t.id,art(slot?'clock':'plus',13)+(slot?.time||estimate(t)+'分'),
        'wh-place'+(slot?' wh-timed':''),(slot?'调整':'安排')+'「'+t.title+'」',slot?'':pressed(m.st.pick===t.id))}
    <span class="wh-row-tools">
      ${active(t)?action('timer',t.id,art(busy?'stop':'play',15),'wh-icon'+(busy?' wh-busy':''),(busy?'结束专注':'开始专注')+' · '+t.title):''}
      ${control('more',t.id,art('more',15),'wh-icon','更多操作，'+t.title)}
    </span>
  </div>`;
}
function tasksPane(m){
  const {st,groups}=m;
  const labels={pending:'待办',done:'已完成',late:'逾期'};
  const chosen=[...m.tasks.chosen].filter(id=>available(m.s.map.get(id)));
  const completed=new Set(m.tasks.done.filter(available).map(t=>t.id));
  const n=chosen.filter(id=>completed.has(id)).length;
  return `<section class="wh-tasks" data-box="tasks" data-desk-list="tasks">
    <div class="wh-tabs">${Object.entries(labels).map(([k,text])=>control('tab',k,text+badge(groups[k].length),'','',`aria-label="${text} ${groups[k].length}" ${pressed(st.tab===k)} ${st.tab===k?grab('tasks'):''}`)).join('')}
      ${deskSortControl(m.s,m.v)}${control('filter','',art('settings',14)+(st.project?'已筛选':'筛选'),'wh-link','筛选项目',pressed(!!st.project))}</div>
    ${st.project?control('reset','',cut(m.s.map.get(st.project)?.title||'独立任务')+art('plus',14),'wh-clear','清除筛选'):''}
    ${m.lists.tasks.map(t=>taskLine(m,t)).join('')||empty('这一组没有任务。')}
    <div class="wh-summary">${action('plan',m.v.date,art('today',15)+'日计划 '+n+'/'+chosen.length,'wh-link','调整当日日计划')}
      ${meter(n,chosen.length)}${jump('tasks','全部任务')}</div>
  </section>`;
}
function upcoming(m,p){
  const data=facts(m.s,p),pct=data.total?Math.round(100*data.done/data.total)+'%':'—';
  const symbol=['folder','book','bolt','chart','notes','records'][m.projects.indexOf(p)%6];
  return `<div class="wh-project" data-desk-row="${p.id}" ${tone(m.color(p))}>
    ${action('peek',p.id,`<i>${art(symbol,15)}</i>`+cut(p.title.split(' · ').at(-1)),'wh-project-title',p.title)}
    ${action(data.next?'taskdialog':'nextstep',data.next?.id||p.id,art('arrow',12)+cut(data.nextText||'选择下一步'),'wh-next','下一步，'+(data.nextText||'未指定'))}
    ${action('peek',p.id,pct+meter(data.done,data.total),'wh-progress',`${p.title}，已完成 ${data.done} / ${data.total}`)}
  </div>`;
}
function section(m,key){
  const [label,path,link,n]=({projects:['项目进度','projects','查看全部',8],notes:['最近记录','records/cards','卡片工作区',5],
    feedback:['未结反馈','feedback','收件箱',6],books:['继续阅读','records','书架',4]})[key];
  const rows=m.lists[key],expanded=m.st.expanded.has(key);
  return `<section class="wh-${key}" data-box="${key}" data-desk-list="${key}"><div class="wh-title"><h2>${handle(key,label+badge(rows.length))}</h2>
    ${rows.length>n?control('expand',key,expanded?'收起':'另 '+(rows.length-n)+' 项','wh-link'):''}
    ${jump(path,link)}</div>
    ${rows.slice(0,expanded?rows.length:n).map((i,k)=>{
      if(key==='projects')return upcoming(m,i);
      const info=i.details,desc=key==='notes'?fmt(info.on):key==='books'?`${info.position||0} / ${info.pages||'—'} ${info.unit||'页'}`:names[i.state];
      const symbol=key==='feedback'?h((info.from||'反')[0]):art(key==='notes'?'note':'book',15);
      return `<div class="wh-resource" data-desk-row="${i.id}" ${tone(tones[(k+3)%tones.length])}>
        ${action('peek',i.id,`<i>${symbol}</i>`+cut(i.title)+`<small>${h(desc)}</small>`,'wh-resource-title',i.title)}
        ${key==='notes'?jump('item/'+i.id,'打开'):action(key==='books'?'read':'decide',i.id,art(key==='books'?'plus':'chevron',14),'wh-icon',(key==='books'?'记录阅读，':'处理反馈，')+i.title)}
      </div>`;
    }).join('')||empty('暂无'+label+'。')}</section>`;
}
function event(m,x,focusing){
  const item=m.s.map.get(x.target),google=x.google;
  const name=google?m.v.gShowTitle?x.title:'Google 日历':item.title;
  const end=clock(minute(x.time)+x.minutes),title=x.allDay?'全天':x.time+' 至 '+end;
  const detail=focusing?'专注中 <span class="timer-time"></span>':google?'只读':end;
  const body=`${google?art('lock',12):item.state==='done'?art('check',12):''}${cut(name)}<small>${detail}</small>`;
  const locked=!google&&!canArrange(item);
  return `<div class="wh-event ${item?.state==='done'?'wh-past':''}" ${tone(m.color(item))}
    ${focusing?'data-live-focus':''} ${google?`data-google-readonly data-desk-locked="${x.time}"`:`data-desk-slot="${h(x.id)}"`}>
    <time>${x.allDay?'全天':x.time}</time>
    ${google?`<a class="wh-block" href="#calendar/planner" title="${title}　Google 只读">${body}</a>`:
      locked?action(item.kind==='task'?'taskdialog':'peek',item.id,body,'wh-block',title+'　'+name):
      control('slot',x.id,body,'wh-block',title+'　'+name)}
  </div>`;
}
function agendaPane(m){
  const {today,selected,s,st,v}=m;
  const want=selected?estimate(selected):0;
  const fit=g=>g.end-g.start>=want;
  const busy=v.date===s.today?s.map.get(s.busy?.target):null;
  const running=available(busy)?today.rows.filter(x=>!x.google&&x.target===busy.id):[];
  let bound=running[0];
  if(running.length>1){
    const now=minute(new Intl.DateTimeFormat('en-GB',{timeZone:s.zone,hourCycle:'h23',hour:'2-digit',minute:'2-digit'}).format());
    bound=running.find(x=>minute(x.time)<=now&&now<minute(x.time)+x.minutes)||bound;
  }
  const lines=today.rows.map(x=>({at:minute(x.time),body:event(m,x,x===bound)}));
  for(const g of today.gaps){
    const length=g.end-g.start;
    if(!selected&&length<30)continue;
    const hint=clock(g.start)+' 至 '+clock(g.end)+'，空档 '+span(length);
    const body=`<time>${clock(g.start)}</time><span>${art('plus',13)}${want&&fit(g)?'可排 ':''}空档 ${span(length)}</span>`;
    lines.push({at:g.start,body:control('gap',clock(g.start),body,'wh-gap'+(want&&fit(g)?' wh-fit':''),hint,
      `data-desk-time="${clock(g.start)}" data-until="${g.end}" ${fit(g)?'':'disabled'}`)});
  }
  return `<section class="wh-agenda" data-box="agenda">
    <div class="wh-title"><h2>${handle('agenda','日程'+badge(today.rows.length))}</h2>
      <small>已排 ${span(today.busy)}</small>
      <a href="#calendar/planner" class="wh-icon" aria-label="查看周日历" title="查看周日历">${art('top',14)}</a></div>
    ${today.overlap?`<p class="wh-warning">重叠 ${span(today.overlap)}，占用按实际时间计算。</p>`:''}
    ${v.google?.mode==='failed'?'<p class="wh-warning">Google 日历读取失败，仅显示本机时段。</p>':''}
    ${st.undo?.version===s.version?control('undo','',art('repeat',14)+st.undo.label,'wh-link wh-undo'):''}
    ${available(busy)&&!bound?action('timer',busy.id,art('timer',14)+'临时专注'+cut(busy.title)+'<span class="timer-time"></span>','wh-live','结束专注，'+busy.title,'data-live-focus data-temporary'):''}
    ${selected?`<div class="wh-tip"><span>${h(selected.title)}　${want} 分钟</span>${control('cancel','','取消','wh-link')}</div>
      ${today.gaps.some(fit)?'':control('manual',selected.id,'无合适空档，手动选时','wh-link')}`:''}
    <div data-desk-agenda="${v.date}">${lines.sort((a,b)=>a.at-b.at).map(x=>x.body).join('')}</div>
  </section>`;
}
export function weekHome(s,v){
  const m=model(s,v),st=m.st;
  return `<div class="week-home ${st.wide?'wh-wide':''} ${st.readable?'wh-readable':''}">
    ${header(m)}
    <div class="wh-columns" data-tv-sections data-section-id="${st.section}">
      <div class="wh-left">${tasksPane(m)+section(m,'projects')+section(m,'notes')}</div>
      <div class="wh-right">${agendaPane(m)+section(m,'feedback')+section(m,'books')}</div>
    </div>
  </div>`;
}

function guard(app,m){
  if(app.v!==m.v||app.s.version!==m.s.version||app.s.workspace!==m.s.workspace)
    throw Error('工作区已有更新，请重新查看日程后安排。');
}
function saveUndo(m,out,command,label){
  m.st.pick='';
  m.st.undo={version:out.version,command,label};
}
function confirmSlot(ctx,candidate,original=null){
  const result=inspectSlot(ctx,candidate,original);
  if(result.error)throw Error(result.error);
  if(result.unchanged)throw Error('请调整日期、时间或时长。');
  if(result.overlaps.length){
    const x=result.overlaps[0].slot;
    throw Error('与 '+x.time+' 至 '+clock(minute(x.time)+x.minutes)+' 的'+(x.google?' Google 日历':'本机日程')+'重叠，请另选时间。');
  }
  return result;
}
function coverage(ctx,v,day){
  const calendar=ctx.plannerCalendar;
  if(v.google?.mode==='loading'||v.google?.mode==='failed'||calendar&&(day<calendar.start||day>=calendar.end))
    return '该日期仅检查本地安排，Google 日历未覆盖。';
  return '';
}
function placement(app,m,{item=null,slot=null,time='',until=null}={}){
  const {s,v,today}=m;
  const editing=!!slot;
  const pool=manualOrder(s,'tasks',s.byKind.task.filter(t=>canArrange(t)&&!m.timed.has(t.id)&&m.matches(t)),v);
  const limit=until===null?1440:until-minute(time);
  const candidate=item||pool.find(t=>m.lists.tasks.includes(t)&&estimate(t)<=limit)||pool.find(t=>estimate(t)<=limit);
  const choices=pool.map(t=>option(t.id,t.title+'（'+estimate(t)+' 分钟）',candidate?.id)).join('');
  const selected=item?.id||candidate?.id||'new';
  const len=slot?.minutes||estimate(candidate);
  const day=slot?.day||v.date;
  const start=slot?.time||time||suggestSlot(today.rows,day,len,windowStart,windowEnd)||'';
  const formHtml=`<div class="wh-dialog">
    ${slot?`<small>原时段　${slot.day}　${slot.time} 至 ${clock(minute(slot.time)+slot.minutes)}</small>`:''}
    ${time&&until?`<small>${fmt(day)}　${time} 至 ${clock(until)} 可用</small>`:''}
    ${item?`<b>${h(item.title)}</b>`:`<label>选择任务<select name="target">${choices}${option('new','新建任务',selected)}</select></label>
      <div class="wh-new"><label>任务名称<input name="title" maxlength="240" placeholder="写下要做的事…" autocomplete="off"></label>
      <label>所属项目<select name="project">${option('','独立任务',m.st.project)+m.projects.map(p=>option(p.id,p.title,m.st.project)).join('')}</select></label></div>`}
    <div class="wh-fields">
      <label>日期<input name="day" type="date" value="${day}" required></label>
      <label>开始时间<input name="time" type="time" value="${start}" required></label>
      <label>分钟<input name="minutes" type="number" min="1" max="1440" value="${candidate?len:Math.min(30,limit)}" required></label>
    </div>
    <div class="wh-preview" role="status"></div>
    ${editing?control('remove',slot.id,'取消时段','wh-remove'):''}
  </div>`;
  app.editor.show(editing?'调整日程':'安排时间',formHtml,async(values,fd,form)=>{
    guard(app,m);
    const target=item?.id||values.target,newTask=target==='new';
    const plan={day:values.day,time:values.time,minutes:Number(values.minutes),target};
    const ctx=calendar(app.s,v);
    confirmSlot(ctx,plan,slot);
    if(newTask&&!values.title.trim())throw Error('请填写任务名称。');
    const commands=newTask?[
      {op:'create',kind:'task',title:values.title.trim(),parent:values.project||null,details:{estimate:plan.minutes}},
      {op:'commit',id:'$0',day:plan.day,unit:'day'},
      {op:'slot',...plan,target:'$0'}
    ]:[slotCommand(ctx,plan,slot)];
    const before=coverage(ctx,v,plan.day);
    const preview=await app.api('/preview','POST',{base:s.version,actions:commands});
    guard(app,m);
    if(!form.isConnected||!form.closest('dialog[open]'))return false;
    const fresh=Object.fromEntries(new FormData(form));
    if(Object.keys(values).some(k=>values[k]!==fresh[k]))throw Error('输入已更改，请核对新时段后再确认。');
    if(coverage(calendar(app.s,v),v,plan.day)!==before)throw Error('日历读取范围发生变化，请核对后再安排。');
    confirmSlot(calendar(app.s,v),plan,slot);
    const out=await app.execute(commands,preview.version);
    const written=out.result.at(-1),identity={op:'slot',id:written.id,rev:written.rev};
    saveUndo(m,out,slot?{...identity,day:slot.day,time:slot.time,minutes:slot.minutes}:{...identity,remove:true},
      newTask?'撤销时段并保留新任务':'撤销排期');
    if(app.v===v){
      m.st.section='agenda';
      if(v.date!==plan.day){v.date=plan.day;await app.refresh()}else app.render();
      app.toast('已安排 '+plan.day+' '+plan.time+' 至 '+clock(minute(plan.time)+plan.minutes));
    }
  },'确认排期');
  const form=document.querySelector('#editor'),fields=form.elements;
  const getPlan=()=>({target:item?.id||fields.namedItem('target')?.value,day:fields.day.value,time:fields.time.value,minutes:fields.minutes.valueAsNumber});
  const output=form.querySelector('.wh-preview');
  function draw(){
    const plan=getPlan(),newTask=plan.target==='new',ctx=calendar(s,v),current=s.map.get(plan.target);
    renderSchedulePicker(fields.time,output,{
      slots:(ctx.plannerCalendar?.busy||ctx.activeSlots).filter(x=>x.day===plan.day&&x.id!==slot?.id),
      minutes:plan.minutes,from:windowStart,until:windowEnd,
      omit:slot?.day===plan.day&&slot.minutes===plan.minutes?slot.time:null
    });
    if(!item){
      form.querySelector('.wh-new').hidden=!newTask;
      fields.namedItem('title').required=newTask;
    }
    const submit=form.querySelector('[type=submit]');
    try{
      const info=confirmSlot(ctx,plan,slot),warning=coverage(ctx,v,plan.day);
      const note=newTask?'同时创建任务并加入所选日计划。':current?.due?'截止日仍为 '+current.due+'，原有承诺保留。':'只调整日程，原有承诺保留。';
      output.innerHTML=`<b>${h(plan.day)}　${plan.time} 至 ${clock(minute(plan.time)+plan.minutes)}</b>
        <p>全天已排 ${span(info.after.busy)}。${h(note)}</p>${warning?`<p class="wh-warning">${warning}</p>`:''}`;
      submit.disabled=false;
    }catch(err){
      const alt=suggestSlot(ctx.plannerCalendar?.busy||ctx.activeSlots,plan.day,plan.minutes,windowStart,windowEnd,slot?.id);
      output.innerHTML=`<p class="wh-warning">${h(err.message)}</p>${alt&&alt!==plan.time?control('fit',alt,'改用 '+alt+' 的空档'):''}`;
      submit.disabled=true;
    }
  }
  form.oninput=e=>{
    if(e.target.name==='target')fields.minutes.value=e.target.value==='new'?Math.min(30,limit):estimate(s.map.get(e.target.value));
    draw();
  };
  form.querySelector('.wh-dialog').onclick=e=>{
    const b=e.target.closest('[data-week]');if(!b)return;
    if(b.dataset.week==='fit'){fields.time.value=b.dataset.id;draw()}
    if(b.dataset.week==='remove'){
      app.editor.confirm('取消时段',`<p>${h(item.title)}　${slot.day}　${slot.time} 至 ${clock(minute(slot.time)+slot.minutes)}</p>
        <small>保留原任务、日周计划和期限。</small>`,async()=>{
        guard(app,m);
        const out=await app.execute([{op:'slot',id:slot.id,rev:slot.rev,remove:true}],s.version);
        saveUndo(m,out,{op:'slot',target:slot.target,day:slot.day,time:slot.time,minutes:slot.minutes},'恢复原时段');
        if(app.v===v)app.render();
      },'确认取消时段');
    }
  };
  draw();
}
function filter(app,m){
  app.editor.show('筛选项目',`<div class="wh-dialog"><label>所属项目<select name="project">
    ${option('','所有项目',m.st.project)+option('none','独立任务',m.st.project)+m.projects.map(p=>option(p.id,p.title,m.st.project)).join('')}
    </select></label><small>筛选任务和项目，日程保留其他项目的占用。</small></div>`,values=>{
      Object.assign(m.st,{project:values.project,pick:'',tab:'pending'});app.render();
    },'应用筛选');
}
function options(app,m){
  app.editor.show('显示设置',`<div class="wh-dialog">
    <label class="checklabel"><input type="checkbox" name="readable" ${m.st.readable?'checked':''}>舒展行距</label>
    <label class="checklabel"><input type="checkbox" name="wide" ${m.st.wide?'checked':''}>加宽日程</label>
    <p>周条以 8 小时为参考。深色表示已排时段，重叠只计算一次。浅色表示日计划中未排时段的任务，未填时长按 30 分钟估算。没有日计划和时段的任务才计入到期日。</p>
    <p>空档按 08:00 至 21:00 查找。点任务右侧的预计时长，查看能容纳这项任务的空档。</p>
    <small>拖动分区标题，或用 Alt 加方向键调整位置。窄窗的标签顺序单独保存。</small>${resetButton}
    </div>`,o=>{
      const settings={wide:!!o.wide,readable:!!o.readable};writePref(m.s,settingsKey,settings);Object.assign(m.st,settings);app.render();
    },'应用');
  wireReset(app);
}
function more(app,m,t){
  const running=m.s.busy?.target===t.id;
  app.editor.show('任务操作',`<div class="wh-dialog wh-actions"><b>${h(t.title)}</b>
    ${action('taskdialog',t.id,art('peek',15)+'任务详情')}
    ${active(t)?action('timer',t.id,art(running?'stop':'play',15)+(running?'结束专注':'开始专注')):''}
    ${active(t)?action('schedule',t.id,art('calendar',15)+'加入日程'):''}
    ${active(t)&&projectOf(m.s,t)&&!m.tasks.next.has(t.id)?action('setnext',t.id,art('goal',15)+'设为下一步'):''}
    ${action('edit',t.id,art('pencil',15)+'编辑任务')}
    ${control('trash',t.id,art('repeat',15)+'移到回收站','wh-warning')}</div>`);
  const area=document.querySelector('#editor .wh-actions');
  area.onclick=e=>{
    const btn=e.target.closest('button');if(!btn)return;
    if(app.s.version!==m.s.version){e.stopPropagation();area.closest('dialog').close();app.toast('工作区已更新，请重新选择任务。');return}
    if(btn.dataset.do==='timer'&&!running)area.closest('dialog').close();
    if(btn.dataset.week==='trash'){area.closest('dialog').close();app.trashTask(t.id)}
  };
}
export function bindWeekHome(app,desk){
  const root=desk.querySelector('.week-home');if(!root)return;
  bindSections(app,root);
  const m=model(app.s,app.v),st=m.st;
  root.onclick=async e=>{
    const b=e.target.closest('[data-week]');if(!b)return;
    const {week:cmd,id}=b.dataset,item=m.s.map.get(id);
    try{
      guard(app,m);
      switch(cmd){
        case 'tab':st.tab=id;st.pick='';break;
        case 'section':st.section=id;break;
        case 'settings':return options(app,m);
        case 'filter':return filter(app,m);
        case 'reset':st.project='';break;
        case 'expand':st.expanded.has(id)?st.expanded.delete(id):st.expanded.add(id);break;
        case 'more':return more(app,m,item);
        case 'check':await changeStage(app,item,active(item)?'done':'open',m.s.version);return;
        case 'pick':
          st.pick=st.pick===id?'':id;st.section=st.pick?'agenda':'tasks';break;
        case 'cancel':st.pick='';st.section='tasks';break;
        case 'slot':{
          const slot=m.s.activeSlots.find(x=>x.id===id);
          if(slot)placement(app,m,{item:m.s.map.get(slot.target),slot});
          return;
        }
        case 'manual':return placement(app,m,{item});
        case 'gap':return placement(app,m,{item:m.selected,time:id,until:Number(b.dataset.until)});
        case 'undo':{
          const record=st.undo;
          if(!record||record.version!==app.s.version)throw Error('时段已有变化，请到日历查看当前安排。');
          const a=record.command;
          if(!a.remove)confirmSlot(calendar(m.s,m.v),a,a.id?m.s.slots.find(x=>x.id===a.id):null);
          await app.execute([a],record.version);
          st.undo=null;app.toast('已撤销时段变更');return;
        }
      }
      app.render();
      const updated=desk.querySelector('.week-home');
      if(cmd==='pick'&&st.pick)updated.querySelector('.wh-tip')?.scrollIntoView({block:'nearest'});
      updated.querySelector(`[data-week="${cmd}"][data-id="${CSS.escape(id)}"]`)?.focus({preventScroll:true});
    }catch(error){
      if(error.code===409)await app.refresh().catch(()=>{});
      app.toast(error.message);
    }
  };
}
