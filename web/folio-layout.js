import {art} from './desk-icons.js';
import {h,week,fmt} from './ui.js';
import {pref,writePref} from './workspace.js';
import {action} from './folio-editor.js';

const glyphFor=k=>k==='home'?'home':'grid';
const colorFor=k=>k==='home'?'mint':['lake','iris','sun','rose'][Number(k.slice(1))%4];
export function iconFor(b){
  return ({goal:'goal',plan:'calendar',project:'folder',task:'jobs',book:'book',note:'notes'})[b.native]||'database';
}
export function visibleDecks(m,tab,groups){
  const saved=pref(m,'blocks.'+tab,{}),overrides=new Map(groups);
  const order=[...new Set([...(Array.isArray(saved?.order)?saved.order:[]),...overrides.keys()])].filter(id=>overrides.has(id));
  const hidden=Array.isArray(saved?.hidden)?saved.hidden:[];
  const wide=Array.isArray(saved?.wide)?saved.wide:[];
  return order.map(id=>[id,overrides.get(id),hidden.includes(id),wide.includes(id)])
}
export function arrangeDecks(app,m,tab,groups){
  let data=visibleDecks(m,tab,groups);
  app.editor.show('调整页面布局',`<p class="fx-info">拖动或按箭头调整次序。可以隐藏区块或让它独占一行，设置只保存在当前浏览器。</p><div id="sd-arrange"></div>
    <button type="button" data-layout-reset class="btn text">恢复原顺序与宽度</button>`,async()=>{
    if(data.every(t=>t[2]))throw Error('请保留至少一个区块');
    writePref(m,'blocks.'+tab,{order:data.map(t=>t[0]),hidden:data.filter(t=>t[2]).map(t=>t[0]),wide:data.filter(t=>t[3]).map(t=>t[0])});
    app.render();
  },'应用布局',true);
  const root=document.querySelector('#sd-arrange');
  function render(){
    root.innerHTML=data.map(([n,views,hidden,wide],i)=>{
      const t=views[0];
      return `<div class="sd-arrange-line" draggable="true" data-pos="${i}">
        <div>${art(iconFor(m.schema[t.source]),16)}<span>${h(t.name||m.schema[t.source].name)}<small>${h(m.schema[t.source].name)} · ${views.length} 个视图</small></span></div>
        <label><input type="checkbox" data-option="show" ${hidden?'':'checked'}>显示</label>
        <label><input type="checkbox" data-option="width" ${wide?'checked':''}>整行</label>
        <button type="button" class="icon" data-slide="-1" aria-label="上移" ${i===0?'disabled':''}>${art('up',16)}</button>
        <button type="button" class="icon" data-slide="1" aria-label="下移" ${i===data.length-1?'disabled':''}>${art('down',16)}</button>
      </div>`;
    }).join('');
  }
  const pos=e=>Number(e.target.closest('[data-pos]')?.dataset.pos);
  const move=(i,j)=>{
    if(!data[i]||!data[j]||i===j)return;
    data.splice(j,0,data.splice(i,1)[0]);render()
  };
  root.ondragstart=e=>e.dataTransfer.setData('application/x-folio-block',String(pos(e)));
  root.ondragover=e=>e.preventDefault();
  root.ondrop=e=>{
    e.preventDefault();const src=e.dataTransfer.getData('application/x-folio-block');
    if(src!=='')move(Number(src),pos(e));
  };
  root.onclick=e=>{const b=e.target.closest('[data-slide]');if(b)move(pos(e),pos(e)+Number(b.dataset.slide))};
  root.onchange=e=>{const target=e.target;if(target.dataset.option==='show')data[pos(e)][2]=!target.checked;else data[pos(e)][3]=target.checked};
  document.querySelector('[data-layout-reset]').onclick=()=>{data=groups.map(([n,g])=>[n,g,false,false]);render()};
  render()
}
export function boardHeader(m,tab,groups,modules,jump){
  const day=m.today,title=tab==='home'?'领域工作区' :modules[tab];
  const ids=[...new Set(groups.flatMap(([,views])=>views.map(v=>v.source)))];
  const actions=ids.filter(db=>!m.schema[db].native).slice(0,4).map((db,i)=>action('create','新建'+m.schema[db].name,db,'plus',i===0?'primary':'')).join('');
  const menu=`<div class="sd-tabs-box"><div class="fx-routebar">${Object.entries(modules).map(([k,name])=>
    `<a class="btn ${tab===k?'is-on':''}" href="#folio/${k}">${art(glyphFor(k),15)}${h(name)}</a>`).join('')}</div><button type="button" data-fx="allmodules" class="sd-mods" title="全部工作区" aria-label="全部工作区">${art('grid',18)}</button></div>`;
  const sub=tab==='home'?`<p>${art('calendar',15)}${fmt(day)} · 星期${week(day).slice(-1)}</p>`:'';
  const titleBlock=`<div class="sd-work-heading sd-${colorFor(tab)} ${tab==='home'?'sd-horizon':''}"><div class="sd-greeting">${sub}
    <h1>${tab==='home'?'':`<span class="sd-file">${art(glyphFor(tab),21)}</span>`}${h(title)}</h1>
    ${tab==='home'?`<div class="sd-status">${Object.keys(m.schema).length} 个资料库 · ${m.allRows.length} 条记录</div>`:''}
    </div><div class="sd-work-tools ${tab==='home'?'sd-cover-tools':''}">
      <button type="button" data-fx="arrange" data-arg="${h(tab)}" class="btn" aria-label="调整页面布局">${art('settings',16)}<span>布局</span></button>${tab==='home'?`<button type="button" data-do="appearance" aria-label="外观">${art('theme',16)}</button>`:''}
    </div></div>`;
  const links=`<div class="sd-action-row">
    <div class="sd-addset">${actions}</div><div class="sd-tools">
      <a class="btn fx-soft" href="#folio/areas">${art('grid',15)}领域一览</a>
      <a href="#${h(jump)}" class="btn text sd-alt-page">${art('top',14)}${tab==='home'?'今天的计划':'全部资料库'}</a>${action('blockdir','区块目录',tab,'list','fx-soft')}
    </div></div>`;
  return titleBlock+menu+links;
}
export function workDirectory(app,m,tab,groups){
  const items=visibleDecks(m,tab,groups);
  app.editor.show('定位区块',`<div class="sd-blocklist">${items.filter(([, ,hidden])=>!hidden).map(([i,views])=>{
    const b=views[0],sheet=m.schema[b.source];
    return `<button type="button" data-jump="${h(tab)}-${h(i)}">${art(iconFor(sheet),17)}<span>${h(b.name||sheet.name)}</span><small>${h(sheet.name)} · ${views.length} 个视图</small></button>`;
  }).join('')}</div>`);
  document.querySelector('.sd-blocklist').onclick=e=>{
    const control=e.target.closest('button[data-jump]');
    if(!control)return;
    document.querySelector('#modal').close();
    document.querySelector('[data-deck="'+CSS.escape(control.dataset.jump)+'"]')?.scrollIntoView({block:'start',behavior:'smooth'});
  }
}
export function allModules(app,modules){
  app.editor.show('全部工作区',`<div class="sd-module-list">${Object.entries(modules).map(([k,name])=>`<a href="#folio/${k}"><span class="sd-file sd-${colorFor(k)}">${art(glyphFor(k),17)}</span>${h(name)}</a>`).join('')}</div>`);
}
