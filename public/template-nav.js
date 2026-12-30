import {art} from './icons.js';
import {cycleMenuFocus} from './layout-catalog.js';

// Layouts keep their own command dispatch, date selection and quick views.
// Only the labels, shortcut order and presentation are common.
export const destinations=[
  ['home','工作台','home'],['tasks','任务','jobs'],['projects','项目','folder'],
  ['calendar','日历','calendar'],['notes','笔记','notes']
];

export function templateTabs(attributes,current='home'){
  return destinations.map(([key,label,icon])=>
    `<button type="button" data-shortcut="${key}" ${attributes(key)}${current===key?' aria-current="page"':''}${key==='home'?'':' aria-haspopup="dialog"'}>${art(icon,15)}<span>${label}</span></button>`
  ).join('');
}

export function menuToggle(name,action,classes='',expanded){
  const popup=expanded===undefined?'aria-haspopup="dialog"':`aria-controls="side" aria-expanded="${expanded}"`;
  return `<button type="button" class="template-toggle ${classes}" ${action} ${popup} title="${name}菜单" aria-label="${name}菜单">${art('menu',18)}</button>`;
}

export function menuHeading(name,action){
  return `<div class="template-heading"><strong>${name}菜单</strong><button type="button" aria-label="关闭菜单" ${action}>${art('plus',19)}</button></div>`;
}

export function fullPage(d,key){
  if(!d.live?.fullPage||!destinations.some(([id])=>id===key&&id!=='home'))return '';
  return `<button type="button" class="template-full" data-full-page="${key}">查看完整页面${art('arrow',14)}</button>`;
}

// Every layout reuses its dialog for other tools. The two project trees
// are persistent on desktop and only become modal on small screens.
export function bindMenuKeys(panel,desktop){
  panel.addEventListener('keydown',event=>{
    if(event.key!=='Tab'||desktop?.matches)return;
    if(!desktop&&!panel.matches('.menu-panel,.menu-dialog,.drawer,:has(.trial-menu)'))return;
    cycleMenuFocus(event);
  });
}
