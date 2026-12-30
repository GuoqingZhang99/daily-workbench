import {art} from './desk-icons.js';
import {h,sectionNames} from './ui.js';
import {layouts,layoutById,cycleMenuFocus} from './layout-catalog.js';
import {mountRailEditor} from './rail-editor.js';
import {workspaceProfile as profile} from './workspace-profile.js';

export function railSwitches(){
  const button=cls=>`<button type="button" class="${cls}" data-do="nav" aria-controls="rail">${art('peek',17)}<span></span></button>`;
  return button('sd-nav-button')+button('phone-only sd-mobile-toggle');
}
export function syncRailSwitches(){
  const mobile=matchMedia('(max-width:950px)').matches;
  const expanded=mobile?document.body.classList.contains('nav-open'):!document.body.classList.contains('rail-mini');
  for(const button of document.querySelectorAll('.home-modes [data-do=nav]')){
    button.title=expanded?'收起侧栏':'展开侧栏';
    button.setAttribute('aria-label',button.title);
    button.setAttribute('aria-expanded',String(expanded));
    button.lastElementChild.textContent=button.title;
  }
  const rail=document.querySelector('#rail');
  if(rail)rail.inert=mobile&&!expanded;
}
export function closeMobileRail(){
  if(!document.body.classList.contains('nav-open'))return;
  document.body.classList.remove('nav-open');
  syncRailSwitches();
}
export function menuButton(mode){
  const title='打开'+layoutById.get(mode).name+'菜单';
  return `<button type="button" class="sd-menu-button" data-do="layout-menu" aria-haspopup="dialog" aria-controls="modal"
    aria-label="${title}" title="${title}">${art('menu',19)}</button>`;
}

const destinations=[
  ['calendar/planner','周排期','calendar'],['records/cards','卡片工作区','records'],
  ...layouts.map(({id,name})=>['home/'+id,'工作台 · '+name,'layout'])
];
export function bindLayoutNavigation(desk,s,mode,v){
  syncRailSwitches();
  const container=desk.querySelector('#rail .sd-links'),button=desk.querySelector('[data-rail-edit]');
  button.title='编辑'+layoutById.get(mode).name+'的常驻导航';
  const parent=container.querySelector('.nav.here');
  const defaultTitle=parent?.querySelector('span').textContent||'日常工作台';
  const path=location.hash||'#home';
  // Resolve against the links actually displayed after every save or reset.
  // For detail pages the shell already knows which section owns the record.
  const onApply=()=>{
    const visible=[...container.querySelectorAll('a.nav')];
    const current=visible.find(a=>a.hash===path)||visible.find(a=>a===parent);
    for(const link of visible){
      link.classList.toggle('here',link===current);
      if(link===current)link.setAttribute('aria-current','page');
      else link.removeAttribute('aria-current');
    }
    const title=v.name==='home'?(layoutById.get(v.id)?.name||'工作台'):current?.querySelector('span').textContent||defaultTitle;
    document.title=title+' · '+(s.demo||s.example?'示例工作台':'个人工作台');
  };
  const extra=destinations.map(([route,name,icon])=>{
    const link=document.createElement('a');
    link.className='nav';link.href='#'+route;link.title=name;
    link.innerHTML=art(icon)+'<span>'+h(name)+'</span>';
    return link;
  });
  mountRailEditor({container,button,scope:s.workspace,mode,extra,onApply});
}

// Dispatch the catalog's commands through the live template controls. These
// already handle validation, temporary selections, drafts and redraws.
export function openLayoutMenu(app,mode,enterLayout,workspacePane){
  const layout=layoutById.get(mode),dlg=document.querySelector('#modal');
  const trial=workspacePane&&!workspacePane.personal;
  const live=workspacePane?.dataBacked;
  const inLayout=()=>document.querySelector('main [data-home-mode="'+mode+'"]');
  const action=(label,icon,attrs)=>`<button type="button" class="nav-row" ${attrs}>${art(icon,16)}${h(label)}</button>`;
  const link=(label,icon,path)=>`<a class="nav-row" href="${path}">${art(icon,16)}${h(label)}</a>`;
  const quick=(name,icon,id)=>action(name,icon,`data-do="quick-panel" data-id="${id}"`);
  const commands=layout.commands.map(([name,target,icon],index)=>{
    const missing=!target.startsWith('#')&&(trial?!workspacePane.hasCommand(index):inLayout()&&!inLayout().querySelector(target));
    return action(name,icon,`data-layout-command="${index}"`+(missing?' disabled title="当前视图中没有可用的内容"':''));
  }).join('');
  app.drawer.close(false);
  app.editor.show(layout.name+'菜单',`<div class="layout-menu" data-menu-mode="${mode}">
    <a class="lm-home" href="#home/${mode}">${art('today',18)}${live?'返回工作台':trial?'返回试用排版':'日常工作台'} · ${layout.name}</a>
    <button type="button" class="btn primary" data-do="create" data-id="task">${art('plus',14)}快速记录</button>
    <h3>${layout.name}${trial&&!live?'试用':''}操作</h3>${commands}
    <h3>工作</h3>
    ${quick('任务','jobs','tasks')}${quick('计划与日历','calendar','calendar')}${quick('项目','folder','projects')}
    ${link('目标与规划','goal','#goals')}${quick('阅读与笔记','records','records')}${link('复盘','review','#review')}
    <h3>工作区</h3>
    ${link(sectionNames.panorama,'layout','#panorama')}${link(profile.title,'folder','#'+profile.route)}${link(sectionNames.fitness,'today','#fitness')}
    ${link(sectionNames.settings,'settings','#settings')}${action('工作台助手','sparkles','data-do="chat"')}
    ${link(sectionNames.database,'database','#database')}${link('回收站','trash','#trash')}${action('外观','theme','data-do="appearance"')}
    ${link('反馈','feedback','#feedback')}${action('搜索','search','data-do="search"')}${action('编辑导航','pencil','data-edit-menu-rail')}
  </div>`);
  dlg.classList.add('menu-panel');
  const root=dlg.querySelector('.layout-menu');
  const outside=e=>{
    if(e.target!==dlg)return;
    const r=dlg.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dlg.close();
  };
  dlg.addEventListener('click',outside);
  dlg.addEventListener('keydown',cycleMenuFocus);
  dlg.addEventListener('close',()=>{
    dlg.removeEventListener('click',outside);
    dlg.removeEventListener('keydown',cycleMenuFocus);
  },{once:true});
  root.onclick=async e=>{
    const entry=e.target.closest('a,button');if(!entry)return;
    dlg.close();
    if(entry.hasAttribute('data-edit-menu-rail'))return workspacePane?workspacePane.editRail():document.querySelector('[data-rail-edit]').click();
    if(!entry.hasAttribute('data-layout-command'))return;
    const index=Number(entry.dataset.layoutCommand);
    const [,target]=layout.commands[index];
    if(target.startsWith('#'))return app.navigate(target.slice(1));
    if(trial)return workspacePane.layoutCommand(index);
    if(!inLayout())await enterLayout(mode);
    const pane=inLayout();
    if(!pane||app.v.id!==mode)return;
    const control=pane.querySelector(target);
    if(control&&!control.disabled)control.click();
    else app.toast('当前视图中没有可用的内容。');
  };
}
