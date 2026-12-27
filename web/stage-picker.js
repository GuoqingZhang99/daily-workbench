import {h} from './ui.js';
import {stages,stageOf,flagsOf,taskStep,setFlag,canArrange} from './task-state.js';
import {scheduleSheet} from './desk-drag.js';
import {showStatusMenu,closeStatusMenu} from './status-menu.js';

export function closeStagePicker(){closeStatusMenu()}
export async function changeStage(app,t,stage,base=app.s.version){
 if(stageOf(t)===stage)return;
 const op=taskStep(t,stage);
 if(app.s.busy?.target===t.id&&['done','cancelled'].includes(stage)){
   return app.editor.confirm('先结束专注',`<p>${h(t.title)}</p><p class="muted">保存本次用时，并将任务设为「${h(stages[stage])}」。</p>`,
     ()=>app.execute([{op:'activity',type:'stop',id:t.id},op],base),'结束专注并'+(stage==='done'?'完成':'取消任务'))
 }
 return app.execute([op],base)
}
export function stagePicker(app,b,id,onSaved,focus){
 const item=app.s.map.get(id),base=app.s.version;
 if(!item||item.kind!=='task'||item.archived)return;
 const day=app.v.date||app.s.today;
 const bookings=app.s.activeSlots.filter(o=>o.target===id&&o.day===day);
 const slot=bookings.length===1?bookings[0]:null;
 const schedule=canArrange(item)?{
   label:slot?'已排期':bookings.length?'选择时段':'安排日程',
   time:slot?.time,
   title:slot?'调整 '+day+' '+slot.time:'查看日程安排',
   run:()=>{
     const edit=segment=>scheduleSheet(app,{item,slot:segment},{day,time:segment?.time});
     if(bookings.length<2)return edit(slot);
     app.editor.show('选择要调整的时段',`<label class="field"><span>${h(item.title)}</span><select name="selected">${bookings.map(o=>`<option value="${h(o.id)}">${h(o.time)} · ${o.minutes} 分钟</option>`).join('')}<option value="">另加一段</option></select></label>`,o=>{
       edit(bookings.find(x=>x.id===o.selected));return false
     },'查看时段')
   }
 }:null;
 const anchors=()=>[...document.querySelectorAll('[data-do="stage-picker"][data-id="'+CSS.escape(id)+'"]')].filter(el=>el.getClientRects().length);
 const which=anchors().indexOf(b);
 const find=()=>{const matches=anchors();return matches[which]||matches[0]};
 async function saved(){
   if(app.s.version!==base)await onSaved?.();
   if(!document.querySelector('dialog[open]'))find()?.focus({preventScroll:true});
 }
 showStatusMenu({
   trigger:b,labels:stages,current:stageOf(item),flags:flagsOf(item),schedule,focus,report:err=>app.toast(err.message),
   async select(stage){
     if(app.s.busy?.target===id&&['done','cancelled'].includes(stage))closeStagePicker();
     await changeStage(app,item,stage,base);await saved();
   },
   async flag(key,value){
     await app.execute([setFlag(item,key,value)],base);await saved();
     // A saved command redraws the list. Re-anchor only if the same control
     // still exists and keyboard focus was restored to that control.
     const next=find();
     if(next&&next!==b&&next===document.activeElement)stagePicker(app,next,id,onSaved,key);
   }
 });
}
