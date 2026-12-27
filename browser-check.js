// Loaded only by the local test server, under a temporary browser profile.
const check = (ok, message) => { if (!ok) throw new Error(message); };
const waitFor = async condition => {
  for (let n = 0; n < 300; n++) {
    const result = condition();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error('Timed out in ' + location.hash);
};

async function exercise() {
  const links = [...document.querySelectorAll('header nav a')];
  check(links.length === 8, 'Expected eight layout links');
  const toggle = document.querySelector('#review-toggle');
  toggle.click();
  const guide = [...document.querySelectorAll('#review-rail a')];
  check(guide.map(a => a.hash).join() === links.map(a => a.hash).join(), 'Guide links differ');
  toggle.click();
  for (const link of links) {
    const id = link.hash.slice(1);
    link.click();
    const doc = await waitFor(() => {
      const frame = document.querySelector('iframe.show');
      const content = frame?.contentDocument;
      return content?.location.pathname === '/' + id + '.html' &&
        content.readyState === 'complete' && content.querySelector('main button') && content;
    });
    check(document.querySelectorAll('iframe.show').length === 1, id + ' frame count');
    check(document.querySelector('#full').href === doc.URL, id + ' standalone link');
    const toolbar = doc.querySelector('.jumps, .shell nav, header.top nav, #top nav');
    for (const label of ['任务', '项目', '日历', '笔记']) {
      const control = [...toolbar.querySelectorAll('button')].find(button =>
        button.getClientRects().length && (button.getAttribute('aria-label') || button.textContent.trim()) === label
      );
      check(control, id + ' missing shortcut ' + label);
      control.click();
      const dialog = await waitFor(() => doc.querySelector('dialog[open]'));
      check(dialog.querySelectorAll('button').length > 1, id + ' empty dialog ' + label);
      const close = [...dialog.querySelectorAll('button')].find(button =>
        /^关闭(窗口)?$/.test(button.getAttribute('aria-label') || button.textContent.trim())
      );
      check(close, id + ' missing close button');
      close.click();
      await waitFor(() => !doc.querySelector('dialog[open]'));
    }
  }
  document.querySelector('#review-theme').click();
  const choices = document.querySelectorAll('dialog[open] [data-wb-choose-palette]');
  check(choices.length === 12, 'Expected twelve palettes');
  choices[2].click();
  document.querySelector('[data-wb-choose-mode="dark"]').click();
  for (const frame of document.querySelectorAll('iframe')) {
    const state = frame.contentDocument.documentElement.dataset;
    check(state.wbPalette === choices[2].dataset.wbChoosePalette && state.wbSurface === 'dark', 'Theme did not propagate');
  }
  document.querySelector('[data-wb-close]').click();
  const previous = document.querySelector('iframe.show').contentDocument;
  document.querySelector('#again').click();
  await waitFor(() => {
    const doc = document.querySelector('iframe.show').contentDocument;
    return doc !== previous && doc.querySelector('main button');
  });
}

try {
  await exercise();
  document.documentElement.dataset.check = 'pass';
} catch (error) {
  document.documentElement.dataset.check = error.message;
}
