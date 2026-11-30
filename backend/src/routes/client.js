// A client answering a provider's request to add them.

const express = require('express');
const { getDb, nextSeq, nowIso } = require('../db');
const { runServerWrite } = require('../sync/engine');
const { fanout } = require('../lib/fanout');
const { clientName } = require('../lib/names');
const { audit, ipOf } = require('../lib/audit');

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
    // Rows that only now become visible to the other side, but may be older
    // than that side's sync cursor: re-send them.
    ctx.touch('client_profiles', 'id = ?', [link.client_id]);
    ctx.touch('provider_profiles', 'id = ?', [link.provider_id]);
    ctx.touch('venues', 'provider_id = ?', [link.provider_id]);
    for (const t of ['appointments', 'appointment_notes', 'client_notes', 'plans', 'plan_items', 'payment_plans', 'payments']) {
      ctx.touch(t, 'provider_id = ? AND client_id = ?', [link.provider_id, link.client_id]);
    }
    ctx.affect([link.provider_id, link.client_id]);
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

function markRequestRead(db, link) {
  db.prepare("UPDATE notifications SET read_at = ?, seq = ? WHERE recipient_id = ? AND kind = 'link_request' AND read_at = '' AND params LIKE ?").run(
    nowIso(),
    nextSeq(),
    link.client_id,
    `%"link_id":"${link.id}"%`
  );
}

module.exports = router;
