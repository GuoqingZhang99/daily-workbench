import './common-sidebar.js';
import {homes,layoutById} from './layout-catalog.js';

const nav=document.querySelector('header nav'),reset=document.querySelector('#again'),frames=new Map();
const preference='daily-workbench:last-layout';
let selected;

for(const [i,[id,name,description]] of homes.entries()){
  const a=document.createElement('a');
  a.href='#'+id;
  a.title=description;
  a.setAttribute('aria-label',(i+1)+' '+name);
  const number=document.createElement('small'),label=document.createElement('span');
  number.textContent=String(i+1);label.textContent=name;
  a.append(number,label);nav.append(a);
}
nav.addEventListener('click',e=>{
  const a=e.target.closest('a[href]');
  if(!a||e.defaultPrevented||e.button!==0||e.metaKey||e.altKey||e.shiftKey||e.ctrlKey)return;
  try{localStorage.setItem(preference,a.hash.slice(1))}catch{}
});

function show(){
  let mode=layoutById.get(location.hash.slice(1));
  if(!location.hash){
    try{mode=layoutById.get(localStorage.getItem(preference))}catch{}
  }
  const {id,name}=mode||layoutById.get('atlas');
  if(location.hash!=='#'+id)history.replaceState(null,'','#'+id);
  selected=id;
  if(!document.body.classList.contains('workspace-active'))document.title=name+' · 日常工作台';
  for(const a of nav.children){
    if(a.hash==='#'+id)a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  }
  for(const f of frames.values())f.classList.remove('show');
  if(!frames.has(id)){
    const f=document.createElement('iframe');
    f.title='试用排版 · '+name;
    f.src='./'+id+'.html';
    f.addEventListener('load',()=>{
      f.returnFocus=null;
      f.contentWindow.addEventListener('focusin',e=>{f.returnFocus=e.target},true);
      if(selected===id)reset.disabled=false;
    });
    frames.set(id,f);
    document.body.append(f);
  }
  frames.get(id).classList.add('show');
  reset.disabled=false;
}
reset.addEventListener('click',()=>{
  const frame=frames.get(selected);
  if(!frame||document.body.classList.contains('workspace-active'))return;
  reset.disabled=true;frame.contentWindow.location.reload();
});
window.addEventListener('hashchange',show);
show();
