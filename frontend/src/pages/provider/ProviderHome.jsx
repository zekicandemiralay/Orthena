import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { addDays, endOfWeek, startOfWeek } from 'date-fns';
import { Avatar, Button, Card, EmptyState, SectionTitle } from '../../components/ui';
import Icon from '../../components/Icons';
import { WeatherCard } from '../../components/Weather';
import AppointmentCard from '../../components/AppointmentCard';
import { HomeHero } from '../client/ClientHome';
import { useAppointments, useDirectory, useMe, useNoteCounts, useNotifications, useOpenPayments, useClients, useToday } from '../../lib/hooks';
import { useFmt } from '../../lib/format';
import { markNotificationRead } from '../../lib/data';
import { notificationText, notificationLink } from '../../lib/notifications';
import useUi from '../../store/uiStore';

function Stat({ icon, label, value, tone = 'accent', onClick }) {
  const tones = {
    accent: 'bg-accent-soft text-accent dark:bg-accent/15 dark:text-accent-light',
    rose: 'bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300',
    plum: 'bg-fuchsia-50 text-fuchsia-600 dark:bg-fuchsia-500/15 dark:text-fuchsia-300',
    amber: 'bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300',
  };
  return (
    <Card as="button" onClick={onClick} className="flex items-center gap-3 p-3.5 text-left transition hover:shadow-md">
      <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${tones[tone]}`}>
        <Icon name={icon} size={20} />
      </span>
      <div className="min-w-0">
        <div className="text-xl font-semibold leading-tight tabular-nums">{value}</div>
        <div className="truncate text-xs text-neutral-500">{label}</div>
      </div>
    </Card>
  );
}

export default function ProviderHome() {
  const { t } = useTranslation();
  const fmt = useFmt();
  const navigate = useNavigate();
  const me = useMe();
  const dir = useDirectory();
  const notes = useNoteCounts();
  const openEditor = useUi((s) => s.openEditor);
  const today = useToday();
  const weekFrom = useMemo(() => startOfWeek(today, { weekStartsOn: fmt.weekStartsOn }), [today, fmt.weekStartsOn]);
  const weekTo = useMemo(() => addDays(endOfWeek(today, { weekStartsOn: fmt.weekStartsOn }), 1), [today, fmt.weekStartsOn]);
  const week = useAppointments(weekFrom, weekTo, { providerId: me.id });
  const soon = useAppointments(today, addDays(today, 8), { providerId: me.id });
  const clients = useClients();
  const openPays = useOpenPayments();
  const notifs = useNotifications();

  const todayKey = fmt.f(today, 'yyyy-MM-dd');
  const todays = soon.filter((a) => fmt.f(a.start, 'yyyy-MM-dd') === todayKey);
  const later = soon.filter((a) => fmt.f(a.start, 'yyyy-MM-dd') !== todayKey && a.status === 'scheduled').slice(0, 6);
  const overdue = openPays.filter((p) => p.due_date && p.due_date < todayKey);
  const alerts = notifs.filter((n) => !n.read_at && n.priority === 'high').slice(0, 5);
  const waiting = clients.filter((p) => p.link.status === 'active' && !p.link.client_activated);
  const activeToday = todays.filter((a) => a.status !== 'cancelled');

  return (
    <main className="mx-auto w-full max-w-6xl px-3 pb-8 pt-4 sm:px-5 sm:pt-6">
      <HomeHero subtitle={activeToday.length ? t('home.providerToday', { count: activeToday.length }) : t('home.providerFreeToday')} />

      {alerts.length > 0 && (
        <div className="mb-4 flex flex-col gap-2">
          {alerts.map((n) => {
            const { title, body } = notificationText(n, me);
            return (
              <div key={n.id} className="flex items-start gap-3 rounded-2xl bg-rose-50 p-3.5 ring-1 ring-rose-200 dark:bg-rose-500/10 dark:ring-rose-500/30">
                <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-rose-600 text-white">
                  <Icon name="ban" size={18} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-rose-900 dark:text-rose-100">{title}</p>
                  <p className="text-sm text-rose-800/90 dark:text-rose-200/90">{body}</p>
                  <p className="mt-0.5 text-xs text-rose-700/70 dark:text-rose-300/70">{fmt.ago(n.created_at)}</p>
                </div>
                <div className="flex flex-col gap-1 sm:flex-row">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="!text-rose-700 dark:!text-rose-200"
                    onClick={() => {
                      markNotificationRead(n.id);
                      navigate(notificationLink(n));
                    }}
                  >
                    {t('common.open')}
                  </Button>
                  <Button size="sm" variant="ghost" className="!text-rose-700 dark:!text-rose-200" onClick={() => markNotificationRead(n.id)}>
                    {t('notifications.dismiss')}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon="calendar" label={t('home.statToday')} value={activeToday.length} onClick={() => navigate('/calendar')} />
        <Stat icon="columns" tone="plum" label={t('home.statWeek')} value={week.filter((a) => a.status !== 'cancelled').length} onClick={() => navigate('/calendar')} />
        <Stat icon="users" tone="amber" label={t('home.statClients')} value={clients.filter((p) => p.link.status === 'active').length} onClick={() => navigate('/clients')} />
        <Stat icon="wallet" tone="rose" label={t('home.statOverdue')} value={overdue.length} onClick={() => navigate('/clients')} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section>
          <SectionTitle
            action={
              <Button size="sm" variant="ghost" icon="plus" onClick={() => openEditor({ defaults: {} })}>
                {t('calendar.new')}
              </Button>
            }
          >
            {t('home.todaySchedule')}
          </SectionTitle>
          {todays.length ? (
            <div className="flex flex-col gap-2">
              {todays.map((a) => (
                <AppointmentCard key={a.id} a={a} dir={dir} notes={notes.get(a.id) || 0} />
              ))}
            </div>
          ) : (
            <Card>
              <EmptyState icon="sun" title={t('home.freeDay')} text={t('home.freeDayText')} />
            </Card>
          )}
          {later.length > 0 && (
            <div className="mt-6">
              <SectionTitle action={<Button size="sm" variant="ghost" onClick={() => navigate('/calendar')}>{t('common.seeAll')}</Button>}>
                {t('home.comingUp')}
              </SectionTitle>
              <div className="flex flex-col gap-2">
                {later.map((a) => (
                  <AppointmentCard key={a.id} a={a} dir={dir} notes={notes.get(a.id) || 0} showDate compact />
                ))}
              </div>
            </div>
          )}
        </section>

        <div className="flex flex-col gap-4">
          <WeatherCard />
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" icon="user-plus" onClick={() => navigate('/clients?add=1')}>
              {t('clients.add')}
            </Button>
            <Button variant="secondary" icon="venue" onClick={() => navigate('/settings/venues')}>
              {t('venues.title')}
            </Button>
          </div>
          {overdue.length > 0 && (
            <Card className="p-4">
              <SectionTitle>{t('home.overduePayments')}</SectionTitle>
              <div className="flex flex-col divide-y divide-neutral-100 dark:divide-neutral-800">
                {overdue.slice(0, 5).map((p) => (
                  <button key={p.id} type="button" onClick={() => navigate(`/clients/${p.client_id}?tab=payments`)} className="flex items-center gap-3 py-2 text-left">
                    <Avatar name={dir.clientName(p.client_id)} photo={dir.clients.get(p.client_id)?.photo} size={32} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{dir.clientName(p.client_id)}</p>
                      <p className="truncate text-xs text-neutral-500">
                        {p.plan.title} · {fmt.date(p.due_date)}
                      </p>
                    </div>
                    <span className="text-sm font-semibold text-rose-600">{fmt.money(p.amount, p.plan.currency)}</span>
                  </button>
                ))}
              </div>
            </Card>
          )}
          {waiting.length > 0 && (
            <Card className="p-4">
              <SectionTitle>{t('home.waitingActivation')}</SectionTitle>
              <div className="flex flex-col gap-1">
                {waiting.slice(0, 5).map((p) => (
                  <button key={p.link.id} type="button" onClick={() => navigate(`/clients/${p.link.client_id}`)} className="flex items-center gap-3 rounded-xl p-1.5 text-left hover:bg-neutral-50 dark:hover:bg-neutral-800">
                    <Avatar name={p.name} size={32} />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.name}</span>
                    <Icon name="qr" size={18} className="text-neutral-400" />
                  </button>
                ))}
              </div>
            </Card>
          )}
        </div>
      </div>
    </main>
  );
}
