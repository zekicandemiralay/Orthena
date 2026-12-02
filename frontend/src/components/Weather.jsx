import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import WeatherIcon from './WeatherIcon';
import Icon from './Icons';
import { Spinner } from './ui';
import useSettings from '../store/settingsStore';
import { iconFor, labelKey } from '../lib/weather/codes';
import { refreshPosition, useForecast, useWeatherStore } from '../lib/weather/store';
import { useFmt } from '../lib/format';

/** °C -> "14°" in the chosen unit. */
export function useTemp() {
  const unit = useSettings((s) => s.tempUnit);
  return useCallback((c) => (c == null ? '' : `${Math.round(unit === 'F' ? (c * 9) / 5 + 32 : c)}°`), [unit]);
}

const isClear = (code) => code === 0 || code === 1;
const isWet = (code) => code >= 51;

function skin(code, isDay) {
  if (!isDay) return 'from-purple-950 via-neutral-900 to-neutral-950';
  if (code == null) return 'from-purple-600 to-fuchsia-700';
  if (isClear(code)) return 'from-orange-400 via-orange-500 to-rose-500';
  if (code >= 95) return 'from-neutral-600 via-neutral-700 to-purple-900';
  if (isWet(code)) return 'from-neutral-500 via-purple-700 to-neutral-700';
  return 'from-neutral-400 via-neutral-500 to-purple-600';
}

/** The home screen's weather: now, today's range, and the next hours. */
export function WeatherCard({ className = '' }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const temp = useTemp();
  const fmt = useFmt();
  const w = useForecast();
  const locating = useWeatherStore((s) => s.locating);
  if (!w.enabled) return null;

  if (!w.loc) {
    return (
      <div className={`flex items-center gap-4 rounded-3xl bg-gradient-to-br from-purple-600 to-fuchsia-700 p-5 text-white shadow-soft ${className}`}>
        <WeatherIcon icon="cloud-sun" size={52} className="text-white/90" />
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{t('weather.title')}</p>
          <p className="text-sm text-white/80">{t('weather.needLocation')}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button onClick={() => refreshPosition()} className="flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1.5 text-sm font-medium hover:bg-white/30">
              {locating ? <Spinner size={14} /> : <Icon name="pin" size={15} />}
              {t('weather.useLocation')}
            </button>
            <button onClick={() => navigate('/settings#weather')} className="rounded-full px-3 py-1.5 text-sm font-medium text-white/90 hover:bg-white/10">
              {t('weather.pickCity')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const [now, code, isDay] = w.now || [null, null, 1];
  return (
    <div className={`relative overflow-hidden rounded-3xl bg-gradient-to-br ${skin(code, !!isDay)} p-5 text-white shadow-soft ${className}`}>
      <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10 blur-2xl" />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <button onClick={() => navigate('/settings#weather')} className="flex max-w-full items-center gap-1 text-sm font-medium text-white/85 hover:text-white">
            <Icon name="pin" size={14} />
            <span className="truncate">{w.loc.name}</span>
          </button>
          <div className="mt-1 flex items-end gap-2">
            <span className="text-5xl font-light leading-none tracking-tight">{w.now ? temp(now) : '—'}</span>
          </div>
          <p className="mt-1.5 text-sm text-white/90">
            {w.now ? t(labelKey(code)) : t('weather.loading')}
            {w.today && (
              <span className="text-white/75">
                {' '}
                · {t('weather.hiLo', { hi: temp(w.today[0]), lo: temp(w.today[1]) })}
              </span>
            )}
          </p>
        </div>
        {w.now && <WeatherIcon icon={iconFor(code, !!isDay)} size={76} className="-mr-1 -mt-1 text-white drop-shadow" />}
      </div>
      {w.hours.length > 1 && (
        <div className="-mx-1 mt-4 flex gap-1 overflow-x-auto pb-1 [scrollbar-width:none]">
          {w.hours.slice(0, 12).map((h, i) => (
            <div key={h.ms} className="flex min-w-[48px] flex-col items-center gap-0.5 rounded-xl px-1 py-1.5 text-xs">
              <span className="text-white/75">{i === 0 ? t('weather.now') : fmt.time(new Date(h.ms))}</span>
              <WeatherIcon icon={iconFor(h.code, h.isDay)} size={26} className="text-white" />
              <span className="font-semibold">{temp(h.temp)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Small "icon 18° / 9°" for a day (calendar). `v` = [max, min, code]. */
export function DayWeather({ v, size = 16, className = '', stacked }) {
  const { t } = useTranslation();
  const temp = useTemp();
  if (!v) return null;
  const [max, min, code] = v;
  return (
    <span className={`inline-flex items-center gap-0.5 text-[11px] leading-none ${className}`} title={`${t(labelKey(code))} · ${temp(max)} / ${temp(min)}`}>
      <WeatherIcon icon={iconFor(code)} size={size} className="text-neutral-400 dark:text-neutral-300" />
      <span className={stacked ? 'flex flex-col' : 'flex items-baseline gap-0.5'}>
        <span className="font-semibold text-neutral-700 dark:text-neutral-200">{temp(max)}</span>
        <span className="text-neutral-400">{temp(min)}</span>
      </span>
    </span>
  );
}

/** "icon 13°" for one hour. `v` = [temp, code, isDay]. */
export function HourWeather({ v, className = '' }) {
  const temp = useTemp();
  if (!v) return null;
  const [tmp, code, isDay] = v;
  return (
    <span className={`pointer-events-none inline-flex items-center gap-0.5 text-[10px] leading-none text-neutral-400 ${className}`}>
      <WeatherIcon icon={iconFor(code, !!isDay)} size={16} className="text-neutral-400 dark:text-neutral-500" />
      {temp(tmp)}
    </span>
  );
}

/** Weather expected at an appointment's time (within the 16-day forecast). */
export function AppointmentWeather({ start, lookup }) {
  const { t } = useTranslation();
  const temp = useTemp();
  if (!lookup?.enabled || !start) return null;
  const ms = Date.parse(start);
  if (ms < Date.now() - 86400000 || ms > Date.now() + 15 * 86400000) return null;
  const h = lookup.hourAt(ms);
  if (!h) return null;
  const [tmp, code, isDay] = h;
  return (
    <div className="flex items-center gap-2 text-sm text-neutral-600 dark:text-neutral-300">
      <WeatherIcon icon={iconFor(code, !!isDay)} size={26} className="text-neutral-400" />
      <span>
        {t('weather.atAppointment')}: <b>{temp(tmp)}</b>, {t(labelKey(code)).toLocaleLowerCase()}
      </span>
    </div>
  );
}
