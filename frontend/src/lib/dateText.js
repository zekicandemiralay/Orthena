// Dates are typed and shown as dd.mm.yyyy (and times as 24-hour HH:MM)
// whatever the device's regional settings — the browser's own date/time
// fields follow those (mm/dd/yyyy, 10:00 AM on US-set devices). Values stay
// ISO: YYYY-MM-DD and HH:MM. Pure functions, unit-tested.

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidIsoDate(iso) {
  const m = ISO_RE.exec(iso || '');
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || y < 1000) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/** "2026-11-28" -> "28.11.2026" ('' for anything else). */
export const isoToText = (iso) => (isValidIsoDate(iso) ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '');

/** "28.11.2026" (also 28/11/2026, 28-11-2026) or an ISO date -> "2026-11-28"; null when not a real date. */
export function textToIso(text) {
  const s = String(text || '').trim();
  if (ISO_RE.test(s)) return isValidIsoDate(s) ? s : null;
  const m = /^(\d{1,2})\D(\d{1,2})\D(\d{4})$/.exec(s) || /^(\d{2})(\d{2})(\d{4})$/.exec(s);
  if (!m) return null;
  const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return isValidIsoDate(iso) ? iso : null;
}

/**
 * What the field shows while typing: digits get their dots added as you go
 * ("2811" -> "28.11.", "28112026" -> "28.11.2026"). When deleting, the text is
 * left as typed so a dot can be removed.
 */
export function typingDate(raw, previous = '') {
  if (ISO_RE.test(raw)) return isoToText(raw) || raw; // pasted / filled in as ISO
  if (raw.length < previous.length) return raw.replace(/[^\d.]/g, '');
  const d = raw.replace(/\D/g, '').slice(0, 8);
  if (d.length < 2) return d;
  if (d.length < 4) return `${d.slice(0, 2)}.${d.slice(2)}`;
  if (d.length === 4) return `${d.slice(0, 2)}.${d.slice(2)}.`;
  return `${d.slice(0, 2)}.${d.slice(2, 4)}.${d.slice(4)}`;
}

/** "9:5" / "0905" / "09:05" -> "09:05"; null when not a time. */
export function textToTime(text) {
  const s = String(text || '').trim();
  const m = /^(\d{1,2})[:.](\d{2})$/.exec(s) || /^(\d{2})(\d{2})$/.exec(s);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

/** Typing a time: "1030" -> "10:30". */
export function typingTime(raw, previous = '') {
  if (raw.length < previous.length) return raw.replace(/[^\d:]/g, '');
  if (/^\d{1,2}:\d{0,2}$/.test(raw)) return raw;
  const d = raw.replace(/\D/g, '').slice(0, 4);
  if (d.length < 3) return d.length === 2 ? `${d}:` : d;
  return `${d.slice(0, 2)}:${d.slice(2)}`;
}
