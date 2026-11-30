// The offline-first engine end to end: the real sync code + local database
// (fake-indexeddb) against the real backend (temporary SQLite). "This device"
// is whoever's cookie the patched fetch carries; other people act through
// plain HTTP calls.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import 'fake-indexeddb/auto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-front-'));
let server;
let base;
let online = true;
let serverDown = false;
let deviceCookie = '';
let serverAhead = 0; // ms the server's clock is ahead of this device's
const realFetch = globalThis.fetch;

async function http(method, url, body, cookie) {
  const res = await realFetch(base + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const setCookie = res.headers.getSetCookie().find((c) => c.startsWith('orthena_session='));
  return { status: res.status, data: await res.json().catch(() => null), cookie: setCookie ? setCookie.split(';')[0] : null };
}
const login = async (username, password, kind) => (await http('POST', '/api/auth/login', { username, password, kind })).cookie;
const activate = async (username, code, password) => (await http('POST', '/api/auth/activation/complete', { username, code, password })).cookie;
/** A client accepts the current KVKK texts (their records are served only after that). */
async function consent(cookie) {
  const texts = await http('GET', '/api/privacy', undefined, cookie);
  await http('POST', '/api/privacy/consent', { version: texts.data.version }, cookie);
}
const mut = (table, id, fields, ts = new Date().toISOString()) => ({ table, id, fields, fts: Object.fromEntries(Object.keys(fields).map((k) => [k, ts])) });

const S = {};

beforeAll(async () => {
  process.env.DB_PATH = path.join(tmp, 'test.db');
  process.env.APP_SECRET = 'test-secret';
  process.env.ADMIN_USERNAME = 'admin';
  process.env.ADMIN_PASSWORD = 'admin-pass-1';
  process.env.SECURE_COOKIE = 'false';
  const app = require('../../../../backend/src/index');
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  Object.defineProperty(globalThis.navigator, 'onLine', { get: () => online, configurable: true });
  globalThis.fetch = async (url, opts = {}) => {
    if (serverDown || !online) throw new TypeError('fetch failed');
    const res = await realFetch(base + url, { ...opts, headers: { ...(opts.headers || {}), Cookie: deviceCookie } });
    if (!serverAhead || !url.startsWith('/api/sync/')) return res;
    // This device's clock is behind the server's: the server's "now" says so.
    const body = await res.json();
    if (typeof body?.now === 'number') body.now += serverAhead;
    return new Response(JSON.stringify(body), { status: res.status, headers: res.headers });
  };

  // A provider (this device) with one client.
  S.provider = await login('admin', 'admin-pass-1', 'provider');
  await consent(S.provider); // providers acknowledge the notice and terms too
  const p = await http('POST', '/api/provider/clients', { username: 'ali.veli', first_name: 'Ali' }, S.provider);
  S.clientId = p.data.client_id;
  S.client = await activate('ali.veli', p.data.activation.code, 'client-pass-1');
  await consent(S.client);
  const me = await http('GET', '/api/auth/me', undefined, S.provider);
  S.providerId = me.data.id;
  deviceCookie = S.provider;
});

afterAll(() => {
  globalThis.fetch = realFetch;
  server.close();
  require('../../../../backend/src/db').closeDb();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('offline-first sync', async () => {
  const { db, getMeta, setMeta, clearLocalData } = await import('../db');
  const data = await import('../data');
  const { syncNow, useSyncStore, setSyncHooks, adoptAccount } = await import('../sync');
  const serverRows = async (table, cookie = S.provider) => (await http('GET', '/api/sync/pull?since=0', undefined, cookie)).data.rows[table];

  it('first sync downloads what the account may see', async () => {
    await adoptAccount(S.providerId);
    await syncNow();
    expect(useSyncStore.getState().status).toBe('idle');
    expect((await db.client_profiles.get(S.clientId)).first_name).toBe('Ali');
    expect((await db.links.toArray()).map((l) => l.client_username)).toEqual(['ali.veli']);
  });

  it('queues edits while offline (one entry per row) and uploads them later', async () => {
    online = false;
    S.venue = await data.saveVenue(S.providerId, { name: 'Moda', color: '#0d9488', sort_order: 0 });
    S.appt = await data.createAppointment(S.providerId, {
      client_id: S.clientId,
      venue_id: S.venue,
      start: '2030-01-10T09:00:00.000Z',
      end: '2030-01-10T09:30:00.000Z',
      title: 'Check-up',
    });
    await data.updateRow('appointments', S.appt, { title: 'Check-up (moved)' });
    expect(await db.outbox.count()).toBe(2); // venue + appointment, edits merged
    await syncNow();
    expect(useSyncStore.getState().status).toBe('offline');
    expect(await serverRows('appointments')).toHaveLength(0);

    online = true;
    await syncNow();
    expect(await db.outbox.count()).toBe(0);
    const remote = await serverRows('appointments');
    expect(remote.map((a) => [a.title, a.venue_id])).toEqual([['Check-up (moved)', S.venue]]);
  });

  it('keeps changes when the server is down, then retries', async () => {
    await data.updateRow('appointments', S.appt, { description: 'Bring your X-rays' });
    serverDown = true;
    await syncNow();
    expect(useSyncStore.getState().status).toBe('error');
    expect(await db.outbox.count()).toBe(1);
    serverDown = false;
    await syncNow();
    expect(await db.outbox.count()).toBe(0);
    expect((await serverRows('appointments'))[0].description).toBe('Bring your X-rays');
  });

  it('a client cancelling while this device edits offline: both changes survive', async () => {
    online = false;
    await data.updateRow('appointments', S.appt, { title: 'Control' });
    // Meanwhile, on the client's phone (a different field):
    const later = new Date(Date.now() + 1000).toISOString();
    const r = await http('POST', '/api/sync/push', { mutations: [mut('appointments', S.appt, { status: 'cancelled', cancel_reason: 'Sick' }, later)] }, S.client);
    expect(r.data.results[0].status).toBe('ok');
    online = true;
    await syncNow();
    const local = await db.appointments.get(S.appt);
    expect([local.title, local.status, local.cancelled_by]).toEqual(['Control', 'cancelled', 'client']);
    const remote = (await serverRows('appointments'))[0];
    expect([remote.title, remote.status]).toEqual(['Control', 'cancelled']);
    // ... and the provider's device received the important notification.
    const n = (await db.notifications.toArray()).find((x) => x.kind === 'appt_cancelled');
    expect(n.priority).toBe('high');
  });

  it('a download keeps a newer local edit that is still queued', async () => {
    online = false;
    await data.updateRow('appointments', S.appt, { description: 'Local, not yet sent' });
    online = true;
    // Pull only (the server has an older description): the local one must stay.
    const { _internal } = await import('../sync');
    await setMeta('cursor', 0);
    await _internal.pullChanges();
    expect((await db.appointments.get(S.appt)).description).toBe('Local, not yet sent');
    expect(await db.outbox.count()).toBe(1);
    await syncNow();
    expect((await serverRows('appointments'))[0].description).toBe('Local, not yet sent');
  });

  it('an edit that lost to a newer one on the server is replaced by the server version', async () => {
    online = false;
    await data.updateRow('appointments', S.appt, { title: 'Old idea' });
    online = true;
    // Same field, edited later on another of the provider's devices.
    await http('POST', '/api/sync/push', { mutations: [mut('appointments', S.appt, { title: 'Newer idea' }, new Date(Date.now() + 1000).toISOString())] }, S.provider);
    await syncNow();
    expect((await db.appointments.get(S.appt)).title).toBe('Newer idea');
    expect(await db.outbox.count()).toBe(0);
  });

  it('a payment plan and its schedule go up together, parents first', async () => {
    S.plan = await data.createPaymentPlan(S.providerId, S.clientId, {
      title: 'Implant',
      currency: 'TRY',
      total: 1000000,
      down_payment: 200000,
      down_payment_date: '2030-01-01',
      installments: 4,
      first_due_date: '2030-02-01',
    });
    await syncNow();
    const pays = await serverRows('payments');
    expect(pays.map((p) => p.amount).sort()).toEqual([200000, 200000, 200000, 200000, 200000]);
  });

  it('a change the server refuses is undone locally', async () => {
    // Switch this device to the client.
    await clearLocalData();
    deviceCookie = S.client;
    await adoptAccount(S.clientId);
    await syncNow();
    const pay = (await db.payments.toArray())[0];
    let rejected = null;
    setSyncHooks({ rejected: (r) => (rejected = r) });
    await data.markPaid(pay.id, { paid_at: '2030-01-01', method: 'cash' }); // clients can't
    expect((await db.payments.get(pay.id)).status).toBe('paid'); // optimistic
    await syncNow();
    expect(rejected?.[0]?.status).toBe('forbidden');
    expect((await db.payments.get(pay.id)).status).toBe('due');
    expect(await db.outbox.count()).toBe(0);
  });

  it('a note the provider stops sharing disappears from the client’s device', async () => {
    const id = crypto.randomUUID();
    await http('POST', '/api/sync/push', { mutations: [mut('client_notes', id, { client_id: S.clientId, title: 'X-ray', body: 'All good', shared: 1 })] }, S.provider);
    await syncNow();
    expect((await db.client_notes.get(id)).body).toBe('All good');
    await http('POST', '/api/sync/push', { mutations: [mut('client_notes', id, { shared: 0 })] }, S.provider);
    await syncNow();
    const gone = await db.client_notes.get(id);
    expect(gone.is_deleted).toBe(1);
    expect(gone.body).toBeUndefined();
  });

  it('starts over when the server database was replaced (epoch changed)', async () => {
    await setMeta('epoch', 'some-older-server');
    await db.appointments.put({ id: 'ghost-appointment-1', start: '2030-01-01T00:00:00.000Z', is_deleted: 0, fts: {} });
    await syncNow();
    expect(await db.appointments.get('ghost-appointment-1')).toBeUndefined();
    expect(await db.appointments.get(S.appt)).toBeTruthy();
    expect(await getMeta('epoch')).not.toBe('some-older-server');
  });

  it('a client who has not consented yet: sync asks for it instead of failing', async () => {
    const p = await http('POST', '/api/provider/clients', { username: 'zeynep.ak', first_name: 'Zeynep' }, S.provider);
    const cookie = await activate('zeynep.ak', p.data.activation.code, 'client-pass-2');
    const me = await http('GET', '/api/auth/me', undefined, cookie);
    deviceCookie = cookie;
    await adoptAccount(me.data.id);
    S.pat2 = me.data.id;
    let asked = 0;
    setSyncHooks({ consentRequired: () => asked++ });
    await syncNow();
    expect(useSyncStore.getState().status).toBe('consent');
    expect(asked).toBe(1);
    expect(await db.client_profiles.get(S.pat2)).toBeUndefined(); // nothing served
    await consent(cookie);
    await syncNow();
    expect(useSyncStore.getState().status).toBe('idle');
    expect((await db.client_profiles.get(S.pat2)).first_name).toBe('Zeynep');
  });

  it('edit times follow the server clock, not a wrong device clock', async () => {
    const { clockOffset } = await import('../clock');
    serverAhead = 3 * 3600 * 1000; // this phone's clock is 3 hours behind
    try {
      await syncNow();
      expect(Math.abs(clockOffset() - serverAhead)).toBeLessThan(5000);
      await data.saveProfile('client', S.pat2, { phone: '05551112233' });
      const queued = await db.outbox.get(`client_profiles:${S.pat2}`);
      // Stamped with the server's time, not the phone's.
      expect(Math.abs(Date.parse(queued.fts.phone) - (Date.now() + serverAhead))).toBeLessThan(5000);
      await syncNow();
      expect(await db.outbox.count()).toBe(0);
      const row = (await serverRows('client_profiles', deviceCookie)).find((r) => r.id === S.pat2);
      expect(row.phone).toBe('05551112233');
    } finally {
      serverAhead = 0;
    }
    await syncNow();
    expect(clockOffset()).toBe(0);
  });
});
