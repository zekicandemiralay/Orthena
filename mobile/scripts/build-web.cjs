// Builds the web app for one phone app and copies it into Capacitor's www/.
//
//   node scripts/build-web.cjs <client|pro> <github|play|appstore|staging>
//
//   client | pro      Orthena (clients) or Orthena Pro (businesses)
//   github            the APKs on the GitHub release (they can update themselves)
//   play | appstore   store builds (the store updates them)
//   staging           test builds for the private test server ("Orthena Test")
//
// The server address comes from SERVER_URL (default: the test server). The
// phone apps bundle these files and talk to that server.

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const [app = 'client', channel = 'github'] = process.argv.slice(2);
if (!['client', 'pro'].includes(app) || !['github', 'play', 'appstore', 'staging'].includes(channel)) {
  console.error('usage: node scripts/build-web.cjs <client|pro> <github|play|appstore|staging>');
  process.exit(2);
}
const server = (process.env.SERVER_URL || 'https://quarcnet0.tail84500c.ts.net:4011').replace(/\/+$/, '');
const front = path.join(__dirname, '..', '..', 'frontend');
const env = {
  ...process.env,
  VITE_API_URL: server,
  VITE_APP_ROLE: app,
  VITE_CHANNEL: channel,
};
console.log(`building ${app === 'pro' ? 'Orthena Pro' : 'Orthena'} (${channel}) for ${server}`);
execSync('npm run build', { cwd: front, env, stdio: 'inherit' });

const src = path.join(front, 'dist');
const dst = path.join(__dirname, '..', 'www');
fs.rmSync(dst, { recursive: true, force: true });
fs.cpSync(src, dst, { recursive: true });
// No service worker inside the app (it bundles its files; a worker there can leave the app blank).
fs.rmSync(path.join(dst, 'sw.js'), { force: true });
// The phone app's icon in the page (sign-in screen etc.) is the app's own.
if (app === 'pro') fs.copyFileSync(path.join(dst, 'logo-pro.png'), path.join(dst, 'logo.png'));
console.log(`copied ${src} -> ${dst}`);
