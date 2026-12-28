import {createDesktopOAuth} from '../integrations/google-calendar/desktop-oauth.mjs';
import {check, day, offset, Problem} from './domain.mjs';
import {busyOnly, CalendarBatches} from './calendar-batches.mjs';

const messages = {
  CALENDAR_CONFIG: '请选择 Google 桌面应用的 OAuth 客户端 JSON，或配置本机客户端环境变量。',
  CALENDAR_PENDING: '已有 Google 日历连接或正在授权，请先取消或断开。',
  CALENDAR_AUTH: 'Google 日历授权已失效，请重新连接。',
  CALENDAR_DENIED: '未获得 Google 日历只读权限，请重新连接。',
  CALENDAR_CANCELLED: '已取消本次 Google 日历连接。',
  CALENDAR_EXPIRED: 'Google 日历授权已过期，请重新连接。',
  CALENDAR_BIND: '无法创建本机授权回调，请稍后重试。',
  CALENDAR_UPSTREAM: 'Google 日历暂时无法访问，请检查网络后重试。',
  CALENDAR_LIMIT: 'Google 日历请求过多，请稍后重试或缩小日期范围。',
  CALENDAR_RANGE: '请检查本机时区与日期范围。',
  CALENDAR_FORMAT: '无法读取 Google 日历返回的数据，请稍后再试。'
};
const known = code => Object.hasOwn(messages, code) ? code : 'CALENDAR_UPSTREAM';
const failure = (code, status = 409) => new Problem(messages[known(code)], status, {calendarError: known(code)});
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const maxBytes = 16 * 1024;
const desktopFields = new Set(['client_id', 'client_secret', 'project_id', 'auth_uri', 'token_uri',
  'auth_provider_x509_cert_url', 'redirect_uris']);
const googleEndpoints = {
  auth_uri: ['https://accounts.google.com/o/oauth2/auth', 'https://accounts.google.com/o/oauth2/v2/auth'],
  token_uri: ['https://oauth2.googleapis.com/token', 'https://accounts.google.com/o/oauth2/token'],
  auth_provider_x509_cert_url: ['https://www.googleapis.com/oauth2/v1/certs']
};

function loopback(uri) {
  if (typeof uri !== 'string') return false;
  const match = /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::(\d{1,5}))?\/?$/.exec(uri);
  return !!match && (!match[1] || Number(match[1]) >= 1 && Number(match[1]) <= 65535);
}

// Copy only the desktop client fields. No pre-authorized tokens, callback
// destinations or service endpoints can be supplied through settings.
function credentials(id, secret) {
  if (typeof id !== 'string' || id.length > 512 || !/^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(id)) return;
  if (secret !== undefined && (typeof secret !== 'string' || !/^[!-~]{1,512}$/.test(secret))) return;
  return {GOOGLE_CALENDAR_CLIENT_ID: id, GOOGLE_CALENDAR_CLIENT_SECRET: secret};
}

function desktopClient(input) {
  let json;
  try {
    const text = typeof input === 'string' ? input : JSON.stringify(input);
    if (Buffer.byteLength(text) > maxBytes) throw failure('CALENDAR_CONFIG', 400);
    json = JSON.parse(text.trim());
  } catch {
    throw failure('CALENDAR_CONFIG', 400);
  }
  const client = json?.installed;
  if (!object(json) || Object.keys(json).length !== 1 || !object(client) ||
      Object.keys(client).some(key => !desktopFields.has(key))) {
    throw failure('CALENDAR_CONFIG', 400);
  }
  for (const [key, allowed] of Object.entries(googleEndpoints)) {
    if (Object.hasOwn(client, key) && !allowed.includes(client[key])) throw failure('CALENDAR_CONFIG', 400);
  }
  const redirects = client.redirect_uris;
  if (redirects !== undefined && (!Array.isArray(redirects) || !redirects.length || !redirects.every(loopback))) {
    throw failure('CALENDAR_CONFIG', 400);
  }
  const result = credentials(client.client_id, client.client_secret);
  if (!result) throw failure('CALENDAR_CONFIG', 400);
  return result;
}

// A browser session owns its own in-memory authorization. The store supplies
// only the display time zone and clock. Automatic checks may share a result
// for three seconds inside this grant. Explicit refresh always reads again.
export class CalendarLayer {
  #store;
  #enabled;
  #env;
  #options;
  #batches;
  #sessions = new Map();
  #errors = new WeakMap();
  #reads = 0;
  #closed = false;

  constructor(store, {enabled = true, env = process.env, fetchImpl = globalThis.fetch, now = Date.now} = {}) {
    this.#store = store;
    this.#enabled = !!enabled && !store.example && !store.demo;
    this.#env = credentials(env.GOOGLE_CALENDAR_CLIENT_ID, env.GOOGLE_CALENDAR_CLIENT_SECRET || undefined);
    this.#options = {fetchImpl, now};
    this.#batches = new CalendarBatches(now);
  }

  #clear(session, reason = '') {
    this.#batches.clearSession(session);
    const entry = this.#sessions.get(session);
    if (entry) {
      clearTimeout(entry.timer);
      entry.oauth.close();
      this.#sessions.delete(session);
    }
    if (reason) this.#errors.set(session, known(reason));
    else this.#errors.delete(session);
  }

  #check(session) {
    check(!this.#closed, '日历连接已关闭', 409);
    check(!this.#store.demo && this.#enabled, '当前工作台未启用 Google 日历', 403);
    if (session.until <= this.#options.now()) {
      this.#clear(session);
      throw new Problem('会话已过期，请刷新工作台', 401);
    }
  }

  #schedule(session, entry, expiresAt) {
    const until = Math.min(session.until ?? Infinity, expiresAt || Infinity);
    if (!Number.isFinite(until)) return;
    entry.timer = setTimeout(() => {
      if (this.#sessions.get(session) !== entry) return;
      if (session.until <= this.#options.now()) return this.#clear(session);
      // A completed attempt now follows the browser session lifetime.
      // Otherwise discard client details even if the page stopped polling.
      const state = this.status(session);
      if (state.connected || state.pending) this.#schedule(session, entry, state.expiresAt);
    }, Math.max(1, until - this.#options.now()));
    entry.timer.unref();
  }

  status(session = this) {
    const enabled = !this.#closed && !this.#store.demo && !!this.#enabled;
    const entry = this.#sessions.get(session);
    let state = entry?.oauth.status();
    if (!enabled || session.until <= this.#options.now()) {
      this.#clear(session);
      state = null;
    } else if (state && !state.connected && (!state.pending || state.expiresAt <= this.#options.now())) {
      this.#clear(session, state.error || 'CALENDAR_EXPIRED');
      state = null;
    }
    const error = this.#errors.get(session) || '';
    return {
      enabled, ready: enabled && !!(state || this.#env),
      configuredBy: state ? entry.source : enabled && this.#env ? 'env' : '',
      connected: !!state?.connected, pending: !!state?.pending, expiresAt: state?.expiresAt || 0,
      error, message: messages[error] || ''
    };
  }

  async connect(data = {}, session = this) {
    this.#check(session);
    const previous = this.status(session);
    if (previous.pending || previous.connected) throw failure('CALENDAR_PENDING');
    if (!object(data) || Object.keys(data).some(key => key !== 'client')) throw failure('CALENDAR_CONFIG', 400);
    const supplied = Object.hasOwn(data, 'client');
    const env = supplied ? desktopClient(data.client) : this.#env;
    if (!env) throw failure('CALENDAR_CONFIG', 400);
    const oauth = createDesktopOAuth({...this.#options, env});
    const entry = {oauth, source: supplied ? 'session' : 'env'};
    this.#errors.delete(session);
    this.#sessions.set(session, entry);
    let result;
    try {
      result = await oauth.begin();
    } catch (err) {
      if (this.#sessions.get(session) !== entry) throw failure('CALENDAR_CANCELLED');
      this.#clear(session, known(err.code));
      throw failure(err.code);
    }
    this.#check(session);
    if (this.#sessions.get(session) !== entry) throw failure('CALENDAR_CANCELLED');
    this.#schedule(session, entry, result.expiresAt);
    return {...this.status(session), url: result.url};
  }

  cancel(session = this) {
    if (!this.status(session).connected) this.#clear(session);
    return this.status(session);
  }

  disconnect(session = this) {
    this.#clear(session);
    return this.status(session);
  }

  async get({start, end, titles = false, automatic = false}, session = this) {
    const off = {mode: 'off', enabled: false, events: [], manageable: this.#enabled};
    if (!this.#enabled) return off;
    this.#check(session);
    day(start);
    day(end);
    check(start < end && end <= offset(start, 62), '一次最多读取 62 天');
    if (!this.status(session).connected) return off;
    const entry = this.#sessions.get(session);
    const range = {start, end, timeZone: this.#store.zone, hideTitles: titles !== true};
    const key = JSON.stringify([this.#store.workspace, start, end, range.timeZone, range.hideTitles]);
    return this.#batches.read({session, key, automatic}, batch=>this.#read(session, entry, range, batch));
  }

  async #read(session, entry, range, batch) {
    check(this.#reads < 5, '还有日历请求正在进行中，请稍后重试', 429);
    this.#reads++;
    try {
      let data = await entry.oauth.read(range);
      this.#check(session);
      if (this.#sessions.get(session) !== entry) throw failure('CALENDAR_CANCELLED');
      if (batch && range.hideTitles) data = busyOnly(data);
      return {...data, checked: this.#store.now(), mode: 'live', enabled: true, live: true, provider: 'google'};
    } catch (err) {
      if (err instanceof Problem) throw err;
      if (this.#sessions.get(session) !== entry) throw failure('CALENDAR_CANCELLED');
      this.status(session);
      throw failure(err.code, err.code === 'CALENDAR_LIMIT' ? 429 : 409);
    } finally {
      this.#reads--;
    }
  }

  close() {
    this.#closed = true;
    this.#batches.close();
    for (const session of this.#sessions.keys()) this.#clear(session);
  }
}
