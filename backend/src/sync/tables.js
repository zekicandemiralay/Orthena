// The synced tables and WHO may see / change WHAT.
//
// Every table has, besides the columns below:
//   id, seq (server sync cursor), fts (per-field client timestamps, JSON),
//   is_deleted (tombstone), created_at
//
//   scope    columns fixed when the row is created (who it belongs to)
//   server   columns only the server sets (sent to clients, never accepted)
//   fields   columns clients may write, subject to writable()
//
// Hooks (all receive the open database):
//   pull(user)                  -> [sqlWhere, params]  rows this user receives
//   redact(user, row)           -> true: send as a bare tombstone instead (the
//                                  user's relation to the row exists, but they
//                                  must not see it right now, e.g. a private note)
//   create(db, user, data)      -> { scope, server } | { status } | null (forbidden)
//   writable(db, user, row)     -> field names this user may change, or null
//   deletable(user, row)        -> may this user set is_deleted
//   validate(db, user, before, after, tsOf) -> false rejects the mutation
//   beforeSave(user, before, after, now)    -> server-derived columns
//   afterWrite(ctx, before, after)          -> notifications, touching related rows
//   audience(db, row)           -> account ids whose devices should re-sync

const { F } = require('./fields');
const { providerName, clientName } = require('../lib/names');

const ACTIVE_PROVIDERS_OF = "SELECT provider_id FROM links WHERE client_id = ? AND status = 'active' AND is_deleted = 0";
const ACTIVE_CLIENTS_OF = "SELECT client_id FROM links WHERE provider_id = ? AND status = 'active' AND is_deleted = 0";
const ACTIVE_OR_REMOVED_CLIENTS_OF = "SELECT client_id FROM links WHERE provider_id = ? AND status IN ('active','removed') AND is_deleted = 0";
const LINKED_CLIENTS_OF = "SELECT client_id FROM links WHERE provider_id = ? AND status IN ('pending','active') AND is_deleted = 0";

const isProvider = (u) => u.kind === 'provider';
const isClient = (u) => u.kind === 'client';

function activeLink(db, providerId, clientId) {
  return db
    .prepare("SELECT * FROM links WHERE provider_id = ? AND client_id = ? AND status = 'active' AND is_deleted = 0")
    .get(providerId, clientId);
}

const hasSignedIn = (db, accountId) => !!db.prepare('SELECT activated_at FROM accounts WHERE id = ?').get(accountId)?.activated_at;

const ids = (rows, col) => rows.map((r) => r[col]);
const activeClientsOf = (db, providerId) => ids(db.prepare(ACTIVE_CLIENTS_OF).all(providerId), 'client_id');
const activeProvidersOf = (db, clientId) => ids(db.prepare(ACTIVE_PROVIDERS_OF).all(clientId), 'provider_id');
const linkedClientsOf = (db, providerId) => ids(db.prepare(LINKED_CLIENTS_OF).all(providerId), 'client_id');

/** Rows owned by one provider about one client: the provider sees all; the client sees them while linked. */
function providerClientPull(user) {
  if (isProvider(user)) return ['provider_id = ?', [user.id]];
  return [`client_id = ? AND provider_id IN (${ACTIVE_PROVIDERS_OF})`, [user.id, user.id]];
}

/** A provider creating a row about one of their clients. */
function providerCreatesForClient(db, user, data) {
  if (!isProvider(user) || typeof data.client_id !== 'string') return null;
  if (!activeLink(db, user.id, data.client_id)) return null;
  return { scope: { provider_id: user.id, client_id: data.client_id } };
}

const ownerProvider = (user, row) => isProvider(user) && row.provider_id === user.id;
const pair = (_db, row) => [row.provider_id, row.client_id];

function venueOk(db, providerId, venueId) {
  if (!venueId) return true;
  const c = db.prepare('SELECT provider_id FROM venues WHERE id = ?').get(venueId);
  return !!c && c.provider_id === providerId;
}

const CURRENCIES = ['TRY', 'EUR', 'USD', 'GBP'];

const TABLES = {
  // ---------------------------------------------------------------------------
  provider_profiles: {
    scope: {},
    server: {},
    fields: {
      first_name: F.text(80),
      last_name: F.text(80),
      business_name: F.text(120),
      profession: F.text(120),
      phone: F.text(40),
      email: F.text(120),
      bio: F.text(2000),
      photo: F.image(),
      currency: F.oneOf(CURRENCIES, 'TRY'),
      completed_at: F.iso(), // the first-run setup (profile + first location) was done
    },
    pull: (user) =>
      isProvider(user)
        ? ['id = ?', [user.id]]
        : ["id IN (SELECT provider_id FROM links WHERE client_id = ? AND status IN ('pending','active') AND is_deleted = 0)", [user.id]],
    create: (_db, user, _data, id) => (isProvider(user) && id === user.id ? { scope: {} } : null),
    writable: (_db, user, row) => (row.id === user.id ? Object.keys(TABLES.provider_profiles.fields) : null),
    audience: (db, row) => [row.id, ...linkedClientsOf(db, row.id)],
  },

  // ---------------------------------------------------------------------------
  client_profiles: {
    scope: {},
    server: {},
    fields: {
      first_name: F.text(80),
      last_name: F.text(80),
      phone: F.text(40),
      email: F.text(120),
      address: F.text(300),
      city: F.text(80),
      photo: F.image(),
      completed_at: F.iso(),
    },
    // A removed client (they deleted their account) still reaches the provider:
    // as a bare tombstone, so the provider's devices drop the profile too.
    pull: (user) => (isClient(user) ? ['id = ?', [user.id]] : [`id IN (${ACTIVE_OR_REMOVED_CLIENTS_OF})`, [user.id]]),
    // Created by the server together with the account.
    create: () => null,
    // A business fills in the details of a client it adds. Once that person has
    // signed in, the details are theirs: only they (and administrators) change
    // them — one business must not rewrite what others see.
    writable: (db, user, row) => {
      if (row.id === user.id) return Object.keys(TABLES.client_profiles.fields);
      if (isProvider(user) && activeLink(db, user.id, row.id) && (user.is_admin || !hasSignedIn(db, row.id))) {
        return Object.keys(TABLES.client_profiles.fields);
      }
      return null;
    },
    audience: (db, row) => [row.id, ...activeProvidersOf(db, row.id)],
  },

  // ---------------------------------------------------------------------------
  // Provider <-> client relation. Created and accepted through the API
  // (routes/provider.js, routes/client.js), never through sync.
  links: {
    scope: { provider_id: F.ref(), client_id: F.ref() },
    server: {
      // removed: the client deleted their account (the provider keeps the history)
      // ended: one side ended the connection (routes/safety.js); the provider keeps the history
      status: F.oneOf(['pending', 'active', 'declined', 'withdrawn', 'removed', 'ended'], 'pending'),
      ended_by: F.oneOf(['', 'provider', 'client'], ''),
      blocked_by: F.oneOf(['', 'provider', 'client'], ''), // who may not be reconnected by the other side
      client_username: F.text(64),
      client_activated: F.bool(0),
      created_by_provider: F.bool(0),
      via_link: F.bool(0), // the client joined through the provider's link / QR
      requested_at: F.iso(),
      responded_at: F.iso(),
    },
    fields: {
      venue_id: F.ref(),
      provider_archived: F.bool(0),
    },
    pull: (user) => (isProvider(user) ? ['provider_id = ?', [user.id]] : ['client_id = ?', [user.id]]),
    redact: (user, row) => isClient(user) && (row.status === 'declined' || row.status === 'withdrawn'),
    create: () => null,
    writable: (_db, user, row) => {
      if (isProvider(user) && row.provider_id === user.id) return ['venue_id', 'provider_archived'];
      if (isClient(user) && row.client_id === user.id && row.status === 'active') return ['venue_id'];
      return null;
    },
    validate: (db, _user, _before, after) => venueOk(db, after.provider_id, after.venue_id),
    audience: pair,
  },

  // ---------------------------------------------------------------------------
  venues: {
    scope: { provider_id: F.ref() },
    server: {},
    fields: {
      name: F.text(120),
      address: F.text(300),
      phone: F.text(40),
      color: F.color(),
      sort_order: F.int(0, 10000, 0),
    },
    pull: (user) => (isProvider(user) ? ['provider_id = ?', [user.id]] : [`provider_id IN (${ACTIVE_PROVIDERS_OF})`, [user.id]]),
    create: (_db, user) => (isProvider(user) ? { scope: { provider_id: user.id } } : null),
    writable: (_db, user, row) => (ownerProvider(user, row) ? Object.keys(TABLES.venues.fields) : null),
    deletable: ownerProvider,
    validate: (_db, _user, _before, after) => after.is_deleted === 1 || after.name.trim() !== '',
    audience: (db, row) => [row.provider_id, ...activeClientsOf(db, row.provider_id)],
  },

  // ---------------------------------------------------------------------------
  appointments: {
    scope: { provider_id: F.ref(), client_id: F.ref() },
    server: {
      cancelled_by: F.oneOf(['', 'provider', 'client'], ''),
      cancelled_at: F.iso(),
    },
    fields: {
      venue_id: F.ref(),
      start: F.iso(),
      end: F.iso(),
      title: F.text(200),
      description: F.text(4000),
      status: F.oneOf(['scheduled', 'cancelled', 'completed', 'no_show'], 'scheduled'),
      cancel_reason: F.text(1000),
      color: F.color(),
    },
    pull: providerClientPull,
    create: providerCreatesForClient,
    writable: (db, user, row) => {
      if (ownerProvider(user, row)) return Object.keys(TABLES.appointments.fields);
      if (isClient(user) && row.client_id === user.id && activeLink(db, row.provider_id, user.id)) return ['status', 'cancel_reason'];
      return null;
    },
    deletable: ownerProvider,
    validate: (db, user, before, after, tsOf) => {
      if (after.is_deleted) return true;
      const start = Date.parse(after.start);
      const end = Date.parse(after.end);
      if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > 24 * 3600 * 1000) return false;
      if (!venueOk(db, after.provider_id, after.venue_id)) return false;
      if (isClient(user) && before && before.status !== after.status) {
        // A client may only cancel a scheduled appointment, and only before it
        // starts — judged by WHEN they pressed cancel, so a cancel made offline
        // still counts once it reaches the server.
        if (before.status !== 'scheduled' || after.status !== 'cancelled') return false;
        if (Date.parse(tsOf('status')) >= start) return false;
      }
      return true;
    },
    beforeSave: (user, before, after, now) => {
      const wasCancelled = before?.status === 'cancelled';
      if (after.status === 'cancelled' && !wasCancelled) {
        after.cancelled_by = user.kind;
        after.cancelled_at = new Date(now).toISOString();
      } else if (after.status !== 'cancelled' && wasCancelled) {
        after.cancelled_by = '';
        after.cancelled_at = '';
      }
    },
    afterWrite: (ctx, before, after) => {
      const { db } = ctx;
      const params = () => ({
        appointment_id: after.id,
        provider_id: after.provider_id,
        client_id: after.client_id,
        provider_name: providerName(db, after.provider_id),
        client_name: clientName(db, after.client_id),
        start: after.start,
        end: after.end,
        title: after.title,
        reason: after.cancel_reason,
        venue_name: after.venue_id ? db.prepare('SELECT name FROM venues WHERE id = ?').get(after.venue_id)?.name || '' : '',
      });
      if (!before) {
        if (!after.is_deleted && after.status === 'scheduled') ctx.notify(after.client_id, 'appt_created', params());
        return;
      }
      if (!before.is_deleted && after.is_deleted) {
        if (before.status === 'scheduled' && Date.parse(before.start) > ctx.now) ctx.notify(after.client_id, 'appt_deleted', params(), 'high');
        return;
      }
      if (after.is_deleted) return;
      if (before.status !== 'cancelled' && after.status === 'cancelled') {
        if (after.cancelled_by === 'client') ctx.notify(after.provider_id, 'appt_cancelled', params(), 'high');
        else ctx.notify(after.client_id, 'appt_cancelled', params(), 'high');
        return;
      }
      if (before.status === 'cancelled' && after.status === 'scheduled') {
        ctx.notify(after.client_id, 'appt_restored', params());
        return;
      }
      if (after.status === 'scheduled' && (before.start !== after.start || before.end !== after.end)) {
        ctx.notify(after.client_id, 'appt_moved', { ...params(), old_start: before.start });
      }
    },
    audience: pair,
  },

  // ---------------------------------------------------------------------------
  // Notes both sides add to one appointment. A provider's note can be private.
  appointment_notes: {
    scope: { appointment_id: F.ref(), provider_id: F.ref(), client_id: F.ref(), author_id: F.ref() },
    server: { author_kind: F.oneOf(['provider', 'client'], 'provider') },
    fields: {
      body: F.text(4000),
      private: F.bool(0),
    },
    pull: providerClientPull,
    redact: (user, row) => isClient(user) && row.private === 1 && row.author_id !== user.id,
    create: (db, user, data) => {
      if (typeof data.appointment_id !== 'string') return null;
      const appt = db.prepare('SELECT * FROM appointments WHERE id = ? AND is_deleted = 0').get(data.appointment_id);
      if (!appt) return { status: 'invalid' };
      if (isProvider(user) && appt.provider_id !== user.id) return null;
      if (isClient(user) && (appt.client_id !== user.id || !activeLink(db, appt.provider_id, user.id))) return null;
      return {
        scope: { appointment_id: appt.id, provider_id: appt.provider_id, client_id: appt.client_id, author_id: user.id },
        server: { author_kind: user.kind },
      };
    },
    writable: (_db, user, row) => (row.author_id === user.id ? (isProvider(user) ? ['body', 'private'] : ['body']) : null),
    deletable: (user, row) => row.author_id === user.id,
    validate: (_db, _user, _before, after) => after.is_deleted === 1 || after.body.trim() !== '',
    afterWrite: (ctx, before, after) => {
      if (before || after.private || after.is_deleted) return;
      const { db } = ctx;
      const appt = db.prepare('SELECT start, title FROM appointments WHERE id = ?').get(after.appointment_id);
      const toProvider = after.author_kind === 'client';
      ctx.notify(toProvider ? after.provider_id : after.client_id, 'appt_note', {
        appointment_id: after.appointment_id,
        provider_id: after.provider_id,
        client_id: after.client_id,
        author_name: toProvider ? clientName(db, after.client_id) : providerName(db, after.provider_id),
        start: appt?.start || '',
        title: appt?.title || '',
        excerpt: after.body.slice(0, 140),
      });
    },
    audience: pair,
  },

  // ---------------------------------------------------------------------------
  // The provider's client notes about a client; private unless shared.
  client_notes: {
    scope: { provider_id: F.ref(), client_id: F.ref() },
    server: {},
    fields: {
      title: F.text(200),
      body: F.text(20000),
      note_date: F.date(),
      shared: F.bool(0),
      pinned: F.bool(0),
      appointment_id: F.ref(),
    },
    pull: providerClientPull,
    redact: (user, row) => isClient(user) && row.shared !== 1,
    create: providerCreatesForClient,
    writable: (_db, user, row) => (ownerProvider(user, row) ? Object.keys(TABLES.client_notes.fields) : null),
    deletable: ownerProvider,
    afterWrite: (ctx, before, after) => {
      if (after.is_deleted || after.shared !== 1 || (before && before.shared === 1)) return;
      ctx.notify(after.client_id, 'note_shared', {
        provider_id: after.provider_id,
        client_id: after.client_id,
        provider_name: providerName(ctx.db, after.provider_id),
        // A note without a title is announced by its first words.
        title: after.title || after.body.replace(/\s+/g, ' ').trim().slice(0, 80),
      });
    },
    audience: pair,
  },

  // ---------------------------------------------------------------------------
  plans: {
    scope: { provider_id: F.ref(), client_id: F.ref() },
    server: {},
    fields: {
      title: F.text(200),
      description: F.text(4000),
      status: F.oneOf(['planned', 'in_progress', 'completed', 'cancelled'], 'planned'),
      start_date: F.date(),
      end_date: F.date(),
      shared: F.bool(1),
    },
    pull: providerClientPull,
    redact: (user, row) => isClient(user) && row.shared !== 1,
    create: providerCreatesForClient,
    writable: (_db, user, row) => (ownerProvider(user, row) ? Object.keys(TABLES.plans.fields) : null),
    deletable: ownerProvider,
    validate: (_db, _user, _before, after) => after.is_deleted === 1 || after.title.trim() !== '',
    afterWrite: (ctx, before, after) => {
      // Items carry a copy of the plan's sharing, so the client's devices
      // learn about a change of it through the items too.
      if (before && before.shared !== after.shared) {
        ctx.touch('plan_items', 'plan_id = ?', [after.id], { plan_shared: after.shared });
      }
      if (!before && after.shared === 1 && !after.is_deleted) {
        ctx.notify(after.client_id, 'plan_created', {
          provider_id: after.provider_id,
          client_id: after.client_id,
          provider_name: providerName(ctx.db, after.provider_id),
          title: after.title,
        });
      }
    },
    audience: pair,
  },

  // ---------------------------------------------------------------------------
  plan_items: {
    scope: { plan_id: F.ref(), provider_id: F.ref(), client_id: F.ref() },
    server: { plan_shared: F.bool(1) },
    fields: {
      title: F.text(200),
      detail: F.text(2000),
      status: F.oneOf(['planned', 'done', 'cancelled'], 'planned'),
      done_date: F.date(),
      sort_order: F.int(0, 100000, 0),
    },
    pull: providerClientPull,
    redact: (user, row) => isClient(user) && row.plan_shared !== 1,
    create: (db, user, data) => {
      if (!isProvider(user) || typeof data.plan_id !== 'string') return null;
      const plan = db.prepare('SELECT * FROM plans WHERE id = ? AND is_deleted = 0').get(data.plan_id);
      if (!plan) return { status: 'invalid' };
      if (plan.provider_id !== user.id) return null;
      return { scope: { plan_id: plan.id, provider_id: plan.provider_id, client_id: plan.client_id }, server: { plan_shared: plan.shared } };
    },
    writable: (_db, user, row) => (ownerProvider(user, row) ? Object.keys(TABLES.plan_items.fields) : null),
    deletable: ownerProvider,
    validate: (_db, _user, _before, after) => after.is_deleted === 1 || after.title.trim() !== '',
    audience: pair,
  },

  // ---------------------------------------------------------------------------
  payment_plans: {
    scope: { provider_id: F.ref(), client_id: F.ref() },
    server: {},
    fields: {
      title: F.text(200),
      for_plan_id: F.ref(), // the plan (course, programme…) this payment plan belongs to
      currency: F.oneOf(CURRENCIES, 'TRY'),
      total: F.money(),
      down_payment: F.money(),
      down_payment_date: F.date(),
      installments: F.int(0, 240, 0),
      first_due_date: F.date(),
      notes: F.text(2000),
      status: F.oneOf(['active', 'completed', 'cancelled'], 'active'),
    },
    pull: providerClientPull,
    create: providerCreatesForClient,
    writable: (_db, user, row) => (ownerProvider(user, row) ? Object.keys(TABLES.payment_plans.fields) : null),
    deletable: ownerProvider,
    validate: (_db, _user, _before, after) => after.is_deleted === 1 || (after.down_payment <= after.total && after.title.trim() !== ''),
    afterWrite: (ctx, before, after) => {
      if (before || after.is_deleted) return;
      ctx.notify(after.client_id, 'payplan_created', {
        provider_id: after.provider_id,
        client_id: after.client_id,
        provider_name: providerName(ctx.db, after.provider_id),
        title: after.title,
        amount: after.total,
        currency: after.currency,
      });
    },
    audience: pair,
  },

  // ---------------------------------------------------------------------------
  // One scheduled payment of a plan: the initial (down) payment or an installment.
  payments: {
    scope: { plan_id: F.ref(), provider_id: F.ref(), client_id: F.ref() },
    server: {},
    fields: {
      idx: F.int(0, 1000, 0),
      kind: F.oneOf(['down', 'installment', 'extra'], 'installment'),
      due_date: F.date(),
      amount: F.money(),
      status: F.oneOf(['due', 'paid'], 'due'),
      paid_at: F.date(),
      method: F.oneOf(['', 'cash', 'card', 'transfer', 'other'], ''),
      note: F.text(500),
    },
    pull: providerClientPull,
    create: (db, user, data) => {
      if (!isProvider(user) || typeof data.plan_id !== 'string') return null;
      const plan = db.prepare('SELECT * FROM payment_plans WHERE id = ? AND is_deleted = 0').get(data.plan_id);
      if (!plan) return { status: 'invalid' };
      if (plan.provider_id !== user.id) return null;
      return { scope: { plan_id: plan.id, provider_id: plan.provider_id, client_id: plan.client_id } };
    },
    writable: (_db, user, row) => (ownerProvider(user, row) ? Object.keys(TABLES.payments.fields) : null),
    deletable: ownerProvider,
    afterWrite: (ctx, before, after) => {
      if (!before || after.is_deleted || before.status === 'paid' || after.status !== 'paid') return;
      const plan = ctx.db.prepare('SELECT title, currency FROM payment_plans WHERE id = ?').get(after.plan_id);
      ctx.notify(after.client_id, 'payment_received', {
        provider_id: after.provider_id,
        client_id: after.client_id,
        provider_name: providerName(ctx.db, after.provider_id),
        title: plan?.title || '',
        amount: after.amount,
        currency: plan?.currency || 'TRY',
        due_date: after.due_date,
      });
    },
    audience: pair,
  },

  // ---------------------------------------------------------------------------
  // In-app notifications. Created by the server; the recipient marks them read.
  notifications: {
    scope: { recipient_id: F.ref() },
    server: {
      kind: F.text(40),
      params: F.json(8000),
      priority: F.oneOf(['normal', 'high'], 'normal'),
      actor_id: F.ref(),
    },
    fields: { read_at: F.iso() },
    pull: (user) => ['recipient_id = ?', [user.id]],
    create: () => null,
    writable: (_db, user, row) => (row.recipient_id === user.id ? ['read_at'] : null),
    deletable: (user, row) => row.recipient_id === user.id,
    audience: (_db, row) => [row.recipient_id],
  },
};

const TABLE_NAMES = Object.keys(TABLES);

/** Extra indexes per table (beyond seq), for the pull queries. */
const INDEXES = {
  links: ['provider_id', 'client_id'],
  venues: ['provider_id'],
  appointments: ['provider_id', 'client_id'],
  appointment_notes: ['provider_id', 'client_id', 'appointment_id', 'author_id'],
  client_notes: ['provider_id', 'client_id'],
  plans: ['provider_id', 'client_id'],
  plan_items: ['provider_id', 'client_id', 'plan_id'],
  payment_plans: ['provider_id', 'client_id'],
  payments: ['provider_id', 'client_id', 'plan_id'],
  notifications: ['recipient_id'],
};

module.exports = { TABLES, TABLE_NAMES, INDEXES, activeLink, activeClientsOf, activeProvidersOf, linkedClientsOf, CURRENCIES };
