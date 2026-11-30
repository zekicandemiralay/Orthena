import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../lib/db';
import { useVenues, useMe, useMyProviders } from '../lib/hooks';
import { saveVenue, saveProfile, updateRow } from '../lib/data';
import { toast } from '../store/uiStore';
import ProfileForm, { PhotoPicker } from '../components/ProfileForm';
import { Avatar, Button, Card, VenueDot, Input, PickerField, PopupList, Select, Spinner } from '../components/ui';
import Icon from '../components/Icons';
import { CURRENCIES } from '../lib/money';
import { useSyncStore } from '../lib/sync';
import { setupDone } from '../store/setupStore';
import { serverIso } from '../lib/clock';

/** First run after activation: the account fills in who they are. */
export default function Setup() {
  const me = useMe();
  return me?.kind === 'provider' ? <ProviderSetup /> : <ClientSetup />;
}

function Frame({ title, intro, children }) {
  return (
    <div className="min-h-full bg-gradient-to-b from-teal-50 to-white pb-16 dark:from-neutral-950 dark:to-neutral-950">
      <div className="mx-auto max-w-2xl px-4 pt-8" style={{ paddingTop: 'calc(2rem + env(safe-area-inset-top))' }}>
        <div className="mb-6 flex items-center gap-3">
          <img src="/logo.png" alt="" className="h-12 w-12 rounded-2xl shadow-soft" />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
            <p className="text-sm text-neutral-500">{intro}</p>
          </div>
        </div>
        {children}
      </div>
    </div>
  );
}

function Waiting() {
  const { t } = useTranslation();
  const status = useSyncStore((s) => s.status);
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-3 p-8 text-center text-neutral-500">
      <Spinner size={28} className="text-accent" />
      {status === 'offline' || status === 'error' ? t('setup.waitingOffline') : t('setup.loading')}
    </div>
  );
}

function ClientSetup() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const me = useMe();
  const profile = useLiveQuery(() => db.client_profiles.get(me.id), [me.id], undefined);
  const { providers } = useMyProviders();
  const creator = providers.find((d) => d.link.created_by_provider) || providers[0];
  const venues = useVenues(creator?.link.provider_id);
  const [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!profile) return <Waiting />;

  const venue = venues.find((c) => c.id === creator?.link.venue_id);

  async function save(changed) {
    setBusy(true);
    await saveProfile('client', me.id, { ...changed, completed_at: serverIso() });
    setBusy(false);
    toast(t('setup.done'), { kind: 'success' });
    setupDone();
    navigate('/', { replace: true });
  }

  return (
    <Frame title={t('setup.welcome', { username: me.username })} intro={t('setup.clientIntro')}>
      {creator && (
        <Card className="mb-5 p-4">
          <div className="flex items-center gap-3">
            <Avatar name={creator.name} photo={creator.profile?.photo} size={48} />
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-wide text-neutral-500">{t('setup.createdBy')}</p>
              <p className="truncate text-lg font-semibold">{creator.name}</p>
              {creator.profile?.specialty && <p className="truncate text-sm text-neutral-500">{creator.profile.specialty}</p>}
            </div>
          </div>
          <PickerField
            className="mt-4"
            label={t('setup.whichVenue')}
            placeholder={venues.length ? t('setup.pickVenue') : t('setup.noVenues')}
            display={venue?.name}
            leading={venue ? <VenueDot color={venue.color} /> : <Icon name="venue" size={18} className="text-neutral-400" />}
            onOpen={() => venues.length && setPicker(true)}
          />
          <PopupList
            open={picker}
            onClose={() => setPicker(false)}
            title={t('setup.whichVenue')}
            value={creator.link.venue_id}
            onPick={(v) => updateRow('links', creator.link.id, { venue_id: v })}
            items={venues.map((c) => ({ value: c.id, label: c.name, sub: c.address, leading: <VenueDot color={c.color} size={14} /> }))}
          />
        </Card>
      )}
      <Card className="p-4 sm:p-6">
        <ProfileForm profile={profile} onSave={save} busy={busy} saveLabel={t('setup.finish')} />
      </Card>
    </Frame>
  );
}

const TITLES = ['Dr.', 'Dt.', 'Uzm. Dr.', 'Op. Dr.', 'Doç. Dr.', 'Prof. Dr.', ''];

export function ProviderProfileFields({ v, set }) {
  const { t } = useTranslation();
  return (
    <div className="grid gap-3.5 sm:grid-cols-2">
      <Select label={t('profile.title')} value={v.title} onChange={set('title')}>
        {TITLES.map((x) => (
          <option key={x} value={x}>
            {x || t('profile.noTitle')}
          </option>
        ))}
      </Select>
      <Input label={t('profile.specialty')} optional value={v.specialty} onChange={set('specialty')} placeholder={t('profile.specialtyPh')} />
      <Input label={t('profile.firstName')} value={v.first_name} onChange={set('first_name')} />
      <Input label={t('profile.lastName')} value={v.last_name} onChange={set('last_name')} />
      <Input label={t('profile.phone')} optional type="tel" value={v.phone} onChange={set('phone')} />
      <Input label={t('profile.email')} optional type="email" value={v.email} onChange={set('email')} />
      <Select label={t('profile.currency')} value={v.currency} onChange={set('currency')} hint={t('profile.currencyHint')}>
        {CURRENCIES.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </Select>
    </div>
  );
}

function ProviderSetup() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const me = useMe();
  const profile = useLiveQuery(() => db.provider_profiles.get(me.id), [me.id], undefined);
  const venues = useVenues(me.id);
  if (!profile) return <Waiting />;
  const done = () => {
    setupDone();
    navigate('/', { replace: true });
  };
  return <ProviderSetupForm profile={profile} hasVenues={venues.length > 0} onDone={done} me={me} t={t} />;
}

function ProviderSetupForm({ profile, hasVenues, onDone, me, t }) {
  const [v, setV] = useState({
    title: profile.title ?? 'Dr.',
    first_name: profile.first_name || '',
    last_name: profile.last_name || '',
    specialty: profile.specialty || '',
    phone: profile.phone || '',
    email: profile.email || '',
    currency: profile.currency || 'TRY',
    photo: profile.photo || '',
  });
  const [venue, setVenue] = useState({ name: '', address: '' });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setV((s) => ({ ...s, [k]: e?.target ? e.target.value : e }));
  const ok = v.first_name.trim() && v.last_name.trim();

  async function save(e) {
    e.preventDefault();
    if (!ok) return;
    setBusy(true);
    const changed = Object.fromEntries(Object.entries(v).filter(([k, x]) => (profile[k] ?? '') !== x));
    if (Object.keys(changed).length) await saveProfile('provider', me.id, changed);
    if (!hasVenues && venue.name.trim()) await saveVenue(me.id, { name: venue.name.trim(), address: venue.address.trim(), color: '#0d9488', sort_order: 0 });
    setBusy(false);
    onDone();
  }

  const name = [v.title, v.first_name, v.last_name].filter(Boolean).join(' ');
  return (
    <Frame title={t('setup.welcomeProvider')} intro={t('setup.providerIntro')}>
      <form onSubmit={save} className="flex flex-col gap-5">
        <Card className="flex flex-col gap-5 p-4 sm:p-6">
          <PhotoPicker name={name} photo={v.photo} onChange={set('photo')} />
          <ProviderProfileFields v={v} set={set} />
        </Card>
        {!hasVenues && (
          <Card className="p-4 sm:p-6">
            <h2 className="mb-1 flex items-center gap-2 font-semibold">
              <Icon name="venue" size={18} className="text-accent" />
              {t('setup.firstVenue')}
            </h2>
            <p className="mb-4 text-sm text-neutral-500">{t('setup.firstVenueHint')}</p>
            <div className="grid gap-3.5 sm:grid-cols-2">
              <Input label={t('venues.name')} value={venue.name} onChange={(e) => setVenue((c) => ({ ...c, name: e.target.value }))} placeholder={t('venues.namePh')} />
              <Input label={t('venues.address')} optional value={venue.address} onChange={(e) => setVenue((c) => ({ ...c, address: e.target.value }))} />
            </div>
          </Card>
        )}
        <Button type="submit" size="lg" busy={busy} disabled={!ok} className="sm:self-end sm:px-8">
          {t('setup.finish')}
        </Button>
      </form>
    </Frame>
  );
}
