import {h,I,priorities} from './ui.js';

const selector='button[data-project-priority]';
const levels=[3,2,1,0];
const level=p=>levels.includes(p.priority)?p.priority:0;
const caption=n=>n?priorities[n]+'优先级':'优先级未定';
const editable=p=>p?.kind==='project'&&!p.archived&&!p.details?.private&&!p.details?.trashedAt;

function signal(n){
  const bottom=8+(7+3*(n-1))/2;
  const bars=Array.from({length:n},(_,i)=>{
    const height=7+3*i;
    return `<rect x="${6.25+5*(i-(n-1)/2)}" y="${bottom-height}" width="3.5" height="${height}" rx="1"/>`;
  });
  return `<svg class="pp-signal" data-level="${n}" aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
    ${bars.join('')||'<path d="M3.5 8h9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>'}</svg>`;
}

export function projectPriorityButton(p){
  const n=level(p);
  return `<button type="button" class="project-priority" data-project-priority="${h(p.id)}" data-priority="${n}"
    aria-haspopup="menu" aria-expanded="false" aria-label="更改项目优先级 · ${h(p.title)} · 当前${caption(n)}"
    data-skip-drag draggable="false"${editable(p)?'':' disabled'}>${signal(n)}</button>`;
}

function place(el,button){
  const rect=button.getBoundingClientRect(),root=el.ownerDocument.documentElement;
  const width=root.clientWidth,height=root.clientHeight;
  if(!rect.width||rect.right<=0||rect.left>=width||rect.bottom<=0||rect.top>=height)return false;
  const above=rect.top-13,below=height-rect.bottom-13;
  const up=below<el.scrollHeight+2&&above>below;
  el.style.maxHeight=Math.max(32,up?above:below)+'px';
  const x=rect.left+rect.width/2-el.offsetWidth/2;
  const y=up?rect.top-el.offsetHeight-5:rect.bottom+5;
  el.style.left=Math.max(8,Math.min(x,width-el.offsetWidth-8))+'px';
  el.style.top=Math.max(8,Math.min(y,height-el.offsetHeight-8))+'px';
  return true;
}

// Search replaces the results subtree. Delegate to the desk, and keep just
// one floating element for the currently focused or pointed-at project.
export function bindProjectPriority(app,desk){
  const doc=desk.ownerDocument,win=doc.defaultView;
  const lifetime=new win.AbortController(),options={signal:lifetime.signal};
  let current,saving=false,returning=false;
  const trigger=e=>e.target.closest?.(selector);
  function close(restore=false){
    if(!current)return;
    const {el,button,menu}=current;
    current=null;
    changes.disconnect();
    if(menu){
      button.setAttribute('aria-expanded','false');
      button.removeAttribute('aria-controls');
    }
    el.remove();
    if(restore&&button.isConnected){
      returning=true;button.focus({preventScroll:true});returning=false;
    }
  }
  function reposition(){
    if(current&&(!desk.contains(current.button)||!place(current.el,current.button)))close();
  }
  const changes=new win.MutationObserver(reposition);
  function attach(button,menu){
    close();
    const el=doc.createElement('div');
    el.setAttribute('role',menu?'menu':'tooltip');
    current={button,el,menu};
    changes.observe(desk,{childList:true,subtree:true});
    return el;
  }
  function hint(e){
    const button=trigger(e);
    if(!button||button.disabled||returning||current?.menu||current?.button===button)return;
    const el=attach(button,false);
    el.className='pp-hint';
    el.textContent=caption(Number(button.dataset.priority))+' · 点击更改';
    doc.body.append(el);reposition();
  }
  function unhint(e){
    if(current&&!current.menu&&trigger(e)===current.button&&!current.button.contains(e.relatedTarget))close();
  }
  function open(button,focus){
    if(saving||button.disabled)return;
    if(current?.menu&&button===current.button){close(true);return}
    const id=button.dataset.projectPriority,p=app.s.map.get(id);
    if(!editable(p)||level(p)!==Number(button.dataset.priority)){
      app.toast('项目信息已变化，请重新选择。');return;
    }
    const {rev}=p,{version,workspace}=app.s,view=app.v;
    const el=attach(button,true);
    el.id='project-priority-options';
    el.dataset.projectPriorityMenu='';
    el.setAttribute('aria-label','项目优先级 · '+p.title);
    el.innerHTML=levels.map(n=>`<button type="button" role="menuitemradio" aria-checked="${n===level(p)}"
      tabindex="-1" data-priority-choice="${n}">${signal(n)}<span>${caption(n)}</span>${I('check',14)}</button>`).join('');
    const choices=[...el.children];
    button.setAttribute('aria-expanded','true');
    button.setAttribute('aria-controls',el.id);
    // Manual dismissal gives the native top layer and older browsers the
    // same outside-click, Tab and focus-return behavior.
    if(el.showPopover)el.popover='manual';
    doc.body.append(el);
    el.showPopover?.({source:button});
    reposition();
    if(!el.isConnected)return;
    choices[focus??levels.indexOf(level(p))].focus();
    el.onkeydown=e=>{
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close(true);return}
      if(e.key==='Tab'){close(true);return}
      const i=choices.indexOf(e.target);
      const positions={ArrowDown:i+1,ArrowUp:i-1,Home:0,End:choices.length-1};
      if(!Object.hasOwn(positions,e.key))return;
      e.preventDefault();choices[(positions[e.key]+choices.length)%choices.length].focus();
    };
    el.onclick=async e=>{
      const choice=e.target.closest('[data-priority-choice]');
      if(!choice||current?.el!==el)return;
      const priority=Number(choice.dataset.priorityChoice);
      close(true);
      if(priority===level(p)||!levels.includes(priority))return;
      if(!desk.contains(button)||app.v!==view||app.s.workspace!==workspace||app.s.version!==version||
        app.s.map.get(id)?.rev!==rev){
        app.toast('项目列表已有变化，请重新选择优先级。');return;
      }
      const query=view.projectQuery,tab=view.tab,layout=view.projectView;
      saving=true;
      button.setAttribute('aria-busy','true');
      try{
        await app.execute([{op:'update',id,rev,priority}],version);
      }catch(error){
        app.toast(error.message||'优先级未能保存，请重试。');
        if(error.code===409)await app.refresh().catch(err=>app.toast(err.message));
      }finally{
        saving=false;
        button.removeAttribute('aria-busy');
      }
      // execute() replaces the desk and may sort the row to another place.
      // A newer navigation or another focused control takes precedence.
      if(app.v!==view||app.s.workspace!==workspace||view.projectQuery!==query||view.tab!==tab||
         view.projectView!==layout||![doc.body,button].includes(doc.activeElement))return;
      const next=desk.querySelector('[data-project-priority="'+win.CSS.escape(id)+'"]');
      next?.focus({preventScroll:true});
      next?.scrollIntoView({block:'nearest',inline:'nearest'});
    };
  }
  function outside(e){
    if(current?.menu&&!current.el.contains(e.target)&&!current.button.contains(e.target))close();
  }
  // The custom drag handler already skips buttons. Also suppress the
  // browser's native drag of their draggable ancestor on a mouse press.
  desk.addEventListener('mousedown',e=>{
    if(e.button===0&&trigger(e))e.preventDefault();
  },options);
  desk.addEventListener('click',e=>{
    const button=trigger(e);
    if(button){e.preventDefault();e.stopPropagation();open(button)}
  },options);
  desk.addEventListener('keydown',e=>{
    const button=trigger(e);
    if(e.key==='Escape'&&current?.button===button&&button){close();e.stopPropagation();return}
    if(!button||!['ArrowUp','ArrowDown'].includes(e.key))return;
    e.preventDefault();open(button,e.key==='ArrowDown'?0:levels.length-1);
  },options);
  desk.addEventListener('pointerover',hint,options);
  desk.addEventListener('pointerout',unhint,options);
  desk.addEventListener('focusin',hint,options);
  desk.addEventListener('focusout',unhint,options);
  doc.addEventListener('pointerdown',outside,{...options,capture:true});
  doc.addEventListener('focusin',outside,options);
  doc.addEventListener('scroll',reposition,{...options,capture:true,passive:true});
  win.addEventListener('resize',reposition,options);
  win.addEventListener('blur',()=>close(),options);
  return ()=>{lifetime.abort();close()};
}
