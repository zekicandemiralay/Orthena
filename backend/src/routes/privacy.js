// KVKK for clients: the notice and consent, withdrawing it, a deletion
// request, downloading one's data, and seeing who accessed one's records.

const express = require('express');
const crypto = require('crypto');
const { getDb, nowIso } = require('../db');
const { requireAuth, requireClient } = require('../middleware/auth');
const P = require('../lib/privacy');
const { audit, auditReq, describe, ipOf } = require('../lib/audit');
const { runServerWrite, pull } = require('../sync/engine');
const { fanout } = require('../lib/fanout');
const { clientName } = require('../lib/names');
const A = require('../lib/accounts');

const router = express.Router();
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** Public: anyone may read the notice (e.g. from the sign-in screen). */
router.get('/texts', (_req, res) => {
  res.json(P.textsOf(P.loadSettings(getDb())));
});

/** The texts plus this account's consent state (clients). */
router.get('/', requireAuth, (req, res) => {
  const db = getDb();
  const texts = P.textsOf(P.loadSettings(db));
  res.json({ ...texts, status: req.user.kind === 'client' ? P.statusOf(db, req.user.id, texts.version) : null });
});

router.post('/consent', requireClient, (req, res) => {
  const db = getDb();
  const version = P.versionOf(P.loadSettings(db));
  if (Number(req.body?.version) !== version) {
    return res.status(409).json({ error: 'The texts changed; read them again.', code: 'version_changed', version });
  }
  db.transaction(() => {
    P.recordConsent(db, req.user.id, version, { ip: ipOf(req), device: String(req.get('user-agent') || '').slice(0, 200) });
    auditReq(req, 'consent_given', { db, clientId: req.user.id, details: { version } });
  })();
  res.json({ status: P.statusOf(db, req.user.id, version) });
});

function notifyAdmins(ctx, kind, params) {
  const admins = ctx.db.prepare("SELECT id FROM accounts WHERE kind = 'provider' AND is_admin = 1 AND status = 'active'").all();
  for (const a of admins) ctx.notify(a.id, kind, params, 'high');
}

router.post('/withdraw', requireClient, (req, res) => {
  const { effects } = runServerWrite(
    req.user,
    (ctx) => {
      P.withdrawConsent(ctx.db, req.user.id);
      audit(ctx.db, { actor: req.user, action: 'consent_withdrawn', clientId: req.user.id, ip: ctx.ip });
      notifyAdmins(ctx, 'consent_withdrawn', { client_id: req.user.id, client_name: clientName(ctx.db, req.user.id), username: req.user.username });
    },
    { ip: ipOf(req) }
  );
  fanout(effects);
  const db = getDb();
  res.json({ status: P.statusOf(db, req.user.id, P.versionOf(P.loadSettings(db))) });
});

/**
 * Deletion can't simply happen at the press of a button: medical records have
 * legal retention periods. The request goes to the venue's admins, who
 * answer it (and the request itself is on record).
 */
router.post('/deletion-request', requireClient, (req, res) => {
  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 1000) : '';
  const { effects } = runServerWrite(
    req.user,
    (ctx) => {
      audit(ctx.db, { actor: req.user, action: 'deletion_request', clientId: req.user.id, details: { note }, ip: ctx.ip });
      notifyAdmins(ctx, 'deletion_request', { client_id: req.user.id, client_name: clientName(ctx.db, req.user.id), username: req.user.username, excerpt: note });
    },
    { ip: ipOf(req) }
  );
  fanout(effects);
  res.json({ ok: true });
});

/**
 * A one-time link (5 minutes) to download one's data. A link rather than a
 * response body so it also works from the Android app: it opens in the
 * phone's browser, which saves the file.
 */
router.post('/export-link', requireClient, (req, res) => {
  const token = crypto.randomBytes(24).toString('base64url');
  getDb().prepare('INSERT INTO export_tokens (token_hash, account_id, expires_at) VALUES (?, ?, ?)').run(sha256(token), req.user.id, A.now() + 300);
  res.json({ path: `/api/privacy/export?token=${token}` });
});

router.get('/export', (req, res) => {
  const db = getDb();
  const hash = sha256(String(req.query.token || ''));
  const row = db.prepare('SELECT * FROM export_tokens WHERE token_hash = ?').get(hash);
  db.prepare('DELETE FROM export_tokens WHERE token_hash = ?').run(hash);
  if (!row || row.expires_at < A.now()) return res.status(410).type('text/plain').send('This download link has expired. Create a new one in the app.');
  const account = db.prepare("SELECT * FROM accounts WHERE id = ? AND kind = 'client'").get(row.account_id);
  if (!account) return res.status(404).type('text/plain').send('Not found');

  // Everything this client's own app can see, exactly as sync would send it.
  const user = { id: account.id, kind: 'client' };
  const data = {};
  for (let since = 0, guard = 0; guard < 1000; guard++) {
    const page = pull(user, since);
    for (const [table, rows] of Object.entries(page.rows)) {
      data[table] ??= [];
      for (const r of rows) if (!r.is_deleted) data[table].push(Object.fromEntries(Object.entries(r).filter(([k]) => !['seq', 'fts'].includes(k))));
    }
    since = page.cursor;
    if (!page.hasMore) break;
  }
  const consents = db.prepare('SELECT kind, version, given_at, withdrawn_at FROM consents WHERE account_id = ? ORDER BY id').all(account.id);
  const access = describe(db, db.prepare('SELECT * FROM audit_log WHERE client_id = ? ORDER BY id').all(account.id)).map((e) => ({
    at: e.at,
    action: e.action,
    by: e.actor ? `${e.actor.name} (@${e.actor.username})` : null,
    target: e.target,
    details: e.details,
  }));
  audit(db, { actor: user, action: 'data_export', clientId: account.id, ip: ipOf(req) });

  const body = {
    exported_at: nowIso(),
    app: 'Orthena',
    account: { username: account.username, created_at: account.created_at, activated_at: account.activated_at },
    consents,
    data,
    access_log: access,
  };
  res.set('Content-Disposition', `attachment; filename="orthena-${account.username}-${nowIso().slice(0, 10)}.json"`);
  res.type('application/json').send(JSON.stringify(body, null, 2));
});

/** Who opened or changed this client's records (other people's actions; newest first). */
router.get('/access-log', requireClient, (req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT * FROM audit_log WHERE client_id = ? AND (actor_id IS NULL OR actor_id != ?)
         AND action IN ('record_view', 'record_change', 'password_reset')
       ORDER BY id DESC LIMIT 300`
    )
    .all(req.user.id, req.user.id);
  res.json(describe(db, rows).map(({ ip, ...e }) => e)); // eslint-disable-line no-unused-vars
});

module.exports = router;
