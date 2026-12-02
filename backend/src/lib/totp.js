// Two-step sign-in for administrators: time-based one-time codes (RFC 6238),
// the kind every authenticator app shows. Nothing is sent anywhere.
//
// The shared secret is stored encrypted with a key derived from APP_SECRET, so
// a copy of the database alone doesn't let anyone make codes. Recovery codes
// (one use each, for a lost phone) are stored hashed.

const crypto = require('crypto');

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_SECONDS = 30;
const RECOVERY_CODES = 8;

function base32(buf) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function unbase32(text) {
  let bits = 0;
  let value = 0;
  const out = [];
  for (const ch of String(text).toUpperCase().replace(/[^A-Z2-7]/g, '')) {
    value = (value << 5) | ALPHABET.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

const newSecret = () => base32(crypto.randomBytes(20));
const stepOf = (ms = Date.now()) => Math.floor(ms / 1000 / STEP_SECONDS);

function codeAt(secret, step) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = crypto.createHmac('sha1', unbase32(secret)).update(counter).digest();
  const offset = mac[mac.length - 1] & 15;
  const number = (mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(number).padStart(6, '0');
}

/**
 * The time step a code belongs to (now, or a neighbour for a clock that is a
 * little off), or null. Steps up to `lastStep` were used already: a code seen
 * over someone's shoulder can't be used a second time.
 */
function verify(secret, code, lastStep = 0) {
  const clean = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(clean)) return null;
  const now = stepOf();
  for (const step of [now, now - 1, now + 1]) {
    if (step > lastStep && crypto.timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(clean))) return step;
  }
  return null;
}

const uri = (secret, username) =>
  `otpauth://totp/${encodeURIComponent(`Orthena:${username}`)}?secret=${secret}&issuer=Orthena&digits=6&period=${STEP_SECONDS}`;

// ---- storage ------------------------------------------------------------------------

const key = () => crypto.createHash('sha256').update(`totp|${process.env.APP_SECRET || 'insecure-dev-secret-change-me'}`).digest();

function seal(secret) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([c.update(secret, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}

function open(sealed) {
  const data = Buffer.from(String(sealed), 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', key(), data.subarray(0, 12));
  d.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([d.update(data.subarray(28)), d.final()]).toString('utf8');
}

const normRecovery = (code) => String(code || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
const hashRecovery = (code) => crypto.createHash('sha256').update(normRecovery(code)).digest('hex');
const newRecoveryCodes = () =>
  Array.from({ length: RECOVERY_CODES }, () => {
    const c = base32(crypto.randomBytes(7)).slice(0, 10);
    return `${c.slice(0, 5)}-${c.slice(5)}`;
  });

/**
 * Checks a second factor for an account with two-step sign-in: an app code or
 * an unused recovery code. Uses it up. True when it was right.
 */
function checkSecondFactor(db, account, code) {
  const step = verify(open(account.totp_secret), code, account.totp_last_step);
  if (step) {
    db.prepare('UPDATE accounts SET totp_last_step = ? WHERE id = ?').run(step, account.id);
    return true;
  }
  if (normRecovery(code).length !== 10) return false;
  const list = JSON.parse(account.totp_recovery || '[]');
  const left = list.filter((h) => h !== hashRecovery(code));
  if (left.length === list.length) return false;
  db.prepare('UPDATE accounts SET totp_recovery = ? WHERE id = ?').run(JSON.stringify(left), account.id);
  return true;
}

/** Back to password only (a lost phone): see also tools/disable2fa.js. */
function clearSecondFactor(db, accountId) {
  db.prepare('UPDATE accounts SET totp_secret = NULL, totp_enabled_at = NULL, totp_recovery = NULL, totp_last_step = 0 WHERE id = ?').run(accountId);
}

module.exports = { newSecret, codeAt, stepOf, verify, uri, seal, open, newRecoveryCodes, hashRecovery, checkSecondFactor, clearSecondFactor, base32, unbase32 };
