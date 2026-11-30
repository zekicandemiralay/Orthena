import i18n from 'i18next';
import { AuthError, isNetworkError } from './api';

// What went wrong, in the app's language. The server sends a `code` with every
// error; its English `error` text is for logs only and never shown.

/** `offline`: the text for "no connection" in this place (defaults to a generic one). */
export function errorText(t, e, offline) {
  if (!e) return '';
  if (isNetworkError(e)) return offline || t('errors.network');
  if (e instanceof AuthError) return t('errors.unauthenticated');
  if (e.code && i18n.exists(`errors.${e.code}`)) return t(`errors.${e.code}`);
  if (e.status === 429) return t('errors.rate_limited');
  if (e.status === 413) return t('errors.too_large');
  if (e.status >= 500) return t('errors.server_error');
  return t('errors.unknown');
}
