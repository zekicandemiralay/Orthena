// Names, initials and usernames.

/** A provider is shown by their name, or by their business name when they gave no name. */
export function providerName(profile, fallback = '') {
  if (!profile || profile.is_deleted) return fallback;
  const name = [profile.first_name, profile.last_name].filter(Boolean).join(' ').trim();
  return name || profile.business_name || fallback;
}

export function clientName(profile, fallback = '') {
  if (!profile || profile.is_deleted) return fallback;
  return [profile.first_name, profile.last_name].filter(Boolean).join(' ').trim() || fallback;
}

export function initials(name) {
  const parts = String(name || '')
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return '?';
  const first = parts[0][0];
  const last = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return (first + last).toLocaleUpperCase('tr');
}

const TR_MAP = { ç: 'c', ğ: 'g', ı: 'i', i̇: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };

/** "Ayşe Nur", "Yılmaz" -> "aysenur.yilmaz" (the provider can change it). */
export function suggestUsername(first, last) {
  const clean = (s) =>
    String(s || '')
      .toLocaleLowerCase('tr')
      .replace(/[çğıöşüâîû]|i̇/g, (c) => TR_MAP[c] || c)
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]/g, '');
  return [clean(first), clean(last)].filter(Boolean).join('.').slice(0, 32);
}

export const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{1,30}[a-z0-9]$/;

/** Light check: something@something.tld */
export const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v || '');

/** May this person act as an administrator now (two-step sign-in included)? */
export const canAdmin = (me) => !!me?.is_admin && me.admin_2fa !== 'setup' && me.admin_2fa !== 'verify';
