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

const router = express.Router();

const loginLimiter = createLimiter({ windowMs: 15 * 60 * 1000, limit: 10 });
const activationLimiter = createLimiter({ windowMs: 15 * 60 * 1000, limit: 20 });

const WRONG_CODE = 'This username and code don’t match an account waiting for its first sign-in. If you already set a password, sign in instead.';

// ---- sign in / out ---------------------------------------------------------------------

router.post('/login', async (req, res) => {
  const { password, kind, platform, device } = req.body || {};
  const username = A.normUsername(req.body?.username);
  if (!username || !password) return res.status(400).json({ error: 'Username and password required', code: 'required' });

  const key = `${ipOf(req)}|${username}`;
  if (loginLimiter.blocked(key)) return res.status(429).json({ error: 'Too many failed attempts. Try again in a few minutes.', code: 'rate_limited' });

  const account = getDb().prepare('SELECT * FROM accounts WHERE username = ?').get(username);
  if (!account || !(await A.checkPassword(String(password), account.password_hash))) {
    loginLimiter.fail(key);
    if (account) audit(null, { actor: null, action: 'login_failed', target: `account:${account.id}`, ip: ipOf(req) });
    const pending = account?.status === 'pending';
    return res.status(401).json({ error: 'Invalid username or password', code: pending ? 'pending' : 'invalid_login' });
  }
  loginLimiter.reset(key);
  if (account.status === 'disabled') return res.status(403).json({ error: 'This account has been disabled.', code: 'disabled' });
  if (kind && kind !== account.kind) {
    return res.status(409).json({ error: `This is a ${account.kind} account.`, code: 'wrong_kind', kind: account.kind });
  }
  A.issueLogin(req, res, account, { platform, device });
  audit(null, { actor: account, action: 'login', details: { platform: typeof platform === 'string' ? platform.slice(0, 20) : null }, ip: ipOf(req) });
  res.json(A.publicAccount(account));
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

router.get('/me', requireAuth, (req, res) => res.json(A.publicAccount(req.account)));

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
  if (String(newPassword).length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters', code: 'short' });
  if (String(newPassword).length > 200) return res.status(400).json({ error: 'Password is too long', code: 'too_long' });
  if (!(await A.checkPassword(String(currentPassword), req.account.password_hash))) {
    return res.status(401).json({ error: 'Current password is wrong', code: 'wrong_password' });
  }
  const db = getDb();
  db.prepare('UPDATE accounts SET password_hash = ? WHERE id = ?').run(await A.hashPassword(String(newPassword)), req.user.id);
  audit(db, { actor: req.user, action: 'password_change', details: { signed_out_others: !!signOutOthers }, ip: ipOf(req) });
  if (signOutOthers) {
    db.prepare('UPDATE sessions SET revoked_at = ? WHERE account_id = ? AND id != ? AND revoked_at IS NULL').run(
      A.now(),
      req.user.id,
      req.session.id
    );
  }
  res.json({ ok: true });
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
  if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters', code: 'short' });
  if (password.length > 200) return res.status(400).json({ error: 'Password is too long', code: 'too_long' });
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
  A.issueLogin(req, res, fresh, { platform: req.body?.platform, device: req.body?.device });
  hub.notify([account.id]);
  res.json({ ...A.publicAccount(fresh), ...activationDetails(getDb(), fresh) });
});

module.exports = router;
