import { constants, closeSync, fstatSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from './formula.mjs';
import { normalize } from './folio-fields.mjs';

const installedData = fileURLToPath(new URL('../data/', import.meta.url));
const maxBytes = 8 * 1024 * 1024;
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const text = x => typeof x === 'string' && !!x.trim() && x.length <= 512 && !x.includes('\0');
const strings = a => Array.isArray(a) && a.every(x => typeof x === 'string');
const reserved = new Set(['__proto__', 'prototype', 'constructor']);
const types = new Set(['title', 'text', 'number', 'checkbox', 'select', 'multi_select', 'status', 'date',
  'url', 'file', 'person', 'relation', 'rollup', 'formula', 'created_time', 'last_edited_time', 'button']);
const aggregations = new Set(['show_original', 'count', 'count_values', 'not_empty', 'checked', 'unchecked',
  'sum', 'average', 'min', 'max']);
const nativeTypes = new Set(['goal', 'plan', 'project', 'task', 'book', 'note']);
const nativeFields = new Map([['start', 'date'], ['due', 'date'], ['state', 'text'],
  ['priority', 'number'], ['archived', 'checkbox'], ['summary', 'text']]);

class PackageError extends Error {}
function requireData(ok, message) {
  if (!ok) throw new PackageError(message);
}

// Server configuration selects the data root. No HTTP parameter or value from
// a package can select a file. Follow neither symlinks nor directory junctions.
function packageDirectory(dataRoot) {
  let directory = resolve(dataRoot);
  for (const part of ['', 'extensions', 'panorama']) {
    directory = join(directory, part);
    const info = lstatSync(directory, { throwIfNoEntry: false });
    if (!info) return null;
    requireData(info.isDirectory() && realpathSync(directory) === directory, '扩展目录必须是本地普通目录。');
  }
  return directory;
}

function readJSON(directory, name) {
  const file = join(directory, name);
  const info = lstatSync(file, { throwIfNoEntry: false });
  requireData(info, '扩展包缺少 ' + name + '。');
  requireData(info.isFile() && info.nlink === 1 && realpathSync(file) === file, name + ' 必须是无链接的普通文件。');
  requireData(info.size <= maxBytes, name + ' 超过 8 MiB。');
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  let data;
  try {
    const opened = fstatSync(fd);
    requireData(opened.isFile() && opened.nlink === 1 && opened.dev === info.dev && opened.ino === info.ino &&
      opened.size === info.size && realpathSync(file) === file, name + ' 在加载时发生变化。');
    data = Buffer.alloc(opened.size);
    let used = 0;
    while (used < data.length) {
      const bytes = readSync(fd, data, used, data.length - used);
      if (!bytes) break;
      used += bytes;
    }
    const after = fstatSync(fd);
    requireData(used === data.length && after.size === opened.size && after.mtimeMs === opened.mtimeMs,
      name + ' 在加载时发生变化。');
  } finally {
    closeSync(fd);
  }
  try {
    const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data));
    const inspect = (v, depth) => {
      requireData(depth <= 48, name + ' 的嵌套过深。');
      if (typeof v === 'number') requireData(Number.isFinite(v), name + ' 包含超出范围的数字。');
      if (v && typeof v === 'object') for (const key of Object.keys(v)) {
        requireData(!reserved.has(key), name + ' 含有保留键名。');
        inspect(v[key], depth + 1);
      }
    };
    inspect(parsed, 0);
    return parsed;
  } catch (err) {
    if (err instanceof PackageError) throw err;
    throw new PackageError(name + ' 不是有效的 UTF-8 JSON。');
  }
}

function validate(definitions, expressions, templates) {
  const schema = Object.create(null), fields = new Map(), native = new Map(), formulas = new Set();
  const validFilter = node => {
    if (!object(node)) return false;
    if (node.filters != null) return Array.isArray(node.filters) && node.filters.every(validFilter);
    if (node.operator === 'every') return validFilter(node.result);
    if (node.operator === 'status_is') return object(node.value) ||
      (Array.isArray(node.value) && node.value.every(object));
    if (['date_is_relative_to', 'date_is_on_or_before', 'date_is_on_or_after', 'string_contains', 'enum_is'].includes(node.operator)) {
      return object(node.value);
    }
    return true;
  };
  const validView = v => object(v) && text(v.name) && text(v.type) && typeof v.source === 'string' && schema[v.source] &&
    strings(v.columns) && (v.dates == null || strings(v.dates)) && (v.condition == null || validFilter(v.condition)) &&
    (v.sort == null || (Array.isArray(v.sort) && v.sort.every(s =>
      object(s) && text(s.property) && ['ascending', 'descending'].includes(s.direction))));
  requireData(Array.isArray(definitions) && definitions.length, 'schema.json 需要非空的集合数组。');
  for (const d of definitions) {
    requireData(object(d) && typeof d.id === 'string' && /^\d{2}$/.test(d.id) && !schema[d.id],
      'schema.json 的集合编号必须是互不重复的两位数字字符串。');
    const err = 'schema.json 中集合 ' + d.id + ' 的';
    requireData(text(d.name) && text(d.title) && Array.isArray(d.properties), err + '名称、标题列或字段列表缺失。');
    schema[d.id] = d;
    d.native ??= null;
    if (d.native !== null) {
      requireData(nativeTypes.has(d.native) && !native.has(d.native), err + '原生来源无效或重复。');
      native.set(d.native, d.id);
    }
    d.group ??= '其他';
    requireData(text(d.group), err + '分组无效。');
    for (const k of ['pinned', 'sidebar', 'sections', 'sourceViews', 'embedded', 'pageViews']) {
      d[k] ??= [];
      requireData(Array.isArray(d[k]), err + '视图列表无效。');
    }
    requireData(strings(d.pinned) && strings(d.sidebar) && d.sections.every(s => object(s) && text(s.title) &&
      strings(s.visible)), err + '字段布局无效。');
    let titles = 0;
    for (const p of d.properties) {
      requireData(object(p) && text(p.name) && !reserved.has(p.name) && !p.name.startsWith('__') &&
        !fields.has(d.id + '.' + p.name) && types.has(p.type), err + '字段名称重复、缺失或类型无效。');
      const key = d.id + '.' + p.name;
      fields.set(key, p);
      p.label ??= p.name;
      requireData(text(p.label), err + '字段标签无效。');
      if (p.type === 'title') titles++;
      if (p.type === 'formula') formulas.add(key);
      if (p.type === 'button') p.disabled = true;
      if (p.source != null) requireData(d.native && nativeFields.get(p.source) === p.type, err + '原生属性映射无效。');
      if (['select', 'multi_select', 'status'].includes(p.type)) {
        p.options ??= [];
        requireData(strings(p.options) && (p.type !== 'status' || p.options.length > 0) &&
          (p.groups == null || (object(p.groups) && Object.values(p.groups).every(strings))) &&
          (p.defaultOption == null || p.options.includes(p.defaultOption)), err + '选项或默认值无效。');
      }
    }
    requireData(titles === 1 && fields.get(d.id + '.' + d.title)?.type === 'title', err + '标题必须对应唯一的标题列。');
  }
  for (const d of definitions) {
    const err = 'schema.json 中集合 ' + d.id + ' 的';
    for (const p of d.properties) {
      if (p.type === 'relation') {
        requireData((p.to === null || (typeof p.to === 'string' && schema[p.to])) &&
          (p.limit == null || p.limit === 0 || p.limit === 1), err + '关联目标或数量限制无效。');
        if (p.inverse) {
          const other = fields.get(p.to + '.' + p.inverse);
          requireData(other?.type === 'relation' && other.to === d.id && other.inverse === p.name,
            err + '双向关联不匹配。');
        }
      }
      if (p.type === 'rollup') {
        const via = fields.get(d.id + '.' + p.via);
        requireData(via?.type === 'relation' && fields.has(via.to + '.' + p.target) &&
          (p.aggregate == null || aggregations.has(p.aggregate)), err + '汇总目标或算法无效。');
      }
    }
    for (const v of [...d.sourceViews, ...d.pageViews, ...d.embedded]) {
      requireData(validView(v), err + '视图定义无效。');
    }
  }
  requireData(object(expressions) && Object.keys(expressions).length === formulas.size, 'expressions.json 必须与公式列一一对应。');
  const ast = new Map();
  for (const key of formulas) {
    requireData(typeof expressions[key] === 'string', 'expressions.json 中的公式缺失或类型无效。');
    try { ast.set(key, compile(expressions[key])); }
    catch {
      // Valid records remain usable even when one expression cannot compile.
      fields.get(key).issue = '公式语法不受支持，此列无法计算。';
    }
  }
  requireData(object(templates), 'templates.json 需要以集合编号为键的对象。');
  for (const [id, rows] of Object.entries(templates)) {
    requireData(schema[id] && Array.isArray(rows), 'templates.json 的集合编号或模板列表无效。');
    const keys = new Set();
    for (const t of rows) {
      requireData(object(t) && text(t.key) && !keys.has(t.key) && text(t.label) && object(t.fields) &&
        (t.linked == null || validView(t.linked)) && (t.outline == null || typeof t.outline === 'string') &&
        Object.keys(t.fields).every(k => fields.has(id + '.' + k)), 'templates.json 中集合 ' + id + ' 的模板无效。');
      try {
        for (const [name, value] of Object.entries(t.fields)) normalize(fields.get(id + '.' + name), value, 'UTC');
      } catch { throw new PackageError('templates.json 中集合 ' + id + ' 的预填值无效。'); }
      keys.add(t.key);
    }
  }
  for (const d of definitions) d.templates = templates[d.id]?.length || 0;
  return { schema, fields, native, templates, expressions, ast };
}

export function readPackage(dataRoot = installedData) {
  try {
    const dir = packageDirectory(dataRoot);
    if (!dir) return { reason: '' };
    const pack = validate(readJSON(dir, 'schema.json'), readJSON(dir, 'expressions.json'), readJSON(dir, 'templates.json'));
    return { pack, reason: '' };
  } catch (err) {
    // File and decoder errors can contain a path or a fragment of user data.
    return { reason: err instanceof PackageError ? err.message : '无法读取本地扩展包，请检查目录和文件权限。' };
  }
}
