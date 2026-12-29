import {layoutById} from './layout-catalog.js';
import {applyFrameTheme} from './workbench-theme.js';
import {entrySection,messageFields,pages,workspaceBookmark,workspaceTitle,trialControl} from './workspace-switch.js';

// The persistent bookmark is a section name or fixed tab, never a record.
function section(s,v){
  if(v.name==='record')return 'database';
  if(v.name==='item'){
    if(v.fitReturn)return 'fitness';
    const kind=s.map.get(v.id)?.kind;
    return ({task:'tasks',project:'projects',goal:'goals',plan:'goals',feedback:'feedback'})[kind]||'records';
  }
  if(v.name==='calendar'&&v.id==='planner')return 'calendar/planner';
  if(v.name==='records'&&v.id==='cards')return 'records/cards';
  return v.name;
}

// The shell validates these coordinates before a one-time renderer change.
// Enumerate only display fields; no card IDs, search terms or drafts.
function sectionMode(s,v){
  const fit=v.name==='fitness'?v:v.name==='item'&&v.fitReturn;
  if(fit)return ['fitness',fit.fitDate||s.today,fit.fitDay||'',fit.fitTab||'week'].join(':');
  if(v.name==='review')return ['review',v.date||s.today,v.tab||'day'].join(':');
  if(v.name!=='records')return '';
  if(v.id!=='cards')return 'records:'+(v.tab||'all');
  const kind=document.querySelector('.lib-switch [data-lib=kind][aria-pressed=true]')?.dataset.libId;
  const group=document.querySelector('[data-lib-filter=group]')?.value;
  return ['cards',kind||'all',group||'kind'].join(':');
}

// A disabled submit button may mean either validation or a pending write.
// Only a form that actually submitted can be in the latter state.
function watchSectionEditor(){
  const modal=document.getElementById('modal');
  if(!modal)return;
  const pending=new WeakSet();
  modal.addEventListener('submit',event=>pending.add(event.target),true);
  function changed(field){
    if(!field.name||field.disabled||field.readOnly||field.type==='hidden')return false;
    if(field.type==='checkbox'||field.type==='radio')return field.checked!==field.defaultChecked;
    if(field.type==='select-one'){
      const initial=[...field.options].findIndex(option=>option.defaultSelected);
      return field.selectedIndex!==(initial<0&&field.options.length?0:initial);
    }
    if(field.type==='select-multiple')return [...field.options].some(option=>option.selected!==option.defaultSelected);
    return field.validity?.badInput||('defaultValue' in field&&field.value!==field.defaultValue);
  }
  window.addEventListener('desk:check-editor',event=>{
    const form=modal.open&&modal.querySelector('form');
    if(!form)return;
    const saving=pending.has(form)&&form.querySelector('[type=submit]:disabled');
    if(saving||[...form.elements].some(changed))event.preventDefault();
  });
}

export async function mountWorkspacePane(route,refresh){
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
  watchSectionEditor();
  let ready=false,last,lastBookmark,requested=false;
  const send=data=>window.parent.postMessage(data,location.origin);
  function publish(page,origin){
    const key=workspaceBookmark(origin||location.hash.slice(1));
    const bookmark=key&&entrySection(key)===page?key:'';
    if(!pages.has(page)||!requested&&page===last&&bookmark===lastBookmark)return;
    document.title=workspaceTitle(page,bookmark);
    send({type:ready?'desk:route':'desk:ready',route:page,...(bookmark&&bookmark!==page?{bookmark}:{})});
    ready=true;last=page;lastBookmark=bookmark;requested=false;
  }
  window.addEventListener('message',event=>{
    if(event.source!==window.parent||event.origin!==location.origin)return;
    const data=event.data;
    if(data?.type==='desk:theme'&&messageFields(data,'palette','mode'))return applyFrameTheme(data);
    if(ready&&data?.type==='desk:refresh'&&messageFields(data)&&window.frameElement?.getClientRects().length)return refresh?.();
    if(!ready||data?.type!=='desk:open'||!messageFields(data,'route','mode')||!pages.has(data.route)||!layoutById.has(data.mode))return;
    requested=true;
    // A trip back to a home layout only hides this pane. Reopening the
    // same section must show its editor again instead of closing it in route().
    if(data.route===last&&window.frameElement?.sectionMode&&document.querySelector('#modal[open] form')){
      mode=data.mode;
      publish(last);
      return;
    }
    if(data.mode===mode&&data.route===last&&location.hash==='#'+last&&!window.frameElement?.calendarStart&&!document.querySelector('dialog[open]')){
      if(data.route==='calendar'||data.route==='calendar/planner')window.dispatchEvent(new Event('desk:calendar-enter'));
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
    dataBacked:window.parent.document.documentElement.hasAttribute('data-live-desk'),
    get mode(){return mode},
    takeCalendarView(){
      const frame=window.frameElement,value=frame.calendarStart;
      delete frame.calendarStart;
      return value;
    },
    takeSectionView(name){
      const frame=window.frameElement,start=frame?.sectionStart;
      if(!start)return;
      delete frame.sectionStart;
      if(start.key===location.hash.slice(1)&&name===start.key.split('/')[0])return start.view;
    },
    rendered(s,v){
      const frame=window.frameElement;
      if(!frame)return;
      frame.sectionMode=sectionMode(s,v);
      if(v.name==='calendar')frame.dispatchEvent(new CustomEvent('desk:calendar-date',
        {detail:{today:s.today,date:v.date}}));
      publish(section(s,v),v.name==='item'&&v.goalReturn);
    },
    unavailable(){
      const page=entrySection(location.hash.slice(1));
      if(page)send({type:'desk:unavailable',route:page});
    },
    editRail(){send({type:'desk:edit-rail'})},
    appearance(){send({type:'desk:appearance'})},
    hasCommand(index){return !!trialControl(mode,index)},
    layoutCommand(index){if(trialControl(mode,index))send({type:'desk:layout',mode,index})}
  };
}
