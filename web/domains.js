import {h,I,btn,groupRows} from './ui.js';
import {action} from './folio-editor.js';

// A package describes its own collections, views and groups. Keep its display
// names out of route keys, selectors and preference paths.
export const sheets=m=>Object.values(m.schema).sort((a,b)=>a.id.localeCompare(b.id));
const groupOf=b=>b.group||'未分组';
const grouped=m=>groupRows(sheets(m),groupOf);
const domainId=items=>'d'+items[0].id;
const count=(m,items)=>items.reduce((n,b)=>n+m.rows[b.id].length,0);
const dbLink=b=>`<a class="btn fx-soft" href="#database/${h(b.id)}">${I('stack',15)}${h(b.name)}</a>`;
const newRow=b=>b.native?'':action('create','新建'+b.name,b.id,'plus','fx-soft');
const recent=(m,b)=>[...m.rows[b.id]].sort((a,b)=>b.updated.localeCompare(a.updated)).slice(0,5);
const recordLink=r=>`<a class="fx-watchline" href="#record/${h(r.id)}"><span>${h(r.title)}</span>${I('right',14)}</a>`;

export function moduleNames(m){
  const names=new Set(sheets(m).flatMap(b=>b.pageViews.map(v=>v.module)).filter(Boolean));
  return {home:'总览',...Object.fromEntries([...names].map((name,i)=>['m'+i,name]))};
}

function overview(b){
  const visible=b.properties.filter(p=>p.type!=='title'&&!['created_time','last_edited_time','file'].includes(p.type));
  const columns=[...new Set([b.title,...b.pinned,...visible.map(p=>p.name)])].slice(0,5);
  return {name:'记录',source:b.id,type:'table',columns,sort:[]};
}

export function decksFor(m,tab){
  const all=sheets(m);
  if(tab==='home'){
    // Keep the native planning chain together. Packages with unrelated
    // collections still get a usable overview without any dashboard views.
    const order=['goal','plan','project','task'];
    const primary=order.map(kind=>all.find(b=>b.native===kind)).filter(Boolean);
    const first=[...new Set([...primary,...all])].slice(0,4);
    return first.map(b=>[b.id,[overview(b),...b.sourceViews.filter(v=>!v.by)]]);
  }
  const name=moduleNames(m)[tab],blocks=new Map();
  for(const b of all)for(const view of b.pageViews){
    if(!name||view.module!==name||!Object.hasOwn(m.schema,view.source))continue;
    const key=String(view.block??b.id);
    if(!blocks.has(key))blocks.set(key,[]);
    blocks.get(key).push(view);
  }
  return [...blocks].sort(([a],[b])=>a.localeCompare(b,'zh-CN',{numeric:true}));
}

function domainSheets(m,id){
  return [...grouped(m).values()].find(items=>domainId(items)===id);
}

// The catalog returns references for other collections so relation pickers
// remain complete. Request computed values only for the visible collections.
export function scopeFor(m,v,r){
  const known=id=>Object.hasOwn(m.schema,id);
  const sources=b=>[b.id,...b.sourceViews.map(t=>t.source),...b.pageViews.map(t=>t.source)].filter(known);
  if(v.name==='database'&&known(v.id))return sources(m.schema[v.id]);
  if(v.name==='record'&&r){
    const template=m.templates[r.db]?.find(t=>t.key===r.template);
    return [r.db,...m.schema[r.db].embedded.map(t=>t.source),template?.linked?.source].filter(known);
  }
  if(v.name==='domains'){
    const items=domainSheets(m,v.id);
    if(items)return items.flatMap(sources);
  }
  if(v.name==='folio'){
    const tab=Object.hasOwn(moduleNames(m),v.id)?v.id:'home';
    return decksFor(m,tab).flatMap(([,views])=>views.map(t=>t.source)).filter(known);
  }
  return sheets(m).slice(0,1).map(b=>b.id);
}

export function domainPanel(m,id,deck){
  const groups=[...grouped(m)],items=domainSheets(m,id);
  const nav=`<nav class="fx-area-tabs" aria-label="切换领域"><a class="btn ${items?'':'is-on'}" href="#domains">全部领域</a>
    ${groups.map(([name,list])=>`<a class="btn ${domainId(list)===id?'is-on':''}" href="#domains/${domainId(list)}">${h(name)}</a>`).join('')}</nav>`;
  if(!items){
    return `<header class="page-head fx-heading"><div><h1>领域看板</h1><p>按领域查看资料库和最近的记录。</p></div>
      ${btn('chat','本地 AI','ai','fx-soft')}</header>
      <div class="fx-atlas">${groups.map(([name,list],i)=>`<a href="#domains/${domainId(list)}" class="fx-area fx-tone-${i%5}">
        <div><i class="fx-ico">${I('stack',21)}</i>${I('arrow',17)}</div><h2>${h(name)}</h2>
        <p>${h(list.map(b=>b.name).slice(0,5).join('、'))}${list.length>5?'…':''}</p>
        <div class="fx-tally">${list.length} 个资料库 · ${count(m,list)} 条记录</div></a>`).join('')}</div>`;
  }
  const metric=(title,value)=>`<div class="dm-metric"><span>${title}</span><strong>${value}</strong></div>`;
  const properties=items.flatMap(b=>b.properties);
  return nav+`<div class="dm-root">
    <header class="dm-head"><h1>${h(groupOf(items[0]))}</h1><div class="dm-actions">${items.map(dbLink).join('')}</div></header>
    <div class="dm-stats">${metric('资料库',items.length)}${metric('记录',count(m,items))}
      ${metric('关联字段',properties.filter(p=>p.type==='relation').length)}${metric('模板',items.reduce((n,b)=>n+(m.templates[b.id]?.length||0),0))}</div>
    <div class="fx-boards">${items.map(b=>deck(m,'domain-'+b.id,[overview(b),...b.sourceViews.filter(v=>!v.by)],{compact:true})).join('')}</div>
  </div>`;
}

export function monitorPage(m){
  const sources=sheets(m).filter(b=>b.properties.some(p=>['rollup','formula'].includes(p.type)));
  const header=`<header class="page-head fx-heading"><div><h2>资料库汇总</h2>
    <p>打开资料库，查看计算结果和关联记录。</p></div>
    <a href="#database" class="btn fx-soft">全部资料库</a></header>`;
  return header+`<div class="fx-atlas">${sources.map((b,i)=>`<section class="panel fx-watch fx-tone-${i%5}">
      <div class="phead"><h2>${dbLink(b)}</h2>${newRow(b)}</div>
      ${recent(m,b).map(recordLink).join('')||'<p>还没有记录</p>'}</section>`).join('')}</div>`+
    (!sources.length?'<p class="fx-info">当前数据包未配置计算或汇总字段。</p>':'');
}
