/* The shared planner owns the clock, density, scrolling and drag geometry.
   This layer only labels the columns and decorates read-only events. */
export function mountGrid(shell) {
  const timeline = shell.querySelector('.pl-panel-scroll');
  if (!timeline) return;
  const grid = timeline.querySelector('.pl-grid');
  const box = timeline.closest('.pl-gridbox');
  const heading = box.querySelector('.pl-gridhead');
  const days = [...heading.querySelectorAll('[data-pl-day]')];
  const today = heading.querySelector('.pl-real')?.dataset.plDay;
  for (const col of grid.querySelectorAll('[data-pl-col]')) {
    col.toggleAttribute('data-ap-today', col.dataset.plCol === today);
    col.toggleAttribute('data-ap-weekend', days.findIndex(d => d.dataset.plDay === col.dataset.plCol) >= 5);
  }
  // In a narrow column the repeated source name used to hide the whole
  // event title. Keep the lock, tooltip and original accessible text.
  for (const label of box.querySelectorAll('.pl-all-days .pl-google')) {
    const text = label.lastChild;
    if (text?.nodeType !== Node.TEXT_NODE) continue;
    const prefix = text.data.match(/^\s*Google 日历 · (?=\S)/);
    if (!prefix) continue;
    const source = document.createElement('span');
    source.className = 'ap-slot-source';
    text.splitText(prefix[0].length);
    text.before(source);
    source.append(text);
  }
}
