// Providers' morning summary: at the time a provider chose (in their own time
// zone), a notification "today: N appointments, the first at HH:MM" — sent
// from the server so it reaches every device (push, Android, desktop, in-app).
// Days without appointments send nothing.

const { getDb } = require('../db');
const { runServerWrite } = require('../sync/engine');
const { fanout } = require('./fanout');

/** Local date and HH:MM of `date` in a time zone. */
function localParts(tz, date = new Date()) {
  let f;
  try {
    f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  } catch {
    f = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  }
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

const minutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const WINDOW = 3 * 60; // switched on later in the day: don't send that day's summary hours late

function runDailySummaries(now = new Date()) {
  const db = getDb();
  const providers = db
    .prepare("SELECT id, tz, summary_time, summary_sent_on FROM accounts WHERE kind = 'provider' AND status = 'active' AND summary_time != ''")
    .all();
  let sent = 0;
  for (const d of providers) {
    const tz = d.tz || 'Europe/Istanbul';
    const { date, time } = localParts(tz, now);
    if (d.summary_sent_on === date) continue;
    const late = minutes(time) - minutes(d.summary_time);
    if (late < 0 || late > WINDOW) continue;
    const from = new Date(now.getTime() - 36 * 3600 * 1000).toISOString();
    const to = new Date(now.getTime() + 36 * 3600 * 1000).toISOString();
    const today = db
      .prepare("SELECT start FROM appointments WHERE provider_id = ? AND is_deleted = 0 AND status = 'scheduled' AND start >= ? AND start < ? ORDER BY start")
      .all(d.id, from, to)
      .filter((a) => localParts(tz, new Date(a.start)).date === date);
    const { effects } = runServerWrite(null, (ctx) => {
      ctx.db.prepare('UPDATE accounts SET summary_sent_on = ? WHERE id = ?').run(date, d.id);
      if (today.length) ctx.notify(d.id, 'daily_summary', { count: today.length, start: today[0].start, date });
    });
    fanout(effects);
    if (today.length) sent++;
  }
  return sent;
}

function startJobs() {
  const tick = () => {
    try {
      runDailySummaries();
    } catch (e) {
      console.error('daily summary failed:', e.message);
    }
  };
  setTimeout(tick, 30 * 1000).unref();
  setInterval(tick, 5 * 60 * 1000).unref();
}

module.exports = { runDailySummaries, startJobs, localParts };
