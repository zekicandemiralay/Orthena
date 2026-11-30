// Live events (SSE), Web Push subscriptions, and the Android app's
// background notification feed.

const express = require('express');
const { enabledFor } = require('../lib/push');
const { getDb } = require('../db');
const { requireAuth } = require('../middleware/auth');
const hub = require('../lib/hub');
const webPush = require('../lib/webPush');
const { render } = require('../lib/messages');
const A = require('../lib/accounts');

const router = express.Router();

// ---- live events ----------------------------------------------------------------------

router.get('/events', requireAuth, (req, res) => {
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no', // nginx: don't buffer the stream
  });
  res.flushHeaders();
  res.write('retry: 5000\n\n');
  res.write(`event: hello\ndata: {}\n\n`);
  const remove = hub.add(req.user.id, res);
  req.on('close', remove);
});

// ---- web push ---------------------------------------------------------------------------

router.get('/push/key', (_req, res) => {
  res.json({ enabled: webPush.isConfigured(), key: webPush.isConfigured() ? webPush.PUBLIC_KEY() : null });
});

router.post('/push/subscribe', requireAuth, (req, res) => {
  const sub = req.body?.subscription;
  const endpoint = sub?.endpoint;
  const p256dh = sub?.keys?.p256dh;
  const auth = sub?.keys?.auth;
  if (typeof endpoint !== 'string' || !/^https:\/\//.test(endpoint) || endpoint.length > 1000 || typeof p256dh !== 'string' || typeof auth !== 'string') {
    return res.status(400).json({ error: 'Invalid subscription', code: 'invalid' });
  }
  getDb()
    .prepare(
      `INSERT INTO push_subscriptions (endpoint, account_id, session_id, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET account_id = excluded.account_id, session_id = excluded.session_id,
         p256dh = excluded.p256dh, auth = excluded.auth`
    )
    .run(endpoint, req.user.id, req.session.id, p256dh.slice(0, 200), auth.slice(0, 100), A.now());
  res.json({ ok: true });
});

router.post('/push/unsubscribe', requireAuth, (req, res) => {
  const endpoint = req.body?.endpoint;
  if (typeof endpoint === 'string') getDb().prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND account_id = ?').run(endpoint, req.user.id);
  res.json({ ok: true });
});

// ---- native push (iPhone: APNs, Android: FCM) ------------------------------------------------

/**
 * The phone app registers its push token. `delivered` says whether this
 * server can actually push to that platform (keys configured); the Android
 * app keeps its background check running when it can't.
 */
router.post('/push-token', requireAuth, (req, res) => {
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  const platform = ['ios', 'android'].includes(req.body?.platform) ? req.body.platform : null;
  const app = ['client', 'pro'].includes(req.body?.app) ? req.body.app : null;
  if (!token || token.length > 4096 || !platform || !app) return res.status(400).json({ error: 'Invalid push token', code: 'invalid' });
  getDb()
    .prepare(
      `INSERT INTO push_tokens (token, account_id, session_id, platform, app, created_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(token) DO UPDATE SET account_id = excluded.account_id, session_id = excluded.session_id,
         platform = excluded.platform, app = excluded.app`
    )
    .run(token, req.user.id, req.session.id, platform, app, A.now());
  res.json({ ok: true, delivered: enabledFor(platform) });
});

// ---- Android background check -------------------------------------------------------------

/** A token the Android app's background worker uses to read this account's notifications. */
router.post('/device-token', requireAuth, (req, res) => {
  const token = A.createDeviceToken(getDb(), req.user.id, req.session.id);
  res.json({ token });
});

/**
 * Unread notifications created after `after` (ISO time), already rendered in
 * the account's language. Authenticated with a device token (Bearer).
 */
router.get('/feed', (req, res) => {
  const m = (req.get('authorization') || '').match(/^Bearer\s+(.+)$/i);
  const account = A.verifyDeviceToken(m?.[1]?.trim());
  if (!account) return res.status(401).json({ error: 'Not authenticated', code: 'unauthenticated' });
  const after = typeof req.query.after === 'string' && !Number.isNaN(Date.parse(req.query.after)) ? new Date(req.query.after).toISOString() : '';
  const rows = getDb()
    .prepare(
      `SELECT * FROM notifications WHERE recipient_id = ? AND is_deleted = 0 AND read_at = '' AND created_at > ?
       ORDER BY created_at ASC LIMIT 20`
    )
    .all(account.id, after);
  res.json({
    now: new Date().toISOString(),
    items: rows.map((n) => ({ id: n.id, created_at: n.created_at, ...render(n, account) })),
  });
});

module.exports = router;
