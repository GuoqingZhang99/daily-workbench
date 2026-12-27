/*
 * Optional presentation tape for formula text. A WeakMap distinguishes a piece
 * of styled text from an ordinary relation or object returned by the host.
 * All arithmetic and comparisons use its unwrapped plain value.
 */
const colors=new Set('black white gray brown orange yellow green blue purple pink red teal indigo cyan'.split(' '));
const marks=new Set(['b','i','s','u','c']);
const NONE=Object.freeze([]);
function accepted(name){
  if(typeof name!=='string'||name.length>32)return;
  const tag=name.trim().toLowerCase().replace(/^grey(?=_background$|$)/,'gray');
  if(marks.has(tag))return tag;
  const color=tag.replace(/_background$/,'');
  if(colors.has(color)||color==='default')return tag;
}
function merge(base,add){
  if(!add.length)return base;
  const tags=new Set(),color={};
  for(const tag of [...base,...add]){
    if(marks.has(tag))tags.add(tag);
    else if(tag.endsWith('_background'))color.bg=tag;
    else color.fg=tag;
  }
  for(const item of [color.fg,color.bg])if(item&&!item.startsWith('default'))tags.add(item);
  return [...tags];
}
function same(a,b){return a===b||a.length===b.length&&a.every((x,i)=>x===b[i])}
const MAX_RUNS=4096,MAX_OPERATIONS=120000;
const fallback=Symbol('presentation-limit');

export function presentation(describe,warn){
  const memo=new WeakMap();
  let operations=0,exhausted=false;
  const plain=v=>memo.get(v)?.text??v;
  function note(){
    if(++operations>MAX_OPERATIONS)throw fallback;
  }
  function fragments(v,emit,depth=0){
    note();
    const tag=memo.get(v);
    if(tag){for(const part of tag.runs)emit(part.text,part.styles);return}
    if(Array.isArray(v)){
      if(depth>32)throw fallback;
      for(let i=0;i<v.length;i++){
        if(i)emit(', ',NONE);
        fragments(v[i],emit,depth+1);
      }
    }else emit(typeof v==='string'?v:describe(v),NONE);
  }
  function collect(text,write){
    if(!text||exhausted||typeof text!=='string')return text;
    const runs=[];
    let count=0;
    try{
      write((part,styles=NONE)=>{
        if(!part)return;
        note();
        if(count+part.length>text.length||!text.startsWith(part,count))throw fallback;
        count+=part.length;
        const prev=runs.at(-1);
        if(prev&&same(prev.styles,styles))prev.text+=part;
        else{
          if(runs.length>=MAX_RUNS)throw fallback;
          runs.push({text:part,styles});
        }
      });
      if(count!==text.length)throw fallback;
    }catch(e){
      if(e!==fallback&&e?.code!=='LIMIT')throw e;
      exhausted=operations>MAX_OPERATIONS;
      warn('STYLE_FALLBACK','样式片段过多或文本边界不一致，保留原文字');
      return text;
    }
    if(!runs.some(part=>part.styles.length))return text;
    const handle=Object.create(null);
    memo.set(handle,{text,runs});
    return handle;
  }
  function style(text,subject,tags) {
    const add=tags.slice(0,32).map(accepted).filter(Boolean);
    if(!add.length)return memo.has(subject)?subject:text;
    return collect(text,emit=>fragments(subject,(part,s)=>emit(part,merge(s,add))));
  }
  function join(text,items,sep=''){
    if(typeof text!=='string'||(!memo.has(sep)&&!items.some(x=>memo.has(x)||Array.isArray(x))))return text;
    return collect(text,emit=>{
      for(let i=0;i<items.length;i++){
        if(i)fragments(sep,emit);
        fragments(items[i],emit);
      }
    });
  }
  function format(text,v){
    if(memo.has(v))return v;
    return Array.isArray(v)?join(text,v,', '):text;
  }
  function repeat(text,v,n){
    const parts=memo.get(v)?.runs;
    if(!parts)return text;
    return collect(text,emit=>{
      if(parts.length===1)return emit(text,parts[0].styles);
      for(let i=0;i<n;i++)for(const part of parts)emit(part.text,part.styles);
    });
  }
  function pad(text,v,left,count,filler){
    if(!memo.has(v)&&!memo.has(filler))return text;
    const fill=left?text.slice(0,count):text.slice(text.length-count);
    const fillStyle=memo.get(filler)?.runs;
    const paint=emit=>{
      if(!fillStyle)return emit(fill,NONE);
      let left=count;
      while(left>0)for(const part of fillStyle){
        if(left<=0)break;
        const chars=part.text.slice(0,left);
        emit(chars,part.styles);left-=chars.length;
      }
    };
    return collect(text,emit=>{
      if(left)paint(emit);
      fragments(v,emit);
      if(!left)paint(emit);
    });
  }
  function slice(text,v,from){
    const runs=memo.get(v)?.runs;
    if(!runs)return text;
    return collect(text,emit=>{
      let i=0;
      const end=from+text.length;
      for(const run of runs){
        note();
        if(i>=end)break;
        const next=i+run.text.length;
        if(next>from)emit(run.text.slice(Math.max(0,from-i),end-i),run.styles);
        i=next;
      }
    });
  }
  function changeCase(text,v,upper){
    const runs=memo.get(v)?.runs;
    if(!runs)return text;
    return collect(text,emit=>{
      for(const part of runs)emit(upper?part.text.toUpperCase():part.text.toLowerCase(),part.styles);
    });
  }
  function fromField(text,segments){
    if(!Array.isArray(segments)||!segments.length)return text;
    return collect(text,emit=>{
      if(segments.length>MAX_RUNS)throw fallback;
      for(const seg of segments){
        if(typeof seg?.text!=='string'||!Array.isArray(seg.styles)||seg.styles.length>32)throw fallback;
        emit(seg.text,merge(NONE,seg.styles.map(accepted).filter(Boolean)));
      }
    });
  }
  return {plain,style,join,format,repeat,pad,slice,changeCase,fromField,segments:v=>memo.get(v)?.runs};
}
