// Which app this is.
//
//   'client'  Orthena      — for clients (phone apps built with VITE_APP_ROLE=client)
//   'pro'     Orthena Pro  — for businesses (phone apps with VITE_APP_ROLE=pro, and
//                            the desktop app, which opens the web version with ?app=pro)
//   'both'    the web version in a browser: sign in or sign up as either
//
// A role from the address is remembered on that device.

const KEY = 'orthena_app_role';

function detect() {
  const built = import.meta.env?.VITE_APP_ROLE;
  if (built === 'client' || built === 'pro') return built;
  if (typeof window === 'undefined') return 'both';
  if (window.__TAURI__) return 'pro'; // the desktop app is Orthena Pro
  try {
    const asked = new URLSearchParams(window.location.search).get('app');
    if (asked === 'pro' || asked === 'client') {
      localStorage.setItem(KEY, asked);
      return asked;
    }
    if (asked === 'both') {
      localStorage.removeItem(KEY);
      return 'both';
    }
    const saved = localStorage.getItem(KEY);
    if (saved === 'pro' || saved === 'client') return saved;
  } catch {
    /* storage unavailable */
  }
  return 'both';
}

export const APP_ROLE = detect();

/** The account kind this app is for, or null (the web version: both). */
export const roleKind = APP_ROLE === 'pro' ? 'provider' : APP_ROLE === 'client' ? 'client' : null;

/** 'client' | 'pro' for an account kind. */
export const appForKind = (kind) => (kind === 'provider' ? 'pro' : 'client');

// Test builds for the private test server say so in their name.
const TEST = import.meta.env?.VITE_CHANNEL === 'staging';
export const appName = (app = APP_ROLE) => (app === 'pro' ? 'Orthena Pro' : 'Orthena') + (TEST ? ' Test' : '');
