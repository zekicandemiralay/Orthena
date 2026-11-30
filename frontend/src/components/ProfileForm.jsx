import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { format } from 'date-fns';
import Icon from './Icons';
import { Avatar, Button, Input, Select, Textarea, DateInput } from './ui';
import { photoFromFile } from '../lib/image';
import { isEmail, isValidTckn } from '../lib/people';
import { toast } from '../store/uiStore';

export const CLIENT_FIELDS = [
  'first_name',
  'last_name',
  'birth_date',
  'gender',
  'national_id',
  'phone',
  'email',
  'address',
  'city',
  'blood_type',
  'allergies',
  'conditions',
  'medications',
  'emergency_name',
  'emergency_phone',
  'photo',
];

const BLOOD = ['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', '0+', '0-'];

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

  const today = format(new Date(), 'yyyy-MM-dd');
  const errors = {
    first_name: requireBasics && !v.first_name.trim() ? t('profile.required') : '',
    last_name: requireBasics && !v.last_name.trim() ? t('profile.required') : '',
    birth_date: requireBasics && !v.birth_date ? t('profile.required') : v.birth_date && (v.birth_date > today || v.birth_date < '1900-01-01') ? t('profile.badDate') : '',
    national_id: v.national_id && !isValidTckn(v.national_id) ? t('profile.badTckn') : '',
    email: v.email && !isEmail(v.email) ? t('profile.badEmail') : '',
  };
  const invalid = Object.values(errors).some(Boolean);
  const err = (k) => (tried || (k !== 'first_name' && k !== 'last_name' && k !== 'birth_date') ? errors[k] : '');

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
        <DateInput label={t('profile.birthDate')} max={today} value={v.birth_date} onChange={set('birth_date')} error={err('birth_date')} />
        <Select label={t('profile.gender')} optional value={v.gender} onChange={set('gender')}>
          <option value="">{t('profile.genders.none')}</option>
          <option value="female">{t('profile.genders.female')}</option>
          <option value="male">{t('profile.genders.male')}</option>
          <option value="other">{t('profile.genders.other')}</option>
        </Select>
      </Group>

      <Group title={t('profile.contact')} icon="phone">
        <Input
          label={t('profile.nationalId')}
          optional
          inputMode="numeric"
          maxLength={11}
          value={v.national_id}
          onChange={(e) => setV((s) => ({ ...s, national_id: e.target.value.replace(/\D/g, '').slice(0, 11) }))}
          error={err('national_id')}
          hint={t('profile.nationalIdHint')}
        />
        <Input label={t('profile.phone')} optional type="tel" value={v.phone} onChange={set('phone')} autoComplete="tel" placeholder="+90 5xx xxx xx xx" />
        <Input label={t('profile.email')} optional type="email" value={v.email} onChange={set('email')} autoComplete="email" error={err('email')} />
        <Input label={t('profile.city')} optional value={v.city} onChange={set('city')} autoComplete="address-level2" />
        <Textarea label={t('profile.address')} optional className="sm:col-span-2" rows={2} value={v.address} onChange={set('address')} autoComplete="street-address" />
      </Group>

      <Group title={t('profile.health')} icon="heart" hint={t('profile.healthHint')}>
        <Select label={t('profile.bloodType')} optional value={v.blood_type} onChange={set('blood_type')}>
          {BLOOD.map((b) => (
            <option key={b} value={b}>
              {b || t('profile.unknown')}
            </option>
          ))}
        </Select>
        <Textarea label={t('profile.allergies')} optional rows={2} value={v.allergies} onChange={set('allergies')} placeholder={t('profile.allergiesPh')} />
        <Textarea label={t('profile.conditions')} optional rows={2} value={v.conditions} onChange={set('conditions')} placeholder={t('profile.conditionsPh')} />
        <Textarea label={t('profile.medications')} optional rows={2} value={v.medications} onChange={set('medications')} placeholder={t('profile.medicationsPh')} />
      </Group>

      <Group title={t('profile.emergency')} icon="alert">
        <Input label={t('profile.emergencyName')} optional value={v.emergency_name} onChange={set('emergency_name')} />
        <Input label={t('profile.emergencyPhone')} optional type="tel" value={v.emergency_phone} onChange={set('emergency_phone')} />
      </Group>

      <Button type="submit" size="lg" busy={busy} className="sm:self-end sm:px-8">
        {saveLabel || t('common.save')}
      </Button>
    </form>
  );
}
