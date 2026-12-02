// A client answering a provider's request to add them, or connecting to a
// provider through the provider's link / QR.

const express = require('express');
const { getDb, nextSeq, nowIso } = require('../db');
const { runServerWrite } = require('../sync/engine');
const { fanout } = require('../lib/fanout');
const { clientName } = require('../lib/names');
const { audit, ipOf } = require('../lib/audit');
const A = require('../lib/accounts');
const { insertLink, revealLinked } = require('../lib/links');

const router = express.Router();

function pendingLink(req, res) {
  const link = getDb().prepare('SELECT * FROM links WHERE id = ? AND client_id = ?').get(req.params.id, req.user.id);
  if (!link || link.status !== 'pending') {
    res.status(404).json({ error: 'This request is no longer waiting for an answer.', code: 'not_pending' });
    return null;
  }
  return link;
}

router.post('/links/:id/accept', (req, res) => {
  const link = pendingLink(req, res);
  if (!link) return;
  const { effects } = runServerWrite(req.user, (ctx) => {
    const { db } = ctx;
    db.prepare("UPDATE links SET status = 'active', responded_at = ?, seq = ? WHERE id = ?").run(nowIso(), nextSeq(), link.id);
    revealLinked(ctx, link.provider_id, link.client_id);
    ctx.notify(link.provider_id, 'link_accepted', { client_id: link.client_id, client_name: clientName(db, link.client_id) });
    markRequestRead(db, link);
    audit(db, { actor: req.user, action: 'link_accepted', clientId: link.client_id, target: `account:${link.provider_id}`, ip: ctx.ip });
  }, { ip: ipOf(req) });
  fanout(effects);
  res.json({ ok: true });
});

router.post('/links/:id/decline', (req, res) => {
  const link = pendingLink(req, res);
  if (!link) return;
  const { effects } = runServerWrite(req.user, (ctx) => {
    const { db } = ctx;
    db.prepare("UPDATE links SET status = 'declined', responded_at = ?, seq = ? WHERE id = ?").run(nowIso(), nextSeq(), link.id);
    ctx.affect([link.provider_id, link.client_id]);
    // The provider doesn't see the client's profile, so only the username is known to them.
    ctx.notify(link.provider_id, 'link_declined', { client_id: link.client_id, client_name: link.client_username });
    markRequestRead(db, link);
    audit(db, { actor: req.user, action: 'link_declined', clientId: link.client_id, target: `account:${link.provider_id}`, ip: ctx.ip });
  }, { ip: ipOf(req) });
  fanout(effects);
  res.json({ ok: true });
});

/** Connect to a provider through their link / QR code (no approval needed: they shared it). */
router.post('/join', (req, res) => {
  if (!A.isTrusted(req.account)) return res.status(403).json({ error: 'Confirm your email address first.', code: 'verify_email' });
  const token = typeof req.body?.token === 'string' ? req.body.token.trim().slice(0, 64) : '';
  const db = getDb();
  const provider = token ? db.prepare("SELECT * FROM accounts WHERE join_token = ? AND kind = 'provider' AND status = 'active'").get(token) : null;
  if (!provider || !A.isTrusted(provider)) return res.status(404).json({ error: 'This link is no longer valid.', code: 'invalid_link' });
  const existing = db.prepare('SELECT * FROM links WHERE provider_id = ? AND client_id = ? AND is_deleted = 0').get(provider.id, req.user.id);
  if (existing?.status === 'active') return res.json({ ok: true, already: true, provider_id: provider.id });
  // Blocked by the business: answered like any dead link.
  if (existing?.blocked_by === 'provider') return res.status(404).json({ error: 'This link is no longer valid.', code: 'invalid_link' });

  const { effects } = runServerWrite(
    req.user,
    (ctx) => {
      if (existing) {
        ctx.db
          .prepare("UPDATE links SET status = 'active', ended_by = '', blocked_by = '', via_link = 1, responded_at = ?, seq = ? WHERE id = ?")
          .run(nowIso(), nextSeq(), existing.id);
        markRequestRead(ctx.db, existing);
      } else {
        insertLink(ctx.db, {
          providerId: provider.id,
          clientId: req.user.id,
          status: 'active',
          username: req.user.username,
          activated: true,
          createdByProvider: false,
          viaLink: true,
        });
      }
      revealLinked(ctx, provider.id, req.user.id);
      ctx.notify(provider.id, 'client_joined', { client_id: req.user.id, client_name: clientName(ctx.db, req.user.id) });
      audit(ctx.db, { actor: req.user, action: 'joined_via_link', clientId: req.user.id, target: `account:${provider.id}`, ip: ctx.ip });
    },
    { ip: ipOf(req) }
  );
  fanout(effects);
  res.json({ ok: true, provider_id: provider.id });
});

function markRequestRead(db, link) {
  db.prepare("UPDATE notifications SET read_at = ?, seq = ? WHERE recipient_id = ? AND kind = 'link_request' AND read_at = '' AND params LIKE ?").run(
    nowIso(),
    nextSeq(),
    link.client_id,
    `%"link_id":"${link.id}"%`
  );
}

module.exports = router;
