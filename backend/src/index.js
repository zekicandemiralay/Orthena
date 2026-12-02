const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { initDb, getDb, nextSeq, nowIso } = require('./db');
const { requireAuth, requireProvider, requireClient, requireAdmin, requireConsent } = require('./middleware/auth');
const { prune } = require('./lib/maintenance');
const { startJobs } = require('./lib/jobs');
const { startNightlyBackups } = require('./lib/backup');

const app = express();
const PORT = process.env.PORT || 3011;

app.set('trust proxy', true);

// Cross-origin calls with the session cookie are allowed only from the app
// itself and the Android app (its pages are served from https://localhost) —
// not from any website, which could otherwise act as a signed-in provider.
// Same-origin requests through nginx don't need CORS at all.
function allowedOrigins() {
  const list = new Set(['https://localhost', 'capacitor://localhost']);
  try {
    list.add(new URL(process.env.PUBLIC_URL || 'https://quarcnet0.tail84500c.ts.net:4011').origin);
  } catch {
    /* ignore a malformed PUBLIC_URL */
  }
  for (const o of String(process.env.CORS_ORIGINS || '').split(',')) if (o.trim()) list.add(o.trim());
  return list;
}
const ORIGINS = allowedOrigins();
const DEV_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const originAllowed = (origin) => ORIGINS.has(origin) || (process.env.SECURE_COOKIE !== 'true' && DEV_ORIGIN.test(origin));
app.disable('x-powered-by');
app.use(cors({ credentials: true, origin: (origin, cb) => cb(null, !origin || originAllowed(origin)) }));
// CORS only stops another website from READING answers. A browser still sends
// the session cookie with a request that website makes, so anything that
// changes something is refused when it comes from a foreign origin.
app.use((req, res, next) => {
  const origin = req.get('origin');
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || !origin || originAllowed(origin)) return next();
  res.status(403).json({ error: 'Cross-site request refused', code: 'forbidden' });
});
app.use(express.json({ limit: '8mb' }));
app.use(cookieParser());

app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'orthena-backend' }));

// The installed apps (Android, desktop) ask this on start: below MIN_APP_VERSION
// they show "Update required" instead of running against a server they no
// longer fit. Empty = no requirement. Public: nothing secret in it.
app.get('/api/app', (_req, res) => {
  const min = String(process.env.MIN_APP_VERSION || '').trim().replace(/^v/, '');
  res.json({ minVersion: /^\d+\.\d+\.\d+$/.test(min) ? min : null });
});

app.use('/api/auth', require('./routes/auth'));
// Clients' records only after consent to the current KVKK texts (/api/privacy).
app.use('/api/sync', requireAuth, requireConsent, require('./routes/sync'));
app.use('/api/provider', requireProvider, require('./routes/provider'));
app.use('/api/client', requireClient, requireConsent, require('./routes/client'));
app.use('/api/admin', requireAdmin, require('./routes/admin'));
app.use('/api/notify', require('./routes/notify'));
app.use('/api/privacy', require('./routes/privacy'));
app.use('/api/audit', requireAuth, require('./routes/audit'));
app.use('/api/join', require('./routes/join'));
app.use('/api/safety', requireAuth, require('./routes/safety'));
// Public legal pages as plain HTML (nginx maps /privacy, /terms, /support, /delete-account here).
app.use('/pages', require('./routes/pages'));

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found', code: 'not_found' }));

app.use((err, _req, res, _next) => {
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Request too large', code: 'too_large' });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON', code: 'invalid' });
  console.error(err);
  res.status(500).json({ error: 'Internal error', code: 'server_error' });
});

/**
 * The first admin provider, created when no admin exists. With no
 * ADMIN_PASSWORD set, a random one is printed once to the logs.
 */
function ensureAdmin() {
  const db = getDb();
  if (db.prepare("SELECT 1 FROM accounts WHERE kind = 'provider' AND is_admin = 1").get()) return;
  const username = String(process.env.ADMIN_USERNAME || 'admin').trim().toLowerCase();
  const clash = db.prepare('SELECT * FROM accounts WHERE username = ?').get(username);
  if (clash) {
    if (clash.kind === 'provider') db.prepare('UPDATE accounts SET is_admin = 1 WHERE id = ?').run(clash.id);
    else console.error(`ADMIN_USERNAME "${username}" belongs to a client account; pick another name.`);
    return;
  }
  let password = process.env.ADMIN_PASSWORD;
  if (!password) {
    password = crypto.randomBytes(9).toString('base64url');
    console.log('\n╔══════════════════════════════════════════════╗');
    console.log('║   Orthena — first admin                      ║');
    console.log(`║   Username : ${username.padEnd(32)}║`);
    console.log(`║   Password : ${password.padEnd(32)}║`);
    console.log('║   Save this — it will not be shown again      ║');
    console.log('╚══════════════════════════════════════════════╝\n');
  }
  const id = crypto.randomUUID();
  const t = nowIso();
  db.transaction(() => {
    // ADMIN_EMAIL (optional) lets the admin sign in with it and reset a forgotten password by email.
    const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase() || null;
    db.prepare(
      `INSERT INTO accounts (id, username, kind, is_admin, status, password_hash, email, email_verified_at, created_at, activated_at)
       VALUES (?, ?, 'provider', 1, 'active', ?, ?, ?, ?, ?)`
    ).run(id, username, bcrypt.hashSync(password, 11), email, email ? t : null, t, t);
    db.prepare("INSERT INTO provider_profiles (id, seq, fts, is_deleted, created_at) VALUES (?, ?, '{}', 0, ?)").run(id, nextSeq(), t);
  })();
}

function housekeeping() {
  try {
    prune();
  } catch (e) {
    console.error('housekeeping failed:', e.message);
  }
}

initDb();
ensureAdmin();

if (require.main === module) {
  if (!process.env.APP_SECRET) console.warn('APP_SECRET is not set — using an insecure development secret.');
  if (!process.env.SMTP_HOST) console.warn('SMTP is not set up: emails (sign-up and reset codes) are written to this log instead. Fine for testing only.');
  housekeeping();
  setInterval(housekeeping, 24 * 3600 * 1000).unref();
  startJobs(); // providers' morning summaries
  startNightlyBackups();
  app.listen(PORT, () => console.log(`Orthena backend listening on :${PORT}`));
}

module.exports = app;
