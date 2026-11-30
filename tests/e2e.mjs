// Browser test: the real backend + the production build, driven in headless
// Chrome as a provider (desktop) and a client (phone) at the same time.
//
//   cd frontend && npm run build && cd ../tests && npm install && npm test
//
// Screenshots go to $E2E_OUT (default: ./out). Ports 39921 / 44184 so nothing
// collides with a developer's own servers.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.env.E2E_OUT || path.join(ROOT, 'tests', 'out');
const API_PORT = 39921;
const WEB_PORT = 44184;
const WEB = `http://localhost:${WEB_PORT}`;
const CHROME =
  process.env.CHROME ||
  [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find((p) => fs.existsSync(p));

fs.mkdirSync(OUT, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-e2e-'));
const procs = [];
let failures = 0;
let step = 0;
const errors = [];
const pages = {}; // who -> page, for screenshots when a check fails

function log(msg) {
  console.log(`  ${msg}`);
}
async function check(name, fn) {
  step++;
  const t0 = Date.now();
  try {
    await fn();
    console.log(`✔ ${step}. ${name} (${Date.now() - t0} ms)`);
  } catch (e) {
    failures++;
    const where = (e.stack || '').split('\n').find((l) => l.includes('e2e.mjs'))?.trim() || '';
    console.log(`✖ ${step}. ${name}\n    ${e.message.split('\n')[0]}\n    ${where}`);
    for (const [who, page] of Object.entries(pages)) {
      await page.screenshot({ path: path.join(OUT, `fail-${String(step).padStart(2, '0')}-${who}.png`) }).catch(() => {});
    }
  }
}

function start(cmd, args, opts, ready) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { ...opts, shell: process.platform === 'win32' });
    procs.push(p);
    let out = '';
    const onData = (d) => {
      out += d;
      if (process.env.E2E_DEBUG) process.stdout.write(d);
      if (ready.test(out)) resolve(p);
    };
    p.stdout.on('data', onData);
    p.stderr.on('data', onData);
    p.on('exit', (code) => reject(new Error(`${cmd} exited ${code}\n${out}`)));
    setTimeout(() => reject(new Error(`${cmd} did not start:\n${out}`)), 60000);
  });
}

// ---- page helpers ------------------------------------------------------------------------

const X = (xpath) => `::-p-xpath(${xpath})`;
const btn = (text) => X(`//button[normalize-space()="${text}"]`);
const field = (label, tag = 'input') => X(`//${tag}[@id=//label[.//span[normalize-space()="${label}"]]/@for]`);
const tab = (text) => X(`//button[@role="tab"][normalize-space()="${text}"]`);

async function setValue(page, selector, value) {
  const el = await page.waitForSelector(selector, { timeout: 8000 });
  await el.evaluate((node, v) => {
    const proto = node.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : node.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(node, v);
    node.dispatchEvent(new Event('input', { bubbles: true }));
    node.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}
async function type(page, selector, text) {
  const el = await page.waitForSelector(selector, { timeout: 8000 });
  try {
    await el.click({ clickCount: 3 });
  } catch {
    // Puppeteer sometimes finds no click point for a field inside a scrolling
    // sheet on an emulated phone; focusing it is what the tap would do.
    await el.evaluate((node) => {
      node.scrollIntoView({ block: 'center' });
      node.focus();
      node.select?.();
    });
  }
  await el.type(text, { delay: 5 });
}
async function click(page, selector, timeout = 8000) {
  const el = await page.waitForSelector(selector, { visible: true, timeout });
  // Sheets slide in: while one is still moving (slower CI machines catch it mid-way) Puppeteer
  // can't find a point to click. Give it a moment and retry; finally click it directly.
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      await el.click();
      return;
    } catch (e) {
      if (!/not clickable|not an Element|detached/i.test(e.message)) throw e;
      await pause(250);
    }
  }
  await el.evaluate((node) => node.click());
}
// Case-insensitive: section titles are upper-cased by CSS, and innerText returns them that way.
const waitText = (page, text, timeout = 10000) =>
  page.waitForFunction((t) => document.body.innerText.toLowerCase().includes(t.toLowerCase()), { timeout, polling: 100 }, text);
const noText = (page, text, timeout = 10000) =>
  page.waitForFunction((t) => !document.body.innerText.toLowerCase().includes(t.toLowerCase()), { timeout, polling: 100 }, text);
// A tap that toasts can't catch: phone toasts sit at the top of the screen, over whatever is there.
async function press(page, selector) {
  const el = await page.waitForSelector(selector, { visible: true, timeout: 8000 });
  await el.evaluate((node) => node.click());
}
const dialogsClosed = (page) => page.waitForFunction(() => !document.querySelector('[role="dialog"]'), { timeout: 8000, polling: 50 });
async function noSideways(page, where) {
  const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  if (sw > iw + 1) throw new Error(`${where}: the page is ${sw}px wide on a ${iw}px screen (scrolls sideways)`);
}
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

function watch(page, who) {
  page.on('pageerror', (e) => errors.push(`[${who}] ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const text = m.text();
    // Expected noise: the weather service / reverse geocoder may be unreachable in CI, and the
    // browser logs failed requests (401 before sign-in) by itself.
    if (/open-meteo|nominatim|Failed to load resource|ERR_|401|EventSource/i.test(text)) return;
    errors.push(`[${who}] ${text}`);
  });
}

// ---- run ----------------------------------------------------------------------------------

async function main() {
  if (!CHROME) throw new Error('No Chrome/Edge found; set CHROME=/path/to/chrome');
  if (!fs.existsSync(path.join(ROOT, 'frontend', 'dist', 'index.html'))) throw new Error('Build the frontend first: cd frontend && npm run build');

  await start(
    'node',
    ['src/index.js'],
    {
      cwd: path.join(ROOT, 'backend'),
      env: {
        ...process.env,
        PORT: String(API_PORT),
        DB_PATH: path.join(tmp, 'e2e.db'),
        APP_SECRET: 'e2e-secret',
        ADMIN_USERNAME: 'admin',
        ADMIN_PASSWORD: 'admin-pass-1',
        SECURE_COOKIE: 'false',
        PUBLIC_URL: WEB,
        // Only the "installed app" check below is affected: web pages are never blocked.
        MIN_APP_VERSION: '1.0.0',
      },
    },
    /listening on/
  );
  await start(
    'npx',
    ['vite', 'preview', '--port', String(WEB_PORT), '--strictPort'],
    { cwd: path.join(ROOT, 'frontend'), env: { ...process.env, VITE_API_PROXY_TARGET: `http://localhost:${API_PORT}` } },
    /Local/ // vite colours the address, so match the label
  );

  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--no-first-run', '--lang=en-GB', ...(process.env.CI ? ['--no-sandbox'] : [])],
  });
  const docCtx = await browser.createBrowserContext();
  const patCtx = await browser.createBrowserContext();
  for (const ctx of [docCtx, patCtx]) await ctx.overridePermissions(WEB, ['geolocation', 'notifications']);

  const doc = await docCtx.newPage();
  await doc.setViewport({ width: 1366, height: 900 });
  // The provider's screenshots in the light theme, the client's in the dark one.
  await doc.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);

  await doc.setGeolocation({ latitude: 40.987, longitude: 29.03 });
  watch(doc, 'provider');
  const inflight = new Map();
  doc.on('request', (r) => inflight.set(r, `${r.method()} ${new URL(r.url()).pathname}`));
  doc.on('requestfinished', (r) => inflight.delete(r));
  doc.on('requestfailed', (r) => inflight.delete(r));
  pages.provider = doc;

  const pat = await patCtx.newPage();
  await pat.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await pat.setGeolocation({ latitude: 40.987, longitude: 29.03 });
  watch(pat, 'client');
  pages.client = pat;

  const S = {};

  await check('the app opens in Turkish; the language button switches to English', async () => {
    await pat.goto(`${WEB}/welcome`, { waitUntil: 'load' });
    await waitText(pat, 'QR kodu tara');
    await waitText(pat, 'Giriş yap');
    await shot(pat, '00-client-welcome-tr');
    // The rest of this test reads English text.
    for (const page of [pat, doc]) {
      if (page === doc) await doc.goto(`${WEB}/welcome`, { waitUntil: 'load' });
      await click(page, X('//button[normalize-space()="TR"]'));
      await waitText(page, 'Scan QR code');
    }
  });

  await check('sign-in screen offers Client / Provider', async () => {
    await shot(pat, '01-client-welcome');
    await click(doc, tab('Provider'));
  });

  await check('wrong role is explained', async () => {
    await click(doc, tab('Client'));
    await type(doc, field('Username'), 'admin');
    await type(doc, field('Password'), 'admin-pass-1');
    await click(doc, btn('Sign in'));
    await waitText(doc, 'This is a provider account.');
    await click(doc, btn('Sign in as provider'));
  });

  await check('admin provider signs in and is asked to set up the profile', async () => {
    await click(doc, btn('Sign in'));
    await doc.waitForFunction(() => location.pathname === '/setup', { timeout: 10000 });
    await waitText(doc, 'Welcome, provider!');
    await type(doc, field('First name'), 'Ayşe');
    await type(doc, field('Last name'), 'Kaya');
    await type(doc, field('Specialty'), 'Orthodontics');
    await type(doc, field('Venue name'), 'Moda Venue');
    await type(doc, field('Address'), 'Moda Cd. 12, Kadıköy');
    await shot(doc, '02-provider-setup');
    await click(doc, btn('Save and continue'));
    await doc.waitForFunction(() => location.pathname === '/', { timeout: 10000 });
    await waitText(doc, "Today's schedule");
  });

  await check('provider creates a client account and gets a QR + code', async () => {
    await doc.goto(`${WEB}/clients?add=1`, { waitUntil: 'load' });
    await type(doc, field('First name'), 'Ali');
    await type(doc, field('Last name'), 'Veli');
    await doc.waitForFunction(() => [...document.querySelectorAll('input')].some((i) => i.value === 'ali.veli'), { timeout: 5000 });
    await waitText(doc, 'Available ✓');
    await click(doc, btn('Create and show QR'));
    const codeEl = await doc.waitForSelector('[data-testid="activation-code"]', { timeout: 10000 });
    S.code = (await codeEl.evaluate((e) => e.textContent)).replace(/\D/g, '');
    if (!/^\d{6}$/.test(S.code)) throw new Error(`bad code ${S.code}`);
    await doc.waitForSelector('svg path', { timeout: 5000 });
    await shot(doc, '03-provider-client-qr');
    await click(doc, btn('Done'));
    await waitText(doc, 'Not signed in yet');
  });

  await check('client opens the QR link, sees their username, sets a password', async () => {
    await pat.goto(`${WEB}/activate?u=ali.veli&c=${S.code}`, { waitUntil: 'load' });
    await waitText(pat, 'Create your password');
    const shown = await pat.$eval('[data-testid="activation-username"]', (e) => e.textContent);
    if (shown !== 'ali.veli') throw new Error(`username shown: ${shown}`);
    await waitText(pat, 'Account created by Dr. Ayşe Kaya');
    await type(pat, field('New password'), 'client-pass-1');
    await type(pat, field('Repeat password'), 'client-pass-2');
    await waitText(pat, "The passwords don't match");
    // show-password toggle
    await click(pat, X('//button[@aria-label="Show password"]'));
    const visible = await pat.$$eval('input[type="text"]', (els) => els.some((e) => e.value === 'client-pass-1'));
    if (!visible) throw new Error('show password did not reveal it');
    await type(pat, field('Repeat password'), 'client-pass-1');
    await waitText(pat, 'Passwords match');
    await shot(pat, '04-client-create-password');
    await click(pat, btn('Save password and sign in'));
    await pat.waitForFunction(() => location.pathname === '/consent', { timeout: 10000 });
  });

  await check('KVKK: the client reads the notice and gives explicit consent before anything else', async () => {
    await waitText(pat, 'Your personal data');
    await waitText(pat, 'Information notice');
    await waitText(pat, 'Personal Data Protection Law');
    await noSideways(pat, 'consent');
    const disabled = await pat.$eval('[data-testid="consent-accept"]', (b) => b.disabled);
    if (!disabled) throw new Error('could continue without ticking the boxes');
    await click(pat, '#consent-read');
    await click(pat, '#consent-agree');
    await shot(pat, '04b-client-consent');
    await click(pat, '[data-testid="consent-accept"]');
    await pat.waitForFunction(() => location.pathname === '/setup', { timeout: 10000 });
  });

  await check('client fills in their information and picks the venue from the popup', async () => {
    await waitText(pat, 'Your account was created by');
    await waitText(pat, 'Dr. Ayşe Kaya');
    // The provider already chose the venue when creating the account; the client can still change it.
    await waitText(pat, 'Moda Venue');
    await click(pat, X('//label[.//span[normalize-space()="Where are you being treated?"]]/following-sibling::button'));
    await click(pat, X('//div[@role="dialog"]//button[.//span[normalize-space()="Moda Venue"]]'));
    await waitText(pat, 'Moda Venue');
    await setValue(pat, field('Date of birth'), '1990-05-17');
    const shownDob = await pat.$eval(field('Date of birth'), (e) => e.value);
    if (shownDob !== '17.05.1990') throw new Error(`date of birth shows "${shownDob}", expected 17.05.1990`);
    await type(pat, field('T.C. ID number'), '10000000147');
    await waitText(pat, "This isn't a valid T.C. ID number");
    await type(pat, field('T.C. ID number'), '10000000146');
    await noText(pat, "This isn't a valid T.C. ID number");
    await type(pat, field('Phone'), '+90 555 123 45 67');
    await type(pat, field('Allergies', 'textarea'), 'Penicillin');
    await shot(pat, '05-client-setup');
    await click(pat, btn('Save and continue'));
    await pat.waitForFunction(() => location.pathname === '/', { timeout: 10000 });
    await waitText(pat, 'No upcoming appointments');
    await noSideways(pat, 'client home');
    await shot(pat, '06-client-home-empty');
  });

  await check('the provider sees the client’s information (synced)', async () => {
    await doc.goto(`${WEB}/clients`, { waitUntil: 'load' });
    await click(doc, X('//button[.//div[normalize-space()="Ali Veli"]]'));
    await waitText(doc, 'Penicillin', 15000);
    await waitText(doc, '10000000146');
    S.clientUrl = doc.url();
    await shot(doc, '07-provider-client-overview');
  });

  await check('provider books an appointment for tomorrow 10:00', async () => {
    await doc.goto(`${WEB}/calendar`, { waitUntil: 'load' });
    await click(doc, X('//header//button[normalize-space()="New appointment"]'));
    await click(doc, X('//button[.//span[normalize-space()="Choose a client"]]'));
    await click(doc, X('//div[@role="dialog"]//button[.//span[normalize-space()="Ali Veli"]]'));
    const t = new Date(Date.now() + 86400000);
    S.date = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
    await setValue(doc, field('Date'), S.date);
    await setValue(doc, field('Time'), '10:00');
    // The provider's day is shown next to the form, with the new appointment on it.
    await doc.waitForSelector('[data-testid="editor-day"]', { visible: true });
    await waitText(doc, '10:00–10:30');
    await click(doc, btn('Check-up'));
    await type(doc, field('Details for the client', 'textarea'), 'Please come 10 minutes early.');
    await shot(doc, '08-provider-new-appointment');
    await click(doc, btn('Book appointment'));
    await waitText(doc, 'Appointment booked');
  });

  await check('the client’s phone shows it within seconds (live sync)', async () => {
    const t0 = Date.now();
    await waitText(pat, 'Next appointment', 15000);
    log(`appeared on the client's home after ${Date.now() - t0} ms`);
    await waitText(pat, 'Check-up');
    await pause(400);
    await noSideways(pat, 'client home with appointment');
    await shot(pat, '09-client-home-next-appointment');
  });

  await check('client adds a note and cancels with a reason', async () => {
    await click(pat, btn('Details & notes'));
    await waitText(pat, 'Please come 10 minutes early.');
    await type(pat, 'textarea[placeholder="Write a note…"]', 'Could we move it to the afternoon?');
    await click(pat, X('//button[@aria-label="Send"]'));
    await waitText(pat, 'Could we move it to the afternoon?');
    await click(pat, btn('Cancel this appointment'));
    await waitText(pat, 'Cancel the appointment?');
    await type(pat, field('Reason', 'textarea'), 'I have a fever');
    await shot(pat, '10-client-cancel-dialog');
    await click(pat, X('//div[@role="dialog"]//button[normalize-space()="Cancel appointment"]'));
    await waitText(pat, 'Cancelled by the client');
    await pause(300);
    await shot(pat, '11-client-cancelled-sheet');
  });

  await check('the provider gets an important alert at once', async () => {
    await doc.goto(`${WEB}/`, { waitUntil: 'load' });
    await waitText(doc, 'Appointment cancelled', 15000);
    await waitText(doc, 'I have a fever');
    await shot(doc, '12-provider-home-cancel-alert');
  });

  await check('the cancelled appointment stays in the calendar with its notes', async () => {
    await doc.goto(`${WEB}/calendar`, { waitUntil: 'load' });
    await doc.waitForSelector('.appt-cancelled', { timeout: 8000 });
    await shot(doc, '13-provider-calendar-week');
    await click(doc, '.appt-cancelled');
    await waitText(doc, 'Could we move it to the afternoon?');
    await waitText(doc, 'Cancelled by the client');
    await shot(doc, '14-provider-cancelled-detail');
    await doc.keyboard.press('Escape');
  });

  await check('provider makes a payment plan: 10.000 with 2.000 initial over 4 months', async () => {
    await doc.goto(`${S.clientUrl}?tab=payments`, { waitUntil: 'load' });
    await click(doc, btn('New payment plan'));
    await type(doc, field('Plan name'), 'Braces');
    await type(doc, field('Total amount'), '10.000');
    await type(doc, field('Initial payment'), '2.000');
    await setValue(doc, 'input[type="number"][max="240"]', '4');
    await waitText(doc, 'Monthly payment');
    await waitText(doc, '× 4');
    await shot(doc, '15-provider-payment-plan-editor');
    await click(doc, X('//div[@role="dialog"]//button[normalize-space()="Save"]'));
    await dialogsClosed(doc);
    await waitText(doc, 'Installment 4 of 4');
    await click(doc, X('(//button[normalize-space()="Mark paid"])[1]'));
    await click(doc, X('//div[@role="dialog"]//button[normalize-space()="Mark paid"]'));
    await waitText(doc, 'Paid ');
    await shot(doc, '16-provider-payments');
  });

  await check('provider writes a plan with steps and a shared note', async () => {
    log(`in flight before load: ${[...inflight.values()].join(', ') || 'nothing'}`);
    const t0 = Date.now();
    await doc.goto(`${S.clientUrl}?tab=plan`, { waitUntil: 'load' });
    log(`page load took ${Date.now() - t0} ms`);
    await click(doc, btn('New plan'));
    await type(doc, field('Plan name'), 'Orthodontic plan');
    await click(doc, X('//div[@role="dialog"]//button[normalize-space()="Save"]'));
    await dialogsClosed(doc);
    for (const s of ['Impressions and X-rays', 'Fit the braces', 'Monthly adjustment']) {
      await type(doc, 'input[placeholder^="Add a step"]', s);
      await click(doc, btn('Add'));
      await waitText(doc, s);
    }
    await click(doc, X('(//button[@aria-label="Mark as done"])[1]'));
    await waitText(doc, '1 of 3 done');
    await doc.goto(`${S.clientUrl}?tab=notes`, { waitUntil: 'load' });
    await click(doc, btn('New note'));
    await type(doc, field('Note', 'textarea'), 'Brush carefully around the brackets.');
    await click(doc, X('//label[.//span[normalize-space()="Share with the client"]]//button[@role="switch"]'));
    await click(doc, X('//div[@role="dialog"]//button[normalize-space()="Save"]'));
    await dialogsClosed(doc);
    await waitText(doc, 'Shared');
  });

  await check('the client sees plan, payments and the shared note — read only', async () => {
    await pat.goto(`${WEB}/records`, { waitUntil: 'load' });
    await waitText(pat, 'Orthodontic plan', 15000);
    await waitText(pat, '1 of 3 done');
    await noSideways(pat, 'records');
    await shot(pat, '17-client-records-plan');
    await click(pat, tab('Payments'));
    await waitText(pat, 'Braces');
    const canEdit = await pat.$(btn('Mark paid'));
    if (canEdit) throw new Error('client can mark payments paid');
    await shot(pat, '18-client-records-payments');
    await click(pat, tab('Notes'));
    await waitText(pat, 'Brush carefully around the brackets.');
  });

  await check('notifications page lists what happened', async () => {
    await pat.goto(`${WEB}/notifications`, { waitUntil: 'load' });
    await waitText(pat, 'New appointment');
    await waitText(pat, 'New payment plan');
    await shot(pat, '19-client-notifications');
  });

  await check('the client sees who opened their records, and can download their data', async () => {
    await pat.goto(`${WEB}/settings#privacy`, { waitUntil: 'load' });
    await waitText(pat, 'Privacy (KVKK)');
    await waitText(pat, 'Given on');
    await press(pat, X('//button[.//span[normalize-space()="Who accessed my records"]]'));
    await waitText(pat, 'Viewed the record', 10000);
    await waitText(pat, 'Dr. Ayşe Kaya');
    await waitText(pat, 'Changed the record');
    await noSideways(pat, 'access log');
    await shot(pat, '19b-client-access-log');
    await pat.keyboard.press('Escape');
    // The one-time download link (the button opens it in the browser, which saves the file).
    const exported = await pat.evaluate(async () => {
      const r = await fetch('/api/privacy/export-link', { method: 'POST', credentials: 'include' });
      const { path } = await r.json();
      const file = await (await fetch(path)).json();
      const again = await fetch(path);
      return { username: file.account.username, appointments: file.data.appointments?.length || 0, again: again.status };
    });
    if (exported.username !== 'ali.veli' || !exported.appointments || exported.again !== 410) throw new Error(JSON.stringify(exported));
  });

  await check('admin: clients (password reset), the audit log and the KVKK texts', async () => {
    await doc.goto(`${WEB}/settings/admin?tab=clients`, { waitUntil: 'load' });
    await doc.waitForSelector('[data-client="ali.veli"]', { timeout: 10000 });
    await waitText(doc, 'Reset password');
    await shot(doc, '23-admin-clients');
    await click(doc, X('//div[@data-client="ali.veli"]//button[normalize-space()="Access log"]'));
    await doc.waitForSelector('[data-audit="record_view"]', { timeout: 10000 });
    await waitText(doc, 'Consent given');
    await shot(doc, '24-admin-audit-log');
    await click(doc, tab('KVKK'));
    await waitText(doc, 'Data controller');
    await shot(doc, '25-admin-kvkk');
  });

  await check('Turkish and dark mode', async () => {
    await pat.evaluate(() => {
      const s = JSON.parse(localStorage.getItem('orthena_settings') || '{}');
      localStorage.setItem('orthena_settings', JSON.stringify({ ...s, language: 'tr', theme: 'dark' }));
    });
    await pat.goto(`${WEB}/`, { waitUntil: 'load' });
    await waitText(pat, 'Kayıtlar'); // bottom tab label
    await pause(500);
    await shot(pat, '20-client-home-tr-dark');
  });

  await check('works offline: an edit made without connection syncs later', async () => {
    await doc.goto(`${S.clientUrl}?tab=notes`, { waitUntil: 'load' });
    await doc.setOfflineMode(true);
    await doc.evaluate(() => window.dispatchEvent(new Event('offline')));
    await click(doc, btn('New note'));
    await type(doc, field('Note', 'textarea'), 'Written offline');
    await click(doc, X('//label[.//span[normalize-space()="Share with the client"]]//button[@role="switch"]'));
    await click(doc, X('//div[@role="dialog"]//button[normalize-space()="Save"]'));
    await dialogsClosed(doc);
    await waitText(doc, 'Written offline');
    await doc.setOfflineMode(false);
    await doc.evaluate(() => window.dispatchEvent(new Event('online')));
    await pat.goto(`${WEB}/records?tab=notes`, { waitUntil: 'load' });
    await waitText(pat, 'Written offline', 15000);
  });

  await check('a provider on a phone: booking form, day view and admin pages fit the screen', async () => {
    const ctx = await browser.createBrowserContext();
    await ctx.overridePermissions(WEB, ['geolocation', 'notifications']);
    const phone = await ctx.newPage();
    await phone.setViewport({ width: 360, height: 740, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    watch(phone, 'provider-phone');
    pages.providerPhone = phone;
    await phone.goto(`${WEB}/welcome`, { waitUntil: 'load' });
    await click(phone, X('//button[normalize-space()="TR"]'));
    await click(phone, tab('Provider'));
    await type(phone, field('Username'), 'admin');
    await type(phone, field('Password'), 'admin-pass-1');
    await click(phone, btn('Sign in'));
    await waitText(phone, "Today's schedule", 15000);
    await noSideways(phone, 'provider home (phone)');
    await shot(phone, '26-provider-phone-home');

    await phone.goto(`${WEB}/calendar`, { waitUntil: 'load' });
    await waitText(phone, 'Ali Veli', 15000).catch(() => {});
    await noSideways(phone, 'provider calendar (phone)');
    // On a phone it's the round + button.
    await press(phone, X('//button[@aria-label="New appointment"]'));
    await click(phone, X('//button[.//span[normalize-space()="Choose a client"]]'));
    await click(phone, X('//div[@role="dialog"]//button[.//span[normalize-space()="Ali Veli"]]'));
    await setValue(phone, field('Date'), S.date);
    await setValue(phone, field('Time'), '11:00');
    await click(phone, btn('Check-up'));
    await phone.waitForSelector('[data-testid="editor-day"]', { visible: true });
    await waitText(phone, '11:00–11:30');
    await noSideways(phone, 'booking form (phone)');
    // Nothing in the sheet may stick out sideways either (it scrolls inside itself).
    const wide = await phone.evaluate(() => {
      const panel = document.querySelector('[role="dialog"] .overflow-y-auto');
      return panel ? [panel.scrollWidth, panel.clientWidth] : [0, 0];
    });
    if (wide[0] > wide[1] + 1) throw new Error(`booking sheet content is ${wide[0]}px wide in ${wide[1]}px`);
    await shot(phone, '27-provider-phone-booking');
    const dayBox = await phone.$eval('[data-testid="editor-day"]', (e) => {
      e.scrollIntoView({ block: 'center' });
      const r = e.getBoundingClientRect();
      return { left: r.left, right: r.right, width: window.innerWidth };
    });
    if (dayBox.left < -1 || dayBox.right > dayBox.width + 1) throw new Error(`day view off screen: ${JSON.stringify(dayBox)}`);
    await shot(phone, '28-provider-phone-booking-day');
    // The book button is reachable.
    const book = await phone.waitForSelector(btn('Book appointment'), { visible: true });
    const box = await book.boundingBox();
    if (!box || box.y + box.height > 740 + 1) throw new Error(`"Book appointment" is off screen: ${JSON.stringify(box)}`);
    await click(phone, btn('Book appointment'));
    await waitText(phone, 'Appointment booked');

    for (const t of ['clients', 'audit', 'kvkk']) {
      await phone.goto(`${WEB}/settings/admin?tab=${t}`, { waitUntil: 'load' });
      await pause(800);
      await noSideways(phone, `admin ${t} (phone)`);
    }
    await shot(phone, '29-provider-phone-admin');
    await phone.goto(`${WEB}/settings`, { waitUntil: 'load' });
    await waitText(phone, 'Morning summary');
    await noSideways(phone, 'settings (phone)');
    await shot(phone, '30-provider-phone-settings');
    delete pages.providerPhone;
    await ctx.close();
  });

  await check('installed apps: "update required" below the minimum, the update banner otherwise', async () => {
    // Pose as the desktop app (what Tauri puts on window.__TAURI__) at a given version,
    // and answer GitHub's "latest release" ourselves so the test doesn't depend on it.
    const ctx = await browser.createBrowserContext();
    const desk = await ctx.newPage();
    await desk.setViewport({ width: 1280, height: 800 });
    watch(desk, 'desktop');
    pages.desktop = desk;
    await desk.evaluateOnNewDocument(() => {
      window.__opened = [];
      window.__TAURI__ = {
        app: { getVersion: async () => localStorage.getItem('fake_version') || '0.9.0' },
        notification: { isPermissionGranted: async () => true, requestPermission: async () => 'granted', sendNotification: () => {} },
        shell: { open: async (u) => window.__opened.push(u) },
      };
    });
    await desk.setRequestInterception(true);
    desk.on('request', (r) => {
      if (r.url().startsWith('https://api.github.com/repos/zekicandemiralay/Orthena/releases/latest')) {
        r.respond({
          status: 200,
          contentType: 'application/json',
          headers: { 'Access-Control-Allow-Origin': '*' },
          body: JSON.stringify({
            tag_name: 'v1.0.5',
            html_url: 'https://github.com/zekicandemiralay/Orthena/releases/tag/v1.0.5',
            assets: [{ name: 'Orthena_1.0.5_x64-setup.exe', browser_download_url: 'https://example.test/setup.exe' }],
          }),
        });
      } else r.continue();
    });

    // 0.9.0 < MIN_APP_VERSION 1.0.0: blocked, with an Update button (Turkish: a fresh device).
    await desk.goto(`${WEB}/welcome`, { waitUntil: 'load' });
    await waitText(desk, 'Güncelleme gerekli', 15000);
    await shot(desk, '21-desktop-update-required');
    await click(desk, X('//button[normalize-space()="v1.0.5 sürümünü yükle"]'));
    await desk.waitForFunction(() => window.__opened.length > 0, { timeout: 5000 });

    // 1.0.2: allowed, but a newer release exists → banner inside the app.
    await desk.evaluate(() => localStorage.setItem('fake_version', '1.0.2'));
    await desk.reload({ waitUntil: 'load' });
    await noText(desk, 'Güncelleme gerekli');
    await click(desk, tab('Doktor'));
    await type(desk, field('Kullanıcı adı'), 'admin');
    await type(desk, field('Şifre'), 'admin-pass-1');
    await click(desk, btn('Giriş yap'));
    await waitText(desk, 'Güncelleme var — v1.0.5', 20000);
    await shot(desk, '22-desktop-update-banner');
    const before = await desk.evaluate(() => window.__opened.length);
    await click(desk, X('//button[normalize-space()="Yükle"]'));
    await desk.waitForFunction((n) => window.__opened.length > n, { timeout: 5000 }, before);
    await desk.goto(`${WEB}/settings`, { waitUntil: 'load' });
    await waitText(desk, 'Yüklü sürüm');
    await waitText(desk, 'v1.0.2');
    delete pages.desktop;
    await ctx.close();
  });

  await browser.close();
}

main()
  .catch((e) => {
    failures++;
    console.error(e);
  })
  .finally(() => {
    for (const p of procs) {
      try {
        if (process.platform === 'win32') spawn('taskkill', ['/pid', String(p.pid), '/T', '/F']);
        else p.kill();
      } catch {
        /* gone */
      }
    }
    setTimeout(() => {
      fs.rmSync(tmp, { recursive: true, force: true });
      if (errors.length) {
        console.log(`\nBrowser errors (${errors.length}):\n  ${[...new Set(errors)].join('\n  ')}`);
      }
      console.log(failures ? `\n${failures} check(s) failed. Screenshots: ${OUT}` : `\nAll checks passed. Screenshots: ${OUT}`);
      process.exit(failures ? 1 : 0);
    }, 800);
  });
