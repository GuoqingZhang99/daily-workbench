'use strict';

// Shipped directly as CommonJS. No Node filesystem access or Vault scan is needed.
const { Plugin, ItemView, Modal, PluginSettingTab, Setting, SecretComponent, Notice, requestUrl } = require('obsidian');

const VIEW = 'local-project-desk-view';
const ROOT = 'http://127.0.0.1:43130';
const UUID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const isId = value => typeof value === 'string' && UUID.test(value);
const active = item => !item.archived && !['done', 'cancelled', 'closed'].includes(item.state);
const canAct = item => item && item.kind === 'task' && active(item);
const urgency = ['未定', '低', '中', '高'];
const stateLabel = { open: '待办', doing: '进行中', waiting: '等待', paused: '暂停', planned: '筹备', active: '进行中', done: '完成' };
const originLabel = { note: '笔记', book: '阅读', life: '生活' };
const recordLabels = {goal:'目标',plan:'规划',project:'项目',task:'任务',book:'书籍',note:'笔记'};
// Keep the same shortcuts in the installed plugin and the distributed one.
// Only the optional collections below differ between editions.
const workspaceLinks = [
  ['全景工作区','panorama'], ['任务','tasks'], ['项目','projects'], ['计划与日历','calendar'],
  ['目标与规划','goals'], ['阅读与笔记','records/cards'], ['反馈','feedback'], ['复盘','review'],
  ['健身','fitness'], ['回收站','trash'], ['设置与数据','settings'],
  ['周排期','calendar/planner'], ['阅读与笔记 · 列表','records'], ['复盘中心','periods']
];
const destinations = [...workspaceLinks, ...[["领域工作区","folio"],["领域看板","domains"],["待跟进","monitor"],["规则与操作","rules"],["全部资料","database"]]];

class DeskError extends Error {
  constructor(message, status = 0) { super(message); this.status = status; }
}

function ensure(ok, text) {
  if (!ok) throw new DeskError(text, 400);
}

function message(error) {
  return error instanceof DeskError ? error.message : '未能完成操作。请检查本机工作台。';
}

function dateOK(day) {
  return /^(19|20|21)\d\d-\d\d-\d\d$/.test(day) &&
    Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0,10) === day;
}

function itemUrl(id) {
  ensure(isId(id), '记录标识无效。');
  return ROOT + '/#item/' + id;
}

function recordUrl(item) {
  ensure(item && isId(item.id) && !item.details?.private && Object.hasOwn(recordLabels,item.kind),'没有可用的资料库入口。');
  return ROOT + '/#record/' + item.id;
}

// Only transfer a selected single task. No checkbox in the original editor is rewritten.
function parseCapture(source = '') {
  const [first, ...rest] = source.trim().split(/\r?\n/);
  const checkbox = /^(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[([^\]]*)\](?:\s+|$)/u;
  const marker = first.match(checkbox);
  ensure(!marker || marker[1] === ' ', '只接受未勾选的 [ ] 行。其他状态请手动录入。');
  ensure(!rest.some(s => checkbox.test(s.trim())), '一次只捕获一项任务，请缩小选区。');
  const draft = { title: first.replace(checkbox, '').trim(), summary: rest.join('\n').trim(),
    parent: '', priority: 0, start: '', due: '', scheduled: '', warnings: [] };
  if (!marker) return draft;
  const dateKeys = { '📅': 'due', '🛫': 'start', '⏳': 'scheduled' };
  const priorities = { '🔺': 3, '⏫': 3, '🔼': 2, '🔽': 1, '⏬': 1 };
  draft.title = draft.title
    .replace(/(📅|🛫|⏳)\uFE0F?\s*(\d{4}-\d{2}-\d{2})(?![\dT])/gu, (raw, sign, iso) => {
      const key = dateKeys[sign];
      ensure(!draft[key] && dateOK(iso), '同类日期有重复或日期无效。请先选一项有效日期。');
      draft[key] = iso;
      return ' ';
    })
    .replace(/(🔺|⏫|🔼|🔽|⏬)\uFE0F?/gu, (_, sign) => {
      ensure(!draft.priority, '存在多个优先级，请先选定一个。');
      draft.priority = priorities[sign];
      return ' ';
    })
    .replace(/\s+/g, ' ').trim();
  if (/📅|🛫|⏳|🔁|⛔|🆔|✅|❌|\[(?:due|scheduled|start|priority)::/iu.test(draft.title)) {
    draft.warnings.push('未识别的标记会保留在标题中。不会自动创建重复任务或依赖关系。');
  }
  if (draft.scheduled) draft.warnings.push('⏳ 将加入指定日计划，不创建时间块。');
  return draft;
}

function context(state, rawId) {
  const items = state.items.filter(i => !i.details?.private);
  const byId = new Map(items.map(i => [i.id, i]));
  const bodyId = typeof rawId==='string' ? rawId.trim().toLowerCase() : '';
  const record = byId.get(bodyId);
  const body = state.bodies.find(b => b.target === bodyId);
  const usable = isId(bodyId) && record && !record.archived && Object.hasOwn(originLabel,record.kind) && body?.status === 'ok';
  const problems = { duplicate:'多份笔记使用了相同标识。', missing:'工作台尚未找到正文。', invalid:'正文标识或格式有误。' };
  const warning = !bodyId ? '普通笔记。捕获时不会自动绑定项目。' :
    usable ? '' : (problems[body?.status] || '未找到对应的有效记录。') + ' 已停用自动关联。';
  const related = new Set();
  if (usable) for (const edge of state.edges) {
    if (edge.role !== 'related') continue;
    if (edge.dst === bodyId) related.add(edge.src);
    if (edge.src === bodyId) related.add(edge.dst);
  }
  const projects = items.filter(i => i.kind === 'project' && !i.archived && related.has(i.id));
  const feedback = items.filter(i => i.kind==='feedback' && active(i) && related.has(i.id));
  const allTasks = items.filter(canAct);
  const projectIds = new Set(projects.map(p => p.id));
  const associated = allTasks.filter(t => related.has(t.id) || projectIds.has(t.parent));
  const commitments = new Set(state.commitments.filter(c => c.unit === 'day' && c.first === state.today && c.active).map(c => c.target));
  const slots = new Set(state.slots.filter(s => s.day === state.today).map(s => s.target));
  const reasons = t => [
    commitments.has(t.id) ? '已选今天' : '',
    slots.has(t.id) ? '有时段' : '',
    t.due && t.due <= state.today ? (t.due < state.today ? '逾期' : '今天到期') : ''
  ].filter(Boolean);
  const order=(a,b) => (a.due || '9999').localeCompare(b.due || '9999') || b.priority - a.priority;
  const today = allTasks.filter(t => reasons(t).length).sort(order);
  associated.sort((a,b)=>Number(!!reasons(b).length)-Number(!!reasons(a).length)||order(a,b));
  return { items, byId, note: usable ? record : null, warning, projects, feedback, associated, today, reasons };
}

function createActions(form, noteId) {
  const title = form.title.trim();
  const summary = form.summary.trim();
  ensure(title && title.length <= 240, '请填写不超过 240 个字符的任务名称。');
  ensure(summary.length <= 8000, '说明太长，请缩小选区。');
  for (const d of [form.start, form.due, form.scheduled]) ensure(!d || dateOK(d), '请检查日期。');
  ensure(!form.start || !form.due || form.start <= form.due, '开始日期不能晚于期限。');
  ensure(!form.parent || isId(form.parent), '项目标识无效。');
  ensure(!noteId || isId(noteId), '笔记标识无效。');
  const actions = [{
    op:'create', kind:'task', title, parent:form.parent || null, priority:form.priority,
    start:form.start || null, due:form.due || null, details:{summary}, links:noteId ? [noteId] : []
  }];
  if (form.scheduled) actions.push({op:'commit', unit:'day', day:form.scheduled, id:'$0'});
  return actions;
}

function askPayload(question, selection, contextId) {
  const text = question.trim(), excerpt = selection.trim();
  ensure(text && text.length <= 1200, '请填写不超过 1200 字的问题。');
  ensure(excerpt.length <= 3000, '请把摘录缩短到 3000 字以内。');
  ensure(!contextId || isId(contextId), '上下文标识无效。');
  const body = {message:text};
  if (excerpt) body.selection = excerpt;
  if (contextId) body.contextId = contextId;
  return body;
}

function tokenValue(raw) {
  const token=String(raw || '').trim();
  if (!token) throw new DeskError('先在插件设置中连接本机工作台。', 401);
  if (!/^[a-zA-Z0-9_-]{43}$/.test(token)) throw new DeskError('请输入本工作台生成的设备令牌。', 401);
  return token;
}

async function call(route, token, payload) {
  ensure(['state','command','ask'].includes(route), '请求地址无效。');
  const reading = route === 'state';
  ensure(reading === (payload === undefined), '请求参数有误。');
  const opts = { url:ROOT+'/api/'+route, method:reading?'GET':'POST', throw:false,
    headers:{Authorization:'Bearer '+tokenValue(token),Accept:'application/json'} };
  if (!reading) { opts.contentType='application/json'; opts.body=JSON.stringify(payload); }
  let timer, response;
  try {
    const timeout = new Promise((_,reject) => {
      timer=setTimeout(()=>reject(new Error('timeout')),route==='ask'?180000:12000);
    });
    response = await Promise.race([requestUrl(opts),timeout]);
  } catch {
    throw new DeskError(reading?'本机服务未连接。请启动项目工作台后刷新。':'没有收到回执。先检查结果，避免重复创建。');
  } finally { clearTimeout(timer); }
  if ([401,403].includes(response.status)) throw new DeskError('设备未授权或令牌已失效。请到插件设置中重新连接。', response.status);
  let data;
  try {data=JSON.parse(response.text)} catch {throw new DeskError('服务未返回可识别的数据，请在网页中核查。')}
  if (response.status===409) throw new DeskError('工作区已变化。请重新读取后比较，再决定是否提交。',409);
  if (response.status<200 || response.status>=300) {
    throw new DeskError(typeof data?.error==='string'? data.error.slice(0,300) : '工作台未接受操作。',response.status);
  }
  if (reading && !(typeof data?.workspace==='string' && Number.isSafeInteger(data.version) && dateOK(data.today)
    && ['items','edges','bodies','slots','commitments','progress'].every(k=>Array.isArray(data[k])))) {
    throw new DeskError('工作台版本不兼容，请更新插件与服务。', 422);
  }
  if (route==='command' && !Number.isSafeInteger(data?.version)) throw new DeskError('提交状态未知，请在网页中检查记录。');
  if (route==='ask' && typeof data?.answer!=='string') throw new DeskError('助手未返回回答，请打开工作台查看。');
  return data;
}

// The request ID survives a lost response. A changed draft always needs a new request.
class Draft {
  constructor(state) { this.base = state.version; this.workspace = state.workspace; }
  packet(actions) {
    const key = JSON.stringify(actions);
    if (this.key !== key) {
      this.key = key;
      this.payload = {requestId:crypto.randomUUID(),base:this.base,actions};
    }
    return this.payload;
  }
}

function node(parent, tag, text, cls) {
  const el = parent.ownerDocument.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (cls) el.className = cls;
  parent.appendChild(el);
  return el;
}
function action(parent, text, fn, cls) {
  const button = node(parent, 'button', text, cls);
  button.type = 'button';
  button.addEventListener('click', async () => {
    if (button.disabled) return;
    button.disabled = true;
    try { await fn(); }
    catch(e){ new Notice(message(e)); }
    finally { button.disabled = false; }
  });
  return button;
}
function href(parent, text, url, cls) {
  const a = node(parent, 'a', text, cls);
  a.href = url;
  a.target = '_blank';
  a.rel = 'noreferrer noopener';
  return a;
}
function field(parent, name, type, value = '') {
  const label = node(parent,'label',undefined,'lpd-field');
  node(label,'span',name);
  const el = node(label, type === 'textarea' || type === 'select' ? type : 'input');
  if (el.tagName === 'INPUT') el.type = type;
  if (type === 'checkbox') el.checked = !!value;
  else el.value = value;
  return el;
}
function option(select, value, name) {
  node(select, 'option', name).value = value;
}
function projectPicker(parent, data, name, selected = '') {
  const sel = field(parent,name,'select');
  option(sel,'','不指定项目');
  for (const i of data.items) {
    if (i.kind !== 'project' || !active(i)) continue;
    const plan = data.byId.get(i.parent);
    option(sel, i.id, i.title + (plan ? ' · '+plan.title : '')+' · '+i.id.slice(0,6));
  }
  sel.value = selected;
  return sel;
}
function noteId(app,file) {
  return file && file.extension === 'md' ? app.metadataCache.getFileCache(file)?.frontmatter?.body_id : null;
}

// Links navigate in the owner's browser. Do not request the underlying
// databases, formula results or sensitive fields with the device token.
function recordLink(parent,item,label='资料页') {
  if(!item||!Object.hasOwn(recordLabels,item.kind)||item.details?.private||!isId(item.id))return;
  const a=href(parent,label,recordUrl(item),'lpd-record');
  a.title='打开完整资料页 · '+item.title;
}
function navigation(parent,data) {
  const details=node(parent,'details',undefined,'lpd-links');
  node(details,'summary','工作台与资料');
  const nav=node(details,'div',undefined,'lpd-jumps');
  for(const [name,route] of destinations)href(nav,name,ROOT+'/#'+route);
  if(!data)return;
  const q=field(details,'搜索可见记录，打开完整资料页','search');
  q.placeholder='项目、任务、书名或笔记';
  q.autocomplete='off';
  const list=node(details,'div',undefined,'lpd-match');
  q.addEventListener('input',()=>{
    list.replaceChildren();
    const value=q.value.trim().toLowerCase();
    if(!value)return;
    const matches=data.items.filter(i=>!i.archived&&Object.hasOwn(recordLabels,i.kind)&&i.title.toLowerCase().includes(value));
    for(const i of matches.slice(0,12)){
      const project=data.byId.get(i.parent);
      recordLink(list,i,recordLabels[i.kind]+' · '+i.title+(project?' / '+project.title:'')+' · '+i.id.slice(0,6));
    }
    if(!matches.length)node(list,'small','没有匹配的可见记录。');
    if(matches.length>12)node(list,'small','还有其他结果，请缩小范围。');
  });
}

// Capture the version and target IDs at preview time. A background refresh may not
// silently rebase a modal the user is already editing.
class ReviewModal extends Modal {
  constructor(plugin,state,bodyId,mode,source) {
    super(plugin.app);
    this.plugin=plugin;
    this.state=state;
    this.mode=mode;
    this.source=source;
    this.data=context(state,bodyId);
    this.request=new Draft(state);
    this.generation=plugin.generation;
  }
  onOpen() {
    this.titleEl.textContent = {create:'新建任务',done:'确认完成任务',ask:'询问本机助手'}[this.mode];
    this.contentEl.classList.add('lpd','lpd-form');
    if (this.mode==='ask') this.ask();
    else if (this.mode==='done') this.done();
    else this.create();
  }
  onClose() { this.closed=true; this.contentEl.replaceChildren(); }
  async submit(route,payload) {
    ensure(this.plugin.generation===this.generation,'连接已更换，请重新打开。');
    const answer=await this.plugin.request(route,payload);
    ensure(this.plugin.generation===this.generation,'连接已更换，结果请在网页中核查。');
    return answer;
  }
  footer(submitLabel,getActions) {
    const root=this.contentEl;
    const info=node(root,'div','','lpd-message');
    const actions=node(root,'div',undefined,'lpd-actions');
    action(actions, '取消',()=>this.close());
    const submit=action(actions,submitLabel,async()=>{
      if (this.blocked) return;
      try {
        const packet=this.request.packet(getActions());
        if (this.uncertain && this.uncertain !== packet.requestId) {
          this.blocked=true;
          info.textContent='草稿已更改，原请求的结果未知。请先在网页核查。';
          href(actions,'打开工作台',ROOT);
          return;
        }
        info.textContent='正在保存…';
        const response=await this.submit('command',packet);
        this.plugin.refresh();
        if (this.closed) return;
        this.close();
        new Notice(this.mode==='done'?'任务已完成。':'任务已保存。原笔记保持不变。');
        return response;
      } catch(error) {
        if (this.closed) return;
        info.textContent=message(error);
        if (error.status===409 || error.status===401 || error.status===403) {
          this.blocked=true;
          submit.hidden=true;
          this.plugin.refresh();
          node(root,'p','此窗口保留原内容。请复制需要的文字，关闭后按最新内容重新操作。','lpd-muted');
          href(actions,'核查工作台',ROOT);
        } else if (!error.status || error.status>=500) {
          this.uncertain=this.request.payload?.requestId;
          submit.textContent='使用原请求号重试';
        }
      }
    },'mod-cta');
  }
  done() {
    const task=this.source,root=this.contentEl;
    node(root,'strong',task.title);
    const p=this.data.byId.get(task.parent);
    if (p) node(root,'p','项目 · '+p.title);
    if (p?.details?.nextId===task.id) node(root,'p','它是当前下一步。完成后项目会提示补选下一步。','lpd-muted');
    node(root,'p','同步到日计划和项目统计。不会改写笔记中的复选框。','lpd-muted');
    this.footer('标为完成',()=>[{op:'state',id:task.id,rev:task.rev,state:'done'}]);
  }
  create() {
    const root=this.contentEl,draft=this.source;
    node(root,'p','检查下面的字段后再保存。原笔记中的任务行不会与工作台双向同步。','lpd-muted');
    for (const warning of draft.warnings) node(root,'p',warning,'lpd-message');
    const title=field(root,'任务名称','text',draft.title);
    const relevant=this.data.projects.filter(active);
    const parent=projectPicker(root,this.data,'所属项目',relevant.length===1?relevant[0].id:'');
    const row=node(root,'div',undefined,'lpd-grid');
    const priority=field(row,'优先级','select');
    urgency.forEach((name,n)=>option(priority,String(n),name));
    priority.value = String(draft.priority);
    const start=field(row,'开始日期','date',draft.start);
    const scheduled=field(row,'日计划','date',draft.scheduled);
    const due=field(row,'截止日期','date',draft.due);
    const summary=field(root,'补充说明','textarea',draft.summary);
    const note=this.data.note;
    const bind=note && field(root,'关联笔记「'+note.title+'」','checkbox',true);
    if (!note) node(root,'p',this.data.warning,'lpd-muted');
    const duplicate=field(root,'已存在同名任务。仍要在这个项目下另建一项','checkbox',false);
    const checkDuplicates=()=>{
      const exists=this.data.items.some(i=>canAct(i)&&i.title===title.value.trim()&&(i.parent||'')===parent.value);
      duplicate.parentElement.hidden=!exists;
      duplicate.checked=false;
    };
    checkDuplicates();
    parent.addEventListener('change',checkDuplicates);
    title.addEventListener('input',checkDuplicates);
    this.footer('保存任务',()=>{
      ensure(duplicate.parentElement.hidden||duplicate.checked,'已有同名待办，请先核实。');
      return createActions({title:title.value,priority:Number(priority.value),start:start.value,due:due.value,
        scheduled:scheduled.value,parent:parent.value,summary:summary.value},bind?.checked?note.id:null);
    });
    title.focus();
  }
  ask() {
    const root=this.contentEl;
    node(root,'p','只把下方摘录、问题和所选项目发给本机工作台。助手还会检索工作台中的非私密信息。','lpd-muted');
    const body=field(root,'已授权摘录，可删除','textarea',this.source);
    const project=projectPicker(root,this.data,'项目上下文');
    const question=field(root,'问题或操作要求','textarea');
    question.placeholder='例如，把第一项修改意见整理成明天的任务';
    const info=node(root,'div','','lpd-message');
    const controls=node(root,'div',undefined,'lpd-actions');
    action(controls,'关闭',()=>this.close());
    const answer=node(root,'div',undefined,'lpd-result');
    const send=action(controls,'发送给本机助手',async()=>{
      try {
        const data=askPayload(question.value,body.value,project.value);
        answer.replaceChildren();
        info.textContent='本机助手正在处理…';
        const res=await this.submit('ask',data);
        if (this.closed) return;
        info.textContent='';
        node(answer,'p',res.answer);
        if (typeof res.rewrite?.after==='string') {
          node(answer,'strong','改写建议 · 未改动笔记');
          node(answer,'p',res.rewrite.after);
        }
        for (const r of res.citations||[]) if (isId(r.id)) href(answer,r.title,itemUrl(r.id),'lpd-cite');
        if (res.proposal) {
          node(answer,'strong','待确认 · 未写入');
          for (const step of res.proposal.summary||[]) node(answer,'p',step.description);
          href(answer,'到网页审阅或取消提议',ROOT+'/#assistant');
          send.hidden=true;
        }
      } catch(error){if(!this.closed)info.textContent=message(error);}
    },'mod-cta');
    question.focus();
  }
}

class DeskView extends ItemView {
  constructor(leaf,plugin){super(leaf);this.plugin=plugin;this.serial=0;}
  getViewType(){return VIEW;}
  getDisplayText(){return '项目工作台';}
  getIcon(){return 'panels-top-left';}
  async onOpen(){
    this.closed=false;
    this.contentEl.classList.add('lpd');
    this.registerInterval(window.setInterval(()=>{
      if (!this.closed && this.contentEl.isConnected && this.contentEl.getClientRects().length) void this.refresh(false);
    },20000));
    await this.refresh();
  }
  async onClose(){this.closed=true;this.serial++;this.contentEl.replaceChildren();}
  header(root){
    const nav=node(root,'div',undefined,'lpd-actions');
    href(nav,'项目工作台',ROOT,'lpd-brand');
    action(nav,'刷新',()=>this.refresh());
  }
  async refresh(force=true) {
    if (this.closed || (this.loading&&!force)) return;
    this.loading=true;
    const seq=++this.serial, root=this.contentEl;
    if(!root.childElementCount) node(root,'p','正在连接本机工作台…','lpd-muted');
    try {
      const state=await this.plugin.request('state');
      if(this.closed || seq!==this.serial)return;
      const raw=noteId(this.app,this.app.workspace.getActiveFile());
      const stamp=[state.workspace,state.version,state.today,raw].join('/');
      if(!force&&this.stamp===stamp)return;
      this.stamp=stamp;
      const data=context(state,raw);
      const scroll=root.scrollTop;
      root.replaceChildren();
      this.header(root);
      node(root,'p',(state.demo?'演示数据 · ':'')+state.today+' · '+state.zone,'lpd-muted');
      navigation(root,data);
      const tools=node(root,'div',undefined,'lpd-actions');
      action(tools,'新任务',()=>this.plugin.openDraft('create',noteId(this.app,this.app.workspace.getActiveFile()),parseCapture()),'mod-cta');
      action(tools,'问助手',()=>this.plugin.openDraft('ask',raw,''));
      const box=node(root,'section',undefined,'lpd-context');
      if(data.note) {
        node(box,'small',originLabel[data.note.kind]+' · 当前正文');
        const current=node(box,'div',undefined,'lpd-actions');
        href(current,data.note.title,itemUrl(data.note.id),'lpd-title');
        recordLink(current,data.note);
        for(const p of data.projects){
          const block=node(box,'div',undefined,'lpd-project');
          const line=node(block,'div',undefined,'lpd-actions');
          href(line,p.title,itemUrl(p.id),'lpd-title');
          recordLink(line,p);
          const progress=state.progress.find(r=>r.project===p.id&&r.id===p.details.progressId);
          if(progress){
            node(block,'p',progress.result);
            node(block,'small',progress.effective+' · '+progress.evidence);
            if(progress.source){
              const src=data.byId.get(progress.source);
              const body=state.bodies.find(r=>r.target===progress.source);
              if(!src||src.archived||src.rev!==progress.source_rev||(body&&body.status!=='ok')||(body?.hash||null)!==progress.source_hash){
                node(block,'small','现有依据发生变化，请在项目页复查。','lpd-message');
              }
            }
            if(progress.blocker)node(block,'p','阻碍 · '+progress.blocker);
          }else node(block,'small','进展尚未确认');
          const next=data.byId.get(p.details.nextId);
          const tasks=data.items.filter(i=>i.kind==='task' && i.parent===p.id && i.state!=='cancelled' && (!i.archived||i.state==='done'));
          node(block,'small',tasks.length?'任务完成 '+tasks.filter(i=>i.state==='done').length+' / '+tasks.length:'尚未建立任务');
          if(next)href(block,'下一步 · '+next.title,itemUrl(next.id));
          else node(block,'p','下一步 · '+(p.details.nextText||'待补充'));
        }
        if(!data.projects.length)node(box,'p','当前笔记尚未直接关联项目。','lpd-muted');
        for(const f of data.feedback)href(box,'关联反馈 · '+f.title,itemUrl(f.id),'lpd-cite');
      }else node(box,'p',data.warning,'lpd-muted');
      const already=new Set();
      const tasks=(title,rows,empty)=>{
        const list=node(root,'section');
        node(list,'h5',title+' · '+rows.length);
        if(!rows.length)node(list,'p',empty,'lpd-muted');
        for(const task of rows.slice(0,12)){
          already.add(task.id);
          const row=node(list,'div',undefined,'lpd-task');
          const detail=node(row,'div');
          href(detail,task.title,itemUrl(task.id));
          const project=data.byId.get(task.parent);
          if(project)href(detail,project.title,itemUrl(project.id),'lpd-cite');
          const flags=[...data.reasons(task),task.due,task.priority?'优先级'+urgency[task.priority]:'',stateLabel[task.state]].filter(Boolean);
          node(detail,'small',flags.join(' · '));
          const controls=node(row,'div',undefined,'lpd-task-actions');
          action(controls,'完成',()=>new ReviewModal(this.plugin,state,raw,'done',task).open());
          recordLink(controls,task);
        }
        if(rows.length>12)href(list,'在网页中查看其他任务',ROOT);
      };
      if(data.note)tasks('本笔记与关联项目',data.associated,'尚无关联的待办。');
      tasks(data.note?'今天其他待办':'今天待办',data.today.filter(t=>!already.has(t.id)),'今天没有其他待办。');
      root.scrollTop=scroll;
    } catch(e){
      if(seq!==this.serial||this.closed)return;
      this.stamp='';
      root.replaceChildren();
      this.header(root);
      navigation(root);
      node(root,'p',message(e),'lpd-message');
      node(root,'p','从「设置 → 项目工作台」配置设备令牌。未连接时可以继续编辑本地正文。','lpd-muted');
    } finally {if(seq===this.serial)this.loading=false;}
  }
}

class DeskSettings extends PluginSettingTab {
  constructor(plugin){super(plugin.app,plugin);this.plugin=plugin;}
  display(){
    const p=this.plugin,box=this.containerEl;
    box.replaceChildren();
    new Setting(box).setName('本机项目工作台').setHeading();
    node(box,'p','先在本机网页生成 Obsidian 设备令牌。插件只连接 '+ROOT+'。');
    href(box,'打开本机网页',ROOT);
    if (SecretComponent && this.app.secretStorage?.getSecret && Setting.prototype.addComponent){
      new Setting(box)
        .setName('设备令牌')
        .setDesc('选择或新建工作台专用密钥。插件配置只保存密钥名称，请勿选用其他服务的密钥。')
        .addComponent(el=>new SecretComponent(this.app,el).setValue(p.secretName).onChange(async name=>{
          p.secretName=name || '';
          p.session='';
          p.changeDevice();
          await p.saveData({secretName:p.secretName});
        }));
    } else node(box,'p','此版本没有可用的密钥选择器。请使用仅本次会话的连接。');
    new Setting(box)
      .setName('仅本次会话')
      .setDesc('优先使用本次输入。令牌不会写入插件设置文件。清空后可恢复上方密钥。')
      .addText(input=>{
        input.inputEl.type='password';
        input.inputEl.autocomplete='off';
        input.setPlaceholder('输入后按回车').inputEl.addEventListener('keydown',e=>{
          if(e.key!=='Enter')return;
          e.preventDefault();
          try{
            p.session=tokenValue(input.getValue());
            input.setValue('');
            p.changeDevice();
            new Notice('已切换到本次会话令牌。可点击测试连接。');
          }catch(err){new Notice(message(err));}
        });
      }).addButton(button=>button.setButtonText('清空会话').onClick(()=>{p.session='';p.changeDevice();}));
    new Setting(box).setName('验证连接').setDesc('只读取工作区摘要。')
      .addButton(button=>button.setButtonText('测试连接').onClick(async()=>{
        try{
          const s=await p.request('state');
          new Notice((s.demo?'演示':'个人')+'工作区已连接 · '+s.today);
        }catch(e){new Notice(message(e));}
      }));
  }
}

class DeskPlugin extends Plugin {
  async onload(){
    const saved=await this.loadData();
    this.secretName=typeof saved?.secretName==='string'?saved.secretName:'';
    this.session='';
    this.generation=0;
    this.registerView(VIEW,leaf=>new DeskView(leaf,this));
    this.addSettingTab(new DeskSettings(this));
    this.addRibbonIcon('panels-top-left','打开项目工作台',()=>this.openView());
    this.addCommand({id:'show-panel',name:'打开工作台',callback:()=>this.openView()});
    this.addCommand({id:'new-task',name:'新建任务',callback:()=>this.openDraft('create',noteId(this.app,this.app.workspace.getActiveFile()),parseCapture())});
    this.addCommand({id:'capture-selection',name:'将选区或当前任务行转为任务',editorCallback:(editor,view)=>{
      try{
        const value=editor.getSelection().trim()||editor.getLine(editor.getCursor().line);
        ensure(value.trim(),'请先选择文字或将光标放在任务行。');
        this.openDraft('create',noteId(this.app,view.file),parseCapture(value));
      }catch(e){new Notice(message(e));}
    }});
    this.addCommand({id:'ask-selection',name:'将选中摘录交给本机助手',editorCallback:editor=>{
      const text=editor.getSelection().trim();
      if(!text)return new Notice('请先选中要发送的文字。');
      this.openDraft('ask',null,text);
    }});
    this.registerEvent(this.app.workspace.on('file-open',()=>this.refresh()));
    this.registerEvent(this.app.metadataCache.on('changed',file=>{
      if(file!==this.app.workspace.getActiveFile())return;
      clearTimeout(this.metadataTimer);
      this.metadataTimer=setTimeout(()=>this.refresh(),700);
    }));
  }
  onunload(){this.generation++;this.session='';clearTimeout(this.metadataTimer);}
  request(route,payload){
    const token=this.session || (this.secretName && this.app.secretStorage?.getSecret(this.secretName));
    return call(route,token,payload);
  }
  changeDevice(){this.generation++;this.refresh();}
  refresh(){
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW)){
      if (leaf.view instanceof DeskView) void leaf.view.refresh();
    }
  }
  async openDraft(mode,rawId,source) {
    try {
      const g=this.generation;
      const state=await this.request('state');
      ensure(this.generation===g,'工作区已更换。请重新打开。');
      new ReviewModal(this,state,rawId,mode,source).open();
    }catch(e){new Notice(message(e));}
  }
  async openView(){
    const space=this.app.workspace;
    let leaf=space.getLeavesOfType(VIEW)[0];
    if(!leaf){
      leaf=space.getRightLeaf(false);
      if(!leaf)return new Notice('当前窗口无法打开侧栏。');
      await leaf.setViewState({type:VIEW,active:true});
    }
    await space.revealLeaf(leaf);
    this.refresh();
  }
}

module.exports = DeskPlugin;
