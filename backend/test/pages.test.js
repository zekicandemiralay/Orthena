const test = require('node:test');
const assert = require('node:assert/strict');
const { start, stop, baseUrl } = require('./helpers');
const { markdown } = require('../src/lib/publicPages');

test.before(start);
test.after(stop);

const get = async (p) => {
  const res = await fetch(baseUrl() + p);
  return { status: res.status, type: res.headers.get('content-type') || '', csp: res.headers.get('content-security-policy') || '', html: await res.text() };
};

test('the four public pages are real HTML with the text in them (no JavaScript needed), Turkish by default', async () => {
  const privacy = await get('/pages/privacy');
  assert.equal(privacy.status, 200);
  assert.match(privacy.type, /text\/html/);
  assert.match(privacy.html, /<html lang="tr">/);
  assert.match(privacy.html, /<title>Gizlilik Bildirimi \(Aydınlatma Metni\) — Orthena<\/title>/);
  assert.match(privacy.html, /<h3>Kim neden sorumlu\?<\/h3>/); // the notice itself is in the page (## → h3)
  assert.match(privacy.html, /<h3>Haklarınız \(KVKK m\.11\)<\/h3>/);
  assert.ok(!/<script/i.test(privacy.html));
  assert.match(privacy.csp, /default-src 'none'/);
  assert.match(privacy.html, /rel="canonical" href="https:\/\/example\.test:4011\/privacy"/);

  const terms = await get('/pages/terms');
  assert.equal(terms.status, 200);
  assert.match(terms.html, /<title>Hizmet Veren Koşulları — Orthena<\/title>/);

  const support = await get('/pages/support');
  assert.equal(support.status, 200);
  assert.match(support.html, /Şifremi unuttum/);

  const del = await get('/pages/delete-account');
  assert.equal(del.status, 200);
  assert.match(del.html, /Hesabımı sil/);
  assert.match(del.html, /<ol><li>/);
});

test('English only when asked for (?lang=en); anything else is Turkish', async () => {
  const en = await get('/pages/delete-account?lang=en');
  assert.match(en.html, /<html lang="en">/);
  assert.match(en.html, /Delete my account/);
  assert.match(en.html, /href="\/delete-account"[^>]*hreflang="tr"/); // the switch goes back to Turkish
  assert.match(en.html, /<link rel="alternate" hreflang="en" href="https:\/\/example\.test:4011\/delete-account\?lang=en">/);
  const odd = await get('/pages/support?lang=de');
  assert.match(odd.html, /<html lang="tr">/);
});

test('the contact address comes from SUPPORT_EMAIL until the admin enters one', async () => {
  assert.ok(!/mailto:/.test((await get('/pages/support')).html));
  process.env.SUPPORT_EMAIL = 'support@orthena.test';
  const withMail = await get('/pages/support');
  assert.match(withMail.html, /<a href="mailto:support@orthena\.test">support@orthena\.test<\/a>/);
  assert.match((await get('/pages/delete-account')).html, /mailto:support@orthena\.test/);
  delete process.env.SUPPORT_EMAIL;
});

test('an unknown page is a 404, not a crash', async () => {
  assert.equal((await get('/pages/admin')).status, 404);
  assert.equal((await get('/pages/..%2Fetc')).status, 404);
});

test('the legal-text Markdown is escaped: an admin text can not inject markup', () => {
  const html = markdown('# Başlık <img src=x onerror=alert(1)>\n\n- **kalın** & "tırnak"\n- yazi@example.com ve https://orthena.app/x\n\n<script>alert(1)</script>');
  assert.ok(!/<img|<script/.test(html));
  assert.match(html, /<h2>Başlık &lt;img/);
  assert.match(html, /<ul><li><strong>kalın<\/strong> &amp; &quot;tırnak&quot;<\/li>/);
  assert.match(html, /<a href="mailto:yazi@example\.com">yazi@example\.com<\/a>/);
  assert.match(html, /<a href="https:\/\/orthena\.app\/x" rel="noopener">/);
  assert.match(html, /<p>&lt;script&gt;alert\(1\)&lt;\/script&gt;<\/p>/);
});
