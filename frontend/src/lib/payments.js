import { addMonths, format, parseISO } from 'date-fns';

// Payment plan maths. Pure, unit-tested. All amounts are integer minor units
// (kuruş / cents), so sums are exact.

const DATE = 'yyyy-MM-dd';
const todayStr = () => format(new Date(), DATE);

/**
 * Split an amount into n parts of whole currency units (no kuruş in the
 * monthly amount); the LAST part takes whatever is left so the parts always
 * add up exactly. Amounts too small to split in whole units are split to the
 * minor unit instead.
 *   splitAmount(800000, 3) -> [266600, 266600, 266800]   (8.000,00 over 3 months)
 */
export function splitAmount(amount, n) {
  if (!(n > 0) || !(amount > 0)) return [];
  let base = Math.floor(amount / n / 100) * 100;
  if (base === 0) base = Math.floor(amount / n);
  const parts = Array(n).fill(base);
  parts[n - 1] = amount - base * (n - 1);
  return parts;
}

/**
 * The schedule for a plan: the initial payment (if any), then `count` monthly
 * installments starting on `firstDue`, same day each month (clamped to the
 * month's last day: Jan 31 -> Feb 28 -> Mar 31).
 * With count = 0, whatever the initial payment doesn't cover is due at once.
 * Returns [{ idx, kind: 'down'|'installment', amount, due_date }].
 */
export function buildSchedule({ total, down = 0, downDate = '', count = 0, firstDue = '' }) {
  const out = [];
  const today = todayStr();
  if (down > 0) out.push({ idx: 0, kind: 'down', amount: down, due_date: downDate || today });
  const rest = total - Math.max(0, down);
  if (rest <= 0) return out;
  if (count > 0) {
    const first = parseISO(firstDue || format(addMonths(new Date(), 1), DATE));
    splitAmount(rest, count).forEach((amount, i) => {
      out.push({ idx: i + 1, kind: 'installment', amount, due_date: format(addMonths(first, i), DATE) });
    });
  } else {
    out.push({ idx: 1, kind: 'installment', amount: rest, due_date: firstDue || downDate || today });
  }
  return out;
}

/** The monthly amount the provider sees while typing the plan (the regular one, not the adjusted last). */
export function monthlyAmount(total, down, count) {
  const parts = splitAmount(total - Math.max(0, down), count);
  return parts.length ? parts[0] : 0;
}

/**
 * Where a plan stands. `payments` = the plan's (non-deleted) payments.
 *   paid, remaining (of the plan total), scheduled (sum of all entries),
 *   overdue [..], next (first unpaid by date), progress 0..1
 */
export function summarize(plan, payments, today = todayStr()) {
  const live = payments.filter((p) => !p.is_deleted).sort(byDue);
  const paid = live.filter((p) => p.status === 'paid').reduce((s, p) => s + p.amount, 0);
  const scheduled = live.reduce((s, p) => s + p.amount, 0);
  const unpaid = live.filter((p) => p.status !== 'paid');
  const overdue = unpaid.filter((p) => p.due_date && p.due_date < today);
  const total = plan?.total ?? scheduled;
  return {
    total,
    paid,
    remaining: Math.max(0, total - paid),
    scheduled,
    mismatch: scheduled !== total,
    overdue,
    overdueAmount: overdue.reduce((s, p) => s + p.amount, 0),
    next: unpaid[0] || null,
    progress: total > 0 ? Math.min(1, paid / total) : 0,
    done: total > 0 && paid >= total,
  };
}

export function byDue(a, b) {
  return (a.due_date || '').localeCompare(b.due_date || '') || (a.idx ?? 0) - (b.idx ?? 0);
}

/** Spread what is still unpaid evenly over the unpaid entries again: [{ id, amount }]. */
export function rebalance(plan, payments) {
  const live = payments.filter((p) => !p.is_deleted).sort(byDue);
  const paid = live.filter((p) => p.status === 'paid').reduce((s, p) => s + p.amount, 0);
  const unpaid = live.filter((p) => p.status !== 'paid');
  const parts = splitAmount(Math.max(0, plan.total - paid), unpaid.length);
  return unpaid.map((p, i) => ({ id: p.id, amount: parts[i] ?? 0 }));
}
