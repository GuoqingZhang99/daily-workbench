/**
 * Server-side only. Google Calendar v3 read adapter. No database, browser session,
 * new consent, persistent token cache, calendar edits or upstream API error text.
 * Reference and data contract in README.md. All query intervals are [start,end).
 */
import {createHash} from 'node:crypto';

const DAY=86400000, MIN=60000;
const SOURCE='Google 日历', BUSY=SOURCE+' · 已占用';
const ERRORS={
  CALENDAR_CONFIG:'Google 日历未配置只读连接。',
  CALENDAR_RANGE:'请选择有效时区和不超过 366 天的日期范围。',
  CALENDAR_AUTH:'无法使用现有授权读取 Google 日历。',
  CALENDAR_LIMIT:'Google 日历请求过多或返回范围过大。',
  CALENDAR_UPSTREAM:'Google 日历请求未完成。',
  CALENDAR_FORMAT:'Google 日历返回的日期或数据格式无效。'
};
function fail(code='CALENDAR_FORMAT'){
  throw Object.assign(new Error(ERRORS[code]),{code});
}
const iso=stamp=>new Date(stamp).toISOString().slice(0,10);
function validDate(s){
  if(typeof s!=='string'||!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(s))return false;
  const stamp=Date.parse(s+'T00:00:00Z');
  return Number.isFinite(stamp)&&iso(stamp)===s;
}
const pretty=mins=>String(Math.floor(mins/60)).padStart(2,'0')+':'+String(mins%60).padStart(2,'0');
const identifier=key=>'gc-'+createHash('sha256').update(key).digest('hex').slice(0,24);

// UTC stamps projected onto the local clock. The offset is read at each instant,
// not reused across days. Google may give a named zone without an explicit offset.
function zoneClock(timeZone,code='CALENDAR_FORMAT'){
  if(typeof timeZone!=='string'||!timeZone||timeZone.length>100||/^[+-]/.test(timeZone))fail(code);
  let formatter;
  try{
    formatter=new Intl.DateTimeFormat('en-GB',{
      timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',
      second:'2-digit',hourCycle:'h23',calendar:'gregory',numberingSystem:'latn'
    });
  }catch{fail(code);}
  function local(stamp){
    const fields={};
    for(const {type,value} of formatter.formatToParts(stamp))if(type!=='literal')fields[type]=Number(value);
    return Date.UTC(fields.year,fields.month-1,fields.day,fields.hour,fields.minute,fields.second)
      +((stamp%1000)+1000)%1000;
  }
  // Early occurrence for ambiguous local timestamps. No guesses for nonexistent
  // clock readings. Timestamps with an offset never use this conversion.
  function instant(wall){
    const options=new Set([wall-DAY,wall,wall+DAY].map(n=>wall-(local(n)-n)));
    const stamps=[...options].filter(n=>local(n)===wall);
    return stamps.length?Math.min(...stamps):fail();
  }
  function midnight(day){
    // Find the first valid instant even when the spring gap starts at 00:00.
    const wall=Date.parse(day+'T00:00:00Z');
    let low=wall-DAY,high=wall+DAY;
    while(high-low>1){
      const mid=Math.floor((high+low)/2);
      if(local(mid)<wall)low=mid;else high=mid;
    }
    return high;
  }
  return {local,instant,midnight};
}
function windowFor({start,end,timeZone}){
  if(!validDate(start)||!validDate(end)||end<=start||Date.parse(end)-Date.parse(start)>366*DAY)fail('CALENDAR_RANGE');
  const zone=zoneClock(timeZone,'CALENDAR_RANGE');
  const lo=zone.midnight(start),hi=zone.midnight(end);
  if(lo>=hi)fail('CALENDAR_RANGE');
  return {start,end,timeZone,zone,lo,hi};
}
function instantOf(point){
  const raw=point?.dateTime;
  if(typeof raw!=='string')fail();
  const m=/^(\d{4}-\d\d-\d\d)T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.\d{1,9})?)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?$/i.exec(raw);
  if(!m||!validDate(m[1]))fail();
  const stamp=Date.parse(m[5]?raw:raw+'Z');
  if(!Number.isFinite(stamp))fail();
  return m[5]?stamp:zoneClock(point.timeZone).instant(stamp);
}

function projectDay(zone,from,to,wallStart,wallEnd,append){
  const offset=wallStart-from;
  if(wallEnd-to>=offset)return append(wallStart,wallEnd);
  // On a fall-back day the same clock minute can occur twice.
  // Keep the union of the two intervals, including disjoint parts.
  let low=from,high=to-1;
  while(high-low>1){
    const mid=Math.floor((low+high)/2);
    if(zone.local(mid)-mid===offset)low=mid;else high=mid;
  }
  const split=zone.local(high),edge=high+offset;
  // A gap smaller than the display resolution may vanish after rounding.
  if(Math.floor(wallStart/MIN)>Math.ceil(wallEnd/MIN)){append(split,wallEnd);append(wallStart,edge);}
  else append(Math.min(wallStart,split),Math.max(wallEnd,edge));
}

function normalize(items,range,hideTitles){
  if(!Array.isArray(items))fail();
  if(items.length>25000)fail('CALENDAR_LIMIT');
  const {start,end,timeZone,zone,lo,hi}=range;
  const events=[],seen=new Set();
  // Reuse the same local midnight across overlapping events in this read.
  const boundaries=new Map();
  function midnight(day){
    if(!boundaries.has(day)){
      const instant=zone.midnight(iso(day));
      boundaries.set(day,{instant,before:zone.local(instant-1)+1,after:zone.local(instant)});
    }
    return boundaries.get(day);
  }
  for(const event of items){
    if(!event||typeof event!=='object')fail();
    if(event.status==='cancelled'||event.attendees?.some?.(a=>a?.self&&a.responseStatus==='declined'))continue;
    const busy=event.transparency!=='transparent';
    const summary=!hideTitles&&typeof event.summary==='string'?event.summary.trim().slice(0,512):'';
    const title=summary||(busy?BUSY:SOURCE+' · 空闲');
    const a=event.start,b=event.end;
    if(!a||!b)fail();
    const allDay=!!(a.date||b.date);
    if(allDay&&(!validDate(a.date)||!validDate(b.date)||a.dateTime||b.dateTime))fail();
    const rawStart=allDay?Date.parse(a.date):instantOf(a);
    const rawEnd=allDay?Date.parse(b.date):instantOf(b);
    if(rawEnd<=rawStart)fail();
    const key=JSON.stringify([event.id??'',rawStart,rawEnd,event.id?'':title]);
    if(seen.has(key))continue;
    seen.add(key);
    const eventKey=identifier(key);
    function append(wallStart,wallEnd){
      // Work in wall minutes for display. The end of each daily slice stays
      // exclusive. Round outwards so a partial minute still reserves time.
      for(let day=Math.floor(wallStart/DAY)*DAY;day<wallEnd;day+=DAY){
        const date=iso(day);
        if(date<start||date>=end)continue;
        const startMinute=Math.floor(Math.max(0,wallStart-day)/MIN);
        const endMinute=Math.ceil(Math.min(DAY,wallEnd-day)/MIN);
        if(endMinute<=startMinute)continue;
        if(events.length>=50000)fail('CALENDAR_LIMIT');
        events.push({id:eventKey+'-'+date+'-'+startMinute,title,date,start:pretty(startMinute),end:pretty(endMinute),
          allDay,busy,readOnly:true,source:SOURCE});
      }
    }
    if(allDay){
      // All-day dates carry no zone offset. Never parse them as local instants.
      append(Math.max(rawStart,Date.parse(start)),Math.min(rawEnd,Date.parse(end)));
      continue;
    }
    const first=Math.max(rawStart,lo),last=Math.min(rawEnd,hi);
    if(first>=last)continue;
    // Clip to local dates before handling repeated clock minutes. Offsets
    // at the endpoints of a long event can hide intervening transitions.
    const startWall=zone.local(first),endWall=zone.local(last-1)+1;
    const firstDay=Math.floor(startWall/DAY)*DAY,lastDay=Math.floor((endWall-1)/DAY)*DAY;
    let from=first,wallStart=startWall;
    for(let day=firstDay;day<=lastDay;day+=DAY){
      const boundary=day===lastDay?null:midnight(day+DAY);
      const to=boundary?.instant??last,wallEnd=boundary?.before??endWall;
      if(from<to)projectDay(zone,from,to,wallStart,wallEnd,append);
      if(boundary){from=to;wallStart=boundary.after}
    }
  }
  events.sort((x,y)=>x.date.localeCompare(y.date)||x.start.localeCompare(y.start)||x.end.localeCompare(y.end)||x.id.localeCompare(y.id));
  return {start,end,timeZone,events};
}

export function normalizeGoogleEvents({items,start,end,timeZone,hideTitles=false}={}){
  return normalize(items,windowFor({start,end,timeZone}),hideTitles);
}
export function normalizeBusy({busy,start,end,timeZone}={}){
  if(!Array.isArray(busy))fail();
  const items=busy.map(t=>({start:{dateTime:t?.start},end:{dateTime:t?.end}}));
  return normalizeGoogleEvents({items,start,end,timeZone,hideTitles:true});
}

const nonblank=s=>typeof s==='string'&&s.trim().length>0;
const canRefresh=env=>[env.GOOGLE_CALENDAR_CLIENT_ID,env.GOOGLE_CALENDAR_CLIENT_SECRET,env.GOOGLE_CALENDAR_REFRESH_TOKEN].every(nonblank);
export function googleCalendarConfigured(env=process.env){
  return nonblank(env.GOOGLE_CALENDAR_ACCESS_TOKEN)||canRefresh(env);
}
async function request(fetchImpl,url,opts){
  let res;
  try{
    res=await fetchImpl(url,{...opts,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000)});
  }catch{fail('CALENDAR_UPSTREAM');}
  if(!res||typeof res.status!=='number')fail('CALENDAR_UPSTREAM');
  if(!res.ok){
    if(res.status===429)fail('CALENDAR_LIMIT');
    if([401,403].includes(res.status)||opts.method==='POST'&&res.status===400)fail('CALENDAR_AUTH');
    fail('CALENDAR_UPSTREAM');
  }
  try{
    const data=await res.json();
    if(data&&typeof data==='object'&&!Array.isArray(data))return data;
  }catch{/* Never return an upstream exception containing credentials or event text. */}
  fail();
}
async function refreshed(env,fetchImpl){
  const body=new URLSearchParams({
    client_id:env.GOOGLE_CALENDAR_CLIENT_ID,
    client_secret:env.GOOGLE_CALENDAR_CLIENT_SECRET,
    refresh_token:env.GOOGLE_CALENDAR_REFRESH_TOKEN,grant_type:'refresh_token'
  });
  const data=await request(fetchImpl,'https://oauth2.googleapis.com/token',{
    method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body
  });
  if(!nonblank(data.access_token))fail('CALENDAR_AUTH');
  return data.access_token;
}

export async function readGoogleCalendar({
  start,end,timeZone,calendarId='primary',env=process.env,accessToken=env.GOOGLE_CALENDAR_ACCESS_TOKEN,
  hideTitles=false,fetchImpl=globalThis.fetch
}={}){
  const range=windowFor({start,end,timeZone});
  if(typeof calendarId!=='string'||!calendarId.trim()||calendarId.length>512||
      /[\s\/\\\u0000-\u001f]/.test(calendarId)||calendarId==='.'||calendarId==='..')fail('CALENDAR_CONFIG');
  const url=new URL(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`);
  url.search=new URLSearchParams({
    singleEvents:'true',orderBy:'startTime',showDeleted:'false',timeZone,maxResults:'1000',
    timeMin:new Date(range.lo).toISOString(),timeMax:new Date(range.hi).toISOString(),
    fields:'nextPageToken,items(id,status,start,end,transparency,attendees(self,responseStatus)'+(hideTitles?'':',summary')+')'
  });
  let token=accessToken,usedRefresh=false;
  if(!nonblank(token)){
    if(!canRefresh(env))fail('CALENDAR_CONFIG');
    token=await refreshed(env,fetchImpl);
    usedRefresh=true;
  }
  const items=[],seen=new Set();
  for(let pages=0;pages<25;pages++){
    let data;
    for(;;){
      if(!nonblank(token)||/[\s\u0000-\u001f]/.test(token))fail('CALENDAR_AUTH');
      try{
        data=await request(fetchImpl,url.toString(),{method:'GET',headers:{Authorization:'Bearer '+token}});
        break;
      }catch(e){
        if(e.code!=='CALENDAR_AUTH'||usedRefresh||!canRefresh(env))throw e;
        token=await refreshed(env,fetchImpl);
        usedRefresh=true;
      }
    }
    if(data.items!==undefined&&!Array.isArray(data.items))fail();
    if(data.items?.length>1000)fail('CALENDAR_LIMIT');
    items.push(...(data.items||[]));
    const next=data.nextPageToken;
    if(next===undefined||next==='')return normalize(items,range,hideTitles);
    if(!nonblank(next)||seen.has(next))fail();
    seen.add(next);url.searchParams.set('pageToken',next);
  }
  fail('CALENDAR_LIMIT');
}
