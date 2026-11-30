import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Button, VenueDot, Input, Modal, PickerField, PopupList, Segmented } from './ui';
import Icon from './Icons';
import { ActivationCard } from './Qr';
import { api, isNetworkError } from '../lib/api';
import { syncNow } from '../lib/sync';
import { suggestUsername, USERNAME_RE } from '../lib/people';
import { useVenues, useMe } from '../lib/hooks';
import { errorText as anyErrorText } from '../lib/errors';

/**
 * Provider adds a client: either a NEW account (provider picks the username, gets
 * a QR + code to hand over), or an EXISTING client by username (they approve
 * the request in their own app).
 */
export default function AddClientDialog({ open, onClose }) {
  const { t } = useTranslation();
  const [mode, setMode] = useState('new');
  useEffect(() => {
    if (open) setMode('new');
  }, [open]);
  return (
    <Modal open={open} onClose={onClose} title={t('clients.add')}>
      <Segmented
        className="mb-5 w-full"
        value={mode}
        onChange={setMode}
        options={[
          { value: 'new', label: t('clients.newAccount'), icon: 'user-plus' },
          { value: 'existing', label: t('clients.existingAccount'), icon: 'link' },
        ]}
      />
      {mode === 'new' ? <NewClient onClose={onClose} /> : <ExistingClient onClose={onClose} />}
    </Modal>
  );
}

function errorText(t, e) {
  if (isNetworkError(e)) return t('clients.needsConnection');
  if (e.code === 'taken') return t('clients.taken');
  if (e.code === 'invalid_username') return t('clients.invalidUsername');
  if (e.code === 'not_found') return t('clients.notFound');
  if (e.code === 'already_linked') return t('clients.alreadyLinked');
  if (e.code === 'already_requested') return t('clients.alreadyRequested');
  return anyErrorText(t, e);
}

function NewClient({ onClose }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const me = useMe();
  const venues = useVenues(me?.id);
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [username, setUsername] = useState('');
  const [touched, setTouched] = useState(false);
  const [avail, setAvail] = useState(null); // null | 'checking' | 'ok' | 'taken' | 'invalid'
  const [venueId, setVenueId] = useState(null);
  const [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState(null);

  useEffect(() => {
    if (venueId == null && venues.length === 1) setVenueId(venues[0].id);
  }, [venues, venueId]);

  // Suggest a username from the name until the provider types their own.
  useEffect(() => {
    if (!touched) setUsername(suggestUsername(first, last));
  }, [first, last, touched]);

  // Availability, checked shortly after typing stops.
  useEffect(() => {
    const u = username.trim().toLowerCase();
    if (!u) return setAvail(null);
    if (!USERNAME_RE.test(u)) return setAvail('invalid');
    setAvail('checking');
    const timer = setTimeout(async () => {
      try {
        const r = await api(`/api/provider/username?u=${encodeURIComponent(u)}`);
        setAvail(r.available ? 'ok' : r.valid ? 'taken' : 'invalid');
      } catch {
        setAvail(null);
      }
    }, 350);
    return () => clearTimeout(timer);
  }, [username]);

  async function create(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const r = await api('/api/provider/clients', {
        method: 'POST',
        body: { username: username.trim(), first_name: first.trim(), last_name: last.trim(), venue_id: venueId },
      });
      setCreated(r);
      syncNow();
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  }

  if (created) {
    const name = [first, last].filter(Boolean).join(' ') || created.activation.username;
    return (
      <div>
        <div className="mb-4 flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2.5 text-sm text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200">
          <Icon name="check-circle" size={18} />
          {t('clients.created', { name })}
        </div>
        <ActivationCard activation={created.activation} name={name} />
        <div className="mt-6 flex gap-2">
          <Button variant="secondary" className="flex-1" onClick={onClose}>
            {t('common.done')}
          </Button>
          <Button
            className="flex-1"
            onClick={() => {
              onClose();
              navigate(`/clients/${created.client_id}`);
            }}
          >
            {t('clients.openClient')}
          </Button>
        </div>
      </div>
    );
  }

  const venue = venues.find((c) => c.id === venueId);
  const availHint = {
    checking: [t('clients.checking'), 'text-neutral-500'],
    ok: [t('clients.available'), 'text-emerald-600'],
    taken: [t('clients.taken'), 'text-rose-600'],
    invalid: [t('clients.invalidUsername'), 'text-rose-600'],
  }[avail];

  return (
    <form onSubmit={create} className="flex flex-col gap-4">
      <p className="text-sm text-neutral-500">{t('clients.newIntro')}</p>
      <div className="grid grid-cols-2 gap-3">
        <Input label={t('profile.firstName')} optional value={first} onChange={(e) => setFirst(e.target.value)} autoFocus />
        <Input label={t('profile.lastName')} optional value={last} onChange={(e) => setLast(e.target.value)} />
      </div>
      <div className="flex flex-col gap-1.5">
        <Input
          label={t('auth.username')}
          value={username}
          onChange={(e) => {
            setTouched(true);
            setUsername(e.target.value.toLowerCase().replace(/\s/g, ''));
          }}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          inputClassName="font-mono"
        />
        {availHint ? <p className={`text-xs ${availHint[1]}`}>{availHint[0]}</p> : <p className="text-xs text-neutral-500">{t('clients.usernameRules')}</p>}
      </div>
      <PickerField
        label={t('appt.venue')}
        optional
        placeholder={venues.length ? t('editor.pickVenue') : t('editor.noVenuesYet')}
        display={venue?.name}
        leading={venue ? <VenueDot color={venue.color} /> : <Icon name="venue" size={18} className="text-neutral-400" />}
        onOpen={() => venues.length && setPicker(true)}
        hint={t('clients.venueHint')}
      />
      <PopupList
        open={picker}
        onClose={() => setPicker(false)}
        title={t('editor.pickVenue')}
        value={venueId}
        onPick={setVenueId}
        items={venues.map((c) => ({ value: c.id, label: c.name, sub: c.address, leading: <VenueDot color={c.color} size={14} /> }))}
      />
      {error && <p className="rounded-xl bg-rose-50 px-3 py-2.5 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">{error}</p>}
      <Button type="submit" size="lg" icon="qr" busy={busy} disabled={avail !== 'ok'}>
        {t('clients.createAndQr')}
      </Button>
    </form>
  );
}

function ExistingClient({ onClose }) {
  const { t } = useTranslation();
  const [username, setUsername] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  async function request(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/api/provider/links', { method: 'POST', body: { username: username.trim() } });
      setSent(true);
      syncNow();
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  }

  if (sent) {
    return (
      <div className="flex flex-col items-center gap-3 py-4 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent">
          <Icon name="send" size={26} />
        </span>
        <p className="font-semibold">{t('clients.requestSent')}</p>
        <p className="max-w-xs text-sm text-neutral-500">{t('clients.requestSentText', { username })}</p>
        <Button className="mt-2" onClick={onClose}>
          {t('common.done')}
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={request} className="flex flex-col gap-4">
      <p className="text-sm text-neutral-500">{t('clients.existingIntro')}</p>
      <Input
        label={t('clients.theirUsername')}
        value={username}
        onChange={(e) => setUsername(e.target.value)}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        inputClassName="font-mono"
        autoFocus
      />
      {error && <p className="rounded-xl bg-rose-50 px-3 py-2.5 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">{error}</p>}
      <Button type="submit" size="lg" icon="send" busy={busy} disabled={!username.trim()}>
        {t('clients.sendRequest')}
      </Button>
    </form>
  );
}
