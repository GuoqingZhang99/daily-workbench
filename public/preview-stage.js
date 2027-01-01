// A preview task stays in its native example model. The same menu, keyboard
// handling and placement run on every layout and the persistent workspace.
import {showStatusMenu,closeStatusMenu} from './status-menu.js';
import {isOpenTask} from './dense.js';

export const stageNames={open:'待办',doing:'进行中',question:'待澄清',waiting:'暂缓',backlog:'以后再做',done:'已完成',cancelled:'已取消'};
const stateByLabel=new Map(Object.entries(stageNames).map(([key,label])=>[label,key]));
export const stageCode=t=>t.done?'done':t.state==='等待'?'question':stateByLabel.get(t.state)||'open';
export const stageLabel=t=>stageNames[stageCode(t)];
export const stageChoices=['待办','进行中','待澄清','暂缓','以后再做','完成','已取消'];
export const stageOptions=()=>stageChoices.map(value=>[value,value==='完成'?'已完成':value]);
export const stageValue=t=>t?.done||t?.state==='已完成'?'完成':t?.state==='等待'?'待澄清':t?.state||'待办';
export function applyStage(d,t,label){
  if(t.done!==(label==='完成'))d.toggle(t.id);
  t.state=label;d.sync();
}
export function stageAttributes(t){
  return `data-preview-stage="${t.id}" aria-label="切换状态，当前${stageLabel(t)}" aria-haspopup="menu" aria-expanded="false"`;
}
export function previewStages(d,{save,render,arrange,markers,setMarker,commandKey,appointment}){
  function open(trigger,t,focus='selected',resolveAnchor){
    // A view can open one interval directly or ask the user to choose.
    // Use the same scope for the menu label as for that command.
    const offered=appointment?appointment(t):d.slots.filter(s=>!s.google&&s.taskId===t.id);
    const choose=Array.isArray(offered)&&offered.length>1;
    const slot=Array.isArray(offered)?(choose?undefined:offered[0]):offered;
    const label=choose?'选择时段':slot?'已排期':'安排日程';
    const flags=markers?.(t)??{
      important:t.important??t.priority===3,urgent:!!t.urgent
    };
    showStatusMenu({
      id:'statePicker',trigger,labels:stageNames,current:stageCode(t),flags,focus,resolveAnchor,
      commandKey:commandKey?((type,key)=>commandKey(t,type,key,slot)):null,
      select(key){
        if((key==='doing'||key==='done')&&d.live?.blockerCount?.(t.id)){
          throw Error('请先完成前置任务。');
        }
        closeStatusMenu();
        save(t,key,key==='done'?'完成':stageNames[key]);
        const next=resolveAnchor?.();if(next?.isConnected)next.focus({preventScroll:true});
      },
      flag(key,value){
        if(setMarker)setMarker(t,key,value);
        else {t[key]=value;render()}
      },
      schedule:arrange&&isOpenTask(t)?{
        label,time:slot?.start,
        title:slot?slot.date+' '+slot.start+' – '+slot.end:label,run:()=>arrange(t,slot)
      }:null
    });
  }
  function activate(event){
    if(event.type==='keydown'&&(event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||
       !['ArrowDown','ArrowUp'].includes(event.key)))return;
    const cell=event.target.closest('[data-preview-stage]');if(!cell)return;
    const id=cell.dataset.previewStage,t=d.tasks.find(x=>x.id===id);if(!t)return;
    event.preventDefault();event.stopImmediatePropagation();
    const root=cell.closest('dialog')||document;
    const find=()=>root.querySelector('[data-preview-stage="'+CSS.escape(id)+'"]');
    open(cell,t,event.key==='ArrowUp'?'last':event.key==='ArrowDown'?'first':'selected',find);
  }
  document.addEventListener('click',activate,true);
  document.addEventListener('keydown',activate,true);
  return open;
}
