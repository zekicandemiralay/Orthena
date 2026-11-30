// The app icons, drawn here as SVG and rendered to every PNG the apps need:
//
//   Orthena      (clients)     teal background
//   Orthena Pro  (businesses)  dark slate background
//
// A calendar page with a check mark and a small clock: appointments, kept.
// Run after changing the design (needs Chrome and tests/node_modules):
//
//   cd tests && npm ci && cd .. && node branding/icons.mjs
//
// Writes:
//   frontend/public/logo.png, logo-pro.png, logo-maskable.png, logo-pro-maskable.png
//   branding/orthena-1024.png, orthena-pro-1024.png    (full-bleed squares: iPhone, desktop)
//   mobile/android/app/src/{client,pro}/res/mipmap-*/ic_launcher*.png
//   mobile/ios/App/App/Assets.xcassets (Orthena icon + launch image), branding/ios-pro (Orthena Pro)

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(ROOT, 'tests', 'package.json'));
const puppeteer = require('puppeteer-core');

const CHROME =
  process.env.CHROME ||
  [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find((p) => fs.existsSync(p));

const THEMES = {
  client: { bg1: '#2dd4bf', bg2: '#0f766e', header: '#0d9488', rings: '#115e59', check: '#0d9488' },
  pro: { bg1: '#334155', bg2: '#0b1220', header: '#14b8a6', rings: '#0f766e', check: '#0d9488' },
};

/**
 * layer: 'full'  background + mark (square, full bleed)
 *        'bg'    background only
 *        'fg'    mark only, transparent (adaptive icon foreground)
 * shape: 'square' | 'rounded' | 'circle' (transparent outside)
 * scale: size of the mark (1 = as designed; smaller keeps it inside masks)
 */
function svg(theme, { layer = 'full', shape = 'square', scale = 1 } = {}) {
  const t = THEMES[theme];
  const clip = shape === 'rounded' ? '<clipPath id="c"><rect width="1024" height="1024" rx="230"/></clipPath>' : shape === 'circle' ? '<clipPath id="c"><circle cx="512" cy="512" r="512"/></clipPath>' : '';
  const clipAttr = shape === 'square' ? '' : 'clip-path="url(#c)"';
  const bg = layer === 'fg' ? '' : `<rect width="1024" height="1024" fill="url(#bg)"/>`;
  const mark =
    layer === 'bg'
      ? ''
      : `<g transform="translate(512 512) scale(${scale}) translate(-512 -512)">
    <g filter="url(#sh)"><rect x="222" y="262" width="580" height="540" rx="92" fill="#ffffff"/></g>
    <path d="M222 354a92 92 0 0 1 92-92h396a92 92 0 0 1 92 92v58H222z" fill="${t.header}"/>
    <rect x="344" y="200" width="56" height="140" rx="28" fill="${t.rings}"/>
    <rect x="624" y="200" width="56" height="140" rx="28" fill="${t.rings}"/>
    <path d="M372 596l98 98l186-206" fill="none" stroke="${t.check}" stroke-width="68" stroke-linecap="round" stroke-linejoin="round"/>
    <g transform="translate(756 756)">
      <circle r="122" fill="#f59e0b" stroke="#ffffff" stroke-width="30"/>
      <path d="M0-62V0l44 32" fill="none" stroke="#ffffff" stroke-width="28" stroke-linecap="round" stroke-linejoin="round"/>
    </g>
  </g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${t.bg1}"/><stop offset="1" stop-color="${t.bg2}"/></linearGradient>
    <filter id="sh" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="20" stdDeviation="24" flood-color="#000" flood-opacity="0.28"/></filter>
    ${clip}
  </defs>
  <g ${clipAttr}>${bg}${mark}</g>
</svg>`;
}

async function main() {
  if (!CHROME) throw new Error('No Chrome found; set CHROME=/path/to/chrome');
  const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: process.env.CI ? ['--no-sandbox'] : [] });
  const page = await browser.newPage();
  async function render(file, markup, size) {
    await page.setViewport({ width: size, height: size, deviceScaleFactor: 1 });
    await page.setContent(
      `<html><body style="margin:0;background:transparent">${markup.replace('width="1024" height="1024"', `width="${size}" height="${size}"`)}</body></html>`
    );
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await page.screenshot({ path: file, omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
  }

  const pub = path.join(ROOT, 'frontend', 'public');
  for (const [theme, name] of [
    ['client', 'logo'],
    ['pro', 'logo-pro'],
  ]) {
    await render(path.join(pub, `${name}.png`), svg(theme, { shape: 'rounded' }), 512);
    await render(path.join(pub, `${name}-maskable.png`), svg(theme, { scale: 0.78 }), 512);
    await render(path.join(ROOT, 'branding', `${theme === 'pro' ? 'orthena-pro' : 'orthena'}-1024.png`), svg(theme, { scale: 0.92 }), 1024);
  }

  // Android launcher icons per app flavor. Legacy (pre-8.0) 48dp icons, and
  // adaptive layers at 108dp whose mark stays inside the 66dp safe zone.
  const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const theme of ['client', 'pro']) {
    const res = path.join(ROOT, 'mobile', 'android', 'app', 'src', theme, 'res');
    for (const [d, f] of Object.entries(densities)) {
      const dir = path.join(res, `mipmap-${d}`);
      await render(path.join(dir, 'ic_launcher.png'), svg(theme, { shape: 'rounded', scale: 0.9 }), Math.round(48 * f));
      await render(path.join(dir, 'ic_launcher_round.png'), svg(theme, { shape: 'circle', scale: 0.82 }), Math.round(48 * f));
      await render(path.join(dir, 'ic_launcher_foreground.png'), svg(theme, { layer: 'fg', scale: 0.6 }), Math.round(108 * f));
      await render(path.join(dir, 'ic_launcher_background.png'), svg(theme, { layer: 'bg' }), Math.round(108 * f));
    }
  }
  // iPhone: the App Store refuses icons with an alpha channel, so the 1024 px
  // icon is written as an RGB PNG from the rendered pixels. Orthena's go into
  // the Xcode project; Orthena Pro's sit in branding/ios-pro and the release
  // build swaps them in for that app.
  async function renderOpaque(file, markup, size) {
    await page.setViewport({ width: size, height: size, deviceScaleFactor: 1 });
    await page.setContent('<html><body style="margin:0"></body></html>');
    const b64 = await page.evaluate(
      async (src, n) => {
        const img = new Image();
        img.src = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(src)))}`;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = n;
        c.height = n;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, n, n);
        ctx.drawImage(img, 0, 0, n, n);
        const px = ctx.getImageData(0, 0, n, n).data;
        let s = '';
        for (let i = 0; i < px.length; i += 0x8000) s += String.fromCharCode.apply(null, px.subarray(i, i + 0x8000));
        return btoa(s);
      },
      markup,
      size
    );
    const rgba = Buffer.from(b64, 'base64');
    const raw = Buffer.alloc(size * (size * 3 + 1));
    for (let y = 0; y < size; y++) {
      raw[y * (size * 3 + 1)] = 0; // filter: none
      for (let x = 0; x < size; x++) {
        const s = (y * size + x) * 4;
        const d = y * (size * 3 + 1) + 1 + x * 3;
        raw[d] = rgba[s];
        raw[d + 1] = rgba[s + 1];
        raw[d + 2] = rgba[s + 2];
      }
    }
    const chunk = (type, data) => {
      const len = Buffer.alloc(4);
      len.writeUInt32BE(data.length);
      const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
      const crc = Buffer.alloc(4);
      crc.writeUInt32BE(zlib.crc32(td) >>> 0);
      return Buffer.concat([len, td, crc]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(size, 0);
    ihdr.writeUInt32BE(size, 4);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 2; // RGB, no alpha
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
    );
  }
  const splash = (theme) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2732 2732" width="1024" height="1024"><rect width="2732" height="2732" fill="#ffffff"/>` +
    `<svg x="1066" y="1066" width="600" height="600" viewBox="0 0 1024 1024">${svg(theme, { shape: 'rounded' }).replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')}</svg></svg>`;

  const iosApp = path.join(ROOT, 'mobile', 'ios', 'App', 'App', 'Assets.xcassets');
  const iosPro = path.join(ROOT, 'branding', 'ios-pro');
  await renderOpaque(path.join(iosApp, 'AppIcon.appiconset', 'AppIcon-512@2x.png'), svg('client', { scale: 0.92 }), 1024);
  await renderOpaque(path.join(iosPro, 'AppIcon-512@2x.png'), svg('pro', { scale: 0.92 }), 1024);
  for (const [theme, dir, names] of [
    ['client', path.join(iosApp, 'Splash.imageset'), ['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png']],
    ['pro', iosPro, ['splash-2732x2732.png']],
  ]) {
    await render(path.join(dir, names[0]), splash(theme), 2732);
    for (const n of names.slice(1)) fs.copyFileSync(path.join(dir, names[0]), path.join(dir, n));
  }

  await browser.close();
  console.log('icons rendered');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
