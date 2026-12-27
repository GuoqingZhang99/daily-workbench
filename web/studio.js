import {quickBar,sourceMode} from './home-modes.js';
import {openTheme} from './workbench-theme.js';
import {menuButton,syncRailSwitches} from './layout-navigation.js';
import {h,I,btn,week,fmt,shift,monday,active,projectInfo,stamp,names,sectionNames} from './ui.js';
import {hasFolioPack} from './folio.js';
import {art} from './desk-icons.js';

export function projectTone(p){
  const k=p?.id||'';
  return ('abcdef'.includes(k[0])?parseInt(k[0],16):parseInt(k.slice(-3),16)||0)%6;
}
const category=k=>['mint','sun','iris','lake','rose','indigo'][k%6];
export function projectIcon(s,p){
  const pos=s.byKind.project.findIndex(x=>x.id===p.id);
  const idx=pos<0?projectTone(p):pos;
  return `<span class="sd-file sd-${category(idx)}">${art(['folder','mountain','bolt','book','flag','chart'][idx%6],19)}</span>`
}
export function rail(s,selected,offline,route,sections){
  const current=selected==='record'?'database':selected;
  const nav=(name,icon,count)=>{
    const here=current===name;
    return `<a class="nav ${here?'here':''}" href="#${name}" ${here?'aria-current="page"':''} title="${h(sections[name])}">${art(icon)}<span>${h(sections[name])}</span>${count?'<em>'+count+'</em>':''}</a>`
  };
  return `<div class="scrim" data-do="nav"></div>
  <nav id="rail" aria-label="工作区">
    <a href="#home" class="brand" aria-label="日常工作台"><i class="td-logo">${art('supervise',19)}</i><span>日常工作台</span></a>
    <div class="sd-rail-add">${btn('create','<span>快速记录</span>','plus','primary global-add','task','aria-label="快速记录" title="快速记录"')}
      <button type="button" class="sd-rail-edit" data-rail-edit aria-label="编辑导航">${art('pencil',16)}<span>编辑导航</span></button>
    </div>
    <div class="sd-links">
      <div class="nav-caption">工作</div>
      ${nav('home','home')+nav('tasks','jobs',s.byKind.task.filter(active).length)+nav('calendar','calendar')+nav('projects','folder')+nav('goals','goal')}
      <div class="nav-caption">收集与回顾</div>
      ${nav('records','records')+nav('feedback','feedback',s.byKind.feedback.filter(active).length)+nav('review','review')}
      <div class="nav-caption">全景与资料</div>
      ${nav('folio','layout')+nav('domains','life')+nav('monitor','monitor')+nav('periods','today')+nav('database','database')+nav('rules','rules')}
      <div class="grow"></div>
      <div class="sd-tail">${nav('trash','repeat')}${nav('settings','settings')}</div>
    </div>
    <div class="sd-footer">
      <div class="local"><i class="sd-connection ${offline?'offline':''}"></i><span>${s.demo?'试用排版 · 虚构数据':'个人库 · 本机保存'}</span>${art('lock',14)}</div>
    </div>
  </nav>`;
}
export function bar(s,selected,offline,route,sections){
  const state=offline?'本机连接中断':s.demo?'试用 · 虚构数据':'个人库 · 本机保存';
  return `<div class="topline">
    ${menuButton(sourceMode(s,route))}
    <div class="sd-where"><span class="crumb">${h(sections[selected]||'工作台')}</span>
    <span class="sync ${offline?'bad':''}" role="status" title="${state}"><b></b>${state}</span></div>
    ${quickBar(selected)}
    <div class="grow"></div>
    <button type="button" class="btn search sd-search" data-do="search" aria-label="搜索">${art('search',16)}<span>搜索任务、项目或资料</span><kbd>Ctrl K</kbd></button>
    <div class="grow"></div>
    <div class="sd-tools">${s.demo?'<span class="demo-label">示例</span>':''}
      <a class="btn sd-settings" href="#settings" aria-label="设置与数据" title="设置与数据 · Google 日历和本机 Ollama">${art('settings',17)}<span>设置</span></a>
      ${btn('chat',art('sparkles',17)+'<span>工作台助手</span>'+(s.pending.length?'<i>'+s.pending.length+'</i>':''),'','assistant-button','','aria-label="工作台助手" title="工作台助手"')}
    </div></div>`
}
export function dateStrip(s,d,day){
  const start=monday(d);
  return `<div class="sd-week" aria-label="本周计划"><div class="sd-days">
    ${Array.from({length:7},(_,i)=>shift(start,i)).map((date,i)=>{
      const c=s.commitments.filter(x=>x.unit==='day'&&x.active&&x.first===date).length,slots=s.activeSlots.filter(x=>x.day===date).length;
      return `<button type="button" class="sd-day ${d===date?'selected':''} ${s.today===date?'real':''}" data-do="date" data-id="${date}" aria-pressed="${d===date}" title="${date} · ${c} 项日计划 · ${slots} 个时段">
        <small>${week(date)}</small><strong>${+date.slice(-2)}</strong><span>${c?'<i></i>':''}${slots?'<i></i>':''}</span>
      </button>`
    }).join('')}
  </div></div>`
}
export function panorama(s,v,f,stats,{dateNav,newBtn}){
  const today=f.d===s.today,day=f.d;
  const when=new Intl.DateTimeFormat('zh-CN',{timeZone:s.zone,hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date());
  const time=Number(when.slice(0,2));
  const period=time<5?'夜深了':time<11?'早上好':time<14?'中午好':time<18?'下午好':'晚上好';
  const title=today?period:fmt(day)+'的安排';
  const status=f.open.length?'还有 '+f.open.length+' 件事待办':f.done.length?'今天的待办已完成':'从一件事开始';
  const caption=day.slice(0,4)+' 年 '+fmt(day)+' · 星期'+week(day).slice(-1);
  return `<header class="sd-horizon">
    <div class="sd-greeting">
      <p>${art('calendar',15)}${caption}</p>
      <h1 aria-label="${today?'今天':h(fmt(day))}">${h(title)}</h1>
      <div class="sd-status">${h(status)}${f.done.length?' · 完成 '+f.done.length+' 件':''}${f.late.length?' · '+f.late.length+' 件逾期':''}</div>
    </div>
    <div class="sd-cover-tools">
      <button type="button" data-do="layout" aria-label="自定义首页" title="自定义首页">${art('settings',16)}<span>布局</span></button>
      <button type="button" data-do="appearance" aria-label="外观" title="外观">${art('theme',16)}</button>
    </div>
  </header>
  <div class="sd-summary-strip">
    ${stats}
    <div class="sd-day-controls">${dateNav(today,'home')}${newBtn('task','添加任务')}</div>
  </div>`;
}
export function projectTile(s,p,small=false){
  const {list,done,fact,next,changed,planned}=projectInfo(s,p);
  const idx=Math.max(0,s.byKind.project.findIndex(t=>t.id===p.id));
  const tone=category(idx),percent=list.length?Math.round(done/list.length*100):0;
  const future=list.filter(active).filter(t=>t.id!==p.details.nextId).sort((a,b)=>b.priority-a.priority);
  const milestones=p.details.milestones||[];
  const hit=milestones.filter(t=>t.completed).length;
  const issue=p.due&&p.due<s.today&&active(p);
  const need=changed||!fact;
  return `<article class="sd-project sd-${tone} ${small?'compact':''}">
    <a class="project-card ${small?'compact':''}" href="#item/${p.id}">
      <div class="sd-project-title">${projectIcon(s,p)}<div><strong>${h(p.title)}</strong>
        <small>${p.due?(issue?'已逾期 · ':'')+fmt(p.due)+' 到期':h(names[p.state])}${milestones.length?' · 里程碑 '+hit+'/'+milestones.length:''}</small></div></div>
      <p class="sd-project-result">${h(fact?.result||p.details.criterion||'还没有更新进展')}</p>
      <div class="sd-meter"><span style="--percent:${percent}%"></span></div>
      <div class="sd-metrics"><strong>${list.length?percent+'%':'未拆分'}</strong><span>${done} / ${list.length} 项${!small&&planned?' · 预定 '+planned+' 项':''}</span></div>
      <div class="sd-next">${art('arrow',15)}<span>${h(next||'待指定下一步')}</span></div>
      <div class="sd-proof">${fact?h(stamp(fact.confirmed,s.zone))+' · '+h(fact.evidence):'尚未确认进展'}${changed?' · 需复查':''}</div>
    </a>
    <div class="sd-project-actions">
      ${active(p)?btn('progress','更新进展','edit','text',p.id)+btn('nextstep','下一步','arrow','text',p.id):''}
      <button type="button" class="icon" title="快速查看项目" aria-label="查看项目 ${h(p.title)}" data-do="peek" data-id="${p.id}">${art('peek',16)}</button>
    </div>
    ${!small?`<details class="sd-items"><summary>项目任务 · ${future.length+Number(!!p.details.nextId)} 项未完成</summary>${list.filter(active).map(x=>`<div class="sd-step"><button type="button" data-do="toggle" data-id="${x.id}" aria-label="在项目内完成 ${h(x.title)}">${art('circle',16)}</button><a href="#item/${x.id}">${h(x.title)}</a><small>${x.due?fmt(x.due):''}</small></div>`).join('')}${active(p)?btn('create','添加关联任务','plus','text','task','data-parent="'+p.id+'"'):''}</details>`:''}
  </article>`;
}
export function projectShelf(s,projects,newBtn){
  const ordered=[...projects].map(p=>({p,info:projectInfo(s,p)}));
  return `<div class="sd-shelf">${ordered.slice(0,4).map(({p,info},i)=>{
    const count=info.list.length,percent=count?Math.round(info.done/count*100):0;
    return `<div class="sd-glance sd-${category(i)}">
      <button type="button" data-do="peek" data-id="${p.id}" title="${h(p.title)} · ${h(info.next||'下一步待定')}">
        ${projectIcon(s,p)}<div><b>${h(p.title)}</b><small>${h(info.next||info.fact?.result||'待补进展')}</small></div>
        <strong>${count?percent+'%':'—'}</strong>
      </button><div class="sd-meter"><span style="--percent:${percent}%"></span></div>
    </div>`;
  }).join('')||newBtn('project','创建第一个项目') }</div>`;
}

const appearanceKey=s=>'desk:'+s.workspace+':appearance';
const temporaryLooks=new Map();
function settings(s){
  if(temporaryLooks.has(s.workspace))return temporaryLooks.get(s.workspace);
  try{return JSON.parse(localStorage.getItem(appearanceKey(s))||'{}')||{}}catch{return {}}
}
export function syncLook(s){
  const theme=settings(s);
  document.documentElement.dataset.cover=theme.cover||'lake';
  document.documentElement.dataset.density=theme.density||'regular';
  document.body.classList.toggle('rail-mini',theme.rail==='mini'||!theme.rail&&matchMedia('(min-width:951px) and (max-width:1120px)').matches);
  syncRailSwitches();
}
function storeLook(s,patch){
  const next={...settings(s),...patch};
  try{localStorage.setItem(appearanceKey(s),JSON.stringify(next));temporaryLooks.delete(s.workspace)}
  catch{temporaryLooks.set(s.workspace,next)}
  syncLook(s);return !temporaryLooks.has(s.workspace);
}
export function toggleNav(app){
  if(matchMedia('(max-width:950px)').matches){
    document.body.classList.toggle('nav-open');
    syncRailSwitches();
  }
  else storeLook(app.s,{rail:document.body.classList.contains('rail-mini')?'full':'mini'});
}
export function appearanceSettings(s){
  return {
    render(container){
      const theme={cover:'lake',density:'regular',rail:document.body.classList.contains('rail-mini')?'mini':'full',...settings(s)};
      const row=(key,name,options)=>`<div role="group" aria-label="${name}"><span>${name}</span>${options.map(([id,label])=>
        `<button type="button" aria-pressed="${theme[key]===id}" data-look="${key}" data-choice="${id}">${label}</button>`).join('')}</div>`;
      container.innerHTML=row('cover','首页封面',[['lake','山湖'],['plain','简洁']])+
        row('density','信息密度',[['regular','舒展'],['compact','紧凑']])+
        row('rail','侧栏',[['full','完整导航'],['mini','仅图标']]);
    },
    change(key,id){return storeLook(s,{[key]:id})}
  };
}
export function look(){
  openTheme(document.activeElement,true);
}
const destinations=[
  ['home','今天','home'],['tasks','任务与看板','jobs'],['calendar/planner','周排期','calendar'],['projects','项目','folder'],['goals','目标规划','goal'],
  ['records/cards','卡片工作区','records'],['records','阅读与记录','book'],['feedback','反馈','feedback'],['review','复盘','review'],
  ['assistant','工作台助手','sparkles'],['settings',sectionNames.settings,'settings'],
  ['settings/google','连接 Google 日历','calendar'],['settings/ollama','设置本机 AI · Ollama','sparkles'],
  ['folio',sectionNames.folio,'layout'],['database',sectionNames.database,'database'],['domains',sectionNames.domains,'life'],
  ['monitor',sectionNames.monitor,'monitor'],['periods',sectionNames.periods,'today'],['rules',sectionNames.rules,'rules'],
  ['trash',sectionNames.trash,'repeat']
];
export async function palette(app){
  const s=app.s,v=app.v;
  const kinds={project:'项目',task:'任务',book:'阅读',goal:'目标',plan:'规划',feedback:'反馈',note:'笔记',life:'生活'};
  const base=s.items.filter(t=>!t.details.private&&!t.details.trashedAt).map(t=>({
    link:'item/'+t.id,key:[t.title,t.details.phase,t.details.summary].join(' ').toLowerCase(),title:t.title,group:kinds[t.kind],icon:t.kind==='task'?'circle':t.kind==='project'?'folder':'note',archived:t.archived
  }));
  let dbs=[],extra=[],activeIndex=0;
  app.editor.show('搜索与跳转',`<div class="sd-cmd">
    <label>${art('search')}<input type="search" name="query" placeholder="搜索标题、资料库或输入一个动作" autocomplete="off" aria-label="查找任务、项目、笔记或反馈"></label>
    <div id="results" class="sd-cmd-list"></div>
    <div class="sd-cmd-help"><kbd>↑</kbd><kbd>↓</kbd> 切换 <kbd>Enter</kbd> 打开 <kbd>Esc</kbd> 关闭</div></div>`);
  const root=document.querySelector('.sd-cmd'),q=root.querySelector('input'),list=root.querySelector('#results');
  const pages=destinations.map(([link,title,icon])=>({link,title,icon,group:'工作区',key:title.toLowerCase()}));
  const quick=[['task','新建任务','jobs'],['project','新建项目','folder'],['note','写笔记','pencil'],['feedback','收集反馈','feedback']].map(([kind,title,icon])=>({kind,title,key:title,icon,group:'动作'}));
  const select=n=>{
    const nodes=list.querySelectorAll('[data-cmd]');
    if(!nodes.length)return;
    activeIndex=(n+nodes.length)%nodes.length;
    nodes.forEach((node,i)=>node.classList.toggle('sd-picked',i===activeIndex));
    nodes[activeIndex].scrollIntoView({block:'nearest'});
  };
  function render(){
    const input=q.value.trim().toLowerCase();
    const collect=(section,rows,n=30)=>{
      const matches=rows.filter(r=>!input||r.key.includes(input)).slice(0,n);
      return matches.length?`<small class="sd-cmd-heading">${h(section)}</small>`+matches.map(r=>{
        const body=art(r.icon,16)+'<span>'+h(r.title)+'</span><small>'+h(r.group)+(r.archived?' · 已归档':'')+'</small>';
        return r.kind?`<button type="button" data-cmd data-do="create" data-id="${r.kind}">${body}</button>`:`<a data-cmd href="#${h(r.link)}">${body}</a>`;
      }).join(''):'';
    };
    list.innerHTML=collect('快速操作',quick)+(input?collect('匹配记录',base)+collect('领域资料',extra)+collect('页面与资料库',[...pages,...dbs]):collect('最近记录',base.filter(r=>!r.archived),5)+collect('常用页面',pages,22))||'<p class="empty">无匹配结果</p>';
    list.scrollTop=0;
    select(0);
  }
  q.oninput=render;q.onkeydown=e=>{
    if(e.isComposing)return;
    if(['ArrowDown','ArrowUp','Enter'].includes(e.key)){
      e.preventDefault();
      if(e.key==='Enter')list.querySelector('.sd-picked')?.click();
      else select(activeIndex+(e.key==='ArrowDown'?1:-1));
    }
  };
  render();q.focus();
  try{
    if(!await hasFolioPack(app)||!root.isConnected||app.s.workspace!==s.workspace)return;
    const [catalog,data]=v.folio?.schema?[v.folio,v.folio]:await Promise.all([app.api('/folio/schema'),app.api('/folio')]);
    if(!root.isConnected||app.s.workspace!==s.workspace)return;
    dbs=Object.values(catalog.schema).map(b=>({link:'database/'+b.id,title:b.name,key:(b.name+' '+b.properties.map(p=>p.name).join(' ')).toLowerCase(),group:'资料库',icon:'database'}));
    extra=Object.values(data.rows).flat().filter(t=>!s.map.has(t.id)).map(t=>({link:'record/'+t.id,title:t.title,key:t.title.toLowerCase(),group:catalog.schema[t.db].name,icon:'note'}));
    if(q.value)render();
  }catch{ /* desk search remains available during a service restart */ }
}
