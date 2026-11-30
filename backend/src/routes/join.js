// Public: what a provider's join link shows before anyone signs in (who you
// are about to connect to). Only what the provider shows their clients anyway.

const express = require('express');
const { getDb } = require('../db');
const A = require('../lib/accounts');
const { providerName } = require('../lib/names');
const { createLimiter, ipOf } = require('../lib/rateLimit');

const router = express.Router();
const limiter = createLimiter({ windowMs: 10 * 60 * 1000, limit: 120 });

router.get('/:token', (req, res) => {
  const ip = ipOf(req);
  if (limiter.blocked(ip)) return res.status(429).json({ error: 'Too many requests', code: 'rate_limited' });
  limiter.fail(ip);
  const db = getDb();
  const token = String(req.params.token || '').slice(0, 64);
  const provider = db.prepare("SELECT * FROM accounts WHERE join_token = ? AND kind = 'provider' AND status = 'active'").get(token);
  if (!provider || !A.isTrusted(provider)) return res.status(404).json({ error: 'This link is no longer valid.', code: 'invalid_link' });
  const p = db.prepare('SELECT business_name, profession, photo FROM provider_profiles WHERE id = ?').get(provider.id) || {};
  res.json({
    provider: {
      id: provider.id,
      name: providerName(db, provider.id),
      business_name: p.business_name || '',
      profession: p.profession || '',
      photo: p.photo || '',
    },
  });
});

module.exports = router;
