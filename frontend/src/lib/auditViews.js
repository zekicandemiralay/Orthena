import { api, isNetworkError } from './api';
import { serverIso } from './clock';
import useAuthStore from '../store/authStore';

// KVKK access log: a provider opening a client's record happens on the device
// (from its offline copy), so the view is queued here and reported to the
// server — right away, or with the next sync when offline. The client can
// see who looked at their records (Profile → Privacy).

const KEY = 'orthena_audit_views';
const SAME_VIEW_MS = 10 * 60 * 1000; // re-opening within 10 minutes is the same visit

const read = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '[]');
  } catch {
    return [];
  }
};
const save = (q) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(q.slice(-500)));
  } catch {
    /* storage full: drop */
  }
};

const lastSeen = new Map();

export function recordView(clientId, section = 'client') {
  const me = useAuthStore.getState().user;
  if (me?.kind !== 'provider' || !clientId) return;
  const key = `${clientId}|${section}`;
  const now = Date.now();
  if (now - (lastSeen.get(key) || 0) < SAME_VIEW_MS) return;
  lastSeen.set(key, now);
  save([...read(), { client_id: clientId, section, at: serverIso() }]);
  flushViews();
}

let flushing = null;

/** Send queued views; kept for later when offline. */
export function flushViews() {
  if (flushing) return flushing;
  flushing = (async () => {
    try {
      for (let q = read(); q.length; q = read()) {
        const batch = q.slice(0, 200);
        await api('/api/audit/views', { method: 'POST', body: { events: batch } });
        save(read().slice(batch.length));
      }
    } catch (e) {
      if (!isNetworkError(e)) save([]); // refused (e.g. signed out): nothing to retry
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}

export const clearViews = () => save([]);
