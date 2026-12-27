import {stageLabel} from './task-state.js';
import {I,h,labels,kinds,names} from './ui.js';

const groups=[
  ['evidence','进度依据','flag','还没有确认过进展。更新进展时可以指定资料来源。'],
  ['study','关联笔记','note','还没有关联笔记。'],
  ['books','关联书籍','book','没有直接关联或经任务、笔记引用的书籍。'],
  ['life','生活记录','home','还没有关联生活记录。'],
  ['tasks','任务材料','list','没有找到任务关联的资料或有文字的执行记录。'],
  ['feedback','反馈','feedback','没有可显示的反馈。']
];
const stateByView=new WeakMap();
const reverse=(edge,id)=>edge.src===id?edge.dst:edge.src;
const visible=i=>i&&!i.details?.private&&!i.details?.trashedAt;
const archive=i=>i.archived?' · 已归档':'';
const short=(value,n=180)=>String(value??'').length>n?String(value).slice(0,n)+'…':String(value??'');
const date=(value,zone)=>{
  if(!value)return '';
  if(typeof value==='object')return date(value.start,zone);
  if(/^\d{4}-\d{2}-\d{2}$/.test(value))return value;
  if(Number.isNaN(+new Date(value)))return '';
  return new Date(value).toLocaleString('zh-CN',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
};
const proofChanged=(source,body,fact)=>!!fact.source&&(!source||source.archived||source.rev!==fact.source_rev||
  !!body&&body.status!=='ok'||(body?.hash||null)!==(fact.source_hash||null));
function neighbourMap(s){
  const m=new Map();
  for(const edge of s.edges){
    if(!['related','responds'].includes(edge.role))continue;
    for(const id of [edge.src,edge.dst]){
      const item=s.map.get(reverse(edge,id));
      if(!item)continue;
      if(!m.has(id))m.set(id,[]);
      m.get(id).push({item,role:edge.role});
    }
  }
  return m;
}
// Use each recorded edge exactly as its source describes it. A book cited in
// a project note is discoverable, without changing its project membership.
function contextModel(s,project){
  const adjacency=neighbourMap(s);
  const owned=(s.children.get(project.id)||[]).filter(i=>i.kind==='task');
  const entries=new Map(),hidden=new Set();
  const notes=new Set(),books=new Set();
  const bodies=new Map(s.bodies.map(b=>[b.target,b]));
  const add=(ref,group,path)=>{
    const core=s.map.get(ref?.id);
    if(!visible(core)){
      if(core?.kind==='feedback'&&core.details.private)hidden.add(core.id);
      return;
    }
    if(!entries.has(ref.id))entries.set(ref.id,{
      id:core.id,title:core.title,item:core,kind:core.kind,
      groups:new Set(),paths:new Set(),updated:core.updated
    });
    const entry=entries.get(core.id);
    entry.groups.add(group);entry.paths.add(path);
    if(entry.kind==='book')books.add(entry.id);
    if(entry.kind==='note')notes.add(entry.id);
    return entry;
  };
  const collect=(id,path)=>{
    for(const {item,role} of adjacency.get(id)||[]){
      if(!['note','life','book','feedback'].includes(item.kind))continue;
      const group=({note:'study',life:'life',book:'books',feedback:'feedback'})[item.kind];
      const origin=role==='responds'?'采纳后跟进 · '+path:path;
      const entry=add(item,group,origin);
      if(entry&&id!==project.id&&item.kind!=='feedback')entry.groups.add('tasks');
    }
  };
  collect(project.id,'项目直接关联');
  for(const task of owned){
    collect(task.id,'任务 · '+task.title+archive(task));
    if(task.details.summary?.trim())add(task,'tasks','任务附注');
  }
  const proofs=[];
  for(const fact of s.progress){
    if(fact.project!==project.id||fact.privateSource)continue;
    const source=s.map.get(fact.source),body=bodies.get(fact.source);
    if(source?.details.private)continue;
    proofs.push({id:fact.id,title:fact.evidence||fact.result,fact,item:visible(source)?source:null,
      current:project.details.progressId===fact.id,changed:proofChanged(source,body,fact),
      kind:'evidence',groups:new Set(['evidence']),paths:new Set(),updated:fact.confirmed});
    const group=({book:'books',note:'study',life:'life'})[source?.kind];
    if(group)add(source,group,'进展依据 · '+fact.effective);
  }
  // Stop after one contextual hop. A book reached through a cited note
  // must not pull the book's other notes into an unrelated project.
  const directlyLinkedBooks=[...books];
  for(const id of notes){
    for(const {item} of adjacency.get(id)||[]){
      if(item.kind==='book')add(item,'books','经笔记 · '+s.map.get(id).title);
    }
  }
  for(const id of directlyLinkedBooks){
    for(const {item} of adjacency.get(id)||[]){
      if(item.kind==='note')add(item,'study','经书籍 · '+s.map.get(id).title);
    }
  }
  const tasks=new Map(owned.map(i=>[i.id,i]));
  const activities=s.activities.filter(a=>tasks.has(a.target)&&a.note?.trim()&&['timer','attempt'].includes(a.kind)).map(a=>{
    const task=tasks.get(a.target);
    return {id:a.id,item:task,activity:a,title:short(a.note,80),kind:'activity',groups:new Set(['tasks']),
      paths:new Set(['任务 · '+task.title+archive(task)]),updated:a.at};
  });
  const list=group=>[...entries.values(),...proofs,...activities].filter(x=>x.groups.has(group)).sort((a,b)=>
    Number(!!b.current)-Number(!!a.current)||
    (b.updated||'').localeCompare(a.updated||''));
  return {project,owned,bodies,add,list,hidden,proofs,entries};
}
function backLinks(s,item){
  const adjacency=neighbourMap(s),projects=new Map();
  const add=(p,via)=>{
    if(p?.kind!=='project'||!visible(p))return;
    let x=projects.get(p.id);
    if(!x){x={id:p.id,title:p.title,archived:p.archived,paths:new Set()};projects.set(p.id,x)}
    x.paths.add(via);
  };
  if(item.kind==='task')add(s.map.get(item.parent),'所属项目');
  for(const {item:other} of adjacency.get(item.id)||[]){
    if(!visible(other))continue;
    if(other.kind==='project')add(other,'直接关联');
    if(other.kind==='task')add(s.map.get(other.parent),'经任务 · '+other.title);
    if(item.kind==='book'&&other.kind==='note'||item.kind==='note'&&other.kind==='book'){
      const via='经'+labels[other.kind]+' · '+other.title;
      for(const {item:next} of adjacency.get(other.id)||[]){
        if(!visible(next))continue;
        if(next.kind==='project')add(next,via);
        if(next.kind==='task')add(s.map.get(next.parent),via+' → 任务 · '+next.title);
      }
      for(const fact of s.progress)if(fact.source===other.id)add(s.map.get(fact.project),via+' → 进度依据');
    }
  }
  for(const fact of s.progress)if(fact.source===item.id)add(s.map.get(fact.project),'进度依据 · '+fact.effective);
  return {projects,add};
}
function originLabel(x){
  return ({feedback:'反馈摘要',activity:x.activity?.kind==='timer'?'计时小结':'尝试记录',evidence:x.current?'当前依据':'历史依据'})[x.kind]||labels[x.kind]||'资料';
}
const attr=(k,v)=>v!=null&&v!==''?`<div><dt>${h(k)}</dt><dd>${h(v)}</dd></div>`:'';
const button=(key,text,id='',icon='',props='')=>`<button type="button" data-pc="${key}" data-pc-id="${h(id)}" ${props}>${icon?I(icon,15):''}${text}</button>`;
const sourceLink=(path,id,label,icon)=>`<a href="#${path}/${h(id)}">${I(icon,14)}${h(label)}</a>`;
const when=(i,s)=>date(i?.updated,s.zone);
const latestDate=(body,i,s)=>date(body?.updated>i?.updated?body.updated:i?.updated,s.zone);
const pathList=paths=>[...paths].map(p=>`<span>${h(p)}</span>`).join('');
const headerBar=(model,tab)=>{
  const current=model.proofs.find(x=>x.current);
  return `<div class="pc-bar"><strong>${I('stack',17)}项目资料</strong>
    <div class="pc-tabs">${groups.map(([key,label,glyph])=>{
      const total=key==='feedback'||key==='evidence'?model.list(key).length:null;
      const stale=key==='evidence'&&current?.changed;
      return button('group',h(label)+(total?`<small>${total}</small>`:'')+(stale?'<em>待复查</em>':''),key,glyph,
        `aria-expanded="${key===tab}" aria-controls="pc-detail"`);
    }).join('')}</div></div>`;
};
function projectBack(rows){
  if(!rows.length)return '';
  return `<div class="pc-back"><span>${I('back',15)}关联项目</span>${rows.map(p=>
    `<a href="#item/${h(p.id)}" title="${h([...p.paths].join(' / '))}"><strong>${h(p.title+archive(p))}</strong><small>${h(short([...p.paths][0],38))}</small></a>`).join('')}</div>`;
}
function itemLine(s,x,selected){
  const glyph=kinds[x.kind]||({evidence:'flag',activity:'clock'})[x.kind]||'note';
  const hint=x.fact?x.fact.effective:x.activity?.day||x.item?.details?.on||x.item?.details?.received||x.item?.details?.author||'';
  return `<button type="button" data-pc="show" data-pc-id="${h(x.id)}" aria-pressed="${x.id===selected}" class="pc-line">
    ${I(glyph,16)}<span><strong>${h(x.title)}</strong>
    <small>${h(originLabel(x))}${hint?' · '+h(hint):''}${x.changed?' · 待复查':''}${x.item?.archived?' · 已归档':''}</small></span>${I('right',13)}</button>`;
}
function metrics(i){
  const d=i.details;
  if(i.kind==='book')return attr('作者',d.author)+attr('状态',names[i.state])+
    attr('阅读位置',(d.position||0)+' / '+(d.pages||'未定')+' '+(d.unit||'页'));
  if(i.kind==='task')return attr('状态',stageLabel(i))+attr('期限',i.due)+
    attr('预计用时',d.estimate?d.estimate+' 分钟':'');
  return attr('日期',d.on);
}
function details(s,model,x){
  const i=x.item,body=model.bodies.get(i?.id),fact=x.fact,act=x.activity;
  const title=originLabel(x);
  let values='',summary='',links='',extra='';
  if(fact){
    values=attr('发生日',fact.effective)+attr('确认时间',date(fact.confirmed,s.zone))+
      attr('来源',i?.title||(!fact.source?'手动填写':'原资料已不可用'));
    if(i)values+=attr('来源更新',latestDate(body,i,s))+
      attr('核对状态',x.changed?'来源已变化，保留原确认结果':'确认后来源未变');
    summary=fact.result;
    if(fact.source_hash&&(body?.hash!==fact.source_hash||body?.status!=='ok')&&i&&['note','book','life'].includes(i.kind))
      extra+=button('past','确认时原文',x.id,'clock');
  }else if(act){
    values=attr('发生日',act.day)+attr('记录时间',date(act.at,s.zone))+attr('用时',act.minutes?act.minutes+' 分钟':'');
    summary=act.note;
  }else if(x.kind==='feedback'){
    values=attr('处理状态',names[i.state])+attr('收到日期',i.details.received)+attr('复查日',i.details.checkOn)+attr('更新时间',when(i,s));
    summary=short(i.details.shareable||i.details.summary||'尚未填写摘要。',180);
  }else{
    values=metrics(i)+attr('资料更新',when(i,s));
    if(body)values+=attr('正文更新',body.status==='ok'?date(body.updated,s.zone):'文件异常，需检查');
    if(i?.kind==='note'||i?.kind==='life')values+=attr('记录来源',i.details.source||i.details.category);
    summary=short(i.details.summary,260);
    if(i.archived)values+=attr('归档','已归档');
  }
  if(i&&visible(i)){
    links+=sourceLink('item',i.id,labels[i.kind]+'详情',kinds[i.kind]);
    if(body?.status==='ok'&&['note','book','life'].includes(i.kind))extra+=button('text','当前原文',x.id,'note');
  }
  if(!fact&&!act&&visible(i)&&['book','note','task','life'].includes(i.kind))
    links+=sourceLink('record',i.id,'在全景工作区查看','expand');
  return `<div class="pc-origin">${h(title)}${x.changed?'<em>待复查</em>':''}</div>
    <h3>${h(x.title)}</h3>${x.paths.size?`<div class="pc-paths">${pathList(x.paths)}</div>`:''}
    ${summary&&summary!==x.title?`<p>${h(summary)}</p>`:''}<dl>${values}</dl>
    <div class="pc-action">${links}${extra}</div><div data-pc-preview></div>`;
}
function mountGroup(s,model,view){
  const rows=model.list(view.group);
  if(!rows.some(x=>x.id===view.focus))view.focus=rows[0]?.id;
  const hidden=model.hidden.size&&view.group==='feedback'?`<div class="pc-private">${I('lock',14)}私密反馈已隐藏</div>`:'';
  const paged=rows.slice(0,view.limit);
  const remaining=rows.length-paged.length;
  const list=`<div class="pc-choices" aria-label="选择资料">
    ${paged.map(x=>itemLine(s,x,view.focus)).join('')}${remaining>0?button('more','再显示 '+Math.min(remaining,40)+' 条','','down'):''}</div>`;
  const prompt=groups.find(g=>g[0]===view.group)?.[3];
  return `<div id="pc-detail">${hidden}${rows.length?`<div class="pc-columns">${list}<section class="pc-show" aria-label="资料预览"></section></div>`:
    `<div class="pc-empty">${h(prompt)}</div>`}</div>`;
}
function bindProjectContext(app,root,anchor=root.querySelector('#project-context')){
  const {s,v}=app,item=s.map.get(v.id);
  if(!anchor||v.name!=='item'||!visible(item)||!['project','book','task','note','life'].includes(item.kind))return;
  const current=()=>anchor.isConnected&&app.v===v&&app.s.workspace===s.workspace&&app.s.version===s.version;
  if(item.kind!=='project'){
    anchor.innerHTML=projectBack([...backLinks(s,item).projects.values()]);
    return;
  }
  if(!stateByView.has(v))stateByView.set(v,{group:'',focus:'',limit:40});
  const view=stateByView.get(v),model=contextModel(s,item);
  let previewId=0;
  const show=id=>{
    const x=model.entries.get(id)||model.list(view.group).find(i=>i.id===id);
    const target=anchor.querySelector('.pc-show');
    if(!target||!x?.groups.has(view.group))return;
    previewId++;
    view.focus=id;
    for(const b of anchor.querySelectorAll('[data-pc=show]'))b.setAttribute('aria-pressed',String(b.dataset.pcId===id));
    target.innerHTML=details(s,model,x);
  };
  const expand=()=>{
    anchor.innerHTML=headerBar(model,view.group)+(view.group?mountGroup(s,model,view):'');
    if(view.group&&view.focus)show(view.focus);
  };
  const read=async(id,past)=>{
    const x=model.entries.get(id)||model.proofs.find(x=>x.id===id);
    const target=anchor.querySelector('[data-pc-preview]'),i=x?.item;
    if(!target||!visible(i)||!['note','book','life'].includes(i.kind)||past&&!x.fact?.source_hash)return;
    const ticket=++previewId;
    target.textContent='正在读取…';
    const url='/bodies/'+encodeURIComponent(i.id)+(past?'?version='+encodeURIComponent(x.fact.source_hash):'');
    try{
      const doc=await app.api(url);
      if(!current()||ticket!==previewId||!target.isConnected)return;
      if(!past&&doc.hash!==model.bodies.get(i.id)?.hash)throw Error('正文刚刚变化，请刷新后查看。');
      const excerpt=short(doc.text,1500);
      target.innerHTML=`<div class="pc-bar-label">${past?'进展确认时的正文':'当前正文'}${doc.text.length>1500?' · 前 1500 个字符':''}
        ${button('close-text','收起')}</div><pre>${h(excerpt||'正文为空。')}</pre>`;
    }catch(e){if(current()&&target.isConnected&&ticket===previewId)target.textContent=e.message}
  };
  anchor.onclick=e=>{
    const b=e.target.closest('[data-pc]');if(!b||!current())return;
    const {pc:type,pcId:id}=b.dataset;
    if(type==='group'){
      Object.assign(view,{group:view.group===id?'':id,focus:'',limit:40});
      void expand();
    }else if(type==='show'){
      void show(id);
      const region=anchor.querySelector('.pc-show');
      if(region&&region.offsetLeft===anchor.querySelector('.pc-choices').offsetLeft)region.scrollIntoView({block:'nearest'});
    }else if(type==='more'){
      const scroll=anchor.querySelector('.pc-choices').scrollTop;
      view.limit+=40;
      expand();
      anchor.querySelector('.pc-choices').scrollTop=scroll;
    }
    else if(type==='text'||type==='past')void read(id,type==='past');
    else if(type==='close-text'){previewId++;anchor.querySelector('[data-pc-preview]').replaceChildren()}
  };
  void expand();
}

export {bindProjectContext,contextModel,backLinks,proofChanged};
