// KVKK: the data controller's details, the notice/consent texts (defaults or
// the venue's own), their version, and each client's consent record.

const { nowIso } = require('../db');
const { DEFAULT_REVISION, DEFAULTS, fill } = require('./privacyTexts');

const KEY = 'privacy';
const TEXT_KEYS = ['notice_tr', 'notice_en', 'consent_tr', 'consent_en'];
const CONTROLLER_KEYS = ['name', 'address', 'phone', 'email', 'kep'];

function loadSettings(db) {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(KEY);
  let s = {};
  try {
    s = row ? JSON.parse(row.value) : {};
  } catch {
    s = {};
  }
  return {
    controller: Object.fromEntries(CONTROLLER_KEYS.map((k) => [k, s.controller?.[k] || ''])),
    ...Object.fromEntries(TEXT_KEYS.map((k) => [k, s[k] || ''])),
    revision: Number(s.revision) || 1,
    updated_at: s.updated_at || null,
  };
}

/** The version clients consent to: changes when the defaults or the venue's texts/details change. */
const versionOf = (s) => DEFAULT_REVISION * 1000 + s.revision;

/** Saves the admin's changes; a real change makes a new version (clients are asked again). */
function saveSettings(db, patch) {
  const cur = loadSettings(db);
  const next = { ...cur, controller: { ...cur.controller } };
  for (const k of CONTROLLER_KEYS) if (typeof patch.controller?.[k] === 'string') next.controller[k] = patch.controller[k].trim().slice(0, 300);
  for (const k of TEXT_KEYS) if (typeof patch[k] === 'string') next[k] = patch[k].trim().slice(0, 30000);
  const changed = CONTROLLER_KEYS.some((k) => next.controller[k] !== cur.controller[k]) || TEXT_KEYS.some((k) => next[k] !== cur[k]);
  if (!changed) return cur;
  next.revision = cur.revision + 1;
  next.updated_at = nowIso();
  db.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(KEY, JSON.stringify(next));
  return next;
}

/** The texts as clients see them (placeholders filled), in both languages. */
function textsOf(s) {
  const t = (k) => fill(s[k] || DEFAULTS[k], s.controller);
  return {
    version: versionOf(s),
    controller: s.controller,
    notice: { tr: t('notice_tr'), en: t('notice_en') },
    consent: { tr: t('consent_tr'), en: t('consent_en') },
    custom: Object.fromEntries(TEXT_KEYS.map((k) => [k, !!s[k]])),
  };
}

/** A client's consent state against the current version. */
function statusOf(db, accountId, version) {
  const last = (kind) =>
    db.prepare('SELECT * FROM consents WHERE account_id = ? AND kind = ? ORDER BY id DESC LIMIT 1').get(accountId, kind);
  const notice = last('notice');
  const health = last('health');
  const current = !!(notice && health && !health.withdrawn_at && notice.version === version && health.version === version);
  return {
    current,
    version,
    given_at: health && !health.withdrawn_at ? health.given_at : null,
    given_version: health && !health.withdrawn_at ? health.version : null,
    withdrawn_at: health?.withdrawn_at || null,
  };
}

function recordConsent(db, accountId, version, { ip, device }) {
  const at = nowIso();
  const stmt = db.prepare('INSERT INTO consents (account_id, kind, version, given_at, ip, device) VALUES (?, ?, ?, ?, ?, ?)');
  stmt.run(accountId, 'notice', version, at, ip, device);
  stmt.run(accountId, 'health', version, at, ip, device);
}

function withdrawConsent(db, accountId) {
  return db.prepare("UPDATE consents SET withdrawn_at = ? WHERE account_id = ? AND kind = 'health' AND withdrawn_at IS NULL").run(nowIso(), accountId).changes;
}

module.exports = { loadSettings, saveSettings, textsOf, statusOf, recordConsent, withdrawConsent, versionOf };
