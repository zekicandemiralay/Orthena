// Daily housekeeping so the database doesn't grow forever.
//
//   sessions        revoked ones after 30 days; unused ones after their lifetime + 30 days
//   device tokens / web push subscriptions   once their sign-in is gone
//   export links    once expired
//   notifications   read ones after 90 days, any after 365 — as tombstones, so
//                   every device drops them too; tombstones after 400 days
//   audit log       after AUDIT_KEEP_DAYS (default 730 = 2 years)
//   sign-ups        whose email was never confirmed, after UNCONFIRMED_DAYS (7)
//   email codes     once expired; push tokens once their sign-in is gone

const { getDb, nextSeq } = require('../db');
const { runServerWrite } = require('../sync/engine');
const { deleteAccount } = require('./deletion');
const { fanout } = require('./fanout');
const { audit } = require('./audit');

const UNCONFIRMED_DAYS = () => Number(process.env.UNCONFIRMED_DAYS || 7);

const DAY = 86400;
const iso = (secs) => new Date(secs * 1000).toISOString();

function prune(nowSecs = Math.floor(Date.now() / 1000)) {
  const db = getDb();
  const lifetime = Number(process.env.SESSION_LIFETIME_DAYS || 365) * DAY;
  const auditKeep = Math.max(30, Number(process.env.AUDIT_KEEP_DAYS || 730)) * DAY;
  const out = {};
  db.transaction(() => {
    out.sessions = db
      .prepare('DELETE FROM sessions WHERE (revoked_at IS NOT NULL AND revoked_at < ?) OR last_seen_at < ?')
      .run(nowSecs - 30 * DAY, nowSecs - lifetime - 30 * DAY).changes;
    const orphan = 'session_id IS NOT NULL AND session_id NOT IN (SELECT id FROM sessions WHERE revoked_at IS NULL)';
    out.deviceTokens = db.prepare(`DELETE FROM device_tokens WHERE ${orphan}`).run().changes;
    out.pushSubscriptions = db.prepare(`DELETE FROM push_subscriptions WHERE ${orphan}`).run().changes;
    out.pushTokens = db.prepare(`DELETE FROM push_tokens WHERE ${orphan}`).run().changes;
    out.emailCodes = db.prepare('DELETE FROM email_codes WHERE expires_at < ?').run(nowSecs).changes;
    out.emailLog = db.prepare('DELETE FROM email_log WHERE day < ?').run(iso(nowSecs - 3 * DAY).slice(0, 10)).changes;
    out.exportTokens = db.prepare('DELETE FROM export_tokens WHERE expires_at < ?').run(nowSecs).changes;

    const old = db
      .prepare("SELECT id FROM notifications WHERE is_deleted = 0 AND ((read_at != '' AND created_at < ?) OR created_at < ?) LIMIT 10000")
      .all(iso(nowSecs - 90 * DAY), iso(nowSecs - 365 * DAY));
    const tomb = db.prepare('UPDATE notifications SET is_deleted = 1, seq = ? WHERE id = ?');
    for (const n of old) tomb.run(nextSeq(), n.id);
    out.notificationsRetired = old.length;
    out.notificationsDeleted = db.prepare('DELETE FROM notifications WHERE is_deleted = 1 AND created_at < ?').run(iso(nowSecs - 400 * DAY)).changes;

    out.audit = db.prepare('DELETE FROM audit_log WHERE at < ?').run(iso(nowSecs - auditKeep)).changes;
    out.reports = db.prepare('DELETE FROM reports WHERE closed_at IS NOT NULL AND created_at < ?').run(iso(nowSecs - auditKeep)).changes;
  })();
  // Signed up but never confirmed the email address within a week: removed
  // (also frees the address and the username). An account that confirmed an address once is
  // never removed this way, even if it later changed the address and hasn't confirmed the new one.
  const stale = db
    .prepare(
      `SELECT * FROM accounts WHERE status = 'active' AND email IS NOT NULL AND email_verified_at IS NULL
         AND email_confirmed_once IS NULL AND created_by IS NULL AND is_admin = 0 AND created_at < ?`
    )
    .all(iso(nowSecs - UNCONFIRMED_DAYS() * DAY));
  for (const a of stale) {
    const { effects } = runServerWrite(null, (ctx) => {
      audit(ctx.db, { actor: null, action: 'account_expired', target: `account:${a.id}` });
      deleteAccount(ctx, a);
    });
    fanout(effects);
  }
  out.unconfirmedAccounts = stale.length;

  const total = Object.values(out).reduce((a, b) => a + b, 0);
  if (total) console.log('housekeeping:', JSON.stringify(out));
  return out;
}

module.exports = { prune };
