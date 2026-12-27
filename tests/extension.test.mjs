import test from 'node:test';
import assert from 'node:assert/strict';
import { linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Store } from '../server/store.mjs';
import { extensions } from '../server/extensions.mjs';

function fixture(t) {
  const base = realpathSync(tmpdir()), root = mkdtempSync(join(base, 'workbench-extension-'));
  const store = new Store(join(root, 'store'), { zone: 'UTC' });
  t.after(() => {
    store.db.close();
    assert.equal(realpathSync(root), root);
    assert.equal(dirname(root), base);
    rmSync(root, { recursive: true, maxRetries: 3 });
  });
  const dataRoot = join(root, 'data'), dir = join(dataRoot, 'extensions', 'panorama');
  const write = (name, value) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, name), typeof value === 'string' ? value : JSON.stringify(value));
  };
  const load = () => {
    const ext = extensions(store, { dataRoot });
    return (path, body, owner = 'reader') => {
      const [part, query] = path.split('?');
      return ext.route('/api/folio' + part, body ? 'POST' : 'GET', new URLSearchParams(query), body, owner);
    };
  };
  const install = (schema, expressions = {}, templates = {}) => {
    write('schema.json', schema);
    write('expressions.json', expressions);
    write('templates.json', templates);
    const api = load();
    assert.deepEqual(api('/status'), { available: true, mode: 'package', reason: '' });
    return api;
  };
  const save = (api, command) => {
    const base = store.epoch();
    const p = api('/preview', { base, command });
    assert.equal(store.epoch(), base);
    assert.equal(p.changed, true);
    const out = api('/confirm', { token: p.token });
    assert.equal(out.version, base + 1);
    return out.result.open;
  };
  return { store, root, dir, write, install, load, save };
}

const textColumn = { name: 'Title', type: 'title' };
const sheet = (id, ...other) => ({ id, name: 'Collection ' + id, title: 'Title', properties: [textColumn, ...other] });

test('absent, incomplete, malformed and linked local packages leave the built-in workspace available', t => {
  const { store, root, dir, write, load } = fixture(t);
  assert.deepEqual(load()('/status'), { available: false, mode: 'builtin', reason: '' });
  write('schema.json', [sheet('91')]);
  assert.match(load()('/status').reason, /expressions\.json/);
  write('expressions.json', {});
  write('templates.json', '{"internal-test-marker"');
  const invalid = load()('/status');
  assert.equal(invalid.mode, 'builtin');
  assert.match(invalid.reason, /templates\.json/);
  assert.ok(!invalid.reason.includes(root) && !invalid.reason.includes('internal-test-marker'));
  write('templates.json', {});
  write('schema.json', [sheet('91', { name: 'Link', type: 'relation', to: '99' })]);
  assert.equal(load()('/status').available, false);
  write('schema.json', [{ ...sheet('91'), sourceViews: [{ name: 'List', source: '91', type: 'list', columns: [],
    condition: { filters: false } }] }]);
  assert.equal(load()('/status').available, false);
  write('schema.json', [sheet('91')]);
  assert.equal(load()('/status').available, true);
  linkSync(join(dir, 'schema.json'), join(root, 'linked.json'));
  assert.equal(load()('/status').available, false);
  assert.equal(store.epoch(), 0);
});

test('typed fields, template overrides, two-way relations and calculated columns survive a fresh package load', t => {
  const { store, dir, install, save, load } = fixture(t);
  const api = install([
    sheet('91', { name: 'Lines', type: 'relation', to: '92', inverse: 'Order' },
      { name: 'Total', type: 'rollup', via: 'Lines', target: 'Subtotal', aggregate: 'sum' }),
    sheet('92', { name: 'Order', type: 'relation', to: '91', inverse: 'Lines', limit: 1 },
      { name: 'Count', type: 'number' }, { name: 'Ready', type: 'checkbox' },
      { name: 'Subtotal', type: 'formula' }, { name: 'Unsupported', type: 'formula' }, { name: 'Print', type: 'button' })
  ], { '92.Subtotal': 'prop("Count") * 7', '92.Unsupported': 'unsupportedCall()' },
  { '92': [{ key: 'preset', label: 'Line', fields: { Count: 3, Ready: true }, outline: 'Notes' }] });
  const raw = readFileSync(join(dir, 'schema.json'), 'utf8');
  const order = save(api, { op: 'create', db: '91', fields: { Title: 'Basket' } });
  const line = save(api, { op: 'create', db: '92', template: 'preset', fields: { Title: 'Pencils', Ready: false, Order: [order] } });
  const fresh = load(), row = fresh('/record?id=' + line).row;
  assert.equal(row.content, 'Notes');
  assert.equal(row.fields.Ready, false);
  assert.equal(row.fields.Subtotal, 21);
  assert.equal(row.fields.Unsupported, null);
  assert.ok(row.issues.Unsupported);
  assert.equal(fresh('/record?id=' + order).row.fields.Total, 21);
  assert.equal(fresh('/schema').schema['92'].properties.at(-1).disabled, true);
  assert.throws(() => fresh('/preview', { base: store.epoch(), command: { op: 'button', id: line, field: 'Print' } }));
  assert.throws(() => fresh('/preview', { base: store.epoch(), command: { op: 'edit', id: line, fields: { Subtotal: 3 } } }));
  save(fresh, { op: 'edit', id: line, fields: { Count: 5 } });
  assert.equal(fresh('/record?id=' + order).row.fields.Total, 35);
  save(fresh, { op: 'trash', id: line });
  assert.equal(fresh('/record?id=' + order).row.fields.Total, 0);
  save(fresh, { op: 'restore', id: line });
  assert.equal(fresh('/record?id=' + order).row.fields.Total, 35);
  save(fresh, { op: 'edit', id: order, fields: { Lines: [] } });
  assert.deepEqual(fresh('/record?id=' + line).row.fields.Order, []);
  assert.equal(store.get('SELECT count(*) AS n FROM folio_link').n, 0);
  assert.equal(readFileSync(join(dir, 'schema.json'), 'utf8'), raw);
});

test('previews are session bound, cancellable, revision checked and idempotent', t => {
  const { store, install } = fixture(t), api = install([sheet('93')]);
  const cmd = { base: 0, command: { op: 'create', db: '93', fields: { Title: 'Reading list' } } };
  const a = api('/preview', cmd), b = api('/preview', cmd), c = api('/preview', cmd);
  assert.equal(api('').rows['93'].length, 0);
  api('/cancel', { token: c.token });
  assert.throws(() => api('/confirm', { token: c.token }));
  assert.throws(() => api('/confirm', { token: a.token }, 'other'));
  const done = api('/confirm', { token: a.token });
  assert.throws(() => api('/confirm', { token: b.token }));
  assert.throws(() => api('/confirm', { token: a.token }, 'other'));
  assert.deepEqual(api('/confirm', { token: a.token }), { ...done, replay: true });
  assert.equal(api('').rows['93'].length, 1);
  assert.equal(store.epoch(), 1);
});

test('restoring either endpoint cannot revive a second single-valued link', t => {
  const { store, install, save } = fixture(t);
  const api = install([
    sheet('96', { name: 'Choice', type: 'relation', to: '97', limit: 1 }),
    sheet('97')
  ]);
  const first = save(api, { op: 'create', db: '97', fields: { Title: 'A' } });
  const second = save(api, { op: 'create', db: '97', fields: { Title: 'B' } });
  const source = save(api, { op: 'create', db: '96', fields: { Title: 'Item', Choice: [first] } });
  save(api, { op: 'trash', id: first });
  save(api, { op: 'edit', id: source, fields: { Choice: [second] } });
  const conflict = id => assert.throws(() => api('/preview', { base: store.epoch(), command: { op: 'restore', id } }),
    err => err.code === 409);
  conflict(first);
  assert.deepEqual(api('/record?id=' + source).row.fields.Choice.map(row => row.id), [second]);
  save(api, { op: 'trash', id: source });
  save(api, { op: 'restore', id: first });
  conflict(source);
  save(api, { op: 'trash', id: second });
  save(api, { op: 'restore', id: source });
  assert.deepEqual(api('/record?id=' + source).row.fields.Choice.map(row => row.id), [first]);
});

test('native sources require explicit binding and expose read-only records without leaking private metadata', t => {
  const { store, install, save } = fixture(t);
  const result = store.execute({ requestId: 'native-write', base: 0,
    actions: [{ op: 'create', kind: 'task', title: 'Check list', details: { summary: 'Draft', owner: 'not-projected' } }] });
  const task = result.result[0].id;
  const unbound = install([sheet('94')]);
  assert.throws(() => unbound('/record?id=' + task));
  const api = install([
    { ...sheet('94', { name: 'Description', type: 'text', source: 'summary' }), native: 'task' },
    sheet('95', { name: 'Related', type: 'relation', to: '94' })
  ]);
  const native = api('/record?id=' + task).row;
  assert.equal(native.native, 'task');
  assert.equal(native.fields.Description, 'Draft');
  assert.ok(!JSON.stringify(native).includes('not-projected'));
  assert.throws(() => api('/preview', { base: store.epoch(), command: { op: 'edit', id: task, fields: { Title: 'Denied' } } }));
  const before = store.item(task);
  const entry = save(api, { op: 'create', db: '95', fields: { Title: 'Checklist link', Related: [task] } });
  assert.equal(api('/record?id=' + entry).row.fields.Related[0].id, task);
  assert.deepEqual(store.item(task), before);
});
