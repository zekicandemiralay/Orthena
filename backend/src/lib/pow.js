// Proof of work for sign-up. Before an account can be created the app spends
// about a second of the phone's CPU on a small puzzle. A person doesn't notice
// it; a bot creating thousands of accounts pays for every one. No third-party
// CAPTCHA, so nothing is sent to Google or anyone else.
//
// The challenge is stateless (signed with APP_SECRET):
//   "<salt>.<bits>.<expires>.<signature>"
// The app finds a nonce so that sha256("<salt>:<nonce>") starts with <bits>
// zero bits. Each challenge works once and for ten minutes.

const crypto = require('crypto');

const SECRET = () => process.env.APP_SECRET || 'insecure-dev-secret-change-me';
const BITS = () => Math.max(0, Math.min(26, Number(process.env.POW_BITS ?? 17)));
const TTL = 10 * 60;
const used = new Map(); // challenge -> expires (seconds)

const nowSecs = () => Math.floor(Date.now() / 1000);
const sign = (body) => crypto.createHmac('sha256', SECRET()).update(`pow|${body}`).digest('base64url').slice(0, 22);

function issue() {
  const salt = crypto.randomBytes(12).toString('base64url');
  const bits = BITS();
  const expires = nowSecs() + TTL;
  const body = `${salt}.${bits}.${expires}`;
  return { challenge: `${body}.${sign(body)}`, salt, bits, expires };
}

function leadingZeroBits(buf) {
  let n = 0;
  for (const byte of buf) {
    if (byte === 0) {
      n += 8;
      continue;
    }
    n += Math.clz32(byte) - 24;
    break;
  }
  return n;
}

function forget() {
  const t = nowSecs();
  for (const [k, exp] of used) if (exp < t) used.delete(k);
}

/** True once per valid, solved, unexpired challenge. */
function verify(challenge, nonce) {
  if (typeof challenge !== 'string' || challenge.length > 200) return false;
  if (!(typeof nonce === 'string' || typeof nonce === 'number') || String(nonce).length > 32) return false;
  const parts = challenge.split('.');
  if (parts.length !== 4) return false;
  const [salt, bitsS, expS, sig] = parts;
  const expected = sign(`${salt}.${bitsS}.${expS}`);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  if (!(Number(expS) > nowSecs())) return false;
  forget();
  if (used.has(challenge)) return false;
  const hash = crypto.createHash('sha256').update(`${salt}:${nonce}`).digest();
  if (leadingZeroBits(hash) < Number(bitsS)) return false;
  used.set(challenge, Number(expS));
  return true;
}

/** For tests: solve a challenge the way the app does. */
function solve(challenge) {
  const [salt, bitsS] = challenge.split('.');
  for (let nonce = 0; ; nonce++) {
    if (leadingZeroBits(crypto.createHash('sha256').update(`${salt}:${nonce}`).digest()) >= Number(bitsS)) return String(nonce);
  }
}

module.exports = { issue, verify, solve, leadingZeroBits };
