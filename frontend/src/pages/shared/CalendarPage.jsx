import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { addDays, addMonths, startOfDay, startOfWeek, format } from 'date-fns';
import { PageHeader } from '../../components/AppShell';
import { Button, IconButton, Segmented } from '../../components/ui';
import ProviderFilter from '../../components/ProviderFilter';
import MonthView, { monthRange } from '../../views/MonthView';
import TimeGridView from '../../views/TimeGridView';
import ListView from '../../views/ListView';
import useSettings from '../../store/settingsStore';
import useUi from '../../store/uiStore';
import { useAppointments, useDirectory, useMe } from '../../lib/hooks';
import { useWeatherLookup } from '../../lib/weather/store';
import { useFmt } from '../../lib/format';
import { db } from '../../lib/db';
import useMedia from '../../lib/useMedia';

export default function CalendarPage() {
  const { t } = useTranslation();
  const fmt = useFmt();
  const me = useMe();
  const isProvider = me?.kind === 'provider';
  const dir = useDirectory();
  const weather = useWeatherLookup();
  const view = useSettings((s) => s.calendarView);
  const selectedProvider = useSettings((s) => s.selectedProvider);
  const update = useSettings((s) => s.update);
  const openEditor = useUi((s) => s.openEditor);
  const openAppointment = useUi((s) => s.openAppointment);
  const narrow = useMedia('(max-width: 639px)');
  const [params, setParams] = useSearchParams();
  const [cursor, setCursor] = useState(() => startOfDay(new Date()));

  // Opened from a notification: jump to the appointment and show it.
  useEffect(() => {
    const id = params.get('appointment');
    if (!id) return;
    db.appointments.get(id).then((a) => {
      if (a?.start) setCursor(startOfDay(new Date(a.start)));
      openAppointment(id);
      params.delete('appointment');
      setParams(params, { replace: true });
    });
  }, [params, setParams, openAppointment]);

  const span = view === 'week' ? (narrow ? 3 : 7) : 1;
  const { from, to, days } = useMemo(() => {
    if (view === 'month') {
      const r = monthRange(cursor, fmt.weekStartsOn);
      return { ...r, days: [] };
    }
    if (view === 'list') return { from: cursor, to: addDays(cursor, 60), days: [] };
    const first = view === 'week' && !narrow ? startOfWeek(cursor, { weekStartsOn: fmt.weekStartsOn }) : cursor;
    const list = [...Array(span).keys()].map((i) => addDays(first, i));
    return { from: first, to: addDays(first, span), days: list };
  }, [view, cursor, narrow, span, fmt.weekStartsOn]);

  const providerFilter = !isProvider && selectedProvider !== 'all' ? selectedProvider : undefined;
  const appts = useAppointments(from, to, { providerId: isProvider ? me.id : providerFilter });

  const step = (dir_) => {
    if (view === 'month') setCursor((c) => addMonths(c, dir_));
    else if (view === 'list') setCursor((c) => addDays(c, 30 * dir_));
    else setCursor((c) => addDays(c, span * dir_));
  };

  const title =
    view === 'month'
      ? fmt.f(cursor, 'LLLL yyyy')
      : view === 'day'
        ? fmt.f(cursor, 'EEEE, d MMMM')
        : view === 'list'
          ? t('calendar.from', { date: fmt.f(cursor, 'd MMM yyyy') })
          : `${fmt.f(from, 'd MMM')} – ${fmt.f(addDays(to, -1), 'd MMM yyyy')}`;

  const label = (a) => (isProvider ? dir.clientName(a.client_id) : a.title || dir.providerName(a.provider_id));
  const create = isProvider ? (start) => openEditor({ defaults: { start } }) : undefined;
  const pickDay = (d) => {
    setCursor(startOfDay(d));
    update({ calendarView: 'day' });
  };

  const views = [
    { value: 'month', label: narrow ? '' : t('calendar.month'), icon: 'grid' },
    { value: 'week', label: narrow ? '' : t('calendar.week'), icon: 'columns' },
    { value: 'day', label: narrow ? '' : t('calendar.day'), icon: 'day' },
    { value: 'list', label: narrow ? '' : t('calendar.list'), icon: 'list' },
  ];

  return (
    <div className="flex h-[calc(100vh-4rem-var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))] flex-col md:h-screen">
      <PageHeader
        title={title}
        actions={
          <div className="flex items-center gap-1">
            <IconButton icon="chevron-left" label={t('calendar.previous')} onClick={() => step(-1)} />
            <Button size="sm" variant="secondary" onClick={() => setCursor(startOfDay(new Date()))}>
              {t('time.today')}
            </Button>
            <IconButton icon="chevron-right" label={t('calendar.next')} onClick={() => step(1)} />
            {isProvider && (
              <Button size="sm" icon="plus" className="ml-1 hidden sm:inline-flex" onClick={() => openEditor({ defaults: { start: nextHalfHourOn(cursor) } })}>
                {t('calendar.new')}
              </Button>
            )}
          </div>
        }
      />
      <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col gap-3 px-2 py-3 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Segmented size="sm" value={view} onChange={(v) => update({ calendarView: v })} options={views} />
          {!isProvider && <ProviderFilter />}
        </div>
        {view === 'month' && <MonthView cursor={cursor} appts={appts} dir={dir} weather={weather} onPickDay={pickDay} label={label} />}
        {(view === 'week' || view === 'day') && (
          <TimeGridView days={days} appts={appts} dir={dir} weather={weather} onCreate={create} label={label} onPickDay={pickDay} />
        )}
        {view === 'list' && (
          <div className="min-h-0 flex-1 overflow-y-auto pb-6">
            <ListView
              appts={appts}
              dir={dir}
              weather={weather}
              emptyAction={
                isProvider && (
                  <Button icon="plus" onClick={() => openEditor({ defaults: { start: nextHalfHourOn(cursor) } })}>
                    {t('calendar.new')}
                  </Button>
                )
              }
            />
          </div>
        )}
      </div>
      {isProvider && (
        <button
          type="button"
          onClick={() => openEditor({ defaults: { start: nextHalfHourOn(cursor) } })}
          className="fixed bottom-[calc(5rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))] right-4 z-30 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent text-white shadow-float transition active:scale-95 sm:hidden"
          aria-label={t('calendar.new')}
        >
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <path d="M12 5v14M5 12h14" />
          </svg>
        </button>
      )}
    </div>
  );
}

/** Today: the next half hour; another day: 09:00 that day. */
function nextHalfHourOn(day) {
  const now = new Date();
  if (format(day, 'yyyy-MM-dd') !== format(now, 'yyyy-MM-dd')) return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 9, 0);
  const d = new Date(now);
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() < 30 ? 30 : 60);
  return d;
}
