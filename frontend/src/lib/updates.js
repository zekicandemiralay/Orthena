import { create } from 'zustand';
import { desktop, isNative, openExternal, plugin } from './native';
import { apiUrl } from './apiUrl';
import { APP_ROLE } from './appRole';

// App updates.
//
//   store builds   (Google Play, App Store: VITE_CHANNEL=play | appstore) are
//                  updated by the store; the app never updates itself (Play
//                  forbids it) and only links to its store page
//   GitHub builds  (the Android APKs for testing, the desktop app): the latest
//                  GitHub release is the newest version; installing it
//                  downloads that release's file
//   web            always the server's current version
//
// Separately, this app's own server can require a minimum version
// (MIN_APP_VERSION in .env) when an older app would no longer work with it.

export const CHANNEL = import.meta.env?.VITE_CHANNEL || 'github';
export const STORE_BUILD = CHANNEL === 'play' || CHANNEL === 'appstore';
// "Orthena Test": a test build for the private test server; a newer test build replaces it.
export const TEST_BUILD = CHANNEL === 'staging';
const APP_ID = APP_ROLE === 'pro' ? 'com.orthena.pro' : 'com.orthena.app';
const APPSTORE_ID = APP_ROLE === 'pro' ? import.meta.env?.VITE_APPSTORE_ID_PRO : import.meta.env?.VITE_APPSTORE_ID_CLIENT;

/** This app's own store page. */
export function storeUrl() {
  if (CHANNEL === 'play') return `https://play.google.com/store/apps/details?id=${APP_ID}`;
  if (CHANNEL === 'appstore') return APPSTORE_ID ? `https://apps.apple.com/app/id${APPSTORE_ID}` : 'https://apps.apple.com/search?term=Orthena';
  return null;
}

const REPO = 'zekicandemiralay/Orthena';
export const RELEASES_URL = `https://github.com/${REPO}/releases/latest`;
export const TEST_BUILDS_URL = `https://github.com/${REPO}/releases/tag/test-build`;

/** -1 / 0 / 1, comparing "1.2.3" style versions (a leading "v" is ignored). */
export function compareVersions(a, b) {
  const pa = String(a || '0').replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0').replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) > (pb[i] || 0)) return 1;
    if ((pa[i] || 0) < (pb[i] || 0)) return -1;
  }
  return 0;
}

export function platform() {
  if (isNative()) return window.Capacitor?.getPlatform?.() === 'ios' ? 'ios' : 'android';
  if (desktop()) return 'desktop';
  return 'web';
}

export async function installedVersion(p = platform()) {
  try {
    if (p === 'android' || p === 'ios') return (await plugin('App').getInfo()).version;
    if (p === 'desktop') return await desktop().app.getVersion();
  } catch {
    /* unknown */
  }
  return null;
}

async function latestRelease() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { signal: controller.signal });
    if (!res.ok) throw new Error(`GitHub ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/** What to download for this device: the APK, the Windows installer, or (Mac/Linux, web) the release page. */
export function downloadUrl(release, p = platform()) {
  if (!release) return null;
  if (p === 'android') {
    // One APK per app: Orthena-Android.apk (clients), Orthena-Pro-Android.apk (businesses).
    const name = APP_ROLE === 'pro' ? 'Orthena-Pro-Android.apk' : 'Orthena-Android.apk';
    return release.assets?.find((a) => a.name === name)?.browser_download_url || release.html_url;
  }
  if (p === 'desktop' && /Windows/i.test(navigator.userAgent)) {
    return release.assets?.find((a) => a.name.endsWith('x64-setup.exe'))?.browser_download_url || release.html_url;
  }
  return release.html_url;
}

/**
 * Android: download the APK and hand it to Android's installer (the Updater
 * plugin). Desktop: open the installer download — the Windows installer
 * updates the app in place. Web: the release page.
 */
export async function installUpdate(url, version, p = platform()) {
  if (STORE_BUILD) {
    openExternal(storeUrl());
    return 'opened';
  }
  const updater = plugin('Updater');
  if (p === 'android' && updater && url?.endsWith('.apk')) {
    await updater.downloadUpdate({ url, version });
    return 'downloading';
  }
  openExternal(url || RELEASES_URL);
  return 'opened';
}

export const useUpdates = create(() => ({
  platform: platform(),
  current: null, // installed version (Android / desktop)
  latest: null, // newest release version
  url: null,
  releaseUrl: null,
  checking: false,
  error: null,
  checkedAt: 0,
  dismissed: false, // the banner was closed for this run of the app
}));

/** Look for a newer release. Quietly does nothing when offline, and in store builds (the store updates them). */
export async function checkForUpdate() {
  const p = platform();
  if (STORE_BUILD || TEST_BUILD) {
    useUpdates.setState({ current: await installedVersion(p), checkedAt: Date.now() });
    return;
  }
  useUpdates.setState({ checking: true, error: null });
  try {
    const [current, release] = await Promise.all([installedVersion(p), latestRelease()]);
    useUpdates.setState({
      current,
      latest: release.tag_name?.replace(/^v/, '') || null,
      url: downloadUrl(release, p),
      releaseUrl: release.html_url,
      checking: false,
      checkedAt: Date.now(),
    });
  } catch (e) {
    useUpdates.setState({ checking: false, error: e.message });
  }
}

export const hasUpdate = (s) => s.platform !== 'web' && !!s.current && !!s.latest && compareVersions(s.latest, s.current) > 0;

/** Installed apps check a few seconds after start, then every 6 hours while running. */
export function startUpdateChecks() {
  if (platform() === 'web' || STORE_BUILD || TEST_BUILD) return () => {};
  const first = setTimeout(checkForUpdate, 6000);
  const timer = setInterval(checkForUpdate, 6 * 3600 * 1000);
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}

// ---- minimum version required by the server ------------------------------------------

const MIN_KEY = 'orthena_min_version';

/**
 * The server's minimum app version, or null. Fails open: unreachable server →
 * the last answer it gave (if any), otherwise no requirement.
 */
export async function requiredVersion() {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const res = await fetch(apiUrl('/api/app'), { signal: controller.signal, credentials: 'include' });
    clearTimeout(timer);
    if (res.ok) {
      const { minVersion } = await res.json();
      if (minVersion) localStorage.setItem(MIN_KEY, minVersion);
      else localStorage.removeItem(MIN_KEY);
      return minVersion || null;
    }
  } catch {
    /* offline */
  }
  return localStorage.getItem(MIN_KEY);
}
