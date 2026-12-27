import {layoutById} from './layout-catalog.js';
import {applyFrameTheme} from './workbench-theme.js';
import {entrySection,messageFields,pages,trialControl} from './workspace-switch.js';

// Send only the owning section, never a record title, path or identifier.
function section(s,v){
  if(v.name==='record')return 'database';
  if(v.name==='item'){
    const kind=s.map.get(v.id)?.kind;
    return ({task:'tasks',project:'projects',goal:'goals',plan:'goals',feedback:'feedback'})[kind]||'records';
  }
  // Only named sidebar pages have their own selection. Settings bookmarks
  // choose a local panel and both report the single settings section.
  const key=v.name+'/'+v.id;
  return pages.has(key)?key:v.name;
}

export async function mountWorkspacePane(route){
  let mode=new URLSearchParams(location.search).get('layout');
  if(!layoutById.has(mode)||location.search!=='?layout='+mode)throw Error('请从工作台打开完整页面。');
  if(!entrySection(location.hash.slice(1)))history.replaceState(null,'','#tasks');
  const sheet=document.createElement('link');
  sheet.rel='stylesheet';sheet.href='/workspace-pane.css';
  await new Promise((resolve,reject)=>{
    sheet.onload=resolve;sheet.onerror=()=>reject(Error('工作区样式加载失败。'));
    document.head.append(sheet);
  });
  document.body.classList.add('workspace-pane');
  let ready=false,last,requested=false;
  const send=data=>window.parent.postMessage(data,location.origin);
  function publish(page){
    if(!pages.has(page)||!requested&&page===last)return;
    send({type:ready?'desk:route':'desk:ready',route:page});
    ready=true;last=page;requested=false;
  }
  window.addEventListener('message',event=>{
    if(event.source!==window.parent||event.origin!==location.origin)return;
    const data=event.data;
    if(data?.type==='desk:theme'&&messageFields(data,'palette','mode'))return applyFrameTheme(data);
    if(!ready||data?.type!=='desk:open'||!messageFields(data,'route','mode')||!pages.has(data.route)||!layoutById.has(data.mode))return;
    requested=true;
    if(data.mode===mode&&data.route===last&&location.hash==='#'+last&&!document.querySelector('dialog[open]')){
      publish(last);
      return;
    }
    mode=data.mode;
    // A sidebar choice must not append an entry to the tab's joint history.
    history.replaceState(null,'','?layout='+mode+'#'+data.route);
    route();
  });
  document.addEventListener('click',event=>{
    const link=event.target.closest('a[href="#home"],a[href^="#home/"]');
    if(!link)return;
    event.preventDefault();
    if(link.hash==='#home'||layoutById.has(link.hash.slice(6)))send({type:'desk:home'});
  });
  return {
    get mode(){return mode},
    rendered(s,v){publish(section(s,v))},
    editRail(){send({type:'desk:edit-rail'})},
    appearance(){send({type:'desk:appearance'})},
    hasCommand(index){return !!trialControl(mode,index)},
    layoutCommand(index){if(trialControl(mode,index))send({type:'desk:layout',mode,index})}
  };
}
