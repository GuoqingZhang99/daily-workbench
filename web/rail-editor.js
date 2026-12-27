import {layoutById} from './layout-catalog.js';

const mounts=new WeakMap();
const buttons=new WeakMap();
const labels=new WeakMap();
const editors=new WeakMap();
const storageKey=(scope,mode)=>'desk:rail:v1:'+JSON.stringify([scope,mode]);
const copy=rows=>rows.map(row=>({...row}));
const isSame=(a,b)=>a.length===b.length&&a.every((entry,i)=>entry===b[i]);

// Neither destinations nor markup are loaded from storage. A saved hash must
// match a real anchor supplied by the current workbench for the current mode.
function describe(anchor){
  if(!anchor?.matches?.('a[href]'))return null;
  const hash=anchor.hash;
  if(!hash||!['http:','https:','file:'].includes(anchor.protocol))return null;
  const span=[...anchor.querySelectorAll('span')].find(node=>node.textContent.trim()&&node.getAttribute('aria-hidden')!=='true');
  if(!span)return null;
  if(!labels.has(anchor))labels.set(anchor,{name:span.textContent.trim(),title:anchor.getAttribute('title'),aria:anchor.getAttribute('aria-label')});
  return {anchor,span,hash,...labels.get(anchor)};
}
function setLabel(item,name){
  const custom=name!==item.name;
  if(item.span.textContent!==name)item.span.textContent=name;
  for(const [key,original] of [['title',item.title],['aria-label',item.aria]]){
    if(custom&&(key==='title'||original!==null))item.anchor.setAttribute(key,name);
    else if(original===null)item.anchor.removeAttribute(key);
    else item.anchor.setAttribute(key,original);
  }
}
function read(m){
  try{
    const value=JSON.parse(m.win.localStorage.getItem(m.key));
    if(!Array.isArray(value))return copy(m.defaults);
    const seen=new Set(),rows=[];
    for(const row of value){
      const match=m.catalog.get(row?.hash);
      if(!match||seen.has(match.hash))continue;
      seen.add(match.hash);
      const name=typeof row.name==='string'?row.name.trim():'';
      rows.push({hash:match.hash,name:name||match.name});
    }
    return !rows.length&&value.length?copy(m.defaults):rows;
  }catch{return copy(m.defaults)}
}
function apply(m,rows){
  const {container,catalog,base,defaults}=m;
  const chosen=rows.flatMap(row=>{
    const item=catalog.get(row.hash);
    if(!item)return [];
    setLabel(item,row.name);
    return [item.anchor];
  });
  if(isSame(rows.map(t=>t.hash),defaults.map(t=>t.hash))){
    if(!isSame(base.nodes,[...container.childNodes]))container.replaceChildren(...base.nodes);
    // The parent may wrap groups. Recover an individual anchor's original
    // position as well as the headings, including adjacent removed links.
    for(const {anchor,parent,next} of [...base.positions].reverse()){
      if(parent!==container&&parent.contains(anchor)===false){
        parent.insertBefore(anchor,next?.parentNode===parent?next:null);
      }
    }
  }else container.replaceChildren(...chosen);
  m.rendered=[...container.childNodes];
  m.rows=copy(rows);
  m.onApply?.();
}
function save(m,rows){
  const same=rows.length===m.defaults.length&&rows.every(({hash,name},i)=>
    hash===m.defaults[i].hash&&name===m.defaults[i].name);
  if(same)m.win.localStorage.removeItem(m.key);
  else m.win.localStorage.setItem(m.key,JSON.stringify(rows.map(({hash,name})=>
    name===m.catalog.get(hash).name?{hash}:{hash,name})));
  apply(m,rows);
}
function element(doc,tag,cls,text){
  const node=doc.createElement(tag);
  if(cls)node.className=cls;
  if(text!==undefined)node.textContent=text;
  return node;
}
const shapes={up:'m5 12 7-7 7 7M12 5v14',down:'m5 12 7 7 7-7M12 19V5',remove:'M5 12h14',add:'M5 12h14M12 5v14',close:'m6 6 12 12M18 6 6 18',restore:'M3 4v6h6M3 10a9 9 0 1 1 .6 6'};
function icon(doc,name){
  const svg=doc.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
  const path=doc.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',shapes[name]);
  svg.append(path);return svg;
}
function openEditor(target){
  const doc=target.container.ownerDocument;
  const prior=editors.get(doc);
  if(prior?.dialog.open){prior.dialog.focus();return}
  const make=(tag,cls,text)=>element(doc,tag,cls,text);
  const dialog=make('dialog','rail-editor');
  dialog.id='rail-editor';dialog.setAttribute('aria-labelledby','rail-editor-title');
  const panel={target,dialog};
  editors.set(doc,panel);
  const form=make('form'),head=make('header'),heading=make('h2','','编辑导航');
  heading.id='rail-editor-title';
  const mode=make('span','re-mode',layoutById.get(target.mode)?.name||target.mode);
  const body=make('div','re-body'),list=make('ol','re-list'),footer=make('footer');
  list.setAttribute('aria-label','导航项目');
  const addBar=make('div','re-add'),choices=make('select');
  choices.name='available';choices.setAttribute('aria-label','可添加的页面');
  const error=make('div','re-error');error.setAttribute('role','alert');
  const feedback=make('span','re-live');feedback.setAttribute('role','status');
  let draft=copy(target.rows);
  function command(key,label,onClick,picture){
    const button=make('button','re-'+key);
    button.type=key==='save'?'submit':'button';
    button.dataset.railAction=key;
    if(picture)button.append(icon(doc,picture));
    if(picture&&['close','up','down','remove'].includes(key)){
      button.title=label;button.setAttribute('aria-label',label);
    }else button.append(doc.createTextNode(label));
    if(onClick)button.addEventListener('click',onClick);
    return button;
  }
  function close(){
    dialog.close();
    if(editors.get(doc)===panel)editors.delete(doc);
    dialog.remove();
    if(panel.target.button.isConnected)panel.target.button.focus({preventScroll:true});
  }
  const add=command('add','添加',()=>{
    const item=panel.target.catalog.get(choices.value);
    if(!item||draft.some(t=>t.hash===item.hash))return;
    draft.push({hash:item.hash,name:item.name});
    draw(draft.length-1,'label');
    feedback.textContent='已添加'+item.name;
  },'add');
  function move(index,delta){
    const next=index+delta;
    if(next<0||next>=draft.length)return;
    [draft[index],draft[next]]=[draft[next],draft[index]];
    draw(next,delta>0?'down':'up');feedback.textContent='已移动到第 '+(next+1)+' 项';
  }
  function remove(index){
    const [old]=draft.splice(index,1);
    draw(Math.min(index,draft.length-1),'label');
    feedback.textContent='已移除'+old.name;
  }
  function draw(index=-2,focus='label'){
    const m=panel.target;
    error.textContent='';
    const used=new Set(draft.map(row=>row.hash));
    const available=[...m.catalog.values()].filter(item=>!used.has(item.hash));
    choices.replaceChildren();
    for(const item of available){
      const opt=make('option','',item.name);opt.value=item.hash;choices.append(opt);
    }
    if(!available.length)choices.append(make('option','','所有页面均已添加'));
    add.disabled=choices.disabled=available.length===0;
    list.replaceChildren();
    if(!draft.length)list.append(make('li','re-empty','导航为空。可从上方添加页面，或恢复默认。'));
    draft.forEach((row,i)=>{
      const item=m.catalog.get(row.hash);
      if(!item)return;
      const li=make('li','re-row');li.dataset.railId=row.hash;
      const input=make('input');
      input.name='label';input.type='text';input.value=row.name;
      input.setAttribute('aria-label','显示名称 · '+item.name);
      input.autocomplete='off';
      const label=make('label','re-name'),name=make('small','','原名　'+item.name);
      name.hidden=input.value.trim()===item.name;
      input.addEventListener('input',()=>{
        row.name=input.value;
        name.hidden=row.name.trim()===item.name;
        error.textContent='';
      });
      input.addEventListener('keydown',event=>{
        if(!event.altKey||!['ArrowUp','ArrowDown'].includes(event.key))return;
        event.preventDefault();move(i,event.key==='ArrowUp'?-1:1);
      });
      label.append(input,name);
      const symbol=make('span','re-symbol');
      const original=item.anchor.querySelector('svg');
      if(original)symbol.append(original.cloneNode(true));else symbol.textContent=String(i+1);
      symbol.setAttribute('aria-hidden','true');symbol.title=item.name;
      const up=command('up','上移 '+item.name,()=>move(i,-1),'up');
      const down=command('down','下移 '+item.name,()=>move(i,1),'down');
      up.disabled=i===0;down.disabled=i===draft.length-1;
      li.append(symbol,label,up,down,command('remove','移除 '+item.name,()=>remove(i),'remove'));
      list.append(li);
    });
    if(index===-1)choices.focus();
    const li=list.children[index];
    if(li){
      const control=li.querySelector(`[data-rail-action="${focus}"]:not(:disabled)`)||li.querySelector('input');
      control?.focus();li.scrollIntoView({block:'nearest'});
    }
  }
  head.append(heading,mode,command('close','关闭编辑窗口',close,'close'));
  addBar.append(choices,add);
  body.append(list);
  footer.append(command('restore','恢复默认',()=>{
    draft=copy(panel.target.defaults);draw();body.scrollTop=0;
    feedback.textContent='已载入默认导航，保存后生效';
  },'restore'),command('cancel','取消',close),command('save','保存'));
  form.append(head,addBar,body,error,feedback,footer);
  form.onsubmit=e=>{
    e.preventDefault();e.stopPropagation();
    const blank=draft.findIndex(t=>!t.name.trim());
    if(blank>=0){
      error.textContent='请填写导航名称。';list.children[blank].querySelector('input').focus();return;
    }
    const m=panel.target;
    if(!m.container.isConnected||draft.some(t=>!m.catalog.has(t.hash))){
      error.textContent='可用页面已变化。请关闭后重新编辑。';return;
    }
    try{
      save(m,draft.map(({hash,name})=>({hash,name:name.trim()})));
    }catch{error.textContent='无法保存，请检查浏览器的本地存储权限。';return}
    close();
  };
  dialog.append(form);
  dialog.addEventListener('cancel',e=>{e.preventDefault();close()});
  dialog.addEventListener('keydown',e=>e.stopPropagation());
  dialog.addEventListener('click',e=>e.stopPropagation());
  panel.close=close;
  doc.body.append(dialog);
  draw();dialog.showModal();
  (list.querySelector('input')||choices).focus({preventScroll:true});
}
export function mountRailEditor({container,button,scope,mode,extra=[],onApply}){
  if(!container||!button)return;
  const doc=container.ownerDocument,win=doc.defaultView;
  const previous=mounts.get(container);
  previous?.dispose();
  buttons.get(button)?.dispose();
  const unchanged=previous&&isSame([...container.childNodes],previous.rendered);
  const base=unchanged?previous.base:{
    nodes:[...container.childNodes],
    positions:[...container.querySelectorAll('a[href]')].map(anchor=>({anchor,parent:anchor.parentNode,next:anchor.nextSibling}))
  };
  const catalog=new Map();
  const collect=a=>{
    const item=describe(a);
    if(item&&!catalog.has(item.hash))catalog.set(item.hash,item);
  };
  base.positions.forEach(({anchor})=>collect(anchor));
  const defaults=[...catalog.values()].map(({hash,name})=>({hash,name}));
  for(const a of extra)collect(a);
  const key=storageKey(scope,mode),m={container,button,win,key,mode,base,catalog,defaults,onApply};
  apply(m,read(m));
  button.setAttribute('aria-haspopup','dialog');
  const open=e=>{e.preventDefault();e.stopPropagation();openEditor(m)};
  button.addEventListener('click',open);
  m.dispose=()=>button.removeEventListener('click',open);
  mounts.set(container,m);buttons.set(button,m);
  const panel=editors.get(doc);
  if(panel){
    if(panel.target.key!==key)panel.close();
    else panel.target=m;
  }
  return m.dispose;
}
