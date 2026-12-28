import {arrangeDecks,allModules,workDirectory} from './folio-layout.js';
import {I,h,labels} from './ui.js';
import {editSheet,localDate,action} from './folio-editor.js';
import {anchor,folioPage as packagePage,typeName,valueHTML} from './folio-pages.js';
import {scopeFor,decksFor,moduleNames} from './domains.js';
import {fetchPanorama,panoramaPage,bindPanorama} from './panorama.js';
import {bindViews} from './folio-views.js';
import {areaModel,isAreaTab} from './area-workspace.js';

export const isFolio=v=>['folio','domains','record','rules','database','monitor','periods','trash'].includes(v.name);
const choices=new Map();
const sheetList=m=>Object.keys(m.schema).sort().map(k=>m.schema[k]);
const label=(title,body)=>`<label class="field"><span>${h(title)}</span>${body}</label>`;
const note=t=>`<p class="fx-info">${h(t)}</p>`;
const useModal=()=>document.querySelector('#modal');
export async function hasFolioPack(app){
  return (await app.api('/folio/status')).available===true;
}
export function folioPage(m,v){
  if(m.areas)return packagePage(m,v);
  if(m.mode==='package'){
    const followups=v.name==='monitor'?panoramaPage({deskState:m.deskState,packageAvailable:true},v):'';
    return followups+packagePage(m,v);
  }
  const notice=m.reason?'<p class="fx-warning" role="status">数据包未加载，已使用内置工作区。'+h(m.reason)+'</p>':'';
  return notice+panoramaPage(m,v);
}
export async function fetchFolio(app,v,state){
  const status=await app.api('/folio/status');
  if(v.name==='folio'&&(!status.available||isAreaTab(v.id))){
    return areaModel(state,status.available?'扩展资料库':'',status.reason);
  }
  const builtin=async()=>{
    const model=await fetchPanorama(app,v,state);
    return model&&{...model,reason:status.reason,packageAvailable:status.available};
  };
  const nativeList=v.name==='database'&&(v.id==='items'||Object.hasOwn(labels,v.id));
  if(!status.available||nativeList||['periods','rules'].includes(v.name))return builtin();
  const reference=await app.api('/folio/schema');
  let record=null;
  if(v.name==='record'){
    const item=state.items.find(r=>r.id===v.id);
    if(item&&(item.details?.private||item.details?.trashedAt||
      !Object.values(reference.schema).some(b=>b.native===item.kind)))return builtin();
    try{record=await app.api('/folio/record?id='+encodeURIComponent(v.id))}
    catch(e){
      if(e.code!==404)throw e;
      if(item)return builtin();
    }
  }
  const list=scopeFor(reference,v,record?.row);
  const data=await app.api('/folio'+(list.length?'?scope='+[...new Set(list)].join(','):''));
  if(record&&record.version!==data.version)return null;
  const allRows=Object.values(data.rows).flat();
  const byId=new Map(allRows.map(r=>[r.id,r]));
  if(record)byId.set(record.row.id,record.row);
  return {...reference,...data,mode:'package',deskState:state,allRows,byId,choices,record:record?.row};
}
function previewHTML(m,p){
  const format=(db,key,value)=>{
    if(!m.schema[db]?.properties.some(t=>t.name===key&&t.type==='date'))return h(value);
    return String(value).split(' 至 ').map(v=>{
      if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})$/.test(v)||!Number.isFinite(Date.parse(v)))return h(v);
      const seconds=v.slice(17,19),fraction=v.match(/\.\d+/)?.[0]||'';
      const precision=Number(seconds)||Number(fraction)?':'+seconds+(Number(fraction)?fraction:''):'';
      return `<time datetime="${h(v)}" title="${h(v)}">${h(localDate(v,m.zone)+precision)}</time>`;
    }).join(' 至 ');
  };
  const changes=p.details.map(step=>`<section class="fx-change">
    <div><strong>${h(step.title)}</strong><small>${h(step.kind)}${step.db?' · '+h(m.schema[step.db].name):''}</small></div>
    ${step.changes.map(v=>`<div class="fx-pair"><span>${h(v.field)}</span><del>${format(step.db,v.field,v.old)}</del>${I('arrow',15)}<ins>${format(step.db,v.field,v.value)}</ins></div>`).join('')}</section>`).join('');
  return `<div class="fx-preview">${p.warnings.map(t=>`<p class="fx-warning">${h(t)}</p>`).join('')}
    ${changes}${p.total>p.details.length?note('已列出前 '+p.details.length+' 项，共 '+p.total+' 项。'):''}
    ${p.desk.length?`<details class="fx-extra" open><summary>主工作台也会更新</summary>${p.desk.map(x=>`<p>${h(x.description)}</p>`).join('')}</details>`:''}
    ${note('工作区版本 '+p.base+' · 按 '+localDate(p.now,m.zone)+' 预演，时区 '+m.zone+'。五分钟内有效，期间资料被修改将要求重新预览。')}</div>`;
}
// The shared editor re-enables its original submit button on completion.
// Replace an expired button so it can never be reactivated by that cleanup.
function lockExpired(form){
  const submit=form.querySelector('[type=submit]'),lock=submit.cloneNode(false);
  lock.disabled=true;lock.textContent='已失效';submit.replaceWith(lock);
}
export async function planFolio(app,m,cmd,back,base=m.version){
  const dialog=useModal(),origin=dialog.open?dialog.querySelector('form'):null,route=location.hash;
  const p=await app.api('/folio/preview','POST',{base,command:cmd});
  const discard=()=>p.token&&app.api('/folio/cancel','POST',{token:p.token}).catch(()=>{});
  if(route!==location.hash||origin!==(dialog.open?dialog.querySelector('form'):null)){
    discard();return;
  }
  if(!p.changed){
    throw Error('内容没有变化，无需保存');
  }
  let busy=false,expired=false,timer;
  const expire=reason=>{
    if(expired||!form.isConnected||!dialog.open)return;
    expired=true;lockExpired(form);
    const alert=form.querySelector('.form-error');
    alert.textContent=reason.split('。')[0]+'。'+(back?'点「返回修改」取回草稿，重新载入资料后再预览。':'关闭预览，刷新页面后再试。');
    alert.hidden=false;
  };
  const preventCancel=e=>{if(busy)e.preventDefault()};
  const cleanup=()=>{
    clearTimeout(timer);
    dialog.removeEventListener('cancel',preventCancel);
    dialog.removeEventListener('close',abandon);
  };
  const abandon=()=>{cleanup();discard()};
  app.editor.show('确认'+p.source+' · '+p.total+' 项',previewHTML(m,p),async()=>{
    if(expired||busy)return false;
    if(Date.now()>=Date.parse(p.until)){expire('预览已过期。');return false}
    busy=true;
    const controls=[...form.querySelectorAll('button[type=button]')];
    controls.forEach(b=>b.disabled=true);
    let reply;
    try{reply=await app.api('/folio/confirm','POST',{token:p.token})}
    catch(e){
      busy=false;controls.forEach(b=>b.disabled=false);
      if(e.code===409){expire(e.message);return false}
      throw e;
    }
    cleanup();
    if(!form.isConnected||!dialog.open)return false;
    const target=reply.result?.open;
    dialog.close();
    if(target&&(cmd.op!=='edit'||app.v.name==='record'))app.navigate('record/'+target);
    else if(cmd.op==='trash'&&app.v.name==='record')app.navigate('database/'+m.record.db);
    else await app.refresh();
    app.toast('已保存 · '+p.source);
    return false;
  },'确认写入',true);
  const form=dialog.querySelector('form');
  form.addEventListener('submit',e=>{if(expired||busy){e.preventDefault();e.stopImmediatePropagation()}},true);
  dialog.addEventListener('cancel',preventCancel);
  dialog.addEventListener('close',abandon,{once:true});
  timer=setTimeout(()=>{if(!busy)expire('预览超过五分钟，已失效。')},Math.max(0,Date.parse(p.until)-Date.now()));
  if(back){
    const foot=form.querySelector('.modal-foot');
    foot.classList.add('wrap');
    foot.insertAdjacentHTML('afterbegin',action('backdraft','返回修改','','left','text'));
    form.querySelector('[data-fx=backdraft]').onclick=()=>{if(!busy){abandon();back(expired)}};
  }
}
function sourceView(app,m,db){
  const b=m.schema[db];
  const rows=b.properties.map(p=>{
    const calc=['formula','rollup'].includes(p.type);
    const detail=p.type==='relation'?(p.to?h(m.schema[p.to].name)+(p.inverse?' ↔ '+h(p.inverse):' · 单向')+(p.limit===1?' · 限一项':''):'未指定关联目标'):
      p.type==='rollup'?h(p.via+' → '+p.target+' · '+(p.aggregate||'原值')):
      Array.isArray(p.options)&&p.options.length?h(p.options.join('、')):Array.isArray(p.dependencies)&&p.dependencies.length?'引用 '+h(p.dependencies.join('、')):'';
    return `<div class="fx-def"><small>${h(typeName(p))}</small><b>${calc?action('expression',p.name,JSON.stringify([db,p.name]),'bars','fx-link'):h(p.name)}</b><span>${detail}</span></div>`;
  });
  app.editor.show(b.name+' · '+rows.length+' 个属性',`<div class="fx-definitions">${rows.join('')}</div>`,null,'',true);
  useModal().querySelector('.fx-definitions').onclick=e=>{
    const control=e.target.closest('[data-fx="expression"]');if(!control)return;
    expressionView(app,m,...JSON.parse(control.dataset.arg),()=>sourceView(app,m,db)).catch(err=>app.toast(err.message))
  }
}
async function expressionView(app,m,db,name,back){
  const {column:p,expression}=await app.api('/folio/expression?'+new URLSearchParams({db,field:name}));
  const r=m.record?.db===db?m.record:null;
  const dependency=(Array.isArray(p.dependencies)?p.dependencies:[p.via]).filter(k=>k&&m.schema[db].properties.some(t=>t.name===k));
  const explanation=expression?`<pre>${h(expression)}</pre>`:`<p>${h(p.via)} → ${h(p.target)} · ${h(p.aggregate||'保留原值')}</p>`;
  const details=r?`<h3>本条结果</h3><div class="fx-example">${valueHTML(r.fields[name],m,p)}</div>
    ${r.issues[name]?`<p class="fx-warning">${h(r.issues[name])}</p>`:''}
    ${dependency.length?`<h3>本条输入</h3>${dependency.map(k=>`<div class="fx-def"><b>${h(k)}</b><div>${valueHTML(r.fields[k],m)}</div></div>`).join('')}`:''}`:'';
  app.editor.show(m.schema[db].name+' · '+name,`<div class="fx-expression">${back?action('return','返回定义','','left','text'):''}${details}<h3>${h(typeName(p))}定义</h3>${explanation}${note('公式与汇总只读。更改来源属性后，详情和各视图会按同一份数据重算。')}</div>`,null,'',true);
  if(back)useModal().querySelector('[data-fx=return]').onclick=back;
}
function find(app,m){
  app.editor.show('查找资料',`<input type="search" name="find" aria-label="查找资料" placeholder="输入名称、属性或关键词"><div class="fx-found"></div>`);
  const search=useModal().querySelector('input'),container=useModal().querySelector('.fx-found');
  const draw=()=>{
    const q=search.value.trim().toLowerCase();
    const matches=m.allRows.filter(r=>r.title.toLowerCase().includes(q)).sort((a,b)=>b.updated.localeCompare(a.updated));
    const dbs=sheetList(m).filter(b=>b.name.includes(q)||b.properties.some(p=>p.name.toLowerCase().includes(q)));
    container.innerHTML=`<h3>资料库 · ${dbs.length}</h3><div class="row gap wrap">${dbs.slice(0,q?dbs.length:8).map(b=>anchor('database/'+b.id,b.name,'stack','fx-soft')).join('')}</div>
      <h3>记录 · ${matches.length}</h3>${matches.slice(0,100).map(r=>`<a href="#record/${r.id}"><span>${h(r.title)}</span><small>${h(m.schema[r.db].name)}</small></a>`).join('')}`;
  };
  search.oninput=draw;draw()
}

export function bindFolio(app,desk,m){
  if(m.areas)return;
  if(m.mode==='builtin')return bindPanorama(app,desk,m);
  const modules=moduleNames(m);
  const root=desk.querySelector('#folio');
  const save=(cmd,back)=>planFolio(app,m,cmd,back);
  const actions={
    create:(id,defaults={})=>editSheet(app,m,id,null,defaults,save),
    open:id=>app.navigate('record/'+id),
    edit:async id=>{
      let row=m.record?.id===id?m.record:null;
      if(!row){
        const detail=await app.api('/folio/record?id='+encodeURIComponent(id));
        if(detail.version!==m.version)throw Error('这条资料刚刚变化，请刷新查看');
        row=detail.row;
      }
      editSheet(app,m,row.db,row,{},save);
    },
    patch:(id,fields)=>save({op:'edit',id,fields}),
    list:id=>app.navigate('database/'+id),
    toast:app.toast
  };
  bindViews(root,m,actions);
  for(const nav of root.querySelectorAll('.fx-routebar,.fx-area-tabs,.fx-tabs')){
    const tab=nav.querySelector('.is-on,.on');
    if(tab&&nav.scrollWidth>nav.clientWidth)nav.scrollLeft+=tab.getBoundingClientRect().x-nav.getBoundingClientRect().x-(nav.clientWidth-tab.offsetWidth)/2;
  }
  root.addEventListener('click',async e=>{
    const b=e.target.closest('[data-fx]');if(!b)return;
    const {fx,arg,index}=b.dataset;
    try{
      if(fx==='arrange')return arrangeDecks(app,m,arg,decksFor(m,arg));
      if(fx==='allmodules')return allModules(app,modules);
      if(fx==='blockdir')return workDirectory(app,m,arg,decksFor(m,arg));
      if(fx==='switch'){
        const block=b.closest('[data-deck]'),y=block.getBoundingClientRect().top;
        m.choices.set(arg,Number(index));app.render();
        const next=desk.querySelector('[data-deck="'+CSS.escape(arg)+'"]');
        if(next){window.scrollBy(0,next.getBoundingClientRect().top-y);next.querySelector('.fx-tab.on')?.scrollIntoView({block:'nearest',inline:'nearest'})}
      }else if(fx==='jump'){
        desk.querySelector('[data-deck="'+CSS.escape(arg)+'"]')?.scrollIntoView({behavior:'smooth',block:'start'});
      }else if(fx==='edit'||fx==='create')await actions[fx](arg);
      else if(fx==='find')find(app,m);
      else if(fx==='content')app.editor.show('编辑正文 · '+m.record.title,label('正文',`<textarea name="content" maxlength="120000" rows="16">${h(m.record.content)}</textarea>`),async o=>{await save({op:'edit',id:arg,content:o.content});return false},'预览正文',true);
      else if(fx==='schema')sourceView(app,m,arg);
      else if(fx==='expression')await expressionView(app,m,...JSON.parse(arg));
      else if(fx==='trash'||fx==='restore')await save({op:fx,id:arg});
    }catch(err){app.toast(err.message);if(err.code===409)app.refresh().catch(e=>app.toast(e.message))}
  })
}
