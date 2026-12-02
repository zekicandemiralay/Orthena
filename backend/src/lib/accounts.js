// Accounts, activation codes and sessions.
//
// Two ways in:
//   - sign up in the app with an email address (providers in Orthena Pro,
//     clients in Orthena); the address is confirmed with a 6-digit code
//   - a provider creates a client's account (an admin creates a provider's):
//     the account starts "pending" with a 6-digit sign-in code (QR), and the
//     person sets their own password on first sign-in
//
// "Trusted" accounts may add clients / join businesses: a confirmed email, or
// created by someone who was trusted. Others can only look around.

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { clearSecondFactor } = require('./totp');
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

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const normEmail = (e) => String(e || '').trim().toLowerCase();
const validEmail = (e) => e.length <= 254 && EMAIL_RE.test(e);

// Administrators can reset anyone's sign-in, so their powers need two-step
// sign-in (ADMIN_2FA=off turns the requirement off, for tests and first trials).
const ADMIN_2FA_REQUIRED = () => process.env.ADMIN_2FA !== 'off';

/** undefined (not an admin) | 'setup' | 'verify' (this session skipped it) | 'ok' | 'off'. */
function adminState(account, session) {
  if (!account.is_admin) return undefined;
  if (!account.totp_enabled_at) return ADMIN_2FA_REQUIRED() ? 'setup' : 'off';
  return session?.mfa ? 'ok' : 'verify';
}
const adminPowers = (account, session) => ['ok', 'off'].includes(adminState(account, session));

/** May add clients (providers) or join businesses (clients). */
const isTrusted = (a) => !!a && (!!a.email_verified_at || !!a.email_confirmed_once || !!a.created_by || !!a.is_admin);

const TR_MAP = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
function usernameBase(s) {
  return String(s || '')
    .toLocaleLowerCase('tr')
    .replace(/[çğıöşüâîû]/g, (c) => TR_MAP[c] || c)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9._-]/g, '')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 24);
}

/** A free username from a wish (e.g. the email's local part), adding digits when taken. */
function uniqueUsername(db, wish) {
  let base = usernameBase(wish);
  if (base.length < 3) base = `user${base}`;
  const taken = (u) => !!db.prepare('SELECT 1 FROM accounts WHERE username = ?').get(u);
  if (validUsername(base) && !taken(base)) return base;
  for (let i = 0; i < 50; i++) {
    const u = `${base}${crypto.randomInt(10, i < 20 ? 1000 : 100000)}`;
    if (validUsername(u) && !taken(u)) return u;
  }
  return `user${crypto.randomBytes(5).toString('hex')}`;
}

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

const publicAccount = (a, session) => ({
  id: a.id,
  username: a.username,
  kind: a.kind,
  is_admin: !!a.is_admin,
  admin_2fa: adminState(a, session),
  lang: a.lang,
  email: a.email || null,
  email_verified: !!a.email_verified_at,
  trusted: isTrusted(a),
  summary_time: a.kind === 'provider' ? a.summary_time ?? '' : undefined,
});

/**
 * Creates an account and its profile row. Without passwordHash it starts
 * pending with a sign-in code (created by someone else); with one it is active
 * at once (signed up in the app). Must run inside a transaction together with
 * whatever else the caller creates (e.g. the link).
 */
function createAccount(db, { username, kind, createdBy = null, isAdmin = false, profile = {}, email = null, passwordHash = null, lang = 'tr' }) {
  const id = crypto.randomUUID();
  const created = nowIso();
  if (passwordHash) {
    db.prepare(
      `INSERT INTO accounts (id, username, kind, is_admin, status, password_hash, email, created_by, lang, created_at, activated_at)
       VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?)`
    ).run(id, username, kind, isAdmin ? 1 : 0, passwordHash, email, createdBy, lang, created, created);
  } else {
    db.prepare(
      `INSERT INTO accounts (id, username, kind, is_admin, status, activation_code, activation_expires_at, email, created_by, lang, created_at)
       VALUES (?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?)`
    ).run(id, username, kind, isAdmin ? 1 : 0, newCode(), now() + ACTIVATION_DAYS() * 86400, email, createdBy, lang, created);
  }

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
  clearSecondFactor(db, accountId); // a new sign-in code also helps an admin who lost the phone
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
function issueLogin(req, res, account, { platform, device, mfa = false } = {}) {
  const db = getDb();
  const sid = crypto.randomUUID();
  const t = now();
  db.prepare('INSERT INTO sessions (id, account_id, platform, device, created_at, last_seen_at, mfa) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    sid,
    account.id,
    typeof platform === 'string' ? platform.slice(0, 40) : 'web',
    describeDevice(req, device),
    t,
    t,
    mfa ? 1 : 0
  );
  const lifetime = Math.min(SESSION_DAYS(), MAX_COOKIE_DAYS) * 86400;
  const token = signToken(account, sid, lifetime);
  res.cookie(COOKIE, token, cookieOptions(lifetime * 1000));
  return { sid, token, mfa: mfa ? 1 : 0 };
}

function clearCookie(res) {
  const { maxAge, ...opts } = cookieOptions(0); // eslint-disable-line no-unused-vars
  res.clearCookie(COOKIE, opts);
}

function revokeSession(db, sid) {
  db.prepare('UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(now(), sid);
  db.prepare('DELETE FROM push_subscriptions WHERE session_id = ?').run(sid);
  db.prepare('DELETE FROM device_tokens WHERE session_id = ?').run(sid);
  db.prepare('DELETE FROM push_tokens WHERE session_id = ?').run(sid);
}

function revokeAllSessions(db, accountId) {
  const t = now();
  db.prepare('UPDATE sessions SET revoked_at = ? WHERE account_id = ? AND revoked_at IS NULL').run(t, accountId);
  db.prepare('UPDATE accounts SET tokens_valid_after = ? WHERE id = ?').run(t, accountId);
  db.prepare('DELETE FROM push_subscriptions WHERE account_id = ?').run(accountId);
  db.prepare('DELETE FROM device_tokens WHERE account_id = ?').run(accountId);
  db.prepare('DELETE FROM push_tokens WHERE account_id = ?').run(accountId);
}

// ---- join links (a provider's link / QR that clients open to connect) ------------------

const joinUrl = (token) => `${PUBLIC_URL()}/j/${token}`;
const newJoinToken = () => crypto.randomBytes(8).toString('base64url');

/** The provider's current join token, created on first use. */
function joinTokenOf(db, accountId) {
  const a = db.prepare('SELECT join_token FROM accounts WHERE id = ?').get(accountId);
  if (a?.join_token) return a.join_token;
  return renewJoinToken(db, accountId);
}

/** A new token: the old link and QR stop working. */
function renewJoinToken(db, accountId) {
  const token = newJoinToken();
  db.prepare('UPDATE accounts SET join_token = ? WHERE id = ?').run(token, accountId);
  return token;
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
  normEmail,
  validEmail,
  isTrusted,
  adminState,
  adminPowers,
  uniqueUsername,
  joinUrl,
  joinTokenOf,
  renewJoinToken,
  PUBLIC_URL,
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
