import {I,h,labels,kinds,names,btn,iconBtn,relationTitles} from './ui.js';
import {projectAreas as areas} from './project-areas.js';

const {bindRows}=areas;
const groups=[
  ['evidence','进度依据','flag','还没有确认过进展。更新进展时可以指定资料来源。'],
  areas.study,
  ['books','关联书籍','book','没有直接关联或经任务、笔记引用的书籍。'],
  areas.additional,
  ['tasks','任务材料','list','没有找到任务关联的资料或有文字的执行记录。'],
  ['feedback','反馈','feedback','没有可显示的反馈。']
];
const stateByView=new WeakMap();
const reverse=(edge,id)=>edge.src===id?edge.dst:edge.src;
const visible=i=>i&&!i.details?.private&&!i.details?.trashedAt;
const archive=i=>i.archived?' · 已归档':'';
const short=(value,n=180)=>String(value??'').length>n?String(value).slice(0,n)+'…':String(value??'');
const pages=8;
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
  const owned=(s.children.get(project.id)||[]).filter(i=>i.kind==='task'&&visible(i));
  const entries=new Map(),hidden=new Set();
  const notes=new Set(),books=new Set();
  const bodies=new Map(s.bodies.map(b=>[b.target,b]));
  const add=(ref,group,path)=>{
    const core=s.map.get(ref?.id);
    if(!ref?.id||!visible(ref)||(core?!visible(core):!areas.record||!ref.db)){
      if(core?.kind==='feedback'&&core.details.private)hidden.add(core.id);
      return;
    }
    if(!entries.has(ref.id))entries.set(ref.id,{
      id:ref.id,title:core?.title||ref.title,item:core,db:ref.db||areas.sheetsFor?.[core?.kind],
      kind:core?.kind,groups:new Set(),paths:new Set(),updated:core?.updated
    });
    const entry=entries.get(ref.id);
    if(ref.db)entry.db=ref.db;
    entry.groups.add(group);entry.paths.add(path);
    if(entry.kind==='book')books.add(entry.id);
    if(entry.kind==='note')notes.add(entry.id);
    return entry;
  };
  const collect=(id,path)=>{
    for(const {item,role} of adjacency.get(id)||[]){
      if(!['note','life','book','feedback'].includes(item.kind))continue;
      const group=({note:'study',life:areas.lifeGroup,book:'books',feedback:'feedback'})[item.kind];
      const origin=role==='responds'?'采纳后跟进 · '+path:path;
      const entry=add(item,group,origin);
      if(entry&&id!==project.id&&item.kind!=='feedback')entry.groups.add('tasks');
    }
  };
  // The project detail used to render all edges separately. Keep every
  // direct edge (including support and dependency) on its one material row.
  // The editor resolves the original edge index with the same snapshot.
  for(const [index,edge] of s.edges.entries()){
    if(edge.src!==project.id&&edge.dst!==project.id)continue;
    const item=s.map.get(reverse(edge,project.id));
    const group=({note:'study',life:areas.lifeGroup,book:'books',feedback:'feedback'})[item?.kind]||'linked';
    const label=edge.role==='related'?'项目直接关联':
      edge.role==='depends'?(edge.src===project.id?'前置项目':'后续项目'):relationTitles[edge.role]||'关联';
    const entry=add(item,group,label);
    if(entry)(entry.links??=[]).push({index,label});
  }
  for(const task of owned){
    collect(task.id,'任务 · '+task.title+archive(task));
    if(task.details.summary?.trim())add(task,'tasks','任务附注');
  }
  const proofs=[];
  let restricted=false;
  for(const fact of s.progress){
    if(fact.project!==project.id)continue;
    const source=s.map.get(fact.source),body=bodies.get(fact.source);
    if(fact.privateSource||fact.source&&!visible(source)){restricted=true;continue}
    proofs.push({id:fact.id,title:fact.evidence||fact.result,fact,item:visible(source)?source:null,
      current:project.details.progressId===fact.id,changed:proofChanged(source,body,fact),
      kind:'evidence',groups:new Set(['evidence']),paths:new Set(),updated:fact.confirmed});
    const bucket=({book:'books',note:'study',life:areas.lifeGroup})[source?.kind];
    if(bucket)add(source,bucket,'进展依据 · '+fact.effective);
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
  // Distinct facts remain accessible in the evidence tab. The summary
  // shows a cited record only once, regardless of its other paths.
  const overview=()=>{
    const all=new Map(entries);
    for(const x of [...proofs,...activities]){
      if(x.fact?.source&&all.has(x.fact.source)){
        if(x.current)all.set(x.fact.source,{...all.get(x.fact.source),currentProof:x});
      }else all.set(x.id,x);
    }
    const priority=x=>x.currentProof||x.current?0:x.kind==='feedback'&&x.item.state!=='closed'?1:x.links?2:3;
    return [...all.values()].sort((a,b)=>priority(a)-priority(b)||(b.updated||'').localeCompare(a.updated||''));
  };
  const list=group=>[...entries.values(),...proofs,...activities].filter(x=>x.groups.has(group)).sort((a,b)=>
    Number(!!b.current)-Number(!!a.current)||areas.compare?.(a,b,group)||
    (b.updated||'').localeCompare(a.updated||''));
  return {project,owned,bodies,add,list,hidden,proofs,entries,get overview(){return overview()},restricted};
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
  return areas.dbLabel?.(x.db)||({feedback:'反馈摘要',activity:x.activity?.kind==='timer'?'计时小结':'尝试记录',evidence:x.current?'当前依据':'历史依据'})[x.kind]||labels[x.kind]||'资料';
}
const attr=(k,v)=>v!=null&&v!==''?`<div><dt>${h(k)}</dt><dd>${h(v)}</dd></div>`:'';
const button=(key,text,id='',icon='',props='')=>`<button type="button" data-pc="${key}" data-pc-id="${h(id)}" ${props}>${icon?I(icon,15):''}${text}</button>`;
const sourceLink=(path,id,label,icon)=>`<a href="#${path}/${h(id)}">${I(icon,14)}${h(label)}</a>`;
const when=(i,s)=>date(i?.updated,s.zone);
const latestDate=(body,i,s)=>date(body?.updated>i?.updated?body.updated:i?.updated,s.zone);
const pathList=paths=>[...paths].map(p=>`<span>${h(p)}</span>`).join('');
function headerBar(model,view){
  const {project,overview}=model;
  const add=kind=>btn('create',labels[kind],'plus','text',kind,'data-parent="'+h(project.id)+'"');
  const actions=project.archived?'':add('note')+add('feedback')+btn('link','关联','link','text',project.id);
  return `<div class="pc-bar"><h2>${button('fold','资料与反馈<small>'+overview.length+'</small>'+I('down',13),'','',
      `aria-expanded="${!view.folded}" aria-controls="pc-content"`)}</h2>
    <div class="pc-tools">${actions}</div></div>`;
}
function filters(model,view){
  const known=[],optional=[];
  for(const [key,label,glyph] of groups){
    const total=model.list(key).length;
    const available=total||key===view.group||key==='feedback'&&model.hidden.size||key==='evidence'&&model.restricted;
    // Domain-only sources are fetched on demand, never just to count tabs.
    if(!available&&!(areas.extend&&(['study','books','objects'].includes(key)||key==='tasks'&&model.owned.length)))continue;
    const labelText=key==='evidence'?'依据':key==='books'?'书籍':label;
    (available?known:optional).push(button('group',h(labelText)+(total?`<small>${total}</small>`:''),key,glyph,
      `aria-pressed="${key===view.group}" aria-label="${h(labelText)}${total?' '+total+' 项':''}"`));
  }
  if(!known.length&&!optional.length)return '';
  return `<div class="pc-tabs" role="group" aria-label="项目资料分类">
    ${button('group','全部','','',`aria-pressed="${!view.group}"`)}${known.join('')}
    ${optional.length?button('extras',view.extras?'收起分类':'更多分类','','',`aria-expanded="${!!view.extras}"`):''}
    ${view.extras?optional.join(''):''}</div>`;
}

function unlink(x){
  return (x.links||[]).map(({index,label})=>iconBtn('unlink','close','解除'+label+' · '+x.title,index,'pc-unlink')).join('');
}
function overviewRow(x){
  const record=x.item,caption=x.currentProof?.changed||x.changed?'依据待复查':x.currentProof||x.current?'当前依据':
    x.kind==='feedback'?names[record.state]:x.activity?'任务记录':x.fact?'历史依据':
    x.links?x.links.map(l=>l.label==='项目直接关联'?labels[x.kind]:l.label).join(' · '):
    x.groups.has('tasks')?'任务材料':labels[x.kind]||originLabel(x);
  const glyph=kinds[x.kind]||({activity:'clock',evidence:'flag'})[x.kind]||'note';
  const label=I(glyph,15)+'<span>'+h(x.title)+'</span>';
  const link=x.fact||x.activity?
    button('summary',label,x.id,'','class="pc-item" data-group="'+(x.fact?'evidence':'tasks')+'"'):
    `<a class="pc-item" href="#${record?'item':'record'}/${h(x.id)}" title="${h(x.title)}">${label}</a>`;
  return `<div class="pc-row">${link}
    <small class="${x.currentProof?.changed||x.changed?'pc-review':''}" title="${h([...x.paths].join(' / '))}">${h(caption+archive(record||{}))}</small>
    ${record?iconBtn('peek','peek','预览 · '+record.title,record.id,'pc-peek'):''}${unlink(x)}</div>`;
}
function overview(model,view){
  const rows=model.overview,remaining=rows.length-view.limit;
  return rows.length?`<div class="pc-summary"${rows.length>5?' tabindex="0" role="region" aria-label="滚动查看全部资料与反馈"':''}>${rows.slice(0,view.limit).map(overviewRow).join('')}
    ${remaining>0?button('more','再显示 '+Math.min(remaining,40)+' 条','','down'):''}</div>`:
    `<p class="pc-empty">${model.hidden.size?'私密反馈已隐藏':model.restricted?'进展依据受限':'暂无关联资料'}</p>`;
}
function projectBack(rows){
  if(!rows.length)return '';
  return `<div class="pc-back"><span>${I('back',15)}关联项目</span>${rows.map(p=>
    `<a href="#item/${h(p.id)}" title="${h([...p.paths].join(' / '))}"><strong>${h(p.title+archive(p))}</strong><small>${h(short([...p.paths][0],38))}</small></a>`).join('')}</div>`;
}
function itemLine(s,x,selected){
  const glyph=areas.icon?.[x.db]||kinds[x.kind]||({evidence:'flag',activity:'clock'})[x.kind]||'note';
  const hint=x.fact?x.fact.effective:x.activity?.day||x.item?.details?.on||x.item?.details?.received||x.item?.details?.author||'';
  return `<button type="button" data-pc="show" data-pc-id="${h(x.id)}" aria-pressed="${x.id===selected}" class="pc-line">
    ${I(glyph,16)}<span><strong>${h(x.title)}</strong>
    <small>${h(originLabel(x))}${hint?' · '+h(hint):''}${x.changed?' · 待复查':''}${x.item?.archived?' · 已归档':''}</small></span>${I('right',13)}</button>`;
}
function details(s,model,x,row){
  const i=x.item,body=model.bodies.get(i?.id),fact=x.fact,act=x.activity;
  const db=row?.db||x.db;
  const title=originLabel({...x,db:fact||act?null:db});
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
    const presentation=areas.present({s,row,x,attr,date,sourceLink});
    values=presentation.metrics+attr('资料更新',when(row||i,s));
    links+=presentation.links||'';
    extra+=presentation.extra||'';
    if(body)values+=attr('正文更新',body.status==='ok'?date(body.updated,s.zone):'文件异常，需检查');
    if(i?.kind==='note'||i?.kind==='life')values+=attr('记录来源',i.details.source||i.details.category);
    summary=short(i?.details.summary||presentation.summary,260);
    if(presentation.archived||i?.archived)values+=attr('归档','已归档');
  }
  if(i&&visible(i)){
    links+=sourceLink('item',i.id,labels[i.kind]+'详情',kinds[i.kind]);
    if(body?.status==='ok'&&['note','book','life'].includes(i.kind))extra+=button('text','当前原文',x.id,'note');
  }
  return `<div class="pc-origin">${h(title)}${x.changed?'<em>待复查</em>':''}</div>
    <h3>${h(x.title)}</h3>${x.paths.size?`<div class="pc-paths">${pathList(x.paths)}</div>`:''}
    ${summary&&summary!==x.title?`<p>${h(summary)}</p>`:''}<dl>${values}</dl>
    <div class="pc-action">${links}${extra}</div><div data-pc-preview></div>`;
}
function mountGroup(s,model,view,extending){
  const rows=model.list(view.group);
  if(!rows.some(x=>x.id===view.focus))view.focus=rows[0]?.id;
  const privateNote=model.hidden.size&&view.group==='feedback'?'私密反馈已隐藏':
    model.restricted&&view.group==='evidence'?'进展依据受限':'';
  const hidden=privateNote?`<div class="pc-private">${I('lock',14)}${privateNote}${view.group==='feedback'?'<a href="#feedback">查看收件箱</a>':''}</div>`:'';
  const paged=rows.slice(0,view.limit);
  const remaining=rows.length-paged.length;
  const list=`<div class="pc-choices" aria-label="选择资料">
    ${paged.map(x=>'<div class="pc-choice">'+itemLine(s,x,view.focus)+unlink(x)+'</div>').join('')}${remaining>0?button('more','再显示 '+Math.min(remaining,40)+' 条','','down'):''}</div>`;
  const prompt=groups.find(g=>g[0]===view.group)?.[3];
  const next=extending?button('extend',extending,'','down','class="pc-extend"'):'';
  return `<div id="pc-detail">${hidden}${rows.length?`<div class="pc-columns">${list}<section class="pc-show" aria-label="资料预览"></section></div>`:
    hidden?'':`<div class="pc-empty">${h(prompt)}</div>`}${next}</div>`;
}
function bindProjectContext(app,root,anchor=root.querySelector('#project-context'),context){
  const {s,v}=app,item=s.map.get(v.id);
  if(!anchor||v.name!=='item'||!visible(item)||!['project','book','task','note','life'].includes(item.kind))return;
  const current=()=>anchor.isConnected&&app.v===v&&app.s.workspace===s.workspace&&app.s.version===s.version;
  // Each binding addresses exactly one workspace version. Do not combine
  // different snapshots if a write occurs during lazy expansion.
  const cache=new Map();
  function record(id){
    if(!cache.has(id)){
      cache.set(id,areas.record(app,id).then(res=>{
        if(res.version!==s.version||res.row.id!==id)throw Error('资料刚刚变化，请刷新后重新查看。');
        return res.row;
      }).catch(e=>{cache.delete(id);throw e}));
    }
    return cache.get(id);
  }
  if(item.kind!=='project'){
    const back=backLinks(s,item);
    const render=(more='')=>{
      if(!current())return;
      anchor.innerHTML=projectBack([...back.projects.values()])+(more?button('check-back',h(more),'','down'):'');
    };
    render();
    if(item.kind==='note'&&areas.scanNotes){
      const scan=areas.scanNotes({s,item,record,current,back,pages});
      const next=()=>scan().then(render).catch(()=>render('课题关联读取失败，重试'));
      anchor.onclick=e=>{
        const b=e.target.closest('[data-pc=check-back]');
        if(b){b.disabled=true;void next()}
      };
      void next();
    }
    return;
  }
  if(!stateByView.has(v))stateByView.set(v,{group:'',focus:'',limit:40,take:pages,folded:false,extras:false});
  const view=stateByView.get(v);
  // Keep the specifically requested domain rows while browsing this snapshot.
  // A new workspace version always receives a fresh, privacy-filtered model.
  const model=context??contextModel(s,item);
  let generation=0,previewId=0;
  const show=async id=>{
    const x=model.entries.get(id)||model.list(view.group).find(i=>i.id===id);
    if(!x||!x.groups.has(view.group))return;
    const target=anchor.querySelector('.pc-show'),token=++previewId;
    if(!target)return;
    view.focus=id;
    for(const b of anchor.querySelectorAll('[data-pc=show]'))b.setAttribute('aria-pressed',String(b.dataset.pcId===id));
    const render=r=>{if(current()&&previewId===token&&target.isConnected)target.innerHTML=details(s,model,x,r)};
    if(!areas.record||x.fact||x.activity||x.kind==='feedback'||x.kind==='life'){render(null);return}
    target.innerHTML='<p role="status">正在读取资料…</p>';
    try{
      const r=await record(id);
      if(!current()||token!==previewId||!target.isConnected)return;
      x.db=r.db;
      render(r);
    }catch(e){
      if(current()&&target.isConnected&&previewId===token)target.innerHTML=`<p role="alert">${h(e.message)}</p>${button('retry','重新载入')}`;
    }
  };
  const expand=async()=>{
    const {group,take}=view,seq=++generation;
    const draw=html=>{
      anchor.innerHTML=headerBar(model,view)+
        `<div id="pc-content"${view.folded?' hidden':''}>${view.folded?'':filters(model,view)+html}</div>`;
    };
    if(view.folded){draw('');return}
    if(!group){draw(overview(model,view));return}
    draw('<div id="pc-detail" class="pc-empty" role="status">正在整理关联资料…</div>');
    const live=()=>current()&&seq===generation;
    try{
      const next=areas.extend?await areas.extend({item,model,group,take,record,live}):'';
      if(!live())return;
      draw(mountGroup(s,model,view,next));
      if(view.focus)await show(view.focus);
    }catch(e){
      if(!live())return;
      draw(`<div id="pc-detail" class="pc-empty" role="alert">${h(e.message)} ${button('retry','重新载入')}</div>`);
    }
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
    if(type==='fold'){
      view.folded=!view.folded;
      void expand().then(()=>anchor.querySelector('[data-pc=fold]')?.focus({preventScroll:true}));
    }else if(type==='extras'){
      view.extras=!view.extras;
      anchor.querySelector('.pc-tabs').outerHTML=filters(model,view);
      anchor.querySelector('[data-pc=extras]')?.focus({preventScroll:true});
    }else if(type==='group'||type==='summary'){
      const group=type==='summary'?b.dataset.group:view.group===id?'':id;
      Object.assign(view,{group,focus:type==='summary'?id:'',limit:40,take:pages,extras:false});
      void expand().then(()=>{
        if(current()&&view.group===group)anchor.querySelector('[data-pc=group][aria-pressed=true]')?.focus({preventScroll:true});
      });
    }else if(type==='show'){
      void show(id);
      const region=anchor.querySelector('.pc-show');
      if(region&&region.offsetLeft===anchor.querySelector('.pc-choices').offsetLeft)region.scrollIntoView({block:'nearest'});
    }else if(type==='more'||type==='extend'){
      const scroll=anchor.querySelector('.pc-choices,.pc-summary')?.scrollTop;
      if(type==='more')view.limit+=40;else view.take+=pages;
      void expand().then(()=>{const el=anchor.querySelector('.pc-choices,.pc-summary');if(current()&&el)el.scrollTop=scroll||0});
    }else if(type==='retry')void app.refresh().catch(err=>app.toast(err.message));
    else if(type==='text'||type==='past')void read(id,type==='past');
    else if(type==='close-text'){previewId++;anchor.querySelector('[data-pc-preview]').replaceChildren()}
  };
  void expand();
}

export {bindProjectContext,contextModel,backLinks,bindRows,proofChanged};
