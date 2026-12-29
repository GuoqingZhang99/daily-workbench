// Only ephemeral loopback servers receive requests. Google responses, client
// settings and event details below are synthetic and stay inside this process.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename, dirname, join} from 'node:path';
import {CalendarLayer} from '../server/google-layer.mjs';
import {deskServer} from '../server/http.mjs';
import {Store} from '../server/store.mjs';

const range = {start: '2026-10-05', end: '2026-10-12'};
const scope = 'https://www.googleapis.com/auth/calendar.events.owned.readonly';
const id = '123-example.apps.googleusercontent.com';
const client = {installed: {client_id: id, client_secret: 'sample-secret', project_id: 'sample-project',
  redirect_uris: ['http://localhost'], auth_provider_x509_cert_url: 'https://www.googleapis.com/oauth2/v1/certs',
  token_uri: 'https://oauth2.googleapis.com/token', auth_uri: 'https://accounts.google.com/o/oauth2/auth'}};
const event = {id: 'sample-id', summary: 'sample-title', description: 'sample-description',
  start: {dateTime: '2026-10-07T09:00:00Z'}, end: {dateTime: '2026-10-07T09:45:00Z'}};
const grant = (extra = {}) => Response.json({access_token: 'sample-access', refresh_token: 'sample-refresh',
  scope, token_type: 'Bearer', expires_in: 3600, ...extra});
const safe = value => assert.doesNotMatch(typeof value === 'string' ? value : JSON.stringify(value),
  /sample-|example\.apps|access_token|refresh_token|client_secret|code_verifier/);
const rejected = code => err => {
  safe(err.message);
  safe(err.data);
  return err.data.calendarError === code;
};

function create(t, fetchImpl, options = {}) {
  const layer = new CalendarLayer({zone: 'UTC', now: () => new Date().toISOString()},
    {env: {}, fetchImpl, ...options});
  t.after(() => layer.close());
  return layer;
}

async function local(url, options = {}) {
  const target = new URL(url);
  assert.equal(target.protocol, 'http:');
  assert.equal(target.hostname, '127.0.0.1');
  assert.ok(target.port);
  const response = await fetch(target, {...options, redirect: 'error', signal: AbortSignal.timeout(5000)});
  assert.equal(response.headers.get('cache-control'), 'no-store');
  return response;
}

function authorization(result) {
  assert.equal(result.pending, true);
  assert.equal(result.connected, false);
  assert.doesNotMatch(result.url, /sample-|client_secret|code_verifier|access_token|refresh_token/);
  const url = new URL(result.url);
  assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  const q = Object.fromEntries(url.searchParams);
  assert.equal(q.client_id, id);
  assert.equal(q.scope, scope);
  assert.equal(q.response_type, 'code');
  assert.equal(q.code_challenge_method, 'S256');
  assert.match(q.state, /^[\w-]{43}$/);
  assert.match(q.redirect_uri, /^http:\/\/127\.0\.0\.1:\d+$/);
  return q;
}

async function callback(flow, args = {}) {
  const url = new URL(flow.redirect_uri);
  url.search = new URLSearchParams({state: flow.state, code: 'sample-code', ...args});
  const response = await local(url);
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  const html = await response.text();
  safe(html);
  assert.ok(!html.includes(flow.state));
  return response.status;
}

test('only a desktop client can initiate consent, never a saved token or a custom endpoint', async t => {
  let calls = 0;
  const layer = create(t, () => calls++, {env: {GOOGLE_CALENDAR_ACCESS_TOKEN: 'sample-access',
    GOOGLE_CALENDAR_REFRESH_TOKEN: 'sample-refresh'}});
  assert.equal(layer.status().ready, false);
  assert.equal((await layer.get(range)).mode, 'off');
  for (const data of [{}, {client: '{sample-secret'}, {client: null}, {client: ' '.repeat(16385)},
    {client: {web: client.installed}}, {client: {...client, web: {}}}, {client, access_token: 'sample-access'},
    ...[{client_id: 'sample-id'}, {client_secret: null}, {client_secret: 'a b'}, {refresh_token: 'sample-refresh'},
      {token_uri: 'https://invalid.example/token'}, {redirect_uris: ['https://invalid.example/']},
      {redirect_uris: ['http://localhost:99999']}, {auth_provider_x509_cert_url: 'https://invalid.example/'}]
      .map(patch => ({client: {installed: {...client.installed, ...patch}}}))]) {
    await assert.rejects(layer.connect(data), rejected('CALENDAR_CONFIG'));
    assert.equal(layer.status().pending, false);
  }
  const disabled = create(t, () => calls++, {enabled: false});
  await assert.rejects(disabled.connect({client}), err => err.code === 403);
  assert.equal((await disabled.get(range)).mode, 'off');
  assert.equal(calls, 0);
});

test('cancel, denial, timeout and excessive grants discard temporary client details', async t => {
  let now = 1000, calls = 0;
  const layer = create(t, () => {calls++; return grant({scope: scope + ' extra'});}, {now: () => now});
  const start = async () => authorization(await layer.connect({client}));
  const first = await start();
  await assert.rejects(layer.connect({client}), rejected('CALENDAR_PENDING'));
  assert.equal((await layer.cancel()).ready, false);
  const second = await start();
  assert.notEqual(first.state, second.state);
  assert.notEqual(first.code_challenge, second.code_challenge);
  assert.equal(await callback(second, {state: first.state}), 400);
  assert.equal(await callback(second, {iss: 'https://invalid.example'}), 400);
  assert.equal(await callback(second, {error: 'access_denied', error_description: 'sample-denial'}), 403);
  assert.equal(layer.status().error, 'CALENDAR_DENIED');
  assert.equal(layer.status().ready, false);
  await start();
  now += 300001;
  assert.equal(layer.status().error, 'CALENDAR_EXPIRED');
  assert.equal(calls, 0);
  assert.equal(await callback(await start()), 400);
  assert.equal(layer.status().error, 'CALENDAR_DENIED');
  assert.equal(layer.status().connected, false);
  assert.equal(calls, 1);
  safe(layer.status());
});

test('a desktop client from the environment renews in memory and loses access on invalid grant', async t => {
  let now = 0, refreshes = 0, reads = 0;
  const sent = [];
  const layer = create(t, async (url, init) => {
    if (init.method === 'POST') {
      sent.push(Object.fromEntries(init.body));
      if (init.body.get('grant_type') === 'authorization_code') return grant({expires_in: 40});
      if (++refreshes === 1) return grant({access_token: 'sample-fresh', refresh_token: undefined});
      return Response.json({error: 'invalid_grant', error_description: 'sample-denial'}, {status: 400});
    }
    reads++;
    return Response.json({items: []});
  }, {now: () => now, env: {GOOGLE_CALENDAR_CLIENT_ID: id}});
  assert.equal(layer.status().configuredBy, 'env');
  const login = authorization(await layer.connect());
  assert.equal(await callback(login), 200);
  assert.equal(sent[0].client_secret, undefined);
  now += 41000;
  await Promise.all([layer.get(range), layer.get(range)]);
  assert.equal(refreshes, 1);
  assert.equal(reads, 2);
  assert.equal(sent[1].refresh_token, 'sample-refresh');
  now += 3600001;
  await assert.rejects(layer.get(range), rejected('CALENDAR_AUTH'));
  assert.equal(layer.status().connected, false);
  assert.equal(layer.status().error, 'CALENDAR_AUTH');
  assert.equal(layer.disconnect().configuredBy, 'env');
  safe(layer.status());
});

test('simultaneous accounts never exchange tokens, reads or disconnects', async t => {
  const layer = create(t, async (url, init) => {
    if (init.method === 'POST') return grant({access_token: init.body.get('code')});
    return Response.json({items: [{...event, summary: init.headers.Authorization.slice(7)}]});
  });
  const first = {}, second = {};
  const flows = await Promise.all([first, second].map(async session => authorization(await layer.connect({client}, session))));
  assert.notEqual(flows[0].redirect_uri, flows[1].redirect_uri);
  assert.equal(await callback(flows[0], {state: flows[1].state}), 400);
  assert.equal(await callback(flows[1], {code: 'sample-second'}), 200);
  assert.equal(await callback(flows[0], {code: 'sample-first'}), 200);
  const read = session => layer.get({...range, titles: true}, session);
  assert.equal((await read(first)).events[0].title, 'sample-first');
  assert.equal((await read(second)).events[0].title, 'sample-second');
  assert.equal(layer.disconnect(second).connected, false);
  assert.equal((await read(first)).events[0].title, 'sample-first');
  assert.equal((await read(second)).mode, 'off');
  layer.close();
  assert.equal(layer.status(first).connected, false);
  await assert.rejects(read(first), err => err.code === 409);
});

test('over-returned fields are hidden on manual and automatic busy-only reads', async t => {
  const fields = [];
  const layer = create(t, async (url, init) => {
    if (init.method === 'POST') return grant();
    fields.push(new URL(url).searchParams.get('fields'));
    // Return details even for a request that excluded the summary field.
    return Response.json({items: [
      {...event, location: 'sample-room', attendees: [{email: 'sample-user@example.org'}]},
      {...event, id: 'sample-free', summary: 'sample-other', transparency: 'transparent',
        start: {dateTime: '2026-10-07T10:00:00Z'}, end: {dateTime: '2026-10-07T10:15:00Z'}},
      {...event, id: 'sample-blank', summary: '  ',
        start: {dateTime: '2026-10-07T11:00:00Z'}, end: {dateTime: '2026-10-07T11:15:00Z'}}
    ]});
  });
  assert.equal(await callback(authorization(await layer.connect({client}))), 200);
  const busy = 'Google 日历 · 已占用', free = 'Google 日历 · 空闲';
  for (const automatic of [false, true]) {
    const named = await layer.get({...range, titles: true, automatic});
    assert.match(fields.at(-1), /summary/);
    assert.deepEqual(named.events.map(row => row.title), [event.summary, 'sample-other', busy]);
    assert.doesNotMatch(JSON.stringify(named), /sample-description|sample-room|sample-user|sample-id|sample-free/);
    const hidden = await layer.get({...range, titles: false, automatic});
    assert.doesNotMatch(fields.at(-1), /summary/);
    assert.deepEqual(hidden.events.map(row => row.title), [busy, free, busy]);
    assert.deepEqual(hidden.events.map(row => row.busy), [true, false, true]);
    assert(hidden.events.every(row => row.readOnly));
    safe(hidden);
  }
});

test('a late exchange or read cannot restore a cancelled, disconnected or expired session', {timeout: 7000}, async t => {
  const started = Promise.withResolvers(), exchange = Promise.withResolvers();
  const layer = create(t, async () => {started.resolve(); return exchange.promise;});
  const pending = callback(authorization(await layer.connect({client})));
  await started.promise;
  layer.cancel();
  exchange.resolve(grant());
  assert.equal(await pending, 409);
  assert.equal(layer.status().connected, false);
  let now = 0;
  const reading = Promise.withResolvers(), response = Promise.withResolvers();
  const active = create(t, async (url, init) => {
    if (init.method === 'POST') return grant();
    reading.resolve(init.signal);
    return response.promise;
  }, {now: () => now});
  const session = {until: 86400000};
  assert.equal(await callback(authorization(await active.connect({client}, session))), 200);
  const request = active.get(range, session);
  const signal = await reading.promise;
  active.disconnect(session);
  assert.ok(signal.aborted);
  response.resolve(Response.json({items: [event]}));
  await assert.rejects(request, rejected('CALENDAR_CANCELLED'));
  assert.equal(await callback(authorization(await active.connect({client}, session))), 200);
  now = session.until;
  await assert.rejects(active.get(range, session), err => err.code === 401);
  assert.equal(active.status(session).connected, false);
});

test('two local browser sessions keep separate grants, with read-only primary events outside every export', async t => {
  const parent = realpathSync(tmpdir());
  const root = mkdtempSync(join(parent, 'calendar-test-'));
  let app;
  t.after(async () => {
    await app?.close();
    assert.equal(dirname(realpathSync(root)), parent);
    assert.match(basename(root), /^calendar-test-/);
    rmSync(root, {recursive: true, force: true});
  });
  const calls = [];
  let fail = false;
  const store = new Store(root, {zone: 'UTC', port: 0});
  const calendarLayer = new CalendarLayer(store, {env: {}, fetchImpl: async (url, init) => {
    calls.push({url, ...init});
    if (init.method === 'POST') return grant();
    if (fail) throw Error('sample-network');
    return Response.json({items: [event]});
  }});
  app = deskServer({store, port: 0, calendarLayer});
  const origin = await app.listen();
  const api = origin + '/api/google-calendar';
  const query = '?' + new URLSearchParams(range);
  async function session() {
    const login = await local(origin + '/api/session', {headers: {'x-desk-client': 'web'}});
    return {cookie: login.headers.get('set-cookie').split(';')[0], 'x-desk-token': (await login.json()).csrf};
  }
  const first = await session(), second = await session();
  const post = (headers, data = {}) => ({headers: {...headers, 'content-type': 'application/json'},
    method: 'POST', body: JSON.stringify(data)});
  const read = async (path, headers = first) => (await local(api + path, {headers})).json();
  const epoch = store.epoch();
  assert.equal((await local(api + '/status')).status, 401);
  assert.equal((await local(api + query, {headers: {cookie: first.cookie}})).status, 403);
  assert.equal((await local(api + '/connect', post({cookie: first.cookie}, {client}))).status, 403);
  assert.equal((await local(api + '/connect', post({...first, origin: 'https://invalid.example'}, {client}))).status, 403);
  const pairing = await local(origin + '/api/pair', post(first, {name: 'temporary', scope: 'agent'}));
  const device = {Authorization: 'Bearer ' + (await pairing.json()).token};
  assert.equal((await local(api + '/status', {headers: device})).status, 403);
  assert.equal((await local(api + query, {headers: device})).status, 403);
  assert.equal((await local(api + '/connect', post(device, {client}))).status, 403);
  const malformed = await local(api + '/connect', post(first, {client: {web: client.installed}}));
  assert.equal(malformed.status, 400);
  safe(await malformed.text());
  const login = await local(api + '/connect', post(first, {client: JSON.stringify(client)}));
  const flow = authorization(await login.json());
  assert.equal((await read('/status', second)).pending, false);
  assert.equal(await callback(flow), 200);
  assert.equal((await read('/status')).connected, true);
  safe(await read('/status'));
  assert.equal((await read(query, second)).mode, 'off');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://oauth2.googleapis.com/token');
  assert.equal(calls[0].method, 'POST');
  const body = Object.fromEntries(calls[0].body);
  assert.equal(body.client_secret, client.installed.client_secret);
  assert.equal(body.redirect_uri, flow.redirect_uri);
  assert.equal(createHash('sha256').update(body.code_verifier, 'ascii').digest('base64url'), flow.code_challenge);
  for (const suffix of ['', '&titles=false', '&titles=1&titles=0', '&titles=1']) {
    const result = await read(query + suffix);
    const titles = suffix === '&titles=1';
    assert.equal(result.mode, 'live');
    assert.equal(result.events[0].title, titles ? event.summary : 'Google 日历 · 已占用');
    assert.equal(result.events[0].readOnly, true);
    assert.equal(result.events[0].start, '09:00');
    if (!titles) safe(result);
    const req = calls.at(-1), url = new URL(req.url);
    assert.equal(url.origin + url.pathname, 'https://www.googleapis.com/calendar/v3/calendars/primary/events');
    assert.equal(req.method, 'GET');
    assert.equal(req.headers.Authorization, 'Bearer sample-access');
    assert.equal(url.searchParams.get('fields').includes('summary'), titles);
    assert.doesNotMatch(url.searchParams.get('fields'), /description|location|email/);
  }
  assert.equal(calls.length, 5);
  for (const call of calls) {
    assert.equal(call.cache, 'no-store');
    assert.equal(call.redirect, 'error');
    assert.ok(call.signal instanceof AbortSignal);
  }
  fail = true;
  const retry = await local(api + query + '&refresh=1', {headers: first});
  assert.equal(retry.status, 409);
  safe(await retry.text());
  assert.equal((await read('/status')).connected, true);
  fail = false;
  assert.equal((await read(query + '&refresh=1')).mode, 'live');
  assert.equal(calls.length, 7);
  assert.equal((await (await local(api + '/disconnect', post(second))).json()).connected, false);
  assert.equal((await read('/status')).connected, true);
  const backup = await local(origin + '/api/backup', post(first));
  assert.equal(backup.status, 200);
  assert.equal((await backup.json()).version, epoch);
  for (const path of ['/api/state', '/api/export']) {
    const response = await local(origin + path, {headers: first});
    assert.equal(response.status, 200);
    safe(await response.text());
  }
  assert.equal(store.epoch(), epoch);
  for (const file of readdirSync(root, {recursive: true, withFileTypes: true})) {
    if (file.isFile()) safe(readFileSync(join(file.parentPath, file.name), 'utf8'));
  }
  const cleared = await (await local(api + '/disconnect', post(first))).json();
  assert.equal(cleared.ready, false);
  assert.equal(cleared.connected, false);
  assert.equal((await read(query)).mode, 'off');
  assert.equal(calls.length, 7);
  safe(calendarLayer);
});
