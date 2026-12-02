// Public, server-rendered pages: GET /pages/privacy | terms | support | delete-account
// (?lang=en for English; Turkish otherwise). nginx maps /privacy etc. here.
// See lib/publicPages.js for why they exist.

const express = require('express');
const { getDb } = require('../db');
const P = require('../lib/privacy');
const { SLUGS, renderPage } = require('../lib/publicPages');
const { createLimiter, ipOf } = require('../lib/rateLimit');

const router = express.Router();
const limiter = createLimiter({ windowMs: 10 * 60 * 1000, limit: 300 });

router.get('/:slug', (req, res, next) => {
  const slug = req.params.slug;
  if (!SLUGS.includes(slug)) return next();
  const ip = ipOf(req);
  if (limiter.blocked(ip)) return res.status(429).type('text/plain').send('Too many requests');
  limiter.fail(ip);

  const texts = P.textsOf(P.loadSettings(getDb()));
  // The operator's contact address (Administration → KVKK), else SUPPORT_EMAIL from the server's .env.
  const contact = texts.controller.email || String(process.env.SUPPORT_EMAIL || '').trim();
  const lang = req.query.lang === 'en' ? 'en' : 'tr';
  const html = renderPage(slug, lang, { notice: texts.notice, terms: texts.terms, contact, baseUrl: process.env.PUBLIC_URL || '' });
  res
    .set({
      'Cache-Control': 'no-cache', // the admin can edit the texts; the ETag keeps revalidation cheap
      // A page with no scripts at all; nginx adds its own security headers next to this one.
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    })
    .type('html')
    .send(html);
});

module.exports = router;
