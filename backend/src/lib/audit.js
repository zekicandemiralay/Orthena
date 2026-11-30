// The audit log: who opened or changed which client's record, sign-ins,
// password resets, consent and admin actions. Never the values themselves —
// only what kind of thing happened, to what, by whom, from where.
//
// Write inside the same transaction as the change it records, so a change
// can't happen without its entry (and a rolled-back one leaves none).

const { getDb, nowIso } = require('../db');
const { nameOf } = require('./names');

const ipOf = (req) => (req ? req.get?.('x-real-ip') || req.ip || null : null);

/**
 * entry: { actor: {id, kind} | null, action, clientId?, target?, details?, ip? }
 */
function audit(db, { actor, action, clientId = null, target = null, details = {}, ip = null }) {
  (db || getDb())
    .prepare('INSERT INTO audit_log (at, actor_id, actor_kind, action, client_id, target, details, ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(nowIso(), actor?.id || null, actor?.kind || null, action, clientId, target, JSON.stringify(details || {}), ip ? String(ip).slice(0, 64) : null);
}

/** Same, taking the actor and address from a request. */
function auditReq(req, action, extra = {}) {
  audit(extra.db || null, { actor: req.user ? { id: req.user.id, kind: req.user.kind } : extra.actor || null, ip: ipOf(req), action, ...extra });
}

/** Rows for display: actor and client names resolved, details parsed. */
function describe(db, rows) {
  const names = new Map();
  const name = (id) => {
    if (!id) return null;
    if (!names.has(id)) {
      const a = db.prepare('SELECT username FROM accounts WHERE id = ?').get(id);
      names.set(id, a ? { name: nameOf(db, id), username: a.username } : { name: '?', username: '?' });
    }
    return names.get(id);
  };
  return rows.map((r) => {
    let details = {};
    try {
      details = JSON.parse(r.details || '{}');
    } catch {
      /* keep empty */
    }
    return {
      id: r.id,
      at: r.at,
      action: r.action,
      actor: r.actor_id ? { id: r.actor_id, kind: r.actor_kind, ...name(r.actor_id) } : null,
      client: r.client_id ? { id: r.client_id, ...name(r.client_id) } : null,
      target: r.target,
      details,
      ip: r.ip,
    };
  });
}

module.exports = { audit, auditReq, describe, ipOf };
