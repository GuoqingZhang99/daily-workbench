import { canonical, check, hash, Problem, str, uid } from './domain.mjs';
import { FolioGraph } from './folio-model.mjs';

// All writes, including relation changes, use the workbench's own transaction
// and revision counter. A preview rolls back even the generated row identity.
export class FolioService {
  constructor(store, pack) {
    this.store = store;
    this.pack = pack;
    this.plans = new Map();
    this.reference = { schema: pack.schema, templates: pack.templates, version: 3,
      rules: {}, cycleSources: {}, schedules: {}, monitors: [], supervisor: null, bindings: [] };
  }

  expire() {
    const now = Date.now();
    for (const [token, plan] of this.plans) if (plan.until <= now) this.plans.delete(token);
  }

  run(plan, receipt = null) {
    const s = this.store, { command, base, time, id } = plan;
    const actor = s.actor, effects = s.effects;
    return s.transaction(() => {
      try {
        check(Number.isSafeInteger(base) && base === s.epoch(), '工作区已更新，请刷新后重新预览。', 409);
        s.actor = 'manual';
        s.effects = [];
        const graph = new FolioGraph(s, this.pack, time);
        const { detail, result } = graph.apply(command, id);
        const ids = [...graph.changed];
        const signature = hash(canonical({ detail, ids, result }));
        const changed = ids.length > 0;
        if (!receipt) {
          return { signature, changed, now: time, base, source: detail.kind, focus: detail.title,
            details: changed ? [detail] : [], total: Number(changed), warnings: [], desk: [],
            current: changed ? null : result.open, canKeepTitle: false };
        }
        check(changed && signature === plan.signature, '影响范围与预览不一致，请重新预览。', 409);
        s.record(null, 'folio', '全景工作区 · ' + detail.kind + ' · ' + ids.length + ' 条记录');
        const version = s.commit();
        s.run('INSERT INTO folio_log(version,at,source,affected) VALUES(?,?,?,?)', version, s.now(), detail.kind,
          JSON.stringify({ ids, op: command.op }));
        const response = { changed, version, result };
        s.run('INSERT INTO receipt(request,digest,result) VALUES(?,?,?)', receipt.request, receipt.digest, JSON.stringify(response));
        return response;
      } finally {
        s.actor = actor;
        s.effects = effects;
      }
    }, !receipt);
  }

  preview(owner, data) {
    this.expire();
    check(data?.command && typeof data.command === 'object', '缺少记录操作。');
    const plan = { owner, base: data.base, time: this.store.now(), id: uid(), command: structuredClone(data.command) };
    const { signature, ...reply } = this.run(plan);
    if (!reply.changed) return reply;
    const token = uid(), until = Date.now() + 5 * 60_000;
    if (this.plans.size >= 80) this.plans.delete(this.plans.keys().next().value);
    this.plans.set(token, { ...plan, until, signature });
    return { ...reply, token, until: new Date(until).toISOString() };
  }

  confirm(owner, data) {
    this.expire();
    const token = str(data?.token, 60, true);
    check(/^[\da-f-]{36}$/.test(token), '确认号不正确。');
    const s = this.store, request = 'folio.' + token, digest = hash(owner + '|' + request + '|' + s.workspace);
    const previous = s.get('SELECT digest,result FROM receipt WHERE request=?', request);
    if (previous) {
      check(previous.digest === digest, '已由其他会话处理。', 403);
      return { ...JSON.parse(previous.result), replay: true };
    }
    const plan = this.plans.get(token);
    check(plan && plan.owner === owner, '预览已失效，请重新检查修改。', 409);
    const response = this.run(plan, { request, digest });
    this.plans.delete(token);
    s.onChange(response.version);
    return response;
  }

  route(path, verb, params, data, owner) {
    const s = this.store;
    if (verb === 'GET') {
      if (path === '/api/folio/schema') return this.reference;
      if (path === '/api/folio') return s.snapshot(() => new FolioGraph(s, this.pack).catalog(params.get('scope')));
      if (path === '/api/folio/record') {
        return s.snapshot(() => {
          const graph = new FolioGraph(s, this.pack);
          return { version: s.epoch(), row: graph.inspect(graph.row(params.get('id')), true) };
        });
      }
      if (path === '/api/folio/expression') {
        const key = params.get('db') + '.' + params.get('field');
        const column = this.pack.fields.get(key);
        check(column && ['formula', 'rollup'].includes(column.type), '请选择公式或汇总列。');
        return { column, expression: this.pack.expressions[key] || '' };
      }
    }
    if (verb === 'POST') {
      if (path === '/api/folio/preview') return this.preview(owner, data);
      if (path === '/api/folio/confirm') return this.confirm(owner, data);
      if (path === '/api/folio/cancel') {
        const p = this.plans.get(data?.token);
        if (p && p.owner === owner) this.plans.delete(data.token);
        return { ok: true };
      }
    }
    throw new Problem('未找到该扩展请求。', 404);
  }
}
