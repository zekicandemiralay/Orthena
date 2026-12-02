// Provider actions that need the server's say-so (they can't be queued offline):
// creating client accounts, sign-in codes, link requests, and the provider's
// join link / QR that clients open to connect.

const express = require('express');
const { getDb, nextSeq, nowIso } = require('../db');
const A = require('../lib/accounts');
const { runServerWrite, outRow } = require('../sync/engine');
const { activeLink } = require('../sync/tables');
const { validId } = require('../sync/fields');
const { fanout } = require('../lib/fanout');
const { providerName } = require('../lib/names');
const hub = require('../lib/hub');
const { audit, ipOf } = require('../lib/audit');
const { insertLink } = require('../lib/links');
const { createLimiter } = require('../lib/rateLimit');

const router = express.Router();

/** Self-signed-up providers confirm their email before they can add anyone. */
function trusted(req, res) {
  if (A.isTrusted(req.account)) return true;
  res.status(403).json({ error: 'Confirm your email address first.', code: 'verify_email' });
  return false;
}

const CLIENTS_PER_DAY = () => Number(process.env.CLIENTS_PER_DAY || 100);
const LINK_REQUESTS_PER_DAY = () => Number(process.env.LINK_REQUESTS_PER_DAY || 30);

// Asking "is there an account with this username?" again and again.
const lookups = createLimiter({ windowMs: 10 * 60 * 1000, limit: 120 });
const slowDown = (res) => res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.', code: 'rate_limited' });

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

router.get('/username', (req, res) => {
  if (lookups.blocked(req.user.id)) return slowDown(res);
  lookups.fail(req.user.id);
  const username = A.normUsername(req.query.u);
  const valid = A.validUsername(username);
  const taken = valid && !!getDb().prepare('SELECT 1 FROM accounts WHERE username = ?').get(username);
  res.json({ username, valid, available: valid && !taken });
});

/** Create a client account; it starts waiting for its first sign-in. */
router.post('/clients', (req, res) => {
  if (!trusted(req, res)) return;
  const dayAgo = new Date(Date.now() - 86400000).toISOString();
  const today = getDb().prepare('SELECT COUNT(*) AS c FROM accounts WHERE created_by = ? AND created_at > ?').get(req.user.id, dayAgo).c;
  if (today >= CLIENTS_PER_DAY()) return res.status(429).json({ error: 'Daily limit of new clients reached.', code: 'daily_limit' });
  const username = A.normUsername(req.body?.username);
  if (!A.validUsername(username)) {
    return res.status(400).json({ error: 'Usernames are 3–32 characters: a–z, 0–9, dot, dash or underscore.', code: 'invalid_username' });
  }
  const venueId = validId(req.body?.venue_id) ? req.body.venue_id : null;
  const db = getDb();
  if (db.prepare('SELECT 1 FROM accounts WHERE username = ?').get(username)) {
    if (lookups.blocked(req.user.id)) return slowDown(res);
    lookups.fail(req.user.id);
    return res.status(409).json({ error: 'This username is taken.', code: 'taken' });
  }
  if (venueId) {
    const c = db.prepare('SELECT provider_id FROM venues WHERE id = ? AND is_deleted = 0').get(venueId);
    if (!c || c.provider_id !== req.user.id) return res.status(400).json({ error: 'Unknown venue', code: 'invalid' });
  }
  const { result, effects } = runServerWrite(req.user, (ctx) => {
    const account = A.createAccount(ctx.db, {
      username,
      kind: 'client',
      createdBy: req.user.id,
      profile: { first_name: str(req.body?.first_name, 80), last_name: str(req.body?.last_name, 80) },
    });
    const link = insertLink(ctx.db, {
      providerId: req.user.id,
      clientId: account.id,
      status: 'active',
      username,
      activated: false,
      createdByProvider: true,
      venueId,
    });
    ctx.affect([req.user.id]);
    audit(ctx.db, { actor: req.user, action: 'client_created', clientId: account.id, ip: ctx.ip });
    return { account, link };
  }, { ip: ipOf(req) });
  fanout(effects);
  res.status(201).json({
    client_id: result.account.id,
    link: outRow(req.user, 'links', result.link),
    activation: A.activationInfo(result.account),
  });
});

function linkedClient(req, res) {
  const id = req.params.id;
  if (!activeLink(getDb(), req.user.id, id)) {
    res.status(404).json({ error: 'Not one of your clients', code: 'not_found' });
    return null;
  }
  return getDb().prepare("SELECT * FROM accounts WHERE id = ? AND kind = 'client'").get(id);
}

/**
 * Who may hand out a sign-in code for a client: any of their providers while the
 * account has never been used (the first code, or a fresh one when it
 * expired); once the client has signed in, a new code means a password reset
 * — that is for admins only, never the client's (creator) provider, so a provider
 * can't take over a client's account.
 */
const mayIssueCode = (user, account) => !!user.is_admin || !account.activated_at;

/** The current QR / code of a client who hasn't signed in yet. */
router.get('/clients/:id/activation', (req, res) => {
  const account = linkedClient(req, res);
  if (!account) return;
  const may = mayIssueCode(req.user, account);
  res.json({ status: account.status, activated: !!account.activated_at, can_reset: may, activation: may ? A.activationInfo(account) : null });
});

/**
 * New code. Before the first sign-in: a fresh code. For a client who already
 * has a password this is a password reset (admins only): they're signed out
 * everywhere and set a new one with the new code.
 */
router.post('/clients/:id/activation', (req, res) => {
  const account = linkedClient(req, res);
  if (!account) return;
  if (!mayIssueCode(req.user, account)) {
    return res.status(403).json({ error: 'Only an admin can reset the password of a client who has signed in.', code: 'admin_only' });
  }
  if (account.status === 'disabled') return res.status(409).json({ error: 'This account is disabled.', code: 'disabled' });
  const db = getDb();
  const fresh = db.transaction(() => {
    const f = A.resetActivation(db, account.id);
    audit(db, { actor: req.user, action: account.activated_at ? 'password_reset' : 'code_renewed', clientId: account.id, ip: ipOf(req) });
    return f;
  })();
  hub.disconnect(account.id);
  res.json({ status: fresh.status, activated: !!fresh.activated_at, can_reset: true, activation: A.activationInfo(fresh) });
});

/** Ask an existing client (by username) to join this provider's list; they approve in their app. */
router.post('/links', (req, res) => {
  if (!trusted(req, res)) return;
  const username = A.normUsername(req.body?.username);
  const db = getDb();
  const dayAgo = new Date(Date.now() - 86400000).toISOString();
  const asked = db.prepare("SELECT COUNT(*) AS c FROM audit_log WHERE actor_id = ? AND action = 'link_request' AND at > ?").get(req.user.id, dayAgo).c;
  if (asked >= LINK_REQUESTS_PER_DAY()) return res.status(429).json({ error: 'Daily limit of requests reached.', code: 'daily_limit' });
  if (lookups.blocked(req.user.id)) return slowDown(res);
  const client = db.prepare("SELECT * FROM accounts WHERE username = ? AND kind = 'client'").get(username);
  if (!client) {
    lookups.fail(req.user.id);
    return res.status(404).json({ error: 'No client account with this username.', code: 'not_found' });
  }
  const existing = db.prepare('SELECT * FROM links WHERE provider_id = ? AND client_id = ?').get(req.user.id, client.id);
  if (existing?.status === 'active') return res.status(409).json({ error: 'Already your client.', code: 'already_linked' });
  if (existing?.status === 'pending') return res.status(409).json({ error: 'A request is already waiting for this client.', code: 'already_requested' });
  if (existing?.blocked_by === 'client') return res.status(403).json({ error: 'This client can’t be added.', code: 'blocked' });

  const { result, effects } = runServerWrite(req.user, (ctx) => {
    let link;
    if (existing) {
      ctx.db
        .prepare("UPDATE links SET status = 'pending', ended_by = '', blocked_by = '', requested_at = ?, responded_at = '', seq = ?, client_activated = ? WHERE id = ?")
        .run(nowIso(), nextSeq(), client.status === 'active' || client.activated_at ? 1 : 0, existing.id);
      link = ctx.db.prepare('SELECT * FROM links WHERE id = ?').get(existing.id);
    } else {
      link = insertLink(ctx.db, {
        providerId: req.user.id,
        clientId: client.id,
        status: 'pending',
        username,
        activated: !!client.activated_at,
        createdByProvider: false,
        venueId: null,
      });
    }
    // The client's devices may already be past this profile's seq: re-send it
    // so the request shows who is asking.
    ctx.touch('provider_profiles', 'id = ?', [req.user.id]);
    ctx.affect([req.user.id, client.id]);
    ctx.notify(client.id, 'link_request', { provider_id: req.user.id, provider_name: providerName(ctx.db, req.user.id), link_id: link.id }, 'high');
    audit(ctx.db, { actor: req.user, action: 'link_request', clientId: client.id, ip: ctx.ip });
    return link;
  }, { ip: ipOf(req) });
  fanout(effects);
  res.status(201).json({ link: outRow(req.user, 'links', result) });
});

/** Withdraw a request the client hasn't answered yet. */
router.delete('/links/:id', (req, res) => {
  const db = getDb();
  const link = db.prepare('SELECT * FROM links WHERE id = ? AND provider_id = ?').get(req.params.id, req.user.id);
  if (!link) return res.status(404).json({ error: 'Request not found', code: 'not_found' });
  if (link.status !== 'pending') return res.status(409).json({ error: 'Only a waiting request can be withdrawn.', code: 'not_pending' });
  const { effects } = runServerWrite(req.user, (ctx) => {
    ctx.db.prepare("UPDATE links SET status = 'withdrawn', responded_at = ?, seq = ? WHERE id = ?").run(nowIso(), nextSeq(), link.id);
    ctx.affect([link.provider_id, link.client_id]);
    // The pending request was what let the client see this provider's profile.
    ctx.db
      .prepare("UPDATE notifications SET read_at = ?, seq = ? WHERE recipient_id = ? AND kind = 'link_request' AND read_at = '' AND params LIKE ?")
      .run(nowIso(), nextSeq(), link.client_id, `%"link_id":"${link.id}"%`);
  });
  fanout(effects);
  res.json({ ok: true });
});

// ---- join link / QR ----------------------------------------------------------------------

/** The provider's link and QR code; clients who open it are connected. */
router.get('/join-link', (req, res) => {
  if (!trusted(req, res)) return;
  const token = A.joinTokenOf(getDb(), req.user.id);
  res.json({ token, url: A.joinUrl(token) });
});

/** A new link: the old one (and printed QR codes) stop working. */
router.post('/join-link', (req, res) => {
  if (!trusted(req, res)) return;
  const db = getDb();
  const token = A.renewJoinToken(db, req.user.id);
  audit(db, { actor: req.user, action: 'join_link_renewed', ip: ipOf(req) });
  res.json({ token, url: A.joinUrl(token) });
});

module.exports = router;
