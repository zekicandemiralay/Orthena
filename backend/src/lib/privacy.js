// KVKK: the operator's details, the privacy notice and the provider terms
// (defaults or the admin's own), their version, and who acknowledged which
// version when.
//
//   everyone   acknowledges the privacy notice      (consents.kind = 'notice')
//   providers  also accept the provider terms        (consents.kind = 'terms')
//
// No explicit consent (açık rıza) is asked: Orthena processes no special
// categories of data, and everything it does is needed to provide the service.

const { nowIso } = require('../db');
const { DEFAULT_REVISION, DEFAULTS, fill } = require('./privacyTexts');

const KEY = 'privacy';
const TEXT_KEYS = ['notice_tr', 'notice_en', 'terms_tr', 'terms_en'];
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

/** The version people acknowledge: changes when the defaults or the admin's texts/details change. */
const versionOf = (s) => DEFAULT_REVISION * 1000 + s.revision;

/** Saves the admin's changes; a real change makes a new version (everyone is asked again). */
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

/** The texts as people see them (placeholders filled), in both languages. */
function textsOf(s) {
  const t = (k) => fill(s[k] || DEFAULTS[k], s.controller);
  return {
    version: versionOf(s),
    controller: s.controller,
    notice: { tr: t('notice_tr'), en: t('notice_en') },
    terms: { tr: t('terms_tr'), en: t('terms_en') },
    custom: Object.fromEntries(TEXT_KEYS.map((k) => [k, !!s[k]])),
  };
}

const kindsFor = (accountKind) => (accountKind === 'provider' ? ['notice', 'terms'] : ['notice']);

/** An account's state against the current version. */
function statusOf(db, accountId, version, accountKind) {
  const last = (kind) => db.prepare('SELECT * FROM consents WHERE account_id = ? AND kind = ? ORDER BY id DESC LIMIT 1').get(accountId, kind);
  const rows = kindsFor(accountKind).map(last);
  const current = rows.every((r) => r && r.version === version);
  const notice = rows[0];
  return { current, version, given_at: notice ? notice.given_at : null, given_version: notice ? notice.version : null };
}

function recordConsent(db, accountId, version, accountKind, { ip, device }) {
  const at = nowIso();
  const stmt = db.prepare('INSERT INTO consents (account_id, kind, version, given_at, ip, device) VALUES (?, ?, ?, ?, ?, ?)');
  for (const kind of kindsFor(accountKind)) stmt.run(accountId, kind, version, at, ip, device);
}

module.exports = { loadSettings, saveSettings, textsOf, statusOf, recordConsent, versionOf };
