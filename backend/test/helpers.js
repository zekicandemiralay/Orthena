// Test harness: a fresh database in a temp folder, the real app on a random
// port, and a tiny cookie-keeping HTTP client per user.

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-test-'));
process.env.DB_PATH = path.join(dir, 'test.db');
process.env.APP_SECRET = 'test-secret';
process.env.ADMIN_USERNAME = 'admin';
process.env.ADMIN_PASSWORD = 'admin-pass-1';
process.env.SECURE_COOKIE = 'false';
process.env.PUBLIC_URL = 'https://example.test:4011';
process.env.POW_BITS = '4'; // sign-up puzzles stay instant in tests
process.env.NODE_ENV = 'test';

const app = require('../src/index');

let server;
let base;

async function start() {
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
}

async function stop() {
  await new Promise((resolve) => server.close(resolve));
  require('../src/db').closeDb();
  fs.rmSync(dir, { recursive: true, force: true });
}

class Agent {
  constructor() {
    this.cookies = {};
  }

  async req(method, url, body, extraHeaders = {}) {
    const headers = { 'Content-Type': 'application/json', ...extraHeaders };
    const cookie = Object.entries(this.cookies)
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
    if (cookie) headers.Cookie = cookie;
    const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const sc of res.headers.getSetCookie()) {
      const [pair] = sc.split(';');
      const i = pair.indexOf('=');
      const k = pair.slice(0, i);
      const v = pair.slice(i + 1);
      if (v) this.cookies[k] = v;
      else delete this.cookies[k];
    }
    let data = null;
    try {
      data = await res.json();
    } catch {
      /* no body */
    }
    return { status: res.status, data };
  }

  get(url) {
    return this.req('GET', url);
  }

  post(url, body = {}) {
    return this.req('POST', url, body);
  }

  patch(url, body = {}) {
    return this.req('PATCH', url, body);
  }

  async push(mutations) {
    const r = await this.post('/api/sync/push', { mutations });
    if (r.status !== 200) throw new Error(`push failed ${r.status} ${JSON.stringify(r.data)}`);
    return r.data.results;
  }

  /** Everything this user can see: { table: Map(id -> row) }, following pages. */
  async pullAll(since = 0) {
    const rows = {};
    let cursor = since;
    for (;;) {
      const r = await this.get(`/api/sync/pull?since=${cursor}`);
      if (r.status !== 200) throw new Error(`pull failed ${r.status}`);
      for (const [t, list] of Object.entries(r.data.rows)) {
        rows[t] ??= new Map();
        for (const row of list) rows[t].set(row.id, row);
      }
      cursor = r.data.cursor;
      if (!r.data.hasMore) break;
    }
    rows.cursor = cursor;
    return rows;
  }
}

const id = () => crypto.randomUUID();
const iso = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString();

/** One mutation; every field stamped with the same edit time. */
function mut(table, rowId, fields, ts = iso()) {
  return { table, id: rowId, fields, fts: Object.fromEntries(Object.keys(fields).map((k) => [k, ts])) };
}

/** Signs in; then acknowledges the privacy notice / terms (unless `consent: false`). */
async function login(username, password, kind, { consent = true } = {}) {
  const c = new Agent();
  const r = await c.post('/api/auth/login', { username, password, kind });
  if (r.status !== 200) throw new Error(`login ${username} failed: ${r.status} ${JSON.stringify(r.data)}`);
  c.account = r.data;
  if (consent) await giveConsent(c);
  return c;
}

/** Sets up two-step sign-in for a signed-in administrator, as the app does. Returns the secret and recovery codes. */
async function enrolAdmin(agent, password) {
  const totp = require('../src/lib/totp');
  const setup = await agent.post('/api/auth/2fa/setup', { password });
  if (setup.status !== 200) throw new Error(`2fa setup failed: ${setup.status} ${JSON.stringify(setup.data)}`);
  const code = totp.codeAt(setup.data.secret, totp.stepOf());
  const enabled = await agent.post('/api/auth/2fa/enable', { code });
  if (enabled.status !== 200) throw new Error(`2fa enable failed: ${enabled.status} ${JSON.stringify(enabled.data)}`);
  return { secret: setup.data.secret, recovery: enabled.data.recovery_codes, code };
}

/** First sign-in with a code; then acknowledges the notice / terms (unless `consent: false`). */
async function activate(username, code, password, { consent = true } = {}) {
  const c = new Agent();
  const r = await c.post('/api/auth/activation/complete', { username, code, password });
  if (r.status !== 200) throw new Error(`activation of ${username} failed: ${r.status} ${JSON.stringify(r.data)}`);
  c.account = r.data;
  if (consent) await giveConsent(c);
  return c;
}

/** Open sign-up, solving the puzzle like the app does. */
async function signup(fields) {
  const { solve } = require('../src/lib/pow');
  const c = new Agent();
  const ch = await c.get('/api/auth/challenge');
  const r = await c.post('/api/auth/signup', { accept: true, ...fields, challenge: ch.data.challenge, nonce: solve(ch.data.challenge) });
  c.account = r.data;
  c.res = r;
  return c;
}

/** The code in the last email sent to an address (no SMTP in tests: the mailer keeps them). */
function lastCode(to) {
  const { outbox } = require('../src/lib/mailer');
  const m = [...outbox].reverse().find((x) => x.to === to);
  return m ? m.text.match(/\b(\d{6})\b/)[1] : null;
}

async function giveConsent(c) {
  const texts = await c.get('/api/privacy');
  const r = await c.post('/api/privacy/consent', { version: texts.data.version });
  if (r.status !== 200) throw new Error(`consent failed: ${r.status} ${JSON.stringify(r.data)}`);
}

/** What a browser's CORS preflight from `origin` is told: the allowed origin, or null. */
async function allowedOrigin(origin) {
  const res = await fetch(`${base}/api/sync/push`, {
    method: 'OPTIONS',
    headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
  });
  return res.headers.get('access-control-allow-origin');
}

const baseUrl = () => base;

module.exports = { enrolAdmin, start, stop, Agent, baseUrl, id, iso, mut, login, activate, giveConsent, signup, lastCode, allowedOrigin };
