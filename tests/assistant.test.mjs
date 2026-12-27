import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { Store } from '../server/store.mjs';
import { deskServer } from '../server/http.mjs';
import { uid } from '../server/domain.mjs';
import { ask, capabilities, configure } from '../server/assistant.mjs';

const model = 'example:tiny';
const answer = { answer: '示例回答', citations: [] };
const proposal = { actions: [{ op: 'task', title: '检查灯光' }], question: '' };
const addLight = { message: '新建任务“检查灯光”' };
const code = expected => error => error.code === expected;

function temporary(t, close) {
  const base = realpathSync(tmpdir());
  const root = mkdtempSync(join(base, 'daily-model-test-'));
  t.after(() => {
    close?.();
    assert.equal(realpathSync(root), root);
    assert.equal(dirname(root), base);
    rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  });
  return root;
}

function workspace(t) {
  const root = temporary(t, () => store.close());
  let now = Date.parse('2026-01-12T09:00:00Z');
  const open = () => new Store(root, { zone: 'UTC', now: () => new Date(now).toISOString() });
  let store = open();
  return {
    get store() { return store; },
    reopen() { store.close(); store = open(); },
    advance() { now += 16 * 60000; },
    create(...items) {
      const actions = items.map(fields => ({ op: 'create', ...fields }));
      return store.execute({ actions, base: store.epoch(), requestId: uid() }).result.map(row => row.id);
    }
  };
}

// Only the ephemeral HTTP listener in this test receives requests.
async function mock(t) {
  const api = {
    requests: [],
    models: [{ name: model }, { name: 'lab/custom:2b' }],
    show: () => ({ capabilities: ['completion'], details: { format: 'gguf' } }),
    reply: () => answer
  };
  const server = createServer(async (req, res) => {
    const parts = [];
    for await (const part of req) parts.push(part);
    const body = parts.length ? JSON.parse(Buffer.concat(parts).toString()) : undefined;
    const path = req.url;
    api.requests.push({ path, method: req.method, body, headers: req.headers });
    if (api.offline) return req.socket.destroy();
    if (api.redirect === path) {
      res.writeHead(307, { Location: api.host + '/unexpected' });
      return res.end();
    }
    let value;
    if (path === '/api/tags') value = { models: api.models };
    else if (path === '/api/show') {
      value = await api.show(body.model);
      if (!value) res.statusCode = 404;
    }
    else if (path === '/api/chat') {
      const result = await api.reply(JSON.parse(body.messages[1].content));
      value = { model: body.model, done: true, message: { role: 'assistant', content: JSON.stringify(result) },
        ...api.override };
    } else res.statusCode = 404;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(value));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  server.unref();
  api.host = 'http://127.0.0.1:' + server.address().port;
  api.connect = store => configure(store, { action: 'connect', host: api.host, model });
  api.chats = () => api.requests.filter(row => row.path === '/api/chat');
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  });
  return api;
}

test('a test lists installed chat models without opting in. Preferences survive a restart and disconnect', async t => {
  const f = workspace(t), api = await mock(t);
  const before = await capabilities(f.store);
  assert.deepEqual(before, { host: 'http://127.0.0.1:11434', model: '', enabled: false,
    online: false, models: [], defaultModel: '', providers: ['ollama'] });
  await assert.rejects(ask(f.store, { message: '状态？' }), code(409));
  const result = await configure(f.store, { action: 'test', host: api.host.replace('127.0.0.1', 'localhost') + '/' });
  assert.equal(result.online, true);
  assert.equal(result.host, api.host);
  assert.deepEqual(result.models, [model, 'lab/custom:2b']);
  assert.deepEqual(await capabilities(f.store), before);
  assert.equal(api.chats().length, 0);
  assert.equal(f.store.get("SELECT value FROM meta WHERE key='ollama'"), undefined);

  const chosen = await api.connect(f.store);
  assert.equal(chosen.defaultModel, model);
  f.reopen();
  assert.deepEqual(await capabilities(f.store), chosen);
  await assert.rejects(configure(f.store, { action: 'connect', model: 'missing' }), code(400));
  assert.equal((await capabilities(f.store)).defaultModel, model);
  const other = await ask(f.store, { message: '说明', model: 'lab/custom:2b' });
  assert.equal(other.model, 'lab/custom:2b');
  assert.equal(api.chats()[0].body.model, 'lab/custom:2b:local');
  assert.equal((await capabilities(f.store)).defaultModel, model);

  const n = api.requests.length;
  const off = await configure(f.store, { action: 'disconnect' });
  assert.equal(off.enabled, false);
  assert.equal(off.model, model);
  assert.equal(off.defaultModel, '');
  f.reopen();
  assert.deepEqual(await capabilities(f.store), off);
  await assert.rejects(ask(f.store, { message: '状态？' }), code(409));
  assert.equal(api.requests.length, n);
  assert.deepEqual(await configure(f.store, { action: 'connect' }), chosen);
  assert.equal(f.store.epoch(), 0);
  assert.deepEqual(f.store.pending(), []);
});

test('loopback origin checks reject credentials, ambiguous address spellings, normalized paths and redirects', async t => {
  const { store } = workspace(t), api = await mock(t);
  const { host } = api;
  for (const invalid of [null, {}, [], '', host + '?', host + '#', host + '//', host + '/a/..',
    host + '/api/chat', host + '/%2e/', host + '\\', host.replace('http:', 'https:'),
    host.replace('127.0.0.1', '127.1'), host.replace('127.0.0.1', 'name@localhost'),
    host.replace('127.0.0.1', 'localhost.example.invalid'), host.replace('127.0.0.1', '192.0.2.3'),
    host.replace('127.0.0.1', '2130706433'), 'http://127.0.0.1:0', 'http://[::1]:65536']) {
    await assert.rejects(configure(store, { action: 'test', host: invalid }), code(400));
  }
  assert.equal(api.requests.length, 0);
  api.redirect = '/api/tags';
  await assert.rejects(configure(store, { action: 'test', host }), code(502));
  api.redirect = '/api/show';
  await assert.rejects(configure(store, { action: 'test', host }), code(502));
  await assert.rejects(api.connect(store), code(502));
  api.redirect = undefined;
  await api.connect(store);
  api.redirect = '/api/chat';
  await assert.rejects(ask(store, addLight), code(502));
  assert.ok(api.requests.every(r => ['/api/tags', '/api/show', '/api/chat'].includes(r.path)));
  assert.deepEqual(store.pending(), []);
});

test('a broken listener, a missing tag and an empty installation have distinct recoverable states', async t => {
  const { store } = workspace(t), api = await mock(t);
  api.models = [];
  const empty = await configure(store, { action: 'test', host: api.host });
  assert.equal(empty.online, true);
  assert.deepEqual(empty.models, []);
  api.models = [{ name: 'removed' }, { name: model }, { name: 'test.invalid:5000/lab/chat:1b' }];
  api.show = name => name === 'removed:local' ? null : { capabilities: ['completion'] };
  const saved = await api.connect(store);
  assert.deepEqual(saved.models, [model, 'test.invalid:5000/lab/chat:1b']);
  api.offline = true;
  assert.deepEqual(await capabilities(store), { ...saved, online: false, defaultModel: '', models: [] });
  await assert.rejects(ask(store, addLight), code(503));
  api.offline = false;
  assert.deepEqual(await capabilities(store), saved);
  assert.equal(api.chats().length, 0);
  assert.deepEqual(store.pending(), []);
});

test('cloud aliases, ambiguous tags, embeddings and incomplete metadata never receive prompts', async t => {
  const { store } = workspace(t), api = await mock(t);
  api.models = [{ name: model }, { name: 'hosted:cloud' }, { name: 'hosted:2B-CLOUD' },
    { name: 'tag:1b:cloud' }, { name: 'alias', remote_model: 'other' }, { name: 'hidden', remote_host: 'other' },
    { name: 'other', model: 'mismatch' }, { name: 'twice' }, { name: 'TWICE', remote_host: 'other' },
    { name: 'vector', capabilities: ['embedding'] }, { name: 'proxy' }, { name: 'unknown' }];
  api.show = name => name === 'proxy:local' ? { remote_host: 'other', capabilities: ['completion'] }
    : name === 'unknown:local' ? {} : { capabilities: ['completion'] };
  const result = await api.connect(store);
  assert.deepEqual(result.models, [model]);
  assert.deepEqual(api.requests.filter(r => r.path === '/api/show').map(r => r.body.model).sort(),
    [model + ':local', 'proxy:local', 'unknown:local']);
  for (const candidate of api.models.slice(1)) {
    await assert.rejects(ask(store, { ...addLight, model: candidate.name }), code(400));
  }
  await assert.rejects(ask(store, { ...addLight, provider: 'other' }), code(403));
  api.show = () => ({ capabilities: ['completion'], remote_model: 'other' });
  await assert.rejects(ask(store, addLight), code(400));
  api.models = [{ name: 'replacement:2b' }];
  api.show = () => ({ capabilities: ['completion'] });
  const missing = await capabilities(store);
  assert.equal(missing.enabled, true);
  assert.equal(missing.online, true);
  assert.equal(missing.defaultModel, '');
  await assert.rejects(ask(store, addLight), code(400));
  assert.equal(api.chats().length, 0);
  assert.ok(api.requests.every(r => !JSON.stringify(r).includes('检查灯光')));
  assert.deepEqual(store.pending(), []);
});

test('rewrite sends the selection alone. Private references, unselected bodies and forged actions stay out', async t => {
  const f = workspace(t), api = await mock(t);
  const [note, other, hidden] = f.create({ kind: 'note', title: '舞台' }, { kind: 'note', title: '备忘' },
    { kind: 'feedback', title: '受限信息', details: { private: true } });
  f.store.bodies.save(note, '这是一段原文。', null);
  f.store.bodies.save(other, '没有引用的正文。', null);
  const base = f.store.epoch();
  await api.connect(f.store);
  const n = api.requests.length;
  await assert.rejects(ask(f.store, { message: '概述', refs: [hidden] }), code(403));
  assert.equal(api.requests.length, n);

  api.reply = () => ({ answer: '缩短了句子。', rewrite: '原文。', ...proposal });
  const rewrite = await ask(f.store, { message: '精简选区', contextId: note, selection: '这是一段原文。',
    history: [{ role: 'user', content: '上一条消息' }] });
  const first = api.chats()[0].body;
  assert.equal(first.model, model + ':local');
  assert.equal(first.stream, false);
  assert.equal(first.truncate, false);
  assert.equal(first.shift, false);
  assert.equal(first.tools, undefined);
  assert.deepEqual(JSON.parse(first.messages[1].content), {
    data: { selection: '这是一段原文。' }, request: '精简选区', history: []
  });
  assert.equal(rewrite.rewrite.after, '原文。');
  assert.equal(f.store.bodies.read(note).text, '这是一段原文。');

  api.reply = prompt => ({ answer: '舞台记录', citations: [prompt.data.selected[0]], ...proposal });
  const result = await ask(f.store, { message: '请概述这篇笔记', refs: [note] });
  assert.equal(result.citations[0].id, note);
  const sent = api.chats()[1].body.messages[1].content;
  assert.match(sent, /这是一段原文/);
  assert.doesNotMatch(sent, /受限信息|没有引用的正文/);
  assert.equal(sent.includes(note), false);
  await ask(f.store, { message: '概述', refs: [note], selection: '选中内容' }, { readBodies: false });
  assert.doesNotMatch(api.chats()[2].body.messages[1].content, /这是一段原文|选中内容/);
  assert.deepEqual(f.store.pending(), []);
  assert.equal(f.store.epoch(), base);
});

test('only a separate manual confirmation applies a valid preview once. Cancellation and expiry block approval', async t => {
  const f = workspace(t), api = await mock(t);
  const { store } = f;
  await api.connect(store);
  api.reply = () => proposal;
  const preview = async () => (await ask(store, addLight)).proposal;
  const confirm = p => ({ base: p.epoch, proposal: p.id, requestId: uid() });
  const cancelled = await preview();
  assert.equal(store.epoch(), 0);
  assert.deepEqual(store.state().items, []);
  assert.equal(cancelled.actions[0].title, '检查灯光');
  store.cancelProposal(cancelled.id);
  assert.throws(() => store.execute(confirm(cancelled)), code(409));
  const expired = await preview();
  f.advance();
  assert.throws(() => store.execute(confirm(expired)), code(409));
  const stale = await preview();
  f.create({ kind: 'project', title: '临时项目' });
  assert.throws(() => store.execute(confirm(stale)), code(409));
  const valid = await preview(), request = confirm(valid);
  assert.throws(() => store.execute(request, 'assistant'), code(403));
  const id = store.execute(request).result[0].id;
  assert.equal(store.item(id).title, '检查灯光');
  assert.equal(store.execute(request).replay, true);
  assert.equal(store.state().items.filter(item => item.kind === 'task').length, 1);
});

test('a changed workspace, truncated output, alternate model and tool calls cannot create a pending change', async t => {
  const f = workspace(t), api = await mock(t);
  const { store } = f;
  await api.connect(store);
  api.reply = () => {
    f.create({ kind: 'project', title: '用户刚刚新建' });
    return proposal;
  };
  await assert.rejects(ask(store, addLight), code(409));
  api.reply = () => proposal;
  for (const override of [{ model: 'wrong' }, { remote_model: 'wrong' }, { done: false }, { done_reason: 'length' },
    { message: { role: 'assistant', content: 'broken' } },
    { message: { role: 'assistant', content: JSON.stringify(proposal), tool_calls: [{ name: 'unexpected' }] } }]) {
    api.override = override;
    await assert.rejects(ask(store, addLight), code(502));
  }
  api.override = {};
  api.reply = () => ({ actions: [{ op: 'delete' }], question: '' });
  assert.equal((await ask(store, addLight)).proposal, undefined);
  assert.deepEqual(store.pending(), []);
});

test('disconnect cancels in-flight inference and prevents a slow connection from re-enabling itself', { timeout: 10000 }, async t => {
  const { store } = workspace(t), api = await mock(t);
  await api.connect(store);
  for (const phase of ['reply', 'show']) {
    const started = Promise.withResolvers(), finish = Promise.withResolvers();
    api[phase] = async () => {
      started.resolve();
      await finish.promise;
      return phase === 'reply' ? proposal : { capabilities: ['completion'] };
    };
    const request = phase === 'reply' ? ask(store, addLight) : api.connect(store);
    const rejected = assert.rejects(request, code(409));
    await started.promise;
    await configure(store, { action: 'disconnect' });
    finish.resolve();
    await rejected;
    assert.equal((await capabilities(store)).enabled, false);
    assert.deepEqual(store.pending(), []);
  }
});

test('a web session can connect, preview and cancel. Local preferences stay out of exports and backups', async t => {
  const api = await mock(t);
  const app = deskServer({ root: temporary(t), port: 0, calendarLayer: { close() {} } });
  try {
    const url = await app.listen();
    const session = await fetch(url + '/api/session', { headers: { 'x-desk-client': 'web' } });
    assert.equal(session.status, 200);
    const cookie = session.headers.get('set-cookie').split(';')[0], { csrf } = await session.json();
    const request = async (path, body, extra = {}, expected = 200) => {
      const response = await fetch(url + '/api/' + path, {
        method: body ? 'POST' : 'GET',
        headers: { cookie, 'x-desk-token': csrf, 'Content-Type': 'application/json', ...extra },
        body: JSON.stringify(body)
      });
      assert.equal(response.status, expected);
      return response.json();
    };
    const connect = { action: 'connect', host: api.host, model };
    await request('ollama', connect, { 'x-desk-token': '' }, 403);
    assert.equal((await request('capabilities')).enabled, false);
    assert.equal(api.requests.length, 0);
    assert.equal((await request('ollama', connect)).defaultModel, model);
    api.reply = () => proposal;
    const result = await request('ask', { ...addLight, provider: 'ollama' });
    assert.equal(result.model, model);
    assert.equal((await request('state')).items.length, 0);
    await request('cancel', { id: result.proposal.id });
    assert.deepEqual((await request('state')).pending, []);
    const exported = JSON.stringify(await request('export'));
    const archive = await request('backup', {});
    const db = readFileSync(join(archive.path, 'desk.sqlite'));
    for (const marker of [api.host, model, addLight.message]) {
      assert.equal(exported.includes(marker), false);
      assert.equal(db.includes(marker), false);
    }
    for (const { headers, method, path } of api.requests) {
      assert.equal(headers.cookie, undefined);
      assert.equal(headers.authorization, undefined);
      assert.equal(headers['x-desk-token'], undefined);
      assert.equal(method, path === '/api/tags' ? 'GET' : 'POST');
    }
    assert.equal((await request('ollama', { action: 'disconnect' })).enabled, false);
    await request('ask', addLight, {}, 409);
    assert.equal(api.chats().length, 1);
  } finally { await app.close(); }
});
