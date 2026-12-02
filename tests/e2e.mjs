// Browser test: the real backend + the production build, driven in headless
// Chrome as a provider (desktop) and a client (phone) at the same time.
//
//   cd frontend && npm run build && cd ../tests && npm install && npm test
//
// Screenshots go to $E2E_OUT (default: ./out). Ports 39921 / 44184 so nothing
// collides with a developer's own servers. STORE_SHOTS=1 also makes the
// screenshots for Google Play and the App Store (see the end).

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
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
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'orthena-e2e-'));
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

// Everything the backend printed: without SMTP it writes the emails it would send there.
let backendOut = '';

function start(cmd, args, opts, ready, sink) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { ...opts, shell: process.platform === 'win32' });
    procs.push(p);
    let out = '';
    const onData = (d) => {
      out += d;
      sink?.(String(d));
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
  // Sheets slide in: a tap aimed at a button that is still moving lands somewhere else.
  // Wait until it stands still (two equal positions in a row).
  let prev = null;
  for (let i = 0; i < 30; i++) {
    const b = await el.boundingBox().catch(() => null);
    if (b && prev && Math.abs(b.x - prev.x) < 0.5 && Math.abs(b.y - prev.y) < 0.5) break;
    prev = b;
    await pause(40);
  }
  // While one is still moving (slower CI machines catch it mid-way) Puppeteer can't find a
  // point to click. Give it a moment and retry; finally click it directly.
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

/** The newest 6-digit code mailed to `to` after `after` mails to it (the subject carries it). */
async function mailedCode(to, after = 0, timeout = 10000) {
  const marker = `[mail] (no SMTP configured) to ${to}`;
  const t0 = Date.now();
  for (;;) {
    const parts = backendOut.split(marker).slice(1);
    if (parts.length > after) {
      const m = parts[parts.length - 1].match(/\b(\d{6})\b/);
      if (m) return m[1];
    }
    if (Date.now() - t0 > timeout) throw new Error(`no email to ${to} (have ${parts.length}, wanted more than ${after})`);
    await pause(150);
  }
}
const mailsTo = (to) => backendOut.split(`[mail] (no SMTP configured) to ${to}`).length - 1;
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

  const env = { ...process.env };
  delete env.NODE_ENV; // "test" would keep the backend from printing the emails
  await start(
    'node',
    ['src/index.js'],
    {
      cwd: path.join(ROOT, 'backend'),
      env: {
        ...env,
        PORT: String(API_PORT),
        DB_PATH: path.join(tmp, 'e2e.db'),
        APP_SECRET: 'e2e-secret',
        ADMIN_USERNAME: 'admin',
        ADMIN_PASSWORD: 'admin-pass-1',
        SECURE_COOKIE: 'false',
        PUBLIC_URL: WEB,
        // A light sign-up puzzle: the test signs up several accounts.
        POW_BITS: '8',
        // No SMTP: the emails (with their codes) are printed, and read from there.
        SMTP_HOST: '',
        // Only the "installed app" check below is affected: web pages are never blocked.
        MIN_APP_VERSION: '1.0.0',
      },
    },
    /listening on/,
    (d) => (backendOut += d)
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

  /** A fresh browser profile (nothing signed in), as a phone or a desktop. */
  async function freshPage(who, phone) {
    const ctx = await browser.createBrowserContext();
    await ctx.overridePermissions(WEB, ['geolocation', 'notifications']);
    const page = await ctx.newPage();
    if (phone) await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    else await page.setViewport({ width: 1280, height: 860 });
    await page.setGeolocation({ latitude: 40.987, longitude: 29.03 });
    // English from the start: the language follows the browser until chosen.
    await page.evaluateOnNewDocument(() => {
      const s = JSON.parse(localStorage.getItem('orthena_settings') || '{}');
      if (!s.language) localStorage.setItem('orthena_settings', JSON.stringify({ ...s, language: 'en' }));
    });
    watch(page, who);
    pages[who] = page;
    return { ctx, page };
  }

  /** Fills in and sends the sign-up form, then confirms the emailed code. */
  async function signUp(page, { first, last, business, email, password }, shotName) {
    await type(page, field('First name'), first);
    await type(page, field('Last name'), last);
    if (business) await type(page, field('Business name'), business);
    await type(page, field('Email'), email);
    await type(page, field('New password'), password);
    await type(page, field('Repeat password'), password);
    // Not ticking the box is caught.
    await click(page, '[data-testid="signup-submit"]');
    await waitText(page, 'Please tick this to continue.');
    await click(page, '#signup-accept');
    if (shotName) await shot(page, shotName);
    await click(page, '[data-testid="signup-submit"]');
    await page.waitForFunction(() => location.pathname === '/verify-email', { timeout: 20000 });
    await waitText(page, 'Confirm your email');
    await waitText(page, email);
    const code = await mailedCode(email);
    await type(page, '[data-testid="verify-code"]', '000000');
    await click(page, btn('Confirm'));
    await waitText(page, 'Wrong code');
    await type(page, '[data-testid="verify-code"]', code);
    await click(page, btn('Confirm'));
    await waitText(page, 'Your email is confirmed.');
  }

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

  await check('sign-in screen: Client / Provider, forgot password and create account', async () => {
    await waitText(pat, 'Forgot password?');
    await waitText(pat, 'Create account');
    await shot(pat, '01-client-welcome');
    await click(doc, tab('Provider'));
  });

  await check('wrong role is explained', async () => {
    await click(doc, tab('Client'));
    await type(doc, field('Email or username'), 'admin');
    await type(doc, field('Password'), 'admin-pass-1');
    await click(doc, btn('Sign in'));
    await waitText(doc, 'This is a provider account.');
    await click(doc, btn('Sign in as a provider'));
  });

  await check('the admin signs in, reads the notice and the provider terms, then sets up the profile', async () => {
    await click(doc, btn('Sign in'));
    await doc.waitForFunction(() => location.pathname === '/consent', { timeout: 10000 });
    await waitText(doc, 'Privacy Notice');
    await waitText(doc, 'Provider Terms');
    await click(doc, '#consent-read');
    const stillDisabled = await doc.$eval('[data-testid="consent-accept"]', (b) => b.disabled);
    if (!stillDisabled) throw new Error('a provider could continue without accepting the terms');
    await click(doc, '#consent-terms');
    await shot(doc, '02a-provider-consent');
    await click(doc, '[data-testid="consent-accept"]');
    await doc.waitForFunction(() => location.pathname === '/setup', { timeout: 10000 });
    await waitText(doc, 'Welcome!');
    await type(doc, field('First name'), 'Ayşe');
    await type(doc, field('Last name'), 'Kaya');
    await type(doc, field('Business name'), 'Kaya Studio');
    await type(doc, field('What do you do?'), 'Music lessons');
    await type(doc, field('Location name'), 'Moda Location');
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
    await waitText(pat, 'Account created by Ayşe Kaya');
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

  await check('KVKK: the client reads the privacy notice before anything else', async () => {
    await waitText(pat, 'Privacy Notice');
    await waitText(pat, 'Personal Data Protection Law');
    await noText(pat, 'Provider Terms', 2000);
    await noSideways(pat, 'consent');
    const disabled = await pat.$eval('[data-testid="consent-accept"]', (b) => b.disabled);
    if (!disabled) throw new Error('could continue without ticking the box');
    await click(pat, '#consent-read');
    await shot(pat, '04b-client-consent');
    await click(pat, '[data-testid="consent-accept"]');
    await pat.waitForFunction(() => location.pathname === '/setup', { timeout: 10000 });
  });

  await check('client fills in their information and picks the location from the popup', async () => {
    await waitText(pat, 'Your account was created by');
    await waitText(pat, 'Ayşe Kaya');
    // The provider already chose the location when creating the account; the client can still change it.
    await waitText(pat, 'Moda Location');
    await click(pat, X('//label[.//span[normalize-space()="Where do you usually go?"]]/following-sibling::button'));
    await click(pat, X('//div[@role="dialog"]//button[.//span[normalize-space()="Moda Location"]]'));
    await waitText(pat, 'Moda Location');
    // Only contact details: no ID number, date of birth or health questions.
    for (const gone of ['T.C.', 'Date of birth', 'Allergies', 'Blood']) await noText(pat, gone, 1000);
    await type(pat, field('Phone'), '+90 555 123 45 67');
    await type(pat, field('City'), 'İstanbul');
    await shot(pat, '05-client-setup');
    await click(pat, btn('Save and continue'));
    await pat.waitForFunction(() => location.pathname === '/', { timeout: 10000 });
    await waitText(pat, 'No upcoming appointments');
    await noSideways(pat, 'client home');
    await shot(pat, '06-client-home-empty');
  });

  await check('an account created by a business is offered an email once, never forced', async () => {
    await pat.waitForSelector('[data-testid="email-hint"]', { timeout: 10000 });
    await waitText(pat, 'reset your password yourself');
    await shot(pat, '06b-client-email-hint');
    // (Phone toasts sit over the banner right after saving: press it directly.)
    await press(pat, '[data-testid="email-hint-skip"]');
    await noText(pat, 'reset your password yourself', 3000);
    await pat.reload({ waitUntil: 'load' });
    await waitText(pat, 'No upcoming appointments');
    if (await pat.$('[data-testid="email-hint"]')) throw new Error('the hint came back after being dismissed');
  });

  await check('the provider sees the client’s information (synced)', async () => {
    await doc.goto(`${WEB}/clients`, { waitUntil: 'load' });
    await click(doc, X('//button[.//div[normalize-space()="Ali Veli"]]'));
    await waitText(doc, '+90 555 123 45 67', 15000);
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
    await type(doc, field('Type'), 'Guitar lesson');
    await type(doc, field('Details for the client', 'textarea'), 'Please come 10 minutes early.');
    await shot(doc, '08-provider-new-appointment');
    await click(doc, btn('Book appointment'));
    await waitText(doc, 'Appointment booked');
  });

  await check('the client’s phone shows it within seconds (live sync)', async () => {
    const t0 = Date.now();
    await waitText(pat, 'Next appointment', 15000);
    log(`appeared on the client's home after ${Date.now() - t0} ms`);
    await waitText(pat, 'Guitar lesson');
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
    await type(pat, field('Reason', 'textarea'), 'Something came up at work');
    await shot(pat, '10-client-cancel-dialog');
    await click(pat, X('//div[@role="dialog"]//button[normalize-space()="Cancel appointment"]'));
    await waitText(pat, 'Cancelled by the client');
    await pause(300);
    await shot(pat, '11-client-cancelled-sheet');
  });

  await check('the provider gets an important alert at once', async () => {
    await doc.goto(`${WEB}/`, { waitUntil: 'load' });
    await waitText(doc, 'Appointment cancelled', 15000);
    await waitText(doc, 'Something came up at work');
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
    await type(doc, field('Plan name'), 'Course fee');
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
    await type(doc, field('Plan name'), 'Guitar course');
    await click(doc, X('//div[@role="dialog"]//button[normalize-space()="Save"]'));
    await dialogsClosed(doc);
    for (const s of ['Basics and tuning', 'First chords', 'First song']) {
      await type(doc, 'input[placeholder^="Add a step"]', s);
      await click(doc, btn('Add'));
      await waitText(doc, s);
    }
    await click(doc, X('(//button[@aria-label="Mark as done"])[1]'));
    await waitText(doc, '1 of 3 done');
    await doc.goto(`${S.clientUrl}?tab=notes`, { waitUntil: 'load' });
    await click(doc, btn('New note'));
    await type(doc, field('Note', 'textarea'), 'Practise 15 minutes every day.');
    await click(doc, X('//label[.//span[normalize-space()="Share with the client"]]//button[@role="switch"]'));
    await click(doc, X('//div[@role="dialog"]//button[normalize-space()="Save"]'));
    await dialogsClosed(doc);
    await waitText(doc, 'Shared');
  });

  await check('the client sees plan, payments and the shared note — read only', async () => {
    await pat.goto(`${WEB}/records`, { waitUntil: 'load' });
    await waitText(pat, 'Guitar course', 15000);
    await waitText(pat, '1 of 3 done');
    await noSideways(pat, 'records');
    await shot(pat, '17-client-records-plan');
    await click(pat, tab('Payments'));
    await waitText(pat, 'Course fee');
    const canEdit = await pat.$(btn('Mark paid'));
    if (canEdit) throw new Error('client can mark payments paid');
    await shot(pat, '18-client-records-payments');
    await click(pat, tab('Notes'));
    await waitText(pat, 'Practise 15 minutes every day.');
  });

  await check('notifications page lists what happened', async () => {
    await pat.goto(`${WEB}/notifications`, { waitUntil: 'load' });
    await waitText(pat, 'New appointment');
    await waitText(pat, 'New payment plan');
    await shot(pat, '19-client-notifications');
  });

  await check('the client sees who opened their records, and can download their data', async () => {
    await pat.goto(`${WEB}/settings#privacy`, { waitUntil: 'load' });
    await waitText(pat, 'Privacy and account');
    await waitText(pat, 'Read on');
    await press(pat, X('//button[.//span[normalize-space()="Who accessed my records"]]'));
    await waitText(pat, 'Viewed the record', 10000);
    await waitText(pat, 'Ayşe Kaya');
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

  // The server's own code generator plays the administrator's authenticator app.
  const totp = createRequire(import.meta.url)(path.join(ROOT, 'backend', 'src', 'lib', 'totp.js'));
  let lastStep = 0;
  async function adminCode() {
    // A code works once: take the next one when this one was used already.
    while (lastStep + 1 > totp.stepOf() + 1) await pause(1000);
    lastStep = Math.max(totp.stepOf(), lastStep + 1);
    return totp.codeAt(S.totpSecret, lastStep);
  }
  /** The second step of an administrator's sign-in. */
  async function secondStep(page, signIn) {
    await page.waitForSelector('[data-testid="two-step-code"]', { timeout: 10000 });
    await type(page, '[data-testid="two-step-code"]', await adminCode());
    await click(page, btn(signIn));
  }

  await check('Administration asks the admin to set up two-step sign-in first', async () => {
    await doc.goto(`${WEB}/settings/admin`, { waitUntil: 'load' });
    await doc.waitForSelector('[data-testid="two-step-setup"]', { timeout: 10000 });
    await type(doc, field('Current password'), 'admin-pass-1');
    await click(doc, '[data-testid="two-step-start"]');
    const el = await doc.waitForSelector('[data-testid="totp-secret"]', { timeout: 10000 });
    S.totpSecret = (await el.evaluate((e) => e.textContent)).trim();
    await shot(doc, '22-admin-two-step-scan');
    await type(doc, '[data-testid="two-step-enter"]', await adminCode());
    await click(doc, '[data-testid="two-step-enable"]');
    await doc.waitForSelector('[data-testid="recovery-codes"]', { timeout: 10000 });
    await shot(doc, '22b-admin-recovery-codes');
    await click(doc, '[data-testid="two-step-done"]');
    await waitText(doc, 'Providers', 10000);
  });

  await check('admin: clients (password reset), the audit log and the KVKK texts', async () => {
    await doc.goto(`${WEB}/settings/admin?tab=clients`, { waitUntil: 'load' });
    await doc.waitForSelector('[data-client="ali.veli"]', { timeout: 10000 });
    await waitText(doc, 'Reset password');
    await shot(doc, '23-admin-clients');
    await click(doc, X('//div[@data-client="ali.veli"]//button[normalize-space()="Access log"]'));
    await doc.waitForSelector('[data-audit="record_view"]', { timeout: 10000 });
    await waitText(doc, 'Acknowledged the notice');
    await shot(doc, '24-admin-audit-log');
    await click(doc, tab('KVKK'));
    await waitText(doc, 'Data controller');
    await shot(doc, '25-admin-kvkk');
  });

  // ---- open sign-up: a business and a client find each other through a link ----------------

  const pro = await freshPage('pro2', false);
  const newbie = await freshPage('client2', true);

  await check('a new business signs up with email (spam puzzle + emailed code) and adds a location', async () => {
    const { page } = pro;
    await page.goto(`${WEB}/welcome`, { waitUntil: 'load' });
    await click(page, tab('Provider'));
    await click(page, '[data-testid="to-signup"]');
    await page.waitForFunction(() => location.pathname === '/signup', { timeout: 8000 });
    await waitText(page, 'Create a business account');
    await signUp(
      page,
      { first: 'Deniz', last: 'Demir', business: 'Demir Studio', email: 'deniz@example.test', password: 'deniz-pass-1' },
      '40-pro-signup'
    );
    // The account is new: the first-run setup asks for a location.
    await page.waitForFunction(() => location.pathname === '/setup', { timeout: 10000 });
    await waitText(page, 'Your first location');
    const prefilled = await page.$eval(field('Business name'), (e) => e.value);
    if (prefilled !== 'Demir Studio') throw new Error(`business name shows "${prefilled}"`);
    await type(page, field('What do you do?'), 'Hairdresser');
    await type(page, field('Location name'), 'Demir Studio');
    await shot(page, '41-pro-setup');
    await click(page, btn('Save and continue'));
    await page.waitForFunction(() => location.pathname === '/', { timeout: 10000 });
    await waitText(page, "Today's schedule");
  });

  await check('the business shares its link and QR code', async () => {
    const { page } = pro;
    await page.goto(`${WEB}/clients`, { waitUntil: 'load' });
    await click(page, '[data-testid="join-link-card"]');
    const el = await page.waitForSelector('[data-testid="join-url"]', { timeout: 10000 });
    S.joinUrl = (await el.evaluate((e) => e.textContent)).trim();
    if (!S.joinUrl.startsWith(`${WEB}/j/`)) throw new Error(`join link: ${S.joinUrl}`);
    await page.waitForSelector('[data-testid="join-link"] svg path', { timeout: 5000 });
    await pause(400); // the dialog fades in
    await shot(page, '42-pro-join-link');
    await page.keyboard.press('Escape');
  });

  await check('a new client opens the link, creates an account and connects', async () => {
    const { page } = newbie;
    await page.goto(S.joinUrl, { waitUntil: 'load' });
    await page.waitForSelector('[data-testid="join-page"]', { timeout: 10000 });
    await waitText(page, 'Demir Studio');
    await waitText(page, 'Hairdresser');
    await noSideways(page, 'join page');
    await shot(page, '43-client2-join-page');
    await click(page, btn('Create an account and connect'));
    await page.waitForFunction(() => location.pathname === '/signup', { timeout: 8000 });
    await waitText(page, 'Create your account');
    await signUp(page, { first: 'Elif', last: 'Yıldız', email: 'elif@example.test', password: 'elif-pass-1' }, '44-client2-signup');
    // Confirmed: back to the business's link.
    await page.waitForSelector('[data-testid="join-connect"]', { timeout: 10000 });
    await click(page, '[data-testid="join-connect"]');
    await page.waitForFunction(() => location.pathname === '/setup', { timeout: 15000 });
    await waitText(page, "You're connected with");
    await waitText(page, 'Deniz Demir');
    await type(page, field('Phone'), '+90 555 987 65 43');
    await click(page, btn('Save and continue'));
    await page.waitForFunction(() => location.pathname === '/', { timeout: 10000 });
    await waitText(page, 'No upcoming appointments');
    await noSideways(page, 'client2 home');
    await shot(page, '45-client2-home');
  });

  await check('the business is told and sees the new client', async () => {
    const { page } = pro;
    await page.goto(`${WEB}/notifications`, { waitUntil: 'load' });
    await waitText(page, 'Elif Yıldız joined through your link', 15000);
    await page.goto(`${WEB}/clients`, { waitUntil: 'load' });
    await click(page, X('//button[.//div[normalize-space()="Elif Yıldız"]]'));
    await waitText(page, '+90 555 987 65 43', 15000);
    await shot(page, '46-pro-new-client');
  });

  await check('a client can report and disconnect; both are told, and the link connects them again', async () => {
    const { page } = newbie;
    await page.goto(`${WEB}/`, { waitUntil: 'load' });
    await waitText(page, 'My providers', 10000);
    await press(page, '[data-testid="connection-menu"]');
    await shot(page, '49-client2-connection-menu');
    await click(page, '[data-testid="connection-report"]');
    await type(page, field('What happened?', 'textarea'), 'Rude message');
    await click(page, '[data-testid="connection-report-send"]');
    await waitText(page, 'Your report was sent');
    await dialogsClosed(page);
    // The administrator sees who reported whom.
    await doc.goto(`${WEB}/settings/admin?tab=reports`, { waitUntil: 'load' });
    await waitText(doc, 'Rude message', 15000);
    await waitText(doc, 'Elif Yıldız');
    await shot(doc, '50-admin-reports');

    await press(page, '[data-testid="connection-menu"]');
    await click(page, '[data-testid="connection-end"]');
    await waitText(page, 'Also block');
    await pause(400); // the dialog slides in
    await noSideways(page, 'disconnect dialog');
    await shot(page, '51-client2-disconnect');
    await click(page, '[data-testid="connection-end-confirm"]');
    await waitText(page, 'The connection has ended');
    await noText(page, 'My providers', 10000);
    await pro.page.goto(`${WEB}/notifications`, { waitUntil: 'load' });
    await waitText(pro.page, 'A client disconnected', 15000);

    await page.goto(S.joinUrl, { waitUntil: 'load' });
    await click(page, '[data-testid="join-connect"]');
    await page.waitForFunction(() => !location.pathname.startsWith('/j/'), { timeout: 15000 });
    await page.goto(`${WEB}/`, { waitUntil: 'load' });
    await waitText(page, 'My providers', 15000);
    await waitText(page, 'Deniz Demir');
  });

  await check('forgot password: a code by email, a new password, signed in', async () => {
    const { ctx, page } = await freshPage('forgot', true);
    await page.goto(`${WEB}/welcome`, { waitUntil: 'load' });
    await click(page, X('//a[normalize-space()="Forgot password?"]'));
    await page.waitForFunction(() => location.pathname === '/forgot', { timeout: 8000 });
    const before = mailsTo('elif@example.test');
    await type(page, field('Email'), 'elif@example.test');
    await click(page, btn('Send code'));
    const code = await mailedCode('elif@example.test', before);
    await type(page, field('Code'), code);
    await type(page, field('New password'), 'elif-pass-2');
    await type(page, field('Repeat password'), 'elif-pass-2');
    await shot(page, '47-forgot-password');
    await click(page, btn('Save password and sign in'));
    await page.waitForFunction(() => location.pathname === '/', { timeout: 10000 });
    await waitText(page, 'No upcoming appointments');
    // The reset signed the other devices out: the phone notices and asks to sign in again.
    await newbie.page.goto(`${WEB}/`, { waitUntil: 'load' });
    await newbie.page.waitForFunction(() => location.pathname === '/welcome', { timeout: 15000 });
    await type(newbie.page, field('Email or username'), 'elif@example.test');
    await type(newbie.page, field('Password'), 'elif-pass-2');
    await click(newbie.page, btn('Sign in'));
    await newbie.page.waitForFunction(() => location.pathname === '/', { timeout: 10000 });
    delete pages.forgot;
    await ctx.close();
  });

  await check('the client deletes their account (Settings → Privacy)', async () => {
    const { page } = newbie;
    await page.goto(`${WEB}/settings#privacy`, { waitUntil: 'load' });
    await press(page, '[data-testid="delete-account"]');
    await waitText(page, 'Delete your account?');
    await type(page, field('Current password'), 'wrong-password');
    await click(page, '[data-testid="delete-confirm"]');
    await waitText(page, 'The current password is wrong.');
    await type(page, field('Current password'), 'elif-pass-2');
    await shot(page, '48-client2-delete-account');
    await click(page, '[data-testid="delete-confirm"]');
    await page.waitForFunction(() => location.pathname === '/welcome', { timeout: 10000 });
    await waitText(page, 'Your account has been deleted.');
    // It's gone: signing in fails.
    await type(page, field('Email or username'), 'elif@example.test');
    await type(page, field('Password'), 'elif-pass-2');
    await click(page, btn('Sign in'));
    await waitText(page, 'Wrong username or password.');
    // …and the business's list drops the client.
    await pro.page.goto(`${WEB}/clients`, { waitUntil: 'load' });
    await noText(pro.page, 'Elif Yıldız', 15000);
    delete pages.pro2;
    delete pages.client2;
    await pro.ctx.close();
    await newbie.ctx.close();
  });

  // ---- the first client again --------------------------------------------------------------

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
    await type(phone, field('Email or username'), 'admin');
    await type(phone, field('Password'), 'admin-pass-1');
    await click(phone, btn('Sign in'));
    await secondStep(phone, 'Sign in');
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
    // The provider's own earlier types are offered as one-tap choices.
    await click(phone, X('//div[@data-testid="recent-titles"]//button[normalize-space()="Guitar lesson"]'));
    const typed = await phone.$eval(field('Type'), (e) => e.value);
    if (typed !== 'Guitar lesson') throw new Error(`type shows "${typed}"`);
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

  await check('the desktop app (Orthena Pro): "update required" below the minimum, the update banner otherwise', async () => {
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
            assets: [{ name: 'Orthena.Pro_1.0.5_x64-setup.exe', browser_download_url: 'https://example.test/setup.exe' }],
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
    // The desktop app is Orthena Pro: providers only, no Client / Provider switch.
    if (await desk.$(tab('Müşteri'))) throw new Error('the desktop app offers the client sign-in');
    await waitText(desk, 'Orthena Pro');
    await type(desk, field('E-posta veya kullanıcı adı'), 'admin');
    await type(desk, field('Şifre'), 'admin-pass-1');
    await click(desk, btn('Giriş yap'));
    await secondStep(desk, 'Giriş yap');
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

  // ---- store screenshots (STORE_SHOTS=1) ---------------------------------------------------
  // A week of made-up lessons for a music teacher, then both apps in Turkish and English at the
  // sizes the stores take: Google Play 1080×1920, App Store (6.9") 1320×2868.
  // Into $E2E_OUT/store/<play|appstore>/<orthena|orthena-pro>-<tr|en>/.

  if (process.env.STORE_SHOTS) {
    await check('store screenshots', async () => {
      const seeded = await doc.evaluate(async () => {
        const post = (url, body) =>
          fetch(url, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
        const id = () => crypto.randomUUID();
        const pulled = await fetch('/api/sync/pull?since=0', { credentials: 'include' }).then((r) => r.json());
        const venue = pulled.rows.venues.find((v) => !v.is_deleted).id;
        const ali = pulled.rows.client_profiles.find((c) => c.first_name === 'Ali' && c.last_name === 'Veli').id;
        const online = id();
        await post('/api/sync/push', { mutations: [{ table: 'venues', id: online, fields: { name: 'Online', color: '#ea580c', sort_order: 1 } }] });
        const people = [
          ['zeynep.arslan', 'Zeynep', 'Arslan'],
          ['mehmet.ozturk', 'Mehmet', 'Öztürk'],
          ['selin.aydin', 'Selin', 'Aydın'],
          ['can.yilmaz', 'Can', 'Yılmaz'],
          ['ece.sahin', 'Ece', 'Şahin'],
        ];
        const clients = [ali];
        for (const [username, first_name, last_name] of people) {
          const r = await post('/api/provider/clients', { username, first_name, last_name, venue_id: venue });
          clients.push(r.client_id);
        }
        const titles = ['Guitar lesson', 'Piano lesson', 'Trial lesson', 'Music theory', 'Singing lesson'];
        const slots = [[10, 0, 60], [11, 30, 45], [14, 0, 60], [15, 30, 45], [17, 0, 60]];
        const mutations = [];
        const today = new Date();
        for (let d = 0; d < 7; d++) {
          for (let s = 0; s < slots.length; s++) {
            if ((d + s) % 3 === 2) continue; // a few free slots
            const [h, m, len] = slots[s];
            const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() + d, h, m);
            if (d === 1 && (h === 10 || h === 11)) continue; // tomorrow's 10:00 / 11:00 are Ali's already
            const client = clients[(d * 2 + s) % clients.length];
            mutations.push({
              table: 'appointments',
              id: id(),
              fields: {
                client_id: client,
                venue_id: s === 3 ? online : venue,
                start: start.toISOString(),
                end: new Date(start.getTime() + len * 60000).toISOString(),
                title: client === ali ? 'Guitar lesson' : titles[(d + s) % titles.length],
                status: 'scheduled',
              },
            });
          }
        }
        // Ali's weekly lessons for the coming weeks.
        for (let w = 1; w <= 5; w++) {
          const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1 + w * 7, 11, 0);
          mutations.push({ table: 'appointments', id: id(), fields: { client_id: ali, venue_id: venue, start: start.toISOString(), end: new Date(start.getTime() + 3600000).toISOString(), title: 'Guitar lesson', status: 'scheduled' } });
        }
        const res = await post('/api/sync/push', { mutations });
        return res.results.filter((r) => r.status !== 'ok').length;
      });
      if (seeded) throw new Error(`${seeded} demo appointments were refused`);

      const I18N = Object.fromEntries(['en', 'tr'].map((l) => [l, JSON.parse(fs.readFileSync(path.join(ROOT, 'frontend', 'src', 'i18n', `${l}.json`), 'utf8'))]));
      const tx = (lang, key) => key.split('.').reduce((o, k) => o[k], I18N[lang]);
      const SIZES = { play: { width: 360, height: 640 }, appstore: { width: 440, height: 956 } };
      const screens = {
        orthena: [
          ['home', '/', null],
          ['appointment', '/', async (p, lang) => click(p, btn(tx(lang, 'home.detailsNotes')))],
          ['calendar', '/calendar', null],
          ['plans', '/records', null],
          ['payments', '/records?tab=payments', null],
        ],
        'orthena-pro': [
          ['home', '/', null],
          ['calendar', '/calendar', null],
          ['clients', '/clients', null],
          ['client-payments', `${new URL(S.clientUrl).pathname}?tab=payments`, null],
          ['booking', '/calendar', async (p, lang) => press(p, X(`//button[@aria-label="${tx(lang, 'calendar.new')}"]`))],
        ],
      };
      // The demo data (and what the test above wrote) in the screenshots' language.
      const WORDS = [
        ['Guitar lesson', 'Gitar dersi'],
        ['Piano lesson', 'Piyano dersi'],
        ['Trial lesson', 'Deneme dersi'],
        ['Music theory', 'Müzik teorisi'],
        ['Singing lesson', 'Şan dersi'],
        ['Guitar course', 'Gitar kursu'],
        ['Course fee', 'Kurs ücreti'],
        ['Basics and tuning', 'Temeller ve akort'],
        ['First chords', 'İlk akorlar'],
        ['First song', 'İlk şarkı'],
        ['Moda Studio', 'Moda Stüdyo'],
        ['Music lessons', 'Müzik dersleri'],
        ['Practise 15 minutes every day.', 'Her gün 15 dakika çalışın.'],
        ['Please come 10 minutes early.', 'Lütfen 10 dakika erken gelin.'],
      ];
      const relabel = (lang) =>
        doc.evaluate(
          async (words, toTr) => {
            const map = new Map(words.flatMap(([en, tr]) => [[en, toTr ? tr : en], [tr, toTr ? tr : en]]));
            map.set('Moda Location', toTr ? 'Moda Stüdyo' : 'Moda Studio');
            const pulled = await fetch('/api/sync/pull?since=0', { credentials: 'include' }).then((r) => r.json());
            const mutations = [];
            const ts = new Date(Date.now() + 1000).toISOString();
            for (const table of ['venues', 'appointments', 'plans', 'plan_items', 'payment_plans', 'client_notes', 'provider_profiles']) {
              for (const row of pulled.rows[table] || []) {
                if (row.is_deleted) continue;
                const fields = {};
                for (const [k, v] of Object.entries(row)) if (typeof v === 'string' && map.has(v) && map.get(v) !== v) fields[k] = map.get(v);
                if (Object.keys(fields).length) mutations.push({ table, id: row.id, fields, ts });
              }
            }
            if (!mutations.length) return 0;
            const res = await fetch('/api/sync/push', {
              method: 'POST',
              credentials: 'include',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ mutations }),
            }).then((r) => r.json());
            return res.results.filter((r) => r.status !== 'ok').length;
          },
          WORDS,
          lang === 'tr'
        );
      // The "add an email" hint is for real use, not for the store pictures.
      for (const page of [doc, pat]) {
        await page.evaluate(async () => {
          const me = await fetch('/api/auth/me', { credentials: 'include' }).then((r) => r.json());
          const s = JSON.parse(localStorage.getItem('orthena_settings') || '{}');
          s.emailHintDismissed = [...new Set([...(s.emailHintDismissed || []), me.id])];
          localStorage.setItem('orthena_settings', JSON.stringify(s));
        });
      }
      // A couple of unread alerts look lived-in; sixteen look neglected.
      for (const page of [doc, pat]) {
        await page.evaluate(async () => {
          const pulled = await fetch('/api/sync/pull?since=0', { credentials: 'include' }).then((r) => r.json());
          const unread = pulled.rows.notifications.filter((n) => !n.is_deleted && !n.read_at).sort((a, b) => b.seq - a.seq);
          // The test's cancellation would show as a red alert on top: read too.
          const keep = unread.filter((n) => n.priority !== 'high').slice(0, 2);
          const now = new Date().toISOString();
          const mutations = unread.filter((n) => !keep.includes(n)).map((n) => ({ table: 'notifications', id: n.id, fields: { read_at: now } }));
          if (mutations.length) {
            await fetch('/api/sync/push', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mutations }) });
          }
        });
      }
      for (const lang of ['tr', 'en']) {
        const refused = await relabel(lang);
        if (refused) throw new Error(`${refused} demo renames were refused`);
        for (const [app, ctx] of [['orthena', patCtx], ['orthena-pro', docCtx]]) {
          for (const [store, size] of Object.entries(SIZES)) {
            const dir = path.join(OUT, 'store', store, `${app}-${lang}`);
            fs.mkdirSync(dir, { recursive: true });
            const p = await ctx.newPage();
            await p.setViewport({ ...size, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
            await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
            await p.setGeolocation({ latitude: 40.987, longitude: 29.03 });
            await p.evaluateOnNewDocument((l) => {
              const s = JSON.parse(localStorage.getItem('orthena_settings') || '{}');
              localStorage.setItem('orthena_settings', JSON.stringify({ ...s, language: l, theme: 'light', calendarView: 'week' }));
            }, lang);
            let n = 0;
            for (const [name, url, action] of screens[app]) {
              await p.goto(`${WEB}${url}`, { waitUntil: 'load' });
              await pause(1500); // synced data, weather, fonts
              if (action) {
                await action(p, lang);
                await pause(900);
              }
              await p.screenshot({ path: path.join(dir, `${++n}-${name}.png`) });
            }
            await p.close();
          }
        }
      }
      log(`store screenshots in ${path.join(OUT, 'store')}`);
    });
  }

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
