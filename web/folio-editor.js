import {h,I} from './ui.js';

const byIndex=(form,i)=>form.querySelector('[data-findex="'+i+'"]');
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const ids=value=>(value||[]).map(x=>x?.id??x);
const system=new Set(['rollup','formula','button','last_edited_time','created_time']);
const checked=v=>v?' checked':'';
const omit=v=>v===null||v===undefined||v===''||v===false||Array.isArray(v)&&!v.length;
const attrs=(k,n)=>' name="f'+n+'" data-field="'+h(k)+'"';
export const action=(verb,label,data='',icon='',cls='')=>`<button type="button" class="btn ${cls}" data-fx="${h(verb)}" data-arg="${h(data)}">${icon?I(icon,16):''}${h(label)}</button>`;
export const options=(items,value)=>items.map(([id,title])=>`<option value="${h(id)}" ${id===value?'selected':''}>${h(title)}</option>`).join('');
const zoned=new Map();
function parts(stamp,zone){
  if(!zoned.has(zone))zoned.set(zone,new Intl.DateTimeFormat('en-CA',{timeZone:zone,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'}));
  const t=Object.fromEntries(zoned.get(zone).formatToParts(new Date(stamp)).map(x=>[x.type,x.value]));
  return [t.year,t.month,t.day].join('-')+'T'+[t.hour,t.minute,t.second].join(':');
}
export function localDate(stamp,zone){
  if(!stamp)return '';
  return stamp.length===10?stamp:parts(stamp,zone).slice(0,16).replace('T',' ');
}
function instant(day,time,zone){
  if(!day&&!time)return null;
  if(!day)throw Error('时间前还需选择日期');
  if(!time)return day;
  const value=day+'T'+time+(time.length===5?':00':'');
  const target=Date.parse(value+'Z');let at=target;
  for(let n=0;n<4;n++){
    const local=parts(at,zone);
    if(local===value)return new Date(at).toISOString();
    at+=target-Date.parse(local+'Z');
  }
  throw Error('该时间在 '+zone+' 不存在，请选择其他时间');
}
function dateControls(p,n,v,zone){
  const render=(value,end)=>{
    const local=value?value.length===10?value:parts(value,zone):'';
    const tag=h(p.name)+(end?'结束':'开始');
    return `<div class="fx-date"><input aria-label="${tag}日期" type="date" value="${h(local.slice(0,10))}" ${end?'':attrs(p.name,n)}><input aria-label="${tag}时间" type="time" step="1" value="${h(local.slice(11))}"></div>`;
  };
  return render(v?.start||v,false)+`<details class="fx-range" ${v?.end?'open':''}><summary>结束日期与时间</summary>${render(v?.end,true)}</details>`;
}
function input(p,n,v,m){
  const a=attrs(p.name,n);
  if(p.type==='date')return dateControls(p,n,v,m.zone);
  if(p.type==='file')return `<div class="fx-files"></div><input type="file" multiple ${a}><small>仅存本机，单次附件合计最多 650 KB。</small>`;
  if(p.type==='checkbox')return `<label class="fx-toggle"><input type="checkbox"${a}${checked(v)}>${h(p.name)}</label>`;
  if(p.type==='relation'){
    const target=p.to;
    if(!target)return '<div class="fx-info">未指定可用的本地关联目标。</div>';
    return `<details class="fx-choices" data-target="${target}"><summary data-field="${h(p.name)}"></summary><input type="search" placeholder="搜索${h(m.schema[target].name)}" aria-label="搜索${h(p.name)}"><div class="fx-pick"></div></details>`;
  }
  if(p.type==='text')return `<textarea rows="3"${a} maxlength="8000">${h(v)}</textarea>`;
  if(p.type==='status')return `<select${a}>${options(p.options.map(x=>[x,x]),v??p.defaultOption)}</select>`;
  if(p.type==='multi_select')return `<input${a} value="${h((v||[]).join('，'))}" placeholder="可用逗号分隔"><div class="fx-suggest">${(p.options||[]).map(x=>`<button type="button" data-suggest="${h(x)}">${h(x)}</button>`).join('')}</div>`;
  if(p.type==='select')return `<input${a} list="fxopts${n}" maxlength="180" value="${h(v)}" placeholder="选择或输入"><datalist id="fxopts${n}">${options((p.options||[]).map(x=>[x,x]),v)}</datalist>`;
  const type=({number:'number',url:'url'})[p.type]||'text';
  return `<input type="${type}"${a} value="${h(v)}" ${p.type==='title'?'required maxlength="240"':type==='number'?'step="any"':''}>`;
}
function bindPicker(el,p,value,m,row){
  const container=el.querySelector('.fx-choices');
  if(!container)return ()=>[];
  const db=container.dataset.target,records=m.rows[db].filter(x=>x.id!==row?.id);
  const one=p.limit===1;
  const set=new Set(ids(value));
  const summary=container.querySelector('summary'),search=container.querySelector('input'),pane=container.querySelector('.fx-pick');
  function draw(){
    const chosen=records.filter(x=>set.has(x.id));
    summary.textContent=chosen.length?chosen.slice(0,3).map(x=>x.title).join(' · ')+(chosen.length>3?' 等 '+chosen.length+' 项':''):(one?'选择一条':'关联记录')+' · '+m.schema[db].name;
    const q=search.value.trim().toLowerCase();
    const showing=records.filter(x=>x.title.toLowerCase().includes(q)&&!set.has(x.id));
    pane.innerHTML=[...chosen,...showing.slice(0,60)].map(t=>`<label><input type="checkbox" value="${t.id}"${checked(set.has(t.id))}><span>${h(t.title)}${t.archived?' · 已归档':''}</span></label>`).join('')+(showing.length>60?'<small>输入关键词可缩小范围</small>':'')+(!records.length?'<small>暂无可关联的记录</small>':'');
  }
  pane.onchange=e=>{
    const entry=e.target;
    if(one)set.clear();
    if(entry.checked)set.add(entry.value);else set.delete(entry.value);
    draw();if(one)container.open=false;
  };
  search.oninput=draw;search.onkeydown=e=>{if(e.key==='Enter')e.preventDefault()};draw();
  return ()=>[...set];
}
function readFile(f){
  return new Promise((yes,no)=>{
    const reader=new FileReader();
    reader.onerror=()=>no(Error('读取附件失败'));
    reader.onload=()=>yes({name:f.name,data:reader.result.split(',')[1]});
    reader.readAsDataURL(f);
  })
}
function files(el,value){
  let prior=[...(value||[])];
  const group=el.querySelector('.fx-files');
  const draw=()=>group.innerHTML=prior.map((x,i)=>`<button type="button" data-discard="${i}" title="移除这项附件">${h(x.name)} ×</button>`).join('');
  group.onclick=e=>{if(e.target.hasAttribute('data-discard')){prior.splice(Number(e.target.dataset.discard),1);draw()}};
  draw();
  return async()=>{
    const add=[...el.querySelector('input').files];
    if(add.length+prior.length>8||add.some(f=>!f.size)||add.reduce((n,f)=>n+f.size,0)+prior.reduce((n,f)=>n+f.data.length*.75,0)>650000)
      throw Error('请使用 1 至 8 个非空附件，合计不超过 650 KB');
    return [...prior,...await Promise.all(add.map(readFile))];
  }
}
function reader(el,p,v,m,row){
  if(p.type==='relation')return bindPicker(el,p,v,m,row);
  if(p.type==='file')return files(el,v);
  const input=el.querySelector('input,select,textarea');
  if(p.type==='date'){
    const elems=[...el.querySelectorAll('input')],init=elems.map(e=>e.value);
    return ()=>{
      const [a,b,c,d]=elems.map(e=>e.value);
      if(equal([a,b,c,d],init))return v??null;
      const start=instant(a,b,m.zone),end=instant(c,d,m.zone);
      if(!start&&end)throw Error(p.name+' 还缺少开始时间');
      return end?{start,end}:start;
    };
  }
  if(p.type==='multi_select'){
    const split=()=>[...new Set(input.value.split(/[,，\n]/).map(k=>k.trim()).filter(Boolean))];
    el.querySelector('.fx-suggest').onclick=e=>{
      const t=e.target.dataset.suggest;if(!t)return;
      const chosen=split();
      input.value=(chosen.includes(t)?chosen.filter(x=>x!==t):[...chosen,t]).join('，');
    };
    const init=input.value;
    return ()=>input.value===init?v||[]:split();
  }
  return ()=>p.type==='checkbox'?input.checked:p.type==='number'?input.value===''?null:input.valueAsNumber:input.value.trim()||null;
}
export function editSheet(app,m,db,row,defaults,submit,initialContent,selectedKey){
  if(m.schema[db].native)throw Error('请在工作台中编辑原生记录。');
  const b=m.schema[db],templates=row?[]:m.templates?.[db]||[];
  let preset=selectedKey===undefined?templates.find(t=>t.default):templates.find(t=>t.key===selectedKey);
  const data={...preset?.fields,...(row?.fields||{}),...defaults};
  const control=templates.length?`<div class="fx-presets"><label><span>新建模板</span>
      <select name="sheetTemplate">${options([['','空白记录'],...templates.map(t=>[t.key,t.label+(t.default?' · 默认':'')])],preset?.key||'')}</select></label>
      <small data-template-info></small></div>`:'';

  const props=b.properties.filter(p=>!system.has(p.type));
  const front=[b.title,...Object.keys(defaults),...b.pinned];
  const rank=p=>front.includes(p.name)?front.indexOf(p.name):100+(p.type==='relation'?1:0);
  props.sort((a,b)=>rank(a)-rank(b));
  const limit=Math.max(7,props.filter(x=>rank(x)<100).length);
  const fields=props.map((p,i)=>{
    const v=data[p.name]??p.defaultOption;
    return `<div data-findex="${i}" class="fx-input fx-type-${p.type}">${p.type==='checkbox'?'':`<label class="fx-caption" for="fx-${i}">${h(p.name)}${p.type==='title'?' *':''}${p.type==='relation'?(p.limit===1?' · 单选':' · 多选'):''}</label>`}${input(p,i,v,m)}</div>`;
  });
  const html=`<div class="fx-form">${control}<div class="fx-inputs">${fields.slice(0,limit).join('')}</div>
    ${fields.length>limit?`<details class="fx-extra"><summary>其余 ${fields.length-limit} 个属性与关联</summary><div class="fx-inputs">${fields.slice(limit).join('')}</div></details>`:''}
    <label class="field fx-body"><span>页面正文</span><textarea rows="5" maxlength="120000" name="content" placeholder="记录背景、进展或本次反思…">${h(initialContent??row?.content??preset?.outline)}</textarea></label>
    <small>工作区时区 ${h(m.zone)}。日期可以不填时间。计算值会在保存后刷新。</small></div>`;
  let reads;
  app.editor.show((row?'编辑':'新建')+' · '+b.name,html,async(o,fd,form)=>{
    const values={},snapshot={};
    for(let i=0;i<props.length;i++){
      const p=props[i],value=await reads[i]();
      const prev=p.type==='relation'?ids(row?.fields[p.name]):row?.fields[p.name];
      snapshot[p.name]=value;
      if(row?(equal(prev,value)||omit(prev)&&omit(value)):omit(value)&&!Object.hasOwn(preset?.fields||{},p.name))continue;
      values[p.name]=value;
    }
    if(!snapshot[b.title])throw Error('请填写'+b.title);
    const content=!row||o.content!==(row.content||'')?o.content:undefined;
    const cmd=row?{op:'edit',id:row.id,fields:values,content}:{op:'create',db,fields:values,content,template:preset?.key};
    await submit(cmd,()=>editSheet(app,m,db,row,snapshot,submit,o.content,preset?.key||''));return false;
  },'预览改动',true);
  const form=document.querySelector('#editor');
  reads=props.map((p,i)=>{
    const el=byIndex(form,i);
    const control=el.querySelector('input,select,textarea');
    if(control)control.id='fx-'+i;
    return reader(el,p,data[p.name]??p.defaultOption,m,row)
  });
  if(templates.length){
    const template=form.elements.sheetTemplate,info=form.querySelector('[data-template-info]');
    const dirty=new Set();
    const remember=e=>{
      const node=e.target.closest('[data-findex]');
      if(node)dirty.add(props[Number(node.dataset.findex)].name);
      if(e.target.name==='content')dirty.add('content');
    };
    form.addEventListener('input',remember);
    form.addEventListener('click',e=>{
      if(e.target.closest('[data-suggest],[data-discard]'))remember(e);
    });
    function summary(){
      const lines=Object.entries(preset?.fields||{}).filter(([k,v])=>v!==false&&v!==props.find(p=>p.name===k)?.defaultOption)
        .map(([k,v])=>k+' '+(Array.isArray(v)?v.join('、'):v));
      if(preset?.outline)lines.push('含正文提纲');
      if(preset?.linked)lines.push('含分类关联视图');
      info.textContent=preset?(lines.join(' · ')||'沿用默认状态，其余属性留空'):'不预填模板内容';
    }
    summary();
    template.onchange=()=>{
      const prev=preset;preset=templates.find(x=>x.key===template.value);
      for(let i=0;i<props.length;i++){
        const p=props[i];
        if(dirty.has(p.name)||Object.hasOwn(defaults,p.name))continue;
        if(!Object.hasOwn(prev?.fields||{},p.name)&&!Object.hasOwn(preset?.fields||{},p.name))continue;
        const value=preset?.fields[p.name]??p.defaultOption;
        const cell=byIndex(form,i);
        const label=cell.querySelector('.fx-caption')?.outerHTML||'';
        cell.innerHTML=label+input(p,i,value,m);
        const control=cell.querySelector('input,select,textarea');
        if(control)control.id='fx-'+i;
        reads[i]=reader(cell,p,value,m,row);
      }
      if(!dirty.has('content')&&initialContent===undefined)form.elements.content.value=preset?.outline||'';
      summary();
    };
  }
  form.querySelector('.fx-type-title input')?.focus();
}
