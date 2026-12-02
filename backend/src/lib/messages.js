// Notification texts rendered on the server, for the places where the app's
// own translations aren't running: Web Push and the Android background check.
// In the app itself, notifications are rendered from `kind` + `params` with the
// app's i18n, so they follow the language chosen on that device.

const T = {
  en: {
    appt_created: ['New appointment', '{provider} · {when}'],
    appt_cancelled_by_client: ['Appointment cancelled', '{client} cancelled {when}{reason}'],
    appt_cancelled_by_provider: ['Appointment cancelled', '{provider} cancelled your appointment on {when}{reason}'],
    appt_deleted: ['Appointment removed', '{provider} removed your appointment on {when}'],
    appt_restored: ['Appointment reinstated', '{provider} · {when}'],
    appt_moved: ['Appointment moved', '{provider} · now {when}'],
    appt_note: ['New note on an appointment', '{author}: {excerpt}'],
    note_shared: ['New note', '{provider}: {title}'],
    plan_created: ['New plan', '{provider}: {title}'],
    payplan_created: ['New payment plan', '{provider}: {title}'],
    payment_received: ['Payment recorded', '{amount} · {title}'],
    link_request: ['Someone wants to add you', '{provider} wants to add you as a client'],
    link_accepted: ['Request accepted', '{client} accepted your request'],
    link_declined: ['Request declined', '{client} declined your request'],
    client_activated: ['Client signed in', '{client} activated their account'],
    client_joined: ['New client', '{client} joined through your link'],
    client_left: ['A client disconnected', '{client} is no longer connected to you'],
    provider_removed: ['Connection ended', '{provider} ended your connection'],
    report_new: ['New report', 'Look at it under Administration'],
    daily_summary: ["Today's appointments: {count}", 'The first at {time}'],
    reason: ' — "{reason}"',
  },
  tr: {
    appt_created: ['Yeni randevu', '{provider} · {when}'],
    appt_cancelled_by_client: ['Randevu iptal edildi', '{client}, {when} randevusunu iptal etti{reason}'],
    appt_cancelled_by_provider: ['Randevu iptal edildi', '{provider}, {when} randevunuzu iptal etti{reason}'],
    appt_deleted: ['Randevu kaldırıldı', '{provider}, {when} randevunuzu kaldırdı'],
    appt_restored: ['Randevu yeniden alındı', '{provider} · {when}'],
    appt_moved: ['Randevu değişti', '{provider} · yeni zaman {when}'],
    appt_note: ['Randevuya yeni not', '{author}: {excerpt}'],
    note_shared: ['Yeni not', '{provider}: {title}'],
    plan_created: ['Yeni plan', '{provider}: {title}'],
    payplan_created: ['Yeni ödeme planı', '{provider}: {title}'],
    payment_received: ['Ödeme kaydedildi', '{amount} · {title}'],
    link_request: ['Sizi eklemek isteyen var', '{provider} sizi müşterisi olarak eklemek istiyor'],
    link_accepted: ['İstek kabul edildi', '{client} isteğinizi kabul etti'],
    link_declined: ['İstek reddedildi', '{client} isteğinizi reddetti'],
    client_activated: ['Müşteri giriş yaptı', '{client} hesabını etkinleştirdi'],
    client_joined: ['Yeni müşteri', '{client} bağlantınızla size katıldı'],
    client_left: ['Bir müşteri bağlantıyı kesti', '{client} artık size bağlı değil'],
    provider_removed: ['Bağlantı sona erdi', '{provider} bağlantınızı sona erdirdi'],
    report_new: ['Yeni şikayet', 'Yönetim bölümünden inceleyin'],
    daily_summary: ['Bugün {count} randevu', 'İlki saat {time}'],
    reason: ' — "{reason}"',
  },
};

function fill(template, vars) {
  return template.replace(/\{(\w+)\}/g, (_, k) => (vars[k] == null ? '' : String(vars[k])));
}

function formatWhen(iso, lang, tz) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-GB', {
      timeZone: tz || 'Europe/Istanbul',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso.slice(0, 16).replace('T', ' ');
  }
}

function formatTime(iso, lang, tz) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString(lang === 'tr' ? 'tr-TR' : 'en-GB', { timeZone: tz || 'Europe/Istanbul', hour: '2-digit', minute: '2-digit' });
  } catch {
    return iso.slice(11, 16);
  }
}

function formatMoney(minor, currency, lang) {
  try {
    return new Intl.NumberFormat(lang === 'tr' ? 'tr-TR' : 'en-GB', { style: 'currency', currency: currency || 'TRY', currencyDisplay: 'narrowSymbol' }).format(
      (minor || 0) / 100
    );
  } catch {
    return `${((minor || 0) / 100).toFixed(2)} ${currency || ''}`;
  }
}

/** { title, body, url, important } for one notification row, in the recipient's language. */
function render(notification, { lang = 'tr', tz } = {}) {
  const L = T[lang] || T.en;
  const p = typeof notification.params === 'string' ? safeParse(notification.params) : notification.params || {};
  let key = notification.kind;
  if (key === 'appt_cancelled') key = notification.recipient_id === p.provider_id ? 'appt_cancelled_by_client' : 'appt_cancelled_by_provider';
  const entry = L[key] || [notification.kind, ''];
  const vars = {
    provider: p.provider_name || '',
    client: p.client_name || '',
    author: p.author_name || '',
    title: p.title || '',
    excerpt: p.excerpt || '',
    when: formatWhen(p.start, lang, tz),
    time: formatTime(p.start, lang, tz),
    count: p.count ?? '',
    username: p.username || '',
    amount: p.amount != null ? formatMoney(p.amount, p.currency, lang) : '',
    reason: p.reason ? fill(L.reason, { reason: p.reason }) : '',
  };
  return {
    title: fill(entry[0], vars),
    body: fill(entry[1], vars),
    url: urlFor(notification, p),
    important: notification.priority === 'high',
  };
}

// What goes through Apple's and Google's push services: no names, times or
// texts — those stay on this server and show when the app opens. (Web Push is
// end-to-end encrypted, so it may carry the full text; see webPush.js.)
const GENERIC = {
  tr: { normal: 'Yeni bir bildiriminiz var.', important: 'Önemli bir bildiriminiz var.' },
  en: { normal: 'You have a new update.', important: 'You have an important update.' },
};

/** { title, body, url, important } without any personal data, for APNs / FCM. */
function generic(notification, { lang = 'tr', kind } = {}) {
  const p = typeof notification.params === 'string' ? safeParse(notification.params) : notification.params || {};
  const important = notification.priority === 'high';
  const G = GENERIC[lang] || GENERIC.tr;
  return {
    title: kind === 'provider' ? 'Orthena Pro' : 'Orthena',
    body: important ? G.important : G.normal,
    url: urlFor(notification, p), // random ids only, meaningless outside the app
    important,
  };
}

function urlFor(n, p) {
  if (p.appointment_id) return `/calendar?appointment=${encodeURIComponent(p.appointment_id)}`;
  if (n.kind === 'link_request' || n.kind === 'provider_removed') return '/';
  if (n.kind === 'client_left') return '/clients';
  if (n.kind === 'report_new') return '/settings/admin?tab=reports';
  if (n.kind === 'daily_summary') return '/calendar';
  if (n.kind === 'client_joined' && p.client_id) return `/clients/${p.client_id}`;
  return '/notifications';
}

function safeParse(t) {
  try {
    return JSON.parse(t || '{}');
  } catch {
    return {};
  }
}

module.exports = { render, generic };
