// When the Android app bundles the frontend (served from https://localhost),
// relative /api/... paths must be prefixed with the server's real origin.
// VITE_API_URL is set at build time for mobile; empty for the web build.
export const API_BASE = import.meta.env?.VITE_API_URL || '';

export function apiUrl(path) {
  return `${API_BASE}${path}`;
}

/** Where QR codes and shared links point: the web app's own address. */
export function publicOrigin() {
  return API_BASE || (typeof window !== 'undefined' ? window.location.origin : '');
}
