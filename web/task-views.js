import {active,h,fmt,monday,names,option,priorities,shift,week,labels} from './ui.js';
import {art} from './desk-icons.js';
import {pref} from './workspace.js';
import {manualOrder} from './desk-drag.js';
import {deskSortControl,setDeskSort} from './desk-sort.js';
import {grab,handle,rowGrip,bindSections} from './tv-layout.js';
import {available,makeView,outline,projectOf,facts,flags,columns,stages,stage,span,minute,clock} from './tv-model.js';
import {inlineEditor,bindEditor,handleAction,toggleBatch,resetBatch,prefKey} from './tv-actions.js';

const dates={pending:'待办',done:'已完成',late:'逾期',all:'全部'};
const parts={feedback:'待处理反馈',reading:'继续阅读',notes:'最近记录'};
const firstDay=(s,v)=>v.date||s.today;
const stamp=date=>date?date.slice(5).replace('-','/'):'—';
const when=(s,date)=>date===s.today?'今天':date===shift(s.today,1)?'明天':stamp(date);
const tone=color=>`style="--tv-tone:${color}"`;
const cut=value=>`<span class="tv-cut">${h(value)}</span>`;
const count=n=>`<small class="tv-count">${n}</small>`;
const title=text=>text?`title="${h(text)}" aria-label="${h(text)}"`:'';
const tag=(attr,body,cls='',tip='',extra='')=>`<button type="button" class="${cls}" ${attr} ${title(tip)} ${extra}>${body}</button>`;
const action=(op,id,body,cls='',tip='',extra='')=>tag(`data-do="${op}" data-id="${h(id)}"`,body,cls,tip,extra);
const control=(op,id,body,cls='',tip='',extra='')=>tag(`data-tv="${op}" data-id="${h(id)}"`,body,cls,tip,extra);
const icon=(op,id,glyph,tip,cls='')=>action(op,id,art(glyph,15),'tv-icon '+cls,tip);
const tool=(op,id,glyph,tip,cls='')=>control(op,id,art(glyph,15),'tv-icon '+cls,tip);
const jump=(url,label,cls='tv-link')=>`<a href="#${h(url)}" class="${cls}">${h(label)}${art('chevron',13)}</a>`;
const empty=msg=>`<p class="tv-empty">${h(msg)}</p>`;
const meter=(done,total)=>`<progress max="${total||1}" value="${done}" aria-label="完成 ${done} / ${total} 项"></progress>`;
const head=(key,label,n,buttons='')=>`<div class="tv-section"><h2>${handle(key,h(label)+(n==null?'':count(n)))}</h2><div class="tv-flex">${buttons}</div></div>`;
const leftIcon=art('chevron',14);
function preferences(s,v){
  const saved=pref(s,prefKey(v.id),{});
  const fields=Object.keys(columns);
  return {columns:Array.isArray(saved.columns)?fields.filter(k=>saved.columns.includes(k)):fields,custom:saved.custom===true,
    density:[28,30,34].includes(saved.density)?saved.density:30,feedback:saved.feedback!==false,reading:saved.reading!==false,notes:saved.notes!==false};
}
function model(s,v){
  if(!v.taskViews||v.taskViews.workspace!==s.workspace||v.taskViews.kind!==v.id){
    v.taskViews={workspace:s.workspace,kind:v.id,group:'pending',fold:new Set(),selectedIds:new Set(),last:null,
      selectionVersion:null,expanded:new Set(),settings:preferences(s,v),forDay:firstDay(s,v)};
  }
  const st=v.taskViews;
  if(st.forDay!==v.date){
    st.forDay=v.date;st.group='pending';st.selected='';st.fold.clear();resetBatch(st);
  }
  return makeView(s,v,st);
}
function header(m){
  const {s,v,state:st}=m,date=v.date,first=monday(date),now=date===s.today;
  const weeks=Array.from({length:7},(_,i)=>{
    const day=shift(first,i);
    const slots=s.activeSlots.filter(x=>x.day===day&&available(s.map.get(x.target)));
    const plans=s.commitments.filter(c=>c.active&&c.unit==='day'&&c.first===day&&available(s.map.get(c.target)));
    const colors=[...new Set([...plans,...slots].map(x=>m.color(s.map.get(x.target))))].slice(0,3);
    return action('date',day,`<span>${week(day)}</span><b>${+day.slice(-2)}</b>
      <i>${colors.map(c=>`<i ${tone(c)}></i>`).join('')}</i>`,'tv-day',`${day}　${plans.length} 项计划，${slots.length} 个本地时段`,`aria-pressed="${date===day}"`);
  }).join('');
  return `<header class="tv-head tv-flex">
    <h1>${now?'今天':fmt(date)}</h1>
    <span>${now?fmt(date)+'，':''}星期${week(date).slice(-1)}</span>
    <div class="tv-flex tv-date-controls">${action('prev','',leftIcon,'tv-icon tv-left','前一天')+action('next','',leftIcon,'tv-icon','后一天')}
    ${now?'':action('today','home','今天','tv-link','回今天')}</div>
    <div class="tv-flex tv-tools">
    ${tool('columns','','settings',v.id==='tree'?'显示设置':'显示选项与表格列','tv-bordered')}
    ${icon('appearance','','theme','外观','tv-bordered tv-theme')}
    ${action('create','task',art('plus',15)+'<span>添加任务</span>','tv-primary','添加任务')}</div>
    </header><div class="tv-week" role="group" aria-label="本周计划">${weeks}</div>`;
}
function filters(m){
  const {state:st,group,sets,v}=m;
  const tabs=Object.entries(dates).map(([id,name])=>control('group',id,h(name)+count(sets[id].length),'tv-tab','',`aria-label="${name} ${sets[id].length}" aria-pressed="${id===group}" ${id===group?grab('tasks'):''}`)).join('');
  const detail=v.id==='tree'?control('next','','下一步','tv-link','只看项目下一步',`aria-pressed="${!!st.onlyNext}"`)+
    tool('expand','','down','全部展开')+tool('collapse','','up','全部折叠'):
    control('batch','',art('calendar',13)+(st.batch?'取消批量':'批量排期'),'tv-link',st.batch?'取消批量':'批量编辑与排期',`aria-pressed="${!!st.batch}"`);
  const activeFilters=[st.project==='none'?'独立任务':m.s.map.get(st.project)?.title,
    ({both:'重要且紧急',important:'重要',urgent:'紧急'})[st.mark],st.query].filter(Boolean);
  return `<div class="tv-filters tv-flex">
    <div class="tv-tabs" role="group" aria-label="任务范围">${tabs}</div>
    <div class="tv-flex tv-small-tools">${detail}${deskSortControl(m.s,v)}${tool('filter','','search','搜索与筛选任务')}</div>
  </div>
  ${activeFilters.length?control('clear','',cut(activeFilters.join('　'))+art('plus',13),'tv-chip','清除筛选'):''}`;
}
function markers(t){
  const f=flags(t);
  return (f.important?`<i class="tv-hot" role="img" aria-label="重要" title="重要">${art('flag',12)}</i>`:'')+
    (f.urgent?`<i class="tv-urgent" role="img" aria-label="紧急" title="紧急">${art('bolt',12)}</i>`:'');
}
function check(t){
  const done=t.state==='done',label=(done||t.state==='cancelled'?'重新打开':'完成')+'「'+t.title+'」';
  return control('check',t.id,`<i>${done?art('check',11):t.state==='cancelled'?'×':''}</i>`,
    'tv-check '+(t.state==='doing'?'tv-doing':''),label,`role="checkbox" aria-checked="${done}"`);
}
function taskTitle(t,selecting=false){
  const body=cut(t.title)+markers(t);
  return selecting?`<span class="tv-task-title">${body}</span>`:action('taskdialog',t.id,body,'tv-task-title',t.title);
}
function stageCell(t,selecting=false){
  const key=stage(t),label=stages[key];
  if(selecting)return `<span class="tv-stage tv-col-state" data-stage="${key}">${h(label)}</span>`;
  return action('stage-picker',t.id,h(label),'tv-stage tv-col-state','切换状态，当前'+label,`aria-haspopup="menu" data-stage="${key}"`);
}
function priority(t){
  return `<i class="tv-level" data-priority="${t.priority}" title="${priorities[t.priority]}"><i></i><i></i><i></i></i>`;
}
function tools(m,t){
  const activeTimer=m.s.busy?.target===t.id;
  return `<span class="tv-end">
    ${active(t)?icon('timer',t.id,activeTimer?'stop':'play',(activeTimer?'结束专注':'开始专注')+' · '+t.title,'tv-play'+(activeTimer?' tv-busy':'')):''}
    ${tool('more',t.id,'more','更多操作，'+t.title)}
  </span>`;
}
function timeCell(m,t,selecting=false){
  const slots=m.timed.get(t.id)||[];
  const label=slots.length?slots[0].time+(slots.length>1?' +'+(slots.length-1):''):
    !active(t)?'—':m.daily.chosen.has(t.id)?when(m.s,m.v.date):'未排';
  if(selecting||(!slots.length&&!active(t)))return `<span class="tv-col-time">${h(label)}</span>`;
  if(slots.length){
    const edit=slots.length===1&&active(t);
    return action(edit?'slotedit':'taskdialog',edit?slots[0].id:t.id,
      h(label),'tv-col-time',slots.map(x=>x.time+'　'+x.minutes+' 分钟').join('，'));
  }
  return action('schedule',t.id,h(label),'tv-col-time','安排时段 · '+t.title);
}
function tree(m){
  const {state:st}=m;
  // A drag records only the visible siblings. Build the manual tree from
  // its original scope so a saved task rank cannot move a whole branch.
  const manual=m.sort.order==='default';
  const rank=manual?new Map(m.visible.map((t,i)=>[t.id,i])):null;
  function siblings(nodes,key){
    const values=[...nodes.values()];
    return manual&&values.length>1?manualOrder(m.s,key,values,m.v):values;
  }
  function group(node,depth){
    const {item,children,tasks}=node,open=!st.fold.has(item.id);
    const name=item.kind==='project'?'项目':item.kind==='plan'?'规划':item.kind==='goal'?'目标':'';
    const toggle=control('fold',item.id,art(open?'down':'chevron',13),'tv-twist',
      (open?'折叠':'展开')+item.title,`aria-expanded="${open}"`);
    const kind=item.kind;
    const symbol=art(({project:'projects',goal:'goal',plan:'folder',standalone:'jobs'})[kind],14);
    const text=`<i>${symbol}</i>${cut(item.title)}`;
    const label=kind==='standalone'?control('fold',item.id,text,'tv-topic'):action('peek',item.id,text,'tv-topic','查看'+name+' · '+item.title);
    const info=kind==='project'?facts(m.s,item):null;
    const hint=info?`<span class="tv-project-note tv-cut">${h(info.result||info.nextText||'')}</span>
      <small>${h(names[item.state])}</small>
      ${action('peek',item.id,`<span>${info.done}/${info.total}</span>${meter(info.done,info.total)}`,'tv-progress','查看项目进度 · '+item.title)}`:
      `<small>${kind==='plan'?children.size+' 个项目':node.count+' 项'}</small>`;
    const key=kind==='goal'?'tree-plans':kind==='plan'?'projects':'tasks';
    const row=kind==='standalone'?'':`data-desk-row="${h(item.id)}"`;
    const tip=kind==='goal'||kind==='plan'?'title="拖动或按 Alt 加上下键在同层换序"':'';
    if(manual)tasks.sort((a,b)=>rank.get(a.id)-rank.get(b.id));
    return `<section class="tv-node tv-${kind}" style="--depth:${depth};--tv-tone:${m.color(item)}">
      <div class="tv-node-line" data-node="${h(item.id)}" ${row} ${tip}>${row?rowGrip:''}${toggle}${label}${hint}</div>
      ${open?`<div class="tv-children" data-desk-list="${key}">${siblings(children,key).map(c=>group(c,depth+1)).join('')}
        ${tasks.map(t=>`<div class="tv-tree-task ${t.id===m.picked?.id?'tv-current':''} ${active(t)?'':'tv-ended'}" data-task="${h(t.id)}" data-desk-row="${h(t.id)}" ${active(t)&&m.s.busy?.target!==t.id?`data-desk-task="${h(t.id)}"`:''}>
          ${rowGrip}${check(t)}${taskTitle(t)}${stageCell(t)}
          <small class="tv-col-minutes">${t.details.estimate?t.details.estimate+' 分':'—'}</small>
          ${timeCell(m,t)}<small class="tv-col-due ${urgency(m,t)}">${when(m.s,t.due)}</small>
          ${tool('select',t.id,'peek','定位项目 · '+t.title)}${tools(m,t)}
        </div>`).join('')}</div>`:''}
      </section>`;
  }
  const nodes=outline(m.s,manual?m.sets[m.group]:m.visible);
  return `<div class="tv-outline" data-desk-list="tree-roots">
    <div class="tv-tree-head"><span>${art('rules',14)}项目大纲</span><span class="tv-col-state">状态</span><span class="tv-col-minutes">预计</span><span class="tv-col-time">安排</span><span class="tv-col-due">截止</span><i></i></div>
    ${siblings(nodes,'tree-roots').map(n=>group(n,0)).join('')||empty('当前范围没有任务。')}</div>`;
}
function urgency(m,t){return active(t)&&t.due&&t.due<=m.s.today?t.due<m.s.today?'tv-late':'tv-soon':''}
function taskTable(m){
  const {state:st,visible}=m;
  const selected=st.selectedIds,activeList=visible.filter(active),bulk=st.batch,cols=st.settings.columns;
  const stale=st.selectionVersion!=null&&st.selectionVersion!==m.s.version;
  const enabled=selected.size>0&&!stale;
  const select=(id,on,name)=>control('picked',id,`<i>${on?art('check',11):''}</i>`,'tv-check tv-square',name,`role="checkbox" aria-checked="${on}"`);
  function cell(t,k){
    const p=projectOf(m.s,t);
    const inline=(field,body,tip,cls)=>bulk?`<span class="${cls}" ${title(tip)}>${body}</span>`:
      control('inline',t.id,body,cls,tip,`data-prop="${field}"`);
    switch(k){
      case 'project':return inline('parent',`<i class="tv-dot"></i>${cut(p?p.title.split(' · ')[0]:'独立')}`,p?.title||'独立任务','tv-col-project');
      case 'state':return stageCell(t,bulk);
      case 'priority':return inline('priority',priority(t)+`<span>${priorities[t.priority]}</span>`,'优先级 · '+priorities[t.priority],'tv-col-priority');
      case 'time':return timeCell(m,t,bulk);
      case 'minutes':return inline('minutes',t.details.estimate?t.details.estimate+' 分':'—','预计分钟 · '+t.title,'tv-col-minutes');
      case 'due':return inline('due',when(m.s,t.due),'截止日期 · '+(t.due||'未定'),'tv-col-due '+urgency(m,t));
    }
  }
  const header=key=>{
    const selected=m.sort.order===key,desc=selected&&m.sort.desc;
    const label=key==='title'?'任务':key==='priority'?'优先':columns[key];
    return control('sort',key,`<span>${label}</span>${selected?art(desc?'down':'up',11):''}`,
      'tv-col-'+key,'按'+(columns[key]||'任务名称')+'排序，点击'+(desc?'恢复原顺序':selected?'降序':'升序'),
      `aria-pressed="${selected}" data-direction="${selected?desc?'descending':'ascending':'none'}"`);
  };
  function row(t){
    const chosen=bulk&&selected.has(t.id),editing=st.draft?.id===t.id;
    // Keep an editing row in the visible order when its neighbours move.
    const drag=bulk?'':`data-desk-row="${h(t.id)}" ${editing?'data-skip-drag':''}`;
    return `<div class="tv-grid tv-grid-task ${active(t)?'':'tv-ended'} ${chosen||editing?'tv-current':''}" data-task="${h(t.id)}" ${drag} ${active(t)&&!bulk&&!editing&&m.s.busy?.target!==t.id?`data-desk-task="${h(t.id)}"`:''} ${tone(m.color(t))}>
      ${!bulk&&!editing?rowGrip:''}${bulk?active(t)?select(t.id,chosen,'选择 '+t.title):'<span class="tv-check">—</span>':check(t)}
      ${taskTitle(t,bulk)}
      <div class="tv-meta-cols">${cols.map(k=>cell(t,k)).join('')}</div>
      ${bulk?'<span class="tv-end"></span>':tools(m,t)}
    </div>${editing?inlineEditor(m,t):''}`;
  }
  const extras=st.draft&&!visible.some(t=>t.id===st.draft.id);
  const outside=extras&&m.s.map.get(st.draft.id);
  return `<div class="tv-ledger ${st.settings.custom?'tv-custom':''}" data-desk-list="tasks">
    ${bulk?`<div class="tv-selection tv-flex">
      <b>已选 ${selected.size} 项</b>${stale?control('clear-selection','','列表已更新，重新选择','tv-link'):''}
      ${control('bulk','','批量编辑','tv-link','',enabled?'':'disabled')}
      ${control('schedule','',art('calendar',13)+'安排时段','tv-primary','',enabled?'':'disabled')}</div>`:''}
    ${extras?available(outside)?`<p class="tv-draft-caption">保留的草稿　${h(outside.title)}</p>${inlineEditor(m,outside)}`:
      `<div class="tv-stale">该任务已移除，无法提交。${control('cancel','','关闭草稿')}</div>`:''}
    <div class="tv-grid tv-labels">${bulk?select('all',selected.size===activeList.length&&selected.size>0,'全选未完成任务'):'<span class="tv-check"></span>'}
      ${header('title')}<div class="tv-meta-cols">${cols.map(header).join('')}</div><span class="tv-end"></span></div>
    ${visible.map(row).join('')||empty('当前范围没有任务。')}
    </div>`;
}
function context(m){
  const p=m.selectedProject,t=m.picked;
  if(!t)return `<section class="tv-context" data-box="context">${head('context','当前项目',null,jump('projects','查看项目'))}${empty('当前范围没有选中任务。')}</section>`;
  const info=facts(m.s,p);
  if(!p)return `<section class="tv-context" data-box="context">${head('context','独立任务',null,icon('edit',t.id,'pencil','编辑任务'))}
    ${taskTitle(t)}<p>${h(t.details.summary||'这项任务尚未归入项目。')}</p></section>`;
  return `<section class="tv-context" data-box="context" ${tone(m.color(p))}>
    ${head('context','当前项目',null,jump('item/'+p.id,'详情'))}
    ${action('peek',p.id,art('folder',14)+cut(p.title)+`<small>${info.done} / ${info.total}</small>`,'tv-picked')}
    <p>${h(info.result||'尚无已确认进展。')}</p>
    ${info.evidence?action('peek',info.source?.id||p.id,
      `<small>${info.changed?'依据已变':'依据'}</small>${cut(info.evidence)}${art('top',13)}`,'tv-ref',info.evidence):action('progress',p.id,'记录进展','tv-link')}
    ${action(info.next?'taskdialog':'nextstep',info.next?.id||p.id,`<small>下一步</small>${cut(info.nextText||'选择下一步')}${art('chevron',13)}`,'tv-ref')}
  </section>`;
}
function projectList(m){
  const more=m.state.expanded.has('projects'),projects=m.projects;
  return `<section class="tv-projects" data-box="projects" data-desk-list="projects">${head('projects','进行中的项目',projects.length,(projects.length>6?control('expand-section','projects',more?'收起':'展开','tv-link'):'')+jump('projects','查看全部'))}
    <div class="tv-project-line tv-project-labels"><span>项目</span><span>下一步</span><span>截止</span><span>进度</span></div>
    ${projects.slice(0,more?projects.length:6).map(p=>{
      const info=facts(m.s,p);
      return `<div class="tv-project-line" data-desk-row="${h(p.id)}" ${tone(m.color(p))}>
      ${rowGrip}${action('peek',p.id,art('folder',14)+cut(p.title),'tv-p-name',p.title)}
      ${action(info.next?'taskdialog':'nextstep',info.next?.id||p.id,cut(info.nextText||'选择下一步'),'tv-p-next',info.nextText||'选择下一步')}
      <small>${stamp(p.due)}</small>
      ${action('peek',p.id,`<small>${info.total?Math.round(info.done*100/info.total)+'%':'—'}</small>${meter(info.done,info.total)}`,'tv-progress','查看项目 · '+p.title)}
      </div>`;
    }).join('')||empty('还没有进行中的项目。')}</section>`;
}
function agenda(m){
  const {slots,s,v}=m;
  const target=s.busy?.target,live=s.map.get(target);
  const focus=available(live)&&v.date===s.today;
  const bound=focus&&slots.find(x=>x.target===target);
  const focusRow=x=>`<div class="tv-slot tv-focus" ${x?`data-desk-slot="${h(x.id)}"`:''}><time>${x?.time||'临时'}</time>
    ${action('timer',target,cut(live.title)+'<small>专注中 <span class="timer-time"></span></small>','tv-event','结束专注 · '+live.title)}</div>`;
  return `<section class="tv-agenda" data-box="agenda">${head('agenda','日程',slots.length,icon('schedule','','plus','安排时间')+'<a class="tv-icon" href="#calendar/planner" title="查看日历" aria-label="查看日历">'+art('top',15)+'</a>')}
    <div class="tv-times" data-desk-agenda="${h(v.date)}">
    ${focus&&!bound?focusRow():''}
    ${slots.map(x=>{
      if(x===bound)return focusRow(x);
      const item=s.map.get(x.target),time=x.allDay?'全天':x.time,stop=clock(minute(x.time)+x.minutes);
      const name=x.google?v.gShowTitle?x.title:'Google 日历':item.title;
      const body=cut(name)+`<small>${x.google?'只读':stop}</small>`;
      return `<div class="tv-slot ${item?.state==='done'?'tv-past':''}" ${x.google?`data-desk-locked="${h(x.time)}"`:`data-desk-slot="${h(x.id)}"`} ${tone(m.color(item))}>
        ${x.google?'':rowGrip}<time>${h(time)}</time>
        ${x.google?`<a href="#calendar/planner" data-tv-google class="tv-event" title="Google 只读　${time} 至 ${stop}">${body}</a>`:
          action('slotedit',x.id,body,'tv-event',name+'　'+time+' 至 '+stop)}</div>`;
    }).join('')||(!focus?empty('还没有安排时段。'):'')}</div>
    <div class="tv-footline">${art('clock',13)}已排 ${span(m.busy)}　投入 ${span(v.daily?.minutes||0)}</div>
    ${v.google?.mode==='failed'?'<a href="#calendar/planner" class="tv-warning">Google 读取失败，本页仅显示本地时段。</a>':''}
  </section>`;
}
function resources(m,key){
  const items=m[key==='reading'?'books':key],more=m.state.expanded.has(key),n=key==='notes'?5:3;
  const sectionLinks={feedback:['feedback','收件箱'],reading:['records','书架'],notes:['records/cards','卡片工作区']};
  const buttons=(items.length>n?control('expand-section',key,more?'收起':'另 '+(items.length-n)+' 项','tv-link'):'')+jump(...sectionLinks[key]);
  const group=key==='reading'?'books':key;
  return `<section class="tv-${key}" data-box="${group}" data-desk-list="${group}">${head(group,parts[key],items.length,buttons)}
    ${items.slice(0,more?items.length:n).map((i,k)=>{
      const data=i.details;
      const subtitle=key==='reading'?`${data.position||0} / ${data.pages||'—'} ${data.unit||'页'}`:
        key==='feedback'?[data.from,names[i.state],data.checkOn?'复查 '+stamp(data.checkOn):stamp(data.received)].filter(Boolean).join('　'):fmt(data.on);
      const mark=key==='feedback'?h((data.from||'反').slice(0,1)):art(key==='reading'?'book':'note',14);
      return `<div class="tv-resource" data-desk-row="${h(i.id)}" ${tone(['#487ec0','#ad5980','#198069','#ad7026'][k%4])}>${rowGrip}
        ${action('peek',i.id,`<i>${mark}</i><span>${cut(i.title)}<small>${h(subtitle)}</small></span>`,'tv-resource-title',i.title)}
        ${key==='reading'&&data.pages?meter(data.position||0,data.pages):''}
        ${key==='notes'?jump('item/'+i.id,'打开'):icon(key==='reading'?'read':'decide',i.id,key==='reading'?'plus':'chevron',(key==='reading'?'记录阅读 · ':'处理反馈 · ')+i.title)}
      </div>`;
    }).join('')||empty(key==='feedback'?'没有待处理的可见反馈。':'暂无记录。')}</section>`;
}
function quick(m){
  return `<form id="quick" class="tv-quick">
    ${art('plus',14)}<input name="title" aria-label="快速添加当日任务" required maxlength="240" placeholder="添加任务">
    <select name="kind" aria-label="快速记录类型">${['task','note','life','feedback'].map(k=>option(k,labels[k],m.v.quickKind||'task')).join('')}</select>
    <select name="context" aria-label="快速记录所属项目">${option('','独立',m.v.quickProject)+m.projects.map(p=>option(p.id,p.title,m.v.quickProject)).join('')}</select>
    <button type="submit" aria-label="保存快速记录">${art('arrow',14)}</button></form>`;
}
export function taskViews(s,v){
  const m=model(s,v),st=m.state,outlineMode=v.id==='tree';
  return `<div class="task-views" data-tv-view="${v.id}" style="--tv-row:${st.settings.density}px">
    ${header(m)}
    <div class="tv-columns" data-tv-sections>
      <div class="tv-main tv-column">
        <section data-box="tasks" aria-label="${outlineMode?'项目大纲':'任务表格'}">
        ${filters(m)}${outlineMode?tree(m):taskTable(m)}
        ${quick(m)}
        <div class="tv-summary tv-flex">${action('plan',v.date,art('today',14)+'日计划 '+m.daily.count+' / '+m.daily.chosen.size,'tv-link')}
          ${meter(m.daily.count,m.daily.chosen.size)}
          ${!outlineMode&&st.undo&&st.undo.version===s.version?control('undo','',art('repeat',13)+'撤销排期','tv-link'):action('plan',v.date,'调整计划','tv-link')}
        </div>
        </section>
        ${outlineMode?'':projectList(m)}${st.settings.notes?resources(m,'notes'):''}
      </div>
      <aside class="tv-side tv-main tv-column">
        ${outlineMode?context(m):''}${agenda(m)}
        ${st.settings.feedback?resources(m,'feedback'):''}${st.settings.reading?resources(m,'reading'):''}
      </aside>
    </div><footer class="tv-footer">${jump('review','当日复盘')+jump('trash','回收站')}</footer>
  </div>`;
}

function filterDialog(app,m){
  const st=m.state;
  const projects=[['','全部项目'],['none','独立任务'],...m.projects.map(p=>[p.id,p.title])];
  const marks=[['','全部标记'],['important','重要'],['urgent','紧急'],['both','重要且紧急']];
  app.editor.show('搜索与筛选任务',`<div class="tv-dialog">
    <label>关键词<input name="query" type="search" maxlength="100" value="${h(st.query)}" placeholder="任务、项目或说明…"></label>
    <label>所属项目<select name="project">${projects.map(([k,n])=>option(k,n,st.project)).join('')}</select></label>
    <label>标记<select name="mark">${marks.map(([k,n])=>option(k,n,st.mark)).join('')}</select></label></div>`,values=>{
    Object.assign(st,{...values,query:values.query.trim()});st.fold.clear();resetBatch(st);app.render();
  },'应用筛选');
}
function taskMenu(app,m,t){
  const f=flags(t),running=m.s.busy?.target===t.id;
  const items=[
    action('taskdialog',t.id,art('peek',16)+'任务详情'),
    m.v.id==='ledger'?control('inline',t.id,art('pencil',16)+'行内编辑'):action('edit',t.id,art('pencil',16)+'编辑任务'),
    action('taskdialog',t.id,art('circle',16)+'状态　'+stages[stage(t)],'','','data-open-stage="1"'),
    active(t)?action('timer',t.id,art(running?'stop':'play',16)+(running?'结束专注':'专注')):'',
    ...['important','urgent'].map((key,i)=>control(key,t.id,art(i?'bolt':'flag',16)+(f[key]?'取消':'标为')+(i?'紧急':'重要'),'','',`aria-pressed="${f[key]}"`)),
    active(t)?action('schedule',t.id,art('calendar',16)+'加入日程'):'',
    active(t)&&projectOf(m.s,t)&&!m.daily.next.has(t.id)?action('setnext',t.id,art('goal',16)+'设为项目下一步'):'',
    control('trash',t.id,art('repeat',16)+'移到回收站','tv-danger')
  ];
  app.editor.show('任务操作',`<div class="tv-dialog tv-actions"><b>${h(t.title)}</b>${items.join('')}</div>`);
  const area=document.querySelector('#modal .tv-actions');
  area.onclick=async e=>{
    const b=e.target.closest('button');if(!b)return;
    if(app.s.version!==m.s.version){e.stopPropagation();area.closest('dialog').close();app.toast('任务已更新，请重新打开操作菜单。');return}
    if(b.dataset.do){
      if(b.dataset.do==='timer'&&!running)area.closest('dialog').close();
      return;
    }
    area.closest('dialog').close();
    try{await handleAction(app,m,b.dataset.tv,t.id)}catch(err){app.toast(err.message)}
  };
}
function keyInTree(root,e,select){
  const row=e.target.closest('.tv-tree-task,.tv-node-line');if(!row)return;
  if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key))return;
  e.preventDefault();
  const rows=[...root.querySelectorAll('.tv-node-line,.tv-tree-task')],i=rows.indexOf(row);
  const focus=target=>{
    if(!target)return;
    target.querySelector('.tv-topic,.tv-task-title')?.focus();
    if(target.dataset.task)select(target.dataset.task);
  };
  if(e.key==='ArrowUp')return focus(rows[i-1]);
  if(e.key==='ArrowDown')return focus(rows[i+1]);
  const toggle=row.querySelector('.tv-twist');
  if(e.key==='ArrowLeft'){
    if(toggle?.getAttribute('aria-expanded')==='true')toggle.click();
    else focus(row.closest('.tv-children')?.previousElementSibling);
  }else if(toggle){
    if(toggle.getAttribute('aria-expanded')==='false')toggle.click();else focus(rows[i+1]);
  }
}
function revealTreeCapture(app,desk,m,{kind,id}){
  if(kind!=='task')return;
  const task=m.sets.pending.find(t=>t.id===id);
  if(!task)return app.toast('已保存到当日待办，当前筛选未显示');
  const st=m.state;
  if(st.group!=='all')st.group='pending';
  st.selected=id;
  // Reuse the same parent chain as the outline, including independent tasks.
  for(let nodes=outline(m.s,[task]);nodes.size;){
    const branch=nodes.values().next().value;
    st.fold.delete(branch.item.id);
    nodes=branch.children;
  }
  const typing=desk.querySelector('#quick input:focus');
  app.render();
  if(typing)desk.querySelector('#quick input')?.focus({preventScroll:true});
  desk.querySelector('.tv-outline .tv-current')?.scrollIntoView({block:'nearest',inline:'nearest'});
}
export function bindTaskViews(app,desk){
  const root=desk.querySelector('.task-views');
  if(!root)return;
  bindSections(app,root);
  const m=model(app.s,app.v),st=m.state;
  const quick=root.querySelector('#quick');
  if(quick){
    quick.elements.title.value=st.quick||'';
    quick.addEventListener('input',()=>{st.quick=quick.elements.title.value});
    quick.addEventListener('submit',()=>{st.quick=''});
    if(m.v.id==='tree')quick.addEventListener('desk:captured',e=>revealTreeCapture(app,desk,m,e.detail));
  }
  const select=id=>{
    const t=m.s.map.get(id);if(!available(t))return;
    st.selected=id;
    root.querySelectorAll('.tv-tree-task').forEach(el=>el.classList.toggle('tv-current',el.dataset.task===id));
    const old=root.querySelector('.tv-context');
    if(old){
      const order=old.style.getPropertyValue('--tv-place');
      old.outerHTML=context({...m,picked:t,selectedProject:projectOf(m.s,t)});
      root.querySelector('.tv-context').style.setProperty('--tv-place',order);
    }
  };
  root.addEventListener('desk:sorted',e=>{
    if(e.detail?.key==='tasks')st.last=null;
    if(m.v.id==='tree'&&m.sort.order!=='default'&&e.target.closest('.tv-outline')&&e.detail?.key!=='tasks')setDeskSort(m.s,m.v,'default');
  });
  if(m.v.id==='ledger')root.querySelector('[data-desk-sort]')?.addEventListener('change',()=>{st.last=null});
  root.onkeydown=e=>{
    if(e.isComposing||e.altKey||e.defaultPrevented)return;
    if(e.key==='Escape'&&st.batch){resetBatch(st);app.render();return}
    if(e.key==='Escape'&&st.draft&&e.target.closest('.tv-inline')){st.draft=null;app.render();return}
    if(m.v.id==='tree')keyInTree(root,e,select);
    else if(!st.batch&&e.key==='F2'&&e.target.closest('[data-task]')){
      e.preventDefault();
      const id=e.target.closest('[data-task]').dataset.task;
      handleAction(app,m,'inline',id,'title').catch(err=>app.toast(err.message));
    }
    if(e.key==='Enter'&&e.ctrlKey&&e.target.closest('.tv-inline')){e.preventDefault();e.target.form.requestSubmit()}
  };
  root.onfocusin=e=>{
    const row=e.target.closest('.tv-tree-task');
    if(row&&row.dataset.task!==st.selected)select(row.dataset.task);
  };
  root.onclick=async e=>{
    // Batch rows have one action. Route clicks on their text to the same
    // checkbox so keyboard focus and Shift selection share the normal path.
    const b=e.target.closest('[data-tv]')||e.target.closest('.tv-grid-task')?.querySelector('[data-tv="picked"]');
    if(!b)return;
    const {tv:cmd,id,prop}=b.dataset;
    const focusKey=`[data-tv="${cmd}"][data-id="${CSS.escape(id)}"]`;
    try{
      switch(cmd){
        case 'fold':st.fold.has(id)?st.fold.delete(id):st.fold.add(id);break;
        case 'collapse':{
          const fold=nodes=>{for(const {item,children} of nodes.values()){st.fold.add(item.id);fold(children)}};
          fold(outline(m.s,m.visible));break;
        }
        case 'expand':st.fold.clear();break;
        case 'select':select(id);return;
        case 'next':st.onlyNext=!st.onlyNext;st.fold.clear();break;
        case 'group':st.group=id;st.fold.clear();resetBatch(st);break;
        case 'sort':{
          const same=m.sort.order===id;
          setDeskSort(m.s,m.v,same&&m.sort.desc?'default':id,same&&!m.sort.desc);
          st.last=null;break;
        }
        case 'more':taskMenu(app,m,m.s.map.get(id));return;
        case 'filter':filterDialog(app,m);return;
        case 'clear':st.query='';st.mark='';st.project='';resetBatch(st);break;
        case 'expand-section':st.expanded.has(id)?st.expanded.delete(id):st.expanded.add(id);break;
        case 'picked':toggleBatch(m,id,e.shiftKey);break;
        default:
          if(cmd==='batch'&&st.draft)throw Error('请先保存或取消本行编辑。');
          if(cmd==='check'&&st.draft?.id===id)throw Error('请先保存或取消本行编辑。');
          b.disabled=true;
          try{await handleAction(app,m,cmd,id,prop)}finally{if(b.isConnected)b.disabled=false}
          return;
      }
      app.render();
      desk.querySelector(focusKey)?.focus({preventScroll:true});
    }catch(err){
      if(err.code===409)await app.refresh().catch(()=>{});
      app.toast(err.message);
    }
  };
  bindEditor(app,m,root);
}
