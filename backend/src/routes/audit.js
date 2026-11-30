// Record views reported by the app: opening a client's record happens on the
// device (from its offline copy), so the app queues "viewed" events and sends
// them with its next sync. Only views of a provider's own clients are kept.

const express = require('express');
const { getDb } = require('../db');
const { activeLink } = require('../sync/tables');
const { audit, ipOf } = require('../lib/audit');
const { validId, validIso } = require('../sync/fields');

const router = express.Router();

router.post('/views', (req, res) => {
  if (req.user.kind !== 'provider') return res.json({ ok: true, saved: 0 });
  const events = Array.isArray(req.body?.events) ? req.body.events.slice(0, 200) : [];
  const db = getDb();
  let saved = 0;
  db.transaction(() => {
    for (const e of events) {
      if (!validId(e?.client_id) || !activeLink(db, req.user.id, e.client_id)) continue;
      audit(db, {
        actor: req.user,
        action: 'record_view',
        clientId: e.client_id,
        target: typeof e.section === 'string' ? e.section.slice(0, 40) : null,
        details: validIso(e.at) ? { viewed_at: new Date(e.at).toISOString() } : {},
        ip: ipOf(req),
      });
      saved++;
    }
  })();
  res.json({ ok: true, saved });
});

module.exports = router;
