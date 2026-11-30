import { useEffect, useState } from 'react';
import { startOfDay } from 'date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import { providerName, clientName } from './people';
import useAuthStore from '../store/authStore';

// Live views of the local database: components re-render whenever the rows
// they read change — after a local edit or after a sync brought news.

const live = (r) => r && !r.is_deleted;
const EMPTY = [];
const EMPTY_MAP = new Map();

export const useMe = () => useAuthStore((s) => s.user);

/**
 * Midnight today — and a new value once the day changes. The desktop app
 * stays open in the tray for days; a value computed once would keep showing
 * yesterday's "today".
 */
export function useToday() {
  const [today, setToday] = useState(() => startOfDay(new Date()));
  useEffect(() => {
    const check = () =>
      setToday((cur) => {
        const d = startOfDay(new Date());
        return d.getTime() === cur.getTime() ? cur : d;
      });
    // Timers sleep with the computer: also check when the app is shown again.
    const timer = setInterval(check, 60000);
    const onVisible = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', check);
    };
  }, []);
  return today;
}

/** Every profile and venue this device knows, by id — for showing names next to appointments etc. */
export function useDirectory() {
  return useLiveQuery(
    async () => {
      const [providers, clients, venues, links] = await Promise.all([
        db.provider_profiles.toArray(),
        db.client_profiles.toArray(),
        db.venues.toArray(),
        db.links.toArray(),
      ]);
      const linkByClient = new Map(links.filter(live).map((l) => [l.client_id, l]));
      return {
        providers: new Map(providers.map((d) => [d.id, d])),
        clients: new Map(clients.map((p) => [p.id, p])),
        venues: new Map(venues.map((c) => [c.id, c])),
        providerName: (id) => providerName(providers.find((d) => d.id === id), '—'),
        clientName: (id) => clientName(clients.find((p) => p.id === id), linkByClient.get(id)?.client_username || '—'),
      };
    },
    [],
    { providers: EMPTY_MAP, clients: EMPTY_MAP, venues: EMPTY_MAP, providerName: () => '', clientName: () => '' }
  );
}

// ---- provider side ------------------------------------------------------------------------

/** The provider's clients: [{ link, profile, name }] (all link states), sorted by name. */
export function useClients() {
  const me = useMe();
  return useLiveQuery(
    async () => {
      if (!me) return [];
      const links = (await db.links.where('provider_id').equals(me.id).toArray()).filter(live);
      const profiles = await db.client_profiles.bulkGet(links.map((l) => l.client_id));
      return links
        .map((link, i) => {
          const profile = live(profiles[i]) ? profiles[i] : null;
          return { link, profile, name: clientName(profile, link.client_username) };
        })
        .sort((a, b) => a.name.localeCompare(b.name, 'tr'));
    },
    [me?.id],
    EMPTY
  );
}

export function useClient(clientId) {
  const me = useMe();
  return useLiveQuery(
    async () => {
      if (!me || !clientId) return null;
      const link = (await db.links.where('client_id').equals(clientId).toArray()).find((l) => live(l) && l.provider_id === me.id);
      const profile = await db.client_profiles.get(clientId);
      return { link: link || null, profile: live(profile) ? profile : null, name: clientName(profile, link?.client_username || '') };
    },
    [me?.id, clientId],
    undefined
  );
}

/**
 * The provider's own appointment titles, most used first (recent use breaks
 * ties), for one-tap picking in the booking form. Every business builds its
 * own list just by using the app: there are no preset types.
 */
export function useRecentTitles(providerId, limit = 8) {
  return useLiveQuery(
    async () => {
      if (!providerId) return [];
      const list = await db.appointments.where('provider_id').equals(providerId).toArray();
      const seen = new Map(); // lower-case title -> { title, count, last }
      for (const a of list) {
        const title = (a.title || '').trim();
        if (!live(a) || !title) continue;
        const key = title.toLocaleLowerCase('tr');
        const e = seen.get(key) || { title, count: 0, last: '' };
        e.count += 1;
        if ((a.start || '') > e.last) {
          e.last = a.start || '';
          e.title = title; // the latest spelling
        }
        seen.set(key, e);
      }
      return [...seen.values()]
        .sort((x, y) => y.count - x.count || y.last.localeCompare(x.last))
        .slice(0, limit)
        .map((e) => e.title);
    },
    [providerId, limit],
    EMPTY
  );
}

export function useVenues(providerId) {
  return useLiveQuery(
    async () => {
      if (!providerId) return [];
      const list = (await db.venues.where('provider_id').equals(providerId).toArray()).filter(live);
      return list.sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'tr'));
    },
    [providerId],
    EMPTY
  );
}

// ---- client side ---------------------------------------------------------------------

/** The client's providers: [{ link, profile, name, venue }] for active links; requests separately. */
export function useMyProviders() {
  const me = useMe();
  return useLiveQuery(
    async () => {
      if (!me) return { providers: [], requests: [] };
      const links = (await db.links.where('client_id').equals(me.id).toArray()).filter(live);
      const profiles = await db.provider_profiles.bulkGet(links.map((l) => l.provider_id));
      const venues = await db.venues.bulkGet(links.map((l) => l.venue_id || '-'));
      const rows = links.map((link, i) => ({
        link,
        profile: profiles[i] || null,
        name: providerName(profiles[i], '—'),
        venue: live(venues[i]) ? venues[i] : null,
      }));
      return {
        providers: rows.filter((r) => r.link.status === 'active').sort((a, b) => a.link.created_at.localeCompare(b.link.created_at)),
        requests: rows.filter((r) => r.link.status === 'pending'),
      };
    },
    [me?.id],
    { providers: EMPTY, requests: EMPTY }
  );
}

// ---- appointments --------------------------------------------------------------------------

/**
 * Appointments starting in [from, to) (Dates), not deleted, cancelled included.
 * Optional filters: clientId, providerId.
 */
export function useAppointments(from, to, { clientId, providerId } = {}) {
  const fromIso = from?.toISOString();
  const toIso = to?.toISOString();
  return useLiveQuery(
    async () => {
      if (!fromIso || !toIso) return [];
      const list = await db.appointments.where('start').between(fromIso, toIso, true, false).toArray();
      return list
        .filter((a) => live(a) && a.start && (!clientId || a.client_id === clientId) && (!providerId || a.provider_id === providerId))
        .sort((a, b) => a.start.localeCompare(b.start));
    },
    [fromIso, toIso, clientId, providerId],
    EMPTY
  );
}

/** All appointments of one client (newest first), optionally with one provider. */
export function useClientAppointments(clientId, providerId) {
  return useLiveQuery(
    async () => {
      if (!clientId) return [];
      const list = await db.appointments.where('client_id').equals(clientId).toArray();
      return list.filter((a) => live(a) && (!providerId || a.provider_id === providerId)).sort((a, b) => b.start.localeCompare(a.start));
    },
    [clientId, providerId],
    EMPTY
  );
}

export function useAppointment(id) {
  return useLiveQuery(async () => (id ? (await db.appointments.get(id)) || null : null), [id], undefined);
}

export function useAppointmentNotes(appointmentId) {
  return useLiveQuery(
    async () => {
      if (!appointmentId) return [];
      const list = await db.appointment_notes.where('appointment_id').equals(appointmentId).toArray();
      return list.filter(live).sort((a, b) => a.created_at.localeCompare(b.created_at));
    },
    [appointmentId],
    EMPTY
  );
}

/** Note counts per appointment id, for the little badges on appointment cards. */
export function useNoteCounts() {
  return useLiveQuery(
    async () => {
      const m = new Map();
      for (const n of await db.appointment_notes.toArray()) if (live(n)) m.set(n.appointment_id, (m.get(n.appointment_id) || 0) + 1);
      return m;
    },
    [],
    EMPTY_MAP
  );
}

// ---- records ----------------------------------------------------------------------------

function byClient(table, clientId, providerId, sort) {
  return async () => {
    if (!clientId) return [];
    const list = await db[table].where('client_id').equals(clientId).toArray();
    return list.filter((r) => live(r) && (!providerId || r.provider_id === providerId)).sort(sort);
  };
}

export function useClientNotes(clientId, providerId) {
  return useLiveQuery(
    byClient('client_notes', clientId, providerId, (a, b) => b.pinned - a.pinned || (b.note_date || b.created_at).localeCompare(a.note_date || a.created_at)),
    [clientId, providerId],
    EMPTY
  );
}

/** Plans with their items: [{ plan, items }] */
export function usePlans(clientId, providerId) {
  return useLiveQuery(
    async () => {
      const plans = await byClient('plans', clientId, providerId, (a, b) => b.created_at.localeCompare(a.created_at))();
      const out = [];
      for (const plan of plans) {
        const items = (await db.plan_items.where('plan_id').equals(plan.id).toArray())
          .filter(live)
          .sort((a, b) => a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at));
        out.push({ plan, items });
      }
      return out;
    },
    [clientId, providerId],
    EMPTY
  );
}

/** Payment plans with their payments: [{ plan, payments }] */
export function usePaymentPlans(clientId, providerId) {
  return useLiveQuery(
    async () => {
      const plans = await byClient('payment_plans', clientId, providerId, (a, b) => b.created_at.localeCompare(a.created_at))();
      const out = [];
      for (const plan of plans) {
        const payments = (await db.payments.where('plan_id').equals(plan.id).toArray()).filter(live);
        out.push({ plan, payments });
      }
      return out;
    },
    [clientId, providerId],
    EMPTY
  );
}

/** Every unpaid payment this device knows (provider: all clients; client: own), for overviews. */
export function useOpenPayments() {
  return useLiveQuery(
    async () => {
      const [plans, payments] = await Promise.all([db.payment_plans.toArray(), db.payments.toArray()]);
      const planById = new Map(plans.filter((p) => live(p) && p.status !== 'cancelled').map((p) => [p.id, p]));
      return payments
        .filter((p) => live(p) && p.status !== 'paid' && planById.has(p.plan_id))
        .map((p) => ({ ...p, plan: planById.get(p.plan_id) }))
        .sort((a, b) => (a.due_date || '').localeCompare(b.due_date || ''));
    },
    [],
    EMPTY
  );
}

// ---- notifications ------------------------------------------------------------------------

export function useNotifications() {
  return useLiveQuery(
    async () => (await db.notifications.toArray()).filter((n) => live(n) && n.kind).sort((a, b) => b.created_at.localeCompare(a.created_at)),
    [],
    EMPTY
  );
}

export function useUnreadCount() {
  return useLiveQuery(async () => (await db.notifications.toArray()).filter((n) => live(n) && n.kind && !n.read_at).length, [], 0);
}

export function useOutboxCount() {
  return useLiveQuery(() => db.outbox.count(), [], 0);
}
