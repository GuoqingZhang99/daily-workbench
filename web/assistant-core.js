
import {stageLabel} from './task-state.js';
import {autoModel} from './model-routing.js';
import {art} from './desk-icons.js';
import {h,I,btn,iconBtn,ref,option,labels,mono,pill,names,priorities,kinds,sectionNames,monday,shift,fmt,membership,projectInfo} from './ui.js';

const visible=i=>i&&!i.archived&&!i.details?.private&&!i.details?.trashedAt;
const command=(action,label,icon='',id='',cls='',attrs='')=>
  `<button type="button" data-chat-act="${action}" data-id="${h(id)}" class="${cls}" ${attrs}>${icon?I(icon,16):''}${h(label)}</button>`;
const icon=(action,label,name)=>command(action,'',name,'','btn icon',`title="${h(label)}" aria-label="${h(label)}"`);
const value=(v,empty='无')=>v==null||v===''?empty:String(v);
const fresh=(s,p)=>p.epoch===s.version&&Date.parse(p.expires)>Date.now();
const held=(n)=>n===1?'1 项':n+' 项';
const title=(s,id)=>visible(s.map.get(id))?s.map.get(id).title:'不可引用';
const revision=(s,id)=>String(s.map.get(id)?.rev)+'|'+(s.bodies?.find(b=>b.target===id)?.hash||'')+'|'+
  (s.taskUpdates?.find(e=>e.task===id||e.project===id)?.id||'');
const short=(s,n=28)=>s.length>n?s.slice(0,n)+'…':s;

function examplesFor(scope,s) {
  const i=s.map.get(scope.id);
  const suggestions={
    goal:['这个目标关联了哪些规划？','新建规划“第一阶段”'],
    plan:['哪些项目目前在进行？','新建项目“阶段成果展示”'],
    project:['这个项目有什么进展？请列出依据','当前下一步是什么？','新建任务“核对交付清单”，明天做，设为下一步'],
    task:['这项任务的截止日期和计划分别是什么？','加入本周计划','把这项任务标记为完成'],
    note:['概述这篇笔记并标出依据','只读提取这篇笔记中的待办建议'],
    book:['这本书读到了哪里？','总结这本书的阅读记录和笔记'],
    life:['总结这条生活记录','这里提到了哪些具体日期？'],
    feedback:['概述这条反馈和目前的处理情况','把这条反馈转成任务，明天做']
  };
  if(i)return suggestions[i.kind]||[];
  if(scope.screen==='review'){
    const week=scope.unit==='week';
    const past=week&&monday(scope.day)===shift(monday(s.today),-7);
    return [past?'总结上周进展，列出依据':'总结本周进展，列出依据','本周原计划兑现了多少？','昨天实际完成了哪些任务？'];
  }
  if(scope.screen==='feedback')return ['还有哪些反馈需要跟进？','哪些反馈已经采取行动、还待验证？'];
  if(scope.screen==='records')return ['我目前在读哪些书？','最近记录了哪些学习笔记？'];
  if(scope.screen==='projects')return ['哪些项目没有确定下一步？','总结本周进展，列出依据','新建项目“阅读小组”'];
  return ['今天需要做什么？','总结本周进展，列出依据','明天安排 30 分钟整理笔记'];
}

// Resolve temporary IDs against this proposal only. An alias such as $0 may refer to
// the result of an earlier step, never to a record with a coincidentally equal title.
function changesFor(s,p) {
  const planned=new Map(),rows=[],seen=new Set();
  const item=id=>planned.get(id)||s.map.get(id);
  const name=id=>item(id)?.title||'未指定';
  const add=(label,prev,next,object)=>{
    const a=value(prev),b=value(next);
    if(a===b)return;
    rows.push(`<div class="ai-change"><div>${h(label)}${object?'<small>'+h(object)+'</small>':''}</div><div class="ai-change-values"><del>${h(a)}</del>${I('arrow',14)}<ins>${h(b)}</ins></div></div>`);
  };
  for(const [n,a] of p.actions.entries()){
    const id=a.id||a.project||a.target, i=item(id),d=i?.details||{};
    seen.add(a.op);
    if(a.op==='create'){
      const nameOf=labels[a.kind]||'记录';
      planned.set('$'+n,a);
      add('新建'+nameOf,'未创建',a.title);
      if(a.details?.followUp)add('跟进事项','未标记','需要跟进',a.title);
      if(a.links?.length)seen.add('link');
      for(const link of a.links||[])add(a.details?.followUp?'跟进来源':'关联',null,name(link),a.title);
      if(a.parent)add('主归属',null,name(a.parent),a.title);
      if(a.priority)add('优先级',null,priorities[a.priority],a.title);
      if(a.due)add('截止日期',null,a.due,a.title);
    }
    if(a.details?.summary)add('内容',d.summary,a.details.summary,a.title||i?.title);
    if(a.details?.on)add('记录日期',d.on,a.details.on,a.title||i?.title);
    if(a.details?.estimate!=null){
      const unit=({task:' 分钟',project:' 项任务',plan:' 个项目',goal:' 个规划'})[a.kind||i?.kind]||'';
      add('预计量',d.estimate!=null?d.estimate+unit:null,a.details.estimate+unit,a.title||i?.title);
    }
    if(a.op==='state')add('状态',names[i?.state],names[a.state],name(id));
    if(a.op==='task-result'){
      add('补充任务成果','未记录本次成果',a.result,name(id));
      if(a.evidence)add('成果依据',null,a.evidence,name(id));
      if(a.source)add('成果来源',null,name(a.source),name(id));
    }
    if(a.op==='update'){
      if('due' in a)add('截止日期',i?.due,a.due,name(id));
      if('priority' in a)add('优先级',priorities[i?.priority],priorities[a.priority],name(id));
    }
    if(a.op==='next')add('下一步',d.nextId?name(d.nextId):d.nextText,a.nextId?name(a.nextId):a.text,name(id));
    if(a.op==='progress'){
      const before=s.facts?.get(d.progressId);
      add('项目进展',before?.result,a.result,name(id));
      add('依据',before?.evidence,a.evidence);
      add('发生日期',before?.effective,a.day||s.today);
      if(before?.blocker||a.blocker)add('阻碍',before?.blocker,a.blocker);
    }
    if(a.op==='commit'){
      const before=membership(s,a.id,a.unit,a.day);
      add(a.unit==='week'?'周计划':'日计划',before?'已选入':'未选入',a.active===false?'移出':(a.unit==='week'?monday(a.day)+' 当周':a.day),name(id));
    }
    if(a.op==='slot')add('新增时段',null,a.day+' '+a.time+' · '+a.minutes+' 分钟',name(a.target));
    if(a.op==='link')add('新增关联',null,name(a.target),name(a.id));
    if(a.op==='decide'){
      add('反馈状态',names[i?.state],names[a.state]||'跟进中',name(id));
      if(a.target)add('行动任务',null,name(a.target),name(id));
    }
    if(a.op==='activity'){
      if(a.position!=null)add('阅读位置',d.position,a.position,name(id));
      if(a.note)add('活动记录',null,a.note,name(id));
      if(a.minutes)add('记录投入',null,a.minutes+' 分钟');
    }
  }
  const sideEffects=p.summary.filter(e=>!seen.has(e.op)).map(e=>e.description);
  return {rows:rows.join(''),sideEffects};
}
function inaccessible(s,p){
  return p.actions.some(a=>[a.id,a.project,a.parent,a.source,a.target,a.nextId].some(id=>id&&String(id)[0]!=='$'&&!visible(s.map.get(id))));
}
function proposalCard(s,p,{allowReuse,locked,source}={}){
  const blocked=inaccessible(s,p),stale=!fresh(s,p),unavailable=blocked||stale;
  const status=blocked?'资料不可用':stale?'提案已失效':'等待确认';
  let details='';
  if(blocked)details='<p>引用的对象已归档、受限或不存在。请取消此提案。</p>';
  else if(stale)details='<p>有效期已过或工作台已更新。这份提案不能直接提交。</p>';
  else{
    const {rows,sideEffects}=changesFor(s,p);
    const count=p.actions.length;
    details=`<div class="ai-diff">${rows}</div>
      ${sideEffects.length?'<div class="ai-side"><b>同时影响</b>'+sideEffects.map(t=>'<p>'+h(t)+'</p>').join('')+'</div>':''}
      <details><summary>${held(count)}操作 · 查看实际字段</summary>
        ${p.summary.map(x=>'<p>'+h(x.description)+'</p>').join('')}
        ${p.actions.map(a=>'<pre>'+h(JSON.stringify(a,null,2))+'</pre>').join('')}</details>`;
  }
  return `<section data-proposal="${h(p.id)}" class="proposal${unavailable?' ai-stale':''}">
    <div class="row gap"><strong>确认修改</strong>${pill(status,unavailable?'gold':'green')}</div>
    ${source?'<small>来源 · '+h(source)+'</small>':''}
    ${details}<div class="ai-actions">
    ${!unavailable?btn('approve','确认修改','check','primary small-btn',p.id,locked?'disabled':''):allowReuse&&!blocked?command('recover','重新编辑','edit',p.id,'btn primary small-btn'):''}
    ${btn('reject','取消','','outline small-btn',p.id,locked?'disabled':'')}</div></section>`;
}


function contextFacts(s,scope,v){
  const i=s.map.get(scope.id);
  const row=(caption,value)=>`<div><dt>${h(caption)}</dt><dd>${value}</dd></div>`;
  let entries='';
  if(i?.kind==='project'){
    const p=projectInfo(s,i),d=i.details;
    const canShow=p.fact&&(!p.fact.source||visible(s.map.get(p.fact.source)));
    const count=p.list.length?p.done+' / '+p.list.length+' 项任务完成':'尚未建任务';
    entries+=row('项目',h(count)+' · '+h(names[i.state]));
    if(canShow)entries+=row('已确认',h(short(p.fact.result,68))+'<small>'+h(p.fact.effective)+(p.changed?' · 依据有变化':'')+'</small>');
    entries+=row('下一步',d.nextId&&visible(s.map.get(d.nextId))?ref(d.nextId,short(p.next||'',56)):h(short(d.nextText||'尚未指定',56)));
  }else if(i?.kind==='task'){
    entries+=row('任务',h(stageLabel(i))+' · '+(i.due?'期限 '+h(i.due):'未设期限'));
    if(visible(s.map.get(i.parent)))entries+=row('所属项目',ref(i.parent,title(s,i.parent)));
    const t=s.slots.find(slot=>slot.target===i.id&&slot.day>=s.today);
    if(t)entries+=row('已安排',h(t.day+' '+t.time+' · '+t.minutes+' 分钟'));
  }else if(i?.kind==='book'){
    entries+=row('已读',h((i.details.position||0)+(i.details.pages?' / '+i.details.pages:'')+' '+(i.details.unit||'页')));
    if(i.details.author)entries+=row('作者',h(short(i.details.author,40)));
  }else if(i?.kind==='feedback'){
    entries+=row('处理',h(names[i.state])+(i.details.checkOn?' · '+h(i.details.checkOn)+' 复查':''));
    const linked=s.edges.find(e=>e.src===i.id&&e.role==='responds'&&visible(s.map.get(e.dst)));
    if(linked)entries+=row('跟进任务',ref(linked.dst,title(s,linked.dst)));
  }else if(scope.screen==='review'&&v.name==='review'&&v.date===scope.day&&v.report){
    const p=v.report;
    entries+=row('周期',h(p.first)+(p.last!==p.first?' 至 '+h(p.last):''));
    entries+=row('原承诺',p.baselineAt?p.done.length+' / '+p.original.length+' 项兑现':'未确认');
    entries+=row('实际完成',p.actual.length+' 项');
  }else if(scope.screen==='home'){
    const chosen=s.byKind.task.filter(t=>membership(s,t.id,'day',s.today));
    if(chosen.length)entries+=row('今日计划',chosen.filter(t=>t.state==='done').length+' / '+chosen.length+' 项完成');
  }
  return entries?'<dl class="ai-facts">'+entries+'</dl>':'';
}

function sourceLink(s,c){
  const i=s.map.get(c.id);
  if(!visible(i))return '<span class="ai-source unavailable">来源已受限</span>';
  const changed=Number.isInteger(c.rev)&&c.rev!==i.rev||!!c.stamp&&c.stamp!==revision(s,i.id);
  const note=changed?'来源已更新 · 当前第 '+i.rev+' 版':'查看来源'+(c.rev?' · 第 '+c.rev+' 版':'');
  return `<a class="ai-source chiplink" href="#item/${h(c.id)}" title="${h(note)}">${I(kinds[i.kind],14)}<span>${h(i.title)}</span>${changed?'<em>已更新</em>':''}${I('arrowup',12)}</a>`;
}


// The shell supplies its model options and decides which specialty records
// can be used as context. Conversation ownership and writes stay here.
export function createAssistant(app,adapter){
  const pane=document.querySelector('#chat');
  pane.setAttribute('aria-label','工作台助手');
  // Scope, draft, references and responses stay in this page's memory. Never put
  // transcript text or context IDs into localStorage/sessionStorage.
  const sessions=new Map(),recent=new Map(),owners=new Map(),processing=new Set();
  let workspace=null,serial=0,active=null,follow=true,panel='',busy=null,picker=null;
  let capabilities=null,capSeq=0,expires,composing=false,redrawAfterInput=false;
  let retryTimer,failures=0,checking=false;
  const textarea=()=>pane.querySelector('textarea[name=message]');
  const flow=()=>pane.querySelector('.chat-flow');
  const pending=()=>app.s.pending||[];
  function viewScope(id){
    const v=app.v||{};
    // Only a linked workbench item can be used as a record's context.
    const folio=v.name==='record';
    if(folio&&!id&&!v.peek&&!adapter.nativeRecord(app.s,v))
      return {key:'folio-restricted',screen:'restricted',folio:true};
    const chosen=id||v.peek||(v.name==='item'||folio?v.id:v.name==='tasks'?v.project:null);
    if(chosen){
      const current=app.s.map.get(chosen);
      if(visible(current))return {key:'entry:'+chosen,id:chosen,screen:current.kind};
      return {key:'restricted',screen:'restricted'};
    }
    const screen=v.name==='assistant'?'home':v.name||'home';
    const day=v.date||app.s.today;
    const unit=v.tab||'day';
    return {key:screen+(screen==='review'?':'+unit+':'+day:''),screen,unit,day,folio:!!v.folio};
  }
  function label(sc){
    if(sc.id)return title(app.s,sc.id);
    if(sc.screen==='detached')return '独立对话';
    if(sc.screen==='restricted')return '受限页面';
    if(sc.screen==='review')return fmt(sc.day)+' · '+({day:'日复盘',week:'周复盘',month:'月复盘'})[sc.unit];
    return sectionNames[sc.screen]||'工作台';
  }
  function makeSession(scope){
    const record={id:String(++serial),scope,refs:[],thread:[],draft:'',model:'',updated:Date.now(),scroll:null};
    sessions.set(record.id,record);recent.set(scope.key,record.id);return record;
  }
  function saveBox(){
    if(!active||pane.dataset.owner!==active.id)return;
    const t=textarea();
    if(t)active.draft=t.value;
    const f=flow();
    if(f&&!panel)active.scroll=f.scrollHeight-f.scrollTop-f.clientHeight<35?null:f.scrollTop;
  }
  function swap(record){
    if(active===record)return;
    saveBox();active=record;panel='';picker=null;composing=false;
    recent.set(record.scope.key,record.id);
  }
  function selectScope(scope){
    if(active?.scope.key!==scope.key)swap(sessions.get(recent.get(scope.key))||makeSession(scope));
  }
  function syncWorkspace(){
    if(workspace===app.s.workspace)return;
    sessions.clear();recent.clear();owners.clear();processing.clear();
    ++capSeq;capabilities=null;clearTimeout(retryTimer);checking=false;failures=0;
    active=null;busy=null;follow=true;workspace=app.s.workspace;panel='';picker=null;
  }
  function enabled(sc){return sc.screen!=='restricted'&&(!sc.id||visible(app.s.map.get(sc.id)))}
  function goGeneral(){
    follow=false;selectScope({key:'detached',screen:'detached'});draw();
  }
  const retained=m=>m.refs.every(id=>visible(app.s.map.get(id)))&&
    (m.citations||[]).every(c=>visible(app.s.map.get(c.id)));
  const unreadable=record=>!enabled(record.scope);
  const hasContent=record=>record.thread.length||record.draft||record.refs.length;
  const currentIds=record=>[record.scope.id,...record.refs].filter(Boolean);
  function sensitive(record){return record.refs.some(id=>!visible(app.s.map.get(id)))}
  function close(){
    ++capSeq;clearTimeout(retryTimer);checking=false;failures=0;
    clearTimeout(expires);saveBox();panel='';picker=null;composing=false;
    pane.hidden=true;document.body.classList.remove('chat-open');
    if(location.hash==='#assistant')history.replaceState(null,'','#home');
  }
  async function open(id){
    if(!app.s)return;
    syncWorkspace();
    if(id){
      const scope=viewScope(id);
      follow=scope.key===viewScope().key;
      selectScope(scope);
    }else if(follow||!active)selectScope(viewScope());
    panel='';pane.hidden=false;document.body.classList.add('chat-open');
    const checking=refreshConnection();
    if(innerWidth>760)textarea()?.focus({preventScroll:true});
    await checking;
  }
  // A failed model list can recover independently of the page's data stream.
  // Retry only a visible, enabled panel. Never resend a chat or a proposal.
  function needsRetry(){
    const c=capabilities;
    return !pane.hidden&&!app.s.example&&c&&!c.denied&&c.enabled!==false&&
      (!c.online||!c.models?.length||c.enabled&&!c.defaultModel);
  }
  function recover(){
    if(checking||!needsRetry()||document.hidden)return;
    if(!pane.getClientRects().length||window.frameElement&&!window.frameElement.getClientRects().length){
      clearTimeout(retryTimer);retryTimer=setTimeout(recover,5000);return;
    }
    void refreshConnection(true);
  }
  async function refreshConnection(background=false){
    const ticket=++capSeq;
    clearTimeout(retryTimer);
    if(!background){capabilities=null;draw()}
    if(app.s.example)return;
    checking=true;
    try{
      // The API owns the timeout and session renewal for this read.
      const result=await app.api('/capabilities');
      if(ticket!==capSeq)return;
      capabilities=result&&Array.isArray(result.models)?result:{unavailable:true};
    }catch(error){
      if(ticket!==capSeq)return;
      capabilities={unavailable:true,denied:error.code===401||error.code===403};
    }finally{
      if(ticket===capSeq)checking=false;
    }
    if(needsRetry())retryTimer=setTimeout(recover,[3500,10000,30000][Math.min(failures++,2)]);
    else failures=0;
    draw();
  }
  window.addEventListener('online',recover);
  window.addEventListener('focus',recover);
  document.addEventListener('visibilitychange',recover);
  if(window.parent!==window&&window.frameElement){
    const host=window.parent;
    host.addEventListener('online',recover);
    host.addEventListener('focus',recover);
    window.addEventListener('pagehide',()=>{
      host.removeEventListener('online',recover);
      host.removeEventListener('focus',recover);
    },{once:true});
  }
  window.addEventListener('ollama-settings-changed',()=>{
    for(const record of sessions.values())record.model='';
    if(!pane.hidden)void refreshConnection();
  });
  function selection(){
    if(app.s.example)return {status:'示例工作区',hint:'请切换到个人库，再连接自己的本机模型。'};
    if(!capabilities)return {status:'正在读取本机模型…',hint:''};
    return adapter.selection(capabilities,active.model);
  }
  function modelControl(choice){
    if(choice.status)return '<span class="ai-small" role="status">'+h(choice.status)+'</span>';
    const refresh=`<button type="button" class="btn ai-model-refresh" data-chat-act="refresh-models" title="刷新模型列表" aria-label="刷新模型列表">${art('repeat',14)}</button>`;
    if(choice.connect)return command('connect',choice.connect,'settings','','btn ai-add')+(capabilities.enabled===false?'':refresh);
    const label=choice.options.find(([id])=>id===choice.model)?.[1]||choice.label;
    const entries=choice.options.map(([id,text])=>id?option(id,text,choice.model):
      `<option value="" disabled ${choice.model?'':'selected'}>${h(text)}</option>`).join('');
    return `<div class="ai-model-picker"><label for="model">模型</label>
      <select id="model" aria-label="${h(choice.label)}" title="${h(label)}" ${choice.options.length===1&&!choice.model?'disabled':''}>${entries}</select>${refresh}</div>`;
  }
  function nav(){
    const {scope}=active;
    const count=pending().length;
    const local=scope.id?app.s.map.get(scope.id):null;
    return `<div class="chat-head">
      <span class="ai-logo">${I('ai',20)}</span>
      <h2 class="grow">工作台助手</h2>
      ${count?command('pending','待确认 '+count,'','','ai-count',`aria-pressed="${panel==='pending'}"`):''}
      ${icon('sessions','对话记录','clock')+iconBtn('newchat','plus','新对话')+iconBtn('closechat','close','收起助手')}
    </div>
    <div class="ai-context">
      ${I(visible(local)?kinds[local.kind]:scope.screen==='review'?'review':'work',16)}
      <button type="button" data-chat-act="switch" class="ai-scope" ${panel||unreadable(active)?'disabled':''} aria-label="切换对话对象" title="${h(label(scope))}">
        <span class="ai-caption">${h(label(scope))}</span>${I('right',13)}</button>
      ${command('follow',follow?'跟随页面':'已固定','','','ai-mode',`aria-pressed="${follow}" title="${follow?'固定当前对话':'重新跟随页面'}"`)}
      ${scope.screen!=='detached'?icon('detach','解除当前上下文','close'):''}
    </div>`;
  }
  function waiting(){
    if(!busy)return '';
    if(busy.session===active)return '<div class="thinking" role="status"><i></i>正在查阅资料…</div>';
    return command('running','其他对话正在处理，点击查看','clock','','ai-busy');
  }
  function intro(){
    const i=app.s.map.get(active.scope.id),screen=active.scope.screen;
    const heading=visible(i)?'关于这'+({book:'本书',project:'个项目',task:'项任务',note:'篇笔记',feedback:'条反馈',goal:'个目标',plan:'份规划',life:'条记录'})[i.kind]:
      ({review:'复盘计划与实际变化',records:'从阅读和笔记提取线索',feedback:'梳理反馈和跟进',projects:'查看项目和下一步',detached:'开始独立对话'})[screen]||'今天想推进什么？';
    const tips=visible(i)?'已选中上方资料。输入 @ 可再引用其他内容。':
      active.scope.folio&&adapter.folioTip?adapter.folioTip:
      screen==='review'?'复盘按实际日期计算，确认过的原计划会保留。':'问进展、排待办，或用 @ 选取资料。修改前会先给你看差异。';
    return `<div class="intro"><h3>${h(heading)}</h3><p>${h(tips)}</p>
      ${contextFacts(app.s,active.scope,app.v)}
      ${examplesFor(active.scope,app.s).map((e,j)=>btn('example','<span>'+h(e)+'</span>'+I('arrow',14),'','suggest',j)).join('')}</div>`;
  }
  function renderMessage(m,index){
    if(!retained(m))return '<div class="ai-alert">这段对话引用了已受限或归档的资料，不再展示。</div>';
    if(m.role==='notice')return `<div class="ai-notice">${I('check',14)} ${h(m.content)}${(m.citations||[]).map(c=>sourceLink(app.s,c)).join('')}</div>`;
    const user=m.role==='user';
    const refs=user?m.refs.filter(id=>id!==active.scope.id).map(id=>({id})):m.citations||[];
    return `<article class="bubble ${m.role}">
      <div class="ai-meta">${user?'我':m.error?'请求未完成':(m.automatic?'自动 · ':'')+h(m.model||'工作台助手')}${user?command('reuse','重新编辑','edit',index,'ai-reuse'):''}</div>
      ${mono(m.content)}
      ${m.rewrite?'<h4>修改建议</h4>'+mono(m.rewrite.after):''}
      ${refs.length?'<div class="ai-evidence"><strong>'+(user?'本次引用':'来源')+'</strong>'+refs.map(c=>sourceLink(app.s,c)).join('')+'</div>':''}
    </article>`;
  }
  function historyList(){
    const records=[...sessions.values()].filter(t=>!unreadable(t)&&(t===active||hasContent(t)))
      .sort((a,b)=>b.updated-a.updated);
    return `<div class="ai-headline">对话记录 ${command('back','返回对话','left','','ai-small')}</div>
      <p class="ai-help">仅保留在本页。关闭标签页后不保存会话或草稿。</p>
      ${records.map(r=>{
        const text=sensitive(r)?'引用需要重新选择':r.draft||r.thread.find(m=>m.role==='user'&&retained(m))?.content||'空白对话';
        return `<button data-chat-act="visit" data-id="${r.id}" type="button" class="ai-thread ${r===active?'current':''}">
        <span>${h(label(r.scope))}${r.draft?pill('草稿','gold'):busy?.session===r?pill('处理中','green'):''}</span>
        <small>${h(short(text,44))}</small></button>`;
      }).join('')}`;
  }
  function cards(all=false){
    const items=pending().filter(p=>all||owners.get(p.id)?.session===active);
    return items.map(p=>proposalCard(app.s,p,{locked:processing.has(p.id),allowReuse:!!owners.get(p.id),source:all&&adapter.source(p.origin)})).join('');
  }
  function renderFlow(){
    if(panel==='sessions')return historyList();
    if(panel==='pending')return `<div class="ai-headline">待确认修改 ${command('back','返回对话','left','','ai-small')}</div>
      <p class="ai-help">此处汇集工作台各入口的提案。确认前不会写入，过期提案需要重新编辑。</p>${cards(true)||'<p class="ai-empty">目前没有待确认项</p>'}`;
    if(unreadable(active)){
      const reason=active.scope.folio?adapter.restrictedRecord(app.v):'当前条目不可提交给工作台助手。';
      return `<div class="ai-alert"><p>${reason}</p>${command('detach','开启独立对话','plus','','btn outline')}</div>`;
    }
    return `${active.thread.length?active.thread.map(renderMessage).join(''):intro()}${waiting()}${cards()}`;
  }
  function composer(){
    if(panel||unreadable(active))return '';
    const choice=selection();
    const invalid=sensitive(active);
    const chip=id=>btn('unref','<span>'+h(title(app.s,id))+'</span>'+I('close',13),'','ai-chip',id,'aria-label="移除引用 '+h(title(app.s,id))+'"');
    return `<form id="ask-form" autocomplete="off">
      <div class="ai-picker" hidden></div>
      ${active.refs.length?'<div class="ai-tags">'+active.refs.map(chip).join('')+'</div>':''}
      <textarea aria-label="询问工作台助手" name="message" placeholder="输入问题，@ 引用资料…" rows="2" required maxlength="2400" spellcheck="false" aria-controls="ai-options">${h(active.draft)}</textarea>
      <div class="composer-tools">
        ${command('pick','引用','plus','','btn ai-add',`aria-label="添加上下文" aria-expanded="${!!picker}" ${active.refs.length>=6?'disabled':''}`)}
        ${modelControl(choice)}
        <button class="btn primary icon" type="submit" aria-label="发送" ${busy||invalid||!choice.model?'disabled':''}>${I('send',18)}</button>
      </div>
      <small class="ai-hint">${I(choice.review?'arrowup':'lock',12)}${invalid?'资料不可用，请先移除失效的引用':h(choice.hint)}</small>
    </form>`;
  }


  function choices(){
    const s=app.s,selected=new Set(picker.scope?[active.scope.id]:currentIds(active));
    const needle=picker.query.toLowerCase().trim();
    return s.items.filter(i=>visible(i)&&!selected.has(i.id)&&
      [i.title,labels[i.kind],i.parent?title(s,i.parent):''].join(' ').toLowerCase().includes(needle))
      .sort((a,b)=>Number(b.parent===active.scope.id)-Number(a.parent===active.scope.id)||
        Number(b.title.toLowerCase().startsWith(needle))-Number(a.title.toLowerCase().startsWith(needle)))
      .slice(0,35);
  }
  function showPicker(focus=false){
    const box=pane.querySelector('.ai-picker');
    if(!box)return;
    const t=textarea(),toggle=pane.querySelector('[data-chat-act=pick]');
    toggle?.setAttribute('aria-expanded',String(!!picker));
    box.hidden=!picker;
    if(!picker){box.innerHTML='';t.removeAttribute('aria-activedescendant');return}
    const isAt=picker.start!=null;
    if(!box.querySelector('#ai-options')||isAt===!!box.querySelector('input')){
      box.innerHTML=`<div class="ai-pick-head">${isAt?'<span>引用资料</span>':I('search',16)+'<input id="context-select" placeholder="搜索标题、类型或项目…" aria-label="搜索引用资料" autocomplete="off" maxlength="120" value="'+h(picker.query)+'">'}${icon('pick-close','关闭引用列表','close')}</div><div role="listbox" aria-label="引用资料" id="ai-options"></div>`;
      const field=box.querySelector('input');
      if(field)field.oninput=()=>{picker.query=field.value;picker.index=0;showPicker()};
    }
    picker.results=choices();
    if(picker.index>=picker.results.length)picker.index=0;
    const list=box.querySelector('#ai-options');
    list.innerHTML=picker.results.map((i,n)=>`<button type="button" role="option" id="ai-option-${n}" data-chat-act="add" data-id="${h(i.id)}" aria-selected="${picker.index===n}">
      ${I(kinds[i.kind],16)}<span>${h(i.title)}<small>${h(labels[i.kind])}${i.parent?' · '+h(title(app.s,i.parent)):''}</small></span></button>`).join('')||
      '<p class="ai-empty">没有可用的匹配资料</p>';
    const chosen=list.querySelector('[aria-selected=true]');
    if(chosen)t.setAttribute('aria-activedescendant',chosen.id);else t.removeAttribute('aria-activedescendant');
    if(chosen){
      const y=chosen.offsetTop;
      if(y<list.scrollTop)list.scrollTop=y;
      if(y+chosen.offsetHeight>list.scrollTop+list.clientHeight)list.scrollTop=y+chosen.offsetHeight-list.clientHeight;
    }
    const field=box.querySelector('input');
    if(field&&picker.scope){field.placeholder='选择项目、记录或任务…';field.setAttribute('aria-label','搜索对话对象')}
    if(focus)(field||t).focus({preventScroll:true});
  }
  function refreshMention(){
    const t=textarea();
    if(!t||composing)return;
    const before=t.value.slice(0,t.selectionStart);
    const match=/(?<![a-zA-Z0-9_.-])[@＠]([^\s@＠，。、？！]{0,48})$/u.exec(before);
    picker=match&&active.refs.length<6?{index:0,start:match.index,end:t.selectionStart,query:match[1]}:null;
    showPicker();
  }
  function draw(){
    if(!app.s)return;
    syncWorkspace();
    if(pane.hidden)return;
    if(composing){redrawAfterInput=true;return}
    const prior=active,field=document.activeElement;
    const composingBox=field&&field===textarea(),searchBox=field?.id==='context-select';
    const selection=(composingBox||searchBox)?[field.selectionStart,field.selectionEnd]:null;
    const expanded=[...pane.querySelectorAll('.proposal details[open]')].map(d=>d.closest('[data-proposal]')?.dataset.proposal);
    saveBox();
    if(follow)selectScope(viewScope());
    if(!active)selectScope(viewScope());
    const same=prior===active;
    if(panel==='pending'&&!pending().length)panel='';
    pane.dataset.owner=active.id;
    pane.innerHTML=nav()+`<div class="chat-flow" role="log" aria-live="polite">${renderFlow()}</div>`+composer();
    for(const d of pane.querySelectorAll('.proposal details'))if(expanded.includes(d.closest('[data-proposal]').dataset.proposal))d.open=true;
    const f=flow(),t=textarea();
    f.scrollTop=panel?0:active.scroll??f.scrollHeight;
    if(t){
      t.oninput=()=>{active.draft=t.value;active.updated=Date.now();refreshMention()};
      t.oncompositionstart=()=>{composing=true};
      t.oncompositionend=()=>{composing=false;refreshMention();if(redrawAfterInput){redrawAfterInput=false;draw()}};
      const model=pane.querySelector('#model');
      if(model)model.onchange=()=>{active.model=model.value;draw()};
      pane.querySelector('form').onsubmit=e=>{e.preventDefault();request()};
      if(picker)showPicker();
      if(same&&selection){
        const dest=searchBox?pane.querySelector('#context-select'):t;
        dest?.focus({preventScroll:true});dest?.setSelectionRange(...selection);
      }
    }
    clearTimeout(expires);
    const delays=pending().map(p=>Date.parse(p.expires)-Date.now()).filter(n=>n>0);
    if(delays.length)expires=setTimeout(draw,Math.min(900000,Math.min(...delays)+35));
  }
  function insert(text){
    const t=textarea();if(!t)return;
    if(t.value&&t.value!==text){app.toast('已有草稿，先保留内容。新建对话后可使用建议。');t.focus();return}
    active.draft=t.value=text;active.updated=Date.now();t.focus();t.setSelectionRange(t.value.length,t.value.length);
  }
  function addRef(id){
    const t=textarea();
    if(!t||!visible(app.s.map.get(id)))return;
    if(picker?.scope){
      follow=false;picker=null;selectScope(viewScope(id));draw();textarea()?.focus({preventScroll:true});return;
    }
    if(currentIds(active).includes(id)||active.refs.length>=6)return;
    let caret=t.selectionStart;
    if(picker?.start!=null){
      const {start,end}=picker;
      t.value=t.value.slice(0,start)+t.value.slice(end);caret=start;
    }
    active.draft=t.value;active.refs.push(id);active.updated=Date.now();
    picker=null;draw();
    textarea()?.focus({preventScroll:true});textarea()?.setSelectionRange(caret,caret);
  }
  function request(){
    const message=textarea()?.value.trim();
    const {model,provider,review}=selection();
    if(busy||!message||!model||composing||sensitive(active)||unreadable(active))return;
    if(follow&&active.scope.key!==viewScope().key){draw();app.toast('页面已切换，请确认当前对话。');return}
    const snap={session:active,workspace,base:app.s.version,message,contextId:active.scope.id,refs:[...active.refs],provider,model};
    if(review){
      const titles=currentIds(active).map(id=>title(app.s,id));
      return review(app,message,titles,approval=>send(snap,approval));
    }
    void send(snap).catch(e=>app.toast(e.message));
  }
  async function send(snap,approval){
    const {session:r,model,provider,contextId,refs,message}=snap;
    const choice=selection();
    if(r!==active||pane.hidden||busy||workspace!==snap.workspace||
      choice.model!==model||choice.provider!==provider||!!approval!==!!choice.review||
      r.draft.trim()!==message||r.refs.join('|')!==refs.join('|')||app.s.version!==snap.base||
      unreadable(r)||sensitive(r))throw Error('上下文已变化。请重新核对本次请求。');
    const ids=currentIds(r);
    const stamps=Object.fromEntries(ids.map(id=>[id,revision(app.s,id)]));
    const history=approval?[]:r.thread.filter(m=>m.role!=='notice'&&!m.error&&retained(m)&&m.refs.join('|')===ids.join('|')&&
      ids.every(id=>m.stamps?.[id]===stamps[id])&&
      (m.citations||[]).every(c=>!c.rev||c.rev===app.s.map.get(c.id)?.rev))
      .slice(-6).map(({role,content})=>({role,content}));
    const user={role:'user',content:message,refs:ids,stamps};
    r.thread.push(user);r.updated=Date.now();r.draft='';r.scroll=null;picker=null;busy=snap;
    textarea().value='';draw();flow().scrollTop=flow().scrollHeight;
    try{
      const response=await app.api('/ask','POST',{message,contextId,refs,provider,model,history,...approval});
      if(workspace!==snap.workspace)return;
      const msg={role:'assistant',content:response.answer||'请先核对下方提案。',model:response.model,automatic:model===autoModel,
        citations:(response.citations||[]).map(c=>({...c,stamp:stamps[c.id]||revision(app.s,c.id)})),refs:ids,stamps,rewrite:response.rewrite};
      r.thread.push(msg);
      if(response.proposal)owners.set(response.proposal.id,{session:r,user,proposal:response.proposal});
      try{await app.refresh()}catch{app.toast('回答已返回，工作台数据稍后刷新。')}
      if(active!==r||pane.hidden)app.toast('另一段对话已有回复，可在助手的对话记录查看。');
    }catch(e){
      if(workspace!==snap.workspace)return;
      user.error=true;
      r.thread.push({role:'assistant',error:true,content:e.message,refs:ids});
      if(!r.draft){r.draft=message;if(active===r&&textarea())textarea().value=message}
      if(!pane.hidden)void refreshConnection();
    }finally{
      if(busy===snap)busy=null;
      if(workspace===snap.workspace){
        r.updated=Date.now();r.scroll=null;
        draw();if(active===r&&!panel&&flow())flow().scrollTop=flow().scrollHeight;
      }
    }
  }
  async function decide(id,accept){
    if(processing.has(id))return;
    const p=pending().find(p=>p.id===id),owner=owners.get(id);
    if(!p)return app.toast('提案已过期或已处理。');
    if(accept&&(!fresh(app.s,p)||inaccessible(app.s,p)))return app.toast('资料已变化，不能继续确认。');
    processing.add(id);draw();
    try{
      const r=await app.api(accept?'/confirm':'/cancel','POST',accept?{id,base:p.epoch,requestId:'confirm-'+id}:{id});
      let changed;
      try{await app.refresh();changed=true}catch{changed=false}
      const citations=(accept?r?.result||[]:[]).map(x=>app.s.map.get(x.id)).filter(visible)
        .map(i=>({id:i.id,title:i.title,rev:i.rev})).filter((c,i,list)=>list.findIndex(t=>t.id===c.id)===i);
      const content=accept?'已确认，修改已保存。':'已取消提案。';
      const session=owner?.session||active;
      session.thread.push({role:'notice',content,refs:[],citations});session.updated=Date.now();session.scroll=null;
      owners.delete(id);
      app.toast(changed?content:content+' 请刷新查看最新状态。');
    }finally{processing.delete(id);draw()}
  }
  function reuse(session,m){
    if(!m||!retained(m)||unreadable(session))return app.toast('原引用已不可用，请重新选择资料。');
    saveBox();panel='';picker=null;
    if(session.draft&&session.draft!==m.content)session=makeSession(session.scope);
    follow=false;swap(session);
    session.refs=m.refs.filter(id=>id!==session.scope.id);session.draft=m.content;
    if(textarea()&&pane.dataset.owner===session.id)textarea().value=m.content;
    draw();textarea()?.focus();
  }
  async function handle(type,id){
    if(type==='chat'||type==='chatitem')return open(type==='chatitem'?id:undefined);
    if(type==='closechat')return close();
    if(!active)return;
    if(type==='newchat'){swap(makeSession(active.scope));draw();textarea()?.focus();return}
    if(type==='unref'){active.refs=active.refs.filter(x=>x!==id);picker=null;draw();textarea()?.focus();return}
    if(type==='example')return insert(examplesFor(active.scope,app.s)[Number(id)]||'');
    if(type==='approve'||type==='reject')return decide(id,type==='approve');
  }
  pane.addEventListener('click',e=>{
    const b=e.target.closest('[data-chat-act]');
    if(!b){
      if(!e.target.closest('.ai-picker,textarea')){picker=null;showPicker()}
      return;
    }
    const {chatAct:action,id}=b.dataset;
    switch(action){
      case 'refresh-models':void refreshConnection();break;
      case 'connect':
        // Keep an unfinished conversation when the user reopens the panel in settings.
        if(hasContent(active))follow=false;
        close();app.navigate('settings/ollama');break;
      case 'follow':follow=!follow;panel='';picker=null;draw();break;
      case 'detach':goGeneral();break;
      case 'switch':picker={index:0,query:'',scope:true};showPicker(true);break;
      case 'pick':picker=picker&&!picker.scope?null:{index:0,query:''};showPicker(true);break;
      case 'pick-close':picker=null;showPicker();textarea()?.focus();break;
      case 'add':addRef(id);break;
      case 'sessions':case 'pending':case 'back':
        saveBox();picker=null;panel=action==='back'||panel===action?'':action;draw();break;
      case 'running':case 'visit':{
        const record=action==='running'?busy?.session:sessions.get(id);
        if(!record||unreadable(record))return;
        follow=false;swap(record);panel='';draw();break;
      }
      case 'recover':{const o=owners.get(id);if(o)reuse(o.session,o.user);break}
      case 'reuse':reuse(active,active.thread[Number(id)]);break;
    }
  });
  pane.addEventListener('keydown',e=>{
    if(e.isComposing||composing)return;
    if(e.key==='Escape'&&(picker||panel)){
      e.preventDefault();e.stopPropagation();
      if(picker){picker=null;showPicker()}else{panel='';draw()}
      textarea()?.focus({preventScroll:true});return;
    }
    if(!['TEXTAREA','INPUT'].includes(e.target.tagName))return;
    if(picker&&['ArrowUp','ArrowDown','Enter'].includes(e.key)){
      e.preventDefault();e.stopPropagation();
      const n=picker.results.length;
      if(!n)return;
      if(e.key==='Enter')addRef(picker.results[picker.index].id);
      else{picker.index=(picker.index+n+(e.key==='ArrowDown'?1:-1))%n;showPicker()}
      return;
    }
    if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();request()}
  });
  window.addEventListener('beforeunload',e=>{
    if(![...sessions.values()].some(s=>s.draft.trim()))return;
    e.preventDefault();e.returnValue=true;
  });
  return {open,close,draw,handle};
}
