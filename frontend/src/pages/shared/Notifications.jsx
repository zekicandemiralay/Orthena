import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { isToday } from 'date-fns';
import { PageHeader, Page } from '../../components/AppShell';
import { Button, Card, EmptyState } from '../../components/ui';
import Icon from '../../components/Icons';
import { useMe, useNotifications } from '../../lib/hooks';
import { useFmt } from '../../lib/format';
import { deleteRow, markAllNotificationsRead, markNotificationRead } from '../../lib/data';
import { notificationLink, notificationText } from '../../lib/notifications';

const KIND_ICON = {
  appt_created: ['calendar', 'bg-accent-soft text-accent'],
  appt_cancelled: ['ban', 'bg-rose-100 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300'],
  appt_deleted: ['ban', 'bg-rose-100 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300'],
  appt_moved: ['clock', 'bg-fuchsia-100 text-fuchsia-600 dark:bg-fuchsia-500/15 dark:text-fuchsia-300'],
  appt_restored: ['refresh', 'bg-accent-soft text-accent'],
  appt_note: ['message', 'bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300'],
  note_shared: ['note', 'bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300'],
  plan_created: ['clipboard', 'bg-fuchsia-100 text-fuchsia-600 dark:bg-fuchsia-500/15 dark:text-fuchsia-300'],
  payplan_created: ['wallet', 'bg-amber-100 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300'],
  payment_received: ['check-circle', 'bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300'],
  link_request: ['user-plus', 'bg-accent-soft text-accent'],
  link_accepted: ['check-circle', 'bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300'],
  link_declined: ['x', 'bg-neutral-100 text-neutral-500 dark:bg-neutral-800'],
  client_activated: ['user', 'bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300'],
};

export default function Notifications() {
  const { t } = useTranslation();
  const fmt = useFmt();
  const navigate = useNavigate();
  const me = useMe();
  const list = useNotifications();
  const unread = list.filter((n) => !n.read_at).length;
  const today = list.filter((n) => isToday(new Date(n.created_at)));
  const earlier = list.filter((n) => !isToday(new Date(n.created_at)));

  const item = (n) => {
    const { title, body } = notificationText(n, me);
    const [icon, tone] = KIND_ICON[n.kind] || ['bell', 'bg-neutral-100 text-neutral-500'];
    const important = n.priority === 'high';
    return (
      <li key={n.id} className="group relative">
        <button
          type="button"
          onClick={() => {
            if (!n.read_at) markNotificationRead(n.id);
            navigate(notificationLink(n));
          }}
          className={`flex w-full items-start gap-3 px-4 py-3.5 text-left transition hover:bg-neutral-50 dark:hover:bg-neutral-800/50 ${!n.read_at ? (important ? 'bg-rose-50/60 dark:bg-rose-500/5' : 'bg-accent/[0.04]') : ''}`}
        >
          <span className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full ${tone}`}>
            <Icon name={icon} size={19} />
          </span>
          <div className="min-w-0 flex-1 pr-6">
            <p className={`text-[15px] ${n.read_at ? '' : 'font-semibold'}`}>{title}</p>
            {body && <p className="mt-0.5 text-sm text-neutral-600 dark:text-neutral-300">{body}</p>}
            <p className="mt-1 text-xs text-neutral-400">{fmt.ago(n.created_at)}</p>
          </div>
          {!n.read_at && <span className={`mt-2 h-2.5 w-2.5 flex-shrink-0 rounded-full ${important ? 'bg-rose-500' : 'bg-accent'}`} />}
        </button>
        <button
          type="button"
          onClick={() => deleteRow('notifications', n.id)}
          className="absolute right-2 top-2 rounded-lg p-1.5 text-neutral-400 opacity-0 transition hover:bg-neutral-100 hover:text-neutral-700 group-hover:opacity-100 focus:opacity-100 dark:hover:bg-neutral-800"
          aria-label={t('notifications.remove')}
        >
          <Icon name="x" size={15} />
        </button>
      </li>
    );
  };

  return (
    <>
      <PageHeader
        title={t('nav.notifications')}
        subtitle={unread ? t('notifications.unread', { count: unread }) : t('notifications.allRead')}
        actions={
          unread > 0 && (
            <Button size="sm" variant="ghost" icon="check" onClick={markAllNotificationsRead}>
              <span className="hidden sm:inline">{t('notifications.markAll')}</span>
            </Button>
          )
        }
      />
      <Page className="max-w-3xl">
        {!list.length ? (
          <Card>
            <EmptyState icon="bell" title={t('notifications.none')} text={t('notifications.noneText')} />
          </Card>
        ) : (
          <div className="flex flex-col gap-5">
            {[
              [t('time.today'), today],
              [t('notifications.earlier'), earlier],
            ]
              .filter(([, l]) => l.length)
              .map(([label, l]) => (
                <section key={label}>
                  <h2 className="mb-2 px-1 text-[13px] font-semibold uppercase tracking-wide text-neutral-500">{label}</h2>
                  <Card className="overflow-hidden">
                    <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">{l.map(item)}</ul>
                  </Card>
                </section>
              ))}
          </div>
        )}
      </Page>
    </>
  );
}
