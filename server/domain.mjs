import { randomUUID, createHash } from 'node:crypto';
export {isWorkout,trainingStatus} from '../web/training-status.js';

export const uid = () => randomUUID();
export const hash = value => createHash('sha256').update(value).digest('hex');
export function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',') + '}';
  return JSON.stringify(value);
}
export class Problem extends Error {
  constructor(message, code=400, data={}) {super(message); this.code=code; this.data=data}
}
export function check(ok,msg,code,data){if(!ok)throw new Problem(msg,code,data)}
export function str(v, max=200, required=false) {
  check(v==null||typeof v==='string','文字字段格式错误');
  const s=(v??'').trim();
  check(s.length<=max && !s.includes('\0'),'输入超长或包含空字符');
  if(required)check(s,'请填写必填内容');
  return s;
}
export function int(v,min=0,max=1e6){
  const n=typeof v==='string'&&/^\d+$/.test(v)?Number(v):v;
  check(Number.isSafeInteger(n)&&n>=min&&n<=max,'数值应为 '+min+' 到 '+max+' 的整数');return n;
}
export function day(v) {
  check(typeof v==='string'&&/^(19|20|21)\d\d-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v,'日期无效');return v;
}
export const offset=(s,n)=>new Date(Date.parse(day(s))+n*86400000).toISOString().slice(0,10);
export const monday=s=>offset(s,-((new Date(day(s)).getUTCDay()+6)%7));
export function range(unit, at){
  day(at);check(['day','week','month'].includes(unit),'无效周期');
  if(unit==='day')return {unit,first:at,last:at};
  if(unit==='week')return {unit,first:monday(at),last:offset(monday(at),6)};
  const first=at.slice(0,8)+'01';
  const next=offset(first,32).slice(0,8)+'01';
  return {unit,first,last:offset(next,-1)};
}
export function localDay(stamp,zone){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(stamp)).map(p=>[p.type,p.value]));
  return parts.year+'-'+parts.month+'-'+parts.day;
}
export function clockMinutes(s){
  check(typeof s==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s),'时间应为 00:00 至 23:59');
  return Number(s.slice(0,2))*60+Number(s.slice(3));
}
export const labels={goal:'目标',plan:'规划',project:'项目',task:'任务',book:'阅读',note:'笔记',life:'生活',feedback:'反馈'};
export const stateLabel={open:'待办',doing:'进行中',waiting:'等待',done:'完成',cancelled:'取消',planned:'筹备',active:'进行中',paused:'暂停',reading:'在读',unread:'想读',saved:'已记录',inbox:'待处理',following:'跟进中',verify:'待验证',closed:'已关闭'};
const general=['active','planned','paused','done','cancelled'];
export const states={goal:general,plan:general,project:general,task:['open','doing','waiting','done','cancelled'],feedback:['inbox','following','verify','closed'],book:['unread','reading','done','paused'],note:['saved'],life:['saved']};
const detailKeys={
  goal:['criterion','estimate'],plan:['criterion','estimate'],
  project:['criterion','estimate','phase','nextText','nextId','progressId','checkOn','quadrant'],
  task:['estimate','owner','quadrant','resultRequired','followUp'],feedback:['from','decision','checkOn','received','private','shareable'],
  book:['author','pages','position','unit'],note:['source','on','excerpt'],
  life:['on','category','trainingMinutes','trainingStatus']
};
const byParent={plan:'goal',project:'plan',task:'project'};
export const permittedParent=k=>byParent[k];
export const isOpen=x=>!x.archived&&!['cancelled','done','closed'].includes(x.state);
export const editableBody=x=>['note','life','book'].includes(x.kind);
function noteExcerpt(value){
  check(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===5,'摘录来源格式错误');
  const {book,position,start,end,hash}=value;
  check(typeof book==='string'&&/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(book),'摘录书籍标识无效');
  check(typeof hash==='string'&&/^[\da-f]{64}$/.test(hash),'请先保存书籍正文再摘录');
  check(Number.isSafeInteger(position)&&position>=0&&position<=1e7,'摘录位置应为非负整数');
  check(Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>=0&&start<end&&end<=1024*1024,'摘录选区无效');
  return {book,position,start,end,hash};
}
export function validateDetails(kind,o,create=false,role='manual'){
  check(o&&typeof o==='object'&&!Array.isArray(o),'详情格式错误');
  const allowed=new Set(['summary',...detailKeys[kind]]);
  const out={};
  for(const [k,v] of Object.entries(o)){
    check(allowed.has(k)&&!['progressId','nextId','nextText'].includes(k),'请通过专用操作修改此字段');
    if(k==='excerpt'){
      check(create&&role==='manual','仅可在本人新建笔记时记录摘录来源',403);
      out.excerpt=noteExcerpt(v);
    }
    else if(k==='resultRequired'||k==='followUp'){
      check(k!=='resultRequired'||role==='manual','是否需要成果须由本人设置',403);
      check(typeof v==='boolean','任务成果与跟进标记应为开关');
      out[k]=v;
    }
    else if(k==='trainingMinutes')out[k]=int(v,1,1440);
    else if(k==='trainingStatus'){
      check(v==='planned'||v==='completed','训练状态应为计划或已练');
      out[k]=v;
    }
    else if(['pages','position','estimate'].includes(k))out[k]=int(v,0,1e7);
    else if(['checkOn','received','on'].includes(k))out[k]=v?day(v):null;
    else if(k==='private'){check(role==='manual'&&typeof v==='boolean','只有本人能设置反馈可见性');out[k]=v}
    else if(k==='decision'){check(['','accepted','partial','defer','declined'].includes(v),'无效处置结果');out[k]=v}
    else if(k==='quadrant'){check(['','重要紧急','重要不紧急','紧急不重要','不紧急不重要'].includes(v),'四象限取值无效');out[k]=v}
    else out[k]=str(v,k==='summary'?8000:600);
  }
  if(create&&kind==='feedback')out.private=out.private??true;
  return out;
}
export function validateItem(item) {
  check(Object.hasOwn(states,item.kind),'无效对象类型');
  const {kind,state,details:d}=item;
  check(states[kind].includes(state),'不支持此状态');
  if(item.start)day(item.start);if(item.due)day(item.due);
  check(!item.start||!item.due||item.start<=item.due,'开始日期不能晚于期限');
  if(kind==='life'&&d.trainingMinutes!=null)day(d.on);
  check(kind!=='book'||!d.pages||!d.position||d.position<=d.pages,'阅读位置超过总量');
  if(kind==='feedback'&&state==='closed')check(d.decision,'请先填写反馈的处置结果');
}
export function version(row,expected){
  check(row.rev===expected,'另一处已经更新了这条记录，请查看新内容后再提交。',409,{id:row.id,rev:row.rev});
}
export function itemRow(row){return row?{...row,details:JSON.parse(row.details),archived:Boolean(row.archived)}:null}
export const listOf=(v,max=100)=>{check(Array.isArray(v)&&v.length<=max,'数量或列表格式无效');return v};
export const identical=(a,b)=>canonical(a)===canonical(b);
