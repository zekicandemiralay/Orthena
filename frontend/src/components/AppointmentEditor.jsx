import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { addDays, addMinutes, format, isToday, parseISO, startOfDay } from 'date-fns';
import { Avatar, Button, VenueDot, DateInput, IconButton, Input, Modal, PickerField, PopupList, Textarea, TimeInput } from './ui';
import Icon from './Icons';
import { DayWeather } from './Weather';
import useUi, { toast } from '../store/uiStore';
import useSettings from '../store/settingsStore';
import { useAppointments, useClients, useDirectory, useMe, useRecentTitles, useVenues } from '../lib/hooks';
import { DURATIONS, apptColor, conflicts, minutesBetween } from '../lib/appt';
import { layoutDay, snap } from '../lib/layout';
import { createAppointment, updateRow } from '../lib/data';
import { useFmt } from '../lib/format';
import { useWeatherLookup } from '../lib/weather/store';

const HOUR = 48; // px per hour in the day view
const PAD = 10; // room above the first hour's label

/**
 * The provider's day while booking: existing appointments, the one being booked
 * (dashed; red when it overlaps), tap a free time to pick it, ‹ › for other days.
 */
function DaySchedule({ date, onDate, start, end, appts, existingId, dir, onPickTime, clash }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  const weather = useWeatherLookup();
  const dayStartHour = useSettings((s) => s.dayStart);
  const scroller = useRef(null);
  const day = useMemo(() => parseISO(date), [date]);
  const others = appts.filter((a) => a.id !== existingId);
  const proposal = start && end && format(start, 'yyyy-MM-dd') === date ? { id: '__new', start: start.toISOString(), end: end.toISOString(), status: 'scheduled' } : null;

  // Show the working day, stretched to whatever is booked (and the new one).
  const hours = useMemo(() => {
    let from = dayStartHour;
    let to = 20;
    for (const a of [...others, ...(proposal ? [proposal] : [])]) {
      const s = new Date(a.start);
      const e = new Date(a.end);
      from = Math.min(from, s.getHours());
      to = Math.max(to, e.getHours() + (e.getMinutes() ? 1 : 0));
    }
    return { from: Math.max(0, from), to: Math.min(24, Math.max(to, from + 1)) };
  }, [others, proposal, dayStartHour]);

  const boxes = useMemo(() => layoutDay([...others, ...(proposal ? [proposal] : [])], day), [others, proposal, day]);
  const top = (minutes) => PAD + ((minutes - hours.from * 60) / 60) * HOUR;

  // Keep the appointment being booked in view.
  const proposalTop = proposal ? top(new Date(proposal.start).getHours() * 60 + new Date(proposal.start).getMinutes()) : null;
  useEffect(() => {
    const el = scroller.current;
    if (el && proposalTop != null) el.scrollTo({ top: Math.max(0, proposalTop - el.clientHeight / 3), behavior: 'smooth' });
  }, [proposalTop, date]);

  function pick(e) {
    const rect = e.currentTarget.getBoundingClientRect();
    const minutes = snap(hours.from * 60 + ((e.clientY - rect.top - PAD) / HOUR) * 60);
    const m = Math.max(0, Math.min(minutes, 23 * 60 + 45));
    onPickTime(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  }

  const booked = others.filter((a) => a.status !== 'cancelled').length;
  const now = new Date();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-neutral-200 bg-neutral-50/60 dark:border-neutral-800 dark:bg-neutral-950/40">
      <div className="flex items-center gap-1 border-b border-neutral-200 px-1.5 py-1.5 dark:border-neutral-800">
        <IconButton icon="chevron-left" label={t('calendar.previous')} size={18} onClick={() => onDate(format(addDays(day, -1), 'yyyy-MM-dd'))} />
        <div className="min-w-0 flex-1 text-center">
          <div className="truncate text-sm font-semibold">{fmt.dayLabel(day)}</div>
          <div className="flex items-center justify-center gap-2 text-xs text-neutral-500">
            <span>{booked ? t('editor.dayCount', { count: booked }) : t('editor.dayFree')}</span>
            {weather.enabled && <DayWeather v={weather.dayAt(date)} size={14} />}
          </div>
        </div>
        <IconButton icon="chevron-right" label={t('calendar.next')} size={18} onClick={() => onDate(format(addDays(day, 1), 'yyyy-MM-dd'))} />
      </div>
      <div ref={scroller} className="max-h-72 min-h-0 flex-1 overflow-y-auto md:max-h-none" data-testid="editor-day">
        <div className="relative flex" style={{ height: (hours.to - hours.from) * HOUR + PAD * 2 }}>
          <div className="relative w-12 flex-shrink-0">
            {Array.from({ length: hours.to - hours.from }, (_, i) => hours.from + i).map((h) => (
              <span key={h} className="absolute right-2 text-[11px] tabular-nums text-neutral-400" style={{ top: top(h * 60) - 6 }}>
                {String(h).padStart(2, '0')}:00
              </span>
            ))}
          </div>
          <div className="relative flex-1 cursor-cell border-l border-neutral-200 dark:border-neutral-800" onClick={pick} title={t('editor.tapToPick')}>
            {Array.from({ length: hours.to - hours.from }, (_, i) => (
              <div key={i} className="absolute inset-x-0 border-t border-neutral-200/80 dark:border-neutral-800" style={{ top: PAD + i * HOUR }} />
            ))}
            {boxes.map(({ a, top: m, height, col, cols }) => {
              const mine = a.id === '__new';
              const cancelled = a.status === 'cancelled';
              const short = height < 40;
              const style = {
                top: top(m) + 1,
                height: (height / 60) * HOUR - 2,
                left: `calc(${(col / cols) * 100}% + 3px)`,
                width: `calc(${100 / cols}% - 6px)`,
              };
              if (mine) {
                return (
                  <div
                    key="__new"
                    style={style}
                    className={`pointer-events-none absolute z-10 overflow-hidden rounded-lg border-2 border-dashed px-1.5 py-0.5 text-[11px] font-semibold leading-tight shadow-sm ${
                      clash ? 'border-rose-500 bg-rose-500/15 text-rose-700 dark:text-rose-300' : 'border-accent bg-accent/15 text-accent-dark dark:text-accent-light'
                    }`}
                  >
                    <span className="tabular-nums">
                      {fmt.time(a.start)}–{fmt.time(a.end)}
                    </span>
                    {!short && <div className="truncate">{existingId ? t('editor.thisBlock') : t('editor.newBlock')}</div>}
                  </div>
                );
              }
              return (
                <div
                  key={a.id}
                  style={{ ...style, background: cancelled ? undefined : apptColor(a, dir.venues) }}
                  className={`absolute overflow-hidden rounded-lg px-1.5 py-0.5 text-[11px] leading-tight ${cancelled ? 'appt-cancelled text-rose-800 opacity-70 dark:text-rose-200' : 'text-white opacity-90'}`}
                  title={`${fmt.time(a.start)}–${fmt.time(a.end)} ${dir.clientName(a.client_id)}${a.title ? ` · ${a.title}` : ''}`}
                >
                  <span className={`font-semibold tabular-nums ${cancelled ? 'line-through' : ''}`}>{fmt.time(a.start)}</span>{' '}
                  <span className={cancelled ? 'line-through' : ''}>{dir.clientName(a.client_id)}</span>
                </div>
              );
            })}
            {isToday(day) && nowMinutes >= hours.from * 60 && nowMinutes <= hours.to * 60 && (
              <div className="pointer-events-none absolute inset-x-0 z-20 h-0.5 bg-rose-500" style={{ top: top(nowMinutes) }} />
            )}
          </div>
        </div>
      </div>
      <p className="border-t border-neutral-200 px-3 py-1.5 text-center text-[11px] text-neutral-500 dark:border-neutral-800">{t('editor.tapToPick')}</p>
    </div>
  );
}

function nextSlot(now = new Date()) {
  const d = new Date(now);
  d.setSeconds(0, 0);
  const m = d.getMinutes();
  d.setMinutes(m < 30 ? 30 : 60);
  return d;
}

/** Create or edit an appointment (provider). Opened through uiStore.openEditor({ appointment } | { defaults }). */
export default function AppointmentEditor() {
  const editor = useUi((s) => s.editor);
  const close = useUi((s) => s.closeEditor);
  if (!editor) return null;
  return <EditorForm key={editor.appointment?.id || 'new'} editor={editor} onClose={close} />;
}

function EditorForm({ editor, onClose }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  const me = useMe();
  const dir = useDirectory();
  const clients = useClients();
  const venues = useVenues(me?.id);
  const recentTitles = useRecentTitles(me?.id);
  const defaultDuration = useSettings((s) => s.defaultDuration);
  const existing = editor.appointment || null;
  const defaults = editor.defaults || {};

  const initialStart = existing ? new Date(existing.start) : defaults.start ? new Date(defaults.start) : nextSlot();
  const [clientId, setClientId] = useState(existing?.client_id || defaults.clientId || '');
  const [venueId, setVenueId] = useState(existing?.venue_id ?? defaults.venueId ?? null);
  const [date, setDate] = useState(format(initialStart, 'yyyy-MM-dd'));
  const [time, setTime] = useState(format(initialStart, 'HH:mm'));
  const [duration, setDuration] = useState(existing ? minutesBetween(existing.start, existing.end) : defaults.duration || defaultDuration);
  const [title, setTitle] = useState(existing?.title ?? '');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [picker, setPicker] = useState(null); // 'client' | 'venue'
  const [busy, setBusy] = useState(false);

  const active = clients.filter((p) => p.link.status === 'active');
  const chosen = clients.find((p) => p.link.client_id === clientId);

  // A newly picked client brings their usual venue.
  useEffect(() => {
    if (!existing && chosen && venueId == null && chosen.link.venue_id) setVenueId(chosen.link.venue_id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientId]);
  // Only one venue: use it.
  useEffect(() => {
    if (!existing && venueId == null && venues.length === 1) setVenueId(venues[0].id);
  }, [venues, venueId, existing]);

  const start = useMemo(() => {
    const d = new Date(`${date}T${time || '00:00'}`);
    return Number.isNaN(d.getTime()) ? null : d;
  }, [date, time]);
  const end = start ? addMinutes(start, Number(duration) || 30) : null;

  const day = start ? startOfDay(start) : null;
  const sameDay = useAppointments(day, day ? addDays(day, 1) : null, { providerId: me?.id });
  const clash = start ? conflicts(sameDay, { id: existing?.id, start: start.toISOString(), end: end.toISOString() }) : [];
  const venue = venues.find((c) => c.id === venueId) || dir.venues.get(venueId);

  const valid = clientId && start && Number(duration) > 0;

  async function save() {
    if (!valid) return;
    setBusy(true);
    const fields = {
      venue_id: venueId || null,
      start: start.toISOString(),
      end: end.toISOString(),
      title: title.trim(),
      description: description.trim(),
    };
    try {
      if (existing) {
        const changed = Object.fromEntries(Object.entries(fields).filter(([k, v]) => (existing[k] ?? null) !== v));
        if (Object.keys(changed).length) await updateRow('appointments', existing.id, changed);
      } else {
        await createAppointment(me.id, { client_id: clientId, ...fields });
      }
      toast(existing ? t('editor.saved') : t('editor.created'), { kind: 'success' });
      onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={existing ? t('editor.editTitle') : t('editor.newTitle')}
      footer={
        <>
          <Button variant="secondary" className="flex-1" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button className="flex-[2] whitespace-nowrap sm:flex-1" onClick={save} busy={busy} disabled={!valid}>
            {existing ? t('common.save') : t('editor.create')}
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] md:grid-rows-[auto_1fr] md:gap-x-6">
        <div className="flex flex-col gap-4 md:col-start-1 md:row-start-1">
        <PickerField
          label={t('appt.client')}
          placeholder={t('editor.pickClient')}
          display={chosen?.name}
          leading={chosen ? <Avatar name={chosen.name} photo={chosen.profile?.photo} size={24} /> : <Icon name="user" size={18} className="text-neutral-400" />}
          onOpen={() => !existing && setPicker('client')}
          hint={existing ? t('editor.clientFixed') : ''}
        />
        <PickerField
          label={t('appt.venue')}
          optional
          placeholder={venues.length ? t('editor.pickVenue') : t('editor.noVenuesYet')}
          display={venue?.name}
          leading={venue ? <VenueDot color={venue.color} /> : <Icon name="venue" size={18} className="text-neutral-400" />}
          onOpen={() => setPicker('venue')}
        />
        <div className="grid grid-cols-2 gap-3">
          <DateInput label={t('editor.date')} value={date} onChange={(e) => setDate(e.target.value)} />
          <TimeInput label={t('editor.time')} value={time} onChange={(e) => setTime(e.target.value)} />
        </div>
        <div>
          <div className="mb-1.5 flex items-baseline justify-between text-sm font-medium text-neutral-700 dark:text-neutral-300">
            <span>{t('editor.duration')}</span>
            {end && <span className="text-xs font-normal text-neutral-500">{t('editor.until', { time: fmt.time(end) })}</span>}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {DURATIONS.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDuration(d)}
                className={`rounded-full px-3 py-1.5 text-sm font-medium transition ${
                  Number(duration) === d ? 'bg-accent text-white' : 'bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-200'
                }`}
              >
                {d < 60 ? t('editor.min', { count: d }) : t('editor.hours', { count: d / 60 })}
              </button>
            ))}
            <input
              type="number"
              min={5}
              max={720}
              step={5}
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              className="w-20 rounded-full border border-neutral-300 bg-transparent px-3 py-1.5 text-sm outline-none focus:border-accent dark:border-neutral-700"
              aria-label={t('editor.customMinutes')}
            />
          </div>
        </div>
        {clash.length > 0 && (
          <div className="flex gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
            <Icon name="alert" size={18} className="mt-0.5" />
            <div>
              <b>{t('editor.overlaps')}</b>
              {clash.map((c) => (
                <div key={c.id}>
                  {fmt.time(c.start)}–{fmt.time(c.end)} · {dir.clientName(c.client_id)}
                </div>
              ))}
            </div>
          </div>
        )}
        </div>
        <div className="min-h-0 md:col-start-2 md:row-span-2 md:row-start-1 md:h-[34rem]">
          <DaySchedule
            date={date}
            onDate={setDate}
            start={start}
            end={end}
            appts={sameDay}
            existingId={existing?.id}
            dir={dir}
            onPickTime={setTime}
            clash={clash.length > 0}
          />
        </div>
        <div className="flex flex-col gap-4 md:col-start-1 md:row-start-2">
        <div>
          <Input label={t('editor.title')} placeholder={t('editor.titlePh')} value={title} onChange={(e) => setTitle(e.target.value)} />
          {recentTitles.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5" data-testid="recent-titles">
              {recentTitles.map((x) => (
                <button
                  key={x}
                  type="button"
                  onClick={() => setTitle(x)}
                  className="max-w-full truncate rounded-full border border-neutral-200 px-2.5 py-1 text-xs text-neutral-600 hover:border-accent hover:text-accent dark:border-neutral-700 dark:text-neutral-300"
                >
                  {x}
                </button>
              ))}
            </div>
          )}
        </div>
        <Textarea label={t('appt.description')} optional hint={t('editor.descriptionHint')} value={description} onChange={(e) => setDescription(e.target.value)} rows={3} />
        </div>
      </div>

      <PopupList
        open={picker === 'client'}
        onClose={() => setPicker(null)}
        title={t('editor.pickClient')}
        searchable
        value={clientId}
        onPick={(v) => setClientId(v)}
        emptyText={t('clients.none')}
        items={active.map((p) => ({
          value: p.link.client_id,
          label: p.name,
          sub: `@${p.link.client_username}`,
          leading: <Avatar name={p.name} photo={p.profile?.photo} size={32} />,
        }))}
      />
      <PopupList
        open={picker === 'venue'}
        onClose={() => setPicker(null)}
        title={t('editor.pickVenue')}
        value={venueId}
        onPick={(v) => setVenueId(v)}
        emptyText={t('venues.none')}
        items={[
          { value: null, label: t('appt.noVenue'), leading: <Icon name="ban" size={18} className="text-neutral-400" /> },
          ...venues.map((c) => ({ value: c.id, label: c.name, sub: c.address, leading: <VenueDot color={c.color} size={14} /> })),
        ]}
      />
    </Modal>
  );
}
