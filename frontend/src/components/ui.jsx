import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import Icon from './Icons';
import { initials } from '../lib/people';
import { isValidIsoDate, isoToText, textToIso, textToTime, typingDate, typingTime } from '../lib/dateText';

// The app's small set of building blocks, so screens stay consistent.

const cx = (...c) => c.filter(Boolean).join(' ');

export function Button({ variant = 'primary', size = 'md', icon, children, className = '', busy, ...rest }) {
  const base = 'inline-flex items-center justify-center gap-2 rounded-xl font-medium transition active:scale-[.98] disabled:pointer-events-none disabled:opacity-50';
  const sizes = { sm: 'h-9 px-3 text-sm', md: 'h-11 px-4 text-[15px]', lg: 'h-12 px-5 text-base' };
  const variants = {
    primary: 'bg-accent text-white shadow-sm hover:bg-accent-dark',
    secondary: 'bg-neutral-100 text-neutral-800 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-100 dark:hover:bg-neutral-700',
    ghost: 'text-neutral-600 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800',
    danger: 'bg-rose-600 text-white shadow-sm hover:bg-rose-700',
    'danger-soft': 'bg-rose-50 text-rose-700 hover:bg-rose-100 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/20',
    outline: 'border border-neutral-300 text-neutral-700 hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-200 dark:hover:bg-neutral-800',
  };
  return (
    <button type="button" className={cx(base, sizes[size], variants[variant], className)} disabled={busy || rest.disabled} {...rest}>
      {busy ? <Spinner size={size === 'sm' ? 14 : 16} /> : icon ? <Icon name={icon} size={size === 'sm' ? 16 : 18} /> : null}
      {children}
    </button>
  );
}

export function IconButton({ icon, label, className = '', size = 20, badge, ...rest }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className={cx('relative inline-flex h-10 w-10 items-center justify-center rounded-full text-neutral-600 transition hover:bg-neutral-100 active:scale-95 dark:text-neutral-300 dark:hover:bg-neutral-800', className)}
      {...rest}
    >
      <Icon name={icon} size={size} />
      {badge ? (
        <span className="absolute right-1 top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white ring-2 ring-white dark:ring-neutral-900">
          {badge > 99 ? '99+' : badge}
        </span>
      ) : null}
    </button>
  );
}

export function Spinner({ size = 18, className = '' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={cx('animate-spin', className)} aria-hidden>
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity=".25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export const inputClass =
  'w-full rounded-xl border border-neutral-300 bg-white px-3.5 py-2.5 text-[15px] text-neutral-900 outline-none transition placeholder:text-neutral-400 focus:border-accent focus:ring-2 focus:ring-accent/20 disabled:opacity-60 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100';

export function Field({ label, hint, error, children, optional, className = '', htmlFor }) {
  const { t } = useTranslation();
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      {label && (
        <label htmlFor={htmlFor} className="flex items-baseline justify-between text-sm font-medium text-neutral-700 dark:text-neutral-300">
          <span>{label}</span>
          {optional && <span className="text-xs font-normal text-neutral-400">{t('common.optional')}</span>}
        </label>
      )}
      {children}
      {error ? <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p> : hint ? <p className="text-xs text-neutral-500">{hint}</p> : null}
    </div>
  );
}

export function Input({ label, hint, error, optional, className = '', inputClassName = '', ...rest }) {
  const id = useId();
  return (
    <Field label={label} hint={hint} error={error} optional={optional} className={className} htmlFor={id}>
      <input id={id} className={cx(inputClass, error && 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20', inputClassName)} {...rest} />
    </Field>
  );
}

/**
 * A date, always shown and typed as dd.mm.yyyy (the browser's own date field
 * follows the device's region: mm/dd/yyyy on US-set devices). The calendar
 * button opens the device's date picker. `value` / onChange use YYYY-MM-DD and
 * onChange gets an event-like { target: { value } }, like a plain input.
 */
export function DateInput({ label, hint, error, optional, className = '', value, onChange, min, max, disabled }) {
  const { t } = useTranslation();
  const id = useId();
  const picker = useRef(null);
  const [text, setText] = useState(() => isoToText(value));
  const [bad, setBad] = useState(false);
  useEffect(() => {
    setText(isoToText(value));
    setBad(false);
  }, [value]);
  const emit = (iso) => onChange?.({ target: { value: iso } });
  const inRange = (iso) => (!min || iso >= min) && (!max || iso <= max);

  function type(e) {
    const next = typingDate(e.target.value, text);
    setText(next);
    setBad(false);
    if (!next) return emit('');
    const iso = next.length >= 10 ? textToIso(next) : null;
    if (iso && inRange(iso)) emit(iso);
  }
  function blur() {
    if (!text) return;
    const iso = textToIso(text);
    if (iso && inRange(iso)) {
      if (iso !== value) emit(iso);
      setText(isoToText(iso));
    } else setBad(true);
  }
  function openPicker() {
    const el = picker.current;
    if (!el) return;
    try {
      el.showPicker();
    } catch {
      el.focus();
      el.click();
    }
  }

  return (
    <Field label={label} hint={hint} error={error || (bad ? t('common.badDate') : '')} optional={optional} className={className} htmlFor={id}>
      <div className="relative">
        <input
          id={id}
          className={cx(inputClass, 'pr-12 tabular-nums', (error || bad) && 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20')}
          inputMode="numeric"
          autoComplete="off"
          placeholder={t('common.datePh')}
          value={text}
          onChange={type}
          onBlur={blur}
          disabled={disabled}
          maxLength={10}
        />
        <button
          type="button"
          onClick={openPicker}
          disabled={disabled}
          className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 disabled:opacity-40 dark:hover:bg-neutral-800"
          aria-label={t('common.pickDate')}
          title={t('common.pickDate')}
        >
          <Icon name="calendar" size={18} />
        </button>
        <input
          ref={picker}
          type="date"
          tabIndex={-1}
          aria-hidden
          value={isValidIsoDate(value) ? value : ''}
          min={min}
          max={max}
          onChange={(e) => e.target.value && emit(e.target.value)}
          className="pointer-events-none absolute bottom-0 right-0 h-px w-px opacity-0"
        />
      </div>
    </Field>
  );
}

/** A time of day, always 24-hour HH:MM (the browser's field shows 10:00 AM on US-set devices). */
export function TimeInput({ label, hint, error, optional, className = '', value, onChange, disabled }) {
  const { t } = useTranslation();
  const id = useId();
  const [text, setText] = useState(value || '');
  const [bad, setBad] = useState(false);
  useEffect(() => {
    setText(value || '');
    setBad(false);
  }, [value]);
  const emit = (v) => onChange?.({ target: { value: v } });

  function type(e) {
    const next = typingTime(e.target.value, text);
    setText(next);
    setBad(false);
    const time = next.length >= 4 ? textToTime(next) : null;
    if (time && next.length === 5) emit(time);
  }
  function blur() {
    const time = textToTime(text);
    if (time) {
      if (time !== value) emit(time);
      setText(time);
    } else if (text) setBad(true);
  }

  return (
    <Field label={label} hint={hint} error={error || (bad ? t('common.badTime') : '')} optional={optional} className={className} htmlFor={id}>
      <div className="relative">
        <input
          id={id}
          className={cx(inputClass, 'pr-11 tabular-nums', (error || bad) && 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/20')}
          inputMode="numeric"
          autoComplete="off"
          placeholder={t('common.timePh')}
          value={text}
          onChange={type}
          onBlur={blur}
          disabled={disabled}
          maxLength={5}
        />
        <Icon name="clock" size={18} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-neutral-400" />
      </div>
    </Field>
  );
}

export function Textarea({ label, hint, error, optional, className = '', rows = 3, ...rest }) {
  const id = useId();
  return (
    <Field label={label} hint={hint} error={error} optional={optional} className={className} htmlFor={id}>
      <textarea id={id} rows={rows} className={cx(inputClass, 'resize-y leading-relaxed')} {...rest} />
    </Field>
  );
}

export function Select({ label, hint, optional, className = '', children, ...rest }) {
  const id = useId();
  return (
    <Field label={label} hint={hint} optional={optional} className={className} htmlFor={id}>
      <div className="relative">
        <select id={id} className={cx(inputClass, 'appearance-none pr-9')} {...rest}>
          {children}
        </select>
        <Icon name="chevron-down" size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400" />
      </div>
    </Field>
  );
}

export function PasswordInput({ label, hint, error, autoComplete = 'current-password', className = '', ...rest }) {
  const { t } = useTranslation();
  const [show, setShow] = useState(false);
  const id = useId();
  return (
    <Field label={label} hint={hint} error={error} className={className} htmlFor={id}>
      <div className="relative">
        <input id={id} type={show ? 'text' : 'password'} autoComplete={autoComplete} className={cx(inputClass, 'pr-12', error && 'border-rose-400')} {...rest} />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
          aria-label={show ? t('auth.hidePassword') : t('auth.showPassword')}
          title={show ? t('auth.hidePassword') : t('auth.showPassword')}
        >
          <Icon name={show ? 'eye-off' : 'eye'} size={18} />
        </button>
      </div>
    </Field>
  );
}

export function Toggle({ checked, onChange, label, description, disabled }) {
  return (
    <label className={cx('flex cursor-pointer items-center justify-between gap-4 py-1', disabled && 'cursor-default opacity-60')}>
      <span className="min-w-0">
        <span className="block text-[15px] text-neutral-800 dark:text-neutral-100">{label}</span>
        {description && <span className="mt-0.5 block text-xs text-neutral-500">{description}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={!!checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx('relative h-7 w-12 flex-shrink-0 rounded-full transition', checked ? 'bg-accent' : 'bg-neutral-300 dark:bg-neutral-700')}
      >
        <span className={cx('absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all', checked ? 'left-6' : 'left-1')} />
      </button>
    </label>
  );
}

export function Segmented({ value, onChange, options, className = '', size = 'md' }) {
  return (
    <div className={cx('inline-flex rounded-xl bg-neutral-100 p-1 dark:bg-neutral-800', className)} role="tablist">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            'flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-medium transition',
            size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3 py-2 text-sm',
            value === o.value
              ? 'bg-white text-neutral-900 shadow-sm dark:bg-neutral-950 dark:text-white'
              : 'text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200'
          )}
        >
          {o.icon && <Icon name={o.icon} size={size === 'sm' ? 14 : 16} />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Card({ children, className = '', as: As = 'div', ...rest }) {
  return (
    <As className={cx('rounded-2xl border border-neutral-200/80 bg-white shadow-soft dark:border-neutral-800 dark:bg-neutral-900', className)} {...rest}>
      {children}
    </As>
  );
}

export function Badge({ children, tone = 'neutral', className = '', icon }) {
  const tones = {
    neutral: 'bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300',
    accent: 'bg-accent-soft text-accent-dark dark:bg-accent/15 dark:text-accent-light',
    danger: 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300',
    warn: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
    ok: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
    info: 'bg-fuchsia-50 text-fuchsia-700 dark:bg-fuchsia-500/15 dark:text-fuchsia-300',
  };
  return (
    <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium', tones[tone], className)}>
      {icon && <Icon name={icon} size={12} strokeWidth={2.2} />}
      {children}
    </span>
  );
}

export function SectionTitle({ children, action, className = '' }) {
  return (
    <div className={cx('mb-2 flex items-center justify-between gap-2', className)}>
      <h2 className="text-[13px] font-semibold uppercase tracking-wide text-neutral-500">{children}</h2>
      {action}
    </div>
  );
}

export function EmptyState({ icon = 'info', title, text, action, className = '' }) {
  return (
    <div className={cx('flex flex-col items-center gap-2 px-6 py-10 text-center', className)}>
      <div className="mb-1 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent dark:bg-accent/15 dark:text-accent-light">
        <Icon name={icon} size={26} />
      </div>
      {title && <p className="font-semibold text-neutral-800 dark:text-neutral-100">{title}</p>}
      {text && <p className="max-w-sm text-sm text-neutral-500">{text}</p>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

const AVATAR_TONES = ['bg-purple-600', 'bg-fuchsia-600', 'bg-rose-500', 'bg-orange-500', 'bg-amber-600', 'bg-pink-600', 'bg-violet-500', 'bg-stone-600'];

export function Avatar({ name, photo, size = 40, className = '', ring }) {
  const tone = AVATAR_TONES[[...(name || '?')].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR_TONES.length];
  const style = { width: size, height: size, fontSize: Math.max(11, size * 0.38) };
  if (photo) {
    return <img src={photo} alt="" style={style} className={cx('flex-shrink-0 rounded-full object-cover', ring && 'ring-2 ring-white dark:ring-neutral-900', className)} />;
  }
  return (
    <span style={style} className={cx('flex flex-shrink-0 select-none items-center justify-center rounded-full font-semibold text-white', tone, ring && 'ring-2 ring-white dark:ring-neutral-900', className)}>
      {initials(name)}
    </span>
  );
}

/** Lock page scroll while a layer is open (counted, so nested layers work). */
let locks = 0;
function useScrollLock(active) {
  useEffect(() => {
    if (!active) return undefined;
    locks++;
    document.body.style.overflow = 'hidden';
    return () => {
      locks--;
      if (!locks) document.body.style.overflow = '';
    };
  }, [active]);
}

/**
 * Dialog: a bottom sheet on phones, a centred card on larger screens.
 * Escape and the backdrop close it (unless `dismissable` is false).
 */
// Open dialogs, newest last: Android's back button closes the top one
// (closeTopModal), whichever component opened it.
const modalStack = [];

/** Close the top-most open dialog. False when none is open. */
export function closeTopModal() {
  const top = modalStack[modalStack.length - 1];
  if (!top) return false;
  top.current?.(); // a dialog that can't be dismissed (busy) swallows the press
  return true;
}

export function Modal({ open, onClose, title, children, footer, size = 'md', dismissable = true, className = '', bodyClassName = '' }) {
  const { t } = useTranslation();
  const panel = useRef(null);
  const closeRef = useRef(null);
  closeRef.current = dismissable ? onClose : null;
  useScrollLock(open);
  useEffect(() => {
    if (!open) return undefined;
    const entry = closeRef;
    modalStack.push(entry);
    return () => {
      const i = modalStack.lastIndexOf(entry);
      if (i >= 0) modalStack.splice(i, 1);
    };
  }, [open]);
  useEffect(() => {
    if (!open || !dismissable) return undefined;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, dismissable, onClose]);
  if (!open) return null;
  const widths = { sm: 'sm:max-w-sm', md: 'sm:max-w-lg', lg: 'sm:max-w-2xl', xl: 'sm:max-w-4xl' };
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}>
      <div className="absolute inset-0 animate-fade bg-neutral-950/50 backdrop-blur-[2px]" onClick={() => dismissable && onClose?.()} />
      <div
        ref={panel}
        className={cx(
          'relative flex max-h-[92vh] w-full animate-up flex-col overflow-hidden rounded-t-3xl bg-white shadow-float sm:animate-pop sm:rounded-3xl dark:bg-neutral-900 dark:ring-1 dark:ring-neutral-800',
          widths[size],
          className
        )}
        style={{ paddingBottom: 'var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px))' }}
      >
        <div className="mx-auto mt-2 h-1 w-10 flex-shrink-0 rounded-full bg-neutral-300 sm:hidden dark:bg-neutral-700" />
        {(title || dismissable) && (
          <div className="flex flex-shrink-0 items-center gap-2 px-5 pb-2 pt-3 sm:pt-5">
            <div className="min-w-0 flex-1 text-lg font-semibold tracking-tight">{title}</div>
            {dismissable && <IconButton icon="x" label={t('common.close')} onClick={onClose} className="-mr-2" />}
          </div>
        )}
        <div className={cx('min-h-0 flex-1 overflow-y-auto px-5 pb-5', bodyClassName)}>{children}</div>
        {footer && <div className="flex flex-shrink-0 gap-2 border-t border-neutral-100 px-5 py-3 dark:border-neutral-800">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

/** Pick one item from a list in a popup (with search for long lists). */
export function PopupList({ open, onClose, title, items, value, onPick, searchable, emptyText, footer }) {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  useEffect(() => {
    if (open) setQ('');
  }, [open]);
  const shown = q ? items.filter((i) => `${i.label} ${i.sub || ''}`.toLocaleLowerCase('tr').includes(q.toLocaleLowerCase('tr'))) : items;
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm" bodyClassName="!px-2">
      {searchable && (
        <div className="px-3 pb-2">
          <div className="relative">
            <Icon name="search" size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('common.search')} className={cx(inputClass, 'pl-10')} />
          </div>
        </div>
      )}
      <div className="flex flex-col">
        {shown.map((i) => (
          <button
            key={i.value ?? 'none'}
            type="button"
            onClick={() => {
              onPick(i.value, i);
              onClose();
            }}
            className={cx(
              'flex items-center gap-3 rounded-xl px-3 py-3 text-left transition hover:bg-neutral-100 dark:hover:bg-neutral-800',
              value === i.value && 'bg-accent-soft dark:bg-accent/10'
            )}
          >
            {i.leading}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-medium">{i.label}</span>
              {i.sub && <span className="block truncate text-xs text-neutral-500">{i.sub}</span>}
            </span>
            {value === i.value && <Icon name="check" size={18} className="text-accent" />}
          </button>
        ))}
        {!shown.length && <p className="px-3 py-6 text-center text-sm text-neutral-500">{emptyText || t('common.nothingFound')}</p>}
      </div>
      {footer && <div className="px-3 pt-2">{footer}</div>}
    </Modal>
  );
}

/** A button that looks like an input and opens a PopupList. */
export function PickerField({ label, optional, placeholder, display, leading, onOpen, hint, error, className = '' }) {
  return (
    <Field label={label} optional={optional} hint={hint} error={error} className={className}>
      <button type="button" onClick={onOpen} className={cx(inputClass, 'flex items-center gap-2.5 text-left', !display && 'text-neutral-400')}>
        {leading}
        <span className="min-w-0 flex-1 truncate">{display || placeholder}</span>
        <Icon name="chevron-down" size={16} className="text-neutral-400" />
      </button>
    </Field>
  );
}

export const VenueDot = ({ color, size = 10 }) => (
  <span className="inline-block flex-shrink-0 rounded-full" style={{ width: size, height: size, background: color || '#7e22ce' }} />
);
