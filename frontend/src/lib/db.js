import Dexie from 'dexie';

// The device's local, offline copy of everything this account may see. The UI
// only ever reads and writes THIS database; lib/sync.js mirrors it with the
// server whenever there is a connection.
//
//   <synced tables>  copies of the server rows, including tombstones
//                    (is_deleted = 1), with fts = per-field edit times
//   outbox           one pending mutation per row ('table:id'): the fields
//                    changed here and not yet confirmed by the server, each
//                    with its edit time; n keeps creation order (parents
//                    before children)
//   meta             sync cursor, server epoch, owning account, ...
//   weather          cached forecasts (not synced), so weather shows offline

export const SYNC_TABLES = [
  'provider_profiles',
  'client_profiles',
  'links',
  'venues',
  'appointments',
  'appointment_notes',
  'client_notes',
  'plans',
  'plan_items',
  'payment_plans',
  'payments',
  'notifications',
];

/** Columns a row is created with that can never change afterwards. */
export const SCOPE = {
  venues: ['provider_id'],
  appointments: ['provider_id', 'client_id'],
  appointment_notes: ['appointment_id', 'provider_id', 'client_id', 'author_id'],
  client_notes: ['provider_id', 'client_id'],
  plans: ['provider_id', 'client_id'],
  plan_items: ['plan_id', 'provider_id', 'client_id'],
  payment_plans: ['provider_id', 'client_id'],
  payments: ['plan_id', 'provider_id', 'client_id'],
};

export const db = new Dexie('orthena');

db.version(1).stores({
  provider_profiles: 'id',
  client_profiles: 'id',
  links: 'id, provider_id, client_id',
  venues: 'id, provider_id',
  appointments: 'id, provider_id, client_id, start',
  appointment_notes: 'id, appointment_id',
  client_notes: 'id, client_id, provider_id',
  plans: 'id, client_id, provider_id',
  plan_items: 'id, plan_id',
  payment_plans: 'id, client_id, provider_id',
  payments: 'id, plan_id, client_id',
  notifications: 'id, created_at',
  outbox: 'key, n',
  meta: 'key',
  weather: 'key',
});

export async function getMeta(key, fallback = null) {
  const row = await db.meta.get(key);
  return row ? row.value : fallback;
}

export function setMeta(key, value) {
  return db.meta.put({ key, value });
}

export async function clearSynced() {
  await Promise.all(SYNC_TABLES.map((t) => db[t].clear()));
}

export async function clearLocalData() {
  await Promise.all([...SYNC_TABLES.map((t) => db[t].clear()), db.outbox.clear(), db.meta.clear()]);
}
