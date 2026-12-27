import { layouts, layoutById } from './layout-catalog.js';
import { art } from './icons.js';
import './preview-theme.js';

const nav = document.querySelector('header nav');
const guide = document.querySelector('#review-rail');
const toggle = document.querySelector('#review-toggle');
const dismiss = document.querySelector('#review-dismiss');
const reset = document.querySelector('#again');
const full = document.querySelector('#full');
const narrow = matchMedia('(max-width: 950px)');
const frames = new Map();
const preference = 'daily-workbench:last-layout';

toggle.insertAdjacentHTML('afterbegin', art('toggle', 16));
function setGuide(open) {
  guide.hidden = dismiss.hidden = !open;
  toggle.setAttribute('aria-expanded', String(open));
  toggle.title = open ? '收起排版指南' : '展开排版指南';
  toggle.setAttribute('aria-label', toggle.title);
  document.body.classList.toggle('guide-open', open);
}
toggle.onclick = () => setGuide(guide.hidden);
dismiss.onclick = () => { setGuide(false); toggle.focus(); };
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !guide.hidden && !document.querySelector('dialog[open]')) dismiss.click();
});
setGuide(false);

for (const [index, { id, name, special }] of layouts.entries()) {
  const link = document.createElement('a');
  link.href = '#' + id;
  link.title = (index + 1) + ' · ' + name;
  link.setAttribute('aria-label', (index + 1) + ' ' + name);
  link.innerHTML = '<small></small><span></span>';
  link.firstElementChild.textContent = index + 1;
  link.lastElementChild.textContent = name;
  nav.append(link);
  const option = link.cloneNode(true);
  const description = document.createElement('em');
  description.textContent = special;
  option.append(description);
  guide.querySelector('.choices').append(option);
}

document.addEventListener('click', event => {
  const link = event.target.closest('a[href^="#"]');
  if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey ||
      event.ctrlKey || event.altKey || event.shiftKey) return;
  try { localStorage.setItem(preference, link.hash.slice(1)); } catch {}
  if (narrow.matches && !guide.hidden) dismiss.click();
});

function show() {
  let layout = layoutById.get(location.hash.slice(1));
  if (!location.hash) {
    try { layout = layoutById.get(localStorage.getItem(preference)); } catch {}
  }
  const { id, name } = layout ?? layouts[0];
  if (location.hash !== '#' + id) history.replaceState(null, '', '#' + id);
  document.title = '日常工作台 · ' + name;
  for (const link of document.querySelectorAll('a[href^="#"]')) {
    if (link.hash === location.hash) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  for (const frame of frames.values()) frame.classList.remove('show');
  const path = './' + id + '.html';
  if (!frames.has(id)) {
    const frame = document.createElement('iframe');
    frame.title = document.title;
    frame.src = path;
    frames.set(id, frame);
    document.body.append(frame);
  }
  const selected = frames.get(id);
  selected.classList.add('show');
  full.href = path;
  reset.onclick = () => { selected.src = path; };
}

window.addEventListener('hashchange', show);
show();
