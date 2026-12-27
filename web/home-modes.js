import {stageLabel} from './task-state.js';
import {bindDeskDrag,scheduleSheet} from './desk-drag.js';
import {h,fmt,week,shift,monday,active,projectInfo,labels,names,stamp} from './ui.js';
import {art} from './desk-icons.js';

import {homes,layouts} from './layout-catalog.js';
import {railSwitches} from './layout-navigation.js';
export {homes};
const choices=new Map(homes.map(x=>[x[0],x[1]]));
const family=Object.fromEntries(layouts.map(x=>[x.id,x.family]));
const loaders={
  atlas:async()=>{const m=await import('./atlas-home.js');return [m.atlasHome,m.bindAtlasHome]},
  task:async()=>{const m=await import('./task-views.js');return [m.taskViews,m.bindTaskViews]},
  strategy:async()=>{const m=await import('./strategy-views.js');return [m.strategyViews,m.bindStrategyViews]},
  week:async()=>{const m=await import('./week-home.js');return [m.weekHome,m.bindWeekHome]}
};
const styles={task:'task-views',strategy:'strategy-views',week:'week-home'};
function sheet(key){
  if(!styles[key]||document.querySelector('[data-mode-css="'+key+'"]'))return Promise.resolve();
  return new Promise((resolve,reject)=>{
    const asset=document.createElement('link');asset.rel='stylesheet';asset.dataset.modeCss=key;
    asset.href='/'+styles[key]+'.css';
    asset.onload=resolve;asset.onerror=()=>{asset.remove();reject(Error('没有载入排版样式。请重试。'))};
    document.head.append(asset)
  })
}
const loaded=new Map(),prefKey=workspace=>'desk:'+workspace+':last-home';
const memory=new Map();
export function chooseHome(workspace,explicit){
  if(choices.has(explicit))return explicit;
  try{
    const saved=localStorage.getItem(prefKey(workspace));if(choices.has(saved))return saved;
  }catch{}
  return memory.get(workspace)||'atlas';
}
export function rememberHome(workspace,id){
  if(!workspace||!choices.has(id))return;
  memory.set(workspace,id);
  try{localStorage.setItem(prefKey(workspace),id)}catch{}
}
export function loadHome(id){
  if(!choices.has(id))throw Error('未识别的工作台排版');
  const key=family[id];
  if(!loaded.has(key)){
    const m=Promise.all([loaders[key](),sheet(key)]).then(([[view,bind]])=>{
      if(typeof view!=='function'||typeof bind!=='function')throw Error('排版模块未就绪');
      return {view,bind}
    }).catch(err=>{loaded.delete(key);throw err});
    loaded.set(key,m);
  }
  return loaded.get(key);
}
export const modeName=id=>choices.get(id)||'工作台';
export function sourceMode(s,v){
  return chooseHome(s.workspace,v.name==='home'?v.id:v.sourceMode);
}
export function modeBar(s,v){
  const activeKey=sourceMode(s,v);
  return `<nav class="home-modes" aria-label="工作台排版">
  ${railSwitches()}
  ${homes.map(([id,label,tip],i)=>`<a href="#home/${id}" data-mode="${id}" title="${h(tip)}" aria-label="${i+1} ${label}" ${v.name==='home'&&id===activeKey?'aria-current="page"':''} class="${v.name!=='home'&&activeKey===id?'was-active':''}"><small>${i+1}</small><span>${label}</span></a>`).join('')}
  <span class="mode-workspace" title="${s.demo?'独立示例，数据仅写入此示例库':'个人数据保存在本机'}">${art(s.demo?'layout':'lock',13)}${s.demo?'示例库':'个人库'}</span>
  <button type="button" data-wb-theme aria-label="工作台配色" title="工作台配色">${art('theme',16)}</button>
  </nav>`
}
const buttons=[['home','工作台','home'],['tasks','任务','jobs'],['projects','项目','folder'],['calendar','日历','calendar'],['records','笔记','notes']];
export function quickBar(selected){
  return `<nav class="desk-shortcuts" aria-label="工作台快捷操作">${buttons.map(([k,n,icon])=>k==='home'?
    `<a class="${selected===k?'quick-on':''}" href="#home" title="回到工作台">${art(icon,15)}${n}</a>`:
    `<button type="button" data-do="quick-panel" data-id="${k}" aria-haspopup="dialog" class="${selected===k?'quick-on':''}" title="快速查看${n}">${art(icon,15)}${n}</button>`).join('')}</nav>`
}
function row(k,title,text,end,link,icon,extra=''){
  return `<div class="qp-row" data-search="${h([title,text].join(' ').toLowerCase())}">${extra}${link?
    `<a class="qp-open" href="#${h(k)}">`:
    `<button type="button" class="qp-open" data-qp="${h(k)}">`}
    ${icon?art(icon,16):''}<span><b>${h(title)}</b>${text?`<small>${h(text)}</small>`:''}</span><em>${h(end||'')}</em>${art('chevron',14)}
    ${link?'</a>':'</button>'}</div>`;
}
const stage=stageLabel;
const hhmm=x=>String(Math.floor(x/60)).padStart(2,'0')+':'+String(x%60).padStart(2,'0');
const heading=(title,n)=>`<h3>${h(title)} <small>${n}</small></h3>`;
const group=(name,entries,renderer,empty='')=>!entries.length&&!empty?'':`<section>${heading(name,entries.length)}${entries.map(renderer).join('')||`<p class="qp-empty">${h(empty)}</p>`}</section>`;
const action=(op,name,icon)=>`<button type="button" class="btn text" data-qp="${op}">${art(icon,15)}${h(name)}</button>`;
export function quickPanel(app,kind){
  const {s,v,editor}=app;
  const chosen=buttons.find(b=>b[0]===kind);
  if(!chosen||kind==='home')return;
  const day=v.date||s.today;
  const titles={tasks:'任务',projects:'项目进展',calendar:'当日日程',records:'阅读与记录'};
  const pages={tasks:'tasks',projects:'projects',calendar:'calendar',records:'records/cards'};
  const all=s.byKind.task,work=all.filter(active);
  const scheduled=s.activeSlots.filter(t=>t.day===day);
  const times=new Set(scheduled.map(t=>t.target));
  const daily=new Set(s.commitments.filter(c=>c.active&&c.first===day&&c.unit==='day').map(c=>c.target));
  const inDay=t=>times.has(t.id)||daily.has(t.id)||t.due===day;
  const show=t=>{
    const p=t.parent&&s.map.get(t.parent);
    const info=[p?.title||'独立任务',t.due&&'截止 '+fmt(t.due),t.details.estimate?t.details.estimate+' 分钟':''].filter(Boolean).join(' · ');
    const inner=row('task:'+t.id,t.title,info,stage(t),false,'',`<button type="button" class="qp-check" aria-label="${h((t.state==='done'?'重开 ':'完成 ')+t.title)}" data-qp="toggle:${t.id}">${art(t.state==='done'?'check':'circle',16)}</button>`);
    return kind==='calendar'?`<div class="qp-unscheduled" data-desk-task="${t.id}">${inner}${action('arrange:'+t.id,'排期','calendar')}</div>`:inner;
  };
  const preview=(i,descr,badge,icon)=>row('peek:'+i.id,i.title,descr,badge,false,icon);
  let controls='',body='',agenda;
  if(kind==='tasks'){
    const held=t=>t.state==='waiting'&&t.details.stage!=='question';
    const left=work.filter(t=>!held(t)&&!inDay(t));
    controls=action('create:task','新建任务','plus')+action('plan','选择日计划','calendar');
    body=group(fmt(day)+' 待办',work.filter(t=>inDay(t)&&!held(t)),show,'当天还没有安排任务')+
      group('逾期未安排',left.filter(t=>t.due&&t.due<day),show)+
      group('其他待办',left.filter(t=>!t.due||t.due>=day),show)+group('暂缓与以后再做',work.filter(held),show)+
      group('已完成',all.filter(t=>t.state==='done'),show)+group('已取消',all.filter(t=>t.state==='cancelled'),show);
  }else if(kind==='projects'){
    controls=action('create:project','新建项目','plus')+'<a class="btn text" href="#goals">目标与规划</a>';
    const brief=p=>{
      const info=projectInfo(s,p);
      return preview(p,[info.fact?info.fact.result:'尚未确认进展','下一步 '+(info.next||'待定')].join(' · '),info.done+' / '+info.list.length,'folder')
    };
    body=group('正在推进',s.byKind.project.filter(active),brief,'还没有进行中的项目')+
      group('已结束',s.byKind.project.filter(t=>!active(t)),brief);
  }else if(kind==='calendar'){
    agenda=()=>{
      const google=v.google;
      const notice=google?.mode==='loading'?'<p class="qp-empty">读取 Google 日历中…</p>':
        google?.mode==='failed'?'<p class="qp-empty">Google 日程暂未读取，只显示本地安排。</p>':'';
      const events=scheduled.map(t=>({...t,title:s.map.get(t.target)?.details.private?'私密记录':s.map.get(t.target)?.title}));
      const list=[...events,...(google?.enabled?google.events.filter(t=>t.date===day).map(t=>({...t,time:t.start,google:true})):[])].sort((a,b)=>a.time.localeCompare(b.time));
      return notice+'<div data-desk-agenda="'+day+'" class="qp-agenda">'+group(fmt(day)+' · '+week(day),list,t=>{
        const start=t.time.split(':').reduce((a,b)=>a*60+Number(b),0);
        const end=t.google?t.end:hhmm(start+t.minutes);
        const flag=t.google?'data-desk-locked="'+h(t.time)+'"':'data-desk-slot="'+h(t.id)+'"';
        return '<div '+flag+'>'+row(t.google?'calendar/planner':'slot:'+t.id,t.title,t.google?'Google 日历 · 只读':'本机时段',t.time+' – '+end,!!t.google,t.google?'lock':'clock')+'</div>'
      },'拖到这里安排当天的第一段时间')+'</div>'+group('未安排时段',work.filter(t=>!times.has(t.id)&&(daily.has(t.id)||t.due===day)),show,'当天的待办均已安排时段');
    };
    controls=action('schedule','安排时段','plus')+'<a class="btn text" href="#calendar/planner">周排期</a>';
    app.refreshCalendar().catch(e=>app.toast(e.message));
    body=agenda();
  }else{
    controls=action('create:note','写笔记','plus')+action('create:book','添加书籍','book');
    body=group('继续阅读',s.byKind.book.filter(active),b=>preview(b,b.details.author||'阅读进度',(b.details.position||0)+' / '+(b.details.pages||'?'),'book'),'暂时没有在读书籍')+
      group('最近笔记',s.byKind.note,b=>preview(b,b.details.summary||b.details.source||'',fmt(b.details.on),'note'))+
      group('生活记录',s.byKind.life,b=>preview(b,b.details.category||'',fmt(b.details.on),'life'));
  }
  editor.show(titles[kind],`<div class="quick-panel">
    <div class="qp-top">${controls}<a class="btn qp-full" href="#${pages[kind]}" data-qp-full>${art('top',15)}打开完整页</a></div>
    <label class="qp-query">${art('search',15)}<input type="search" name="qp" autocomplete="off" placeholder="查找${chosen[1]}…" aria-label="查找${chosen[1]}"></label>
    <div class="qp-items">${body}</div>
    <p hidden class="qp-empty" data-qp-none>没有符合条件的内容</p>
  </div>`);
  const dlg=document.querySelector('#modal'),root=dlg.querySelector('.quick-panel'),list=root.querySelector('.qp-items'),query=root.querySelector('input');
  function filter(){
    const q=query.value.trim().toLowerCase();
    for(const el of list.querySelectorAll('[data-search]'))el.hidden=!el.dataset.search.includes(q);
    for(const sec of list.querySelectorAll('section'))sec.hidden=!!q&&!sec.querySelector('[data-search]:not([hidden])');
    root.querySelector('[data-qp-none]').hidden=!q||!!list.querySelector('[data-search]:not([hidden])');
  }
  function wire(){
    if(kind==='calendar')bindDeskDrag(app,root,{afterSave:()=>quickPanel(app,'calendar')});
  }
  if(agenda)root.addEventListener('desk:calendar',()=>{
    if(app.v!==v)return;
    list.innerHTML=agenda();
    filter();wire();
  });
  wire();query.oninput=filter;
  root.onclick=async e=>{
    const b=e.target.closest('[data-qp]');if(!b||b.disabled)return;
    const [op,id]=b.dataset.qp.split(':');
    try{
      if(op==='toggle'){
        const t=s.map.get(id);b.disabled=true;
        const pos=dlg.querySelector('.modal-body').scrollTop;
        await app.execute([{op:'state',id,rev:t.rev,state:t.state==='done'?'open':'done'}],s.version);
        if(!root.isConnected)return;
        quickPanel(app,kind);
        const input=dlg.querySelector('[name=qp]');input.value=query.value;input.dispatchEvent(new Event('input'));dlg.querySelector('.modal-body').scrollTop=pos;
      }else if(op==='task')await app.openTask(id);
      else if(op==='peek'){dlg.close();app.drawer.handle('peek',id)}
      else if(op==='schedule')editor.action('schedule');
      else if(op==='plan')editor.action('plan',day);
      else if(op==='arrange')scheduleSheet(app,{item:s.map.get(id)},{day},{afterSave:()=>quickPanel(app,'calendar')});
      else if(op==='slot'){
        const slot=s.slots.find(x=>x.id===id);
        const item=s.map.get(slot?.target);
        if(item&&!active(item)){dlg.close();app.drawer.handle('peek',item.id)}
        else scheduleSheet(app,{item,slot},{day,time:slot.time},{afterSave:()=>quickPanel(app,'calendar')});
      }
      else if(op==='create')editor.action('create',id);
    }catch(err){app.toast(err.message)}finally{b.disabled=false}
  };
}
