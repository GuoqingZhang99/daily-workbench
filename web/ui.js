import {stageLabel,stages} from './task-state.js';
import {workspaceProfile as profile} from './workspace-profile.js';
const icons={
layout:'M3 4h7v7H3zM14 4h7v4h-7zM3 15h7v5H3zM14 12h7v8h-7z',
grip:'M9 5h.4M9 12h.4M9 19h.4M15 5h.4M15 12h.4M15 19h.4',
flag:'M5 21V4c5-4 9 4 15 0v10c-6 4-10-4-15 0',
peek:'M4 4h16v16H4zM14 4v16M7 8h3M7 12h3',
expand:'M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5',
down:'m6 9 6 6 6-6',
stack:'m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5',
bars:'M3 21V3m0 18h18M8 17V9m5 8V5m5 12v-5',
saved:'M6 4h12v17l-6-4-6 4z',
back:'M9 4 3 10l6 6M4 10h10a7 7 0 0 1 7 7v2',
drag:'M12 2v20m-3-3 3 3 3-3m0-14-3-3-3 3M2 12h20m-3-3 3 3-3 3M5 9l-3 3 3 3',
home:'M3 10 12 3l9 7v10H3z M9 20v-7h6v7',
list:'M8 6h13M8 12h13M8 18h13M3 6h.3M3 12h.3M3 18h.3',
calendar:'M3 5h18v16H3zM3 10h18M8 3v4M16 3v4M8 14h2m4 0h2m-8 3h2',
project:'M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM3 10h18',
target:'M21 12a9 9 0 1 1-9-9m4 9a4 4 0 1 1-4-4m0 4 8-8m-3 0v3h4',
book:'M12 6C8 3 5 4 2 4v14c4 0 6-1 10 2 4-3 6-2 10-2V4c-3 0-6-1-10 2v14',
feedback:'M4 4h16v13h-9l-6 4v-4H3V5zM7 9h9M7 13h6',
review:'M4 5h16v16H4zM8 3v4m8-4v4M8 16v-2m4 2v-5m4 5v-3',
ai:'M10 4Q10 12 2 13Q10 13 10 22Q11 13 19 13Q10 12 10 4ZM19 2v6m-3-3h6',
plus:'M12 5v14M5 12h14',right:'m9 6 6 6-6 6',left:'m15 6-6 6 6 6',
close:'M6 6l12 12M6 18 18 6',search:'M18 10a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM16 16l5 5',
arrow:'M4 12h16m-6-6 6 6-6 6',edit:'m4 15 12-12 5 5L9 20H4zM13 6l5 5M14 20h7',
settings:'M3 7h12m4 0h2M3 17h2m4 0h12M15 4h4v6h-4zM5 14h4v6H5z',
check:'m5 12 5 5L20 6',send:'M12 20V4m-7 7 7-7 7 7',menu:'M4 6h16M4 12h16M4 18h16',
clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
work:'M4 4h16v16H4zM9 4v16M15 4v16',circle:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0',
link:'M10 13a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-2 2m2 6a4 4 0 0 0-6 0l-4 4a4 4 0 0 0 6 6l2-2',
lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3',note:'M5 3h10l4 4v14H5zM9 11h6M9 15h4',
play:'m7 4 13 8-13 8z',stop:'M6 6h12v12H6z',arrowup:'M5 19 19 5M7 5h12v12',more:'M5 12h.3m6.7 0h.3m6.7 0h.3'
};
export const I=(n,z=18)=>`<svg aria-hidden="true" width="${z}" height="${z}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[n]||icons.circle}"/></svg>`;
export const h=v=>String(v??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]));
export const btn=(action,label,icon='',cls='',id='',extra='')=>`<button type="button" class="btn ${cls}" data-do="${action}" data-id="${h(id)}" ${extra}>${icon?I(icon):''}${label}</button>`;
export const iconBtn=(action,n,title,id='',cls='')=>btn(action,'',n,'icon '+cls,id,'title="'+h(title)+'" aria-label="'+h(title)+'"');
export const labels={goal:'目标',plan:'规划',project:'项目',task:'任务',book:'阅读',note:'笔记',life:'生活',feedback:'反馈'};
export const kinds={goal:'target',plan:'calendar',project:'project',task:'circle',book:'book',note:'note',life:'home',feedback:'feedback'};
export const names={open:'待办',doing:'进行中',waiting:'等待',done:'已完成',cancelled:'已取消',planned:'筹备',active:'进行中',paused:'暂停',reading:'在读',unread:'想读',saved:'已记录',inbox:'待处理',following:'跟进中',verify:'待验证',closed:'已关闭'};
export const priorities=['未定','低','中','高'];
export const active=x=>x&&!x.archived&&!['done','cancelled','closed'].includes(x.state);
// Closing an editor and leaving its workspace use the same native field
// defaults. Reverting a value must remove the warning as well.
export function editorFieldChanged(field){
  if(!field.name||field.disabled||field.readOnly||field.type==='hidden')return false;
  if(field.type==='checkbox'||field.type==='radio')return field.checked!==field.defaultChecked;
  if(field.type==='select-one'){
    const initial=[...field.options].findIndex(option=>option.defaultSelected);
    return field.selectedIndex!==(initial<0&&field.options.length?0:initial);
  }
  if(field.type==='select-multiple')return [...field.options].some(option=>option.selected!==option.defaultSelected);
  return field.validity?.badInput||('defaultValue' in field&&field.value!==field.defaultValue);
}
export const projectGripHint=manual=>manual?'拖动六点手柄，或用方向键移动项目':'拖动或用方向键预览位置，确认后切换为手动';
export function projectGrip(p,manual=true){
  return `<button type="button" class="project-grip sd-file" data-project-grip="${h(p.id)}" data-drag-grip
    title="${projectGripHint(manual)}" aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight Home End"
    aria-label="拖动排序 · ${h(p.title)}">${I('grip',17)}</button>`;
}
export function projectSortNote(text=''){
  return `<span class="sd-sort-basis" data-project-sort-basis title="${h(text)}">${h(text)}</span>`;
}
export const shift=(date,n)=>new Date(Date.parse(date)+86400000*n).toISOString().slice(0,10);
export const monday=date=>shift(date,-((new Date(date).getUTCDay()+6)%7));
export const weekNames='日一二三四五六';
export const week=d=>'周'+weekNames[new Date(d).getUTCDay()];
export const fmt=d=>d?(+d.slice(5,7))+'月'+(+d.slice(8,10))+'日':'';
export const stamp=(s,z)=>new Date(s).toLocaleString('zh-CN',{timeZone:z,month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
export const pill=(v,tone='')=>`<span class="pill ${tone}">${h(v)}</span>`;
export const status=i=>pill(i.archived?'已归档':i.kind==='task'?stageLabel(i):names[i.state],(['doing','active','reading','following','done'].includes(i.state)?'green':['waiting','paused','verify'].includes(i.state)?'gold':''));
export const ref=(id,t,cls='')=>`<a class="${cls}" href="#item/${h(id)}">${h(t)}</a>`;
export const empty=(label,extra='')=>`<div class="empty">${h(label)}${extra}</div>`;
export const panel=(title,html,head='',cls='')=>`<section class="panel ${cls}"><div class="phead"><h2>${title}</h2>${head}</div>${html}</section>`;
export const meter=(n,d,color='')=>`<div class="meter ${color}"><div style="width:${d?Math.min(100,n/d*100):0}%"></div></div>`;
export const ratio=(n,d)=>d?Math.round(n/d*100)+'%':'—';
export const option=(v,t,sel)=>`<option value="${h(v)}" ${String(v)===String(sel)?'selected':''}>${h(t)}</option>`;
export const mono=(s)=>`<div class="prose">${h(s)}</div>`;
export const titleOf=(s,id)=>s.map.get(id)?.title||'未关联';
export const membership=(s,t,u,d)=>s.commitments.some(c=>c.active&&c.target===t&&c.unit===u&&c.first===(u==='week'?monday(d):d));
export function groupRows(rows,keyFor){
  const groups=new Map();
  for(const row of rows){
    const key=keyFor(row);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(row);
  }
  return groups;
}
export function index(s){
  s.map=new Map(s.items.map(i=>[i.id,i]));s.byKind={};s.children=new Map();
  for(const name of Object.keys(labels))s.byKind[name]=[];
  for(const i of s.items){
    if(!i.archived)s.byKind[i.kind].push(i);
    if(i.parent&&!i.details.trashedAt){if(!s.children.has(i.parent))s.children.set(i.parent,[]);s.children.get(i.parent).push(i)}
  }
  s.busy=s.activities.find(a=>a.kind==='timer'&&!a.end_at);
  s.activeSlots=(s.slots||[]).filter(a=>{
    const t=s.map.get(a.target);return t&&!t.archived&&t.state!=='cancelled'
  });
  s.facts=new Map(s.progress.map(p=>[p.id,p]));
  return s;
}
export function projectInfo(s,p){
  const list=(s.children.get(p.id)||[]).filter(i=>i.kind==='task'&&i.parent===p.id&&
    !i.details?.private&&!i.details?.trashedAt&&i.state!=='cancelled'&&(!i.archived||i.state==='done'));
  const done=list.filter(i=>i.state==='done').length;
  const fact=s.facts.get(p.details.progressId);
  const next=p.details.nextId?titleOf(s,p.details.nextId):p.details.nextText;
  const source=s.map.get(fact?.source),body=s.bodies.find(b=>b.target===fact?.source);
  const changed=!!fact?.source&&(!source||source.archived||source.rev!==fact.source_rev||(body&&body.status!=='ok')||(body?.hash||null)!==fact.source_hash);
  return {list,done,fact,next,changed,planned:p.details.estimate||0};
}
export const stateChoices=i=>i.kind==='task'?Object.keys(stages):i.kind==='book'?['unread','reading','done','paused']:['planned','active','paused','done','cancelled'];
export const relationTitles={related:'关联',supports:'支持',responds:'反馈跟进',depends:'前置'};
export {goalTotals as totals} from './goal-model.js';
export const sectionNames={home:'今天',tasks:'任务',calendar:'计划与日历',projects:'项目',goals:'目标与规划',records:'阅读与笔记',feedback:'反馈',review:'复盘',settings:'设置与数据',assistant:'助手',[profile.route]:profile.title,...profile.labels,periods:'复盘中心',record:'记录详情',trash:'回收站',panorama:'全景工作区',fitness:'健身'};
