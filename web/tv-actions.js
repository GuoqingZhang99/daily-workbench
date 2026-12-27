import {active,h,fmt,option,priorities,shift} from './ui.js';
import {writePref} from './workspace.js';
import {resetButton,wireReset} from './tv-layout.js';
import {setFlag} from './task-state.js';
import {changeStage} from './stage-picker.js';
import {suggestSlot} from './planner.js';
import {available,stages,flags,columns,clock,minute,calendar,checkSchedule,editCommands,batchCommands,scheduleCommands,inverseSlots,rowValues} from './tv-model.js';

export const prefKey=kind=>'task-views.'+kind+'.v1';
const pick=(pairs,selected)=>pairs.map(([k,label])=>option(k,label,selected)).join('');
const select=(label,key,pairs,value)=>`<label>${label}<select name="${key}">${pick(pairs,value)}</select></label>`;
const field=(label,name,value='',type='text',extra='')=>`<label>${label}<input type="${type}" name="${name}" value="${h(value)}" ${extra}></label>`;
const projectPairs=(m,t)=>[['','独立任务'],...m.projects.map(p=>[p.id,p.title]),...(t?.parent&&!m.projects.some(p=>p.id===t.parent)&&available(m.s.map.get(t.parent))?[[t.parent,m.s.map.get(t.parent).title]]:[])];
const priorityPairs=priorities.map((v,i)=>[i,v]);
const stagePairs=Object.entries(stages);
const checkbox=(key,label,on)=>`<label class="checklabel"><input type="checkbox" name="${key}" ${on?'checked':''}>${h(label)}</label>`;
const dateAttrs='required min="1900-01-01" max="2199-12-31"';
const conflict='工作区已更新，请查看最新内容后重新预览。';
function guard(app,m){
  if(app.s.workspace!==m.s.workspace||app.v!==m.v||app.s.version!==m.s.version)throw Error(conflict);
}
const showErrors=(form,text)=>{
  const error=form.querySelector('.tv-error');
  if(error){error.textContent=text;error.scrollIntoView({block:'nearest'})}
};
const beginDraft=(m,t)=>({id:t.id,base:m.s.version,rev:t.rev,day:m.v.date,initial:rowValues(t),values:rowValues(t)});
const commandList=(s,effects)=>`<ol class="effects tv-effects">${effects.map(e=>{
  const target=s.map.get(e.target);
  return `<li>${h(target?.details?.private?'关联的私密记录将同步更新':e.description)}</li>`;
}).join('')}</ol>`;

function coverage(g,actions){
  const days=actions.filter(x=>x.op==='slot'&&!x.remove).map(x=>x.day);
  if(!days.length)return '';
  if(g?.mode==='failed'||g?.mode==='loading')return 'Google 日历未就绪，本次只检查本地时段。';
  if(g?.enabled&&days.some(d=>d<g.start||d>=g.end))return '所选日期超出已读取的 Google 日历范围，本次只检查本地时段。';
  return '';
}
async function preview(app,m,commands,heading,summary,onSuccess,editor=null){
  if(!commands.length)throw Error('没有需要修改的内容。');
  if(commands.length>60)throw Error('一次最多预览 60 个操作，请减少所选任务。');
  guard(app,m);checkSchedule(m.s,m.v.google,commands);
  const result=await app.api('/preview','POST',{base:m.s.version,actions:commands});
  if(editor&&(!editor.isConnected||!editor.closest('dialog[open]')))return false;
  if(!editor&&document.querySelector('#modal[open]'))return false;
  guard(app,m);
  if(!result.effects.length)throw Error('所选内容已经符合要求。');
  const coverageText=coverage(m.v.google,commands);
  app.editor.confirm(heading,`<div class="tv-dialog">${summary}
    ${coverageText?`<p class="tv-warning">${coverageText}</p>`:''}
    ${commandList(m.s,result.effects)}
    <small>确认后一起提交，取消不会写入。</small></div>`,async()=>{
    guard(app,m);checkSchedule(app.s,m.v.google,commands);
    if(coverage(m.v.google,commands)!==coverageText)throw Error('日历读取范围发生变化，请再预览一次。');
    const out=await app.execute(commands,result.version);
    if(app.v!==m.v)return;
    onSuccess?.(out);
    app.render();
  },'确认提交');
  return false;
}
function activeSelection(m){
  const {selectedIds,selectionVersion}=m.state;
  if(selectionVersion!==m.s.version)throw Error('选择后工作区已有更新，请重新选择需要操作的任务。');
  const list=m.visible.filter(t=>selectedIds.has(t.id)&&active(t));
  if(!list.length||list.length!==selectedIds.size)throw Error('所选任务已变化，请重新选择。');
  if(list.length>60)throw Error('一次最多选择 60 项。');
  return list;
}
export function resetBatch(state){
  state.batch=false;state.selectedIds.clear();state.last=null;state.selectionVersion=null;
}
function scheduleForm(app,m,tasks){
  const current=m.v.date;
  const day=shift(current,1);
  const previewRow=tasks.map(t=>m.timed.get(t.id)?.[0]?.minutes||t.details.estimate||30);
  const total=previewRow.reduce((n,x)=>n+x,0)+5*(tasks.length-1);
  const start=suggestSlot(calendar(m.s,m.v.google).filter(x=>x.busy!==false),day,total,540,1440)||'09:00';
  app.editor.show('批量排期',`<div class="tv-dialog">
    <div class="tv-pair">${field('排期日期','day',day,'date',dateAttrs)}
      ${field('开始时间','time',start,'time','required')}</div>
    <div class="tv-pair">${field('间隔分钟','gap',5,'number','min="0" max="1440" required')}
      ${field('统一时长，可留空','length','','number','min="1" max="1440" placeholder="沿用原时长或预估"')}</div>
    <small>依照表格顺序安排。移动 ${fmt(current)} 的单个时段，没有时段就新增。未设预估时按 30 分钟。保留其他时段、日周计划和期限。</small>
    <div class="tv-schedule-preview" aria-live="polite"></div>
  </div>`,async(values,f,form)=>{
    guard(app,m);
    const {commands}=scheduleCommands(m.s,m.v,tasks,values);
    return preview(app,m,commands,'确认排期',`<p>将为 ${commands.length} 项任务安排时段，不改日周计划和期限。</p>`,out=>{
      m.state.undo={version:out.version,actions:inverseSlots(m.s,commands,out),previous:current};
      resetBatch(m.state);
    },form);
  },'预览排期');
  const form=document.querySelector('#editor');
  const draw=()=>{
    const output=form.querySelector('.tv-schedule-preview');
    const values=Object.fromEntries(new FormData(form));
    try{
      const {rows}=scheduleCommands(m.s,m.v,tasks,values);
      output.innerHTML=rows.map(({t,original,command:x})=>`<div>
        <span>${h(t.title)}</span><small>${original?h(original.time):'新增'}</small>
        <b>${x.time} 至 ${clock(minute(x.time)+x.minutes)}</b></div>`).join('');
    }catch(e){output.innerHTML=`<p class="tv-warning">${h(e.message)}</p>`}
  };
  form.oninput=draw;draw();
}
function bulkEdit(app,m,tasks){
  const operations=[['priority','优先级'],['state','任务状态'],['flag','重要与紧急'],['project','所属项目'],['due','截止日期'],['day','加入日计划'],['week','加入周计划']];
  app.editor.show('批量编辑',`<div class="tv-dialog">
    <small>已选择 ${tasks.length} 项未完成任务。</small>${select('修改内容','kind',operations,'priority')}
    <div data-show="priority">${select('优先级','priority',priorityPairs,'3')}</div>
    <div data-show="state">${select('任务状态','stage',stagePairs,'doing')}</div>
    <div data-show="project">${select('所属项目','parent',projectPairs(m),'')}</div>
    <div data-show="flag" class="tv-pair">${select('标记','flag',[['important','重要'],['urgent','紧急']],'important')+select('操作','value',[['yes','添加'],['no','取消']],'yes')}</div>
    <div data-show="due">${field('截止日期，留空表示取消期限','due',m.v.date,'date')}</div>
    <div data-show="day week">${field('加入所选日期的计划','day',m.v.date,'date',dateAttrs)}</div>
    <div class="tv-list">${tasks.map(t=>`<div>${h(t.title)}</div>`).join('')}</div></div>`,
    (values,f,form)=>preview(app,m,batchCommands(tasks,values),'确认批量修改','',()=>resetBatch(m.state),form),'预览变化');
  const form=document.querySelector('#editor');
  const draw=()=>form.querySelectorAll('[data-show]').forEach(el=>{
    el.hidden=!el.dataset.show.split(' ').includes(form.elements.kind.value);
    for(const input of el.querySelectorAll('select,input'))input.disabled=el.hidden;
  });
  form.elements.kind.onchange=draw;draw();
}
function columnsDialog(app,m){
  const st=m.state;
  app.editor.show('显示选项',`<div class="tv-dialog">
    ${m.v.id==='ledger'?`<h3>任务表格列</h3><div class="tv-checks">${Object.entries(columns).map(([key,label])=>checkbox(key,label,st.settings.columns.includes(key))).join('')}</div>
      ${checkbox('custom','窄窗分两行显示全部所选列',st.settings.custom)}
      <small>默认按可用宽度收起次要列，任务名称始终显示。</small>`:''}
    ${select('行高','density',[[28,'紧凑，28 像素'],[30,'标准，30 像素'],[34,'宽松，34 像素']],st.settings.density)}
    <div class="tv-checks">${checkbox('feedback','待处理反馈',st.settings.feedback)+checkbox('reading','继续阅读',st.settings.reading)+checkbox('notes','最近记录',st.settings.notes)}</div>
    <small>拖动分区标题，或用 Alt 加方向键调整位置。仅在当前浏览器和工作区保存。</small>${resetButton}</div>`,o=>{
    const settings={columns:Object.keys(columns).filter(k=>o[k]),custom:!!o.custom,density:+o.density,feedback:!!o.feedback,reading:!!o.reading,notes:!!o.notes};
    writePref(m.s,prefKey(m.v.id),settings);st.settings=settings;app.render();
  },'应用');
  wireReset(app);
}
export function inlineEditor(m,t){
  const draft=m.state.draft,values=draft.values;
  const stale=draft.base!==m.s.version;
  return `<form class="tv-inline" data-edit="${h(t.id)}">
    ${stale?`<div class="tv-stale"><span>工作区已更新，草稿仍保留。</span>
      <button type="button" data-tv="rebase">核对新版本</button></div>`:''}
    <div class="tv-pair">${field('任务名称','title',values.title,'text','required maxlength="240" autocomplete="off"')}
      ${select('所属项目','parent',projectPairs(m,t),values.parent)}</div>
    <div class="tv-four">
      ${select('任务状态','state',stagePairs,values.state)}
      ${select('优先级','priority',priorityPairs,values.priority)}
      ${field('预计分钟','minutes',values.minutes,'number','min="0" max="10000000" required')}
      ${field('截止日期','due',values.due,'date')}
    </div>
    <label>说明<textarea name="summary" rows="2" maxlength="8000">${h(values.summary)}</textarea></label>
    <div class="tv-flex tv-inline-end">
      <button type="button" data-do="schedule" data-id="${h(t.id)}">加入日程</button>
      <span></span><button type="button" data-tv="cancel">取消</button>
      <button class="tv-primary" type="submit" ${stale?'disabled':''}>保存修改</button>
    </div><div class="tv-error" role="alert"></div>
  </form>`;
}
export function bindEditor(app,m,root){
  const form=root.querySelector('.tv-inline');
  if(!form)return;
  const st=m.state,draft=st.draft;
  form.oninput=()=>draft.values=Object.fromEntries(new FormData(form));
  const remember=e=>{
    const el=e.target;
    if(!el.name)return;
    draft.focus={name:el.name,start:el.selectionStart,end:el.selectionEnd};
  };
  form.addEventListener('focusin',remember);form.addEventListener('keyup',remember);form.addEventListener('input',remember);
  if(draft.focus&&document.activeElement===document.body&&!document.querySelector('dialog[open]')){
    const {name,start,end}=draft.focus;
    const el=form.elements.namedItem(name);
    el?.focus({preventScroll:true});
    if(el&&start!=null&&el.selectionStart!=null)el.setSelectionRange(start,end);
  }
  form.onsubmit=async e=>{
    e.preventDefault();
    const save=form.querySelector('[type=submit]');
    save.disabled=true;
    try{
      guard(app,m);
      if(draft.base!==m.s.version)throw Error(conflict);
      const t=m.s.map.get(draft.id),values=Object.fromEntries(new FormData(form));
      const actions=editCommands(t,values);
      if(!actions.length){st.draft=null;app.render();return}
      if(actions.length>1||actions[0].op==='task-stage'||actions[0].parent!==undefined){
        await preview(app,m,actions,'确认任务变更','',()=>{st.draft=null});
      }else{
        await app.execute(actions,draft.base);
        if(app.v===m.v&&st.draft===draft){st.draft=null;app.render()}
      }
    }catch(error){
      if(error.code===409)await app.refresh().catch(()=>{});
      if(form.isConnected)showErrors(form,error.message);
      else app.toast(error.message);
    }finally{if(form.isConnected)save.disabled=false}
  };
}
function rebase(app,m){
  const {draft}=m.state,t=m.s.map.get(draft.id);
  if(!available(t))throw Error('该任务不再可用。');
  const fresh=beginDraft(m,t),changed=[];
  const labels={title:'任务名称',parent:'所属项目',state:'任务状态',priority:'优先级',minutes:'预计分钟',due:'截止日期',summary:'说明'};
  const describe=(k,value)=>k==='parent'?(m.s.map.get(value)?.title||'独立任务'):k==='state'?stages[value]:k==='priority'?priorities[value]:value||'无';
  for(const key of Object.keys(labels)){
    const old=draft.initial[key],current=fresh.values[key],mine=draft.values[key];
    if(mine!==old)fresh.values[key]=mine;
    if(current!==old){
      const conflict=mine!==old&&mine!==current;
      changed.push(`<div><b>${labels[key]}</b><div>新版　${h(describe(key,current))}</div>
        ${conflict?`<div>草稿　${h(describe(key,mine))}</div>${checkbox('keep-'+key,'沿用我的草稿',false)}`:''}</div>`);
    }
  }
  app.editor.show('核对新版本',`<div class="tv-dialog"><p>这里只合并本地草稿，保存前仍可修改。</p>
    ${changed.join('')||'当前任务的属性未变化。'}</div>`,values=>{
    guard(app,m);
    for(const k of Object.keys(labels))if(draft.initial[k]!==fresh.initial[k]&&!values['keep-'+k])fresh.values[k]=fresh.initial[k];
    m.state.draft=fresh;app.render();
  },'更新草稿');
}
export function toggleBatch(m,id,range){
  const st=m.state;
  if(st.selectionVersion!==null&&st.selectionVersion!==m.s.version)throw Error('选择已过期，请重新选择任务。');
  st.selectionVersion=m.s.version;
  const list=m.visible.filter(active).map(t=>t.id);
  const selected=st.selectedIds;
  if(id==='all'){
    if(selected.size===list.length)selected.clear();else list.forEach(x=>selected.add(x));
  }else if(list.includes(id)){
    const from=list.indexOf(st.last),to=list.indexOf(id);
    if(range&&from!==-1)list.slice(Math.min(from,to),Math.max(from,to)+1).forEach(x=>selected.add(x));
    else if(selected.has(id))selected.delete(id);else selected.add(id);
    st.last=id;
  }
}
export async function handleAction(app,m,action,id,prop){
  const st=m.state,t=m.s.map.get(id);
  guard(app,m);
  switch(action){
    case 'columns':columnsDialog(app,m);break;
    case 'inline':{
      if(st.draft&&st.draft.id!==id)throw Error('请先保存或取消当前行的修改。');
      st.draft??=beginDraft(m,t);st.selected=id;app.render();
      const form=document.querySelector('.task-views .tv-inline');
      form?.elements.namedItem(prop||'title')?.focus({preventScroll:true});
      form?.scrollIntoView({block:'nearest'});break;
    }
    case 'cancel':st.draft=null;app.render();break;
    case 'rebase':rebase(app,m);break;
    case 'check':await changeStage(app,t,active(t)?'done':'open',m.s.version);break;
    case 'important':case 'urgent':
      await app.execute([setFlag(t,action,!flags(t)[action])],m.s.version);break;
    case 'trash':app.trashTask(id);break;
    case 'batch':if(st.batch)resetBatch(st);else st.batch=true;app.render();break;
    case 'clear-selection':resetBatch(st);st.batch=true;app.render();break;
    case 'schedule':scheduleForm(app,m,activeSelection(m));break;
    case 'bulk':bulkEdit(app,m,activeSelection(m));break;
    case 'undo':{
      const undo=st.undo;
      if(undo.version!==m.s.version)throw Error('排期后工作区已更新，请在日历中查看当前时段。');
      await preview(app,m,undo.actions,'撤销上次排期','<p>恢复原时段，移除这次批量新增的时段。</p>',()=>{st.undo=null});break;
    }
  }
}
