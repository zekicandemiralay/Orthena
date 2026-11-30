import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { format, isToday } from 'date-fns';
import { DayWeather, HourWeather } from '../components/Weather';
import { useFmt } from '../lib/format';
import { layoutDay, snap } from '../lib/layout';
import { apptColor } from '../lib/appt';
import useUi from '../store/uiStore';
import useSettings from '../store/settingsStore';

const HOUR = 56; // px per hour

/** Day / 3-day / week grid. Providers tap an empty slot to book it. */
export default function TimeGridView({ days, appts, dir, weather, onCreate, label, onPickDay }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  const open = useUi((s) => s.openAppointment);
  const dayStart = useSettings((s) => s.dayStart);
  const scroller = useRef(null);
  const [now, setNow] = useState(() => new Date());
  const single = days.length === 1;

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  // Start scrolled to the working day (or to now, when today is shown).
  const firstKey = format(days[0], 'yyyy-MM-dd');
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const showsToday = days.some((d) => isToday(d));
    const hour = showsToday ? Math.max(0, new Date().getHours() - 1) : dayStart;
    el.scrollTop = Math.max(0, hour * HOUR - 8);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstKey, days.length]);

  const laid = useMemo(() => days.map((d) => layoutDay(appts, d)), [days, appts]);
  const hours = [...Array(24).keys()];

  function onColumnClick(e, d) {
    if (!onCreate) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const minutes = snap(((e.clientY - rect.top) / HOUR) * 60);
    const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, Math.min(minutes, 23 * 60 + 45));
    onCreate(start);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
      {/* Day headers */}
      <div className="flex border-b border-neutral-200 dark:border-neutral-800">
        <div className="w-14 flex-shrink-0 sm:w-16" />
        {days.map((d) => {
          const key = format(d, 'yyyy-MM-dd');
          const today = isToday(d);
          return (
            <button
              key={key}
              type="button"
              onClick={() => onPickDay?.(d)}
              className="flex min-w-0 flex-1 flex-col items-center gap-0.5 border-l border-neutral-100 py-2 dark:border-neutral-800"
            >
              <span className={`text-[11px] font-semibold uppercase tracking-wide ${today ? 'text-accent' : 'text-neutral-500'}`}>{fmt.f(d, single ? 'EEEE' : 'EEE')}</span>
              <span className={`flex h-8 min-w-[32px] items-center justify-center rounded-full px-1.5 text-lg font-semibold ${today ? 'bg-accent text-white' : ''}`}>
                {format(d, 'd')}
              </span>
              {weather.enabled && <DayWeather v={weather.dayAt(key)} size={15} />}
            </button>
          );
        })}
      </div>

      <div ref={scroller} className="relative min-h-0 flex-1 overflow-y-auto">
        <div className="relative flex" style={{ height: 24 * HOUR }}>
          {/* Hour gutter */}
          <div className="relative w-14 flex-shrink-0 sm:w-16">
            {hours.map((h) => (
              <div key={h} className="absolute right-1.5 flex flex-col items-end gap-0.5" style={{ top: h * HOUR - 7 }}>
                {h > 0 && <span className="text-[11px] tabular-nums text-neutral-400">{String(h).padStart(2, '0')}:00</span>}
                {single && weather.enabled && h > 0 && <HourWeather v={weather.hourAt(new Date(days[0].getFullYear(), days[0].getMonth(), days[0].getDate(), h).getTime())} />}
              </div>
            ))}
          </div>

          {days.map((d, i) => {
            const today = isToday(d);
            const nowTop = (now.getHours() * 60 + now.getMinutes()) * (HOUR / 60);
            return (
              <div
                key={format(d, 'yyyy-MM-dd')}
                className={`relative min-w-0 flex-1 border-l border-neutral-100 dark:border-neutral-800 ${onCreate ? 'cursor-cell' : ''} ${today ? 'bg-accent/[0.03]' : ''}`}
                onClick={(e) => onColumnClick(e, d)}
              >
                {hours.map((h) => (
                  <div key={h} className="absolute inset-x-0 border-t border-neutral-100 dark:border-neutral-800/70" style={{ top: h * HOUR }} />
                ))}
                {laid[i].map(({ a, top, height, col, cols }) => {
                  const cancelled = a.status === 'cancelled';
                  const color = apptColor(a, dir.venues);
                  const short = height < 40;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        open(a.id);
                      }}
                      className={`absolute overflow-hidden rounded-lg px-1.5 py-1 text-left text-[11px] leading-tight shadow-sm transition hover:z-10 hover:shadow-md ${
                        cancelled ? 'appt-cancelled text-rose-800 dark:text-rose-200' : 'text-white'
                      }`}
                      style={{
                        top: (top / 60) * HOUR + 1,
                        height: (height / 60) * HOUR - 2,
                        left: `calc(${(col / cols) * 100}% + 2px)`,
                        width: `calc(${100 / cols}% - 4px)`,
                        background: cancelled ? undefined : color,
                      }}
                      title={`${fmt.time(a.start)}–${fmt.time(a.end)} ${label(a)}${cancelled ? ` · ${t('appt.status.cancelled')}` : ''}`}
                    >
                      <div className={`flex items-center gap-1 font-semibold ${cancelled ? 'line-through' : ''}`}>
                        <span className="tabular-nums">{fmt.time(a.start)}</span>
                        {short && <span className="truncate font-medium">{label(a)}</span>}
                      </div>
                      {!short && <div className={`truncate font-medium ${cancelled ? 'line-through' : ''}`}>{label(a)}</div>}
                      {!short && height >= 60 && a.title && <div className="truncate opacity-85">{a.title}</div>}
                    </button>
                  );
                })}
                {today && (
                  <div className="pointer-events-none absolute inset-x-0 z-20" style={{ top: nowTop }}>
                    <div className="relative h-0.5 bg-rose-500">
                      <span className="absolute -left-1 -top-[3px] h-2 w-2 rounded-full bg-rose-500" />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
