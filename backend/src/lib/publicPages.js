// The public pages as plain HTML, made on the server: /privacy, /terms, /support,
// /delete-account. The app itself is a JavaScript page, so a store reviewer, a
// link checker or a search crawler that opens these URLs without running scripts
// would see an empty shell. nginx sends exactly these four paths here (see
// frontend/nginx.conf); inside the app the same routes are React pages.
//
// Turkish by default, English with ?lang=en. No scripts, no cookies, no tracking.

const TEXTS = require('./publicTexts');

const SLUGS = ['privacy', 'terms', 'support', 'delete-account'];

const escapeHtml = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Escaped text with **bold**, e-mail addresses and https links made clickable. */
function inline(text) {
  return escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\bhttps:\/\/[^\s<)]+/g, (u) => `<a href="${u}" rel="noopener">${u}</a>`)
    .replace(/\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, (m) => `<a href="mailto:${m}">${m}</a>`);
}

/**
 * The tiny Markdown the legal texts use (same subset as the app's DocText):
 * "# " / "## " headings, "- " bullets, **bold**, blank lines between paragraphs.
 * Everything is escaped first, so an admin's own text can't inject markup.
 */
function markdown(text) {
  const out = [];
  let list = null;
  const flush = () => {
    if (list) out.push(`<ul>${list.map((x) => `<li>${inline(x)}</li>`).join('')}</ul>`);
    list = null;
  };
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trimEnd();
    if (/^\s*[-•] /.test(line)) {
      (list ??= []).push(line.replace(/^\s*[-•] /, ''));
      continue;
    }
    flush();
    if (!line.trim()) continue;
    if (line.startsWith('## ')) out.push(`<h3>${inline(line.slice(3))}</h3>`);
    else if (line.startsWith('# ')) out.push(`<h2>${inline(line.slice(2))}</h2>`);
    else out.push(`<p>${inline(line)}</p>`);
  }
  flush();
  return out.join('\n');
}

function supportBody(p, contact) {
  return [
    `<p>${inline(p.supportIntro)}</p>`,
    `<h2>${inline(p.faqForgot)}</h2><p>${inline(p.faqForgotText)}</p>`,
    `<h2>${inline(p.faqJoin)}</h2><p>${inline(p.faqJoinText)}</p>`,
    `<h2>${inline(p.faqDelete)}</h2><p>${inline(p.faqDeleteText)}</p>`,
    `<h2>${inline(p.contact)}</h2><p>${contact ? inline(contact) : inline(p.contactInApp)}</p>`,
  ].join('\n');
}

function deleteBody(p, contact) {
  return [
    `<p>${inline(p.deleteIntro)}</p>`,
    `<ol><li>${inline(p.deleteStep1)}</li><li>${inline(p.deleteStep2)}</li><li>${inline(p.deleteStep3)}</li></ol>`,
    `<h2>${inline(p.deleteWhat)}</h2>`,
    `<p>${inline(p.deleteWhatClient)}</p>`,
    `<p>${inline(p.deleteWhatPro)}</p>`,
    `<p>${inline(p.deleteKept)}</p>`,
    `<h2>${inline(p.deleteNoApp)}</h2>`,
    `<p>${inline(p.deleteNoAppText)}${contact ? ` ${inline(contact)}` : ''}</p>`,
  ].join('\n');
}

const CSS = `
:root{color-scheme:light dark;--bg:#fafafa;--card:#fff;--text:#1f2937;--muted:#6b7280;--line:#e5e7eb;--accent:#7e22ce}
@media (prefers-color-scheme:dark){:root{--bg:#0a0a0a;--card:#171717;--text:#e5e7eb;--muted:#9ca3af;--line:#262626;--accent:#c084fc}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif}
.wrap{max-width:46rem;margin:0 auto;padding:1.25rem 1rem 4rem}
header{display:flex;align-items:center;gap:.75rem;margin-bottom:1.25rem}
header a.brand{display:flex;align-items:center;gap:.6rem;font-weight:600;color:inherit;text-decoration:none}
header img{width:36px;height:36px;border-radius:10px}
header .end{margin-left:auto;display:flex;gap:1rem;font-size:.9rem}
a{color:var(--accent)}
h1{font-size:1.6rem;line-height:1.25;margin:0 0 1rem;letter-spacing:-.01em}
article{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:1.25rem 1.4rem;overflow-wrap:anywhere}
article h2{font-size:1.15rem;margin:1.4rem 0 .4rem}
article h2:first-child{margin-top:0}
article h3{font-size:1rem;margin:1.1rem 0 .3rem}
article p{margin:.6rem 0}
article ul,article ol{margin:.6rem 0;padding-left:1.3rem}
article li{margin:.25rem 0}
nav.foot{margin-top:1.5rem;display:flex;flex-wrap:wrap;gap:.4rem 1.2rem;font-size:.9rem}
nav.foot a{color:var(--muted)}
`;

/**
 * @param slug     one of SLUGS
 * @param lang     'tr' | 'en'
 * @param notice   { tr, en } privacy notice texts (placeholders filled), terms likewise
 * @param contact  the public contact address, or ''
 * @param baseUrl  PUBLIC_URL (for canonical / alternate links), or ''
 * @returns the HTML string
 */
function renderPage(slug, lang, { notice, terms, contact = '', baseUrl = '' }) {
  const L = lang === 'en' ? 'en' : 'tr';
  const T = TEXTS[L];
  const p = T.public;
  const bodies = {
    privacy: [T.consent.noticeTitle, () => markdown(notice[L])],
    terms: [T.consent.termsTitle, () => markdown(terms[L])],
    support: [p.support, () => supportBody(p, contact)],
    'delete-account': [p.deleteAccount, () => deleteBody(p, contact)],
  };
  const [title, body] = bodies[slug];
  const q = (l) => (l === 'en' ? '?lang=en' : '');
  const href = (s, l = L) => `/${s}${q(l)}`;
  const base = String(baseUrl || '').replace(/\/+$/, '');
  const other = L === 'en' ? 'tr' : 'en';
  const alt = base
    ? `<link rel="canonical" href="${escapeHtml(base + href(slug))}">
<link rel="alternate" hreflang="tr" href="${escapeHtml(`${base}/${slug}`)}">
<link rel="alternate" hreflang="en" href="${escapeHtml(`${base}/${slug}?lang=en`)}">
<link rel="alternate" hreflang="x-default" href="${escapeHtml(`${base}/${slug}`)}">`
    : '';
  const nav = [
    ['privacy', p.privacy],
    ['terms', p.terms],
    ['support', p.support],
    ['delete-account', p.deleteAccount],
  ]
    .map(([s, label]) => `<a href="${href(s)}">${escapeHtml(label)}</a>`)
    .join('\n');

  return `<!doctype html>
<html lang="${L}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(title)} — Orthena</title>
<meta name="description" content="${escapeHtml(T.page.desc[slug])}">
<link rel="icon" href="/logo.png">
${alt}
<style>${CSS}</style>
</head>
<body>
<div class="wrap">
<header>
<a class="brand" href="/"><img src="/logo.png" alt="" width="36" height="36"><span>Orthena</span></a>
<div class="end"><a href="/">${escapeHtml(T.page.openApp)}</a><a href="${href(slug, other)}" hreflang="${other}" lang="${other}">${escapeHtml(T.page.otherLang)}</a></div>
</header>
<main>
<h1>${escapeHtml(title)}</h1>
<article>
${body()}
</article>
</main>
<nav class="foot">
${nav}
</nav>
</div>
</body>
</html>
`;
}

module.exports = { SLUGS, renderPage, markdown };
