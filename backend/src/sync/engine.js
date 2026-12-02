// Offline-first sync with FIELD-LEVEL last-write-wins.
//
// Devices keep a full local copy of what their account may see and queue
// their edits in an outbox. A mutation carries only the fields that changed,
// each with the time it was changed on the device:
//
//   { table, id, fields: { status: 'cancelled', cancel_reason: '…' },
//     fts: { status: '2026-…Z', cancel_reason: '2026-…Z' } }
//
// The server keeps, per row, the time each field was last changed (fts). A
// field is applied when its edit is at least as new as the stored one. So a
// provider moving an appointment and the client cancelling it at the same time
// BOTH land — neither overwrites the other's field — and a retried request is
// harmless (same timestamps, same result).
//
// Every write gets the next value of one global counter (seq). A device pulls
// "everything I may see with seq > my cursor". Rows a device may know about
// but not see (a private note, a declined request) are sent as bare tombstones
// so a change of visibility also reaches devices that already had the row.

const { getDb, nextSeq, nowIso, getEpoch } = require('../db');
const { TABLES, TABLE_NAMES } = require('./tables');
const { check, validId, validIso } = require('./fields');
const { audit } = require('../lib/audit');

const PAGE_LIMIT = 1000;
const MAX_MUTATIONS = 500;
const FUTURE_SLACK_MS = 2 * 60 * 1000;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * A device clock running fast must not make its edits win forever: clamp to
 * the server's now (plus a little slack). Missing/invalid → server now.
 */
function clampTs(ts, now) {
  if (!validIso(ts)) return new Date(now).toISOString();
  const ms = Date.parse(ts);
  return new Date(Math.min(ms, now + FUTURE_SLACK_MS)).toISOString();
}

function jsonCols(spec) {
  return Object.entries({ ...spec.server, ...spec.fields })
    .filter(([, t]) => t.kind === 'json')
    .map(([c]) => c);
}

/** A row as a given user receives it. */
function outRow(user, table, row) {
  const spec = TABLES[table];
  if (spec.redact && spec.redact(user, row)) return { id: row.id, seq: row.seq, is_deleted: 1, redacted: 1, fts: {} };
  // A deleted row travels as a bare tombstone: devices only need to drop it,
  // and its contents must not reach a device that never had them.
  if (row.is_deleted) return { id: row.id, seq: row.seq, is_deleted: 1, fts: {} };
  const out = { ...row, fts: safeParse(row.fts) };
  for (const c of jsonCols(spec)) out[c] = safeParse(row[c]);
  return out;
}

function safeParse(text) {
  try {
    return JSON.parse(text || '{}');
  } catch {
    return {};
  }
}

// ---- pull ------------------------------------------------------------------------

function pull(user, since, limit = PAGE_LIMIT) {
  const db = getDb();
  const all = [];
  for (const name of TABLE_NAMES) {
    const [where, params] = TABLES[name].pull(user);
    const rows = db
      .prepare(`SELECT * FROM ${name} WHERE seq > ? AND (${where}) ORDER BY seq ASC LIMIT ?`)
      .all(since, ...params, limit + 1);
    for (const r of rows) all.push([name, r]);
  }
  // Each table returned its own first limit+1 rows, so the overall first
  // `limit` rows are all here; anything later comes with the next page.
  all.sort((a, b) => a[1].seq - b[1].seq);
  const hasMore = all.length > limit;
  const page = hasMore ? all.slice(0, limit) : all;
  const cursor = page.length ? page[page.length - 1][1].seq : since;

  const rows = Object.fromEntries(TABLE_NAMES.map((t) => [t, []]));
  for (const [name, r] of page) rows[name].push(outRow(user, name, r));
  return { epoch: getEpoch(), cursor, hasMore, rows };
}

// ---- side effects -------------------------------------------------------------------

/**
 * Collects what a write caused, so it can be sent out after the transaction
 * commits: which accounts' devices should sync now, and new notifications.
 */
function makeEffects() {
  return { affected: new Set(), notifications: [] };
}

function makeCtx(db, user, effects, ip = null) {
  const now = Date.now();
  const ctx = {
    db,
    user,
    now,
    ip,
    affect(idsList) {
      for (const id of idsList) if (id) effects.affected.add(id);
    },
    /** Create a notification for one account (never for the actor themself). */
    notify(recipientId, kind, params, priority = 'normal') {
      if (!recipientId || recipientId === user?.id) return;
      // After a connection ended, what the business still does with its records is not announced to that client.
      if (kind !== 'provider_removed' && params?.client_id === recipientId && params.provider_id) {
        const ended = db.prepare("SELECT 1 FROM links WHERE provider_id = ? AND client_id = ? AND status = 'ended'").get(params.provider_id, recipientId);
        if (ended) return;
      }
      const row = createNotification(db, recipientId, kind, params, priority, user?.id || null);
      effects.notifications.push(row);
      effects.affected.add(recipientId);
    },
    /** Re-send rows (bump seq), optionally setting server-side columns too. */
    touch(table, where, params, set = {}) {
      touchRows(db, table, where, params, set, effects);
    },
  };
  return ctx;
}

/** One audit entry per synced change: table, row and WHICH fields — never their values. */
function auditChange(ctx, table, row, op, fields) {
  if (table === 'notifications') return; // marking one's own notifications read isn't record access
  audit(ctx.db, {
    actor: ctx.user ? { id: ctx.user.id, kind: ctx.user.kind } : null,
    action: 'record_change',
    clientId: table === 'client_profiles' ? row.id : row.client_id || null,
    target: `${table}:${row.id}`,
    details: { table, op, fields },
    ip: ctx.ip,
  });
}

function createNotification(db, recipientId, kind, params, priority, actorId) {
  const row = {
    id: `n${require('crypto').randomUUID().replace(/-/g, '')}`,
    seq: nextSeq(),
    fts: '{}',
    is_deleted: 0,
    created_at: nowIso(),
    recipient_id: recipientId,
    kind,
    params: JSON.stringify(params || {}),
    priority,
    actor_id: actorId,
    read_at: '',
  };
  db.prepare(
    `INSERT INTO notifications (id, seq, fts, is_deleted, created_at, recipient_id, kind, params, priority, actor_id, read_at)
     VALUES (@id, @seq, @fts, @is_deleted, @created_at, @recipient_id, @kind, @params, @priority, @actor_id, @read_at)`
  ).run(row);
  return row;
}

function touchRows(db, table, where, params, set, effects) {
  if (!TABLES[table]) throw new Error(`unknown table ${table}`);
  const rows = db.prepare(`SELECT * FROM ${table} WHERE ${where}`).all(...params);
  const setCols = Object.keys(set);
  const stmt = db.prepare(
    `UPDATE ${table} SET seq = ?${setCols.map((c) => `, ${c} = ?`).join('')} WHERE id = ?`
  );
  for (const r of rows) {
    stmt.run(nextSeq(), ...setCols.map((c) => set[c]), r.id);
    if (effects) for (const id of TABLES[table].audience(db, { ...r, ...set })) effects.affected.add(id);
  }
  return rows.length;
}

// ---- push --------------------------------------------------------------------------

function columnsOf(spec) {
  return ['seq', 'fts', 'is_deleted', 'created_at', ...Object.keys(spec.scope), ...Object.keys(spec.server), ...Object.keys(spec.fields)];
}

function insertRow(db, table, row) {
  const cols = ['id', ...columnsOf(TABLES[table])];
  db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((c) => `@${c}`).join(', ')})`).run(
    Object.fromEntries(cols.map((c) => [c, row[c]]))
  );
}

function updateRow(db, table, row) {
  const cols = columnsOf(TABLES[table]);
  db.prepare(`UPDATE ${table} SET ${cols.map((c) => `${c} = @${c}`).join(', ')} WHERE id = @id`).run(
    Object.fromEntries(['id', ...cols].map((c) => [c, row[c]]))
  );
}

// How many records one account may hold: far above what a real business needs,
// and very little until the email address is confirmed.
const BUSINESS_TABLES = ['venues', 'appointments', 'appointment_notes', 'client_notes', 'plans', 'plan_items', 'payment_plans', 'payments'];

function recordsLeft(db, user) {
  const env = (name, def) => Number(process.env[name] || def);
  const limit =
    user.trusted === false
      ? env('MAX_RECORDS_UNCONFIRMED', 100)
      : user.kind === 'provider'
        ? env('MAX_RECORDS_PER_BUSINESS', 200000)
        : env('MAX_RECORDS_PER_CLIENT', 5000);
  const count = (table, column) => db.prepare(`SELECT COUNT(*) AS c FROM ${table} WHERE ${column} = ?`).get(user.id).c;
  const used = user.kind === 'provider' ? BUSINESS_TABLES.reduce((n, t) => n + count(t, 'provider_id'), 0) : count('appointment_notes', 'author_id');
  return limit - used;
}

function applyOne(db, user, m, ctx, quota) {
  const table = m?.table;
  const spec = TABLES[table];
  if (!spec || !validId(m.id)) return { table, id: m?.id, status: 'invalid' };
  const fields = isObj(m.fields) ? m.fields : {};
  const ftsIn = isObj(m.fts) ? m.fts : {};
  const tsOf = (f) => clampTs(ftsIn[f] ?? m.ts, ctx.now);
  const base = { table, id: m.id };

  const existing = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(m.id);

  // ---- create
  if (!existing) {
    // Created and deleted again before it ever reached the server.
    if (fields.is_deleted) return { ...base, status: 'ok', row: null };
    const c = spec.create ? spec.create(db, user, fields, m.id) : null;
    if (!c) return { ...base, status: 'forbidden', row: null };
    if (c.status) return { ...base, status: c.status, row: null };
    if (quota.left() <= 0) return { ...base, status: 'forbidden', row: null };

    const row = { id: m.id, is_deleted: 0, created_at: validIso(fields.created_at) ? new Date(fields.created_at).toISOString() : nowIso() };
    for (const col of Object.keys(spec.scope)) {
      if (typeof c.scope[col] !== 'string') return { ...base, status: 'invalid', row: null };
      row[col] = c.scope[col];
    }
    for (const [col, type] of Object.entries(spec.server)) row[col] = c.server?.[col] ?? type.def;
    for (const [col, type] of Object.entries(spec.fields)) row[col] = type.def;

    const allowed = new Set(spec.writable(db, user, row) || []);
    const fts = {};
    for (const [f, v] of Object.entries(fields)) {
      if (!spec.fields[f] || !allowed.has(f)) continue;
      const r = check(spec.fields[f], v);
      if (!r.ok) return { ...base, status: 'invalid', row: null };
      row[f] = r.value;
      fts[f] = tsOf(f);
    }
    if (spec.validate && !spec.validate(db, user, null, row, tsOf)) return { ...base, status: 'invalid', row: null };
    spec.beforeSave?.(user, null, row, ctx.now);
    row.seq = nextSeq();
    row.fts = JSON.stringify(fts);
    insertRow(db, table, row);
    quota.use();
    spec.afterWrite?.(ctx, null, row);
    auditChange(ctx, table, row, 'create', Object.keys(fts));
    ctx.affect(spec.audience(db, row));
    return { ...base, status: 'ok', row: outRow(user, table, row) };
  }

  // ---- update / delete
  const canSee = canRead(db, user, table, existing);
  const allowed = new Set(spec.writable(db, user, existing) || []);
  if (spec.deletable?.(user, existing)) allowed.add('is_deleted');
  if (!allowed.size) return { ...base, status: 'forbidden', row: canSee ? outRow(user, table, existing) : null };

  const fts = safeParse(existing.fts);
  const next = { ...existing };
  let applied = 0;
  let refused = 0;
  const changed = [];
  for (const [f, v] of Object.entries(fields)) {
    let value;
    if (f === 'is_deleted') {
      if (!allowed.has(f)) {
        refused++;
        continue;
      }
      value = v ? 1 : 0;
    } else {
      if (!spec.fields[f]) continue;
      if (!allowed.has(f)) {
        refused++;
        continue;
      }
      const r = check(spec.fields[f], v);
      if (!r.ok) return { ...base, status: 'invalid', row: outRow(user, table, existing) };
      value = r.value;
    }
    const ts = tsOf(f);
    if (fts[f] && fts[f] > ts) continue; // a newer edit of this field is already here
    next[f] = value;
    fts[f] = ts;
    applied++;
    if (f !== 'is_deleted') changed.push(f);
  }
  if (!applied) {
    return { ...base, status: refused ? 'forbidden' : 'stale', row: outRow(user, table, existing) };
  }
  if (spec.validate && !spec.validate(db, user, existing, next, tsOf)) {
    return { ...base, status: 'invalid', row: outRow(user, table, existing) };
  }
  spec.beforeSave?.(user, existing, next, ctx.now);
  next.seq = nextSeq();
  next.fts = JSON.stringify(fts);
  updateRow(db, table, next);
  spec.afterWrite?.(ctx, existing, next);
  auditChange(ctx, table, next, next.is_deleted && !existing.is_deleted ? 'delete' : 'update', changed);
  ctx.affect(spec.audience(db, next));
  return { ...base, status: 'ok', row: outRow(user, table, next) };
}

function canRead(db, user, table, row) {
  const [where, params] = TABLES[table].pull(user);
  return !!db.prepare(`SELECT 1 FROM ${table} WHERE id = ? AND (${where})`).get(row.id, ...params);
}

/**
 * Apply a batch of mutations in order (a parent row is always queued before
 * its children). Each mutation runs in its own savepoint: one that fails is
 * reported and the rest of the batch still applies.
 */
function push(user, mutations, opts = {}) {
  const db = getDb();
  const list = Array.isArray(mutations) ? mutations.slice(0, MAX_MUTATIONS) : [];
  const effects = makeEffects();
  const results = [];
  let left = null; // counted once, and only when something is created
  const quota = { left: () => (left ??= recordsLeft(db, user)), use: () => (left -= 1) };
  db.transaction(() => {
    for (const m of list) {
      const local = makeEffects();
      const ctx = makeCtx(db, user, local, opts.ip || null);
      try {
        const result = db.transaction(() => applyOne(db, user, m, ctx, quota))();
        results.push(result);
        for (const id of local.affected) effects.affected.add(id);
        effects.notifications.push(...local.notifications);
      } catch (err) {
        console.error('sync push failed for', m?.table, m?.id, err);
        results.push({ table: m?.table, id: m?.id, status: 'error' });
      }
    }
  })();
  return { results, effects };
}

/** Run server-side writes (API actions) with the same side-effect handling. */
function runServerWrite(user, fn, opts = {}) {
  const db = getDb();
  const effects = makeEffects();
  const ctx = makeCtx(db, user, effects, opts.ip || null);
  const result = db.transaction(() => fn(ctx))();
  return { result, effects };
}

module.exports = { pull, push, runServerWrite, touchRows, outRow, createNotification, PAGE_LIMIT };
