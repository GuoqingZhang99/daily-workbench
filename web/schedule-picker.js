// Each host owns the booking and its conflict rules. This control edits the
// existing time input only. Moving the cursor never writes an appointment.
const day = 1440;
const pad = n => String(n).padStart(2, '0');
const clock = n => pad(Math.floor(n / 60)) + ':' + pad(n % 60);
const mins = t => /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(t)
  ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : NaN;
const pct = n => (100 * n / day) + '%';

// Wall-clock minutes in the workspace. Midnight is the exclusive end of
// the current day. A manual start or an appointment need not lie on the grid.
export const defaultScheduleWindow = Object.freeze({start:540, end:1080, step:15});
export const scheduleStep = (w, altKey = false) => altKey || (w?.step ?? w) === 5 ? 5 : 15;

function parseWindow(value, fallbackStep = defaultScheduleWindow.step) {
  if (!value) return null;
  const {start, step = fallbackStep} = value, end = value.end === 0 ? day : value.end;
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || start >= end ||
      end > day || (step !== 5 && step !== 15)) return null;
  return {start, end, step};
}

export function scheduleWindowKey(scope) {
  const id = typeof scope === 'string' ? scope : scope?.workspace ?? scope?.live?.workspace;
  return typeof id === 'string' && id.trim() ? 'desk:' + id + ':schedule-window' : null;
}

export function scheduleWindow(scope, override) {
  const key = scheduleWindowKey(scope);
  let saved;
  if (key) try { saved = parseWindow(JSON.parse(localStorage.getItem(key))); } catch {}
  return parseWindow(override, saved?.step) ?? saved ?? {...defaultScheduleWindow};
}

const scheduleWindowEvent = 'desk:schedule-window';
export function saveScheduleWindow(scope, value) {
  const key = scheduleWindowKey(scope);
  if (!key) return false;
  const next = value === null ? null : parseWindow(value, scheduleWindow(scope).step);
  if (value !== null && !next) return false;
  try {
    if (next) localStorage.setItem(key, JSON.stringify(next));
    else localStorage.removeItem(key);
  } catch { return false; }
  // Native storage events go only to other documents on the same origin.
  globalThis.window?.dispatchEvent(new CustomEvent(scheduleWindowEvent, {detail:key}));
  return true;
}

export function watchScheduleWindow(scope, callback) {
  const key = scheduleWindowKey(scope), host = globalThis.window;
  if (!key || !host) return () => {};
  let previous = scheduleWindow(scope);
  function refresh(event) {
    const incoming = event.type === scheduleWindowEvent ? event.detail : event.key;
    if (incoming !== null && incoming !== key) return;
    const next = scheduleWindow(scope);
    if (next.start === previous.start && next.end === previous.end && next.step === previous.step) return;
    previous = next;
    callback(next);
  }
  host.addEventListener('storage', refresh);
  host.addEventListener(scheduleWindowEvent, refresh);
  return () => {
    host.removeEventListener('storage', refresh);
    host.removeEventListener(scheduleWindowEvent, refresh);
  };
}

export function scheduleRange(w, date, today, nowMinute = 0) {
  const {start, end, step} = parseWindow(w) ?? defaultScheduleWindow;
  const earliest = date < today ? end : date === today ? nowMinute : 0;
  return {from:Math.min(end, Math.max(start, earliest)), until:end, step};
}

// The home layouts supply start/end, the calendar supplies time/minutes.
function slotBounds(slot) {
  const start = mins(slot.start ?? slot.time);
  const end = slot.end ? mins(slot.end) : start + slot.minutes;
  return Number.isInteger(end) && start >= 0 && start < end && end <= day ? {start, end} : null;
}

// The caller selects one task and one day or week. Count the union of its
// reservations, keeping elapsed time distinct from actual task completion.
export function reserveCoverage(slots, {estimate, today, minute}) {
  estimate = Number.isInteger(estimate) && estimate > 0 ? estimate : 0;
  const spans = [];
  for (const slot of slots) {
    const date = slot.date ?? slot.day;
    if (!date || slot.google || slot.busy === false) continue;
    const span = slotBounds(slot);
    if (span) spans.push({slot, date, ...span});
  }
  spans.sort((a,b) => a.date.localeCompare(b.date) || a.start-b.start || b.end-a.end);
  let booked = 0, elapsed = 0, previousDay, until = 0;
  for (const {date, start, end} of spans) {
    if (date !== previousDay) { previousDay = date; until = 0; }
    const from = Math.max(start, until);
    if (end <= from) continue;
    booked += end - from;
    if (date < today) elapsed += end - from;
    else if (date === today) elapsed += Math.max(0, Math.min(end, minute) - from);
    until = end;
  }
  const remaining = estimate ? Math.max(0, estimate - booked) : null;
  const status = !booked ? 'unbooked' : !estimate ? 'unknown' : remaining ? 'partial' : 'covered';
  return {first:spans[0]?.slot ?? null, estimate, booked, elapsed, future:booked-elapsed,
    remaining, status, needsEstimate:!estimate, review:booked > 0 && booked === elapsed};
}

// Layouts keep one row per appointment. A timeline can use the lane index
// for overlapping bars. Calendar occupancy counts the union of busy minutes.
export function timeLanes(slots){
  const days=new Map(),byId=new Map();
  for(const slot of slots){
    const span=slotBounds(slot);
    if(!span)continue;
    const key=slot.date??slot.day??'';
    if(!days.has(key))days.set(key,[]);
    days.get(key).push({id:slot.id,...span,busy:slot.busy!==false});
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

// Keep the full busy layer for conflict feedback, even outside working hours.
function busyIntervals({slots = [], day:date, ignoreId}) {
  const raw = [], busy = [];
  for (const slot of slots) {
    if (slot.busy === false || (date != null && (slot.date ?? slot.day) !== date) ||
        (ignoreId != null && slot.id === ignoreId)) continue;
    const span = slotBounds(slot);
    if (span) raw.push(span);
  }
  raw.sort((a,b) => a.start-b.start);
  for (const {start, end} of raw) {
    const previous = busy.at(-1);
    if (previous && previous[1] >= start) previous[1] = Math.max(previous[1], end);
    else busy.push([start, end]);
  }
  return busy;
}

function gapsWithin(busy, from, until) {
  const gaps = [];
  if (!Number.isInteger(from) || !Number.isInteger(until) || from < 0 || from >= until || until > day) return gaps;
  let left = from;
  for (const [start, end] of busy) {
    if (start >= until) break;
    if (start > left) gaps.push({start:left, end:start});
    left = Math.max(left, end);
    if (left >= until) return gaps;
  }
  if (left < until) gaps.push({start:left, end:until});
  return gaps;
}

export function scheduleGaps(options) {
  const {from = defaultScheduleWindow.start, until = defaultScheduleWindow.end} = options;
  return gapsWithin(busyIntervals(options), from, until);
}

// Prefer the earliest grid start on the selected day. If no grid start
// fits, the first real gap can still fit the task down to the minute.
export function suggestStart(options) {
  const {minutes} = options, step = scheduleStep(options);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > day) return null;
  let exact = null;
  for (const {start, end} of scheduleGaps(options)) {
    if (end - start < minutes) continue;
    const aligned = Math.ceil(start / step) * step;
    if (aligned + minutes <= end) return aligned;
    exact ??= start;
  }
  return exact;
}

// Each gap gets one suggested start before we fill any remaining chips.
export function scheduleOptions(options) {
  const {minutes, at, from = 0, until = day, omit} = options;
  const busy = busyIntervals(options), step = scheduleStep(options);
  const valid = Number.isInteger(minutes) && minutes > 0 && minutes <= day;
  const conflict = valid && (at + minutes > day || busy.some(([start,end]) => start < at + minutes && end > at));
  const origin = Number.isFinite(at) ? at : 540;
  const choices = [], more = [], omitted = mins(omit);
  if (valid) for (const {start:left, end} of gapsWithin(busy, from, until)) {
    const last = end - minutes;
    if (last >= left) {
      const first = Math.min(last, Math.max(left, origin));
      // Offer nearby grid points in a long free stretch. Never round a
      // boundary that only just fits the task (e.g. 14:07 to 14:32).
      const near = Math.round(first / step) * step;
      const candidates = [...new Set([first,near,near-step,near+step,near-2*step,near+2*step,left,last])]
        .filter(t => t >= left && t <= last && t !== omitted)
        .sort((a,b) => Math.abs(a-origin) - Math.abs(b-origin) || a-b);
      if (candidates.length) choices.push(candidates.shift());
      more.push(...candidates);
    }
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
        aria-valuemax="1439" title="点按或拖动选时，按住 Alt 按 5 分钟调整。方向键微调 1 分钟，Shift 加方向键调整 5 分钟">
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
    const step = scheduleStep(Number(slider.dataset.step), e.altKey);
    if (r.width) set(step * Math.round((e.clientX - r.left) / r.width * day / step));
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
  slider.dataset.step = String(scheduleStep(options));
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
