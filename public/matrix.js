import {makeDesk,isOpenTask as active,countsForProgress} from './dense.js';
import {stageNames,stageCode,stageLabel,applyStage} from './preview-stage.js';
import {art} from './icons.js';
import {openPreviewTheme} from './preview-theme.js';
import {createOps} from './matrix-timeline-ops.js';
const d=makeDesk(),T=d.today;
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ic=(n,s=16,c='')=>`<span class="i ${c}" aria-hidden="true">${art(n,s)}</span>`;
const off=(n,b=T)=>new Date(Date.parse(b)+n*864e5).toISOString().slice(0,10);
const diff=(a,b=T)=>Math.round((Date.parse(a)-Date.parse(b))/864e5);
const md=s=>s?`${+s.slice(5,7)}月${+s.slice(8,10)}日`:'未定';
const dow=s=>new Date(s+'T00:00:00Z').getUTCDay(),WD='日一二三四五六';
const rel=s=>{if(!s)return'未定';return({'-1':'昨天',0:'今天',1:'明天',2:'后天'})[diff(s)]||md(s)};
const short=s=>{if(!s)return'未定';const n=diff(s);return n>=0&&n<3?rel(s):`${+s.slice(5,7)}/${+s.slice(8,10)}`};
const dur=m=>{const h=Math.floor(m/60),r=m%60;return[h?h+' 时':'',r||!h?r+' 分':''].filter(Boolean).join(' ')};
const mins=s=>+s.slice(0,2)*60+ +s.slice(3,5);
const hm=n=>{return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')};
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));
const task=id=>d.tasks.find(t=>t.id===id),proj=id=>d.project(id);
const pc=id=>esc(proj(id)?.color||'#7d8498'),pname=id=>proj(id)?.title||'独立任务';
const QN=['重要 · 紧急','重要 · 不急','次要 · 紧急','次要 · 不急'],PN={3:'高',2:'中',1:'低'};
const VIEWS=[['home','工作台'],['tasks','任务'],['projects','项目'],['calendar','日历'],['notes','笔记']];
const S={view:'home',day:T,tab:'open',mode:'matrix',fp:'',fl:'',showDone:true,proj:'all',pl:'',sel:'',draft:'',dq:'0',dp:'',tst:'open',tgrp:'project',tp:'',tq:'',month:T.slice(0,7),drawer:null,ai:null,timer:null,spent:0};
const main=$('#main'),dlg=$('#dlg'),pop=$('#pop'),find=$('#find'),toastEl=$('#toast');
const wide=()=>matchMedia('(min-width:1360px)').matches;

/* 紧急和重要取任务标记，日期只决定横轴彩点。 */
const dd=t=>t.due?diff(t.due):9;
const col=t=>{if(!t.due)return -1;const n=dd(t);return n<0?0:n<4?n+1:5};
const flags=t=>({important:t.important??t.priority===3,urgent:!!t.urgent});
const quad=t=>(flags(t).important?0:2)+(flags(t).urgent?0:1);
function updateMarker(t,key,value){
  if(!active(t))return;
  if(key==='urgent'){t.urgent=value;return}
  if(value===flags(t).important)return;
  t.important=value;
  if(value){t.priorPriority=t.priority;t.priority=3}
  else{t.priority=t.priorPriority??2;delete t.priorPriority}
}
function setQuad(t,q){
  updateMarker(t,'important',q<2);
  updateMarker(t,'urgent',q%2===0);
}
// Project the proposed block against every source, including read-only events.
const validDay=value=>/^(19|20|21)\d\d-\d\d-\d\d$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
const monthStep=(value,amount)=>{
 const at=new Date(value+'-01T00:00:00Z');
 at.setUTCMonth(at.getUTCMonth()+amount);
 const next=at.toISOString().slice(0,7);
 return validDay(next+'-01')?next:value;
};
const scheduled=s=>!s.taskId||countsForProgress(task(s.taskId));
function slotIssue(day,from,len,ignore=''){
 if(!validDay(day))return '日期范围为 1900 至 2199 年。';
 if(!from)return '';
 const start=mins(from),end=start+Number(len);
 if(!Number.isInteger(start)||start<0||start>=1440||!Number.isInteger(end)||end<=start)return '结束时间须晚于开始时间。';
 if(end>1440)return '时段超出当天 24:00，请提前开始或缩短时长。';
 const hit=d.slots.find(s=>scheduled(s)&&s.id!==ignore&&s.date===day&&mins(s.start)<end&&mins(s.end)>start);
 return hit?'与 '+hit.start+' 至 '+hit.end+' 的「'+hit.title+'」重叠'+(hit.google?'，该外部模拟时段只读。':'，请换个时间。'):'';
}
function scheduleIssue(){
 for(const s of d.slots){
   if(!scheduled(s))continue;
   const error=slotIssue(s.date,s.start,mins(s.end)-mins(s.start),s.id);
   if(error)return error;
 }
 return '';
}
// A linked feedback slot can move independently of the task's plan date.
const taskSlot=t=>t.time?d.slots.find(x=>x.taskId===t.id&&x.date===t.date&&x.start===t.time):null;
const planSlots=t=>d.slots.filter(s=>s.taskId===t.id&&s.date===t.date);
function movePlan(t,date){
  // Day moves take every interval on the selected day. A slot edit only
  // changes the interval the user picked, even when others share its task.
  for(const slot of planSlots(t))slot.date=date;
  t.date=date;
}
let slotSeq=0;
function syncSlot(t,s=taskSlot(t)){
  if(!t.time){if(s)d.slots.splice(d.slots.indexOf(s),1);return}
  if(!s){s={id:'s-'+t.id+'-'+(++slotSeq),taskId:t.id,google:false,done:t.done};d.slots.push(s)}
  Object.assign(s,{title:t.title,projectId:t.projectId,date:t.date,start:t.time,end:hm(mins(t.time)+t.minutes)});
  d.slots.sort((a,b)=>a.start.localeCompare(b.start));
}
function create(o){
  const t=d.addTask(o.title,o.projectId||'',o.date||S.day);if(!t)return false;
  if(o.quad!==undefined&&o.quad!=='')setQuad(t,+o.quad);
  if(+o.minutes)t.minutes=clamp(+o.minutes,5,480);
  t.time=o.time||'';t.note=o.note||'';syncSlot(t);return t;
}
function convert(f){const t=create({title:'处理：'+f.title,projectId:f.projectId,date:T,quad:0});f.taskId=t.id;f.status='跟进中';return t}
const KEYS=['tasks','slots','projects','feedback','notes','books'];
const snap=()=>JSON.stringify(Object.fromEntries(KEYS.map(k=>[k,d[k]])));
const restore=s=>{const o=JSON.parse(s);KEYS.forEach(k=>d[k].splice(0,d[k].length,...o[k]));d.sync()};
function mutate(fn,msg){
  const s=snap(),r=fn();if(r===false)return r;
  const issue=scheduleIssue();if(issue){restore(s);refresh();toast(issue);return false;}
  d.sync();refresh();const m=typeof msg==='function'?msg(r):msg;
  if(m)toast(m,()=>{restore(s);refresh()});return r;
}
let undoFn=null,toastT=0;
function toast(m,undo){
  (dlg.open?dlg:document.body).append(toastEl);undoFn=undo||null;
  toastEl.innerHTML=`<span>${esc(m)}</span>${undo?'<button data-act="undo">撤销</button>':''}`;toastEl.hidden=false;
  clearTimeout(toastT);toastT=setTimeout(()=>toastEl.hidden=true,6000);
}
const pass=t=>(!S.fp||t.projectId===S.fp)&&(!S.fl||(S.fl==='s'?t.minutes<=30:t.minutes>30));
const byRank=(a,b)=>a.done-b.done||b.priority-a.priority||dd(a)-dd(b)||(a.time||'99').localeCompare(b.time||'99');
function lists(){
  const day=d.tasks.filter(t=>t.date===S.day&&pass(t));
  return{open:day.filter(active),done:day.filter(t=>t.done),late:d.tasks.filter(t=>active(t)&&t.due&&t.due<T&&pass(t))};
}
const daySlots=()=>d.slots.filter(s=>scheduled(s)&&s.date===S.day).sort((a,b)=>a.start.localeCompare(b.start));

/* 组件 */
const opts=(a,v)=>a.map(([k,n])=>`<option value="${esc(k)}"${String(k)===String(v)?' selected':''}>${esc(n)}</option>`).join('');
const popts=(v,none='独立任务')=>opts([['',none],...d.projects.map(p=>[p.id,p.title])],v);
const ring=t=>`<button class="ck p${+t.priority}${t.done?' on':t.state==='进行中'?' run':stageCode(t)==='question'?' wait':''}" role="checkbox" aria-checked="${!!t.done}" aria-label="完成 ${esc(t.title)}" data-act="toggle" data-id="${esc(t.id)}"><i>${t.done?ic('check',10):''}</i></button>`;
const src=t=>`<span class="src"><i class="dot"></i><span class="cut">${esc(pname(t.projectId))}</span></span>`;
const tip=t=>`${t.title}，${pname(t.projectId)}，截止${rel(t.due)}，重要度${PN[t.priority]||'中'}，${t.minutes}分钟，${stageLabel(t)}`;
const focusControl=t=>{
  if(!active(t))return '';
  const selected=S.timer?.id===t.id,busy=S.timer&&!selected;
  const label=busy?'请先结束当前专注':selected?(S.timer.on?'暂停专注':'继续专注'):'开始专注';
  return `<button class="ib play" data-act="focus" data-id="${esc(t.id)}" aria-label="${label} ${esc(t.title)}" title="${label}" aria-pressed="${selected}" ${busy?'disabled':''}>${ic(selected&&S.timer.on?'stop':'play',13)}</button>`;
};
const mrow=t=>{
  const c=col(t),index=c<0||stacked.matches?c:c+6*(quad(t)%2);
  return`<li class="row${t.done?' done':''}" ${ops.attr('tasks',t.id)} data-row="${esc(t.id)}" data-col="${index}" style="--pc:${pc(t.projectId)};--f:${(c+.5)/6}">${ops.grip(t.title)}${ring(t)}<button class="tt" data-act="task" data-id="${esc(t.id)}" title="${esc(tip(t))}" aria-label="${esc(tip(t))}"><span class="cut">${esc(t.title)}</span></button>${src(t)}${ops.stage(t)}${focusControl(t)}<span class="end"><span class="min">${+t.minutes}分</span><button class="ib" data-act="menu" data-id="${esc(t.id)}" aria-label="移动或更多：${esc(t.title)}">${ic('more',15)}</button></span></li>`;
};
const lrow=t=>`<li class="row lr${t.done?' done':''}" ${ops.attr('tasks',t.id)} data-row="${esc(t.id)}" style="--pc:${pc(t.projectId)}">${ops.grip(t.title)}${ring(t)}<button class="tt" data-act="task" data-id="${esc(t.id)}" title="${esc(tip(t))}"><span class="cut">${esc(t.title)}</span></button>${ops.stage(t)}${flags(t).important&&!t.done?`<span class="fl" title="重要度高">${ic('flag',13)}</span>`:''}${src(t)}<span class="due${!t.done&&dd(t)<0?' late':!t.done&&dd(t)===0?' now':''}" title="截止${esc(rel(t.due))}">${short(t.due)}</span><span class="min">${+t.minutes}分</span>${focusControl(t)}<button class="ib" data-act="menu" data-id="${esc(t.id)}" aria-label="更多：${esc(t.title)}">${ic('more',15)}</button></li>`;
function seg(p,w=56){
  const n=Math.max(1,p.total),g=Math.min(2,w/n*.25),b=(w-g*(n-1))/n;
  return`<svg width="100%" height="6" viewBox="0 0 ${w} 6" preserveAspectRatio="none" role="img" aria-label="${p.total} 项中完成 ${p.done} 项">${Array.from({length:n},(_,i)=>`<rect x="${(i*(b+g)).toFixed(2)}" y="0" width="${b.toFixed(2)}" height="6" rx="1" fill="${esc(p.color)}" opacity="${i<p.done?1:.2}"/>`).join('')}</svg>`;
}
function evidence(p){
  const n=d.notes.find(x=>x.projectId===p.id&&x.title===p.source),nx=task(p.nextId),left=p.due?diff(p.due):null,fb=d.feedback.filter(f=>f.projectId===p.id).length;
  return`<div class="ev"><p>${esc(p.progress)}</p><dl><dt>依据</dt><dd>${n?`<button class="link cut" data-act="note" data-id="${esc(n.id)}">${esc(p.source)}</button>`:`<button class="link cut" data-act="editp" data-id="${esc(p.id)}" title="${esc(p.source||'查看项目进展')}">${esc(p.source||'查看项目进展')}</button>`}<span class="sub">${short(p.updated)} 更新</span></dd><dt>下一步</dt><dd>${nx?ring(nx)+`<button class="tt" data-act="task" data-id="${esc(nx.id)}">${esc(nx.title)}</button>`:esc(p.next)}</dd><dt>截止</dt><dd>${md(p.due)}${left===null?'':`<span class="sub">${left<0?'已过 '+-left:'还有 '+left} 天</span>`}${fb?`<span class="sub">反馈 ${fb}</span>`:''}</dd></dl><div class="acts"><button class="sec" data-act="editp" data-id="${esc(p.id)}">${ic('pencil',13)}修改</button><button class="sec" data-act="addto" data-id="${esc(p.id)}">${ic('plus',13)}任务</button><button class="sec" data-act="ptasks" data-id="${esc(p.id)}">全部 ${p.total} 项</button></div></div>`;
}
const prow=p=>`<li ${ops.attr(`projects`,p.id)} class="pr" style="--pc:${esc(p.color)}">${ops.grip(p.title)}<button class="prb" data-act="proj" data-id="${esc(p.id)}" aria-expanded="${S.sel===p.id}"><i class="dot"></i><span class="cut t">${esc(p.title)}</span><span class="cut sub" title="${esc(p.progress)}">${p.state!=='进行中'?`<span class="tag">${esc(p.state)}</span>`:''}${esc(p.progress)}</span><span class="cut sub n">→ ${esc(p.next)}</span>${seg(p)}<span class="pcount">${p.done}/${p.total}</span></button>${S.sel===p.id?`<div class="inl">${evidence(p)}</div>`:''}</li>`;
const fbrow=f=>`<li ${ops.attr(`feedback`,f.id)} class="fb" style="--pc:${pc(f.projectId)}">${ops.grip(f.title)}<span class="av" aria-hidden="true">${esc([...String(f.from)][0]||'')}</span><button class="bd" data-act="fb" data-id="${esc(f.id)}"><span class="cut" title="${esc(f.title)}">${esc(f.title)}</span><span class="cut sub">${esc(f.from)} · ${esc(f.status)} · ${short(f.date)}</span></button>${f.taskId?`<button class="ib on" data-act="task" data-id="${esc(f.taskId)}" aria-label="查看由反馈生成的任务" title="查看任务">${ic('check',14)}</button>`:`<button class="ib" data-act="fb2t" data-id="${esc(f.id)}" aria-label="转为任务：${esc(f.title)}" title="转为任务">${ic('checklist',15)}</button>`}</li>`;
const bkrow=b=>`<li ${ops.attr(`books`,b.id)} class="fb" style="--pc:${pc(b.projectId)}">${ops.grip(b.title)}<button class="bd" data-act="book" data-id="${esc(b.id)}"><span class="cut">${esc(b.title)}</span><span class="sub" style="display:flex;align-items:center;gap:8px">${+b.page} / ${+b.pages} 页<span class="pb"><i style="width:${b.page/b.pages*100}%"></i></span></span></button><button class="ib" data-act="read" data-id="${esc(b.id)}" aria-label="${esc(b.title)} 再读 10 页" title="再读 10 页">${ic('plus',15)}</button></li>`;
const nrow=n=>`<li ${ops.attr(`notes`,n.id)}>${ops.grip(n.title)}<button class="nr" data-act="note" data-id="${esc(n.id)}" style="--pc:${pc(n.projectId)}"><i class="dot"></i><span class="cut t">${esc(n.title)}</span><span class="cut sub x">${esc(n.body)}</span><span class="sub">${short(n.date)}</span></button></li>`;
const seggroup=(act,a,v,label)=>`<span class="sg" role="group" aria-label="${label}">${a.map(([k,n,t])=>`<button data-act="${act}" data-v="${k}" aria-pressed="${k===v}"${t?` aria-label="${t}" title="${t}"`:''}>${n}</button>`).join('')}</span>`;
const goto=(v,n)=>`<button class="more" data-act="view" data-v="${v}">${n}${ic('chevron',13)}</button>`;

function gapsOf(min){const s=daySlots(),o=[];let e=s[0]?mins(s[0].end):0;s.forEach((x,i)=>{if(i){const a=mins(x.start);if(a-e>=min)o.push({before:x.id,from:e,len:a-e});e=Math.max(e,mins(x.end))}});return o}
function schedule(){
  const all=daySlots(),sl=all.filter(s=>!S.fp||s.projectId===S.fp),gaps=S.fp?[]:gapsOf(60),len=a=>a.reduce((n,s)=>n+mins(s.end)-mins(s.start),0);
  const current=S.timer&&task(S.timer.id),timed=current&&sl.find(s=>s.taskId===current.id);
  const watch=current?`<span data-live-focus>${S.timer.on?'专注中':'已暂停'} ${clk()}</span>`:'';
  const live=current&&!timed&&S.day===S.timer.day?`<div class="live-focus">${ic('timer',14)}<button class="cut" data-act="task" data-id="${esc(current.id)}">${esc(current.title)}</button>${watch}</div>`:'';
  return`<section><div class="sh"><h2>日程</h2><span class="ct">${sl.length}</span><span class="sp"></span><button class="ib" data-act="newslot" aria-label="添加时段">${ic('plus',16)}</button><button class="ib" data-act="view" data-v="calendar" aria-label="打开日历">${ic('peek',15)}</button></div>${live}<ul data-mt-agenda="${S.day}">${sl.map(s=>{const g=gaps.find(x=>x.before===s.id);return`${g?`<li><button class="gap" data-act="gap" data-id="${g.from}" data-v="${g.len}">${ic('plus',11)}空档 ${dur(g.len)}</button></li>`:''}<li ${ops.slotAttr(s)} class="sl${s===timed?' focusing':''}${s.done?' done':''}${s.google?' g':''}" style="--pc:${pc(s.projectId)}">${ops.slotGrip(s)}<time>${esc(s.start)}</time><button class="sb" data-act="slot" data-id="${esc(s.id)}" title="${esc(s.start+'–'+s.end+' '+s.title)}"><span class="cut">${esc(s.title)}</span><span class="m">${s===timed?watch:s.google?'外部模拟':mins(s.end)-mins(s.start)+'分'}</span></button></li>`}).join('')||'<li class="empty">没有时段</li>'}</ul><div class="sum">${ic('timer',14)}已排 ${dur(len(sl))} · 完成 ${dur(len(sl.filter(s=>s.done)))}${S.spent>=60?` · 专注 ${dur(Math.floor(S.spent/60))}`:''}</div></section>`;
}
const stacked=matchMedia('(max-width:599px)');
stacked.addEventListener('change',()=>{if($('#mx'))render()});
function matrix(a){
  // Each column has the full date range. A deadline never determines urgency.
  const split=!stacked.matches;
  const dates=['逾期','今天','明天','后天','3 天','更晚'];
  return`<div class="mx${split?' split':''}" id="mx"><i class="guide"></i><div class="ax" role="img" aria-label="横轴为截止时间，从逾期到更晚" title="行底彩点对应截止日期，颜色表示所属项目">${(split?dates.concat(dates):dates).map(x=>`<span>${x}</span>`).join('')}</div><div class="qs">${QN.map((n,q)=>{const r=ops.order('tasks',a.filter(t=>quad(t)===q).sort(byRank)),o=r.filter(t=>!t.done);return`<div class="q" data-quad="${q}" role="group" aria-label="${n}"><div class="qh"><h3>${n}</h3><span class="sub">${o.length?`${o.length} 项 ${dur(o.reduce((m,t)=>m+t.minutes,0))}`:''}</span><button class="ib" data-act="qadd" data-v="${q}" aria-label="添加到${n}">${ic('plus',13)}</button></div><ul>${r.map(mrow).join('')}</ul>${r.length?'':'<p class="none">暂无任务</p>'}</div>`}).join('')}</div></div>`;
}
function todo(){
  const l=lists();let cur=l[S.tab];if(S.tab==='open'&&S.showDone)cur=[...cur,...l.done];
  const all=d.tasks.filter(t=>t.date===S.day&&countsForProgress(t)),dn=all.filter(t=>t.done).length,left=all.filter(t=>!t.done).reduce((n,t)=>n+t.minutes,0);
  return`<section aria-label="任务"><div class="bar">${[['open','待办'],['done','已完成'],['late','逾期']].map(([k,n])=>`<button class="tb" data-act="tab" data-v="${k}" aria-pressed="${S.tab===k}">${n}<span class="ct">${l[k].length}</span></button>`).join('')}<span class="sp"></span>${ops.control()}${seggroup('mode',[['matrix',ic('grid',14),'四象限'],['list',ic('list',14),'清单']],S.mode,'显示方式')}<button class="lk" data-act="focus" aria-label="${S.timer?.on?'暂停专注':S.timer?'继续专注':'开始专注'}">${ic(S.timer?.on?'stop':'expand',14)}专注</button></div>
  ${S.mode==='matrix'?matrix(cur):`<ul>${ops.order('tasks',[...cur].sort(byRank)).map(lrow).join('')||'<li class="empty">暂无任务</li>'}</ul>`}
  <form class="quick" data-form="quick">${ic('plus',15)}<input id="quick" name="title" aria-label="任务名称" placeholder="添加任务" autocomplete="off" value="${esc(S.draft)}"><select id="dq" name="quad" data-keep="dq" aria-label="象限">${opts(QN.map((n,i)=>[i,n]),S.dq)}</select><select id="dp" name="projectId" data-keep="dp" aria-label="关联项目">${popts(S.dp,'独立')}</select><button class="go" aria-label="添加">${ic('arrow',15)}</button></form>
  <div class="plan">${ic('calendar',14)}日计划 ${dn}/${all.length}<span class="pb"><i style="width:${all.length?dn/all.length*100:0}%"></i></span><span>余 ${dur(left)}</span><button class="lk" data-act="plan">调整计划</button></div></section>`;
}
function head(){
  const tm=S.timer,tt=tm&&task(tm.id);
  const clock=tt?`<div class="timer"><b id="clk">${clk()}</b><button class="cut" data-act="task" data-id="${esc(tt.id)}">${esc(tt.title)}</button><button class="ib" data-act="pause" aria-label="${tm.on?'暂停':'继续'}">${ic(tm.on?'stop':'play',13)}</button><button class="ib" data-act="finish" aria-label="结束专注" title="结束专注">${ic('stop',15)}</button></div>`:'';
  const add=`<button class="pri" data-act="new" aria-label="添加任务">${ic('plus',15)}<span>添加任务</span></button>`;
  if(S.view!=='home'){
    const t={tasks:['任务',d.tasks.length],projects:['项目',d.projects.length],calendar:['日历',''],notes:['笔记',d.notes.length],inbox:['反馈',d.feedback.length],books:['书架',d.books.length]}[S.view];
    return`<div class="head"><h1>${t[0]}</h1>${t[1]!==''?`<span class="ct">${t[1]}</span>`:''}<span class="sp"></span>${clock}${S.view==='notes'?`<button class="sec" data-act="newnote">${ic('pencil',14)}新笔记</button>`:''}${add}</div>`;
  }
  const n=diff(S.day),f=(S.fp?1:0)+(S.fl?1:0)+(S.showDone?0:1);
  return`<div class="head"><h1>${Math.abs(n)<3&&n!==-2?rel(S.day):'周'+WD[dow(S.day)]}</h1><span class="date">${md(S.day)}，星期${WD[dow(S.day)]}</span><button class="ib" data-act="shift" data-v="-1" aria-label="前一天">${ic('chevron',15,'flip')}</button><button class="ib" data-act="shift" data-v="1" aria-label="后一天">${ic('chevron',15)}</button>${n?'<button class="lk" data-act="day" data-v="'+T+'">回到今天</button>':''}<span class="sp"></span>${clock}<button class="ib box${f?' on':''}" data-act="filter" aria-label="筛选${f?'，已启用 '+f+' 项':''}">${ic('settings',16)}</button><button class="ib box" data-act="theme" aria-label="本模板外观" title="本模板外观">${ic('theme',16)}</button>${add}</div>`;
}
function week(){
  const m=off(-((dow(S.day)+6)%7),S.day),days=Array.from({length:7},(_,i)=>off(i,m)),load=days.map(x=>d.tasks.filter(t=>t.date===x&&countsForProgress(t)).reduce((n,t)=>n+t.minutes,0)),mx=Math.max(1,...load);
  return`<div class="week" role="group" aria-label="选择日期">${days.map((x,i)=>{const n=d.tasks.filter(t=>t.date===x&&countsForProgress(t)).length;return`<button class="day" data-act="day" data-v="${x}" data-day="${x}" aria-pressed="${x===S.day}" aria-label="${md(x)} 周${WD[dow(x)]}，${n} 项任务" title="${n} 项 · ${dur(load[i])}">周${WD[dow(x)]}<b>${+x.slice(8)}</b><i style="width:${load[i]?Math.max(4,Math.round(load[i]/mx*36)):0}px"></i></button>`}).join('')}</div>`;
}
function home(){
  const ps=d.projects.filter(p=>S.proj==='all'||(S.proj==='run'?p.state==='进行中':['等待','待启动'].includes(p.state))),fb=d.feedback.filter(f=>(!S.fp||f.projectId===S.fp)&&f.status!=='已处理'),ip=ps.find(p=>p.id===S.sel)||ps[0];
  return week()+`<div class="home"><div class="a">${todo()}<section class="pw"><div class="sh"><h2>项目进度</h2><span class="ct">${ps.length}</span><span class="sp"></span>${seggroup('pf',[['all','全部'],['run','进行中'],['wait','待推进']],S.proj,'项目状态')}${goto('projects','项目页')}</div><ul>${ops.order('projects',ps).map(prow).join('')||'<li class="empty">这个状态暂无项目</li>'}</ul></section></div>
  <div class="b">${schedule()}<section><div class="sh"><h2>未结反馈</h2><span class="ct">${fb.length}</span><span class="sp"></span>${goto('inbox','收件箱')}</div><ul>${ops.order('feedback',fb).map(fbrow).join('')||'<li class="empty">没有反馈</li>'}</ul></section><section><div class="sh"><h2>继续阅读</h2><span class="sp"></span>${goto('books','书架')}</div><ul>${ops.order('books',d.books).map(bkrow).join('')}</ul></section></div>
  <div class="c">${ip?`<section class="insp"><div class="sh"><h2>进度依据</h2></div><div style="display:flex;gap:8px;align-items:center;--pc:${esc(ip.color)};margin-bottom:4px"><i class="dot"></i><b class="cut">${esc(ip.title)}</b><span class="sp"></span><span class="sub">${ip.done}/${ip.total}</span></div>${seg(ip,212)}${evidence(ip)}</section>`:''}
  <section><div class="sh"><h2>最近记录</h2><span class="ct">${d.notes.length}</span><span class="sp"></span>${goto('notes','全部')}</div><ul>${ops.order('notes',[...d.notes].sort((a,b)=>b.date.localeCompare(a.date))).slice(0,10).map(nrow).join('')}</ul></section>
  <section class="goals"><div class="sh"><h2>目标与规划</h2></div>${goals(g=>`<div class="goal"><span class="cut">${esc(g.title)}</span><span class="sp"></span><span class="sub">${g.pct}%</span></div>`,l=>`<button class="plr" data-act="pl" data-id="${esc(l.id)}">${esc(l.title)}<span class="sp"></span><span class="sub">${l.done}/${l.total}</span></button>`)}</section></div></div>`;
}
function goals(gf,lf,pf=()=>''){
  return d.goals.map(g=>{const ls=d.plans.filter(l=>l.goalId===g.id).map(l=>{const ps=d.projects.filter(p=>p.planId===l.id);return{...l,ps,done:ps.reduce((n,p)=>n+p.done,0),total:ps.reduce((n,p)=>n+p.total,0)}}),a=ls.reduce((n,l)=>n+l.done,0),b=ls.reduce((n,l)=>n+l.total,0);return gf({...g,pct:b?Math.round(a/b*100):0})+ls.map(l=>lf(l)+l.ps.map(pf).join('')).join('')}).join('');
}
function taskGroups(){
  const q=S.tq.trim().toLowerCase(),a=d.tasks.filter(t=>(S.tst==='all'||(S.tst==='done'?t.done:S.tst==='late'?active(t)&&t.due&&t.due<T:active(t)))&&(!S.tp||t.projectId===S.tp)&&(!q||(t.title+pname(t.projectId)+t.note).toLowerCase().includes(q)));
  const kf={project:t=>t.projectId,date:t=>t.date,quad:t=>quad(t)}[S.tgrp],m=new Map();
  a.forEach(t=>{const k=kf(t);m.has(k)?m.get(k).push(t):m.set(k,[t])});
  const ks=[...m.keys()].sort((x,y)=>S.tgrp==='project'?d.projects.findIndex(p=>p.id===x)-d.projects.findIndex(p=>p.id===y):x<y?-1:1);
  return ks.map(k=>`<div class="gh">${esc(S.tgrp==='project'?pname(k):S.tgrp==='date'?md(k)+' 周'+WD[dow(k)]:QN[k])}<span class="sub">${m.get(k).length} 项 · ${dur(m.get(k).reduce((n,t)=>n+t.minutes,0))}</span></div><ul>${ops.order('tasks',m.get(k).sort(byRank)).map(lrow).join('')}</ul>`).join('')||'<p class="empty">没有符合条件的任务</p>';
}
const views={
 home,
 tasks:()=>`<div class="tools">${seggroup('tst',[['open','未完成'],['done','已完成'],['late','逾期'],['all','全部']],S.tst,'任务状态')}<select class="mini" id="tgrp" data-keep="tgrp" aria-label="分组">${opts([['project','按项目'],['date','按日期'],['quad','按象限']],S.tgrp)}</select><select class="mini" id="tp" data-keep="tp" aria-label="项目">${popts(S.tp,'全部项目')}</select>${ops.control()}<input id="tq" type="search" aria-label="筛选任务" placeholder="筛选任务" value="${esc(S.tq)}"></div><div id="tlist">${taskGroups()}</div>`,
 projects:()=>`<div class="tools"><select class="mini" id="pl" data-keep="pl" aria-label="规划">${opts([['','全部规划'],...d.plans.map(l=>[l.id,l.title])],S.pl)}</select>${S.pl?'<button class="lk" data-act="pl" data-id="">清除</button>':''}</div>`+d.goals.map(g=>d.plans.filter(l=>l.goalId===g.id&&(!S.pl||S.pl===l.id)).map(l=>`<section class="pw"><div class="gh">${esc(l.title)}<span class="sub">${esc(g.title)}</span></div><ul>${ops.order('projects',d.projects.filter(p=>p.planId===l.id)).map(prow).join('')}</ul></section>`).join('')).join(''),
 calendar(){
  const f=S.month+'-01',st=off(-((dow(f)+6)%7),f),n=diff(off(32,f).slice(0,7)+'-01',st),cells=Math.ceil(n/7)*7,ts=d.tasks.filter(t=>t.date===S.day).sort(byRank);
  return`<div class="two"><div class="a"><div class="sh"><h2>${+S.month.slice(0,4)}年${+S.month.slice(5)}月</h2><button class="ib" data-act="month" data-v="-1" aria-label="上个月">${ic('chevron',15,'flip')}</button><button class="ib" data-act="month" data-v="1" aria-label="下个月">${ic('chevron',15)}</button></div><div class="cal">${'一二三四五六日'.split('').map(x=>`<b>${x}</b>`).join('')}${Array.from({length:cells},(_,i)=>{const x=off(i,st),a=d.tasks.filter(t=>t.date===x);return`<button class="cd${x.slice(0,7)!==S.month?' out':''}${x===T?' today':''}" data-act="cday" data-v="${x}" data-day="${x}" aria-pressed="${x===S.day}" aria-label="${md(x)}，${a.length} 项任务"><strong>${+x.slice(8)}</strong>${a.slice(0,2).map(t=>`<span class="tx cut">${esc(t.title)}</span>`).join('')}${a.length?`<svg width="100%" height="5" aria-hidden="true">${a.slice(0,16).map((t,k)=>`<rect x="${k/Math.min(16,Math.max(a.length,8))*100}%" y="0" width="4%" height="5" rx="1" fill="${pc(t.projectId)}" opacity="${t.done?.35:1}"/>`).join('')}</svg><span class="sub">${a.length} 项</span>`:''}</button>`}).join('')}</div></div><div class="b">${schedule()}<section><div class="sh"><h2>${rel(S.day)}</h2><span class="ct">${ts.length}</span><span class="sp"></span>${goto('home','工作台')}</div><ul>${ops.order('tasks',ts).map(mrow).join('')||'<li class="empty">暂无任务</li>'}</ul></section></div></div>`},
 notes:()=>`<div class="grid2">${ops.order('notes',[...d.notes].sort((a,b)=>b.date.localeCompare(a.date))).map(n=>`<button ${ops.attr('notes',n.id)} class="card" data-act="note" data-id="${esc(n.id)}">${ops.grip(n.title)}<b>${esc(n.title)}</b><p>${esc(n.body)}</p><span class="sub">${esc(pname(n.projectId))} · ${md(n.date)}</span></button>`).join('')}</div>`,
 inbox:()=>`<ul class="grid2">${ops.order('feedback',d.feedback).map(fbrow).join('')}</ul>`,
 books:()=>`<ul class="grid2">${ops.order('books',d.books).map(bkrow).join('')}</ul>`
};

/* 渲染与焦点 */
const keyOf=e=>!e||e===document.body?'':e.id&&e.id!=='main'?'#'+CSS.escape(e.id):e.dataset?.act?`[data-act="${e.dataset.act}"]${e.dataset.id!==undefined?`[data-id="${CSS.escape(e.dataset.id)}"]`:''}${e.dataset.v!==undefined?`[data-v="${CSS.escape(e.dataset.v)}"]`:''}`:'';
function refocus(k,root){const e=k&&$$(k,root).find(x=>x.getClientRects().length);if(e)e.focus({preventScroll:true});return!!e}
function render(){
  const a=document.activeElement,k=keyOf(a);
  $('#top').innerHTML=`<button class="ib" id="burger" data-act="burger" aria-label="象限菜单与项目导航" aria-controls="side">${ic('menu',18)}</button><nav class="tabs" aria-label="主菜单">${VIEWS.map(([v,n])=>`<button ${v==='home'?'data-act="view"':'data-act="shortcut" aria-haspopup="dialog"'} data-v="${v}"${S.view===v?' aria-current="page"':''}>${n}</button>`).join('')}</nav><span class="sp"></span><button class="searchb" data-act="search" aria-label="搜索">${ic('search',16)}<span class="w">搜索</span><span class="w">Ctrl K</span></button><span class="sp"></span><button class="aib" data-act="ai" aria-label="工作台助手">${ic('sparkles',16)}<span class="w">工作台助手</span></button>`;
  const sl=(v,i,n,c)=>`<button data-act="view" data-v="${v}"${S.view===v?' aria-current="page"':''}>${ic(i,15)}${n}<span class="n">${c}</span></button>`;
  const viewMode=(key,icon,name)=>`<button data-act="matrixMode" data-v="${key}"${S.view==='home'&&S.mode===key?' aria-current="page"':''}>${ic(icon,15)}${name}</button>`;
  $('#side').innerHTML=viewMode('matrix','grid','四象限')+viewMode('list','list','清单')+
    `<button data-act="matrixFilter">${ic('settings',15)}筛选与显示</button>`+
    sl('inbox','feedback','反馈',d.feedback.filter(f=>f.status!=='已处理').length)+sl('notes','notes','笔记',d.notes.length)+sl('books','book','书架',d.books.length)+goals(g=>`<h2><span class="cut">${esc(g.title)}</span><span class="n">${g.pct}%</span></h2>`,l=>`<button class="pl" data-act="pl" data-id="${esc(l.id)}">${esc(l.title)}<span class="n">${l.done}/${l.total}</span></button>`,p=>`<button class="pj" data-act="editp" data-id="${esc(p.id)}" style="--pc:${esc(p.color)}"><i class="dot"></i><span class="cut">${esc(p.title)}</span><span class="n">${p.done}/${p.total}</span></button>`);
  main.innerHTML=head()+views[S.view]();
  syncMenu();
  if(a&&!a.isConnected&&!refocus(k,document))main.focus({preventScroll:true});
}
function refresh(){render();if(S.drawer&&dlg.open)drawDrawer()}

/* 抽屉 */
const F=(label,html,full)=>`<label${full?' class="full"':''}>${label}${html}</label>`;
// The example model uses the legacy values 等待 and 完成. Keep a single
// choice per stage and use the same labels as the inline menu.
const stageValue=key=>({question:'等待',done:'完成'})[key]??stageNames[key];
const taskStates=Object.entries(stageNames).map(([key,label])=>[stageValue(key),label]);
const qpick=t=>`<div class="qp" role="group" aria-label="象限">${QN.map((n,i)=>`<button ${active(t)?'':'disabled'} data-act="quad" data-id="${esc(t.id)}" data-v="${i}" aria-pressed="${quad(t)===i}">${n}</button>`).join('')}</div>`;
const relForm=(pid,dt)=>`<form class="line" data-form="related" data-pid="${esc(pid)}" data-date="${esc(dt)}"><input id="rel" name="title" aria-label="关联任务名称" placeholder="添加关联任务" autocomplete="off"><button class="go" style="height:32px" aria-label="添加">${ic('plus',15)}</button></form>`;
const draw={
 shortcut(view){
  const label=VIEWS.find(([id])=>id===view)[1];
  const add={tasks:['new','添加任务'],calendar:['newslot','添加时段'],notes:['newnote','新笔记']}[view];
  const actions=(add?`<button class="pri" data-act="${add[0]}">${ic('plus',14)}${add[1]}</button>`:'')+goto(view,'查看完整'+label);
  return [label,ops.shortcut(view,{
    actions,progress:seg,taskInfo:t=>short(t.date)+' · '+QN[quad(t)],
    button:(kind,id,body)=>`<button data-act="${kind==='project'?'editp':kind}" data-id="${esc(id)}">${body}</button>`
  })];
 },
 task(t){if(!t)return;const p=proj(t.projectId),r=d.tasks.filter(x=>x.projectId===t.projectId&&x.id!==t.id&&active(x)).slice(0,6);return['任务',`<div style="display:flex;align-items:center;gap:10px">${ring(t)}<input class="big" data-f="title" aria-label="任务名称" value="${esc(t.title)}"></div>${qpick(t)}<div class="fs">${F('项目',`<select data-f="projectId">${popts(t.projectId)}</select>`)}${F('状态',`<select data-f="state">${opts(taskStates,stageValue(stageCode(t)))}</select>`)}${F('执行日期',`<input type="date" data-f="date" value="${esc(t.date)}">`)}${F('截止',`<input type="date" data-f="due" value="${esc(t.due)}">`)}${F('开始时间',`<input type="time" data-f="time" value="${esc(t.time)}">`)}${F('预计分钟',`<input type="number" min="1" max="1440" step="1" data-f="minutes" value="${+t.minutes}">`)}${F('重要度',`<select data-f="priority">${opts([[3,'高'],[2,'中'],[1,'低']],t.priority)}</select>`)}${F('备注',`<textarea data-f="note">${esc(t.note)}</textarea>`,1)}</div><div class="acts">${!active(t)?'':`<button class="sec" data-act="focus" data-id="${esc(t.id)}">${ic('play',13)}开始专注</button><button class="sec" data-act="tomorrow" data-id="${esc(t.id)}">推到明天</button>`}<button class="sec dan" data-act="del" data-id="${esc(t.id)}">删除</button></div>${p?`<h3>项目进度<span class="ct">${p.done}/${p.total}</span></h3>${seg(p,340)}<p class="facts">${esc(p.progress)} <button class="link" data-act="editp" data-id="${esc(p.id)}">查看项目</button></p>`:''}${d.feedback.filter(f=>f.taskId===t.id).map(f=>`<h3>反馈来源</h3><button class="link" data-act="fb" data-id="${esc(f.id)}">${esc(f.title)}</button>`).join('')}<h3>关联任务</h3><ul>${r.map(x=>`<li class="row">${ring(x)}<button class="tt" data-act="task" data-id="${esc(x.id)}">${esc(x.title)}</button><span class="sub">${short(x.date)}</span></li>`).join('')}</ul>${relForm(t.projectId,t.date)}`]},
 project(p){if(!p)return;const a=d.tasks.filter(t=>t.projectId===p.id).sort(byRank),o=a.filter(t=>!t.done),fb=d.feedback.filter(f=>f.projectId===p.id);return['项目',`<input class="big" data-f="title" aria-label="项目名称" value="${esc(p.title)}">${seg(p,350)}<p class="facts">${p.total} 项任务完成 ${p.done} 项，${short(p.updated)} 更新</p><div class="fs">${F('进展',`<textarea data-f="progress">${esc(p.progress)}</textarea>`,1)}${F('进度依据',`<input data-f="source" value="${esc(p.source)}">`)}${F('状态',`<select data-f="state">${opts(['进行中','等待','待启动','已完成'].map(x=>[x,x]),p.state)}</select>`)}${F('截止',`<input type="date" data-f="due" value="${esc(p.due)}">`)}${F('规划',`<select data-f="planId">${opts(d.plans.map(l=>[l.id,l.title]),p.planId)}</select>`)}${o.length?F('下一步',`<select data-f="nextId">${opts(o.map(t=>[t.id,t.title]),p.nextId)}</select>`,1):''}</div><h3>任务<span class="ct">${a.length}</span></h3><ul>${a.map(x=>`<li class="row${x.done?' done':''}">${ring(x)}<button class="tt" data-act="task" data-id="${esc(x.id)}">${esc(x.title)}</button><span class="sub">${short(x.date)}</span></li>`).join('')}</ul>${relForm(p.id,T)}${fb.length?`<h3>反馈</h3><ul>${fb.map(fbrow).join('')}</ul>`:''}`]},
 slot(s){if(!s)return;const t=task(s.taskId);if(s.google)return['日程',`<h2>${esc(s.title)}</h2><p class="facts">${md(s.date)} ${esc(s.start)}–${esc(s.end)}<br>外部日历（模拟），只读</p>`];return['日程',`${t?`<div style="display:flex;align-items:center;gap:6px">${ring(t)}<h2 class="cut">${esc(s.title)}</h2></div>`:`<input class="big" data-f="title" aria-label="时段名称" value="${esc(s.title)}">`}<div class="fs">${F('开始',`<input type="time" data-f="start" value="${esc(s.start)}">`)}${F('结束',`<input type="time" data-f="end" value="${esc(s.end==='24:00'?'00:00':s.end)}">`)}</div><p class="facts">${esc(pname(s.projectId))} · ${md(s.date)}</p><div class="acts" style="margin-top:8px">${t?`<button class="sec" data-act="task" data-id="${esc(t.id)}">打开任务</button>`:`<button class="sec" data-act="sdone" data-id="${esc(s.id)}">${s.done?'重新打开':'标为完成'}</button><button class="sec" data-act="s2t" data-id="${esc(s.id)}">转为任务</button>`}<button class="sec dan" data-act="sdel" data-id="${esc(s.id)}">移除时段</button></div>${proj(s.projectId)?`<h3>${esc(pname(s.projectId))}</h3>${evidence(proj(s.projectId))}`:''}`]},
 fb(f){if(!f)return;return['反馈',`<h2 style="white-space:normal">${esc(f.title)}</h2><p class="facts">${esc(f.from)} · ${esc(pname(f.projectId))} · ${md(f.date)}</p><p style="font-size:14px;line-height:1.75;margin:10px 0 14px">${esc(f.body)}</p><div class="fs">${F('状态',`<select data-f="status">${opts([...new Set(['待处理','跟进中','已处理',f.status])].map(x=>[x,x]),f.status)}</select>`)}</div><div class="acts">${f.taskId?`<button class="pri" data-act="task" data-id="${esc(f.taskId)}">查看任务</button>`:`<button class="pri" data-act="fb2t" data-id="${esc(f.id)}">${ic('checklist',15)}转为任务</button>`}${proj(f.projectId)?`<button class="sec" style="height:32px" data-act="editp" data-id="${esc(f.projectId)}">查看项目</button>`:''}</div>`]},
 note(n){if(!n)return;return['笔记',`<input class="big" data-f="title" aria-label="标题" value="${esc(n.title)}"><textarea class="ta tall" data-f="body" aria-label="正文">${esc(n.body)}</textarea><div class="fs">${F('项目',`<select data-f="projectId">${popts(n.projectId,'无')}</select>`)}${F('日期',`<input type="date" data-f="date" value="${esc(n.date)}">`)}</div><button class="sec" data-act="n2t" data-id="${esc(n.id)}">${ic('checklist',14)}转为任务</button>`]},
 book(b){if(!b)return;return['阅读',`<h2>${esc(b.title)}</h2><p class="facts">${esc(pname(b.projectId))} · 已读 <span id="bp">${Math.round(b.page/b.pages*100)}</span>%</p><div class="fs">${F('当前页（共 '+ +b.pages+' 页）',`<input type="number" min="0" max="${+b.pages}" data-f="page" value="${+b.page}">`,1)}</div><div class="acts"><button class="sec" data-act="read" data-id="${esc(b.id)}">再读 10 页</button><button class="sec" data-act="bnote" data-id="${esc(b.id)}">${ic('pencil',13)}写摘录</button></div>`]},
 new(o){return[o.time?'添加时段':'添加任务',`<form data-form="new"><input class="big" name="title" id="nt" aria-label="名称" placeholder="名称" required autocomplete="off" value="${esc(o.title||'')}"><div class="fs">${F('项目',`<select name="projectId">${popts(o.projectId??S.fp)}</select>`)}${F('象限',`<select name="quad">${opts(QN.map((n,i)=>[i,n]),o.quad??S.dq)}</select>`)}${F('日期',`<input type="date" name="date" required value="${esc(S.day)}">`)}${F('开始时间',`<input type="time" name="time" ${o.time?'required':''} value="${esc(o.time||'')}">`)}${F('预计分钟',`<input type="number" name="minutes" min="5" max="480" step="5" value="30">`)}${F('备注','<textarea name="note"></textarea>',1)}</div><button class="pri">添加</button></form>`]},
 plan(){const a=d.tasks.filter(t=>t.date===S.day&&active(t)).sort(byRank);return['调整计划',`<form data-form="plan"><h2 id="pt">保留 ${a.length} 项，${dur(a.reduce((n,t)=>n+t.minutes,0))}</h2><div style="margin-top:8px">${a.map(t=>`<div class="ch" style="--pc:${pc(t.projectId)}"><i class="dot"></i><span class="bd"><span class="cut">${esc(t.title)}</span><span class="sub">${QN[quad(t)]} · ${+t.minutes} 分${t.time?' · '+esc(t.time):''}</span></span><select class="mini" name="${esc(t.id)}" data-plan="${+t.minutes}" aria-label="${esc(t.title)} 安排到">${opts([['','保留'],[1,'后一天'],[2,'后两天'],[7,'下周']],'')}</select></div>`).join('')||'<p class="empty">没有未完成的任务</p>'}</div><div class="stick"><button class="pri"${a.length?'':' disabled'}>应用调整</button></div></form>`]},
 ai(){const x=S.ai,sg=[['late','timer','把逾期任务收进今天'],['fill','calendar','用空档安排未排任务'],['defer','repeat','把不急的任务移到明天'],['feedback','feedback','把待处理反馈转成任务']];return['工作台助手',`<form class="line" style="margin:0 0 10px" data-form="ai"><input id="aiq" name="q" aria-label="想调整什么" placeholder="想调整什么" autocomplete="off" value="${esc(x?.text||'')}"><button class="go" style="height:32px" aria-label="生成改动">${ic('arrow',15)}</button></form><div class="sug">${sg.map(([k,i,n])=>`<button data-act="aik" data-v="${k}" aria-pressed="${x?.kind===k}">${ic(i,15)}${n}</button>`).join('')}</div>${x?`<h3>改动预览<span class="ct">${x.items.length}</span></h3>${x.items.map((c,i)=>`<label class="ch"><input type="checkbox" data-aii="${i}"${c.off?'':' checked'}><span class="bd"><span class="cut">${esc(c.t)}</span><span class="sub"><del>${esc(c.a)}</del> → <ins>${esc(c.b)}</ins></span></span></label>`).join('')||'<p class="empty">没有需要改动的内容</p>'}${x.items.length?`<div class="stick"><button class="pri" id="aigo" data-act="aigo">应用 ${x.items.filter(c=>!c.off).length} 项</button><button class="sec" style="height:32px" data-act="aino">放弃</button></div>`:''}`:''}`,'本地模拟']}
};
const getter={shortcut:v=>v,task,project:proj,slot:id=>d.slots.find(x=>x.id===id),fb:id=>d.feedback.find(x=>x.id===id),note:id=>d.notes.find(x=>x.id===id),book:id=>d.books.find(x=>x.id===id),new:o=>o,plan:()=>1,ai:()=>1};
let backKey='';
function drawDrawer(){
  const {kind,id}=S.drawer,r=draw[kind](getter[kind](id));if(!r){dlg.close();return}
  const a=document.activeElement,k=dlg.contains(a)?keyOf(a):'',keep=dlg.contains(toastEl);if(keep)document.body.append(toastEl);
  dlg.innerHTML=`<div class="dh"><h2 id="dt">${r[0]}</h2>${r[2]?`<span class="ct">${r[2]}</span>`:''}<span class="sp"></span><button class="ib" data-act="close" aria-label="关闭">${ic(kind==='shortcut'?'plus':'chevron',17)}</button></div><div class="db">${r[1]}</div>`;
  if(keep)dlg.append(toastEl);
  if(!dlg.open)dlg.showModal();else if(k)refocus(k,dlg)||$('[data-act=close]',dlg).focus();
}
function open(kind,id){
  if(!dlg.open)backKey=keyOf(document.activeElement);
  closeNav();S.drawer={kind,id};drawDrawer();dlg.scrollTop=0;
  (kind==='new'?$('#nt'):kind==='ai'?$('#aiq'):$('[data-act=close]',dlg)).focus();
}
dlg.addEventListener('close',()=>{S.drawer=null;document.body.append(toastEl);refocus(backKey,document)});
[dlg,find].forEach(x=>x.addEventListener('mousedown',e=>{if(e.target===x){const r=x.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)x.close()}}));
const desktop=matchMedia('(min-width:1200px)');
const reviewToggle=window.frameElement?.ownerDocument.querySelector('#review-toggle');
let showProjects=true,showAlongside=false;
const outerOpen=()=>reviewToggle?.getAttribute('aria-expanded')==='true';
function syncMenu(){
  const visible=desktop.matches?(outerOpen()?showAlongside:showProjects):document.body.classList.contains('nav-open');
  document.body.classList.toggle('noside',desktop.matches&&!visible);
  $('#burger')?.setAttribute('aria-expanded',String(visible));
}
function closeNav(){document.body.classList.remove('nav-open');syncMenu()}
desktop.addEventListener('change',closeNav);
if(reviewToggle)new MutationObserver(()=>{
  showAlongside=false;
  closeNav();
}).observe(reviewToggle,{attributes:true,attributeFilter:['aria-expanded']});

function setField(kind,o,f,v,el){
  const priorSlot=kind==='task'?taskSlot(o):null;
  if(f==='title'&&!v.trim()){el.value=o.title;return}
const reject=message=>{el.value=o[f]==='24:00'?'00:00':o[f];toast(message)};
  if((f==='date'||f==='due'&&v)&&!validDay(v))return reject('请选择 1900 至 2199 年之间的日期。');
  if(kind==='task'&&f==='date'){
    for(const slot of planSlots(o)){
      const error=slotIssue(v,slot.start,mins(slot.end)-mins(slot.start),slot.id);
      if(error)return reject(error);
    }
  }
  if(kind==='task'&&['time','minutes'].includes(f)){
    const value={...o,[f]:v};
    if(!Number.isInteger(+value.minutes)||+value.minutes<1||+value.minutes>1440)return reject('时长须为 1 至 1440 分钟。');
    const issue=slotIssue(value.date,value.time,+value.minutes,priorSlot?.id);
    if(issue)return reject(issue);
  }
  if(kind==='task'){
    if(f==='state'&&!countsForProgress(o)&&v!=='已取消'){
      for(const slot of d.slots.filter(s=>s.taskId===o.id)){
        const error=slotIssue(slot.date,slot.start,mins(slot.end)-mins(slot.start),slot.id);
        if(error)return reject(error);
      }
    }
    if(f==='state'){applyStage(d,o,v);if(!active(o)&&S.timer?.id===o.id)S.timer=null}
    else if(f==='minutes')el.value=o.minutes=+v;
    else if(f==='priority'){o.priority=+v;o.important=o.priority===3;delete o.priorPriority}
    else if(f==='date')movePlan(o,v);
    else o[f]=f==='title'?v.trim():v;
    if(['time','minutes'].includes(f))syncSlot(o,priorSlot);
    $$('.qp button',dlg).forEach((b,i)=>b.setAttribute('aria-pressed',quad(o)===i));
  }else if(kind==='slot'){
    if(f==='title')o.title=v.trim();
    else{const s=f==='start'?v:o.start,e=f==='end'?(v==='00:00'?'24:00':v):o.end;
      if(!s||!e||mins(e)<=mins(s))return reject('结束时间要晚于开始时间');const issue=slotIssue(o.date,s,mins(e)-mins(s),o.id);if(issue)return reject(issue);
      const t=task(o.taskId);if(t&&taskSlot(t)===o){t.time=s;t.minutes=mins(e)-mins(s)}
      o.start=s;o.end=e;
    }
  }else if(kind==='book'){el.value=o.page=clamp(Math.round(+v)||0,0,o.pages);$('#bp').textContent=Math.round(o.page/o.pages*100)}
  else{if(f==='date'&&!v){el.value=o.date;return}o[f]=f==='title'?v.trim():v;if(kind==='project')o.updated=T}
  d.sync();render();if(kind==='task'&&['state','projectId'].includes(f)||kind==='project'&&['state','nextId'].includes(f))drawDrawer();
}

/* 助手 */
function propose(kind,text=''){
  const items=[];
  if(kind==='late')d.tasks.filter(t=>active(t)&&t.date<T).forEach(t=>items.push({t:t.title,a:md(t.date),b:'今天',run(){movePlan(task(t.id),T)}}));
  if(kind==='defer')d.tasks.filter(t=>t.date===T&&active(t)&&!t.time&&quad(t)%2).forEach(t=>items.push({t:t.title,a:'今天',b:'明天',run(){task(t.id).date=off(1)}}));
  if(kind==='feedback')d.feedback.filter(f=>!f.taskId&&f.status==='待处理').forEach(f=>items.push({t:f.title,a:f.status,b:'今天的任务，'+pname(f.projectId),run(){convert(getter.fb(f.id))}}));
  if(kind==='fill'){
    const s=d.slots.filter(x=>scheduled(x)&&x.date===T).sort((a,b)=>a.start.localeCompare(b.start)),g=[];let e=540;
    [...s,{start:'21:00',end:'21:00'}].forEach(x=>{const a=mins(x.start);if(a-e>=15)g.push([e,a]);e=Math.max(e,mins(x.end))});
    d.tasks.filter(t=>t.date===T&&active(t)&&!t.time).sort(byRank).forEach(t=>{const h=g.find(x=>x[1]-x[0]>=t.minutes);if(!h)return;const at=hm(h[0]);h[0]+=t.minutes+5;items.push({t:t.title,a:'未排时段',b:at+'–'+hm(mins(at)+t.minutes),run(){const x=task(t.id);x.time=at;syncSlot(x)}})});
  }
  if(kind==='add'){const p=d.projects.find(p=>text.includes(p.title.split(' ')[0]));items.push({t:text,a:'无',b:'新任务，今天，'+(p?p.title:'独立任务'),run(){create({title:text,projectId:p?.id,date:T,quad:0})}})}
  S.ai={kind,text,items};drawDrawer();
}
/* 专注 */
const clk=()=>{const s=S.timer.sec;return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0')};
setInterval(()=>{if(S.timer?.on){
  S.timer.sec++;S.spent++;
  const e=$('#clk');if(e)e.textContent=clk();
  const live=$('[data-live-focus]');if(live)live.textContent='专注中 '+clk();
}},1000);

/* 浮层 */
let popKey='',shut={k:'',t:0};
pop.addEventListener('toggle',e=>{if(e.newState==='closed')shut={k:popKey,t:Date.now()}});
function popup(btn,html){
  const k=keyOf(btn);if(shut.k===k&&Date.now()-shut.t<250){shut.k='';return}
  popKey=k;pop.innerHTML=html;const r=btn.getBoundingClientRect();pop.showPopover();
  const w=pop.offsetWidth,h=pop.offsetHeight;
  pop.style.left=clamp(r.right-w,8,innerWidth-w-8)+'px';pop.style.top=(r.bottom+h+8>innerHeight?Math.max(8,r.top-h-4):r.bottom+4)+'px';
  $('button,select',pop)?.focus({preventScroll:true});
}
const mi=(act,id,v,i,n,on)=>`<button class="mi" data-act="${act}" data-id="${esc(id)}" data-v="${esc(v)}"${on===undefined?'':` aria-pressed="${on}"`}>${ic(i,15)}<span class="cut">${n}</span></button>`;
const filterH=()=>`<h3>来源项目</h3><div class="in"><select class="mini" id="fp" data-keep="fp" aria-label="来源项目">${popts(S.fp,'全部项目')}</select></div><h3>预计时长</h3><div class="in">${seggroup('fl',[['','不限'],['s','30 分内'],['l','更长']],S.fl,'预计时长')}</div><hr>${mi('sd','','','check','同时显示已完成',S.showDone)}${mi('clear','','','repeat','清除筛选')}`;
const repop=h=>{const k=keyOf(document.activeElement);pop.innerHTML=h;refocus(k,pop)};

/* 搜索 */
function hits(q){
  q=q.trim().toLowerCase();const m=(...a)=>!q||a.join(' ').toLowerCase().includes(q),r=[];
  const add=(arr,act,i,label,sub,body=()=>'')=>arr.filter(x=>m(x.title,sub(x),body(x))).slice(0,q?8:4).forEach(x=>r.push(`<button data-act="${act}" data-id="${esc(x.id)}">${ic(i,15)}<span class="cut">${esc(x.title)}</span><span class="sub">${esc(sub(x)||label)}</span></button>`));
  add(d.tasks,'task','checklist','任务',x=>pname(x.projectId),x=>x.note);add(d.projects,'editp','folder','项目',x=>x.state,x=>x.progress+x.source);
  add(d.feedback,'fb','feedback','反馈',x=>x.from,x=>x.body);add(d.notes,'note','notes','笔记',x=>pname(x.projectId),x=>x.body);add(d.books,'book','book','书',()=>'书架');add(d.slots,'slot','calendar','日程',x=>x.start+' 日程');
  return r.join('')||'<p class="empty">没有找到匹配内容</p>';
}
function search(){if(dlg.open)dlg.close();find.innerHTML=`<div class="fi">${ic('search',17)}<input id="fq" aria-label="搜索" placeholder="搜索任务、项目、反馈和笔记" autocomplete="off"></div><div id="hits">${hits('')}</div>`;find.showModal();$('#fq').focus()}

/* 动作 */
function pickDay(v){if(!validDay(v)){toast('日期范围为 1900 至 2199 年。');return}S.day=v;S.month=v.slice(0,7);S.dq=diff(v)>1?'1':'0'}
const act={
 shortcut(_,v){open('shortcut',v)},
 view(_,v){if(dlg.open)dlg.close();S.view=v;closeNav();render();scrollTo(0,0)},
 burger(){
   if(desktop.matches){
     if(outerOpen())showAlongside=!showAlongside;
     else showProjects=!showProjects;
   }
   else{document.body.classList.add('nav-open');$('#side button').focus()}
   syncMenu();
 },
 matrixMode(_,v){S.mode=v;act.view('','home')},
 matrixFilter(){act.view('','home');$('#main [data-act=filter]').click()},
 search,close(){dlg.close()},undo(){const f=undoFn;toastEl.hidden=true;undoFn=null;f?.()},
 day(_,v){pickDay(v);if(S.tab==='late')S.tab='open';render()},cday(_,v){pickDay(v);render()},
 shift(_,v){pickDay(off(+v,S.day));render()},
 month(_,v){const target=monthStep(S.month,+v);if(target===S.month){toast('日期范围为 1900 至 2199 年。');return}const last=+off(-1,off(32,target+'-01').slice(0,7)+'-01').slice(8);pickDay(target+'-'+String(Math.min(last,+S.day.slice(8))).padStart(2,'0'));render()},
 tab(_,v){S.tab=v;render()},mode(_,v){S.mode=v;render()},pf(_,v){S.proj=v;render()},tst(_,v){S.tst=v;render()},
 toggle(id){mutate(()=>{const t=d.toggle(id);if(t?.done&&S.timer?.id===id)S.timer=null;return t||false},t=>{const p=proj(t.projectId);return`${t.done?'已完成':'已重新打开'}「${t.title}」${p?`，${p.title} ${p.done}/${p.total}`:''}`})},
 task(id){open('task',id)},editp(id){open('project',id)},slot(id){open('slot',id)},fb(id){open('fb',id)},note(id){open('note',id)},book(id){open('book',id)},
 new(){open('new',{})},newslot(){const s=daySlots();let e=540;for(const slot of s){if(mins(slot.start)>=e+30)break;e=Math.max(e,mins(slot.end))}open('new',{time:hm(Math.min(e,1410))})},addto(id){open('new',{projectId:id})},
 plan(){open('plan')},ai(){open('ai')},
 proj(id){S.sel=S.sel===id&&!(wide()&&S.view==='home')?'':id;render()},
 pl(id){S.pl=id;S.view='projects';closeNav();render();scrollTo(0,0)},
 ptasks(id){S.tp=id;S.tst='all';S.tq='';if(dlg.open)dlg.close();act.view('','tasks')},
 qadd(_,v){S.dq=v;render();$('#quick').focus()},
 quad(id,v){const t=task(id);if(!active(t)||quad(t)===+v)return;mutate(()=>setQuad(t,+v),`已移到「${QN[v]}」，截止日不变`)},
 menu(id,_,b){const t=task(id);if(t)popup(b,`${active(t)?`<h3>移到象限</h3>${QN.map((n,i)=>mi('quad',id,i,quad(t)===i?'check':'arrow',n,quad(t)===i)).join('')}<hr>`:''}${mi('task',id,'','peek','打开详情')}${!active(t)?'':mi('focus',id,'','play','开始专注')+mi('tomorrow',id,'','calendar','推到明天')}${mi('del',id,'','circle','删除')}`)},
 tomorrow(id){mutate(()=>{movePlan(task(id),off(1))},'已推到明天')},
 del(id){const t=task(id);if(dlg.open&&S.drawer.kind==='task'&&S.drawer.id===id)dlg.close();mutate(()=>{d.tasks.splice(d.tasks.indexOf(t),1);for(let i=d.slots.length;i--;)if(d.slots[i].taskId===id)d.slots.splice(i,1);d.feedback.forEach(f=>{if(f.taskId===id){delete f.taskId;f.status='待处理'}});if(S.timer?.id===id)S.timer=null},`已删除「${t.title}」`)},
 focus(id){
  if(S.timer){
    if(id&&id!==S.timer.id){toast('请先结束当前专注');return}
    S.timer.on=!S.timer.on;render();return;
  }
  const o=lists().open.sort(byRank),t=id?task(id):o.find(x=>x.state==='进行中')||o[0];if(!t){toast('没有可专注的任务');return}
  if(!active(t))return;
  S.timer={id:t.id,day:S.day,sec:0,on:true};if(dlg.open)dlg.close();render()},
 pause(){S.timer.on=!S.timer.on;render()},finish(){const total=clk();S.timer=null;render();toast('本次专注 '+total)},
 filter(_,__,b){popup(b,filterH())},theme(_,__,b){openPreviewTheme(b)},
 fl(_,v){S.fl=v;repop(filterH());render()},sd(){S.showDone=!S.showDone;repop(filterH());render()},clear(){S.fp=S.fl='';S.showDone=true;repop(filterH());render()},
 gap(from,len,b){const a=d.tasks.filter(t=>t.date===S.day&&active(t)&&!t.time&&t.minutes<=+len).sort(byRank).slice(0,8);popup(b,`<h3>${hm(+from)} 起安排</h3>${a.map(t=>mi('place',t.id,hm(+from),'plus',esc(t.title)+' · '+t.minutes+'分')).join('')||'<p class="empty">没有合适的任务</p>'}`)},
 place(id,v){mutate(()=>{const t=task(id);t.time=v;syncSlot(t)},`已排到 ${v}`)},
 sdone(id){mutate(()=>{const s=getter.slot(id);s.done=!s.done},'时段已更新')},
 sdel(id){const s=getter.slot(id);dlg.close();mutate(()=>{const t=task(s.taskId);if(t&&taskSlot(t)===s)t.time='';d.slots.splice(d.slots.indexOf(s),1)},'已移除时段')},
 s2t(id){const s=getter.slot(id);mutate(()=>{const t=create({title:s.title,projectId:s.projectId,date:s.date,quad:0,minutes:mins(s.end)-mins(s.start)});t.time=s.start;s.taskId=t.id;S.drawer={kind:'task',id:t.id}},'已转为任务')},
 fb2t(id){const f=getter.fb(id);if(f&&!f.taskId)mutate(()=>convert(f),t=>`已转为今天的任务，归入${pname(t.projectId)}`)},
 n2t(id){const n=getter.note(id);mutate(()=>create({title:'跟进：'+n.title,projectId:n.projectId,date:T,quad:1,note:n.body}),'已转为今天的任务')},
 read(id){const b=getter.book(id);mutate(()=>{if(b.page>=b.pages)return false;b.page=Math.min(b.pages,b.page+10)},()=>`《${b.title}》读到第 ${b.page} 页`)},
 newnote(){const n={id:'nx'+Date.now(),title:'未命名笔记',body:'',projectId:'',date:T};d.notes.push(n);render();open('note',n.id)},
 bnote(id){const b=getter.book(id),n={id:'nx'+Date.now(),title:b.title+' 摘录',body:'第 '+b.page+' 页\n',projectId:b.projectId||'',date:T};d.notes.push(n);render();open('note',n.id)},
 aik(_,v){propose(v)},aino(){S.ai=null;drawDrawer()},
 aigo(){const a=S.ai.items.filter(c=>!c.off);if(!a.length)return;S.ai=null;mutate(()=>a.forEach(c=>c.run()),`已应用 ${a.length} 项改动`)}
};
const STAY=['fl','sd','clear'];
document.addEventListener('click',e=>{
  if(e.target.id==='scrim'){closeNav();return}
  const b=e.target.closest('[data-act]');if(!b)return;const {act:n,id,v}=b.dataset;
  if(pop.contains(b)&&!STAY.includes(n)){pop.hidePopover();shut.k=''}
  if(find.contains(b))find.close();
  act[n]?.(id,v,b);
});
document.addEventListener('submit',e=>{
  const f=e.target.closest('[data-form]');if(!f)return;e.preventDefault();const o=Object.fromEntries(new FormData(f)),k=f.dataset.form;
  if(k==='quick'){if(!o.title.trim()){$('#quick').focus();return}S.draft='';if(S.tab!=='open')S.tab='open';mutate(()=>create(o),t=>`已添加「${t.title}」`);$('#quick').focus()}
  if(k==='new'){if(!o.title.trim())return;const issue=slotIssue(o.date,o.time,Number(o.minutes)||30);if(issue){toast(issue);return}dlg.close();mutate(()=>create(o),t=>`已添加到${rel(t.date)}`)}
  if(k==='related'){if(!o.title.trim())return;mutate(()=>create({title:o.title,projectId:f.dataset.pid,date:f.dataset.date}),t=>`已添加「${t.title}」`);$('#rel')?.focus()}
  if(k==='plan'){const m=Object.entries(o).filter(x=>x[1]);dlg.close();if(m.length)mutate(()=>m.forEach(([id,n])=>{const t=task(id);movePlan(t,off(+n,t.date))}),`已调整 ${m.length} 项任务`)}
  if(k==='ai'){const q=o.q.trim();if(q)propose(/逾期|过期/.test(q)?'late':/反馈/.test(q)?'feedback':/空档|时段|排/.test(q)?'fill':/推迟|明天|减负|太多/.test(q)?'defer':'add',q)}
});
document.addEventListener('change',e=>{
  const x=e.target,s=x.dataset;
  if(s.keep){S[s.keep]=x.value;if(s.keep==='fp')S.dp=x.value;if(!['dq','dp'].includes(s.keep))render()}
  else if(s.f&&S.drawer)setField(S.drawer.kind,getter[S.drawer.kind](S.drawer.id),s.f,x.value,x);
  else if(s.plan){const a=$$('[data-plan]',dlg).filter(y=>!y.value);$('#pt').textContent=`保留 ${a.length} 项，${dur(a.reduce((n,y)=>n+ +y.dataset.plan,0))}`}
  else if(s.aii){S.ai.items[+s.aii].off=!x.checked;const n=S.ai.items.filter(c=>!c.off).length;$('#aigo').textContent=`应用 ${n} 项`;$('#aigo').disabled=!n}
});
document.addEventListener('input',e=>{
  if(e.target.id==='quick')S.draft=e.target.value;
  if(e.target.id==='tq'){S.tq=e.target.value;$('#tlist').innerHTML=taskGroups()}
  if(e.target.id==='fq')$('#hits').innerHTML=hits(e.target.value);
});
document.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();if(!find.open)search();return}
  if(e.key==='/'&&!dlg.open&&!find.open&&!e.target.closest('input,textarea,select')){e.preventDefault();search();return}
  if(e.key==='Escape'&&document.body.classList.contains('nav-open')){closeNav();$('#burger').focus()}
  if(e.isComposing)return;
  const box=find.open?find:pop.contains(e.target)?pop:null;
  if(box&&!e.target.matches('select')&&(e.key==='ArrowDown'||e.key==='ArrowUp')){
    const a=$$(box===find?'#fq,#hits button':'button,select',box),i=a.indexOf(document.activeElement);e.preventDefault();a[(i+(e.key==='ArrowDown'?1:-1)+a.length)%a.length]?.focus()}
  if(e.key==='Enter'&&e.target.id==='fq'){e.preventDefault();$('#hits button')?.click()}
});
/* 悬停与焦点高亮坐标列 */
function hot(e){
  const m=$('#mx');if(!m)return;
  const index=Number(e.target.closest?.('#mx .row')?.dataset.col);
  $('.ax .hot',m)?.classList.remove('hot');
  if(index>=0){
    m.dataset.hot=index;m.style.setProperty('--g',index);
    $('.ax',m).children[index]?.classList.add('hot');
  }else delete m.dataset.hot;
}
document.addEventListener('mouseover',hot);document.addEventListener('focusin',hot);
const ops=createOps({d,root:main,day:()=>S.day,render:refresh,toast,slotIssue,esc,
  mutate:(message,fn)=>mutate(fn,message),
  markers:flags,updateMarker,endFocus(id){if(S.timer?.id===id)S.timer=null},
  transfer(id,zone){
    if(zone.quad!==undefined)act.quad(id,zone.quad);
    else if(task(id).date!==zone.day)mutate(()=>{movePlan(task(id),zone.day)},'已移到'+rel(zone.day));
  }
});
render();
