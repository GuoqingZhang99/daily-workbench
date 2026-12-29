import {I} from './ui.js';
import {projectSortDefaults} from './project-sort.js';

const fields={
  manual:['手动排序'],
  follow:['先处理当前缺口'],
  title:['名称','升序','降序'],
  start:['开始日','从近到远','从远到近'],
  due:['截止日','从近到远','从远到近'],
  priority:['优先级','从低到高','从高到低'],
  progress:['任务完成率','从低到高','从高到低'],
  recent:['最近进展','从旧到新','从新到旧'],
  accepted:['验收日期','从旧到新','从新到旧']
};
const descending=key=>['priority','progress','recent','accepted'].includes(key);
const arrow=desc=>`<span class="ps-direction" aria-hidden="true">${desc?'↓':'↑'}</span>`;
const formula='已完成任务 / 已建任务';

export function projectSortKeys(scope){
  const keys=['manual','title','start','due','priority','progress','recent'];
  if(scope==='need')keys.splice(1,0,'follow');
  if(scope==='done'||scope==='all')keys.push('accepted');
  return keys;
}

export function projectSortControl(scope,sort){
  const keys=projectSortKeys(scope);
  const choice=keys.includes(sort?.key)?sort:projectSortDefaults[scope];
  const key=keys.includes(choice?.key)?choice.key:'manual';
  const [name,ascending,reverse]=fields[key];
  const desc=!!ascending&&(typeof choice?.desc==='boolean'?choice.desc:descending(key));
  const label='项目排序 · '+name+(ascending?' · '+(desc?reverse:ascending):'');
  const choices=keys.map(id=>{
    const selected=id===key;
    return `<button type="button" role="menuitemradio" tabindex="-1" aria-checked="${selected}"
      data-project-sort-key="${id}"${id==='progress'?' aria-description="'+formula+'"':''}>
      ${I('check',15)}<span>${fields[id][0]}</span>${id==='progress'?'<small aria-hidden="true">'+formula+'</small>':''}
    </button>`;
  }).join('');
  const directions=ascending?`<div class="ps-directions" role="group" aria-label="${name}顺序">
    ${[false,true].map(d=>`<button type="button" data-project-sort-desc="${d}" role="menuitemradio" tabindex="-1"
      aria-checked="${desc===d}">${arrow(d)}${d?reverse:ascending}</button>`).join('')}
  </div>`:'';
  return `<div class="project-sort">
    <button type="button" data-project-sort data-key="${key}" data-desc="${desc}"
      aria-haspopup="menu" aria-expanded="false" aria-controls="project-sort-options"
      popovertarget="project-sort-options" aria-label="${label}" title="${label}${key==='progress'?' · '+formula:''}">
      <svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M2 4h12M2 8h8M2 12h4"/></svg>
      <span>${name}</span>${ascending?arrow(desc):''}${I('down',13)}
    </button>
    <div id="project-sort-options" data-project-sort-menu role="menu" aria-label="项目排序" popover="auto">
      <div role="group" aria-label="排序依据">${choices}</div>${directions}
    </div>
  </div>`;
}

// State and ordering belong to the project view. Bind only to these controls
// so replacing the header never leaves a keyboard or pointer listener behind.
export function bindProjectSortControl(root,onSelect){
  const trigger=root.querySelector('[data-project-sort]');
  if(!trigger)return;
  const menu=trigger.parentElement.querySelector('[data-project-sort-menu]');
  const native=typeof menu.showPopover==='function';
  const items=[...menu.querySelectorAll('[role=menuitemradio]')];
  const selected=items.find(b=>b.getAttribute('aria-checked')==='true');
  const opened=()=>trigger.getAttribute('aria-expanded')==='true';
  function place(){
    const r=trigger.getBoundingClientRect(),page=trigger.ownerDocument.documentElement;
    const above=r.top>page.clientHeight-r.bottom&&page.clientHeight-r.bottom<345;
    const space=above?r.top:page.clientHeight-r.bottom;
    menu.dataset.side=above?'above':'below';
    menu.style.setProperty('--ps-offset',(above?page.clientHeight-r.top:r.bottom)+'px');
    menu.style.setProperty('--ps-right',(page.clientWidth-r.right)+'px');
    menu.style.setProperty('--ps-height',Math.max(64,space-14)+'px');
  }
  function dismiss(focus=false){
    if(!opened())return;
    trigger.setAttribute('aria-expanded','false');
    if(native)menu.hidePopover();
    else menu.hidden=true;
    if(focus)trigger.focus({preventScroll:true});
  }
  function show(item){
    if(!opened()){
      place();
      if(native)menu.showPopover({source:trigger});
      else menu.hidden=false;
      trigger.setAttribute('aria-expanded','true');
    }
    // Focus before another keystroke can arrive. The native toggle event
    // runs later and would otherwise pull focus back after a quick Tab.
    item.focus();
  }
  if(native){
    menu.onbeforetoggle=e=>{
      trigger.setAttribute('aria-expanded',String(e.newState==='open'));
    };
  }else{
    menu.hidden=true;
    menu.onfocusout=e=>{
      if(e.relatedTarget!==trigger&&!menu.contains(e.relatedTarget))dismiss();
    };
  }
  trigger.onclick=e=>{
    e.preventDefault();
    if(opened())dismiss();
    else show(selected);
  };
  trigger.onkeydown=e=>{
    if(!['ArrowDown','ArrowUp'].includes(e.key))return;
    e.preventDefault();
    show(e.key==='ArrowDown'?items[0]:items.at(-1));
  };
  menu.onkeydown=e=>{
    if(e.key==='Tab'){dismiss(true);return}
    if(e.key==='Escape'){
      e.stopPropagation();e.preventDefault();dismiss(true);return;
    }
    const at=items.indexOf(e.target);
    const next={ArrowDown:at+1,ArrowUp:at-1,Home:0,End:items.length-1};
    if(e.target.hasAttribute('data-project-sort-desc')){
      next.ArrowRight=items.length-1;next.ArrowLeft=items.length-2;
    }
    if(!Object.hasOwn(next,e.key))return;
    e.preventDefault();
    items[(next[e.key]+items.length)%items.length].focus();
  };
  menu.onclick=e=>{
    const choice=e.target.closest('[role=menuitemradio]');
    if(!choice)return;
    const key=choice.dataset.projectSortKey||trigger.dataset.key;
    const desc=choice.hasAttribute('data-project-sort-desc')?choice.dataset.projectSortDesc==='true':
      key===trigger.dataset.key?trigger.dataset.desc==='true':descending(key);
    dismiss();
    onSelect({key,desc});
  };
}
