import { useState } from 'react';
import { Navigate, useNavigate, Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import useAuthStore from '../store/authStore';
import { isNetworkError } from '../lib/api';
import { APP_ROLE, appName, roleKind } from '../lib/appRole';
import Icon from '../components/Icons';
import { Button, Input, PasswordInput, Segmented } from '../components/ui';
import LanguageSwitch from '../components/LanguageSwitch';

const KIND_KEY = 'orthena_login_kind';

/** In the web version, the side (client / business) chosen last. Phone apps have a fixed one. */
export function useAuthKind() {
  const [kind, setKindState] = useState(() => roleKind || localStorage.getItem(KIND_KEY) || 'client');
  const setKind = (k) => {
    setKindState(k);
    localStorage.setItem(KIND_KEY, k);
  };
  return [kind, setKind];
}

/** Client / business switch — only in the web version, which serves both. */
export function KindSwitch({ kind, onChange, className = 'mb-5' }) {
  const { t } = useTranslation();
  if (APP_ROLE !== 'both') return null;
  return (
    <Segmented
      className={`w-full ${className}`}
      value={kind}
      onChange={onChange}
      options={[
        { value: 'client', label: t('auth.asClient'), icon: 'user' },
        { value: 'provider', label: t('auth.asProvider'), icon: 'briefcase' },
      ]}
    />
  );
}

/** The shared frame of the sign-in, sign-up and code screens. */
export function AuthFrame({ children, wide, kind }) {
  const { t } = useTranslation();
  const pro = APP_ROLE === 'pro' || (APP_ROLE === 'both' && kind === 'provider');
  return (
    <div className="relative flex min-h-full flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-purple-50 via-white to-fuchsia-50 px-4 py-10 dark:from-neutral-950 dark:via-neutral-950 dark:to-purple-950/40">
      <div className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-purple-300/30 blur-3xl dark:bg-purple-500/10" />
      <div className="pointer-events-none absolute -bottom-32 -right-20 h-80 w-80 rounded-full bg-fuchsia-300/30 blur-3xl dark:bg-fuchsia-500/10" />
      <div className="absolute right-3 top-3" style={{ marginTop: 'var(--safe-area-inset-top, env(safe-area-inset-top, 0px))' }}>
        <LanguageSwitch />
      </div>
      <div className={`relative w-full ${wide ? 'max-w-md' : 'max-w-sm'}`}>
        <div className="mb-6 flex flex-col items-center gap-3 text-center">
          <img src={pro ? '/logo-pro.png' : '/logo.png'} alt="" className="h-20 w-20 rounded-[22px] shadow-float" />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{appName(pro ? 'pro' : 'client')}</h1>
            <p className="mt-1 text-sm text-neutral-500">{pro ? t('app.taglinePro') : t('app.tagline')}</p>
          </div>
        </div>
        <div className="rounded-3xl bg-white/90 p-6 shadow-float ring-1 ring-neutral-200/70 backdrop-blur dark:bg-neutral-900/90 dark:ring-neutral-800 sm:p-7">{children}</div>
        <p className="mt-5 text-center text-xs text-neutral-500">
          <Link to="/privacy" className="hover:underline">
            {t('public.privacy')}
          </Link>
          {' · '}
          <Link to="/support" className="hover:underline">
            {t('public.support')}
          </Link>
        </p>
      </div>
    </div>
  );
}

export function AuthError({ children }) {
  return <div className="animate-shake rounded-xl bg-rose-50 px-3 py-2.5 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">{children}</div>;
}

export default function Welcome() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const user = useAuthStore((s) => s.user);
  const login = useAuthStore((s) => s.login);
  const [kind, setKind] = useAuthKind();
  const [username, setUsername] = useState(params.get('email') || '');
  const [password, setPassword] = useState('');
  const [needCode, setNeedCode] = useState(false); // two-step sign-in
  const [code, setCode] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/" replace />;

  const choose = (k) => {
    setKind(k);
    setError(null);
  };

  async function submit(e) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await login(roleKind || kind, username.trim(), password, needCode ? code.trim() : undefined);
      navigate('/', { replace: true });
    } catch (err) {
      if (isNetworkError(err)) setError({ text: t('auth.needsConnection') });
      else if (err.code === 'wrong_kind') {
        const other = err.data.kind;
        // A phone app is for one side only: point to the other app.
        if (roleKind) setError({ text: t(other === 'provider' ? 'auth.useProApp' : 'auth.useClientApp') });
        else setError({ text: t(other === 'provider' ? 'auth.isProviderAccount' : 'auth.isClientAccount'), switchTo: other });
      } else if (err.code === 'two_step_code') setNeedCode(true);
      else if (err.code === 'two_step_wrong') setError({ text: t('errors.two_step_wrong') });
      else if (err.status === 429) setError({ text: t('auth.tooMany') });
      else if (err.status === 403) setError({ text: t('auth.disabled') });
      // The server doesn't say whether the account exists or is still waiting for its first sign-in.
      else setError({ text: t('auth.invalid'), activate: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthFrame kind={kind}>
      <KindSwitch kind={kind} onChange={choose} />
      <form onSubmit={submit} className="flex flex-col gap-3.5">
        <Input
          label={t('auth.emailOrUsername')}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          inputMode="email"
          autoFocus
        />
        <PasswordInput label={t('auth.password')} value={password} onChange={(e) => setPassword(e.target.value)} />
        {needCode && (
          <Input
            label={t('twoStep.codeLabel')}
            hint={t('twoStep.codeHint')}
            value={code}
            onChange={(e) => setCode(e.target.value.slice(0, 11))}
            autoComplete="one-time-code"
            autoCapitalize="characters"
            autoFocus
            data-testid="two-step-code"
          />
        )}
        <Link to={`/forgot${username.includes('@') ? `?email=${encodeURIComponent(username.trim())}` : ''}`} className="-mt-1 self-end text-sm font-medium text-accent hover:underline">
          {t('auth.forgot')}
        </Link>
        {error && (
          <AuthError>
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
          </AuthError>
        )}
        <Button type="submit" size="lg" className="mt-1" busy={busy} disabled={!username.trim() || !password || (needCode && code.trim().length < 6)}>
          {t('auth.signIn')}
        </Button>
      </form>

      <p className="mt-4 text-center text-sm text-neutral-600 dark:text-neutral-300">
        {t('auth.noAccount')}{' '}
        <Link to={`/signup?kind=${roleKind || kind}`} className="font-semibold text-accent hover:underline" data-testid="to-signup">
          {t('auth.createAccount')}
        </Link>
      </p>

      <div className="my-5 flex items-center gap-3 text-xs text-neutral-400">
        <span className="h-px flex-1 bg-neutral-200 dark:bg-neutral-800" />
        {t('auth.gotCode')}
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
        <Icon name="info" size={14} className="mt-0.5 flex-shrink-0" />
        {(roleKind || kind) === 'client' ? t('auth.clientHelp') : t('auth.providerHelp')}
      </p>
    </AuthFrame>
  );
}
