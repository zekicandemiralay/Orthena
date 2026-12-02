import { create } from 'zustand';
import { db, getMeta, setMeta, clearLocalData, clearSynced, SYNC_TABLES } from './db';
import { api, ApiError, AuthError } from './api';
import { learnClock, serverIso } from './clock';
import { apiUrl } from './apiUrl';

// Sync engine. The UI never waits on the network: every change is written to
// the local database and the outbox first (lib/data.js); this module uploads
// the outbox and downloads other devices' and other people's changes.
//
// Triggers: start-up, ~0.5 s after each local edit, a live "change" event from
// the server (SSE — e.g. the client just cancelled), regaining focus, coming
// back online, and a 60 s heartbeat. A failed attempt loses nothing: changes
// stay in the outbox and the next trigger retries.
//
// Merging is per FIELD (see backend/src/sync/engine.js): a pending local edit
// of a field survives a download unless the server has a newer edit of that
// same field.

const online = () => typeof navigator === 'undefined' || navigator.onLine !== false;

export const useSyncStore = create(() => ({
  status: online() ? 'idle' : 'offline', // idle | syncing | offline | error | auth | consent
  lastSync: null,
  error: null,
  live: false, // SSE connected
}));

const hooks = {
  authLost: () => {},
  pulled: () => {},
  rejected: () => {},
  consentRequired: () => {},
  synced: () => {},
};

/**
 * authLost(): session gone; pulled(): after new data arrived; rejected(results): edits the server refused;
 * consentRequired(): a client must accept the (new) KVKK texts first; synced(): after every successful run.
 */
export function setSyncHooks(h) {
  Object.assign(hooks, h);
}

const BATCH = 100;

const normalize = (row) => ({ ...row, fts: row.fts && typeof row.fts === 'object' ? row.fts : {} });

/** Apply the not-yet-confirmed local fields over a server row. */
function overlay(row, fields, fts) {
  if (!Object.keys(fields).length) return row;
  return { ...row, ...fields, fts: { ...row.fts, ...fts } };
}

// ---- push ---------------------------------------------------------------------------

async function pushOutbox() {
  for (;;) {
    const batch = await db.outbox.orderBy('n').limit(BATCH).toArray();
    if (!batch.length) return;

    const sentAt = Date.now();
    const { results, now } = await api('/api/sync/push', {
      method: 'POST',
      body: { mutations: batch.map((m) => ({ table: m.table, id: m.id, fields: m.fields, fts: m.fts })) },
      timeout: 30000,
    });
    learnClock(now, sentAt, Date.now());

    const sent = new Map(batch.map((m) => [m.key, m]));
    const rejected = [];
    await db.transaction('rw', [...SYNC_TABLES.map((t) => db[t]), db.outbox], async () => {
      for (const r of results) {
        const key = `${r.table}:${r.id}`;
        const was = sent.get(key);
        if (!was || r.status === 'error') continue; // server hiccup on this row: retry next time
        const current = await db.outbox.get(key);

        // Fields edited again while this request was in flight stay queued.
        const fields = {};
        const fts = {};
        if (current) {
          for (const [f, ts] of Object.entries(current.fts)) {
            if (ts !== was.fts[f]) {
              fields[f] = current.fields[f];
              fts[f] = ts;
            }
          }
        }
        if (r.status === 'invalid' || r.status === 'forbidden') rejected.push(r);

        if (r.row) await db[r.table].put(overlay(normalize(r.row), fields, fts));
        else if (!Object.keys(fields).length) await db[r.table].delete(r.id); // never existed on the server

        if (Object.keys(fields).length) await db.outbox.put({ ...current, fields, fts });
        else await db.outbox.delete(key);
      }
    });
    if (rejected.length) hooks.rejected(rejected);
    if (batch.length < BATCH) return;
  }
}

// ---- pull ---------------------------------------------------------------------------

async function applyRemote(table, row) {
  const key = `${table}:${row.id}`;
  const pending = await db.outbox.get(key);
  if (!pending) return db[table].put(row);
  const fields = {};
  const fts = {};
  for (const [f, ts] of Object.entries(pending.fts)) {
    const server = row.fts?.[f];
    if (!server || ts > server) {
      fields[f] = pending.fields[f];
      fts[f] = ts;
    }
  }
  if (Object.keys(fields).length) await db.outbox.put({ ...pending, fields, fts });
  else await db.outbox.delete(key);
  return db[table].put(overlay(row, fields, fts));
}

// Rows of a business that go away from a client's device when the connection ends.
const SHARED_BY_PROVIDER = ['venues', 'appointments', 'appointment_notes', 'client_notes', 'plans', 'plan_items', 'payment_plans', 'payments'];

/**
 * A connection this client's side of which has ended: the server stops sending
 * that business's rows, but the copies already here must go too. (The business
 * keeps its own; reconnecting sends everything again.)
 */
async function dropEndedConnections(links) {
  const me = await getMeta('account_id');
  const gone = new Set(links.filter((l) => l.status === 'ended' && l.client_id === me).map((l) => l.provider_id));
  if (!gone.size) return;
  for (const t of SHARED_BY_PROVIDER) {
    const ids = await db[t].filter((r) => gone.has(r.provider_id)).primaryKeys();
    await db[t].bulkDelete(ids);
    await db.outbox.bulkDelete(ids.map((id) => `${t}:${id}`));
  }
  await db.provider_profiles.bulkDelete([...gone]);
}

async function pullChanges() {
  let changed = false;
  for (let guard = 0; guard < 200; guard++) {
    const since = await getMeta('cursor', 0);
    const sentAt = Date.now();
    const data = await api(`/api/sync/pull?since=${since}`, { timeout: 30000 });
    learnClock(data.now, sentAt, Date.now());
    const epoch = await getMeta('epoch');
    if (epoch && data.epoch !== epoch) {
      // The server's database is not the one we synced with (restored from a
      // backup, or reset): start over from its current state.
      await db.transaction('rw', [...SYNC_TABLES.map((t) => db[t]), db.meta], async () => {
        await clearSynced();
        await setMeta('cursor', 0);
        await setMeta('epoch', data.epoch);
      });
      continue;
    }
    await db.transaction('rw', [...SYNC_TABLES.map((t) => db[t]), db.outbox, db.meta], async () => {
      for (const [table, rows] of Object.entries(data.rows)) {
        if (!SYNC_TABLES.includes(table)) continue;
        for (const row of rows) await applyRemote(table, normalize(row));
        if (rows.length) changed = true;
      }
      await dropEndedConnections(data.rows.links || []);
      await setMeta('cursor', data.cursor);
      await setMeta('epoch', data.epoch);
    });
    if (!data.hasMore) break;
  }
  if (changed) hooks.pulled();
}

// ---- public API ---------------------------------------------------------------------

let current = null;
let rerun = false;
let debounceTimer = null;

/** Run a sync. Resolves when the in-flight run (or this one) finishes; calls during a run queue one more pass. */
export function syncNow() {
  if (current) {
    rerun = true;
    return current;
  }
  if (!online()) {
    useSyncStore.setState({ status: 'offline' });
    return Promise.resolve();
  }
  useSyncStore.setState({ status: 'syncing', error: null });
  current = (async () => {
    try {
      await pushOutbox();
      await pullChanges();
      useSyncStore.setState({ status: 'idle', lastSync: new Date(), error: null });
      hooks.synced();
    } catch (e) {
      if (e instanceof ApiError && e.code === 'consent_required') {
        useSyncStore.setState({ status: 'consent', error: null });
        hooks.consentRequired();
      } else if (e instanceof AuthError) {
        useSyncStore.setState({ status: 'auth', error: e.message });
        hooks.authLost();
      } else {
        useSyncStore.setState({ status: online() ? 'error' : 'offline', error: e.message });
      }
    } finally {
      current = null;
      if (rerun) {
        rerun = false;
        setTimeout(syncNow, 0);
      }
    }
  })();
  return current;
}

/** Called after every local write: bursts of edits go up in one request. */
export function requestSync() {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(syncNow, 500);
}

// ---- live events (SSE) ----------------------------------------------------------------

function startEvents() {
  if (typeof EventSource === 'undefined') return () => {};
  let es = null;
  let stopped = false;
  const open = () => {
    if (stopped || !online()) return;
    es = new EventSource(apiUrl('/api/notify/events'), { withCredentials: true });
    es.addEventListener('hello', () => {
      useSyncStore.setState({ live: true });
      syncNow(); // catch up on anything missed while disconnected
    });
    es.addEventListener('change', () => syncNow());
    es.addEventListener('signout', () => hooks.authLost());
    es.onerror = () => useSyncStore.setState({ live: false });
  };
  open();
  // EventSource retries by itself after a dropped connection, but gives up for
  // good after an HTTP error (e.g. the server was restarting): reopen it.
  const watchdog = setInterval(() => {
    if (!es || es.readyState === 2) open();
  }, 20000);
  // A page kept in the back/forward cache would otherwise keep its stream
  // open; over HTTP/1.1 a browser allows only 6 connections per server, so a
  // few of those would leave the app unable to load anything.
  const onHide = () => {
    es?.close();
    es = null;
    useSyncStore.setState({ live: false });
  };
  const onShow = () => {
    if (!es) open();
  };
  window.addEventListener('pagehide', onHide);
  window.addEventListener('pageshow', onShow);
  return () => {
    stopped = true;
    clearInterval(watchdog);
    window.removeEventListener('pagehide', onHide);
    window.removeEventListener('pageshow', onShow);
    es?.close();
    useSyncStore.setState({ live: false });
  };
}

export function startSyncLoop() {
  const onOnline = () => syncNow();
  const onOffline = () => useSyncStore.setState({ status: 'offline', live: false });
  const onVisible = () => document.visibilityState === 'visible' && syncNow();
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  document.addEventListener('visibilitychange', onVisible);
  const interval = setInterval(syncNow, 60000);
  const stopEvents = startEvents();
  syncNow();
  return () => {
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
    document.removeEventListener('visibilitychange', onVisible);
    clearInterval(interval);
    clearTimeout(debounceTimer);
    stopEvents();
  };
}

/** Local data belongs to one account: wipe it when a different account signs in here. */
export async function adoptAccount(accountId) {
  const owner = await getMeta('account_id');
  if (owner && owner !== accountId) await clearLocalData();
  if (owner !== accountId) {
    await setMeta('account_id', accountId);
    // Don't pop up every old notification on a device's first sync.
    await setMeta('announced_after', serverIso());
  }
}

/** For tests: the engine's two halves. */
export const _internal = { pushOutbox, pullChanges };
