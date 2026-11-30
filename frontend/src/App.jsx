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
import i18n, { onLanguageChange } from './i18n';
import {
  announceNew,
  listenForNotificationTaps,
  scheduleReminders,
  setNavigator,
  startNotifications,
  startReminderLoop,
} from './lib/notifications';
import { startWeather } from './lib/weather/store';
import AppShell from './components/AppShell';
import AppointmentSheet from './components/AppointmentSheet';
import AppointmentEditor from './components/AppointmentEditor';
import { ConfirmDialog, Toasts } from './components/Dialogs';
import { RequiredUpdateGate } from './components/Updates';
import { startUpdateChecks } from './lib/updates';
import { Spinner, closeTopModal } from './components/ui';
import Welcome from './pages/Welcome';
import Activate from './pages/Activate';
import Setup from './pages/Setup';
import Consent from './pages/Consent';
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

/**
 * Signed-in screens. A client first consents to the KVKK texts (/consent);
 * a client who hasn't filled in their information yet (or a provider without
 * a name) is then sent to /setup.
 */
function Protected({ children, kind, admin, bare }) {
  const user = useAuthStore((s) => s.user);
  const loading = useAuthStore((s) => s.loading);
  const location = useLocation();
  const needsSetup = useSetupStore((s) => s.needs);
  const privacy = usePrivacy();
  if (!user) return loading ? <Splash /> : <Navigate to="/welcome" replace />;
  const onConsent = location.pathname === '/consent';
  if (user.kind === 'client') {
    if (!privacy.known) return <Splash />;
    if (privacy.needs && !onConsent) return <Navigate to="/consent" replace />;
  }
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
    return () => {
      stopSetup();
      stopSync();
      stopWeather();
      stopReminders();
    };
  }, [user]);

  return (
    <>
      <Routes>
        <Route path="/welcome" element={<Welcome />} />
        <Route path="/activate" element={<Activate />} />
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
