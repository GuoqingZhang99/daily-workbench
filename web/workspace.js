import {I,h,btn,iconBtn,labels,kinds,names,active,shift,monday,fmt,week,stamp,pill,ref,empty,titleOf,projectInfo,option} from './ui.js';
import {panorama,dateStrip,projectShelf} from './studio.js';
import {art} from './desk-icons.js';
import {measureDay} from './planner.js';

const moduleIcons={agenda:'clock',projects:'folder',feedback:'feedback',books:'book',inbox:'jobs',notes:'notes',review:'review'};
const modules={agenda:'日程',projects:'项目进展',feedback:'待处理反馈',books:'继续阅读',inbox:'本周待排',notes:'最近记录',review:'日复盘'};
const defaults={left:['projects','notes'],right:['agenda','feedback','books','review'],hidden:['inbox']};
const key=(s,name)=>'desk:'+s.workspace+':'+name;
export function pref(s,name,fallback){
  try{return JSON.parse(localStorage.getItem(key(s,name)))??fallback}catch{return fallback}
}
export function writePref(s,name,value){
  try{localStorage.setItem(key(s,name),JSON.stringify(value))}
  catch{throw Error('浏览器不允许保存布局，请启用当前站点的本机存储。')}
}

const projectModes=new Set(['card','list','line']);
export function selectProjectMode(s,v,requested){
  const stored=requested??pref(s,'project-display','card');
  const mode=projectModes.has(stored)?stored:'card';
  v.projectView=mode;
  v.useTimeline=mode==='line';
  if(requested!==undefined)writePref(s,'project-display',mode);
}

// A project interval is a date range, not an appointment. A direct link to a
// running project opens today. A single known boundary represents just that day.
export function projectCalendarDay(project,today){
  const {start,due}=project;
  if(!start||!due)return start||due||today;
  return today<start?start:today>due?due:today;
}

export function setProjectPage(s,v){
  if(v.name==='projects'&&!v.projectView)selectProjectMode(s,v);
  if(v.name!=='calendar'||!v.requestedProject)return;
  const project=s.items.find(p=>p.id===v.requestedProject&&p.kind==='project');
  delete v.requestedProject;
  v.calendarProject=project?.id||'';
  if(project)v.date=projectCalendarDay(project,s.today);
}
export function layout(s){
  const saved=pref(s,'layout',defaults),all=Object.keys(modules),seen=new Set();
  const group=k=>(Array.isArray(saved?.[k])?saved[k]:[]).filter(v=>{
    if(!all.includes(v)||seen.has(v))return false;
    seen.add(v);return true;
  });
  const result={left:group('left'),right:group('right'),hidden:group('hidden')};
  result.hidden.push(...all.filter(k=>!seen.has(k)));
  return result
}
const action=(a,t,i,id='')=>btn(a,t,i,'text',id);
const jump=(path,title)=>`<a href="#${path}" class="minor">${title}${I('right',14)}</a>`;
const peek=(x,t='预览')=>iconBtn('peek','peek',t+' · '+x.title,x.id,'peek-btn');
export function opening(s,v){
  const d=v.date,chosen=new Set(),selected=s.commitments.filter(c=>c.unit==='day'&&c.active&&c.first===d);
  selected.forEach(c=>chosen.add(c.target));
  const slots=s.activeSlots.filter(x=>x.day===d);
  const timed=new Set(slots.map(x=>x.target));
  const completed=new Set(v.daily?.first===d?v.daily.actual:[]);
  const done=[...completed].map(id=>s.map.get(id)).filter(Boolean),open=[],late=[],weekPool=[];
  const weekSet=new Set(s.commitments.filter(c=>c.unit==='week'&&c.first===monday(d)&&c.active).map(c=>c.target));
  const weekTimed=new Set(s.activeSlots.filter(x=>monday(x.day)===monday(d)).map(x=>x.target));
  const next=new Set(s.byKind.project.map(p=>p.details.nextId).filter(Boolean));
  const rank=t=>Number(s.busy?.target===t.id)*500+Number(next.has(t.id))*40+t.priority*5+Number(t.state==='doing')*20+Number(t.due===d)*3;
  for(const t of s.byKind.task){
    if(!active(t)||completed.has(t.id))continue;
    if(chosen.has(t.id)||timed.has(t.id)||t.due===d)open.push(t);
    else if(d===s.today&&t.due&&t.due<d)late.push(t);
    if(weekSet.has(t.id)&&!weekTimed.has(t.id)&&!chosen.has(t.id))weekPool.push(t)
  }
  open.sort((a,b)=>rank(b)-rank(a));late.sort((a,b)=>a.due.localeCompare(b.due));
  return {d,slots,chosen,open,late,done,weekPool,next,count:selected.filter(c=>completed.has(c.target)).length};
}
function arc(n,total){
 const pct=total?Math.min(100,n/total*100):0;
 return `<svg viewBox="0 0 48 48" width="48" height="48" aria-hidden="true"><circle cx="24" cy="24" r="19" stroke="#d2e9de" fill="none" stroke-width="4"/><circle cx="24" cy="24" r="19" stroke-linecap="round" stroke="#178161" fill="none" stroke-width="4" pathLength="100" transform="rotate(-90 24 24)" stroke-dasharray="${pct} 100"/><path d="m17 24 5 5 10-11" fill="none" stroke="#165a4d" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`
}
function quick(s,v){
 return `<form id="quick" class="quick">
 <span>${I('plus')}</span><input name="title" required maxlength="240" placeholder="添加到这一天，回车保存" aria-label="快速添加当日任务">
 <select name="kind" aria-label="快速记录类型">${['task','note','life','feedback'].map(k=>option(k,labels[k],v.quickKind||'task')).join('')}</select>
 <select name="context" aria-label="快速记录所属项目">${option('','独立',v.quickProject)}${s.byKind.project.filter(active).map(t=>option(t.id,t.title,v.quickProject)).join('')}</select>
 <button class="icon" title="保存" aria-label="添加">${I('arrow')}</button></form>`;
}
function block(name,tools,body){
 return `<section class="panel dash-box" data-box="${name}"><div class="phead"><h2>${art(moduleIcons[name],17)}${modules[name]}</h2>${tools}</div>${body}</section>`;
}
export function dashboard(s,v,{taskRow,projectCard,bookCard,dateNav,newBtn,weekStrip}){
 const f=opening(s,v),{d,chosen,open,late,done,weekPool,slots,next}=f;
 const today=s.today===d;
 const locked=s.baselines.some(b=>b.first===d&&b.unit==='day');
 const selected=layout(s);
 const projects=s.byKind.project.filter(active).sort((a,b)=>Number(Boolean(b.details.nextId))-Number(Boolean(a.details.nextId)));
 const feedback=s.byKind.feedback.filter(i=>active(i)&&!i.details.private).sort((a,b)=>(a.details.checkOn||'z').localeCompare(b.details.checkOn||'z'));
 const books=s.byKind.book.filter(active).sort((a,b)=>Number(b.state==='reading')-Number(a.state==='reading'));
 const records=s.items.filter(i=>!i.archived&&['note','life'].includes(i.kind)).slice(0,5);
 const show=t=>taskRow(s,t,{date:d,why:[chosen.has(t.id)&&'日计划',next.has(t.id)&&'下一步'].filter(Boolean)});
 const renderers={
  agenda:()=>block('agenda',jump('calendar/planner','周排期')+iconBtn('schedule','plus','安排时段'),`<div class="agenda">${slots.map(x=>{
    const t=s.map.get(x.target);
    const end=x.time.split(':').reduce((n,v)=>n*60+Number(v),0)+x.minutes;
    const until=String(Math.floor(end/60)).padStart(2,'0')+':'+String(end%60).padStart(2,'0');
    return `<div class="time-row ${t.state==='done'?'muted':''}"><time>${x.time}<small>${until}</small></time><i></i><div class="grow">${ref(t.id,t.title,'strong')}<div class="small muted">${x.minutes} 分钟 · ${t.state==='done'?'已完成':t.parent?h(titleOf(s,t.parent)):labels[t.kind]}</div></div>${iconBtn('slotedit','edit','调整时间',x.id)}</div>`
  }).join('')||empty('还没安排时间块',action('schedule','安排一段时间','clock'))}</div>`),
  projects:()=>block('projects',jump('projects','全部项目'),`<div class="mini-projects">${projects.slice(0,4).map(p=>projectCard(s,p,true)).join('')||empty('还没有进行中的项目',newBtn('project','新建项目','','text'))}</div>`),
  feedback:()=>block('feedback',jump('feedback','收件箱'),feedback.slice(0,4).map(i=>`<div class="row data-row">${I('feedback',17)}<div class="grow">${ref(i.id,i.title,'strong')}<div class="muted small">${h(i.details.from||'未填来源')} · ${i.details.checkOn?'复查 '+fmt(i.details.checkOn):fmt(i.details.received)}</div></div>${pill(names[i.state],i.state==='inbox'?'gold':'green')}${peek(i,'处理反馈')}</div>`).join('')||empty('暂无待展示的反馈',newBtn('feedback','收集反馈','','text'))),
  books:()=>block('books',jump('records','书架'),books.slice(0,2).map(b=>bookCard(s,b)).join('')||empty('从这里记录阅读',newBtn('book','添加书籍','','text'))),
  inbox:()=>block('inbox',action('weekplan','选周计划','plus',d),weekPool.slice(0,8).map(t=>`<div class="data-row row"><span class="grow">${ref(t.id,t.title,'strong')}</span>${action('putday','加入 '+fmt(d),'plus',t.id)}</div>`).join('')||empty('周计划中没有其他待办')),
  notes:()=>block('notes',jump('records','全部记录'),records.map(i=>`<div class="row data-row">${I(kinds[i.kind])}<div class="grow">${ref(i.id,i.title,'strong')}<div class="muted small single-line">${fmt(i.details.on)}　${h(i.details.summary||i.details.category||i.details.source||labels[i.kind])}</div></div>${peek(i)}</div>`).join('')||empty('记录想法或生活片段',newBtn('note','写笔记','','text'))),
  review:()=>`<a class="review-hint" href="#review"><div class="grow"><strong>${s.reviews.some(r=>r.unit==='day'&&r.first===d)?'查看已确认的复盘':'回顾这一天'}</strong><p>当天完成 ${done.length} 项 ${v.daily?.minutes?' · 投入 '+v.daily.minutes+' 分钟':''}</p></div>${I('arrow')}</a>`
 };
 const list=`<section class="panel work-panel">
    <div class="phead"><h2>${art('checklist',19)}${today?'今日待办':'当日待办'} <span class="number">${open.length}</span></h2>
    ${btn('focusmode',v.focus?'返回总览':'专注','target','text')}${jump('tasks','全部任务')}</div>
    ${dateStrip(s,d)}${quick(s,v)}
    <div id="today-work">${open.map(show).join('')||empty(done.length?'当日待办已处理完':'选择一项任务加入计划',action('plan','挑选任务','list',d))}</div>
    ${late.length?`<details data-section="late" class="group"><summary>逾期未安排 · ${late.length}</summary>${late.slice(0,15).map(t=>taskRow(s,t)).join('')}${late.length>15?jump('tasks','查看所有任务'):''}</details>`:''}
    ${done.length?`<details data-section="done" class="group"><summary>当日完成 · ${done.length}</summary>${done.map(t=>taskRow(s,t,{date:d,historic:true})).join('')}</details>`:''}
    <div class="bottom-row"><span class="muted small">日计划 ${f.count} / ${chosen.size} ${locked?'· 已留原计划':''}</span>
    <div class="row">${!locked&&chosen.size?btn('freeze','确认原计划','','outline small-btn',d,'data-unit="day"'):''}${action('plan','调整计划','calendar',d)}</div></div></section>`;
 const {busy}=measureDay(slots);
 const stats=`<div class="sd-facts">
    <button type="button" data-do="plan" data-id="${d}">${art('today',17)}<span>日计划</span><b>${f.count}/${chosen.size}</b></button>
    <a href="#calendar/planner">${art('clock',16)}<span>已排</span><b>${busy} 分钟</b></a>
    <a href="#review">${art('timer',16)}<span>投入</span><b>${v.daily?.minutes||0} 分钟</b></a>
  </div>`;
 const headline=panorama(s,v,f,stats,{dateNav,newBtn});
 const intro=!s.items.length?`<div class="sd-empty-start">${art('rise',19)}<span>先记下一件事，或让助手安排今天。</span>${btn('chat','问助手','ai','text')}</div>`:'';
 if(v.focus)return '<div class="focusview">'+list+'</div>';
 const pinned=selected.left[0]==='projects'&&projects.length>0;
 const shelf=pinned?`<div class="sd-project-strip" data-box="projects"><div class="phead"><h2>${art('folder',17)}项目进展 <span class="number">${projects.length}</span></h2>${jump('projects','全部项目')}</div>${projectShelf(s,projects,newBtn)}</div>`:'';
 return `<div class="studio-home">${headline}${intro}${shelf}<div class="home-grid dashboard ${selected.right.length?'':'onecol'}">
   <div class="stack">${list}${selected.left.filter(k=>!pinned||k!=='projects').map(k=>renderers[k]()).join('')}</div>
   ${selected.right.length?'<div class="stack">'+selected.right.map(k=>renderers[k]()).join('')+'</div>':''}
 </div></div>`;

}

export function customize(app){
 const {s,editor}=app;const setting=layout(s);
 editor.show('自定义首页','<p class="small muted">今日待办固定在主栏。拖动其他模块，或用右侧菜单调整。布局只保存在当前浏览器。</p><div id="arrange"></div><button type="button" id="defaultLayout" class="btn text">恢复默认布局</button>',
  ()=>{writePref(s,'layout',setting);app.v.focus=false;app.render();app.toast('首页布局已保存')},'保存布局',true);
 const area=document.getElementById('arrange'),groups={left:'主栏',right:'侧栏',hidden:'暂不显示'};
 function move(name,group,before){
   if(!Object.hasOwn(modules,name)||!Object.hasOwn(groups,group)||name===before)return;
   for(const k of Object.keys(groups))setting[k]=setting[k].filter(v=>v!==name);
   const pos=setting[group].indexOf(before);
   if(pos<0)setting[group].push(name);else setting[group].splice(pos,0,name);
   draw()
 }
 const draw=()=>{
   area.innerHTML=Object.entries(groups).map(([group,label])=>`<div class="layout-drop" data-column="${group}"><b>${label}</b>${setting[group].map((k,i)=>`<div draggable="true" data-widget="${k}">${I('grip',16)}<span class="grow">${modules[k]}</span>
    <button type="button" aria-label="上移${modules[k]}" data-shift="-1" ${i?'':'disabled'}>↑</button><button type="button" aria-label="下移${modules[k]}" data-shift="1" ${i+1<setting[group].length?'':'disabled'}>↓</button>
    <select aria-label="${modules[k]}位置">${Object.entries(groups).map(([id,n])=>option(id,n,group)).join('')}</select></div>`).join('')}</div>`).join('');
 };
 area.ondragstart=e=>e.dataTransfer.setData('application/x-desk-widget',e.target.closest('[data-widget]').dataset.widget);
 area.ondragover=e=>{const group=e.target.closest('[data-column]');if(group){e.preventDefault();group.classList.add('over')}};
 area.ondragleave=e=>e.target.closest('[data-column]')?.classList.remove('over');
 area.ondrop=e=>{e.preventDefault();const group=e.target.closest('[data-column]');if(group)move(e.dataTransfer.getData('application/x-desk-widget'),group.dataset.column,e.target.closest('[data-widget]')?.dataset.widget)};
 area.onchange=e=>move(e.target.closest('[data-widget]').dataset.widget,e.target.value);
 area.onclick=e=>{const arrow=e.target.closest('[data-shift]');if(!arrow)return;
   const list=setting[e.target.closest('[data-column]').dataset.column],i=list.indexOf(e.target.closest('[data-widget]').dataset.widget),j=i+Number(arrow.dataset.shift);
   if(j>=0&&j<list.length){[list[i],list[j]]=[list[j],list[i]];draw()}};
 document.querySelector('#defaultLayout').onclick=()=>{Object.assign(setting,structuredClone(defaults));draw()};
 draw()
}
