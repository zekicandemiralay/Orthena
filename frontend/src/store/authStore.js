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

  /** kind: 'provider' | 'client' | undefined (the web version accepts either). username may be an email. */
  async login(kind, username, password, code) {
    const user = await api('/api/auth/login', { method: 'POST', body: { kind, username, password, code, platform: platform() } });
    return signedIn(set, user);
  },

  /** Open sign-up (the puzzle is already solved). Resolves the account, with email_sent. */
  async signup(body) {
    const user = await api('/api/auth/signup', { method: 'POST', body: { ...body, platform: platform() } });
    await signedIn(set, user);
    return user;
  },

  async verifyEmail(code) {
    const user = await api('/api/auth/email/verify', { method: 'POST', body: { code } });
    get().patchUser(user);
    return user;
  },

  resendEmail() {
    return api('/api/auth/email/resend', { method: 'POST' });
  },

  async changeEmail(email, password) {
    const user = await api('/api/auth/email', { method: 'POST', body: { email, password } });
    get().patchUser(user);
    return user;
  },

  requestReset(email) {
    return api('/api/auth/reset/request', { method: 'POST', body: { email } });
  },

  async completeReset(email, code, password) {
    const user = await api('/api/auth/reset/complete', { method: 'POST', body: { email, code, password, platform: platform() } });
    // Accounts with two-step sign-in sign in normally after the reset.
    if (user.signin) return { signin: true };
    return signedIn(set, user);
  },

  /** Deletes the account on the server, then everything on this device. */
  async deleteAccount(password) {
    await api('/api/auth/delete-account', { method: 'POST', body: { password } });
    const { stopNotifications } = await import('../lib/notifications');
    await stopNotifications().catch(() => {});
    localStorage.removeItem(KEY);
    await clearLocalData();
    set({ user: null, loading: false });
  },

  /** Username + 6-digit code -> { username, kind, created_by } for the "create password" step. */
  checkActivation(username, code) {
    return api('/api/auth/activation/check', { method: 'POST', body: { username, code } });
  },

  async completeActivation(username, code, password) {
    const user = await api('/api/auth/activation/complete', { method: 'POST', body: { username, code, password, platform: platform() } });
    return signedIn(set, user);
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
