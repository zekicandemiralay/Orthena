#!/usr/bin/env node
// ============================================================
//  Orthena — demo accounts and demo data for the store reviewers.
//
//  Google Play and the App Store need to get past the sign-in, so they get two
//  connected demo accounts on the PRODUCTION server:
//    demo.pro     a business in Orthena Pro   ("Demo Music Studio")
//    demo.client  its client "Deniz Demo" in Orthena
//  plus a few more made-up clients, twelve weeks of appointments, notes, a plan
//  with steps and a payment plan. Nothing here is real data.
//
//  It only uses the public API, like the apps do (sign in, accept the notice,
//  push changes), so it works from any computer. Safe to run again: it adds
//  only what is missing, so run it before every store submission to keep the
//  calendar full of FUTURE appointments.
//
//  First time:
//    1. Sign in as the admin → Administration → Providers → add username `demo.pro`
//       (first name Demo, last name Studio, business name Demo Music Studio).
//       It shows a 6-digit first-sign-in code.
//    2. Run (passwords: at least 8 characters, you choose them; keep them in the
//       password manager, they go into the store review notes):
//         DEMO_PRO_PASSWORD='…' DEMO_CLIENT_PASSWORD='…' DEMO_PRO_CODE=123456 \
//           node cloud/seed-demo.mjs https://app.orthena.app
//  Later (refresh before a submission):
//         DEMO_PRO_PASSWORD='…' DEMO_CLIENT_PASSWORD='…' node cloud/seed-demo.mjs https://app.orthena.app
//
//  Optional: DEMO_PRO_USER / DEMO_CLIENT_USER (default demo.pro / demo.client).
//  Needs Node 18 or newer. Times are Istanbul time (UTC+3).
// ============================================================

import crypto from 'node:crypto';

const BASE = String(process.argv[2] || process.env.SERVER_URL || '').replace(/\/+$/, '');
const PRO_USER = (process.env.DEMO_PRO_USER || 'demo.pro').toLowerCase();
const CLIENT_USER = (process.env.DEMO_CLIENT_USER || 'demo.client').toLowerCase();
const PRO_PASSWORD = process.env.DEMO_PRO_PASSWORD || '';
const CLIENT_PASSWORD = process.env.DEMO_CLIENT_PASSWORD || '';
const PRO_CODE = String(process.env.DEMO_PRO_CODE || '').replace(/\D/g, '');

const die = (msg) => {
  console.error(`\n✗ ${msg}\n`);
  process.exit(1);
};
if (!/^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1)[:/])/.test(BASE)) die('Usage: DEMO_PRO_PASSWORD=… DEMO_CLIENT_PASSWORD=… node cloud/seed-demo.mjs https://your-server');
if (PRO_PASSWORD.length < 8 || CLIENT_PASSWORD.length < 8) die('Set DEMO_PRO_PASSWORD and DEMO_CLIENT_PASSWORD (8 characters or more).');

// ---- a tiny API client (cookies kept per account) -------------------------------------------

class Client {
  constructor(label) {
    this.label = label;
    this.cookies = new Map();
  }

  async req(method, path, body) {
    const headers = { 'Content-Type': 'application/json' };
    if (this.cookies.size) headers.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const sc of res.headers.getSetCookie()) {
      const [pair] = sc.split(';');
      const i = pair.indexOf('=');
      const k = pair.slice(0, i);
      const v = pair.slice(i + 1);
      if (v) this.cookies.set(k, v);
      else this.cookies.delete(k);
    }
    let data = null;
    try {
      data = await res.json();
    } catch {
      /* no body */
    }
    return { status: res.status, data };
  }

  get = (p) => this.req('GET', p);
  post = (p, b = {}) => this.req('POST', p, b);

  /** Pushes mutations (in batches, in order: parents before children); throws if the server refuses any. */
  async push(mutations) {
    for (let i = 0; i < mutations.length; i += 80) {
      const r = await this.post('/api/sync/push', { mutations: mutations.slice(i, i + 80) });
      if (r.status !== 200) die(`${this.label}: push failed (${r.status}) ${JSON.stringify(r.data)}`);
      const bad = r.data.results.filter((x) => x.status !== 'ok');
      if (bad.length) die(`${this.label}: the server refused ${bad.length} change(s): ${JSON.stringify(bad[0])}`);
    }
  }

  /** Everything this account can see: { table: [rows] } (deleted rows left out). */
  async pullAll() {
    const rows = {};
    let cursor = 0;
    for (;;) {
      const r = await this.get(`/api/sync/pull?since=${cursor}`);
      if (r.status !== 200) die(`${this.label}: pull failed (${r.status}) ${JSON.stringify(r.data)}`);
      for (const [t, list] of Object.entries(r.data.rows)) (rows[t] ??= []).push(...list);
      cursor = r.data.cursor;
      if (!r.data.hasMore) break;
    }
    for (const t of Object.keys(rows)) rows[t] = rows[t].filter((x) => !x.is_deleted);
    return rows;
  }
}

const mut = (table, id, fields) => {
  const ts = new Date().toISOString();
  return { table, id, fields, fts: Object.fromEntries(Object.keys(fields).map((k) => [k, ts])) };
};
const uuid = () => crypto.randomUUID();
const log = (m) => console.log(`  ${m}`);

/** Signs in, or (first time) uses the one-time code to set the password; then accepts the notice and terms. */
async function signIn(c, username, password, kind, code) {
  let r = await c.post('/api/auth/login', { username, password, kind });
  if (r.status !== 200 && code) r = await c.post('/api/auth/activation/complete', { username, code, password });
  if (r.status !== 200) {
    die(`${c.label}: cannot sign in as ${username} (${r.status} ${r.data?.code || ''}). ${
      kind === 'provider' ? 'First time? Create the provider in Administration → Providers and pass its code as DEMO_PRO_CODE=… .' : 'Wrong DEMO_CLIENT_PASSWORD?'
    }`);
  }
  const me = r.data;
  const texts = await c.get('/api/privacy');
  if (!texts.data?.status?.current) {
    const ok = await c.post('/api/privacy/consent', { version: texts.data.version });
    if (ok.status !== 200) die(`${c.label}: could not accept the privacy notice (${ok.status})`);
  }
  return me;
}

// ---- time (Istanbul, UTC+3, no daylight saving) ----------------------------------------------

const OFFSET_H = 3;
const ist = new Date(Date.now() + OFFSET_H * 3600e3);
const Y = ist.getUTCFullYear();
const M = ist.getUTCMonth();
const D = ist.getUTCDate();
/** The moment of h:m Istanbul time, `days` days from today. */
const at = (days, h, m = 0) => new Date(Date.UTC(Y, M, D + days, h, m) - OFFSET_H * 3600e3);
const dateOf = (days) => new Date(Date.UTC(Y, M, D + days)).toISOString().slice(0, 10);
const weekday = (days) => new Date(Date.UTC(Y, M, D + days)).getUTCDay(); // 0 = Sunday

// ---- the made-up world ------------------------------------------------------------------------

const PEOPLE = {
  deniz: { username: CLIENT_USER, first: 'Deniz', last: 'Demo' },
  ayse: { username: 'demo.ayse', first: 'Ayşe', last: 'Kaya' },
  mert: { username: 'demo.mert', first: 'Mert', last: 'Demir' },
  selin: { username: 'demo.selin', first: 'Selin', last: 'Aydın' },
};
const WEEK = [
  { dow: 1, h: 17, m: 0, len: 60, who: 'deniz', title: 'Guitar lesson', venue: 'studio' },
  { dow: 2, h: 16, m: 0, len: 45, who: 'ayse', title: 'Piano lesson', venue: 'studio' },
  { dow: 3, h: 15, m: 30, len: 45, who: 'mert', title: 'Music theory', venue: 'online' },
  { dow: 4, h: 17, m: 0, len: 60, who: 'deniz', title: 'Guitar lesson', venue: 'studio' },
  { dow: 5, h: 14, m: 0, len: 45, who: 'selin', title: 'Singing lesson', venue: 'studio' },
];
const FUTURE_DAYS = 84; // twelve weeks ahead
const PAST_DAYS = 21;

async function main() {
  console.log(`Seeding the demo accounts on ${BASE}\n`);

  // 1. The business signs in (first time: with the code from Administration → Providers).
  const pro = new Client('demo business');
  const proAccount = await signIn(pro, PRO_USER, PRO_PASSWORD, 'provider', PRO_CODE);
  log(`signed in as ${PRO_USER} (business)`);
  let rows = await pro.pullAll();

  // 2. Profile and locations.
  const profile = (rows.provider_profiles || []).find((p) => p.id === proAccount.id);
  if (!profile?.completed_at) {
    await pro.push([
      mut('provider_profiles', proAccount.id, {
        first_name: 'Demo',
        last_name: 'Studio',
        business_name: 'Demo Music Studio',
        profession: 'Music teacher',
        bio: 'Demo account for the store reviewers. Everything in it is made up.',
        currency: 'TRY',
        completed_at: new Date().toISOString(),
      }),
    ]);
    log('business profile filled in');
  }
  const venueByName = (n) => (rows.venues || []).find((v) => v.name === n);
  const venueMuts = [];
  const studio = venueByName('Demo Studio') || { id: uuid(), isNew: true };
  if (studio.isNew) venueMuts.push(mut('venues', studio.id, { name: 'Demo Studio', address: 'Moda, Kadıköy, Istanbul', color: '#7e22ce', sort_order: 0 }));
  const online = venueByName('Online') || { id: uuid(), isNew: true };
  if (online.isNew) venueMuts.push(mut('venues', online.id, { name: 'Online', color: '#ea580c', sort_order: 1 }));
  if (venueMuts.length) {
    await pro.push(venueMuts);
    log('locations added');
  }
  // Locations made by an earlier run keep their old colours otherwise (the brand colour changed).
  const recolor = [];
  if (!studio.isNew && studio.color !== '#7e22ce') recolor.push(mut('venues', studio.id, { color: '#7e22ce' }));
  if (!online.isNew && online.color !== '#ea580c') recolor.push(mut('venues', online.id, { color: '#ea580c' }));
  if (recolor.length) {
    await pro.push(recolor);
    log('location colours updated');
  }
  const venueId = { studio: studio.id, online: online.id };

  // 3. Clients: Deniz (signs in too) and three who are still waiting for their first sign-in.
  rows = await pro.pullAll();
  const clientIds = {};
  let denizCode = null;
  for (const [key, p] of Object.entries(PEOPLE)) {
    const found = (rows.client_profiles || []).find((c) => c.first_name === p.first && c.last_name === p.last);
    if (found) {
      clientIds[key] = found.id;
      continue;
    }
    const r = await pro.post('/api/provider/clients', { username: p.username, first_name: p.first, last_name: p.last, venue_id: venueId.studio });
    if (r.status !== 201) die(`could not add client ${p.username}: ${r.status} ${JSON.stringify(r.data)}`);
    clientIds[key] = r.data.client_id;
    if (key === 'deniz') denizCode = r.data.activation?.code || null;
    log(`client ${p.first} ${p.last} added (${p.username})`);
  }

  // 4. Deniz signs in with Orthena: first time with the code, afterwards with the password.
  const client = new Client('demo client');
  if (!denizCode) {
    const st = await pro.get(`/api/provider/clients/${clientIds.deniz}/activation`);
    if (st.data && !st.data.activated) {
      const fresh = await pro.post(`/api/provider/clients/${clientIds.deniz}/activation`);
      denizCode = fresh.data?.activation?.code || null;
    }
  }
  await signIn(client, CLIENT_USER, CLIENT_PASSWORD, 'client', denizCode);
  log(`signed in as ${CLIENT_USER} (client)`);
  const clientRows = await client.pullAll();
  const myProfile = (clientRows.client_profiles || []).find((c) => c.id === clientIds.deniz);
  if (!myProfile?.completed_at) {
    await client.push([mut('client_profiles', clientIds.deniz, { city: 'Istanbul', completed_at: new Date().toISOString() })]);
    log('client profile filled in');
  }

  // 5. Appointments: twelve weeks ahead (only what is missing), and three weeks of history on the first run.
  rows = await pro.pullAll();
  const have = new Set((rows.appointments || []).map((a) => `${a.client_id}|${new Date(a.start).toISOString()}`));
  const hadPast = (rows.appointments || []).some((a) => Date.parse(a.start) < Date.now());
  const apptMuts = [];
  const pastDeniz = [];
  for (let d = -PAST_DAYS; d <= FUTURE_DAYS; d++) {
    const past = d < 0;
    if (past && hadPast) continue;
    for (const slot of WEEK.filter((s) => s.dow === weekday(d))) {
      const start = at(d, slot.h, slot.m);
      if (!past && start.getTime() < Date.now() + 3600e3) continue;
      const cid = clientIds[slot.who];
      if (have.has(`${cid}|${start.toISOString()}`)) continue;
      const id = uuid();
      apptMuts.push(
        mut('appointments', id, {
          client_id: cid,
          venue_id: venueId[slot.venue],
          start: start.toISOString(),
          end: new Date(start.getTime() + slot.len * 60000).toISOString(),
          title: slot.title,
          status: past ? 'completed' : 'scheduled',
        })
      );
      if (past && slot.who === 'deniz') pastDeniz.push({ id, cid });
    }
  }
  if (apptMuts.length) {
    await pro.push(apptMuts);
    log(`${apptMuts.length} appointments added`);
  }

  // 6. Notes, a plan with steps and a payment plan for Deniz (once).
  const denizId = clientIds.deniz;
  const mine = (t) => (rows[t] || []).filter((x) => x.client_id === denizId);
  if (pastDeniz.length) {
    const last = pastDeniz[pastDeniz.length - 1];
    await pro.push([
      mut('appointment_notes', uuid(), { appointment_id: last.id, body: 'Good progress on the C, G and Am chords. Practise the switch between them for ten minutes a day.', private: 0 }),
    ]);
    log('appointment note added');
  }
  if (!mine('client_notes').length) {
    await pro.push([
      mut('client_notes', uuid(), {
        client_id: denizId,
        title: 'Practice routine',
        body: 'Practise 15 minutes every day.\n\nStart slowly with the chord changes, then add the rhythm. Bring your questions to the next lesson.',
        note_date: dateOf(-3),
        shared: 1,
        pinned: 1,
      }),
      mut('client_notes', uuid(), { client_id: denizId, title: 'Private: lesson planning', body: 'Only the business sees this note.', note_date: dateOf(-1), shared: 0 }),
    ]);
    log('notes added');
  }
  let planId = mine('plans')[0]?.id;
  if (!planId) {
    planId = uuid();
    await pro.push([
      mut('plans', planId, { client_id: denizId, title: 'Guitar course', description: 'Twelve weeks from first chords to a first song.', status: 'in_progress', start_date: dateOf(-21), end_date: dateOf(63), shared: 1 }),
    ]);
    await pro.push([
      mut('plan_items', uuid(), { plan_id: planId, title: 'Basics and tuning', detail: 'Posture, holding the pick, tuning by ear.', status: 'done', done_date: dateOf(-14), sort_order: 0 }),
      mut('plan_items', uuid(), { plan_id: planId, title: 'First chords', detail: 'C, G, Am, Em and the changes between them.', status: 'done', done_date: dateOf(-3), sort_order: 1 }),
      mut('plan_items', uuid(), { plan_id: planId, title: 'Strumming patterns', detail: 'Four basic patterns with a metronome.', status: 'planned', sort_order: 2 }),
      mut('plan_items', uuid(), { plan_id: planId, title: 'First song', detail: 'A simple song with three chords.', status: 'planned', sort_order: 3 }),
    ]);
    log('plan with steps added');
  }
  if (!mine('payment_plans').length) {
    const payPlan = uuid();
    const TRY = (n) => n * 100; // money is stored in kuruş
    await pro.push([
      mut('payment_plans', payPlan, {
        client_id: denizId,
        title: 'Course fee',
        for_plan_id: planId,
        currency: 'TRY',
        total: TRY(12000),
        down_payment: TRY(3000),
        down_payment_date: dateOf(-20),
        installments: 3,
        first_due_date: dateOf(10),
        notes: 'Paid in cash at the studio.',
        status: 'active',
      }),
    ]);
    await pro.push([
      mut('payments', uuid(), { plan_id: payPlan, idx: 0, kind: 'down', due_date: dateOf(-20), amount: TRY(3000), status: 'paid', paid_at: dateOf(-20), method: 'cash' }),
      mut('payments', uuid(), { plan_id: payPlan, idx: 1, kind: 'installment', due_date: dateOf(10), amount: TRY(3000), status: 'due' }),
      mut('payments', uuid(), { plan_id: payPlan, idx: 2, kind: 'installment', due_date: dateOf(40), amount: TRY(3000), status: 'due' }),
      mut('payments', uuid(), { plan_id: payPlan, idx: 3, kind: 'installment', due_date: dateOf(70), amount: TRY(3000), status: 'due' }),
    ]);
    log('payment plan added');
  }

  // 7. Every booking above alerted the client: leave two unread alerts per account, not dozens.
  for (const c of [pro, client]) {
    const unread = ((await c.pullAll()).notifications || []).filter((n) => !n.read_at).sort((a, b) => b.seq - a.seq);
    const now = new Date().toISOString();
    const read = unread.slice(2).map((n) => mut('notifications', n.id, { read_at: now }));
    if (read.length) {
      await c.push(read);
      log(`${read.length} old alerts of ${c.label} marked as read`);
    }
  }

  // 8. Check it from both sides.
  rows = await pro.pullAll();
  const seen = await client.pullAll();
  const future = (rows.appointments || []).filter((a) => Date.parse(a.start) > Date.now() && a.status === 'scheduled').length;
  const mineSeen = (t) => (seen[t] || []).length;
  console.log('\nThe business sees:');
  console.log(`  ${(rows.client_profiles || []).length} clients, ${(rows.appointments || []).length} appointments (${future} upcoming)`);
  console.log('Deniz (client) sees:');
  console.log(
    `  ${mineSeen('appointments')} appointments, ${mineSeen('plans')} plan(s) with ${mineSeen('plan_items')} steps, ${mineSeen('payment_plans')} payment plan(s) with ${mineSeen('payments')} payments, ${(seen.client_notes || []).length} shared note(s)`
  );
  if (!mineSeen('appointments') || !mineSeen('plans') || !mineSeen('payment_plans')) die('The client does not see the data: something went wrong.');
  console.log(`\n✓ Done. Sign-in names: business "${PRO_USER}" (Orthena Pro), client "${CLIENT_USER}" (Orthena).\n`);
}

main().catch((e) => die(e.stack || String(e)));
