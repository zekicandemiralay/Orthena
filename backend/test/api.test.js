const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { enrolAdmin, start, stop, Agent, id, iso, mut, login, activate, giveConsent, signup, lastCode, allowedOrigin } = require('./helpers');

test.before(start);
test.after(stop);

// Shared state across the ordered tests below (they build on each other).
const S = {};

test('admin signs in; the wrong role is refused with a hint', async () => {
  S.admin = await login('admin', 'admin-pass-1', 'provider');
  assert.equal(S.admin.account.kind, 'provider');
  assert.equal(S.admin.account.is_admin, true);

  const c = new Agent();
  const r = await c.post('/api/auth/login', { username: 'admin', password: 'admin-pass-1', kind: 'client' });
  assert.equal(r.status, 409);
  assert.equal(r.data.code, 'wrong_kind');

  const bad = await c.post('/api/auth/login', { username: 'admin', password: 'nope-nope', kind: 'provider' });
  assert.equal(bad.status, 401);

  // Administrator powers need two-step sign-in: refused until it is set up.
  assert.equal(S.admin.account.admin_2fa, 'setup');
  assert.equal((await S.admin.get('/api/admin/providers')).data.code, 'two_step_required');
  S.totp = await enrolAdmin(S.admin, 'admin-pass-1');
  assert.equal((await S.admin.get('/api/auth/me')).data.admin_2fa, 'ok');
  assert.equal((await S.admin.get('/api/admin/providers')).status, 200);
});

test('admin creates a provider, who activates with username + code', async () => {
  const r = await S.admin.post('/api/admin/providers', { username: 'Ayse.Kaya', first_name: 'Ayşe', last_name: 'Kaya', business_name: 'Moda Stüdyo' });
  assert.equal(r.status, 201);
  assert.equal(r.data.username, 'ayse.kaya'); // usernames are case-insensitive, stored lower case
  assert.equal(r.data.status, 'pending');
  assert.match(r.data.activation.code, /^\d{6}$/);
  assert.equal(r.data.activation.url, `https://example.test:4011/activate?u=ayse.kaya&c=${r.data.activation.code}`);

  const c = new Agent();
  const check = await c.post('/api/auth/activation/check', { username: 'AYSE.KAYA', code: r.data.activation.code });
  assert.equal(check.status, 200);
  assert.equal(check.data.kind, 'provider');

  S.doc = await activate('ayse.kaya', r.data.activation.code, 'provider-pass-1');
  assert.equal(S.doc.account.kind, 'provider');
  const me = await S.doc.get('/api/auth/me');
  assert.equal(me.data.username, 'ayse.kaya');

  // The code is single-use.
  const again = await c.post('/api/auth/activation/check', { username: 'ayse.kaya', code: r.data.activation.code });
  assert.equal(again.status, 404);
});

test('a non-admin provider cannot manage providers', async () => {
  const r = await S.doc.get('/api/admin/providers');
  assert.equal(r.status, 403);
});

test('provider adds a venue and creates a client account', async () => {
  S.venue = id();
  const [res] = await S.doc.push([mut('venues', S.venue, { name: 'Kadıköy Venue', address: 'Moda Cd. 1', color: '#0F9F8F' })]);
  assert.equal(res.status, 'ok');
  assert.equal(res.row.provider_id, S.doc.account.id);
  assert.equal(res.row.color, '#0f9f8f');

  const bad = await S.doc.post('/api/provider/clients', { username: 'a' });
  assert.equal(bad.status, 400);

  const avail = await S.doc.get('/api/provider/username?u=Ali.Veli');
  assert.deepEqual(avail.data, { username: 'ali.veli', valid: true, available: true });

  const r = await S.doc.post('/api/provider/clients', { username: 'ali.veli', first_name: 'Ali', last_name: 'Veli', venue_id: S.venue });
  assert.equal(r.status, 201);
  S.clientId = r.data.client_id;
  S.code = r.data.activation.code;
  assert.equal(r.data.link.status, 'active');
  assert.equal(r.data.link.client_activated, 0);

  const taken = await S.doc.post('/api/provider/clients', { username: 'ALI.VELI' });
  assert.equal(taken.status, 409);

  // The provider can show the same QR again later.
  const again = await S.doc.get(`/api/provider/clients/${S.clientId}/activation`);
  assert.equal(again.data.activation.code, S.code);
});

test('wrong codes are counted; too many kill the code; a new one works', async () => {
  const c = new Agent();
  const wrong = S.code === '000000' ? '111111' : '000000';
  for (let i = 0; i < 6; i++) {
    const r = await c.post('/api/auth/activation/check', { username: 'ali.veli', code: wrong });
    assert.equal(r.status, 404);
  }
  // Even the right code no longer works.
  const dead = await c.post('/api/auth/activation/check', { username: 'ali.veli', code: S.code });
  assert.equal(dead.status, 404);

  const fresh = await S.doc.post(`/api/provider/clients/${S.clientId}/activation`);
  assert.equal(fresh.status, 200);
  S.code = fresh.data.activation.code;

  const ok = await c.post('/api/auth/activation/check', { username: 'ali.veli', code: S.code });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.created_by.name, 'Ayşe Kaya');

  const short = await c.post('/api/auth/activation/complete', { username: 'ali.veli', code: S.code, password: 'short' });
  assert.equal(short.status, 400);
});

test('client activates and sees their provider, venue and prefilled profile', async () => {
  S.pat = await activate('ali.veli', S.code, 'client-pass-1');
  assert.equal(S.pat.account.kind, 'client');
  const rows = await S.pat.pullAll();
  assert.equal(rows.provider_profiles.get(S.doc.account.id).last_name, 'Kaya');
  assert.equal(rows.client_profiles.get(S.clientId).first_name, 'Ali');
  assert.equal(rows.venues.get(S.venue).name, 'Kadıköy Venue');
  const link = [...rows.links.values()][0];
  assert.equal(link.status, 'active');
  assert.equal(link.created_by_provider, 1);
  assert.equal(link.client_activated, 1);

  // The provider was told the client signed in.
  const drows = await S.doc.pullAll();
  const n = [...drows.notifications.values()].find((x) => x.kind === 'client_activated');
  assert.ok(n);
});

test('client fills in their profile; the provider sees it', async () => {
  const [r] = await S.pat.push([mut('client_profiles', S.clientId, { phone: '+90 555 000 00 00', city: 'İstanbul', completed_at: iso() })]);
  assert.equal(r.status, 'ok');
  // Fields Orthena doesn't have (no ID numbers, nothing sensitive) are refused.
  const [bad] = await S.pat.push([mut('client_profiles', S.clientId, { national_id: '10000000146' })]);
  assert.notEqual(bad.status, 'ok');
  const drows = await S.doc.pullAll();
  assert.equal(drows.client_profiles.get(S.clientId).city, 'İstanbul');
  assert.equal(drows.client_profiles.get(S.clientId).national_id, undefined);
});

test('appointments: provider creates, client is notified and can only cancel', async () => {
  S.appt = id();
  const start = iso(3 * 86400000);
  const end = new Date(Date.parse(start) + 30 * 60000).toISOString();
  const [r] = await S.doc.push([
    mut('appointments', S.appt, { client_id: S.clientId, venue_id: S.venue, start, end, title: 'Check-up' }),
  ]);
  assert.equal(r.status, 'ok');
  assert.equal(r.row.status, 'scheduled');

  // End before start is rejected.
  const [bad] = await S.doc.push([mut('appointments', id(), { client_id: S.clientId, start: end, end: start })]);
  assert.equal(bad.status, 'invalid');

  const prows = await S.pat.pullAll();
  assert.equal(prows.appointments.get(S.appt).title, 'Check-up');
  assert.ok([...prows.notifications.values()].some((n) => n.kind === 'appt_created' && n.params.appointment_id === S.appt));

  // Client can't move it or create one.
  const [move] = await S.pat.push([mut('appointments', S.appt, { start: iso(5 * 86400000) })]);
  assert.equal(move.status, 'forbidden');
  const [create] = await S.pat.push([mut('appointments', id(), { client_id: S.clientId, start, end })]);
  assert.equal(create.status, 'forbidden');
  // ... nor mark it completed.
  const [done] = await S.pat.push([mut('appointments', S.appt, { status: 'completed' })]);
  assert.equal(done.status, 'invalid');
});

test('field-level merge: a concurrent move and cancel both land', async () => {
  // Both edits happen after the appointment was created (just now).
  const t1 = iso(1000);
  const t2 = iso(1500);
  const newStart = iso(4 * 86400000);
  const newEnd = new Date(Date.parse(newStart) + 45 * 60000).toISOString();
  // The client's cancel (made later, t2) reaches the server first ...
  const [c] = await S.pat.push([mut('appointments', S.appt, { status: 'cancelled', cancel_reason: 'I have a fever' }, t2)]);
  assert.equal(c.status, 'ok');
  assert.equal(c.row.cancelled_by, 'client');
  // ... then the provider's earlier move (t1) — a different field, so it still applies.
  const [m] = await S.doc.push([mut('appointments', S.appt, { start: newStart, end: newEnd }, t1)]);
  assert.equal(m.status, 'ok');
  assert.equal(m.row.status, 'cancelled');
  assert.equal(m.row.start, newStart);

  // An older edit of the same field loses.
  const [old] = await S.doc.push([mut('appointments', S.appt, { status: 'scheduled' }, iso(-60000))]);
  assert.equal(old.status, 'stale');
  assert.equal(old.row.status, 'cancelled');

  // The provider got an important notification about the cancellation.
  const drows = await S.doc.pullAll();
  const n = [...drows.notifications.values()].find((x) => x.kind === 'appt_cancelled');
  assert.equal(n.priority, 'high');
  assert.equal(n.params.reason, 'I have a fever');

  // Clients can't un-cancel.
  const [undo] = await S.pat.push([mut('appointments', S.appt, { status: 'scheduled' }, iso(2000))]);
  assert.equal(undo.status, 'invalid');
});

test('a client cannot cancel an appointment that already started', async () => {
  const past = id();
  const start = iso(-3600000);
  await S.doc.push([mut('appointments', past, { client_id: S.clientId, start, end: iso(-1800000), title: 'Past' })]);
  const [r] = await S.pat.push([mut('appointments', past, { status: 'cancelled' })]);
  assert.equal(r.status, 'invalid');
});

test('appointment notes: shared both ways, a provider’s private note stays hidden', async () => {
  const pn = id();
  const [a] = await S.pat.push([mut('appointment_notes', pn, { appointment_id: S.appt, body: 'Can we do Friday?' })]);
  assert.equal(a.status, 'ok');
  assert.equal(a.row.author_kind, 'client');
  assert.equal(a.row.provider_id, S.doc.account.id);

  const priv = id();
  await S.doc.push([mut('appointment_notes', priv, { appointment_id: S.appt, body: 'Anxious client', private: 1 })]);
  const shared = id();
  await S.doc.push([mut('appointment_notes', shared, { appointment_id: S.appt, body: 'Friday 10:00 works' })]);

  const prows = await S.pat.pullAll();
  assert.equal(prows.appointment_notes.get(shared).body, 'Friday 10:00 works');
  const hidden = prows.appointment_notes.get(priv);
  assert.equal(hidden.is_deleted, 1);
  assert.equal(hidden.body, undefined);

  // Only the author edits a note.
  const [edit] = await S.doc.push([mut('appointment_notes', pn, { body: 'changed' })]);
  assert.equal(edit.status, 'forbidden');

  const drows = await S.doc.pullAll();
  assert.ok([...drows.notifications.values()].some((n) => n.kind === 'appt_note'));
});

test('client notes are private until shared, and hidden again when unshared', async () => {
  const note = id();
  await S.doc.push([mut('client_notes', note, { client_id: S.clientId, title: 'X-ray', body: 'Tooth 36 caries' })]);
  let since = (await S.pat.pullAll()).cursor;
  let p = await S.pat.pullAll();
  assert.equal(p.client_notes.get(note).is_deleted, 1);

  await S.doc.push([mut('client_notes', note, { shared: 1 })]);
  p = await S.pat.pullAll(since);
  assert.equal(p.client_notes.get(note).body, 'Tooth 36 caries');
  since = p.cursor;

  await S.doc.push([mut('client_notes', note, { shared: 0 })]);
  p = await S.pat.pullAll(since);
  assert.equal(p.client_notes.get(note).is_deleted, 1);
  assert.equal(p.client_notes.get(note).redacted, 1);
});

test('plan items follow their plan’s sharing', async () => {
  const plan = id();
  const item = id();
  const res = await S.doc.push([
    mut('plans', plan, { client_id: S.clientId, title: 'Root canal', shared: 1 }),
    mut('plan_items', item, { plan_id: plan, title: 'Session 1' }),
  ]);
  assert.deepEqual(res.map((r) => r.status), ['ok', 'ok']);
  let p = await S.pat.pullAll();
  assert.equal(p.plan_items.get(item).title, 'Session 1');
  const since = p.cursor;
  await S.doc.push([mut('plans', plan, { shared: 0 })]);
  p = await S.pat.pullAll(since);
  assert.equal(p.plans.get(plan).is_deleted, 1);
  assert.equal(p.plan_items.get(item).is_deleted, 1);
});

test('payments: client reads, only the provider marks paid', async () => {
  S.plan = id();
  S.pay = id();
  const res = await S.doc.push([
    mut('payment_plans', S.plan, { client_id: S.clientId, title: 'Implant', total: 1000000, down_payment: 200000, installments: 4 }),
    mut('payments', S.pay, { plan_id: S.plan, idx: 1, kind: 'installment', due_date: '2027-01-15', amount: 200000 }),
  ]);
  assert.deepEqual(res.map((r) => r.status), ['ok', 'ok']);
  const [bad] = await S.doc.push([mut('payment_plans', id(), { client_id: S.clientId, title: 'x', total: 100, down_payment: 200 })]);
  assert.equal(bad.status, 'invalid');

  const [mark] = await S.pat.push([mut('payments', S.pay, { status: 'paid' })]);
  assert.equal(mark.status, 'forbidden');
  const [paid] = await S.doc.push([mut('payments', S.pay, { status: 'paid', paid_at: '2027-01-14', method: 'card' })]);
  assert.equal(paid.status, 'ok');
  const p = await S.pat.pullAll();
  assert.equal(p.payments.get(S.pay).status, 'paid');
  assert.ok([...p.notifications.values()].some((n) => n.kind === 'payment_received'));
});

test('a second provider needs the client’s approval', async () => {
  const r = await S.admin.post('/api/admin/providers', { username: 'mehmet.oz', first_name: 'Mehmet', last_name: 'Öz' });
  S.doc2 = await activate('mehmet.oz', r.data.activation.code, 'provider-pass-2');

  const none = await S.doc2.post('/api/provider/links', { username: 'nobody.here' });
  assert.equal(none.status, 404);

  const pBefore = (await S.pat.pullAll()).cursor;
  const req = await S.doc2.post('/api/provider/links', { username: 'ali.veli' });
  assert.equal(req.status, 201);
  S.link2 = req.data.link.id;
  const dup = await S.doc2.post('/api/provider/links', { username: 'ali.veli' });
  assert.equal(dup.status, 409);

  // Provider 2 sees only the username, not the profile, and can't book yet.
  let d2 = await S.doc2.pullAll();
  assert.equal(d2.links.get(S.link2).client_username, 'ali.veli');
  assert.equal(d2.client_profiles?.get(S.clientId), undefined);
  const [early] = await S.doc2.push([mut('appointments', id(), { client_id: S.clientId, start: iso(86400000), end: iso(86400000 + 1800000) })]);
  assert.equal(early.status, 'forbidden');

  // The client (already synced before) receives the request and who asks.
  const p = await S.pat.pullAll(pBefore);
  assert.equal(p.links.get(S.link2).status, 'pending');
  assert.equal(p.provider_profiles.get(S.doc2.account.id).first_name, 'Mehmet');
  assert.ok([...p.notifications.values()].some((n) => n.kind === 'link_request' && n.priority === 'high'));

  const dBefore = d2.cursor;
  const acc = await S.pat.post(`/api/client/links/${S.link2}/accept`);
  assert.equal(acc.status, 200);
  d2 = await S.doc2.pullAll(dBefore);
  assert.equal(d2.client_profiles.get(S.clientId).city, 'İstanbul');
  assert.ok([...d2.notifications.values()].some((n) => n.kind === 'link_accepted'));

  // ... but never provider 1's records about the client.
  const all2 = await S.doc2.pullAll();
  assert.equal(all2.appointments?.get(S.appt), undefined);
  assert.equal(all2.payments?.get(S.pay), undefined);
  assert.equal(all2.venues?.get(S.venue), undefined);
});

test('declined requests disappear for the client; providers keep seeing who declined', async () => {
  const r = await S.admin.post('/api/admin/providers', { username: 'dr.third' });
  const doc3 = await activate('dr.third', r.data.activation.code, 'provider-pass-3');
  const req = await doc3.post('/api/provider/links', { username: 'ali.veli' });
  const before = (await S.pat.pullAll()).cursor;
  await S.pat.post(`/api/client/links/${req.data.link.id}/decline`);
  const p = await S.pat.pullAll(before);
  assert.equal(p.links.get(req.data.link.id).is_deleted, 1);
  const d = await doc3.pullAll();
  assert.equal(d.links.get(req.data.link.id).status, 'declined');
});

test('pull pages cleanly across tables', async () => {
  const { pull } = require('../src/sync/engine');
  const user = { id: S.clientId, kind: 'client' };
  const seen = new Set();
  let since = 0;
  let pages = 0;
  for (;;) {
    const r = pull(user, since, 3);
    pages++;
    for (const list of Object.values(r.rows)) for (const row of list) {
      assert.ok(!seen.has(row.id), 'no row twice');
      seen.add(row.id);
    }
    since = r.cursor;
    if (!r.hasMore) break;
  }
  const full = pull(user, 0, 10000);
  const total = Object.values(full.rows).reduce((n, l) => n + l.length, 0);
  assert.equal(seen.size, total);
  assert.ok(pages > 2);
});

test('the Android feed returns rendered, unread notifications with a device token', async () => {
  const t = await S.doc.post('/api/notify/device-token');
  assert.equal(t.status, 200);
  const c = new Agent();
  const feed = await c.req('GET', '/api/notify/feed', undefined, { Authorization: `Bearer ${t.data.token}` });
  assert.equal(feed.status, 200);
  // Turkish unless the account's device chose English.
  const item = feed.data.items.find((i) => i.title === 'Randevu iptal edildi');
  assert.ok(item, JSON.stringify(feed.data.items));
  assert.match(item.body, /Ali Veli, .* randevusunu iptal etti/);
  assert.equal(item.important, true);

  await S.doc.post('/api/auth/prefs', { lang: 'en' });
  const en = await c.req('GET', '/api/notify/feed', undefined, { Authorization: `Bearer ${t.data.token}` });
  const enItem = en.data.items.find((i) => i.title === 'Appointment cancelled');
  assert.ok(enItem, JSON.stringify(en.data.items));
  assert.match(enItem.body, /Ali Veli cancelled/);

  const noAuth = await c.req('GET', '/api/notify/feed');
  assert.equal(noAuth.status, 401);
});

test('only an admin resets a signed-in client’s password — not even the creator provider', async () => {
  // The creator provider can no longer see or make a code once the client has signed in.
  const seen = await S.doc.get(`/api/provider/clients/${S.clientId}/activation`);
  assert.equal(seen.data.activated, true);
  assert.equal(seen.data.can_reset, false);
  assert.equal(seen.data.activation, null);
  const denied = await S.doc.post(`/api/provider/clients/${S.clientId}/activation`);
  assert.equal(denied.status, 403);
  assert.equal(denied.data.code, 'admin_only');
  assert.equal((await S.pat.get('/api/auth/me')).status, 200); // still signed in

  // Non-admins can't reach the admin reset either.
  assert.equal((await S.doc.post(`/api/admin/clients/${S.clientId}/activation`)).status, 403);

  // An admin finds the client and resets.
  const found = await S.admin.get('/api/admin/clients?q=ali');
  const row = found.data.find((p) => p.username === 'ali.veli');
  assert.ok(row);
  assert.equal(row.consent.current, true);
  const r = await S.admin.post(`/api/admin/clients/${S.clientId}/activation`);
  assert.equal(r.status, 200);
  assert.equal(r.data.status, 'pending');
  const me = await S.pat.get('/api/auth/me');
  assert.equal(me.status, 401);
  const old = new Agent();
  const l = await old.post('/api/auth/login', { username: 'ali.veli', password: 'client-pass-1', kind: 'client' });
  assert.equal(l.status, 401);
  assert.equal(l.data.code, 'invalid_login'); // says nothing about the account
  S.pat = await activate('ali.veli', r.data.activation.code, 'client-pass-new', { consent: false });
  assert.equal((await S.pat.get('/api/auth/me')).status, 200);
  // Consent is kept across a password reset (same texts).
  assert.equal((await S.pat.get('/api/sync/pull')).status, 200);
  // ... and the client can see that an admin reset it.
  const log = await S.pat.get('/api/privacy/access-log');
  assert.ok(log.data.some((e) => e.action === 'password_reset' && e.actor.username === 'admin'));
});

test('a provider may renew the code of a client who never signed in', async () => {
  const r = await S.doc.post('/api/provider/clients', { username: 'zeynep.ak', first_name: 'Zeynep', last_name: 'Ak' });
  S.pat2Id = r.data.client_id;
  const renewed = await S.doc.post(`/api/provider/clients/${S.pat2Id}/activation`);
  assert.equal(renewed.status, 200);
  assert.notEqual(renewed.data.activation.code, r.data.activation.code);
  S.pat2Code = renewed.data.activation.code;
});

test('a disabled provider is signed out and cannot sign in', async () => {
  const list = await S.admin.get('/api/admin/providers');
  const d2 = list.data.find((d) => d.username === 'mehmet.oz');
  const r = await S.admin.req('PATCH', `/api/admin/providers/${d2.id}`, { status: 'disabled' });
  assert.equal(r.data.status, 'disabled');
  assert.equal((await S.doc2.get('/api/auth/me')).status, 401);
  const c = new Agent();
  const l = await c.post('/api/auth/login', { username: 'mehmet.oz', password: 'provider-pass-2', kind: 'provider' });
  assert.equal(l.status, 403);
  // The last admin can't be disabled or demoted.
  const self = list.data.find((d) => d.username === 'admin');
  const demote = await S.admin.req('PATCH', `/api/admin/providers/${self.id}`, { is_admin: false });
  assert.equal(demote.status, 400);
});

test('only the app and the Android app may call cross-origin with the cookie', async () => {
  // The Android app (https://localhost) and the public address are allowed; another website is not.
  assert.equal(await allowedOrigin('https://localhost'), 'https://localhost');
  assert.equal(await allowedOrigin('https://example.test:4011'), 'https://example.test:4011');
  assert.equal(await allowedOrigin('https://evil.example'), null);
});

test('the server tells installed apps the minimum version (none unless set)', async () => {
  const c = new Agent();
  assert.deepEqual((await c.get('/api/app')).data, { minVersion: null });
  process.env.MIN_APP_VERSION = 'v1.2.0';
  assert.deepEqual((await c.get('/api/app')).data, { minVersion: '1.2.0' });
  process.env.MIN_APP_VERSION = 'nonsense';
  assert.deepEqual((await c.get('/api/app')).data, { minVersion: null });
  delete process.env.MIN_APP_VERSION;
});

test('anonymous requests are refused', async () => {
  const c = new Agent();
  assert.equal((await c.get('/api/sync/pull')).status, 401);
  assert.equal((await c.get('/api/notify/events')).status, 401);
  assert.equal((await c.post('/api/provider/clients', { username: 'x.y.z' })).status, 401);
  // A client can't use provider endpoints.
  assert.equal((await S.pat.post('/api/provider/clients', { username: 'x.y.z' })).status, 403);
});

test('nothing is served before the privacy notice (and, providers, the terms) is acknowledged', async () => {
  const c = await activate('zeynep.ak', S.pat2Code, 'client-pass-2', { consent: false });
  const blocked = await c.get('/api/sync/pull');
  assert.equal(blocked.status, 403);
  assert.equal(blocked.data.code, 'consent_required');

  const texts = await c.get('/api/privacy');
  assert.equal(texts.data.status.current, false);
  assert.match(texts.data.notice.tr, /Kişisel Verilerin Korunması/);
  assert.doesNotMatch(texts.data.notice.tr, /açık rıza/i); // no explicit consent: no special category data
  assert.match(texts.data.terms.tr, /sağlık verisi/); // providers are told not to enter any
  const stale = await c.post('/api/privacy/consent', { version: texts.data.version - 1 });
  assert.equal(stale.status, 409);
  assert.equal(stale.data.code, 'version_changed');
  await giveConsent(c);
  assert.equal((await c.get('/api/sync/pull')).status, 200);

  // New texts from the admin = a new version: everyone is asked again, providers too.
  const put = await S.admin.req('PUT', '/api/admin/privacy', { controller: { name: 'Orthena Test', email: 'privacy@example.test' } });
  assert.equal(put.data.settings.controller.name, 'Orthena Test');
  assert.match(put.data.texts.notice.tr, /Orthena Test/);
  assert.equal((await c.get('/api/sync/pull')).data.code, 'consent_required');
  assert.equal((await S.doc.get('/api/sync/pull')).data.code, 'consent_required');
  assert.equal((await S.doc.get('/api/admin/privacy')).status, 403);
  for (const who of [c, S.pat, S.doc, S.admin]) await giveConsent(who);
  assert.equal((await S.doc.get('/api/sync/pull')).status, 200);
  S.pat2 = c;
});

test('a client downloads their data with a one-time link', async () => {
  const link = await S.pat.post('/api/privacy/export-link');
  assert.match(link.data.path, /^\/api\/privacy\/export\?token=/);
  const anon = new Agent();
  const dl = await anon.get(link.data.path);
  assert.equal(dl.status, 200);
  assert.equal(dl.data.account.username, 'ali.veli');
  assert.ok(dl.data.data.appointments.some((a) => a.id === S.appt));
  assert.ok(dl.data.consents.length >= 1);
  assert.equal((await anon.get(link.data.path)).status, 410); // one use only
});

test('the access log shows who viewed and changed a client’s records', async () => {
  const at = iso();
  const v = await S.doc.post('/api/audit/views', {
    events: [
      { client_id: S.clientId, at, section: 'client' },
      { client_id: S.pat2Id + 'x', at, section: 'client' }, // not this provider's client: dropped
    ],
  });
  assert.equal(v.data.saved, 1);
  await S.doc.push([mut('appointments', S.appt, { title: 'Control' })]);

  const log = (await S.pat.get('/api/privacy/access-log')).data;
  assert.ok(log.some((e) => e.action === 'record_view' && e.actor.username === 'ayse.kaya' && e.details.viewed_at === at));
  const change = log.find((e) => e.action === 'record_change' && e.target === `appointments:${S.appt}`);
  assert.ok(change);
  assert.deepEqual(change.details.fields, ['title']); // which fields, never their values
  assert.equal(log.some((e) => e.ip), false);

  const admin = await S.admin.get(`/api/admin/audit?client=${S.clientId}`);
  assert.ok(admin.data.entries.some((e) => e.action === 'record_view'));
  const logins = await S.admin.get('/api/admin/audit?action=login');
  assert.ok(logins.data.entries.some((e) => e.actor?.username === 'admin'));
  assert.equal((await S.doc.get('/api/admin/audit')).status, 403);
});

test('errors carry a code the app translates', async () => {
  const c = new Agent();
  const r = await c.get('/api/nothing-here');
  assert.equal(r.status, 404);
  assert.equal(r.data.code, 'not_found');
  const l = await c.post('/api/auth/login', { username: 'nobody.at.all', password: 'whatever-1' });
  assert.equal(l.data.code, 'invalid_login');
});

test('housekeeping removes old sessions, notifications and audit entries', async () => {
  const { getDb } = require('../src/db');
  const { prune } = require('../src/lib/maintenance');
  const db = getDb();
  const longAgo = new Date(Date.now() - 400 * 86400000).toISOString();
  const n = db.prepare("SELECT id FROM notifications WHERE recipient_id = ? AND is_deleted = 0 LIMIT 1").get(S.doc.account.id);
  db.prepare("UPDATE notifications SET created_at = ?, read_at = ? WHERE id = ?").run(longAgo, longAgo, n.id);
  db.prepare("INSERT INTO audit_log (at, action, details) VALUES (?, 'login', '{}')").run(new Date(Date.now() - 800 * 86400000).toISOString());
  const cursor = (await S.doc.pullAll()).cursor;

  const out = prune();
  assert.ok(out.notificationsRetired >= 1);
  assert.ok(out.audit >= 1);
  // Devices learn the notification is gone (tombstone) on their next sync.
  const after = await S.doc.pullAll(cursor);
  assert.equal(after.notifications.get(n.id).is_deleted, 1);
  // Tombstones older than 400 days are removed for good.
  db.prepare("UPDATE notifications SET created_at = ? WHERE id = ?").run(new Date(Date.now() - 401 * 86400000).toISOString(), n.id);
  assert.ok(prune().notificationsDeleted >= 1);
});

test('backups are encrypted with BACKUP_KEY and restore only with it', async () => {
  const B = require('../src/lib/backup');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-backup-'));
  try {
    delete process.env.BACKUP_KEY;
    await assert.rejects(() => B.makeBackup('x.db.enc', { dir }), /BACKUP_KEY/);
    process.env.BACKUP_KEY = require('crypto').randomBytes(32).toString('base64');
    const file = await B.makeBackup('nightly-2026-01-01.db.enc', { dir });
    const data = fs.readFileSync(file);
    assert.equal(data.subarray(0, 4).toString(), 'QAB1');
    assert.equal(data.includes(Buffer.from('ali.veli')), false); // nothing readable inside
    const plain = B.decrypt(data, B.backupKey());
    assert.equal(plain.subarray(0, 15).toString(), 'SQLite format 3');
    assert.ok(plain.includes(Buffer.from('ali.veli')));
    const wrong = require('crypto').randomBytes(32);
    assert.throws(() => B.decrypt(data, wrong));
    // Backups older than BACKUP_KEEP_DAYS go, manual ones too; other files are left alone.
    const copies = ['nightly-2026-01-02.db.enc', 'manual-20260103-120000.db.enc', 'manual-20260201-080000.db.enc', 'nightly-2026-02-02.db.enc', 'keep-me.txt'];
    for (const n of copies) fs.copyFileSync(file, path.join(dir, n));
    B.pruneBackups(dir, { keepDays: 30, now: Date.parse('2026-02-03T00:00:00Z') });
    assert.deepEqual(fs.readdirSync(dir).sort(), ['keep-me.txt', 'manual-20260201-080000.db.enc', 'nightly-2026-02-02.db.enc']);
    // The newest one stays however old it is; leftovers of an interrupted backup go.
    for (const n of ['.tmp-1-2.db', 'manual-20260101-000000.db.enc.part']) fs.writeFileSync(path.join(dir, n), 'x');
    B.pruneBackups(dir, { keepDays: 30, now: Date.now() + 2 * 60 * 60 * 1000 + 400 * 86400000 });
    assert.deepEqual(fs.readdirSync(dir).sort(), ['keep-me.txt', 'nightly-2026-02-02.db.enc']);
  } finally {
    delete process.env.BACKUP_KEY;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('providers get a morning summary of the day at the time they chose', async () => {
  const { getDb } = require('../src/db');
  const { runDailySummaries, localParts } = require('../src/lib/jobs');
  const db = getDb();
  const now = new Date();
  const { time } = localParts('Europe/Istanbul', now);
  assert.equal((await S.doc.get('/api/auth/me')).data.summary_time, '07:30'); // on by default
  await S.doc.post('/api/auth/prefs', { summary_time: time, tz: 'Europe/Istanbul' });
  await S.doc.post('/api/auth/prefs', { summary_time: '25:99' }); // ignored
  assert.equal((await S.doc.get('/api/auth/me')).data.summary_time, time);

  const appt = id();
  const start = now.toISOString();
  const end = new Date(now.getTime() + 60000).toISOString();
  await S.doc.push([mut('appointments', appt, { client_id: S.clientId, start, end, title: 'Today' })]);

  db.prepare("UPDATE accounts SET summary_sent_on = '' WHERE id = ?").run(S.doc.account.id);
  assert.ok(runDailySummaries(now) >= 1);
  const rows = await S.doc.pullAll();
  const n = [...rows.notifications.values()].find((x) => x.kind === 'daily_summary');
  assert.ok(n);
  assert.ok(n.params.count >= 1);
  assert.equal(runDailySummaries(now), 0); // once a day

  await S.doc.post('/api/auth/prefs', { summary_time: '' });
  assert.equal((await S.doc.get('/api/auth/me')).data.summary_time, '');
});

// ---- open sign-up, email codes, join links, deletion, native push ----------------------------

test('anyone can sign up: a puzzle against bots, the notice, then confirming the email', async () => {
  const anon = new Agent();
  const noPuzzle = await anon.post('/api/auth/signup', { kind: 'provider', first_name: 'Elif', last_name: 'Demir', email: 'elif@example.test', password: 'elif-pass-1', accept: true });
  assert.equal(noPuzzle.data.code, 'challenge_failed');
  const bot = await signup({ kind: 'provider', first_name: 'B', last_name: 'Ot', email: 'bot@example.test', password: 'bot-pass-1', website: 'http://spam' });
  assert.equal(bot.res.status, 400);
  const noAccept = await signup({ kind: 'provider', first_name: 'Elif', last_name: 'Demir', email: 'elif@example.test', password: 'elif-pass-1', accept: false });
  assert.equal(noAccept.res.data.code, 'accept_required');

  S.elif = await signup({ kind: 'provider', first_name: 'Elif', last_name: 'Demir', business_name: 'Demir Atölye', email: 'Elif@Example.test', password: 'elif-pass-1' });
  assert.equal(S.elif.res.status, 201);
  assert.equal(S.elif.account.kind, 'provider');
  assert.equal(S.elif.account.email, 'elif@example.test');
  assert.equal(S.elif.account.email_verified, false);
  assert.equal(S.elif.account.trusted, false);
  assert.match(S.elif.account.username, /^elif/);

  const twice = await signup({ kind: 'client', first_name: 'X', last_name: 'Y', email: 'elif@example.test', password: 'elif-pass-1' });
  assert.equal(twice.res.data.code, 'email_taken');

  // The sign-up form showed the notice and terms: records are served at once.
  assert.equal((await S.elif.get('/api/sync/pull')).status, 200);
  // ...but an unconfirmed account can't add anyone or share a join link.
  assert.equal((await S.elif.post('/api/provider/clients', { username: 'early.bird' })).data.code, 'verify_email');
  assert.equal((await S.elif.get('/api/provider/join-link')).data.code, 'verify_email');

  assert.equal((await S.elif.post('/api/auth/email/verify', { code: '000000' })).data.code, 'wrong_code');
  const code = lastCode('elif@example.test');
  assert.match(code, /^\d{6}$/);
  const ok = await S.elif.post('/api/auth/email/verify', { code });
  assert.equal(ok.data.email_verified, true);
  assert.equal(ok.data.trusted, true);
  assert.equal((await S.elif.post('/api/provider/clients', { username: 'early.bird' })).status, 201);

  // Sign in with the email address as well as the username.
  const again = await login('ELIF@example.test', 'elif-pass-1', 'provider');
  assert.equal(again.account.id, S.elif.account.id);
});

test('a client joins a provider through the provider’s link / QR', async () => {
  const link = await S.elif.get('/api/provider/join-link');
  assert.match(link.data.url, /^https:\/\/example\.test:4011\/j\/[\w-]+$/);
  S.joinToken = link.data.token;
  const preview = await new Agent().get(`/api/join/${S.joinToken}`);
  assert.equal(preview.data.provider.name, 'Elif Demir');
  assert.equal(preview.data.provider.business_name, 'Demir Atölye');
  assert.equal((await new Agent().get('/api/join/not-a-token')).status, 404);

  S.can = await signup({ kind: 'client', first_name: 'Can', last_name: 'Yıldız', email: 'can@example.test', password: 'can-pass-1' });
  assert.equal((await S.can.post('/api/client/join', { token: S.joinToken })).data.code, 'verify_email');
  await S.can.post('/api/auth/email/verify', { code: lastCode('can@example.test') });
  const joined = await S.can.post('/api/client/join', { token: S.joinToken });
  assert.equal(joined.data.ok, true);
  assert.equal((await S.can.post('/api/client/join', { token: S.joinToken })).data.already, true);

  const prows = await S.elif.pullAll();
  const l = [...prows.links.values()].find((x) => x.client_id === S.can.account.id);
  assert.equal(l.status, 'active');
  assert.equal(l.via_link, 1);
  assert.equal(prows.client_profiles.get(S.can.account.id).first_name, 'Can');
  assert.ok([...prows.notifications.values()].some((n) => n.kind === 'client_joined' && n.params.client_name === 'Can Yıldız'));
  const crows = await S.can.pullAll();
  assert.equal(crows.provider_profiles.get(S.elif.account.id).business_name, 'Demir Atölye');

  // A new link: the old one (and printed QR codes) stop working.
  const renewed = await S.elif.post('/api/provider/join-link');
  assert.notEqual(renewed.data.token, S.joinToken);
  assert.equal((await new Agent().get(`/api/join/${S.joinToken}`)).status, 404);
});

test('a forgotten password is reset with a code sent by email', async () => {
  const anon = new Agent();
  assert.equal((await anon.post('/api/auth/reset/request', { email: 'nobody@example.test' })).data.ok, true); // tells strangers nothing
  assert.equal(lastCode('nobody@example.test'), null);
  await anon.post('/api/auth/reset/request', { email: 'can@example.test' });
  const code = lastCode('can@example.test');
  const wrong = await anon.post('/api/auth/reset/complete', { email: 'can@example.test', code: '111111', password: 'can-pass-new' });
  assert.equal(wrong.data.code, 'wrong_code');
  const ok = await anon.post('/api/auth/reset/complete', { email: 'can@example.test', code, password: 'can-pass-new' });
  assert.equal(ok.status, 200);
  assert.equal((await S.can.get('/api/auth/me')).status, 401); // signed out everywhere else
  assert.equal((await new Agent().post('/api/auth/login', { username: 'can@example.test', password: 'can-pass-1' })).status, 401);
  S.can = await login('can@example.test', 'can-pass-new', 'client');
});

test('native push: phones register; Apple and Firebase are called when their keys are set', async () => {
  const http = require('http');
  const http2 = require('http2');
  const crypto = require('crypto');
  const push = require('../src/lib/push');
  const { getDb } = require('../src/db');

  const apnsCalls = [];
  const apns = http2.createServer();
  apns.on('stream', (stream, headers) => {
    let body = '';
    stream.on('data', (d) => (body += d));
    stream.on('end', () => {
      apnsCalls.push({ headers, body: JSON.parse(body) });
      const gone = headers[':path'].endsWith('/gone-token');
      stream.respond({ ':status': gone ? 410 : 200 });
      stream.end(gone ? JSON.stringify({ reason: 'Unregistered' }) : '');
    });
  });
  const fcmCalls = [];
  const fcm = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      if (req.url === '/token') {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ access_token: 'fcm-access', expires_in: 3600 }));
        return;
      }
      fcmCalls.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(body) });
      res.setHeader('content-type', 'application/json');
      res.end('{}');
    });
  });
  await new Promise((r) => apns.listen(0, r));
  await new Promise((r) => fcm.listen(0, r));
  const ec = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  Object.assign(process.env, {
    APNS_URL: `http://127.0.0.1:${apns.address().port}`,
    APNS_KEY: Buffer.from(ec.privateKey.export({ type: 'pkcs8', format: 'pem' })).toString('base64'),
    APNS_KEY_ID: 'KEY123',
    APNS_TEAM_ID: 'TEAM123',
    FCM_URL: `http://127.0.0.1:${fcm.address().port}`,
    FCM_TOKEN_URL: `http://127.0.0.1:${fcm.address().port}/token`,
    FCM_SERVICE_ACCOUNT: JSON.stringify({ project_id: 'orthena-test', client_email: 'push@orthena-test.iam', private_key: rsa.privateKey.export({ type: 'pkcs8', format: 'pem' }) }),
  });
  try {
    const bad = await S.can.post('/api/notify/push-token', { token: 'x', platform: 'windows', app: 'client' });
    assert.equal(bad.status, 400);
    const ios = await S.can.post('/api/notify/push-token', { token: 'ios-token-1', platform: 'ios', app: 'client' });
    assert.equal(ios.data.delivered, true);
    await S.can.post('/api/notify/push-token', { token: 'gone-token', platform: 'ios', app: 'client' });
    const android = await S.can.post('/api/notify/push-token', { token: 'android-token-1', platform: 'android', app: 'client' });
    assert.equal(android.data.delivered, true);

    const start = iso(2 * 86400000);
    await S.elif.push([mut('appointments', id(), { client_id: S.can.account.id, start, end: iso(2 * 86400000 + 1800000), title: 'Ders' })]);
    for (let i = 0; i < 50 && (apnsCalls.length < 2 || fcmCalls.length < 1); i++) await new Promise((r) => setTimeout(r, 100));

    const call = apnsCalls.find((c) => c.headers[':path'] === '/3/device/ios-token-1');
    assert.ok(call, 'APNs was called');
    assert.equal(call.headers['apns-topic'], 'com.orthena.app');
    assert.equal(call.headers.authorization.split('.').length, 3); // bearer <JWT>
    // Generic: no names, times or titles go through Apple or Google.
    assert.equal(call.body.aps.alert.title, 'Orthena');
    assert.equal(call.body.aps.alert.body, 'Yeni bir bildiriminiz var.');
    assert.match(call.body.url, /^\/calendar\?appointment=/);
    assert.equal(fcmCalls[0].url, '/v1/projects/orthena-test/messages:send');
    assert.equal(fcmCalls[0].auth, 'Bearer fcm-access');
    assert.equal(fcmCalls[0].body.message.token, 'android-token-1');
    assert.equal(fcmCalls[0].body.message.notification.title, 'Orthena');
    for (const payload of [call.body, fcmCalls[0].body]) {
      const text = JSON.stringify(payload);
      for (const secret of ['Ders', 'Elif', 'Yıldız', 'Can']) assert.ok(!text.includes(secret), `"${secret}" leaked into a push: ${text}`);
    }
    // A token Apple says is gone is forgotten.
    assert.equal(getDb().prepare("SELECT COUNT(*) AS c FROM push_tokens WHERE token = 'gone-token'").get().c, 0);
  } finally {
    for (const k of ['APNS_URL', 'APNS_KEY', 'APNS_KEY_ID', 'APNS_TEAM_ID', 'FCM_URL', 'FCM_TOKEN_URL', 'FCM_SERVICE_ACCOUNT']) delete process.env[k];
    push._reset();
    await new Promise((r) => apns.close(r));
    await new Promise((r) => fcm.close(r));
  }
});

test('deleting an account: a client’s profile goes, the provider keeps the history', async () => {
  assert.equal((await S.can.post('/api/auth/delete-account', { password: 'wrong' })).data.code, 'wrong_password');
  const ok = await S.can.post('/api/auth/delete-account', { password: 'can-pass-new' });
  assert.equal(ok.data.ok, true);
  assert.equal((await S.can.get('/api/auth/me')).status, 401);
  assert.equal((await new Agent().post('/api/auth/login', { username: 'can@example.test', password: 'can-pass-new' })).status, 401);

  const prows = await S.elif.pullAll();
  const l = [...prows.links.values()].find((x) => x.client_id === S.can.account.id);
  assert.equal(l.status, 'removed');
  assert.equal(prows.client_profiles.get(S.can.account.id).is_deleted, 1);
  assert.equal(prows.client_profiles.get(S.can.account.id).first_name, undefined); // a bare tombstone
  assert.ok([...prows.appointments.values()].some((a) => a.client_id === S.can.account.id && !a.is_deleted)); // the provider's records stay

  // The address is free again.
  const back = await signup({ kind: 'client', first_name: 'Can', last_name: 'Yıldız', email: 'can@example.test', password: 'can-pass-2' });
  assert.equal(back.res.status, 201);
});

test('deleting a provider removes their business; the last admin can’t leave', async () => {
  const { getDb } = require('../src/db');
  const venue = id();
  await S.elif.push([mut('venues', venue, { name: 'Atölye' })]);
  assert.equal((await S.elif.post('/api/auth/delete-account', { password: 'elif-pass-1' })).data.ok, true);
  const db = getDb();
  const v = db.prepare('SELECT * FROM venues WHERE id = ?').get(venue);
  assert.equal(v.is_deleted, 1);
  assert.equal(v.name, ''); // emptied, not just hidden
  const acc = db.prepare('SELECT * FROM accounts WHERE id = ?').get(S.elif.account.id);
  assert.equal(acc.status, 'deleted');
  assert.equal(acc.email, null);
  assert.match(acc.username, /^deleted-/);
  // early.bird was created by Elif and never used: gone too.
  assert.equal(db.prepare("SELECT status FROM accounts WHERE created_by = ? AND kind = 'client'").get(S.elif.account.id).status, 'deleted');

  const last = await S.admin.post('/api/auth/delete-account', { password: 'admin-pass-1' });
  assert.equal(last.data.code, 'last_admin');
});

test('sign-ups whose email is never confirmed are removed after a week', async () => {
  const { getDb } = require('../src/db');
  const { prune } = require('../src/lib/maintenance');
  const lazy = await signup({ kind: 'client', first_name: 'Lazy', last_name: 'One', email: 'lazy@example.test', password: 'lazy-pass-1' });
  const db = getDb();
  db.prepare('UPDATE accounts SET created_at = ? WHERE id = ?').run(new Date(Date.now() - 8 * 86400000).toISOString(), lazy.account.id);
  const out = prune();
  assert.ok(out.unconfirmedAccounts >= 1);
  assert.equal(db.prepare('SELECT status FROM accounts WHERE id = ?').get(lazy.account.id).status, 'deleted');
  assert.equal(db.prepare("SELECT status FROM accounts WHERE username = 'admin'").get().status, 'active'); // admins are never touched
});

test('an account that confirmed its email once is not removed after changing the address', async () => {
  const { getDb } = require('../src/db');
  const { prune } = require('../src/lib/maintenance');
  const db = getDb();
  const kept = await signup({ kind: 'client', first_name: 'Kept', last_name: 'Person', email: 'kept@example.test', password: 'kept-pass-1' });
  assert.equal((await kept.post('/api/auth/email/verify', { code: lastCode('kept@example.test') })).data.trusted, true);
  db.prepare('UPDATE accounts SET created_at = ? WHERE id = ?').run(new Date(Date.now() - 30 * 86400000).toISOString(), kept.account.id);

  // A new address is unconfirmed until its code is entered...
  const changed = await kept.post('/api/auth/email', { email: 'kept.new@example.test', password: 'kept-pass-1' });
  assert.equal(changed.data.email_verified, false);
  assert.equal(changed.data.trusted, true); // ...but the account keeps what it earned
  prune();
  assert.equal(db.prepare('SELECT status FROM accounts WHERE id = ?').get(kept.account.id).status, 'active');
});

test('either side can end a connection or block it, and report the other', async () => {
  const join = async (client, provider) => {
    const link = await provider.get('/api/provider/join-link');
    return client.post('/api/client/join', { token: link.data.token });
  };
  const verified = async (fields) => {
    const c = await signup(fields);
    assert.equal(c.res.status, 201, JSON.stringify(c.res.data));
    await c.post('/api/auth/email/verify', { code: lastCode(fields.email) });
    return c;
  };
  const pro = await verified({ kind: 'provider', first_name: 'Pelin', last_name: 'Pro', email: 'pelin@example.test', password: 'pelin-pass-1' });
  const cli = await verified({ kind: 'client', first_name: 'Kerem', last_name: 'Client', email: 'kerem@example.test', password: 'kerem-pass-1' });
  assert.equal((await join(cli, pro)).data.ok, true);

  const appt = id();
  const [booked] = await pro.push([mut('appointments', appt, { client_id: cli.account.id, start: iso(86400000), end: iso(90000000), title: 'Lesson', status: 'scheduled' })]);
  assert.equal(booked.status, 'ok');
  const linkOf = async (who) => [...(await who.pullAll()).links.values()].find((l) => l.client_id === cli.account.id && l.provider_id === pro.account.id);
  const link = await linkOf(cli);

  // A stranger can't end or report someone else's connection.
  assert.equal((await S.doc.post(`/api/safety/links/${link.id}/end`, {})).status, 404);
  assert.equal((await S.doc.post('/api/safety/reports', { link_id: link.id, reason: 'not mine' })).status, 404);

  // The client ends and blocks: no more records for them, the business keeps its own and is told.
  assert.equal((await cli.post(`/api/safety/links/${link.id}/end`, { block: true })).data.ok, true);
  assert.equal((await cli.post(`/api/safety/links/${link.id}/end`, {})).data.code, 'not_connected');
  const after = await cli.pullAll();
  assert.equal(after.links.get(link.id).status, 'ended');
  assert.equal(after.appointments?.get(appt), undefined);
  const prows = await pro.pullAll();
  assert.ok(prows.appointments.get(appt));
  assert.ok([...prows.notifications.values()].some((n) => n.kind === 'client_left' && n.params.upcoming === 1));
  assert.equal((await pro.post('/api/provider/links', { username: cli.account.username })).data.code, 'blocked');
  // What the business still does with the old appointment is not announced to the ex-client.
  const before = [...(await cli.pullAll()).notifications.values()].length;
  await pro.push([mut('appointments', appt, { status: 'cancelled' })]);
  assert.equal([...(await cli.pullAll()).notifications.values()].length, before);

  // The client may reconnect through the business's link, which lifts their own block.
  assert.equal((await join(cli, pro)).data.ok, true);
  assert.ok((await cli.pullAll()).appointments.get(appt));

  // The business removes and blocks: the link is dead for this client until the business asks again.
  assert.equal((await pro.post(`/api/safety/links/${link.id}/end`, { block: true })).data.ok, true);
  assert.ok([...(await cli.pullAll()).notifications.values()].some((n) => n.kind === 'provider_removed'));
  assert.equal((await join(cli, pro)).data.code, 'invalid_link');
  assert.equal((await pro.post('/api/provider/links', { username: cli.account.username })).status, 201);
  assert.equal((await linkOf(pro)).status, 'pending');

  // Reports reach the admin, are limited per day, and an account can be disabled.
  assert.equal((await cli.post('/api/safety/reports', { link_id: link.id, reason: ' ' })).data.code, 'report_reason');
  assert.equal((await cli.post('/api/safety/reports', { link_id: link.id, reason: 'Rude messages' })).status, 201);
  // The operator is told by email, which names nobody and quotes nothing.
  const mail = require('../src/lib/mailer').outbox.findLast((m) => m.subject === 'Orthena: yeni şikayet');
  assert.ok(mail);
  for (const secret of ['Rude messages', cli.account.username, pro.account.username]) assert.equal(`${mail.text} ${mail.html || ''}`.includes(secret), false);
  const list = (await S.admin.get('/api/admin/reports')).data;
  assert.equal(list[0].reason, 'Rude messages');
  assert.equal(list[0].reporter.id, cli.account.id);
  assert.equal(list[0].reported.id, pro.account.id);
  assert.equal((await S.admin.post(`/api/admin/reports/${list[0].id}/close`)).data.ok, true);
  assert.ok((await S.admin.get('/api/admin/reports')).data[0].closed_at);
  for (let i = 0; i < 4; i++) assert.equal((await cli.post('/api/safety/reports', { link_id: link.id, reason: `again ${i}` })).status, 201);
  assert.equal((await cli.post('/api/safety/reports', { link_id: link.id, reason: 'too many' })).data.code, 'too_many_reports');

  assert.equal((await S.admin.patch(`/api/admin/clients/${cli.account.id}`, { status: 'disabled' })).data.ok, true);
  assert.equal((await new Agent().post('/api/auth/login', { username: cli.account.username, password: 'kerem-pass-1', kind: 'client' })).data.code, 'disabled');
});
