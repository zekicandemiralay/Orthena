// Copies the frontend build (made with VITE_API_URL pointing at the server)
// into the Capacitor web folder. The Android app bundles these files and talks
// to the server cross-origin with its session cookie.
const fs = require('fs');
const path = require('path');
const src = path.join(__dirname, '..', '..', 'frontend', 'dist');
const dst = path.join(__dirname, '..', 'www');
if (!fs.existsSync(path.join(src, 'index.html'))) {
  console.error('No frontend build: cd ../frontend && VITE_API_URL=https://… npm run build');
  process.exit(1);
}
fs.rmSync(dst, { recursive: true, force: true });
fs.cpSync(src, dst, { recursive: true });
// No service worker inside the app (it bundles its files; a worker there can leave the app blank).
fs.rmSync(path.join(dst, 'sw.js'), { force: true });
console.log(`copied ${src} -> ${dst}`);
