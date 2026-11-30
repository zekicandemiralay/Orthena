import { useEffect } from 'react';
import { Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import useAuthStore from './store/authStore';
import useSettings, { applyTheme } from './store/settingsStore';
import useUi, { toast } from './store/uiStore';
import useSetupStore, { watchSetup } from './store/setupStore';
import usePrivacy, { consentRequired, loadPrivacy, resetPrivacy } from './store/privacyStore';
import { flushViews } from './lib/auditViews';
import { setSyncHooks, startSyncLoop } from './lib/sync';
import { api } from './lib/api';
import { plugin } from './lib/native';
import { appName, roleKind } from './lib/appRole';
import i18n, { onLanguageChange } from './i18n';
import {
  announceNew,
  listenForNotificationTaps,
  scheduleReminders,
  setNavigator,
  startNotifications,
  startReminderLoop,
  registerNativePush,
} from './lib/notifications';
import { startWeather } from './lib/weather/store';
import AppShell from './components/AppShell';
import AppointmentSheet from './components/AppointmentSheet';
import AppointmentEditor from './components/AppointmentEditor';
import { ConfirmDialog, Toasts } from './components/Dialogs';
import { RequiredUpdateGate } from './components/Updates';
import { startUpdateChecks } from './lib/updates';
import { Button, Spinner, closeTopModal } from './components/ui';
import Welcome from './pages/Welcome';
import Activate from './pages/Activate';
import Setup from './pages/Setup';
import Consent from './pages/Consent';
import Signup from './pages/Signup';
import VerifyEmail from './pages/VerifyEmail';
import Forgot from './pages/Forgot';
import Join, { takePendingJoin } from './pages/Join';
import { DeleteAccountPage, PrivacyPage, SupportPage } from './pages/Public';
import ClientHome from './pages/client/ClientHome';
import Records from './pages/client/Records';
import ProviderHome from './pages/provider/ProviderHome';
import Clients from './pages/provider/Clients';
import ClientDetail from './pages/provider/ClientDetail';
import Venues from './pages/provider/Venues';
import Admin from './pages/provider/Admin';
import CalendarPage from './pages/shared/CalendarPage';
import Notifications from './pages/shared/Notifications';
import Settings from './pages/shared/Settings';

function Splash() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4">
      <img src="/logo.png" alt="" className="h-16 w-16 animate-pulse rounded-2xl" />
      <Spinner className="text-accent" />
    </div>
  );
}

/** Signed in to the wrong app (e.g. a business account in the clients' app, after a code). */
function WrongApp({ user }) {
  const { t } = i18n;
  const logout = useAuthStore((s) => s.logout);
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-4 p-8 text-center">
      <img src={user.kind === 'provider' ? '/logo-pro.png' : '/logo.png'} alt="" className="h-16 w-16 rounded-2xl" />
      <p className="max-w-sm text-neutral-600 dark:text-neutral-300">
        {t(user.kind === 'provider' ? 'auth.useProApp' : 'auth.useClientApp')} ({appName(user.kind === 'provider' ? 'pro' : 'client')})
      </p>
      <Button variant="secondary" onClick={() => logout({ force: true })}>
        {t('settings.signOut')}
      </Button>
    </div>
  );
}

/**
 * Signed-in screens. First the privacy notice (and, providers, the terms) is
 * acknowledged (/consent); an account without its basic information (a
 * client's name, a provider's name) is then sent to /setup.
 */
function Protected({ children, kind, admin, bare }) {
  const user = useAuthStore((s) => s.user);
  const loading = useAuthStore((s) => s.loading);
  const location = useLocation();
  const needsSetup = useSetupStore((s) => s.needs);
  const privacy = usePrivacy();
  if (!user) return loading ? <Splash /> : <Navigate to="/welcome" replace />;
  if (roleKind && user.kind !== roleKind) return <WrongApp user={user} />;
  const onConsent = location.pathname === '/consent';
  if (!privacy.known) return <Splash />;
  if (privacy.needs && !onConsent) return <Navigate to="/consent" replace />;
  if (onConsent) return children;
  if (kind && user.kind !== kind) return <Navigate to="/" replace />;
  if (admin && !user.is_admin) return <Navigate to="/settings" replace />;
  if (needsSetup && location.pathname !== '/setup') return <Navigate to="/setup" replace />;
  return bare ? children : <AppShell>{children}</AppShell>;
}

function Home() {
  const user = useAuthStore((s) => s.user);
  return user?.kind === 'provider' ? <ProviderHome /> : <ClientHome />;
}

export default function App() {
  const navigate = useNavigate();
  const checkSession = useAuthStore((s) => s.checkSession);
  const user = useAuthStore((s) => s.user);
  const theme = useSettings((s) => s.theme);

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  useEffect(() => {
    setNavigator((url) => navigate(url));
  }, [navigate]);

  // Installed apps (Android / desktop): look for a newer release now and then.
  useEffect(() => startUpdateChecks(), []);

  // Theme (following the OS when set to "system").
  useEffect(() => {
    applyTheme(theme);
    if (theme !== 'system') return undefined;
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const on = () => applyTheme('system');
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [theme]);

  // Android: the hardware back button closes the top-most dialog first (any
  // dialog: confirm, sheet, editor, a picker, a form), then goes back.
  useEffect(() => {
    const App = plugin('App');
    if (!App) return undefined;
    const sub = App.addListener('backButton', ({ canGoBack }) => {
      const ui = useUi.getState();
      if (ui.confirm) return ui.answer(false);
      if (closeTopModal()) return undefined;
      if (ui.editor) return ui.closeEditor();
      if (ui.appointmentId) return ui.closeAppointment();
      if (canGoBack) window.history.back();
      else App.exitApp();
    });
    listenForNotificationTaps();
    return () => {
      sub?.then?.((s) => s.remove());
    };
  }, []);

  // Everything that runs while signed in.
  useEffect(() => {
    if (!user) {
      resetPrivacy();
      return undefined;
    }
    loadPrivacy(user).catch(() => {});
    // A join link opened before signing in: continue there (a new sign-up first
    // confirms the email; VerifyEmail continues to the link afterwards).
    if (user.kind === 'client' && user.trusted) {
      const join = takePendingJoin();
      if (join) navigate(`/j/${join}`);
    }
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const sendPrefs = (lang) => api('/api/auth/prefs', { method: 'POST', body: { lang, tz } }).catch(() => {});
    sendPrefs(i18n.language?.startsWith('tr') ? 'tr' : 'en');
    onLanguageChange(sendPrefs);
    setSyncHooks({
      authLost: () => useAuthStore.getState().checkSession(),
      pulled: () => {
        announceNew().catch(() => {});
        scheduleReminders().catch(() => {});
      },
      rejected: () => toast(i18n.t('sync.rejected'), { kind: 'error', duration: 8000 }),
      consentRequired: () => consentRequired(user),
      synced: () => flushViews(),
    });
    const stopSetup = watchSetup(user);
    const stopSync = startSyncLoop();
    const stopWeather = startWeather();
    const stopReminders = startReminderLoop();
    startNotifications().catch(() => {});
    registerNativePush().catch(() => {});
    return () => {
      stopSetup();
      stopSync();
      stopWeather();
      stopReminders();
    };
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <Routes>
        <Route path="/welcome" element={<Welcome />} />
        <Route path="/signup" element={<Signup />} />
        <Route path="/forgot" element={<Forgot />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/activate" element={<Activate />} />
        <Route path="/j/:token" element={<Join />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/terms" element={<PrivacyPage which="terms" />} />
        <Route path="/support" element={<SupportPage />} />
        <Route path="/delete-account" element={<DeleteAccountPage />} />
        <Route path="/consent" element={<Protected bare><Consent /></Protected>} />
        <Route path="/setup" element={<Protected bare><Setup /></Protected>} />
        <Route path="/" element={<Protected><Home /></Protected>} />
        <Route path="/calendar" element={<Protected><CalendarPage /></Protected>} />
        <Route path="/notifications" element={<Protected><Notifications /></Protected>} />
        <Route path="/settings" element={<Protected><Settings /></Protected>} />
        <Route path="/records" element={<Protected kind="client"><Records /></Protected>} />
        <Route path="/clients" element={<Protected kind="provider"><Clients /></Protected>} />
        <Route path="/clients/:id" element={<Protected kind="provider"><ClientDetail /></Protected>} />
        <Route path="/settings/venues" element={<Protected kind="provider"><Venues /></Protected>} />
        <Route path="/settings/admin" element={<Protected kind="provider" admin><Admin /></Protected>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {user && <AppointmentSheet />}
      {user?.kind === 'provider' && <AppointmentEditor />}
      <ConfirmDialog />
      <Toasts />
      <RequiredUpdateGate />
    </>
  );
}
