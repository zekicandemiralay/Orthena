// Native push for the phone apps, so a notification arrives even when the
// app is closed:
//
//   iPhone   Apple Push Notification service (APNs), with the .p8 key from the
//            Apple Developer account: APNS_KEY, APNS_KEY_ID, APNS_TEAM_ID
//   Android  Firebase Cloud Messaging (FCM v1), with a Firebase service
//            account: FCM_SERVICE_ACCOUNT. Without it the Android app checks
//            for news in the background every ~15 minutes instead.
//
// Both are optional and best effort: a push failing never affects the change
// that caused it. Tokens the services report as gone are removed. The pushes
// are generic ("You have a new update"): personal data never goes through
// Apple or Google; the app shows the details from this server when opened.

const crypto = require('crypto');
const http2 = require('http2');
const { getDb } = require('../db');
const { generic } = require('./messages');

const b64url = (buf) => Buffer.from(buf).toString('base64url');
const nowSecs = () => Math.floor(Date.now() / 1000);

/** A key given either as the file's text or base64 of it. */
function keyText(v) {
  if (!v) return '';
  return v.includes('-----BEGIN') ? v.replace(/\\n/g, '\n') : Buffer.from(v, 'base64').toString('utf8');
}

// ---- APNs ------------------------------------------------------------------------------

const apnsConfigured = () => !!(process.env.APNS_KEY && process.env.APNS_KEY_ID && process.env.APNS_TEAM_ID);
const apnsUrl = () =>
  process.env.APNS_URL || (process.env.APNS_ENV === 'sandbox' ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com');
const TOPICS = () => ({ client: process.env.APNS_TOPIC_CLIENT || 'com.orthena.app', pro: process.env.APNS_TOPIC_PRO || 'com.orthena.pro' });

let apnsJwt = null;
function apnsToken() {
  if (apnsJwt && apnsJwt.at > nowSecs() - 45 * 60) return apnsJwt.token; // Apple wants a fresh one at most hourly
  const header = b64url(JSON.stringify({ alg: 'ES256', kid: process.env.APNS_KEY_ID }));
  const payload = b64url(JSON.stringify({ iss: process.env.APNS_TEAM_ID, iat: nowSecs() }));
  const sig = crypto.sign('sha256', Buffer.from(`${header}.${payload}`), { key: keyText(process.env.APNS_KEY), dsaEncoding: 'ieee-p1363' });
  apnsJwt = { token: `${header}.${payload}.${b64url(sig)}`, at: nowSecs() };
  return apnsJwt.token;
}

let apnsSession = null;
function apnsClient() {
  if (!apnsSession || apnsSession.closed || apnsSession.destroyed) {
    apnsSession = http2.connect(apnsUrl());
    apnsSession.on('error', () => {
      apnsSession = null;
    });
    apnsSession.unref?.();
  }
  return apnsSession;
}

/** Resolves 'ok' | 'gone' | 'error'. */
function sendApns(token, app, msg) {
  return new Promise((resolve) => {
    let req;
    try {
      req = apnsClient().request({
        ':method': 'POST',
        ':path': `/3/device/${token}`,
        authorization: `bearer ${apnsToken()}`,
        'apns-topic': TOPICS()[app] || TOPICS().client,
        'apns-push-type': 'alert',
        'apns-priority': msg.important ? '10' : '5',
        'content-type': 'application/json',
      });
    } catch {
      resolve('error');
      return;
    }
    let status = 0;
    let body = '';
    req.setEncoding('utf8');
    req.on('response', (h) => {
      status = h[':status'];
    });
    req.on('data', (d) => {
      body += d;
    });
    req.on('end', () => {
      if (status === 200) resolve('ok');
      else if (status === 410 || /BadDeviceToken|Unregistered|DeviceTokenNotForTopic/.test(body)) resolve('gone');
      else resolve('error');
    });
    req.on('error', () => resolve('error'));
    req.setTimeout?.(10000, () => {
      req.close?.();
      resolve('error');
    });
    req.end(
      JSON.stringify({
        aps: { alert: { title: msg.title, body: msg.body }, sound: 'default', 'thread-id': msg.important ? 'important' : 'updates' },
        url: msg.url,
      })
    );
  });
}

// ---- FCM -------------------------------------------------------------------------------

function fcmAccount() {
  const raw = process.env.FCM_SERVICE_ACCOUNT;
  if (!raw) return null;
  try {
    return JSON.parse(raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
  } catch {
    return null;
  }
}
const fcmConfigured = () => !!fcmAccount();

let fcmAccess = null;
async function fcmAccessToken(sa) {
  if (fcmAccess && fcmAccess.exp > nowSecs() + 60) return fcmAccess.token;
  const tokenUrl = process.env.FCM_TOKEN_URL || sa.token_uri || 'https://oauth2.googleapis.com/token';
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const iat = nowSecs();
  const claims = b64url(
    JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: tokenUrl, iat, exp: iat + 3600 })
  );
  const sig = crypto.sign('sha256', Buffer.from(`${header}.${claims}`), keyText(sa.private_key));
  const res = await fetch(tokenUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${header}.${claims}.${b64url(sig)}` }),
  });
  if (!res.ok) throw new Error(`FCM auth ${res.status}`);
  const data = await res.json();
  fcmAccess = { token: data.access_token, exp: iat + Number(data.expires_in || 3600) };
  return fcmAccess.token;
}

async function sendFcm(token, msg) {
  const sa = fcmAccount();
  try {
    const access = await fcmAccessToken(sa);
    const base = process.env.FCM_URL || 'https://fcm.googleapis.com';
    const res = await fetch(`${base}/v1/projects/${sa.project_id}/messages:send`, {
      method: 'POST',
      headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        message: {
          token,
          notification: { title: msg.title, body: msg.body },
          data: { url: msg.url || '' },
          android: { priority: msg.important ? 'HIGH' : 'NORMAL', notification: { channel_id: msg.important ? 'important' : 'updates' } },
        },
      }),
    });
    if (res.ok) return 'ok';
    const text = await res.text();
    return res.status === 404 || /UNREGISTERED|registration-token-not-registered/.test(text) ? 'gone' : 'error';
  } catch {
    return 'error';
  }
}

// ---- sending ---------------------------------------------------------------------------

const enabledFor = (platform) => (platform === 'ios' ? apnsConfigured() : platform === 'android' ? fcmConfigured() : false);

/** Push one notification row to the recipient's phones. Never throws. */
async function sendNative(notification) {
  try {
    const db = getDb();
    const tokens = db
      .prepare(
        `SELECT p.* FROM push_tokens p LEFT JOIN sessions s ON s.id = p.session_id
         WHERE p.account_id = ? AND (s.id IS NULL OR s.revoked_at IS NULL)`
      )
      .all(notification.recipient_id);
    if (!tokens.length) return;
    const account = db.prepare('SELECT lang, kind FROM accounts WHERE id = ?').get(notification.recipient_id) || {};
    // Apple and Google see only "you have an update": no names, times or texts.
    const msg = generic(notification, { lang: account.lang === 'en' ? 'en' : 'tr', kind: account.kind });
    for (const t of tokens) {
      if (!enabledFor(t.platform)) continue;
      const result = t.platform === 'ios' ? await sendApns(t.token, t.app, msg) : await sendFcm(t.token, msg);
      if (result === 'ok') db.prepare('UPDATE push_tokens SET last_ok_at = ? WHERE token = ?').run(nowSecs(), t.token);
      else if (result === 'gone') db.prepare('DELETE FROM push_tokens WHERE token = ?').run(t.token);
    }
  } catch (e) {
    console.error('native push failed:', e.message);
  }
}

module.exports = { sendNative, enabledFor, _reset: () => ((apnsJwt = null), (fcmAccess = null), apnsSession?.close?.(), (apnsSession = null)) };
