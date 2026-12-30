import {I,h,active,btn,iconBtn,kinds,panel,ref,empty,relationTitles,stamp,titleOf} from './ui.js';
import {canEditPrerequisites} from './project-dependencies.js';
import {workspaceProfile as profile} from './workspace-profile.js';
import {isWorkout} from './training-status.js';
import {feedbackProgress} from './feedback-model.js';
import {stageLabel} from './task-state.js';

export function recordRow(item,meta='',right='',icon=''){
  return `<div class="row data-row">${I(icon||kinds[item.kind])}<div class="grow">${ref(item.id,item.title,'strong')}${meta?'<div class="muted small">'+meta+'</div>':''}</div>${iconBtn('peek','peek','预览 · '+item.title,item.id,'peek-btn')}${right}</div>`;
}

function materials(s,{id,kind,parent,archived,state}){
  // Projects already have their own context view and task graph.
  if(kind==='project')return '';
  const rows=[];
  for(const [index,e] of s.edges.entries()){
    if(e.src!==id&&e.dst!==id)continue;
    if(kind==='feedback'&&e.role==='responds')continue;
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
  // Task and project headings already provide status and timer controls.
  // Goals and plans include status and metrics in the heading.
  const inHeading=(kind==='goal'||kind==='plan')&&!archived&&!details.private;
  const timer=s.busy?.target===id;
  return panel('操作',`<div class="action-list">${!inHeading&&['goal','plan','project'].includes(kind)?btn('insight','查看指标来源','bars','',id):''}${!inHeading&&!archived&&!['task','project','feedback','note','life'].includes(kind)?btn('state','更改状态','circle','',id):''}
    ${task&&open?btn('focusnote','写过程笔记','note','',id):''}
    ${task&&item.parent&&open?btn('setnext','设为项目下一步','arrow','',id):''}
    ${open&&!task&&kind!=='project'?btn('timer',timer?'结束计时':'开始计时',timer?'stop':'play','',id):''}
    ${!details.private&&kind!=='feedback'&&(kind!=='life'||profile.lifeRecord)?'<a class="btn fx-soft" href="#record/'+h(id)+'">'+I('stack',16)+h(profile.recordLabel)+'</a>':''}
    ${!archived&&!details.private?btn('chatitem','与助手讨论这项内容','ai','',id):''}
    ${btn('archive',archived?'恢复记录':'归档','project','',id)}${task?btn('trashtask','移到回收站','back','danger',id):''}</div>`);
}

const actionNames={follow:'跟进',timer:'计时',reading:'阅读',attempt:'尝试'};
const actorNames={manual:'手动',confirmed:'本人确认',obsidian:'Obsidian',markdown:'正文'};

// An older activity has a numeric position but no evidence of the unit
// in use on that day. Never relabel it when the book's unit changes.
export function readingPosition(value,unit){
  if(value==null)return '';
  return unit?'读到 '+value+' '+unit:'阅读位置 '+value+' · 原单位未记录';
}

function feedbackPanels(s,item,acts){
  const {id,details:d,archived}=item;
  const {pending,completed,linked,decision,check,followups,step}=feedbackProgress(s,item);
  const meta=(label,value)=>'<div><dt>'+label+'</dt><dd>'+h(value||'未设置')+'</dd></div>';
  const info=panel('反馈内容',`<dl class="fb-facts" data-check="${check}">
    ${meta('收到日期',d.received)}${meta('复查日期',d.checkOn)}
    ${meta('反馈来源',d.from||'未填写')}${meta('决定',decision||'待决定')}</dl>
    ${d.summary?'<div class="prose">'+h(d.summary)+'</div>':''}
    ${d.shareable?'<p class="muted small">脱敏摘要 · '+h(d.shareable)+'</p>':''}`,
    !archived&&active(item)?btn('edit','调整复查日','calendar','text',id,'data-check-on="1"'):'','fb-record');
  // Keep the original edge indexes so removing a follow-up never removes
  // a general reference to the same task or a neighbouring project.
  const edgeIndex=new Map();
  s.edges.forEach((edge,n)=>{if(edge.role==='responds'&&edge.src===id)edgeIndex.set(edge.dst,n)});
  const rows=pending.concat(linked.filter(t=>!active(t))).map(t=>{
    const state=stageLabel(t)+(t.archived?' · 已归档':'');
    const owner=s.map.get(t.parent)?.title||'独立任务';
    return recordRow(t,h(state+' · '+owner),iconBtn('unlink','close','解除跟进关联',edgeIndex.get(t.id)));
  });
  const tasks=panel('跟进任务 <span class="number">'+pending.length+' 项未完成 · '+completed.length+' 项已完成</span>',
    (archived?'':'<p class="fb-guide">'+h(step)+'</p>')+rows.join(''),'','fb-record fb-linked');
  const entry=a=>`<div class="journey"><span>${h(a.day)} · ${actionNames[a.kind]}${a.minutes?' · '+a.minutes+' 分钟':''}</span>
    <div>${h(a.note||titleOf(s,a.target))}</div></div>`;
  const activity=panel('跟进记录 <span class="number">'+followups.length+' 次</span>',
    followups.map(entry).join('')||empty('暂无跟进记录'),'','fb-record fb-detail-log')+
    panel('计时与尝试',acts.filter(a=>a.kind!=='follow').map(entry).join('')||
      '<span class="muted small">与跟进次数分开统计。</span>',
      archived?'':btn('attempt','另记尝试','plus','text',id),'fb-record');
  return {info,tasks,activity};
}

export function recordPanels(s,item){
  const {id,kind}=item;
  const acts=s.activities.filter(a=>(a.target===id||a.project===id)&&
    (kind!=='project'||!s.map.get(a.target)?.details.private));
  const actionName=a=>kind==='project'&&a.kind==='timer'?
    (a.target===id?'项目专注':'任务专注'):actionNames[a.kind];
  const training=isWorkout(item);
  const activity=kind==='feedback'?'':panel(training?'额外计时与手动记录':'实际活动',acts.map(a=>{
    const position=kind==='book'&&a.kind==='reading'&&a.value!=null?' · '+h(readingPosition(a.value,a.unit)):'';
    return `<div class="journey"><span>${h(a.day)} · ${actionName(a)}${position} ${a.minutes?a.minutes+' 分钟':''}</span><div>${h(a.note||titleOf(s,a.target))}</div></div>`;
  }).join('')||empty(training?'无额外计时。训练时长在健身页单独统计。':'没有活动记录'),btn('attempt','记录尝试','plus','text',id));
  const recent=s.history.filter(e=>e.target===id).slice(0,8).map(e=>{
    const description=e.op==='link'?'已增加关联':e.op==='unlink'?'已解除关联':e.description;
    return `<div class="journey"><span>${stamp(e.at,s.zone)} · ${actorNames[e.actor]||'本机'}</span><div>${h(description)}</div></div>`;
  }).join('')||empty('暂无变化');
  return {materials:materials(s,item),operations:operations(s,item),recent,
    ...(kind==='feedback'?feedbackPanels(s,item,acts):{activity})};
}
