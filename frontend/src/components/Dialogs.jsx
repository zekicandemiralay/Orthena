import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import useUi from '../store/uiStore';
import Icon from './Icons';
import { Button, Modal, Textarea, Input } from './ui';

/**
 * Toasts: at the top on phones (like system notifications — at the bottom they
 * would cover the note box of an open sheet and the tab bar), bottom centre on
 * larger screens.
 */
export function Toasts() {
  const toasts = useUi((s) => s.toasts);
  const dismiss = useUi((s) => s.dismiss);
  return (
    <div className="pointer-events-none fixed inset-x-0 top-[calc(var(--safe-area-inset-top,env(safe-area-inset-top,0px))+0.5rem)] z-[60] flex flex-col items-center gap-2 px-3 md:bottom-6 md:top-auto">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className={`pointer-events-auto flex w-full max-w-md animate-pop items-start gap-3 rounded-2xl px-4 py-3 text-sm shadow-float ${
            t.kind === 'alert'
              ? 'bg-rose-600 text-white'
              : t.kind === 'error'
                ? 'bg-neutral-900 text-white ring-1 ring-rose-500/60 dark:bg-neutral-800'
                : t.kind === 'success'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-neutral-900 text-white dark:bg-neutral-800'
          }`}
        >
          <Icon
            name={t.kind === 'alert' ? 'bell' : t.kind === 'error' ? 'alert' : t.kind === 'success' ? 'check-circle' : 'info'}
            size={18}
            className="mt-0.5 opacity-90"
          />
          <span className="min-w-0 flex-1 leading-snug">{t.message}</span>
          {t.action && (
            <button
              className="-my-1 rounded-lg px-2 py-1 font-semibold underline-offset-2 hover:underline"
              onClick={() => {
                t.action.run();
                dismiss(t.id);
              }}
            >
              {t.action.label}
            </button>
          )}
          <button className="-m-1 rounded-lg p-1 opacity-70 hover:opacity-100" onClick={() => dismiss(t.id)} aria-label="×">
            <Icon name="x" size={16} />
          </button>
        </div>
      ))}
    </div>
  );
}

/** The one confirm dialog, driven by uiStore.ask(). */
export function ConfirmDialog() {
  const { t } = useTranslation();
  const c = useUi((s) => s.confirm);
  const answer = useUi((s) => s.answer);
  const [text, setText] = useState('');
  useEffect(() => setText(c?.input?.value || ''), [c]);
  if (!c) return null;
  const submit = () => answer(c.input ? { value: text.trim() } : true);
  return (
    <Modal open onClose={() => answer(c.input ? null : false)} title={c.title} size="sm" className="z-[70]">
      {c.message && <p className="text-[15px] leading-relaxed text-neutral-600 dark:text-neutral-300">{c.message}</p>}
      {c.input &&
        (c.input.multiline ? (
          <Textarea
            className="mt-4"
            label={c.input.label}
            placeholder={c.input.placeholder}
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={3}
            autoFocus
            optional={c.input.optional}
          />
        ) : (
          <Input className="mt-4" label={c.input.label} placeholder={c.input.placeholder} value={text} onChange={(e) => setText(e.target.value)} autoFocus />
        ))}
      <div className="mt-6 flex gap-2">
        <Button variant="secondary" className="flex-1" onClick={() => answer(c.input ? null : false)}>
          {c.cancelLabel || t('common.cancel')}
        </Button>
        <Button variant={c.danger ? 'danger' : 'primary'} className="flex-1" onClick={submit} disabled={c.input?.required && !text.trim()}>
          {c.confirmLabel || t('common.ok')}
        </Button>
      </div>
    </Modal>
  );
}
