import { check, identical, localDay, Problem, str } from './domain.mjs';
import { aggregate, empty, normalize, summarize } from './folio-fields.mjs';
import { createBudget, evaluateDetailed, FormulaError } from './formula.mjs';

const managed = new Set(['formula', 'rollup', 'button', 'created_time', 'last_edited_time']);
const ref = r => ({ id: r.id, db: r.db, title: r.title, updated: r.updated });
const key = (r, name) => r.id + '/' + name;
const attachment = f => ({ name: f.name, bytes: Buffer.from(f.data, 'base64').length });
const printable = v => Array.isArray(v) ? v.map(printable) : v && typeof v === 'object' && v.data ? attachment(v) : v;

// A graph is a single read or one transactional preview/commit. Only references
// enter the formula evaluator. No raw item, store or SQL handle can be read by it.
export class FolioGraph {
  constructor(store, pack, now = store.now()) {
    this.store = store;
    this.pack = pack;
    this.now = now;
    this.today = localDay(now, store.zone);
    this.rows = new Map();
    this.memo = new Map();
    this.active = new Set();
    this.issues = new Map();
    this.styles = new Map();
    this.changed = new Set();
    this.singleLinks = [];
    for (const dto of store.all('SELECT * FROM folio WHERE title IS NOT NULL ORDER BY rowid')) {
      const db = pack.schema[dto.db];
      if (db && !db.native) this.rows.set(dto.id, { ...dto, values: JSON.parse(dto.attributes), links: new Map() });
    }
    for (const [kind, id] of pack.native) {
      for (const item of store.all('SELECT * FROM item WHERE kind=? ORDER BY created,rowid', kind)) {
        const details = JSON.parse(item.details);
        if (details.private || details.trashedAt) continue;
        const values = Object.create(null);
        for (const p of pack.schema[id].properties) {
          if (!p.source) continue;
          values[p.name] = p.source === 'summary' ? details.summary : p.source === 'archived' ? !!item.archived : item[p.source];
        }
        this.rows.set(item.id, { ...ref(item), db: id, created: item.created, rev: item.rev, native: kind,
          archived: !!item.archived, state: item.state, values, content: '', links: new Map() });
      }
    }
    for (const link of store.all('SELECT * FROM folio_link ORDER BY rowid')) {
      const a = this.rows.get(link.a), b = this.rows.get(link.b);
      if (!a || !b) continue;
      const column = pack.fields.get(a.db + '.' + link.af);
      if (column?.type !== 'relation' || column.to !== b.db || (column.inverse || '') !== link.bf) continue;
      for (const [r, name, other] of [[a, link.af, b], [b, link.bf, a]]) {
        if (!name) continue;
        if (!r.links.has(name)) r.links.set(name, []);
        r.links.get(name).push(other);
        if (this.column(r.db, name).limit === 1) this.singleLinks.push([r, name, other]);
      }
    }
  }

  row(id, includeRetired = false) {
    const row = this.rows.get(id);
    check(row && (includeRetired || !row.retired), '未找到可用记录。', 404);
    return row;
  }

  column(db, name) {
    const p = this.pack.fields.get(db + '.' + name);
    check(p, '未找到引用字段。', 422);
    return p;
  }

  value(row, name, budget) {
    const p = this.column(row.db, name);
    if (p.type === 'relation') return (row.links.get(name) || []).filter(r => !r.retired).map(ref);
    if (p.type === 'title') return row.title;
    if (p.type === 'created_time') return row.created;
    if (p.type === 'last_edited_time') return row.updated;
    if (p.type !== 'formula' && p.type !== 'rollup') return Object.hasOwn(row.values, name) ? row.values[name] : empty(p);
    const token = key(row, name);
    if (this.memo.has(token)) return this.memo.get(token);
    check(!this.active.has(token) && this.active.size < 48, '字段循环引用或依赖层数过多。', 422);
    this.active.add(token);
    try {
      budget ??= createBudget();
      let value;
      if (p.type === 'rollup') {
        const related = this.value(row, p.via, budget);
        value = aggregate(p.aggregate, related, related.map(r => this.value(this.row(r.id), p.target, budget)));
      } else {
        const tree = this.pack.ast.get(row.db + '.' + name);
        check(tree, '公式语法不受支持，此列无法计算。', 422);
        const result = evaluateDetailed(tree, {
          row: ref(row), now: this.now, zone: this.store.zone, budget, styles: true,
          get: (r, k) => this.value(this.row(r.id), k, budget),
          getSegments: (r, k) => this.styles.get(key(r, k))
        });
        value = result.value;
        if (result.segments) this.styles.set(token, result.segments);
        if (result.warnings.length) this.issues.set(token, result.warnings.slice(0, 4).map(w => w.message).join(' / '));
      }
      this.memo.set(token, value ?? null);
      return value ?? null;
    } finally {
      this.active.delete(token);
    }
  }

  inspect(row, full = false) {
    const fields = Object.create(null), issues = Object.create(null), styles = Object.create(null);
    for (const p of this.pack.schema[row.db].properties) {
      if (p.type === 'button') continue;
      const token = key(row, p.name);
      try {
        const v = this.value(row, p.name);
        fields[p.name] = full && p.type === 'file' ? v : printable(v);
      } catch (err) {
        fields[p.name] = null;
        issues[p.name] = err instanceof Problem || err instanceof FormulaError ? err.message.slice(0, 200) : '该列无法计算。';
      }
      if (this.issues.has(token)) issues[p.name] = this.issues.get(token);
      if (this.styles.has(token)) styles[p.name] = this.styles.get(token);
    }
    return { ...ref(row), created: row.created, rev: row.rev, native: row.native || null,
      archived: !!row.archived, state: row.state, fields, issues, styles, template: row.values.__template || null,
      ...(full ? { content: row.content } : {}) };
  }

  catalog(scope) {
    const s = this.store, rows = Object.create(null), trash = [];
    for (const db of Object.keys(this.pack.schema)) rows[db] = [];
    const detailed = scope ? new Set(scope.split(',')) : null;
    if (detailed) for (const db of detailed) check(rows[db], '未找到该集合。', 404);
    for (const r of this.rows.values()) {
      if (r.retired) trash.push(ref(r));
      else rows[r.db].push(detailed && !detailed.has(r.db) ? ref(r) : this.inspect(r));
    }
    const history = s.all('SELECT version,at,source,affected FROM folio_log ORDER BY seq DESC LIMIT 30')
      .map(r => ({ ...r, affected: JSON.parse(r.affected) }));
    return { version: s.epoch(), workspace: s.workspace, zone: s.zone, today: this.today, now: this.now,
      scope, rows, settings: {}, history, trash, runs: [], errors: [] };
  }

  // Store both directions as one canonical relation. A reference to a native
  // item only needs an identity row for the foreign key, never an item update.
  link(row, p, other, remove) {
    const s = this.store, inverse = p.inverse || '';
    check(other.db === p.to && row.id !== other.id, '关联目标不匹配。');
    if (inverse) {
      const opposite = this.column(other.db, inverse);
      if (!remove && opposite.limit === 1) {
        check(!this.value(other, inverse).length, '目标已有单项关联，请先解除原关联。', 409);
      }
      if (!other.native && !this.changed.has(other.id)) {
        s.run('UPDATE folio SET rev=rev+1,updated=? WHERE id=?', this.now, other.id);
        this.changed.add(other.id);
      }
    }
    if (other.native && !remove) {
      s.run('INSERT OR IGNORE INTO folio(id,db,attributes,created,updated) VALUES(?,?,?,?,?)',
        other.id, other.db, '{}', other.created, other.updated);
    }
    const fields = inverse && key(row, p.name) > key(other, inverse)
      ? [other.id, inverse, row.id, p.name] : [row.id, p.name, other.id, inverse];
    if (remove) s.run('DELETE FROM folio_link WHERE a=? AND af=? AND b=? AND bf=?', ...fields);
    else s.run('INSERT INTO folio_link(a,af,b,bf) VALUES(?,?,?,?)', ...fields);
  }

  apply(command, newId) {
    const s = this.store, { op, id } = command;
    check(s.db.isTransaction, '编辑需要事务。');
    check(['create', 'edit', 'trash', 'restore'].includes(op), '此扩展仅支持记录编辑和回收。');
    const creating = op === 'create';
    const row = creating ? { db: command.db, id: newId, title: '', values: {}, content: '', links: new Map() }
      : this.row(id, op === 'restore');
    const db = this.pack.schema[row.db];
    check(typeof row.db === 'string' && db, '未找到该集合。', 404);
    check(!db.native, '原生记录只读，请在工作台编辑。', 403);
    const changes = [];
    const detail = { db: db.id, title: row.title, kind: '', changes };
    if (op === 'trash' || op === 'restore') {
      const restore = op === 'restore';
      check(!!row.retired === restore, '回收站状态已变化。', 409);
      // Restoring either endpoint can revive a hidden single-valued link.
      // A one-way relation has no inverse column on its target.
      if (restore) for (const [origin, name, target] of this.singleLinks) {
        if (origin !== row && (target !== row || origin.retired)) continue;
        const active = this.value(origin, name).length;
        check(active + Number(target === row) <= 1, '单项关联已变化，无法恢复。', 409);
      }
      detail.kind = restore ? '恢复' : '移入回收站';
      s.run('UPDATE folio SET retired=?,rev=rev+1,updated=? WHERE id=?', Number(!restore), this.now, id);
      this.changed.add(id);
      return { detail, result: {} };
    }
    const template = creating && command.template ? this.pack.templates[db.id]?.find(t => t.key === command.template) : null;
    check(!command.template || template, '该集合没有此模板。');
    check(command.fields == null || (typeof command.fields === 'object' && !Array.isArray(command.fields)), '字段格式不正确。');
    const fields = { ...template?.fields, ...command.fields };
    const attributes = { ...row.values };
    const links = [];
    if (template) {
      attributes.__template = template.key;
      changes.push({ field: '模板', old: '空', value: template.label });
    }
    for (const [name, input] of Object.entries(fields)) {
      const p = this.column(db.id, name);
      check(!managed.has(p.type), '不可编辑计算列、按钮或系统字段。');
      const v = normalize(p, input, s.zone);
      const old = this.value(row, name);
      let display = v;
      if (p.type === 'relation') {
        const previous = new Set(old.map(r => r.id)), next = new Set(v);
        const targets = v.map(target => this.row(target));
        if (previous.size === next.size && v.every(target => previous.has(target))) continue;
        for (const target of previous) if (!next.has(target)) links.push([p, this.row(target), true]);
        for (const target of targets) if (!previous.has(target.id)) links.push([p, target, false]);
        display = targets.map(ref);
      } else {
        if (!creating && identical(old, v)) continue;
        if (p.type === 'title') detail.title = v;
        else attributes[name] = v;
      }
      changes.push({ field: name, old: summarize(old), value: summarize(display) });
    }
    detail.title = str(detail.title, 240, true);
    const content = str(command.content === undefined ? template?.outline ?? row.content : command.content, 120000);
    if (content !== row.content) changes.push({ field: '正文', old: row.content.length + ' 字', value: content.length + ' 字' });
    detail.kind = creating ? '新建' : '编辑';
    if (creating) s.run('INSERT INTO folio(id,db,title,attributes,content,created,updated) VALUES(?,?,?,?,?,?,?)',
      row.id, db.id, detail.title, JSON.stringify(attributes), content, this.now, this.now);
    else if (changes.length) s.run('UPDATE folio SET title=?,attributes=?,content=?,rev=rev+1,updated=? WHERE id=?',
      detail.title, JSON.stringify(attributes), content, this.now, row.id);
    if (creating || changes.length) this.changed.add(row.id);
    for (const args of links) this.link(row, ...args);
    return { detail, result: { open: row.id } };
  }
}
