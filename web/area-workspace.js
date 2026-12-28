import {h,I,btn,iconBtn,kinds,labels,names,index,active,projectInfo} from './ui.js';
import {stageLabel} from './task-state.js';
import {trainingWeek} from './fitness.js';

const topics=[
  ['work','目标与行动','target','目标'],['reading','阅读与笔记','book','阅读'],
  ['life','生活与健身','home','生活'],['review','反馈与复盘','review','复盘']
];
const areaTab=key=>'areas-'+key;
export const isAreaTab=id=>id==='areas'||topics.some(([key])=>areaTab(key)===id);
export function areaModel(state,returnLabel='',reason=''){
  return {mode:'builtin',areas:true,returnLabel,reason,deskState:state,
    version:state.version,now:new Date().toISOString()};
}
const areaLink=(route,text)=>`<a class="aw-link" href="#${h(route)}">${h(text)}${I('right',13)}</a>`;
const add=(kind,text)=>btn('create',text,'plus','aw-add',kind);
const emptyLine=text=>`<p class="aw-empty">${h(text)}</p>`;
const compactDate=d=>d?d.slice(5).replace('-','/'):'';
const latest=(a,b)=>(b.updated||'').localeCompare(a.updated||'');
const dueFirst=(a,b)=>(a.due||'~').localeCompare(b.due||'~')||b.priority-a.priority||latest(a,b);
const row=(x,caption,extra='')=>`<div class="aw-line" data-item="${h(x.id)}">
  ${I(kinds[x.kind],14)}<a href="#item/${h(x.id)}" title="${h(x.title)}">${h(x.title)}</a>
  ${caption?`<span class="aw-caption">${h(caption)}</span>`:''}${extra}</div>`;
const sub=(title,n,links)=>`<div class="aw-sub"><h3>${h(title)}<small>${n}</small></h3>${links}</div>`;
const list=(xs,draw,limit,text)=>xs.length
  ?`<div class="aw-list">${xs.slice(0,limit).map(draw).join('')}</div>`:emptyLine(text);

// The four areas are projections of the indexed workspace. Links and editor
// buttons carry native IDs, so a change made here is visible on the desk.
export function domainWorkspace(model,v){
  const s=model.deskState;
  if(!s.map)index(s);
  const tab=topics.find(([key])=>areaTab(key)===v.id)?.[0]||'areas';
  const full=tab!=='areas';
  const current=kind=>s.byKind[kind].filter(x=>active(x)&&!x.details.private&&!x.details.trashedAt);
  const block=(name,rows,links,draw,limit,empty)=>sub(name,rows.length,links)+list(rows,draw,full?Infinity:limit,empty);
  const work=()=>{
    const goals=current('goal'),plans=current('plan');
    const projects=current('project').sort(dueFirst);
    const tasks=current('task').sort(dueFirst);
    const page=block('目标与规划',[...goals,...plans],
      add('goal','目标')+add('plan','规划')+areaLink('goals','查看'),
      x=>row(x,labels[x.kind]),2,'写下希望达到的目标，或先建一份规划。');
    const portfolio=block('项目进展',projects,add('project','项目')+areaLink('projects','项目库'),p=>{
      const {list,done,next,changed,fact}=projectInfo(s,p);
      const status=changed?'依据待复查':!fact?'待补进展':!next?'待定下一步':'';
      return row(p,status||`任务 ${done}/${list.length}`);
    },3,'可以单独添加项目，之后再关联目标或规划。');
    const queue=block('未完成任务',tasks,add('task','任务')+areaLink('tasks','全部'),t=>
      row(t,compactDate(t.due),btn('stage-picker',h(stageLabel(t)),'','aw-change',t.id,'aria-haspopup="menu"')),
      3,'没有未完成的任务。');
    return page+portfolio+queue;
  };
  const reading=()=>{
    const books=current('book').sort((a,b)=>Number(b.state==='reading')-Number(a.state==='reading')||latest(a,b));
    const notes=current('note').sort(latest);
    return block('阅读书单',books,add('book','书籍')+areaLink('panorama/database/book','书架'),b=>{
      const d=b.details;
      return row(b,d.pages?`${d.position||0} / ${d.pages} ${d.unit||'页'}`:names[b.state],
        iconBtn('read','plus','记录阅读 · '+b.title,b.id,'aw-read'));
    },4,'还没有在读或想读的书。')+block('最近笔记',notes,add('note','笔记')+areaLink('records/cards','笔记库'),
      n=>row(n,compactDate(n.details.on||n.updated)),4,'在此记录想法，也可以从书籍详情创建读书笔记。');
  };
  const life=()=>{
    const week=trainingWeek(s,s.today);
    const records=current('life').filter(x=>x.details.category!=='健身训练'||!x.details.trainingMinutes).sort(latest);
    return block('本周训练',week.sessions.filter(x=>!x.details.private&&!x.details.trashedAt),areaLink('fitness','记录训练'),
      x=>row(x,`${compactDate(x.details.on)} · ${x.details.trainingMinutes} 分钟`),3,'本周还没有训练记录。')+
      block('生活记录',records,add('life','生活')+areaLink('panorama/database/life','全部'),
        x=>row(x,x.details.category||compactDate(x.details.on)),4,'从一条独立的生活记录开始。');
  };
  const review=()=>{
    const pending=current('feedback').sort((a,b)=>(a.details.checkOn||'~').localeCompare(b.details.checkOn||'~')||latest(a,b));
    const periods=[['day','日复盘'],['week','周复盘'],['month','月复盘']];
    const reviews=periods.map(([unit,title])=>{
      const saved=s.reviews.filter(x=>x.unit===unit).sort((a,b)=>b.confirmed.localeCompare(a.confirmed))[0];
      const label=saved?`${saved.first} · 第 ${saved.version} 版`:'尚未保存';
      return `<a class="aw-line" href="#panorama/periods/${unit}">${I('calendar',14)}<strong>${title}</strong>
        <span class="aw-caption">${h(label)}</span>${I('right',14)}</a>`;
    }).join('');
    return block('待处理反馈',pending,add('feedback','反馈')+areaLink('feedback','收件箱'),
      x=>row(x,names[x.state],btn('decide','处理','','aw-change',x.id)),4,'暂时没有可显示的待处理反馈。')+
      sub('复盘记录',s.reviews.length,areaLink('review','写复盘'))+reviews;
  };
  const sections={work,reading,life,review};
  const body=topics.filter(([key])=>!full||key===tab).map(([key,title,icon])=>`<section class="aw-area" data-area="${key}">
    <header><h2>${I(icon,17)}${title}</h2>${areaLink('folio/'+(full?'areas':areaTab(key)),full?'全部领域':'展开')}</header>
    ${sections[key]()}</section>`).join('');
  const filters=[['areas','全部领域','','全部'],...topics].map(([key,text,,short])=>
    `<a href="#folio/${key==='areas'?key:areaTab(key)}" aria-label="${text}" ${key===tab?'aria-current="page"':''}><span>${text}</span><span>${short}</span></a>`).join('');
  return `<div id="folio"><div class="aw-shell"><header class="aw-heading">
    <h1>领域工作区</h1><div>${model.returnLabel?areaLink('folio',model.returnLabel):''}${areaLink('panorama','全景工作区')}${areaLink('database','全部资料')}</div>
    </header>${model.reason?`<p class="fx-warning" role="status">数据包未加载。${h(model.reason)}</p>`:''}
    <nav class="aw-tabs" aria-label="选择领域">${filters}</nav>
    <div class="aw-panels${full?' aw-full':''}">${body}</div></div></div>`;
}
