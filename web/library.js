import {h,I,btn,iconBtn,labels,kinds,names,option,meter,active} from './ui.js';
import {pref,writePref} from './workspace.js';
import {field,select} from './editors.js';
import {workspaceProfile as profile} from './workspace-profile.js';

const types=['note','book','life'];
const defaults={kind:'',group:'kind',related:'',status:''};
const pageSize=70;
const workspaces=new Map();
const dirty=d=>!!d?.ready&&d.text!==d.base;
const pending=d=>dirty(d)||d.saving;
const linked=(a,id)=>a.src===id?a.dst:a.src;
const formatText=str=>str.replace(/\r\n?/g,'\n');
const newest=(i,body)=>body?.updated>i.updated?body.updated:i.updated;
const keyFor=body=>body?[body.status,body.rev,body.hash].join('/'):'new';
const sourceOf=i=>i.details.source||i.details.author||i.details.category||'';
const dates=new Map();
const dateOf=(d,z)=>{
  if(!dates.has(z))dates.set(z,new Intl.DateTimeFormat('sv-SE',{timeZone:z}));
  return dates.get(z).format(new Date(d));
};
const cmd=(key,text,icon='',id='',cls='',extra='')=>`<button type="button" class="lib-act ${cls}" data-lib="${key}" data-lib-id="${h(id)}" ${extra}>${icon?I(icon,15):''}${text}</button>`;
const mini=(key,icon,title,id='',extra='')=>cmd(key,'',icon,id,'lib-icon',`title="${h(title)}" aria-label="${h(title)}" ${extra}`);
const optList=(name,label,rows,value)=>`<select data-lib-filter="${name}" aria-label="${label}" title="${label}">${rows.map(([id,text])=>option(id,text,value)).join('')}</select>`;
const para=text=>`<p class="small muted">${h(text)}</p>`;
const preview=(i,d)=>i.details.summary||d?.base?.trim().slice(0,150).replace(/\s+/g,' ')||'';
const getViews=s=>{
  const stored=pref(s,'libraryViews',[]);
  return Array.isArray(stored)?stored.filter(x=>typeof x?.name==='string'&&Object.keys(defaults).every(k=>typeof x[k]==='string')):[];
};
function workspace(s){
  if(!workspaces.has(s.workspace)){
    const pins=pref(s,'libraryPins',[]);
    workspaces.set(s.workspace,{...defaults,docs:new Map(),pins:new Set(Array.isArray(pins)?pins:[]),query:'',view:'',offset:0,limit:pageSize,scroll:0});
  }
  return workspaces.get(s.workspace);
}
// Filtering and sorting change only the source list. The open document is kept
// in place so that a source outside its current group can be dragged into it.
function libraryIndex(s){
  const records=s.items.filter(i=>types.includes(i.kind)&&!i.archived);
  const bodies=new Map(s.bodies.map(b=>[b.target,b]));
  const neighbours=new Map(records.map(i=>[i.id,[]]));
  for(const edge of s.edges){
    for(const id of [edge.src,edge.dst]){
      const other=s.map.get(linked(edge,id));
      if(neighbours.has(id)&&other&&!other.archived&&!other.details.private)neighbours.get(id).push(other);
    }
  }
  records.sort((a,b)=>newest(b,bodies.get(b.id)).localeCompare(newest(a,bodies.get(a.id))));
  return {records,bodies,neighbours};
}
function libraryGroups(index,state,zone){
  const {records,bodies,neighbours}=index,needle=state.query.trim().toLowerCase();
  const groups=new Map(),counts={all:0,note:0,book:0,life:0};
  let n=0;
  for(const i of records){
    const related=neighbours.get(i.id);
    if(state.related==='none'?related.length:state.related&&!related.some(x=>x.id===state.related))continue;
    if(state.status&&i.state!==state.status)continue;
    if(needle&&![i.title,sourceOf(i),i.details.summary,...related.map(x=>x.title)].some(t=>t?.toLowerCase().includes(needle)))continue;
    counts.all++;counts[i.kind]++;
    if(state.kind&&state.kind!==i.kind)continue;
    n++;
    const name=state.pins.has(i.id)?'置顶':state.group==='month'?dateOf(newest(i,bodies.get(i.id)),zone).slice(0,7).replace('-',' 年 ')+' 月':
      state.group==='related'?(related.length?'已关联':'未关联'):state.group==='none'?'最近更新':labels[i.kind];
    if(!groups.has(name))groups.set(name,[]);
    groups.get(name).push(i);
  }
  const ordered=[...groups].sort(([a],[b])=>(b==='置顶')-(a==='置顶'));
  return {ordered,n,counts};
}
function card(s,w,i){
  const body=w.index.bodies.get(i.id),doc=w.docs.get(i.id);
  const pinned=w.pins.has(i.id),current=i.id===w.id;
  const excerpt=preview(i,doc);
  const secondary=i.kind==='book'?[sourceOf(i),names[i.state],i.details.pages?(i.details.position||0)+' / '+i.details.pages+' '+(i.details.unit||'页'):''].filter(Boolean).join(' · '):sourceOf(i);
  const date=dateOf(newest(i,body),s.zone);
  const marker=body&&body.status!=='ok'?'检查文件':dirty(doc)?'草稿':'';
  return `<article class="lib-card is-${i.kind}${current?' current':''}" data-lib-card="${h(i.id)}" draggable="${!current}">
    <button type="button" class="lib-open" data-lib="open" data-lib-id="${h(i.id)}" aria-pressed="${current}">
      <span class="lib-kind">${I(kinds[i.kind],15)}</span>
      <span><strong>${h(i.title)}</strong>${excerpt?`<span class="lib-excerpt">${h(excerpt)}</span>`:''}
        <span class="lib-card-info"><time>${date===s.today?'今天':date.slice(5).replace('-','/')}</time>
          ${secondary?`<span>${h(secondary)}</span>`:''}<em data-lib-flag>${marker}</em>
        </span>
      </span>
    </button>
    <div class="lib-card-ops">${mini('pin','saved',(pinned?'取消置顶':'置顶')+' · '+i.title,i.id,'aria-pressed="'+pinned+'"')}
      ${!current?mini('insert','link','插入 · '+i.title,i.id):''}</div>
  </article>`;
}
function results(s,w){
  const {ordered,n,counts}=libraryGroups(w.index,w,s.zone);
  // A document can sort behind many pages of cards without a body. Locate
  // its page after grouping and pinning without mounting all earlier cards.
  let position=0;
  for(const [,rows] of ordered){
    const index=rows.findIndex(i=>i.id===w.id);
    if(index>=0){position+=index;break}
    position+=rows.length;
  }
  const matched=position<n;
  if(w.revealCurrent||w.offset>=n){
    w.offset=matched?Math.floor(position/pageSize)*pageSize:0;
    w.limit=w.offset+pageSize;
  }
  const visibleCurrent=matched&&position>=w.offset&&position<w.limit;
  const notice=visibleCurrent||!n?'':`<div class="lib-locate"><span role="status">${matched?'当前文稿在其他页':'当前文稿不在筛选结果中'}</span>
    ${cmd('locate',matched?'定位':'清除筛选并定位','',matched?'page':'filtered')}</div>`;
  let end=0;
  const groups=ordered.map(([name,rows])=>{
    const start=end;end+=rows.length;
    if(end<=w.offset||start>=w.limit)return '';
    const visible=rows.slice(Math.max(0,w.offset-start),w.limit-start);
    return `<div class="lib-group"><h3>${h(name)} <span>${rows.length}</span></h3>${visible.map(i=>card(s,w,i)).join('')}</div>`;
  }).join('');
  return `<div class="lib-switch">${['',...types].map(id=>cmd('kind',(labels[id]||'全部')+` <span>${counts[id||'all']}</span>`,'',id,'',`aria-pressed="${w.kind===id}"`)).join('')}</div>
    ${notice}<div class="lib-stream" tabindex="0" role="region" aria-label="资料卡片">
    ${w.offset?cmd('earlier','显示前 '+Math.min(w.offset,pageSize)+' 条','down','','lib-more'):''}
    ${groups||`<div class="lib-blank"><p role="status">没有符合条件的卡片，当前文稿仍保留。</p>${cmd('reset','清除筛选并定位')}</div>`}
    ${w.limit<n?cmd('more','再显示 '+Math.min(n-w.limit,pageSize)+' 条','down','','lib-more'):''}</div>`;
}
function sources(s,w){
  const options=[['','所有关联'],['none','未关联'],...s.items.filter(i=>!i.archived&&!i.details.private&&['project','goal','plan','book'].includes(i.kind)).map(i=>[i.id,labels[i.kind]+' · '+i.title])];
  if(w.related&&!options.some(([id])=>id===w.related))options.push([w.related,'关联对象已不可用']);
  const views=getViews(s);
  const filters=w.related||w.status||w.group!=='kind'||w.view;
  return `<section class="lib-source" aria-label="筛选与分组">
    <div class="lib-find"><label>${I('search',16)}<input type="search" data-lib-query aria-label="查找卡片" placeholder="标题、摘要、来源或关联" value="${h(w.query)}"></label>
      ${mini('filters','settings','筛选与分组','','aria-expanded="'+!!w.filters+'"'+(filters?' data-on':''))}</div>
    <div class="lib-filters" ${w.filters?'':'hidden'}>
      ${optList('related','按关联筛选',options,w.related)}
      ${optList('status','按状态筛选',[['','所有状态'],...['reading','unread','paused','done','saved'].map(k=>[k,names[k]])],w.status)}
      ${optList('group','卡片分组',[['kind','按类型'],['month','按更新月份'],['related','按关联情况'],['none','最近更新']],w.group)}
      <div>${cmd('save-view','保存筛选')}${cmd('reset','重置')}</div>
      ${views.length?`<div class="lib-views">${optList('view','保存的筛选',[['','选择已保存筛选'],...views.map(v=>[v.name,v.name])],w.view)}
        ${w.view?mini('forget-view','close','移除这个筛选'):''}</div>`:''}
    </div><div data-lib-results>${results(s,w)}</div>
  </section>`;
}
function book(s,i){
  const d=i.details;
  return `<div class="lib-book"><div><span>${h(names[i.state])} · ${Number(d.position)||0} / ${Number(d.pages)||'—'} ${h(d.unit||'页')}</span>${meter(d.position||0,d.pages)}</div>
    ${btn('read','记录阅读','book','text small-btn',i.id)}
    ${s.busy?.target===i.id||(!s.busy&&active(i))?iconBtn('timer',s.busy?'stop':'play',s.busy?'结束计时':'开始计时',i.id):''}</div>`;
}
function linkedItems(w,i){
  const links=w.index.neighbours.get(i.id);
  return `<div class="lib-links">
    ${cmd('relate','关联','plus',i.id)}
    ${i.kind==='life'&&!profile.lifeRecord?'':`<a class="lib-act lib-folio" href="#record/${h(i.id)}" title="查看这条记录的属性与操作">${I('stack',14)}${h(profile.libraryLabel)}</a>`}
    ${links.map(x=>`<span class="lib-linked"><a href="#item/${h(x.id)}" title="${h(x.title)}">${I(kinds[x.kind],14)}<span>${h(x.title)}</span></a>${mini('unlink','close','解除关联 · '+x.title,x.id)}</span>`).join('')}
  </div>`;
}
function notice(doc){
  if(doc.remote)return `<div class="lib-alert" role="alert"><span>另一处修改了正文。这里保留了你的草稿。</span>${cmd('compare','对照两版')}${cmd('reset-body','采用本机版')}</div>`;
  if(doc.error)return `<div class="lib-alert" role="alert"><span>${h(doc.error)}</span>${cmd('retry','重新读取')}</div>`;
  return '';
}
function docStatus(doc){
  if(doc.saving)return '正在保存…';
  if(!doc.ready)return doc.loading?'正在读取…':'尚未读取';
  if(dirty(doc))return '草稿未保存';
  return doc.rev?'第 '+doc.rev+' 版':'尚无正文';
}
const busyDoc=d=>d.loading||d.saving||!d.ready;
const cannotSave=d=>busyDoc(d)||!dirty(d)||d.remote||d.blocked;
function readerSummary(value,doc){
  if(!value?.trim())return '';
  // Compare with the saved version so that typing never rearranges the header.
  const same=doc.ready&&formatText(value).trim()===doc.base.trim();
  if(!same&&!/[\r\n]/.test(value)&&Array.from(value).length<48)
    return `<p class="lib-summary"><span>摘要</span>${h(value)}</p>`;
  const open=doc.expandedSummary===value;
  const brief=same?'与已保存的原文相同':value.replace(/\s+/g,' ').trim();
  return `<div class="lib-summary">
    <button type="button" data-lib="summary" aria-controls="lib-summary-text" aria-expanded="${open}" aria-label="${open?'收起':'展开'}摘要">
      <span>摘要</span><span class="lib-brief">${h(brief)}</span>
      <span class="lib-summary-action">${open?'收起':'展开'}</span>${I('down',14)}
    </button>
    <p id="lib-summary-text" ${open?'':'hidden'}>${h(value)}</p>
  </div>`;
}
function reader(s,w,i,doc){
  const sub=[sourceOf(i),i.details.on].filter(Boolean);
  const title=`<div class="lib-title"><div class="lib-meta">${I(kinds[i.kind],15)}<span>${labels[i.kind]}${sub.map(t=>' · <span>'+h(t)+'</span>').join('')}</span></div>
    <div>${iconBtn('edit','edit','编辑资料',i.id)}${iconBtn('chatitem','ai','与助手讨论已保存的记录',i.id)}<a class="btn icon" title="打开详情" aria-label="打开详情" href="#item/${h(i.id)}">${I('expand',16)}</a></div></div>
    <h2>${h(i.title)}</h2>${readerSummary(i.details.summary,doc)}`;
  return `<section class="lib-reader" data-lib-editor="${h(i.id)}" aria-label="资料正文">
    <header>${title}${i.kind==='book'?book(s,i):''}${linkedItems(w,i)}</header>
    <div class="lib-editor-head">
      <span>Markdown 原文</span><span class="lib-meter" data-lib-count></span><span class="grow"></span>
      ${doc.versions?.some(v=>v.hash!==doc.hash)?cmd('history','历史','clock'):''}
      ${cmd('reset-body','撤销修改','','','lib-reset',dirty(doc)&&!doc.remote?'':'hidden')}
    </div>
    ${notice(doc)}
    <textarea spellcheck="false" data-lib-text aria-label="Markdown 原文" placeholder="${doc.ready?'从这里开始写，或插入其他卡片的链接和摘录。':doc.error?'正文暂时无法读取。':'正在读取原文…'}" ${doc.ready?'':'disabled'}></textarea>
    <div class="lib-footer">${cmd('top','卡片','left','','lib-top')}
      <span data-lib-status role="status">${docStatus(doc)}</span><span class="grow"></span>
      <span class="lib-shortcut">Ctrl / ⌘ S</span>
      ${cmd('save','保存正文','check','','primary',cannotSave(doc)?'disabled':'')}
    </div>
  </section>`;
}
function getDoc(w,i){
  if(!w.docs.has(i.id))w.docs.set(i.id,{id:i.id,title:i.title,ready:false,text:'',base:'',start:0,end:0,scroll:0});
  return w.docs.get(i.id);
}
function keepPosition(ta,doc){
  // Release the temporary end space once the last page is out of view.
  if(ta.style.paddingBottom&&(!ta.scrollTop||ta.scrollHeight-ta.clientHeight-ta.scrollTop>=parseFloat(ta.style.paddingBottom)))ta.style.paddingBottom='';
  doc.padding=ta.style.paddingBottom;
  doc.start=ta.selectionStart;doc.end=ta.selectionEnd;doc.direction=ta.selectionDirection;doc.scroll=ta.scrollTop;
}
function toggleSummary(el,button,ta,doc,value){
  const full=el.querySelector('#lib-summary-text'),open=full.hidden;
  // Measure before the resize. For a short text scrollHeight can become the
  // new viewport height and cease to tell us where the last line ends.
  const scroll=ta.scrollTop,end=ta.scrollHeight-parseFloat(getComputedStyle(ta).paddingBottom);
  doc.expandedSummary=open?value:null;
  full.hidden=!open;
  button.setAttribute('aria-expanded',String(open));
  button.setAttribute('aria-label',open?'收起摘要':'展开摘要');
  button.querySelector('.lib-summary-action').textContent=open?'收起':'展开';
  ta.style.paddingBottom='';
  if(ta.scrollTop<scroll)ta.style.paddingBottom=scroll+ta.clientHeight-end+'px';
  ta.scrollTop=scroll;
}
function capture(w,el){
  if(!el)return;
  const sa=el.querySelector('.lib-stream'),ta=el.querySelector('[data-lib-text]');
  if(sa)w.scroll=sa.scrollTop;
  const d=w.docs.get(el.querySelector('[data-lib-editor]')?.dataset.libEditor);
  if(ta&&d&&d.ready&&ta.value===d.text)keepPosition(ta,d);
  if(ta&&document.activeElement===ta)w.focus='text';
  else if(document.activeElement?.matches('[data-lib-query]')){w.focus='query';w.caret=document.activeElement.selectionStart}
}
function library(s,v){
  const w=workspace(s);
  if(typeof document!=='undefined')capture(w,document.querySelector('[data-library]'));
  w.index=libraryIndex(s);
  const {records,neighbours,bodies}=w.index;
  if(!neighbours.has(w.id)){
    w.id=(records.find(i=>bodies.get(i.id)?.status==='ok')||records[0])?.id;
    w.revealCurrent=true;
  }
  const i=s.map.get(w.id);
  for(const [id,d] of w.docs)if(id!==w.id&&!pending(d))w.docs.delete(id);
  const lost=[...w.docs.values()].filter(d=>pending(d)&&!neighbours.has(d.id));
  const recover=lost.length?`<div class="lib-alert">来源已归档或不可用。${lost.map(d=>cmd('rescue','取回草稿 · '+h(d.title),'',d.id)).join('')}</div>`:'';
  const content=i?`<div class="lib-split">${sources(s,w)}${reader(s,w,i,getDoc(w,i))}</div>`:
    `<div class="lib-start">${I('book',30)}<h2>从一条笔记开始</h2><p>可以单独写下想法，也可以在阅读时把摘录关联到书籍和项目。</p>${btn('create','新建笔记','plus','primary','note')}</div>`;
  return `<div data-library class="lib-work">${recover}${content}</div>`;
}
// The editor retains its own base hash. An app-wide refresh can update other
// items without silently rebasing a local draft onto a new Markdown revision.
function receive(doc,data){
  const body=formatText(data.text);
  if(dirty(doc)&&doc.hash!==data.hash&&doc.text!==body&&doc.base!==body){
    doc.remote=data;
    doc.error='';doc.blocked=false;
    return;
  }
  const keep=dirty(doc)&&doc.text!==body;
  Object.assign(doc,{ready:true,base:body,text:keep?doc.text:body,hash:data.hash,rev:data.rev,versions:data.versions||[],
    remote:null,blocked:false,error:'',eol:/\r\n/.test(data.text)?'\r\n':'\n'});
}
function bodyURL(id){return '/bodies/'+encodeURIComponent(id)}
function mounted(app,w){
  return app.s.workspace===w.key&&app.v.name==='records'&&app.v.id==='cards'&&document.querySelector('[data-library]');
}
function redraw(app,w){if(mounted(app,w))app.render()}
async function loadDoc(app,w,doc,force=false){
  const signal=keyFor(w.index.bodies.get(doc.id));
  if(doc.saving||!force&&doc.seen===signal)return;
  doc.seen=signal;doc.loading=true;
  const ticket=doc.request=Symbol();
  try{
    const next=await app.api(bodyURL(doc.id));
    if(ticket===doc.request)receive(doc,next);
  }catch(e){
    if(ticket===doc.request){
      doc.error=e.message;doc.blocked=true;doc.remote=null;
    }
  }finally{
    if(ticket===doc.request){
      doc.loading=false;
      if(w.id===doc.id)redraw(app,w);
    }
  }
}
async function saveDoc(app,w,d){
  if(cannotSave(d))return;
  const text=d.text,hash=d.hash;
  d.saving=true;d.error='';
  redraw(app,w);
  try{
    const saved=await app.api(bodyURL(d.id),'PUT',{hash,text:text.replace(/\n/g,d.eol)});
    // Typing is still possible during the PUT. Only the submitted version was saved.
    const newer=d.text;
    d.base=d.text=text;
    receive(d,saved);d.text=newer;
    app.toast(dirty(d)?'已保存上一版，当前还有修改':'正文已保存');
  }catch(e){
    d.error=e.message;
    if(e.code===409){
      d.saving=false;d.blocked=true;
      await loadDoc(app,w,d,true);
      return;
    }
  }finally{
    d.saving=false;redraw(app,w);
  }
  try{await app.refresh()}catch(e){app.toast('刷新失败。'+e.message)}
}
function resetBody(app,w,d){
  if(!dirty(d)&&!d.remote||d.saving)return;
  const latest=d.remote;
  app.editor.confirm(latest?'采用本机版本':'撤销当前修改',
    para(latest?'放弃当前草稿，恢复为刚读取的本机正文。':'放弃这条记录的未保存修改。'),()=>{
      if(d.remote!==latest)throw Error('文件版本刚刚改变，请重新查看。');
      d.text=d.base;
      if(latest)receive(d,latest);
      d.start=d.end=d.scroll=0;
      redraw(app,w);
    },latest?'采用本机版':'放弃修改');
}
function compare(app,w,d){
  const latest=d.remote;if(!latest)return;
  app.editor.show('对照正文',para('把想保留的本机内容合并到“我的草稿”，回到原文后再保存。')+
    `<div class="lib-compare"><label class="field">本机 · 第 ${latest.rev} 版<textarea readonly rows="13" data-lib-disk></textarea></label>
    <label class="field">我的草稿<textarea rows="13" name="text"></textarea></label></div>`,
    o=>{
      if(d.remote?.hash!==latest.hash)throw Error('又出现了新版本。请保留输入，重新打开对照。');
      d.text=d.base;receive(d,latest);d.text=formatText(o.text);
      d.start=d.end=d.scroll=0;
      redraw(app,w);
    },'用合并稿继续编辑',true);
  document.querySelector('#editor [data-lib-disk]').value=latest.text;
  document.querySelector('#editor [name=text]').value=d.text;
}
function history(app,w,d){
  if(d.remote||d.blocked||d.saving)throw Error('请先处理当前正文版本。');
  const versions=d.versions.filter(x=>x.hash!==d.hash);
  if(!versions.length)return;
  const base=d.hash;
  app.editor.show('查看历史版本',select('版本','rev',[['','请选择'],...versions.map(x=>[x.hash,
    new Date(x.date).toLocaleString('zh-CN',{timeZone:app.s.zone})+' · '+x.hash.slice(0,7)])],'','required')+
    `<label class="field">历史原文<textarea data-lib-past readonly rows="10"></textarea></label>`+
    para(dirty(d)?'载入会替换当前未保存的草稿。本机正文仍需手动保存。':'仅载入编辑区。本机正文仍需手动保存。'),
    o=>{
      if(!last||last!==o.rev)throw Error('请等待历史内容读完。');
      if(d.hash!==base||d.remote||d.blocked)throw Error('当前正文刚刚改变，请重新打开历史。');
      d.text=area.value;d.start=d.end=d.scroll=0;w.focus='text';
      redraw(app,w);
    },dirty(d)?'替换当前草稿':'载入为草稿',true);
  const sel=document.querySelector('#editor [name=rev]'),area=document.querySelector('#editor [data-lib-past]');
  let last;
  sel.onchange=async()=>{
    const hash=sel.value;
    last=undefined;area.value='';
    if(!hash)return;
    area.placeholder='正在读取…';
    try{
      const body=await app.api(bodyURL(d.id)+'?version='+encodeURIComponent(hash));
      if(sel.value===hash){area.value=body.text;last=hash;area.placeholder='此版本为空'}
    }catch(e){area.placeholder=e.message}
  };
}
function relate(app,w,i){
  const {s}=app,used=new Set(w.index.neighbours.get(i.id).map(x=>x.id));
  const targets=s.items.filter(x=>!x.archived&&x.id!==i.id&&!x.details.private&&!used.has(x.id));
  if(!targets.length)return app.toast('没有可新增的关联对象');
  app.editor.show('新增关联',para(i.title)+select('关联对象','target',[['','选择记录、项目或任务'],...targets.map(x=>[x.id,labels[x.kind]+' · '+x.title])],'','required')+
    para('两边的详情页都能看到这条关联。正文和阅读进度保持不变。'),
    o=>app.execute([{op:'link',id:i.id,target:o.target,role:'related'}],s.version),'确认关联');
}
function unlink(app,i,id){
  const {s}=app,edge=s.edges.find(e=>e.role==='related'&&[e.src,e.dst].includes(i.id)&&linked(e,i.id)===id);
  if(!edge)throw Error('这条关联已变更，请刷新后重试。');
  app.editor.confirm('解除资料关联',para(i.title+' 与 '+s.map.get(id).title+' 都会保留。'),()=>
    app.execute([{op:'link',id:edge.src,target:edge.dst,role:'related',remove:true}],s.version),'解除关联');
}
function makeLink(item,origin){
  const safe=item.title.replace(/[\r\n]+/g,' ').replace(/[\\[\]]/g,'\\$&');
  return `[${safe}](${origin}/#item/${encodeURIComponent(item.id)})`;
}
function insertText(text,at,link,quote){
  const chunk=quote?`${at&&text[at-1]!=='\n'?'\n':''}${formatText(quote).trim().split('\n').map(line=>'> '+line).join('\n')}\n> 来源 · ${link}\n`:link;
  return {text:text.slice(0,at)+chunk+text.slice(at),cursor:at+chunk.length};
}
function insertCard(app,w,i,d,id){
  const {s}=app,from=s.map.get(id);
  if(!from||id===i.id||!w.index.neighbours.has(id))throw Error('请选择另一张卡片。');
  if(busyDoc(d)||d.blocked||d.remote)throw Error('请先检查目标正文的版本。');
  const before=d.text,point=d.end,link=makeLink(from,location.origin);
  const relation=w.index.neighbours.get(i.id).some(x=>x.id===id);
  const radio=(k,label,detail)=>`<label class="lib-choice"><input type="radio" required name="mode" value="${k}"><span>${label}<small>${h(detail)}</small></span></label>`;
  const modeBody=radio('link','插入链接','在光标后添加链接，可从 Obsidian 打开本机详情。')+
    radio('quote','引用摘录','只读取这张卡已保存的正文或摘要，附上来源链接。')+
    (relation?'':radio('relate','只建立关联','直接保存双向关联，保留正文原样。'));
  app.editor.show('使用卡片',`<div class="lib-pair"><strong>${h(from.title)}</strong>${I('arrow',16)}<span>${h(i.title)}</span></div>`+
    modeBody+`<div class="lib-fragment" hidden><label class="field"><span data-lib-fragment-label></span><textarea readonly rows="7" data-lib-quote></textarea></label>
      <small data-lib-selected></small></div>`,
    async o=>{
      if(o.mode==='relate')return app.execute([{op:'link',id:i.id,target:id,role:'related'}],s.version);
      const quote=o.mode==='quote'?slice():'';
      if(!['quote','link'].includes(o.mode)||o.mode==='quote'&&(!available||!quote.trim()))throw Error('请先选择要引用的文字。');
      if(d.text!==before||d.remote||d.blocked||busyDoc(d))throw Error('目标正文刚刚改变，请重新选择插入位置。');
      const edit=insertText(before,point,link,quote);
      d.text=edit.text;d.start=d.end=edit.cursor;
      w.focus='text';redraw(app,w);
      queueMicrotask(()=>document.querySelector('[data-lib-text]')?.focus());
    },'继续');
  const form=document.querySelector('#editor'),button=form.querySelector('[type=submit]'),fragment=form.querySelector('.lib-fragment');
  const ta=fragment.querySelector('textarea'),label=fragment.querySelector('[data-lib-fragment-label]'),mark=fragment.querySelector('[data-lib-selected]');
  let available=false;
  const slice=()=>ta.selectionStart!==ta.selectionEnd?ta.value.slice(ta.selectionStart,ta.selectionEnd):ta.value.slice(0,800);
  const describe=()=>{mark.textContent=ta.selectionStart!==ta.selectionEnd?'已选 '+slice().length+' 个字符':'拖选要引用的原文，未选时取开头 '+slice().length+' 个字符。'};
  ta.onselect=describe;ta.onkeyup=describe;ta.onmouseup=describe;
  button.disabled=true;
  form.onchange=async e=>{
    if(e.target.name!=='mode')return;
    const mode=e.target.value;
    fragment.hidden=mode!=='quote';
    button.textContent=mode==='relate'?'确认关联':'插入草稿';
    button.disabled=mode==='quote'&&!available;
    if(mode!=='quote'||available)return;
    label.textContent='正在读取…';mark.textContent='';
    try{
      const body=await app.api(bodyURL(id));
      const text=body.text.trim()?body.text:from.details.summary;
      if(!text?.trim())throw Error('来源还没有正文或摘要，请选择插入链接。');
      label.textContent=body.text.trim()?'已保存的原文':'正文为空，以下为资料摘要';
      ta.value=text;ta.setSelectionRange(0,0);available=true;describe();
      button.disabled=false;
    }catch(err){label.textContent=err.message}
  };
}
function saveView(app,w){
  const s=app.s;
  app.editor.show('保存卡片筛选',field('筛选名称','name','','text','required maxlength="32"')+
    para('在当前浏览器保存类型、关联、状态和分组。搜索词和正文不会写入浏览器存储。'),o=>{
      const views=getViews(s),name=o.name.trim();
      if(!name||views.some(x=>x.name===name))throw Error('请填入一个新的名称。');
      if(views.length>=20)throw Error('已保存 20 个筛选，请移除不用的筛选。');
      const preset=Object.fromEntries(Object.keys(defaults).map(k=>[k,w[k]]));
      writePref(s,'libraryViews',[...views,{...preset,name}]);
      w.view=name;redraw(app,w);
    });
}
function forgetView(app,w){
  const s=app.s,name=w.view;
  app.editor.confirm('移除筛选',para('仅移除当前浏览器中的“'+name+'”筛选。记录和关联都会保留。'),()=>{
    writePref(s,'libraryViews',getViews(s).filter(x=>x.name!==name));
    w.view='';redraw(app,w);
  },'移除');
}
function restorePosition(w,el,d){
  const ta=el.querySelector('[data-lib-text]'),q=el.querySelector('[data-lib-query]');
  const stream=el.querySelector('.lib-stream');
  stream.scrollTop=w.scroll;
  if(w.revealCurrent){
    const current=stream.querySelector('.current');
    if(current){
      const box=current.getBoundingClientRect(),port=stream.getBoundingClientRect();
      if(box.bottom>port.bottom||box.top<port.top)stream.scrollTop+=box.top-port.top-8;
    }
    // Loading a body can add a two-line excerpt to the selected card.
    // Recheck its bounds once the excerpt or read error has rendered.
    w.revealCurrent=!d.ready&&!d.error;
  }
  ta.value=d.text;ta.setSelectionRange(d.start,d.end,d.direction);
  ta.style.paddingBottom=d.padding||'';ta.scrollTop=d.scroll;
  if(w.focus==='text')ta.focus({preventScroll:true});
  if(w.focus==='query'){q.focus({preventScroll:true});q.setSelectionRange(w.caret,w.caret)}
  w.focus='';
}
function editorStatus(el,d){
  el.querySelector('[data-lib-status]').textContent=docStatus(d);
  el.querySelector('[data-lib-count]').textContent=d.text.length+' 字符';
  el.querySelector('[data-lib=save]').disabled=!!cannotSave(d);
  el.querySelector('.lib-reset').hidden=!dirty(d)||!!d.remote||d.saving;
  const marker=el.querySelector('.lib-card.current [data-lib-flag]');
  if(marker&&!d.blocked)marker.textContent=dirty(d)?'草稿':'';
}
function bindLibrary(app,root){
  const el=root.querySelector('[data-library]');
  if(!el)return;
  const {s}=app,w=workspace(s),i=s.map.get(w.id),d=w.docs.get(w.id);
  w.key=s.workspace;
  const ta=el.querySelector('[data-lib-text]');
  const toggle=el.querySelector('[data-lib=summary]');
  // Pointer users can keep typing in the live editor. Keyboard focus stays on the button.
  if(toggle)toggle.onmousedown=e=>{if(e.button===0&&document.activeElement===ta)e.preventDefault()};
  const stream=()=>el.querySelector('.lib-stream');
  const reset=()=>{if(stream())stream().scrollTop=0;w.scroll=0;w.offset=0;w.limit=pageSize;redraw(app,w)};
  const reveal=()=>{
    const reader=root.querySelector('.lib-reader');
    if(reader&&reader.offsetLeft===root.querySelector('.lib-source').offsetLeft)reader.scrollIntoView({block:'start'});
  };
  const run=async({lib:type,libId:id})=>{
    if(type==='rescue'){
      const doc=w.docs.get(id);
      app.editor.show('取回未保存的草稿',para('请复制下方内容。恢复来源后可以继续编辑。')+
        '<label class="field">当前草稿<textarea readonly rows="12"></textarea></label>',null,'',true);
      document.querySelector('#editor textarea').value=doc.text;return;
    }
    if(type==='filters'){w.filters=!w.filters;redraw(app,w);return}
    if(type==='locate'){
      if(id==='filtered')Object.assign(w,{kind:'',related:'',status:'',query:'',view:''});
      w.revealCurrent=true;redraw(app,w);return;
    }
    if(type==='reset'){Object.assign(w,defaults,{query:'',view:'',revealCurrent:true});reset();return}
    if(type==='kind'){w.kind=id;w.view='';reset();return}
    if(type==='save-view')return saveView(app,w);
    if(type==='forget-view')return forgetView(app,w);
    if(type==='more'){w.limit+=pageSize;redraw(app,w);return}
    if(type==='earlier'){w.offset=Math.max(0,w.offset-pageSize);redraw(app,w);return}
    if(type==='pin'){
      const next=new Set(w.pins);
      if(next.has(id))next.delete(id);else next.add(id);
      writePref(s,'libraryPins',[...next]);w.pins=next;reset();return;
    }
    if(type==='open'){
      w.id=id;redraw(app,w);reveal();return;
    }
    if(type==='summary')return toggleSummary(el,toggle,ta,d,i.details.summary);
    if(type==='top'){el.querySelector('.lib-source').scrollIntoView({block:'start'});return}
    if(type==='save')return saveDoc(app,w,d);
    if(type==='reset-body')return resetBody(app,w,d);
    if(type==='retry')return loadDoc(app,w,d,true);
    if(type==='compare')return compare(app,w,d);
    if(type==='history')return history(app,w,d);
    if(type==='relate')return relate(app,w,i);
    if(type==='unlink')return unlink(app,i,id);
    if(type==='insert')return insertCard(app,w,i,d,id);
  };
  const fail=e=>app.toast(e.message);
  el.onclick=e=>{
    const b=e.target.closest('[data-lib]');
    if(b&&!b.disabled)run(b.dataset).catch(fail);
  };
  if(!i)return;
  restorePosition(w,el,d);
  void loadDoc(app,w,d);
  editorStatus(el,d);
  el.onchange=e=>{
    const {libFilter:key}=e.target.dataset,val=e.target.value;
    if(!key)return;
    w.view='';
    if(key==='view'){
      const pick=getViews(s).find(x=>x.name===val);
      if(pick){
        for(const prop of Object.keys(defaults))w[prop]=pick[prop];
        w.view=pick.name;w.query='';
      }
    }else w[key]=val;
    reset();
  };
  el.oninput=e=>{
    if(e.target===ta){
      d.text=ta.value;keepPosition(ta,d);editorStatus(el,d);
    }else if(e.target.matches('[data-lib-query]')){
      w.query=e.target.value;w.scroll=0;w.offset=0;w.limit=pageSize;
      el.querySelector('[data-lib-results]').innerHTML=results(s,w);
    }
  };
  el.onkeydown=e=>{
    if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s'&&!e.isComposing){
      e.preventDefault();saveDoc(app,w,d).catch(fail);
    }
  };
  ta.onselect=ta.onkeyup=ta.onclick=ta.onscroll=()=>keepPosition(ta,d);
  const drop=el.querySelector('.lib-reader');
  const mime='application/x-desk-card';
  el.ondragstart=e=>{
    const source=e.target.closest('[data-lib-card]');
    if(!source||source.dataset.libCard===i.id)return;
    e.dataTransfer.effectAllowed='copy';
    e.dataTransfer.setData(mime,source.dataset.libCard);
  };
  const allow=e=>e.dataTransfer?.types.includes(mime);
  drop.ondragover=e=>{
    if(!allow(e))return;
    e.preventDefault();e.dataTransfer.dropEffect='copy';drop.classList.add('lib-dropping');
  };
  drop.ondragleave=e=>{if(!drop.contains(e.relatedTarget))drop.classList.remove('lib-dropping')};
  el.ondragend=()=>drop.classList.remove('lib-dropping');
  drop.ondrop=e=>{
    if(!allow(e))return;
    e.preventDefault();drop.classList.remove('lib-dropping');
    run({lib:'insert',libId:e.dataTransfer.getData(mime)}).catch(fail);
  };
}
// Loading a saved note populates the editor programmatically. The document
// model also owns drafts on other cards, even if the editor is not mounted.
if(typeof window!=='undefined'){
  const unsaved=()=>[...workspaces.values()].some(w=>[...w.docs.values()].some(pending));
  window.addEventListener('desk:check-drafts',e=>{if(unsaved())e.preventDefault()});
  window.addEventListener('beforeunload',e=>{
    if(unsaved()){e.preventDefault();e.returnValue=true}
  });
}

export {library,bindLibrary,libraryIndex,libraryGroups,receive,makeLink,insertText};
