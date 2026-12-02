import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { addDays, differenceInCalendarDays } from 'date-fns';
import { Avatar, Badge, Button, Card, EmptyState, SectionTitle } from '../../components/ui';
import Icon from '../../components/Icons';
import { WeatherCard, AppointmentWeather } from '../../components/Weather';
import AppointmentCard from '../../components/AppointmentCard';
import ProviderFilter from '../../components/ProviderFilter';
import { useMyProfile, SyncBadge } from '../../components/AppShell';
import { useAppointments, useDirectory, useMe, useMyProviders, useNoteCounts, useOpenPayments, useToday, usePlans } from '../../lib/hooks';
import { useFmt } from '../../lib/format';
import { canClientCancel } from '../../lib/appt';
import { cancelAppointment } from '../../lib/data';
import { api } from '../../lib/api';
import { syncNow } from '../../lib/sync';
import useSettings from '../../store/settingsStore';
import useUi, { ask, toast } from '../../store/uiStore';
import { useWeatherLookup } from '../../lib/weather/store';
import { errorText } from '../../lib/errors';
import ConnectProvider from '../../components/ConnectProvider';
import Connection from '../../components/Connection';

export function greetingKey(d = new Date()) {
  const h = d.getHours();
  return h < 5 ? 'home.evening' : h < 12 ? 'home.morning' : h < 18 ? 'home.afternoon' : 'home.evening';
}

export function HomeHero({ subtitle }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  const mine = useMyProfile();
  const navigate = useNavigate();
  const first = mine?.profile?.first_name || mine?.name || '';
  return (
    <div className="mb-4 flex items-center gap-3" style={{ paddingTop: 'var(--safe-area-inset-top, env(safe-area-inset-top, 0px))' }}>
      <div className="min-w-0 flex-1">
        <p className="text-sm text-neutral-500">{fmt.f(new Date(), 'EEEE, d MMMM')}</p>
        <h1 className="truncate text-2xl font-semibold tracking-tight">
          {t(greetingKey())}
          {first ? `, ${first}` : ''}
        </h1>
        {subtitle && <p className="mt-0.5 text-sm text-neutral-500">{subtitle}</p>}
      </div>
      <div className="md:hidden">
        <SyncBadge compact />
      </div>
      <button type="button" onClick={() => navigate('/settings')} className="rounded-full md:hidden">
        <Avatar name={mine?.name} photo={mine?.profile?.photo} size={42} />
      </button>
    </div>
  );
}

function LinkRequests() {
  const { t } = useTranslation();
  const { requests } = useMyProviders();
  const [busy, setBusy] = useState(null);
  if (!requests.length) return null;
  async function answer(link, accept) {
    if (!accept) {
      const ok = await ask({ title: t('requests.declineTitle'), message: t('requests.declineMsg'), confirmLabel: t('requests.decline'), danger: true });
      if (!ok) return;
    }
    setBusy(link.id);
    try {
      await api(`/api/client/links/${link.id}/${accept ? 'accept' : 'decline'}`, { method: 'POST' });
      await syncNow();
      toast(accept ? t('requests.accepted') : t('requests.declined'), { kind: 'success' });
    } catch (e) {
      toast(errorText(t, e, t('auth.needsConnection')), { kind: 'error' });
    } finally {
      setBusy(null);
    }
  }
  return (
    <div className="mb-4 flex flex-col gap-2">
      {requests.map((r) => (
        <Card key={r.link.id} className="border-accent/30 bg-gradient-to-r from-accent-soft to-transparent p-4">
          <div className="flex items-center gap-3">
            <Avatar name={r.name} photo={r.profile?.photo} size={44} />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{t('requests.title', { name: r.name })}</p>
              <p className="text-sm text-neutral-500">{t('requests.text')}</p>
            </div>
            <Connection link={r.link} name={r.name} side="client" pending />
          </div>
          <div className="mt-3 flex gap-2">
            <Button size="sm" variant="secondary" className="flex-1" onClick={() => answer(r.link, false)} disabled={busy === r.link.id}>
              {t('requests.decline')}
            </Button>
            <Button size="sm" className="flex-1" icon="check" onClick={() => answer(r.link, true)} busy={busy === r.link.id}>
              {t('requests.accept')}
            </Button>
          </div>
        </Card>
      ))}
    </div>
  );
}

function NextAppointment({ a, dir }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  const open = useUi((s) => s.openAppointment);
  const weather = useWeatherLookup();
  const provider = dir.providers.get(a.provider_id);
  const venue = dir.venues.get(a.venue_id);
  const days = differenceInCalendarDays(new Date(a.start), new Date());
  const when = days === 0 ? t('time.today') : days === 1 ? t('time.tomorrow') : t('home.inDays', { count: days });

  async function cancel() {
    const res = await ask({
      title: t('appt.cancelTitle'),
      message: t('appt.cancelMsgClient', { name: dir.providerName(a.provider_id) }),
      confirmLabel: t('appt.cancelConfirm'),
      cancelLabel: t('appt.keep'),
      danger: true,
      input: { label: t('appt.cancelReason'), placeholder: t('appt.cancelReasonPh'), multiline: true, optional: true },
    });
    if (!res) return;
    await cancelAppointment(a.id, res.value || '');
    toast(t('appt.cancelledToastClient'), { kind: 'success' });
  }

  return (
    <Card className="overflow-hidden">
      <div className="bg-gradient-to-br from-accent to-purple-900 p-5 text-white">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium text-white/85">{t('home.nextAppointment')}</span>
          <Badge className="!bg-white/20 !text-white">{when}</Badge>
        </div>
        <div className="mt-2 text-3xl font-semibold tracking-tight">{fmt.time(a.start)}</div>
        <div className="text-white/90">{fmt.f(a.start, 'EEEE, d MMMM')}</div>
        <div className="mt-1 text-sm text-white/80">{a.title || t('appt.defaultTitle')}</div>
      </div>
      <div className="flex flex-col gap-3 p-4">
        <div className="flex items-center gap-3">
          <Avatar name={dir.providerName(a.provider_id)} photo={provider?.photo} size={40} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{dir.providerName(a.provider_id)}</p>
            {venue && (
              <p className="flex items-center gap-1 truncate text-sm text-neutral-500">
                <Icon name="pin" size={13} />
                {venue.name}
                {venue.address ? ` · ${venue.address}` : ''}
              </p>
            )}
          </div>
        </div>
        <AppointmentWeather start={a.start} lookup={weather} />
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1" icon="message" onClick={() => open(a.id)}>
            {t('home.detailsNotes')}
          </Button>
          {canClientCancel(a) && (
            <Button variant="danger-soft" icon="ban" onClick={cancel}>
              {t('appt.cancel')}
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}

export default function ClientHome() {
  const { t } = useTranslation();
  const fmt = useFmt();
  const navigate = useNavigate();
  const me = useMe();
  const dir = useDirectory();
  const notes = useNoteCounts();
  const { providers } = useMyProviders();
  const selected = useSettings((s) => s.selectedProvider);
  const providerId = selected !== 'all' && providers.some((d) => d.link.provider_id === selected) ? selected : undefined;
  const from = useToday();
  const to = useMemo(() => addDays(from, 365), [from]);
  const appts = useAppointments(from, to, { clientId: me.id, providerId });
  const upcoming = appts.filter((a) => a.status === 'scheduled' && Date.parse(a.end) > Date.now());
  const cancelled = appts.filter((a) => a.status === 'cancelled').slice(0, 3);
  const open = useOpenPayments().filter((p) => !providerId || p.provider_id === providerId);
  const plans = usePlans(me.id, providerId).filter((p) => p.plan.status !== 'cancelled' && p.plan.status !== 'completed');
  const today = fmt.f(from, 'yyyy-MM-dd');
  const overdue = open.filter((p) => p.due_date && p.due_date < today);
  const nextPay = open[0];

  return (
    <main className="mx-auto w-full max-w-5xl px-3 pb-8 pt-4 sm:px-5 sm:pt-6">
      <HomeHero />
      <LinkRequests />
      {!providers.length && (
        <div className="mb-4">
          <ConnectProvider />
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="flex flex-col gap-4">
          <WeatherCard />
          <ProviderFilter />
          {upcoming[0] ? (
            <NextAppointment a={upcoming[0]} dir={dir} />
          ) : (
            <Card>
              <EmptyState icon="calendar" title={t('home.noUpcoming')} text={providers.length ? t('home.noUpcomingText') : t('home.noProvidersText')} />
            </Card>
          )}
        </div>
        <div className="flex flex-col gap-4">
          {(nextPay || overdue.length > 0) && (
            <Card as="button" onClick={() => navigate('/records?tab=payments')} className="p-4 text-left transition hover:shadow-md">
              <div className="flex items-center gap-3">
                <span className={`flex h-11 w-11 items-center justify-center rounded-2xl ${overdue.length ? 'bg-rose-50 text-rose-600 dark:bg-rose-500/15' : 'bg-accent-soft text-accent'}`}>
                  <Icon name="wallet" size={22} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-neutral-500">{overdue.length ? t('home.overdue', { count: overdue.length }) : t('home.nextPayment')}</p>
                  <p className="text-lg font-semibold">
                    {fmt.money((overdue[0] || nextPay).amount, (overdue[0] || nextPay).plan.currency)}
                    <span className="ml-2 text-sm font-normal text-neutral-500">{fmt.date((overdue[0] || nextPay).due_date)}</span>
                  </p>
                </div>
                <Icon name="chevron-right" size={18} className="text-neutral-400" />
              </div>
            </Card>
          )}
          {plans.length > 0 && (
            <Card as="button" onClick={() => navigate('/records?tab=plan')} className="p-4 text-left transition hover:shadow-md">
              <SectionTitle>{t('home.plan')}</SectionTitle>
              <div className="flex flex-col gap-3">
                {plans.slice(0, 3).map(({ plan, items }) => {
                  const live = items.filter((i) => i.status !== 'cancelled');
                  const done = live.filter((i) => i.status === 'done').length;
                  const pct = live.length ? Math.round((done / live.length) * 100) : 0;
                  return (
                    <div key={plan.id}>
                      <div className="flex items-baseline justify-between gap-2 text-sm">
                        <span className="truncate font-medium">{plan.title}</span>
                        <span className="text-neutral-500">{t('plan.stepsDone', { done, total: live.length })}</span>
                      </div>
                      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                        <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          )}
          {upcoming.length > 1 && (
            <section>
              <SectionTitle action={<Button size="sm" variant="ghost" onClick={() => navigate('/calendar')}>{t('common.seeAll')}</Button>}>
                {t('home.upcoming')}
              </SectionTitle>
              <div className="flex flex-col gap-2">
                {upcoming.slice(1, 5).map((a) => (
                  <AppointmentCard key={a.id} a={a} dir={dir} notes={notes.get(a.id) || 0} showDate />
                ))}
              </div>
            </section>
          )}
          {cancelled.length > 0 && (
            <section>
              <SectionTitle>{t('home.recentlyCancelled')}</SectionTitle>
              <div className="flex flex-col gap-2">
                {cancelled.map((a) => (
                  <AppointmentCard key={a.id} a={a} dir={dir} notes={notes.get(a.id) || 0} showDate compact />
                ))}
              </div>
            </section>
          )}
          {providers.length > 0 && (
            <section>
              <SectionTitle>{t('home.myProviders')}</SectionTitle>
              <div className="flex flex-col gap-2">
                {providers.map((d) => (
                  <Card key={d.link.id} className="flex items-center gap-3 p-3">
                    <Avatar name={d.name} photo={d.profile?.photo} size={44} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{d.name}</p>
                      <p className="truncate text-sm text-neutral-500">{[d.profile?.profession, d.venue?.name].filter(Boolean).join(' · ') || '—'}</p>
                    </div>
                    {(d.venue?.phone || d.profile?.phone) && (
                      <a href={`tel:${d.venue?.phone || d.profile?.phone}`} className="rounded-full p-2.5 text-accent hover:bg-accent-soft" aria-label={t('common.call')}>
                        <Icon name="phone" size={18} />
                      </a>
                    )}
                    <Connection link={d.link} name={d.name} side="client" />
                  </Card>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
