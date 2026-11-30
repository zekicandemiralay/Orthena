const express = require('express');
const { pull, push } = require('../sync/engine');
const { fanout } = require('../lib/fanout');
const { ipOf } = require('../lib/audit');

const router = express.Router();

// Every answer carries the server's clock (`now`, ms): devices stamp their
// edits with it corrected for their own clock's error, so a phone set to the
// wrong time doesn't silently lose (or win) conflicts.

router.get('/pull', (req, res) => {
  const since = Math.max(0, parseInt(req.query.since, 10) || 0);
  res.json({ ...pull(req.user, since), now: Date.now() });
});

router.post('/push', (req, res) => {
  const { results, effects } = push(req.user, req.body?.mutations, { ip: ipOf(req) });
  fanout(effects);
  res.json({ results, now: Date.now() });
});

module.exports = router;
