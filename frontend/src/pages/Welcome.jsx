import { useState } from 'react';
import { Navigate, useNavigate, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import useAuthStore from '../store/authStore';
import { isNetworkError } from '../lib/api';
import Icon from '../components/Icons';
import { Button, Input, PasswordInput, Segmented } from '../components/ui';
import LanguageSwitch from '../components/LanguageSwitch';

const KIND_KEY = 'orthena_login_kind';

/** The shared frame of the sign-in and activation screens. */
export function AuthFrame({ children, wide }) {
  const { t } = useTranslation();
  return (
    <div className="relative flex min-h-full flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-teal-50 via-white to-sky-50 px-4 py-10 dark:from-neutral-950 dark:via-neutral-950 dark:to-teal-950/40">
      <div className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-teal-300/30 blur-3xl dark:bg-teal-500/10" />
      <div className="pointer-events-none absolute -bottom-32 -right-20 h-80 w-80 rounded-full bg-sky-300/30 blur-3xl dark:bg-sky-500/10" />
      <div className="absolute right-3 top-3" style={{ marginTop: 'env(safe-area-inset-top)' }}>
        <LanguageSwitch />
      </div>
      <div className={`relative w-full ${wide ? 'max-w-md' : 'max-w-sm'}`}>
        <div className="mb-6 flex flex-col items-center gap-3 text-center">
          <img src="/logo.png" alt="" className="h-20 w-20 rounded-[22px] shadow-float" />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{t('app.name')}</h1>
            <p className="mt-1 text-sm text-neutral-500">{t('app.tagline')}</p>
          </div>
        </div>
        <div className="rounded-3xl bg-white/90 p-6 shadow-float ring-1 ring-neutral-200/70 backdrop-blur dark:bg-neutral-900/90 dark:ring-neutral-800 sm:p-7">{children}</div>
      </div>
    </div>
  );
}

export default function Welcome() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const login = useAuthStore((s) => s.login);
  const [kind, setKind] = useState(() => localStorage.getItem(KIND_KEY) || 'client');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/" replace />;

  const choose = (k) => {
    setKind(k);
    setError(null);
    localStorage.setItem(KIND_KEY, k);
  };

  async function submit(e) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await login(kind, username.trim(), password);
      navigate('/', { replace: true });
    } catch (err) {
      if (isNetworkError(err)) setError({ text: t('auth.needsConnection') });
      else if (err.code === 'wrong_kind') setError({ text: t(err.data.kind === 'provider' ? 'auth.isProviderAccount' : 'auth.isClientAccount'), switchTo: err.data.kind });
      else if (err.code === 'pending') setError({ text: t('auth.notActivated'), activate: true });
      else if (err.status === 429) setError({ text: t('auth.tooMany') });
      else if (err.status === 403) setError({ text: t('auth.disabled') });
      else setError({ text: t('auth.invalid') });
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthFrame>
      <Segmented
        className="mb-5 w-full"
        value={kind}
        onChange={choose}
        options={[
          { value: 'client', label: t('auth.asClient'), icon: 'user' },
          { value: 'provider', label: t('auth.asProvider'), icon: 'stethoscope' },
        ]}
      />
      <form onSubmit={submit} className="flex flex-col gap-3.5">
        <Input
          label={t('auth.username')}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoFocus
        />
        <PasswordInput label={t('auth.password')} value={password} onChange={(e) => setPassword(e.target.value)} />
        {error && (
          <div className="animate-shake rounded-xl bg-rose-50 px-3 py-2.5 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">
            {error.text}
            {error.switchTo && (
              <button type="button" className="ml-1 font-semibold underline" onClick={() => choose(error.switchTo)}>
                {t(error.switchTo === 'provider' ? 'auth.switchToProvider' : 'auth.switchToClient')}
              </button>
            )}
            {error.activate && (
              <Link to={`/activate?u=${encodeURIComponent(username.trim())}`} className="ml-1 font-semibold underline">
                {t('auth.activateNow')}
              </Link>
            )}
          </div>
        )}
        <Button type="submit" size="lg" className="mt-1" busy={busy} disabled={!username.trim() || !password}>
          {t('auth.signIn')}
        </Button>
      </form>

      <div className="my-5 flex items-center gap-3 text-xs text-neutral-400">
        <span className="h-px flex-1 bg-neutral-200 dark:bg-neutral-800" />
        {t('auth.firstTime')}
        <span className="h-px flex-1 bg-neutral-200 dark:bg-neutral-800" />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" icon="scan" className="whitespace-nowrap !px-2 text-sm" onClick={() => navigate('/activate?scan=1')}>
          {t('auth.scanQr')}
        </Button>
        <Button variant="secondary" icon="key" className="whitespace-nowrap !px-2 text-sm" onClick={() => navigate('/activate')}>
          {t('auth.enterCode')}
        </Button>
      </div>
      <p className="mt-4 flex items-start gap-2 text-xs leading-relaxed text-neutral-500">
        <Icon name="info" size={14} className="mt-0.5" />
        {kind === 'client' ? t('auth.clientHelp') : t('auth.providerHelp')}
      </p>
    </AuthFrame>
  );
}
