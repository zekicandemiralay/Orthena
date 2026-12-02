import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { format } from 'date-fns';
import { Badge, Button, Card, EmptyState, Input, Modal, Select, Textarea, Toggle, DateInput } from './ui';
import Icon from './Icons';
import { usePlans } from '../lib/hooks';
import { useFmt } from '../lib/format';
import { deleteRow, savePlanItem, savePlanPlan, updateRow } from '../lib/data';
import { ask } from '../store/uiStore';

const PLAN_TONE = { planned: 'info', in_progress: 'accent', completed: 'ok', cancelled: 'neutral' };

export default function Plans({ clientId, providerId, editable }) {
  const { t } = useTranslation();
  const plans = usePlans(clientId, providerId);
  const [editor, setEditor] = useState(null);
  return (
    <div className="flex flex-col gap-4">
      {editable && (
        <Button icon="plus" className="self-start" onClick={() => setEditor({})}>
          {t('plan.newPlan')}
        </Button>
      )}
      {!plans.length && <EmptyState icon="clipboard" title={t('plan.none')} text={editable ? t('plan.noneProvider') : t('plan.noneClient')} />}
      {plans.map(({ plan, items }) => (
        <PlanCard key={plan.id} plan={plan} items={items} editable={editable} onEdit={() => setEditor({ plan })} />
      ))}
      {editor && <PlanEditor plan={editor.plan} clientId={clientId} providerId={providerId} onClose={() => setEditor(null)} />}
    </div>
  );
}

function PlanCard({ plan, items, editable, onEdit }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  const [adding, setAdding] = useState('');
  const live = items.filter((i) => i.status !== 'cancelled');
  const done = live.filter((i) => i.status === 'done').length;
  const pct = live.length ? Math.round((done / live.length) * 100) : 0;

  async function toggle(item) {
    if (!editable) return;
    const nowDone = item.status !== 'done';
    await updateRow('plan_items', item.id, { status: nowDone ? 'done' : 'planned', done_date: nowDone ? format(new Date(), 'yyyy-MM-dd') : '' });
  }
  async function add(e) {
    e.preventDefault();
    if (!adding.trim()) return;
    await savePlanItem(plan, { title: adding.trim(), status: 'planned', sort_order: items.length });
    setAdding('');
  }
  async function editItem(item) {
    const res = await ask({ title: t('plan.editStep'), input: { label: t('plan.stepTitle'), value: item.title }, confirmLabel: t('common.save') });
    if (res?.value) await updateRow('plan_items', item.id, { title: res.value });
  }
  async function removeItem(item) {
    const ok = await ask({ title: t('plan.deleteStep'), message: item.title, confirmLabel: t('common.delete'), danger: true });
    if (ok) await deleteRow('plan_items', item.id);
  }

  return (
    <Card className="overflow-hidden">
      <div className="flex items-start gap-3 p-4">
        <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-2xl bg-fuchsia-50 text-fuchsia-600 dark:bg-fuchsia-500/15 dark:text-fuchsia-300">
          <Icon name="clipboard" size={22} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold">{plan.title}</h3>
            <Badge tone={PLAN_TONE[plan.status]}>{t(`plan.status.${plan.status}`)}</Badge>
            {editable && !plan.shared && (
              <Badge tone="warn" icon="lock">
                {t('plan.private')}
              </Badge>
            )}
          </div>
          {(plan.start_date || plan.end_date) && (
            <p className="mt-0.5 text-sm text-neutral-500">
              {plan.start_date ? fmt.date(plan.start_date) : '…'} – {plan.end_date ? fmt.date(plan.end_date) : '…'}
            </p>
          )}
        </div>
        {editable && <Button size="sm" variant="ghost" icon="edit" onClick={onEdit} aria-label={t('common.edit')} />}
      </div>
      {plan.description && <p className="whitespace-pre-wrap px-4 pb-3 text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">{plan.description}</p>}
      {live.length > 0 && (
        <div className="px-4 pb-3">
          <div className="mb-1 flex justify-between text-xs text-neutral-500">
            <span>{t('plan.progress')}</span>
            <span>{t('plan.stepsDone', { done, total: live.length })}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
            <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${pct}%` }} />
          </div>
        </div>
      )}
      <ul className="border-t border-neutral-100 dark:border-neutral-800">
        {items.map((item) => {
          const isDone = item.status === 'done';
          return (
            <li key={item.id} className="group flex items-center gap-3 border-b border-neutral-100 px-4 py-2.5 last:border-0 dark:border-neutral-800">
              <button
                type="button"
                disabled={!editable}
                onClick={() => toggle(item)}
                className={`flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full border-2 transition ${
                  isDone ? 'border-accent bg-accent text-white' : 'border-neutral-300 enabled:hover:border-accent dark:border-neutral-600'
                }`}
                aria-label={isDone ? t('plan.markPlanned') : t('plan.markDone')}
              >
                {isDone && <Icon name="check" size={14} strokeWidth={3} />}
              </button>
              <div className="min-w-0 flex-1">
                <p className={`text-[15px] ${isDone ? 'text-neutral-500 line-through' : ''}`}>{item.title}</p>
                {isDone && item.done_date && <p className="text-xs text-neutral-400">{t('plan.doneOn', { date: fmt.date(item.done_date) })}</p>}
              </div>
              {editable && (
                <div className="flex opacity-60 transition group-hover:opacity-100">
                  <button type="button" onClick={() => editItem(item)} className="rounded-lg p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800" aria-label={t('common.edit')}>
                    <Icon name="edit" size={15} />
                  </button>
                  <button type="button" onClick={() => removeItem(item)} className="rounded-lg p-1.5 hover:bg-neutral-100 dark:hover:bg-neutral-800" aria-label={t('common.delete')}>
                    <Icon name="trash" size={15} />
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {editable && (
        <form onSubmit={add} className="flex gap-2 border-t border-neutral-100 p-3 dark:border-neutral-800">
          <input
            value={adding}
            onChange={(e) => setAdding(e.target.value)}
            placeholder={t('plan.addStepPh')}
            className="min-w-0 flex-1 rounded-xl border border-neutral-200 bg-transparent px-3 py-2 text-sm outline-none focus:border-accent dark:border-neutral-700"
          />
          <Button type="submit" size="sm" icon="plus" disabled={!adding.trim()}>
            {t('plan.addStep')}
          </Button>
        </form>
      )}
    </Card>
  );
}

function PlanEditor({ plan, clientId, providerId, onClose }) {
  const { t } = useTranslation();
  const [v, setV] = useState({
    title: plan?.title || '',
    description: plan?.description || '',
    status: plan?.status || 'planned',
    start_date: plan?.start_date || format(new Date(), 'yyyy-MM-dd'),
    end_date: plan?.end_date || '',
    shared: plan ? !!plan.shared : true,
  });
  const set = (k) => (e) => setV((s) => ({ ...s, [k]: e?.target ? e.target.value : e }));
  async function save() {
    const fields = { ...v, title: v.title.trim(), description: v.description.trim(), shared: v.shared ? 1 : 0 };
    if (plan) {
      const changed = Object.fromEntries(Object.entries(fields).filter(([k, x]) => plan[k] !== x));
      if (Object.keys(changed).length) await savePlanPlan(providerId, clientId, { id: plan.id, ...changed });
    } else await savePlanPlan(providerId, clientId, fields);
    onClose();
  }
  async function remove() {
    const ok = await ask({ title: t('plan.deleteTitle'), message: t('plan.deleteMsg'), confirmLabel: t('common.delete'), danger: true });
    if (!ok) return;
    await deleteRow('plans', plan.id);
    onClose();
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={plan ? t('plan.editPlan') : t('plan.newPlan')}
      footer={
        <>
          {plan && <Button variant="ghost" icon="trash" onClick={remove} aria-label={t('common.delete')} />}
          <Button variant="secondary" className="flex-1" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button className="flex-1" onClick={save} disabled={!v.title.trim()}>
            {t('common.save')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Input label={t('plan.planTitle')} value={v.title} onChange={set('title')} placeholder={t('plan.planTitlePh')} autoFocus={!plan} />
        <Textarea label={t('plan.description')} optional rows={3} value={v.description} onChange={set('description')} />
        <div className="grid grid-cols-2 gap-3">
          <DateInput label={t('plan.start')} value={v.start_date} onChange={set('start_date')} />
          <DateInput label={t('plan.end')} optional value={v.end_date} onChange={set('end_date')} />
        </div>
        <Select label={t('plan.planStatus')} value={v.status} onChange={set('status')}>
          {['planned', 'in_progress', 'completed', 'cancelled'].map((s) => (
            <option key={s} value={s}>
              {t(`plan.status.${s}`)}
            </option>
          ))}
        </Select>
        <Toggle checked={v.shared} onChange={set('shared')} label={t('plan.sharedToggle')} description={t('plan.sharedHint')} />
      </div>
    </Modal>
  );
}
