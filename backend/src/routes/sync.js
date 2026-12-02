const express = require('express');
const { pull, push } = require('../sync/engine');
const { fanout } = require('../lib/fanout');
const { ipOf } = require('../lib/audit');
const { createLimiter } = require('../lib/rateLimit');

const router = express.Router();

// A device back from a long time offline sends its changes in batches; nobody
// types thousands of them in ten minutes.
const changes = createLimiter({ windowMs: 10 * 60 * 1000, limit: Number(process.env.SYNC_CHANGES_PER_10_MIN || 3000) });

// Every answer carries the server's clock (`now`, ms): devices stamp their
// edits with it corrected for their own clock's error, so a phone set to the
// wrong time doesn't silently lose (or win) conflicts.

router.get('/pull', (req, res) => {
  const since = Math.max(0, parseInt(req.query.since, 10) || 0);
  res.json({ ...pull(req.user, since), now: Date.now() });
});

router.post('/push', (req, res) => {
  // Refused as a whole: the device keeps its changes and tries again later.
  if (changes.blocked(req.user.id)) return res.status(429).json({ error: 'Too many changes at once. Try again in a few minutes.', code: 'rate_limited' });
  changes.add(req.user.id, Array.isArray(req.body?.mutations) ? Math.min(req.body.mutations.length, 500) : 0);
  const { results, effects } = push(req.user, req.body?.mutations, { ip: ipOf(req) });
  fanout(effects);
  res.json({ results, now: Date.now() });
});

module.exports = router;
