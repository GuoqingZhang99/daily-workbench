import {active,h,labels,option} from './ui.js';
import {goalChild,goalTotals} from './goal-model.js';

const parentKind={task:'project',project:'plan',plan:'goal'};
const visible=x=>x&&!x.archived&&!x.details?.private&&!x.details?.trashedAt;
const receiver=x=>visible(x)&&['goal','plan'].includes(x.kind)&&active(x);
const source=x=>visible(x)&&goalChild(x);
const legal=(item,target)=>source(item)&&receiver(target)&&item.kind!==target.kind&&item.parent!==target.id;

// Names alone do not distinguish two plans under different goals. Never
// read a hidden ancestor's title, even for a search or a preview.
export function goalChoiceLabel(s,item){
  const owners=[];
  for(let child=item;parentKind[child.kind];){
    const parent=s.map.get(child.parent);
    if(!visible(parent)||parent.kind!==parentKind[child.kind])break;
    owners.unshift(parent.title);
    child=parent;
  }
  return labels[item.kind]+' · '+item.title+(owners.length?' （'+owners.join(' / ')+'）':'');
}

// The generic link editor starts at the contribution, while the goals
// page starts at the receiving goal or plan. Both use the same predicate.
export function supportTargets(s,item){
  const current=s.map.get(item?.id);
  if(!source(current))return [];
  const linked=new Set(s.edges.filter(e=>e.role==='supports'&&e.src===current.id).map(e=>e.dst));
  return s.items.filter(target=>legal(current,target)&&!linked.has(target.id));
}

function impact(s,after,target){
  const a=goalTotals(s,target),b=goalTotals(after,target);
  return '<p class="ga-summary">'+h(goalChoiceLabel(s,target))+'<br>项目 '+a.projects+' → '+b.projects+
    '　任务 '+a.tasks+' → '+b.tasks+'</p>';
}

function supportRows(s,target){
  if(!receiver(target))throw Error('请选择可用的目标或规划。');
  const linked=new Set(s.edges.filter(e=>e.role==='supports'&&e.dst===target.id).map(e=>e.src));
  return s.items.filter(item=>legal(item,target)).map(item=>({
    item,label:goalChoiceLabel(s,item),checked:linked.has(item.id)
  })).sort((a,b)=>Number(b.checked)-Number(a.checked));
}

export function supportPreview(s,id,picked){
  if(!picked||typeof picked==='string'||typeof picked[Symbol.iterator]!=='function')
    throw Error('请确认额外支持的选择。');
  const target=s.map.get(id),wanted=new Set(picked),actions=[],lines=[];
  // Diff only the rows this editor can manage. The server retains hidden,
  // recycled and archived links, including ones that still count as history.
  for(const {item,label,checked} of supportRows(s,target)){
    const keep=wanted.delete(item.id);
    if(keep===checked)continue;
    actions.push({op:'link',role:'supports',id:item.id,target:id,...(keep?{}:{remove:true})});
    lines.push('<li>'+(keep?'新增':'解除')+' · '+h(label)+'</li>');
  }
  if(wanted.size)throw Error('所选工作不在可选范围内，请重新选择。');
  if(!actions.length)throw Error('尚未更改额外支持。');
  if(actions.length>60)throw Error('一次最多调整 60 条支持关系，请分批更改。');
  const changed=new Set(actions.map(a=>a.id));
  const edges=s.edges.filter(e=>e.role!=='supports'||e.dst!==id||!changed.has(e.src));
  for(const a of actions)if(!a.remove)edges.push({src:a.id,dst:id,role:a.role});
  const html=impact(s,{...s,edges},target)+'<p class="small muted">只调整额外支持。主归属保留，同一项工作只计一次。</p>'+
    '<ol class="effects">'+lines.join('')+'</ol>';
  return {actions,html};
}

function parentRows(s,item){
  if(!source(item)||!['plan','project'].includes(item.kind))throw Error('请选择可用的规划或项目。');
  return s.items.filter(p=>p.kind===parentKind[item.kind]&&visible(p)&&active(p));
}
export function parentPreview(s,id,parent){
  const item=s.map.get(id),choices=parentRows(s,item);
  const next=choices.find(p=>p.id===parent);
  if(!next&&parent!=='')throw Error('请选择有效的主归属或独立。');
  if((item.parent||'')===parent)throw Error('主归属没有变化。');
  const old=s.map.get(item.parent),showOld=visible(old)&&old.kind===parentKind[item.kind];
  const prior=showOld?goalChoiceLabel(s,old):item.parent?'原归属不可用':'独立';
  const name=next?goalChoiceLabel(s,next):'独立';
  // Store.update promotes a matching support in the same transaction.
  // Sending a second unlink would try to delete the same edge twice.
  const actions=[{op:'update',id,rev:item.rev,parent:parent||null}];
  const edges=s.edges.filter(e=>!(e.role==='supports'&&e.src===id&&e.dst===parent));
  const after={...s,map:new Map(s.map).set(id,{...item,parent:parent||null}),edges};
  const detail=edges.length<s.edges.length?'现有支持将转为主归属。以后移出时不会自动恢复这条支持。':'';
  const html='<p class="ga-summary"><strong>'+h(item.title)+'</strong><br>'+h(prior)+' → '+h(name)+'</p>'+
    '<p class="small muted">'+detail+(item.parent?'原归属不会自动转为支持。':'')+'其他支持和下级记录保留。</p>'+
    (showOld?impact(s,after,old):'')+(next?impact(s,after,next):'');
  return {actions,html};
}

function bindSupport(form,rows,selected){
  const search=form.querySelector('[data-ga-query]'),list=form.querySelector('.checklist');
  const count=form.querySelector('[data-ga-count]');
  const normalize=value=>value.normalize('NFKC').toLowerCase();
  const searchable=rows.map(row=>({...row,text:normalize(row.label)}));
  let shown=0;
  const update=()=>count.textContent='已选 '+selected.size+' 项 · 匹配 '+shown+' 项';
  function filter(){
    const terms=normalize(search.value).trim().split(/\s+/u).filter(Boolean);
    const choices=searchable.filter(x=>terms.every(term=>x.text.includes(term)));
    shown=choices.length;
    list.innerHTML=choices.map(({item,label})=>
      '<label class="checklabel"><input type="checkbox" name="picked" value="'+h(item.id)+'" '+
      (selected.has(item.id)?'checked':'')+'><span>'+h(label)+'</span></label>').join('')||
      '<p class="small muted">没有匹配的工作。</p>';
    list.scrollTop=0;
    update();
  }
  search.oninput=e=>{if(!e.isComposing)filter()};
  search.oncompositionend=filter;
  search.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)e.preventDefault()};
  list.onchange=e=>{
    const box=e.target;
    if(box.checked)selected.add(box.value);else selected.delete(box.value);
    form.querySelector('.form-error').hidden=true;
    update();
  };
  filter();
}

// Both steps belong to the original view and version. Closing the first
// dialog while /preview is in flight must not reopen it or replace a new one.
function staged(app,build){
  const {s,v}=app,{version:base,workspace}=s;
  let pending=false;
  function current(){
    if(app.v!==v||app.s.workspace!==workspace||app.s.version!==base)
      throw Error('工作区已更新，请重新打开并检查变化。');
  }
  return async (values,_,form)=>{
    if(pending)return false;
    current();
    const {actions,html}=build(values);
    const fields=form.querySelector('.ga-editor');
    pending=true;fields.inert=true;
    try{
      const preview=await app.api('/preview','POST',{base,actions});
      if(!form.isConnected||!form.closest('dialog[open]'))return false;
      current();
      if(preview.version!==base||!preview.effects.length)throw Error('预览已变化，请重新检查。');
      app.editor.confirm('确认变化',html,async()=>{
        if(pending)return false;
        current();pending=true;
        try{await app.execute(actions,base)}
        catch(error){pending=false;throw error}
      },'确认保存','confirm');
      return false;
    }finally{pending=false;fields.inert=false}
  };
}

export function goalAction(app,type,id){
  const {s}=app,item=s.map.get(id);
  if(type==='goal-support'){
    const rows=supportRows(s,item);
    const selected=new Set(rows.filter(x=>x.checked).map(x=>x.item.id));
    const content='<div class="ga-editor"><strong>'+h(goalChoiceLabel(s,item))+'</strong>'+
      '<p class="small muted">勾选添加直接支持，取消勾选解除支持。主归属不变。'+
      (item.kind==='goal'?'经规划计入的支持在对应规划中调整。':'')+'</p>'+
      '<label class="field"><input type="search" data-ga-query aria-label="查找支持项" placeholder="查找标题、所属项目或规划" autocomplete="off"></label>'+
      '<span class="small muted" data-ga-count role="status"></span><div class="checklist"></div></div>';
    app.editor.show('调整额外支持',content,staged(app,()=>supportPreview(s,id,selected)),'预览变化',false,'link');
    bindSupport(document.querySelector('#modal #editor'),rows,selected);
  }else if(type==='goal-parent'){
    const choices=parentRows(s,item),old=item.parent||'';
    const previous=old&&!choices.some(p=>p.id===old)?'<option selected disabled>原归属不可用</option>':'';
    const content='<div class="ga-editor"><strong>'+h(item.title)+'</strong><label class="field"><span>所属'+labels[parentKind[item.kind]]+
      '</span><select name="parent">'+previous+option('','独立'+labels[item.kind],old)+
      choices.map(p=>option(p.id,goalChoiceLabel(s,p),old)).join('')+'</select></label>'+
      '<p class="small muted">下级记录随主归属一起调整。选择独立会移出原归属，保留记录。</p></div>';
    app.editor.show('调整主归属',content,staged(app,o=>parentPreview(s,id,o.parent)),'预览变化',false,'link');
  }
}
