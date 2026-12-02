// Deleting an account from inside the app (Google Play and the App Store
// require it for apps where people can sign up).
//
//   provider  everything of their business goes: locations, appointments,
//             notes, plans, payments, their profile, and client accounts they
//             created that were never used. Their clients keep their accounts.
//   client    their profile, sign-in and their own appointment notes go. The
//             businesses they used keep their own records (appointments,
//             payments, notes) as the history of their business, shown as
//             "removed client".
//
// Rows are emptied and tombstoned (so every device drops them on its next
// sync); the account row stays only as "deleted-xxxxxxxx" so the audit log
// keeps making sense. Its email, username and password are gone.

const { TABLES } = require('../sync/tables');
const { nowIso } = require('../db');

const PROVIDER_TABLES = ['venues', 'appointments', 'appointment_notes', 'client_notes', 'plans', 'plan_items', 'payment_plans', 'payments'];

/** Column values of an emptied tombstone: every field back to its default. */
function blank(table) {
  const set = { is_deleted: 1 };
  for (const [col, type] of Object.entries(TABLES[table].fields)) set[col] = type.def;
  return set;
}

function anonymize(db, account) {
  db.prepare(
    `UPDATE accounts SET status = 'deleted', username = ?, email = NULL, email_verified_at = NULL, email_confirmed_once = NULL, password_hash = NULL,
       activation_code = NULL, activation_expires_at = NULL, join_token = NULL, is_admin = 0, deleted_at = ?,
       totp_secret = NULL, totp_enabled_at = NULL, totp_recovery = NULL
     WHERE id = ?`
  ).run(`deleted-${account.id.slice(0, 8)}`, nowIso(), account.id);
  for (const t of ['email_codes', 'email_log', 'push_tokens', 'push_subscriptions', 'device_tokens', 'export_tokens']) {
    db.prepare(`DELETE FROM ${t} WHERE account_id = ?`).run(account.id);
  }
  db.prepare('UPDATE sessions SET revoked_at = ? WHERE account_id = ? AND revoked_at IS NULL').run(Math.floor(Date.now() / 1000), account.id);
  // Their own notifications: nobody else ever sees them, and their devices are signed out.
  db.prepare('DELETE FROM notifications WHERE recipient_id = ?').run(account.id);
}

function deleteProvider(ctx, account) {
  const { db } = ctx;
  for (const t of PROVIDER_TABLES) ctx.touch(t, 'provider_id = ? AND is_deleted = 0', [account.id], blank(t));
  ctx.touch('links', 'provider_id = ? AND is_deleted = 0', [account.id], { ...blank('links'), status: 'withdrawn' });
  ctx.touch('provider_profiles', 'id = ?', [account.id], blank('provider_profiles'));
  const unused = db
    .prepare("SELECT * FROM accounts WHERE created_by = ? AND kind = 'client' AND activated_at IS NULL AND status != 'deleted'")
    .all(account.id);
  for (const c of unused) {
    ctx.touch('client_profiles', 'id = ?', [c.id], blank('client_profiles'));
    anonymize(db, c);
  }
  anonymize(db, account);
}

function deleteClient(ctx, account) {
  ctx.touch('client_profiles', 'id = ?', [account.id], blank('client_profiles'));
  ctx.touch('appointment_notes', 'author_id = ? AND is_deleted = 0', [account.id], blank('appointment_notes'));
  // Ended connections too: only then does the profile's tombstone still reach that business's devices.
  ctx.touch('links', "client_id = ? AND status IN ('pending', 'active', 'ended')", [account.id], { status: 'removed' });
  anonymize(ctx.db, account);
}

/** Inside runServerWrite. The caller checks the password and the last-admin rule. */
function deleteAccount(ctx, account) {
  if (account.kind === 'provider') deleteProvider(ctx, account);
  else deleteClient(ctx, account);
}

module.exports = { deleteAccount, blank };
