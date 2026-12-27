import { request } from 'node:http';
import { check, Problem } from './domain.mjs';

const defaults = { host: 'http://127.0.0.1:11434', model: '', enabled: false };
const sessions = new WeakMap();
const cloudTag = /(?:^|[:/._-])cloud(?:$|[:/._-])/i;

function endpoint(host) {
  // Check the original spelling before URL parsing could normalize a path or a numeric alias.
  const match = typeof host === 'string' && /^http:\/\/(127\.0\.0\.1|localhost|\[::1\]):([1-9]\d{0,4})\/?$/i.exec(host);
  check(match && Number(match[2]) <= 65535, '请输入本机 Ollama 地址，例如 http://127.0.0.1:11434。');
  return 'http://' + (match[1] === '[::1]' ? '[::1]' : '127.0.0.1') + ':' + match[2];
}

function modelName(value) {
  return typeof value === 'string' && value.length <= 512 &&
    /^(?:[a-z0-9_.-]+:\d{1,5}\/)?(?:[a-z0-9_][a-z0-9_.-]*\/)*[a-z0-9_][a-z0-9_.-]*(?::[a-z0-9_][a-z0-9_.-]*)?$/i.test(value) &&
    !cloudTag.test(value) && !/:local$/i.test(value);
}

function settings(store) {
  const row = store.get("SELECT value FROM meta WHERE key='ollama'");
  if (!row) return defaults;
  try {
    const { host, model, enabled } = JSON.parse(row.value);
    if (modelName(model)) return { host: endpoint(host), model, enabled: enabled === true };
  } catch {}
  return defaults;
}

function connection(store) {
  if (!sessions.has(store)) sessions.set(store, new AbortController());
  return sessions.get(store).signal;
}

function save(store, config) {
  store.run("INSERT OR REPLACE INTO meta(key,value) VALUES('ollama',?)", JSON.stringify(config));
  // A slow connect or chat cannot restore or use a connection the user just closed.
  sessions.get(store)?.abort();
  sessions.delete(store);
}

function active(signal) {
  check(!signal.aborted, '本机模型连接已变化，请重新操作。', 409);
}

async function exchange(host, path, body, signal) {
  active(signal);
  const timeout = AbortSignal.timeout(path === '/api/chat' ? 120000 : 5000);
  const data = body && Buffer.from(JSON.stringify(body));
  try {
    // A direct request to a numeric loopback address. No DNS, proxy agent or redirect handling.
    const response = await new Promise((resolve, reject) => {
      const req = request(endpoint(host) + path, {
        method: data ? 'POST' : 'GET', agent: false, signal: AbortSignal.any([signal, timeout]),
        headers: data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}
      }, resolve);
      req.on('error', reject);
      req.end(data);
    });
    if (response.statusCode !== 200) {
      response.destroy();
      // The local-only lookup returns 404 for a remote alias or a removed tag.
      if (path === '/api/show' && response.statusCode === 404) return null;
      throw new Problem('本机 Ollama 返回错误（' + response.statusCode + '）。请检查服务地址和模型。', 502);
    }
    const chunks = [];
    let length = 0;
    for await (const chunk of response) {
      length += chunk.length;
      check(length <= 4 * 1024 * 1024, '本机模型服务返回的内容过长。', 502);
      chunks.push(chunk);
    }
    active(signal);
    const result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    check(result && typeof result === 'object' && !Array.isArray(result) && !result.error,
      '本机 Ollama 返回的内容无效。', 502);
    return result;
  } catch (error) {
    active(signal);
    if (error instanceof Problem) throw error;
    if (error instanceof SyntaxError) throw new Problem('未收到有效的 Ollama 答复。请检查服务地址。', 502);
    throw new Problem(timeout.aborted ? '本机模型响应超时。' : '无法连接本机 Ollama，请检查地址和服务状态。', 503);
  }
}

function local(record) {
  return !!record && !record.remote_host && !record.remote_model && !record.details?.remote_host &&
    !record.details?.remote_model && !record.cloud && !record.remote &&
    !cloudTag.test(record.details?.parent_model || '');
}

async function candidates(host, signal) {
  const { models } = await exchange(host, '/api/tags', undefined, signal);
  check(Array.isArray(models), '未收到本机模型列表。请检查 Ollama 地址。', 502);
  const names = new Map();
  for (const row of models) {
    if (!modelName(row?.name)) continue;
    const key = row.name.toLowerCase();
    const usable = !names.has(key) && local(row) && (!row.model || row.model === row.name) &&
      (!row.capabilities || Array.isArray(row.capabilities) && row.capabilities.includes('completion'));
    names.set(key, usable ? row.name : null);
  }
  return [...names.values()].filter(Boolean);
}

// Use the explicit local source on both calls. A name may be rebound between
// checking the installed manifest and asking the server to run the model.
async function verify(host, model, signal) {
  const info = await exchange(host, '/api/show', { model: model + ':local' }, signal);
  return local(info) && Array.isArray(info.capabilities) && info.capabilities.includes('completion');
}

async function available(host, signal) {
  const names = await candidates(host, signal);
  const models = [];
  // Keep requests bounded even when a workstation has many installed models.
  for (let i = 0; i < names.length; i += 4) {
    const batch = names.slice(i, i + 4);
    const usable = await Promise.all(batch.map(model => verify(host, model, signal)));
    models.push(...batch.filter((_, index) => usable[index]));
  }
  return models;
}

function status(config, models = [], online = false) {
  return { ...config, models, online, providers: ['ollama'],
    defaultModel: config.enabled && models.includes(config.model) ? config.model : '' };
}

export async function capabilities(store) {
  const config = settings(store);
  if (!config.enabled) return status(config);
  const signal = connection(store);
  try {
    const models = await available(config.host, signal);
    active(signal);
    return status(config, models, true);
  } catch (error) {
    if (!(error instanceof Problem)) throw error;
    return status(settings(store));
  }
}

export async function configure(store, data) {
  check(data && ['test', 'connect', 'disconnect'].includes(data.action), '未知的连接操作。');
  const previous = settings(store);
  if (data.action === 'disconnect') {
    const config = { ...previous, enabled: false };
    save(store, config);
    return status(config);
  }
  const host = endpoint(data.host === undefined ? previous.host : data.host);
  const config = host === previous.host ? previous : { ...defaults, host };
  const model = data.model === undefined ? config.model : data.model;
  if (data.action === 'connect') check(modelName(model), '请选择已安装的本机模型。');
  const signal = connection(store);
  const models = await available(host, signal);
  active(signal);
  if (data.action === 'test') return status(config, models, true);
  check(models.includes(model), '所选模型在本机不可用。请检查模型和 Ollama 版本。');
  const next = { host, model, enabled: true };
  save(store, next);
  return status(next, models, true);
}

export async function complete(store, { model: requested, prompt, instructions, shape, base, signal: caller }) {
  const config = settings(store);
  check(config.enabled, '请先在设置中连接本机 Ollama 并选择模型。', 409);
  const signal = caller ? AbortSignal.any([caller, connection(store)]) : connection(store);
  const model = requested ?? config.model;
  check(modelName(model), '请选择已安装的本机模型。');
  const names = await candidates(config.host, signal);
  check(names.includes(model) && await verify(config.host, model, signal),
    '本机缺少所选模型，或该模型不支持本机对话。请重新选择。');
  check(base === store.epoch(), '准备提问时资料已更新，请重新提问。', 409);
  const result = await exchange(config.host, '/api/chat', {
    model: model + ':local',
    messages: [{ role: 'system', content: instructions }, { role: 'user', content: prompt }],
    format: shape, stream: false, think: false, truncate: false, shift: false,
    options: { temperature: 0, num_predict: 1500 }
  }, signal);
  active(signal);
  check(result.done === true && result.done_reason !== 'length', '模型输出被截断。请缩小范围后再试。', 502);
  check(local(result) && [model, model + ':local'].includes(result.model) &&
    !result.message?.tool_calls?.length && result.message?.role === 'assistant' &&
    typeof result.message.content === 'string', '本机模型的答复与请求不符。', 502);
  return { model, raw: result.message.content };
}
