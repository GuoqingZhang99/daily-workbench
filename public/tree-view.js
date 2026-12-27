import {d,s,task,proj,rows,h,art,tag,ic,due,relative,tick,heading,filters,link,list,empty,meter,tone,setup,redraw,showTask,selectedProject,focusButton} from './tree-base.js';

import {treeOrder} from './tree-arrange.js';
import {stageAttributes,stageLabel} from './preview-stage.js';
const folded=new Set();
let onlyNext=false;
const groups=[...d.goals,...d.plans,...d.projects];
const selected=()=>task(s.selected);
function toggleFold(id){
  if(folded.has(id))folded.delete(id);else folded.add(id);
  redraw('fold:'+id);
}
function branch(level,node,children,tail,count){
  const open=!folded.has(node.id),p=proj(node.id);
  const marker=level===0?'goal':level===1?'folder':'projects';
  const title=level<2?tag(art(marker,15)+'<span class="cut">'+h(node.title)+'</span>','branch:'+node.id,'topic','title="'+h(node.title)+'"'):
    tag(`<span class="project-icon">${art(['bolt','folder','book','jobs','chart','note','image','travel','home','database','habits','review'][+p.mark-1],13)}</span>
    <span class="cut">${h(p.title)}</span>`,'project:'+p.id,'topic','title="'+h(p.title)+'"');
  return `<section class="branch level-${level}" style="--level:${level};${p?tone(p.id):''}">
    <div class="topic-row" data-node="${node.id}">
      ${tag(art(open?'down':'chevron',13),'fold:'+node.id,'twist',`aria-label="${open?'折叠':'展开'}${h(node.title)}" aria-expanded="${open}"`)}
      ${title}
      ${tail||`<small>${count} 项</small>`}
    </div>
    ${open?`<div class="children">${children}</div>`:''}
  </section>`;
}
function line(t){
  const flag=t.important??t.priority===3;
  const markers=(flag?`<span class="hot" role="img" aria-label="重要">${art('flag',12)}</span>`:'')+
    (t.urgent?`<span class="urgent" role="img" aria-label="紧急">${art('bolt',12)}</span>`:'');
  return `<div data-task="${t.id}" class="action-row ${s.selected===t.id?'current':''} ${t.done?'struck':''}">
    ${tick(t)}
    ${tag(`<span class="label cut">${h(t.title)}</span>${markers}`,'pick:'+t.id,'pick',`title="${h(t.title)}" aria-pressed="${s.selected===t.id}"`)}
    <button type="button" class="wide-state" ${stageAttributes(t)}>${stageLabel(t)}</button>
    <span class="wide-min">${t.minutes} 分</span>
    <span class="start">${t.time||relative(t.date)||'—'}</span>
    <span class="limit ${due(t)?'late':t.due===d.today&&!t.done?'peru':''}">${relative(t.due)||'—'}</span>
    ${focusButton(t)}${ic('peek','查看 '+t.title,'task:'+t.id,'open-task',13)}
    </div>`;
}
function project(p,group){
  return branch(2,p,group.map(line).join(''),`<span class="project-memo">${h(p.progress)}</span>
    <span class="project-state">${p.state}</span>
    ${tag(`<span>${p.done}/${p.total}</span>${meter(p)}`,'project:'+p.id,'project-bar',`aria-label="查看${h(p.title)}，已完成 ${p.done} 项，共 ${p.total} 项"`)}`);
}
function main(){
  const set=rows().filter(t=>!onlyNext||proj(t.projectId)?.nextId===t.id);
  const columns=`<div class="out-head">
    <span class="inline">${art('rules',14)}项目大纲</span><span class="wide-state">状态</span><span class="wide-min">预计</span>
    <span class="start">安排</span><span class="limit">截止</span><span class="trial-focus" aria-hidden="true"></span><span class="spacer"></span></div>`;
  const owner=t=>d.plans.find(l=>l.id===proj(t.projectId)?.planId);
  const tree=treeOrder(d.goals,set,s.day,(g,t)=>owner(t)?.goalId===g.id).map(g=>{
    const plans=d.plans.filter(l=>l.goalId===g.id);
    const planIds=plans.map(l=>l.id);
    const here=set.filter(t=>planIds.includes(proj(t.projectId)?.planId));
    if(!here.length)return '';
    const nextPlans=treeOrder(plans,here,s.day,(l,t)=>owner(t)?.id===l.id).map(l=>{
      const items=here.filter(t=>proj(t.projectId).planId===l.id);
      const projects=treeOrder(d.projects.filter(p=>p.planId===l.id&&items.some(t=>t.projectId===p.id)),items,s.day,(p,t)=>p.id===t.projectId);
      if(!items.length)return '';
      return branch(1,l,projects.map(p=>project(p,items.filter(t=>t.projectId===p.id))).join(''),`<small>${projects.length} 个项目</small>`);
    }).join('');
    return branch(0,g,nextPlans,'',here.length);
  }).join('');
  const tools=tag('下一步','only','link',`aria-pressed="${onlyNext}" title="只看项目下一步"`)+ic('down','全部展开','expand')+ic('up','全部折叠','collapse');
  return filters(tools)+columns+`<div class="outline">${tree||empty(onlyNext?'当前范围没有下一步任务。':'当前范围暂无任务。')}</div>`;
}
function context(){
  const p=selectedProject(),t=selected()||task(p?.nextId);
  if(!p)return '';
  return `<section class="context" style="${tone(p.id)}">
    ${heading('当前项目',null,link('详情','project:'+p.id))}
    ${tag(`<i>${art('folder',14)}</i><b class="cut">${h(p.title)}</b><span>${p.done} / ${p.total}</span>`,'project:'+p.id,'proj-title')}
    <p>${h(p.progress)}</p>
    ${tag(`<span>依据</span><b class="cut">${h(p.source)}</b>${art('top',12)}`,'source:'+p.id,'ref')}
    ${p.nextId&&p.nextId!==t?.id?tag(`<span>下一步</span><b class="cut">${h(p.next)}</b>${art('chevron',12)}`,'task:'+p.nextId,'ref'):''}
    ${t?tag(`<span>${t.id===p.nextId?'下一步':'选中项'}</span><b class="cut">${h(t.title)}</b>${art('pencil',12)}`,'edit:'+t.id,'ref'):''}
  </section>`;
}
function reveal(t){
  const p=proj(t.projectId),l=d.plans.find(x=>x.id===p.planId);
  folded.delete(p.id);folded.delete(l.id);folded.delete(l.goalId);onlyNext=false;
}
function key(e){
  if(e.defaultPrevented||e.altKey||e.ctrlKey||e.metaKey)return;
  const button=e.target.closest('.outline button');
  if(!button||!['ArrowDown','ArrowUp','ArrowLeft','ArrowRight'].includes(e.key))return;
  e.preventDefault();
  const row=button.closest('.topic-row,.action-row');
  const list=[...document.querySelectorAll('.topic-row,.action-row')],index=list.indexOf(row);
  const focus=row=>{
    const id=row?.dataset.task;
    if(id&&s.selected!==id){
      s.selected=id;redraw('pick:'+id);
      document.activeElement.scrollIntoView({block:'nearest'});
    }else row?.querySelector('.topic,.pick')?.focus();
  };
  if(e.key==='ArrowDown')return focus(list[index+1]);
  if(e.key==='ArrowUp')return focus(list[index-1]);
  const id=row.dataset.node;
  if(e.key==='ArrowLeft'){
    if(id&&!folded.has(id))toggleFold(id);
    else focus(row.closest('.children')?.previousElementSibling);
  }else if(id){
    if(folded.has(id))toggleFold(id);else focus(list[index+1]);
  }
}
setup({name:'项目大纲',main,context,key,reveal,reset(){onlyNext=false;folded.clear()},
  menu(){
    return list('全部展开','expand','','down')+list('全部折叠','collapse','','up')+
      list('层级显示','layout','','settings');
  },
  toggled(t){if(t.id===s.selected&&!rows().includes(t))s.selected=rows().find(x=>x.projectId===t.projectId)?.id||t.projectId},
  action(cmd,id,control){
    if(cmd==='fold'||cmd==='branch')return toggleFold(id);
    if(cmd==='pick'){
      const inspect=s.selected===id||matchMedia('(max-width:639px)').matches;
      s.selected=id;redraw('pick:'+id);
      if(inspect)showTask(task(id));
      return;
    }
    if(cmd==='collapse')groups.forEach(g=>folded.add(g.id));
    if(cmd==='expand')folded.clear();
    if(cmd==='only'){onlyNext=!onlyNext;folded.clear()}
    redraw(cmd);
  }
});
