// Encrypted backups of the whole database (medical data).
//
//   nightly   every night after BACKUP_HOUR_UTC: backups/nightly-YYYY-MM-DD.db.enc
//   manual    bash backup.sh -> backups/manual-YYYYMMDD-HHMMSS.db.enc
//
// Both kinds are deleted after BACKUP_KEEP_DAYS (default 30), except the newest one.
//
// A consistent copy is taken with SQLite's online backup (the app keeps
// running), then encrypted with AES-256-GCM using BACKUP_KEY from .env. The
// key is NOT in the backups: keep .env (or at least BACKUP_KEY) somewhere safe
// apart from them — without it a backup can't be opened, which is the point.
//
// File format: "QAB1" | 12-byte IV | ciphertext | 16-byte GCM tag.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { getDb } = require('../db');

const MAGIC = Buffer.from('QAB1');
const DIR = () => process.env.BACKUP_DIR || path.join(__dirname, '..', '..', 'backups');

/** 32-byte key from BACKUP_KEY: base64 of 32 bytes (openssl rand -base64 32), or any passphrase. */
function backupKey() {
  const k = process.env.BACKUP_KEY;
  if (!k) return null;
  const raw = Buffer.from(k, 'base64');
  if (raw.length === 32 && raw.toString('base64').replace(/=+$/, '') === k.replace(/=+$/, '')) return raw;
  return crypto.scryptSync(k, 'orthena-backup', 32);
}

function encrypt(plain, key) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([MAGIC, iv, body, c.getAuthTag()]);
}

function decrypt(data, key) {
  if (!data.subarray(0, 4).equals(MAGIC)) throw new Error('not an encrypted Orthena backup');
  const iv = data.subarray(4, 16);
  const tag = data.subarray(data.length - 16);
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(data.subarray(16, data.length - 16)), d.final()]);
}

const isEncrypted = (data) => data.subarray(0, 4).equals(MAGIC);

/** Writes an encrypted backup and returns its path. */
async function makeBackup(name, { db = getDb(), dir = DIR() } = {}) {
  const key = backupKey();
  if (!key) throw new Error('BACKUP_KEY is not set — refusing to write an unencrypted copy of medical data');
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.tmp-${process.pid}-${Date.now()}.db`);
  try {
    await db.backup(tmp);
    const out = path.join(dir, name);
    fs.writeFileSync(`${out}.part`, encrypt(fs.readFileSync(tmp), key), { mode: 0o644 });
    fs.renameSync(`${out}.part`, out);
    return out;
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

const DAY = 24 * 60 * 60 * 1000;
const BACKUP_NAME = /^(?:nightly-(\d{4})-(\d{2})-(\d{2})|manual-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2}))\.db\.enc$/;

/** When a backup was made, from its name (copying a file can change its date); null for other files. */
function madeAt(name) {
  const m = BACKUP_NAME.exec(name);
  if (!m) return null;
  return m[1] ? Date.UTC(m[1], m[2] - 1, m[3]) : Date.UTC(m[4], m[5] - 1, m[6], m[7], m[8], m[9]);
}

/**
 * Deletes backups older than BACKUP_KEEP_DAYS: deleted accounts must not live on in
 * them (the privacy notice says about 30 days). The newest one always stays, so a long
 * run of failed backups never leaves nothing. Also removes what an interrupted backup
 * left behind — one of those can be an unencrypted copy.
 */
function pruneBackups(dir = DIR(), { keepDays = Number(process.env.BACKUP_KEEP_DAYS) || 30, now = Date.now() } = {}) {
  if (!fs.existsSync(dir)) return;
  const names = fs.readdirSync(dir);
  const backups = names
    .map((name) => ({ name, at: madeAt(name) }))
    .filter((b) => b.at !== null)
    .sort((a, b) => b.at - a.at);
  for (const b of backups.slice(1)) if (now - b.at > keepDays * DAY) fs.rmSync(path.join(dir, b.name), { force: true });
  for (const name of names) {
    if (!name.startsWith('.tmp-') && !name.endsWith('.part')) continue;
    const stat = fs.statSync(path.join(dir, name), { throwIfNoEntry: false });
    if (stat && now - stat.mtimeMs > 60 * 60 * 1000) fs.rmSync(path.join(dir, name), { force: true });
  }
}

/** Once a day after BACKUP_HOUR_UTC (or as soon as a missed night is noticed). */
function startNightlyBackups() {
  // Old copies are deleted even when new ones can't be made.
  const prune = () => {
    try {
      pruneBackups();
    } catch (e) {
      console.error('removing old backups failed:', e.message);
    }
  };
  setTimeout(prune, 2 * 60 * 1000).unref();
  setInterval(prune, 6 * 60 * 60 * 1000).unref();
  if (!backupKey()) {
    console.warn('BACKUP_KEY is not set: nightly backups are OFF. Set it in .env (openssl rand -base64 32).');
    return;
  }
  const hour = Number(process.env.BACKUP_HOUR_UTC ?? 1);
  let running = false;
  const tick = async () => {
    if (running) return;
    const now = new Date();
    const name = `nightly-${now.toISOString().slice(0, 10)}.db.enc`;
    if (now.getUTCHours() < hour || fs.existsSync(path.join(DIR(), name))) return;
    running = true;
    try {
      const file = await makeBackup(name);
      console.log('nightly backup:', path.basename(file));
    } catch (e) {
      console.error('nightly backup failed:', e.message);
    } finally {
      running = false;
    }
  };
  setTimeout(tick, 60 * 1000).unref();
  setInterval(tick, 30 * 60 * 1000).unref();
}

module.exports = { backupKey, encrypt, decrypt, isEncrypted, makeBackup, pruneBackups, startNightlyBackups };
