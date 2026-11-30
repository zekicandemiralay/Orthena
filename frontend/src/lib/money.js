// Money as integer minor units (kuruş / cents) everywhere; text only at the edges.

export const CURRENCIES = ['TRY', 'EUR', 'USD', 'GBP'];

const localeOf = (lang) => (lang === 'tr' ? 'tr-TR' : 'en-GB');

/** 125050 -> "₺1.250,50" (tr) / "₺1,250.50" (en). Whole amounts drop the ",00". */
export function formatMoney(minor, currency = 'TRY', lang = 'en') {
  const value = (minor || 0) / 100;
  const whole = Number.isInteger(value);
  try {
    return new Intl.NumberFormat(localeOf(lang), {
      style: 'currency',
      currency,
      currencyDisplay: 'narrowSymbol', // "₺1,250" in English too, not "TRY 1,250"
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${value.toFixed(whole ? 0 : 2)} ${currency}`;
  }
}

/** Minor units -> what goes back into an input box ("1250,5" / "1250.5"). */
export function toInput(minor, lang = 'en') {
  if (minor == null || minor === '') return '';
  const v = minor / 100;
  const text = Number.isInteger(v) ? String(v) : v.toFixed(2);
  return lang === 'tr' ? text.replace('.', ',') : text;
}

/**
 * What someone typed -> minor units, or null when it isn't an amount.
 * Accepts both "1.250,50" and "1,250.50" (and "1250", "12,5", "₺ 3 000"):
 * with both separators the last one is the decimal point; with one kind only,
 * it is a decimal point when it appears once and is followed by 1–2 digits.
 */
export function parseMoney(input) {
  if (typeof input === 'number') return Number.isFinite(input) && input >= 0 ? Math.round(input * 100) : null;
  let s = String(input ?? '').replace(/[\s ₺$€£]|TL|TRY|EUR|USD|GBP/gi, '');
  if (!s) return null;
  if (!/^\d[\d.,]*$/.test(s)) return null;
  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  let decimalSep = null;
  if (lastDot >= 0 && lastComma >= 0) decimalSep = lastDot > lastComma ? '.' : ',';
  else {
    const sep = lastDot >= 0 ? '.' : lastComma >= 0 ? ',' : null;
    if (sep) {
      const count = s.split(sep).length - 1;
      const after = s.length - s.lastIndexOf(sep) - 1;
      if (count === 1 && after >= 1 && after <= 2) decimalSep = sep;
    }
  }
  let intPart = s;
  let frac = '';
  if (decimalSep) {
    const i = s.lastIndexOf(decimalSep);
    intPart = s.slice(0, i);
    frac = s.slice(i + 1);
    if (!/^\d{1,2}$/.test(frac)) return null;
  }
  // Whatever separator is left in the whole part groups thousands: "1.250.000",
  // never "1.2345" — one kind only, groups of exactly three digits.
  if (/[.,]/.test(intPart)) {
    const sep = intPart.match(/[.,]/)[0];
    const re = sep === '.' ? /^\d{1,3}(\.\d{3})+$/ : /^\d{1,3}(,\d{3})+$/;
    if (!re.test(intPart)) return null;
  }
  intPart = intPart.replace(/[.,]/g, '');
  if (!/^\d+$/.test(intPart)) return null;
  const minor = Number(intPart) * 100 + Number((frac + '00').slice(0, 2));
  return Number.isSafeInteger(minor) ? minor : null;
}
