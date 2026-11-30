import { describe, it, expect } from 'vitest';
import { buildSchedule, monthlyAmount, rebalance, splitAmount, summarize } from '../payments';
import { parseMoney, toInput, formatMoney } from '../money';

describe('splitAmount', () => {
  it('splits into whole currency units; the last part takes the rest', () => {
    expect(splitAmount(800000, 3)).toEqual([266600, 266600, 266800]); // 8.000 over 3 months
    expect(splitAmount(1000000, 4)).toEqual([250000, 250000, 250000, 250000]);
    expect(splitAmount(100050, 2)).toEqual([50000, 50050]); // the kuruş end up in the last one
  });
  it('always adds up exactly', () => {
    for (const [amount, n] of [[999999, 7], [12345, 12], [5, 3], [100, 3]]) {
      const parts = splitAmount(amount, n);
      expect(parts).toHaveLength(n);
      expect(parts.reduce((a, b) => a + b, 0)).toBe(amount);
    }
  });
  it('falls back to minor units for tiny amounts', () => {
    expect(splitAmount(250, 3)).toEqual([83, 83, 84]);
  });
  it('handles nothing to split', () => {
    expect(splitAmount(0, 3)).toEqual([]);
    expect(splitAmount(1000, 0)).toEqual([]);
  });
});

describe('buildSchedule', () => {
  it('initial payment + monthly installments on the same day each month', () => {
    const s = buildSchedule({ total: 1000000, down: 200000, downDate: '2026-12-01', count: 3, firstDue: '2027-01-15' });
    expect(s).toEqual([
      { idx: 0, kind: 'down', amount: 200000, due_date: '2026-12-01' },
      { idx: 1, kind: 'installment', amount: 266600, due_date: '2027-01-15' },
      { idx: 2, kind: 'installment', amount: 266600, due_date: '2027-02-15' },
      { idx: 3, kind: 'installment', amount: 266800, due_date: '2027-03-15' },
    ]);
    expect(s.reduce((a, p) => a + p.amount, 0)).toBe(1000000);
  });
  it('clamps to the end of short months without drifting', () => {
    const s = buildSchedule({ total: 300000, count: 3, firstDue: '2027-01-31' });
    expect(s.map((p) => p.due_date)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
  });
  it('with no months, the rest is due at once', () => {
    const s = buildSchedule({ total: 500000, down: 100000, downDate: '2026-12-01', count: 0, firstDue: '2026-12-20' });
    expect(s.map((p) => [p.kind, p.amount])).toEqual([['down', 100000], ['installment', 400000]]);
  });
  it('an initial payment covering everything leaves no installments', () => {
    expect(buildSchedule({ total: 5000, down: 5000, downDate: '2026-12-01', count: 6 })).toHaveLength(1);
  });
  it('monthlyAmount is the regular installment', () => {
    expect(monthlyAmount(1000000, 200000, 3)).toBe(266600);
  });
});

describe('summarize / rebalance', () => {
  const plan = { total: 1000000 };
  const payments = [
    { id: 'a', idx: 0, kind: 'down', amount: 200000, due_date: '2026-11-01', status: 'paid' },
    { id: 'b', idx: 1, kind: 'installment', amount: 266600, due_date: '2026-11-15', status: 'due' },
    { id: 'c', idx: 2, kind: 'installment', amount: 266600, due_date: '2026-12-15', status: 'due' },
    { id: 'd', idx: 3, kind: 'installment', amount: 266800, due_date: '2027-01-15', status: 'due' },
    { id: 'x', idx: 4, kind: 'installment', amount: 999, due_date: '2027-02-15', status: 'due', is_deleted: 1 },
  ];
  it('paid, remaining, overdue and next', () => {
    const s = summarize(plan, payments, '2026-11-28');
    expect(s.paid).toBe(200000);
    expect(s.remaining).toBe(800000);
    expect(s.overdue.map((p) => p.id)).toEqual(['b']);
    expect(s.overdueAmount).toBe(266600);
    expect(s.next.id).toBe('b');
    expect(s.mismatch).toBe(false);
    expect(s.progress).toBeCloseTo(0.2);
  });
  it('spreads the unpaid balance evenly again after the total changed', () => {
    const r = rebalance({ total: 1100000 }, payments);
    expect(r.map((x) => x.id)).toEqual(['b', 'c', 'd']);
    expect(r.reduce((a, x) => a + x.amount, 0)).toBe(900000);
  });
});

describe('money', () => {
  it('parses Turkish and English formats', () => {
    expect(parseMoney('1.250,50')).toBe(125050);
    expect(parseMoney('1,250.50')).toBe(125050);
    expect(parseMoney('1250')).toBe(125000);
    expect(parseMoney('12,5')).toBe(1250);
    expect(parseMoney('1.250')).toBe(125000); // thousands, not 1.25
    expect(parseMoney('1.250.000')).toBe(125000000);
    expect(parseMoney('₺ 3 000')).toBe(300000);
    expect(parseMoney('3000 TL')).toBe(300000);
  });
  it('rejects things that are not amounts', () => {
    for (const bad of ['', 'abc', '-5', '1,2,3.4.5x', '1.2345,6']) expect(parseMoney(bad)).toBeNull();
  });
  it('round-trips through the input box', () => {
    expect(parseMoney(toInput(125050, 'tr'))).toBe(125050);
    expect(parseMoney(toInput(125000, 'en'))).toBe(125000);
  });
  it('formats with the currency', () => {
    expect(formatMoney(125050, 'TRY', 'tr')).toMatch(/1\.250,50/);
    expect(formatMoney(125000, 'EUR', 'en')).toMatch(/€1,250$/);
  });
});
