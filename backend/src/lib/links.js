// Provider <-> client links: creating one, and making a newly active one's
// rows visible to both sides.

const crypto = require('crypto');
const { nextSeq, nowIso } = require('../db');

function insertLink(db, { providerId, clientId, status, username, activated, createdByProvider, venueId = null, viaLink = false }) {
  const id = `l${crypto.randomUUID().replace(/-/g, '')}`;
  const t = nowIso();
  db.prepare(
    `INSERT INTO links (id, seq, fts, is_deleted, created_at, provider_id, client_id, status, client_username,
       client_activated, created_by_provider, via_link, requested_at, responded_at, venue_id, provider_archived)
     VALUES (?, ?, '{}', 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
  ).run(id, nextSeq(), t, providerId, clientId, status, username, activated ? 1 : 0, createdByProvider ? 1 : 0, viaLink ? 1 : 0, t, status === 'active' ? t : '', venueId);
  return db.prepare('SELECT * FROM links WHERE id = ?').get(id);
}

/**
 * A link just became active: rows that only now become visible to the other
 * side may be older than that side's sync cursor, so they are sent again.
 */
function revealLinked(ctx, providerId, clientId) {
  ctx.touch('client_profiles', 'id = ?', [clientId]);
  ctx.touch('provider_profiles', 'id = ?', [providerId]);
  ctx.touch('venues', 'provider_id = ?', [providerId]);
  for (const t of ['appointments', 'appointment_notes', 'client_notes', 'plans', 'plan_items', 'payment_plans', 'payments']) {
    ctx.touch(t, 'provider_id = ? AND client_id = ?', [providerId, clientId]);
  }
  ctx.affect([providerId, clientId]);
}

module.exports = { insertLink, revealLinked };
