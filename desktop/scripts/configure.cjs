// Points the desktop app (Orthena Pro) at a server: the window's address and
// the only address its page may use the system notifications / link opening
// from. Run by the release workflow before building:
//
//   SERVER_URL=https://example.org node scripts/configure.cjs

const fs = require('fs');
const path = require('path');

const server = (process.env.SERVER_URL || 'https://quarcnet0.tail84500c.ts.net:4011').replace(/\/+$/, '');
const origin = new URL(server).origin;
const dir = path.join(__dirname, '..');

const confPath = path.join(dir, 'src-tauri', 'tauri.conf.json');
const conf = JSON.parse(fs.readFileSync(confPath, 'utf8'));
conf.build.devUrl = origin;
conf.app.windows[0].url = origin;
fs.writeFileSync(confPath, `${JSON.stringify(conf, null, 2)}\n`);

const capPath = path.join(dir, 'src-tauri', 'capabilities', 'default.json');
const cap = JSON.parse(fs.readFileSync(capPath, 'utf8'));
cap.remote.urls = [`${origin}/*`];
fs.writeFileSync(capPath, `${JSON.stringify(cap, null, 2)}\n`);

fs.writeFileSync(
  path.join(dir, 'dist', 'index.html'),
  `<!doctype html>
<!-- Shown only if the window could not open the server's address. -->
<html><head><meta charset="utf-8"><title>Orthena Pro</title>
<meta http-equiv="refresh" content="0; url=${origin}/"></head>
<body style="font-family:system-ui;padding:2rem">Orthena Pro…</body></html>
`
);
console.log(`desktop app -> ${origin}`);
