import i18n from 'i18next';
import { db, getMeta, setMeta } from './db';
import { api } from './api';
import { desktop, isNative, plugin } from './native';
import { apiUrl } from './apiUrl';
import { serverIso } from './clock';
import { appForKind } from './appRole';
import { fmtDateTime, fmtTime } from './format';
import { formatMoney } from './money';
import useSettings from '../store/settingsStore';
import useAuthStore from '../store/authStore';
import { toast } from '../store/uiStore';
import { providerName, clientName } from './people';

// How notifications reach people.
//
//   in the app      every notification row that arrives by sync is announced
//                   once: a toast, plus a system notification
//   web / desktop / iOS home-screen app
//                   Web Push (VAPID) from the server, shown by sw.js even when
//                   the app is closed
//   Android app     no Web Push in a WebView, and no Google services by
//                   choice: the native OrthenaNotify plugin checks
//                   /api/notify/feed in the background (WorkManager, about
//                   every 15 min) and shows a high-priority notification
//   reminders       before each appointment — clients and providers, each
//                   with their own choice of times: scheduled on the device
//                   (Android: LocalNotifications, fires with the app closed;
//                   desktop/web: checked while the app is open, the desktop
//                   app keeps running in the tray)
//   morning summary providers: "today N appointments, the first at …", sent by
//                   the server at the chosen time (reaches every device)

const lang = () => (i18n.language?.startsWith('tr') ? 'tr' : 'en');

/** { title, body } for a notification row, in the app's current language. */
export function notificationText(n, me = useAuthStore.getState().user) {
  const t = i18n.t.bind(i18n);
  const p = n.params || {};
  let kind = n.kind;
  if (kind === 'appt_cancelled') kind = me?.kind === 'provider' ? 'appt_cancelled_by_client' : 'appt_cancelled_by_provider';
  const vars = {
    provider: p.provider_name || '',
    client: p.client_name || '',
    author: p.author_name || '',
    title: p.title || '',
    excerpt: p.excerpt || '',
    when: fmtDateTime(p.start, lang()),
    time: fmtTime(p.start, lang()),
    count: p.count ?? '',
    username: p.username || '',
    amount: p.amount != null ? formatMoney(p.amount, p.currency, lang()) : '',
    reason: p.reason ? t('notif.reason', { reason: p.reason }) : '',
    interpolation: { escapeValue: false },
  };
  if (!i18n.exists(`notif.${kind}.title`)) return { title: t('notif.generic'), body: '' };
  return { title: t(`notif.${kind}.title`, vars), body: t(`notif.${kind}.body`, vars) };
}

export function notificationLink(n) {
  const p = n.params || {};
  if (p.appointment_id) return `/calendar?appointment=${encodeURIComponent(p.appointment_id)}`;
  if (n.kind === 'link_request' || n.kind === 'provider_removed') return '/';
  if (n.kind === 'client_left') return '/clients';
  if (n.kind === 'report_new') return '/settings/admin?tab=reports';
  if (['link_accepted', 'client_activated', 'link_declined'].includes(n.kind) && p.client_id) return `/clients/${p.client_id}`;
  if (['payment_received', 'payplan_created', 'plan_created', 'note_shared'].includes(n.kind)) return '/records';
  if (n.kind === 'daily_summary') return '/calendar';
  if (n.kind === 'client_joined' && p.client_id) return `/clients/${p.client_id}`;
  return '/notifications';
}

// ---- announcing newly arrived notifications -----------------------------------------------

let navigateTo = (url) => {
  window.location.href = url;
};
export const setNavigator = (fn) => {
  navigateTo = fn;
};

export async function announceNew() {
  const after = await getMeta('announced_after', new Date(0).toISOString());
  const fresh = (await db.notifications.toArray())
    .filter((n) => !n.is_deleted && n.kind && !n.read_at && n.created_at > after)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  if (!fresh.length) return;
  const newest = fresh[fresh.length - 1].created_at;
  await setMeta('announced_after', newest);
  // Android: the background check must not show these a second time.
  plugin('OrthenaNotify')?.markSeen({ after: newest }).catch(() => {});
  // A burst (first sync after a long time offline) is summarised, not shown one by one.
  const show = fresh.slice(-3);
  for (const n of show) {
    const { title, body } = notificationText(n);
    const important = n.priority === 'high';
    toast(`${title}${body ? ` — ${body}` : ''}`, {
      kind: important ? 'alert' : 'info',
      duration: important ? 12000 : 6000,
      action: { label: i18n.t('common.open'), run: () => navigateTo(notificationLink(n)) },
    });
    systemNotify(n.id, title, body, important, notificationLink(n));
  }
}

/** A system notification now (when allowed): native on Android, the Notification API elsewhere. */
async function systemNotify(id, title, body, important, url) {
  if (!useSettings.getState().notifications) return;
  const LN = plugin('LocalNotifications');
  if (LN) {
    try {
      await LN.schedule({
        notifications: [{ id: hash32(id), title, body, channelId: important ? 'important' : 'updates', extra: { url } }],
      });
    } catch {
      /* permission not granted */
    }
    return;
  }
  // Desktop app: native notifications (its web view has no Web Push). The app keeps running in the
  // tray when its window is closed, so this is how a cancellation reaches the provider there.
  const N = desktop()?.notification;
  if (N) {
    if (!important && document.visibilityState === 'visible' && document.hasFocus()) return;
    try {
      if (await N.isPermissionGranted()) N.sendNotification({ title, body });
    } catch {
      /* not allowed */
    }
    return;
  }
  // Web: when the page is visible the toast is enough (and Web Push will show it too when hidden).
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  if (document.visibilityState === 'visible' && !important) return;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification(title, { body, tag: id, icon: '/logo.png', badge: '/logo.png', data: { url } });
    else new Notification(title, { body, tag: id, icon: '/logo.png' });
  } catch {
    /* some web views throw */
  }
}

export function hash32(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return Math.abs(h) % 2147483000;
}

// ---- permission + delivery channels -----------------------------------------------------------

export function permissionState() {
  if (isNative()) return 'native';
  if (desktop()?.notification) return 'desktop';
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission; // default | granted | denied
}

function urlB64ToUint8Array(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

async function webPushSubscribe() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return false;
  const { enabled, key } = await api('/api/notify/push/key');
  if (!enabled) return false;
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8Array(key) });
  await api('/api/notify/push/subscribe', { method: 'POST', body: { subscription: sub.toJSON() } });
  return true;
}

async function nativeSetup() {
  const LN = plugin('LocalNotifications');
  if (LN) {
    await LN.createChannel({ id: 'important', name: i18n.t('notif.channelImportant'), importance: 5, visibility: 1, vibration: true }).catch(() => {});
    await LN.createChannel({ id: 'updates', name: i18n.t('notif.channelUpdates'), importance: 3 }).catch(() => {});
    await LN.createChannel({ id: 'reminders', name: i18n.t('notif.channelReminders'), importance: 4 }).catch(() => {});
  }
  const QN = plugin('OrthenaNotify');
  // Firebase delivers this device's notifications: no background check needed.
  if (QN && localStorage.getItem(FCM_OK) === '1') {
    await QN.clear().catch(() => {});
    return;
  }
  if (QN) {
    let token = await getMeta('device_token');
    if (!token) {
      token = (await api('/api/notify/device-token', { method: 'POST' })).token;
      await setMeta('device_token', token);
    }
    await QN.configure({ baseUrl: apiUrl(''), token, after: serverIso() });
    if (!openListener) {
      // A notification shown by the background check was tapped.
      openListener = QN.addListener('open', ({ url }) => url && navigateTo(url));
    }
  }
}
let openListener = null;

// ---- native push (iPhone: Apple; Android: Firebase when the app was built with it) --------------

const FCM_OK = 'orthena_fcm_ok';
let pushListeners = false;

/**
 * Registers the phone with Apple's or Google's push service and tells the
 * server its token, so notifications arrive even when the app is closed.
 * Android apps built without Firebase keep the background check instead.
 */
export async function registerNativePush() {
  const PN = plugin('PushNotifications');
  const me = useAuthStore.getState().user;
  if (!PN || !me || !useSettings.getState().notifications) return;
  const platform = window.Capacitor?.getPlatform?.();
  if (platform === 'android' && !import.meta.env.VITE_FCM) return;
  let perm = await PN.checkPermissions();
  if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') perm = await PN.requestPermissions();
  if (perm.receive !== 'granted') return;
  if (!pushListeners) {
    pushListeners = true;
    PN.addListener('registration', async ({ value }) => {
      const user = useAuthStore.getState().user;
      if (!user) return;
      try {
        const r = await api('/api/notify/push-token', { method: 'POST', body: { token: value, platform, app: appForKind(user.kind) } });
        if (platform === 'android') {
          if (r.delivered) {
            localStorage.setItem(FCM_OK, '1');
            await plugin('OrthenaNotify')?.clear().catch(() => {});
          } else localStorage.removeItem(FCM_OK);
        }
      } catch {
        /* next start tries again */
      }
    });
    PN.addListener('registrationError', () => {});
    // A push notification was tapped.
    PN.addListener('pushNotificationActionPerformed', (e) => {
      const url = e?.notification?.data?.url;
      if (url) navigateTo(url);
    });
  }
  await PN.register();
}

/** Ask for permission (needs a tap) and switch every channel on. Resolves the resulting state. */
export async function enableNotifications() {
  useSettings.getState().update({ notifications: true });
  if (isNative()) {
    const LN = plugin('LocalNotifications');
    const res = LN ? await LN.requestPermissions().catch(() => null) : null;
    await nativeSetup().catch(() => {});
    return res?.display === 'granted' ? 'granted' : 'denied';
  }
  if (desktop()?.notification) return desktopPermission();
  if (typeof Notification === 'undefined') return 'unsupported';
  const perm = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
  if (perm === 'granted') await webPushSubscribe().catch(() => false);
  return perm;
}

/** Desktop app: ask once (macOS asks the user; Windows and Linux allow it by default). */
async function desktopPermission() {
  const N = desktop().notification;
  try {
    if (await N.isPermissionGranted()) return 'granted';
    return (await N.requestPermission()) === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'denied';
  }
}

/** After sign-in: re-establish whatever was already allowed (no prompts on the web). */
export async function startNotifications() {
  if (!useSettings.getState().notifications) return;
  if (isNative()) {
    await nativeSetup().catch(() => {});
    return;
  }
  if (desktop()?.notification) {
    await desktopPermission();
    return;
  }
  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') await webPushSubscribe().catch(() => {});
}

/** Sign-out, or notifications switched off: stop every channel for this device. */
export async function stopNotifications() {
  if (isNative()) {
    await plugin('OrthenaNotify')?.clear().catch(() => {});
    await setMeta('device_token', null).catch(() => {});
    const LN = plugin('LocalNotifications');
    if (LN) {
      const pending = await LN.getPending().catch(() => ({ notifications: [] }));
      if (pending.notifications?.length) await LN.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) }).catch(() => {});
    }
    return;
  }
  if (desktop()) return; // nothing registered elsewhere for the desktop app
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    const sub = await reg?.pushManager?.getSubscription();
    if (sub) {
      await api('/api/notify/push/unsubscribe', { method: 'POST', body: { endpoint: sub.endpoint } }).catch(() => {});
      await sub.unsubscribe();
    }
  } catch {
    /* nothing to undo */
  }
}

// ---- appointment reminders (clients and providers) -------------------------------------------

const FIRED_KEY = 'orthena_reminders_fired';

/** The reminder times (minutes before) this account chose on this device. */
const reminderTimes = (me) => {
  const s = useSettings.getState();
  return (me?.kind === 'provider' ? s.providerReminders : s.reminders) || [];
};

function reminderText(appt, minutes, who) {
  const t = i18n.t.bind(i18n);
  const time = minutes >= 1440 ? fmtDateTime(appt.start, lang()) : fmtTime(appt.start, lang());
  const when = minutes >= 1440 ? t('reminders.tomorrowAt', { time }) : t('reminders.soonAt', { time });
  return { title: t('reminders.title', { title: appt.title || t('appt.defaultTitle') }), body: `${who ? `${who} · ` : ''}${when}` };
}

/**
 * Upcoming scheduled appointments of this account, soonest first, with the
 * other side's name (a client sees the provider, a provider the client).
 */
async function upcoming(me) {
  const provider = me.kind === 'provider';
  const now = new Date().toISOString();
  // A provider has many: the next two weeks (re-planned after every sync). A
  // client's few are all planned, even months ahead.
  const until = new Date(Date.now() + (provider ? 14 : 3660) * 86400000).toISOString();
  const list = (await db.appointments.where('start').between(now, until).toArray())
    .filter((a) => !a.is_deleted && a.status === 'scheduled' && (provider ? a.provider_id === me.id : a.client_id === me.id))
    .sort((a, b) => a.start.localeCompare(b.start));
  if (provider) {
    const clients = new Map((await db.client_profiles.toArray()).map((p) => [p.id, p]));
    return list.map((a) => ({ appt: a, who: clientName(clients.get(a.client_id), '') }));
  }
  const providers = new Map((await db.provider_profiles.toArray()).map((d) => [d.id, d]));
  return list.map((a) => ({ appt: a, who: providerName(providers.get(a.provider_id), '') }));
}

/** Android: (re)schedule system reminders for the next appointments; called after every sync. */
export async function scheduleReminders() {
  const me = useAuthStore.getState().user;
  const LN = plugin('LocalNotifications');
  if (!LN || !me) return;
  const { notifications } = useSettings.getState();
  const reminders = reminderTimes(me);
  const pending = await LN.getPending().catch(() => ({ notifications: [] }));
  const ours = (pending.notifications || []).filter((n) => n.extra?.reminder);
  const wanted = [];
  if (notifications) {
    for (const { appt, who } of await upcoming(me)) {
      for (const minutes of reminders) {
        const at = Date.parse(appt.start) - minutes * 60000;
        if (at <= Date.now() + 30000) continue;
        const { title, body } = reminderText(appt, minutes, who);
        wanted.push({
          id: hash32(`${appt.id}|${minutes}|${appt.start}`),
          title,
          body,
          channelId: 'reminders',
          schedule: { at: new Date(at), allowWhileIdle: true },
          extra: { reminder: true, url: `/calendar?appointment=${appt.id}` },
        });
      }
    }
  }
  const wantedIds = new Set(wanted.map((n) => n.id));
  const stale = ours.filter((n) => !wantedIds.has(n.id));
  if (stale.length) await LN.cancel({ notifications: stale.map((n) => ({ id: n.id })) }).catch(() => {});
  const have = new Set(ours.map((n) => n.id));
  const add = wanted.filter((n) => !have.has(n.id)).slice(0, 60);
  if (add.length) await LN.schedule({ notifications: add }).catch(() => {});
}

/** Web: while the app is open, show reminders as they come due. */
export function startReminderLoop() {
  if (isNative()) return () => {};
  const tick = async () => {
    const me = useAuthStore.getState().user;
    const { notifications } = useSettings.getState();
    const reminders = reminderTimes(me);
    if (!me || !notifications || !reminders.length) return;
    let fired = {};
    try {
      fired = JSON.parse(localStorage.getItem(FIRED_KEY) || '{}');
    } catch {
      /* ignore */
    }
    const now = Date.now();
    for (const { appt, who } of await upcoming(me)) {
      for (const minutes of reminders) {
        const at = Date.parse(appt.start) - minutes * 60000;
        const key = `${appt.id}|${minutes}|${appt.start}`;
        if (at <= now && at > now - 10 * 60000 && !fired[key]) {
          fired[key] = now;
          const { title, body } = reminderText(appt, minutes, who);
          toast(`${title} — ${body}`, { kind: 'info', duration: 10000 });
          systemNotify(key, title, body, false, `/calendar?appointment=${appt.id}`);
        }
      }
    }
    for (const k of Object.keys(fired)) if (fired[k] < now - 3 * 86400000) delete fired[k];
    localStorage.setItem(FIRED_KEY, JSON.stringify(fired));
  };
  const timer = setInterval(() => tick().catch(() => {}), 30000);
  setTimeout(() => tick().catch(() => {}), 3000);
  return () => clearInterval(timer);
}

/** Android: a tapped notification opens its page. */
export function listenForNotificationTaps() {
  const LN = plugin('LocalNotifications');
  if (!LN) return;
  LN.addListener('localNotificationActionPerformed', (e) => {
    const url = e?.notification?.extra?.url;
    if (url) navigateTo(url);
  });
}
