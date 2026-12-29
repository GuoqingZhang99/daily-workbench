import {I,h,active,btn,iconBtn,kinds,panel,ref,empty,relationTitles,stamp,titleOf} from './ui.js';
import {canEditPrerequisites} from './project-dependencies.js';
import {workspaceProfile as profile} from './workspace-profile.js';

export function recordRow(item,meta='',right='',icon=''){
  return `<div class="row data-row">${I(icon||kinds[item.kind])}<div class="grow">${ref(item.id,item.title,'strong')}${meta?'<div class="muted small">'+meta+'</div>':''}</div>${iconBtn('peek','peek','预览 · '+item.title,item.id,'peek-btn')}${right}</div>`;
}

function materials(s,{id,kind,parent,archived,state}){
  // Projects already have their own context view and task graph.
  if(kind==='project')return '';
  const rows=[];
  for(const [index,e] of s.edges.entries()){
    if(e.src!==id&&e.dst!==id)continue;
    const other=s.map.get(e.src===id?e.dst:e.src);
    if(!other||other.details.trashedAt)continue;
    const sequence=kind==='task'&&e.role==='depends';
    const caption=sequence?(e.dst===id?'后续任务':'前置任务'):e.role==='depends'&&e.dst===id?'后续依赖':
      e.role==='supports'?(e.dst===id?'提供额外支持':'同时支持'):relationTitles[e.role];
    const locked=sequence&&!canEditPrerequisites(s,s.map.get(e.src));
    const item=other.details.private?{id:other.id,kind:other.kind,title:'私密反馈'}:other;
    // The unlink command expects the index in the original edge list.
    rows.push(recordRow(item,caption,locked?'':iconBtn('unlink','close','移除关联',index)));
  }
  const sequence=kind==='task'&&s.map.get(parent)?.kind==='project'&&!archived&&state!=='cancelled'
    ?btn('task-relations','先后关系','','text',id):'';
  return panel('关联资料',rows.join('')||empty('暂无关联'),sequence+btn('link','关联','link','text',id));
}

function operations(s,item){
  const {id,kind,details,archived}=item,task=kind==='task',open=active(item);
  // Goal and plan headings include status and metrics. Projects keep
  // metrics here, with status and focus time beside the project title.
  const inHeading=(kind==='goal'||kind==='plan')&&!archived&&!details.private;
  const timer=s.busy?.target===id;
  return panel('操作',`<div class="action-list">${!inHeading&&['goal','plan','project'].includes(kind)?btn('insight','查看指标来源','bars','',id):''}${!inHeading&&!archived&&!['project','feedback','note','life'].includes(kind)?btn('state','更改状态','circle','',id):''}
    ${task&&open?btn('focusnote','写过程笔记','note','',id):''}
    ${task&&item.parent&&open?btn('setnext','设为项目下一步','arrow','',id):''}
    ${open&&kind!=='project'?btn('timer',timer?'结束计时':'开始计时',timer?'stop':'play','',id):''}
    ${!details.private&&kind!=='feedback'&&(kind!=='life'||profile.lifeRecord)?'<a class="btn fx-soft" href="#record/'+h(id)+'">'+I('stack',16)+h(profile.recordLabel)+'</a>':''}
    ${!archived&&!details.private?btn('chatitem','与助手讨论这项内容','ai','',id):''}
    ${btn('archive',archived?'恢复记录':'归档','project','',id)}${task?btn('trashtask','移到回收站','back','danger',id):''}</div>`);
}

const actionNames={follow:'跟进',timer:'计时',reading:'阅读',attempt:'尝试'};
const actorNames={manual:'手动',confirmed:'本人确认',obsidian:'Obsidian',markdown:'正文'};

export function recordPanels(s,item){
  const {id,kind}=item;
  const acts=s.activities.filter(a=>(a.target===id||a.project===id)&&
    (kind!=='project'||!s.map.get(a.target)?.details.private));
  const actionName=a=>kind==='project'&&a.kind==='timer'?
    (a.target===id?'项目专注':'任务专注'):actionNames[a.kind];
  const activity=panel('实际活动',acts.map(a=>`<div class="journey"><span>${h(a.day)} · ${actionName(a)} ${a.minutes?a.minutes+' 分钟':''}</span><div>${h(a.note||titleOf(s,a.target))}</div></div>`).join('')||
    empty('没有活动记录'),btn('attempt','记录尝试','plus','text',id));
  const recent=s.history.filter(e=>e.target===id).slice(0,8).map(e=>{
    const description=e.op==='link'?'已增加关联':e.op==='unlink'?'已解除关联':e.description;
    return `<div class="journey"><span>${stamp(e.at,s.zone)} · ${actorNames[e.actor]||'本机'}</span><div>${h(description)}</div></div>`;
  }).join('')||empty('暂无变化');
  return {materials:materials(s,item),activity,operations:operations(s,item),recent};
}
