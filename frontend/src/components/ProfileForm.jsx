import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Icon from './Icons';
import { Avatar, Button, Input, Textarea } from './ui';
import { photoFromFile } from '../lib/image';
import { isEmail } from '../lib/people';
import { toast } from '../store/uiStore';

// Only what booking needs: no ID number, birth date or anything sensitive.
export const CLIENT_FIELDS = ['first_name', 'last_name', 'phone', 'email', 'address', 'city', 'photo'];

/** Round photo with a "change" button. */
export function PhotoPicker({ name, photo, onChange, size = 96, recommend }) {
  const { t } = useTranslation();
  const input = useRef(null);
  async function pick(file) {
    if (!file) return;
    try {
      onChange(await photoFromFile(file));
    } catch {
      toast(t('profile.photoFailed'), { kind: 'error' });
    }
  }
  return (
    <div className="flex items-center gap-4">
      <button type="button" onClick={() => input.current?.click()} className="group relative rounded-full" aria-label={t('profile.changePhoto')}>
        {photo ? (
          <Avatar name={name} photo={photo} size={size} />
        ) : (
          <span
            className="flex items-center justify-center rounded-full border-2 border-dashed border-neutral-300 bg-neutral-50 text-neutral-400 transition group-hover:border-accent group-hover:text-accent dark:border-neutral-700 dark:bg-neutral-800"
            style={{ width: size, height: size }}
          >
            <Icon name="camera" size={size / 3} />
          </span>
        )}
        <span className="absolute bottom-0 right-0 flex h-8 w-8 items-center justify-center rounded-full bg-accent text-white shadow ring-2 ring-white dark:ring-neutral-900">
          <Icon name={photo ? 'edit' : 'plus'} size={15} />
        </span>
      </button>
      <div className="min-w-0 text-sm">
        <p className="font-medium">{t('profile.photo')}</p>
        <p className="text-neutral-500">{recommend ? t('profile.photoRecommended') : t('profile.photoHint')}</p>
        {photo && (
          <button type="button" onClick={() => onChange('')} className="mt-1 text-xs font-medium text-rose-600 hover:underline">
            {t('profile.removePhoto')}
          </button>
        )}
      </div>
      <input ref={input} type="file" accept="image/*" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
    </div>
  );
}

function Group({ title, icon, children, hint }) {
  return (
    <fieldset className="rounded-2xl border border-neutral-200 p-4 dark:border-neutral-800">
      <legend className="flex items-center gap-1.5 px-1.5 text-sm font-semibold text-neutral-700 dark:text-neutral-200">
        <Icon name={icon} size={15} className="text-accent" />
        {title}
      </legend>
      {hint && <p className="-mt-1 mb-3 text-xs text-neutral-500">{hint}</p>}
      <div className="grid gap-3.5 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

/**
 * The client's personal information. Calls onSave(changedFields) with only
 * what changed (each field merges independently on the server).
 */
export default function ProfileForm({ profile, onSave, saveLabel, busy, requireBasics = true, showPhoto = true, extra }) {
  const { t } = useTranslation();
  const [v, setV] = useState(() => Object.fromEntries(CLIENT_FIELDS.map((f) => [f, profile?.[f] ?? ''])));
  const [tried, setTried] = useState(false);
  const set = (k) => (e) => setV((s) => ({ ...s, [k]: e?.target ? e.target.value : e }));

  const errors = {
    first_name: requireBasics && !v.first_name.trim() ? t('profile.required') : '',
    last_name: requireBasics && !v.last_name.trim() ? t('profile.required') : '',
    email: v.email && !isEmail(v.email) ? t('profile.badEmail') : '',
  };
  const invalid = Object.values(errors).some(Boolean);
  const err = (k) => (tried || (k !== 'first_name' && k !== 'last_name') ? errors[k] : '');

  function submit(e) {
    e.preventDefault();
    setTried(true);
    if (invalid) {
      toast(t('profile.fixErrors'), { kind: 'error' });
      return;
    }
    const clean = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === 'string' && k !== 'photo' ? x.trim() : x]));
    const changed = Object.fromEntries(Object.entries(clean).filter(([k, x]) => (profile?.[k] ?? '') !== x));
    onSave(changed);
  }

  const name = [v.first_name, v.last_name].filter(Boolean).join(' ');
  return (
    <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
      {showPhoto && <PhotoPicker name={name} photo={v.photo} onChange={set('photo')} recommend />}
      {extra}
      <Group title={t('profile.personal')} icon="user">
        <Input label={t('profile.firstName')} value={v.first_name} onChange={set('first_name')} autoComplete="given-name" error={err('first_name')} />
        <Input label={t('profile.lastName')} value={v.last_name} onChange={set('last_name')} autoComplete="family-name" error={err('last_name')} />
      </Group>

      <Group title={t('profile.contact')} icon="phone">
        <Input label={t('profile.phone')} optional type="tel" value={v.phone} onChange={set('phone')} autoComplete="tel" placeholder="+90 5xx xxx xx xx" />
        <Input label={t('profile.email')} optional type="email" value={v.email} onChange={set('email')} autoComplete="email" error={err('email')} />
        <Input label={t('profile.city')} optional value={v.city} onChange={set('city')} autoComplete="address-level2" />
        <Textarea label={t('profile.address')} optional className="sm:col-span-2" rows={2} value={v.address} onChange={set('address')} autoComplete="street-address" />
      </Group>

      <Button type="submit" size="lg" busy={busy} className="sm:self-end sm:px-8">
        {saveLabel || t('common.save')}
      </Button>
    </form>
  );
}
