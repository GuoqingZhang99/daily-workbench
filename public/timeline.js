import {makeDesk,isOpenTask,countsForProgress} from './dense.js';
import {stageChoices} from './preview-stage.js';
import {art} from './icons.js';
import {openPreviewTheme,roomyRows,rememberRows} from './preview-theme.js';
import {createOps} from './matrix-timeline-ops.js';

const d=makeDesk(),T=d.today,DAY=864e5;
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const RM=matchMedia('(prefers-reduced-motion: reduce)');
const shift=(iso,n)=>new Date(Date.parse(iso)+n*DAY).toISOString().slice(0,10);
const diff=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/DAY);
const dow=iso=>(new Date(Date.parse(iso)).getUTCDay()+6)%7;
const WD='一二三四五六日';
const md=iso=>iso?`${+iso.slice(5,7)}月${+iso.slice(8,10)}日`:'未定';
const rel=iso=>({'0':'今天','1':'明天','-1':'昨天'})[diff(T,iso)]||md(iso);
const mm=s=>+s.slice(0,2)*60+ +s.slice(3,5);
const hm=n=>{return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0')};
const span=m=>(m>=60?Math.floor(m/60)+' 小时 ':'')+(m%60||m<60?m%60+' 分':'');
const ic=(n,s=16)=>`<span class="ic" aria-hidden="true">${art(n,s)}</span>`;
const at=o=>Object.entries(o).filter(([,v])=>v!==undefined&&v!==null&&v!==false).map(([k,v])=>v===true?' '+k:` ${k}="${esc(v)}"`).join('');
const B=(a,v,inner,o={})=>{const{c='',l,...r}=o;return `<button type="button" class="${c}" data-a="${a}" data-v="${esc(v)}" data-k="${a}:${esc(v)}"${l?` aria-label="${esc(l)}" title="${esc(l)}"`:''}${at(r)}>${inner}</button>`};
const opts=(list,cur)=>list.map(([v,t])=>`<option value="${esc(v)}"${String(v)===String(cur)?' selected':''}>${esc(t)}</option>`).join('');
const ICON={p1:'bolt',p2:'board',p3:'book',p4:'chart',p5:'image',p6:'quote',p7:'mountain',p8:'travel',p9:'folder',p10:'database',p11:'rise',p12:'review'};
const VIEWS=[['home','工作台'],['tasks','任务'],['projects','项目'],['calendar','日历'],['note','笔记']];

const S={view:'home',date:T,tab:'open',focus:null,detail:null,exp:false,zen:false,gantt:true,hideDone:false,roomy:roomyRows(),psort:'due',more:false,
 quick:{t:'',p:null,d:''},f:{q:'',st:'open',p:'',g:'date'},month:T.slice(0,7),lib:{},run:null,ai:null,edit:false,back:'',nextK:''};
let F=null,PV=new Set(),down=false,pend=false,popKey='',undoFn=null,toastT=0,seq=0;

const P=id=>d.project(id);
const task=id=>d.tasks.find(t=>t.id===id);
const col=id=>P(id)?.color||'#77809a';
const slotOf=id=>d.slots.find(s=>s.taskId===id);
const visibleSlot=s=>!s.taskId||countsForProgress(task(s.taskId));
const isOver=t=>isOpenTask(t)&&!!t.due&&t.due<T;
const openFb=()=>d.feedback.filter(f=>f.status!=='已转任务'&&f.status!=='已处理');
const planOf=p=>d.plans.find(x=>x.id===p?.planId);
const goalOf=p=>d.goals.find(x=>x.id===planOf(p)?.goalId);
const idsOf=(t,id)=>t==='project'?[id]:d.projects.filter(p=>t==='plan'?p.planId===id:planOf(p)?.goalId===id).map(p=>p.id);
const stat=ids=>{const a=d.tasks.filter(t=>countsForProgress(t)&&ids.includes(t.projectId));return{done:a.filter(t=>t.done).length,total:a.length}};
const projOpts=cur=>opts([['','独立'],...d.projects.map(p=>[p.id,p.title])],cur);
const minOpts=cur=>opts([...new Set([15,25,30,40,45,60,90,120,+cur])].sort((a,b)=>a-b).map(m=>[m,m+' 分']),cur);

const KEYS=['projects','tasks','slots','feedback','notes','books'];
const snap=()=>structuredClone(Object.fromEntries(KEYS.map(k=>[k,d[k]])));
const restore=s=>{KEYS.forEach(k=>d[k].splice(0,d[k].length,...s[k]));d.sync()};
function act(msg,fn){
 const b=snap();
 if(fn()===false)return;
 const issue=scheduleIssue();
 if(issue){restore(b);render();toast(issue);return}
 d.sync();render();toast(msg,()=>{restore(b);render()});
}
function toast(msg,undo){clearTimeout(toastT);undoFn=undo||null;$('#toast').innerHTML=`<div><span class="el">${esc(msg)}</span>${undo?B('undo','','撤销'):'<i></i>'}</div>`;toastT=setTimeout(()=>{$('#toast').innerHTML=''},6000)}

// Project the proposed block against every source, including read-only events.
const validDay=value=>/^(19|20|21)\d\d-\d\d-\d\d$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
const monthStep=(value,amount)=>{
 const at=new Date(value+'-01T00:00:00Z');
 at.setUTCMonth(at.getUTCMonth()+amount);
 const next=at.toISOString().slice(0,7);
 return validDay(next+'-01')?next:value;
};
function slotIssue(day,from,len,ignore=''){
 if(!validDay(day))return '日期范围为 1900 至 2199 年。';
 if(!from)return '';
 const start=mm(from),end=start+Number(len);
 if(!Number.isInteger(start)||start<0||start>=1440||!Number.isInteger(end)||end<=start)return '结束时间须晚于开始时间。';
 if(end>1440)return '时段超出当天 24:00，请提前开始或缩短时长。';
 const hit=d.slots.find(s=>visibleSlot(s)&&s.id!==ignore&&s.date===day&&mm(s.start)<end&&mm(s.end)>start);
 return hit?'与 '+hit.start+' 至 '+hit.end+' 的「'+hit.title+'」重叠'+(hit.google?'，该外部模拟时段只读。':'，请换个时间。'):'';
}
function scheduleIssue(){
 for(const s of d.slots){
   if(!visibleSlot(s))continue;
   const error=slotIssue(s.date,s.start,mm(s.end)-mm(s.start),s.id);
   if(error)return error;
 }
 return '';
}
function moveTask(t,date){t.date=date;const s=slotOf(t.id);if(s)s.date=date}
function moveToDay(id,{day}){
 const t=task(id);
 if(!isOpenTask(t)||!validDay(day)||t.date===day)return;
 if(S.run?.id===id)return toast('请先结束这项任务的专注计时。');
 act('已移到'+rel(day)+'：'+t.title,()=>moveTask(t,day));
}
function setTime(t,time,min){
 t.time=time;t.minutes=min;
 const i=d.slots.findIndex(s=>s.taskId===t.id);
 if(!time){if(i>=0)d.slots.splice(i,1);return}
 const v={title:t.title,date:t.date,taskId:t.id,projectId:t.projectId,start:time,end:hm(mm(time)+min),done:t.done,google:false};
 if(i>=0)Object.assign(d.slots[i],v);else d.slots.push({id:'sx'+(++seq),...v});
 d.slots.sort((a,b)=>a.start.localeCompare(b.start));
}
function toTask(f){const t=d.addTask(f.title,f.projectId||'',T);if(!t)return;f.status='跟进中';f.taskId=t.id;return t}

/* 小部件 */
const tag=id=>P(id)?B('focus','project:'+id,`<i class="dot"></i><span>${esc(P(id).title)}</span>`,{c:'tag',l:'聚焦项目 '+P(id).title,'data-p':id,style:'--c:'+col(id)}):'<span class="tag"><i class="dot"></i><span>独立</span></span>';
const segs=(list,label)=>`<span class="segs" role="img" aria-label="${esc(label)}">${[...list].sort((a,b)=>b.done-a.done).map(t=>`<i class="${t.done?'f':''}" style="--c:${esc(col(t.projectId))}"></i>`).join('')}</span>`;
const pseg=p=>segs(d.tasks.filter(t=>countsForProgress(t)&&t.projectId===p.id),`完成 ${p.done}/${p.total}`);
const pic=(p,s=13)=>`<span class="pi">${ic(ICON[p.id]||'projects',s)}</span>`;
const check=(t,on)=>B('toggle',t.id,`<i>${ic('check',10)}</i>`,{c:'ck'+(on?' on':''),l:(t.done?'恢复 ':'完成 ')+t.title,'aria-pressed':String(!!t.done)});

function row(t,o={}){
 const run=S.run?.id===t.id,due=isOpenTask(t)&&t.due===T?'<span class="due">今天到期</span>':'';
 const cls=['task',o.lead&&'lead',t.done&&'done',S.detail?.type==='task'&&S.detail.id===t.id&&'sel',PV.has(t.id)&&'pv'].filter(Boolean).join(' ');
 const flag=isOpenTask(t)?((t.important??t.priority===3)?ic('flag',12):'')+(t.urgent?ic('bolt',12):''):'';
 const title=B('open','task:'+t.id,`<span class="el">${esc(t.title)}</span>${flag}`,{c:'tt',title:t.title});
 const acts=`<span class="acts">${isOpenTask(t)?B('play',t.id,ic(run?'stop':'play',13),{c:'ib sm pl'+(run?' on':''),l:(run?'停止计时 ':'开始计时 ')+t.title}):''}${B('more',t.id,ic('more',15),{c:'ib sm',l:'更多操作 '+t.title})}</span>`;
 if(o.lead)return `<div class="${cls}" ${ops.attr('tasks',t.id,'lead')}>${ops.grip(t.title)}${check(t)}<div class="bd2">${title}<div class="mt">${ops.stage(t)}${tag(t.projectId)}<span>${ic('clock',12)}${t.time?esc(t.time)+' – '+hm(mm(t.time)+t.minutes):t.minutes+' 分'}</span>${due}</div></div>${acts}</div>`;
 const end=o.date?`<span class="end${isOver(t)?' near':''}">${rel(t.date)}</span>`:`<span class="end${t.time?' tm':''}">${t.time?esc(t.time):t.minutes+' 分'}</span>`;
 return `<div class="${cls}" ${ops.attr('tasks',t.id,o.group||'')}>${ops.grip(t.title)}${check(t)}${title}${ops.stage(t)}${due}${o.notag?'':tag(t.projectId)}${end}${acts}</div>`;
}
const sec=(cls,title,n,right,body)=>`<section class="${cls}"><div class="sh2"><h2>${title}</h2>${n===''?'':`<span class="n">${n}</span>`}<span class="grow"></span>${right}</div>${body}</section>`;
const more=(a,v,t)=>B(a,v,`${t}<i class="cv"></i>`,{c:'lk'});

/* 顶栏与侧栏 */
const desktop=matchMedia('(min-width:1200px)');
const outerToggle=window.frameElement?.ownerDocument.getElementById('review-toggle');
const railOpen=()=>outerToggle?.getAttribute('aria-expanded')==='true';
let showTree=true,showBesideRail=false;
const treeVisible=()=>desktop.matches!==document.body.classList.contains('menu');
function layoutTree(){
 document.body.classList.toggle('menu',desktop.matches&&!(railOpen()?showBesideRail:showTree));
 $('#top [data-a=side]')?.setAttribute('aria-expanded',String(treeVisible()));
}
desktop.addEventListener('change',layoutTree);
if(outerToggle)new MutationObserver(()=>{
 showBesideRail=false;
 layoutTree();
}).observe(outerToggle,{attributes:true,attributeFilter:['aria-expanded']});
layoutTree();
function topBar(){
 const r=S.run&&task(S.run.id);
 $('#top').className='top'+(r?' running':'');
 $('#top').innerHTML=B('side','',ic('menu',17),{c:'ib',l:'切换目标与项目','aria-controls':'side','aria-expanded':String(treeVisible())})+
 `<nav class="tabs-top" aria-label="主菜单">${VIEWS.map(([v,t])=>B(v==='home'?'view':'shortcut',v,t,{'aria-current':S.view===v?'page':undefined,'aria-haspopup':v==='home'?undefined:'dialog'})).join('')}</nav><span class="grow"></span>`+
 (r?`<div class="run"><b id="clk">${clock()}</b><span class="el">${esc(r.title)}</span>${B('play',r.id,ic('stop',12),{c:'ib sm',l:'停止计时'})}</div>`:'')+
 B('search','',ic('search',16)+'<em>搜索　Ctrl K</em>',{c:'find',l:'搜索'})+
 B('ai','',ic('sparkles',15)+'<span>工作台助手</span>',{c:'asst','aria-label':'工作台助手','aria-pressed':String(S.detail?.type==='ai')});
}
const clock=()=>{const s=Math.floor((Date.now()-S.run.at)/1000);return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0')};
function sideBar(){
 const on=(t,id)=>String(S.focus?.t===t&&S.focus.id===id);
 const q=[['over','flag','逾期',d.tasks.filter(isOver).length],['wait','clock','等待中',d.tasks.filter(t=>isOpenTask(t)&&['等待','待澄清','暂缓','以后再做'].includes(t.state)).length],['feedback','feedback','收件箱',openFb().length],['book','book','书架',d.books.length]];
 $('#side').innerHTML=q.map(([v,i,t,n])=>B('quickl',v,`${ic(i,15)}<span class="grow">${t}</span><span class="m">${n}</span>`,{c:'s1'})).join('')+
 `<div class="sh">目标与规划</div>`+d.goals.map(g=>{const s=stat(idsOf('goal',g.id));return B('focus','goal:'+g.id,`${ic('goal',15)}<span class="grow el">${esc(g.title)}</span><span class="m">${s.done}/${s.total}</span>`,{c:'s1 g','aria-pressed':on('goal',g.id)})+
  d.plans.filter(l=>l.goalId===g.id).map(l=>B('focus','plan:'+l.id,`<span class="grow el">${esc(l.title)}</span>`,{c:'s1 l','aria-pressed':on('plan',l.id)})+
   d.projects.filter(p=>p.planId===l.id).map(p=>B('focus','project:'+p.id,`<i class="dot"></i><span class="grow el">${esc(p.title)}</span><span class="m">${p.done}/${p.total}</span>`,{c:'s1 p','data-p':p.id,style:'--c:'+p.color,'aria-pressed':on('project',p.id)})).join('')).join('')}).join('');
}

/* 周条与微型甘特 */
function strip(){
 const mon=shift(S.date,-dow(S.date)),days=[...Array(7)].map((_,i)=>shift(mon,i)),px=S.exp?25:5,H=d.projects.length*px+(S.exp?5:6),X=n=>(n*100/7).toFixed(2)+'%';
 let g='',lanes='';
 d.projects.forEach((p,i)=>{
  const ts=d.tasks.filter(t=>countsForProgress(t)&&t.projectId===p.id),y=i*px+(S.exp?21:5),c=esc(p.color),dim=F&&!F.includes(p.id)?' dim':'',w=F&&!dim&&!S.exp?3.4:2.6;
  const s=ts.reduce((m,t)=>t.date<m?t.date:m,p.due),b=diff(mon,p.due),x0=Math.max(0,diff(mon,s)),x1=b<7?b+.9:7;
  let q=x1>x0?`<line x1="${X(x0+(x0?.07:0))}" x2="${X(x1)}" y1="${y}" y2="${y}" stroke="${c}" stroke-opacity=".24"/>`:'';
  days.forEach((day,j)=>{
   const a=ts.filter(t=>t.date===day),n=a.filter(t=>t.done).length;
   if(a.length)q+=`<rect x="${X(j+.07)}" y="${y-w/2}" width="${X(.8)}" height="${w}" rx="1.3" fill="${c}" fill-opacity=".38"/>`+(n?`<rect x="${X(j+.07)}" y="${y-w/2}" width="${X(.8*n/a.length)}" height="${w}" rx="1.3" fill="${c}"/>`:'');
   if(ts.some(t=>!t.done&&t.due===day))q+=`<circle cx="${X(j+.91)}" cy="${y}" r="${S.exp?3:2.2}" fill="${day<T?'#c0403a':c}"/>`;
  });
  if(b>=0&&b<7)q+=`<svg x="${X(b+.9)}" y="${y}" overflow="visible"><path d="M0-4.6 4.6 0 0 4.6-4.6 0z" fill="${c}" stroke="#fff"/></svg>`;
  g+=`<g class="${dim}" data-p="${p.id}">${q}</g>`;
  lanes+=B('focus','project:'+p.id,S.exp?`<span style="left:min(calc(${X(Math.min(x1>x0?x0:0,5))} + 7px),calc(100% - 150px))" title="${esc(p.title)}">${esc(p.title)}</span>`:'',{c:'lane'+dim,'aria-label':`聚焦 ${p.title}，${md(p.due)}到期`,'data-p':p.id,'data-lane':p.id,tabindex:S.exp?0:-1,style:`--c:${p.color};top:${S.exp?i*px:i*px+2.5}px;height:${px}px`});
 });
 const grid=[1,2,3,4,5,6].map(i=>`<line x1="${X(i)}" x2="${X(i)}" y1="0" y2="${H}" stroke="#eceef4"/>`).join('');
 return `<div class="strip${S.exp?' big':''}"><div class="selcol" style="left:${X(dow(S.date))}"></div><div class="days" role="group" aria-label="选择日期">${days.map((x,i)=>{
  const n=d.tasks.filter(t=>countsForProgress(t)&&t.date===x).length;
  return B('date',x,`<span>周${WD[i]}</span><b>${+x.slice(8)}</b><small>${n||''}</small>`,{c:'day'+(x===T?' today':''),'data-day':x,disabled:!validDay(x),'aria-label':`${md(x)} 周${WD[i]}，${n} 项任务`,'aria-pressed':String(x===S.date)})}).join('')}</div>${S.gantt?`<div class="gantt" style="height:${H}px"><svg height="${H}" aria-hidden="true">${grid}${g}</svg>${lanes}</div>`:'<div style="height:3px"></div>'}</div>
 <div class="capr"><div id="cap">${cap()}</div>${S.focus?(S.focus.t==='project'?B('open','project:'+S.focus.id,'项目详情',{c:'lk'}):'')+B('unfocus','','取消聚焦',{c:'lk'}):''}${S.gantt?B('exp','',`${S.exp?'收起':'展开'}<i class="cv ${S.exp?'u':'d'}"></i>`,{c:'lk','aria-expanded':String(S.exp),'aria-label':(S.exp?'收起':'展开')+'项目甘特'}):''}</div>`;
}
function cap(id){
 const f=id?{t:'project',id}:S.focus;
 if(!f)return S.gantt?'<span class="lg"><i></i>已完成</span><span class="lg"><i class="o"></i>待完成</span><span class="lg"><i class="c"></i>任务期限</span><span class="lg"><i class="q"></i>项目期限</span>':`<span>本周 ${d.tasks.filter(t=>countsForProgress(t)&&diff(shift(S.date,-dow(S.date)),t.date)>=0&&diff(shift(S.date,-dow(S.date)),t.date)<7).length} 项任务</span>`;
 if(f.t==='project'){const p=P(f.id);return `<i class="dot" style="--c:${esc(p.color)}"></i><b>${esc(p.title)}</b><span>${p.done}/${p.total}</span><span>${md(p.due)}到期</span><span class="el">下一步 ${esc(p.next)}</span>`}
 const o=(f.t==='goal'?d.goals:d.plans).find(x=>x.id===f.id),s=stat(F||[]);
 return `${ic(f.t==='goal'?'goal':'list',14)}<b>${esc(o.title)}</b><span>${(F||[]).length} 个项目</span><span>完成 ${s.done}/${s.total}</span>`;
}

/* 工作台 */
function pool(tab){
 const a=d.tasks.filter(t=>!F||F.includes(t.projectId));
 if(tab==='over')return a.filter(isOver);
 if(tab==='done')return a.filter(t=>t.done&&(F||t.date===S.date||t.completedOn===S.date));
 return a.filter(t=>isOpenTask(t)&&(F||t.date===S.date));
}
const byDate=(a,b)=>a.date.localeCompare(b.date)||(a.time||'99').localeCompare(b.time||'99');
function taskList(){
 const a=pool(S.tab),one=F?.length===1,gl=(t,l,o)=>l.length?`<div class="gl">${t}<span>${span(l.reduce((s,x)=>s+x.minutes,0))}</span></div>`+ops.order('tasks',l).map(x=>row(x,{...o,group:t})).join(''):'';
 if(!a.length)return `<div class="empty">${S.tab==='over'?'没有逾期任务':S.tab==='done'?'还没有完成的任务':F?'这里的任务都完成了':rel(S.date)+'没有待办任务'}${S.tab==='open'?B('add','',ic('plus',13)+'添加任务',{c:'bt'}):''}</div>`;
 if(S.tab!=='open')return '<div style="height:4px"></div>'+ops.order('tasks',[...a].sort((x,y)=>S.tab==='done'?byDate(y,x):byDate(x,y))).map(t=>row(t,{date:F||S.tab==='over',notag:one})).join('');
 if(F){
  const over=a.filter(t=>isOver(t)&&t.date!==S.date),day=a.filter(t=>t.date===S.date),rest=a.filter(t=>t.date!==S.date&&!isOver(t)).sort(byDate),ordered=ops.order('tasks',rest),cut=S.more?ordered:ordered.slice(0,10);
  return gl('逾期',over,{date:true,notag:one})+gl(rel(S.date),day,{notag:one})+gl('其他日期',cut,{date:true,notag:one})+(rest.length>cut.length?B('moret','',`显示其余 ${rest.length-cut.length} 项`,{c:'lk'}):'');
 }
 const lead=a.filter(t=>t.state==='进行中'),r=a.filter(t=>t.state!=='进行中');
 return '<div style="height:4px"></div>'+ops.order('tasks',lead).map(t=>row(t,{lead:true})).join('')+gl('已排时段',r.filter(t=>t.time).sort(byDate))+gl('随时可做',r.filter(t=>!t.time));
}
function projRow(p){
 const on=S.focus?.t==='project'&&S.focus.id===p.id,n=diff(T,p.due),nt=task(p.nextId);
 return `<div ${ops.attr('projects',p.id,S.psort==='due'?'':p.planId)} class="prow${on?' on':''}${F&&!F.includes(p.id)?' dim':''}" data-p="${p.id}" style="--c:${esc(p.color)}">${ops.grip(p.title)}${B('focus','project:'+p.id,`${pic(p)}<b class="el">${esc(p.title)}</b><span class="nx el">→ ${esc(p.next)}</span><span class="project-meter"><small>${p.done}/${p.total}</small>${pseg(p)}</span><span class="dd${n<=5?' near':''}">${md(p.due)}</span>`,{c:'pm','aria-pressed':String(on)})}${on?`<div class="pex"><p>${esc(p.progress)}</p><p class="sub">依据 ${esc(p.source)} · ${md(p.updated)}更新 · ${esc(p.state)}</p>${nt?`<div class="nxr">${check(nt)}<span class="el">${esc(nt.title)}</span></div>`:''}<div class="rowb">${B('open','project:'+p.id,'进度依据',{c:'bt'})}${B('editp',p.id,ic('pencil',13)+'修改',{c:'bt'})}${B('add',p.id,ic('plus',13)+'关联任务',{c:'bt'})}</div></div>`:''}</div>`;
}
function projList(){
 const dated=[...d.projects].sort((a,b)=>a.due.localeCompare(b.due));
 const by=S.explicitSort?dated:ops.order('projects',dated);
 if(S.psort==='due')return by.map(projRow).join('');
 return d.plans.map(l=>{const a=by.filter(p=>p.planId===l.id);return a.length?`<div class="gl">${esc(l.title)}<span>${a.length} 个项目</span></div>`+a.map(projRow).join(''):''}).join('');
}
function slotList(){
 const all=d.slots.filter(s=>visibleSlot(s)&&s.date===S.date).sort((a,b)=>a.start.localeCompare(b.start)),a=all.filter(s=>!S.hideDone||!s.done);let prev=0;
 if(!all.length)return `<div class="empty">${rel(S.date)}还没有时段${B('add','slot',ic('plus',13)+'安排时段',{c:'bt'})}</div>`;
 const mins=l=>l.reduce((s,x)=>s+mm(x.end)-mm(x.start),0),mine=F?all.filter(s=>F.includes(s.projectId)):null,spent=Math.floor(d.tasks.reduce((s,t)=>s+(t.spent||0),0)/60);
 return a.map(s=>{
  const m=mm(s.end)-mm(s.start),gp=prev&&mm(s.start)-prev>=60;prev=mm(s.end);const big=m>=60&&!s.done;
  const running=!!S.run&&s.taskId===S.run.id;
  const c=['slot',gp&&'gp',big&&'lg2',s.done&&'fin',s.google&&'ext',running&&'focusing',F&&!F.includes(s.projectId)&&'dim',S.detail?.type==='slot'&&S.detail.id===s.id&&'selr'].filter(Boolean).join(' ');
  return `<div ${ops.slotAttr(s)} class="${c}"${s.projectId?` data-p="${esc(s.projectId)}"`:''} style="--c:${esc(col(s.projectId))}">${ops.slotGrip(s)}<span class="st">${s.start}</span>${B('open','slot:'+s.id,`<b class="el">${esc(s.title)}</b><small>${s.google?'外部模拟':running?'专注中':big?s.start+' – '+s.end:m+' 分'}</small>`,{c:'sb',title:`${s.title} ${s.start}–${s.end}`})}</div>`}).join('')+
 `<div class="sum">${ic('timer',13)}<span class="el">${mine?(mine.length?`聚焦项目 ${mine.length} 个时段 · ${span(mins(mine))}`:'聚焦项目当天没有时段'):`已排 ${span(mins(all))} · 完成 ${span(mins(all.filter(s=>s.done)))}${spent?` · 专注 ${spent} 分`:''}`}</span></div>`;
}
function fbRow(f,two){
 const linked=task(f.taskId);
 return `<div ${ops.attr('feedback',f.id)} class="fb${two?' two':''}${S.detail?.type==='feedback'&&S.detail.id===f.id?' sel':''}" style="--c:${esc(col(f.projectId))}">${ops.grip(f.title)}<span class="av" aria-hidden="true">${esc(String(f.from).slice(0,1))}</span>${B('open','feedback:'+f.id,`<span class="el">${esc(f.title)}</span><span class="sub${two?' el':''}">${two?`${esc(f.from)} · ${esc(f.status)} · ${md(f.date)}`:esc(f.from)}</span>`,{c:'fm',title:f.title})}${B('conv',f.id,ic(linked?'peek':'plus',14),{c:'ib sm cvb',l:linked?'打开关联任务 '+linked.title:'转成任务 '+f.title})}</div>`;
}
const noteBtn=(n,a='open',on)=>B(a,'note:'+n.id,`${ops.grip(n.title)}<span class="a"><i class="dot"></i><b class="el">${esc(n.title)}</b><span class="sub">${md(n.date)}</span></span><span class="b el" style="display:block">${esc(String(n.body).replace(/\s+/g,' '))}</span>`,{...ops.attributes('notes',n.id),c:'nt',style:'--c:'+col(n.projectId),'aria-pressed':on===undefined?undefined:String(on)});
function home(){
 const day=d.tasks.filter(t=>countsForProgress(t)&&t.date===S.date),dn=day.filter(t=>t.done).length,fb=openFb().filter(f=>!F||F.includes(f.projectId));
 const nts=[...d.notes].filter(n=>!F||F.includes(n.projectId)).sort((a,b)=>b.date.localeCompare(a.date));
 const up=d.tasks.filter(t=>isOpenTask(t)&&t.date>S.date&&diff(S.date,t.date)<=7&&(!F||F.includes(t.projectId))).sort(byDate);
 const qp=S.quick.p??(S.focus?.t==='project'?S.focus.id:'');
 const h=diff(T,S.date),name=Math.abs(h)<2?rel(S.date):'周'+WD[dow(S.date)];
 return `<div class="wrap"><div class="dh"><h1>${name}</h1><span class="dt">${md(S.date)}，星期${WD[dow(S.date)]}</span>${B('week',-1,'<i class="cv l"></i>',{c:'ib sm',l:'前一天'})}${B('week',1,'<i class="cv"></i>',{c:'ib sm',l:'后一天'})}${S.date!==T?B('date',T,'回到今天',{c:'lk'}):''}<span class="grow"></span>${B('disp','',ic('toggle',15),{c:'ib bd',l:'显示设置'})}${B('theme','',ic('theme',15),{c:'ib bd',l:'本模板外观'})}${B('add','',ic('plus',15)+'<span>添加任务</span>',{c:'bt pri','aria-label':'添加任务',style:'height:30px'})}</div>
 ${strip()}
 <div class="cols"><div class="ca"><section class="s-task"><div class="tabs">${[['open','待办'],['done','已完成'],['over','逾期']].map(([v,t])=>B('tab',v,`${t}<span class="n">${pool(v).length}</span>`,{c:'tb'+(v==='over'&&pool(v).length?' ov':''),'aria-pressed':String(S.tab===v)})).join('')}<span class="grow"></span>${ops.control()}${B('zen','',ic('expand',13)+(S.zen?'退出专注':'专注'),{c:'lk',style:'align-self:center','aria-pressed':String(S.zen)})}</div>
 ${taskList()}
 <form class="quick" data-form="quick">${ic('plus',15)}<input data-q="t" data-k="q:t" name="t" aria-label="新任务标题" placeholder="添加任务" autocomplete="off" value="${esc(S.quick.t)}"><select data-q="p" data-k="q:p" name="p" aria-label="所属项目">${projOpts(qp)}</select><select data-q="d" data-k="q:d" name="d" aria-label="日期" style="width:66px">${opts([['',rel(S.date)],...[T,shift(T,1),shift(T,2)].filter(x=>x!==S.date).map(x=>[x,rel(x)])],S.quick.d)}</select><button class="go" aria-label="提交新任务">${ic('arrow',15)}</button></form>
 <div class="pbar">${ic('checklist',14)}<span>日计划 ${dn}/${day.length}</span><span class="grow">${segs(day,`日计划完成 ${dn}/${day.length}`)}</span>${B('plan','','调整计划',{c:'lk'})}</div></section>
 ${sec('s-proj sp gap','进行中的项目',d.projects.length,B('psort','',S.psort==='due'?'按期限':'按规划',{c:'lk',l:'切换项目排列：当前'+(S.psort==='due'?'按期限':'按规划')})+more('view','projects','查看全部'),projList())}</div>
 <div class="cb">${sec('s-slot','日程',d.slots.filter(s=>visibleSlot(s)&&s.date===S.date).length,B('add','slot',ic('plus',15),{c:'ib sm',l:'安排时段'})+B('view','calendar',ic('calendar',14),{c:'ib sm',l:'打开日历'}),`<div data-mt-agenda="${S.date}">${slotList()}</div>`)}
 ${sec('s-fb gap','待处理反馈',fb.length,more('quickl','feedback','收件箱'),ops.order('feedback',fb).map((f,i)=>fbRow(f,i<2)).join('')||'<div class="empty">没有关联的反馈</div>')}
 ${sec('s-book gap','继续阅读',d.books.length,more('quickl','book','书架'),ops.order('books',d.books).map(b=>`<div ${ops.attr('books',b.id)} class="bk${F&&!F.includes(b.projectId)?' dim':''}" style="--c:${esc(col(b.projectId))}">${ops.grip(b.title)}${B('open','book:'+b.id,`<span class="el">${esc(b.title)}</span><span class="sub">${b.page} / ${b.pages}</span><span class="bar"><i style="width:${b.page/b.pages*100}%"></i></span>`,{c:'bm'})}${B('read',b.id,ic('plus',14),{c:'ib sm',l:b.title+' 记录阅读 10 页'})}</div>`).join(''))}</div>
 <div class="cc">${sec('s-up','接下来七天',up.length,more('view','tasks','全部任务'),[...new Set(up.map(t=>t.date))].flatMap(day=>ops.order('tasks',up.filter(t=>t.date===day))).slice(0,12).map(t=>row(t,{date:true,group:t.date})).join('')||'<div class="empty">接下来七天没有安排</div>')}
 ${sec('s-note','最近记录',nts.length,more('view','note','全部笔记'),ops.order('notes',nts).slice(0,8).map(n=>noteBtn(n)).join('')||'<div class="empty">没有关联的记录</div>')}
 ${sec('sg','目标与规划',d.goals.length,'',`<div class="goals">${d.goals.map(g=>{const ids=idsOf('goal',g.id),s=stat(ids);return `<div class="gc">${B('focus','goal:'+g.id,`${ic('goal',15)}<span class="grow el">${esc(g.title)}</span><span class="sub">${s.done}/${s.total}</span>`,{'aria-pressed':String(S.focus?.t==='goal'&&S.focus.id===g.id)})}<div>${d.plans.filter(l=>l.goalId===g.id).map(l=>B('focus','plan:'+l.id,esc(l.title),{c:'chip','aria-pressed':String(S.focus?.t==='plan'&&S.focus.id===l.id)})).join('')}</div></div>`}).join('')}</div>`)}</div></div></div>`;
}

/* 其他视图 */
function tlist(){
 const f=S.f,q=f.q.trim().toLowerCase();
 const a=d.tasks.filter(t=>(!f.p||t.projectId===f.p)&&(!q||(t.title+(P(t.projectId)?.title||'')+t.note).toLowerCase().includes(q))&&(f.st==='all'||(f.st==='open'?isOpenTask(t):f.st==='done'?t.done:f.st==='over'?isOver(t):isOpenTask(t)&&['等待','待澄清','暂缓','以后再做'].includes(t.state)))).sort(byDate);
 const g=new Map();a.forEach(t=>{const k=f.g==='date'?t.date:t.projectId;g.has(k)||g.set(k,[]);g.get(k).push(t)});
 return [...g].map(([k,l])=>`<div class="gl">${f.g==='date'?`${rel(k)} 周${WD[dow(k)]}`:esc(P(k)?.title||'独立')}<span>${l.length} 项</span></div>`+ops.order('tasks',l).map(t=>row(t,{group:k,wide:true,date:f.g!=='date',notag:f.g!=='date'})).join('')).join('')||'<div class="empty">没有符合条件的任务</div>';
}
const seg=(a,list,cur)=>`<div class="sgm" role="group">${list.map(([v,t])=>B(a,v,t,{'aria-pressed':String(v===cur)})).join('')}</div>`;
const tasksView=()=>`<div class="wrap"><div class="vh"><h1>任务</h1><span class="n">${d.tasks.length}</span><span class="grow"></span>${B('add','',ic('plus',15)+'添加任务',{c:'bt pri'})}</div><div class="bar0">${ops.control()}<input id="fq" data-k="fq" type="search" placeholder="筛选任务" aria-label="筛选任务" value="${esc(S.f.q)}" style="width:150px">${seg('fst',[['open','待办'],['over','逾期'],['wait','等待'],['done','完成'],['all','全部']],S.f.st)}<select data-f="flt:p" data-k="flt:p" aria-label="项目" style="width:130px">${opts([['','所有项目'],...d.projects.map(p=>[p.id,p.title])],S.f.p)}</select>${seg('fg',[['date','按日期'],['proj','按项目']],S.f.g)}</div><div class="tv" id="tl">${tlist()}</div></div>`;

function projectsView(){
 const a=shift(T,-7),N=38,X=n=>(Math.max(0,Math.min(N,n))*100/N).toFixed(2)+'%';
 const line=p=>{const ts=d.tasks.filter(t=>countsForProgress(t)&&t.projectId===p.id),s=ts.reduce((m,t)=>t.date<m?t.date:m,p.due),c=esc(p.color);
  return `<svg height="20" role="img" aria-label="${esc(p.title)} ${md(s)} 至 ${md(p.due)}"><line x1="${X(7.5)}" x2="${X(7.5)}" y1="-12" y2="32" stroke="var(--ac)" stroke-opacity=".28"/><line x1="${X(diff(a,s))}" x2="${X(diff(a,p.due)+.5)}" y1="10" y2="10" stroke="${c}" stroke-width="5" stroke-opacity=".17" stroke-linecap="round"/>${ts.filter(t=>diff(a,t.date)>=0&&diff(a,t.date)<N).map(t=>`<circle cx="${X(diff(a,t.date)+.5)}" cy="10" r="2.5" fill="${t.done?c:'#fff'}" stroke="${c}" stroke-width="1.2"/>`).join('')}${diff(a,p.due)>=0&&diff(a,p.due)<N?`<svg x="${X(diff(a,p.due)+.5)}" y="10" overflow="visible"><path d="M0-5 5 0 0 5-5 0z" fill="${c}" stroke="#fff"/></svg>`:''}</svg>`};
 return `<div class="wrap"><div class="vh"><h1>项目</h1><span class="n">${d.projects.length}</span><span class="sub">${d.goals.length} 个目标 · ${d.plans.length} 条规划</span></div><div class="pvs"><div class="pv0 sub" style="min-height:24px"><span>项目与下一步</span><span class="axis-dates" style="position:relative;height:18px">${[0,7,14,21,28].map(n=>`<span style="position:absolute;left:${X(n+.5)}">${+shift(a,n).slice(5,7)}/${+shift(a,n).slice(8)}</span>`).join('')}</span><span>完成</span><span style="text-align:right">期限</span></div>${d.goals.map(g=>{const s=stat(idsOf('goal',g.id));return `<div class="gh">${ic('goal',16)}<span class="grow">${esc(g.title)}</span><span class="sub">${s.done}/${s.total} 项任务</span></div>`+d.plans.filter(l=>l.goalId===g.id).map(l=>`<div class="lb">${esc(l.title)}</div>`+ops.order('projects',d.projects.filter(p=>p.planId===l.id)).map(p=>B('open','project:'+p.id,`<span class="a">${pic(p)}<span class="el"><b class="el" style="display:block;font-weight:600">${esc(p.title)}</b><span class="sub el" style="display:block">→ ${esc(p.next)}</span></span></span>${line(p)}<span>${pseg(p)}<span class="sub">${p.done}/${p.total} ${esc(p.state)}</span></span><span class="r${diff(T,p.due)<=5?' near':''}">${md(p.due)}</span>${ops.grip(p.title)}`,{...ops.attributes('projects',p.id,l.id),c:'pv0',style:'--c:'+p.color})).join('')).join('')}).join('')}</div></div>`;
}
function calView(){
 const first=S.month+'-01',st=shift(first,-dow(first)),ny=shift(first,32).slice(0,7)+'-01',n=Math.ceil((dow(first)+diff(first,ny))/7)*7;
 return `<div class="wrap"><div class="vh"><h1>${+S.month.slice(0,4)}年${+S.month.slice(5)}月</h1>${B('month',-1,'<i class="cv l"></i>',{c:'ib sm',l:'上个月'})}${B('month',1,'<i class="cv"></i>',{c:'ib sm',l:'下个月'})}${S.month!==T.slice(0,7)?B('month',0,'本月',{c:'lk'}):''}<span class="grow"></span>${B('add','slot',ic('plus',15)+'安排时段',{c:'bt'})}</div><div class="cal">${[...WD].map(w=>`<div class="h">周${w}</div>`).join('')}${[...Array(n)].map((_,i)=>{
  const x=shift(st,i),ts=d.tasks.filter(t=>countsForProgress(t)&&t.date===x).sort((a,b)=>a.done-b.done||byDate(a,b)),ps=d.projects.filter(p=>p.due===x),room=Math.max(0,4-ps.length);
  return `<div class="cd${x.slice(0,7)!==S.month?' out':''}${x===T?' now':''}">${B('goday',x,`<span>${+x.slice(8)}</span><small>${ts.length||''}</small>`,{c:'dn','aria-label':`打开 ${md(x)}，${ts.length} 项任务`})}${ps.map(p=>B('open','project:'+p.id,`<i class="dot" style="border-radius:1px;transform:rotate(45deg) scale(.9)"></i><span class="el" style="font-weight:600">${esc(p.title)}</span>`,{c:'ce',style:'--c:'+p.color,'aria-label':p.title+' 到期',title:p.title+' 到期'})).join('')}${ts.slice(0,room).map(t=>B('open','task:'+t.id,`<i class="dot"></i><span class="el">${esc(t.title)}</span>`,{c:'ce'+(t.done?' f':''),style:'--c:'+col(t.projectId),'aria-label':t.title,title:t.title})).join('')}${ts.length>room?`<span class="sub" style="padding-left:4px">+${ts.length-room}</span>`:''}</div>`}).join('')}</div></div>`;
}
function libView(){
 const k=S.view,src={note:d.notes,feedback:d.feedback,book:d.books}[k],kind={book:'books',note:'notes',feedback:'feedback'}[k],list=ops.order(kind,k==='book'?src:[...src].sort((a,b)=>b.date.localeCompare(a.date))),cur=src.find(x=>x.id===S.lib[k])||list[0];
 const item=x=>k==='note'?noteBtn(x,'lib',x===cur):B('lib',k+':'+x.id,`${ops.grip(x.title)}<span class="a"><i class="dot"></i><b class="el">${esc(x.title)}</b></span><span class="b el" style="display:block">${k==='book'?`${x.page} / ${x.pages} 页`:`${esc(x.from)} · ${esc(x.status)} · ${md(x.date)}`}</span>`,{...ops.attributes(kind,x.id),c:'nt',style:'--c:'+col(x.projectId),'aria-pressed':String(x===cur)});
 return `<div class="wrap"><div class="vh"><h1>${{note:'笔记',feedback:'收件箱',book:'书架'}[k]}</h1><span class="n">${src.length}</span><span class="grow"></span>${seg('view',[['note','笔记'],['feedback','收件箱'],['book','书架']],k)}${k==='note'?B('newnote','',ic('plus',15)+'新建笔记',{c:'bt pri'}):''}</div><div class="lib"><div class="li">${list.map(item).join('')}</div><div class="pane">${cur?PANE[k](cur):'<div class="empty">还没有内容</div>'}</div></div></div>`;
}

/* 详情 */
const fld=(k,l,html)=>`<label for="${k}">${l}</label>${html}`;
const inp=(f,type,v,x='')=>`<input id="i-${f.replaceAll(':','-')}" data-f="${esc(f)}" data-k="${esc(f)}" type="${type}" value="${esc(v)}" ${x}>`;
const slc=(f,o)=>`<select id="i-${f.replaceAll(':','-')}" data-f="${esc(f)}" data-k="${esc(f)}">${o}</select>`;
const fr=(f,l,h)=>fld('i-'+f.replaceAll(':','-'),l,h);
const mini=(t,n)=>`<div class="mini">${check(t,t.done)}${B('open','task:'+t.id,`<span class="el">${esc(t.title)}</span>`,{c:'grow el'})}<span class="sub">${n??rel(t.date)}</span></div>`;
const PANE={
 task(t){
  const f=k=>`task:${k}:${t.id}`,p=P(t.projectId),sib=d.tasks.filter(x=>x.projectId===t.projectId&&x.id!==t.id&&isOpenTask(x)&&t.projectId).slice(0,5),run=S.run?.id===t.id;
  return `${p?`<div class="sub">${esc(goalOf(p)?.title)} / ${esc(planOf(p)?.title)}</div>`:''}<input class="ttl" aria-label="任务标题" data-f="${f('title')}" data-k="${f('title')}" value="${esc(t.title)}">
  <div class="props">${fr(f('state'),'状态',slc(f('state'),opts([...stageChoices,'等待'].map(x=>[x,x]),t.state)))}${fr(f('projectId'),'项目',slc(f('projectId'),projOpts(t.projectId)))}${fr(f('date'),'日期',inp(f('date'),'date',t.date))}${fr(f('time'),'开始时间',inp(f('time'),'time',t.time))}${fr(f('minutes'),'时长',slc(f('minutes'),minOpts(t.minutes)))}${fr(f('due'),'期限',inp(f('due'),'date',t.due))}${fr(f('priority'),'优先级',slc(f('priority'),opts([[3,'高'],[2,'中'],[1,'低']],t.priority)))}</div>
  <textarea rows="3" aria-label="备注" placeholder="备注" data-f="${f('note')}" data-k="${f('note')}">${esc(t.note)}</textarea>
  <div class="btns">${B('toggle',t.id,ic('check',14)+(t.done?'恢复待办':'完成'),{c:'bt'+(t.done?'':' pri')})}${!isOpenTask(t)?'':B('play',t.id,ic(run?'stop':'play',13)+(run?'停止计时':'开始计时'),{c:'bt'})+B('later',t.id,'推到明天',{c:'bt'})}${B('del',t.id,'删除',{c:'bt warn'})}</div>
  ${p?`<h3>所属项目</h3>${B('focus','project:'+p.id,`<i class="dot" style="--c:${esc(p.color)}"></i><span class="grow el">${esc(p.title)}</span><span class="sub">${p.done}/${p.total} · ${md(p.due)}</span>`,{c:'mini','data-p':p.id})}${sib.length?`<h3>同项目待办</h3>${sib.map(x=>mini(x)).join('')}`:''}`:''}`},
 project(p){
  const ts=d.tasks.filter(t=>countsForProgress(t)&&t.projectId===p.id),dn=ts.filter(t=>t.done),op=ts.filter(isOpenTask).sort(byDate),nt=task(p.nextId),fb=d.feedback.filter(f=>f.projectId===p.id),ns=d.notes.filter(n=>n.projectId===p.id),bk=d.books.filter(b=>b.projectId===p.id);
  const head=`<div style="--c:${esc(p.color)}"><div class="sub">${esc(goalOf(p)?.title)} / ${esc(planOf(p)?.title)}</div>`;
  if(S.edit)return head+`<form data-form="proj" data-id="${p.id}"><div class="props">${fld('e1','名称',`<input id="e1" name="title" required value="${esc(p.title)}">`)}${fld('e2','规划',`<select id="e2" name="planId">${opts(d.plans.map(l=>[l.id,l.title]),p.planId)}</select>`)}${fld('e3','状态',`<select id="e3" name="state">${opts(['进行中','等待','待启动','已完成'].map(x=>[x,x]),p.state)}</select>`)}${fld('e4','期限',`<input id="e4" name="due" type="date" required value="${esc(p.due)}">`)}${fld('e5','下一步',`<select id="e5" name="nextId">${opts(op.length?op.map(t=>[t.id,t.title]):[['','确认交付']],p.nextId)}</select>`)}${fld('e6','依据来源',`<input id="e6" name="source" value="${esc(p.source)}">`)}</div><textarea name="progress" rows="3" aria-label="当前进展">${esc(p.progress)}</textarea><div class="btns"><button class="bt pri">保存</button>${B('editx','','取消',{c:'bt'})}</div></form></div>`;
  return head+`<h2>${esc(p.title)}</h2><p class="sub" style="margin:3px 0 9px">${esc(p.state)} · ${md(p.due)}到期 · ${diff(T,p.due)>=0?`还有 ${diff(T,p.due)} 天`:`已过 ${-diff(T,p.due)} 天`}</p>${pseg(p)}
  <h3>进度依据</h3><div class="ev"><p>${esc(p.progress)}</p><p class="sub">来源 ${esc(p.source)} · ${md(p.updated)}更新</p><p class="sub">按任务计完成 ${p.done}/${p.total}，即 ${p.total?Math.round(p.done/p.total*100):0}%</p></div>
  <h3>下一步</h3>${nt?`<div class="nxr">${check(nt)}${B('open','task:'+nt.id,`<b style="font-weight:600">${esc(nt.title)}</b>`,{c:'grow el'})}<span class="sub">${rel(nt.date)}</span></div>`:`<p class="sub">${esc(p.next)}</p>`}
  <div class="btns">${B('focus','project:'+p.id,S.focus?.id===p.id?'取消聚焦':'在工作台聚焦',{c:'bt'})}${B('editp',p.id,ic('pencil',13)+'修改',{c:'bt'})}</div>
  <h3>待办 <span class="n">${op.length}</span></h3>${op.map(t=>mini(t)).join('')}
  <form class="quick" data-form="ptask" data-id="${p.id}">${ic('plus',15)}<input name="t" data-k="pt" aria-label="添加关联任务" placeholder="添加关联任务" autocomplete="off"><button class="go" aria-label="提交关联任务">${ic('arrow',15)}</button></form>
  ${dn.length?`<h3>已完成 <span class="n">${dn.length}</span></h3>${dn.map(t=>mini(t,md(t.completedOn||t.date))).join('')}`:''}
  ${fb.length?`<h3>反馈</h3>${fb.map(f=>B('open','feedback:'+f.id,`<span class="grow el">${esc(f.title)}</span><span class="sub">${esc(f.status)}</span>`,{c:'mini'})).join('')}`:''}
  ${ns.length||bk.length?`<h3>记录与阅读</h3>${ns.map(n=>B('open','note:'+n.id,`${ic('note',14)}<span class="grow el">${esc(n.title)}</span><span class="sub">${md(n.date)}</span>`,{c:'mini'})).join('')}${bk.map(b=>B('open','book:'+b.id,`${ic('book',14)}<span class="grow el">${esc(b.title)}</span><span class="sub">${b.page}/${b.pages}</span>`,{c:'mini'})).join('')}`:''}</div>`},
 slot(s){
  const t=task(s.taskId),f=k=>`slot:${k}:${s.id}`,p=P(s.projectId);
  return `<h2>${esc(s.title)}</h2><p class="sub" style="margin:3px 0 6px">${rel(s.date)} · ${span(mm(s.end)-mm(s.start))}${s.google?' ·外部日历模拟时段，只读':''}</p><div class="props">${s.google?`<span class="k">开始</span><span>${s.start}</span><span class="k">结束</span><span>${s.end}</span>`:fr(f('start'),'开始',inp(f('start'),'time',s.start))+fr(f('end'),'结束',inp(f('end'),'time',s.end==='24:00'?'00:00':s.end))}${p?`<span class="k">项目</span>${tag(p.id)}`:''}</div>${s.google?B('slotask',s.id,ic('plus',14)+'添加会前准备任务',{c:'bt'}):`<div class="btns">${t?B('toggle',t.id,ic('check',14)+(t.done?'恢复待办':'完成任务'),{c:'bt pri'})+B('open','task:'+t.id,'打开任务',{c:'bt'}):B('slotd',s.id,ic('check',14)+(s.done?'恢复':'完成'),{c:'bt pri'})}${B('slotx',s.id,'移除时段',{c:'bt warn'})}</div>`}${t?.note?`<h3>备注</h3><p style="line-height:1.65">${esc(t.note)}</p>`:''}`},
 feedback(f){
  return `<h2>${esc(f.title)}</h2><p class="sub" style="margin:4px 0 8px">${esc(f.from)} · ${md(f.date)}</p><div class="ev" style="--c:${esc(col(f.projectId))}">${esc(f.body)}</div><div class="props">${P(f.projectId)?`<span class="k">项目</span>${tag(f.projectId)}`:''}${fr('feedback:status:'+f.id,'状态',slc('feedback:status:'+f.id,opts([...new Set(['待处理','跟进中','已处理',f.status])].map(x=>[x,x]),f.status)))}</div><div class="btns">${task(f.taskId)?B('open','task:'+f.taskId,'打开关联任务',{c:'bt'}):B('conv',f.id,ic('plus',14)+'转成任务',{c:'bt pri'})}</div>`},
 note(n){
  return `<input class="ttl" aria-label="笔记标题" data-f="note:title:${n.id}" data-k="note:title:${n.id}" value="${esc(n.title)}"><div class="props"><span class="k">日期</span><span>${md(n.date)}</span>${fr('note:projectId:'+n.id,'项目',slc('note:projectId:'+n.id,projOpts(n.projectId)))}</div><textarea rows="13" aria-label="笔记正文" placeholder="写点什么" data-f="note:body:${n.id}" data-k="note:body:${n.id}">${esc(n.body)}</textarea><div class="btns">${B('notetask',n.id,ic('plus',14)+'添加跟进任务',{c:'bt'})}</div>`},
 book(b){
  return `<div style="--c:${esc(col(b.projectId))}"><h2>${esc(b.title)}</h2><p class="sub" style="margin:4px 0 8px">已读 ${Math.round(b.page/b.pages*100)}% · 还剩 ${b.pages-b.page} 页</p><div class="bar"><i style="width:${b.page/b.pages*100}%"></i></div><div class="props">${fr('book:page:'+b.id,'读到',inp('book:page:'+b.id,'number',b.page,`min="0" max="${b.pages}"`))}${P(b.projectId)?`<span class="k">项目</span>${tag(b.projectId)}`:''}</div><div class="btns">${B('read',b.id,ic('plus',14)+'读了 10 页',{c:'bt pri'})}${B('booktask',b.id,'安排阅读任务',{c:'bt'})}</div></div>`},
 plan(){
  const a=d.tasks.filter(t=>t.date===S.date&&isOpenTask(t)),m=a.reduce((s,t)=>s+t.minutes,0),q=a.filter(t=>t.time).reduce((s,t)=>s+t.minutes,0);
  return `<h2>${rel(S.date)}的计划</h2><p class="sub" style="margin:3px 0 6px">${a.length} 项待办共 ${span(m)}，已排时段 ${span(q)}</p>${a.map(t=>`<div class="pln">${B('open','task:'+t.id,`<span class="el" style="display:block">${esc(t.title)}</span>`,{style:'width:100%'})}<div>${inp('task:time:'+t.id,'time',t.time,`aria-label="开始时间 ${esc(t.title)}" style="width:104px"`)}<select data-f="task:minutes:${t.id}" data-k="task:minutes:${t.id}" aria-label="时长 ${esc(t.title)}" style="width:78px">${minOpts(t.minutes)}</select>${B('later',t.id,'推后一天',{c:'bt','aria-label':'推后一天 '+t.title})}</div></div>`).join('')||'<div class="empty">没有待办任务</div>'}`},
 ai(){
  const A=S.ai;
  return `<h2>工作台助手</h2><p class="sub" style="margin:3px 0 8px">本地模拟${S.focus?'，范围为当前聚焦内容':''}</p><form class="quick" data-form="ai" style="border:1px solid var(--ln);border-radius:9px;padding:0 5px;margin:0"><input name="t" data-k="ait" aria-label="想调整什么" placeholder="想调整什么" autocomplete="off"><button class="go" aria-label="生成改动预览">${ic('arrow',15)}</button></form>${[['over','repeat','把逾期任务排进今天'],['fit','clock','给未排时段的任务找空档'],['light','wand','减轻今天的安排'],['fb','feedback','把待处理反馈变成任务']].map(([v,i,t])=>B('airun',v,ic(i,15)+t,{c:'sg1'})).join('')}
  ${A?`<h3>改动预览</h3><p>${esc(A.msg)}</p>${A.ch.map((c,i)=>`<div class="ch"><input type="checkbox" id="ch${i}" data-f="aich:${i}" data-k="aich:${i}"${c.on?' checked':''}><label for="ch${i}">${esc(c.t)}</label><span></span><span class="df"><s>${esc(c.a)}</s><span>→</span><b>${esc(c.b)}</b></span></div>`).join('')}${A.ch.length?`<div class="btns">${B('aiok','',`应用 ${A.ch.filter(c=>c.on).length} 项`,{c:'bt pri',disabled:!A.ch.some(c=>c.on)})}${B('aino','','放弃',{c:'bt'})}</div>`:''}`:''}`}
};
const find=(t,id)=>({task:d.tasks,project:d.projects,slot:d.slots,feedback:d.feedback,note:d.notes,book:d.books})[t]?.find(x=>x.id===id);
function detail(){
 let D=S.detail;const own=D&&['plan','ai'].includes(D.type);
 if(D&&!own&&!find(D.type,D.id))D=S.detail=null;
 const el=$('#detail');el.hidden=!D;document.body.classList.toggle('dopen',!!D);
 if(D)el.innerHTML=`<div class="dt0"><span class="grow">${{task:'任务',project:'项目',slot:'时段',feedback:'反馈',note:'笔记',book:'阅读',plan:'日计划',ai:'助手'}[D.type]}</span>${B('close','',ic('plus',17),{c:'ib x',l:'关闭详情'})}</div>`+PANE[D.type](own?null:find(D.type,D.id));
}

function render(){
 if(down){pend=true;return}
 pend=false;
 const ae=document.activeElement,k=ae?.dataset?.k,box=ae?.closest?.('#top,#side,#main,#detail')?.id;
 F=S.focus?idsOf(S.focus.t,S.focus.id):null;
 PV=new Set(S.detail?.type==='ai'&&S.ai?S.ai.ch.filter(c=>c.on&&c.id).map(c=>c.id):[]);
 if(S.roomy)document.documentElement.style.setProperty('--row','34px');else document.documentElement.style.removeProperty('--row');
 document.body.classList.toggle('zen',S.zen&&S.view==='home');
 topBar();sideBar();
 $('#main').innerHTML=S.view==='home'?home():S.view==='tasks'?tasksView():S.view==='projects'?projectsView():S.view==='calendar'?calView():libView();
 detail();
 if(k&&!document.contains(ae)){
  const q=x=>`[data-k="${CSS.escape(x)}"]`;
  ((box&&document.getElementById(box).querySelector(q(k)))||document.querySelector(q(k))||(S.nextK&&document.querySelector(q(S.nextK)))||$('#main')).focus({preventScroll:true});
 }
 S.nextK='';
}
function openD(type,id,el){S.back=el?.dataset?.k||'';S.detail={type,id};S.edit=false;$('#detail').scrollTop=0;render();$('#detail').focus({preventScroll:true})}
function closeD(){S.detail=null;S.ai=null;S.edit=false;render();if(S.back)document.querySelector(`#main [data-k="${CSS.escape(S.back)}"]`)?.focus({preventScroll:true})}
function pop(el,html){
 const p=$('#pop');if(!p.hidden&&popKey===el.dataset.k){closePop(true);return}
 popKey=el.dataset.k;p.innerHTML=html;p.hidden=false;const r=el.getBoundingClientRect();
 p.style.left=Math.max(8,Math.min(r.right-p.offsetWidth,innerWidth-p.offsetWidth-8))+'px';
 p.style.top=(r.bottom+4+p.offsetHeight>innerHeight?Math.max(8,r.top-p.offsetHeight-4):r.bottom+4)+'px';
 p.querySelector('button,input')?.focus({preventScroll:true});
}
function closePop(back){const p=$('#pop');if(p.hidden)return;p.hidden=true;if(back)document.querySelector(`#main [data-k="${CSS.escape(popKey)}"]`)?.focus({preventScroll:true})}
const dlgOpen=html=>{const g=$('#dlg');g.innerHTML=html;if(!g.open)g.showModal()};
const dlgHead=t=>`<div class="hd"><h2 id="dlgt">${t}</h2>${B('dclose','',ic('plus',17),{c:'ib x',l:'关闭'})}</div>`;

function results(q){
 q=q.trim().toLowerCase();const hit=s=>!q||String(s).toLowerCase().includes(q);
 const out=[['project','projects',d.projects.filter(p=>hit(p.title+p.next)),5],['task','checklist',d.tasks.filter(t=>hit(t.title)&&(q||t.date===T&&isOpenTask(t))),10],['note','note',q?d.notes.filter(n=>hit(n.title+n.body)):[],5],['feedback','feedback',q?d.feedback.filter(f=>hit(f.title+f.body+f.from)):[],5],['book','book',q?d.books.filter(b=>hit(b.title)):[],4]];
 return out.flatMap(([t,i,l,n])=>l.slice(0,n).map(x=>B('hit',t+':'+x.id,`${ic(i,15)}<span class="grow el">${esc(x.title)}</span><span class="m">${esc(t==='task'?rel(x.date):t==='project'?x.done+'/'+x.total:x.from||P(x.projectId)?.title||'')}</span>`,{c:'s1'}))).join('')||'<div class="empty">没有找到匹配内容</div>';
}

/* 助手：本地规则生成预览 */
function suggest(kind,text=''){
 const ok=t=>!F||F.includes(t.projectId),today=d.tasks.filter(t=>t.date===T&&isOpenTask(t)&&ok(t));let ch=[],msg='';
 const mv=(t,to)=>({id:t.id,t:t.title,a:rel(t.date),b:rel(to),on:true,run(){const x=task(t.id);if(x)moveTask(x,to)}});
 if(text){
  const hits=d.tasks.filter(t=>isOpenTask(t)&&text.includes(t.title));
  if(hits.length){const to=/后天/.test(text)?shift(T,2):/明天|推迟|延后/.test(text)?shift(T,1):T;ch=hits.filter(t=>t.date!==to).map(t=>mv(t,to));msg=ch.length?`把提到的任务移到${rel(to)}。`:`提到的任务已经在${rel(to)}。`;return{msg,ch}}
  kind=/逾期|过期/.test(text)?'over':/反馈/.test(text)?'fb':/减轻|太多|推迟|轻松/.test(text)?'light':/时段|空档|排时间|安排时间/.test(text)?'fit':'new';
 }
 if(kind==='over'){ch=d.tasks.filter(t=>isOver(t)&&ok(t)).map(t=>mv(t,T));msg=ch.length?`今天的待办会增加 ${ch.length} 项。`:'没有逾期任务。'}
 if(kind==='light'){ch=today.filter(t=>!t.time&&t.due!==T&&t.state!=='进行中').sort((a,b)=>a.priority-b.priority).slice(0,4).map(t=>mv(t,shift(T,1)));msg=ch.length?'推后未排时段、今天也不到期的任务，优先级低的在前。':'今天没有适合推后的任务。'}
 if(kind==='fb'){ch=openFb().filter(f=>f.status==='待处理'&&!task(f.taskId)&&ok(f)).map(f=>({t:f.title,a:'待处理反馈',b:'今天的任务',on:true,run(){const x=find('feedback',f.id);if(x&&!task(x.taskId))toTask(x)}}));msg=ch.length?`${ch.length} 条反馈会各自关联一项新任务。`:'没有待处理反馈。'}
 if(kind==='fit'){
  const ds=d.slots.filter(s=>visibleSlot(s)&&s.date===T),busy=ds.map(s=>[mm(s.start),mm(s.end)]),from=Math.max(540,...ds.filter(s=>s.done).map(s=>mm(s.end))),list=today.filter(t=>!t.time).sort((a,b)=>(b.due===T)-(a.due===T)||b.priority-a.priority);
  for(const t of list){let p=from,c;while((c=busy.find(b=>p<b[1]&&p+t.minutes>b[0])))p=c[1]+5;if(p+t.minutes>1290)continue;busy.push([p,p+t.minutes]);ch.push({id:t.id,t:t.title,a:'未排时段',b:hm(p)+' – '+hm(p+t.minutes),on:true,run(){const x=task(t.id);if(x)setTime(x,hm(p),x.minutes)}})}
  msg=ch.length?`避开已有时段，排入 ${ch.length} 项${list.length>ch.length?`，另有 ${list.length-ch.length} 项放不下`:''}。`:'没有需要排时段的任务。';
 }
 if(kind==='new'){const pid=S.focus?.t==='project'?S.focus.id:'';ch=[{t:text,a:'无',b:'新任务，今天'+(pid?'，'+P(pid).title:''),on:true,run(){d.addTask(text,pid,T)}}];msg='按这句话新建一项任务。'}
 return{msg,ch};
}

/* 操作 */
const A={
 shortcut(view){
  const label=VIEWS.find(([id])=>id===view)[1];
  const add={tasks:['add','','添加任务'],calendar:['add','slot','安排时段'],note:['quickNote','','新建笔记']}[view];
  const actions=(add?B(add[0],add[1],ic('plus',14)+add[2],{c:'bt pri'}):'')+more('view',view,'查看完整'+label);
  dlgOpen(dlgHead(label)+ops.shortcut(view,{
    actions,progress:pseg,taskInfo:t=>rel(t.date)+' · '+(t.time||span(t.minutes)),
    button:(kind,id,body)=>B('quickDetail',kind+':'+id,body)
  }));
 },
 quickDetail(v,el){A.dclose();A.open(v,el)},
 quickNote(){A.dclose();A.newnote();openD('note',S.lib.note)},
 view(v){if($('#dlg').open)A.dclose();S.view=v;S.zen=false;S.detail=null;S.ai=null;S.edit=false;if(v==='calendar')S.month=S.date.slice(0,7);layoutTree();render();scrollTo(0,0)},
 date(v){if(!validDay(v)){toast('日期范围为 1900 至 2199 年。');return}S.date=v;S.month=v.slice(0,7);S.quick.d='';S.tab=S.tab==='over'?'open':S.tab;render()},
 week(v){A.date(shift(S.date,+v))},
 tab(v){S.tab=v;render()},
 moret(){S.more=true;render()},
 focus(v){const[t,id]=v.split(':');S.detail=null;S.edit=false;if(innerWidth<1200)document.body.classList.remove('menu');
  if(S.view==='tasks'&&t==='project'){S.f.p=S.f.p===id?'':id;render();return}
  S.focus=S.focus?.t===t&&S.focus.id===id?null:{t,id};S.more=false;S.quick.p=null;if(S.focus)S.tab='open';if(S.view!=='home'){S.view='home';scrollTo(0,0)}render()},
 unfocus(){S.focus=null;S.quick.p=null;render()},
 toggle(v,el){const t=task(v);if(!t)return;const r=el.closest('.task');if(r?.classList.contains('going'))return;
  const nx=(r?.nextElementSibling?.querySelector?.('[data-a=toggle]')||r?.previousElementSibling?.querySelector?.('[data-a=toggle]'))?.dataset.k;
  const go=()=>{S.nextK=nx||'';if(!t.done&&S.run?.id===v)stopRun();act((t.done?'已恢复：':'已完成：')+t.title,()=>{d.toggle(v)})};
  if(r&&!t.done&&!RM.matches){r.classList.add('going');setTimeout(go,240)}else go()},
 open(v,el){const i=v.indexOf(':');closePop();openD(v.slice(0,i),v.slice(i+1),el)},
 close:closeD,
 play(v){if(S.run?.id===v){const s=stopRun();render();toast(`已记录专注 ${s<60?s+' 秒':span(Math.floor(s/60))}`);return}if(!isOpenTask(task(v)))return;if(S.run)stopRun();S.run={id:v,at:Date.now()};render()},
 more(v,el){const t=task(v),i=(a,ico,x,c='')=>B(a,v,ic(ico,14)+x,{c:'s1 '+c});
  pop(el,B('open','task:'+v,ic('peek',14)+'打开详情',{c:'s1'})+(P(t.projectId)?B('focus','project:'+t.projectId,ic('projects',14)+'聚焦所属项目',{c:'s1'}):'')+(!isOpenTask(t)?'':(t.date!==T?i('today','today','移到今天'):'')+i('later','arrow','推后一天')+i('prio','flag',t.priority==3?'取消高优先级':'设为高优先级'))+i('del','stop','删除'))},
 later(v){const t=task(v),to=shift(t.date<T?T:t.date,1);act(`已移到${rel(to)}：${t.title}`,()=>moveTask(t,to))},
 today(v){const t=task(v);act('已移到今天：'+t.title,()=>moveTask(t,T))},
 prio(v){const t=task(v);act('已更新优先级',()=>{t.priority=t.priority==3?2:3})},
 del(v){
  const t=task(v);
  if(S.run?.id===v)S.run=null;
  act('已删除：'+t.title,()=>{
   d.tasks.splice(d.tasks.indexOf(t),1);
   const i=d.slots.findIndex(s=>s.taskId===v);
   if(i>=0)d.slots.splice(i,1);
   for(const f of d.feedback)if(f.taskId===v){
    f.taskId='';
    if(f.status==='待验证')f.status='跟进中';
   }
  });
 },
 exp(){S.exp=!S.exp;render()},
 zen(){S.zen=!S.zen;if(S.zen)S.detail=null;render()},
 psort(){S.psort=S.psort==='due'?'plan':'due';S.explicitSort=true;render()},
 side(){
  if(!desktop.matches){
   document.body.classList.toggle('menu');
   $('#top [data-a=side]').setAttribute('aria-expanded',String(treeVisible()));
   return;
  }
  if(railOpen())showBesideRail=!showBesideRail;else showTree=!showTree;
  layoutTree();
 },
 quickl(v){S.detail=null;S.ai=null;S.edit=false;if(v==='over'){S.view='home';S.focus=null;S.tab='over'}else if(v==='wait'){S.view='tasks';S.f={q:'',st:'wait',p:'',g:'date'}}else S.view=v;if(innerWidth<1200)document.body.classList.remove('menu');render();scrollTo(0,0)},
 disp(v,el){pop(el,[['gantt','显示周甘特'],['hideDone','收起已完成时段'],['roomy','舒展行高']].map(([k,t])=>`<label class="opt"><input type="checkbox" data-f="opt:${k}"${S[k]?' checked':''}>${t}</label>`).join(''))},
 theme(v,el){openPreviewTheme(el)},
 add(v){const slot=v==='slot',pid=P(v)?v:S.focus?.t==='project'?S.focus.id:'';
  dlgOpen(dlgHead(slot?'安排时段':'添加任务')+`<form data-form="add"><input name="title" required autofocus autocomplete="off" aria-label="标题" placeholder="要做什么" style="width:100%;height:34px;font-size:14px"><div class="props">${fld('a1','项目',`<select id="a1" name="p">${projOpts(pid)}</select>`)}${fld('a2','日期',`<input id="a2" name="date" type="date" required value="${S.date}">`)}${fld('a3','开始时间',`<input id="a3" name="time" type="time" value="${slot?'13:00':''}"${slot?' required':''}>`)}${fld('a4','时长',`<select id="a4" name="min">${minOpts(30)}</select>`)}${fld('a5','优先级',`<select id="a5" name="pr">${opts([[3,'高'],[2,'中'],[1,'低']],2)}</select>`)}</div><div class="btns"><button class="bt pri">${slot?'安排':'添加'}</button></div></form>`)},
 dclose(){$('#dlg').close()},
 search(){dlgOpen(dlgHead('搜索')+`<input id="sq" type="search" autofocus autocomplete="off" aria-label="搜索内容" placeholder="任务、项目、笔记、反馈"><div id="res">${results('')}</div>`)},
 hit(v){$('#dlg').close();const[t,id]=v.split(':');if(t==='project'){S.view='home';S.focus={t,id};S.tab='open'}openD(t,id)},
 undo(){const f=undoFn;undoFn=null;$('#toast').innerHTML='';f?.()},
 fst(v){S.f.st=v;render()},fg(v){S.f.g=v;render()},
 lib(v){const[k,id]=v.split(':');S.lib[k]=id;render()},
 month(v){if(!+v)return A.date(T);const month=monthStep(S.month,+v);if(month===S.month){toast('日期范围为 1900 至 2199 年。');return}const last=+shift(shift(month+'-01',32).slice(0,7)+'-01',-1).slice(8);A.date(month+'-'+String(Math.min(last,+S.date.slice(8))).padStart(2,'0'))},
 goday(v){if(!validDay(v)){toast('日期范围为 1900 至 2199 年。');return}S.focus=null;S.detail=null;S.view='home';S.tab='open';A.date(v);scrollTo(0,0)},
 conv(v){const f=find('feedback',v);if(f.taskId&&task(f.taskId)){openD('task',f.taskId);return}act('已转成今天的任务：'+f.title,()=>{toTask(f)})},
 read(v){const b=find('book',v);if(b.page>=b.pages){toast('这本书已经读完');return}act(`${b.title} 读到第 ${Math.min(b.pages,b.page+10)} 页`,()=>{b.page=Math.min(b.pages,b.page+10)})},
 booktask(v){const b=find('book',v);act('已添加阅读任务',()=>{d.addTask(`阅读${b.title}`,b.projectId||'',T)})},
 newnote(){act('已新建笔记',()=>{const n={id:'nx'+(++seq),title:'未命名笔记',body:'',projectId:S.focus?.t==='project'?S.focus.id:'',date:T};d.notes.unshift(n);S.lib.note=n.id})},
 notetask(v){const n=find('note',v);act('已添加跟进任务',()=>{d.addTask('跟进：'+n.title,n.projectId||'',T)})},
 slotask(v){const s=find('slot',v);act('已添加准备任务',()=>{d.addTask('准备：'+s.title,'',s.date)})},
 slotd(v){const s=find('slot',v);act('已更新时段',()=>{s.done=!s.done})},
 slotx(v){const s=find('slot',v);act('已移除时段：'+s.title,()=>{const t=task(s.taskId);if(t)t.time='';d.slots.splice(d.slots.indexOf(s),1)})},
 plan(v,el){openD('plan','',el)},
 ai(v,el){if(S.detail?.type==='ai')closeD();else{openD('ai','',el);$('#detail input')?.focus()}},
 airun(v){S.ai=suggest(v);render()},
 aiok(){const c=S.ai.ch.filter(x=>x.on);S.ai=null;act(`已应用 ${c.length} 项改动`,()=>c.forEach(x=>x.run()))},
 aino(){S.ai=null;render()},
 editp(v,el){if(S.detail?.type!=='project'||S.detail.id!==v)openD('project',v,el);S.edit=true;render();$('#e1')?.focus()},
 editx(){S.edit=false;render()}
};
function stopRun(){const s=Math.floor((Date.now()-S.run.at)/1000),t=task(S.run.id);if(t)t.spent=(t.spent||0)+s;S.run=null;return s}
setInterval(()=>{const c=$('#clk');if(c&&S.run)c.textContent=clock()},1000);

addEventListener('pointerdown',()=>{down=true},true);
const release=()=>setTimeout(()=>{down=false;if(pend)render()},0);
addEventListener('pointerup',release,true);addEventListener('pointercancel',release,true);
document.addEventListener('click',e=>{
 down=false;
 if(e.target===$('#dlg')){$('#dlg').close();return}
 const el=e.target.closest('[data-a]'),inPop=e.target.closest('#pop');
 if(!inPop&&!(el&&el.dataset.k===popKey))closePop();
 if(el&&!el.disabled){const a=el.dataset.a;if(inPop)closePop(true);A[a]?.(el.dataset.v,el)}
 if(pend)render();
});
document.addEventListener('submit',e=>{
 e.preventDefault();const f=e.target,v=Object.fromEntries(new FormData(f)),k=f.dataset.form,t=(v.t??v.title??'').trim();
 if(k!=='proj'&&!t){f.querySelector('input')?.focus();return}
 if(k==='quick'){const date=v.d||S.date;S.quick.t='';act(`已添加到${rel(date)}：${t}`,()=>{d.addTask(t,v.p,date)});$('#main [data-k="q:t"]')?.focus({preventScroll:true})}
 if(k==='ptask'){act('已添加关联任务：'+t,()=>{d.addTask(t,f.dataset.id,S.date)});$('#detail [data-k=pt]')?.focus()}
 if(k==='add'){const issue=slotIssue(v.date,v.time,+v.min);if(issue){let alert=f.querySelector('[role=alert]');if(!alert){alert=document.createElement('p');alert.setAttribute('role','alert');f.querySelector('.btns').before(alert)}alert.textContent=issue;return}$('#dlg').close();act(`已添加到${rel(v.date)}：${t}`,()=>{const x=d.addTask(t,v.p,v.date);x.priority=+v.pr;x.minutes=+v.min;if(v.time)setTime(x,v.time,+v.min)})}
 if(k==='proj'){if(!t||!validDay(v.due)){toast('请填写项目名称和有效期限');return}const p=P(f.dataset.id);S.edit=false;act('已更新项目：'+t,()=>{Object.assign(p,{title:t,planId:v.planId,state:v.state,due:v.due||p.due,nextId:v.nextId,source:v.source.trim(),progress:v.progress.trim(),updated:T})})}
 if(k==='ai'){S.ai=suggest('',t);render()}
});
document.addEventListener('change',e=>{
 const el=e.target;if(el.dataset.q){S.quick[el.dataset.q]=el.value;return}
 if(!el.dataset.f)return;const[type,k,id]=el.dataset.f.split(':'),v=el.value;
 if(type==='opt'){S[k]=el.checked;if(k==='roomy')rememberRows(S.roomy);render();return}
 if(type==='flt'){S.f[k]=v;render();return}
 if(type==='aich'){S.ai.ch[+k].on=el.checked;render();return}
 const o=find(type,id);if(!o)return;
 if((k==='title'&&!v.trim())||((k==='date'||k==='due'&&v)&&!validDay(v))){render();toast('请填写有效名称和日期');return}
 act('已更新：'+o.title,()=>{
  if(type==='task'){
   if(k==='date')moveTask(o,v);
   else if(k==='time')setTime(o,v,o.minutes);
   else if(k==='minutes')o.time?setTime(o,o.time,+v):o.minutes=+v;
   else if(k==='state'){if(['完成','已取消'].includes(v)&&S.run?.id===id)stopRun();if((v==='完成')!==o.done)d.toggle(id);o.state=v}
   else o[k]=k==='priority'?+v:k==='title'?v.trim():v;
  }else if(type==='slot'){
   if(!v||o.google)return false;const candidate=k==='end'&&v==='00:00'?'24:00':v;const start=k==='start'?v:o.start,end=k==='end'?candidate:o.end;const issue=slotIssue(o.date,start,mm(end)-mm(start),o.id);if(issue){render();toast(issue);return false}o[k]=candidate;
   const t=task(o.taskId);if(t){t.time=o.start;t.minutes=mm(o.end)-mm(o.start)}
   d.slots.sort((a,b)=>a.start.localeCompare(b.start));
  }else if(type==='book')o.page=Math.max(0,Math.min(o.pages,Math.round(+v)||0));
  else o[k]=k==='title'?v.trim():v;
 });
 if(type==='slot'&&!v)render();
});
const typed=e=>{const el=e.target;if(e.isComposing)return;
 if(el.dataset?.q==='t')S.quick.t=el.value;
 if(el.id==='fq'){S.f.q=el.value;$('#tl').innerHTML=tlist()}
 if(el.id==='sq')$('#res').innerHTML=results(el.value)};
document.addEventListener('input',typed);document.addEventListener('compositionend',typed);

let hot='';
function link(id,lane){
 const g=$('.gantt');if(g)g.classList.toggle('hov',!!lane);
 const c=$('#cap');if(c&&c.dataset.h!==(lane||'')){c.dataset.h=lane||'';c.innerHTML=cap(lane)}
 if(id===hot&&document.querySelector('.hot'))return;hot=id;
 document.querySelectorAll('.hot').forEach(x=>x.classList.remove('hot'));
 if(id)document.querySelectorAll(`[data-p="${CSS.escape(id)}"]`).forEach(x=>x.classList.add('hot'));
}
const over=e=>{const el=e.target.closest?.('[data-p]')||e.target.closest?.('.task')?.querySelector('[data-p]');link(el?.dataset.p||'',e.target.closest?.('[data-lane]')?.dataset.lane||'')};
document.addEventListener('pointerover',over);document.addEventListener('focusin',over);

document.addEventListener('keydown',e=>{
 if(e.isComposing)return;
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();A.search();return}
 const dl=$('#dlg');
 if(dl.open){
  const l=[...dl.querySelectorAll('#res button')];if(!l.length)return;const i=l.indexOf(document.activeElement);
  if(e.key==='ArrowDown'){e.preventDefault();l[Math.min(i+1,l.length-1)].focus()}
  if(e.key==='ArrowUp'){e.preventDefault();i<=0?$('#sq').focus():l[i-1].focus()}
  if(e.key==='Enter'&&e.target.id==='sq'){e.preventDefault();l[0].click()}
  return;
 }
 const pp=$('#pop');
 if(!pp.hidden&&['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();const l=[...pp.querySelectorAll('button,input')],i=l.indexOf(document.activeElement);l[(i+(e.key==='ArrowDown'?1:-1)+l.length)%l.length].focus();return}
 if(e.key==='Escape'){
  if(!pp.hidden)closePop(true);
  else if(document.body.classList.contains('menu')&&!desktop.matches)A.side();
  else if(S.detail)closeD();else if(S.zen){S.zen=false;render()}else if(S.focus)A.unfocus();
  return;
 }
 if(e.target.classList?.contains('day')&&['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();A.week(e.key==='ArrowLeft'?-1:1);document.querySelector('.day[aria-pressed=true]')?.focus()}
});
addEventListener('resize',()=>closePop());
const ops=createOps({d,root:$('#main'),day:()=>S.date,render,toast,slotIssue,esc,mutate:act,
 sorted(kind){
  if(kind!=='projects')return;
  const previous=S.explicitSort;
  S.explicitSort=false;
  return ()=>{S.explicitSort=previous};
 },
 singleTaskSlot:true,transfer:moveToDay,endFocus(id){if(S.run?.id===id)stopRun()}});
render();
