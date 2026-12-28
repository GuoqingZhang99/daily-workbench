import {stageOf,flagsOf} from './task-state.js';
import {taskResultButton,editTaskResult} from './task-result.js';
import {I,h,fmt,names,labels} from './ui.js';
import {art} from './desk-icons.js';

const stages={
  open:['待办','#687895','<circle cx="10" cy="10" r="7"/>'],
  doing:['进行中','#5356c9','<circle cx="10" cy="10" r="7"/><path d="M10 5a5 5 0 0 1 0 10z" fill="currentColor" stroke="none"/>'],
  question:['待澄清','#a36417','<path d="M3.4 10a6.6 6.6 0 1 1 4.1 6.1L3 17l.9-4.5A6.6 6.6 0 0 1 3.4 10Z"/><path d="M8 8a2 2 0 1 1 3 1.7q-1 .6-1 1.5M10 13.5v.1"/>'],
  waiting:['暂缓','#955680','<circle cx="10" cy="10" r="7"/><path d="M8 7.5v5M12 7.5v5"/>'],
  backlog:['以后再做','#63718b','<path d="M3 4h14v12H3zM3 11h4l1 2h4l1-2h4M7 7h6"/>'],
  done:['已完成','#17785f','<circle cx="10" cy="10" r="7"/><path d="m6.5 10 2.5 2.5 4.5-5"/>'],
  cancelled:['已取消','#a94e4b','<circle cx="10" cy="10" r="7"/><path d="m7.5 7.5 5 5m0-5-5 5"/>']
};
const displayable=item=>item&&!item.archived&&!item.details?.private;
const flagNames={important:['重要','flag'],urgent:['紧急','bolt']};
function flagButtons(flags,forMenu=false){
  return Object.entries(flagNames).map(([key,[label,icon]])=>{
    const on=flags[key];
    if(forMenu)return button(key,art(icon,15)+label+'<i aria-hidden="true"></i>','ta-option',
      `role="menuitemcheckbox" tabindex="-1" aria-checked="${on}"`);
    return button(key,art(icon,15),'ta-flag',
      `aria-label="${label}" aria-pressed="${on}" title="${on?'取消'+label+'标记':'标为'+label}"`);
  }).join('');
}
const button=(action,label,cls='',props='')=>`<button type="button" data-ta="${action}" class="${cls}" ${props}>${label}</button>`;
const full=item=>`<a class="ta-full" href="#item/${h(item.id)}">进入完整详情${I('arrowup',15)}</a>`;
const marker=value=>`<svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" stroke="${stages[value][1]}" color="${stages[value][1]}" fill="none" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${stages[value][2]}</svg>`;
const dayLabel=(day,today)=>day===today?'今天':day?.slice(0,4)===today.slice(0,4)?fmt(day):day;
const scheduleLabel=(slot,today)=>dayLabel(slot.day,today)+' '+slot.time;
const taskButtons=(busy,closed)=>`<div class="ta-actions">
  ${button('finish',(closed?art('repeat',15):I('check',15))+(closed?'重新打开':'完成任务'),'ta-solid')}
  ${button('focus',art(busy?'stop':'play',14)+(busy?'结束专注':'专注'),'',closed?'disabled title="重新打开任务后可开始专注"':'')}
  ${button('edit',art('pencil',14)+'编辑')}
  </div>`;

function related(s,t,project){
  // Only follow a direct link from this task or its owning project.
  const roots=new Set([t.id,project?.id].filter(Boolean));
  const links=new Map();
  const add=id=>{
    const item=s.map.get(id);
    if(displayable(item)&&['note','book','life','feedback'].includes(item.kind))links.set(id,item);
  };
  for(const e of s.edges){
    if(!['related','responds'].includes(e.role))continue;
    if(roots.has(e.src))add(e.dst);
    if(roots.has(e.dst))add(e.src);
  }
  const fact=project&&s.facts?.get(project.details.progressId);
  if(fact&&fact.project===project.id&&!fact.privateSource)add(fact.source);
  return [...links.values()].sort((a,b)=>(b.updated||'').localeCompare(a.updated||''));
}
function menu(stage,flags,slots,closed){
  const rows=Object.entries(stages).map(([key,[title]])=>button('stage',marker(key)+title+(stage===key?I('check',15):''),
    'ta-option',`data-stage="${key}" role="menuitemradio" tabindex="-1" aria-checked="${stage===key}"`));
  const slot=slots[0],when=slot?slot.day.slice(5).replace('-','/')+' '+slot.time:'';
  return `<div id="ta-menu" role="menu" aria-label="任务状态和标记" popover="manual" hidden>
    <div role="group" aria-label="选择状态">${rows.join('')}</div>
    <div class="ta-extras" role="group" aria-label="标记与日程">
      ${flagButtons(flags,true)}
      ${slot||!closed?button(slot?'scheduled':'schedule',art('calendar',15)+(slot?'已排期<small>'+h(slots.length>1?slots.length+' 个时段':when)+'</small>':'安排日程')+I('right',15),'ta-option','role="menuitem" tabindex="-1"'):''}
    </div>
  </div>`;
}
function record(item){
  return button('record',`<i></i><span>${h(item.title)}</span><small>${h(item.kind==='feedback'?names[item.state]:labels[item.kind])}</small>${I('right',14)}`,
    'ta-record',`data-item="${h(item.id)}"`);
}
function group(title,list){
  return `<section class="ta-group"><h4>${title}</h4>${list.length?list.map(record).join(''):'<small>暂无关联内容</small>'}</section>`;
}
function timing(s,t,selected){
  const slots=s.slots.filter(x=>x.target===t.id).sort((a,b)=>a.day.localeCompare(b.day)||a.time.localeCompare(b.time));
  const committed=s.commitments.filter(c=>c.target===t.id&&c.active&&c.unit==='day').map(c=>c.first);
  // A commitment is not a timed appointment. Show an actual slot's date on
  // the schedule button even if this task also belongs to today's plan.
  const dates=slots.length?slots.map(x=>x.day):committed.sort();
  const date=[selected,s.today].find(day=>dates.includes(day))||dates.find(day=>day>s.today)||dates.at(-1);
  const times=slots.filter(x=>x.day===date).map(x=>x.time);
  const label=date?[dayLabel(date,s.today),...times].join(' '):'未安排';
  return {slots,label};
}
// Popovers use the browser's top layer. Keep a short or docked window
// scrollable without clipping rows inside the editor's scroll container.
function placeMenu(trigger,menu){
  const anchor=trigger.getBoundingClientRect(),pad=8;
  const roomAbove=anchor.top-5-pad,roomBelow=innerHeight-anchor.bottom-5-pad;
  const height=menu.scrollHeight+2;
  const more=trigger.dataset.ta==='more';
  const above=(!more&&height<=roomAbove)||(height>roomBelow&&roomAbove>roomBelow);
  menu.style.maxHeight=Math.max(48,above?roomAbove:roomBelow)+'px';
  const top=above?anchor.top-5-menu.offsetHeight:anchor.bottom+5;
  menu.style.top=Math.max(pad,Math.min(top,innerHeight-pad-menu.offsetHeight))+'px';
  const left=more?anchor.right-menu.offsetWidth:anchor.left;
  menu.style.left=Math.max(pad,Math.min(left,innerWidth-pad-menu.offsetWidth))+'px';
}
const binIcon='<svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/></svg>';
function addTaskOptions(form){
  const close=form.querySelector('.modal-head [data-do=dismiss]');
  close.insertAdjacentHTML('beforebegin',button('more',art('more',18),'ta-more',
    'aria-haspopup="menu" aria-controls="ta-options" aria-expanded="false" title="更多操作" aria-label="更多操作"'));
  form.querySelector('#task-actions').insertAdjacentHTML('beforeend',
    '<div id="ta-options" role="menu" aria-label="更多操作" popover="manual" hidden>'+
    button('trash',binIcon+'移到回收站','ta-trash','role="menuitem" tabindex="-1"')+'</div>');
}
function detail(s,t,day){
  const project=s.map.get(t.parent),p=displayable(project)&&project.kind==='project'?project:null;
  const items=related(s,t,p),info=timing(s,t,day);
  const stage=stageOf(t),flags=flagsOf(t),scheduled=info.slots.length>0;
  const closed=['done','cancelled'].includes(stage),running=s.busy?.target===t.id;
  const status=button('menu',marker(stage)+h(stages[stage][0])+I('down',13),'ta-stage',
    `aria-label="切换状态，当前${stages[stage][0]}" aria-haspopup="menu" aria-controls="ta-menu" aria-expanded="false"`);
  const html=`<div id="task-actions" data-id="${h(t.id)}">
    ${p?button('record',art('projects',14)+'<span>'+h(p.title)+'</span>','ta-project',`data-item="${h(p.id)}"`):'<small>独立任务</small>'}
    <h3>${h(t.title)}</h3>
    <div class="ta-meta">
      ${status}
      ${scheduled?button('scheduled',art('calendar',13)+h(info.label),'ta-time','title="查看已排期时段"'):'<span>'+h(info.label)+'</span>'}
      <span>${t.details.estimate?h(t.details.estimate)+' 分钟':'未估时'}</span>
      <span class="${!closed&&t.due&&t.due<s.today?'ta-late':''}">${t.due?'截止 '+h(t.due.slice(0,4)===s.today.slice(0,4)?t.due.slice(5).replace('-','/'):t.due):'未设截止日'}</span>
      <span class="ta-flags">${flagButtons(flags)}</span>
    </div>
    ${menu(stage,flags,info.slots,closed)}
    <p class="${t.details.summary?'':'ta-empty'}">${h(t.details.summary||'暂无说明')}</p>
    ${taskButtons(running,closed)}
    ${taskResultButton(s,t,true)}
    ${closed?'':button('schedule',art('calendar',15)+'加入日程','ta-schedule')}
    ${group('项目资料',items.filter(i=>i.kind!=='feedback'))}
    ${group('相关反馈',items.filter(i=>i.kind==='feedback'))}
    ${full(t)}
  </div>`;
  return {html,items:p?[p,...items]:items,slots:info.slots,stage,running,closed,flags};
}

// The application's shared editor owns the native dialog. Each nested form gets
// its own listeners, so a later editor never inherits this task's click handlers.
const sessions=new WeakMap();
export function taskDialog(app,id){
  const dlg=document.querySelector('#modal');
  if(!displayable(app.s.map.get(id))||app.s.map.get(id).kind!=='task'){
    app.toast('任务已变更或不再可用。');return;
  }
  const previous=sessions.get(dlg);
  previous?.abort();
  const signalRoot=new AbortController();
  sessions.set(dlg,signalRoot);
  const origin=document.activeElement;
  const parent=dlg.open&&!previous?dlg.querySelector('form'):null;
  const previousClass=dlg.className;
  const priorLabel=dlg.getAttribute('aria-labelledby');
  let current=null,opened;
  signalRoot.signal.addEventListener('abort',()=>opened?.abort());
  const owns=form=>current===form&&form?.isConnected&&dlg.open&&!signalRoot.signal.aborted;
  function cleanup(){
    if(sessions.get(dlg)===signalRoot)sessions.delete(dlg);
    if(dlg.getAttribute('aria-labelledby')==='ta-heading'){
      if(priorLabel)dlg.setAttribute('aria-labelledby',priorLabel);
      else dlg.removeAttribute('aria-labelledby');
    }
    signalRoot.abort();
  }
  dlg.addEventListener('close',()=>{
    if(dlg.open)return;
    cleanup();
    if(origin?.isConnected)origin.focus({preventScroll:true});
    else if(document.activeElement===document.body){
      const taskTitle=document.querySelector(`.td-task[data-item="${CSS.escape(id)}"] .task-title`);
      (taskTitle||document.querySelector('.td-filter button.on'))?.focus({preventScroll:true});
    }
  },{signal:signalRoot.signal});
  function back(){
    if(!parent){dlg.close();return}
    cleanup();dlg.className=previousClass;dlg.replaceChildren(parent);
    if(origin?.isConnected)origin.focus({preventScroll:true});
  }
  function attach(onBack){
    opened?.abort();
    const form=dlg.querySelector('form');
    current=form;
    const head=form.querySelector('.modal-head');
    head.querySelector('h2').id='ta-heading';
    dlg.setAttribute('aria-labelledby','ta-heading');
    if(onBack){
      head.insertAdjacentHTML('afterbegin',button('back',I('left',17),'ta-back','aria-label="返回上页" title="返回上页"'));
      head.querySelector('[data-ta=back]').onclick=onBack;
      const cancel=form.querySelector('.modal-foot [data-do=dismiss]');
      if(cancel)cancel.onclick=e=>{e.stopPropagation();onBack()};
    }
    dlg.scrollTop=0;
    form.querySelector('.modal-body').scrollTop=0;
    form.querySelector('.modal-head button')?.focus({preventScroll:true});
    return form;
  }
  function show(title,body){
    app.editor.show(title,body);
    return attach(()=>render());
  }
  function preview(item){
    const subject=h(item.title);
    const s=app.s,info=item.details;
    const content=item.kind==='project'?s.facts.get(info.progressId):null;
    const source=content&&!content.privateSource&&(!content.source||displayable(s.map.get(content.source)))?content.result:'';
    const form=show(labels[item.kind]+'详情',`<div class="ta-page">
      <h3>${subject}</h3>
      <small>${h(names[item.state])}</small>
      <p>${h(info.summary||source||info.criterion||'暂无补充说明。')}</p>
      ${full(item)}</div>`);
    form.querySelector('.ta-page').dataset.item=item.id;
  }
  function child(type,target,finish=false,onBack=()=>render()){
    const base=app.s.version;
    app.editor.action(type,target);
    const form=attach(onBack);
    if(finish){
      const box=form.querySelector('[name=finish]');
      if(box)box.checked=true;
    }
    const unslot=form.querySelector('[data-do=unslot]');
    if(unslot)unslot.onclick=e=>{
      e.stopPropagation();
      if(base!==app.s.version){render('时段已变更，请重新选择。');return}
      app.editor.action('unslot',target);
      attach(()=>{
        if(app.s.slots.some(x=>x.id===target&&x.target===id))child('slotedit',target,false,onBack);
        else render('该时段已移除。');
      });
    };
    form.querySelector('input:not([type=checkbox]),textarea,select')?.focus();
  }
  function schedule(slots,closed){
    if(slots.length===1&&!closed){child('slotedit',slots[0].id);return}
    const form=show('已排期',`<div class="ta-page">${slots.map(x=>{
      const label=h(scheduleLabel(x,app.s.today))+'　'+h(x.minutes)+' 分钟';
      return closed?`<p>${label}</p>`:button('slot',label+I('right',15),'ta-record',`data-slot="${h(x.id)}"`);
    }).join('')}</div>`);
    form.querySelectorAll('[data-slot]').forEach(b=>b.onclick=()=>{
      const before=slots.find(x=>x.id===b.dataset.slot),now=app.s.slots.find(x=>x.id===b.dataset.slot);
      if(!now||now.target!==id||before.rev!==now.rev){render('时段已变更，请重新选择。');return}
      child('slotedit',now.id,false,()=>{
        const t=app.s.map.get(id);
        if(!displayable(t)||['done','cancelled'].includes(t.state))return render();
        const available=timing(app.s,t,app.v.date).slots;
        if(available.length>1)schedule(available,false);
        else render();
      });
    });
  }
  function render(warning='',focus=''){
    const s=app.s,base=s.version,t=s.map.get(id);
    if(!displayable(t)||t.kind!=='task'){
      dlg.close();app.toast('任务已变更或不再可用。');return;
    }
    const view=detail(s,t,app.v.date||s.today);
    app.editor.show('任务详情',view.html);
    const form=attach(parent?back:null);
    addTaskOptions(form);
    const error=form.querySelector('.form-error');
    let trigger=form.querySelector('[data-ta=menu]'),menu=form.querySelector('#ta-menu');
    const highlight=el=>el?.focus({preventScroll:true});
    function toggleMenu(control){
      if(trigger!==control){
        setMenu(false,false);
        trigger=control;
        menu=form.querySelector('#'+trigger.getAttribute('aria-controls'));
      }
      setMenu(menu.hidden);
    }
    function setMenu(open,refocus=true){
      opened?.abort();
      trigger.setAttribute('aria-expanded',String(open));
      menu.hidden=!open;
      if(open){
        opened=new AbortController();
        const {signal}=opened;
        menu.showPopover();
        signal.addEventListener('abort',()=>{
          if(menu.isConnected&&menu.matches(':popover-open'))menu.hidePopover();
          menu.hidden=true;
        });
        placeMenu(trigger,menu);
        window.addEventListener('resize',()=>placeMenu(trigger,menu),{signal});
        form.querySelector('.modal-body').addEventListener('scroll',()=>setMenu(false,false),{signal});
        document.addEventListener('pointerdown',e=>{
          if(!trigger.contains(e.target)&&!menu.contains(e.target))setMenu(false,false);
        },{signal,capture:true});
        const option=menu.querySelector('[role=menuitemradio][aria-checked=true]')||menu.querySelector('button');
        highlight(option);option.scrollIntoView({block:'nearest'});
      }else if(refocus)highlight(trigger);
    }
    function warn(text){error.textContent=text;error.hidden=false}
    if(warning)warn(warning);
    if(focus.startsWith('flag:')){
      setMenu(true);
      menu.querySelector(`[data-ta="${focus.slice(5)}"]`).focus();
    }else if(focus)highlight(form.querySelector(`[data-ta="${focus}"]`));
    form.addEventListener('keydown',e=>{
      if(e.isComposing)return;
      if(menu.hidden){
        if(e.target.matches('[aria-haspopup=menu]')&&['ArrowUp','ArrowDown'].includes(e.key)){
          e.preventDefault();toggleMenu(e.target);
        }
        return;
      }
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();setMenu(false);return}
      if(e.key==='Tab'){setMenu(false);return}
      if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
      e.preventDefault();
      const items=[...menu.querySelectorAll('button')],index=items.indexOf(document.activeElement);
      const next=e.key==='Home'?0:e.key==='End'?items.length-1:(index+(e.key==='ArrowUp'?-1:1)+items.length)%items.length;
      items[next].focus();
    });
    form.addEventListener('click',async e=>{
      const control=e.target.closest('button[data-ta]'),action=control?.dataset.ta;
      if(action==='result')e.stopPropagation();
      if(!action||action==='back'||form.hasAttribute('aria-busy'))return;
      if(action==='menu'||action==='more'){toggleMenu(control);return}
      if(!menu.hidden)setMenu(false,false);
      if(app.s.version!==base||app.s.map.get(id)?.rev!==t.rev){
        render('工作台已有更新，请检查最新内容后重试。');return;
      }
      try{
        if(action==='trash'){
          await app.trashTask(id);
          if(dlg.open&&current===form&&!form.isConnected&&dlg.querySelector('#editor .modal-head'))attach(()=>render());
          else if(owns(form)&&view.running)warn('请先结束这项任务的专注计时。');
          return;
        }
        if(action==='record'){
          const item=view.items.find(x=>x.id===control.dataset.item);
          if(item)preview(item);
          return;
        }
        if(action==='result'){
          if(editTaskResult(app,id))attach(()=>render()).querySelector('[name=result]').focus();
          return;
        }
        if(action==='scheduled')return schedule(view.slots,view.closed);
        if(action==='schedule'||action==='edit')return child(action,id);
        const stage=action==='finish'?view.closed?'open':'done':control.dataset.stage;
        if(stage===view.stage){highlight(trigger);return}
        if(view.running&&(action==='focus'||stage==='done'))return child('timer',id,stage==='done');
        if(view.running&&stage==='cancelled'){warn('请先结束专注，再取消任务。');return}
        let change;
        if(Object.hasOwn(flagNames,action)){
          change={op:'task-flag',id,flag:action,value:!view.flags[action],rev:t.rev};
        }else if(action==='focus'){
          if(s.busy){warn('有其他活动正在计时，请先结束当前计时。');return}
          change={op:'activity',type:'start',id};
        }else if(Object.hasOwn(stages,stage)){
          change={op:'task-stage',id,stage,rev:t.rev};
        }else return;
        form.setAttribute('aria-busy','true');
        await app.execute([change],base);
        const nextFocus=menu.contains(control)&&change.op==='task-flag'?'flag:'+action:action==='stage'?'menu':action;
        if(owns(form))render('',nextFocus);
      }catch(err){
        if(!owns(form))return;
        if(err.code===409){
          try{await app.refresh()}catch{warn('未能读取最新版本，请稍后重试。');return}
          if(owns(form))render('工作台已有更新，请检查最新内容后重试。');
        }else warn(err.message||'未能保存修改。');
      }finally{form.removeAttribute('aria-busy')}
    });
  }
  dlg.addEventListener('cancel',e=>{
    if(!owns(current))return;
    const open=current.querySelector('[data-ta][aria-haspopup=menu][aria-expanded=true]');
    const back=current.querySelector('[data-ta=back]');
    if(open||back){e.preventDefault();(open||back).click()}
  },{signal:signalRoot.signal});
  render();
}
