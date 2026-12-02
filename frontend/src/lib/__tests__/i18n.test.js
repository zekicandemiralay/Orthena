// Every key the code uses exists in both languages, and both files have the same keys.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import en from '../../i18n/en.json';
import tr from '../../i18n/tr.json';

const flat = (obj, prefix = '') =>
  Object.entries(obj).flatMap(([k, v]) => (v && typeof v === 'object' ? flat(v, `${prefix}${k}.`) : [`${prefix}${k}`]));

const SRC = path.resolve(__dirname, '../..');
function sources(dir = SRC) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return d.name === '__tests__' ? [] : sources(p);
    return /\.(jsx?|mjs)$/.test(d.name) ? [p] : [];
  });
}

// Keys built at run time: family -> the members the code can produce.
const DYNAMIC = {
  'appt.status': ['scheduled', 'cancelled', 'completed', 'no_show'],
  'pay.status': ['active', 'completed', 'cancelled', 'overdue'],
  'pay.methods': ['cash', 'card', 'transfer', 'other'],
  'plan.status': ['planned', 'in_progress', 'completed', 'cancelled'],
  'client.tabs': ['overview', 'appointments', 'notes', 'plan', 'payments'],
  'admin.tab': ['providers', 'clients', 'audit', 'kvkk'],
  'kvkk.c': ['name', 'address', 'phone', 'email', 'kep'],
  'kvkk.t': ['notice_tr', 'notice_en', 'terms_tr', 'terms_en'],
  'audit.op': ['create', 'delete'],
  'audit.section': ['client', 'overview', 'appointments', 'notes', 'plan', 'payments', 'appointment'],
  'audit.table': ['appointments', 'appointment_notes', 'client_notes', 'plans', 'plan_items', 'payment_plans', 'payments', 'client_profiles', 'provider_profiles', 'venues', 'links'],
  // Every audit action the server writes (backend: audit(... action ...)).
  'audit.action': [
    'record_view', 'record_change', 'login', 'login_failed', 'logout', 'password_reset', 'password_change', 'password_set',
    'code_renewed', 'activated', 'consent_given', 'data_export', 'client_created', 'provider_created', 'link_request',
    'link_accepted', 'link_declined', 'account_disabled', 'account_enabled', 'admin_granted', 'admin_revoked', 'privacy_settings',
    'signup', 'email_verified', 'email_changed', 'password_reset_email', 'account_deleted', 'account_expired', 'joined_via_link',
    'join_link_renewed', 'link_ended', 'link_blocked', 'report_sent', 'report_closed', 'two_step_enabled', 'two_step_reset',
  ],
  // Every error code the server sends (backend: code: '...').
  errors: [
    'unauthenticated', 'forbidden', 'admin_only', 'consent_required', 'not_found', 'too_large', 'invalid', 'server_error',
    'invalid_username', 'taken', 'disabled', 'not_pending', 'already_linked', 'already_requested', 'own_account', 'last_admin',
    'required', 'rate_limited', 'invalid_login', 'pending', 'wrong_kind', 'short', 'too_long', 'wrong_password', 'code_format',
    'no_match', 'expired', 'version_changed', 'network', 'unknown', 'challenge_failed', 'invalid_email', 'email_taken',
    'accept_required', 'wrong_code', 'verify_email', 'invalid_link', 'cooldown', 'daily_limit', 'send_failed',
    'blocked', 'not_connected', 'report_reason', 'too_many_reports',
    'common_password', 'two_step_required', 'two_step_code', 'two_step_wrong', 'two_step_on',
  ],
};
const NOTIF_KINDS = [
  'appt_created',
  'appt_cancelled_by_client',
  'appt_cancelled_by_provider',
  'appt_deleted',
  'appt_restored',
  'appt_moved',
  'appt_note',
  'note_shared',
  'plan_created',
  'payplan_created',
  'payment_received',
  'link_request',
  'link_accepted',
  'link_declined',
  'client_activated',
  'daily_summary',
  'client_joined',
  'client_left',
  'provider_removed',
  'report_new',
];
// Keys chosen with a ternary inside t(...), which the scan below can't see.
const INDIRECT = [
  'auth.useProApp',
  'auth.useClientApp',
  'auth.isProviderAccount',
  'auth.isClientAccount',
  'auth.switchToProvider',
  'auth.switchToClient',
  'activation.createdBy',
  'activation.createdByAdmin',
  'home.morning',
  'home.afternoon',
  'home.evening',
];

describe('translations', () => {
  const enKeys = new Set(flat(en));
  const trKeys = new Set(flat(tr));
  const has = (set, key) => set.has(key) || set.has(`${key}_one`) || set.has(`${key}_other`);

  it('en and tr have exactly the same keys', () => {
    expect([...enKeys].filter((k) => !trKeys.has(k))).toEqual([]);
    expect([...trKeys].filter((k) => !enKeys.has(k))).toEqual([]);
  });

  it('every key used in the code exists', () => {
    const used = new Set(INDIRECT);
    for (const file of sources()) {
      const text = fs.readFileSync(file, 'utf8');
      for (const m of text.matchAll(/\bt\(\s*'([a-zA-Z0-9_.]+)'/g)) used.add(m[1]);
    }
    for (const [family, members] of Object.entries(DYNAMIC)) for (const m of members) used.add(`${family}.${m}`);
    for (const k of NOTIF_KINDS) used.add(`notif.${k}.title`).add(`notif.${k}.body`);
    const missing = [...used].filter((k) => !has(enKeys, k) || !has(trKeys, k));
    expect(missing).toEqual([]);
  });

  it('every error code and audit action the server can send has a text', () => {
    const backend = path.resolve(SRC, '../../backend/src');
    const files = (dir) =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(path.join(dir, d.name)) : d.name.endsWith('.js') ? [path.join(dir, d.name)] : []));
    const codes = new Set();
    const actions = new Set();
    for (const f of files(backend)) {
      const text = fs.readFileSync(f, 'utf8');
      for (const m of text.matchAll(/\bcode: (?:[^,}\n]*\? )?'([a-z_]+)'(?: : '([a-z_]+)')?/g)) codes.add(m[1]).add(m[2] || m[1]);
      // action: 'x' · action: cond ? 'x' : 'y' · log('x') · log(cond ? 'x' : 'y')
      for (const m of text.matchAll(/\b(?:action: |log\()(?:[^,}\n]*\? )?'([a-z_]+)'(?: : '([a-z_]+)')?/g)) actions.add(m[1]).add(m[2] || m[1]);
    }
    expect(actions.has('password_reset') && actions.has('admin_granted') && codes.has('admin_only')).toBe(true); // the scan works
    for (const c of codes) expect(DYNAMIC.errors, `error code ${c}`).toContain(c);
    for (const a of actions) expect(DYNAMIC['audit.action'], `audit action ${a}`).toContain(a);
  });

  it('plural keys come in pairs', () => {
    for (const k of enKeys) {
      if (k.endsWith('_one')) expect(enKeys.has(k.replace(/_one$/, '_other'))).toBe(true);
    }
  });

  it('placeholders match between languages', () => {
    const vars = (s) => [...String(s).matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort().join(',');
    const get = (obj, key) => key.split('.').reduce((o, k) => o?.[k], obj);
    const bad = [...enKeys].filter((k) => vars(get(en, k)) !== vars(get(tr, k)));
    expect(bad).toEqual([]);
  });
});
