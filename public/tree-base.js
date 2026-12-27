import {art} from './icons.js';
import {makeDesk,countsForProgress} from './dense.js';
import {ordered,sortControl,bindArrange,resetLayout} from './tree-arrange.js';
import {assignTask,canWork,clock,conflictAt,daySlots,h,linkedTask,minute as mins,prepareDrop,primarySlot,reopenConflict,slotCommand} from './tree-planner.js';
import {previewStages,applyStage,stageChoices} from './preview-stage.js';
import {openPreviewTheme} from './preview-theme.js';
export {focusButton} from './tree-focus.js';
export {art,canWork,clock,h,mins};
export const d=makeDesk(), desk=document.getElementById('desk'), panel=document.getElementById('panel');
const message=document.getElementById('message');
const embedded=window.self!==window.top;
export const s={day:d.today,view:'open',selected:'t1',rail:true,reading:true,feedback:true,notes:true,slotLabels:true};
export const task=id=>d.tasks.find(t=>t.id===id);
export const proj=id=>d.project(id);
export const entries=id=>d.tasks.filter(t=>t.projectId===id&&countsForProgress(t));
export const shift=(date,n)=>new Date(Date.parse(date)+n*864e5).toISOString().slice(0,10);
export const weekday=date=>'日一二三四五六'[new Date(date).getUTCDay()];
export const md=date=>date?date.slice(5).replace('-','/'):'';
export const dateText=date=>date?`${+date.slice(5,7)}月${+date.slice(-2)}日`:'未安排';
export const relative=date=>date===d.today?'今天':date===shift(d.today,1)?'明天':md(date);
export const due=t=>t.due&&canWork(t)&&t.due<d.today;
export const pct=p=>p.total?Math.round(100*p.done/p.total):0;
export const groupNames={open:'待办',done:'已完成',late:'逾期',all:'全部'};
export function rows(key=s.view){
  return ordered(d,d.tasks.filter(t=>key==='all'||(key==='open'?canWork(t)&&t.date===s.day:key==='late'?due(t):t.done&&(t.completedOn||t.date)===s.day)));
}
export const slots=(day=s.day)=>daySlots(d,day).sort((a,b)=>a.start.localeCompare(b.start));
export const pending=()=>d.feedback.filter(f=>f.status==='待处理');
export const number=n=>`<i class="number">${n}</i>`;
export const dot='<i class="flag-dot"></i>';
export const meter=p=>`<span class="meter" aria-hidden="true"><i style="width:${pct(p)}%"></i></span>`;
const tint=['#7963ca','#25856d','#bc762d','#4178bd','#b85f81','#4b77a0','#897441','#4d8468','#9772c1','#278a96','#bd7754','#716e9e'];
export function tone(id){
  const color=tint[Number(id?.slice(1))-1]||'#4178bd';
  return `--tone:${color};--bg:color-mix(in srgb,${color} 11%,white);--strong:color-mix(in srgb,${color} 78%,#0b1020)`;
}
export const tag=(label,cmd,cls='link',attrs='')=>`<button type="button" data-cmd="${cmd}" class="${cls}" ${attrs}>${label}</button>`;
export const ic=(key,name,cmd,cls='',size=15)=>tag(art(key,size),cmd,'ic '+cls,`aria-label="${h(name)}" title="${h(name)}"`);
const closed=t=>t.done||t.state==='已取消';
export const tick=t=>tag(`<span>${t.done?art('check',11):t.state==='已取消'?'×':''}</span>`,'tick:'+t.id,'tick',
  `role="checkbox" aria-label="${closed(t)?'重新打开':'完成'}${h(t.title)}" aria-checked="${t.done}"`);
export const link=(label,cmd)=>tag(h(label)+art('chevron',13),cmd);
export const heading=(label,n,control='')=>`<div class="heading"><h2>${label}${n==null?'':number(n)}</h2>${control}</div>`;
export const empty=text=>`<p class="empty">${h(text)}</p>`;
export const list=(label,cmd,detail='',glyph='')=>tag(`${glyph?art(glyph,15):''}<span><b>${h(label)}</b>${detail?`<small>${h(detail)}</small>`:''}</span>${art('chevron',14)}`,cmd,'list-link');
export const choices=(values,current)=>values.map(([id,name])=>`<option value="${h(id)}" ${String(id)===String(current)?'selected':''}>${h(name)}</option>`).join('');
export const projectOptions=id=>choices(d.projects.map(p=>[p.id,p.title]),id);
export const formEnd=label=>`<p class="error" role="alert"></p><footer>${tag('取消','close','plain')}<button type="submit" class="save">${h(label)}</button></footer>`;
export const onError=(form,text)=>{const box=form.querySelector('.error');box.textContent=text;box.scrollIntoView({block:'nearest'})};
export const selectedProject=()=>proj(task(s.selected)?.projectId||s.selected);
export function filters(extra=''){
  return `<div class="perspectives"><div class="pills" role="group" aria-label="任务范围">${Object.entries(groupNames).map(([k,v])=>tag(v+number(rows(k).length),'view:'+k,'inline',`aria-pressed="${s.view===k}"`)).join('')}</div><div class="inline adj">${sortControl(hooks.name==='任务表格')}${extra}</div></div>`;
}
export function modal(title,body,submit){
  panel.innerHTML=`<div class="row cap"><h2 id="cap">${h(title)}</h2>${ic('plus','关闭','close','close',19)}</div><article>${body}</article>`;
  const form=panel.querySelector('form');
  if(form&&submit)form.onsubmit=e=>{e.preventDefault();submit(Object.fromEntries(new FormData(form)),form)};
  if(!panel.open)panel.showModal();
  panel.scrollTop=0;
  (panel.querySelector('[autofocus]')||panel.querySelector('.close')).focus({preventScroll:true});
}
let timer,hooks,fromShortcut=false;
export function tell(text,restore){
  clearTimeout(timer);message.textContent=text;
  if(restore){
    const button=document.createElement('button');
    button.textContent='撤销';button.type='button';
    button.onclick=()=>{restore();tell('已撤销排期')};
    message.append(button);
  }
  timer=setTimeout(()=>message.textContent='',restore?5000:2400);
}
function arrangeContext(){
  return {d,day:s.day,render:redraw,sorted:hooks.sorted,allowTask:!hooks.locked?.(),
    convert:f=>edit(null,f.projectId,f),notice:tell,
    jump(date,t){
      if(t)return reveal(t);
      s.day=date;finish('');
    }};
}
export function redraw(cmd=''){
  const y=window.scrollY,railY=desk.querySelector('.rail')?.scrollTop||0;
  desk.className=embedded||!s.rail?'folded':'';
  desk.innerHTML=`${embedded?'':`<aside class="rail"><div class="brand"><i>${art('supervise',17)}</i>日常工作台</div>${tag(art('plus',15)+'快速记录','add','capture')}${navigation()}<div class="inline sample">示例工作区${art('lock',13)}</div></aside>`}
  <div class="bodypane">${header()}<main id="content" class="home" tabindex="-1">${dateBand()}
    <div class="columns"><section class="primary-pane" aria-label="${hooks.name}">${hooks.main()}</section>
      <aside class="right" aria-label="今日概览">${side()}</aside></div></main></div>`;
  if(!embedded)desk.querySelector('.rail').scrollTop=railY;
  bindArrange(desk,arrangeContext());
  window.scrollTo(0,y);
  if(cmd)desk.querySelector(`[data-cmd="${cmd}"]`)?.focus({preventScroll:true});
  hooks.ready?.();
}
export function finish(text,cmd=''){
  if(panel.open)panel.close();
  redraw(cmd);if(text)tell(text);
}
function navigation(){
  const nav=(text,glyph,cmd,total,pressed)=>tag(art(glyph,16)+`<span class="cut">${h(text)}</span>${total!=null?`<small>${total}</small>`:''}`,cmd,'',pressed?'aria-pressed="true"':'');
  return `<nav class="navs" aria-label="工作区"><h3>工作</h3>
    ${nav('今天','home','home',null,true)}
    ${nav('任务','jobs','tasks',d.tasks.filter(canWork).length)}
    ${nav('计划与日历','calendar','schedule')}
    ${nav('项目','folder','projects',d.projects.length)}
    ${nav('目标与规划','goal','goals')}
    <h3>收集与回顾</h3>
    ${nav('阅读与记录','records','books')}
    ${nav('反馈','feedback','inbox',pending().length)}
    ${nav('复盘','review','report')}
    <h3>项目快捷入口</h3>
    ${d.projects.map(p=>tag(`<span style="${tone(p.id)}">${dot}</span><span class="cut">${h(p.title)}</span><small>${p.total-p.done}</small>`,'project:'+p.id,'',`title="${h(p.title)}"`)).join('')}</nav>`;
}
function header(){
  return `<div class="bar">${ic('menu','导航','menu','menu-toggle',17)}
   <div class="crumb">今天<small>${hooks.name}</small></div>
   <div class="jumps">${[['工作台','home'],['任务','quick-tasks'],['项目','projects'],['日历','schedule'],['笔记','notes']].map(([a,c])=>tag(a,c,'',c==='home'?'aria-current="page"':'aria-haspopup="dialog"')).join('')}</div>
   ${tag(art('search',15)+'<span>搜索任务、项目或资料</span><kbd>Ctrl K</kbd>','search','finder','aria-label="搜索任务、项目或资料" aria-keyshortcuts="Control+K Meta+K"')}
   ${tag(art('sparkles',16)+'<span>工作台助手</span>','ai','assistant','aria-label="工作台助手"')}</div>`;
}
function dateBand(){
  const first=shift(s.day,-((new Date(s.day).getUTCDay()+6)%7)),now=s.day===d.today;
  return `<header class="head row"><div class="date inline">
    <h1>${now?'今天':dateText(s.day)}</h1>
    <small>${now?dateText(s.day):''}<span class="weekday">${now?'，':''}星期${weekday(s.day)}</span></small>
    <div class="move inline">${ic('chevron','前一天','day:'+shift(s.day,-1),'prev',14)}${ic('chevron','后一天','day:'+shift(s.day,1),'',14)}${now?'':tag('今天','home')}</div></div>
    <div class="actions inline">${ic('settings','显示设置','layout')+ic('theme','本模板外观','style','appearance')+tag(art('plus',15)+'添加任务','add','primary')}</div>
    </header><div class="week" role="group" aria-label="本周计划">
    ${Array.from({length:7},(_,i)=>{
      const date=shift(first,i),arr=d.tasks.filter(t=>t.date===date&&countsForProgress(t));
      const marks=[...new Set(arr.filter(canWork).map(t=>proj(t.projectId)?.color))].slice(0,3);
      return tag(`<span>周${weekday(date)}</span><b>${+date.slice(8)}</b><span class="marks">${marks.map(c=>`<i style="--part:${c||'#7e8696'}"></i>`).join('')}</span>`,'day:'+date,'',`aria-pressed="${date===s.day}" title="${dateText(date)}，${arr.length} 项任务"`);
    }).join('')}</div>`;
}
function scheduleList(all=false){
  const timed=slots();
  return `<div class="slots">${timed.map(x=>tag(
    `<time>${x.start}</time><span class="event"><b class="${all?'':'cut'}">${h(x.title)}</b><small>${x.google?'外部':x.end}</small></span>`,
    slotCommand(x),'slot'+(x.done?' done':''),`${x.google?'data-desk-locked="'+x.start+'"':'data-desk-slot="'+h(x.id)+'"'}
    style="${tone(x.projectId)}" title="${h(x.title)}　${x.start} 至 ${x.end}${x.google?'，外部日历模拟':''}"`
  )).join('')||empty('当天没有定时安排。')}</div>`;
}
function side(){
  const visible=slots();
  const m=visible.reduce((sum,x)=>sum+mins(x.end)-mins(x.start),0);
  return `${hooks.context?.()||''}
    <section class="schedule">${heading('日程',visible.length,'<div class="inline">'+ic('plus','安排时间','timed')+ic('top','打开日程','schedule')+'</div>')}
      ${scheduleList()}${m?`<small class="booked">${art('clock',13)}已排 ${Math.floor(m/60)?Math.floor(m/60)+' 小时 ':''}${m%60?m%60+' 分钟':''}${visible.some(x=>x.google)?'，含模拟日历':''}</small>`:''}</section>
    ${s.feedback?`<section class="feedbacks">${heading('待处理反馈',pending().length,link('收件箱','inbox'))}
    ${pending().slice(0,3).map(f=>tag(`<i>${h(f.from.slice(0,1))}</i><span><b class="cut">${h(f.title)}</b><small>${h(f.from)}　${md(f.date)}　${f.status}</small></span>`,'feedback:'+f.id,'feedback',`style="${tone(f.projectId)}" title="${h(f.title)}"`)).join('')||empty('已处理全部反馈。')}</section>`:''}
    ${s.reading?`<section class="trial-reading">${heading('继续阅读',null,link('书架','books'))}
    ${d.books.filter(b=>b.page<b.pages).slice(0,3).map(b=>tag(`<i class="pic">${art('book',14)}</i><span><b class="cut">${h(b.title)}</b><small>${b.page} / ${b.pages} 页</small></span>${meter({done:b.page,total:b.pages})}`,'book:'+b.id,'book',`style="${tone(b.projectId)}"`)).join('')||empty('当前书籍全部读完。')}</section>`:''}
    ${s.notes?`<section class="notes">${heading('最近笔记',null,link('全部笔记','notes'))}
    ${d.notes.filter(n=>!n.private&&!n.trashedAt).slice(0,3).map(n=>tag(`<i class="pic">${art('note',14)}</i><b class="cut">${h(n.title)}</b><small>${md(n.date)}</small>`,'note:'+n.id,'note-row',`style="${tone(n.projectId)}" title="${h(n.title)}"`)).join('')||empty('暂无笔记。')}</section>`:''}`;
}
export function conflict(date,start,duration,exclude=[]){
  if(!start)return '';
  const changed=new Set(exclude.map(id=>task(id)).filter(Boolean).map(t=>primarySlot(d,t)));
  return conflictAt(d,date,start,duration,x=>changed.has(x));
}
export function assign(t,date,time,minutes){
  return assignTask(d,t,date,time,minutes);
}
export function fields(t={}){
  return `<label>任务名称<input autofocus autocomplete="off" required maxlength="160" name="title" placeholder="写下要完成的事…" value="${h(t.title)}"></label>
   <label>项目<select name="project">${projectOptions(t.projectId||selectedProject()?.id)}</select></label>
   <div class="fields">
   <label>安排日期<input type="date" name="date" required min="1900-01-01" max="2099-12-31" value="${t.date??s.day}"></label>
   <label>开始时间，可留空<input type="time" name="time" value="${t.time||''}"></label>
   <label>预计分钟<input type="number" min="1" max="720" name="minutes" required value="${t.minutes??30}"></label>
   <label>截止日期<input type="date" name="due" value="${t.due||''}"></label>
   <label>状态<select name="state">${choices([...stageChoices,'等待'].map(x=>[x,x]),t.state)}</select></label>
   <label>优先级<select name="priority">${choices([[3,'高'],[2,'中'],[1,'低']],t.priority||2)}</select></label></div>`;
}
export function update(t,v,form){
  if(!v.title.trim()){onError(form,'请填写任务名称。');return}
  const hit=conflict(v.date,v.time,+v.minutes,t?[t.id]:[])||
    (t&&v.state!=='已取消'&&reopenConflict(d,t,primarySlot(d,t)));
  if(hit){onError(form,hit);return}
  t=t||d.addTask(v.title,v.project,v.date);
  const done=v.state==='完成';
  if(done!==t.done)t.completedOn=done?d.today:'';
  Object.assign(t,{title:v.title.trim(),projectId:v.project,state:v.state,due:v.due,priority:+v.priority,done,note:v.note??t.note});
  assign(t,v.date,v.time,+v.minutes);d.sync();return t;
}
export function reveal(t){
  s.day=t.done?t.completedOn||t.date:t.date;s.view=t.done?'done':canWork(t)?'open':'all';s.selected=t.id;
  hooks.reveal?.(t);
  finish('');
  desk.querySelector(`[data-task="${t.id}"]`)?.scrollIntoView({block:'nearest'});
}
function edit(t,pid,from,timed){
  if(from){
    const linked=linkedTask(d,from);
    if(linked)return showTask(linked);
    if(from.taskId)return tell('关联任务不可用，已保留原反馈。');
  }
  const start=timed?Array.from({length:51},(_,i)=>clock(540+i*15)).find(time=>!conflict(s.day,time,30))||'':'';
  const draft=t||{title:from?.title,projectId:pid,time:start};
  modal(t?'编辑任务':from?'将反馈转为任务':timed?'添加日程':'添加任务',`<form>
    ${from?`<div class="hint">来源　${h(from.from)}<br>${h(from.body)}</div>`:''}${fields(draft)}
    <label>说明<textarea name="note" rows="2">${h(draft.note)}</textarea></label>${formEnd(t?'保存修改':from?'确认创建关联任务':'添加任务')}</form>`,(v,form)=>{
    if(timed&&!v.time){onError(form,'请选择开始时间。');return}
    if(from&&(from.taskId||linkedTask(d,from))){onError(form,'该反馈已有跟进任务。');return}
    const result=update(t,v,form);if(!result)return;
    if(from){from.taskId=result.id;from.status='跟进中';result.feedbackId=from.id}
    // A shortcut may sit over an unfinished ledger row or a filtered outline.
    // Saving here updates the data in place without navigating to the new row.
    if(fromShortcut)finish('');
    else reveal(result);
    tell(t?'已保存任务':'已添加任务');
  });
}
export function item(t){
  const p=proj(t.projectId);
  return `<div class="scope-task">${tick(t)}${list(t.title,'task:'+t.id,`${relative(t.date)} ${t.time||''}　${p?.title||''}`)}</div>`;
}
export function showTask(t){
  const p=proj(t.projectId);
  const source=d.feedback.find(f=>f.id===t.feedbackId||f.taskId===t.id);
  modal(t.title,`<div class="row"><span>${t.state}　${relative(t.date)} ${t.time}　${t.minutes} 分钟</span><small class="${due(t)?'late':''}">${t.due?dateText(t.due)+'截止':'无期限'}</small></div>
    ${t.note?`<p>${h(t.note)}</p>`:''}
    ${source&&!source.private?list(source.title,'feedback:'+source.id,'反馈来源　'+source.from,'feedback'):''}
    ${p?list(p.title,'project:'+p.id,'下一步　'+p.next,'folder'):''}
    <div class="actions">${canWork(t)&&p&&p.nextId!==t.id?tag('设为下一步','next:'+t.id,'plain'):''}
    ${tag('编辑','edit:'+t.id,'plain')+tag(closed(t)?'重新打开':'完成任务','tick:'+t.id,'save')}</div>`);
}
export function projectCard(p){
  const notes=d.notes.filter(n=>n.projectId===p.id),feedback=d.feedback.filter(f=>f.projectId===p.id);
  modal(p.title,`<div style="${tone(p.id)}"><div class="row"><h3>${p.state}　任务 ${p.done} / ${p.total}</h3><small>${dateText(p.due)}截止</small></div>${meter(p)}</div>
    <p>${h(p.progress)}</p>
    ${list(p.source,'source:'+p.id,md(p.updated)+' 更新','note')}
    ${p.nextId?list('下一步　'+p.next,'task:'+p.nextId,'','flag'):empty('已完成项目内全部任务。')}
    <div>${heading('项目任务',p.total,tag(art('plus',14)+'添加任务','add:'+p.id))}${entries(p.id).map(item).join('')}</div>
    <div>${heading('关联资料',notes.length+feedback.length)}${notes.map(n=>list(n.title,'note:'+n.id,md(n.date),'notes')).join('')}${feedback.map(f=>list(f.title,'feedback:'+f.id,f.status,'feedback')).join('')}</div>`);
}
function directory(){
  modal('全部项目',`<div>${d.projects.map(p=>list(p.title+'　'+p.done+'/'+p.total,'project:'+p.id,'下一步　'+p.next,'folder')).join('')}</div>`);
}
function taskDirectory(){
  const today=rows('open'),rest=rows('all').filter(t=>!today.includes(t));
  modal('任务',`<div class="row">${heading(dateText(s.day)+'待办',today.length)}${tag(art('plus',14)+'添加任务','add','primary')}</div>
    <div>${today.map(item).join('')||empty('当天没有待办。')}</div>
    ${heading('其他任务',rest.length)}<div>${rest.map(item).join('')}</div>`);
}
function search(){
  modal('搜索',`<input type="search" aria-label="搜索任务、项目或资料" autocomplete="off" autofocus class="query" placeholder="任务、项目或资料…"><div id="answers"></div>`);
  const field=panel.querySelector('.query');
  const index=[[d.projects,'project','项目'],[d.tasks,'task','任务'],[d.notes,'note','笔记'],[d.feedback,'feedback','反馈'],[d.books,'book','阅读']];
  function refresh(){
    const q=field.value.trim().toLowerCase();
    panel.querySelector('#answers').innerHTML=index.flatMap(([arr,cmd,label])=>arr.filter(x=>[x.title,x.note,x.body].join(' ').toLowerCase().includes(q)).map(x=>list(x.title,cmd+':'+x.id,label))).join('')||empty('没有找到匹配的内容。');
  }
  field.oninput=refresh;refresh();
}
function layout(){
  modal('显示设置',
    `<form><h3>右侧概览</h3>${[['feedback','待处理反馈'],['notes','最近笔记'],['reading','继续阅读']].map(([id,v])=>`<label class="choice"><input type="checkbox" name="${id}" ${s[id]?'checked':''}>${v}</label>`).join('')}${tag('恢复默认分区','reset-layout')}${formEnd('应用')}</form>`,(v)=>{
      s.feedback=!!v.feedback;s.notes=!!v.notes;s.reading=!!v.reading;
      finish('已应用设置');
    });
}
function ai(id='brief'){
  const open=rows('open'),urgent=open.filter(t=>t.due&&t.due<=s.day),later=rows('late');
  const p=selectedProject()||d.projects[0];
  const contents={
    brief:`<p>${dateText(s.day)}还有 ${open.length} 项待办，其中 ${urgent.length} 项在当天或之前到期。另有 ${later.filter(t=>t.date!==s.day).length} 项逾期待办安排在其他日期。</p>
      <div>${[...new Set([...later,...urgent,...open])].slice(0,5).map(t=>list(t.title,'task:'+t.id,(due(t)?'已逾期　':'')+(t.due?'截止 '+md(t.due):'未设期限'),'flag')).join('')||empty('当天的任务均已处理。')}</div>`,
    project:`<p>${h(p.progress)}</p>${list(p.title,'project:'+p.id,'下一步　'+p.next,'folder')+list(p.source,'source:'+p.id,md(p.updated),'note')}`,
    feedback:`<p>目前还有 ${pending().length} 条反馈待处理。</p><div>${pending().map(f=>list(f.title,'feedback:'+f.id,f.from,'feedback')).join('')}</div>`
  };
  modal('工作台助手',`<small>根据示例数据整理，未连接模型。</small><div class="inline">${[['brief','今日安排'],['project','当前项目'],['feedback','待跟进']].map(([k,v])=>tag(v,'ai:'+k,k===id?'save':'plain')).join('')}</div>${contents[id]}`);
}
function changeStage(t,label){
  const issue=label!=='已取消'&&reopenConflict(d,t);
  if(issue){
    if(panel.open){
      const error=panel.querySelector('[role=alert]')||document.createElement('p');
      error.className='error';error.setAttribute('role','alert');error.textContent=issue;
      panel.querySelector('article').append(error);error.scrollIntoView({block:'nearest'});
    }else tell(issue);
    return false;
  }
  applyStage(d,t,label);
  // A restored appointment may now occupy the previous undo target.
  if(message.querySelector('button')){clearTimeout(timer);message.replaceChildren()}
  hooks.toggled?.(t);return true;
}
export function setup(cfg){
  hooks=cfg;
  panel.addEventListener('close',()=>{if(!panel.open){fromShortcut=false;panel.replaceChildren()}});
  previewStages(d,{
    render:redraw,
    save(t,key,label){if(changeStage(t,label))redraw()},
    arrange(t){prepareDrop(arrangeContext(),{kind:'task',item:t},{date:t.date||s.day})}
  });
  document.addEventListener('keydown',e=>{
    if(e.isComposing||panel.open)return;
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();search()}
    else hooks.key?.(e);
  });
  document.addEventListener('click',e=>{
    if(e.target===panel&&!panel.querySelector('form')){
      const r=panel.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)panel.close();return;
    }
    const control=e.target.closest('button[data-cmd]');if(!control)return;
    const [cmd,id]=control.dataset.cmd.split(':'),t=task(id),p=proj(id);
    if(!panel.open)fromShortcut=!!control.closest('.jumps')&&cmd!=='home';
    if(control.closest('.trial-menu'))panel.close();
    const f=d.feedback.find(x=>x.id===id),b=d.books.find(x=>x.id===id);
    switch(cmd){
      case 'close':panel.close();break;
      case 'menu':
        if(embedded||matchMedia('(max-width:1040px)').matches){
          modal(hooks.name,`<div class="trial-menu">${tag(art('plus',15)+'快速记录','add','primary')}${hooks.menu?.()||''}${navigation()}</div>`);
        }else{s.rail=!s.rail;redraw('menu')}
        break;
      case 'home':case 'day':case 'view':
        if(cmd!=='view')s.day=id||d.today;
        s.view=cmd==='view'?id:'open';s.selected=rows()[0]?.id||'';
        hooks.reset?.();finish('');window.scrollTo(0,0);break;
      case 'layout':layout();break;
      case 'style':openPreviewTheme(control);break;
      case 'reset-layout':resetLayout();finish('已恢复默认分区');break;
      case 'search':search();break;
      case 'ai':ai(id);break;
      case 'tick':{
        if(!changeStage(t,closed(t)?'待办':'完成'))break;
        const modalProject=control.closest('.scope-task')&&panel.querySelector('[data-cmd^="source:"]');
        if(modalProject){redraw();projectCard(proj(t.projectId))}
        else finish(t.done?'已完成任务':'已重新打开任务');
        break;
      }
      case 'task':showTask(t);break;
      case 'edit':edit(t);break;
      case 'add':case 'timed':edit(null,id,null,cmd==='timed');break;
      case 'next':proj(t.projectId).nextId=t.id;d.sync();finish('已更新下一步');break;
      case 'projects':directory();break;
      case 'project':projectCard(p);break;
      case 'goals':modal('目标与规划',d.goals.map(g=>`<section><h3>${h(g.title)}</h3>${d.plans.filter(l=>l.goalId===g.id).map(l=>list(l.title,'plan:'+l.id,d.projects.filter(p=>p.planId===l.id).map(p=>p.title).join('、'),'folder')).join('')}</section>`).join(''));break;
      case 'plan':modal(d.plans.find(l=>l.id===id).title,d.projects.filter(p=>p.planId===id).map(p=>list(p.title,'project:'+p.id,p.progress,'projects')).join(''));break;
      case 'quick-tasks':taskDirectory();break;
      case 'tasks':s.view='all';hooks.reset?.();finish('');window.scrollTo(0,0);break;
      case 'schedule':modal(dateText(s.day)+'　日程',scheduleList(true)+tag(art('plus',15)+'添加日程','timed','primary'));break;
      case 'google':modal('线上答疑','<p>16:00 至 16:30</p><small>模拟外部日历的只读安排。</small>');break;
      case 'notes':modal('最近记录',`<div>${d.notes.map(n=>list(n.title,'note:'+n.id,md(n.date),'note')).join('')}</div>`);break;
      case 'source':modal(p.source,`<p>${h(p.progress)}</p><small>最近确认　${dateText(p.updated)}</small><div>${d.notes.filter(n=>n.projectId===p.id).map(n=>list(n.title,'note:'+n.id,md(n.date),'note')).join('')}</div>`);break;
      case 'note':{const n=d.notes.find(x=>x.id===id);modal(n.title,`<small>${dateText(n.date)}</small><p>${h(n.body)}</p>${list(proj(n.projectId).title,'project:'+n.projectId,'','folder')}`);break}
      case 'inbox':modal('反馈收件箱',`<div>${d.feedback.map(f=>list(f.title,'feedback:'+f.id,[f.from,md(f.date),f.status].join('　'),'feedback')).join('')}</div>`);break;
      case 'feedback':modal(f.title,`<small>${h(f.from)}　${md(f.date)}　${f.status}</small><p>${h(f.body)}</p>${list(proj(f.projectId).title,'project:'+f.projectId,'','folder')}
        <div class="actions">${tag(f.status==='待处理'?'标为跟进中':'移回待处理','track:'+id,'plain')+tag(f.taskId?'查看任务':'转为任务',f.taskId?'task:'+f.taskId:'convert:'+id,'primary')}</div>`);break;
      case 'track':f.status=f.status==='待处理'?'跟进中':'待处理';finish('已更新反馈状态');break;
      case 'convert':edit(null,f.projectId,f);break;
      case 'books':modal('阅读与记录',`<div>${d.books.map(b=>list(b.title,'book:'+b.id,`${b.page} / ${b.pages} 页`,'book')).join('')}</div>${link('全部笔记','notes')}`);break;
      case 'book':modal(b.title,`<form><label>已读页码，共 ${b.pages} 页<input autofocus type="number" name="page" min="0" max="${b.pages}" required value="${b.page}"></label>${formEnd('更新阅读进度')}</form>${list(proj(b.projectId).title,'project:'+b.projectId,'','folder')}`,v=>{b.page=+v.page;finish('已更新阅读进度')});break;
      case 'report':modal(dateText(s.day)+'　复盘',`<p>还有 ${rows('open').length} 项当日待办，已完成 ${rows('done').length} 项。</p><div>${rows('done').map(item).join('')||empty('当天没有完成记录。')}</div>`);break;
      default:hooks.action(cmd,id,control,e);
    }
  });
  redraw();
}
