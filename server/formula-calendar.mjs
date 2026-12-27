import {check,FormulaError} from './formula-parser.mjs';

const DAY=86400000;
const HOUR=3600000;
const msByUnit=new Map([['milliseconds',1],['seconds',1000],['minutes',60000],['hours',HOUR]]);
const monthByUnit=new Map([['months',1],['quarters',3],['years',12]]);
const pad=(v,n=2)=>String(v).padStart(n,'0');
const dateString=d=>pad(d.year,4)+'-'+pad(d.month)+'-'+pad(d.day);
const wall=d=>Date.UTC(d.year,d.month-1,d.day,d.hour,d.minute,d.second,d.ms);
const parts=t=>{
  const d=new Date(t);
  return {year:d.getUTCFullYear(),month:d.getUTCMonth()+1,day:d.getUTCDate(),
    hour:d.getUTCHours(),minute:d.getUTCMinutes(),second:d.getUTCSeconds(),ms:d.getUTCMilliseconds()};
};
function weekday(d){return new Date(wall(d)).getUTCDay()||7}
function isoWeek(d){
  const thu=Date.UTC(d.year,d.month-1,d.day+4-weekday(d));
  return 1+Math.floor((thu-Date.UTC(new Date(thu).getUTCFullYear(),0,1))/(DAY*7));
}
function shiftMonths(d,months){
  const t=parts(Date.UTC(d.year,d.month-1+months,1));
  return {...d,year:t.year,month:t.month,day:Math.min(d.day,parts(Date.UTC(t.year,t.month,0)).day)};
}
const zoneCache=new Map();
function forZone(zone){
  if(zone==='UTC'||zone==='Etc/UTC')return null;
  check(typeof zone==='string'&&zone.length<=80,'ZONE','无效时区');
  if(!zoneCache.has(zone)){
    if(zoneCache.size>=24)zoneCache.delete(zoneCache.keys().next().value);
    try{
      zoneCache.set(zone,new Intl.DateTimeFormat('en-GB-u-ca-gregory-nu-latn',{timeZone:zone,
        year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}));
    }catch{throw new FormulaError('ZONE','当前时区不可用')}
  }
  return zoneCache.get(zone);
}

const iso=/^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d)(?:\.(\d{1,9}))?)?(Z|[+-]\d\d:\d\d)?)?$/;
// An ordinary text is never interpreted as a JS date expression.
export function resemblesDate(v){
  return typeof v==='string'&&v.length<=42&&iso.test(v)||v instanceof Date||
    (!!v&&typeof v==='object'&&Object.hasOwn(v,'start')&&Object.hasOwn(v,'end'));
}
export function calendar(zone,clock,warning){
  const formatter=forZone(zone);
  const cache=new Map();
  function localParts(t){
    const d=parts(t);
    if(!formatter)return d;
    for(const p of formatter.formatToParts(t))if(p.type!=='literal')d[p.type]=Number(p.value);
    return d;
  }
  function fromLocal(d){
    const ts=wall(d);
    if(!formatter||!Number.isFinite(ts))return ts;
    const offset=t=>wall(localParts(t))-t;
    // Candidate offsets on either side of a transition. Prefer the first instant
    // of a repeated local time and move forward by the gap for a missing time.
    const before=offset(ts-36*HOUR),after=offset(ts+36*HOUR);
    if(before===after)return ts-before;
    const times=[ts-before,ts-after].sort((a,b)=>a-b);
    const hits=times.filter(t=>wall(localParts(t))===ts);
    if(hits.length===2)warning('DATE_FOLD','重复的当地时间采用较早一次');
    if(hits.length)return hits[0];
    warning('DATE_GAP','不存在的当地时间按时差向后调整');
    return times[1];
  }
  function fromTime(t,plain=false){
    if(!Number.isFinite(t)||Math.abs(t)>253402300799999)return null;
    const d=localParts(t);
    if(d.year<100||d.year>9999)return null;
    return {time:t,parts:d,dayOnly:plain,iso:plain?dateString(d):new Date(t).toISOString()};
  }
  function parse(v){
    if(v&&typeof v==='object'&&Object.hasOwn(v,'start'))v=Object.getOwnPropertyDescriptor(v,'start')?.value;
    if(v instanceof Date)return fromTime(Date.prototype.getTime.call(v));
    if(typeof v!=='string'||v.length>42)return null;
    if(cache.has(v))return cache.get(v);
    const m=iso.exec(v);if(!m)return null;
    const [,year,month,date,hour,minute,second,fraction,offset]=m;
    const d={year:+year,month:+month,day:+date,hour:+(hour||0),minute:+(minute||0),second:+(second||0),ms:+(fraction||'').padEnd(3,'0').slice(0,3)};
    if(d.year<100||d.hour>23||d.minute>59||d.second>59||dateString(parts(wall(d)))!==v.slice(0,10))return null;
    let t=offset?wall(d):fromLocal(d);
    if(offset&&offset!=='Z'){
      const h=Number(offset.slice(1,3)),min=Number(offset.slice(4,6));
      if(h>23||min>59)return null;
      t-=(offset[0]==='-'?-1:1)*(h*60+min)*60000;
    }
    const value=fromTime(t,hour===undefined);
    if(cache.size<2048)cache.set(v,value);
    return value;
  }
  function now(){
    check(clock!==undefined&&clock!==null,'CLOCK','含 now 或 today 的公式需要指定 now');
    const d=typeof clock==='number'?fromTime(clock):parse(clock);
    check(d,'CLOCK','now 需要有效的 ISO 日期、毫秒数或 Date');
    return d;
  }
  function format(value,pattern){
    if(!value)return '';
    const d=value.parts,w=weekday(d);
    check(typeof pattern==='string'&&pattern.length<=128,'LIMIT','日期格式文本过长');
    const map={YYYY:pad(d.year,4),YY:pad(d.year%100),MM:pad(d.month),M:d.month,DD:pad(d.day),D:d.day,
      HH:pad(d.hour),H:d.hour,mm:pad(d.minute),m:d.minute,ss:pad(d.second),s:d.second,
      dddd:'星期'+'日一二三四五六'[w%7],e:w%7,d:w%7,E:w,WW:pad(isoWeek(d)),W:isoWeek(d),
      l:dateString(d),Q:Math.ceil(d.month/3)};
    return pattern.replace(/\[[^\]]*\]|YYYY|YY|MM|DD|HH|mm|ss|dddd|WW|[MDHmsWdeElQ]/g,m=>m[0]==='['?m.slice(1,-1):map[m]);
  }
  function shifted(v,n,unit){
    if(!v||n==null||!Number.isFinite(n))return null;
    if(msByUnit.has(unit))return fromTime(v.time+Math.trunc(msByUnit.get(unit)*n))?.iso??null;
    if(n!==Math.trunc(n))warning('DATE_FRACTION','按日及以上单位偏移时只取整数部分');
    n=Math.trunc(n);
    if(Math.abs(n)>4e6)return null;
    let d;
    if(monthByUnit.has(unit))d=shiftMonths(v.parts,monthByUnit.get(unit)*n);
    else if(unit==='weeks'||unit==='days')d=parts(wall(v.parts)+n*DAY*(unit==='weeks'?7:1));
    else throw new FormulaError('DATE_UNIT','不支持的日期单位');
    if(!(d.year>=100&&d.year<=9999))return null;
    return fromTime(fromLocal(d),v.dayOnly)?.iso??null;
  }
  function difference(a,b,unit){
    if(!a||!b)return null;
    const diff=a.time-b.time;
    if(msByUnit.has(unit))return Math.trunc(diff/msByUnit.get(unit))||0;
    if(unit==='days'||unit==='weeks')return Math.trunc((wall(a.parts)-wall(b.parts))/(DAY*(unit==='weeks'?7:1)))||0;
    if(!monthByUnit.has(unit))throw new FormulaError('DATE_UNIT','不支持的日期单位');
    const end=diff>=0?a.parts:b.parts,start=diff>=0?b.parts:a.parts;
    let n=(end.year-start.year)*12+end.month-start.month;
    if(n&&wall(shiftMonths(start,n))>wall(end))n--;
    return Math.trunc(n/monthByUnit.get(unit))*(diff<0?-1:1)||0;
  }
  function piece(name,d){
    if(!d)return null;
    switch(name){
      case 'day':return weekday(d.parts);
      case 'date':return d.parts.day;
      case 'week':return isoWeek(d.parts);
      case 'year':case 'month':case 'hour':case 'minute':return d.parts[name];
    }
    return null;
  }
  return {parse,now,format,shifted,difference,piece};
}
