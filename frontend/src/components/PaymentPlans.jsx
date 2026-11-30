import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { addMonths, format, parseISO } from 'date-fns';
import { Badge, Button, Card, DateInput, EmptyState, Input, Modal, Select, Textarea } from './ui';
import Icon from './Icons';
import { usePaymentPlans, usePlans } from '../lib/hooks';
import { useFmt } from '../lib/format';
import { buildSchedule, byDue, monthlyAmount, rebalance, summarize } from '../lib/payments';
import { parseMoney, toInput, CURRENCIES } from '../lib/money';
import { addPayment, createPaymentPlan, deleteRow, markPaid, markUnpaid, replanPaymentPlan, updateRow } from '../lib/data';
import { ask, toast } from '../store/uiStore';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';

const today = () => format(new Date(), 'yyyy-MM-dd');
const METHODS = ['cash', 'card', 'transfer', 'other'];

/** All payment plans of one client with one provider (provider edits; client reads). */
export default function PaymentPlans({ clientId, providerId, editable }) {
  const { t } = useTranslation();
  const plans = usePaymentPlans(clientId, providerId);
  const [editor, setEditor] = useState(null); // { plan?, payments? }
  return (
    <div className="flex flex-col gap-4">
      {editable && (
        <Button icon="plus" className="self-start" onClick={() => setEditor({})}>
          {t('pay.newPlan')}
        </Button>
      )}
      {!plans.length && <EmptyState icon="wallet" title={t('pay.none')} text={editable ? t('pay.noneProvider') : t('pay.noneClient')} />}
      {plans.map(({ plan, payments }) => (
        <PlanCard key={plan.id} plan={plan} payments={payments} editable={editable} onEdit={() => setEditor({ plan, payments })} />
      ))}
      {editor && <PlanEditor plan={editor.plan} payments={editor.payments} clientId={clientId} providerId={providerId} onClose={() => setEditor(null)} />}
    </div>
  );
}

function PlanCard({ plan, payments, editable, onEdit }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  const s = summarize(plan, payments);
  const rows = [...payments].sort(byDue);
  const [paying, setPaying] = useState(null);
  const [editing, setEditing] = useState(null);
  const installments = rows.filter((p) => p.kind === 'installment').length;
  const statusTone = plan.status === 'completed' || s.done ? 'ok' : plan.status === 'cancelled' ? 'neutral' : s.overdue.length ? 'danger' : 'accent';
  const statusLabel = plan.status === 'cancelled' ? t('pay.status.cancelled') : s.done ? t('pay.status.completed') : s.overdue.length ? t('pay.status.overdue') : t('pay.status.active');

  async function remove() {
    const ok = await ask({ title: t('pay.deleteTitle'), message: t('pay.deleteMsg'), confirmLabel: t('common.delete'), danger: true });
    if (!ok) return;
    for (const p of payments) await deleteRow('payments', p.id);
    await deleteRow('payment_plans', plan.id);
  }

  async function doRebalance() {
    for (const r of rebalance(plan, payments)) await updateRow('payments', r.id, { amount: r.amount });
    toast(t('pay.rebalanced'), { kind: 'success' });
  }

  return (
    <Card className="overflow-hidden">
      <div className="flex items-start gap-3 p-4">
        <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent dark:bg-accent/15 dark:text-accent-light">
          <Icon name="wallet" size={22} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold">{plan.title}</h3>
            <Badge tone={statusTone}>{statusLabel}</Badge>
          </div>
          <p className="mt-0.5 text-sm text-neutral-500">
            {t('pay.totalOf', { amount: fmt.money(plan.total, plan.currency) })}
            {plan.down_payment > 0 && ` · ${t('pay.downShort', { amount: fmt.money(plan.down_payment, plan.currency) })}`}
            {installments > 0 && ` · ${t('pay.monthsShort', { count: installments })}`}
          </p>
        </div>
        {editable && (
          <div className="flex gap-1">
            <Button size="sm" variant="ghost" icon="edit" onClick={onEdit} aria-label={t('common.edit')} />
            <Button size="sm" variant="ghost" icon="trash" onClick={remove} aria-label={t('common.delete')} />
          </div>
        )}
      </div>

      <div className="grid grid-cols-3 gap-px border-y border-neutral-100 bg-neutral-100 text-center dark:border-neutral-800 dark:bg-neutral-800">
        {[
          [t('pay.paid'), fmt.money(s.paid, plan.currency), 'text-emerald-600 dark:text-emerald-400'],
          [t('pay.remaining'), fmt.money(s.remaining, plan.currency), ''],
          [s.overdue.length ? t('pay.overdueAmount') : t('pay.nextDue'), s.overdue.length ? fmt.money(s.overdueAmount, plan.currency) : s.next ? fmt.dateShort(s.next.due_date) : '—', s.overdue.length ? 'text-rose-600' : ''],
        ].map(([label, value, tone]) => (
          <div key={label} className="bg-white px-2 py-3 dark:bg-neutral-900">
            <div className="text-[11px] font-medium uppercase tracking-wide text-neutral-500">{label}</div>
            <div className={`mt-0.5 font-semibold tabular-nums ${tone}`}>{value}</div>
          </div>
        ))}
      </div>
      <div className="h-1.5 bg-neutral-100 dark:bg-neutral-800">
        <div className="h-full bg-emerald-500 transition-all" style={{ width: `${Math.round(s.progress * 100)}%` }} />
      </div>

      {editable && s.mismatch && (
        <div className="flex flex-wrap items-center gap-2 bg-amber-50 px-4 py-2.5 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
          <Icon name="alert" size={16} />
          <span className="flex-1">{t('pay.mismatch', { scheduled: fmt.money(s.scheduled, plan.currency), total: fmt.money(plan.total, plan.currency) })}</span>
          <Button size="sm" variant="secondary" onClick={doRebalance}>
            {t('pay.rebalance')}
          </Button>
        </div>
      )}

      <ul className="divide-y divide-neutral-100 dark:divide-neutral-800">
        {rows.map((p) => {
          const paid = p.status === 'paid';
          const late = !paid && p.due_date && p.due_date < today();
          const label = p.kind === 'down' ? t('pay.down') : p.kind === 'extra' ? t('pay.extra') : t('pay.installmentN', { n: p.idx, total: installments });
          return (
            <li key={p.id} className="flex items-center gap-3 px-4 py-2.5">
              <span
                className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                  paid ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : late ? 'bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300' : 'bg-neutral-100 text-neutral-500 dark:bg-neutral-800'
                }`}
              >
                {paid ? <Icon name="check" size={16} strokeWidth={2.6} /> : p.kind === 'down' ? '★' : p.idx}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{label}</div>
                <div className={`text-xs ${late ? 'font-medium text-rose-600' : 'text-neutral-500'}`}>
                  {paid
                    ? t('pay.paidOn', { date: fmt.date(p.paid_at || p.due_date), method: p.method ? ` · ${t(`pay.methods.${p.method}`)}` : '' })
                    : late
                      ? t('pay.overdueSince', { date: fmt.date(p.due_date) })
                      : t('pay.dueOn', { date: fmt.date(p.due_date) })}
                </div>
              </div>
              <span className={`text-sm font-semibold tabular-nums ${paid ? 'text-emerald-600 dark:text-emerald-400' : ''}`}>{fmt.money(p.amount, plan.currency)}</span>
              {editable && (
                <div className="flex items-center">
                  {!paid && (
                    <button type="button" onClick={() => setEditing(p)} className="rounded-lg p-1.5 text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700 dark:hover:bg-neutral-800" aria-label={t('common.edit')}>
                      <Icon name="edit" size={15} />
                    </button>
                  )}
                  <Button size="sm" variant={paid ? 'ghost' : 'secondary'} onClick={() => (paid ? markUnpaid(p.id) : setPaying(p))} className="!h-8 !px-2.5">
                    {paid ? t('pay.undo') : t('pay.markPaid')}
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {editable && (
        <div className="px-4 py-2.5">
          <button
            type="button"
            className="flex items-center gap-1.5 text-sm font-medium text-accent hover:underline"
            onClick={() => setEditing({ kind: 'extra', amount: 0, due_date: today(), idx: rows.length + 1 })}
          >
            <Icon name="plus" size={15} />
            {t('pay.addEntry')}
          </button>
        </div>
      )}
      {plan.notes && <p className="border-t border-neutral-100 px-4 py-3 text-sm text-neutral-600 dark:border-neutral-800 dark:text-neutral-300">{plan.notes}</p>}

      {paying && <PayDialog payment={paying} plan={plan} onClose={() => setPaying(null)} />}
      {editing && <EntryDialog entry={editing} plan={plan} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function PayDialog({ payment, plan, onClose }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  const [date, setDate] = useState(today());
  const [method, setMethod] = useState('cash');
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={t('pay.markPaidTitle')}
      footer={
        <>
          <Button variant="secondary" className="flex-1" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            className="flex-1"
            icon="check"
            onClick={async () => {
              await markPaid(payment.id, { paid_at: date, method });
              onClose();
            }}
          >
            {t('pay.markPaid')}
          </Button>
        </>
      }
    >
      <p className="mb-4 text-2xl font-semibold tabular-nums">{fmt.money(payment.amount, plan.currency)}</p>
      <div className="flex flex-col gap-3">
        <DateInput label={t('pay.paidDate')} value={date} onChange={(e) => setDate(e.target.value)} />
        <div>
          <div className="mb-1.5 text-sm font-medium text-neutral-700 dark:text-neutral-300">{t('pay.method')}</div>
          <div className="grid grid-cols-2 gap-2">
            {METHODS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMethod(m)}
                className={`rounded-xl px-3 py-2.5 text-sm font-medium ring-1 transition ${
                  method === m ? 'bg-accent-soft text-accent-dark ring-accent dark:text-accent-light' : 'ring-neutral-200 hover:bg-neutral-50 dark:ring-neutral-700 dark:hover:bg-neutral-800'
                }`}
              >
                {t(`pay.methods.${m}`)}
              </button>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}

/** Edit one unpaid entry's amount and date, or add an extra one. */
function EntryDialog({ entry, plan, onClose }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language?.startsWith('tr') ? 'tr' : 'en';
  const [amount, setAmount] = useState(toInput(entry.amount, lang));
  const [date, setDate] = useState(entry.due_date || today());
  const minor = parseMoney(amount);
  const isNew = !entry.id;
  async function save() {
    if (minor == null || !date) return;
    if (isNew) await addPayment(plan, { kind: 'extra', idx: entry.idx, amount: minor, due_date: date });
    else await updateRow('payments', entry.id, { amount: minor, due_date: date });
    onClose();
  }
  async function remove() {
    const ok = await ask({ title: t('pay.removeEntryTitle'), confirmLabel: t('common.delete'), danger: true });
    if (!ok) return;
    await deleteRow('payments', entry.id);
    onClose();
  }
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={isNew ? t('pay.addEntry') : t('pay.editEntry')}
      footer={
        <>
          {!isNew && <Button variant="ghost" icon="trash" onClick={remove} aria-label={t('common.delete')} />}
          <Button variant="secondary" className="flex-1" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button className="flex-1" onClick={save} disabled={minor == null || !date}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Input label={t('pay.amount', { currency: plan.currency })} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} error={amount && minor == null ? t('pay.badAmount') : ''} autoFocus />
        <DateInput label={t('pay.dueDate')} value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
    </Modal>
  );
}

/** Create a plan, or edit one. Terms (amounts, months) can change only while nothing is paid. */
function PlanEditor({ plan, payments = [], clientId, providerId, onClose }) {
  const { t, i18n } = useTranslation();
  const fmt = useFmt();
  const lang = i18n.language?.startsWith('tr') ? 'tr' : 'en';
  const provider = useLiveQuery(() => db.provider_profiles.get(providerId), [providerId]);
  const plans = usePlans(clientId, providerId);
  const locked = payments.some((p) => !p.is_deleted && p.status === 'paid');
  const [title, setTitle] = useState(plan?.title || '');
  const [currency, setCurrency] = useState(plan?.currency || null);
  const [total, setTotal] = useState(plan ? toInput(plan.total, lang) : '');
  const [down, setDown] = useState(plan ? toInput(plan.down_payment, lang) : '');
  const [downDate, setDownDate] = useState(plan?.down_payment_date || today());
  const [months, setMonths] = useState(plan?.installments ?? 6);
  const [firstDue, setFirstDue] = useState(plan?.first_due_date || format(addMonths(new Date(), 1), 'yyyy-MM-dd'));
  const [planId, setPlanId] = useState(plan?.plan_plan_id || '');
  const [status, setStatus] = useState(plan?.status || 'active');
  const [notes, setNotes] = useState(plan?.notes || '');
  const [busy, setBusy] = useState(false);
  const cur = currency || provider?.currency || 'TRY';

  const totalMinor = parseMoney(total);
  const downMinor = down === '' ? 0 : parseMoney(down);
  const count = Math.max(0, Math.min(240, Number(months) || 0));
  const errors = {
    total: total && totalMinor == null ? t('pay.badAmount') : '',
    down: down && downMinor == null ? t('pay.badAmount') : downMinor > (totalMinor || 0) ? t('pay.downTooBig') : '',
  };
  const valid = title.trim() && totalMinor > 0 && downMinor != null && downMinor <= totalMinor;
  const preview = useMemo(
    () => (valid ? buildSchedule({ total: totalMinor, down: downMinor, downDate, count, firstDue }) : []),
    [valid, totalMinor, downMinor, downDate, count, firstDue]
  );
  const monthly = valid ? monthlyAmount(totalMinor, downMinor, count) : 0;
  const last = preview.length ? preview[preview.length - 1].amount : 0;

  async function save() {
    if (!valid) return;
    setBusy(true);
    const terms = {
      currency: cur,
      total: totalMinor,
      down_payment: downMinor,
      down_payment_date: downMinor > 0 ? downDate : '',
      installments: count,
      first_due_date: firstDue,
    };
    const meta = { title: title.trim(), notes: notes.trim(), plan_plan_id: planId || null, status };
    try {
      if (!plan) {
        await createPaymentPlan(providerId, clientId, { ...terms, ...meta });
      } else if (!locked) {
        const changed = Object.entries(terms).some(([k, v]) => (plan[k] ?? '') !== v);
        if (changed) await replanPaymentPlan(plan, payments, { ...terms, ...meta });
        else await updateRow('payment_plans', plan.id, meta);
      } else {
        await updateRow('payment_plans', plan.id, { ...meta, total: totalMinor });
      }
      toast(t('pay.saved'), { kind: 'success' });
      onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={plan ? t('pay.editPlan') : t('pay.newPlan')}
      footer={
        <>
          <Button variant="secondary" className="flex-1" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button className="flex-1" onClick={save} busy={busy} disabled={!valid}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input label={t('pay.planTitle')} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('pay.planTitlePh')} autoFocus={!plan} />
        {locked && (
          <p className="flex gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
            <Icon name="lock" size={16} className="mt-0.5" />
            {t('pay.lockedHint')}
          </p>
        )}
        <div className="grid grid-cols-[1fr_auto] gap-3">
          <Input label={t('pay.total')} inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} placeholder="0" error={errors.total} />
          <Select label={t('profile.currency')} value={cur} onChange={(e) => setCurrency(e.target.value)} disabled={locked}>
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </div>
        {!locked && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Input label={t('pay.downPayment')} optional inputMode="decimal" value={down} onChange={(e) => setDown(e.target.value)} placeholder="0" error={errors.down} />
              <DateInput label={t('pay.downDate')} value={downDate} onChange={(e) => setDownDate(e.target.value)} disabled={!downMinor} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-medium text-neutral-700 dark:text-neutral-300">{t('pay.months')}</span>
                <div className="flex items-center gap-2">
                  <Button variant="secondary" className="!w-11 !px-0" onClick={() => setMonths(Math.max(0, count - 1))} aria-label="−">
                    −
                  </Button>
                  <input
                    type="number"
                    min={0}
                    max={240}
                    value={months}
                    onChange={(e) => setMonths(e.target.value)}
                    className="h-11 w-full min-w-0 rounded-xl border border-neutral-300 bg-transparent text-center text-lg font-semibold outline-none focus:border-accent dark:border-neutral-700"
                  />
                  <Button variant="secondary" className="!w-11 !px-0" onClick={() => setMonths(count + 1)} aria-label="+">
                    +
                  </Button>
                </div>
              </div>
              <DateInput label={t('pay.firstDue')} value={firstDue} onChange={(e) => setFirstDue(e.target.value)} disabled={!count} />
            </div>
          </>
        )}

        {valid && !locked && (
          <div className="rounded-2xl bg-neutral-50 p-4 dark:bg-neutral-800/60">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="text-sm text-neutral-500">{count ? t('pay.monthlyIs') : t('pay.restAtOnce')}</span>
              <span className="text-2xl font-semibold tabular-nums text-accent-dark dark:text-accent-light">
                {count ? fmt.money(monthly, cur) : fmt.money(totalMinor - downMinor, cur)}
                {count > 0 && <span className="ml-1 text-sm font-normal text-neutral-500">× {count}</span>}
              </span>
            </div>
            {count > 1 && last !== monthly && <p className="mt-1 text-xs text-neutral-500">{t('pay.lastDiffers', { amount: fmt.money(last, cur) })}</p>}
            <ul className="mt-3 max-h-52 overflow-y-auto text-sm">
              {preview.map((p) => (
                <li key={`${p.kind}${p.idx}`} className="flex justify-between border-t border-neutral-200/70 py-1.5 first:border-0 dark:border-neutral-700/60">
                  <span className="text-neutral-600 dark:text-neutral-300">
                    {p.kind === 'down' ? t('pay.down') : t('pay.installmentN', { n: p.idx, total: count || 1 })} · {fmt.date(parseISO(p.due_date))}
                  </span>
                  <span className="font-medium tabular-nums">{fmt.money(p.amount, cur)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {plans.length > 0 && (
          <Select label={t('pay.forPlan')} optional value={planId} onChange={(e) => setPlanId(e.target.value)}>
            <option value="">—</option>
            {plans.map(({ plan: tp }) => (
              <option key={tp.id} value={tp.id}>
                {tp.title}
              </option>
            ))}
          </Select>
        )}
        {plan && (
          <Select label={t('pay.planStatus')} value={status} onChange={(e) => setStatus(e.target.value)}>
            {['active', 'completed', 'cancelled'].map((s) => (
              <option key={s} value={s}>
                {t(`pay.status.${s}`)}
              </option>
            ))}
          </Select>
        )}
        <Textarea label={t('pay.notes')} optional rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} hint={t('pay.notesHint')} />
      </div>
    </Modal>
  );
}
