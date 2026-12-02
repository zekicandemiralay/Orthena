// In-memory failure counter (per key) for login and activation attempts.
// A restart forgets it, which is fine for a home server; the per-account
// activation attempt counter in the database is the durable guard.

function createLimiter({ windowMs, limit }) {
  const map = new Map();
  const live = (key) => {
    const e = map.get(key);
    if (e && Date.now() - e.first > windowMs) {
      map.delete(key);
      return null;
    }
    return e;
  };
  const timer = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [k, v] of map) if (v.first < cutoff) map.delete(k);
  }, windowMs);
  timer.unref();
  return {
    blocked: (key) => (live(key)?.count || 0) >= limit,
    fail(key) {
      const e = live(key);
      if (e) e.count++;
      else map.set(key, { first: Date.now(), count: 1 });
    },
    /** Counts `n` at once (e.g. the changes in one request). */
    add(key, n) {
      const e = live(key);
      if (e) e.count += n;
      else map.set(key, { first: Date.now(), count: n });
    },
    reset: (key) => map.delete(key),
  };
}

const ipOf = (req) => req.get('x-real-ip') || req.ip || '';

module.exports = { createLimiter, ipOf };
