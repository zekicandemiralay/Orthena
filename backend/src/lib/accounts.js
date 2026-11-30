// Accounts, activation codes and sessions.
//
// Nobody signs up by themselves. A provider creates a client account (an admin
// provider creates provider accounts) by choosing the username; the account starts
// "pending" with a 6-digit activation code. The new user scans the QR code (or
// types username + code) and sets their own password. The same flow resets a
// forgotten password: a new code puts the account back to pending.

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { getDb, nextSeq, nowIso } = require('../db');

const COOKIE = 'orthena_session'; // NOT "token": that's the shared Quarc login's cookie on the same host
const SECRET = () => process.env.APP_SECRET || 'insecure-dev-secret-change-me';
const SECURE_COOKIE = () => process.env.SECURE_COOKIE === 'true';
const SESSION_DAYS = () => Number(process.env.SESSION_LIFETIME_DAYS || 365);
const ACTIVATION_DAYS = () => Number(process.env.ACTIVATION_DAYS || 14);
const MAX_CODE_ATTEMPTS = 6;
const MAX_COOKIE_DAYS = 400; // Chromium caps cookie lifetimes at 400 days

const now = () => Math.floor(Date.now() / 1000);
const PUBLIC_URL = () => (process.env.PUBLIC_URL || 'https://quarcnet0.tail84500c.ts.net:4011').replace(/\/+$/, '');

const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{1,30}[a-z0-9]$/;
const normUsername = (u) => String(u || '').trim().toLowerCase();
const validUsername = (u) => USERNAME_RE.test(u);

function newCode() {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
}

function activationUrl(username, code) {
  return `${PUBLIC_URL()}/activate?u=${encodeURIComponent(username)}&c=${code}`;
}

function activationInfo(account) {
  if (account.status !== 'pending' || !account.activation_code) return null;
  return {
    username: account.username,
    code: account.activation_code,
    expires_at: new Date(account.activation_expires_at * 1000).toISOString(),
    expired: account.activation_expires_at < now(),
    url: activationUrl(account.username, account.activation_code),
  };
}

const publicAccount = (a) => ({
  id: a.id,
  username: a.username,
  kind: a.kind,
  is_admin: !!a.is_admin,
  lang: a.lang,
  summary_time: a.kind === 'provider' ? a.summary_time ?? '' : undefined,
});

/**
 * Creates a pending account and its (empty) profile row. Must run inside a
 * transaction together with whatever else the caller creates (e.g. the link).
 */
function createAccount(db, { username, kind, createdBy = null, isAdmin = false, profile = {} }) {
  const id = crypto.randomUUID();
  const code = newCode();
  const created = nowIso();
  db.prepare(
    `INSERT INTO accounts (id, username, kind, is_admin, status, activation_code, activation_expires_at, created_by, created_at)
     VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?)`
  ).run(id, username, kind, isAdmin ? 1 : 0, code, now() + ACTIVATION_DAYS() * 86400, createdBy, created);

  const table = kind === 'provider' ? 'provider_profiles' : 'client_profiles';
  const cols = Object.keys(profile);
  const fts = Object.fromEntries(cols.map((c) => [c, created]));
  db.prepare(
    `INSERT INTO ${table} (id, seq, fts, is_deleted, created_at${cols.map((c) => `, ${c}`).join('')})
     VALUES (?, ?, ?, 0, ?${cols.map(() => ', ?').join('')})`
  ).run(id, nextSeq(), JSON.stringify(fts), created, ...cols.map((c) => profile[c]));
  return db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
}

/** New activation code; for an active account this is a password reset (signs it out everywhere). */
function resetActivation(db, accountId) {
  const code = newCode();
  db.prepare(
    `UPDATE accounts SET status = CASE WHEN status = 'disabled' THEN 'disabled' ELSE 'pending' END,
       password_hash = NULL, activation_code = ?, activation_expires_at = ?, activation_attempts = 0
     WHERE id = ?`
  ).run(code, now() + ACTIVATION_DAYS() * 86400, accountId);
  revokeAllSessions(db, accountId);
  return db.prepare('SELECT * FROM accounts WHERE id = ?').get(accountId);
}

const hashPassword = (pw) => bcrypt.hash(pw, 11);
const checkPassword = (pw, hash) => (hash ? bcrypt.compare(pw, hash) : Promise.resolve(false));

// ---- sessions ------------------------------------------------------------------------

function describeDevice(req, explicit) {
  if (typeof explicit === 'string' && explicit.trim()) return explicit.trim().slice(0, 120);
  const ua = req.get('user-agent') || '';
  const android = ua.match(/Android [\d.]+; ([^;)]+?)(?: Build\/[^;)]*)?[;)]/);
  if (android) return android[1].trim();
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  const os = /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : null;
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : null;
  return os && browser ? `${browser} on ${os}` : os || browser || null;
}

function cookieOptions(maxAgeMs) {
  const secure = SECURE_COOKIE();
  return { httpOnly: true, sameSite: secure ? 'none' : 'lax', secure, maxAge: maxAgeMs, path: '/' };
}

function signToken(account, sid, lifetimeSecs) {
  return jwt.sign({ sub: account.id, sid, kind: account.kind }, SECRET(), { expiresIn: lifetimeSecs });
}

/** Starts a session for a successful login/activation and sets the cookie. Returns the token too. */
function issueLogin(req, res, account, { platform, device } = {}) {
  const db = getDb();
  const sid = crypto.randomUUID();
  const t = now();
  db.prepare('INSERT INTO sessions (id, account_id, platform, device, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    sid,
    account.id,
    typeof platform === 'string' ? platform.slice(0, 40) : 'web',
    describeDevice(req, device),
    t,
    t
  );
  const lifetime = Math.min(SESSION_DAYS(), MAX_COOKIE_DAYS) * 86400;
  const token = signToken(account, sid, lifetime);
  res.cookie(COOKIE, token, cookieOptions(lifetime * 1000));
  return { sid, token };
}

function clearCookie(res) {
  const { maxAge, ...opts } = cookieOptions(0); // eslint-disable-line no-unused-vars
  res.clearCookie(COOKIE, opts);
}

function revokeSession(db, sid) {
  db.prepare('UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(now(), sid);
  db.prepare('DELETE FROM push_subscriptions WHERE session_id = ?').run(sid);
  db.prepare('DELETE FROM device_tokens WHERE session_id = ?').run(sid);
}

function revokeAllSessions(db, accountId) {
  const t = now();
  db.prepare('UPDATE sessions SET revoked_at = ? WHERE account_id = ? AND revoked_at IS NULL').run(t, accountId);
  db.prepare('UPDATE accounts SET tokens_valid_after = ? WHERE id = ?').run(t, accountId);
  db.prepare('DELETE FROM push_subscriptions WHERE account_id = ?').run(accountId);
  db.prepare('DELETE FROM device_tokens WHERE account_id = ?').run(accountId);
}

/**
 * Verifies a presented token: signature, session alive, account active.
 * Returns { account, session, claims } or { error }.
 */
function verifyToken(token) {
  let claims;
  try {
    claims = jwt.verify(token, SECRET());
  } catch {
    return { error: 'Session expired' };
  }
  const db = getDb();
  const account = db.prepare('SELECT * FROM accounts WHERE id = ?').get(claims.sub);
  if (!account) return { error: 'Account not found' };
  if (account.status !== 'active') return { error: account.status === 'disabled' ? 'Account disabled' : 'Session revoked' };
  if (claims.iat && claims.iat < account.tokens_valid_after) return { error: 'Session revoked' };
  const session = db.prepare('SELECT * FROM sessions WHERE id = ? AND account_id = ?').get(claims.sid, account.id);
  if (!session || session.revoked_at) return { error: 'Session revoked' };
  if (now() - session.last_seen_at > 60) db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(now(), session.id);
  return { account, session, claims };
}

/** Sliding session: past half its life, a token used by the app is renewed for a full new term. */
function renewIfStale(res, account, claims) {
  if (!claims.iat || !claims.exp) return;
  const lifetime = claims.exp - claims.iat;
  if (lifetime <= 0 || now() - claims.iat < lifetime / 2) return;
  const fresh = Math.min(lifetime, MAX_COOKIE_DAYS * 86400);
  res.cookie(COOKIE, signToken(account, claims.sid, fresh), cookieOptions(fresh * 1000));
}

// ---- device tokens (Android background notification check) ---------------------------

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

function createDeviceToken(db, accountId, sessionId) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO device_tokens (token_hash, account_id, session_id, created_at) VALUES (?, ?, ?, ?)').run(
    sha256(token),
    accountId,
    sessionId,
    now()
  );
  return token;
}

function verifyDeviceToken(token) {
  if (typeof token !== 'string' || !token) return null;
  const db = getDb();
  const row = db.prepare('SELECT * FROM device_tokens WHERE token_hash = ?').get(sha256(token));
  if (!row) return null;
  const account = db.prepare("SELECT * FROM accounts WHERE id = ? AND status = 'active'").get(row.account_id);
  if (!account) return null;
  if (row.session_id) {
    const s = db.prepare('SELECT revoked_at FROM sessions WHERE id = ?').get(row.session_id);
    if (!s || s.revoked_at) return null;
  }
  db.prepare('UPDATE device_tokens SET last_used_at = ? WHERE token_hash = ?').run(now(), row.token_hash);
  return account;
}

module.exports = {
  COOKIE,
  MAX_CODE_ATTEMPTS,
  now,
  normUsername,
  validUsername,
  activationInfo,
  activationUrl,
  publicAccount,
  createAccount,
  resetActivation,
  hashPassword,
  checkPassword,
  issueLogin,
  clearCookie,
  revokeSession,
  revokeAllSessions,
  verifyToken,
  renewIfStale,
  createDeviceToken,
  verifyDeviceToken,
};
