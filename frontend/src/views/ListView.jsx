import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { format, parseISO } from 'date-fns';
import AppointmentCard from '../components/AppointmentCard';
import { DayWeather } from '../components/Weather';
import { EmptyState } from '../components/ui';
import { useFmt } from '../lib/format';
import { useNoteCounts } from '../lib/hooks';

/** Appointments grouped by day, with each day's weather. */
export default function ListView({ appts, dir, weather, emptyAction }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  const notes = useNoteCounts();
  const groups = useMemo(() => {
    const m = new Map();
    for (const a of appts) {
      const k = format(new Date(a.start), 'yyyy-MM-dd');
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(a);
    }
    return [...m.entries()];
  }, [appts]);

  if (!groups.length) return <EmptyState icon="calendar" title={t('calendar.emptyTitle')} text={t('calendar.emptyText')} action={emptyAction} />;

  return (
    <div className="flex flex-col gap-5">
      {groups.map(([day, list]) => (
        <section key={day}>
          <div className="mb-2 flex items-center justify-between px-1">
            <h3 className="text-sm font-semibold text-neutral-700 dark:text-neutral-200">{fmt.dayLabel(parseISO(day))}</h3>
            {weather.enabled && <DayWeather v={weather.dayAt(day)} size={18} />}
          </div>
          <div className="flex flex-col gap-2">
            {list.map((a) => (
              <AppointmentCard key={a.id} a={a} dir={dir} notes={notes.get(a.id) || 0} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
