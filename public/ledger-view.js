import {d,s,panel,task,proj,rows,h,art,tag,ic,heading,filters,link,empty,meter,tone,setup,redraw,
  refreshAgenda,formEnd,onError,modal,finish,tell,shift,clock,mins,assign,conflict,choices,md,dateText,
  pct,projectRatio,projectLabel,projectOptions,projectLineage,projectLineageCurrent,focusButton,canWork,appointment} from './tree-base.js';
import {chooseOrder,sorting,ordered} from './tree-arrange.js';
import {bindPointerDrag} from './drag-pointer.js';
import {daySlots} from './tree-planner.js';
import {stopTaskFocus} from './tree-focus.js';
import {stageOptions,stageValue} from './preview-stage.js';
import {guardDraftNavigation,confirmDiscard} from './dialog-draft.js';
import {sortProjects} from './project-display.js';
let showAll=false;
function taskTitle(t){
  const important=t.important??t.priority===3;
  const flags=(important?`<i role="img" aria-label="重要">${art('flag',12)}</i>`:'')+
    (t.urgent?`<i role="img" aria-label="紧急">${art('bolt',12)}</i>`:'');
  return `<span class="cut">${h(t.title)}</span>${flags?`<span class="ledger-flags">${flags}</span>`:''}`;
}
const projectLimit=6;
let projectKey='',projectDirection=1,projectResize;
function resetProjectSort(){
  const active=!!projectKey;
  projectKey='';projectDirection=1;
  return active;
}
function projectHeader(key,label){
  const active=projectKey===key,desc=active&&projectDirection<0;
  const action='按'+label+'排序，点击'+(desc?'恢复原顺序':active?'降序':'升序');
  const arrows='<svg width="10" height="14" viewBox="0 0 11 14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 5l3.5-3L9 5"/><path d="M2 9l3.5 3L9 9"/></svg>';
  return tag(label+arrows,'project-sort:'+key,'',
    `title="${action}" aria-label="${action}" aria-pressed="${active}" data-direction="${active?desc?'descending':'ascending':'none'}"`);
}
function sizeProjects(){
  projectResize?.disconnect();
  projectResize=null;
  const list=document.querySelector('[data-overview-list="projects"]');
  if(showAll||list.children.length<=projectLimit)return;
  // Project names can wrap on a phone. Measure six real rows, not six lines.
  const visible=Array.from(list.children).slice(0,projectLimit);
  const fit=()=>{
    const height=visible.reduce((sum,row)=>sum+row.getBoundingClientRect().height,0);
    if(height)list.style.maxHeight=height+'px';
  };
  fit();
  projectResize=new ResizeObserver(fit);
  for(const row of visible)projectResize.observe(row);
}
function projects(){
  const data=d.projects.filter(p=>p.state==='进行中');
  const icons=['bolt','folder','book','jobs','chart','image','records','goal','notes'];
  const glyphs=new Map(data.map((p,i)=>[p,icons[i%icons.length]]));
  const more=data.length>projectLimit?tag(showAll?'收起':'展开','more','link',`aria-expanded="${showAll}"`):'';
  const controls=more&&!showAll?` tabindex="0" role="region" aria-label="进行中的项目，共 ${data.length} 项，可上下滚动"`:'';
  return `<section class="related-projects">
    ${heading('进行中的项目',data.length,`<div class="inline">${more+link('查看全部','projects')}</div>`)}
    <div class="proj-head proj-grid">${projectHeader('title','项目')}<span>下一步</span>${projectHeader('due','截止')}${projectHeader('progress','进度')}</div>
    <div class="overview-scroll" data-overview-list="projects"${controls}>
    ${sortProjects(data,projectKey,projectDirection).map(p=>{
      const linked=task(p.nextId),next=p.next?.trim()||linked?.title||'尚未指定';
      const label=projectLabel(p.id);
      const ratio=projectRatio(p),progress=p.total?`<span>${pct(p)}%</span>${meter(p)}`:`<span>${ratio}</span>`;
      return `<div class="proj-grid" style="${tone(p.id)}">
      ${tag(`<i>${art(glyphs.get(p),13)}</i><span class="cut">${h(label)}</span>`,'project:'+p.id,'p-title',`title="${h(label)}"`)}
      ${tag(`<span class="cut">${h(next)}</span>`,linked?'task:'+linked.id:'project:'+p.id,'next-action',`title="${h(next)}"`)}
      <small>${md(p.due)}</small>${tag(progress,'source:'+p.id,'p-bar',`aria-label="进展依据 ${h(label)}，${ratio}"`)}
    </div>`}).join('')}</div>
  </section>`;
}

// Keep edits and proposed appointments outside the saved workspace. A row
// may belong to either collection or both, regardless of the visible sort.
function ledger(){
  const drafts=new Map();
  let editing='',undo;
  const revisionChanged=(id,rev)=>!!d.live&&d.live.currentRevision(id)!==rev;
  const calendarChecked=()=>!!d.live?.calendarChecked(plan.date);
  const saveChanges=owner=>d.live?d.live.flush(owner):true;
  document.documentElement.classList.add('ledger-studio');
  const queue=new Map(),history=[],small=matchMedia('(max-width:759px)'),compact=matchMedia('(max-width:1000px)');
  const labels={title:'任务',project:'项目',state:'状态',priority:'优先级',estimate:'预估',time:'已排时段',due:'截止'};
  const priorities=['未设置','低','中','高'];
  const options=Object.keys(labels).filter(k=>k!=='title');
  const selectedColumns=new Set(options);
  const desk=document.getElementById('desk');
  const byId=id=>desk.querySelector(`.grid-line[data-task="${CSS.escape(id)}"]`);
  const column=(id,key)=>byId(id)?.querySelector(`[data-prop="${key}"]`);
  const read=(t,k)=>{
    if(k==='project')return t.projectId||'';
    if(k==='state')return stageValue(t);
    if(k==='estimate')return String((t.estimate??t.minutes)||'');
    return String(t[k]??'');
  };
  const prior=(id,k)=>drafts.get(id)?.[k];
  const value=(t,k)=>prior(t.id,k)?.value??read(t,k);
  const taskName=id=>task(id)?value(task(id),'title').trim()||'未填任务名':'任务已不可用';
  const allFields=['title','project','state','priority','estimate','due'];
  const allSlots=id=>d.slots.filter(b=>b.taskId===id&&!b.google&&!b.readOnly);
  const span=b=>b.start+'–'+b.end;
  const stamp=b=>b?[b.id,b.date,b.start,b.end,b.rev].join('|'):'';
  const scheduleStamp=id=>allSlots(id).map(stamp).sort().join(';');
  const dateLabel=date=>date===d.today?'今天':date===shift(d.today,1)?'明天':md(date);
  const plan={date:'',from:'09:00',until:'',gap:'5'};
  const agendaDay=()=>queue.size&&plan.date>='1900-01-01'&&plan.date<='2199-12-31'?plan.date:s.day;
  let anchor='',drawer=false,showBatch=false,opened=null,active=null,saving=false,dragging='',lastChange='',notice='';
  const pending=()=>drafts.size||queue.size;
  const supported=t=>!!t&&!t.archived&&!t.trashedAt&&!t.private;
  const isWorking=t=>supported(t)&&!['完成','已取消'].includes(value(t,'state'));
  guardDraftNavigation(()=>drafts.size>0||queue.size>0||saving);
  const pill=(name,text,cls='',attributes='')=>tag(text,name,'lw-btn '+cls,attributes);
  const glyph=(key,name,icon,attrs='')=>tag(art(icon,14),key,'lw-icon',`title="${h(name)}" aria-label="${h(name)}" ${attrs}`);
  function display(k,v,t){
    if(k==='project')return t&&d.live?.missingParent(t.id)?'原项目不可见':projectLabel(v);
    if(k==='priority')return priorities[v];
    if(k==='estimate')return v?v+' 分':'待估';
    if(k==='state')return v==='完成'?'已完成':v;
    return v||'未设置';
  }
  function batchTransitions(){
    const ending=new Set(),reopening=new Set();
    const closed=stage=>stage==='完成'||stage==='已取消';
    for(const [id,{state}] of drafts){
      if(!state)continue;
      if(closed(state.value))ending.add(id);
      else if(closed(state.original))reopening.add(id);
    }
    return {ending,reopening};
  }
  function describe(t,key,v,transitions){
    if(key==='title'&&!v.trim())return '任务名称不能为空';
    if(key==='estimate'&&v!==''&&(!/^\d+$/.test(v)||+v<1||+v>1e7))return '预估应为正整数，留空表示待估';
    if(key==='due'&&v&&(!/^\d{4}-\d\d-\d\d$/.test(v)||v<'1900-01-01'||v>'2199-12-31'))return '请输入有效的截止日期';
    if(key==='project'&&d.live?.missingParent(t.id))return '原项目不可见，无法更改归属';
    if(key==='project'&&v&&!proj(v))return '原项目已不可用，请重选';
    if(key==='state'&&['完成','进行中'].includes(v)){
      // Reopenings happen before terminal transitions. Only completion may
      // rely on the latter, which are sent in dependency order.
      const {ending,reopening}=transitions??batchTransitions();
      if(d.live?.blockerCount(t.id,v==='完成'?ending:new Set(),reopening))return '有前置任务尚未完成';
    }
    return '';
  }
  // Moving or closing a task can clear its project's designated next task.
  // That designation changes the project revision without changing the task.
  function projectRefs(t,key,v){
    const ids=key==='project'?[t.projectId,v]:
      key==='state'&&['完成','已取消'].includes(v)?[t.projectId]:[];
    return [...new Set(ids.filter(Boolean))];
  }
  function projectVersion(id){
    const p=proj(id);
    // The plan can move to another goal without changing this project.
    // Match the displayed route, not unrelated edits to an ancestor's notes.
    return {id,rev:p?.rev??null,nextId:p?.nextId||'',path:projectLineage(id)};
  }
  function staleProject(ref){
    const current=projectVersion(ref.id);
    return ref.rev!==current.rev||ref.nextId!==current.nextId||ref.path!==current.path;
  }
  const pathChanged=ref=>!!ref.path&&!projectLineageCurrent(ref.id,ref.path);
  const liveProjectChanged=ref=>revisionChanged(ref.id,ref.rev)||pathChanged(ref);
  function projectImpact(t,full=false){
    if(!t)return '';
    const patch=drafts.get(t.id),moved=patch?.project&&patch.project.value!==t.projectId;
    if(!moved&&!['完成','已取消'].includes(patch?.state?.value))return '';
    const source=proj(t.projectId),destination=moved&&proj(patch.project.value);
    const current=p=>h(p.next||task(p.nextId)?.title||'尚未指定');
    const notes=[];
    if(source?.nextId===t.id){
      const action=moved?'移出项目':patch.state.value==='完成'?'完成任务':'取消任务';
      notes.push(`<small class="lw-warning">「${h(projectLabel(source.id))}」的下一步是这项任务。${action}后会清空该项目的下一步。</small>`);
    }else if(full&&source)notes.push(`<small>「${h(projectLabel(source.id))}」当前下一步　${current(source)}</small>`);
    if(full&&destination)notes.push(`<small>转入「${h(projectLabel(destination.id))}」 · 当前下一步　${current(destination)}</small>`);
    return notes.join('');
  }
  function putDraft(t,k,entry){
    const patch=drafts.get(t.id)||{};
    if(entry)patch[k]=entry;
    else delete patch[k];
    if(Object.keys(patch).length)drafts.set(t.id,patch);
    else drafts.delete(t.id);
    lastChange=t.id;notice='';
  }
  function setDraft(t,k,v,bad=false){
    const prev=prior(t.id,k),original=prev?.original??read(t,k),rev=prev?.rev??t.rev;
    if(v===original&&!bad)return putDraft(t,k,null);
    const projects=projectRefs(t,k,v).map(id=>prev?.projects?.find(p=>p.id===id)||projectVersion(id));
    putDraft(t,k,{original,rev,value:v,bad,projects});
  }
  // Keep typing within one cell as one reversible edit.
  function remember(id,key,before){
    const after=prior(id,key);
    if(JSON.stringify(before)!==JSON.stringify(after))history.push({id,key,before,after});
  }
  function lastEdit(){
    while(history.length){
      const x=history.at(-1);
      if(task(x.id)&&JSON.stringify(prior(x.id,x.key))===JSON.stringify(x.after))return x;
      history.pop();
    }
  }
  function undoField(){
    const change=lastEdit();if(!change)return;
    history.pop();
    const {id,key,before}=change,t=task(id);
    putDraft(t,key,before);
    if(!rows().includes(t))s.view='all';
    redraw();
    const focus=column(id,key)||column(id,'title');
    focus?.focus({preventScroll:true});focus?.scrollIntoView({block:'nearest'});
    tell(`已撤销「${taskName(id)}」的${labels[key]}修改`);
  }
  function discardTask(id){
    drafts.delete(id);
    for(let i=history.length-1;i>=0;i--)if(history[i].id===id)history.splice(i,1);
    if(editing===id)opened=null;
  }
  function linked(t){
    const assigned=allSlots(t.id),day=appointment(t)?.date||s.day;
    return assigned.filter(slot=>slot.date===day).sort((a,b)=>a.start.localeCompare(b.start));
  }
  function add(t){
    if(!isWorking(t)||queue.has(t.id))return;
    const candidates=linked(t);
    const slot=candidates.length===1?candidates[0]:null;
    if(!queue.size&&!plan.date)plan.date=shift(s.day,1);
    queue.set(t.id,{rev:t.rev,schedule:scheduleStamp(t.id),slot:slot?.id??(candidates.length?'?':''),source:stamp(slot),duration:null});
    notice='';
  }
  function pick(id,e){
    const t=task(id),all=e.shiftKey?displayedTasks():[];
    const start=all.findIndex(row=>row.id===anchor),end=all.indexOf(t);
    if(start>=0&&end>=0)all.slice(Math.min(start,end),Math.max(start,end)+1).forEach(add);
    else if(queue.has(id))queue.delete(id);
    else add(t);
    anchor=id;
    if(!pending()){showBatch=false;drawer=false;plan.date=''}
  }
  function move(id,offset){
    const pairs=[...queue],index=pairs.findIndex(([ref])=>ref===id);
    if(index<0||index+offset<0||index+offset>=pairs.length)return;
    pairs.splice(index+offset,0,...pairs.splice(index,1));
    queue.clear();for(const [ref,item] of pairs)queue.set(ref,item);
    refreshPlan();
    const moved=desk.querySelector(`[data-step="${id}"]`);
    moved?.querySelector('.lw-grip')?.focus({preventScroll:true});
    moved?.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  function staleRows(){
    return [...new Set([...queue.keys(),...drafts.keys()])].filter(id=>{
      const t=task(id),item=queue.get(id);
      return !supported(t)||item&&(t.rev!==item.rev||item.schedule!==scheduleStamp(id))||
        Object.entries(drafts.get(id)||{}).some(([k,c])=>c.rev!==t.rev||read(t,k)!==c.original||c.projects.some(staleProject));
    });
  }
  function reconsider(){
    d.live?.refreshProjection?.();
    const ids=staleRows();
    if(!ids.length)return;
    const versions=ids.map(id=>task(id)?.rev);
    const slots=ids.flatMap(allSlots).map(slot=>[slot.id,slot.rev]);
    const projects=new Map();
    const list=ids.map((id,i)=>{
      const t=task(id),item=queue.get(id);
      if(!supported(t))return '<li>任务已不可用，将从本批移除。</li>';
      const fields=Object.entries(drafts.get(id)||{}).map(([k,c])=>{
        for(const ref of projectRefs(t,k,c.value))projects.set(ref,projectVersion(ref));
        const latest=read(t,k);
        if(c.original===latest||c.value===latest)return '';
        return `<label>${labels[k]}原为${h(display(k,c.original))}
         <select name="pick-${i}-${k}" required>
           <option value="">选择要保留的值</option>
           <option value="now">最新记录 · ${h(display(k,latest))}</option>
           <option value="draft">本次草稿 · ${h(display(k,c.value))}</option>
         </select></label>`;
      }).join('');
      const schedule=allSlots(id).map(s=>md(s.date)+' '+span(s)).join('，');
      const oldRequired=item?.slot&&!allSlots(id).some(s=>s.id===item.slot);
      return `<li><b>${h(t.title)}</b><small>当前预估 ${h(display('estimate',read(t,'estimate')))} · ${h(display('state',t.state))}</small>
       ${item?`<small>当前时段　${h(schedule||'未排')}${oldRequired?'，将移出本次排期':''}</small>`:''}${projectImpact(t,true)}${fields}</li>`;
    }).join('');
    modal('重新核对变化',`<form class="lw-review"><p>以下任务、项目或时段有新变化。重新试算会保留未冲突的草稿，仍需另行确认保存。</p>
       <ul>${list}</ul><p class="error" role="alert"></p>
       <footer>${tag('返回','close','plain')}<button type="submit" class="save">重新试算</button></footer></form>`,
      (v,form)=>{
        if(ids.some((id,i)=>versions[i]!==task(id)?.rev||task(id)&&revisionChanged(id,versions[i]))||
          slots.some(([id,rev])=>revisionChanged(id,rev))||[...projects.values()].some(liveProjectChanged))
          return onError(form,'数据又有变化，请返回重新检查。');
        ids.forEach((id,i)=>{
          const t=task(id),patch=drafts.get(id)||{},item=queue.get(id);
          discardTask(id);
          if(!supported(t)){queue.delete(id);return}
          for(const [k,c] of Object.entries(patch)){
            if(v['pick-'+i+'-'+k]!=='now')setDraft(t,k,c.value,c.bad);
          }
          if(!item)return;
          const slot=allSlots(id).find(b=>b.id===item.slot);
          if(!isWorking(t)||item.slot&&!slot){queue.delete(id);return}
          item.rev=t.rev;item.source=stamp(slot);item.schedule=scheduleStamp(id);
        });
        notice='';editing='';opened=null;
        finish('已按最新记录重新试算，尚未保存。');
      },true);
  }
  // Existing appointments retain their IDs. A move cannot start until the
  // other blocks under its destination have vacated their original slots.
  function checkMoves(steps,date){
    const waiting=steps.filter(step=>step.moved&&step.source.date===date);
    while(waiting.length){
      const ready=waiting.findIndex(step=>!waiting.some(other=>other!==step&&
        step.start<mins(other.source.end)&&mins(other.source.start)<step.end));
      if(ready<0){
        for(const row of waiting)row.issues.push('原时段互相占用，请调整起点或先移开其中一段');
        return;
      }
      waiting.splice(ready,1);
    }
  }
  function calculate(){
    const errors=[],edits=[],steps=[],moving=new Set(),transitions=batchTransitions();
    for(const [id,patch] of drafts){
      const t=task(id);
      if(!supported(t)){errors.push('一项待修改的任务已不可用，请先撤销该行');continue}
      for(const [key,change] of Object.entries(patch)){
        const reason=change.bad?'请补全输入':describe(t,key,change.value,transitions);
        const stale=t.rev!==change.rev||read(t,key)!==change.original;
        if(change.projects.some(staleProject))errors.push(`${taskName(id)} · 项目或下一步已变化，请重新核对`);
        if(reason||stale)errors.push(`${taskName(id)} · ${labels[key]}${reason?'，'+reason:'已在其他页面变化，请重新编辑'}`);
        edits.push({id,key,...change});
      }
    }
    const {date,from,until,gap}=plan;
    if(queue.size&&(!date||!from||date<'1900-01-01'||date>'2199-12-31'))errors.push('请选择有效的日期与开始时间');
    let at=from?mins(from):0,total=0;
    for(const [id,item] of queue){
      const t=task(id),source=allSlots(id).find(b=>b.id===item.slot);
      const estimate=t?Number(value(t,'estimate')):0;
      const base=source?mins(source.end)-mins(source.start):estimate;
      const fallback=!base&&item.duration===null;
      const length=item.duration===null?(base||30):Number(item.duration);
      const ok=Number.isInteger(length)&&length>0&&length<=1440;
      const step={id,t,source,item,start:at,end:at+(ok?length:0),length,base,fallback,issues:[]};
      if(!isWorking(t))step.issues.push('任务不可排，请移出');
      else if(t.rev!==item.rev||item.schedule!==scheduleStamp(id))step.issues.push('任务或时段已变化，请重新核对');
      if(item.slot==='?')step.issues.push('请选择要移动的时段或新增');
      else if(!step.issues.length&&stamp(source)!==item.source)step.issues.push('原时段已变化，请重新选择');
      if(!ok)step.issues.push('时长须为 1 至 1440 分钟的整数');
      if(step.end>1440)step.issues.push('超出当天范围');
      if(source)moving.add(source);
      steps.push(step);total+=ok?length:0;at=step.end+Number(gap);
    }
    const finishAt=steps.at(-1)?.end??0;
    const over=until&&steps.length?Math.max(0,finishAt-(mins(until)||1440)):0;
    if(over)errors.push(`超出最晚结束时间 ${over} 分钟`);
    const busy=daySlots(d,date).filter(b=>b.busy!==false&&!moving.has(b));
    for(const step of steps){
      if(from&&date)for(const b of busy){
        if(step.start<mins(b.end)&&step.end>mins(b.start)){
          const reason=`与${b.google?'外部日历':'「'+b.title+'」'} ${span(b)} 冲突`;
          step.issues.push(reason);
        }
      }
      const s=step.source;
      step.moved=!!s&&(s.date!==date||mins(s.start)!==step.start||mins(s.end)!==step.end);
    }
    const moves=steps.filter(step=>step.moved).length;
    const added=steps.filter(step=>!step.source).length;
    const affected=new Set(edits.map(e=>e.id)),count=affected.size;
    // A row with both edits and an appointment appears once in the scope.
    for(const step of steps)affected.add(step.id);
    const attributes=new Set(edits.filter(e=>e.key!=='state').map(e=>e.id)).size;
    const timer=d.live?.currentTimerId(),stopTimer=!!timer&&transitions.ending.has(timer);
    const operations=attributes+edits.filter(e=>e.key==='state').length+added+moves+Number(stopTimer);
    if(operations>60)errors.push('一次最多保存 60 个操作，请减少本批任务。');
    else if(from&&date&&moves>1)checkMoves(steps,date);
    const warnings=errors.slice();
    for(const step of steps)for(const msg of step.issues)errors.push(`${taskName(step.id)} · ${msg}`);
    const summary=[count&&`修改 ${count} 项任务`,added&&`新增 ${added} 个时段`,moves&&`移动 ${moves} 个时段`,stopTimer&&'结束专注计时'].filter(Boolean).join('，');
    return {steps,edits,affected,summary,stopTimer,total,finishAt,over,errors,warnings,changed:edits.length+added+moves};
  }


  function gridRows(){
    if(sorting.order==='default')return rows();
    const ids=new Set(rows().map(t=>t.id));
    // Sort the proposed values, with the manual order as the stable tie break.
    const values=d.tasks.filter(t=>ids.has(t.id)).map(t=>({
      task:t,title:value(t,'title'),projectId:value(t,'project'),state:value(t,'state'),
      done:value(t,'state')==='完成',priority:Number(value(t,'priority')),
      minutes:Number(value(t,'estimate'))||null,time:appointment(t)?.start||'',due:value(t,'due')
    }));
    return ordered(d,values).map(row=>row.task);
  }
  function displayedTasks(){
    // A cell can change while the user is selecting a range. Only walk the
    // rows on screen, never recalculate a different order underneath them.
    const lookup=new Map(d.tasks.map(t=>[t.id,t]));
    return [...desk.querySelectorAll('.lw-lines .grid-line[data-task]')]
      .map(row=>lookup.get(row.dataset.task)).filter(isWorking);
  }
  function widget(t,k,inline=false){
    const v=value(t,k),attrs=`name="${k}" data-edit-task="${t.id}" aria-label="${labels[k]} · ${h(taskName(t.id))}" ${inline?'':'data-cell-editor'}`;
    let items;
    if(k==='project')return `<select ${attrs} ${d.live?.missingParent(t.id)?'disabled':''}>${projectOptions(v,t)}</select>`;
    if(k==='priority')items=priorities.map((label,i)=>[i,label]);
    if(k==='state')items=stageOptions();
    if(items)return `<select ${attrs}>${choices(items,v)}</select>`;
    const types={estimate:'type="text" inputmode="numeric" maxlength="8" placeholder="待估"',title:'type="text" maxlength="160" required',due:'type="date" min="1900-01-01" max="2199-12-31"'};
    return `<input ${attrs} ${types[k]} autocomplete="off" value="${h(v)}">`;
  }
  function gridCell(t,key){
    const id=t.id,v=value(t,key),name=taskName(id),before=prior(id,key);
    const classes='cell col-'+key+(before?' lw-changed':'');
    let html,tip,cmd='edit-cell';
    if(key==='title'){
      const blocked=d.live?.blockerCount(id);
      html=taskTitle({...t,title:name})+(blocked?`<small class="lw-wait" title="还有 ${blocked} 项前置任务">等 ${blocked} 项</small>`:'');
      tip=editing===id?'收起任务':'展开任务';cmd='open-row';
    }else if(key==='project'){
      html=`<i class="flag-dot"></i><span class="cut">${h(display(key,v,t))}</span>`;
      if(d.live?.missingParent(id))tip='原项目不可见';
    }else if(key==='priority'){
      html=`<span class="scale val-${h(v)}"><i></i><i></i><i></i></span><span class="wide">${h(display(key,v))}</span>`;
    }else if(key==='state'){
      html=`<span class="state state-${h(v)}">${h(display(key,v))}</span>`;
    }else if(key==='due'){
      const urgency=isWorking(t)&&v?(v<d.today?'late':v===d.today?'peru':''):'';
      html=`<span class="${urgency}">${h(v?dateLabel(v):'—')}</span>`;
    }else if(key==='estimate'){
      html=`<span class="cut">${v?h(v)+' 分':'待估'}</span>`;
    }else if(key==='time'){
      const times=linked(t),first=times[0];
      const text=first?span(first):'未排';
      html=`<span class="cut">${text}</span>${times.length>1?'<small>+'+(times.length-1)+'</small>':''}`;
      tip=first?dateLabel(first.date)+' '+times.map(span).join('，')+'，编辑排期':'加入排期';
      cmd='schedule-task';
    }
    const owner=key==='title'&&(compact.matches||!selectedColumns.has('project'))?' · '+display('project',value(t,'project'),t):'';
    const desc=(tip||'修改'+labels[key]+'，'+display(key,v))+' · '+name+owner;
    const hint=before?display(key,before.original)+' → '+display(key,v)+owner:desc;
    const disabled=key==='time'&&!isWorking(t)||key==='project'&&d.live?.missingParent(id);
    return tag(html,cmd+':'+id,classes,`data-prop="${key}" title="${h(hint)}" aria-label="${h(desc)}" ${key==='title'?'aria-expanded="'+(editing===id)+'"':''} ${disabled?'disabled':''}`);
  }
  function projectLink(t){
    const id=value(t,'project'),project=proj(id);
    return project?tag('查看项目','project:'+id,'link',`title="查看项目 · ${h(projectLabel(id))}"`):'';
  }
  function rowActions(t){
    return projectLink(t)+(isWorking(t)?tag('安排时段','schedule-task:'+t.id):'');
  }
  function rowForm(t){
    const block=d.live?.blockerCount(t.id);
    const ties=d.feedback.filter(f=>!f.private&&(t.feedbackIds?.includes(f.id)||f.taskId===t.id));
    return `<form class="inline-form lw-row-form" data-draft-guard data-edit="${t.id}" novalidate>
      ${allFields.map(k=>`<label>${labels[k]}${k==='estimate'?'（分钟）':''}${widget(t,k,true)}</label>`).join('')}
      ${block?`<p class="lw-wait">还有 ${block} 项前置任务，仍可提前排期。</p>`:''}
      ${ties.length?`<div class="lw-links">关联反馈 ${ties.map(f=>tag(h(f.title),'feedback:'+f.id,'link cut')).join('')}</div>`:''}
      <div class="row"><div class="inline">${tag(art('note',14)+'详情','task:'+t.id)}
      <span class="inline" data-row-actions>${rowActions(t)}</span></div>
      <div class="inline">${tag('取消','cancel-edit','plain')}${tag('预览修改','row-review','save')}</div></div>
    </form>`;
  }
  function pickBox(id,name,checked,disabled=false){
    return tag(`<span class="box" aria-hidden="true">${!id&&checked===true?art('check',11):checked==='mixed'?'−':''}</span>${id?'':'<span>排期</span>'}`,
      id?'pick:'+id:'pick-all','lw-pick',`${id?'data-pick="'+id+'"':''} role="checkbox" aria-checked="${checked}" aria-label="${h(name)}" title="${h(name)}" ${disabled?'disabled':''}`);
  }
  function paintQueueNumbers(steps){
    if(!steps.length)return;
    // Filtering can hide an earlier selection. Use the same complete list
    // as the planner, including after a drag that did not redraw the grid.
    const order=new Map(steps.map(({id},index)=>[id,index+1]));
    for(const box of desk.querySelectorAll('.lw-pick[data-pick][aria-checked=true]')){
      const id=box.dataset.pick,rank=order.get(id);
      if(!rank)continue;
      const label=`移出排期 · 第 ${rank} 项 · ${taskName(id)}`;
      box.querySelector('.box').textContent=rank;
      box.setAttribute('aria-label',label);box.title=label;
    }
  }
  function grid(){
    const allowed=small.matches?['estimate','time']:compact.matches?['state','estimate','time','due']:options;
    const keys=['title',...allowed.filter(k=>selectedColumns.has(k))],list=gridRows();
    const open=list.filter(isWorking),n=open.filter(t=>queue.has(t.id)).length;
    const header=keys.map(k=>{
      const key=k==='estimate'?'minutes':k,active=sorting.order===key,desc=active&&sorting.desc;
      const label='按'+labels[k]+'排序，点击'+(desc?'恢复原顺序':active?'降序':'升序');
      return tag(labels[k]+(active?art(desc?'down':'up',12):''),'sort:'+key,'cell col-'+k,`aria-label="${label}" title="${label}" aria-pressed="${active}" data-direction="${active?desc?'descending':'ascending':'none'}"`);
    }).join('');
    const tracks=keys.map(k=>k==='title'?'minmax(0,1fr)':'var(--lw-'+k+')').join(' ');
    return `<div class="ledger lw-grid" style="--cols:var(--lw-check) ${tracks} var(--lw-focus)">
      <div class="grid-line labels">${pickBox('','全选或取消当前范围的排期任务',n>0&&n<open.length?'mixed':n>0,!open.length)}${header}<span></span></div>
      <div class="lw-lines" tabindex="0" role="region" aria-label="任务表格，共 ${list.length} 项">
      ${list.map(t=>{
        const selected=queue.has(t.id),expanded=editing===t.id;
        return `<div class="grid-line${selected?' selected':''}${expanded?' lw-expanded':''}${t.done?' completed':''}${drafts.has(t.id)?' lw-dirty':''}" data-task="${t.id}" style="${tone(value(t,'project'))}">
        ${pickBox(t.id,(selected?'移出排期':isWorking(t)?'加入排期':'不可排期')+' · '+taskName(t.id),selected,!selected&&!isWorking(t))}
        ${keys.map(k=>gridCell(t,k)).join('')}${focusButton(t)}</div>${expanded?rowForm(t):''}`;
      }).join('')||empty('当前范围没有任务。')}</div></div>`;
  }
  function columnsDialog(){
    modal('调整显示列',`<form><small>任务名始终可见，窄屏可展开任务查看其他列。</small>
      ${options.map(k=>`<label class="choice"><input type="checkbox" name="${k}" ${selectedColumns.has(k)?'checked':''}>${labels[k]}</label>`).join('')}
      ${formEnd('应用列设置')}</form>`,v=>{
        selectedColumns.clear();for(const k of options)if(v[k])selectedColumns.add(k);
        finish('已调整显示列');
      });
  }
  function mainGrid(){
    if(editing&&!task(editing))editing='';
    const controls=tag(art('calendar',14)+'批量排期','multi','link lw-start',`aria-pressed="${showBatch||queue.size>0}"`)+ic('settings','调整显示列','cols');
    return `${filters(controls)}${grid()}
      <div class="row foot lw-foot"><small>${s.view==='open'||s.view==='done'?md(s.day)+' · ':''}${rows().length} 项 <span data-lw-progress aria-live="polite"></span></small>
        <div class="inline">${pill('revert','撤销上次排期','lw-revert',undo?'':'hidden')+tag(art('plus',14)+'添加任务','add')}</div>
      </div><div class="lw-dock"></div>${projects()}`;
  }
  function selector(step){
    const {id,item,source}=step,slots=allSlots(id);
    if(!slots.length&&!item.slot)return '';
    const options=[['','新增时段'],...slots.map(slot=>[slot.id,'移动 '+md(slot.date)+' '+span(slot)])];
    if(item.slot==='?'||item.slot&&!source)options.unshift([item.slot,'选择原时段']);
    return `<select class="lw-source" data-source="${id}" aria-label="原时段 · ${h(taskName(id))}">${choices(options,item.slot)}</select>`;
  }
  function scheduleRows(calc){
    return calc.steps.map((step,index)=>{
      const {id,item,base,start,end,length,fallback,issues}=step,name=taskName(id);
      const title=`${index+1}. ${name}`;
      return `<li class="lw-step" data-step="${id}">
        <div class="lw-step-top">
          ${tag(`<span>${index+1}</span>`,'step-focus:'+id,'lw-grip move-grip',`draggable="true" aria-label="${h(title)}，拖动或按 Alt 加方向键调整顺序" title="拖动或按 Alt 加方向键调整顺序"`)}
          ${pill('locate:'+id,h(name),'lw-name cut',`title="定位「${h(name)}」"`)}
          ${glyph('earlier:'+id,'上移 '+name,'up',index===0?'disabled':'')}
          ${glyph('later:'+id,'下移 '+name,'down',index===calc.steps.length-1?'disabled':'')}
          ${glyph('omit:'+id,'移出排期 '+name,'plus','data-cross')}
        </div>
        <div class="lw-step-time">
          <b data-span>${plan.from&&end<=1440?clock(start)+'–'+clock(end):'—'}</b>
          <label title="只调整这次时段长度">${fallback?'待估，本次':'本次'}<input data-duration="${id}" inputmode="numeric" type="number" min="1" max="1440" value="${h(item.duration??length)}" aria-label="本次分钟 · ${h(name)}">分</label>
          ${item.duration!==null?glyph('auto:'+id,'恢复自动时长 '+(base||30)+' 分钟','repeat'):''}
        </div>${selector(step)}
        <p class="lw-issue" data-issues>${h(issues.join('，'))}</p></li>`;
    }).join('');
  }
  function changes(calc){
    return calc.edits.map(({id,key,value:v,original})=>{
      const label=taskName(id)+' · '+labels[key],before=display(key,original),after=display(key,v);
      return `<div class="lw-diff"><span class="cut" title="${h(label)}">${h(label)}</span>
        <span title="${h(before)} → ${h(after)}"><del class="cut">${h(before)}</del> → <b class="cut">${h(after)}</b></span>
        ${glyph('restore:'+id+':'+key,'恢复 '+label,'repeat')}</div>`;
    }).join('');
  }
  function finishTime({steps,finishAt}){
    return plan.from&&finishAt<=1440&&steps.every(s=>Number.isInteger(s.length)&&s.length>0)?clock(finishAt):'';
  }
  function previewName({affected},fallback='预览变化'){
    return affected.size>1||affected.size&&editing&&!affected.has(editing)?`预览全部 ${affected.size} 行`:fallback;
  }
  function totals(calc){
    const {total,finishAt,over,steps}=calc;
    const pause=Math.max(0,steps.length-1)*Number(plan.gap);
    const free=plan.until?(mins(plan.until)||1440)-finishAt:null;
    return `<div class="lw-result${over?' over':''}"><span>预计结束<b>${finishTime(calc)||'—'}</b></span>
      <span>${over?'超出 '+over+' 分钟':free===null?'共 '+(total+pause)+' 分钟':free?'余 '+free+' 分钟':'刚好排满'}<small>任务 ${total} 分 · 间隔 ${pause} 分</small></span></div>`;
  }
  function mobileAgenda(){
    if(!plan.date||agendaDay()!==plan.date)return '';
    const slots=daySlots(d,plan.date).sort((a,b)=>a.start.localeCompare(b.start));
    return `<summary>${md(plan.date)} 日程 · ${slots.length} 段</summary>${slots.map(b=>
      `<div><time>${h(span(b))}</time><span class="cut">${h(b.title)}</span></div>`).join('')||'<div>当天没有定时安排。</div>'}`;
  }
  function content(calc){
    const {steps,edits}=calc;
    return `<div class="lw-head"><h2>${steps.length||showBatch?'本次排期':'待保存的修改'}${steps.length?`<small>${steps.length} 项</small>`:''}</h2>
      <div class="inline">${steps.length?pill('empty-queue','清空排期'):''}</div></div>
      ${steps.length?`<div class="lw-when">
         <label>安排日期<input type="date" data-plan-field="date" min="1900-01-01" max="2199-12-31" value="${h(plan.date)}"></label>
         <label>间隔<select data-plan-field="gap">${choices([[0,'连续'],[5,'5 分钟'],[10,'10 分钟'],[15,'15 分钟']],plan.gap)}</select></label>
         <label>开始<input type="time" data-plan-field="from" value="${h(plan.from)}"></label>
         <label>最晚结束（可选）<input type="time" data-plan-field="until" value="${h(plan.until)}"></label>
      </div>
      <div data-total aria-live="polite">${totals(calc)}</div>
      <ol class="lw-steps" aria-label="执行顺序">${scheduleRows(calc)}</ol>
      ${small.matches?`<details class="lw-mobile-agenda">${mobileAgenda()}</details>`:''}`:showBatch?'<p class="lw-help">按勾选顺序排期。完成任务请修改状态。</p>':''}
      ${edits.length?`<div class="lw-changes">${steps.length?'<h3>待保存的修改</h3>':''}${changes(calc)}</div>`:''}
      ${steps.length&&!calendarChecked()?'<small class="lw-check">仅检查本机时段</small>':''}
      <div class="lw-flags" data-flags role="status">${flags(calc)}</div>
      <div class="lw-actions">
        ${pill('clear-work','取消','plain')}${staleRows().length?pill('reconsider','重新核对'):lastEdit()?pill('undo-field','撤销上一步'):''}
        ${pending()?pill('review',previewName(calc),'save'):''}
        ${pill('queue-back','返回表格','lw-return')}
      </div>`;
  }
  function flags(calc){
    const conflicts=calc.steps.filter(x=>x.issues.length).length;
    const reason=calc.warnings.find(msg=>!msg.startsWith('超出最晚结束时间'));
    return h(notice||reason||(conflicts>1?`${conflicts} 项需调整`:!calc.changed&&queue.size?'安排未改变':''));
  }
  function context(){
    return '<section class="lw-plan" aria-label="修改与排期" hidden></section>';
  }
  function refreshPlan(calc=calculate()){
    const box=desk.querySelector('.lw-plan');
    if(!box)return;
    const top=box.querySelector('.lw-steps')?.scrollTop||0;
    box.hidden=!pending()&&!showBatch;
    if(box.hidden)drawer=false;
    document.documentElement.classList.toggle('lw-drawer',drawer&&small.matches);
    box.innerHTML=box.hidden?'':content(calc);
    if(top&&box.querySelector('.lw-steps'))box.querySelector('.lw-steps').scrollTop=top;
    paintQueueNumbers(calc.steps);
    const rowPreview=desk.querySelector('[data-cmd=row-review]');
    if(rowPreview)rowPreview.textContent=previewName(calc,'预览修改');
    updateDock(calc);
  }
  function updateDock(calc){
    const status=desk.querySelector('[data-lw-progress]'),dock=desk.querySelector('.lw-dock');
    const date=plan.date,year=date.slice(0,4),end=finishTime(calc);
    const target=date?(year===d.today.slice(0,4)?'':year+'年')+dateText(date):'待选日期';
    const summary=queue.size?`${target} · ${queue.size} 项 · ${end?end+' 结束':'结束待定'}`:'';
    const edits=drafts.size?`${drafts.size} 行有修改`:'';
    if(status)status.textContent=[summary&&'排期 '+summary,edits].filter(Boolean).join(' · ');
    if(!dock)return;
    dock.hidden=!pending()&&!showBatch;
    const subtitle=summary||edits||'请选择任务';
    dock.innerHTML=`<span>${subtitle}</span>${pill('queue-open',queue.size||showBatch?'查看排期':'查看修改','save')}`;
  }
  // Updating timing should never detach a focused number or date field.
  function refreshTimes(){
    const calc=calculate(),box=desk.querySelector('.lw-plan');
    box.querySelector('[data-total]').innerHTML=totals(calc);
    for(const step of calc.steps){
      const line=box.querySelector(`[data-step="${step.id}"]`);
      line.querySelector('[data-span]').textContent=plan.from&&step.end<=1440?clock(step.start)+'–'+clock(step.end):'—';
      line.querySelector('[data-issues]').textContent=step.issues.join('，');
    }
    box.querySelector('[data-flags]').textContent=flags(calc);
    box.querySelector('.lw-check')?.remove();
    if(!calendarChecked())box.querySelector('[data-flags]').insertAdjacentHTML('beforebegin','<small class="lw-check">仅检查本机时段</small>');
    updateDock(calc);
  }


  function review(){
    if(!pending())return tell('请先修改单元格或勾选任务。');
    const calc=calculate(),{steps,edits,errors,warnings}=calc;
    const schedule=steps.map(x=>{
      const before=x.source?dateLabel(x.source.date)+' '+span(x.source):'新增';
      const interval=x.end<=1440&&plan.from?clock(x.start)+'–'+clock(x.end):'时间无效';
      const estimate=x.t&&value(x.t,'estimate');
      const total=estimate?'任务预估 '+h(estimate)+' 分':prior(x.id,'estimate')?'任务预估将清空':'待估，不改预估';
      return `<li><div><b>${h(taskName(x.id))}</b><small>${h(before)} → ${interval} · 本次 ${x.length||'—'} 分 · ${total}</small></div>
      <p class="lw-issue">${h(x.issues.join('，'))}</p></li>`;
    }).join('');
    const changes=edits.map(x=>`<li><b>${h(taskName(x.id))}</b>
      <small>${labels[x.key]}　${h(display(x.key,x.original))} → ${h(display(x.key,x.value))}</small>
      ${x.key==='project'||x.key==='state'&&!prior(x.id,'project')?projectImpact(task(x.id)):''}</li>`).join('');
    modal(previewName(calc),`<form class="lw-review">
      <strong>${h(calc.summary||'没有需要保存的变化')}</strong>
      ${changes?`<ul>${changes}</ul>`:''}
      ${schedule?`<h3>${h(plan.date)} · 间隔 ${plan.gap} 分钟</h3><ol>${schedule}</ol>${totals(calc)}
        <small>${calendarChecked()?'已检查日历忙时':'仅检查本机时段'}。排期不改日计划和截止日。</small>`:''}
      <div class="lw-warning" role="alert">${warnings.map(x=>h(x)).join('<br>')}</div>
      <footer>${tag('返回修改','close','plain')}<button type="submit" class="save" ${!calc.changed||errors.length?'disabled':''}>确认保存</button></footer>
    </form>`,(_,form)=>submit(form,calc),true);
  }
  function writeField(t,key,v){
    if(key==='project')t.projectId=v;
    else if(key==='estimate'){
      t.estimate=Number(v||0);
      if(!d.live&&!t.time)t.minutes=t.estimate;
    }else if(key==='priority')t.priority=Number(v||0);
    else if(key==='state'){
      t.state=v;t.done=v==='完成';
      t.completedOn=t.done?d.today:'';
      stopTaskFocus(d,t);
    }else t[key]=key==='title'?v.trim():v;
  }
  function markSaving(form,label){
    saving=true;
    const submit=form.querySelector('[type=submit]');
    submit.disabled=true;submit.textContent=label;
    panel.querySelectorAll('button[data-cmd=close]').forEach(b=>b.disabled=true);
    panel.addEventListener('cancel',prevent);
    function prevent(event){event.preventDefault()}
    return ()=>{
      saving=false;panel.removeEventListener('cancel',prevent);
      panel.querySelectorAll('button[data-cmd=close]').forEach(b=>b.disabled=false);
    };
  }
  // The preview form is temporary. Identify a retry by the fields and
  // original bookings it still saves, independent of order or edited values.
  let failedPreview=null;
  function writeKeys({edits,steps}){
    const keys=new Set(edits.map(({id,key})=>`field:${id}:${key}`));
    for(const {id,source,moved} of steps)if(!source||moved)keys.add(`slot:${id}:${source?.id||'new'}`);
    return keys;
  }
  const isRetry=keys=>failedPreview?.keys.every(key=>keys.has(key));
  async function submit(form,calc){
    if(saving||!calc.changed||calc.errors.length)return;
    // While the panel is open, the write bridge may know a newer revision
    // than this frame. Close the snapshot without touching either record.
    const targets=new Set([...queue.keys(),...drafts.keys()]);
    const changedProject=calc.edits.flatMap(edit=>edit.projects).find(liveProjectChanged);
    if(changedProject||[...targets].some(id=>revisionChanged(id,task(id)?.rev))||
      d.slots.some(b=>queue.has(b.taskId)&&!b.google&&!b.readOnly&&revisionChanged(b.id,b.rev))){
      editing='';opened=null;
      const subject=!changedProject?'关联任务或时段':pathChanged(changedProject)?'项目名称或所属路径':'项目或下一步';
      notice=subject+'已变化，请重新核对。草稿仍保留。';
      finish('');await d.live?.flush();d.live?.refreshProjection?.();return;
    }
    const next=calculate();
    if(next.errors.length||next.stopTimer!==calc.stopTimer||JSON.stringify(next.edits)!==JSON.stringify(calc.edits)){
      form.querySelector('.lw-warning').textContent='任务、时段或计时状态已改变，请返回表格重新查看。';
      form.querySelector('[type=submit]').disabled=true;return;
    }
    const keys=writeKeys(next),owner=isRetry(keys)?failedPreview.owner:{};
    const release=markSaving(form,'正在保存');
    const history=[];
    let ok=false;
    try{
      for(const edit of calc.edits)writeField(task(edit.id),edit.key,edit.value);
      for(const step of next.steps){
        if(step.source&&!step.moved)continue;
        const old=step.source?{date:step.source.date,time:step.source.start,minutes:mins(step.source.end)-mins(step.source.start)}:null;
        const originalDay=step.t.date;
        // The offline lab supplies only minutes, which assign() reuses for
        // the selected block. Keep its estimate independent of this booking.
        if(!d.live)step.t.estimate??=step.t.minutes||0;
        const slot=assign(step.t,plan.date,clock(step.start),step.length,step.source??null);
        // The saved slot is version 1 on creation and advances once per move.
        // A later edit back to the same time must not reactivate this undo.
        history.push({id:step.id,slotId:slot.id,rev:(step.source?.rev??0)+1,date:plan.date,start:slot.start,end:slot.end,old,originalDay});
      }
      d.sync();ok=await saveChanges(owner);
    }catch(error){notice=error.message}
    finally{release()}
    if(!ok){
      failedPreview={keys:[...keys],owner};
      notice=notice||'没有确认保存。草稿已保留，请检查最新记录后重新预览。';
      finish('');return;
    }
    const summary=calc.summary,id=next.steps[0]?.id||lastChange;
    undo=history.length?{history}:null;
    if(history.length){s.day=plan.date;s.view='open';s.selected=id}
    resetWorkspace();
    finish('已保存，'+summary);
    if(id)column(id,'title')?.focus({preventScroll:true});
  }
  function undoBookings(){
    if(!undo||saving)return;
    const targets=undo.history;
    const lookup=x=>allSlots(x.id).find(b=>b.id===x.slotId);
    const check=()=>{
      const moved=targets.map(lookup);
      for(const row of targets){
        const b=lookup(row),old=row.old;
        if(!b||revisionChanged(row.slotId,row.rev)||b.date!==row.date||b.start!==row.start||b.end!==row.end)
          return '已有时段被改动，未撤销本批。';
        if(old){
          if(!canWork(task(row.id)))return '有任务已结束，无法恢复原时段。未撤销本批。';
          const hit=conflict(old.date,old.time,old.minutes,[],moved);
          if(hit)return '原位置不可用，未撤销本批。'+hit;
        }
      }
      return '';
    };
    const message=check();
    modal('撤销上次排期',`<form class="lw-review"><p>仅恢复或移除下列时段。任务的预估、标题和其他修改都保留。</p>
      <ol>${targets.map(row=>`<li>${h(taskName(row.id))}<small>${md(row.date)} ${row.start} → ${row.old?md(row.old.date)+' '+row.old.time:'移除新增时段'}</small></li>`).join('')}</ol>
      <div class="lw-warning" role="alert">${h(message)}</div>
      <footer>${tag('取消','close','plain')}<button type="submit" class="save" ${message?'disabled':''}>确认撤销</button></footer></form>`,
      async(_,form)=>{
        if(saving)return;
        const issue=check();
        if(issue){
          form.querySelector('.lw-warning').textContent=issue;
          form.querySelector('[type=submit]').disabled=true;return;
        }
        const release=markSaving(form,'正在撤销');
        let ok=false;
        try{
          for(const row of targets){
            const t=task(row.id);
            assign(t,row.old?.date||row.originalDay||row.date,row.old?.time||'',row.old?.minutes??t.estimate??0,lookup(row));
          }
          d.sync();ok=await saveChanges(targets);
        }finally{release()}
        if(ok)undo=null;
        finish(ok?'已撤销本批排期':'时段已变化，请重新检查。');
      },true);
  }
  function resetWorkspace(){
    failedPreview=null;
    queue.clear();drafts.clear();history.length=0;opened=null;editing='';anchor='';active=null;
    showBatch=drawer=false;
    plan.date='';plan.until='';notice='';lastChange='';
  }
  function closeExpanded(cancel=false){
    if(!editing)return;
    const id=editing;
    if(cancel&&drafts.has(id)&&JSON.stringify(opened)!==JSON.stringify(drafts.get(id))){
      if(!confirmDiscard('放弃本次展开后修改的内容吗？此前的草稿会保留。'))return;
      const snapshot=opened;discardTask(id);
      if(snapshot&&Object.keys(snapshot).length)drafts.set(id,snapshot);
    }
    editing='';opened=null;redraw();column(id,'title')?.focus({preventScroll:true});
  }
  function openRow(id,event){
    if(editing===id)return closeExpanded(true);
    const pointer=event.detail>0,top=column(id,'title').getBoundingClientRect().top;
    editing=s.selected=id;opened=structuredClone(drafts.get(id)||{});
    redraw();
    const title=column(id,'title'),field=desk.querySelector('.lw-row-form')?.elements.title;
    if(!title||!field)return;
    if(!pointer){
      field.focus({preventScroll:true});
      field.scrollIntoView({block:'nearest',inline:'nearest'});
      return;
    }
    // Leave the pointer over the same title, even when a different editor
    // above it just collapsed. Opening a tall form must not move a select
    // underneath the user's second tap or raise the touch keyboard.
    const list=title.closest('.lw-lines'),offset=()=>title.getBoundingClientRect().top-top;
    list.scrollTop+=offset();
    if(Math.abs(offset())>=1)window.scrollBy(0,offset());
    const first=field.getBoundingClientRect(),clip=list.getBoundingClientRect();
    const visible=first.top>=Math.max(0,clip.top)&&first.bottom<=Math.min(innerHeight,clip.bottom);
    (visible&&event.pointerType!=='touch'?field:title).focus({preventScroll:true});
  }
  function completeCell(cancel=false){
    if(!active)return;
    const {id,key,field,entry}=active;
    active=null;
    const t=task(id);
    if(!t||!field.isConnected)return;
    if(cancel){
      putDraft(t,key,entry);
      if(field.lwToken&&history.at(-1)?.session===field.lwToken)history.pop();
      refreshPlan();
    }
    field.closest('.lw-editing')?.replaceWith(cellNode(t,key));
    paintDraft(t,key);
  }
  function cellNode(t,key){
    const fragment=document.createElement('template');
    fragment.innerHTML=gridCell(t,key);
    return fragment.content.firstElementChild;
  }
  function paintDraft(t,key){
    const line=byId(t.id);
    if(!line)return;
    line.classList.toggle('lw-dirty',drafts.has(t.id));
    const old=column(t.id,key);
    if(old?.matches('button'))old.replaceWith(cellNode(t,key));
    if(key==='project'){
      line.style.cssText=tone(value(t,key));
      if(!column(t.id,'project'))column(t.id,'title')?.replaceWith(cellNode(t,'title'));
    }
    if(key==='state'){
      const selected=queue.has(t.id),box=line.querySelector('[data-pick]');
      box.disabled=!selected&&!isWorking(t);
      box.title=(selected?'移出排期':isWorking(t)?'加入排期':'不可排期')+' · '+taskName(t.id);
      box.setAttribute('aria-label',box.title);
      const open=displayedTasks(),picked=open.filter(r=>queue.has(r.id)).length;
      const all=desk.querySelector('.lw-grid .labels .lw-pick');
      all.disabled=!open.length;
      all.setAttribute('aria-checked',picked&&picked<open.length?'mixed':String(picked>0));
      all.querySelector('.box').innerHTML=!picked?'':picked<open.length?'−':art('check',11);
      for(const k of ['time','due'])column(t.id,k)?.replaceWith(cellNode(t,k));
    }
    const form=desk.querySelector('.lw-row-form');
    if(form?.dataset.edit!==t.id)return;
    if(document.activeElement!==form.elements[key])form.elements[key].value=value(t,key);
    if(key==='project'||key==='state')form.querySelector('[data-row-actions]').innerHTML=rowActions(t);
  }
  function editCell(id,key,showPicker=true){
    if(active)completeCell();
    const t=task(id),old=column(id,key);
    if(!old||!t)return;
    const wrapper=document.createElement('span');
    wrapper.className='cell col-'+key+' lw-editing';wrapper.dataset.prop=key;
    wrapper.innerHTML=widget(t,key);
    const field=wrapper.firstElementChild;
    active={id,key,field,entry:prior(id,key)};
    old.replaceWith(wrapper);
    field.focus({preventScroll:true});field.scrollIntoView({block:'nearest',inline:'nearest'});
    if(field.type==='text')field.select();
    else if(showPicker&&field.showPicker&&navigator.userActivation?.isActive){
      try{field.showPicker()}catch{}
    }
  }
  function nextCell(back,vertical){
    const {id,key}=active;
    const field=column(id,key),direction=back?-1:1;
    const items=[...desk.querySelectorAll('.lw-lines [data-prop]')].filter(el=>el.offsetWidth&&!el.disabled&&
      !['title','time'].includes(el.dataset.prop)&&(!vertical||el.dataset.prop===key));
    const target=items[items.indexOf(field)+direction],taskId=target?.closest('[data-task]')?.dataset.task;
    completeCell();
    if(taskId)editCell(taskId,target.dataset.prop,false);
    else column(id,key)?.focus({preventScroll:true});
  }
  function updateField(field){
    const t=task(field.dataset.editTask),k=field.name;
    if(!t)return;
    const previous=prior(t.id,k),recent=history.at(-1);
    field.lwToken??=Symbol();
    const before=recent?.session===field.lwToken?history.pop().before:previous;
    setDraft(t,k,field.value,field.validity.badInput);
    const count=history.length;
    remember(t.id,k,before);
    if(history.length>count)history.at(-1).session=field.lwToken;
    field.setAttribute('aria-invalid',String(!!describe(t,k,field.value)||field.validity.badInput));
    paintDraft(t,k);refreshPlan();
  }


  let scroll=0,planScroll=0;
  function setDrawer(on){
    // A landscape phone may briefly fit both panes. Keep the user's choice
    // of pane so returning to portrait also restores the same edit.
    drawer=on;
    const shown=drawer&&small.matches;
    document.documentElement.classList.toggle('lw-drawer',shown);
    const box=desk.querySelector('.lw-plan');if(!box)return;
    if(shown){box.setAttribute('role','dialog');box.setAttribute('aria-modal','true')}
    else{box.removeAttribute('role');box.removeAttribute('aria-modal')}
    for(const el of desk.querySelectorAll('.bar,.head,.week,.primary-pane,.right > :not(.lw-plan)'))el.inert=shown;
  }
  // A second tap can land on a different control when the phone drawer
  // covers the grid. Guard only changes to this draft at the opening point.
  let queuePress=null;
  const queueChanges=new Set(['empty-queue','clear-work','omit','earlier','later','auto','restore','undo-field']);
  desk.addEventListener('click',e=>{
    const first=queuePress;
    if(!first)return;
    const button=e.target.closest('.lw-plan button[data-cmd]');
    if(!button||!drawer||!e.detail||e.pointerType!==first.type||performance.now()-first.at>500||
       Math.hypot(e.clientX-first.x,e.clientY-first.y)>(first.type==='touch'?8:5)||
       !queueChanges.has(button.dataset.cmd.split(':')[0])){
      queuePress=null;return;
    }
    e.preventDefault();e.stopPropagation();
  },true);
  function openQueue(event){
    refreshPlan();setDrawer(small.matches);
    const box=desk.querySelector('.lw-plan');
    (drawer?box.querySelector('[data-cmd=queue-back]'):box.querySelector('input')||box.querySelector('button'))?.focus({preventScroll:true});
    if(!drawer)box.scrollIntoView({block:'nearest'});
    queuePress=drawer&&event.detail?{x:event.clientX,y:event.clientY,type:event.pointerType,at:performance.now()}:null;
  }
  function backToTable(){
    setDrawer(false);
    desk.querySelector('[data-cmd=queue-open]')?.focus({preventScroll:true});
  }
  function showRecord(id){
    if(!rows().includes(task(id)))s.view='all';
    setDrawer(false);redraw();
    const target=column(id,'title');
    target?.focus({preventScroll:true});target?.scrollIntoView({block:'nearest'});
  }
  function handleInput(event){
    const el=event.target;
    if(el.matches('[data-edit-task]'))return updateField(el);
    if(el.dataset.planField){
      plan[el.dataset.planField]=el.value;notice='';refreshTimes();
      if(el.dataset.planField==='date'){
        const mobile=desk.querySelector('.lw-mobile-agenda');
        if(mobile)mobile.innerHTML=mobileAgenda();
        refreshAgenda();
      }
      return;
    }
    if(el.dataset.duration){
      const item=queue.get(el.dataset.duration);
      if(!item)return;
      item.duration=el.value;notice='';refreshTimes();return;
    }
    if(el.dataset.source){
      const id=el.dataset.source,item=queue.get(id),slot=allSlots(id).find(b=>b.id===el.value);
      if(!item)return;
      item.slot=el.value;item.source=stamp(slot);item.duration=null;
      notice='';refreshPlan();desk.querySelector(`[data-source="${id}"]`)?.focus({preventScroll:true});
    }
  }
  desk.addEventListener('input',handleInput);
  desk.addEventListener('change',event=>{
    const el=event.target;
    if(el.matches('[data-cell-editor]')&&el.tagName==='SELECT'){
      const {id,key}=active||{};completeCell();
      if(id)column(id,key)?.focus({preventScroll:true});
    }
    if(el.matches('[data-duration]')){
      const step=el.closest('[data-step]'),line=step.querySelector('.lw-step-time');
      if(!line.querySelector('button'))line.insertAdjacentHTML('beforeend',glyph('auto:'+el.dataset.duration,'恢复自动时长','repeat'));
    }
  });
  desk.addEventListener('focusout',event=>{
    if(active?.field===event.target)completeCell();
  });
  desk.addEventListener('scroll',event=>{
    if(event.target.matches?.('.lw-lines'))scroll=event.target.scrollTop;
    if(event.target.matches?.('.lw-steps'))planScroll=event.target.scrollTop;
  },true);
  let dropRow=null;
  function clearDrop(){
    dropRow?.classList.remove('lw-target');dropRow=null;dragging='';
  }
  bindPointerDrag(desk,{
    selector:'.lw-grip',
    start(button){
      clearDrop();dragging=button.closest('[data-step]').dataset.step;
      return queue.has(dragging);
    },
    over(target){
      const row=target.closest('[data-step]');
      if(row!==dropRow)dropRow?.classList.remove('lw-target');
      dropRow=row;
      if(!row||row.dataset.step===dragging)return false;
      row.classList.add('lw-target');return true;
    },
    commit(){
      const ids=[...queue.keys()],id=dragging,from=ids.indexOf(id),to=ids.indexOf(dropRow?.dataset.step);
      clearDrop();
      if(from>=0&&to>=0)move(id,to-from);
    },
    finish:clearDrop
  });
  desk.addEventListener('contextmenu',e=>{if(e.target.closest('.lw-grip'))e.preventDefault()});
  small.addEventListener('change',()=>redraw());
  compact.addEventListener('change',()=>redraw());
  function readyGrid(){
    sizeProjects();active=null;
    const list=desk.querySelector('.lw-lines');
    if(list)list.scrollTop=scroll;
    const sheet=desk.querySelector('.lw-row-form');
    if(sheet)sheet.onsubmit=e=>{e.preventDefault();review()};
    for(const option of desk.querySelectorAll('[data-desk-sort] option')){
      if(option.value.startsWith('minutes'))option.textContent=option.textContent.replace('时长','预估');
      if(option.value.startsWith('time'))option.textContent=option.textContent.replace('开始时间','已排时段');
    }
    const calc=calculate();
    // A cancelled row or removed booking must not pass its notice on to a
    // fresh draft. Clearing an input while retyping it is not a row exit.
    if(failedPreview&&!isRetry(writeKeys(calc)))failedPreview=null;
    refreshPlan(calc);setDrawer(drawer);
    const steps=desk.querySelector('.lw-steps');if(steps)steps.scrollTop=planScroll;
  }
  function keyboard(e){
    // The pointer handler already consumed Escape to cancel its drag.
    if(e.defaultPrevented)return;
    const field=e.target.closest('[data-cell-editor]');
    if(field&&active){
      if(e.key==='Escape'){
        e.preventDefault();const {id,key}=active;completeCell(true);
        column(id,key)?.focus({preventScroll:true});
      }else if(e.key==='Enter'||e.key==='Tab'){
        e.preventDefault();nextCell(e.shiftKey,e.key==='Enter');
      }
      return;
    }
    if(e.key==='Escape'){
      if(drawer&&small.matches)return backToTable();
      if(editing)return closeExpanded(true);
      if(showBatch&&!pending()){showBatch=false;redraw()}
      return;
    }
    if(e.target.matches('input,select,textarea'))return;
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!e.shiftKey&&lastEdit()){
      e.preventDefault();return undoField();
    }
    const grip=e.target.closest('.lw-grip');
    if(grip&&e.altKey&&['ArrowUp','ArrowDown'].includes(e.key)){
      e.preventDefault();return move(grip.closest('[data-step]').dataset.step,e.key==='ArrowUp'?-1:1);
    }
    const cell=e.target.closest('.lw-lines [data-prop]');
    if(!cell||e.altKey||!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key))return;
    const vertical=e.key==='ArrowUp'||e.key==='ArrowDown';
    const targets=[...(vertical?desk:cell.closest('[data-task]')).querySelectorAll('.lw-lines [data-prop]')]
      .filter(el=>el.offsetWidth&&!el.disabled&&(!vertical||el.dataset.prop===cell.dataset.prop));
    const next=targets[targets.indexOf(cell)+(['ArrowUp','ArrowLeft'].includes(e.key)?-1:1)];
    if(next){e.preventDefault();next.focus()}
  }
  function action(cmd,id,el,e){
    if(saving)return;
    if(cmd==='open-row')return openRow(id,e);
    if(cmd==='cancel-edit')return closeExpanded(true);
    if(cmd==='edit-cell')return editCell(id,el.dataset.prop);
    if(cmd==='cols')return columnsDialog();
    if(cmd==='multi')showBatch=true;
    if(cmd==='queue-open'||cmd==='multi')return openQueue(e);
    if(cmd==='queue-back')return backToTable();
    if(cmd==='review'||cmd==='row-review')return review();
    if(cmd==='reconsider')return reconsider();
    if(cmd==='locate'||cmd==='step-focus')return showRecord(id);
    if(cmd==='schedule-task'){
      if(isWorking(task(id)))add(task(id));
      redraw();openQueue(e);return;
    }
    if(cmd==='earlier'||cmd==='later')return move(id,cmd==='earlier'?-1:1);
    if(cmd==='auto'){queue.get(id).duration=null;refreshPlan();return}
    if(cmd==='revert')return undoBookings();
    if(cmd==='undo-field')return undoField();
    if(cmd==='clear-work'){
      if(pending()&&!confirmDiscard('放弃本批未保存的修改和排期吗？'))return;
      resetWorkspace();redraw();return;
    }
    if(cmd==='restore'){
      const [ref,key]=id.split(':'),t=task(ref),before=prior(ref,key);
      if(!t){discardTask(ref);redraw();return}
      const patch=drafts.get(ref);
      delete patch[key];if(!Object.keys(patch).length)drafts.delete(ref);
      if(before.original===read(t,key))remember(ref,key,before);
      notice='';redraw();return;
    }
    if(cmd==='empty-queue'){
      if(!confirmDiscard('清空本次排期吗？单元格的修改会保留。'))return;
      queue.clear();plan.date='';showBatch=false;notice='';
    }
    if(cmd==='pick'||cmd==='omit')pick(id,e);
    if(cmd==='pick-all'){
      const rows=displayedTasks(),all=rows.every(t=>queue.has(t.id));
      for(const t of rows)if(all)queue.delete(t.id);else add(t);
      if(!queue.size)showBatch=false;
    }
    if(cmd==='sort'){chooseOrder(id);scroll=0;anchor=''}
    if(cmd==='project-sort'){
      if(projectKey!==id){projectKey=id;projectDirection=1}
      else if(projectDirection===1)projectDirection=-1;
      else resetProjectSort();
      desk.querySelector('[data-overview-list="projects"]').scrollTop=0;
    }
    if(cmd==='more')showAll=!showAll;
    if(!pending()&&!showBatch)drawer=false;
    redraw(el.dataset.cmd);
  }
  return {
    name:'任务表格',main:mainGrid,context,agendaDay,ready:readyGrid,action,key:keyboard,resetProjectSort,
    locked:()=>!!(pending()||editing||active),sorted(){anchor='';scroll=0},
    reset(){editing='';opened=null;anchor='';scroll=0;drawer=false},
    reveal(){editing='';opened=null;scroll=0},
    menu(){return tag(art('settings',15)+'调整显示列','cols')+tag(art('calendar',15)+'批量排期','multi')+tag(art('search',15)+'搜索任务与资料','search')},
    beforeUpdate(t,v,form){
      return !panel.contains(form)||!drafts.has(t.id)||
        confirmDiscard('保存详情会放弃这项任务的表格草稿。继续保存吗？');
    },
    afterUpdate(t,form){
      // Keep both editors intact if the detail save fails after confirmation.
      if(panel.contains(form)&&drafts.has(t.id))discardTask(t.id);
    },
    beforeStage(t,label){
      const patch=prior(t.id,'state');
      return !patch||patch.value===label||confirmDiscard('这将替换本行未保存的状态，继续吗？');
    },
    toggled(t){
      const patch=drafts.get(t.id);if(patch){delete patch.state;if(!Object.keys(patch).length)drafts.delete(t.id)}
      if(editing===t.id&&!rows().includes(t))editing='';
    }
  };
}
setup(ledger());
