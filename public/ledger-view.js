import {d,s,panel,task,proj,rows,h,art,tag,ic,due,relative,tick,heading,filters,link,empty,meter,tone,setup,redraw,formEnd,update,fields,onError,modal,finish,tell,shift,clock,mins,assign,conflict,choices,md,pct,projectRatio,focusButton,canWork,locate,timing,appointment} from './tree-base.js';

import {chooseOrder,sorting} from './tree-arrange.js';
import {stageAttributes,stageLabel} from './preview-stage.js';
const cols={title:'任务',project:'项目',state:'状态',priority:'优先级',time:'时间',minutes:'时长',due:'截止'};
const selectable=Object.keys(cols).filter(k=>k!=='title');
const mobile=matchMedia('(max-width:639px)');
const tight=matchMedia('(max-width:970px), (min-width:1041px) and (max-width:1220px)');
const columnLimit=()=>mobile.matches?4:tight.matches?5:selectable.length;
let chosenColumns=selectable,batch=false,editing='',last=-1,showAll=false,undo;
function visibleColumns(){
  const columns=new Set(chosenColumns);
  for(const key of ['minutes','priority'])if(columns.size>columnLimit())columns.delete(key);
  return columns;
}
const picks=new Set();
const drafts=new Map();
const current=()=>rows();
function taskTitle(t){
  const important=t.important??t.priority===3;
  const flags=(important?`<i role="img" aria-label="重要">${art('flag',12)}</i>`:'')+
    (t.urgent?`<i role="img" aria-label="紧急">${art('bolt',12)}</i>`:'');
  return `<span class="cut">${h(t.title)}</span>${flags?`<span class="ledger-flags">${flags}</span>`:''}`;
}
function cell(key,t){
  const project=proj(t.projectId)?.title||'独立任务';
  const priority=['未设置','低','中','高'][t.priority];
  const urgent=due(t)?'late':t.due===d.today&&!t.done?'peru':'';
  const content={
    title:key==='title'?taskTitle(t):'',
    project:`<i class="flag-dot"></i><span class="cut">${h(tight.matches?project.split(' · ')[0]:project)}</span>`,
    state:`<span class="state state-${t.state}">${stageLabel(t)}</span>`,
    priority:`<span class="scale val-${t.priority}"><i></i><i></i><i></i></span><span class="wide">${priority}</span>`,
    time:h(t.time||relative(t.date)||'—'),minutes:t.minutes+' 分',
    due:`<span class="${urgent}">${relative(t.due)||'—'}</span>`
  };
  const tip=key==='priority'?priority:key==='project'?project:key==='time'?[t.date,t.time].filter(Boolean).join(' '):t[key];
  const label=cols[key]+'　'+(tip||'未设置');
  if(batch)return `<span class="cell col-${key}">${content[key]}</span>`;
  if(key==='state')return `<button type="button" class="cell col-state" ${stageAttributes(t)}>${content.state}</button>`;
  return tag(content[key],'inline:'+t.id,'cell col-'+key,`title="${h(label)}" aria-label="编辑${h(label)}" data-prop="${key}"`);
}
function inlineForm(t){
  return `<form class="inline-form" data-edit="${t.id}">${fields(drafts.get(t.id)||t)}
    <div class="row">${tag(art('note',14)+'任务详情','task:'+t.id)}
      <div class="inline">${tag('取消','cancel-edit','plain')}<button type="submit" class="save">保存修改</button></div>
    </div><p class="error" role="alert"></p></form>`;
}
function line(t,keys){
  const selected=picks.has(t.id);
  const display=d.live?{...t,...timing(t)}:t;
  const cells=keys.map(k=>cell(k,display)).join('');
  const cls='grid-line'+(t.done?' completed':'')+(batch&&selected||editing===t.id?' selected':'');
  if(batch&&!canWork(t))return `<div class="${cls}" data-task="${t.id}" style="${tone(t.projectId)}"><span class="good" title="已结束任务不参与排期">${t.done?art('check',13):'—'}</span>${cells}</div>`;
  if(batch)return tag(`<span class="box">${selected?art('check',12):''}</span>${cells}`,'select:'+t.id,cls,`role="checkbox" aria-checked="${selected}" aria-label="选择 ${h(t.title)}" data-task="${t.id}" style="${tone(t.projectId)}"`);
  return `<div class="${cls}" data-task="${t.id}" style="${tone(t.projectId)}">${tick(t)}${cells}${focusButton(t)}</div>${editing===t.id?inlineForm(display):''}`;
}
function columnHeader(key){
  const active=sorting.order===key,desc=active&&sorting.desc;
  const label=key==='priority'?'<span class="short">优先</span><span class="wide">优先级</span>':cols[key];
  return tag(label+(active?art(desc?'down':'up',12):''),'sort:'+key,'cell col-'+key,
    `aria-label="按${cols[key]}排序，点击${desc?'恢复原顺序':active?'降序':'升序'}" aria-pressed="${active}" data-direction="${active?desc?'descending':'ascending':'none'}"`);
}
function table(){
  const keys=['title',...visibleColumns()];
  const list=current(),total=list.filter(canWork).length;
  const mark=`<span class="box">${total&&picks.size===total?art('check',12):''}</span>`;
  const header=`<div class="grid-line labels">
    ${batch?tag(mark,'select-all','select-all',`role="checkbox" aria-label="全选未完成任务" aria-checked="${total>0&&picks.size===total}"`):'<span></span>'}
    ${keys.map(columnHeader).join('')}
  </div>`;
  const widths=keys.map(k=>k==='title'?'minmax(0,1fr)':`var(--${k})`).join(' ');
  return `<div class="ledger" style="--cols:var(--check) ${widths}${batch?'':' 24px'}">${header}${list.map(t=>line(t,keys)).join('')||empty('当前范围没有任务。')}</div>`;
}
function projects(){
  const data=d.projects.filter(p=>p.state==='进行中');
  return `<section class="related-projects">
    ${heading('进行中的项目',data.length,`<div class="inline">${tag(showAll?'收起':'展开','more')+link('查看全部','projects')}</div>`)}
    <div class="proj-head proj-grid"><span>项目</span><span>下一步</span><span>截止</span><span>进度</span></div>
    ${data.slice(0,showAll?data.length:6).map((p,i)=>{
      const linked=task(p.nextId),next=p.next?.trim()||linked?.title||'尚未指定';
      const ratio=projectRatio(p),progress=p.total?`<span>${pct(p)}%</span>${meter(p)}`:`<span>${ratio}</span>`;
      return `<div class="proj-grid" style="${tone(p.id)}">
      ${tag(`<i>${art(['bolt','folder','book','jobs','chart','image','records','goal','notes'][i%9],13)}</i><span class="cut">${h(p.title)}</span>`,'project:'+p.id,'p-title',`title="${h(p.title)}"`)}
      ${tag(`<span class="cut">${h(next)}</span>`,linked?'task:'+linked.id:'project:'+p.id,'next-action',`title="${h(next)}"`)}
      <small>${md(p.due)}</small>${tag(progress,'source:'+p.id,'p-bar',`aria-label="进展依据 ${h(p.title)}，${ratio}"`)}
    </div>`}).join('')}
  </section>`;
}
function main(){
  if(d.live){
    const visible=new Set(current().filter(canWork).map(t=>t.id));
    for(const id of picks)if(!visible.has(id))picks.delete(id);
    if(editing&&!task(editing)){drafts.delete(editing);editing=''}
  }
  const tools=batch?'':(rows().some(canWork)?tag(art('calendar',13)+'批量排期','multi'):'')+ic('settings','调整显示列','cols');
  const actions=`<div class="row selection">
    <span>已选 ${picks.size} 项</span><div class="inline">
      ${tag('取消','multi','link')+tag(art('calendar',13)+'安排日期','arrange','save',picks.size?'':'disabled')}
    </div></div>`;
  return filters(tools)+(batch?actions:'')+table()+
    `<div class="row foot"><small>${rows('done').length} 项已完成　${rows('late').length} 项逾期</small>
    ${undo?tag(art('repeat',13)+'撤销批量排期','undo'):tag(art('plus',14)+'添加任务','add')}</div>`+projects();
}
function settings(){
  const visible=visibleColumns();
  modal('调整显示列',`<form><small>任务名称始终显示。点击列标题可排序。</small>
    ${selectable.map(k=>`<label class="choice"><input type="checkbox" name="${k}" ${visible.has(k)?'checked':''}>${cols[k]}</label>`).join('')}
    ${formEnd('应用列设置')}</form>`,(v,form)=>{
    const columns=selectable.filter(k=>v[k]);
    if(columns.length>columnLimit())return onError(form,'当前窗口较窄。除任务名称外，最多选择 '+columnLimit()+' 列。');
    if(selectable.some(k=>visible.has(k)!==!!v[k]))chosenColumns=columns;
    finish('已调整显示列');
  });
}
function preview(){
  const list=current().filter(t=>canWork(t)&&picks.has(t.id));
  if(!list.length)return;
  modal('批量排期',`<form><div class="fields">
    <label>安排日期<input required type="date" name="date" value="${shift(s.day,1)}" min="1900-01-01" max="2099-12-31"></label>
    <label>开始时间<input required type="time" name="time" value="09:00"></label>
    </div><label>任务间隔<select name="buffer">${choices([[0,'连续安排'],[5,'间隔 5 分钟'],[10,'间隔 10 分钟'],[15,'间隔 15 分钟']],5)}</select></label>
    <small>按当前行序安排，原时段将被替换，截止日期保持不变。</small>
    <div id="changes" aria-live="polite"></div>${formEnd('确认排期')}</form>`,(v,form)=>{
    const plan=calculate(form);if(!plan)return;
    undo={day:s.day,view:s.view,selected:s.selected,history:plan.map(({t,time,prior,slot})=>{
      const moved=assign(t,v.date,time,prior.minutes,slot);
      return {t,date:prior.date,time:prior.time,minutes:prior.minutes,moved,expected:{date:v.date,start:time}};
    })};
    d.sync();reset();s.day=v.date;s.view='open';s.selected=list[0].id;
    finish(`已安排 ${list.length} 项任务`);
  });
  function calculate(form){
    const v=Object.fromEntries(new FormData(form)),dest=form.querySelector('#changes');
    let start=mins(v.time);
    const rows=list.map(t=>{
      const slot=appointment(t),prior={...timing(t,slot)};
      const time=clock(start),end=clock(start+prior.minutes);
      start+=prior.minutes+Number(v.buffer);
      return {t,time,end,prior,slot,error:conflict(v.date,time,prior.minutes,[...picks])};
    });
    const error=rows.find(r=>r.error)?.error;
    dest.innerHTML=rows.map(({t,time,end,error,prior})=>`<div class="batch-line"><span class="cut">${h(t.title)}</span>
      <small>${md(prior.date)} ${prior.time}</small>${art('arrow',12)}
      <span class="${error?'late':''}">${time} 至 ${end}</span></div>`).join('');
    form.querySelector('.error').textContent=error||'';
    form.querySelector('[type=submit]').disabled=!!error||!v.time||!v.date;
    return error||!v.time||!v.date?null:rows;
  }
  const form=panel.querySelector('form');form.oninput=()=>calculate(form);calculate(form);
}
function reset(){picks.clear();batch=false;last=-1;editing=''}
function ready(){
  const form=document.querySelector('.inline-form');
  if(!form)return;
  form.oninput=()=>{
    const values=Object.fromEntries(new FormData(form));
    drafts.set(editing,{...task(editing),...values,projectId:values.project});
  };
  form.onsubmit=e=>{
    e.preventDefault();const t=task(editing);
    const v=Object.fromEntries(new FormData(form));
    if(!update(t,v,form))return;
    drafts.delete(t.id);editing='';undo=null;
    if(!rows().includes(t))locate(t,v.date);
    finish('已更新任务');
    document.querySelector(`[data-task="${t.id}"]`)?.scrollIntoView({block:'nearest'});
  };
}
for(const query of [tight,mobile])query.addEventListener('change',()=>redraw());
setup({name:'任务表格',main,ready,reset,locked:()=>batch||!!editing,sorted:()=>last=-1,reveal(t){drafts.delete(t.id);undo=null;reset()},
  toggled(t){
    const draft=drafts.get(t.id);
    if(draft)draft.state=t.state;
    if(editing===t.id&&!rows().includes(t))editing='';
  },
  menu(){
    return tag(art('settings',15)+'调整显示列','cols')+
      (batch||rows().some(canWork)?tag(art('calendar',15)+(batch?'取消批量':'批量排期'),'multi'):'')+
      tag(art('search',15)+'搜索任务与资料','search');
  },
  key(e){if(e.key==='Escape'&&(editing||batch)){drafts.delete(editing);reset();redraw()}},
  action(cmd,id,control,e){
    if(cmd==='inline'){
      editing=s.selected=id;redraw();
      const form=document.querySelector('.inline-form');
      form.elements[control.dataset.prop].focus({preventScroll:true});
      form.scrollIntoView({block:'nearest'});return;
    }
    if(cmd==='cancel-edit'){drafts.delete(editing);editing=''}
    if(cmd==='sort'){chooseOrder(id);last=-1}
    if(cmd==='cols')return settings();
    if(cmd==='more')showAll=!showAll;
    if(cmd==='multi'){
      if(editing)return tell('请先保存或取消本行编辑。');
      batch=!batch;picks.clear();last=-1;
    }
    if(cmd==='select'){
      const list=current().filter(canWork),index=list.findIndex(t=>t.id===id);
      if(e.shiftKey&&last>=0)list.slice(Math.min(index,last),Math.max(index,last)+1).forEach(t=>picks.add(t.id));
      else if(picks.has(id))picks.delete(id);else picks.add(id);
      last=index;
    }
    if(cmd==='select-all'){const open=rows().filter(canWork);if(picks.size===open.length)picks.clear();else open.forEach(t=>picks.add(t.id));last=-1}
    if(cmd==='arrange')return preview();
    if(cmd==='undo'&&undo){
      if(editing||batch)return tell('请先结束行内编辑或批量操作。');
      const {history,day,view,selected}=undo;
      const moving=history.map(row=>row.moved);
      // Validate the complete original timetable before restoring any row.
      for(const row of history){
        if(d.live&&(!d.slots.includes(row.moved)||!d.tasks.includes(row.t)||row.moved.date!==row.expected.date||
          row.moved.start!==row.expected.start||row.moved.end!==clock(mins(row.expected.start)+row.minutes)))
          return tell('时段已变更，未撤销批量排期。');
        const hit=conflict(row.date,row.time,row.minutes,[],moving);
        if(hit)return tell('原时段已被占用，未撤销批量排期。'+hit);
      }
      for(const row of history)assign(row.t,row.date,row.time,row.minutes,row.moved);
      undo=null;d.sync();Object.assign(s,{day,view,selected});return finish('已恢复原时段');
    }
    redraw(control.dataset.cmd);
  }
});
