// For an administrator who lost the phone AND the recovery codes: turns
// two-step sign-in off for that account and signs it out everywhere. They sign
// in with the password and set it up again. Needs access to the server:
//
//   docker compose exec -u node backend node src/tools/disable2fa.js <username>

const { getDb } = require('../db');
const A = require('../lib/accounts');
const { clearSecondFactor } = require('../lib/totp');
const { audit } = require('../lib/audit');

const username = A.normUsername(process.argv[2]);
const db = getDb();
db.pragma('busy_timeout = 5000');
const account = username && db.prepare('SELECT * FROM accounts WHERE username = ?').get(username);
if (!account) {
  console.error('Usage: node src/tools/disable2fa.js <username>  (no such account)');
  process.exit(1);
}
db.transaction(() => {
  clearSecondFactor(db, account.id);
  A.revokeAllSessions(db, account.id);
  audit(db, { actor: null, action: 'two_step_reset', target: `account:${account.id}` });
})();
console.log(`Two-step sign-in is off for ${account.username}; they are signed out everywhere.`);
