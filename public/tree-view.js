import {d,s,desk,panel,task,proj,rows,h,art,tag,ic,due,tick,link,list,empty,meter,tone,
  setup,redraw,focusButton,timing,displayMinutes,progressSummary,progressHint,projectRatio,
  canWork,modal,formEnd,onError,finish,tell,md,dateText,shift,projectLabel,projectLineage,projectLineageCurrent} from './tree-base.js';
import {sorting,sortControl} from './tree-arrange.js';
import {stageAttributes,stageLabel} from './preview-stage.js';
import {rememberDraft} from './dialog-draft.js';
import {prepareDrop} from './tree-planner.js';

const small=matchMedia('(max-width:900px)');
const independent='tree-unassigned',unavailable='tree-unavailable';
const saveKey='tree:home:'+ (d.live?.workspace||'sample');
const stateName={goal:'目标',plan:'规划',project:'项目',task:'任务',group:'独立任务'};
const glyph={goal:'goal',plan:'folder',project:'projects',task:'checklist',group:'jobs'};
const recordName={feedback:'反馈',book:'阅读',note:'笔记',life:'记录'};
const recordIcon={feedback:'feedback',book:'book',note:'notes',life:'life'};
const isEnded=p=>['已完成','已取消','已作废'].includes(p?.state);
const available=p=>!!p&&!isEnded(p);
const blockers=t=>d.live?.blockerCount(t.id)||0;
const labelDate=date=>!date?'—':date===d.today?'今天':date===shift(d.today,1)?'明天':md(date);
const escKey=id=>CSS.escape(id);
const missingParent=id=>!!d.live?.missingParent(id);
const currentRevision=item=>d.live?d.live.currentRevision(item.id):item.rev;
const unchanged=(item,revision)=>!!item&&item.rev===revision&&currentRevision(item)===revision;
const projectIcon=p=>['bolt','folder','book','jobs','chart','note','image','travel','home','database','habits','review'][Number(p.mark)-1]||'projects';
const completionText=p=>(p.total?'完成 ':'')+projectRatio(p,'/');

let prior={};
try{prior=JSON.parse(sessionStorage.getItem(saveKey))||{}}catch{}
const folded=new Set(Array.isArray(prior.folds)?prior.folds:[]);
const manual=new Map(Array.isArray(prior.order)?prior.order.filter(pair=>
  Array.isArray(pair)&&typeof pair[0]==='string'&&Array.isArray(pair[1])):[]);
const persistent=id=>d.live?.persistedId(id)||id;
const groupKey=(type,parent)=>type+':'+(parent?persistent(parent):'');
let selected=prior.selected||'',pane=small.matches?'closed':'detail',record=null;
let scope='work',nextOnly=false,showDates=false;
let all,parents,children,kind,filtered,visibleIds,relations;
let restore=0,revealId='',scrollTop=0,trail=[],search='',filterFolds=null,dock=null;
const firstLoad=!Array.isArray(prior.folds);
let initialized=false;

// Save just the displayed siblings that moved, in this workspace and tab.
// Filters must leave the positions of their hidden siblings undisturbed.
function reorder(type,shown,move){
  const first=shown.values().next().value;
  if(kind.get(first)!==type)return false;
  const parent=parents.get(first)||'';
  const peers=children.get(parent).filter(x=>kind.get(x.id)===type);
  // Start from the manual order, even if a temporary sort is displayed.
  const ids=move(peers.filter(x=>shown.has(x.id)).map(x=>x.id));
  let i=0;
  const order=peers.map(x=>persistent(shown.has(x.id)?ids[i++]:x.id));
  manual.set(groupKey(type,parent),order);
  return true;
}
function restoreOrder(parent,peers){
  // Roots may include goals, unparented plans and standalone projects.
  for(const type of new Set(peers.map(x=>kind.get(x.id)))){
    const order=manual.get(groupKey(type,parent));
    if(!order)continue;
    const byId=new Map(peers.filter(x=>kind.get(x.id)===type).map(x=>[persistent(x.id),x]));
    const ranked=[...new Set(order)].map(id=>byId.get(id)).filter(Boolean);
    const included=new Set(ranked);
    let i=0;
    peers.forEach((x,j)=>{if(included.has(x))peers[j]=ranked[i++]});
  }
}

// Build one primary tree. Support links appear only in the inspector, never
// as duplicate branches. A missing level changes the depth of its children.
function indexWork(){
  all=new Map();kind=new Map();parents=new Map();children=new Map();
  const register=(type,item)=>{
    kind.set(item.id,type);all.set(item.id,item);
  };
  register('group',{id:independent,title:'独立任务'});
  register('group',{id:unavailable,title:'项目不可见'});
  for(const [type,items] of [['goal',d.goals],['plan',d.plans],['project',d.projects],['task',d.tasks]]){
    for(const item of items)register(type,item);
  }
  function attach(item,pid){
    const id=all.has(pid)?pid:'';
    if(id)parents.set(item.id,id);
    if(!children.has(id))children.set(id,[]);
    children.get(id).push(item);
  }
  for(const item of d.goals)attach(item);
  for(const item of d.plans)attach(item,item.goalId);
  for(const item of d.projects)attach(item,item.planId);
  for(const t of d.tasks)attach(t,missingParent(t.id)?unavailable:!t.projectId?independent:all.has(t.projectId)?t.projectId:unavailable);
  if(manual.size)for(const [parent,peers] of children)restoreOrder(parent,peers);
  relations=d.live?.supportLinks()||[];
}
function path(id){
  const nodes=[];
  while(id&&all.has(id)){nodes.unshift(all.get(id));id=parents.get(id)}
  return nodes;
}
const nameOf=node=>kind.get(node.id)==='project'?projectLabel(node.id):node.title;
// In a branch the ancestors are already present. Preserve the shared
// disambiguator, including its index, without repeating the plan path.
function inPath(node){
  const label=nameOf(node);
  if(label===node.title)return label;
  const plan=all.get(parents.get(node.id));
  if(!plan)return label;
  const end=' / '+plan.title;
  const split=label.lastIndexOf(end);
  return split<node.title.length?label:node.title+label.slice(split+end.length);
}
function rootStatus(node){
  if(!node||parents.has(node.id))return '';
  const type=kind.get(node.id);
  if(type==='project')return missingParent(node.id)?'规划不可见':'未设规划';
  if(type==='plan')return missingParent(node.id)?'目标不可见':'未设目标';
  return '';
}
function fullPath(id){
  const chain=path(id);
  return [rootStatus(chain[0]),...chain.map(inPath)].filter(Boolean).join(' › ');
}
function unfold(id){
  for(const x of path(id).slice(0,-1))folded.delete(x.id);
}
function remember(){
  try{sessionStorage.setItem(saveKey,JSON.stringify({
    selected:persistent(selected),folds:[...(filterFolds||folded)].map(persistent),order:[...manual]
  }))}catch{}
}

function taskRow(t,depth){
  const {date,time}=timing(t),minutes=displayMinutes(t);
  const important=t.important??t.priority===3,late=due(t),stage=stageLabel(t);
  const next=proj(t.projectId)?.nextId===t.id,waiting=blockers(t);
  const arranged=time||(t.dayPlans?.includes(date)||!d.live?labelDate(date):'—');
  return `<div data-task="${h(t.id)}" data-work="${h(t.id)}" style="--depth:${depth}" class="action-row work-row ${selected===t.id?'current':''} ${t.done?'struck':''}">
    ${tick(t)}
    ${tag(`<span class="label">${h(t.title)}</span>${next?'<span class="next-marker">下一步</span>':''}${waiting?`<span class="tree-lock" title="等待 ${waiting} 项前置任务">${art('lock',12)}</span>`:''}
       ${important?' <span class="hot" role="img" aria-label="重要">'+art('flag',12)+'</span>':''}${t.urgent?'<span class="urgent" role="img" aria-label="紧急">'+art('bolt',12)+'</span>':''}`,
       'pick:'+t.id,'pick',`title="${h(t.title)}" aria-pressed="${selected===t.id}" aria-expanded="${selected===t.id&&pane==='detail'}"`)}
    <button type="button" class="wide-state" ${stageAttributes(t)}>${h(stage)}</button>
    <span class="wide-min">${minutes?minutes+' 分':'待估'}</span>
    <span class="start" title="${h(date&&arranged!=='—'?date+' '+time:'未安排')}">${arranged}</span>
    <span class="limit ${late?'late':t.due===d.today&&!t.done?'peru':''}">${labelDate(t.due)}</span>
    ${waiting&&canWork(t)?ic('lock','等待前置任务','blocked:'+t.id,'trial-focus',13):focusButton(t)}${ic('peek','查看 '+t.title,'task:'+t.id,'open-task',14)}
  </div>`;
}
function branch(node,depth,records,count){
  const type=kind.get(node.id),project=type==='project',group=type==='group';
  const open=!folded.has(node.id),has=records.length>0,active=selected===node.id;
  const icon=project?projectIcon(node):glyph[type];
  // The count follows scope, search and "next". Project progress follows the
  // whole project, regardless of which children are expanded or filtered.
  const badge=project?`<span class="project-state">${h(node.state)}</span><small class="project-count">当前 ${count} 项</small>${tag(`<span>${completionText(node)}</span>${node.total?meter(node):''}`,
    'project:'+node.id,'project-bar',`aria-label="查看${h(nameOf(node))}，${node.total?'已完成 '+node.done+' 项，共 '+node.total+' 项':'未拆分'}"`)}`:
    `<small>${count} 项${group?'':'任务'}</small>`;
  const root=rootStatus(node),marker=root?`<span class="root-kind">${root}</span>`:'';
  const main=tag(`<span class="node-icon">${art(icon,15)}</span><span class="cut">${h(inPath(node))}</span>${marker}`,'branch:'+node.id,'topic',
    `title="${h(nameOf(node))}" aria-pressed="${active}" aria-expanded="${active&&pane==='detail'}"`);
  const add=project&&available(node)||node.id===independent;
  return `<section class="branch level-${depth} type-${type}" style="--depth:${depth};${project?tone(node.id):''}">
    <div class="topic-row work-row ${active?'current':''}" data-node="${h(node.id)}" data-work="${h(node.id)}">
      ${has?tag(art(open?'down':'chevron',13),'fold:'+node.id,'twist',`aria-label="${open?'折叠':'展开'}${h(nameOf(node))}" aria-expanded="${open}"`):'<span class="twist"></span>'}
      ${main}${add?ic('plus','在'+nameOf(node)+'中添加任务','draft:'+node.id,'branch-add',14):''}${badge}
    </div>
    ${has&&open?`<div class="children">${records.map(child=>child.render()).join('')}</div>`:''}
  </section>`;
}

function assemble(tasks,showEmpty){
  const ranks=new Map(tasks.map((t,i)=>[t.id,i])),valid=new Set();
  const query=search.trim().toLowerCase();
  const hits=x=>query&&inPath(x).toLowerCase().includes(query);
  function build(item,depth,parentHit=false){
    const matches=parentHit||hits(item);
    if(kind.get(item.id)==='task'){
      if(!ranks.has(item.id)||query&&!matches)return null;
      valid.add(item.id);
      return {count:1,position:ranks.get(item.id),render:()=>taskRow(item,depth)};
    }
    const linked=children.get(item.id)||[];
    const items=linked.map(x=>build(x,depth+1,matches)).filter(Boolean);
    if(!items.length&&(kind.get(item.id)==='group'||!showEmpty||query&&!matches||scope==='work'&&isEnded(item)))return null;
    const count=items.reduce((n,x)=>n+x.count,0);
    const position=items.reduce((n,x)=>Math.min(n,x.position),Infinity);
    if(sorting.order!=='default')items.sort((a,b)=>a.position-b.position);
    valid.add(item.id);
    return {count,position,render:()=>branch(item,depth,items,count)};
  }
  const groups=[independent,unavailable].map(id=>build(all.get(id),0)).filter(Boolean);
  const roots=(children.get('')||[]).map(x=>build(x,0)).filter(Boolean);
  if(sorting.order!=='default')roots.sort((a,b)=>a.position-b.position);
  return {valid,roots:[...groups,...roots]};
}
function main(){
  indexWork();
  const everything=rows('all'),work=everything.filter(canWork);
  const scopes={work,open:rows('open'),done:rows('done'),late:rows('late'),all:everything};
  filtered=scopes[scope]||work;
  if(nextOnly)filtered=filtered.filter(t=>proj(t.projectId)?.nextId===t.id);
  const {roots,valid}=assemble(filtered,!nextOnly&&['all','work'].includes(scope));
  visibleIds=valid;
  if(!initialized){
    initialized=true;
    if(!valid.has(selected))selected=work.find(t=>t.projectId)?.id||work[0]?.id||valid.values().next().value||'';
    if(firstLoad){
      for(const p of d.projects)folded.add(p.id);
      if((children.get(independent)||[]).length>4)folded.add(independent);
    }
  }
  if(!valid.has(selected)){
    const previous=task(selected),remaining=filtered.filter(t=>valid.has(t.id));
    const replacement=previous&&(remaining.find(t=>t.projectId===previous.projectId)||remaining[0]);
    selected=replacement?.id||path(selected).reverse().find(x=>valid.has(x.id))?.id||remaining[0]?.id||valid.values().next().value||'';
    record=null;trail=[];scrollTop=0;
  }
  // Clearing a search restores the folded branches except for the path to
  // the current selection. Never show an inspector for an invisible row.
  unfold(selected);
  if(!selected&&small.matches&&pane==='detail')pane='closed';
  if(kind.get(selected)==='task'||kind.get(selected)==='project')s.selected=selected;
  const tabs=[['work','未完成'],['open',s.day===d.today?'今天':md(s.day)],['done','当日完成'],['late','逾期'],['all','全部']];
  const controls=`<div class="perspectives">
    <div class="pills" role="group" aria-label="任务范围">${tabs.map(([key,title])=>tag(title+`<i class="number">${scopes[key].length}</i>`,'scope:'+key,'inline',`aria-pressed="${scope===key}"`)).join('')}</div>
    <div class="inline adj">${tag(art('flag',13)+'下一步','only','link',`aria-pressed="${nextOnly}" title="只看项目下一步"`)}${sortControl()}
      ${ic('down','全部展开','expand')}${ic('up','全部折叠','collapse')}</div></div>`;
  const tools=`<div class="tree-tools"><label class="tree-find">${art('search',14)}<input type="search" placeholder="查找分支或任务" aria-label="查找分支或任务" value="${h(search)}"></label>${search?ic('plus','清空查找','clearfind','clear-find'):''}
    ${pane!=='detail'&&selected?tag(art('peek',14)+'查看所选','inspect','link'):''}</div>`;
  const columns=`<div class="out-head">${tools}<span class="wide-state">状态</span><span class="wide-min">时长</span>
    <span class="start">安排</span><span class="limit">截止</span><span class="tree-actions-space"></span></div>`;
  return controls+columns+`<div class="outline" aria-label="工作层级">${roots.map(x=>x.render()).join('')||
    empty(search?'找不到匹配的分支或任务。':nextOnly?'当前范围没有指定的下一步。':'当前范围暂无任务。')}</div>`;
}

function field(name,value){
  return `<div class="tree-data"><span>${name}</span><div>${value}</div></div>`;
}
function pathLinks(id,include=false){
  const chain=path(id),root=rootStatus(chain[0]);if(!include)chain.pop();
  const links=chain.map(x=>tag(h(inPath(x)),'goto:'+x.id,'path-link',`title="${h(nameOf(x))}"`));
  if(root)links.unshift(`<span class="path-origin">${root}</span>`);
  return links.length?`<nav class="tree-path" aria-label="所属路径">${links.join(art('chevron',12))}</nav>`:'';
}
function jump(x,caption=''){
  return tag(art(glyph[kind.get(x.id)],14)+'<span>'+h(nameOf(x))+'</span>'+(caption?'<small>'+h(caption)+'</small>':'')+art('chevron',13),'goto:'+x.id,'tree-ref');
}
function projectHeading(p){
  if(!p)return '';
  const facts=progressSummary(p),next=task(p.nextId);
  return `<section class="tree-section"><div class="section-name"><h3>项目进展</h3>
      ${link('详情','project:'+p.id)}</div>
    ${p.id===selected?`<div class="proj-title"><b>项目任务</b><small>${completionText(p)}</small></div>`:tag(art(projectIcon(p),15)+`<b>${h(inPath(p))}</b><small>${completionText(p)}</small>`,'goto:'+p.id,'proj-title')}
    ${p.total?meter(p):''}
    ${facts?`<p class="project-facts" title="${h(progressHint(p))}">${h(facts)}</p>`:''}
    ${p.source||p.progress?tag(art('note',14)+'<span>'+h(p.source||p.progress)+'</span>'+art('chevron',13),'source:'+p.id,'tree-ref source-ref'):''}
    ${next?field('下一步',next.id===selected?'当前任务':jump(next)):field('下一步',h(p.next||'未指定'))}
  </section>`;
}
function connections(id){
  const links=relations.filter(x=>x.src===id||x.dst===id);
  const refs=links.flatMap(x=>{
    const target=x.src===id,other=all.get(target?x.dst:x.src);
    return other?[jump(other,target?'同时支持':'额外支持')]:[];
  });
  return refs.length?`<section class="tree-section"><h3>支持关系</h3>${refs.join('')}</section>`:'';
}
function relatedItems(id){
  const ids=new Set();
  for(const p of d.projects)if(path(p.id).some(x=>x.id===id)||p.id===task(id)?.projectId)ids.add(p.id);
  const t=task(id);
  const linked=r=>!r.private&&!r.trashedAt&&(
    ids.has(r.projectId)||r.projectIds?.some(pid=>ids.has(pid))||
    t&&(r.taskId===t.id||r.taskIds?.includes(t.id)||t.feedbackIds?.includes(r.id)||r.id===t.feedbackId));
  return [...d.feedback.filter(linked).map(x=>({item:x,type:'feedback'})),
          ...d.notes.filter(linked).map(x=>({item:x,type:x.kind==='life'?'life':'note'})),
          ...d.books.filter(linked).map(x=>({item:x,type:'book'}))];
}
function references(id){
  const items=relatedItems(id);
  if(!items.length)return '';
  return `<section class="tree-section"><div class="section-name"><h3>关联资料</h3><small>${items.length}</small></div>
    <div class="tree-resources">${items.map(({item:r,type})=>tag(art(recordIcon[type],14)+'<span>'+h(r.title)+'</span><small>'+h(type==='feedback'?r.status:type==='book'?recordName.book:md(r.date)||recordName[type])+'</small>'+art('chevron',13),'ref:'+r.id,'tree-ref')).join('')}</div>
  </section>`;
}
function resourceDetails(){
  const relation=relatedItems(selected).find(r=>r.item.id===record);
  if(!relation){record=null;return ''}
  const {item:r,type}=relation;
  const text=type==='book'?h(r.author||'')+'　'+r.page+' / '+(r.pages||'—')+' '+h(r.unit||'页'):h(r.body||r.summary||'暂无正文。');
  return `<div class="resource-detail">${tag(art('chevron',14)+h(inPath(all.get(selected))),'backref','tree-return')}
    <small>${recordName[type]}　${h(r.from||'')} ${md(r.date)} ${h(r.status||'')}</small>
    <h3>${h(r.title)}</h3><p>${text}</p>
    ${type==='feedback'?link('处理反馈','feedback:'+r.id):type==='book'?link('更新阅读进度','book:'+r.id):link('查看笔记','note:'+r.id)}
  </div>`;
}
function taskDetails(t){
  const p=proj(t.projectId),blocked=blockers(t),can=canWork(t);
  const days=t.dayPlans||(!d.live&&t.date?[t.date]:[]),weeks=t.weekPlans||[];
  const periods=d.slots.filter(x=>x.taskId===t.id&&!x.google).sort((a,b)=>(a.date+a.start).localeCompare(b.date+b.start));
  const estimate=t.estimate??t.minutes;
  const stage=`<button type="button" class="tree-status" ${stageAttributes(t)}>${stageLabel(t)}${art('down',13)}</button>`;
  const assign=can&&d.live&&!missingParent(t.id)&&(p?available(p):d.projects.some(available))?tag(p?'更改':'选择项目','owner:'+t.id,'tree-change'):'';
  return `<div class="tree-actions">
    ${tag(art('pencil',14)+'编辑','edit:'+t.id,'tree-primary')}
    ${can?tag(art('calendar',14)+'安排时段','arrange:'+t.id,'tree-secondary'):''}
    ${can&&available(p)&&p.nextId!==t.id?tag(art('flag',13)+'设为下一步','next:'+t.id,'tree-secondary'):''}</div>
    <div class="tree-info">
      ${field('所属项目',`<div class="tree-owner"><span>${h(p?inPath(p):all.get(parents.get(t.id))?.title)}</span>${assign}</div>`)}
      ${field('状态',stage+(blocked?`<small class="wait-msg">等待 ${blocked} 项前置任务</small>`:''))}
      ${field('预估',estimate?estimate+' 分钟':'待估')}
      ${field('截止',t.due?h(t.due):'未设截止')}
      ${field('日计划',days.length?days.join('、'):'未加入')}
      ${weeks.length?field('周计划',weeks.map(x=>x+' 起').join('、')):''}
      ${periods.length?field('已排时段',periods.map(r=>tag(md(r.date)+'　'+r.start+' – '+r.end,'task:'+t.id,'period-ref',`data-slot-ref="${h(r.id)}"`)).join('')):''}
    </div>
    ${t.note?`<section class="tree-section"><h3>任务说明</h3><p class="task-copy">${h(t.note)}</p></section>`:''}
    ${projectHeading(p)}${connections(t.id)}${references(t.id)}`;
}
function nodeDetails(node,type){
  const project=type==='project',group=type==='group';
  const items=children.get(node.id)||[];
  const taskChildren=project||group;
  const active=items.filter(canWork);
  const label=project?'项目任务':group?(node.id===unavailable?'保留原归属的任务':'独立任务'):type==='goal'?'直属规划':'所属项目';
  const actions=project?
    (d.live?.projectButton(node.id,'link')||link('查看项目','project:'+node.id)):
    group?'':link(type==='goal'?'目标与规划':'查看规划',type==='goal'?'goals':'plan:'+node.id);
  return `<div class="tree-actions">
    ${(project&&available(node)||node.id===independent)?tag(art('plus',14)+'添加任务','draft:'+node.id,'tree-primary'):''}
    ${project&&available(node)&&d.live?tag('移入已有任务','attach:'+node.id,'tree-secondary'):''}${actions}
  </div>
  ${!group?`<div class="tree-info">${node.state?field('状态',h(node.state)):''}
    ${node.start?field('开始',h(node.start)):''}${node.due?field('截止',h(node.due)):''}
    ${node.criterion?field('成果标准',h(node.criterion)):''}</div>`:''}
  ${project?projectHeading(node):''}
  <section class="tree-section">
    <div class="section-name"><h3>${label}</h3><small>${taskChildren?active.length+' 项未完成 · ':''}共 ${items.length} 项</small></div>
    <div class="tree-resources">${items.map(x=>jump(x,taskChildren?stageLabel(x):x.state)).join('')||empty(taskChildren?'暂无任务。':'暂无下级条目。')}</div>
  </section>${connections(node.id)}${references(node.id)}`;
}

function context(){
  const node=all.get(selected),type=kind.get(selected),details=record?resourceDetails():'';
  const category=selected===unavailable?'原项目不可见':stateName[type]||'所选内容';
  const header=`<div class="heading">${small.matches?tag(art('chevron',14)+'返回大纲','hide','tree-return'):''}<h3>${record?'关联资料':category}</h3>
    <div class="inline">${trail.length&&!record?tag(art('chevron',14)+'返回','trail','tree-return'):''}${ic('plus','收起详情','hide','tree-close',17)}</div></div>`;
  const content=details||(node?`${pathLinks(node.id)}<h3 class="inspection-title">${h(inPath(node))}</h3>
    ${type==='task'?taskDetails(node):nodeDetails(node,type)}`:empty('选择一项工作查看详情。'));
  return `<section class="context" aria-label="大纲详情" style="${tone(proj(selected)?.id||task(selected)?.projectId)}">
    ${header}<div class="inspection-body">${content}</div></section>`;
}

// Reassignment uses the existing task identity. Neither a date nor a duration
// is inferred from the project. Review the exact source and destination first.
function assignmentUndo(t,p){
  const source=proj(t.projectId),wasNext=source?.nextId===t.id;
  const from=t.projectId||'',to=p?.id||'',id=t.id;
  // The command moves the task and clears the previous project's next
  // pointer in the same transaction. Restore both only against that version.
  const taskRev=t.rev+1,fromRev=source?.rev+Number(wasNext),toRev=p?.rev;
  let used=false;
  return async()=>{
    if(used)return;
    used=true;
    if(d.live&&!await d.live.flush())return tell('请先确认刚才的修改。');
    const item=task(id),old=proj(from),current=proj(to);
    if(!unchanged(item,taskRev)||item.projectId!==to||
       from&&(!available(old)||!unchanged(old,fromRev))||to&&!unchanged(current,toRev)){
      return tell('任务或相关项目已有变化，已保留最新内容。');
    }
    item.projectId=from;
    if(wasNext)Object.assign(old,{nextId:id,next:item.title});
    d.sync();d.live?.changed();
    if(d.live&&!await d.live.flush())return tell('未能撤销，请检查最新归属。');
    reveal(item);pane='detail';redraw();tell('已撤销归属调整');
  };
}
function relocate(id,fromProject=false){
  const moving=fromProject?null:task(id),destination=fromProject?proj(id):null;
  if(fromProject?!available(destination):!moving)return;
  const candidates=fromProject?d.tasks.filter(t=>t.projectId!==id&&canWork(t)&&!missingParent(t.id)):
    [all.get(independent),...d.projects.filter(available)].filter(p=>p.id!==(moving.projectId||independent));
  if(!candidates.length)return tell(fromProject?'没有可移入的其他任务。':'没有其他可选项目。');
  const label=fromProject?'任务':'项目';
  // Keep the versions shown in this preview even when another window
  // refreshes the live model while this native dialog is still open.
  const revisions=new Map([...all.values()].map(item=>[item.id,item.rev]));
  const pathIsCurrent=item=>path(item.id).every(node=>kind.get(node.id)==='group'||unchanged(node,revisions.get(node.id)));
  const options=candidates.map(item=>`<label class="owner-option">
    <input type="radio" name="destination" value="${h(item.id)}">
    <span><b>${h(inPath(item))}</b><small>${h(item.id===independent?'不归入项目':
      rootStatus(item)||fullPath(parents.get(item.id)))}</small></span></label>`).join('');
  modal(fromProject?'移入已有任务':'调整所属项目',`<form class="owner-form">
    <div class="owner-source"><small>${fromProject?'移入项目':'当前任务'}</small><strong>${h(nameOf(destination||moving))}</strong></div>
    <label>查找${label}<input type="search" autofocus autocomplete="off" placeholder="输入${label}名或上级名称"></label>
    <div class="owner-items" role="radiogroup" aria-label="选择${label}">${options}<p hidden class="empty">没有匹配的${label}。</p></div>
    <div class="owner-confirm" aria-live="polite"></div>${formEnd('确认更改')}</form>`,
    async(v,form)=>{
      const t=fromProject?task(v.destination):moving;
      const p=fromProject?destination:proj(v.destination);
      if(!t||!v.destination||!available(p)&&v.destination!==independent)return onError(form,'请重新选择。');
      if(!task(t.id)||!pathIsCurrent(t)||p&&!pathIsCurrent(p)){
        form.dataset.stale='1';form.querySelector('[type=submit]').disabled=true;
        return onError(form,'任务或所属路径已变化，未保存。请关闭后重新核对归属。');
      }
      const undo=assignmentUndo(t,p);
      await commitChange(form,()=>{
        t.projectId=p?.id||'';d.sync();
        return t;
      },'已调整所属项目',undo);
    });
  const form=panel.querySelector('form'),choices=[...form.querySelectorAll('.owner-option')];
  rememberDraft(form);
  const submit=form.querySelector('[type=submit]'),status=form.querySelector('.owner-confirm');
  const find=form.querySelector('[type=search]');
  submit.disabled=true;
  function preview(){
    const value=form.elements.destination.value,t=fromProject?task(value):moving;
    const p=fromProject?destination:proj(value);
    const stale=!!form.dataset.stale;
    submit.disabled=stale||!value;
    status.innerHTML=!value||!t?'':`<small>原归属</small><div>${h(fullPath(parents.get(t.id)))}</div>
      <small>新归属</small><div>${h(p?fullPath(p.id):'独立任务')}</div>
      ${proj(t.projectId)?.nextId===t.id?'<p>原项目将取消这条下一步。</p>':''}`;
  }
  find.oninput=()=>{
    const q=find.value.trim().toLowerCase();
    for(const row of choices){
      row.hidden=!row.textContent.toLowerCase().includes(q);
      if(row.hidden)row.querySelector('input').checked=false;
    }
    form.querySelector('.owner-items .empty').hidden=choices.some(row=>!row.hidden);
    preview();
  };
  form.onchange=preview;
}
function draftTasks(id){
  const owner=proj(id);
  if(!owner&&id!==independent)return;
  const ownerPath=owner&&projectLineage(id);
  modal('添加任务',`<form class="outline-draft">
    <div class="owner-source"><small>所属路径</small><strong>${h(fullPath(id))}</strong></div>
    <label>任务名称，每行一项<textarea name="tasks" rows="5" required autofocus placeholder="输入任务名称"></textarea></label>
    <label class="choice"><input type="checkbox" name="today">加入 ${dateText(s.day)} 的日计划</label>
    ${formEnd('保存任务')}</form>`,async(v,form)=>{
      const titles=v.tasks.split(/\r?\n/).map(t=>t.trim()).filter(Boolean);
      if(!titles.length)return onError(form,'请填写任务名称。');
      if(titles.some(t=>t.length>160))return onError(form,'每个任务名最多 160 个字符。');
      if(titles.length>(v.today?30:60))return onError(form,'本次任务较多，请分次保存。');
      if(owner&&(!available(proj(id))||!projectLineageCurrent(id,ownerPath))){
        return onError(form,'所属项目或路径已变化，输入已保留。请先核对归属。');
      }
      await commitChange(form,()=>{
        const added=titles.map(title=>{
          const t=d.addTask(title,owner?.id||'',v.today?s.day:'');
          if(d.live){t.estimate=0;t.dayPlans=v.today?[s.day]:[]}
          return t;
        });
        return added[0];
      },'已添加 '+titles.length+' 项任务');
    });
  rememberDraft(panel.querySelector('.outline-draft'));
}
async function commitChange(form,mutate,message,undo){
  if(form.dataset.busy||form.dataset.stale)return;
  const btn=form.querySelector('[type=submit]');
  form.dataset.busy='1';btn.disabled=true;
  try{
    const t=mutate();
    d.live?.changed();
    if(d.live&&!await d.live.flush(form)){
      if(undo)form.dataset.stale='1';
      onError(form,undo?'保存未完成，当前选择已保留。请关闭后按最新归属重新选择。':'保存未完成。请确认当前内容后再试。');return;
    }
    const next=task(t.id)||t;
    scope=canWork(next)?'work':'all';s.view='all';nextOnly=false;resetQuery();
    indexWork();unfold(next.id);selected=next.id;record=null;trail=[];
    pane='detail';scrollTop=0;revealId=selected;
    finish('');
    tell(message,undo);
    if(undo)document.querySelector('#message button').textContent='撤销归属调整';
  }catch(error){onError(form,error.message||'保存未完成，输入已保留。')}
  finally{delete form.dataset.busy;btn.disabled=!!form.dataset.stale}
}

// The shared dialog guards unsaved input. Once a submit has started, closing
// the panel cannot cancel that transaction. Wait for its actual receipt.
function guardPending(event){
  if(!panel.open||!panel.contains(event.target))return;
  if(event.type==='keydown'&&event.key!=='Escape')return;
  if(!panel.querySelector(':is(.owner-form,.outline-draft)[data-busy]'))return;
  event.preventDefault();event.stopImmediatePropagation();
}
for(const type of ['click','cancel','keydown'])document.addEventListener(type,guardPending,true);

function resetQuery(){
  search='';
  if(!filterFolds)return;
  folded.clear();for(const id of filterFolds)folded.add(id);
  filterFolds=null;
}
function filterTree(value){
  trail=[];record=null;
  if(!value.trim())resetQuery();
  else{
    if(!filterFolds)filterFolds=new Set(folded);
    search=value;folded.clear();
  }
  redraw();
  const input=desk.querySelector('.tree-find input');input.focus({preventScroll:true});
}
function currentButton(id){
  return desk.querySelector(`[data-work="${escKey(id)}"] :is(.topic,.pick)`);
}
function showNode(id,{toggle=false,via=false,focus=false}={}){
  if(!all.has(id))return;
  if(toggle&&selected===id&&pane==='detail'&&!record)return hide();
  // The inspector can link outside the visible search or scope. Restore
  // the prior filters and branch expansion when returning from that link.
  if(via&&selected!==id){
    const filters=visibleIds.has(id)?null:{scope,view:s.view,nextOnly,search,filterFolds,folds:[...folded]};
    trail.push({id:selected,offset:desk.querySelector('.inspection-body')?.scrollTop||0,filters});
  }
  if(!via)trail=[];
  if(!visibleIds.has(id)){
    resetQuery();scope='all';s.view='all';nextOnly=false;
  }
  unfold(id);
  selected=id;record=null;pane='detail';scrollTop=0;
  if(via||focus)revealId=id;
  redraw();
  if(focus)currentButton(id)?.focus({preventScroll:true});
}
function hide(){
  pane='closed';record=null;scrollTop=0;trail=[];
  redraw();
  currentButton(selected)?.focus({preventScroll:true});
}
function toggleFold(id){
  if(folded.has(id))folded.delete(id);
  else{
    folded.add(id);
    if(path(selected).some(n=>n.id===id)){
      selected=id;record=null;trail=[];scrollTop=0;
    }
  }
  redraw('fold:'+id);
}
function reveal(t){
  indexWork();resetQuery();nextOnly=false;unfold(t.id);
  selected=t.id;record=null;trail=[];scrollTop=0;
  if(scope==='work'&&!canWork(t))scope='all';
  if(!['work','all'].includes(scope))scope=s.view;
  s.view=['work','all'].includes(scope)?'all':scope;
  revealId=t.id;
}
function reset(){
  scope=s.view;nextOnly=false;resetQuery();showDates=scope==='open';
  selected=s.selected;record=null;trail=[];scrollTop=0;
  if(selected)unfold(selected);
  if(small.matches)pane='closed';
}
function key(e){
  if(e.defaultPrevented||e.altKey||e.ctrlKey||e.metaKey)return;
  if(e.key==='Escape'){
    if(search&&e.target.matches('.tree-find input')){filterTree('');return}
    if(record){record=null;redraw();return}
    if(pane!=='closed'){e.preventDefault();hide()}return;
  }
  const button=e.target.closest('.outline button');
  if(!button||!['ArrowDown','ArrowUp','ArrowLeft','ArrowRight'].includes(e.key))return;
  e.preventDefault();
  const row=button.closest('[data-work]'),items=[...desk.querySelectorAll('.outline [data-work]')];
  const i=items.indexOf(row),id=row.dataset.node;
  const focus=el=>{
    if(!el)return;
    if(small.matches){
      selected=el.dataset.work;redraw();currentButton(selected)?.focus();
    }else showNode(el.dataset.work,{focus:true});
  };
  if(e.key==='ArrowDown')return focus(items[i+1]);
  if(e.key==='ArrowUp')return focus(items[i-1]);
  if(e.key==='ArrowLeft'){
    if(id&&!folded.has(id)&&row.querySelector('button.twist'))toggleFold(id);
    else focus(row.closest('.children')?.previousElementSibling);
  }else if(id&&row.querySelector('button.twist')){
    if(folded.has(id))toggleFold(id);else focus(items[i+1]);
  }
}

// A narrow inspector opens on the side with room. Keeping the tapped row
// exposed makes a second tap close the panel instead of changing a task.
function panelDock(control,event){
  if(!small.matches||!event?.detail||event.clientX<innerWidth-466)return null;
  const r=control.closest('[data-work]')?.getBoundingClientRect();
  if(!r)return null;
  const above=r.top>innerHeight-r.bottom;
  const room=(above?r.top:innerHeight-r.bottom)-9;
  return {edge:above?'top':'bottom',height:Math.max(room,120)};
}
// The saved column order belongs to the layout manager. Derive the main
// pane from the section it contains on each render, including after a move.
function arrangePanes(){
  const columns=desk.querySelector('.columns');
  const main=columns.querySelector('.trial-tasks').parentElement;
  const side=[...columns.children].find(el=>el!==main);
  main.classList.add('tree-main');
  side.classList.add('tree-aux');
  columns.toggleAttribute('data-reversed',main===columns.lastElementChild);
  main.setAttribute('aria-label','项目大纲');
  side.setAttribute('aria-label',pane==='desk'?'日程与资料':'当前选择');
  // A custom layout can put both the tree and the inspector in one
  // column. Keep the two views separate without changing saved positions.
  const inspector=columns.querySelector('.context');
  if(inspector.parentElement!==side)side.prepend(inspector);
  if(pane==='desk'){
    // On a phone all resources belong inside the drawer. A plain column
    // swap also leaves the inspector alone in the other column.
    if(small.matches||side.childElementCount===1){
      for(const el of [...main.children])if(!el.matches('.trial-tasks'))side.append(el);
    }
    side.insertAdjacentHTML('afterbegin',tag(art('chevron',15)+'返回大纲','hide','tree-return mobile-back'));
  }else if(pane==='detail'&&small.matches&&dock){
    side.dataset.edge=dock.edge;
    side.style.setProperty('--dock-room',dock.height+'px');
  }
}
function trackInspection(){
  const body=desk.querySelector('.inspection-body');
  body.scrollTop=scrollTop;
  body.onscroll=()=>{if(body.isConnected)scrollTop=body.scrollTop};
}
function feedbackHidden(ids){
  const inspector=desk.querySelector('.context');
  if(!inspector)return;
  if(ids.has(record)){record=null;scrollTop=restore}
  else if(![...inspector.querySelectorAll('[data-cmd^="ref:"]')].some(el=>ids.has(el.dataset.cmd.slice(4))))return;
  // The inspector has no editable fields. Keep the tree, search and any
  // open editor intact while removing a withdrawn excerpt or related link.
  const template=document.createElement('template');
  template.innerHTML=context();
  inspector.replaceChildren(...template.content.firstElementChild.childNodes);
  trackInspection();
}
function ready(){
  const title=desk.querySelector('.head .date h1');
  if(!title)return;
  const dates=showDates;
  document.documentElement.dataset.outlinePane=pane;
  document.documentElement.dataset.outlineDates=String(dates);
  title.textContent='项目大纲';
  desk.querySelector('.head .date>small').textContent=labelDate(s.day);
  const actions=desk.querySelector('.head>.actions');
  actions.insertAdjacentHTML('afterbegin',
    tag(art('calendar',15)+'<span>日程与资料</span>','shelf','tree-shelf',`aria-label="日程与资料" aria-pressed="${pane==='desk'}"`)+
    tag(art('today',14)+`<span>${dates?'收起日期':labelDate(s.day)}</span>`,'dates','tree-date-toggle',`aria-label="显示或收起日期" aria-expanded="${dates}"`));
  const add=actions.querySelector('[data-cmd=add]');
  const owner=proj(selected)||proj(task(selected)?.projectId);
  if(available(owner))add.dataset.cmd='add:'+owner.id;
  if(!owner)s.selected='';
  arrangePanes();
  trackInspection();
  const input=desk.querySelector('.tree-find input');
  input.addEventListener('input',e=>{if(!e.isComposing)filterTree(input.value)});
  input.addEventListener('compositionend',()=>filterTree(input.value));
  if(revealId){
    const el=currentButton(revealId);
    if(el&&!small.matches)el.scrollIntoView({block:'nearest',inline:'nearest'});
    revealId='';
  }
  remember();
}

function action(cmd,id,control,event){
  if(cmd==='blocked')return tell('先完成前置任务，再开始专注。');
  if(cmd==='clearfind')return filterTree('');
  if(cmd==='fold')return toggleFold(id);
  if(cmd==='pick'||cmd==='branch'){
    dock=panelDock(control,event);
    return showNode(id,{toggle:true});
  }
  if(cmd==='goto')return showNode(id,{via:true});
  if(cmd==='hide')return hide();
  if(cmd==='inspect'){dock=null;return showNode(selected)}
  if(cmd==='trail'){
    const last=trail.pop();
    if(!last||!all.has(last.id))return hide();
    if(last.filters){
      ({scope,search,nextOnly,filterFolds}=last.filters);
      s.view=last.filters.view;
      folded.clear();for(const key of last.filters.folds)folded.add(key);
    }
    scrollTop=last.offset;selected=last.id;record=null;unfold(selected);redraw();return;
  }
  if(cmd==='ref'){
    restore=desk.querySelector('.inspection-body')?.scrollTop||0;record=id;scrollTop=0;
    redraw('backref');return;
  }
  if(cmd==='backref'){
    const ref=record;record=null;scrollTop=restore;redraw('ref:'+ref);return;
  }
  if(cmd==='owner'||cmd==='attach')return relocate(id,cmd==='attach');
  if(cmd==='draft')return draftTasks(id);
  if(cmd==='arrange'){
    const item=task(id);if(!item)return;
    return prepareDrop({d,day:s.day,notice:tell,render:redraw,jump(date,t){
      if(t)reveal(t);
      s.day=date;redraw();
    }},{kind:'task',item},{date:s.day});
  }
  if(cmd==='scope'){
    scope=id;s.view=scope==='work'?'all':scope;
    showDates=['open','done'].includes(scope);
    trail=[];record=null;scrollTop=0;
    if(small.matches)pane='closed';
    redraw('scope:'+scope);return;
  }
  if(cmd==='shelf'){
    pane=pane==='desk'?(selected&&!small.matches?'detail':'closed'):'desk';redraw('shelf');return;
  }
  if(cmd==='dates'){
    showDates=!showDates;
    redraw('dates');return;
  }
  if(cmd==='collapse'){
    for(const key of children.keys())if(key)folded.add(key);
    selected=path(selected)[0]?.id||selected;record=null;trail=[];scrollTop=0;
  }
  if(cmd==='expand')folded.clear();
  if(cmd==='only'){
    nextOnly=!nextOnly;trail=[];record=null;scrollTop=0;
    if(nextOnly)for(const p of d.projects)if(p.nextId)unfold(p.nextId);
  }
  redraw(cmd);
}
small.addEventListener('change',()=>{
  dock=null;
  if(small.matches){pane='closed';record=null}
  else if(pane==='closed'&&selected)pane='detail';
  redraw();
});
s.view='all';
setup({name:'项目大纲',main,context,key,reveal,reset,ready,action,reorder,feedbackHidden,
  beforeStage(t,label){
    if(['进行中','完成'].includes(label)&&blockers(t)){tell('请先完成前置任务。');return false}
  },
  beforeUpdate(t,v,form){
    if(t.state!==v.state&&['进行中','完成'].includes(v.state)&&blockers(t)){
      onError(form,'请先完成前置任务。');return false;
    }
    if(!unchanged(t,t.rev)){onError(form,'任务已有变动，输入已保留。请先核对最新内容。');return false}
    if(!d.live||v.project===t.projectId)return;
    if(missingParent(t.id)){onError(form,'原项目当前不可见，不能更改此任务的归属。');return false}
    const original=fullPath(parents.get(t.id)),target=fullPath(v.project||independent);
    return confirm('将「'+t.title+'」从「'+original+'」移到「'+target+'」？'+
      (proj(t.projectId)?.nextId===t.id?'原项目将取消这条下一步。':''));
  },
  menu(){
    return list('全部展开','expand','','down')+list('全部折叠','collapse','','up')+
      list('日程与资料','shelf','','calendar')+list('分区显示','layout','','settings');
  },
  toggled(t){
    if(selected===t.id&&scope==='work'&&!canWork(t))selected=t.projectId||independent;
  }
});
