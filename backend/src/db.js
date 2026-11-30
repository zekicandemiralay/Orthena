const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { TABLES, INDEXES } = require('./sync/tables');

const DB_PATH = () => process.env.DB_PATH || path.join(__dirname, '..', 'data', 'orthena.db');

let db;

function getDb() {
  if (!db) {
    const file = DB_PATH();
    if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
    db = new Database(file);
    db.pragma('journal_mode = WAL');
    db.pragma('busy_timeout = 5000');
  }
  return db;
}

/** For tests: drop the connection so the next getDb() opens DB_PATH afresh. */
function closeDb() {
  if (db) db.close();
  db = null;
  seqCounter = null;
}

// Accounts are this app's own (providers and clients) — deliberately NOT the
// shared Quarc login: a client must never be able to open another Quarc app.
const BASE_SCHEMA = `
  CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);

  CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,          -- always lower case
    kind TEXT NOT NULL CHECK (kind IN ('provider', 'client')),
    is_admin INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending', -- pending (no password yet) | active | disabled
    password_hash TEXT,
    activation_code TEXT,                   -- 6 digits, only while pending
    activation_expires_at INTEGER,
    activation_attempts INTEGER NOT NULL DEFAULT 0,
    created_by TEXT,
    lang TEXT NOT NULL DEFAULT 'tr',
    tz TEXT NOT NULL DEFAULT 'Europe/Istanbul',
    tokens_valid_after INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    activated_at TEXT
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    platform TEXT,
    device TEXT,
    created_at INTEGER NOT NULL,
    last_seen_at INTEGER NOT NULL,
    revoked_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_account ON sessions(account_id);

  -- Web Push (browsers, desktop, iOS home-screen app)
  CREATE TABLE IF NOT EXISTS push_subscriptions (
    endpoint TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    session_id TEXT,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  -- The Android app's background notification check uses one of these
  -- instead of the login cookie: it can only read this account's notifications.
  CREATE TABLE IF NOT EXISTS device_tokens (
    token_hash TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    session_id TEXT,
    created_at INTEGER NOT NULL,
    last_used_at INTEGER
  );

  -- Small server-wide settings (JSON values): the KVKK data-controller details and texts.
  CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

  -- KVKK: proof that a client was informed (notice) and gave explicit consent
  -- (health), for which version of the texts, and when it was withdrawn.
  CREATE TABLE IF NOT EXISTS consents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id TEXT NOT NULL,
    kind TEXT NOT NULL,              -- notice | health
    version INTEGER NOT NULL,
    given_at TEXT NOT NULL,
    withdrawn_at TEXT,
    ip TEXT,
    device TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_consents_account ON consents(account_id);

  -- Who opened or changed what, when (and sign-ins, resets, admin actions).
  -- Field VALUES are never stored here, only which fields changed.
  CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at TEXT NOT NULL,
    actor_id TEXT,
    actor_kind TEXT,
    action TEXT NOT NULL,
    client_id TEXT,
    target TEXT,
    details TEXT NOT NULL DEFAULT '{}',
    ip TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_audit_at ON audit_log(at);
  CREATE INDEX IF NOT EXISTS idx_audit_client ON audit_log(client_id, at);
  CREATE INDEX IF NOT EXISTS idx_audit_actor ON audit_log(actor_id, at);

  -- One-time links for a client's data download (KVKK).
  CREATE TABLE IF NOT EXISTS export_tokens (
    token_hash TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
`;

// Columns added to base tables after a database was created.
const BASE_COLUMNS = {
  accounts: {
    summary_time: "TEXT NOT NULL DEFAULT '07:30'", // providers: daily summary at HH:MM local time ('' = off)
    summary_sent_on: "TEXT NOT NULL DEFAULT ''", // local date the last summary went out
  },
};

function tableSql(name, spec) {
  const cols = [
    'id TEXT PRIMARY KEY',
    'seq INTEGER NOT NULL',
    "fts TEXT NOT NULL DEFAULT '{}'",
    'is_deleted INTEGER NOT NULL DEFAULT 0',
    'created_at TEXT NOT NULL',
  ];
  for (const col of Object.keys(spec.scope)) cols.push(`${col} TEXT NOT NULL`);
  for (const [col, type] of Object.entries({ ...spec.server, ...spec.fields })) cols.push(`${col} ${type.sql}`);
  return `CREATE TABLE IF NOT EXISTS ${name} (\n  ${cols.join(',\n  ')}\n);`;
}

function initDb() {
  const d = getDb();
  d.exec(BASE_SCHEMA);
  for (const [table, cols] of Object.entries(BASE_COLUMNS)) {
    const have = new Set(d.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
    for (const [col, sql] of Object.entries(cols)) if (!have.has(col)) d.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${sql}`);
  }
  for (const [name, spec] of Object.entries(TABLES)) {
    d.exec(tableSql(name, spec));
    // Columns added to the spec after a database was created.
    const have = new Set(d.prepare(`PRAGMA table_info(${name})`).all().map((c) => c.name));
    for (const [col, type] of Object.entries({ ...spec.server, ...spec.fields })) {
      if (!have.has(col)) d.exec(`ALTER TABLE ${name} ADD COLUMN ${col} ${type.sql}`);
    }
    d.exec(`CREATE INDEX IF NOT EXISTS idx_${name}_seq ON ${name}(seq)`);
    for (const col of INDEXES[name] || []) d.exec(`CREATE INDEX IF NOT EXISTS idx_${name}_${col} ON ${name}(${col})`);
  }
  if (!d.prepare("SELECT value FROM meta WHERE key = 'epoch'").get()) {
    d.prepare("INSERT INTO meta (key, value) VALUES ('epoch', ?)").run(crypto.randomBytes(8).toString('hex'));
  }
  seqCounter = null;
}

/**
 * Identifies this database. A device whose stored epoch differs (the server
 * was restored from an older backup, or reset) throws its sync cursor away
 * and downloads everything again.
 */
function getEpoch() {
  return getDb().prepare("SELECT value FROM meta WHERE key = 'epoch'").get().value;
}

// The sync cursor: one strictly increasing counter across every synced table,
// so "everything after N" is a single number and pages cut cleanly.
let seqCounter = null;
function nextSeq() {
  if (seqCounter === null) {
    const d = getDb();
    seqCounter = 0;
    for (const name of Object.keys(TABLES)) {
      const m = d.prepare(`SELECT MAX(seq) AS m FROM ${name}`).get().m || 0;
      if (m > seqCounter) seqCounter = m;
    }
  }
  seqCounter += 1;
  return seqCounter;
}

// Strictly increasing ISO timestamps for created_at etc.
let lastMs = 0;
function nowIso() {
  lastMs = Math.max(Date.now(), lastMs + 1);
  return new Date(lastMs).toISOString();
}

module.exports = { getDb, initDb, closeDb, getEpoch, nextSeq, nowIso };
