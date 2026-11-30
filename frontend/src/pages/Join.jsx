import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import useAuthStore from '../store/authStore';
import { api } from '../lib/api';
import { errorText } from '../lib/errors';
import { syncNow } from '../lib/sync';
import { appName } from '../lib/appRole';
import { AuthError, AuthFrame } from './Welcome';
import { Avatar, Button, Spinner } from '../components/ui';
import { toast } from '../store/uiStore';

// A provider's join link: /j/<token>. Opened from a QR code, a message or a
// website. Shows who it belongs to, then connects the client. Someone not
// signed in yet signs up or signs in first; the link is remembered meanwhile.

const KEY = 'orthena_pending_join';

export const rememberJoin = (token) => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ token, at: Date.now() }));
  } catch {
    /* storage unavailable */
  }
};

/** The link a person opened before signing in (within a day), once. */
export function takePendingJoin() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    localStorage.removeItem(KEY);
    return v && Date.now() - v.at < 86400000 ? v.token : null;
  } catch {
    return null;
  }
}

/** The token in a join link (full URL, path or the bare token), or null. */
export function parseJoinLink(text) {
  const s = String(text || '').trim();
  const m = s.match(/\/j\/([\w-]{6,64})(?:[/?#]|$)/);
  if (m) return m[1];
  return /^[\w-]{8,64}$/.test(s) ? s : null;
}

export default function Join() {
  const { token } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const [provider, setProvider] = useState(undefined); // undefined loading, null invalid
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api(`/api/join/${encodeURIComponent(token)}`)
      .then((r) => setProvider(r.provider))
      .catch(() => setProvider(null));
  }, [token]);

  async function connect() {
    setBusy(true);
    setError('');
    try {
      await api('/api/client/join', { method: 'POST', body: { token } });
      await syncNow();
      toast(t('join.connected', { name: provider.name }), { kind: 'success' });
      navigate('/', { replace: true });
    } catch (ex) {
      if (ex.code === 'verify_email') {
        rememberJoin(token);
        navigate('/verify-email');
        return;
      }
      setError(errorText(t, ex, t('auth.needsConnection')));
    } finally {
      setBusy(false);
    }
  }

  const away = (to) => {
    rememberJoin(token);
    navigate(to);
  };

  return (
    <AuthFrame kind="client">
      {provider === undefined ? (
        <div className="flex justify-center p-8">
          <Spinner className="text-accent" />
        </div>
      ) : provider === null ? (
        <div className="flex flex-col gap-4 text-center">
          <p className="text-sm text-neutral-600 dark:text-neutral-300">{t('join.invalid')}</p>
          <Link to="/" className="font-semibold text-accent">
            {t('join.home')}
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-4" data-testid="join-page">
          <div className="flex items-center gap-3">
            <Avatar name={provider.name} photo={provider.photo} size={56} />
            <div className="min-w-0">
              <div className="truncate text-lg font-semibold">{provider.business_name || provider.name}</div>
              <div className="truncate text-sm text-neutral-500">{[provider.business_name && provider.name, provider.profession].filter(Boolean).join(' · ')}</div>
            </div>
          </div>
          <p className="text-sm text-neutral-600 dark:text-neutral-300">{t('join.explain')}</p>
          {error && <AuthError>{error}</AuthError>}
          {!user ? (
            <>
              <Button size="lg" onClick={() => away('/signup?kind=client')}>
                {t('join.signUp')}
              </Button>
              <Button variant="secondary" onClick={() => away('/welcome')}>
                {t('join.signIn')}
              </Button>
            </>
          ) : user.kind === 'provider' ? (
            <p className="rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
              {t('join.providerAccount', { app: appName('client') })}
            </p>
          ) : (
            <Button size="lg" busy={busy} onClick={connect} data-testid="join-connect">
              {t('join.connect')}
            </Button>
          )}
        </div>
      )}
    </AuthFrame>
  );
}
