import {pref,writePref} from './workspace.js';
import {active,projectGripHint as gripHint} from './ui.js';
import {bindPointerDrag} from './drag-pointer.js';
import {orderedProjects,projectOrderKey,arrangeIds} from './desk-sort.js';
import {projectSummary} from './portfolio.js';
import {progressByProject} from './project-progress.js';
import {projectSortDefaults,projectSortBasis,sortProjects} from './project-sort.js';
import {bindProjectSortControl,projectSortControl,projectSortKeys} from './project-sort-control.js';
import {previewProjectMove} from './project-move.js';

const sortKey='project-sort.v1';
const manual=projectSortDefaults.all;
const sameSort=(a,b)=>a.key===b.key&&a.desc===b.desc;
const sameIds=(a,b)=>a.length===b.length&&a.every((x,i)=>x===b[i]);

// Freeze the four initial choices on the first explicit interaction. Otherwise
// the first-ever manual drag would also change the defaults of the other tabs.
export function projectPreferences(s){
  const saved=pref(s,sortKey,null);
  const previous=pref(s,projectOrderKey,null);
  const legacy=Array.isArray(previous)&&previous.some(id=>s.map.get(id)?.kind==='project');
  const result={};
  for(const [scope,fallback] of Object.entries(projectSortDefaults)){
    const entry=saved?.[scope];
    const valid=entry&&projectSortKeys(scope).includes(entry.key)&&typeof entry.desc==='boolean';
    result[scope]=valid?{key:entry.key,desc:!['follow','manual'].includes(entry.key)&&entry.desc}:legacy?manual:fallback;
  }
  return result;
}

export function saveProjectSort(s,scope,sort){
  if(!Object.hasOwn(projectSortDefaults,scope)||!projectSortKeys(scope).includes(sort.key))return;
  const value={key:sort.key,desc:sort.desc===true&&!['follow','manual'].includes(sort.key)};
  writePref(s,sortKey,{...projectPreferences(s),[scope]:value});
}

// A confirmed move updates only the visible positions in the shared ID list.
// Keep the old project-order format; a field sort alone never writes that key.
export function saveProjectMove(s,scope,order){
  const raw=pref(s,sortKey,null);
  const update=raw?.[scope]?.key!=='manual'||raw[scope].desc!==false;
  if(update)saveProjectSort(s,scope,manual);
  try{writePref(s,projectOrderKey,order)}
  catch(error){
    if(update){
      if(raw)writePref(s,sortKey,raw);
      else localStorage.removeItem('desk:'+s.workspace+':'+sortKey);
    }
    throw error;
  }
}

// Card, list and timeline all consume precisely the same filtered rows, even
// when a search or a storage event updates an already mounted project page.
export function projectListing(s,v){
  const scope=v.tab||'active',sort=projectPreferences(s)[scope]||manual;
  const normalize=text=>text.normalize('NFKC').trim().toLowerCase();
  const query=normalize(v.projectQuery||'');
  // Hues follow creation order, including archived projects.
  const colors=new Map(s.items.filter(p=>p.kind==='project')
    .sort((a,b)=>(a.created||'').localeCompare(b.created||'')||a.id.localeCompare(b.id))
    .map((p,i)=>[p.id,i]));
  const execution=progressByProject(s);
  const rows=s.byKind.project.filter(p=>scope==='all'||(scope==='done'?p.state==='done':active(p)))
    .filter(p=>!query||normalize(p.title).includes(query))
    .map(p=>projectSummary(s,p,colors.get(p.id),execution.get(p.id)))
    .filter(row=>scope!=='need'||row.needsFollowup);
  const list=sortProjects(s,orderedProjects(s,rows),sort);
  for(const row of list){
    // Dates, counts and reasons are already visible. Show the active basis
    // when it would otherwise be hidden (such as the actual acceptance day).
    const extra=['accepted','recent'].includes(sort.key)||
      (sort.key==='progress'||sort.key==='priority')&&v.projectView==='line'||sort.key==='follow'&&row.p.start>s.today;
    row.sortBasis=extra?projectSortBasis(s,row,sort):'';
    row.manual=sort.key==='manual';
  }
  return {scope,sort,query,list};
}

const projectRow='article.sd-project[data-project],.gantt-row[data-project]';
const projectRows=root=>[...root.querySelectorAll(projectRow)];
const orderedIds=s=>orderedProjects(s,s.items.filter(p=>p.kind==='project').map(p=>({p}))).map(({p})=>p.id);
const displayedIds=main=>projectRows(main).map(el=>el.dataset.project);

export function bindProjectOrder(app,desk){
  const main=desk.querySelector('main');
  if(!main)return;
  const win=desk.ownerDocument.defaultView;
  const scope=app.v.tab||'active';
  const keyPrefix='desk:'+app.s.workspace+':';
  const trigger=()=>main.querySelector('[data-project-sort]');
  const focus=el=>el?.focus({preventScroll:true});
  function change(selection){
    try{saveProjectSort(app.s,scope,selection);sync()}
    catch(error){app.toast(error.message)}
    focus(trigger());
  }
  // Reorder existing nodes. Open checklists, the search input, keyboard
  // focus, horizontal timeline position and unsaved inspector drafts survive.
  function sync(){
    if(!main.isConnected||app.v.name!=='projects')return;
    const {sort,list}=projectListing(app.s,app.v);
    const selected=trigger(),activeElement=main.ownerDocument.activeElement;
    if(selected.dataset.key!==sort.key||selected.dataset.desc!==String(sort.desc)){
      const old=selected.closest('.project-sort'),focused=old.contains(activeElement);
      old.outerHTML=projectSortControl(scope,sort);
      bindProjectSortControl(main,change);
      if(focused)focus(trigger());
    }
    const rows=projectRows(main),byId=new Map(rows.map(el=>[el.dataset.project,el]));
    if(!rows.length||list.length!==rows.length||list.some(info=>!byId.has(info.p.id)))return;
    const parent=rows[0].parentElement;
    let cursor=rows[0];
    for(const info of list){
      const el=byId.get(info.p.id);
      const basis=el.querySelector('[data-project-sort-basis]');
      if(basis&&basis.textContent!==info.sortBasis)basis.textContent=basis.title=info.sortBasis;
      const grip=el.querySelector('[data-project-grip]');
      if(grip)grip.title=gripHint(info.manual);
      if(el!==cursor)parent.insertBefore(el,cursor);
      cursor=el.nextElementSibling;
    }
    if(parent.contains(activeElement)&&main.ownerDocument.activeElement!==activeElement)focus(activeElement);
  }
  function receive(event){
    if(event.key===null||event.key===keyPrefix+projectOrderKey||event.key===keyPrefix+sortKey)sync();
  }
  win.addEventListener('storage',receive);
  bindProjectSortControl(main,change);
  let moving,mark,after;
  function clear(){
    if(mark)delete mark.dataset.projectDrop;
    mark=null;
  }
  function finish(){clear();moving=null}
  function save(source,near,past,keyboard=false){
    if(!source?.isConnected||!near?.isConnected||source.parentElement!==near.parentElement||source===near)return;
    const all=orderedIds(app.s),shown=displayedIds(main);
    const moved=source.dataset.project,target=near.dataset.project;
    const order=arrangeIds(all,shown,moved,target,past);
    const scopeIds=new Set(shown),next=order.filter(id=>scopeIds.has(id));
    const from=shown.indexOf(moved),to=next.indexOf(moved);
    if(to===from||from<0||to<0)return;
    const sort=projectPreferences(app.s)[scope];
    const restore=()=>{if(source.isConnected)focus(source.querySelector('[data-project-grip]'))};
    function apply(){
      if(!main.isConnected||!source.isConnected||!near.isConnected||
         !sameIds(shown,displayedIds(main))||!sameIds(all,orderedIds(app.s))||
         !sameSort(sort,projectPreferences(app.s)[scope])){
        throw new Error('项目列表已有变化，请取消后重新移动。');
      }
      saveProjectMove(app.s,scope,order);
      sync();
      if(keyboard||sort.key!=='manual')win.requestAnimationFrame(()=>{
        if(!source.isConnected)return;
        restore();
        source.querySelector('[data-project-grip]').scrollIntoView({block:'nearest',inline:'nearest'});
        app.toast('已移至第 '+(to+1)+' 位');
      });
    }
    if(sort.key==='manual'){
      try{apply()}catch(error){app.toast(error.message)}
      return;
    }
    previewProjectMove(app,{item:app.s.map.get(moved),near:app.s.map.get(target),after:past,
      from:from+1,to:to+1,total:shown.length,beforeTitle:app.s.map.get(next[to-1])?.title,
      afterTitle:app.s.map.get(next[to+1])?.title,onConfirm:apply,onCancel:restore});
  }
  main.addEventListener('click',event=>{
    if(event.target.closest('[data-project-grip]'))app.toast(gripHint(trigger().dataset.key==='manual'));
  });
  main.addEventListener('keydown',event=>{
    if(event.ctrlKey||event.metaKey||event.altKey||!event.target.closest('[data-project-grip]'))return;
    const rows=projectRows(main),from=event.target.closest(projectRow),i=rows.indexOf(from);
    const to={ArrowUp:i-1,ArrowLeft:i-1,ArrowDown:i+1,ArrowRight:i+1,Home:0,End:rows.length-1}[event.key];
    if(to===undefined||i<0)return;
    event.preventDefault();
    if(rows[to])save(from,rows[to],to>i,true);
  });
  const dispose=bindPointerDrag(main,{
    selector:projectRow,
    ignore:'button:not([data-project-grip]),a:not(.project-card),details,.sd-follow,.sd-project-actions,.gantt-days,[data-do]',
    start(el){moving=el;return true},
    over(target,x,y){
      clear();
      const group=moving.parentElement;
      if(!group||!group.contains(target))return false;
      let near=target.closest(projectRow);
      // A pointer between grid cells still refers to one of the neighbours.
      if(!near&&target===group){
        let closest=18;
        for(const row of projectRows(group)){
          if(row===moving)continue;
          const r=row.getBoundingClientRect();
          const gap=Math.hypot(Math.max(r.left-x,0,x-r.right),Math.max(r.top-y,0,y-r.bottom));
          if(gap<closest){closest=gap;near=row}
        }
      }
      if(!near||near===moving||near.parentElement!==group)return false;
      const r=near.getBoundingClientRect(),grid=group.classList.contains('cards')&&group.clientWidth>r.width*1.8;
      const fraction=grid?(x-r.left)/r.width:(y-r.top)/r.height;
      after=Math.abs(fraction-.5)<.1?!!(moving.compareDocumentPosition(near)&Node.DOCUMENT_POSITION_FOLLOWING):fraction>.5;
      mark=near;mark.dataset.projectDrop=grid?(after?'right':'left'):(after?'bottom':'top');
      return true;
    },
    commit(){save(moving,mark,after);finish()},
    finish
  });
  return ()=>{win.removeEventListener('storage',receive);dispose()};
}
