import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { format, formatDistanceToNowStrict, isToday, isTomorrow, isYesterday, parseISO } from 'date-fns';
import { enGB, tr } from 'date-fns/locale';
import useSettings from '../store/settingsStore';
import { formatMoney } from './money';

export const localeFor = (lang) => (lang?.startsWith('tr') ? tr : enGB);
export const langOf = (i18n) => (i18n.language?.startsWith('tr') ? 'tr' : 'en');

const toDate = (d) => (d instanceof Date ? d : typeof d === 'string' ? parseISO(d) : new Date(d));

/** Formatting bound to the current language. */
export function useFmt() {
  const { t, i18n } = useTranslation();
  const lang = langOf(i18n);
  const locale = localeFor(lang);
  const weekStartsOn = useSettings((s) => s.weekStartsOn);
  const f = useCallback((d, pattern) => (d ? format(toDate(d), pattern, { locale }) : ''), [locale]);
  return useMemo(
    () => ({
      lang,
      locale,
      weekStartsOn,
      f,
      time: (d) => f(d, 'HH:mm'),
      date: (d) => f(d, 'd MMM yyyy'),
      dateShort: (d) => f(d, 'd MMM'),
      weekday: (d) => f(d, 'EEEE'),
      dayLabel: (d) => {
        const x = toDate(d);
        if (isToday(x)) return t('time.today');
        if (isTomorrow(x)) return t('time.tomorrow');
        if (isYesterday(x)) return t('time.yesterday');
        return f(x, 'EEEE, d MMM');
      },
      dateTime: (d) => f(d, 'EEE d MMM · HH:mm'),
      ago: (d) => (d ? formatDistanceToNowStrict(toDate(d), { addSuffix: true, locale }) : ''),
      money: (minor, currency) => formatMoney(minor, currency, lang),
    }),
    [lang, locale, f, t, weekStartsOn]
  );
}

/** Non-hook versions for code outside components. */
export function fmtDateTime(iso, lang) {
  return iso ? format(toDate(iso), 'EEE d MMM · HH:mm', { locale: localeFor(lang) }) : '';
}

export function fmtTime(iso, lang) {
  return iso ? format(toDate(iso), 'HH:mm', { locale: localeFor(lang) }) : '';
}
