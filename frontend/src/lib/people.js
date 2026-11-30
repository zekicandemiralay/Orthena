import { differenceInYears, parseISO } from 'date-fns';

// Names, initials, ages, usernames, and the Turkish ID number check.

export function providerName(profile, fallback = '') {
  if (!profile || profile.is_deleted) return fallback;
  const name = [profile.first_name, profile.last_name].filter(Boolean).join(' ').trim();
  if (!name) return fallback;
  return [profile.title, name].filter(Boolean).join(' ');
}

export function clientName(profile, fallback = '') {
  if (!profile || profile.is_deleted) return fallback;
  return [profile.first_name, profile.last_name].filter(Boolean).join(' ').trim() || fallback;
}

export function initials(name) {
  const parts = String(name || '')
    .replace(/^(Prof\.|Doç\.|Dr\.|Dt\.|Uzm\.|Op\.)\s*/gi, '')
    .replace(/(Prof\.|Doç\.|Dr\.|Dt\.|Uzm\.|Op\.)\s*/gi, '')
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return '?';
  const first = parts[0][0];
  const last = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return (first + last).toLocaleUpperCase('tr');
}

export function ageFrom(birthDate, now = new Date()) {
  if (!birthDate) return null;
  try {
    const age = differenceInYears(now, parseISO(birthDate));
    return age >= 0 && age < 150 ? age : null;
  } catch {
    return null;
  }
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

/**
 * T.C. Kimlik No: 11 digits, not starting with 0;
 * digit 10 = ((d1+d3+d5+d7+d9)·7 − (d2+d4+d6+d8)) mod 10;
 * digit 11 = (d1+…+d10) mod 10.
 */
export function isValidTckn(v) {
  if (!/^[1-9]\d{10}$/.test(v || '')) return false;
  const d = [...v].map(Number);
  const odd = d[0] + d[2] + d[4] + d[6] + d[8];
  const even = d[1] + d[3] + d[5] + d[7];
  if ((((odd * 7 - even) % 10) + 10) % 10 !== d[9]) return false;
  return d.slice(0, 10).reduce((a, b) => a + b, 0) % 10 === d[10];
}

/** Light check: something@something.tld */
export const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v || '');
