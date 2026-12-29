import {h,I,btn,iconBtn,labels,kinds,names,option,meter,active} from './ui.js';
import {pref,writePref} from './workspace.js';
import {field,select} from './editors.js';
import {workspaceProfile as profile} from './workspace-profile.js';

const types=['note','book','life'];
const defaults={kind:'',group:'kind',related:'',status:''};
const textSizes=[15,16,17,18,19,20,21,22];
const pageSize=70;
const workspaces=new Map();
const dirty=d=>!!d?.ready&&d.text!==d.base;
const pending=d=>dirty(d)||d?.saving;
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
    const size=pref(s,'libraryFontSize',17);
    workspaces.set(s.workspace,{...defaults,docs:new Map(),drafts:new Map(),side:new Map(),
      pins:new Set(Array.isArray(pins)?pins:[]),query:'',view:'',offset:0,limit:pageSize,scroll:0,
      fontSize:textSizes.includes(size)?size:17,focusReader:false,notesId:''});
  }
  return workspaces.get(s.workspace);
}
// Filtering and sorting change only the source list. The open document is kept
// in place so that a source outside its current group can be dragged into it.
function libraryIndex(s){
  const records=s.items.filter(i=>types.includes(i.kind)&&!i.archived&&!i.details.private&&!i.details.trashedAt);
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
    if(needle&&![i.title,sourceOf(i),i.details.summary,...related.map(x=>x.title)].some(t=>t?.toLowerCase().includes(needle))){
      const doc=state.docs?.get(i.id);
      const match=dirty(doc)?doc.text.toLowerCase().includes(needle):state.search?.ids?.has(i.id);
      if(!match)continue;
    }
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
// A stable, locally drawn jacket ties the selected book to its shelf row.
// No book titles are sent to an image service or saved as preferences.
const jackets=[
  ['#244960','#9ad5c5','<circle cx="37" cy="28" r="13"/><path d="M4 59Q26 23 57 38V74H4Z" fill="#528a92"/><path d="M3 70Q26 38 56 48V74H3Z"/>'],
  ['#9b4c37','#ffdaa0','<path d="M12 64V37a19 19 0 0 1 38 0v27h-7V37a12 12 0 0 0-24 0v27z"/><circle cx="31" cy="45" r="8" fill="#ef9967"/>'],
  ['#365f54','#d4e6af','<path d="M11 56 30 17l10 22-8 17Z"/><path d="m24 56 16-26 13 26Z" fill="#8bba92"/><circle cx="45" cy="21" r="5"/>'],
  ['#585483','#e3d8ff','<circle cx="26" cy="40" r="18"/><circle cx="40" cy="32" r="15" fill="#9d99d5"/><path d="M15 63h35v2H15z"/>'],
  ['#a86c28','#ffe7b7','<path d="M9 56V26h7v30zm11 0V38h7v18zm11 0V18h7v38zm11 0V32h7v24Z"/><path d="m8 42 13-9 11 6 18-14" stroke="#c3733a" stroke-width="2" fill="none"/>'],
  ['#275a83','#9fcdec','<path d="M6 28q12-11 24 0t26 0v9q-14 11-26 0T6 37zm0 16q12-11 24 0t26 0v9q-14 11-26 0T6 53z"/><circle cx="43" cy="16" r="5" fill="#ffe1b8"/>']
];
function jacket(book){
  let n=0;
  for(const c of book.title)n=(31*n+c.codePointAt(0))>>>0;
  const [base,ink,art]=jackets[n%jackets.length];
  return `<svg class="lib-cover" viewBox="0 0 56 74" aria-hidden="true" fill="${ink}">
    <rect width="56" height="74" fill="${base}"/>${art}
    <path d="M0 0h6v74H0z" fill="#000" opacity=".14"/><path d="M6 0h1v74H6zM12 8h20v1.6H12zM12 12h11v1H12z" fill="#fff" opacity=".72"/>
  </svg>`;
}
function card(s,w,i){
  const body=w.index.bodies.get(i.id),doc=w.docs.get(i.id);
  const pinned=w.pins.has(i.id),current=i.id===w.id;
  const excerpt=preview(i,doc);
  const secondary=i.kind==='book'?[names[i.state],i.details.pages?(i.details.position||0)+' / '+i.details.pages+' '+(i.details.unit||'页'):'',sourceOf(i)].filter(Boolean).join(' · '):sourceOf(i);
  const date=dateOf(newest(i,body),s.zone);
  const marker=body&&body.status!=='ok'?'检查文件':dirty(doc)?'草稿':'';
  return `<article class="lib-card is-${i.kind}${current?' current':''}" data-lib-card="${h(i.id)}" draggable="${!current}">
    <button type="button" class="lib-open" data-lib="open" data-lib-id="${h(i.id)}" aria-pressed="${current}">
      ${i.kind==='book'?jacket(i):`<span class="lib-kind">${I(kinds[i.kind],15)}</span>`}
      <span><strong>${h(i.title)}</strong>${excerpt?`<span class="lib-excerpt">${h(excerpt)}</span>`:''}
        <span class="lib-card-info"><time>${date===s.today?'今天':date.slice(5).replace('-','/')}</time>
          ${secondary?`<span>${h(secondary)}</span>`:''}<em data-lib-flag>${marker}</em>
        </span>${i.kind==='book'&&i.details.pages?meter(i.details.position||0,i.details.pages):''}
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
    <div class="lib-find"><label>${I('search',16)}<input type="search" data-lib-query aria-label="查找卡片" maxlength="200" placeholder="搜索标题与正文" value="${h(w.query)}"></label>
      ${mini('filters','settings','筛选与分组','','aria-expanded="'+!!w.filters+'"'+(filters?' data-on':''))}</div>
    <div class="lib-filters" ${w.filters?'':'hidden'}>
      ${optList('related','按关联筛选',options,w.related)}
      ${optList('status','按状态筛选',[['','所有状态'],...['reading','unread','paused','done','saved'].map(k=>[k,names[k]])],w.status)}
      ${optList('group','卡片分组',[['kind','按类型'],['month','按更新月份'],['related','按关联情况'],['none','最近更新']],w.group)}
      <div>${cmd('save-view','保存筛选')}${cmd('reset','重置')}</div>
      ${views.length?`<div class="lib-views">${optList('view','保存的筛选',[['','选择已保存筛选'],...views.map(v=>[v.name,v.name])],w.view)}
        ${w.view?mini('forget-view','close','移除这个筛选'):''}</div>`:''}
    </div><div class="lib-search-status" data-lib-search-status role="status"></div><div data-lib-results>${results(s,w)}</div>
  </section>`;
}
// Keep search text inside this workspace. A late response belongs only to its
// own query and snapshot. Drafts replace saved text in the local match above.
function searchBodies(app,w,el){
  const query=w.query.trim(),version=app.s.version,status=el.querySelector('[data-lib-search-status]');
  const display=()=>{
    if(!el.isConnected)return;
    status.textContent=w.search?.status||'';
    const stream=el.querySelector('.lib-stream'),top=stream.scrollTop;
    el.querySelector('[data-lib-results]').innerHTML=results(app.s,w);
    el.querySelector('.lib-stream').scrollTop=top;
  };
  if(w.search?.query===query&&w.search.version===version){
    w.search.display=display;
    status.textContent=w.search.status;
    return;
  }
  clearTimeout(w.search?.timer);
  w.search=null;
  if(!query){display();return}
  const request=w.search={query,version,status:'正在查找正文…',display};
  display();
  request.timer=setTimeout(async()=>{
    if(w.search!==request||app.s.workspace!==w.key)return;
    try{
      const {ids,skipped}=await app.api('/bodies/search','POST',{query});
      if(w.search!==request)return;
      request.ids=new Set(ids);
      request.status=skipped?`${skipped} 份正文暂不可读。`:'';
    }catch{
      request.status='正文暂不可查，仍显示卡片和本地草稿的匹配项。';
    }
    if(w.search===request)request.display();
  },180);
}
const pageLabel=(i,n)=>Number(n)>0?`第 ${n} ${i.details.unit||'页'}`:'未标位置';
const attribution=(i,n)=>i.title+' · '+pageLabel(i,n);
function readingTools(s,i){
  const minutes=(s.activities||[]).reduce((n,a)=>a.target===i.id&&a.day===s.today&&a.kind==='reading'?n+a.minutes:n,0);
  return `<div class="lib-reading-tools">
    <span>今天手动记录 ${minutes} 分钟</span>
    ${btn('read','补录历史','','text small-btn',i.id,'data-backfill="1"')}
    ${btn('read','更正书签','','text small-btn',i.id,'data-correct="1"')}
  </div>`;
}
function evidenceButton(note,w,doc){
  const projects=w.index.neighbours.get(note.id)?.filter(t=>t.kind==='project'&&active(t))||[];
  if(!projects.length)return '';
  const selectProject=projects.length>1?`<select data-lib-project aria-label="选择进展项目">${projects.map(p=>option(p.id,p.title,projects[0].id)).join('')}</select>`:
    note.id!==w.id?'<span>'+h(projects[0].title)+'</span>':'';
  return `<div class="lib-proof">${selectProject}${btn('progress','用作进展依据','arrow','text small-btn',projects[0].id,
    `data-source="${h(note.id)}" title="引用已保存的笔记，确认项目进展" ${!doc?.hash||pending(doc)||busyDoc(doc)||doc.blocked||doc.remote?'disabled':''}`)}</div>`;
}
function sourceAction(note){
  const mark=note.details.excerpt;
  return mark?cmd('source','查看出处','book',note.id,'lib-origin',`title="${h(note.details.source||'回到书籍原文')}"`):'';
}
function draftAt(w,id=w.id){
  return w.drafts.get(w.side.get(id));
}
function notesOpen(w,i){
  const draft=draftAt(w,i.id);
  return draft?!draft.collapsed:w.notesId===i.id;
}
function noteCount(w,i){
  return w.index.neighbours.get(i.id).filter(t=>t.kind==='note').length;
}
function writing(s,w,i){
  const draft=draftAt(w,i.id);
  const other=[...w.drafts.values()].filter(x=>x.book===i.id&&x!==draft&&!x.id);
  const notes=w.index.neighbours.get(i.id).filter(t=>t.kind==='note'&&t.id!==draft?.id);
  const rows=other.map(t=>cmd('resume',h(t.title||'无标题')+' <small>草稿</small>','edit',t.key,'lib-side-link'))
    .concat(notes.map(t=>{
      const mark=t.details.excerpt;
      const origin=mark?.book===i.id?pageLabel(i,mark.position):t.details.on;
      return cmd('open',`<span>${h(t.title)}</span>${origin?`<small>${h(origin)}</small>`:''}`,'note',t.id,'lib-side-link');
    }));
  const related=rows.length?`<section class="lib-side-notes"><h3>${draft?'其他笔记':'本书笔记'} <span>${rows.length}</span></h3>${rows.join('')}</section>`:'';
  const panel=`id="lib-notes" aria-label="读书笔记" ${notesOpen(w,i)?'':'hidden'}`;
  const head=`<div class="lib-side-bar"><h3>${draft?draft.id?'已保存的笔记':'写笔记':'读书笔记'}</h3>${mini('hide-notes','close','收起笔记栏')}</div>`;
  if(!draft)return `<aside class="lib-writing" ${panel}>${head}
    ${cmd('blank-draft','写一篇笔记','plus','','lib-start-note')}
    ${related||'<p class="lib-side-empty">选中一段原文再写笔记，会自动带上原句、书名和页码。</p>'}</aside>`;
  const doc=w.docs.get(draft.id),item=s.map.get(draft.id);
  const locked=draft.packet||draft.id?'disabled':'';
  const projects=s.byKind.project.filter(active);
  const inputs=draft.id?`<h3>${h(item?.title||draft.title)}</h3>`:
    `<input data-lib-draft-title aria-label="笔记标题" placeholder="笔记标题" maxlength="240" value="${h(draft.title)}" ${locked}>`;
  const page=draft.id?`<span>${h(pageLabel(i,draft.position))}</span>`:
    `<label class="lib-page-field"><span>位置</span><input data-lib-draft-position type="number" aria-label="摘录位置" value="${h(draft.position||'')}" placeholder="未标" min="0" max="${i.details.pages||10000000}" ${locked}><span>${h(i.details.unit||'页')}</span></label>`;
  const project=draft.id?'':`<label class="lib-draft-project"><span>关联项目</span><select data-lib-draft-project ${locked}>
    ${option('','暂不关联',draft.project)+projects.map(p=>option(p.id,p.title,draft.project)).join('')}</select></label>`;
  const error=draft.error||doc?.error;
  const stale=!draft.id&&draft.mark&&draft.mark.hash!==w.docs.get(i.id)?.hash;
  const conflict=doc?.remote?`<div class="lib-alert">另一处修改了笔记。${cmd('compare-draft','对照两版')}</div>`:'';
  return `<aside class="lib-writing" ${panel} data-lib-composer="${h(draft.key)}">${head}
    <div class="lib-side-head">${inputs}<small data-lib-draft-status>${doc?docStatus(doc):draft.creating?'正在创建…':'草稿'}</small></div>
    <div class="lib-origin-row"><span title="${h(i.title)}">${h(i.title)}</span>${page}</div>
    ${draft.quote?`<blockquote class="lib-citation" tabindex="0">${h(draft.quote)}</blockquote>`:''}
    ${stale?`<div class="lib-alert">书籍正文已变化，请在原文中重新选段。${cmd('reselect','更新摘录')}</div>`:''}
    <textarea data-lib-draft aria-label="笔记内容" rows="6" placeholder="写下想法或问题…" ${draft.creating?'disabled':''}></textarea>
    ${project}${conflict}${error?`<p role="alert" class="lib-alert">${h(error)}</p>`:''}
    <div class="lib-draft-actions">
      ${cmd('save-draft',error&&draft.id?'重试保存':'保存笔记','check','','primary',draft.creating||doc&&cannotSave(doc)?'disabled':'')}
      ${draft.quote?cmd('source','查看出处','',draft.id||''):''}
      ${draft.id?cmd('open-draft','打开笔记','',draft.id):cmd('cancel-draft','取消','','','',locked)}
    </div>
    ${item?evidenceButton(item,w,doc):''}
    ${related}
  </aside>`;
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
function composeClip(app,w,i,d,selection,previous){
  if(selection&&(!d.ready||!d.hash||d.blocked||d.remote||dirty(d)||busyDoc(d))){
    app.toast('先保存书籍正文并处理版本差异，再选段写笔记。');return;
  }
  const quote=selection?d.text.slice(d.start,d.end):'';
  if(selection&&!quote.trim()){app.toast('请在正文中选中要引用的文字。');return}
  const mark=selection?{book:i.id,start:d.start,end:d.end,hash:d.hash}:null;
  if(previous){
    if(previous.id||previous.packet)throw Error('请先确认上一次的保存结果。');
    Object.assign(previous,{mark,quote,error:''});
    return redraw(app,w);
  }
  const projects=w.index.neighbours.get(i.id).filter(t=>t.kind==='project'&&active(t));
  const position=Number(i.details.position)||0;
  const draft={key:crypto.randomUUID(),book:i.id,position,title:attribution(i,position).slice(0,240),
    project:projects.length===1?projects[0].id:'',text:'',quote,mark};
  w.drafts.set(draft.key,draft);w.side.set(i.id,draft.key);
  w.focus='draft';redraw(app,w);
  const field=document.querySelector('[data-lib-draft]');
  field?.focus({preventScroll:true});field?.scrollIntoView({block:'nearest'});
}
// The header and the selection action share one path. Leave ordinary creation
// to the shared editor when there is no highlighted book passage.
function libraryNote(app,desk){
  const el=desk.querySelector('[data-library]');
  if(!el)return false;
  const w=workspace(app.s),i=app.s.map.get(w.id),d=w.docs.get(w.id);
  if(i?.kind!=='book'||!d)return false;
  capture(w,el);
  if(d.start===d.end)return false;
  composeClip(app,w,i,d,true);
  return true;
}
function clipHeader(i,draft){
  if(!draft.quote)return '';
  const link=makeLink({...i,title:attribution(i,draft.position)},location.origin);
  return insertText('',0,link,draft.quote).text+'\n';
}
async function saveDraft(app,w,i,draft){
  if(!draft||draft.creating)return;
  if(draft.id)return saveDoc(app,w,w.docs.get(draft.id));
  if(!draft.title.trim()||!draft.text.trim()&&!draft.quote)throw Error('请填写标题和笔记内容。');
  const n=Number(draft.position);
  if(!Number.isInteger(n)||n<0||n>(i.details.pages||10000000))throw Error('请填写书籍范围内的整数位置。');
  const details={on:app.s.today,source:attribution(i,n)};
  if(draft.mark)details.excerpt={...draft.mark,position:n};
  const links=[i.id];
  if(draft.project){
    if(!active(app.s.map.get(draft.project)))throw Error('关联项目已变更，请重新选择。');
    links.push(draft.project);
  }
  const prefix=clipHeader(i,draft);
  if(new TextEncoder().encode(prefix+draft.text).length>1048576)throw Error('内容过长，请缩短摘录或拆分笔记。');
  // Keep the same request ID on an ambiguous network failure. Once the record
  // exists even an interrupted first Markdown save retries against that ID.
  draft.packet??={base:app.s.version,requestId:crypto.randomUUID(),actions:[
    {op:'create',kind:'note',title:draft.title.trim(),details,links}
  ]};
  draft.creating=true;draft.error='';
  redraw(app,w);
  try{
    const created=await app.api('/command','POST',draft.packet);
    draft.id=created.result[0].id;
    draft.prefix=prefix;
    const doc=getDoc(w,{id:draft.id,title:draft.title});
    receive(doc,{text:'',hash:null,rev:0});
    doc.seen='new';
    doc.text=draft.prefix+draft.text;
    doc.start=doc.end=doc.text.length;
    draft.creating=false;
    await saveDoc(app,w,doc);
  }catch(error){
    if(!draft.id&&error.code>=400&&error.code<500)delete draft.packet;
    draft.error=error.message;
    if(error.code===409)await app.refresh().catch(()=>{});
  }finally{
    draft.creating=false;redraw(app,w);
  }
}
function removeDraft(app,w,draft){
  if(!draft||draft.creating)return;
  const remove=()=>{
    w.drafts.delete(draft.key);
    if(w.side.get(draft.book)===draft.key)w.side.delete(draft.book);
    redraw(app,w);
  };
  if(!draft.id&&draft.text)return app.editor.confirm('取消这篇笔记？',para('尚未保存的笔记内容将被放弃。'),remove,'放弃草稿');
  remove();
}
// Never treat stale character offsets as evidence. Reposition a changed file
// only when the old passage is still present exactly once.
function clipRange(text,mark,quote,same){
  if(same&&mark.start>=0&&mark.end<=text.length&&mark.start<mark.end)return [mark.start,mark.end];
  if(!quote)return null;
  const start=text.indexOf(quote);
  return start>=0&&text.indexOf(quote,start+1)<0?[start,start+quote.length]:null;
}
function showRange(ta,[start,end]){
  ta.focus({preventScroll:true});ta.setSelectionRange(start,end);
  revealSelection(ta,true);
  ta.scrollIntoView({block:'nearest'});
}
function revealSelection(ta,center=false){
  const {selectionStart:start,selectionEnd:end}=ta;
  if(!ta.clientHeight||!ta.value||start===end&&!center)return;
  // Native textareas expose a scroll position but no caret rectangle. Measure
  // the same wrapped lines to reveal passages deep inside a chapter.
  const mirror=document.createElement('div'),style=getComputedStyle(ta);
  for(const key of ['fontFamily','fontSize','fontWeight','fontStyle','lineHeight','letterSpacing',
    'wordSpacing','padding','whiteSpace','wordBreak','overflowWrap','tabSize','direction'])
    mirror.style[key]=style[key];
  Object.assign(mirror.style,{position:'fixed',top:'0',left:'0',visibility:'hidden',width:ta.clientWidth+'px',boxSizing:'border-box'});
  mirror.textContent=ta.value;document.body.append(mirror);
  try{
    const range=document.createRange();
    range.setStart(mirror.firstChild,start);range.setEnd(mirror.firstChild,Math.min(ta.value.length,Math.max(start+1,end)));
    const rect=range.getBoundingClientRect(),y=rect.top-mirror.getBoundingClientRect().top;
    const bottom=y+Math.min(rect.height,ta.clientHeight);
    if(center||y<ta.scrollTop||bottom>ta.scrollTop+ta.clientHeight){
      ta.scrollTop=Math.max(0,y-Math.max(0,Math.min(ta.clientHeight/3,ta.clientHeight-rect.height-4)));
    }
  }finally{mirror.remove()}
}
// Resizing or changing type should not move a passage off the page. Without
// a selection, keep the same relative reading position in the document.
function reflow(ta,doc,change){
  const progress=ta.scrollTop/Math.max(1,ta.scrollHeight-ta.clientHeight);
  change();
  if(ta.selectionStart!==ta.selectionEnd)revealSelection(ta);
  else ta.scrollTop=progress*(ta.scrollHeight-ta.clientHeight);
  keepPosition(ta,doc);
}
async function locateClip(app,w,ta,doc,location){
  const {mark}=location;
  const same=doc.hash===mark.hash&&!dirty(doc);
  let quote=location.quote;
  if(!same&&!quote){
    try{
      const text=doc.hash===mark.hash?doc.base:formatText((await app.api(bodyURL(doc.id)+'?version='+encodeURIComponent(mark.hash))).text);
      quote=text.slice(mark.start,mark.end);
    }catch{/* A deleted revision must not silently select unrelated text. */}
  }
  if(!ta.isConnected||w.location!==location)return;
  w.location=null;
  const range=clipRange(ta.value,mark,quote,same&&doc.hash===mark.hash&&!dirty(doc));
  if(!range)return app.toast('来源正文已变化，无法唯一定位原句，请对照笔记复查。');
  showRange(ta,range);keepPosition(ta,doc);
  if(!same)app.toast('来源正文已变化，已定位到唯一匹配的原句。');
}
const unavailableBook='来源书籍已归档或不可用。';
function goToSource(app,w,note,draft){
  const mark=note?.details.excerpt||draft?.mark;
  if(!mark||!w.index.neighbours.has(mark.book))throw Error(unavailableBook);
  w.location={mark,quote:draft?.quote};
  w.returnNote=note?.id;
  if(w.id===mark.book){
    const el=mounted(app,w),doc=w.docs.get(w.id);
    if(el&&doc?.ready&&!doc.loading)return locateClip(app,w,el.querySelector('[data-lib-text]'),doc,w.location);
  }
  w.id=mark.book;w.revealCurrent=true;
  redraw(app,w);
}
// Jump to printed page labels or Markdown headings without editing the
// source, creating a reading activity, or changing the saved bookmark.
function bookOutline(doc){
  if(!doc.ready||!doc.base)return '';
  const sections=[];
  let fence='';
  for(const line of doc.base.matchAll(/^.{1,180}$/gm)){
    const title=line[0].trim();
    const marker=title.match(/^(?:\x60{3,}|~{3,})/)?.[0];
    if(marker){
      if(!fence)fence=marker;
      else if(marker.startsWith(fence)&&title===marker)fence='';
      continue;
    }
    if(fence||!/^(?:#{1,6}\s+\S|第\s*[0-9一二三四五六七八九十百千万零〇]+\s*[页章节卷篇](?:$|[\s·、：:]))/u.test(title))continue;
    sections.push(option(line.index,title.replace(/^#{1,6}\s+/,''),''));
  }
  if(sections.length<2)return '';
  return `<select data-lib-jump aria-label="书内目录" title="跳转到原文位置，不更改书签" ${dirty(doc)?'hidden':''}>
    <option value="">书内目录</option>${sections.join('')}</select>`;
}
function reader(s,w,i,doc){
  const reading=i.kind==='book';
  const back=w.returnNote&&w.index.neighbours.has(w.returnNote)&&reading?
    cmd('open','返回笔记','back',w.returnNote):'';
  const sub=[sourceOf(i),i.details.on].filter(Boolean);
  const draft=draftAt(w),isDraft=draft&&(!draft.id||pending(w.docs.get(draft.id)));
  const total=reading?noteCount(w,i):0;
  const notes=reading?cmd('notes','本书笔记 <b data-total="'+total+'">'+(isDraft?'草稿':total)+'</b>','note','','lib-note-button',
    'aria-controls="lib-notes" aria-expanded="'+notesOpen(w,i)+'"'):'';
  const title=`<div class="lib-title"><div class="lib-meta">${I(kinds[i.kind],15)}<span>${labels[i.kind]}${sub.map(t=>' · <span>'+h(t)+'</span>').join('')}</span></div>
    <div>${cmd('top','资料列表','list','','lib-top')}${iconBtn('edit','edit','编辑资料',i.id)}${iconBtn('chatitem','ai','与助手讨论已保存的记录',i.id)}<a class="btn icon" title="打开详情" aria-label="打开详情" href="#item/${h(i.id)}">${I('expand',16)}</a></div></div>`;
  const focusText=w.focusReader?'退出专注阅读':'专注阅读';
  const tools=`<div class="lib-typeset" role="group" aria-label="阅读显示">
    ${cmd('font-down','A−','','','','aria-label="减小字号" title="减小字号"'+(w.fontSize===textSizes[0]?' disabled':''))}
    <output data-lib-size aria-label="当前字号">${w.fontSize}</output>
    ${cmd('font-up','A+','','','','aria-label="增大字号" title="增大字号"'+(w.fontSize===textSizes.at(-1)?' disabled':''))}
    ${cmd('focus-reader',`<span>${w.focusReader?'退出专注':'专注'}</span>`,'peek','','lib-focus-btn',
      'aria-label="'+focusText+'" aria-pressed="'+w.focusReader+'" title="'+focusText+' · Esc 退出"')}
    </div>`;
  return `<section class="lib-reader" data-lib-editor="${h(i.id)}" aria-label="资料正文">
    <header>
      <div class="lib-heading">${reading?jacket(i):''}<div>${title}<h2>${h(i.title)}</h2>${reading?book(s,i):''}</div></div>
      ${readerSummary(i.details.summary,doc)}
      <div class="lib-associations">${linkedItems(w,i)}${notes}</div>
    </header>
    <div class="lib-editor-head">
      ${reading?bookOutline(doc):''}
      <span class="lib-format">正文</span><span class="lib-meter" data-lib-count></span>
      ${reading?'<button class="lib-picked lib-act" data-lib="take-quote" data-lib-picked type="button" title="用选段写笔记 · Ctrl / ⌘ + Enter" hidden></button>':
        '<span class="lib-picked" data-lib-picked hidden></span>'}<span class="grow"></span>
      ${tools}
    </div>
    ${notice(doc)}
    <textarea spellcheck="false" data-lib-text aria-label="Markdown 原文" placeholder="${doc.ready?'写下正文，或拖入左侧资料作为引用…':doc.error?'正文暂时无法读取。':'正在读取原文…'}" ${doc.ready?'':'disabled'}></textarea>
    ${reading?`<div class="lib-clip-tools">
      ${cmd('excerpt','用选段写笔记','edit','','primary','aria-keyshortcuts="Control+Enter Meta+Enter" title="先选中一段原文 · Ctrl / ⌘ + Enter"')}${cmd('copy','复制引文','link')}${back}
      <span class="grow"></span>${cmd('new-draft','写笔记','plus','','lib-plain-note')}
    </div>${readingTools(s,i)}`:i.kind==='note'?`<div class="lib-clip-tools">${sourceAction(i)}${evidenceButton(i,w,doc)}</div>`:''}
    <div class="lib-footer">
      <span data-lib-status role="status">${docStatus(doc)}</span><span class="grow"></span>
      ${doc.versions?.some(v=>v.hash!==doc.hash)?cmd('history','历史','clock'):''}
      ${cmd('reset-body','撤销修改','','','lib-reset',dirty(doc)&&!doc.remote?'':'hidden')}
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
  doc.width=ta.clientWidth;
  doc.start=ta.selectionStart;doc.end=ta.selectionEnd;doc.direction=ta.selectionDirection;doc.scroll=ta.scrollTop;
}
function selectionStatus(el,ta){
  const badge=el.querySelector('[data-lib-picked]');
  const n=ta.selectionEnd-ta.selectionStart;
  badge.hidden=n===0;
  const label=n?(badge.tagName==='BUTTON'?'摘录选段 · ':'选中 ')+n+' 字符':'';
  if(badge.textContent!==label)badge.textContent=label;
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
  const side=el.querySelector('[data-lib-composer]'),area=side?.querySelector('[data-lib-draft]');
  const draft=w.drafts.get(side?.dataset.libComposer);
  if(area&&draft)Object.assign(draft,{start:area.selectionStart,end:area.selectionEnd,direction:area.selectionDirection,scroll:area.scrollTop});
  if(area&&document.activeElement===area)w.focus='draft';
  if(ta&&document.activeElement===ta)w.focus='text';
  else if(document.activeElement?.matches('[data-lib-query]')){w.focus='query';w.caret=document.activeElement.selectionStart}
}
function library(s,v={}){
  const w=workspace(s);
  if(typeof document!=='undefined')capture(w,document.querySelector('[data-library]'));
  w.index=libraryIndex(s);
  const {records,neighbours,bodies}=w.index;
  if(['book','note','life','all',''].includes(v.libraryKind))w.kind=v.libraryKind==='all'?'':v.libraryKind;
  if(['kind','month','related','none'].includes(v.libraryGroup))w.group=v.libraryGroup;
  delete v.libraryKind;delete v.libraryGroup;
  if(v.libraryTarget){
    const id=v.libraryTarget,mark=s.map.get(id)?.details.excerpt;
    if(neighbours.has(id)){
      w.id=id;w.revealCurrent=true;w.returnNote=null;w.location=null;
      if(v.librarySource&&mark&&neighbours.has(mark.book)){
        w.returnNote=id;w.id=mark.book;w.location={mark};
      }else if(v.librarySource)v.libraryNotice=unavailableBook;
    }else v.libraryNotice='记录已变化，请重新选择。';
    delete v.libraryTarget;delete v.librarySource;
  }
  if(!neighbours.has(w.id)){
    const filtered=w.kind?records.filter(i=>i.kind===w.kind):records;
    const available=filtered.length?filtered:records;
    w.id=(available.find(i=>bodies.get(i.id)?.status==='ok')||available[0])?.id;
    w.revealCurrent=true;
  }
  const i=s.map.get(w.id);
  const side=draftAt(w);
  for(const [key,draft]of w.drafts)if(draft.id&&draft!==side&&!pending(w.docs.get(draft.id))){
    w.drafts.delete(key);
    if(w.side.get(draft.book)===key)w.side.delete(draft.book);
  }
  // A book can have an unsaved excerpt while its own text is clean. Its
  // original selection, scroll and summary still belong to that draft.
  for(const [id,d] of w.docs)if(id!==w.id&&id!==side?.id&&!w.side.has(id)&&!pending(d))w.docs.delete(id);
  const lost=[...w.docs.values()].filter(d=>pending(d)&&!neighbours.has(d.id)&&d.id!==side?.id);
  const orphaned=[...w.drafts.values()].filter(d=>!d.id&&!neighbours.has(d.book));
  const recover=lost.length||orphaned.length?`<div class="lib-alert">来源已归档或不可用。
    ${[...lost,...orphaned].map(d=>cmd('rescue','取回草稿 · '+h(d.title),'',d.id||d.key)).join('')}</div>`:'';
  const reading=i?.kind==='book';
  const content=i?`<div class="lib-split${reading?' lib-reading':''}${w.focusReader?' lib-focused':''}" style="--lib-type-size:${w.fontSize}px">${sources(s,w)}${reader(s,w,i,getDoc(w,i))}${reading?writing(s,w,i):''}</div>`:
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
      if(w.id===doc.id||draftAt(w)?.id===doc.id)redraw(app,w);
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
  if(d.width&&ta.clientWidth!==d.width)revealSelection(ta);
  if(w.focus==='text')ta.focus({preventScroll:true});
  if(w.focus==='draft')el.querySelector('[data-lib-draft]')?.focus({preventScroll:true});
  if(w.focus==='query'){q.focus({preventScroll:true});q.setSelectionRange(w.caret,w.caret)}
  w.focus='';
}
function editorStatus(el,d){
  el.querySelector('[data-lib-status]').textContent=docStatus(d);
  el.querySelector('[data-lib-count]').textContent=d.text.length+' 字符';
  el.querySelector('[data-lib=save]').disabled=!!cannotSave(d);
  const jump=el.querySelector('[data-lib-jump]');
  if(jump)jump.hidden=dirty(d);
  el.querySelector('.lib-reset').hidden=!dirty(d)||!!d.remote||d.saving;
  const marker=el.querySelector('.lib-card.current [data-lib-flag]');
  if(marker&&!d.blocked)marker.textContent=dirty(d)?'草稿':'';
  const proof=el.querySelector('.lib-reader [data-do=progress]');
  if(proof)proof.disabled=!d.hash||!!(pending(d)||busyDoc(d)||d.remote||d.blocked);
}
function writingStatus(el,doc){
  const side=el.querySelector('.lib-writing');
  const badge=el.querySelector('[data-lib=notes] b');
  if(badge)badge.textContent=pending(doc)?'草稿':badge.dataset.total;
  side.querySelector('[data-lib-draft-status]').textContent=docStatus(doc);
  side.querySelector('[data-lib=save-draft]').disabled=!!cannotSave(doc);
  const proof=side.querySelector('[data-do=progress]');
  if(proof)proof.disabled=!doc.hash||!!(pending(doc)||busyDoc(doc)||doc.remote||doc.blocked);
  const marker=el.querySelector(`[data-lib-card="${CSS.escape(doc.id)}"] [data-lib-flag]`);
  if(marker)marker.textContent=dirty(doc)?'草稿':'';
}
function bindDraft(app,w,el,draft){
  if(!draft)return;
  const side=el.querySelector('[data-lib-composer]'),doc=w.docs.get(draft.id);
  if(!side)return;
  const area=side.querySelector('[data-lib-draft]');
  const prefix=doc&&doc.text.startsWith(draft.prefix)?draft.prefix:'';
  area.value=doc?doc.text.slice(prefix.length):draft.text;
  area.setSelectionRange(draft.start??area.value.length,draft.end??area.value.length,draft.direction);
  area.scrollTop=draft.scroll||0;
  if(doc&&w.index.neighbours.has(doc.id))void loadDoc(app,w,doc);
  side.oninput=e=>{
    const field=e.target;
    if(field===area){
      if(doc){doc.text=prefix+area.value;writingStatus(el,doc);w.search?.display()}
      else draft.text=area.value;
    }else if(field.matches('[data-lib-draft-title]'))draft.title=field.value;
    else if(field.matches('[data-lib-draft-position]')){
      const book=app.s.map.get(draft.book);
      const auto=draft.title===attribution(book,draft.position).slice(0,240);
      draft.position=field.value;
      if(auto)side.querySelector('[data-lib-draft-title]').value=draft.title=attribution(book,draft.position).slice(0,240);
    }
    else if(field.matches('[data-lib-draft-project]'))draft.project=field.value;
  };
}
async function copyPassage(app,ta,i){
  const selected=ta.value.slice(ta.selectionStart,ta.selectionEnd);
  if(!selected.trim())throw Error('请先在正文中选择要复制的文字。');
  const value=selected+'\n'+attribution(i,i.details.position);
  try{await navigator.clipboard.writeText(value)}
  catch{
    // The embedded workspace may not have async clipboard permission.
    const field=document.createElement('textarea');
    field.value=value;
    Object.assign(field.style,{position:'fixed',left:'0',top:'0',opacity:'0'});
    document.body.append(field);
    try{
      field.select();
      if(!document.execCommand('copy'))throw Error('请按 Ctrl / ⌘ C 复制选中的文字。');
    }finally{field.remove();ta.focus({preventScroll:true})}
  }
  app.toast('引文和出处已复制');
}
function bindLibrary(app,root){
  const el=root.querySelector('[data-library]');
  if(!el)return;
  if(app.v?.libraryNotice){
    app.toast(app.v.libraryNotice);
    delete app.v.libraryNotice;
  }
  const {s}=app,w=workspace(s),i=s.map.get(w.id),d=w.docs.get(w.id);
  w.key=s.workspace;
  const ta=el.querySelector('[data-lib-text]');
  const draft=draftAt(w);
  const toggle=el.querySelector('[data-lib=summary]');
  // Pointer users can keep typing in the live editor. Keyboard focus stays on the button.
  if(toggle)toggle.onmousedown=e=>{if(e.button===0&&document.activeElement===ta)e.preventDefault()};
  const stream=()=>el.querySelector('.lib-stream');
  const reset=()=>{if(stream())stream().scrollTop=0;w.scroll=0;w.offset=0;w.limit=pageSize;redraw(app,w)};
  const reveal=()=>{
    const reader=root.querySelector('.lib-reader');
    if(reader&&reader.offsetLeft===root.querySelector('.lib-source').offsetLeft)reader.scrollIntoView({block:'start'});
  };
  const notes=visible=>{
    if(!i||i.kind!=='book')return;
    const side=el.querySelector('.lib-writing');
    if(draft)draft.collapsed=!visible;
    w.notesId=visible?i.id:'';
    reflow(ta,d,()=>{side.hidden=!visible});
    el.querySelector('[data-lib=notes]').setAttribute('aria-expanded',String(visible));
    const target=visible?side.querySelector('[data-lib-draft]')||side.querySelector('[data-lib=blank-draft]'):ta;
    target.focus({preventScroll:true});
    if(visible)side.scrollIntoView({block:'nearest'});
    else ta.scrollIntoView({block:'nearest'});
  };
  const focusReader=()=>{
    w.focusReader=!w.focusReader;
    if(w.focusReader&&i.kind==='book'&&notesOpen(w,i))notes(false);
    const split=el.querySelector('.lib-split'),button=el.querySelector('[data-lib=focus-reader]');
    reflow(ta,d,()=>split.classList.toggle('lib-focused',w.focusReader));
    const label=w.focusReader?'退出专注阅读':'专注阅读';
    button.setAttribute('aria-label',label);button.title=label+' · Esc 退出';
    button.setAttribute('aria-pressed',String(w.focusReader));
    button.querySelector('span').textContent=w.focusReader?'退出专注':'专注';
    ta.focus({preventScroll:true});
    ta.scrollIntoView({block:'nearest'});
  };
  const run=async({lib:type,libId:id})=>{
    if(type==='rescue'){
      const doc=w.docs.get(id)||w.drafts.get(id);
      app.editor.show('取回未保存的草稿',para('请复制下方内容。恢复来源后可以继续编辑。')+
        '<label class="field">当前草稿<textarea readonly rows="12"></textarea></label>',null,'',true);
      document.querySelector('#editor textarea').value=[doc.quote,doc.text].filter(Boolean).join('\n\n');return;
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
      w.id=id;w.location=null;w.returnNote=null;redraw(app,w);reveal();return;
    }
    if(type==='focus-reader')return focusReader();
    if(type==='notes')return notes(!notesOpen(w,i));
    if(type==='hide-notes')return notes(false);
    if(type==='font-up'||type==='font-down'){
      const size=w.fontSize+(type==='font-up'?1:-1);
      if(!textSizes.includes(size))return;
      w.fontSize=size;
      reflow(ta,d,()=>el.querySelector('.lib-split').style.setProperty('--lib-type-size',size+'px'));
      el.querySelector('[data-lib-size]').textContent=size;
      el.querySelector('[data-lib=font-up]').disabled=size===textSizes.at(-1);
      el.querySelector('[data-lib=font-down]').disabled=size===textSizes[0];
      writePref(s,'libraryFontSize',size);
      return;
    }
    if(type==='excerpt'||type==='take-quote')return libraryNote(app,root)||app.toast('请先在正文中选择一段文字。');
    if(type==='copy')return copyPassage(app,ta,i);
    if(type==='new-draft'||type==='blank-draft')return libraryNote(app,root)||composeClip(app,w,i,d,false);
    if(type==='reselect'){capture(w,el);return composeClip(app,w,i,d,true,draft)}
    if(type==='save-draft')return saveDraft(app,w,i,draft);
    if(type==='cancel-draft')return removeDraft(app,w,draft);
    if(type==='compare-draft')return compare(app,w,w.docs.get(draft.id));
    if(type==='open-draft'){w.id=id;w.revealCurrent=true;redraw(app,w);reveal();return}
    if(type==='source')return goToSource(app,w,s.map.get(id),draft);
    if(type==='resume'){w.side.set(i.id,id);w.drafts.get(id).collapsed=false;w.focus='draft';redraw(app,w);return}
    if(type==='summary')return toggleSummary(el,toggle,ta,d,i.details.summary);
    if(type==='top'){
      if(w.focusReader)focusReader();
      el.querySelector('.lib-source').scrollIntoView({block:'start'});
      el.querySelector('[data-lib-query]').focus({preventScroll:true});return;
    }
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
  bindDraft(app,w,el,draft);
  restorePosition(w,el,d);
  selectionStatus(el,ta);
  // Opening the outer sidebar or rotating the device rewraps the original
  // independently of the reader controls. Summary folding changes only height.
  let lastWidth=ta.clientWidth;
  const resize=new ResizeObserver(()=>{
    if(!ta.isConnected){resize.disconnect();return}
    if(!ta.clientWidth||lastWidth===ta.clientWidth)return;
    lastWidth=ta.clientWidth;
    if(d.ready&&ta.selectionStart!==ta.selectionEnd){
      revealSelection(ta);
      keepPosition(ta,d);
    }
  });
  resize.observe(ta);
  void loadDoc(app,w,d);
  if(w.location&&w.location.mark.book===i.id&&d.ready&&!d.loading)void locateClip(app,w,ta,d,w.location).catch(fail);
  editorStatus(el,d);
  if(w.query||w.search)searchBodies(app,w,el);
  el.onchange=e=>{
    if(e.target.matches('[data-lib-jump]')){
      if(e.target.value!==''&&!dirty(d)){
        const offset=Number(e.target.value);
        showRange(ta,[offset,offset]);
        keepPosition(ta,d);selectionStatus(el,ta);
      }
      e.target.value='';return;
    }
    if(e.target.matches('[data-lib-project]')){
      e.target.closest('.lib-proof').querySelector('[data-do=progress]').dataset.id=e.target.value;
      return;
    }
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
      if(w.query)el.querySelector('[data-lib-results]').innerHTML=results(s,w);
    }else if(e.target.matches('[data-lib-query]')){
      w.query=e.target.value;w.scroll=0;w.offset=0;w.limit=pageSize;
      searchBodies(app,w,el);
    }
  };
  el.onkeydown=e=>{
    if(e.isComposing||e.defaultPrevented)return;
    if(e.key==='Escape'&&i.kind==='book'&&notesOpen(w,i)){
      e.preventDefault();e.stopPropagation();notes(false);return;
    }
    if(e.key==='Escape'&&w.focusReader){
      e.preventDefault();e.stopPropagation();focusReader();return;
    }
    if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)&&e.target===ta&&i.kind==='book'){
      e.preventDefault();e.stopPropagation();run({lib:'excerpt'}).catch(fail);return;
    }
    if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s'&&!e.isComposing){
      e.preventDefault();
      if(e.target.closest('[data-lib-composer]'))saveDraft(app,w,i,draft).catch(fail);
      else saveDoc(app,w,d).catch(fail);
    }
  };
  ta.onselect=ta.onkeyup=ta.onclick=ta.onselectionchange=()=>{
    keepPosition(ta,d);selectionStatus(el,ta);
  };
  ta.onscroll=()=>keepPosition(ta,d);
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
  const unsaved=()=>[...workspaces.values()].some(w=>[...w.docs.values()].some(pending)||
    [...w.drafts.values()].some(draft=>!draft.id));
  window.addEventListener('desk:check-drafts',e=>{if(unsaved())e.preventDefault()});
  window.addEventListener('beforeunload',e=>{
    if(unsaved()){e.preventDefault();e.returnValue=true}
  });
}

export {library,bindLibrary,libraryIndex,libraryGroups,receive,makeLink,insertText,libraryNote,clipRange};
