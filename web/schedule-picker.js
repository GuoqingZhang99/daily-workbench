// Each host owns the booking and its conflict rules. This control edits the
// existing time input only. Moving the cursor never writes an appointment.
const day = 1440;
const pad = n => String(n).padStart(2, '0');
const clock = n => pad(Math.floor(n / 60)) + ':' + pad(n % 60);
const mins = t => /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(t)
  ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : NaN;
const pct = n => (100 * n / day) + '%';

// Layouts keep one row per appointment. A timeline can use the lane index
// for overlapping bars. Calendar occupancy counts the union of busy minutes.
export function timeLanes(slots){
  const days=new Map(),byId=new Map();
  for(const slot of slots){
    const start=mins(slot.start??slot.time);
    const end=slot.end?mins(slot.end):start+slot.minutes;
    if(!(start>=0&&start<end&&end<=day))continue;
    const key=slot.date??slot.day??'';
    if(!days.has(key))days.set(key,[]);
    days.get(key).push({id:slot.id,start,end,busy:slot.busy!==false});
  }
  let busy=0;
  for(const bars of days.values()){
    bars.sort((a,b)=>a.start-b.start||b.end-a.end);
    let latest=0,occupied=0;
    const ends=[],group=[];
    const finish=()=>{
      for(const entry of group)entry.count=ends.length;
      ends.length=0;group.length=0;
    };
    for(const {id,start,end,busy:blocks} of bars){
      if(start>=latest)finish();
      const index=ends.findIndex(value=>value<=start);
      const lane=index<0?ends.length:index;
      ends[lane]=end;
      const entry={lane,count:1};
      byId.set(id,entry);group.push(entry);
      latest=Math.max(latest,end);
      if(blocks){
        busy+=Math.max(0,end-Math.max(start,occupied));
        occupied=Math.max(occupied,end);
      }
    }
    finish();
  }
  return {byId,busy};
}

if (typeof document !== 'undefined' && !document.querySelector('link[data-schedule-picker]')) {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.dataset.schedulePicker = '';
  link.href = new URL('./schedule-picker.css', import.meta.url).href;
  document.head.append(link);
}

// Read the same busy intervals as the host. Never import titles, tokens or
// other calendar data into the timeline. Each gap gets one suggested start.
export function scheduleOptions({slots, minutes, at, from = 0, until = day, omit}) {
  const busy = [];
  const raw = slots.filter(row => row.busy !== false).map(row => {
    const start = mins(row.start ?? row.time);
    return [start, row.end ? mins(row.end) : start + row.minutes];
  }).filter(([start,end]) => start >= 0 && end > start && end <= day).sort((a,b) => a[0] - b[0]);
  for (const [start, end] of raw) {
    const previous = busy.at(-1);
    if (previous && previous[1] >= start) previous[1] = Math.max(previous[1], end);
    else busy.push([start, end]);
  }
  const valid = Number.isInteger(minutes) && minutes > 0 && minutes <= day;
  const conflict = valid && (at + minutes > day || busy.some(([start,end]) => start < at + minutes && end > at));
  const origin = Number.isFinite(at) ? at : 540;
  const choices = [], more = [], omitted = mins(omit);
  let left = from;
  if (valid) for (const [start, end] of [...busy, [day, day]]) {
    const last = Math.min(until, start) - minutes;
    if (last >= left) {
      const first = Math.min(last, Math.max(left, origin));
      // Offer nearby quarter-hours in a long free stretch. Never round a
      // boundary that only just fits the task (e.g. 14:07 to 14:32).
      const near = Math.round(first / 15) * 15;
      const candidates = [...new Set([first,near,near-15,near+15,near-30,near+30,left,last])]
        .filter(t => t >= left && t <= last && t !== omitted)
        .sort((a,b) => Math.abs(a-origin) - Math.abs(b-origin) || a-b);
      if (candidates.length) choices.push(candidates.shift());
      more.push(...candidates);
    }
    left = Math.max(left, end);
    if (left >= until) break;
  }
  const nearby = (a,b) => Math.abs(a-origin) - Math.abs(b-origin) || a-b;
  const starts = choices.sort(nearby).concat(more.sort(nearby)).slice(0, 3).sort((a,b) => a-b);
  return {busy, starts, conflict, valid};
}

const controls = new WeakMap();
function mount(input, before) {
  const root = document.createElement('div');
  root.className = 'sp-picker';
  root.innerHTML = `
    <div class="sp-axis">
      <button type="button" data-shift="-5" aria-label="提前 5 分钟">−5 分</button>
      <div class="sp-slider" role="slider" tabindex="0" aria-label="开始时间" aria-valuemin="0"
        aria-valuemax="1439" title="点按或拖动选时，方向键微调一分钟，按住 Shift 调整五分钟">
        <div class="sp-track"><div class="sp-busy"></div><div class="sp-selection"></div></div>
        <div class="sp-ticks" aria-hidden="true"><span>00</span><span>06</span><span>12</span><span>18</span><span>24</span></div>
      </div>
      <button type="button" data-shift="5" aria-label="推后 5 分钟">+5 分</button>
    </div>
    <div class="sp-gaps" role="group" aria-label="可选空档">
      <span>可选空档</span>
      <button type="button"></button><button type="button"></button><button type="button"></button>
      <span class="sp-empty"></span>
    </div>`;
  input.classList.add('sp-exact');
  before.before(root);
  const slider = root.querySelector('.sp-slider');
  const set = t => {
    const next = clock(Math.max(0, Math.min(day - 1, t)));
    if (input.value === next) return;
    input.value = next;
    input.dispatchEvent(new Event('input', {bubbles:true}));
  };
  const current = () => input.value ? mins(input.value) : 540;
  root.addEventListener('click', e => {
    const button = e.target.closest('button');
    if (!button) return;
    e.stopPropagation();
    if (button.dataset.shift) set(current() + Number(button.dataset.shift));
    else set(Number(button.dataset.start));
  });
  slider.addEventListener('keydown', e => {
    const amount = e.shiftKey ? 5 : 1;
    const steps = {ArrowLeft:-amount, ArrowDown:-amount, ArrowRight:amount, ArrowUp:amount, PageUp:60, PageDown:-60};
    const value = e.key === 'Home' ? 0 : e.key === 'End' ? day - 1 :
      Object.hasOwn(steps,e.key) ? current() + steps[e.key] : null;
    if (value === null) return;
    e.preventDefault();
    e.stopPropagation();
    set(value);
  });
  function point(e) {
    const r = slider.getBoundingClientRect();
    if (r.width) set(5 * Math.round((e.clientX - r.left) / r.width * day / 5));
  }
  slider.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button !== 0) return;
    e.preventDefault();
    slider.focus({preventScroll:true});
    slider.setPointerCapture(e.pointerId);
    point(e);
  });
  slider.addEventListener('pointermove', e => {
    if (slider.hasPointerCapture(e.pointerId)) point(e);
  });
  return {root, slider, track:root.querySelector('.sp-busy'), marker:root.querySelector('.sp-selection'),
    chips:[...root.querySelectorAll('.sp-gaps button')], empty:root.querySelector('.sp-empty'),
    back:root.querySelector('[data-shift="-5"]'), forward:root.querySelector('[data-shift="5"]')};
}

// Call after changing the time, duration, date, or moving an existing block.
// Keeping the same DOM nodes preserves keyboard focus and pointer capture.
export function renderSchedulePicker(input, before, options) {
  if (!controls.has(input)) controls.set(input, mount(input, before));
  const {root, slider, track, marker, chips, empty, back, forward} = controls.get(input);
  const at = mins(input.value), {minutes} = options;
  const {busy, starts, conflict, valid} = scheduleOptions({...options, at});
  const selected = Number.isFinite(at);
  const key = JSON.stringify(busy);
  if (track.dataset.spans !== key) {
    track.dataset.spans = key;
    track.innerHTML = busy.map(([a,b]) => '<i style="left:'+pct(a)+';width:'+pct(b-a)+'"></i>').join('');
  }
  marker.hidden = !selected;
  if (selected) {
    marker.style.left = pct(at);
    marker.style.width = pct(valid ? Math.min(minutes,day-at) : 0);
  }
  slider.setAttribute('aria-valuenow', String(selected ? at : 540));
  slider.setAttribute('aria-valuetext', selected ? clock(at) : '未选时间');
  root.toggleAttribute('data-conflict', conflict);
  back.disabled = selected && at < 5;
  forward.disabled = selected && at > day - 6;
  chips.forEach((button, index) => {
    const t = starts[index];
    button.hidden = t === undefined;
    if (button.hidden) return;
    button.textContent = clock(t);
    button.dataset.start = String(t);
    button.setAttribute('aria-pressed', String(t === at));
    button.title = clock(t)+' 至 '+clock(t + minutes);
    button.setAttribute('aria-label',button.title);
  });
  empty.hidden = starts.length > 0;
  if (!empty.hidden) empty.textContent = valid ? '暂无合适空档' : '请填写有效时长';
}
