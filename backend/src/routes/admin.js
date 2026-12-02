// Admin providers: provider accounts, client password resets, the audit log and
// the KVKK texts. The first admin comes from ADMIN_USERNAME / ADMIN_PASSWORD
// (see index.js).

const express = require('express');
const { getDb } = require('../db');
const P = require('../lib/privacy');
const { audit, describe: describeAudit, ipOf } = require('../lib/audit');
const { clientName } = require('../lib/names');
const A = require('../lib/accounts');
const { runServerWrite } = require('../sync/engine');
const { fanout } = require('../lib/fanout');
const { providerName } = require('../lib/names');
const hub = require('../lib/hub');

const router = express.Router();
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function describe(db, a) {
  const clients = db.prepare("SELECT COUNT(*) AS c FROM links WHERE provider_id = ? AND status = 'active'").get(a.id).c;
  const lastSeen = db.prepare('SELECT MAX(last_seen_at) AS m FROM sessions WHERE account_id = ?').get(a.id).m;
  return {
    id: a.id,
    username: a.username,
    name: providerName(db, a.id),
    is_admin: !!a.is_admin,
    status: a.status,
    has_password: !!a.password_hash,
    created_at: a.created_at,
    activated_at: a.activated_at,
    last_seen_at: lastSeen ? new Date(lastSeen * 1000).toISOString() : null,
    clients,
    activation: A.activationInfo(a),
  };
}

const adminCount = (db) => db.prepare("SELECT COUNT(*) AS c FROM accounts WHERE kind = 'provider' AND is_admin = 1 AND status != 'disabled'").get().c;

router.get('/providers', (_req, res) => {
  const db = getDb();
  const list = db.prepare("SELECT * FROM accounts WHERE kind = 'provider' ORDER BY created_at").all();
  res.json(list.map((a) => describe(db, a)));
});

router.post('/providers', (req, res) => {
  const username = A.normUsername(req.body?.username);
  if (!A.validUsername(username)) {
    return res.status(400).json({ error: 'Usernames are 3–32 characters: a–z, 0–9, dot, dash or underscore.', code: 'invalid_username' });
  }
  const db = getDb();
  if (db.prepare('SELECT 1 FROM accounts WHERE username = ?').get(username)) return res.status(409).json({ error: 'This username is taken.', code: 'taken' });
  const { result, effects } = runServerWrite(
    req.user,
    (ctx) => {
      const a = A.createAccount(ctx.db, {
        username,
        kind: 'provider',
        createdBy: req.user.id,
        isAdmin: !!req.body?.is_admin,
        profile: { first_name: str(req.body?.first_name, 80), last_name: str(req.body?.last_name, 80), business_name: str(req.body?.business_name, 120) },
      });
      audit(ctx.db, { actor: req.user, action: 'provider_created', target: `account:${a.id}`, details: { is_admin: !!req.body?.is_admin }, ip: ctx.ip });
      return a;
    },
    { ip: ipOf(req) }
  );
  fanout(effects);
  res.status(201).json(describe(db, result));
});

router.post('/providers/:id/activation', (req, res) => {
  const db = getDb();
  const a = db.prepare("SELECT * FROM accounts WHERE id = ? AND kind = 'provider'").get(req.params.id);
  if (!a) return res.status(404).json({ error: 'Provider not found', code: 'not_found' });
  if (a.id === req.user.id) return res.status(400).json({ error: 'Change your own password in Settings.', code: 'own_account' });
  if (a.status === 'disabled') return res.status(409).json({ error: 'Enable the account first.', code: 'disabled' });
  const fresh = db.transaction(() => {
    const f = A.resetActivation(db, a.id);
    audit(db, { actor: req.user, action: a.activated_at ? 'password_reset' : 'code_renewed', target: `account:${a.id}`, ip: ipOf(req) });
    return f;
  })();
  hub.disconnect(a.id);
  res.json(describe(db, fresh));
});

router.patch('/providers/:id', (req, res) => {
  const db = getDb();
  const a = db.prepare("SELECT * FROM accounts WHERE id = ? AND kind = 'provider'").get(req.params.id);
  if (!a) return res.status(404).json({ error: 'Provider not found', code: 'not_found' });
  const { status, is_admin: isAdmin } = req.body || {};
  const log = (action) => audit(db, { actor: req.user, action, target: `account:${a.id}`, ip: ipOf(req) });

  if (status !== undefined) {
    if (!['active', 'disabled'].includes(status)) return res.status(400).json({ error: 'Invalid status', code: 'invalid' });
    if (a.id === req.user.id) return res.status(400).json({ error: "You can't disable your own account.", code: 'own_account' });
    if (status === 'disabled' && a.status !== 'disabled') {
      if (a.is_admin && adminCount(db) <= 1) return res.status(400).json({ error: "Can't disable the last admin.", code: 'last_admin' });
      db.prepare("UPDATE accounts SET status = 'disabled' WHERE id = ?").run(a.id);
      A.revokeAllSessions(db, a.id);
      hub.disconnect(a.id);
      log('account_disabled');
    } else if (status === 'active' && a.status === 'disabled') {
      db.prepare('UPDATE accounts SET status = ? WHERE id = ?').run(a.password_hash ? 'active' : 'pending', a.id);
      log('account_enabled');
    }
  }
  if (isAdmin !== undefined && !!isAdmin !== !!a.is_admin) {
    if (!isAdmin && adminCount(db) <= 1) return res.status(400).json({ error: "Can't remove the last admin.", code: 'last_admin' });
    db.prepare('UPDATE accounts SET is_admin = ? WHERE id = ?').run(isAdmin ? 1 : 0, a.id);
    log(isAdmin ? 'admin_granted' : 'admin_revoked');
  }
  res.json(describe(db, db.prepare('SELECT * FROM accounts WHERE id = ?').get(a.id)));
});

// ---- clients: find one and reset a forgotten password ---------------------------------

function describeClient(db, a, version) {
  const providers = db
    .prepare("SELECT provider_id FROM links WHERE client_id = ? AND status = 'active' AND is_deleted = 0")
    .all(a.id)
    .map((l) => providerName(db, l.provider_id));
  const lastSeen = db.prepare('SELECT MAX(last_seen_at) AS m FROM sessions WHERE account_id = ?').get(a.id).m;
  const consent = P.statusOf(db, a.id, version, 'client');
  return {
    id: a.id,
    username: a.username,
    name: clientName(db, a.id),
    status: a.status,
    created_at: a.created_at,
    activated_at: a.activated_at,
    created_by: a.created_by ? providerName(db, a.created_by) : null,
    last_seen_at: lastSeen ? new Date(lastSeen * 1000).toISOString() : null,
    providers,
    consent: { current: consent.current, given_at: consent.given_at },
    email: a.email || null,
    email_verified: !!a.email_verified_at,
    activation: A.activationInfo(a),
  };
}

/** Search by username or name (2+ characters; otherwise the newest), no medical data. */
router.get('/clients', (req, res) => {
  const db = getDb();
  const q = String(req.query.q || '').trim().toLowerCase().slice(0, 60);
  const version = P.versionOf(P.loadSettings(db));
  let rows;
  if (q.length < 2) {
    rows = db.prepare("SELECT * FROM accounts WHERE kind = 'client' ORDER BY created_at DESC LIMIT 30").all();
  } else {
    const like = `%${q.replace(/[%_!]/g, (c) => `!${c}`)}%`;
    rows = db
      .prepare(
        `SELECT a.* FROM accounts a LEFT JOIN client_profiles p ON p.id = a.id
         WHERE a.kind = 'client' AND (a.username LIKE ? ESCAPE '!'
           OR lower(COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, '')) LIKE ? ESCAPE '!')
         ORDER BY a.created_at DESC LIMIT 50`
      )
      .all(like, like);
  }
  res.json(rows.map((a) => describeClient(db, a, version)));
});

/** A new code for a client: their password reset (they're signed out everywhere). */
router.post('/clients/:id/activation', (req, res) => {
  const db = getDb();
  const a = db.prepare("SELECT * FROM accounts WHERE id = ? AND kind = 'client'").get(req.params.id);
  if (!a) return res.status(404).json({ error: 'Client not found', code: 'not_found' });
  if (a.status === 'disabled') return res.status(409).json({ error: 'This account is disabled.', code: 'disabled' });
  const fresh = db.transaction(() => {
    const f = A.resetActivation(db, a.id);
    audit(db, { actor: req.user, action: a.activated_at ? 'password_reset' : 'code_renewed', clientId: a.id, ip: ipOf(req) });
    return f;
  })();
  hub.disconnect(a.id);
  res.json(describeClient(db, fresh, P.versionOf(P.loadSettings(db))));
});

// ---- audit log ---------------------------------------------------------------------------

/** Newest first, 100 per page (`before` = the last id of the previous page). */
// ---- reports and blocking an account ---------------------------------------------------

router.get('/reports', (_req, res) => {
  const db = getDb();
  const who = (id) => {
    const a = db.prepare('SELECT id, username, kind, status FROM accounts WHERE id = ?').get(id);
    if (!a) return null;
    return { ...a, name: a.kind === 'provider' ? providerName(db, a.id) : clientName(db, a.id) };
  };
  const list = db.prepare('SELECT * FROM reports ORDER BY closed_at IS NOT NULL, created_at DESC LIMIT 200').all();
  res.json(list.map((r) => ({ id: r.id, created_at: r.created_at, closed_at: r.closed_at, reason: r.reason, reporter: who(r.reporter_id), reported: who(r.reported_id) })));
});

router.post('/reports/:id/close', (req, res) => {
  const db = getDb();
  const r = db.prepare('UPDATE reports SET closed_at = ? WHERE id = ? AND closed_at IS NULL').run(new Date().toISOString(), req.params.id);
  if (!r.changes) return res.status(404).json({ error: 'Report not found', code: 'not_found' });
  audit(db, { actor: req.user, action: 'report_closed', ip: ipOf(req) });
  res.json({ ok: true });
});

/** Disable (or re-enable) a client account; providers are handled by PATCH /providers/:id. */
router.patch('/clients/:id', (req, res) => {
  const db = getDb();
  const a = db.prepare("SELECT * FROM accounts WHERE id = ? AND kind = 'client' AND status != 'deleted'").get(req.params.id);
  if (!a) return res.status(404).json({ error: 'Client not found', code: 'not_found' });
  const status = req.body?.status;
  if (!['active', 'disabled'].includes(status)) return res.status(400).json({ error: 'Invalid status', code: 'invalid' });
  if (status === 'disabled' && a.status !== 'disabled') {
    db.prepare("UPDATE accounts SET status = 'disabled' WHERE id = ?").run(a.id);
    A.revokeAllSessions(db, a.id);
    hub.disconnect(a.id);
    audit(db, { actor: req.user, action: 'account_disabled', clientId: a.id, target: `account:${a.id}`, ip: ipOf(req) });
  } else if (status === 'active' && a.status === 'disabled') {
    db.prepare('UPDATE accounts SET status = ? WHERE id = ?').run(a.password_hash ? 'active' : 'pending', a.id);
    audit(db, { actor: req.user, action: 'account_enabled', clientId: a.id, target: `account:${a.id}`, ip: ipOf(req) });
  }
  res.json({ ok: true });
});

router.get('/audit', (req, res) => {
  const db = getDb();
  const where = [];
  const params = [];
  for (const [q, col] of [['client', 'client_id'], ['actor', 'actor_id'], ['action', 'action']]) {
    if (typeof req.query[q] === 'string' && req.query[q]) {
      where.push(`${col} = ?`);
      params.push(req.query[q].slice(0, 80));
    }
  }
  const before = Number(req.query.before);
  if (Number.isFinite(before) && before > 0) {
    where.push('id < ?');
    params.push(before);
  }
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));
  const rows = db.prepare(`SELECT * FROM audit_log ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT ?`).all(...params, limit);
  res.json({ entries: describeAudit(db, rows), more: rows.length === limit });
});

// ---- KVKK: the data controller and the texts clients consent to --------------------------

router.get('/privacy', (_req, res) => {
  const s = P.loadSettings(getDb());
  res.json({ settings: s, texts: P.textsOf(s) });
});

router.put('/privacy', (req, res) => {
  const db = getDb();
  const before = P.loadSettings(db);
  const s = db.transaction(() => {
    const next = P.saveSettings(db, req.body || {});
    if (next.revision !== before.revision) audit(db, { actor: req.user, action: 'privacy_settings', details: { version: P.versionOf(next) }, ip: ipOf(req) });
    return next;
  })();
  res.json({ settings: s, texts: P.textsOf(s) });
});

module.exports = router;
