import { create } from 'zustand';
import { api, ApiError, isNetworkError } from '../lib/api';
import { adoptAccount } from '../lib/sync';
import { db, clearLocalData } from '../lib/db';
import { isNative } from '../lib/native';

// This app's own accounts (providers and clients) — not the shared Quarc
// login. The session is an httpOnly cookie; the last known account is cached
// in localStorage so the app opens (and works) offline.

const KEY = 'orthena_user';

const cachedUser = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || 'null');
  } catch {
    return null;
  }
};

const platform = () => (isNative() ? 'android' : 'web');

async function signedIn(set, user) {
  await adoptAccount(user.id);
  localStorage.setItem(KEY, JSON.stringify(user));
  set({ user, loading: false });
  return user;
}

const useAuthStore = create((set, get) => ({
  user: cachedUser(),
  loading: true,

  async login(kind, username, password) {
    const user = await api('/api/auth/login', { method: 'POST', body: { kind, username, password, platform: platform() } });
    return signedIn(set, user);
  },

  /** Username + 6-digit code -> { username, kind, created_by } for the "create password" step. */
  checkActivation(username, code) {
    return api('/api/auth/activation/check', { method: 'POST', body: { username, code } });
  },

  async completeActivation(username, code, password) {
    const user = await api('/api/auth/activation/complete', { method: 'POST', body: { username, code, password, platform: platform() } });
    return signedIn(set, { id: user.id, username: user.username, kind: user.kind, is_admin: user.is_admin });
  },

  /**
   * Sign out. Local data is wiped so the next person on this device doesn't
   * see it — but not while edits are still waiting to upload (unless forced).
   */
  async logout({ force = false } = {}) {
    if (!force && (await db.outbox.count()) > 0) return false;
    const { stopNotifications } = await import('../lib/notifications');
    await stopNotifications().catch(() => {});
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    localStorage.removeItem(KEY);
    await clearLocalData();
    set({ user: null, loading: false });
    return true;
  },

  /** Update the cached account (e.g. a setting stored on the server). */
  patchUser(patch) {
    const user = { ...get().user, ...patch };
    localStorage.setItem(KEY, JSON.stringify(user));
    set({ user });
  },

  /** The server says the session is gone. Local data stays: it syncs again after signing back in. */
  sessionLost() {
    localStorage.removeItem(KEY);
    set({ user: null, loading: false });
  },

  async checkSession() {
    try {
      const user = await api('/api/auth/me', { timeout: 6000 });
      await signedIn(set, user);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) get().sessionLost();
      else if (isNetworkError(e) || e instanceof ApiError) set({ user: get().user, loading: false }); // offline / server down: keep working
      else set({ loading: false });
    }
  },
}));

export default useAuthStore;
