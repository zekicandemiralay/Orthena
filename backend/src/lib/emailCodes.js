// 6-digit codes by email: confirming an address, resetting a forgotten
// password. Like the sign-in codes: hashed in the database, six wrong tries
// kill a code, a right one is used up. Sending is rate limited per account.

const crypto = require('crypto');
const { sendMail } = require('./mailer');
const { mailText } = require('./mailTexts');
const { nameOf } = require('./names');

const MINUTES = { verify: 60, reset: 30 };
const MAX_ATTEMPTS = 6;
const COOLDOWN = 60; // seconds between two emails of the same kind
const DAILY = () => Number(process.env.EMAILS_PER_DAY || 10);

const now = () => Math.floor(Date.now() / 1000);
const hash = (accountId, code) => crypto.createHash('sha256').update(`${accountId}|${code}`).digest('hex');

/**
 * Creates and emails a new code. Resolves { ok: true } or
 * { error: 'no_email' | 'cooldown' | 'daily_limit' | 'send_failed', retry_after? }.
 */
async function sendCode(db, account, purpose) {
  if (!account.email) return { error: 'no_email' };
  const t = now();
  const last = db.prepare('SELECT sent_at FROM email_codes WHERE account_id = ? AND purpose = ?').get(account.id, purpose);
  if (last && t - last.sent_at < COOLDOWN) return { error: 'cooldown', retry_after: COOLDOWN - (t - last.sent_at) };
  const day = new Date().toISOString().slice(0, 10);
  const sentToday = db.prepare('SELECT count FROM email_log WHERE account_id = ? AND day = ?').get(account.id, day)?.count || 0;
  if (sentToday >= DAILY()) return { error: 'daily_limit' };

  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  db.prepare(
    `INSERT INTO email_codes (account_id, purpose, code_hash, expires_at, attempts, sent_at) VALUES (?, ?, ?, ?, 0, ?)
     ON CONFLICT(account_id, purpose) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at,
       attempts = 0, sent_at = excluded.sent_at`
  ).run(account.id, purpose, hash(account.id, code), t + MINUTES[purpose] * 60, t);
  db.prepare(
    'INSERT INTO email_log (account_id, day, count) VALUES (?, ?, 1) ON CONFLICT(account_id, day) DO UPDATE SET count = count + 1'
  ).run(account.id, day);

  const lang = account.lang === 'en' ? 'en' : 'tr';
  const { subject, text } = mailText(purpose, lang, { code, name: nameOf(db, account.id), minutes: MINUTES[purpose] });
  return (await sendMail({ to: account.email, subject, text })) ? { ok: true } : { error: 'send_failed' };
}

/** 'ok' (and the code is used up) | 'wrong' | 'expired' | 'none'. */
function checkCode(db, accountId, purpose, code) {
  const row = db.prepare('SELECT * FROM email_codes WHERE account_id = ? AND purpose = ?').get(accountId, purpose);
  if (!row || row.attempts >= MAX_ATTEMPTS) return 'none';
  if (row.expires_at < now()) return 'expired';
  const clean = String(code || '').replace(/\D/g, '');
  if (clean.length !== 6 || hash(accountId, clean) !== row.code_hash) {
    db.prepare('UPDATE email_codes SET attempts = attempts + 1 WHERE account_id = ? AND purpose = ?').run(accountId, purpose);
    return 'wrong';
  }
  db.prepare('DELETE FROM email_codes WHERE account_id = ? AND purpose = ?').run(accountId, purpose);
  return 'ok';
}

module.exports = { sendCode, checkCode, MINUTES };
