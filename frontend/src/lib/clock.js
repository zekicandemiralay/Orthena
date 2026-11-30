// The server's clock, as seen from this device.
//
// Edits carry their time (field-level "last edit wins"), and a client's
// cancel counts only if made before the appointment started. A phone whose
// clock is off by minutes or hours would otherwise win or lose merges it
// shouldn't, or have a valid cancel refused. Every sync answer carries the
// server's time; the difference is remembered (also across restarts, so
// offline edits after a restart use it too) and applied to edit times.

const KEY = 'orthena_clock_offset';
const MIN_SKEW = 1000; // smaller differences are network noise
const MAX_RTT = 10000; // a slower answer can't tell the time accurately

let offset = (() => {
  try {
    const v = Number(localStorage.getItem(KEY));
    return Number.isFinite(v) ? v : 0;
  } catch {
    return 0;
  }
})();

/** Milliseconds, corrected to the server's clock. */
export const serverNow = () => Date.now() + offset;
export const serverIso = () => new Date(serverNow()).toISOString();
export const clockOffset = () => offset;

/** From one request: sent at `sentAt`, answered at `receivedAt` (device clock) with the server's `serverMs`. */
export function learnClock(serverMs, sentAt, receivedAt) {
  if (!Number.isFinite(serverMs) || receivedAt - sentAt > MAX_RTT || receivedAt < sentAt) return;
  const o = serverMs - (sentAt + receivedAt) / 2;
  offset = Math.abs(o) < MIN_SKEW ? 0 : Math.round(o);
  try {
    localStorage.setItem(KEY, String(offset));
  } catch {
    /* storage unavailable */
  }
}

/** For tests. */
export function _setOffset(ms) {
  offset = ms;
}
