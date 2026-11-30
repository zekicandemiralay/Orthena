import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import Icon from './Icons';
import { Avatar, Badge, Button, Modal, Toggle } from './ui';
import { AppointmentWeather } from './Weather';
import useUi, { ask, toast } from '../store/uiStore';
import { useAppointment, useAppointmentNotes, useDirectory, useMe } from '../lib/hooks';
import { useFmt } from '../lib/format';
import { STATUS_TONE, canClientCancel, apptColor, minutesBetween } from '../lib/appt';
import { addAppointmentNote, cancelAppointment, deleteRow, updateRow } from '../lib/data';
import { useWeatherLookup } from '../lib/weather/store';
import { recordView } from '../lib/auditViews';

/** The appointment detail sheet (opened from anywhere through uiStore.openAppointment). */
export default function AppointmentSheet() {
  const id = useUi((s) => s.appointmentId);
  const close = useUi((s) => s.closeAppointment);
  const a = useAppointment(id);
  const clientId = a && !a.is_deleted ? a.client_id : null;
  // KVKK access log (providers): this appointment of the client was opened.
  useEffect(() => {
    if (clientId) recordView(clientId, 'appointment');
  }, [id, clientId]);
  if (!id) return null;
  return (
    <Modal open onClose={close} size="lg" title={null} bodyClassName="!pt-0">
      {a === undefined ? null : !a || a.is_deleted ? <Gone onClose={close} /> : <Detail a={a} onClose={close} />}
    </Modal>
  );
}

function Gone({ onClose }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col items-center gap-3 py-10 text-center">
      <Icon name="ban" size={32} className="text-neutral-400" />
      <p className="text-neutral-500">{t('appt.gone')}</p>
      <Button variant="secondary" onClick={onClose}>
        {t('common.close')}
      </Button>
    </div>
  );
}

function Detail({ a, onClose }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  const me = useMe();
  const dir = useDirectory();
  const navigate = useNavigate();
  const openEditor = useUi((s) => s.openEditor);
  const weather = useWeatherLookup();
  const isProvider = me?.kind === 'provider';
  const cancelled = a.status === 'cancelled';
  const venue = dir.venues.get(a.venue_id);
  const other = isProvider ? dir.clients.get(a.client_id) : dir.providers.get(a.provider_id);
  const otherName = isProvider ? dir.clientName(a.client_id) : dir.providerName(a.provider_id);
  const color = apptColor(a, dir.venues);
  const past = Date.parse(a.end) < Date.now();

  async function cancel() {
    const res = await ask({
      title: t('appt.cancelTitle'),
      message: isProvider ? t('appt.cancelMsgProvider', { name: otherName }) : t('appt.cancelMsgClient', { name: otherName }),
      confirmLabel: t('appt.cancelConfirm'),
      cancelLabel: t('appt.keep'),
      danger: true,
      input: { label: t('appt.cancelReason'), placeholder: t('appt.cancelReasonPh'), multiline: true, optional: true },
    });
    if (res === null || res === false) return;
    await cancelAppointment(a.id, res.value || '');
    toast(isProvider ? t('appt.cancelledToastProvider') : t('appt.cancelledToastClient'), { kind: 'success' });
  }

  async function setStatus(status) {
    await updateRow('appointments', a.id, { status });
  }

  async function remove() {
    const ok = await ask({ title: t('appt.deleteTitle'), message: t('appt.deleteMsg'), confirmLabel: t('common.delete'), danger: true });
    if (!ok) return;
    await deleteRow('appointments', a.id);
    onClose();
  }

  return (
    <div>
      {/* Header */}
      <div className="-mx-5 mb-4 px-5 pb-4 pt-1" style={{ background: `linear-gradient(180deg, ${cancelled ? '#e11d48' : color}14, transparent)` }}>
        <div className="flex items-start gap-3">
          <div
            className="flex h-14 w-14 flex-shrink-0 flex-col items-center justify-center rounded-2xl text-white shadow-sm"
            style={{ background: cancelled ? '#9f1239' : color }}
          >
            <span className="text-[10px] font-semibold uppercase leading-none opacity-90">{fmt.f(a.start, 'MMM')}</span>
            <span className="text-xl font-bold leading-tight">{fmt.f(a.start, 'd')}</span>
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className={`text-lg font-semibold leading-tight ${cancelled ? 'line-through decoration-rose-500/60' : ''}`}>{a.title || t('appt.defaultTitle')}</h2>
              <Badge tone={STATUS_TONE[a.status]}>{t(`appt.status.${a.status}`)}</Badge>
            </div>
            <p className="mt-1 text-sm text-neutral-600 dark:text-neutral-300">
              {fmt.weekday(a.start)} · {fmt.time(a.start)}–{fmt.time(a.end)}{' '}
              <span className="text-neutral-400">({t('appt.minutes', { count: minutesBetween(a.start, a.end) })})</span>
            </p>
          </div>
        </div>
        {cancelled && (
          <div className="mt-4 rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:bg-rose-500/10 dark:text-rose-200">
            <div className="flex items-center gap-2 font-semibold">
              <Icon name="ban" size={16} />
              {a.cancelled_by === 'client' ? t('appt.cancelledByClient') : a.cancelled_by === 'provider' ? t('appt.cancelledByProvider') : t('appt.status.cancelled')}
              {a.cancelled_at && <span className="font-normal opacity-75">· {fmt.dateTime(a.cancelled_at)}</span>}
            </div>
            {a.cancel_reason && <p className="mt-1 whitespace-pre-wrap">“{a.cancel_reason}”</p>}
          </div>
        )}
      </div>

      {/* Who / where */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <button
          type="button"
          disabled={!isProvider}
          onClick={() => {
            onClose();
            navigate(`/clients/${a.client_id}`);
          }}
          className="flex items-center gap-3 rounded-2xl bg-neutral-50 p-3 text-left enabled:hover:bg-neutral-100 dark:bg-neutral-800/60 dark:enabled:hover:bg-neutral-800"
        >
          <Avatar name={otherName} photo={other?.photo} size={40} />
          <div className="min-w-0">
            <div className="text-xs text-neutral-500">{isProvider ? t('appt.client') : t('appt.provider')}</div>
            <div className="truncate font-semibold">{otherName}</div>
            {!isProvider && other?.profession && <div className="truncate text-xs text-neutral-500">{other.profession}</div>}
          </div>
          {other?.phone && (
            <a href={`tel:${other.phone}`} onClick={(e) => e.stopPropagation()} className="ml-auto rounded-full p-2 text-accent hover:bg-accent-soft" aria-label={t('common.call')}>
              <Icon name="phone" size={18} />
            </a>
          )}
        </button>
        <div className="flex items-center gap-3 rounded-2xl bg-neutral-50 p-3 dark:bg-neutral-800/60">
          <span className="flex h-10 w-10 items-center justify-center rounded-full text-white" style={{ background: venue?.color || '#64747d' }}>
            <Icon name="venue" size={18} />
          </span>
          <div className="min-w-0">
            <div className="text-xs text-neutral-500">{t('appt.venue')}</div>
            <div className="truncate font-semibold">{venue?.name || t('appt.noVenue')}</div>
            {venue?.address && <div className="truncate text-xs text-neutral-500">{venue.address}</div>}
          </div>
          {venue?.phone && (
            <a href={`tel:${venue.phone}`} className="ml-auto rounded-full p-2 text-accent hover:bg-accent-soft" aria-label={t('common.call')}>
              <Icon name="phone" size={18} />
            </a>
          )}
        </div>
      </div>

      {a.description && (
        <div className="mt-4">
          <div className="mb-1 text-xs font-medium text-neutral-500">{t('appt.description')}</div>
          <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{a.description}</p>
        </div>
      )}

      {!cancelled && !past && (
        <div className="mt-4">
          <AppointmentWeather start={a.start} lookup={weather} />
        </div>
      )}

      {/* Actions */}
      <div className="mt-5 flex flex-wrap gap-2">
        {isProvider ? (
          <>
            <Button size="sm" variant="secondary" icon="edit" onClick={() => openEditor({ appointment: a })}>
              {t('common.edit')}
            </Button>
            {a.status === 'scheduled' && (
              <>
                {past && (
                  <>
                    <Button size="sm" variant="secondary" icon="check-circle" onClick={() => setStatus('completed')}>
                      {t('appt.markCompleted')}
                    </Button>
                    <Button size="sm" variant="secondary" icon="alert" onClick={() => setStatus('no_show')}>
                      {t('appt.markNoShow')}
                    </Button>
                  </>
                )}
                <Button size="sm" variant="danger-soft" icon="ban" onClick={cancel}>
                  {t('appt.cancel')}
                </Button>
              </>
            )}
            {a.status !== 'scheduled' && (
              <Button size="sm" variant="secondary" icon="refresh" onClick={() => setStatus('scheduled')}>
                {t('appt.reinstate')}
              </Button>
            )}
            <Button size="sm" variant="ghost" icon="trash" onClick={remove} className="ml-auto">
              {t('common.delete')}
            </Button>
          </>
        ) : (
          canClientCancel(a) && (
            <Button variant="danger-soft" icon="ban" onClick={cancel} className="w-full sm:w-auto">
              {t('appt.cancelMine')}
            </Button>
          )
        )}
      </div>

      <NotesThread a={a} dir={dir} />
    </div>
  );
}

function NotesThread({ a, dir }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  const me = useMe();
  const notes = useAppointmentNotes(a.id);
  const [text, setText] = useState('');
  const [priv, setPriv] = useState(false);
  const endRef = useRef(null);
  const isProvider = me?.kind === 'provider';

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'nearest' });
  }, [notes.length]);

  async function send(e) {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    await addAppointmentNote(me, a, body, isProvider && priv);
    setText('');
  }

  async function remove(n) {
    const ok = await ask({ title: t('notes.deleteTitle'), confirmLabel: t('common.delete'), danger: true });
    if (ok) await deleteRow('appointment_notes', n.id);
  }

  return (
    <section className="mt-6 border-t border-neutral-100 pt-4 dark:border-neutral-800">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold">
        <Icon name="message" size={16} className="text-accent" />
        {t('notes.appointmentNotes')}
        <span className="text-xs font-normal text-neutral-400">{t('notes.visibleBoth')}</span>
      </h3>
      <div className="flex flex-col gap-2.5">
        {!notes.length && <p className="text-sm text-neutral-500">{t('notes.none')}</p>}
        {notes.map((n) => {
          const mine = n.author_id === me?.id;
          const authorName = n.author_kind === 'provider' ? dir.providerName(n.provider_id) : dir.clientName(n.client_id);
          const author = n.author_kind === 'provider' ? dir.providers.get(n.provider_id) : dir.clients.get(n.client_id);
          return (
            <div key={n.id} className={`flex gap-2 ${mine ? 'flex-row-reverse' : ''}`}>
              <Avatar name={authorName} photo={author?.photo} size={28} className="mt-1" />
              <div className={`group max-w-[85%] rounded-2xl px-3.5 py-2.5 ${mine ? 'rounded-tr-md bg-accent text-white' : 'rounded-tl-md bg-neutral-100 dark:bg-neutral-800'} ${n.private ? '!bg-amber-50 !text-amber-900 ring-1 ring-amber-200 dark:!bg-amber-500/10 dark:!text-amber-100 dark:ring-amber-500/30' : ''}`}>
                <div className={`mb-0.5 flex items-center gap-1.5 text-[11px] ${mine && !n.private ? 'text-white/75' : 'text-neutral-500'}`}>
                  <span className="font-semibold">{mine ? t('notes.you') : authorName}</span>·<span>{fmt.ago(n.created_at)}</span>
                  {n.private ? (
                    <span className="flex items-center gap-0.5 font-medium text-amber-700 dark:text-amber-300">
                      <Icon name="lock" size={11} />
                      {t('notes.private')}
                    </span>
                  ) : null}
                  {mine && (
                    <button onClick={() => remove(n)} className="ml-1 opacity-0 transition group-hover:opacity-100 focus:opacity-100" aria-label={t('common.delete')}>
                      <Icon name="trash" size={12} />
                    </button>
                  )}
                </div>
                <p className="whitespace-pre-wrap break-words text-[15px] leading-snug">{n.body}</p>
              </div>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>
      <form onSubmit={send} className="mt-4">
        <div className="flex items-end gap-2">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) send(e);
            }}
            rows={1}
            placeholder={t('notes.writePh')}
            className="max-h-40 min-h-[44px] flex-1 resize-none rounded-2xl border border-neutral-300 bg-white px-3.5 py-2.5 text-[15px] outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 dark:border-neutral-700 dark:bg-neutral-900"
            onInput={(e) => {
              e.target.style.height = 'auto';
              e.target.style.height = `${Math.min(160, e.target.scrollHeight)}px`;
            }}
          />
          <Button type="submit" className="!h-11 !w-11 !rounded-full !px-0" disabled={!text.trim()} aria-label={t('notes.send')}>
            <Icon name="send" size={18} />
          </Button>
        </div>
        {isProvider && (
          <div className="mt-2 max-w-xs">
            <Toggle checked={priv} onChange={setPriv} label={t('notes.privateToggle')} description={t('notes.privateHint')} />
          </div>
        )}
      </form>
    </section>
  );
}
