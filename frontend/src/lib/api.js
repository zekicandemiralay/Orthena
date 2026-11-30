import { apiUrl } from './apiUrl';

export class AuthError extends Error {}

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.status = status;
    this.data = data || {};
    this.code = data?.code;
  }
}

/** True when fetch failed because there is no connection (not an HTTP error). */
export const isNetworkError = (e) => e instanceof TypeError || e?.name === 'AbortError';

/**
 * JSON request to the app's backend, with the session cookie. A 401 outside
 * /api/auth means the session is gone (AuthError); other failures are ApiError.
 */
export async function api(path, { method = 'GET', body, signal, timeout = 15000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  if (signal) signal.addEventListener('abort', () => controller.abort());
  let res;
  try {
    res = await fetch(apiUrl(path), {
      method,
      credentials: 'include',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty body */
  }
  if (res.status === 401 && !path.startsWith('/api/auth/')) throw new AuthError(data?.error || 'Session expired');
  if (!res.ok) throw new ApiError(data?.error || `Server returned ${res.status}`, res.status, data);
  return data;
}
