// This module decorates the mounted planner. The planner owns both the clock
// and the task list, including their click, input and drag handlers.
export function bindInspector(root, readings) {
  const capacity = root.querySelector('.ap-side .pl-capacity');
  if (!capacity || capacity.hasAttribute('data-ap-ready')) return;
  capacity.dataset.apReady = '';
  const details = capacity.querySelector('.pl-cap-details');
  details?.addEventListener('toggle', () => window.dispatchEvent(new Event('resize')));
  const status = root.querySelector('.ap-side .pl-window-form [role=status]');
  if (status) {
    new MutationObserver(() => status.classList.add('ap-invalid')).observe(status, { childList: true });
  }
  const label = capacity.querySelector('.pl-cap-free');
  const reading = label?.querySelector('b');
  if (!reading) return;

  const heading = document.createElement('span');
  heading.className = 'ap-cap-title';
  heading.textContent = label.firstChild.textContent.trim();
  const figure = document.createElement('span');
  figure.className = 'ap-figure';
  label.replaceChildren(heading, reading);
  label.before(figure);
  figure.append(label);
  const start = capacity.querySelector('.pl-cap-now')?.parentElement;
  if (start) figure.append(start);

  // Keep the planner's exact hours and minutes. Only enlarge the leading
  // number, including on days with fewer than 60 minutes left.
  function formatReading() {
    const text = reading.textContent;
    const digits = text.match(/^\d+/)?.[0];
    if (!digits) return;
    const value = document.createElement('span');
    value.textContent = digits;
    reading.replaceChildren(value, text.slice(digits.length));
  }
  formatReading();

  if (!readings) return;
  const unknown = capacity.querySelector('.pl-cap-unknown');
  if (unknown) {
    const foot = document.createElement('span');
    foot.className = 'ap-cap-foot';
    unknown.before(foot);
    foot.append(unknown, capacity.querySelector('.pl-window-button'));
  }
  const meter = document.createElement('span');
  meter.className = 'ap-load-meter';
  meter.setAttribute('aria-hidden', 'true');
  meter.append(document.createElement('i'), document.createElement('i'));
  figure.after(meter);
  function paintMeter() {
    const {free,minutes:planned} = readings;
    // Under budget, the bar divides available time into planned and spare.
    // Over budget, it divides estimated work into what fits and the excess.
    meter.classList.toggle('ap-over', planned > free);
    const fit = Math.min(planned, free);
    const difference = Math.abs(free - planned);
    meter.firstElementChild.hidden = !fit;
    meter.lastElementChild.hidden = !difference;
    meter.firstElementChild.style.flexGrow = fit;
    meter.lastElementChild.style.flexGrow = difference;
  }
  paintMeter();

  // Use the model's weekly commitments and longest gap. A drawer filter
  // changes which cards are present, never which commitments exceed the gap.
  const results = root.querySelector('.ap-side .pl-results');
  function markLongTasks() {
    const split = new Set(readings.split);
    const message = readings.free ? '超出最长空档，需拆分或改期' : '可用时段已满，需改期';
    for (const card of results.querySelectorAll('.pl-card[data-pl-task]')) {
      let warning = card.querySelector('.ap-split-warning');
      if (!split.has(card.dataset.plTask)) {
        if (warning) {
          warning.remove();
          card.removeAttribute('aria-description');
        }
        continue;
      }
      if (!warning) {
        warning = document.createElement('span');
        warning.className = 'ap-split-warning';
        warning.innerHTML = '<svg aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 14v-3Q8 9 6 7L2 3m0 4V3h4m4 4 4-4m-4 0h4v4"/></svg>';
        warning.append(document.createTextNode(''));
        card.append(warning);
      }
      if (warning.lastChild.data !== message) {
        warning.lastChild.data = message;
        card.setAttribute('aria-description', message);
      }
    }
  }
  if (results) {
    markLongTasks();
    new MutationObserver(markLongTasks).observe(results, { childList: true });
  }

  // Observe only the readings written by updateCapacity, leaving the form,
  // search field, open details and drag state intact on minute boundaries.
  root.addEventListener('desk:planner-capacity', event => {
    readings = event.detail;
    formatReading();
    paintMeter();
    if (results) markLongTasks();
  });
}
