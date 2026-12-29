// Only format values provided by the shared planner. Don't move controls out
// of their containers: labels, keyboard order and live updates belong to it.
export function bindInspector(root,reading){
  const capacity=root.querySelector('.pl-inspector .pl-capacity');
  if(!capacity||capacity.hasAttribute('data-ap-ready'))return;
  capacity.dataset.apReady='';
  // A successful submission closes the form. A validation message replaces
  // the original hint in place, including for periods with no free reading.
  const status=root.querySelector('.pl-window-form [role=status]');
  if(status){
    const hint=status.textContent;
    new MutationObserver(()=>status.classList.toggle('ap-invalid',status.textContent!==hint))
      .observe(status,{childList:true});
  }
  const free=capacity.querySelector('.pl-cap-free');
  const value=free?.querySelector('b');
  if(!value)return;

  // Keep the original text and units accessible. Each minute update replaces
  // the numeric content, so reapply the same emphasis to its first number.
  const format=()=>{
    const text=value.textContent;
    const number=text.match(/^\d+/)?.[0];
    if(!number||value.childElementCount)return;
    const digits=document.createElement('span');
    digits.textContent=number;
    value.replaceChildren(digits,text.slice(number.length));
  };
  format();
  if(!reading)return;
  const meter=document.createElement('span');
  meter.className='ap-load-meter';
  meter.setAttribute('aria-hidden','true');
  const used=document.createElement('i'),rest=document.createElement('i');
  meter.append(used,rest);
  free.after(meter);

  const results=root.querySelector('.pl-results');
  function warnings(){
    if(!results)return;
    const split=new Set(reading.split);
    const message=reading.free?'超出最长空档，需拆分或改期':'可用时段已满，需改期';
    for(const card of results.querySelectorAll('.pl-card[data-pl-task]')){
      let warning=card.querySelector('.ap-split-warning');
      if(!split.has(card.dataset.plTask)){
        if(warning&&card.getAttribute('aria-description')===warning.textContent)
          card.removeAttribute('aria-description');
        warning?.remove();
        continue;
      }
      if(!warning){
        warning=document.createElement('span');
        warning.className='ap-split-warning';
        card.append(warning);
      }
      if(warning.textContent!==message){
        if(!card.hasAttribute('aria-description')||card.getAttribute('aria-description')===warning.textContent)
          card.setAttribute('aria-description',message);
        warning.textContent=message;
      }
    }
  }
  function refresh(stats){
    if(!stats)return;
    reading=stats;
    format();
    // Under budget, show estimated time and free time. Over budget, the
    // second segment is the shortfall, measured against total demand.
    const {free,minutes}=reading;
    const fit=Math.min(free,minutes),difference=Math.abs(free-minutes);
    meter.classList.toggle('ap-over',minutes>free);
    meter.hidden=!fit&&!difference;
    used.hidden=!fit;
    rest.hidden=!difference;
    used.style.flexGrow=fit;
    rest.style.flexGrow=difference;
    warnings();
  }
  refresh(reading);
  if(results)new MutationObserver(warnings).observe(results,{childList:true});
  root.addEventListener('desk:planner-capacity',event=>refresh(event.detail));
}
