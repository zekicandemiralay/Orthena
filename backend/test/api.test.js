const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { start, stop, Agent, id, iso, mut, login, activate, giveConsent, allowedOrigin } = require('./helpers');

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
});

test('admin creates a provider, who activates with username + code', async () => {
  const r = await S.admin.post('/api/admin/providers', { username: 'Dr.Ayse', title: 'Dr.', first_name: 'Ayşe', last_name: 'Kaya' });
  assert.equal(r.status, 201);
  assert.equal(r.data.username, 'dr.ayse'); // usernames are case-insensitive, stored lower case
  assert.equal(r.data.status, 'pending');
  assert.match(r.data.activation.code, /^\d{6}$/);
  assert.equal(r.data.activation.url, `https://example.test:4011/activate?u=dr.ayse&c=${r.data.activation.code}`);

  const c = new Agent();
  const check = await c.post('/api/auth/activation/check', { username: 'DR.AYSE', code: r.data.activation.code });
  assert.equal(check.status, 200);
  assert.equal(check.data.kind, 'provider');

  S.doc = await activate('dr.ayse', r.data.activation.code, 'provider-pass-1');
  assert.equal(S.doc.account.kind, 'provider');
  const me = await S.doc.get('/api/auth/me');
  assert.equal(me.data.username, 'dr.ayse');

  // The code is single-use.
  const again = await c.post('/api/auth/activation/check', { username: 'dr.ayse', code: r.data.activation.code });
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
  assert.equal(ok.data.created_by.name, 'Dr. Ayşe Kaya');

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
  const [r] = await S.pat.push([
    mut('client_profiles', S.clientId, { birth_date: '1990-05-17', national_id: '10000000146', phone: '+90 555 000 00 00', completed_at: iso() }),
  ]);
  assert.equal(r.status, 'ok');
  const [bad] = await S.pat.push([mut('client_profiles', S.clientId, { national_id: '12ab' })]);
  assert.equal(bad.status, 'invalid');
  const drows = await S.doc.pullAll();
  assert.equal(drows.client_profiles.get(S.clientId).birth_date, '1990-05-17');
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
  const r = await S.admin.post('/api/admin/providers', { username: 'dr.mehmet', first_name: 'Mehmet', last_name: 'Öz' });
  S.doc2 = await activate('dr.mehmet', r.data.activation.code, 'provider-pass-2');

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
  assert.equal(d2.client_profiles.get(S.clientId).birth_date, '1990-05-17');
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
  assert.equal(l.data.code, 'pending');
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
  const d2 = list.data.find((d) => d.username === 'dr.mehmet');
  const r = await S.admin.req('PATCH', `/api/admin/providers/${d2.id}`, { status: 'disabled' });
  assert.equal(r.data.status, 'disabled');
  assert.equal((await S.doc2.get('/api/auth/me')).status, 401);
  const c = new Agent();
  const l = await c.post('/api/auth/login', { username: 'dr.mehmet', password: 'provider-pass-2', kind: 'provider' });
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

test('clients see their records only after KVKK consent; withdrawing tells the admins', async () => {
  const c = await activate('zeynep.ak', S.pat2Code, 'client-pass-2', { consent: false });
  const blocked = await c.get('/api/sync/pull');
  assert.equal(blocked.status, 403);
  assert.equal(blocked.data.code, 'consent_required');

  const texts = await c.get('/api/privacy');
  assert.equal(texts.data.status.current, false);
  assert.match(texts.data.notice.tr, /KVKK|Kişisel Verilerin Korunması/);
  assert.ok(texts.data.consent.en.length > 50);
  const stale = await c.post('/api/privacy/consent', { version: texts.data.version - 1 });
  assert.equal(stale.status, 409);
  assert.equal(stale.data.code, 'version_changed');
  await giveConsent(c);
  assert.equal((await c.get('/api/sync/pull')).status, 200);

  // New texts from the admin = a new version: clients are asked again.
  const put = await S.admin.req('PUT', '/api/admin/privacy', { controller: { name: 'Kaya Klinik', email: 'kvkk@example.test' } });
  assert.equal(put.data.settings.controller.name, 'Kaya Klinik');
  assert.match(put.data.texts.notice.tr, /Kaya Klinik/);
  assert.equal((await c.get('/api/sync/pull')).data.code, 'consent_required');
  assert.equal((await S.doc.get('/api/admin/privacy')).status, 403);
  await giveConsent(c);
  await giveConsent(S.pat);

  const w = await c.post('/api/privacy/withdraw');
  assert.equal(w.data.status.current, false);
  assert.equal((await c.get('/api/sync/pull')).status, 403);
  const adminRows = await S.admin.pullAll();
  assert.ok([...adminRows.notifications.values()].some((n) => n.kind === 'consent_withdrawn' && n.params.username === 'zeynep.ak' && n.priority === 'high'));

  const del = await c.post('/api/privacy/deletion-request', { note: 'Please delete my data' });
  assert.equal(del.status, 200);
  const again = await S.admin.pullAll();
  assert.ok([...again.notifications.values()].some((n) => n.kind === 'deletion_request' && n.params.excerpt === 'Please delete my data'));
});

test('a client downloads their data with a one-time link', async () => {
  const link = await S.pat.post('/api/privacy/export-link');
  assert.match(link.data.path, /^\/api\/privacy\/export\?token=/);
  const anon = new Agent();
  const dl = await anon.get(link.data.path);
  assert.equal(dl.status, 200);
  assert.equal(dl.data.account.username, 'ali.veli');
  assert.ok(dl.data.data.appointments.some((a) => a.id === S.appt));
  assert.ok(dl.data.consents.length >= 2);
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
  assert.ok(log.some((e) => e.action === 'record_view' && e.actor.username === 'dr.ayse' && e.details.viewed_at === at));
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
    // Only the newest BACKUP_KEEP_DAYS nightly files stay.
    for (const d of ['2026-01-02', '2026-01-03']) fs.copyFileSync(file, path.join(dir, `nightly-${d}.db.enc`));
    B.pruneNightly(dir, 2);
    assert.deepEqual(fs.readdirSync(dir).sort(), ['nightly-2026-01-02.db.enc', 'nightly-2026-01-03.db.enc']);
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
