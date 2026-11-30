const { COOKIE, verifyToken, renewIfStale, clearCookie } = require('../lib/accounts');

// Every error carries a `code`: the app shows its own (Turkish/English) text
// for it; the English `error` is for logs and API users only.

function readToken(req) {
  if (req.cookies?.[COOKIE]) return { token: req.cookies[COOKIE], via: 'cookie' };
  const m = (req.get('authorization') || '').match(/^Bearer\s+(.+)$/i);
  if (m) return { token: m[1].trim(), via: 'bearer' };
  return null;
}

function requireAuth(req, res, next) {
  const found = readToken(req);
  if (!found) return res.status(401).json({ error: 'Not authenticated', code: 'unauthenticated' });
  const v = verifyToken(found.token);
  if (v.error) {
    if (found.via === 'cookie') clearCookie(res);
    return res.status(401).json({ error: v.error, code: 'unauthenticated' });
  }
  req.account = v.account;
  req.session = v.session;
  req.user = { id: v.account.id, kind: v.account.kind, is_admin: !!v.account.is_admin, username: v.account.username };
  if (found.via === 'cookie') renewIfStale(res, v.account, v.claims);
  next();
}

const requireKind = (kind) => (req, res, next) =>
  requireAuth(req, res, () => (req.user.kind === kind ? next() : res.status(403).json({ error: `Only for ${kind}s`, code: 'forbidden' })));

const requireProvider = requireKind('provider');
const requireClient = requireKind('client');

function requireAdmin(req, res, next) {
  requireProvider(req, res, () => (req.user.is_admin ? next() : res.status(403).json({ error: 'Admin only', code: 'admin_only' })));
}

/**
 * KVKK: records are only served once the account has acknowledged the current
 * privacy notice (and, providers, the provider terms). The app then shows the
 * screen with the texts.
 */
function requireConsent(req, res, next) {
  if (!req.user) return next();
  // Required lazily: lib/privacy needs the database module to be initialised.
  const { getDb } = require('../db');
  const P = require('../lib/privacy');
  const db = getDb();
  const status = P.statusOf(db, req.user.id, P.versionOf(P.loadSettings(db)), req.user.kind);
  if (!status.current) return res.status(403).json({ error: 'Consent required', code: 'consent_required' });
  next();
}

module.exports = { requireAuth, requireProvider, requireClient, requireAdmin, requireConsent };
