import {I,fmt,h,option,week} from './ui.js';
import {autoModel,localChoice} from './model-routing.js';
import {readCalendar} from './google-calendar.js';
import {calendarModel,calendarSlotCommands,plannerContext} from './planner.js';
import {planningOptions,validatePlanningOption} from './planning-options.js';
import {workspaceMinute} from './task-scope.js';

const clock=n=>[Math.floor(n/60),n%60].map(v=>String(v).padStart(2,'0')).join(':');
const toMinute=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
const period=p=>p.time+'–'+clock(toMinute(p.time)+p.minutes);
const dateLabel=day=>week(day)+' '+Number(day.slice(5,7))+'/'+Number(day.slice(8,10));
const labelFor=t=>t.kind==='project'?'项目截止':'任务截止';

function dialog(m){
  const {first,last}=m.capacity;
  return `<section data-pa aria-label="选择时间方案">
    <div class="pa-scope"><span>${first===last?fmt(first)+' · '+week(first):fmt(first)+' 至 '+fmt(last)}</span>
      <span>可用 ${clock(m.window.start)}–${clock(m.window.end)}</span></div>
    <div class="pa-top">
      <label>查找任务<input data-pa-search type="search" placeholder="任务或项目" maxlength="120"></label>
      <label>安排哪一项<select data-pa-task></select></label>
    </div>
    <div class="pa-params">
      <label>安排方式<select data-pa-source></select></label>
      <label>时长（分）<input data-pa-minutes type="number" min="1" max="5760" step="1" inputmode="numeric"></label>
      <label class="pa-split"><input type="checkbox" data-pa-split checked>允许分段</label>
    </div>
    <div data-pa-details></div>
    <div class="pa-ai">
      <div class="pa-prompt">
        <label>时间偏好<input type="text" data-pa-preference placeholder="例如，希望下午有一段连续时间" maxlength="180"></label>
        <label>本机模型<select data-pa-model disabled><option>正在检查…</option></select></label>
        <button type="button" class="btn outline" data-pa-ask disabled>${I('ai',16)}请 AI 推荐</button>
      </div>
      <div data-pa-reason role="status"></div>
    </div>
    <div class="pa-head"><strong data-pa-count></strong><span data-pa-busy></span></div>
    <div data-pa-options role="group" aria-label="时间方案"></div>
    <div class="pa-confirm" data-pa-confirm aria-live="polite"></div>
  </section>`;
}

function rowsFor(candidates,deadline){
  return candidates.map(({parts,load},j)=>{
    const late=deadline&&parts.at(-1).day>deadline.due;
    const lines=parts.map(p=>`<span data-pa-part data-day="${p.day}" data-time="${p.time}" data-minutes="${p.minutes}">
      <span>${dateLabel(p.day)}</span><strong>${period(p)}</strong><span>${p.minutes} 分</span>
    </span>`).join('');
    return `<button class="pa-choice" data-pa-choice="${j}" type="button">
      <span class="pa-parts">${lines}</span>
      <span class="pa-sub">${parts.length>1?'分 '+parts.length+' 段':'连续'} · ${parts[0].day===parts.at(-1).day?'当天':'所选日期共'}已排 ${load} 分
        ${late?`<em>超过${labelFor(deadline)}日</em>`:''}
        <span data-pa-rank></span></span>
    </button>`;
  }).join('');
}

// The browser owns the schedule. A recommendation can select only one
// previously computed option, never a new date, command, or target.
export function openPlanningAdvice(app,target){
  const {s:base,v}=app;
  let layer=v.google,context=plannerContext(base,layer),m=calendarModel(base,v);
  const tasks=m.capacity.allTasks,byId=new Map(tasks.map(t=>[t.id,t]));
  const captions=tasks.map(task=>task.title+(task.parent?' · '+(base.map.get(task.parent)?.title||''):'')+
    (task.due?' · '+fmt(task.due):''));
  const labels=new Map(),seen=new Map();
  for(const label of captions)seen.set(label,(seen.get(label)||0)+1);
  const ordinal=new Map();
  tasks.forEach((t,i)=>{
    const name=captions[i],n=(ordinal.get(name)||0)+1;
    ordinal.set(name,n);
    const length=t.details.estimate?t.details.estimate+' 分':'未估时';
    labels.set(t.id,seen.get(name)>1?`${name} · ${length}（${n}）`:name);
  });
  const {first,last}=m.capacity;
  let task,original,deadline,options=[],selected=-1,recommended=-1;
  let ready=false,submitting=false,request,problem='';
  app.editor.show('AI 排期',dialog(m),confirm,'确认安排',true);
  const modal=document.querySelector('#modal'),form=modal.querySelector('#editor');
  const q=key=>form.querySelector('[data-pa-'+key+']');
  const submit=form.querySelector('[type=submit]'),warning=form.querySelector('.form-error');
  const search=q('search'),picker=q('task'),source=q('source'),minutes=q('minutes'),split=q('split');
  const preference=q('preference'),model=q('model'),ask=q('ask'),explanation=q('reason'),list=q('options');
  const selection=document.createElement('span');
  selection.className='pa-selection';selection.setAttribute('aria-live','polite');
  form.querySelector('.modal-foot').prepend(selection);
  const current=()=>form.isConnected&&modal.open&&app.v===v;
  const fresh=()=>app.s.workspace===base.workspace&&app.s.version===base.version;
  const checkFresh=()=>{if(!fresh())throw Error('工作区已变化，请关闭后重新选择时间。')};
  const opts=()=>({taskId:task?.id,slotId:original?.id,original,minutes:Number(minutes.value),split:split.checked});
  const controls=()=>{
    ask.disabled=!ready||!!request||submitting||!options.length;
    submit.disabled=submitting||!!request||!options[selected];
  };
  form.addEventListener('desk:submit-end',controls);
  function explain(text){
    explanation.textContent=text||problem||'仅向本机模型提供时段、负荷、优先级、截止日和你的偏好。';
    explanation.classList.toggle('pa-suggested',recommended>=0);
  }
  function clearRanking(){
    request?.abort();request=null;recommended=-1;
    for(const badge of list.querySelectorAll('[data-pa-rank]'))badge.textContent='';
    explain();controls();
  }
  function select(n){
    selected=n;
    for(const b of list.querySelectorAll('[data-pa-choice]')){
      const i=Number(b.dataset.paChoice);
      b.setAttribute('aria-pressed',String(i===selected));
      b.querySelector('[data-pa-rank]').textContent=i===recommended?'AI 推荐':'';
    }
    const picked=options[n];
    selection.textContent=picked?picked.parts.map((p,i)=>((i&&p.day===picked.parts[i-1].day)?'':dateLabel(p.day)+' ')+period(p)).join('、'):'';
    selection.title=selection.textContent;
    q('confirm').textContent=picked?(original?'只移动选中的时段，保留原日计划和期限。':
      '共 '+picked.parts.reduce((sum,p)=>sum+p.minutes,0)+' 分钟。仅添加时段，任务和原计划不变。'):'';
    submit.textContent=original?'确认改期':picked?.parts.length>1?'确认安排 '+picked.parts.length+' 段':'确认安排';
    controls();
  }
  function refreshOptions(){
    warning.hidden=true;
    clearRanking();
    const plan=task?planningOptions(context,m,opts()):{reason:'没有匹配的待办，请换个关键词。',candidates:[]};
    options=plan.candidates;
    list.innerHTML=options.length?rowsFor(options,deadline):`<p class="pa-empty">${h(plan.reason)}</p>`;
    list.scrollTop=0;
    q('count').textContent=options.length?'可选方案 · '+options.length:'暂无可用方案';
    const hint=q('details').querySelector('[data-pa-hint]');
    if(hint)hint.textContent=minutes.valueAsNumber>0?'未估时 · 本次时长不写回任务':'未估时，请填写这次需要的分钟数。';
    q('busy').textContent=layer?.enabled?'已考虑 Google 忙时':layer?.mode==='failed'?'Google 读取失败，确认时将重试':'仅本机日程';
    select(options.length?0:-1);
  }
  function sourceChanged(){
    original=m.appointments.get(task?.id)?.find(slot=>slot.id===source.value);
    const cover=m.capacity.coverage.get(task?.id);
    minutes.readOnly=!task||!!(original||cover?.estimate);
    minutes.value=original?.minutes??cover?.remaining??'';
    split.disabled=!!original||!task;
    split.closest('label').hidden=!!original;
    const project=base.map.get(task?.parent);
    deadline=[task,project].filter(t=>t?.due).sort((a,b)=>a.due.localeCompare(b.due))[0];
    const detail=[];
    if(project)detail.push(project.title);
    if(deadline)detail.push(labelFor(deadline)+' '+fmt(deadline.due));
    if(original)detail.push('原时段 '+dateLabel(original.day)+' '+period(original));
    else if(cover?.estimate)detail.push(`预计 ${cover.estimate} 分 · 本期已排 ${cover.booked} 分 · 剩 ${cover.remaining} 分`);
    if(m.deps.has(task?.id))detail.push('前置任务未完成，可先安排时间');
    if(task?.state==='waiting')detail.push('任务正在等待');
    q('details').textContent=detail.join(' · ');
    if(task&&!original&&!cover?.estimate){
      const hint=document.createElement('span');hint.dataset.paHint='';
      q('details').append(detail.length?' · ':'',hint);
    }
    refreshOptions();
  }
  function taskChanged(){
    task=byId.get(picker.value);
    const now=workspaceMinute(base);
    const existing=(m.appointments.get(task?.id)||[]).filter(x=>x.day>=first&&x.day<=last&&
      (x.day>base.today||x.day===base.today&&toMinute(x.time)>=now));
    const coverage=m.capacity.coverage.get(task?.id);
    const initial=coverage?.status==='covered'&&existing.length?existing[0].id:'place';
    source.innerHTML=option('place',coverage?.booked?'补排剩余时间':'新增时段',initial)+
      existing.map(x=>option(x.id,'改期 · '+dateLabel(x.day)+' '+period(x),initial)).join('');
    source.disabled=!existing.length;
    sourceChanged();
  }
  function filter(id){
    const query=search.value.trim().toLocaleLowerCase();
    const visible=tasks.filter(t=>!query||[t.title,base.map.get(t.parent)?.title].some(x=>x?.toLocaleLowerCase().includes(query)));
    const pick=visible.some(t=>t.id===id)?id:visible.find(t=>m.capacity.coverage.get(t.id)?.status!=='covered')?.id;
    picker.innerHTML=visible.map(t=>option(t.id,labels.get(t.id),pick)).join('')||option('','没有匹配的任务','');
    picker.disabled=!visible.length;taskChanged();
  }
  async function loadModels(){
    const caps=await app.api('/capabilities').catch(()=>null);
    if(!current())return;
    ready=!!(caps?.enabled!==false&&caps?.online&&caps.models?.length);
    problem=ready?'':'本机模型未连接。仍可按日历空档选择方案。';
    model.disabled=preference.disabled=!ready;
    model.innerHTML=ready?localChoice(caps.models,autoModel).options.map(([k,t])=>option(k,t,autoModel)).join(''):
      option('','不可用','');
    explain();controls();
  }
  async function recommend(){
    if(ask.disabled)return;
    clearRanking();
    const controller=request=new AbortController();
    explain('本机模型正在比较 '+options.length+' 个方案…');controls();
    try{
      checkFresh();
      const reply=await app.api('/planning-advice','POST',{base:base.version,model:model.value,
        preference:preference.value.trim(),kind:original?'move':'place',priority:task.priority||0,
        due:deadline?.due||null,candidates:options},true,controller.signal);
      if(!current()||request!==controller)return;
      checkFresh();
      if(!Number.isInteger(reply.choice)||!options[reply.choice])throw Error('推荐结果不可用，请手动选择。');
      recommended=reply.choice;select(recommended);
      explain(reply.model+' · '+reply.reason);
      const b=list.querySelector('[aria-pressed=true]');
      b?.scrollIntoView({block:'nearest',inline:'nearest'});
    }catch(error){
      if(current()&&request===controller)explain(error.message||'本机模型不可用，可直接选择时间。');
    }finally{
      if(request===controller){request=null;controls()}
    }
  }
  async function confirm(){
    if(submitting||request||!options[selected])return false;
    checkFresh();
    submitting=true;controls();
    const candidate=options[selected],goal=task.id,selection=opts();
    // Until the last availability read completes, dismissal cancels the whole submission.
    const fieldset=form.querySelector('[data-pa]');
    fieldset.inert=true;
    try{
      const latest=await readCalendar(app,{date:v.date,gReload:true,gShowTitle:false},base);
      if(!current())return false;
      checkFresh();
      if(latest.mode==='failed'||layer?.enabled&&!latest.enabled)
        throw Error('Google 日历暂时无法复查，未安排。请刷新日历后重试。');
      const next=calendarModel(app.s,{...v,google:latest}),view=plannerContext(app.s,latest);
      const invalid=validatePlanningOption(view,next,selection,candidate);
      if(invalid){
        layer=latest;m=next;context=view;
        refreshOptions();
        throw Error(invalid);
      }
      const actions=candidate.parts.flatMap(part=>calendarSlotCommands(view,{target:goal,...part},original,
        {scope:'slot',window:next.window}));
      if(!current())return false;
      await app.execute(actions,base.version);
      if(app.v===v){
        const day=candidate.parts[0].day;
        if(v.date!==day){v.date=day;await app.refresh().catch(()=>app.toast('已保存，请刷新查看时段。'))}
      }
    }finally{
      fieldset.inert=false;submitting=false;
      controls();
    }
  }
  picker.onchange=taskChanged;
  source.onchange=sourceChanged;
  search.oninput=()=>filter(picker.value);
  minutes.oninput=split.onchange=refreshOptions;
  preference.oninput=model.onchange=clearRanking;
  ask.onclick=recommend;
  list.onclick=event=>{
    const button=event.target.closest('[data-pa-choice]');
    if(!button||submitting)return;
    if(request)clearRanking();
    select(Number(button.dataset.paChoice));
  };
  form.addEventListener('keydown',event=>{
    if(event.key!=='Enter'||event.isComposing||event.target.localName!=='input')return;
    event.preventDefault();
    if(event.target===preference)void recommend();
  });
  modal.addEventListener('close',()=>request?.abort(),{once:true});
  filter(target);
  void loadModels();
}
