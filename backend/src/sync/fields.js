// Field types for the synced tables. Each type knows its SQL column definition,
// its default, and how to validate a value coming from a client. The same
// names are mirrored in the frontend (lib/schema.js) so both sides agree on
// what a row looks like.

const ok = (value) => ({ ok: true, value });
const BAD = { ok: false };

// Control characters other than tab / newline never belong in user text.
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const IMAGE_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const MAX_IMAGE = 400_000; // ~300 KB of picture; the app sends 320 px JPEGs (~25 KB)

const validId = (v) => typeof v === 'string' && ID_RE.test(v);
const validDate = (v) => typeof v === 'string' && DATE_RE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
const validIso = (v) => typeof v === 'string' && v.length >= 10 && v.length <= 40 && !Number.isNaN(Date.parse(v));

const F = {
  text: (max) => ({ kind: 'text', max, def: '', sql: "TEXT NOT NULL DEFAULT ''" }),
  int: (min, max, def = 0) => ({ kind: 'int', min, max, def, sql: `INTEGER NOT NULL DEFAULT ${def}` }),
  bool: (def = 0) => ({ kind: 'bool', def, sql: `INTEGER NOT NULL DEFAULT ${def}` }),
  // Amounts are integer minor units (kuruş / cents) so sums never drift.
  money: () => ({ kind: 'money', def: 0, sql: 'INTEGER NOT NULL DEFAULT 0' }),
  date: () => ({ kind: 'date', def: '', sql: "TEXT NOT NULL DEFAULT ''" }),
  iso: () => ({ kind: 'iso', def: '', sql: "TEXT NOT NULL DEFAULT ''" }),
  ref: () => ({ kind: 'ref', def: null, sql: 'TEXT' }),
  oneOf: (values, def) => ({ kind: 'enum', values, def, sql: `TEXT NOT NULL DEFAULT '${def}'` }),
  image: () => ({ kind: 'image', def: '', sql: "TEXT NOT NULL DEFAULT ''" }),
  color: () => ({ kind: 'color', def: '', sql: "TEXT NOT NULL DEFAULT ''" }),
  json: (max) => ({ kind: 'json', max, def: '{}', sql: "TEXT NOT NULL DEFAULT '{}'" }),
};

/** Validate one client value against its field type: { ok, value }. */
function check(type, v) {
  switch (type.kind) {
    case 'text':
      if (v == null) return ok('');
      if (typeof v !== 'string') return BAD;
      return ok(v.replace(CONTROL, '').slice(0, type.max));
    case 'int': {
      const n = Number(v);
      if (!Number.isInteger(n) || n < type.min || n > type.max) return BAD;
      return ok(n);
    }
    case 'bool':
      return ok(v ? 1 : 0);
    case 'money': {
      const n = Number(v);
      if (!Number.isSafeInteger(n) || n < 0 || n > 1e13) return BAD;
      return ok(n);
    }
    case 'date':
      if (v == null || v === '') return ok('');
      return validDate(v) ? ok(v) : BAD;
    case 'iso':
      if (v == null || v === '') return ok('');
      return validIso(v) ? ok(new Date(v).toISOString()) : BAD;
    case 'ref':
      if (v == null || v === '') return ok(null);
      return validId(v) ? ok(v) : BAD;
    case 'enum':
      return type.values.includes(v) ? ok(v) : BAD;
    case 'image':
      if (v == null || v === '') return ok('');
      return typeof v === 'string' && v.length <= MAX_IMAGE && IMAGE_RE.test(v) ? ok(v) : BAD;
    case 'color':
      if (v == null || v === '') return ok('');
      return typeof v === 'string' && COLOR_RE.test(v) ? ok(v.toLowerCase()) : BAD;
    case 'json': {
      const text = typeof v === 'string' ? v : JSON.stringify(v ?? {});
      return text.length <= type.max ? ok(text) : BAD;
    }
    default:
      return BAD;
  }
}

module.exports = { F, check, validId, validDate, validIso };
