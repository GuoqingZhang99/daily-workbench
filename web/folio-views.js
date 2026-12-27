import {styledValue} from './folio-styles.js';
import {I,h,shift,monday,fmt,option} from './ui.js';

// Interpret structured view filters without executing expressions or row text.
const dateOnly=/^\d{4}-\d\d-\d\d$/;
const dates=new Set(['date','created_time','last_edited_time']);
const isBlank=x=>x==null||x===''||Array.isArray(x)&&x.length===0;
const array=x=>isBlank(x)?[]:Array.isArray(x)?x:[x];
const clockCache=new Map(),numbers=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:4});
const collator=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'});
const meta=(m,db,k)=>m.schema[db]?.properties.find(p=>p.name===k);
const read=(m,row,key)=>key===m.schema[row.db].title?row.title:row.fields?.[key];
const yy=d=>d.slice(0,4),mm=d=>d.slice(0,7);
const label=x=>Array.isArray(x)?x.map(label).join('、'):x==null?'':typeof x==='boolean'?(x?'已选':'未选'):
  typeof x==='number'?numbers.format(x):typeof x==='object'?x.title??x.name??x.start??'':String(x);

function local(value,zone){
  if(typeof value!=='string')return '';
  if(dateOnly.test(value))return value;
  if(!/^\d{4}-\d\d-\d\dT/.test(value)||!Number.isFinite(Date.parse(value)))return '';
  if(!clockCache.has(zone))clockCache.set(zone,new Intl.DateTimeFormat('en-CA',{
    timeZone:zone,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'
  }));
  const p=Object.fromEntries(clockCache.get(zone).formatToParts(new Date(value)).map(x=>[x.type,x.value]));
  return p.year+'-'+p.month+'-'+p.day+' '+p.hour+':'+p.minute;
}
const when=(m,val,end=false)=>local((end?val?.end:null)||val?.start||val,m.zone);
const ymd=(m,val,end=false)=>when(m,val,end).slice(0,10);
function plusMonths(d,n){
  const a=new Date(mm(d)+'-01');
  a.setUTCMonth(a.getUTCMonth()+n);
  const first=a.toISOString().slice(0,10);
  a.setUTCMonth(a.getUTCMonth()+1,0);
  return shift(first,Math.min(Number(d.slice(8,10)),a.getUTCDate())-1);
}
function relative(now,unit,n){
  if(unit==='day'||unit==='week')return shift(now,n*(unit==='week'?7:1));
  return plusMonths(now,n*(unit==='year'?12:1));
}
function dateTest(now,op,value){
  if(op==='date_is_relative_to'){
    const {unit}=value;
    if(value.value==='surrounding'){
      const first=unit==='week'?monday(now):unit==='month'?mm(now)+'-01':unit==='year'?yy(now)+'-01-01':now;
      const end=relative(first,unit,1);
      return d=>!!d&&first<=d&&d<end;
    }
    const past=value.direction==='past';
    const endpoint=relative(now,unit,Number(value.count)*(past?-1:1));
    const [lo,hi]=past?[endpoint,now]:[now,endpoint];
    return d=>!!d&&lo<=d&&d<=hi;
  }
  const boundary=({today:now,tomorrow:shift(now,1),one_week_from_now:shift(now,7),one_month_ago:plusMonths(now,-1)})[value.value];
  return d=>!!d&&!!boundary&&(op==='date_is_on_or_before'?d<=boundary:d>=boundary);
}

function predicate(m,db,node,opts){
  if(!node)return ()=>true;
  const {filters,operator:op,property:k,value:v}=node;
  if(filters){
    const tests=filters.map(c=>predicate(m,db,c,opts));
    return tests.length===0?()=>true:op==='or'?r=>tests.some(test=>test(r)):r=>tests.every(test=>test(r));
  }
  const prop=meta(m,db,k),get=row=>read(m,row,k);
  if(!prop)return ()=>false;
  switch(op){
    case 'is_empty':return row=>isBlank(get(row));
    case 'is_not_empty':return row=>!isBlank(get(row));
    case 'checkbox_is':{
      const expected=typeof v?.value==='boolean'?v.value:opts.missingCheckbox;
      return typeof expected==='boolean'?row=>Boolean(get(row))===expected:()=>true;
    }
    case 'string_contains':return row=>label(get(row)).includes(v.value);
    case 'enum_is':return row=>array(get(row)).includes(v.value);
    case 'status_is':{
      const names=new Set(array(v).flatMap(x=>{
        if(x.type!=='is_group')return [x.value];
        const group={'To-do':'to_do','In progress':'in_progress',Complete:'complete'}[x.value];
        return prop.groups?.[group]||[];
      }));
      return row=>names.has(get(row)??prop.defaultOption);
    }
    case 'date_is_relative_to':
    case 'date_is_on_or_after':
    case 'date_is_on_or_before':{
      const fn=dateTest(m.today,op,v);
      return row=>fn(ymd(m,get(row),node.end));
    }
    case 'every':{
      const check=predicate(m,db,node.result,opts);
      return row=>{
        const value=get(row);
        const test=x=>check({db,title:row.title,fields:{[node.result.property]:x}});
        return Array.isArray(value)?value.every(test):test(value);
      };
    }
    default:return ()=>false;
  }
}
function compare(m,db,{property:key,direction}){
  const prop=meta(m,db,key),sign=direction==='descending'?-1:1;
  const value=row=>{
    const val=read(m,row,key);
    if(isBlank(val))return null;
    if(dates.has(prop?.type))return Date.parse(val?.start??val);
    if(prop?.options?.includes(val))return prop.options.indexOf(val);
    if(typeof val==='number'||typeof val==='boolean')return Number(val);
    return label(val);
  };
  return (a,b)=>{
    const x=value(a),y=value(b);
    if(x===null||y===null)return Number(x===null)-Number(y===null);
    return sign*(typeof x==='number'&&typeof y==='number'?x-y:collator.compare(x,y));
  };
}
export function selectRows(model,view,opts={}){
  const db=view.source,scope=view.by;
  if(!model.schema[db]||scope&&!opts.parentId)return [];
  const accept=predicate(model,db,view.condition,opts);
  const q=String(opts.query||'').trim().toLocaleLowerCase();
  const result=(model.rows[db]||[]).filter(row=>{
    if(scope&&!array(read(model,row,scope)).some(r=>(r?.id??r)===opts.parentId))return false;
    if(!accept(row))return false;
    return !q||row.title?.toLocaleLowerCase().includes(q)||(view.columns||[]).some(k=>label(read(model,row,k)).toLocaleLowerCase().includes(q));
  });
  const ordering=opts.sort?[opts.sort]:(view.sort||[]);
  const order=ordering.map(s=>compare(model,db,s));
  if(order.length)result.sort((a,b)=>{
    for(const cmp of order){const diff=cmp(a,b);if(diff)return diff}
    return 0;
  });
  return result;
}

const tags=['#156552','#c58744','#6685b6','#9a7698','#639b93','#b35d44','#71824c','#889fa9'];
const colorOf=s=>tags[[...s].reduce((a,c)=>(31*a+c.charCodeAt(0))>>>0,0)%tags.length];
const glyph=(key,size=14)=>I(key,size);
const act=(action,caption,extra='',cls='fv-btn')=>`<button type="button" class="${cls}" data-fview-action="${action}" ${extra}>${caption}</button>`;
const itemAttr=(row,k)=>'data-fview-id="'+h(row.id)+'"'+(k?' data-fview-field="'+h(k)+'"':'');
const openRow=(row,caption=row.title)=>act('open',h(caption||'未命名'),itemAttr(row),'fv-open');
const editRow=row=>row.native?'':act('edit',glyph('edit'),itemAttr(row)+' title="编辑属性" aria-label="编辑 '+h(row.title)+'"','fv-icon');
const newRow=(name='新建',args='')=>act('new',glyph('plus')+h(name),args,'fv-btn fv-new');
function linked(ref){
  if(!ref||typeof ref!=='object'||!ref.id)return h(label(ref));
  return act('open',glyph('link',12)+h(ref.title||'未命名'),itemAttr(ref),'fv-chip fv-ref');
}
const alertText=s=>`<div class="fv-callout">${h(s)}</div>`;
const missing=s=>`<div class="fv-blank">${h(s)}</div>`;
function prose(text){
  if(text.length<=155&&text.split('\n').length<5)return `<span class="fv-prose">${h(text)}</span>`;
  const teaser=text.split('\n').filter(l=>l.trim()).slice(0,2).join(' ').slice(0,120);
  return `<details class="fv-expand"><summary>${h(teaser)}… <span>查看全文</span></summary><div class="fv-prose">${h(text)}</div></details>`;
}
function valueHTML(m,row,prop,options){
  const issue=row.issues?.[prop.name];
  const value=formatCell(m,row,prop,options);
  if(!issue)return value;
  return value+'<details class="fv-issue"><summary>'+h(prop.name.trim())+' 需核对</summary>'+h(issue)+'</details>';
}
function formatCell(m,row,prop,{inline=false}={}){
  const k=prop.name,v=read(m,row,k),data=itemAttr(row,k)+' aria-label="'+h(row.title+' · '+k)+'"';
  if(prop.type==='button')return '<span class="fv-none">'+h(k)+' · 动作未加载</span>';
  if(row.native){
    inline=false;
    if(prop.type==='checkbox')return v?'是':'否';
  }
  if(prop.type==='title')return openRow(row);
  if(prop.type==='checkbox')return `<label class="fv-check"><input type="checkbox" ${data} data-fview-input="check" ${v?'checked':''}><span>${inline?'':h(k)}</span></label>`;
  if(inline&&['select','status'].includes(prop.type)&&prop.options?.length){
    const options=[...prop.options];
    if(v&&!options.includes(v))options.push(v);
    if(prop.type==='select'||!v)options.unshift('');
    return `<select data-fview-input="choice" ${data}>${options.map(o=>option(o,o||'未选择',v??'')).join('')}</select>`;
  }
  if(inline&&prop.type==='date'&&(!v||dateOnly.test(v)))return `<input type="date" value="${h(v||'')}" ${data} data-fview-input="date">`;
  if(inline&&prop.type==='number')return `<input type="number" step="any" value="${h(v??'')}" placeholder="—" ${data} data-fview-input="number">`;
  if(isBlank(v))return '<span class="fv-none">—</span>';
  if(['multi_select','select','status'].includes(prop.type))return array(v).map(x=>`<span class="fv-chip" style="--tone:${colorOf(String(x))}">${h(x)}</span>`).join(' ');
  if(prop.type==='url'&&/^https?:\/\//i.test(v))return `<a class="fv-ref" target="_blank" rel="noopener noreferrer" href="${h(v)}">${glyph('arrowup')}${h(v)}</a>`;
  if(prop.type==='file')return array(v).map(f=>`<span class="fv-chip">${h(f.name||'附件')}</span>`).join(' ');
  if(prop.type==='relation'||Array.isArray(v))return array(v).map(linked).join(' ');
  if(dates.has(prop.type)||v?.start)return '<span class="fv-date">'+h(when(m,v))+(v.end?' 至 '+h(when(m,v,true)):'')+'</span>';
  if(typeof v==='number')return '<span class="fv-number">'+h(label(v))+'</span>';
  if(typeof v==='string'&&row.styles?.[k]){
    const rich=styledValue(v,row.styles[k]);
    if(v.length<=165&&v.split('\n').length<=5)return rich;
    const summary=v.split('\n').filter(x=>x.trim()).slice(0,2).join(' ').slice(0,108);
    return '<details class="fv-expand"><summary>'+h(summary)+'… <span>查看全文</span></summary><div class="fv-prose">'+rich+'</div></details>';
  }
  return prose(label(v));
}
function fields(m,view){
  const schema=m.schema[view.source];
  const requested=[schema.title,...(view.columns||[]).filter(k=>k!==schema.title)];
  return [...new Set(requested)].map(k=>meta(m,view.source,k)).filter(Boolean);
}
function rowsTable(m,view,rows,state){
  const cols=fields(m,view);
  const sort=state.sort||view.sort?.[0];
  return `<div class="fv-scroll"><table class="fv-table">
    <thead><tr>${cols.map(p=>{
      const current=sort?.property===p.name?sort.direction:'none';
      return `<th scope="col" aria-sort="${h(current)}">${p.type==='button'?h(p.name):act('sort',h(p.name.trim())+(current==='none'?'':current==='descending'?' ↓':' ↑'),'data-fview-field="'+h(p.name)+'"','fv-sort')}</th>`;
    }).join('')}<th>操作</th></tr></thead>
    <tbody>${rows.map(row=>`<tr>${cols.map(p=>`<td class="fv-${h(p.type)}">${valueHTML(m,row,p,{inline:true})}</td>`).join('')}<td>${editRow(row)}</td></tr>`).join('')}</tbody>
  </table></div>`;
}
function card(m,view,row,options={}){
  const cols=fields(m,view).slice(1);
  return `<article class="fv-card" ${options.drag||''}>
    <header>${openRow(row)}${editRow(row)}</header>
    ${cols.map(p=>{
      const val=read(m,row,p.name);
      if(isBlank(val)&&!row.issues?.[p.name]&&!['button','checkbox'].includes(p.type))return '';
      const label=!(p.type==='button'||p.type==='checkbox'||p.type==='formula'&&String(val).length>80);
      return `<div class="fv-card-cell">${label?'<small>'+h(p.name.trim())+'</small>':''}<div>${valueHTML(m,row,p)}</div></div>`;
    }).join('')}
    ${options.footer||''}
  </article>`;
}
function groupValues(m,row,key){
  const val=read(m,row,key),p=meta(m,row.db,key);
  if(dates.has(p?.type))return [ymd(m,val)];
  return array(val).length?array(val):[''];
}
function groups(m,view,rows){
  if(!view.group)return [{name:null,rows}];
  const out=new Map();
  for(const row of rows)for(const group of groupValues(m,row,view.group)){
    const id=group?.id??group;
    if(!out.has(id))out.set(id,{name:label(group)||'未分组',rows:[]});
    out.get(id).rows.push(row);
  }
  return [...out.values()];
}
function simple(m,view,rows,state){
  return groups(m,view,rows).map(g=>{
    const body=view.type==='table'?rowsTable(m,view,g.rows,state):
      `<div class="fv-${view.type==='list'?'list':'gallery'}">${g.rows.map(row=>card(m,view,row)).join('')}</div>`;
    return g.name===null?body:`<details class="fv-group" open><summary>${h(g.name)} <small>${g.rows.length} 项</small></summary>${body}</details>`;
  }).join('');
}

// Resource board: a multi-select row can inhabit multiple lanes. Move only
// the dragged membership. The unlabelled lane removes that membership.
export function moveGroup(values,from,to){
  const result=array(values).filter(x=>x!==from);
  if(to&&!result.includes(to))result.push(to);
  return [...new Set(result)];
}
function board(m,view,rows){
  const k=view.group,p=meta(m,view.source,k);
  const movable=!m.schema[view.source].native&&p?.type==='multi_select';
  const lanes=new Map([['',[]],...(p?.options||[]).map(name=>[name,[]])]);
  for(const r of rows)for(const value of groupValues(m,r,k)){
    const name=label(value);
    if(!lanes.has(name))lanes.set(name,[]);
    lanes.get(name).push(r);
  }
  const names=[...lanes.keys()];
  const order=[...lanes].sort((a,b)=>Number(!a[1].length&&!!a[0])-Number(!b[1].length&&!!b[0]));
  return `${movable?'<div class="fv-board-help">拖动卡片或在卡片下方调整标签。移到未分类只移除当前标签，保留其余标签。</div>':''}
    <div class="fv-board">${order.map(([name,list])=>{
      const lane='data-fview-lane="'+h(name)+'"';
      return `<section class="fv-lane" ${lane}>
        <header><b style="--tone:${colorOf(name)}">${h(name||'未分类')}</b><small>${list.length}</small>
          ${!movable?'':act('new',glyph('plus'),lane+' aria-label="在'+h(name||'未分类')+'中新建"','fv-icon')}</header>
        ${list.map(row=>{
          const options=names.map(to=>option(to,to||'未分类',name)).join('');
          const drag='draggable="true" data-fview-drag="'+h(row.id)+'"';
          const footer=`<select data-fview-input="tag" ${itemAttr(row,k)} aria-label="移动 ${h(row.title)} 所属标签">${options}</select>`;
          return card(m,view,row,movable?{drag,footer}:{});
        }).join('')||'<div class="fv-drop-hint">移入此列</div>'}</section>`;
    }).join('')}</div>`;
}

function eventRange(m,view,row){
  const [a,b]=view.dates||[],v=read(m,row,a);
  const first=when(m,v),last=when(m,b?read(m,row,b):v,true);
  if(!first&&!last)return null;
  return {start:first||last,end:last||first};
}
const dayPart=d=>d.slice(0,10);
const timePart=d=>d?.slice(11)||'';
const atMin=s=>s?Number(s.slice(0,2))*60+Number(s.slice(3)):0;
const deltaDays=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/86400000);
function periodFor(view,date,mode){
  const from=mode==='week'?monday(date):mode==='day'?date:mode==='quarter'?
    yy(date)+'-'+String(1+3*Math.floor((Number(date.slice(5,7))-1)/3)).padStart(2,'0')+'-01':
    mode==='year'?yy(date)+'-01-01':mm(date)+'-01';
  const next=relative(from,mode==='quarter'?'month':mode,mode==='quarter'?3:1);
  return {from,next,to:shift(next,-1)};
}
function periodName(period,mode){
  const {from,to}=period;
  if(mode==='month')return yy(from)+' 年 '+Number(from.slice(5,7))+' 月';
  if(mode==='quarter')return yy(from)+' 年 第 '+(Math.floor((Number(from.slice(5,7))-1)/3)+1)+' 季度';
  if(mode==='year')return yy(from)+' 年';
  return from+(mode==='day'?'':' 至 '+to);
}
function periodHead(period,mode,view){
  return `<div class="fv-period">
    <strong>${periodName(period,mode)}</strong>
    <div class="fv-nav">
      ${act('prev',glyph('left'),'aria-label="上一期"','fv-icon')}
      ${act('present','今天')}
      ${act('next',glyph('right'),'aria-label="下一期"','fv-icon')}
      ${view.type==='calendar'?act('range',mode==='month'?'查看周':'查看月'):''}
    </div>
  </div>`;
}

function calendar(m,view,rows,state){
  const mode=state.mode||view.range||'month',period=periodFor(view,state.date,mode);
  const first=monday(period.from);
  const size=mode==='week'?7:Math.ceil(deltaDays(first,period.next)/7)*7;
  const cells=Array.from({length:size},(_,i)=>({date:shift(first,i),events:[]}));
  const undated=[];
  for(const row of rows){
    const span=eventRange(m,view,row);
    if(!span){undated.push(row);continue}
    const a=dayPart(span.start),b=dayPart(span.end);
    const begin=deltaDays(first,a),finish=deltaDays(first,b)-(b>a&&timePart(span.end)==='00:00'?1:0);
    for(let i=Math.max(begin,0);i<=Math.min(size-1,Math.max(begin,finish));i++){
      cells[i].events.push({row,time:i===begin?timePart(span.start):'续'});
    }
  }
  const columns=fields(m,view),check=columns.find(p=>p.type==='checkbox');
  const extras=columns.filter(p=>p.type!=='title'&&p!==check);
  const item=({row,time})=>`<div class="fv-day-entry"><div class="fv-day-row">
    ${check?valueHTML(m,row,check,{inline:true}):''}
    ${openRow(row,(time?time+' ':'')+row.title)}</div>
    ${extras.filter(p=>!isBlank(read(m,row,p.name))||row.issues?.[p.name]).map(p=>'<div class="fv-small" title="'+h(p.name)+'">'+valueHTML(m,row,p)+'</div>').join('')}</div>`;
  return periodHead(period,mode,view)+
    `<div class="fv-scroll"><div class="fv-calendar ${mode==='week'?'fv-week':''}">
    ${[...'一二三四五六日'].map(n=>'<div class="fv-dow">周'+n+'</div>').join('')}
    ${cells.map(({date,events})=>{
      const cap=mode==='week'?10:3;
      return `<div class="fv-day ${date===m.today?'fv-today':''} ${date<period.from||date>period.to?'fv-out':''}">
        <div class="fv-cell-top"><strong>${date.endsWith('-01')||date===first?fmt(date):Number(date.slice(8))}</strong>
          ${m.schema[view.source].native?'':act('new',glyph('plus'),'aria-label="'+date+' 新建" data-fview-day="'+date+'"','fv-icon')}</div>
        ${events.slice(0,cap).map(item).join('')}
        ${events.length>cap?`<details><summary>其余 ${events.length-cap} 项</summary>${events.slice(cap).map(item).join('')}</details>`:''}
      </div>`
    }).join('')}</div></div>`+unplaced(undated);
}
function unplaced(rows){
  return rows.length?`<details class="fv-loose"><summary>未设日期 · ${rows.length}</summary>${rows.slice(0,100).map(row=>openRow(row)).join(' ')}${rows.length>100?'仅列前 100 项，请从源表查阅其余项。':''}</details>`:'';
}
function scaleOf(view){
  if(['day','week','month','quarter','year'].includes(view.range))return view.range;
  if(!view.name)return 'month';
  return view.name.includes('季度')?'quarter':view.name.includes('年度')?'year':view.name.includes('周')?'week':
    /日|今天/.test(view.name)?'day':'month';
}
function timeline(m,view,rows,state){
  const mode=scaleOf(view),daily=mode==='day',period=periodFor(view,state.date,mode);
  const width=deltaDays(period.from,period.next)*1440;
  const offset=d=>deltaDays(period.from,dayPart(d))*1440+atMin(timePart(d));
  const ticks=daily?6:mode==='week'?7:mode==='year'?12:mode==='quarter'?6:5;
  const columns=fields(m,view).slice(1),check=columns.find(p=>p.type==='checkbox');
  const cols=columns.filter(p=>p!==check);
  const display=[],undated=[];
  for(const row of rows){
    const span=eventRange(m,view,row);
    if(!span){undated.push(row);continue}
    const x=offset(span.start),y=offset(span.end)+(timePart(span.end)?0:1440);
    const instant=y===x&&!!timePart(span.start);
    if(x>=width||Math.max(y,x+(instant?1:0))<=0)continue;
    display.push({row,span,x,y,instant});
  }
  const tick=n=>daily?String(4*n).padStart(2,'0')+':00':mode==='year'?(n+1)+' 月':fmt(shift(period.from,Math.floor(n*width/(ticks*1440))));
  const body=display.map(({row,span,x,y,instant})=>{
    const start=Math.max(x,0),end=Math.min(Math.max(y,x),width);
    const dateText=span.start+(span.end!==span.start?' 至 '+span.end:'');
    const done=row.archived||row.state==='done';
    return `<div class="fv-flowline">
      <div class="fv-flow-title"><div class="fv-flow-name">${check?valueHTML(m,row,check,{inline:true}):''}${openRow(row)}</div>${editRow(row)}<small>${h(dateText)}</small>
        ${cols.length?`<details class="fv-timeline-fields"><summary>详情与操作</summary>${cols.map(p=>`<div><small>${h(p.name.trim())}</small> ${valueHTML(m,row,p,{inline:true})}</div>`).join('')}</details>`:''}</div>
      <div class="fv-track">
        ${act(row.native?'open':'edit',instant?'':h(row.title),itemAttr(row)+' title="'+h(dateText)+'" aria-label="'+(row.native?'查看 ':'编辑 ')+h(row.title)+' '+h(dateText)+'" style="left:min('+(100*start/width)+'%,100% - 12px);width:'+(100*(end-start)/width)+'%"','fv-band'+(done?' fv-band-finished':'')+(instant?' fv-dot':''))}
      </div></div>`;
  }).join('');
  return periodHead(period,mode,view)+
    `<div class="fv-scroll"><div class="fv-timeline" style="--ticks:${ticks}">
      <div class="fv-flowline fv-flowhead"><strong>${h((view.dates||[]).join(' / '))}</strong><div class="fv-axis">${Array.from({length:ticks},(_,n)=>'<span>'+tick(n)+'</span>').join('')}</div></div>
      ${body}</div></div>`+
    (!display.length?missing('本期没有带日期的条目。'):'')+
    (daily?'<p class="fv-small">只有日期的事项铺满一天，不计作实际耗时。</p>':'')+unplaced(undated);
}

// Chart data is computed over the filtered source rows, never the visible
// page. Keep the contributing IDs on each group for the evidence drawer.
export function chartData(m,view,rows=selectRows(m,view)){
  const spec=view.chart||{},agg=spec.aggregation||{},by=view.group||spec.label;
  const metric=agg.property||spec.metric,monthly=spec.group==='month';
  const series=new Map(),periods=new Set(),undated=[],unavailable=[],warnings=[];
  for(const row of rows){
    const seriesKey=spec.series?label(read(m,row,spec.series))||'未分组':'';
    const amount=metric?read(m,row,metric):1;
    const keys=monthly?[ymd(m,read(m,row,by)).slice(0,7)]:groupValues(m,row,by);
    if(monthly&&!keys[0]){undated.push(row);continue}
    if(!Number.isFinite(amount)){unavailable.push(row);continue}
    if(metric&&row.issues?.[metric])warnings.push(row);
    if(!series.has(seriesKey))series.set(seriesKey,new Map());
    const groups=series.get(seriesKey);
    for(const key of keys){
      // Do not combine two different accounts or projects simply because they
      // have identical titles.
      const id=key?.id??(by===m.schema[row.db].title?row.id:key);
      if(!groups.has(id))groups.set(id,{name:label(key)||'未分组',raw:0,rows:[]});
      const point=groups.get(id);
      point.raw+=amount;point.rows.push(row);
      if(monthly)periods.add(key);
    }
  }
  const labels=monthly?[...periods].sort():[];
  const points=[];
  const names=[...series.keys()].sort(collator.compare);
  for(const [n,key] of names.entries()){
    const data=series.get(key);
    const bucket=monthly?labels.map(name=>data.get(name)||{name,raw:0,rows:[]}):[...data.values()];
    let sum=0;
    for(const [i,r] of bucket.entries()){
      sum+=r.raw;points.push({...r,series:key,value:spec.cumulative?sum:r.raw,
        color:tags[(spec.series?n:i)%tags.length],index:i});
    }
  }
  return {labels,points,series:names,undated,unavailable,warnings,metric:metric||'记录数',by};
}
const num=x=>numbers.format(x);
function donut(points){
  const total=points.reduce((n,p)=>n+p.value,0);
  if(!(total>0)||points.some(p=>p.value<0))return horizontal(points);
  let start=0;
  const parts=points.map(p=>{
    const fraction=100*p.value/total;
    const segment=`<circle cx="60" cy="60" r="44" pathLength="100" stroke="${p.color}" stroke-width="16" fill="none"
      stroke-dasharray="${fraction} ${100-fraction}" stroke-dashoffset="${-start}" transform="rotate(-90 60 60)"><title>${h(p.name)} · ${num(p.value)}</title></circle>`;
    start+=fraction;return segment;
  }).join('');
  return `<div class="fv-ring-wrap"><div class="fv-ring"><svg viewBox="0 0 120 120" role="img" aria-label="总计 ${num(total)}">${parts}</svg>
     <div><small>合计</small><strong>${num(total)}</strong></div></div>
     <div class="fv-key">${points.map(p=>`<span><i style="--tone:${p.color}"></i>${h(p.name)}<b>${num(p.value)}</b><small>${num(Math.round(p.value/total*1000)/10)}%</small></span>`).join('')}</div></div>`;
}
function extent(points){
  let lo=0,hi=0;
  for(const p of points){lo=Math.min(lo,p.value);hi=Math.max(hi,p.value)}
  if(hi===lo)hi=1;
  return {lo,hi,range:hi-lo};
}
function horizontal(points){
  const {lo,range}=extent(points);
  const base=-lo/range*100;
  return `<div class="fv-hbars">${points.map(p=>`<div><span>${h(p.name)}</span><div><i style="left:${base}%;"></i><b
    style="left:${base+Math.min(0,p.value/range*100)}%;width:${Math.abs(p.value/range*100)}%;background:${p.color}"></b></div>
    <strong>${num(p.value)}</strong></div>`).join('')}</div>`;
}
function columns(points){
  const {lo,range}=extent(points);
  const base=-lo/range*100;
  return `<div class="fv-scroll"><div class="fv-vbars">
  ${points.map(p=>`<div><strong>${num(p.value)}</strong><div><i style="bottom:${base}%"></i>
     <b style="background:${p.color};bottom:${base+Math.min(0,p.value/range*100)}%;height:${Math.abs(p.value/range*100)}%"></b></div>
     <span>${h(p.name)}</span></div>`).join('')}</div></div>`;
}
function lineGraph({labels,points,series}){
  const {hi,range}=extent(points);
  const width=Math.max(320,labels.length*91+74),x=i=>65+i*(width-103)/Math.max(labels.length-1,1),y=n=>23+147*(hi-n)/range;
  return `<div class="fv-line-key">${series.map((k,i)=>`<span><i style="--tone:${tags[i%tags.length]}"></i>${h(k)}</span>`).join('')}</div>
    <div class="fv-scroll"><svg role="img" aria-label="分月累计折线图" class="fv-line" viewBox="0 0 ${width} 206" width="${width}" height="206">
    ${[0,.5,1].map(p=>`<line x1="59" x2="${width-18}" y1="${y(hi-p*range)}" y2="${y(hi-p*range)}" stroke="#dce6e1"/>
      <text x="51" y="${y(hi-p*range)+4}" text-anchor="end">${num(hi-p*range)}</text>`).join('')}
    ${labels.map((d,i)=>`<text x="${x(i)}" y="195" text-anchor="middle">${h(d)}</text>`).join('')}
    ${series.map((k,i)=>{
      const data=points.filter(p=>p.series===k);
      return `<polyline points="${data.map(p=>x(p.index)+','+y(p.value)).join(' ')}" stroke="${tags[i%tags.length]}" fill="none" stroke-width="2.2"/>
      ${data.map(p=>`<circle cx="${x(p.index)}" cy="${y(p.value)}" r="4" fill="${p.color}"><title>${h(k+' · '+p.name)} · ${num(p.value)}</title></circle>`).join('')}`;
    }).join('')}</svg></div>`;
}
function chart(m,view,rows){
  const data=chartData(m,view,rows),kind=view.chart?.kind;
  const {points,by,metric,undated,unavailable,warnings}=data;
  const summary=[by?'按'+by+(view.chart?.group==='month'?'所在月':'')+'分组':'',
    view.chart?.series?'分列：'+view.chart.series:'',view.chart?.cumulative?'逐月累计 '+metric:metric+(view.chart?.aggregation?.aggregator==='sum'?'求和':''),
    view.chart?.metric&&!view.chart?.aggregation?'未指定统计方式，按数值求和':''].filter(Boolean).join(' · ');
  const graph=!points.length?missing('暂无可统计记录。'):kind==='donut'?donut(points):kind==='line'?lineGraph(data):
    kind==='column'?columns(points):horizontal(points);
  const issues=(items,caption)=>items.length?'<details class="fv-issue"><summary>'+h(caption)+' · '+items.length+' 条</summary>'+
    items.slice(0,150).map(r=>'<div>'+openRow(r)+' '+h(r.issues?.[metric]||'')+'</div>').join('')+
    (items.length>150?'仅显示前 150 条，更多请看源库。':'')+'</details>':'';
  const detail=points.length?`<details class="fv-data"><summary>查看数值与来源 · ${rows.length-undated.length-unavailable.length} 条</summary>
    <div class="fv-scroll"><table class="fv-table"><thead><tr><th>${h(by||'分组')}</th>${view.chart?.series?'<th>'+h(view.chart.series)+'</th>':''}<th>${h(metric)}</th>
    ${view.chart?.cumulative?'<th>累计</th>':''}<th>本组来源</th></tr></thead><tbody>
    ${points.map(p=>`<tr><td>${h(p.name)}</td>${view.chart?.series?'<td>'+h(p.series)+'</td>':''}<td>${num(p.raw)}</td>${view.chart?.cumulative?'<td>'+num(p.value)+'</td>':''}
      <td><details><summary>${p.rows.length} 条</summary>${p.rows.slice(0,150).map(r=>openRow(r)).join(' ')}${p.rows.length>150?'仅显示前 150 条，更多请看源库。':''}</details></td></tr>`).join('')}
    </tbody></table></div></details>`:'';
  return '<p class="fv-small">'+h(summary)+'</p>'+graph+detail+unplaced(undated)+
    issues(unavailable,metric+' 缺失或非数值，已排除')+issues(warnings,'已计入，公式存在提示');
}

// Per-panel transient state. Never persist pasted search text or row bodies.
// The model supplied at binding is the only source for edits.
const registry=new WeakMap(),bound=new WeakMap(),cache=new Map();
function across(view,opts,m){
  return JSON.stringify([m.workspace||'',opts.key||'',view.source,view.module,view.block,view.name,view.type,view.by,opts.parentId]);
}
function unknownCheck(node){
  return !!node&&(node.operator==='checkbox_is'&&typeof node.value?.value!=='boolean'||
    !!node.filters?.some(unknownCheck)||unknownCheck(node.result));
}
function makeState(m,view,opts){
  return {query:'',page:Number.isInteger(opts.page)?Math.max(0,opts.page):0,
    date:opts.date||m.today,followToday:!opts.date,mode:view.type==='calendar'?view.range||'month':scaleOf(view),
    missingCheckbox:opts.missingCheckbox,sort:null};
}
function renderView(m,view,opts,state){
  const db=m.schema[view.source],needsContext=view.by&&!opts.parentId;
  const temporal=view.type==='calendar'||view.type==='timeline';
  const context=temporal&&state.date!==m.today?{...m,today:state.date}:m;
  const rows=selectRows(context,view,{...state,parentId:opts.parentId});
  const limit=opts.pageSize|| (opts.compact?10:24);
  const paged=['table','gallery','list','board'].includes(view.type);
  const pages=paged?Math.ceil(rows.length/limit):1;
  state.page=Math.max(0,Math.min(state.page,pages-1));
  const page=paged?rows.slice(state.page*limit,(state.page+1)*limit):rows;
  const info=[view.by?'本页关系：'+view.by:'',unknownCheck(view.condition)?'勾选条件待确认':view.filter||'无额外筛选',
    state.sort?'临时排序：'+state.sort.property:(view.sort||[]).map(s=>s.property+(s.direction==='descending'?'降序':'升序')).join('、'),
    view.group?'分组：'+view.group:''].filter(Boolean).join(' · ');
  const chooser=unknownCheck(view.condition)?
    `<div class="fv-callout">数据包未指定勾选值。筛选仅影响当前视图。
      <select data-fview-control="archive" aria-label="勾选筛选">
      ${option('all','不限制',state.missingCheckbox??'all')+option('false','未勾选',state.missingCheckbox)+option('true','已勾选',state.missingCheckbox)}
      </select></div>`:'';
  const toolbar=`<div class="fv-top">
      <strong>${h(db.name)}</strong> <span>${rows.length} 条</span>
      <form data-fview-form><input type="search" value="${h(state.query)}" aria-label="搜索本视图" maxlength="180" placeholder="搜索本视图"><button type="submit" class="fv-icon" aria-label="搜索">${glyph('search')}</button></form>
      ${state.query||state.sort?act('reset','清除筛选'):''}${needsContext||db.native?'':newRow()}
    </div>
    <details class="fv-details"><summary>查看筛选与排序</summary>${h(info)}</details>${chooser}`;
  let body;
  if(needsContext)body=alertText('请先打开所属记录，才能显示反向关联项。');
  else if(temporal)body=(view.type==='calendar'?calendar:timeline)(m,view,page,state);
  else if(view.type==='chart')body=chart(m,view,rows);
  else if(view.type==='board')body=board(m,view,page);
  else body=!page.length?missing('当前视图没有匹配记录。'):simple(m,view,page,state);
  const nav=pages>1?`<div class="fv-pages">${act('earlier','上一页',!state.page?'disabled':'')}
    <span>${state.page+1} / ${pages} 页${view.group?' · 分组数仅计本页':''}</span>${act('later','下一页',state.page>=pages-1?'disabled':'')}</div>`:'';
  return toolbar+body+nav;
}
export function viewHTML(model,view,opts={}){
  if(!view||!model.schema[view.source])return missing('未定位到数据源。');
  if(!registry.has(model))registry.set(model,new Map());
  const key=across(view,opts,model),contexts=registry.get(model);
  let state=contexts.get(key)?.state||(model.workspace&&cache.get(key));
  if(!state||opts.page!==undefined)state=makeState(model,view,opts);
  else if(state.followToday)state.date=model.today;
  if(model.workspace){
    cache.set(key,state);
    if(cache.size>320)cache.delete(cache.keys().next().value);
  }
  contexts.set(key,{view,opts,state});
  return `<div class="fv${opts.compact?' fv-compact':''}" data-fview-key="${h(key)}">${renderView(model,view,opts,state)}</div>`;
}

function createDefaults(model,view,opts,state,trigger){
  const defaults={};
  if(view.by&&opts.parentId)defaults[view.by]=[opts.parentId];
  // Exact conjunctive filters can safely seed fields. Never guess one arm of
  // an OR or automatically fill an unknown archived/complete relationship.
  function seed(n){
    if(!n)return;
    if(n.filters){if(n.operator==='and')n.filters.forEach(seed);return}
    if(n.operator==='checkbox_is'&&typeof n.value?.value==='boolean')defaults[n.property]=n.value.value;
    if(n.operator==='enum_is')defaults[n.property]=n.value.value;
    if(n.operator==='status_is'&&!Array.isArray(n.value)){
      const {value,type}=n.value;
      if(type==='is_option')defaults[n.property]=value;
      if(type==='is_group'){
        const group={'To-do':'to_do','In progress':'in_progress',Complete:'complete'}[value];
        const options=meta(model,view.source,n.property)?.groups?.[group];
        if(options?.length===1)defaults[n.property]=options[0];
      }
    }
    if(n.operator==='date_is_relative_to'&&n.propertyType==='date'&&n.value?.unit==='day'&&n.value.value==='surrounding')
      defaults[n.property]=state.date;
  }
  seed(view.condition);
  const date=trigger.dataset.fviewDay;
  if(date&&view.dates?.[0])defaults[view.dates[0]]=date;
  if(trigger.dataset.fviewLane&&view.group)defaults[view.group]=[trigger.dataset.fviewLane];
  return defaults;
}
export function bindViews(root,model,actions){
  bound.get(root)?.abort();
  const controller=new AbortController();bound.set(root,controller);
  const contexts=registry.get(model);
  const lookup=element=>{
    const host=element?.closest?.('[data-fview-key]');
    if(!host||!root.contains(host))return null;
    const options=contexts?.get(host.dataset.fviewKey);
    return options?{...options,host}:null;
  };
  const draw=area=>{
    const {host,view,state,opts}=area;
    host.innerHTML=renderView(model,view,opts,state);
  };
  const listen=(name,handler)=>root.addEventListener(name,event=>{
    const area=lookup(event.target);
    if(!area)return;
    try{
      const returned=handler(event,area);
      if(returned?.catch)returned.catch(err=>actions.toast?.(err.message||'更新未完成'));
    }catch(err){actions.toast?.(err.message||'操作未完成')}
  },{signal:controller.signal});
  function patch(area,id,key,value){
    const row=model.rows[area.view.source]?.find(r=>r.id===id);
    if(!row)throw Error('当前记录已变化，请重新查看。');
    return actions.patch(row.id,{[key]:value});
  }
  function retag(area,id,from,to){
    const k=area.view.group,row=model.rows[area.view.source]?.find(x=>x.id===id);
    if(!row||from===to)return;
    return patch(area,id,k,moveGroup(read(model,row,k),from,to));
  }
  listen('submit',(e,area)=>{
    if(!e.target.hasAttribute('data-fview-form'))return;
    e.preventDefault();
    area.state.query=e.target.querySelector('input').value.trim();area.state.page=0;
    draw(area);
  });
  listen('click',(e,area)=>{
    const el=e.target.closest('[data-fview-action]');
    if(!el)return;
    const {view,state,opts}=area;
    const {fviewAction:op,fviewField:k,fviewId:id}=el.dataset;
    switch(op){
      case 'open':return actions.open(id);
      case 'edit':return actions.edit(id);
      case 'new':return actions.create(view.source,createDefaults(model,view,opts,state,el));
      case 'earlier':state.page--;break;
      case 'later':state.page++;break;
      case 'reset':state.query='';state.sort=null;state.page=0;break;
      case 'sort':{
        const prev=state.sort||view.sort?.[0];
        state.sort={property:k,direction:prev?.property===k&&prev.direction==='ascending'?'descending':'ascending'};
        state.page=0;break;
      }
      case 'present':state.date=model.today;state.followToday=true;break;
      case 'next':
      case 'prev':{
        const sign=op==='next'?1:-1;
        state.date=relative(state.date,state.mode==='quarter'?'month':state.mode,state.mode==='quarter'?3*sign:sign);
        state.followToday=false;
        break;
      }
      case 'range':state.mode=state.mode==='week'?'month':'week';break;
      default:return;
    }
    draw(area);
  });
  listen('change',(e,area)=>{
    const el=e.target;
    if(el.dataset.fviewControl==='archive'){
      area.state.missingCheckbox=el.value==='all'?undefined:el.value==='true';
      area.state.page=0;return draw(area);
    }
    const {fviewInput:kind,fviewField:k,fviewId:id}=el.dataset;
    if(!kind)return;
    const row=model.rows[area.view.source]?.find(x=>x.id===id);if(!row)return;
    const before=read(model,row,k);
    if(kind==='tag'){
      const from=el.closest('.fv-lane')?.dataset.fviewLane,to=el.value;
      el.value=from;return retag(area,id,from,to);
    }
    const value=kind==='check'?el.checked:el.value===''?null:kind==='number'?Number(el.value):el.value;
    // The host may show an approval modal. Keep the last saved value on screen
    // until the host refreshes; cancellation and conflicts cannot leave false UI.
    if(kind==='check')el.checked=!!before;else el.value=before??'';
    if(value===before||kind==='number'&&value!==null&&!Number.isFinite(value))return;
    return patch(area,id,k,value);
  });
  let dragged=null;
  listen('dragstart',(e,area)=>{
    const item=e.target.closest('[data-fview-drag]');
    if(!item||!e.dataTransfer)return;
    dragged={host:area.host,id:item.dataset.fviewDrag,from:item.closest('.fv-lane').dataset.fviewLane};
    e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('application/x-folio-row',dragged.id);
  });
  listen('dragover',(e,area)=>{
    if(dragged?.host===area.host&&e.target.closest('.fv-lane'))e.preventDefault();
  });
  listen('drop',(e,area)=>{
    const lane=e.target.closest('.fv-lane'),src=dragged;
    dragged=null;
    if(!lane||src?.host!==area.host||src.id!==e.dataTransfer?.getData('application/x-folio-row'))return;
    e.preventDefault();
    return retag(area,src.id,src.from,lane.dataset.fviewLane);
  });
  listen('dragend',()=>{dragged=null});
  return ()=>controller.abort();
}
