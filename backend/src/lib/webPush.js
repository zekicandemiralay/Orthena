// Web Push (VAPID) — browsers, installed desktop web apps and iOS home-screen
// apps. No Google account or Firebase project involved: the browser vendor's
// push service delivers it. The Android app can't use this (its WebView has no
// Push API); it polls /api/notify/feed in the background instead.

const webpush = require('web-push');
const { getDb } = require('../db');
const { render } = require('./messages');

const PUBLIC_KEY = () => process.env.VAPID_PUBLIC_KEY || '';
const PRIVATE_KEY = () => process.env.VAPID_PRIVATE_KEY || '';
const SUBJECT = () => process.env.VAPID_SUBJECT || 'mailto:admin@example.com';

let configured = null;
function isConfigured() {
  if (configured !== null) return configured;
  if (!PUBLIC_KEY() || !PRIVATE_KEY()) return (configured = false);
  try {
    webpush.setVapidDetails(SUBJECT(), PUBLIC_KEY(), PRIVATE_KEY());
    configured = true;
  } catch (err) {
    console.error('VAPID keys rejected:', err.message);
    configured = false;
  }
  return configured;
}

/**
 * Best effort and never throws: a push failing must not affect the write
 * that caused it. Subscriptions the push service has discarded (404/410)
 * are removed.
 */
async function sendNotification(notification) {
  try {
    if (!isConfigured()) return;
    const db = getDb();
    const subs = db
      .prepare(
        `SELECT p.* FROM push_subscriptions p LEFT JOIN sessions s ON s.id = p.session_id
         WHERE p.account_id = ? AND (s.id IS NULL OR s.revoked_at IS NULL)`
      )
      .all(notification.recipient_id);
    if (!subs.length) return;
    const account = db.prepare('SELECT lang, tz FROM accounts WHERE id = ?').get(notification.recipient_id) || {};
    const msg = render(notification, account);
    const payload = JSON.stringify({ ...msg, tag: notification.id });
    await Promise.all(
      subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            payload,
            { urgency: msg.important ? 'high' : 'normal', TTL: 3 * 86400 }
          );
        } catch (err) {
          if (err.statusCode === 404 || err.statusCode === 410) {
            db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(sub.endpoint);
          } else {
            console.error('web push failed:', err.statusCode || '', err.message);
          }
        }
      })
    );
  } catch (err) {
    console.error('sendNotification failed:', err.message);
  }
}

module.exports = { sendNotification, isConfigured, PUBLIC_KEY };
