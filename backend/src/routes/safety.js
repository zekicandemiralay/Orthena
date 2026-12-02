// Ending a connection (either side, optionally blocking) and reporting someone.
// Both stores require this where people share content with each other.
//
// Ending: the client's devices drop the business's records (lib/sync.js on the
// client); the business keeps its own history. Nothing is cancelled silently:
// the other side is told how many appointments are still ahead. Reconnecting
// needs the client again (accepting a new request, or opening the business's
// link); a block stops the blocked side from starting that.

const express = require('express');
const crypto = require('crypto');
const { getDb, nextSeq, nowIso } = require('../db');
const { runServerWrite } = require('../sync/engine');
const { fanout } = require('../lib/fanout');
const { clientName, providerName } = require('../lib/names');
const { audit, ipOf } = require('../lib/audit');
const { sendMail } = require('../lib/mailer');
const P = require('../lib/privacy');

const router = express.Router();

const REPORTS_PER_DAY = 5;

/** The caller's own side of a connection, or null (answered 404). */
function ownLink(req, res, linkId) {
  const column = req.user.kind === 'client' ? 'client_id' : 'provider_id';
  const link = getDb().prepare(`SELECT * FROM links WHERE id = ? AND ${column} = ? AND is_deleted = 0`).get(String(linkId || ''), req.user.id);
  if (!link) {
    res.status(404).json({ error: 'Connection not found', code: 'not_found' });
    return null;
  }
  return link;
}

router.post('/links/:id/end', (req, res) => {
  const link = ownLink(req, res, req.params.id);
  if (!link) return;
  const side = req.user.kind;
  const block = !!req.body?.block;
  // A client may also refuse-and-block a request that is still waiting.
  const wasActive = link.status === 'active';
  if (!wasActive && !(side === 'client' && link.status === 'pending' && block)) {
    return res.status(409).json({ error: 'This connection has already ended.', code: 'not_connected' });
  }

  const { effects } = runServerWrite(
    req.user,
    (ctx) => {
      const { db } = ctx;
      db.prepare("UPDATE links SET status = 'ended', ended_by = ?, blocked_by = ?, provider_archived = 0, responded_at = ?, seq = ? WHERE id = ?").run(
        side,
        block ? side : '',
        nowIso(),
        nextSeq(),
        link.id
      );
      ctx.affect([link.provider_id, link.client_id]);
      db.prepare("UPDATE notifications SET read_at = ?, seq = ? WHERE recipient_id = ? AND kind = 'link_request' AND read_at = '' AND params LIKE ?").run(
        nowIso(),
        nextSeq(),
        link.client_id,
        `%"link_id":"${link.id}"%`
      );
      if (wasActive) {
        const upcoming = db
          .prepare("SELECT COUNT(*) AS c FROM appointments WHERE provider_id = ? AND client_id = ? AND status = 'scheduled' AND is_deleted = 0 AND start > ?")
          .get(link.provider_id, link.client_id, nowIso()).c;
        const params = { provider_id: link.provider_id, client_id: link.client_id, upcoming };
        if (side === 'client') ctx.notify(link.provider_id, 'client_left', { ...params, client_name: clientName(db, link.client_id) }, 'high');
        else ctx.notify(link.client_id, 'provider_removed', { ...params, provider_name: providerName(db, link.provider_id) }, 'high');
      }
      audit(db, {
        actor: req.user,
        action: block ? 'link_blocked' : 'link_ended',
        clientId: link.client_id,
        target: `account:${side === 'client' ? link.provider_id : link.client_id}`,
        ip: ctx.ip,
      });
    },
    { ip: ipOf(req) }
  );
  fanout(effects);
  res.json({ ok: true });
});

router.post('/reports', (req, res) => {
  const link = ownLink(req, res, req.body?.link_id);
  if (!link) return;
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 2000) : '';
  if (reason.length < 3) return res.status(400).json({ error: 'Say what happened.', code: 'report_reason' });
  const db = getDb();
  const dayAgo = new Date(Date.now() - 86400000).toISOString();
  if (db.prepare('SELECT COUNT(*) AS c FROM reports WHERE reporter_id = ? AND created_at > ?').get(req.user.id, dayAgo).c >= REPORTS_PER_DAY) {
    return res.status(429).json({ error: 'Too many reports today.', code: 'too_many_reports' });
  }
  const reportedId = req.user.kind === 'client' ? link.provider_id : link.client_id;

  const { effects } = runServerWrite(
    req.user,
    (ctx) => {
      ctx.db
        .prepare('INSERT INTO reports (id, created_at, reporter_id, reported_id, reason) VALUES (?, ?, ?, ?, ?)')
        .run(crypto.randomUUID(), nowIso(), req.user.id, reportedId, reason);
      for (const admin of ctx.db.prepare("SELECT id FROM accounts WHERE is_admin = 1 AND status = 'active'").all()) {
        ctx.notify(admin.id, 'report_new', {}, 'high');
      }
      audit(ctx.db, { actor: req.user, action: 'report_sent', clientId: link.client_id, target: `account:${reportedId}`, ip: ctx.ip });
    },
    { ip: ipOf(req) }
  );
  fanout(effects);

  // Also by email to the operator, so a report is seen even without opening the app. (Never fails the request.)
  const to = P.loadSettings(db).controller.email || String(process.env.SUPPORT_EMAIL || '').trim();
  if (to) {
    const who = (id) => db.prepare('SELECT username, kind FROM accounts WHERE id = ?').get(id);
    const from = who(req.user.id);
    const about = who(reportedId);
    sendMail({
      to,
      subject: 'Orthena: yeni şikayet',
      text: `Yeni bir şikayet var.\n\nŞikayet eden: ${from.username} (${from.kind})\nŞikayet edilen: ${about.username} (${about.kind})\n\n${reason}\n\nİncelemek için: Orthena Pro → Ayarlar → Yönetim → Şikayetler.`,
    });
  }
  res.status(201).json({ ok: true });
});

module.exports = router;
