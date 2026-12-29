import {mountGrid} from './grid.js';
import {bindInspector} from './inspector.js';

// The shared calendar owns every control, including the date field, drawer,
// layout preference and timeline measurement. Only decorate its readings.
document.addEventListener('desk:planner-mounted',event=>{
  const shell=event.target;
  if(!shell.matches('[data-plan-root]'))return;
  bindInspector(shell,event.detail?.capacity);
  mountGrid(shell);
});

// Use the native date value in all calendar views. Keep the original heading
// and input in place so the calendar can restore keyboard focus on redraw.
const desk=document.getElementById('desk');
function labelMonth(){
  const toolbar=desk.querySelector('.cal-toolbar');
  const title=toolbar?.querySelector('h1');
  const value=toolbar?.querySelector('#date-jump')?.value;
  if(!title||!value)return;
  const [year,month]=value.split('-');
  title.dataset.apMonth=year+'年'+Number(month)+'月';
  title.setAttribute('aria-label',title.textContent.trim()+' · '+title.dataset.apMonth);
}
if(desk){
  labelMonth();
  new MutationObserver(labelMonth).observe(desk,{childList:true});
}
