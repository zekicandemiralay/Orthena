const express = require('express');
const { getDb, nowIso } = require('../db');
const { requireAuth } = require('../middleware/auth');
const { createLimiter, ipOf } = require('../lib/rateLimit');
const A = require('../lib/accounts');
const { runServerWrite } = require('../sync/engine');
const { fanout } = require('../lib/fanout');
const { providerName, clientName } = require('../lib/names');
const hub = require('../lib/hub');
const { audit } = require('../lib/audit');
const pow = require('../lib/pow');
const P = require('../lib/privacy');
const { sendCode, checkCode } = require('../lib/emailCodes');
const { deleteAccount } = require('../lib/deletion');
const { passwordProblem } = require('../lib/passwords');
const totp = require('../lib/totp');
const bcrypt = require('bcryptjs');

const router = express.Router();

const loginLimiter = createLimiter({ windowMs: 15 * 60 * 1000, limit: 10 });
const activationLimiter = createLimiter({ windowMs: 15 * 60 * 1000, limit: 20 });
// Sign-ups per address: a family or an office shares one, a bot farm doesn't get far.
const signupLimiter = createLimiter({ windowMs: 60 * 60 * 1000, limit: Number(process.env.SIGNUPS_PER_HOUR || 8) });
const resetLimiter = createLimiter({ windowMs: 15 * 60 * 1000, limit: 10 });
// Per account, whatever address the guesses come from (a botnet has many).
const guessLimiter = createLimiter({ windowMs: 15 * 60 * 1000, limit: 30 });
// Someone signed in confirming their password (a stolen session must not guess it).
const confirmLimiter = createLimiter({ windowMs: 15 * 60 * 1000, limit: 10 });
// Sign-up answers that say "this email / username exists".
const takenLimiter = createLimiter({ windowMs: 60 * 60 * 1000, limit: 20 });
// Compared against when there is no such account, so both cases take as long.
const NO_PASSWORD = bcrypt.hashSync('orthena: no such account', 11);

const tooMany = (res) => res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.', code: 'rate_limited' });
/** The signed-in person's current password; answers the request itself when wrong. */
async function confirmPassword(req, res, given) {
  if (confirmLimiter.blocked(req.user.id)) {
    tooMany(res);
    return false;
  }
  if (await A.checkPassword(String(given || ''), req.account.password_hash)) return true;
  confirmLimiter.fail(req.user.id);
  res.status(401).json({ error: 'Current password is wrong', code: 'wrong_password' });
  return false;
}

/** By username, or by email when it contains "@". Deleted accounts don't exist any more. */
function findAccount(db, ident) {
  const v = String(ident || '').trim().toLowerCase();
  if (!v) return null;
  const a = v.includes('@')
    ? db.prepare('SELECT * FROM accounts WHERE email = ?').get(v)
    : db.prepare('SELECT * FROM accounts WHERE username = ?').get(v);
  return a && a.status !== 'deleted' ? a : null;
}

const WRONG_CODE = 'This username and code don’t match an account waiting for its first sign-in. If you already set a password, sign in instead.';

// ---- sign in / out ---------------------------------------------------------------------

router.post('/login', async (req, res) => {
  const { password, kind, platform, device } = req.body || {};
  const username = A.normUsername(req.body?.username);
  if (!username || !password) return res.status(400).json({ error: 'Username and password required', code: 'required' });

  const key = `${ipOf(req)}|${username}`;
  if (loginLimiter.blocked(key)) return res.status(429).json({ error: 'Too many failed attempts. Try again in a few minutes.', code: 'rate_limited' });

  const account = findAccount(getDb(), username);
  const guessKey = account ? account.id : username;
  if (guessLimiter.blocked(guessKey)) return tooMany(res);
  const right = (await A.checkPassword(String(password), account?.password_hash || NO_PASSWORD)) && !!account?.password_hash;
  const failed = () => {
    loginLimiter.fail(key);
    guessLimiter.fail(guessKey);
    if (account) audit(null, { actor: null, action: 'login_failed', target: `account:${account.id}`, ip: ipOf(req) });
  };
  if (!right) {
    failed();
    // The same answer whether the account exists, waits for its first sign-in, or the password is wrong.
    return res.status(401).json({ error: 'Invalid username or password', code: 'invalid_login' });
  }
  if (account.status === 'disabled') return res.status(403).json({ error: 'This account has been disabled.', code: 'disabled' });
  if (kind && kind !== account.kind) {
    return res.status(409).json({ error: `This is a ${account.kind} account.`, code: 'wrong_kind', kind: account.kind });
  }
  if (account.totp_enabled_at) {
    const code = String(req.body?.code || '').trim();
    if (!code) return res.status(401).json({ error: 'Enter the code from your authenticator app.', code: 'two_step_code' });
    if (!totp.checkSecondFactor(getDb(), account, code)) {
      failed();
      return res.status(401).json({ error: 'Wrong code', code: 'two_step_wrong' });
    }
  }
  loginLimiter.reset(key);
  guessLimiter.reset(guessKey);
  const session = A.issueLogin(req, res, account, { platform, device, mfa: !!account.totp_enabled_at });
  audit(null, { actor: account, action: 'login', details: { platform: typeof platform === 'string' ? platform.slice(0, 20) : null }, ip: ipOf(req) });
  res.json(A.publicAccount(account, session));
});

router.post('/logout', (req, res) => {
  const token = req.cookies?.[A.COOKIE];
  if (token) {
    const v = A.verifyToken(token);
    if (!v.error) {
      A.revokeSession(getDb(), v.session.id);
      audit(null, { actor: v.account, action: 'logout', ip: ipOf(req) });
    }
  }
  A.clearCookie(res);
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => res.json(A.publicAccount(req.account, req.session)));

/**
 * The device's language and time zone, for texts the server writes (push
 * notifications), and providers' morning summary time ('HH:MM', '' = off).
 */
router.post('/prefs', requireAuth, (req, res) => {
  const lang = ['en', 'tr'].includes(req.body?.lang) ? req.body.lang : null;
  let tz = typeof req.body?.tz === 'string' ? req.body.tz.slice(0, 60) : null;
  if (tz) {
    try {
      new Intl.DateTimeFormat('en', { timeZone: tz });
    } catch {
      tz = null;
    }
  }
  const db = getDb();
  if (lang) db.prepare('UPDATE accounts SET lang = ? WHERE id = ?').run(lang, req.user.id);
  if (tz) db.prepare('UPDATE accounts SET tz = ? WHERE id = ?').run(tz, req.user.id);
  const summary = req.body?.summary_time;
  if (req.user.kind === 'provider' && typeof summary === 'string' && /^(|([01]\d|2[0-3]):[0-5]\d)$/.test(summary)) {
    db.prepare('UPDATE accounts SET summary_time = ? WHERE id = ?').run(summary, req.user.id);
  }
  res.json({ ok: true });
});

router.post('/change-password', requireAuth, async (req, res) => {
  const { currentPassword, newPassword, signOutOthers } = req.body || {};
  if (!currentPassword || !newPassword) return res.status(400).json({ error: 'Both passwords required', code: 'required' });
  const weak = passwordProblem(String(newPassword), { username: req.account.username, email: req.account.email || '' });
  if (weak) return res.status(400).json(weak);
  if (!(await confirmPassword(req, res, currentPassword))) return;
  const db = getDb();
  db.prepare('UPDATE accounts SET password_hash = ? WHERE id = ?').run(await A.hashPassword(String(newPassword)), req.user.id);
  audit(db, { actor: req.user, action: 'password_change', details: { signed_out_others: !!signOutOthers }, ip: ipOf(req) });
  if (signOutOthers) {
    // Their notification registrations go too: a lost phone must fall silent.
    const others = db.prepare('SELECT id FROM sessions WHERE account_id = ? AND id != ? AND revoked_at IS NULL').all(req.user.id, req.session.id);
    for (const s of others) A.revokeSession(db, s.id);
  }
  res.json({ ok: true });
});

// ---- two-step sign-in (administrators) -------------------------------------------------

function adminOnly(req, res) {
  if (req.account.is_admin && !req.account.totp_enabled_at) return true;
  if (!req.account.is_admin) res.status(403).json({ error: 'Admin only', code: 'admin_only' });
  else res.status(409).json({ error: 'Two-step sign-in is already on.', code: 'two_step_on' });
  return false;
}

/** Step 1: a new secret for the authenticator app (needs the password). */
router.post('/2fa/setup', requireAuth, async (req, res) => {
  if (!adminOnly(req, res) || !(await confirmPassword(req, res, req.body?.password))) return;
  const secret = totp.newSecret();
  getDb().prepare('UPDATE accounts SET totp_secret = ? WHERE id = ?').run(totp.seal(secret), req.user.id);
  res.json({ secret, uri: totp.uri(secret, req.account.username) });
});

/** Step 2: a code from the app proves it has the secret. Other sessions are signed out. */
router.post('/2fa/enable', requireAuth, (req, res) => {
  if (!adminOnly(req, res)) return;
  const db = getDb();
  const step = req.account.totp_secret ? totp.verify(totp.open(req.account.totp_secret), req.body?.code) : null;
  if (!step) return res.status(400).json({ error: 'Wrong code', code: 'two_step_wrong' });
  const recovery = totp.newRecoveryCodes();
  db.transaction(() => {
    db.prepare('UPDATE accounts SET totp_enabled_at = ?, totp_recovery = ?, totp_last_step = ? WHERE id = ?').run(
      nowIso(),
      JSON.stringify(recovery.map(totp.hashRecovery)),
      step,
      req.user.id
    );
    db.prepare('UPDATE sessions SET mfa = 1 WHERE id = ?').run(req.session.id);
    const others = db.prepare('SELECT id FROM sessions WHERE account_id = ? AND id != ? AND revoked_at IS NULL').all(req.user.id, req.session.id);
    for (const s of others) A.revokeSession(db, s.id);
    audit(db, { actor: req.user, action: 'two_step_enabled', ip: ipOf(req) });
  })();
  const fresh = db.prepare('SELECT * FROM accounts WHERE id = ?').get(req.user.id);
  res.json({ recovery_codes: recovery, account: A.publicAccount(fresh, { mfa: 1 }) });
});

// ---- first sign-in (activation) --------------------------------------------------------

/** Looks up a pending account by username + code, counting wrong codes. */
function findPending(req) {
  const username = A.normUsername(req.body?.username);
  const code = String(req.body?.code || '').replace(/\D/g, '');
  const key = ipOf(req);
  if (activationLimiter.blocked(key)) return { status: 429, error: 'Too many attempts. Try again in a few minutes.', code: 'rate_limited' };
  if (!username || code.length !== 6) return { status: 400, error: 'Enter your username and the 6-digit code.', code: 'code_format' };

  const db = getDb();
  const account = db.prepare('SELECT * FROM accounts WHERE username = ?').get(username);
  if (!account || account.status !== 'pending' || !account.activation_code) {
    activationLimiter.fail(key);
    return { status: 404, error: WRONG_CODE, code: 'no_match' };
  }
  if (account.activation_code !== code) {
    activationLimiter.fail(key);
    const attempts = account.activation_attempts + 1;
    // Too many wrong codes for this account: the code stops working, and the
    // provider has to give a new one. Guessing 6 digits is then hopeless.
    if (attempts >= A.MAX_CODE_ATTEMPTS) {
      db.prepare('UPDATE accounts SET activation_code = NULL, activation_attempts = ? WHERE id = ?').run(attempts, account.id);
    } else {
      db.prepare('UPDATE accounts SET activation_attempts = ? WHERE id = ?').run(attempts, account.id);
    }
    return { status: 404, error: WRONG_CODE, code: 'no_match' };
  }
  if (account.activation_expires_at < A.now()) {
    return { status: 410, error: 'This code has expired. Ask for a new one.', code: 'expired' };
  }
  return { account };
}

function activationDetails(db, account) {
  const creator = account.created_by ? db.prepare('SELECT id, kind FROM accounts WHERE id = ?').get(account.created_by) : null;
  return {
    username: account.username,
    kind: account.kind,
    created_by: creator ? { id: creator.id, name: creator.kind === 'provider' ? providerName(db, creator.id) : '' } : null,
  };
}

router.post('/activation/check', (req, res) => {
  const found = findPending(req);
  if (!found.account) return res.status(found.status).json({ error: found.error, code: found.code });
  res.json(activationDetails(getDb(), found.account));
});

router.post('/activation/complete', async (req, res) => {
  const password = String(req.body?.password || '');
  const weak = passwordProblem(password, { username: A.normUsername(req.body?.username) });
  if (weak) return res.status(400).json(weak);
  const found = findPending(req);
  if (!found.account) return res.status(found.status).json({ error: found.error, code: found.code });
  const hash = await A.hashPassword(password);

  const account = found.account;
  const { effects } = runServerWrite(account, (ctx) => {
    const db = ctx.db;
    db.prepare(
      `UPDATE accounts SET status = 'active', password_hash = ?, activation_code = NULL, activation_expires_at = NULL,
         activation_attempts = 0, activated_at = COALESCE(activated_at, ?) WHERE id = ?`
    ).run(hash, nowIso(), account.id);
    if (account.kind === 'client') {
      // Providers see "waiting for first sign-in" until now.
      ctx.touch('links', 'client_id = ? AND client_activated = 0', [account.id], { client_activated: 1 });
      if (!account.activated_at && account.created_by) {
        ctx.notify(account.created_by, 'client_activated', { client_id: account.id, client_name: clientName(db, account.id) });
      }
    }
    audit(db, {
      actor: account,
      action: account.activated_at ? 'password_set' : 'activated',
      clientId: account.kind === 'client' ? account.id : null,
      ip: ipOf(req),
    });
  });
  fanout(effects);
  const fresh = getDb().prepare('SELECT * FROM accounts WHERE id = ?').get(account.id);
  const session = A.issueLogin(req, res, fresh, { platform: req.body?.platform, device: req.body?.device });
  hub.notify([account.id]);
  res.json({ ...A.publicAccount(fresh, session), ...activationDetails(getDb(), fresh) });
});

// ---- sign up ---------------------------------------------------------------------------

/** A puzzle the app solves before signing up (see lib/pow.js). */
router.get('/challenge', (_req, res) => res.json(pow.issue()));

/**
 * Open sign-up: providers in Orthena Pro, clients in Orthena. The account is
 * active at once; the email address is confirmed with a code (until then the
 * account can't add clients or join businesses, and it is removed after a
 * week if never confirmed).
 */
router.post('/signup', async (req, res) => {
  const b = req.body || {};
  const ip = ipOf(req);
  if (signupLimiter.blocked(ip)) return tooMany(res);
  // A field people never see: only bots fill it in.
  if (b.website) return res.status(400).json({ error: 'Invalid', code: 'invalid' });
  if (!pow.verify(b.challenge, b.nonce)) return res.status(400).json({ error: 'Security check failed; try again.', code: 'challenge_failed' });

  const kind = b.kind === 'provider' ? 'provider' : b.kind === 'client' ? 'client' : null;
  const email = A.normEmail(b.email);
  const first = typeof b.first_name === 'string' ? b.first_name.trim().slice(0, 80) : '';
  const last = typeof b.last_name === 'string' ? b.last_name.trim().slice(0, 80) : '';
  const password = String(b.password || '');
  if (!kind || !first || !last) return res.status(400).json({ error: 'Name required', code: 'required' });
  if (!A.validEmail(email)) return res.status(400).json({ error: 'Invalid email address', code: 'invalid_email' });
  const pw = passwordProblem(password, { email, username: A.normUsername(b.username) });
  if (pw) return res.status(400).json(pw);
  if (b.accept !== true) return res.status(400).json({ error: 'Please accept the privacy notice', code: 'accept_required' });
  if (takenLimiter.blocked(ip)) return tooMany(res);

  const db = getDb();
  if (db.prepare('SELECT 1 FROM accounts WHERE email = ?').get(email)) {
    takenLimiter.fail(ip);
    return res.status(409).json({ error: 'An account with this email already exists.', code: 'email_taken' });
  }
  let username = A.normUsername(b.username);
  if (username) {
    if (!A.validUsername(username)) return res.status(400).json({ error: 'Invalid username', code: 'invalid_username' });
    if (db.prepare('SELECT 1 FROM accounts WHERE username = ?').get(username)) {
      takenLimiter.fail(ip);
      return res.status(409).json({ error: 'This username is taken.', code: 'taken' });
    }
  } else {
    username = A.uniqueUsername(db, email.split('@')[0]);
  }
  signupLimiter.fail(ip); // counts every sign-up from this address

  const hash = await A.hashPassword(password);
  const lang = b.lang === 'en' ? 'en' : 'tr';
  const profile = { first_name: first, last_name: last };
  if (kind === 'provider' && typeof b.business_name === 'string' && b.business_name.trim()) profile.business_name = b.business_name.trim().slice(0, 120);
  const account = db.transaction(() => {
    const a = A.createAccount(db, { username, kind, profile, email, passwordHash: hash, lang });
    // The sign-up form shows the notice (and, for providers, the terms): accepting there counts.
    P.recordConsent(db, a.id, P.versionOf(P.loadSettings(db)), kind, { ip, device: String(req.get('user-agent') || '').slice(0, 200) });
    audit(db, { actor: a, action: 'signup', clientId: kind === 'client' ? a.id : null, ip });
    return a;
  })();
  const session = A.issueLogin(req, res, account, { platform: b.platform, device: b.device });
  const mail = await sendCode(db, account, 'verify');
  res.status(201).json({ ...A.publicAccount(account, session), email_sent: !!mail.ok });
});

// ---- email address ---------------------------------------------------------------------

/** Confirm the address with the emailed code. */
router.post('/email/verify', requireAuth, (req, res) => {
  const db = getDb();
  const result = checkCode(db, req.user.id, 'verify', req.body?.code);
  if (result === 'wrong') return res.status(400).json({ error: 'Wrong code', code: 'wrong_code' });
  if (result !== 'ok') return res.status(410).json({ error: 'This code has expired. Ask for a new one.', code: 'expired' });
  const at = nowIso();
  db.prepare('UPDATE accounts SET email_verified_at = ?, email_confirmed_once = COALESCE(email_confirmed_once, ?) WHERE id = ?').run(at, at, req.user.id);
  audit(db, { actor: req.user, action: 'email_verified', ip: ipOf(req) });
  res.json(A.publicAccount(db.prepare('SELECT * FROM accounts WHERE id = ?').get(req.user.id), req.session));
});

router.post('/email/resend', requireAuth, async (req, res) => {
  const db = getDb();
  if (req.account.email_verified_at) return res.json({ ok: true, already: true });
  const r = await sendCode(db, req.account, 'verify');
  if (r.error) return res.status(r.error === 'send_failed' ? 502 : 429).json({ error: r.error, code: r.error === 'no_email' ? 'invalid_email' : r.error, retry_after: r.retry_after });
  res.json({ ok: true });
});

/** Add or change the address (needs the password); it must be confirmed again. */
router.post('/email', requireAuth, async (req, res) => {
  const db = getDb();
  const email = A.normEmail(req.body?.email);
  if (!A.validEmail(email)) return res.status(400).json({ error: 'Invalid email address', code: 'invalid_email' });
  if (!(await confirmPassword(req, res, req.body?.password))) return;
  const other = db.prepare('SELECT id FROM accounts WHERE email = ?').get(email);
  if (other && other.id !== req.user.id) return res.status(409).json({ error: 'An account with this email already exists.', code: 'email_taken' });
  db.prepare('UPDATE accounts SET email = ?, email_verified_at = NULL WHERE id = ?').run(email, req.user.id);
  db.prepare("DELETE FROM email_codes WHERE account_id = ? AND purpose = 'verify'").run(req.user.id);
  audit(db, { actor: req.user, action: 'email_changed', ip: ipOf(req) });
  const fresh = db.prepare('SELECT * FROM accounts WHERE id = ?').get(req.user.id);
  const mail = await sendCode(db, fresh, 'verify');
  res.json({ ...A.publicAccount(fresh, req.session), email_sent: !!mail.ok });
});

// ---- forgotten password ----------------------------------------------------------------

/**
 * Always answers the same, whether the address exists or not (it mustn't tell
 * strangers who has an account). Only confirmed addresses get a code.
 */
router.post('/reset/request', async (req, res) => {
  const ip = ipOf(req);
  if (resetLimiter.blocked(ip)) return tooMany(res);
  resetLimiter.fail(ip);
  const db = getDb();
  const email = A.normEmail(req.body?.email);
  const account = A.validEmail(email) ? db.prepare("SELECT * FROM accounts WHERE email = ? AND email_verified_at IS NOT NULL AND status IN ('active', 'pending')").get(email) : null;
  if (account) await sendCode(db, account, 'reset');
  res.json({ ok: true });
});

router.post('/reset/complete', async (req, res) => {
  const ip = ipOf(req);
  if (resetLimiter.blocked(ip)) return tooMany(res);
  const db = getDb();
  const email = A.normEmail(req.body?.email);
  const password = String(req.body?.password || '');
  const pw = passwordProblem(password, { email });
  if (pw) return res.status(400).json(pw);
  const account = db.prepare("SELECT * FROM accounts WHERE email = ? AND email_verified_at IS NOT NULL AND status IN ('active', 'pending')").get(email);
  const result = account ? checkCode(db, account.id, 'reset', req.body?.code) : 'none';
  if (result !== 'ok') {
    resetLimiter.fail(ip);
    return res.status(result === 'wrong' || result === 'none' ? 400 : 410).json({ error: 'Wrong or expired code', code: result === 'expired' ? 'expired' : 'wrong_code' });
  }
  const hash = await A.hashPassword(password);
  db.transaction(() => {
    db.prepare(
      `UPDATE accounts SET status = 'active', password_hash = ?, activation_code = NULL, activation_expires_at = NULL,
         activation_attempts = 0, activated_at = COALESCE(activated_at, ?) WHERE id = ?`
    ).run(hash, nowIso(), account.id);
    A.revokeAllSessions(db, account.id);
    audit(db, { actor: account, action: 'password_reset_email', clientId: account.kind === 'client' ? account.id : null, ip });
  })();
  hub.disconnect(account.id);
  const fresh = db.prepare('SELECT * FROM accounts WHERE id = ?').get(account.id);
  // The emailed code must not get around two-step sign-in: they sign in normally.
  if (fresh.totp_enabled_at) return res.json({ signin: true });
  const session = A.issueLogin(req, res, fresh, { platform: req.body?.platform, device: req.body?.device });
  res.json(A.publicAccount(fresh, session));
});

// ---- deleting the account --------------------------------------------------------------

router.post('/delete-account', requireAuth, async (req, res) => {
  const db = getDb();
  if (!(await confirmPassword(req, res, req.body?.password))) return;
  if (req.account.is_admin) {
    const admins = db.prepare("SELECT COUNT(*) AS c FROM accounts WHERE kind = 'provider' AND is_admin = 1 AND status IN ('active', 'pending')").get().c;
    if (admins <= 1) return res.status(409).json({ error: "The last admin can't delete their account.", code: 'last_admin' });
  }
  const { effects } = runServerWrite(
    req.user,
    (ctx) => {
      audit(ctx.db, { actor: req.user, action: 'account_deleted', clientId: req.user.kind === 'client' ? req.user.id : null, ip: ctx.ip });
      deleteAccount(ctx, req.account);
    },
    { ip: ipOf(req) }
  );
  fanout(effects);
  hub.disconnect(req.user.id);
  A.clearCookie(res);
  res.json({ ok: true });
});

module.exports = router;
