import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { addDays, endOfMonth, endOfWeek, isSameMonth, isToday, startOfMonth, startOfWeek, format } from 'date-fns';
import { DayWeather } from '../components/Weather';
import { useFmt } from '../lib/format';
import { apptColor } from '../lib/appt';
import useUi from '../store/uiStore';

export function monthRange(cursor, weekStartsOn) {
  const from = startOfWeek(startOfMonth(cursor), { weekStartsOn });
  const to = addDays(endOfWeek(endOfMonth(cursor), { weekStartsOn }), 1);
  return { from, to };
}

export default function MonthView({ cursor, appts, dir, weather, onPickDay, label }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  const open = useUi((s) => s.openAppointment);
  const { from, to } = monthRange(cursor, fmt.weekStartsOn);
  const days = useMemo(() => {
    const list = [];
    for (let d = from; d < to; d = addDays(d, 1)) list.push(d);
    return list;
  }, [from.getTime(), to.getTime()]); // eslint-disable-line react-hooks/exhaustive-deps

  const byDay = useMemo(() => {
    const m = new Map();
    for (const a of appts) {
      const k = format(new Date(a.start), 'yyyy-MM-dd');
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(a);
    }
    return m;
  }, [appts]);

  const weekdays = days.slice(0, 7).map((d) => fmt.f(d, 'EEEEEE'));

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
      <div className="grid grid-cols-7 border-b border-neutral-200 dark:border-neutral-800">
        {weekdays.map((w, i) => (
          <div key={i} className="py-2 text-center text-xs font-semibold uppercase tracking-wide text-neutral-500">
            {w}
          </div>
        ))}
      </div>
      <div className="grid flex-1 grid-cols-7" style={{ gridAutoRows: 'minmax(5.5rem, 1fr)' }}>
        {days.map((d) => {
          const key = format(d, 'yyyy-MM-dd');
          const list = byDay.get(key) || [];
          const inMonth = isSameMonth(d, cursor);
          const today = isToday(d);
          const active = list.filter((a) => a.status !== 'cancelled').length;
          return (
            <div
              key={key}
              role="button"
              tabIndex={0}
              onClick={() => onPickDay(d)}
              onKeyDown={(e) => e.key === 'Enter' && onPickDay(d)}
              className={`group relative flex min-w-0 cursor-pointer flex-col gap-0.5 border-b border-r border-neutral-100 p-1 transition hover:bg-neutral-50 sm:p-1.5 dark:border-neutral-800 dark:hover:bg-neutral-800/40 ${
                inMonth ? '' : 'bg-neutral-50/60 dark:bg-neutral-950/30'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span
                  className={`flex h-6 min-w-[24px] items-center justify-center rounded-full px-1 text-xs font-semibold ${
                    today ? 'bg-accent text-white' : inMonth ? 'text-neutral-700 dark:text-neutral-200' : 'text-neutral-400'
                  }`}
                >
                  {format(d, 'd')}
                </span>
                {weather.enabled && <DayWeather v={weather.dayAt(key)} size={14} className="hidden sm:inline-flex" />}
              </div>
              {/* Phones: dots; larger screens: chips */}
              <div className="flex flex-wrap gap-0.5 sm:hidden">
                {list.slice(0, 4).map((a) => (
                  <span key={a.id} className="h-1.5 w-1.5 rounded-full" style={{ background: a.status === 'cancelled' ? '#e11d48' : apptColor(a, dir.venues) }} />
                ))}
                {active > 0 && <span className="w-full text-[10px] font-semibold text-neutral-500">{active}</span>}
              </div>
              <div className="hidden min-w-0 flex-col gap-0.5 sm:flex">
                {list.slice(0, 3).map((a) => {
                  const cancelled = a.status === 'cancelled';
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        open(a.id);
                      }}
                      className={`flex min-w-0 items-center gap-1 rounded-md px-1 py-0.5 text-left text-[11px] leading-tight transition hover:brightness-95 ${
                        cancelled ? 'bg-rose-50 text-rose-700 line-through dark:bg-rose-500/10 dark:text-rose-300' : 'text-neutral-800 dark:text-neutral-100'
                      }`}
                      style={cancelled ? undefined : { background: `${apptColor(a, dir.venues)}1f` }}
                    >
                      <span className="h-1.5 w-1.5 flex-shrink-0 rounded-full" style={{ background: cancelled ? '#e11d48' : apptColor(a, dir.venues) }} />
                      <span className="font-semibold tabular-nums">{fmt.time(a.start)}</span>
                      <span className="truncate">{label(a)}</span>
                    </button>
                  );
                })}
                {list.length > 3 && <span className="px-1 text-[11px] font-medium text-neutral-500">{t('calendar.more', { count: list.length - 3 })}</span>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
