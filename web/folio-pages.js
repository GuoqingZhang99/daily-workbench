import {archivedTasks,taskBin} from './task-trash.js';
import {styledValue} from './folio-styles.js';
import {art} from './desk-icons.js';
import {boardHeader,visibleDecks,iconFor} from './folio-layout.js';
import {h,I,groupRows} from './ui.js';
import {domainPanel,moduleNames,decksFor,monitorPage,sheets as listAll} from './domains.js';
import {viewHTML} from './folio-views.js';
import {action,localDate} from './folio-editor.js';
import {domainWorkspace} from './area-workspace.js';

export const anchor=(target,label,icon='',style='')=>`<a class="btn ${style}" href="#${h(target)}">${icon?I(icon,16):''}${h(label)}</a>`;
export const sheetLink=(m,id)=>anchor('database/'+id,m.schema[id].name,'stack','fx-soft');
const helper=(title,description,tools='')=>`<header class="page-head fx-heading"><div><h1>${h(title)}</h1><p>${h(description)}</p></div><div class="row wrap gap">${tools}</div></header>`;
const layoutNames={gallery:'画廊',table:'表格',list:'列表',calendar:'日历',timeline:'时间线',board:'看板',chart:'图表'};
const simpleNumber=v=>Number.isInteger(v)?v:String(Number(v.toFixed(4)));
const blank=v=>v==null||v===''||Array.isArray(v)&&!v.length;
const empty=message=>`<div class="fx-empty">${h(message)}</div>`;
const badge=(value,k='')=>`<span class="fx-badge ${k}">${h(value)}</span>`;
function rowLink(row){
  return `<a class="fx-ref" href="#record/${h(row.id)}">${h(row.title||'无标题')}</a>`;
}
export function valueHTML(v,m,p={},styles){
  if(styles&&typeof v==='string')return styledValue(v,styles);
  if(blank(v))return '<span class="fx-null">未填</span>';
  if(Array.isArray(v))return `<span class="fx-rel">${v.map(t=>valueHTML(t,m,p)).join('')}</span>`;
  if(v?.id&&v.db)return rowLink(v);
  if(v?.name&&p.type==='file')return v.data?`<a class="fx-ref" href="data:application/octet-stream;base64,${h(v.data)}" download="${h(v.name)}">${h(v.name)}</a>`:h(v.name);
  if(v?.start)return [v.start,v.end].filter(Boolean).map(t=>h(localDate(t,m.zone))).join(' 至 ');
  if(typeof v==='boolean')return badge(v?'是':'否',v?'good':'');
  if(typeof v==='number')return `<span class="fx-num" title="${h(v)}">${h(simpleNumber(v))}</span>`;
  if(['created_time','last_edited_time','date'].includes(p.type))return h(localDate(v,m.zone));
  if(p.type==='url'&&/^https?:\/\//i.test(v))return `<a class="fx-ref" target="_blank" rel="noreferrer" href="${h(v)}">${h(v)}</a>`;
  if(['select','status','multi_select'].includes(p.type))return badge(v);
  return `<span class="fx-result">${h(v)}</span>`;
}
function deck(m,key,views,{compact=false,parentId,wide=false}={}){
  const i=Math.min(m.choices.get(key)||0,views.length-1),v=views[i];
  if(!v)return '';
  const sheet=m.schema[v.source];
  if(!sheet)return empty('未找到关联的资料库。');
  const caption=x=>layoutNames[x.type]||x.type;
  const tabs=views.map((x,n)=>`<button type="button" class="fx-tab ${n===i?'on':''}" data-fx="switch" data-arg="${h(key)}" data-index="${n}" aria-pressed="${n===i}">${h(x.name||sheet.name)}<small>${h(caption(x))}</small></button>`).join('');
  return `<section class="fx-block ${wide?'sd-wide':''}" data-layout="${h(v.type)}" data-source="${v.source}" data-deck="${h(key)}"><div class="fx-blockhead"><span class="sd-sheet-icon">${art(iconFor(sheet),16)}</span><div class="fx-tabs">${tabs}</div>
    <a class="fx-locate" title="打开${h(sheet.name)}" href="#database/${sheet.id}">${I('stack',14)}${h(sheet.name)}</a></div>
    ${viewHTML(m,v,{key:key+'-'+i,parentId,compact})}</section>`;
}
function workbench(m,v){
  const modules=moduleNames(m);
  const tab=Object.hasOwn(modules,v.id)?v.id:'home';
  const groups=decksFor(m,tab);
  const jump=tab==='home'?'home':'database';
  const decks=visibleDecks(m,tab,groups).filter(t=>!t[2]);
  return boardHeader(m,tab,groups,modules,jump)+
    `<div class="fx-boards sd-layout-${tab}">${decks.map(([i,views,,wide])=>deck(m,tab+'-'+i,views,{compact:true,wide})).join('')}</div>`;
}
function history(m){
  const {count}=recycleSummary(m);
  return `<section class="panel fx-history"><div class="phead"><h2>最近操作</h2>${anchor('trash','回收站 · '+count,'back')}</div>
    ${m.history.slice(0,7).map(evt=>`<div class="fx-event"><time>${h(localDate(evt.at,m.zone))}</time><strong>${h(evt.source)}</strong><span>${(evt.affected.ids||[]).slice(0,4).map(x=>m.byId.has(x)?rowLink(m.byId.get(x)):'').join('')}${evt.affected.ids.length>4?' 等 '+evt.affected.ids.length+' 条':''}</span></div>`).join('')||empty('尚未通过资料库更改记录')}</section>`;
}
function recycleSummary(m){
  // A linked task keeps its identity across the two views. Restore it through the task workflow.
  const tasks=new Set(archivedTasks(m.deskState).map(t=>t.id));
  const other=m.trash.filter(r=>!tasks.has(r.id));
  return {count:tasks.size+other.length,other};
}
function recyclePage(m){
  const {other}=recycleSummary(m);
  return helper('回收站','保留原有资料关联。恢复时会检查时段冲突和单选上级。')+taskBin(m.deskState)+
    `<section class="panel"><div class="phead"><h2>其他资料 <span class="number">${other.length}</span></h2></div>
    ${other.map(r=>`<div class="fx-event"><time>${h(m.schema[r.db].name)}</time><b>${h(r.title)}</b>${action('restore','恢复',r.id,'back','fx-soft')}</div>`).join('')||empty('没有已移除的记录')}</section>`;
}
function directoryCreate(b){
  const label=h('新建'+b.name);
  return `<button type="button" class="btn icon" data-fx="create" data-arg="${h(b.id)}" aria-label="${label}" title="${label}">${I('plus',16)}</button>`;
}
function directory(m){
  const grouped=groupRows(listAll(m),b=>b.group||'未分组');
  return helper('全部资料库',Object.keys(m.schema).length+' 个资料库。选择资料库查看记录、属性和关联。',anchor('database/items','工作台记录','stack','fx-soft')+action('find','搜索记录和属性','','search','primary'))+
    `<div class="fx-directory">${[...grouped.entries()].map(([name,items])=>`<section class="panel"><h2>${h(name)}</h2>${items.map(b=>`<div class="fx-dir"><a href="#database/${b.id}"><small>${b.id}</small><b>${h(b.name)}</b><span>${m.rows[b.id].length}</span></a>${b.native?'<small>只读</small>':directoryCreate(b)}</div>`).join('')}</section>`).join('')}</div>`+history(m);
}
function dataTable(m,id){
  const b=m.schema[id];
  if(!b)return directory(m);
  const columns=b.properties.filter(p=>p.type!=='title').map(p=>p.name);
  const raw={name:'全部属性',type:'table',source:id,columns:[b.title,...columns],sort:[],condition:{operator:'and',filters:[]}};
  const extra=b.pageViews.reduce((a,v)=>{const k=v.module;if(!a.has(k))a.set(k,[]);a.get(k).push(v);return a},new Map());
  return helper(b.name,(b.group||'未分组')+' · '+m.rows[id].length+' 条记录 · '+b.properties.length+' 个属性',anchor('database','返回全部','left')+action('schema','属性定义',id,'stack','fx-soft')+(b.native?badge('工作台记录 · 只读'):action('create','新建记录',id,'plus','primary')))+
    deck(m,'raw-'+id,[...b.sourceViews,raw])+
    (extra.size?`<h2 class="fx-section">工作区中的相关视图</h2>${[...extra.entries()].map(([label,views],i)=>`<div class="fx-related"><h3>${h(label)}</h3>${deck(m,'in-'+id+'-'+i,views,{compact:true})}</div>`).join('')}`:'');
}

const linksNative=r=>r.native?anchor('item/'+r.id,({task:'任务详情',project:'进度与下一步',book:'阅读与正文',note:'笔记正文'})[r.native]||'工作台详情','project','fx-soft'):'';
export function typeName(p){
  return ({title:'标题',text:'文字',number:'数字',date:'日期',status:'状态',checkbox:'复选框',multi_select:'多选',select:'选择',url:'网址',relation:'关联',rollup:'汇总',formula:'公式',button:'按钮',person:'人员',file:'附件',created_time:'创建时间',last_edited_time:'上次编辑'})[p.type]||p.type;
}
function recordDetails(m,r){
  const template=(m.templates?.[r.db]||[]).find(t=>t.key===r.template);

  const b=m.schema[r.db],pByName=new Map(b.properties.map(p=>[p.name,p])),shown=new Set([b.title]);
  const render=name=>{
    const p=pByName.get(name);
    if(!p||shown.has(name)||p.type==='button')return '';
    shown.add(name);
    const calculated=['formula','rollup'].includes(p.type);
    const relation=p.type==='relation';
    const issue=r.issues?.[name];
    const content=valueHTML(r.fields[name],m,p,r.styles?.[name]);
    return `<div class="fx-prop ${calculated?'fx-formula':''}"><dt>
      ${calculated?action('expression',name,JSON.stringify([r.db,name]),'bars','fx-link'):h(name)}
      ${relation&&p.to?`<a href="#database/${p.to}" title="${h(m.schema[p.to].name)}">${I('stack',14)}</a>`:''}</dt>
      <dd>${content}${issue?`<p class="fx-warning">${h(issue)}</p>`:''}</dd></div>`;
  };
  const group=names=>names.map(render).join('');
  const pinned=group(b.pinned);
  const side=group(b.sidebar);
  const primary=b.properties.filter(p=>!shown.has(p.name)&&!['formula','rollup','button','relation','created_time','last_edited_time'].includes(p.type)&&!blank(r.fields[p.name])).map(p=>p.name);
  const populated=group(primary.slice(0,9));
  const relations=group(b.properties.filter(p=>p.type==='relation'&&r.fields[p.name]?.length).map(p=>p.name));
  const groups=b.sections.map(s=>[s.title,group(s.visible||[])]);
  groups.push(['其他属性',group(b.properties.filter(p=>p.type!=='formula'&&p.type!=='rollup').map(p=>p.name))]);
  groups.push(['计算与汇总',group(b.properties.map(p=>p.name))]);
  const extra=groups.filter(g=>g[1]).map(([name,list],i)=>`<details data-section="f${r.id}-${i}" class="fx-props"><summary>${h(name)}</summary><dl>${list}</dl></details>`).join('');
  const buttons=b.properties.filter(p=>p.type==='button').map(p=>'<span class="fx-badge">'+h(p.name)+'</span>').join('');
  const body=r.native?'<p class="fx-info">原生记录在此只读。打开工作台详情可查看和编辑正文及属性。</p>':
    '<div class="fx-content">'+(r.content?h(r.content):'暂无正文')+'</div>';
  const inline=template?.linked?[template.linked]:[];
  const lower=[...b.embedded,...inline].map((v,i)=>deck(m,'inside-'+r.id+'-'+i,[v],{compact:true,parentId:r.id})).join('');
  return `<div class="fx-record">
    <div class="fx-crumb">${anchor('database','全部资料库','stack')} / ${sheetLink(m,b.id)}${r.archived?badge('已归档'):''}</div>
    ${helper(r.title,b.name+' · 更新于 '+localDate(r.updated,m.zone),r.native?linksNative(r):action('edit','编辑',r.id,'edit','primary'))}
    ${buttons?`<div class="fx-actions">${buttons}<small>当前数据包未加载按钮动作。</small></div>`:''}
    <div class="fx-detail-cols">
      <div class="fx-stack">
        ${pinned||populated||relations?`<section class="panel fx-record-main"><dl>${pinned}${populated}${relations}</dl></section>`:''}
        <section class="panel fx-note"><div class="phead"><h2>${['book','note'].includes(r.native)?'笔记':'页面正文'}</h2>${!r.native?action('content','编辑正文',r.id,'edit','text'):''}</div>${body}</section>
      </div>
      <div class="fx-stack">
        ${side?`<section class="panel fx-sidebar"><h2>概览</h2><dl>${side}</dl></section>`:''}
        <section class="panel fx-calc"><h2>全部属性</h2>${extra}
          <div class="row gap wrap">${action('schema','查看定义',r.db,'stack','text')}${r.native?'':action('trash','移到回收站',r.id,'back','text')}</div>
        </section>
      </div>
    </div>
    ${lower?`<h2 class="fx-section">相关记录</h2>${lower}`:''}
    <p class="fx-small">${template?'模板 '+h(template.label)+' · ':''}记录 ID <code>${h(r.id)}</code> · 创建于 ${h(localDate(r.created,m.zone))}</p>
  </div>`;
}
export function folioPage(m,v){
  if(m.areas)return domainWorkspace(m,v);
  let body='';
  switch(v.name){
    case 'folio':body=workbench(m,v);break;
    case 'domains':body=domainPanel(m,v.id,deck);break;
    case 'database':body=Object.hasOwn(m.schema,v.id)?dataTable(m,v.id):directory(m);break;
    case 'record':body=m.record?recordDetails(m,m.record):empty('未找到这条记录');break;
    case 'monitor':body=monitorPage(m);break;
    case 'trash':body=recyclePage(m);break;
  }
  return `<div id="folio">${body}</div>`;
}
