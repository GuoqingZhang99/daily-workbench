import assert from 'node:assert/strict';
import test from 'node:test';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { serve } from './server.mjs';
import { assets, layouts } from './assets.mjs';
import { layoutById } from './public/layout-catalog.js';
import { makeDesk } from './public/dense.js';

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
async function listen(t, handler = serve) {
  const server = createServer(handler);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}

test('eight independently addressable layouts and their static dependencies', async t => {
  const host = await listen(t);
  assert.equal(layouts.length, 8);
  assert.deepEqual([...layoutById.keys()], layouts);
  assert.deepEqual(readdirSync(new URL('./public/', import.meta.url)).sort(), [...assets].sort());
  const home = await fetch(host);
  assert.equal(await home.text(), read('./public/latest.html'));
  for (const name of assets) {
    const response = await fetch(host + '/' + name);
    assert.equal(response.status, 200, name);
    assert.match(response.headers.get('content-security-policy'), /connect-src 'none'/);
    const content = await response.text();
    assert.equal(content, read('./public/' + name), name);
    if (name.endsWith('.html')) {
      assert.match(content, /<script type="module" src="/, name);
      assert.doesNotMatch(content, /<script[^>]*>\s*[^<\s]/);
    }
    for (const [, dep] of content.matchAll(/['"](?:\.\/)?([\w-]+\.(?:js|css|html|svg|png))['"]/g)) {
      assert.ok(assets.includes(dep), name + ' missing dependency ' + dep);
    }
    assert.doesNotMatch(content, /(?:https?|wss?|file):\/\//i, name);
  }
  for (const path of ['/server.mjs', '/package.json', '/browser-check.js', '/unknown.js', '/nested/latest.html']) {
    assert.equal((await fetch(host + path)).status, 404, path);
  }
  assert.equal((await fetch(host, { method: 'POST' })).status, 405);
  assert.equal((await fetch(host, { method: 'HEAD' })).status, 200);
});

test('example edits and linked schedules stay local to one layout', () => {
  const first = makeDesk(), untouched = makeDesk();
  const slot = first.slots.find(item => item.taskId && !item.done);
  const task = first.tasks.find(item => item.id === slot.taskId);
  first.toggle(task.id);
  assert.equal(task.done, true);
  assert.equal(slot.done, true);
  first.addTask('示例新增事项');
  assert.equal(first.tasks.length, untouched.tasks.length + 1);
  assert.deepEqual(untouched.tasks, makeDesk().tasks);
  assert.deepEqual(untouched.slots, makeDesk().slots);
});

const browser = process.env.CHROME_BIN || [
  ...[process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean).flatMap(root => [
    join(root, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
  ]),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'
].find(existsSync);
test('browser opens all layouts, 32 shortcuts, themes and reset', {
  skip: !browser && 'Set CHROME_BIN to an installed Chromium-compatible browser'
}, async t => {
  const host = await listen(t, (req, res) => {
    if (req.url === '/check.html') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.end(read('./public/latest.html').replace('</body>', '<script type="module" src="./browser-check.js"></script></body>'));
    }
    if (req.url === '/browser-check.js') {
      res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
      return res.end(read('./browser-check.js'));
    }
    serve(req, res);
  });
  const profile = mkdtempSync(join(tmpdir(), 'daily-workbench-'));
  t.after(() => rmSync(profile, { recursive: true, force: true, maxRetries: 5 }));
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
    '--disable-sync', '--disable-extensions', '--user-data-dir=' + profile, '--window-size=1440,900',
    '--dump-dom', '--virtual-time-budget=30000', host + '/check.html'
  ], { windowsHide: true, timeout: 60000, maxBuffer: 2 * 1024 * 1024 });
  assert.equal(stdout.match(/data-check="([^"]+)"/)?.[1] ?? 'Browser check did not finish', 'pass');
});
