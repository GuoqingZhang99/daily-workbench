import {check,str,listOf,day,localDay,Problem} from './domain.mjs';

export const present=x=>x!==undefined&&x!==null&&x!==''&&(!Array.isArray(x)||x.length>0);
export const textDate=(t,zone)=>{
  const a=t?.start??t;
  return !a?null:a.length===10?day(a):localDay(a,zone);
};
function dateVal(t,zone) {
  if(typeof t==='string'&&t.length===10)return day(t);
  check(typeof t==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d{1,6})?)?(Z|[+-]\d\d:\d\d)$/.test(t)
    &&Number.isFinite(Date.parse(t)),'请输入有效日期，时间须包含时区');
  day(t.slice(0,10));return new Date(t).toISOString()
}
export function normalize(p,v,zone){
  if(p.type==='checkbox'){check(typeof v==='boolean',p.name+' 只能是勾选或未选');return v}
  if(p.type==='relation'||p.type==='multi_select'){
    const out=[...new Set(listOf(v||[],3000).map(x=>str(x,160,true)))];
    check(!p.limit||out.length<=p.limit,p.name+' 最多只关联一项');return out;
  }
  if(v==null||v==='')return p.type==='status'?(p.defaultOption||null):null;
  switch(p.type){
    case 'number':{
      check((typeof v==='number'||typeof v==='string'&&v.trim())&&Number.isFinite(Number(v))&&Math.abs(Number(v))<=1e14,p.name+' 需要有效数字');
      return Number(v)
    }
    case 'date':{
      if(typeof v==='string')return dateVal(v,zone);
      check(typeof v==='object'&&v.start,'日期区间缺少起始日');
      const start=dateVal(v.start,zone);
      if(!v.end)return start;
      const end=dateVal(v.end,zone);
      check(textDate(start,zone)<=textDate(end,zone)&&(start.length===10||end.length===10||Date.parse(start)<=Date.parse(end)),p.name+' 的结束时间早于开始');
      return {start,end}
    }
    case 'status':{
      const label=str(v,150,true);
      check(p.options.includes(label),p.name+' 无此状态：'+label+'。可选 '+p.options.join('、'));return label
    }
    case 'url':{
      const link=str(v,2400);check(!link||/^https?:\/\/[^\s]+$/i.test(link),'链接仅支持 http 或 https');return link;
    }
    case 'file':{
      return listOf(v,8).map(f=>{
        check(f&&typeof f==='object'&&typeof f.data==='string'&&/^[A-Za-z0-9+/]+=*$/.test(f.data)&&f.data.length<=950000,'附件过大或格式不正确');
        return {name:str(f.name,180,true).replace(/[\\/:*?<>|"]/g,'_'),data:f.data}
      });
    }
    case 'title':return str(v,240,true);
    case 'text':return str(v,8000);
    case 'person':
    case 'select':return str(v,180);
    default:throw new Problem('该属性由系统计算：'+p.name)
  }
}
export function summarize(v){
  if(v==null||v==='')return '空';
  if(typeof v==='boolean')return v?'已勾选':'未勾选';
  if(Array.isArray(v))return v.length?v.map(t=>t?.title||t?.name||String(t)).join('、').slice(0,260):'无';
  if(typeof v==='object'&&v.start)return [v.start,v.end].filter(Boolean).join(' 至 ');
  return String(v).slice(0,320);
}
export function aggregate(op,rows,values){
  const all=values.flat(1).filter(present);
  const numbers=all.filter(x=>typeof x==='number'&&Number.isFinite(x));
  switch(op){
    case undefined:case null:case 'show_original':return all;
    case 'count':return rows.length;
    case 'count_values':return all.length;
    case 'not_empty':return values.filter(present).length;
    case 'checked':return values.filter(x=>x===true).length;
    case 'unchecked':return values.filter(x=>x!==true).length;
    case 'sum':return numbers.reduce((n,v)=>n+v,0);
    case 'average':return numbers.length?numbers.reduce((n,v)=>n+v,0)/numbers.length:null;
    case 'min':case 'max':{
      const a=numbers.length?numbers:all.filter(t=>typeof t==='string'&&/^\d{4}-\d\d-\d\d/.test(t));
      if(!a.length)return null;
      return a.reduce((prev,t)=>(op==='min'?t<prev:t>prev)?t:prev)
    }
    default:throw new Problem('未知汇总算法 '+op);
  }
}
export function empty(p){
  if(p.type==='relation'||p.type==='multi_select'||p.type==='file')return [];
  if(p.type==='checkbox')return false;
  if(p.type==='status')return p.defaultOption??null;
  return null;
}
