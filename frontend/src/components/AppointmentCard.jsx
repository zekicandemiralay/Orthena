import { useTranslation } from 'react-i18next';
import Icon from './Icons';
import { Avatar, Badge } from './ui';
import useUi from '../store/uiStore';
import { useFmt } from '../lib/format';
import { STATUS_TONE, apptColor } from '../lib/appt';
import { useMe } from '../lib/hooks';

/**
 * One appointment as a list row. Cancelled ones stay visible (struck through)
 * because their notes still matter.
 */
export default function AppointmentCard({ a, dir, notes = 0, showDate, compact, className = '' }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  const me = useMe();
  const open = useUi((s) => s.openAppointment);
  const cancelled = a.status === 'cancelled';
  const otherId = me?.kind === 'provider' ? a.client_id : a.provider_id;
  const otherName = me?.kind === 'provider' ? dir.clientName(a.client_id) : dir.providerName(a.provider_id);
  const other = me?.kind === 'provider' ? dir.clients.get(otherId) : dir.providers.get(otherId);
  const venue = dir.venues.get(a.venue_id);
  const color = apptColor(a, dir.venues);
  return (
    <button
      type="button"
      onClick={() => open(a.id)}
      className={`group flex w-full items-stretch gap-3 rounded-2xl border border-neutral-200/80 bg-white p-3 text-left shadow-soft transition hover:border-neutral-300 hover:shadow-md active:scale-[.995] dark:border-neutral-800 dark:bg-neutral-900 dark:hover:border-neutral-700 ${cancelled ? 'opacity-80' : ''} ${className}`}
    >
      <span className="w-1 flex-shrink-0 rounded-full" style={{ background: cancelled ? '#e11d48' : color, opacity: cancelled ? 0.6 : 1 }} />
      <div className="flex w-14 flex-shrink-0 flex-col justify-center text-center">
        {showDate && <span className="text-[11px] font-medium uppercase text-neutral-500">{fmt.f(a.start, 'd MMM')}</span>}
        <span className={`text-[15px] font-semibold tabular-nums ${cancelled ? 'text-neutral-400 line-through' : ''}`}>{fmt.time(a.start)}</span>
        {!compact && <span className="text-xs tabular-nums text-neutral-400">{fmt.time(a.end)}</span>}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className={`truncate font-semibold ${cancelled ? 'text-neutral-500 line-through decoration-rose-500/60' : ''}`}>{a.title || t('appt.defaultTitle')}</span>
          {a.status !== 'scheduled' && (
            <Badge tone={STATUS_TONE[a.status]} className="flex-shrink-0">
              {t(`appt.status.${a.status}`)}
            </Badge>
          )}
        </div>
        <div className="mt-1 flex items-center gap-1.5 text-sm text-neutral-600 dark:text-neutral-300">
          <Avatar name={otherName} photo={other?.photo} size={20} />
          <span className="truncate">{otherName}</span>
        </div>
        {!compact && (venue || notes > 0) && (
          <div className="mt-1 flex items-center gap-3 text-xs text-neutral-500">
            {venue && (
              <span className="flex min-w-0 items-center gap-1">
                <Icon name="venue" size={13} />
                <span className="truncate">{venue.name}</span>
              </span>
            )}
            {notes > 0 && (
              <span className="flex items-center gap-1">
                <Icon name="message" size={13} />
                {notes}
              </span>
            )}
          </div>
        )}
      </div>
      <Icon name="chevron-right" size={18} className="self-center text-neutral-300 transition group-hover:translate-x-0.5 dark:text-neutral-600" />
    </button>
  );
}
