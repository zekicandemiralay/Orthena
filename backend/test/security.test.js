// The protections: cross-site requests, two-step sign-in for administrators,
// whose details a business may change, password and guessing rules, limits.

// Small limits so they can be reached; read when the server code is loaded.
process.env.MAX_RECORDS_UNCONFIRMED = '3';
process.env.SYNC_CHANGES_PER_10_MIN = '40';
process.env.LINK_REQUESTS_PER_DAY = '2';
process.env.SIGNUPS_PER_HOUR = '100';

const test = require('node:test');
const assert = require('node:assert/strict');
const { enrolAdmin, start, stop, Agent, baseUrl, id, mut, login, activate, giveConsent, signup, lastCode } = require('./helpers');

test.before(start);
test.after(stop);

const S = {};
const verified = async (fields) => {
  const c = await signup(fields);
  assert.equal(c.res.status, 201, JSON.stringify(c.res.data));
  await c.post('/api/auth/email/verify', { code: lastCode(fields.email) });
  return c;
};
const raw = (path, { cookies, headers = {}, body } = {}) =>
  fetch(`${baseUrl()}${path}`, {
    method: 'POST',
    headers: { ...(cookies ? { Cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ') } : {}), ...headers },
    body,
  });
const attempt = async (body, ip) => {
  const r = await raw('/api/auth/login', { headers: { 'Content-Type': 'application/json', 'X-Real-IP': ip }, body: JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
};

test('a request from another website is refused even with the victim’s cookie', async () => {
  S.pro = await verified({ kind: 'provider', first_name: 'Pelin', last_name: 'Pro', email: 'pro@example.test', password: 'pelin-pass-1' });
  const before = (await S.pro.get('/api/provider/join-link')).data.token;
  const foreign = await raw('/api/provider/join-link', { cookies: S.pro.cookies, headers: { Origin: 'https://evil.example', 'Content-Type': 'text/plain' } });
  assert.equal(foreign.status, 403);
  assert.equal((await S.pro.get('/api/provider/join-link')).data.token, before);
  for (const Origin of ['null', 'https://example.test.evil.example']) {
    assert.equal((await raw('/api/provider/join-link', { cookies: S.pro.cookies, headers: { Origin } })).status, 403);
  }
  // The app's own address and the Android app are fine.
  for (const Origin of ['https://example.test:4011', 'https://localhost']) {
    assert.equal((await raw('/api/provider/join-link', { cookies: S.pro.cookies, headers: { Origin } })).status, 200);
  }
});

test('two-step sign-in guards the administrator', async () => {
  const totp = require('../src/lib/totp');
  const other = await login('admin', 'admin-pass-1', 'provider'); // a second session, before it is set up
  S.admin = await login('admin', 'admin-pass-1', 'provider');
  assert.equal((await S.pro.post('/api/auth/2fa/setup', { password: 'pelin-pass-1' })).data.code, 'admin_only');
  assert.equal((await S.admin.post('/api/auth/2fa/setup', { password: 'wrong-pass-1' })).data.code, 'wrong_password');
  const { secret, recovery, code: used } = await enrolAdmin(S.admin, 'admin-pass-1');
  assert.equal(recovery.length, 8);
  assert.equal((await other.get('/api/auth/me')).status, 401); // other sessions are signed out
  assert.equal((await S.admin.get('/api/admin/providers')).status, 200);
  assert.equal((await S.admin.post('/api/auth/2fa/setup', { password: 'admin-pass-1' })).data.code, 'two_step_on'); // can't be replaced silently

  const who = { username: 'admin', password: 'admin-pass-1', kind: 'provider' };
  assert.equal((await attempt(who, '10.0.0.1')).code, 'two_step_code');
  assert.equal((await attempt({ ...who, code: '000000' }, '10.0.0.1')).code, 'two_step_wrong');
  // A code works once: the one used to set it up can't be replayed, the next one works.
  // (The very same code: one computed now could already belong to the next 30 seconds.)
  assert.equal((await attempt({ ...who, code: used }, '10.0.0.1')).code, 'two_step_wrong');
  assert.equal((await attempt({ ...who, code: totp.codeAt(secret, totp.stepOf() + 1) }, '10.0.0.1')).admin_2fa, 'ok');
  // A recovery code works once.
  assert.equal((await attempt({ ...who, code: recovery[0].toLowerCase() }, '10.0.0.1')).admin_2fa, 'ok');
  assert.equal((await attempt({ ...who, code: recovery[0] }, '10.0.0.1')).code, 'two_step_wrong');
  // The stored secret is not readable from the database alone.
  const { getDb } = require('../src/db');
  assert.ok(!getDb().prepare("SELECT totp_secret FROM accounts WHERE username = 'admin'").get().totp_secret.includes(secret));
});

test('a business fills in a client’s details only until that client signs in', async () => {
  const made = await S.pro.post('/api/provider/clients', { username: 'new.client', first_name: 'New', last_name: 'Client' });
  S.clientId = made.data.client_id;
  const [before] = await S.pro.push([mut('client_profiles', S.clientId, { phone: '111' })]);
  assert.equal(before.status, 'ok');
  S.client = await activate('new.client', made.data.activation.code, 'client-own-pass-1');
  const [after] = await S.pro.push([mut('client_profiles', S.clientId, { phone: '222' })]);
  assert.equal(after.status, 'forbidden');
  assert.equal(after.row.phone, '111');
  assert.equal((await S.client.push([mut('client_profiles', S.clientId, { phone: '333' })]))[0].status, 'ok');
  // An administrator connected to the client still may (after two-step sign-in).
  const link = await S.admin.get('/api/provider/join-link');
  await giveConsent(S.client);
  assert.equal((await S.client.post('/api/client/join', { token: link.data.token })).data.ok, true);
  assert.equal((await S.admin.push([mut('client_profiles', S.clientId, { phone: '444' })]))[0].status, 'ok');
});

test('weak passwords are refused wherever one is set', async () => {
  for (const password of ['12345678', 'password123', 'aaaaaaaa', 'Galatasaray', 'weak@example.test']) {
    const r = await signup({ kind: 'client', first_name: 'W', last_name: 'P', email: 'weak@example.test', password });
    assert.equal(r.res.data.code, 'common_password', password);
  }
  assert.equal((await S.pro.post('/api/auth/change-password', { currentPassword: 'pelin-pass-1', newPassword: '123456789' })).data.code, 'common_password');
  const made = await S.pro.post('/api/provider/clients', { username: 'weak.one' });
  const r = await new Agent().post('/api/auth/activation/complete', { username: 'weak.one', code: made.data.activation.code, password: 'qwertyui' });
  assert.equal(r.data.code, 'common_password');
});

test('sign-in answers say nothing about accounts, and guessing is slowed per account from anywhere', async () => {
  await S.pro.post('/api/provider/clients', { username: 'still.waiting' });
  const waiting = await attempt({ username: 'still.waiting', password: 'whatever-1' }, '10.1.0.1');
  const nobody = await attempt({ username: 'no.such.person', password: 'whatever-1' }, '10.1.0.2');
  assert.deepEqual([waiting.status, waiting.code], [nobody.status, nobody.code]);
  // 30 wrong guesses from 30 addresses: then even the right password waits.
  for (let i = 0; i < 30; i++) await attempt({ username: 'new.client', password: 'guess-pass-1' }, `10.2.0.${i}`);
  assert.equal((await attempt({ username: 'new.client', password: 'client-own-pass-1' }, '10.3.0.1')).status, 429);
});

test('"sign out other devices" also silences them', async () => {
  const { getDb } = require('../src/db');
  const lost = await login(S.pro.account.username, 'pelin-pass-1', 'provider', { consent: false });
  await lost.post('/api/notify/push/subscribe', { subscription: { endpoint: 'https://push.example.test/lost', keys: { p256dh: 'k', auth: 'a' } } });
  assert.equal((await S.pro.post('/api/auth/change-password', { currentPassword: 'pelin-pass-1', newPassword: 'pelin-pass-2', signOutOthers: true })).data.ok, true);
  assert.equal((await lost.get('/api/auth/me')).status, 401);
  assert.equal(getDb().prepare('SELECT COUNT(*) AS c FROM push_subscriptions WHERE endpoint = ?').get('https://push.example.test/lost').c, 0);
});

test('emails never contain what someone typed as a name', async () => {
  await signup({ kind: 'client', first_name: 'Click', last_name: 'https://evil.example/x', email: 'victim@example.test', password: 'victim-pass-1' });
  const { outbox } = require('../src/lib/mailer');
  const mail = [...outbox].reverse().find((m) => m.to === 'victim@example.test');
  assert.ok(mail.text.includes('Merhaba,'));
  assert.ok(!mail.text.includes('evil.example'));
});

test('limits: unconfirmed storage, bursts of changes, link requests and username lookups', async () => {
  const spam = await signup({ kind: 'provider', first_name: 'Spam', last_name: 'Bot', email: 'spam@example.test', password: 'spam-pass-12' });
  const made = await spam.push(Array.from({ length: 6 }, () => mut('venues', id(), { name: 'n' })));
  assert.deepEqual(made.map((r) => r.status), ['ok', 'ok', 'ok', 'forbidden', 'forbidden', 'forbidden']);

  assert.equal((await spam.post('/api/sync/push', { mutations: Array.from({ length: 40 }, () => mut('venues', id(), { name: 'n' })) })).status, 200);
  assert.equal((await spam.post('/api/sync/push', { mutations: [mut('venues', id(), { name: 'n' })] })).status, 429);

  const biz = await verified({ kind: 'provider', first_name: 'Biz', last_name: 'Two', email: 'biz@example.test', password: 'biz-pass-12' });
  assert.equal((await biz.post('/api/provider/links', { username: 'new.client' })).status, 201);
  assert.equal((await biz.post('/api/provider/links', { username: 'weak.one' })).status, 201);
  assert.equal((await biz.post('/api/provider/links', { username: 'still.waiting' })).data.code, 'daily_limit');

  let last;
  for (let i = 0; i < 121; i++) last = await biz.get(`/api/provider/username?u=guess${i}`);
  assert.equal(last.status, 429);
});
