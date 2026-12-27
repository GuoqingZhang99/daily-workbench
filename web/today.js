import {art} from './desk-icons.js';
import {h,btn,active,fmt,week,shift,monday,labels,option,projectInfo,stamp,names} from './ui.js';
import {opening,layout} from './workspace.js';
import {measureDay} from './planner.js';

const machine=(op,title,icon,id='',cls='',extra='')=>`<button type="button" class="td-icon ${cls}" data-do="${op}" data-id="${h(id)}" title="${h(title)}" aria-label="${h(title)}" ${extra}>${art(icon,16)}</button>`;
const jump=(to,title,icon='chevron')=>`<a href="#${h(to)}" class="td-link">${h(title)}${art(icon,14)}</a>`;
const card=(tag,label,action,body)=>`<section data-box="${tag}" class="td-module td-${tag}"><div class="td-heading"><h2>${label}</h2>${action}</div>${body}</section>`;
const muted=t=>`<span class="td-muted">${h(t)}</span>`;
const n=x=>`<span class="td-count">${x}</span>`;
const projectName=(s,t)=>s.map.get(t.parent)?.title||'独立任务';
const hue=(s,t)=>t?Math.max(s.byKind.project.findIndex(p=>p.id===(t.kind==='project'?t.id:t.parent)),0)%5:0;
const short=t=>t<60?t+' 分钟':Math.floor(t/60)+' 小时'+(t%60?' '+t%60+' 分':'');
const fmtTime=x=>String(Math.floor(x/60)).padStart(2,'0')+':'+String(x%60).padStart(2,'0');
const time=x=>x.time.split(':').reduce((a,b)=>a*60+Number(b),0);
const empty=(label,extra='')=>`<div class="td-empty"><span>${h(label)}</span>${extra}</div>`;
function dates(s,f){
  const first=monday(f.d);
  const days=Array.from({length:7},(_,i)=>shift(first,i));
  const cells=days.map(day=>{
    const slots=s.activeSlots.filter(t=>t.day===day);
    const planned=s.commitments.filter(c=>c.unit==='day'&&c.first===day&&c.active);
    const actual=planned.filter(t=>s.map.get(t.target)?.state==='done').length;
    const badges=[...new Set(slots.map(x=>hue(s,s.map.get(x.target))))].slice(0,3);
    const title=day+' · '+planned.length+' 项计划 · '+slots.length+' 段安排';
    return `<button class="td-day ${day===f.d?'chosen':''} ${day===s.today?'today':''}" type="button" data-do="date" data-id="${day}" aria-pressed="${day===f.d}" title="${title}" data-day-drop="${day}">
      <span>${week(day)}</span><b>${Number(day.slice(-2))}</b>
      <span class="td-dots">${badges.map(k=>`<i class="td-color-${k}"></i>`).join('')|| (planned.length?' <i></i>':'')}</span>
    </button>`;
  }).join('');
  return `<div class="td-days" aria-label="本周计划">${cells}</div>`;
}
function headline(s,v,f){
  const real=f.d===s.today,desc='星期'+week(f.d).slice(-1);
  return `<header class="td-head"><div class="td-date"><h1>${real?'今天':fmt(f.d)}</h1><span>${real?fmt(f.d)+'<i>，'+desc+'</i>':desc}</span>
    <div class="td-nav">${machine('prev','上一期','chevron','','td-prev')+machine('next','下一期','chevron')}
    ${real?'':btn('today','回今天','','text','home')}</div></div>
    <div class="td-actions"><a class="td-icon td-atlas" href="#home/atlas" title="切换到高密度总台" aria-label="分区总台">${art('layout',17)}<span>总台</span></a>${machine('layout','自定义首页','settings')+machine('appearance','外观','theme')}
    ${btn('create','添加任务','plus','primary td-primary','task')}</div></header>`;
}
function taskList(s,v,f){
  const pending=f.open,late=f.late,done=f.done;
  const tabs=[['pending','待办',pending],['done','已完成',done],['late','逾期',late]];
  const [k,title,rows]=tabs.find(([tag])=>tag===v.taskGroup)||tabs[0];
  const progress=f.count;
  const tabbar=`<div class="td-filter" role="group" aria-label="任务筛选">${tabs.map(([key,name,group])=>
    `<button type="button" class="${k===key?'on':''}" data-do="taskgroup" aria-label="${key==='done'?'当日完成':name} · ${group.length}" data-id="${key}" aria-pressed="${k===key}">${name}<span>${group.length}</span></button>`).join('')}</div>`;
  const controls=`<div class="td-line-controls"><button type="button" data-do="focusmode" class="td-focus" aria-label="${v.focus?'返回总览':'专注'}">${art('expand',14)} ${v.focus?'返回总览':'专注'}</button>${jump('tasks','全部')}</div>`;
  const cells=rows.map(t=>{
    const finished=k==='done',running=s.busy?.target===t.id;
    const slots=f.slots.filter(z=>z.target===t.id);
    const due=t.due===f.d?'当日到期':t.due===s.today?'今天到期':t.due?fmt(t.due):'';
    const dueTitle=t.due&&t.due===s.today?'今天到期':due;
    const parent=projectName(s,t);
    const important=t.details.quadrant?['重要紧急','重要不紧急'].includes(t.details.quadrant):t.priority===3;
    const urgent=['紧急不重要','重要紧急'].includes(t.details.quadrant);
    const timer=running?machine('timer','结束计时','stop',t.id,'td-running'):machine('timer','开始计时 · '+t.title,'play',t.id,'td-play');
    return `<div class="task-row td-task td-color-${hue(s,t)} ${finished?'completed':''}" data-item="${t.id}" ${finished?'':'draggable="true" data-td-drag="'+t.id+'"'}>
      ${finished?`<span class="round checked">${art('check',12)}</span>`:`<button class="round ${t.state==='doing'?'is-doing':''}" data-do="toggle" data-id="${t.id}" title="完成任务" aria-label="完成 ${h(t.title)}"></button>`}
      <div class="td-task-info"><div class="td-task-name"><a href="#item/${t.id}" class="task-title" data-do="taskdialog" data-id="${t.id}">${h(t.title)}</a>
        ${!finished&&important?`<span class="td-high" title="重要">${art('flag',14)}</span>`:''}${!finished&&urgent?`<span class="td-urgent" title="紧急">${art('bolt',14)}</span>`:''}</div>
        <div class="td-details"><button data-do="peek" data-id="${t.parent||t.id}" title="${h(parent)}" type="button"><i></i>${h(parent)}</button>
          ${slots.length&&!finished?`<button data-do="slotedit" data-id="${slots[0].id}">${art('clock',12)}${slots.map(x=>h(x.time)).join('、')}</button>`:''}
          ${!finished&&t.state==='doing'?'<em>进行中</em>':!finished&&t.state==='waiting'?'<em>'+({question:'待澄清',backlog:'以后再做'}[t.details.stage]||'暂缓')+'</em>':''}
          ${!finished&&t.due&&t.due<=s.today?`<span class="td-due">${h(dueTitle)}</span>`:''}
          ${finished&&t.state!=='done'?muted('当前'+names[t.state]):''}
        </div>
      </div>
      <div class="td-task-buttons">${!finished?timer:''}${machine('peek','预览 · '+t.title,'peek',t.id,'td-preview')+machine('taskmenu','任务操作','more',t.id)}</div>
    </div>`
  }).join('');
  const quick=`<form id="quick" class="td-entry">
    <span>${art('plus',16)}</span><input name="title" required maxlength="240" placeholder="添加任务" aria-label="快速添加当日任务">
    <select name="kind" aria-label="快速记录类型">${['task','note','life','feedback'].map(t=>option(t,labels[t],v.quickKind||'task')).join('')}</select>
    <select name="context" aria-label="快速记录所属项目">${option('','独立',v.quickProject)}${s.byKind.project.filter(active).map(t=>option(t.id,t.title,v.quickProject)).join('')}</select>
    <button type="submit" title="保存" aria-label="添加">${art('arrow',15)}</button></form>`;
  const frozen=s.baselines.some(b=>b.first===f.d&&b.unit==='day');
  const picks=`<div class="td-plan"><button type="button" data-do="plan" data-id="${f.d}">${art('today',15)} 日计划 ${progress} / ${f.chosen.size}</button>
    <span class="td-linemeter"><i style="width:${f.chosen.size?100*f.count/f.chosen.size:0}%"></i></span>
    ${!frozen&&f.chosen.size?btn('freeze','确认原计划','','text',f.d,'data-unit="day"'):''}
    ${btn('plan','调整计划','','text',f.d)}</div>`;
  return `<section class="td-module td-taskbox"><div class="td-filters">${tabbar}${controls}</div>
      <div id="today-work">${cells||empty(k==='pending'?'暂无待办':k==='late'?'没有逾期任务':'当日还没有完成记录',k==='pending'?btn('plan','挑选已有任务','list','text',f.d):'')}</div>
      ${quick}${picks}</section>`;
}
function projects(s){
  const list=s.byKind.project.filter(active);
  return card('projects','进行中的项目 '+n(list.length),jump('projects','查看全部'),list.slice(0,5).map(p=>{
    const info=projectInfo(s,p),pct=info.list.length?Math.round(100*info.done/info.list.length):0;
    const note=info.fact?info.fact.result+' · '+stamp(info.fact.confirmed,s.zone)+' · '+info.fact.evidence:'尚未确认进展';
    return `<div class="td-project td-color-${hue(s,p)}">
      <button type="button" class="td-symbol" aria-label="预览项目 ${h(p.title)}" data-do="peek" data-id="${p.id}">${art(['folder','book','bolt','goal','mountain'][hue(s,p)],17)}</button>
      <div class="td-project-info">
        <button type="button" class="td-project-title" data-do="peek" data-id="${p.id}" title="${h(note)}">${h(p.title)}</button>
        <button type="button" data-do="nextstep" data-id="${p.id}" title="更新下一步">${art('arrow',12)}${h(info.next||'指定下一步')}</button>
      </div><button type="button" class="td-pct" title="${h(note)}" data-do="progress" data-id="${p.id}">
        <span>${info.list.length?pct+'%':'未拆分'}</span><i class="td-linemeter"><i style="width:${pct}%"></i></i>
      </button></div>`;
  }).join('')||empty('暂无进行中的项目',btn('create','新建项目','plus','text','project')))
}
function agenda(s,v,f){
  const {busy}=measureDay(f.slots);
  let hour=new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:s.zone}).format(new Date());
  const now=Number(hour.slice(0,2))*60+Number(hour.slice(-2));
  const running=f.d===s.today&&s.busy&&s.map.get(s.busy.target);
  const focus=running&&!running.details.private?running:null;
  const match=focus&&f.slots.find(x=>x.target===focus.id&&time(x)<=now&&time(x)+x.minutes>now)||f.slots.find(x=>x.target===focus?.id);
  const counter='<span class="timer-time"></span>';
  const extra=focus&&!match?`<div class="td-event td-live-focus" data-live-focus><time>专注中</time><span class="td-node"></span><button type="button" data-do="timer" data-id="${focus.id}" title="结束专注"><b>${h(focus.title)}</b><small>${counter} · 临时专注</small></button></div>`:'';
  const getRow=(slot,idx)=>{
    const t=s.map.get(slot.target),color=t.kind==='book'?3:hue(s,t);
    const past=s.today>f.d||s.today===f.d&&now>=time(slot)+slot.minutes;
    const active=match?.id===slot.id;
    const live=!focus&&s.today===f.d&&now>=time(slot)&&now<time(slot)+slot.minutes;
    const until=fmtTime(time(slot)+slot.minutes),length=short(slot.minutes);
    const description=active?'专注中 '+counter:t.state==='done'?'已完成':live?'当前时段':length;
    return `<div class="td-event td-color-${color} ${active?'td-live-focus':''} ${live?'live':''} ${t.state==='done'?'done':''}">
      <time>${h(slot.time)}</time><span class="td-node"></span>
      <button type="button" data-do="slotedit" data-id="${slot.id}" title="${h(slot.time)} 至 ${until} · ${length} · 调整时段">
        <b>${h(t.title)}</b><small>${h(slot.time)} – ${until}<span>${active?description:h(description)}</span></small>
      </button>
    </div>`;
  };
  const rows=extra+f.slots.map(getRow).join('');
  return card('agenda',`<a href="#calendar/planner">日程</a> ${n(f.slots.length)}`,`<div class="td-line-controls">${machine('schedule','安排时段','plus')}<a class="td-icon" href="#calendar/planner" title="进入周排期">${art('top',16)}</a></div>`,
    `<div class="td-timebox" data-td-assign>${rows||empty('还没有安排时段',btn('schedule','安排时间','clock','text'))}</div>
      <a class="td-booked" href="#calendar/planner">${art('timer',14)}<span>已排 ${short(busy)}</span><span>投入 ${short(v.daily?.minutes||0)}</span></a>`)
}
function feedback(s){
  const list=s.byKind.feedback.filter(t=>active(t)&&!t.details.private).sort((a,b)=>(a.details.checkOn||'zz').localeCompare(b.details.checkOn||'zz'));
  return card('feedback','待处理反馈 '+n(list.length),jump('feedback','收件箱'),list.slice(0,4).map((t,i)=>`<button type="button" class="td-feedback-line td-color-${(i+3)%5}" data-do="peek" data-id="${t.id}" title="${h(t.title)}">
    <i>${h((t.details.from||'反馈').slice(0,1))}</i><span><b>${h(t.title)}</b><small>${h(t.details.from||'匿名')} · ${h(names[t.state])}${t.details.checkOn?' · '+fmt(t.details.checkOn):''}</small></span></button>`).join('')||empty('没有待处理的反馈',btn('create','收集反馈','plus','text','feedback')))
}
export function today(s,v,{bookCard}){
  const f=opening(s,v),l=layout(s);
  const list=taskList(s,v,f);
  if(v.focus)return `<div id="today" class="td-focused"><h1>今天</h1>${list}</div>`;
  const sections={
    projects:()=>projects(s),agenda:()=>agenda(s,v,f),feedback:()=>feedback(s),
    notes:()=>card('notes','最近记录',jump('records/cards','卡片工作区'),s.items.filter(t=>!t.archived&&['note','life'].includes(t.kind)).slice(0,5).map(t=>
      `<div class="td-note">${art(t.kind==='life'?'life':'note',16)}<a href="#item/${t.id}">${h(t.title)}</a><small>${fmt(t.details.on)}</small>${machine('peek','预览 · '+t.title,'peek',t.id)}</div>`).join('')||empty('还没有笔记',btn('create','写笔记','plus','text','note'))),
    books:()=>card('books','继续阅读',jump('records','书架'),s.byKind.book.filter(active).slice(0,2).map(t=>bookCard(s,t)).join('')||empty('暂时没有在读书目',btn('create','添加书籍','plus','text','book'))),
    inbox:()=>card('inbox','本周待排',btn('weekplan','选周计划','plus','text',v.date),f.weekPool.map(t=>`<div class="td-note">${art('circle',14)}<a href="#item/${t.id}">${h(t.title)}</a>${machine('putday','加入当天','plus',t.id)}</div>`).join('')||empty('本周没有其他待排任务')),
    review:()=>`<a class="td-review" href="#review" data-box="review">${art('review',18)}<span><b>回顾这一天</b><small>已完成 ${f.done.length} 项 · 投入 ${short(v.daily?.minutes||0)}</small></span>${art('arrow',16)}</a>`
  };
  const intro=!s.items.length?`<div class="td-first"><strong>从一件事开始</strong>${btn('chat','请助手安排今天','ai','text')}</div>`:'';
  return `<div id="today">${headline(s,v,f)}${dates(s,f)}${intro}
    <div class="dashboard td-body ${l.right.length?'':'td-one'}">
      <div class="td-main">${list}${l.left.map(k=>sections[k]()).join('')}</div>
      ${l.right.length?`<div class="td-side">${l.right.map(k=>sections[k]()).join('')}</div>`:''}
    </div>
  </div>`;
}
export function bindToday(app,desk){
  const root=desk.querySelector('#today');
  if(!root)return;
  root.ondragstart=e=>{const row=e.target.closest('[data-td-drag]');if(row)e.dataTransfer.setData('application/x-task-schedule',row.dataset.tdDrag)};
  root.ondragover=e=>{
    const dest=e.target.closest('[data-td-assign],[data-day-drop]');
    if(dest&&e.dataTransfer.types.includes('application/x-task-schedule')){e.preventDefault();dest.classList.add('td-drop')}
  };
  root.ondragleave=e=>e.target.closest('[data-td-assign],[data-day-drop]')?.classList.remove('td-drop');
  root.ondragend=()=>root.querySelectorAll('.td-drop').forEach(t=>t.classList.remove('td-drop'));
  root.ondrop=e=>{
    const dest=e.target.closest('[data-td-assign],[data-day-drop]'),id=e.dataTransfer.getData('application/x-task-schedule');
    if(!dest||!id||!app.s.map.has(id))return;
    e.preventDefault();root.ondragend();
    if(dest.dataset.dayDrop){
      const item=app.s.map.get(id),d=dest.dataset.dayDrop;
      app.editor.confirm('加入 '+fmt(d)+' 的计划','<p>'+h(item.title)+'</p><p class="muted small">追加到这一天。原有承诺和截止日期保留。</p>',()=>app.execute([{op:'commit',id,day:d,unit:'day'}],app.s.version),'加入日计划');
    }else app.editor.action('schedule',id)
  };
}
