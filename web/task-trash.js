import {h,btn,stamp,active,fmt} from './ui.js';
import {art} from './desk-icons.js';
export const archivedTasks=s=>s.items.filter(x=>x.kind==='task'&&x.details.trashedAt).sort((a,b)=>b.details.trashedAt.localeCompare(a.details.trashedAt));
function refs(s,t){
 const parent=s.map?.get(t.parent)||s.items.find(x=>x.id===t.parent);
 const next=parent?.details.nextId===t.id;
 const plans=t.details.recycle?.plan?.length??s.commitments.filter(x=>x.target===t.id&&x.active).length;
 const slots=s.slots.filter(x=>x.target===t.id).length;
 return {parent,next,plans,slots}
}
export function taskBin(s){
 const tasks=archivedTasks(s);
 return `<section class="panel bin-panel"><div class="phead"><h2>任务 <span class="number">${tasks.length}</span></h2>${tasks.length?'<small>按移入时间排列</small>':''}</div>
   ${tasks.map(t=>{
     const {parent,plans,slots}=refs(s,t);
     return `<div class="row data-row"><div class="grow"><strong>${h(t.title)}</strong><div class="small muted">${h(parent?.title||'独立任务')} · ${h(stamp(t.details.trashedAt,s.zone))} · ${plans} 项计划 · ${slots} 个时段</div></div>
     ${btn('restoretask','恢复','back','outline small-btn',t.id)}</div>`;
   }).join('')||'<p class="muted small">没有移入回收站的任务</p>'}</section>`
}
export function trashTask(app,id){
 const {s,editor}=app,t=s.map.get(id);
 if(!t||t.kind!=='task'||t.details.trashedAt)return app.toast('该任务已移到回收站');
 if(s.busy?.target===id)return app.toast('请先结束这项任务的专注计时');
 const {parent,next,plans,slots}=refs(s,t);
 const impact=[parent&&'项目「'+h(parent.title)+'」会重新统计完成进度。',next&&'它是当前下一步，项目将留空待选。',plans||slots?'将移出 '+plans+' 项日周计划，释放 '+slots+' 个时段。':'没有已排时段。'].filter(Boolean).join(' ');
 editor.show('移到回收站',`<div class="bin-confirm"><strong>${h(t.title)}</strong>
   <p>${impact}</p><p class="small muted">保留关联资料和已确认的复盘。稍后可以从回收站恢复。</p></div>`,async()=>{
    await app.execute([{op:'task-trash',id,rev:t.rev}],s.version);
    const returnToItem=app.v.name==='item'||app.v.name==='record';
    if(returnToItem)app.navigate(parent?'item/'+parent.id:'tasks');
    app.drawer.close(false);
    app.toast('已移到回收站');
    const area=document.querySelector('#toast');
    if(area){
      const b=document.createElement('button');b.type='button';b.className='bin-undo';b.textContent='撤销';
      b.onclick=async()=>{b.disabled=true;try{await restoreTask(app,id,true)}catch(e){app.toast(e.message)}};
      area.append(b);
    }
  },'移到回收站')
}
export async function restoreTask(app,id,direct=false){
 const {s,editor}=app,t=s.map.get(id);
 if(!t?.details.trashedAt)return app.toast('此任务已恢复');
 const {parent,plans,slots}=refs(s,t),p=t.details.recycle;
 const detach=!!parent&&!active(parent)&&!['done','cancelled'].includes(t.state)&&!p.archived;
 const run=async()=>{
   await app.execute([{op:'task-restore',id,rev:t.rev,detach}],s.version);
   app.toast(p.archived?'已恢复到原归档':'已恢复任务')
 };
 if(direct&&!detach)return run();
 editor.show('恢复任务',`<div class="bin-confirm"><strong>${h(t.title)}</strong><p>${p.archived?'恢复到原有归档。':detach?'原项目已经关闭，恢复后任务将独立保存。':parent?'恢复到项目「'+h(parent.title)+'」。':'恢复为独立任务。'}</p>
   ${!p.archived?`<p>同时恢复 ${plans} 项计划、${slots} 个时段。${p.wasNext?'已有新下一步时会保留新选择。':''}</p>`:''}</div>`,
   run,detach?'恢复为独立任务':'确认恢复')
}
