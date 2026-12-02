import { NavLink, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import Icon from './Icons';
import { appForKind, appName } from '../lib/appRole';
import { Avatar, IconButton } from './ui';
import { useMe, useOutboxCount, useUnreadCount } from '../lib/hooks';
import { useSyncStore, syncNow } from '../lib/sync';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import { providerName, clientName } from '../lib/people';
import { UpdateBanner } from './Updates';
import useSettings from '../store/settingsStore';

function useNav() {
  const { t } = useTranslation();
  const me = useMe();
  const unread = useUnreadCount();
  if (me?.kind === 'provider') {
    return [
      { to: '/', icon: 'home', label: t('nav.home'), end: true },
      { to: '/calendar', icon: 'calendar', label: t('nav.calendar') },
      { to: '/clients', icon: 'users', label: t('nav.clients') },
      { to: '/notifications', icon: 'bell', label: t('nav.notifications'), badge: unread },
      { to: '/settings', icon: 'sliders', label: t('nav.settings') },
    ];
  }
  return [
    { to: '/', icon: 'home', label: t('nav.home'), end: true },
    { to: '/calendar', icon: 'calendar', label: t('nav.calendar') },
    { to: '/records', icon: 'clipboard', label: t('nav.records') },
    { to: '/notifications', icon: 'bell', label: t('nav.notifications'), badge: unread },
    { to: '/settings', icon: 'user', label: t('nav.profile') },
  ];
}

/** Name + photo of the signed-in account, from the local copy of its profile. */
export function useMyProfile() {
  const me = useMe();
  return useLiveQuery(
    async () => {
      if (!me) return null;
      const table = me.kind === 'provider' ? db.provider_profiles : db.client_profiles;
      const p = await table.get(me.id);
      return { profile: p || null, name: me.kind === 'provider' ? providerName(p, me.username) : clientName(p, me.username) };
    },
    [me?.id, me?.kind],
    null
  );
}

export function SyncBadge({ compact }) {
  const { t } = useTranslation();
  const status = useSyncStore((s) => s.status);
  const pending = useOutboxCount();
  let icon = 'synced';
  let label = t('sync.synced');
  let tone = 'text-neutral-500';
  if (status === 'syncing') {
    icon = 'refresh';
    label = t('sync.syncing');
  } else if (status === 'offline') {
    icon = 'offline';
    label = pending ? t('sync.offlinePending', { count: pending }) : t('sync.offline');
    tone = 'text-amber-600 dark:text-amber-400';
  } else if (status === 'error') {
    icon = 'alert';
    label = pending ? t('sync.errorPending', { count: pending }) : t('sync.error');
    tone = 'text-amber-600 dark:text-amber-400';
  } else if (status === 'auth') {
    icon = 'lock';
    label = t('sync.signInAgain');
    tone = 'text-rose-600';
  } else if (status === 'consent') {
    icon = 'shield';
    label = t('sync.consent');
    tone = 'text-amber-600 dark:text-amber-400';
  } else if (pending) {
    icon = 'refresh';
    label = t('sync.pending', { count: pending });
  }
  if (compact && icon === 'synced') return null;
  return (
    <button
      type="button"
      onClick={() => syncNow()}
      title={label}
      className={`flex items-center gap-1.5 rounded-full px-2 py-1 text-xs font-medium transition hover:bg-neutral-100 dark:hover:bg-neutral-800 ${tone}`}
    >
      <Icon name={icon} size={15} className={status === 'syncing' ? 'animate-spin' : ''} />
      {!compact && <span className="truncate">{label}</span>}
    </button>
  );
}

export function PageHeader({ title, subtitle, actions, back, children }) {
  const navigate = useNavigate();
  const { t } = useTranslation();
  return (
    <header
      className="sticky top-0 z-30 border-b border-neutral-200/70 bg-white/85 backdrop-blur-md dark:border-neutral-800/80 dark:bg-neutral-950/85"
      style={{ paddingTop: 'var(--safe-area-inset-top, env(safe-area-inset-top, 0px))' }}
    >
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-3 sm:px-5">
        {back && <IconButton icon="arrow-left" label={t('common.back')} onClick={() => (typeof back === 'string' ? navigate(back) : navigate(-1))} className="-ml-1" />}
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[17px] font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="-mt-0.5 truncate text-xs text-neutral-500">{subtitle}</p>}
        </div>
        <div className="md:hidden">
          <SyncBadge compact />
        </div>
        {actions}
      </div>
      {children}
    </header>
  );
}

export default function AppShell({ children }) {
  const { t } = useTranslation();
  const nav = useNav();
  const me = useMe();
  const mine = useMyProfile();
  const navigate = useNavigate();
  return (
    <div className="flex min-h-full">
      {/* Sidebar (tablets / computers) */}
      <aside className="sticky top-0 hidden h-screen w-60 flex-shrink-0 flex-col border-r border-neutral-200 bg-neutral-50/70 px-3 py-4 md:flex dark:border-neutral-800 dark:bg-neutral-900/50">
        <div className="mb-6 flex items-center gap-2.5 px-2">
          <img src={me?.kind === 'provider' ? '/logo-pro.png' : '/logo.png'} alt="" className="h-9 w-9 rounded-xl" />
          <div className="min-w-0 leading-tight">
            <div className="truncate font-semibold">{appName(appForKind(me?.kind))}</div>
            <div className="text-xs text-neutral-500">{me?.kind === 'provider' ? t('auth.asProvider') : t('auth.asClient')}</div>
          </div>
        </div>
        <nav className="flex flex-col gap-0.5">
          {nav.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3 py-2.5 text-[15px] font-medium transition ${
                  isActive ? 'bg-white text-accent-dark shadow-soft dark:bg-neutral-800 dark:text-accent-light' : 'text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800/60'
                }`
              }
            >
              <Icon name={n.icon} size={20} />
              <span className="flex-1">{n.label}</span>
              {n.badge ? <span className="rounded-full bg-rose-600 px-1.5 text-[11px] font-bold text-white">{n.badge}</span> : null}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto flex flex-col gap-2">
          <SyncBadge />
          <button
            type="button"
            onClick={() => navigate('/settings')}
            className="flex items-center gap-2.5 rounded-xl p-2 text-left transition hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            <Avatar name={mine?.name || me?.username} photo={mine?.profile?.photo} size={36} />
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">{mine?.name || me?.username}</div>
              <div className="truncate text-xs text-neutral-500">@{me?.username}</div>
            </div>
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col pb-[calc(4rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))] md:pb-0">
        <UpdateBanner />
        <VerifyBanner />
        <EmailHint />
        {children}
      </div>

      {/* Tab bar (phones) */}
      <nav
        className="fixed inset-x-0 bottom-0 z-40 flex border-t border-neutral-200 bg-white/95 backdrop-blur-md md:hidden dark:border-neutral-800 dark:bg-neutral-950/95"
        style={{ paddingBottom: 'var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px))' }}
      >
        {nav.map((n) => (
          <NavLink
            key={n.to}
            to={n.to}
            end={n.end}
            className={({ isActive }) =>
              `relative flex h-16 flex-1 flex-col items-center justify-center gap-1 text-[11px] font-medium transition ${
                isActive ? 'text-accent dark:text-accent-light' : 'text-neutral-500'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <span className={`flex h-7 w-12 items-center justify-center rounded-full transition ${isActive ? 'bg-accent-soft dark:bg-accent/15' : ''}`}>
                  <Icon name={n.icon} size={21} strokeWidth={isActive ? 2.2 : 1.9} />
                </span>
                {n.label}
                {n.badge ? (
                  <span className="absolute left-1/2 top-1.5 ml-2 flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                    {n.badge > 99 ? '99+' : n.badge}
                  </span>
                ) : null}
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

/**
 * An account that signed up but hasn't confirmed its email yet: providers
 * can't add clients, clients can't join businesses until they do.
 */
function VerifyBanner() {
  const { t } = useTranslation();
  const me = useMe();
  const navigate = useNavigate();
  if (!me || me.trusted !== false || !me.email) return null;
  return (
    <div className="flex items-center gap-3 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-100" data-testid="verify-banner">
      <Icon name="mail" size={18} className="flex-shrink-0" />
      <span className="min-w-0 flex-1">{me.kind === 'provider' ? t('verify.bannerPro') : t('verify.bannerClient')}</span>
      <button type="button" onClick={() => navigate('/verify-email')} className="flex-shrink-0 rounded-full bg-amber-600 px-3 py-1 text-xs font-semibold text-white">
        {t('verify.bannerAction')}
      </button>
    </div>
  );
}

/**
 * An account that was created for someone (no email, so nothing is blocked) is offered, once,
 * the option to add one: it lets them reset their own password. Optional and easy to dismiss;
 * Settings keeps the same action.
 */
function EmailHint() {
  const { t } = useTranslation();
  const me = useMe();
  const navigate = useNavigate();
  const dismissed = useSettings((s) => s.emailHintDismissed);
  const update = useSettings((s) => s.update);
  if (!me || me.email || me.trusted === false || dismissed.includes(me.id)) return null;
  const hide = () => update({ emailHintDismissed: [...dismissed, me.id].slice(-20) });
  return (
    <div className="flex items-start gap-3 border-b border-accent/15 bg-accent-soft px-4 py-3 text-sm text-accent-dark dark:border-accent/20 dark:bg-accent/10 dark:text-accent-light" data-testid="email-hint">
      <Icon name="mail" size={18} className="mt-0.5 flex-shrink-0" />
      <div className="min-w-0 flex-1">
        <p>{t('verify.hint')}</p>
        <div className="mt-2 flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              hide();
              navigate('/verify-email');
            }}
            className="rounded-full bg-accent px-3.5 py-1.5 text-xs font-semibold text-white"
          >
            {t('verify.hintAction')}
          </button>
          <button type="button" onClick={hide} className="rounded-full px-3 py-1.5 text-xs font-medium opacity-80 hover:bg-accent/10" data-testid="email-hint-skip">
            {t('verify.hintSkip')}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Page content area with the usual width and padding. */
export function Page({ children, className = '' }) {
  return <main className={`mx-auto w-full max-w-6xl flex-1 px-3 py-4 sm:px-5 sm:py-6 ${className}`}>{children}</main>;
}
