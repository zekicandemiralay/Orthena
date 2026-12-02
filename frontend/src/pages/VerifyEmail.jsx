import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import useAuthStore from '../store/authStore';
import { errorText } from '../lib/errors';
import { isEmail } from '../lib/people';
import { AuthError, AuthFrame } from './Welcome';
import { Button, Input, PasswordInput } from '../components/ui';
import { toast } from '../store/uiStore';
import { takePendingJoin } from './Join';

const COOLDOWN = 60;

/** Confirm the email address with the 6-digit code that was sent to it (or change the address). */
export default function VerifyEmail() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const verify = useAuthStore((s) => s.verifyEmail);
  const resend = useAuthStore((s) => s.resendEmail);
  const changeEmail = useAuthStore((s) => s.changeEmail);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [wait, setWait] = useState(COOLDOWN);
  const [changing, setChanging] = useState(!user?.email);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  useEffect(() => {
    if (wait <= 0) return undefined;
    const timer = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  if (!user) return <Navigate to="/welcome" replace />;
  if (user.email_verified && !changing) return <Navigate to="/" replace />;

  const done = () => {
    const join = takePendingJoin();
    navigate(join ? `/j/${join}` : '/', { replace: true });
  };

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await verify(code);
      toast(t('verify.done'), { kind: 'success' });
      done();
    } catch (ex) {
      setError(errorText(t, ex, t('auth.needsConnection')));
    } finally {
      setBusy(false);
    }
  }

  async function again() {
    setError('');
    try {
      await resend();
      setWait(COOLDOWN);
      toast(t('verify.sent', { email: user.email }), { kind: 'success' });
    } catch (ex) {
      if (ex.data?.retry_after) setWait(ex.data.retry_after);
      setError(errorText(t, ex, t('auth.needsConnection')));
    }
  }

  async function saveEmail(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await changeEmail(email.trim(), password);
      setChanging(false);
      setCode('');
      setWait(COOLDOWN);
    } catch (ex) {
      setError(errorText(t, ex, t('auth.needsConnection')));
    } finally {
      setBusy(false);
    }
  }

  if (changing) {
    return (
      <AuthFrame kind={user.kind}>
        <h2 className="mb-1 text-lg font-semibold">{user.email ? t('verify.changeTitle') : t('verify.addTitle')}</h2>
        <p className="mb-4 text-sm text-neutral-500">{t('verify.changeIntro')}</p>
        <form onSubmit={saveEmail} className="flex flex-col gap-3.5">
          <Input label={t('profile.email')} type="email" inputMode="email" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
          <PasswordInput label={t('settings.currentPassword')} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
          {error && <AuthError>{error}</AuthError>}
          <Button type="submit" size="lg" busy={busy} disabled={!isEmail(email.trim()) || !password}>
            {t('verify.sendCode')}
          </Button>
          <Button variant="ghost" onClick={() => (user.email ? setChanging(false) : navigate(-1))}>
            {t('common.cancel')}
          </Button>
        </form>
      </AuthFrame>
    );
  }

  return (
    <AuthFrame kind={user.kind}>
      <h2 className="mb-1 text-lg font-semibold">{t('verify.title')}</h2>
      <p className="mb-4 text-sm text-neutral-500">{t('verify.intro', { email: user.email })}</p>
      <form onSubmit={submit} className="flex flex-col gap-3.5">
        <Input
          label={t('verify.code')}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          inputMode="numeric"
          autoComplete="one-time-code"
          inputClassName="text-center font-mono text-2xl tracking-[0.4em]"
          autoFocus
          data-testid="verify-code"
        />
        {error && <AuthError>{error}</AuthError>}
        <Button type="submit" size="lg" busy={busy} disabled={code.length !== 6}>
          {t('verify.confirm')}
        </Button>
      </form>
      <div className="mt-4 flex flex-col gap-1 text-sm">
        <button type="button" disabled={wait > 0} onClick={again} className="font-medium text-accent disabled:text-neutral-400">
          {wait > 0 ? t('verify.resendIn', { count: wait }) : t('verify.resend')}
        </button>
        <button type="button" onClick={() => setChanging(true)} className="font-medium text-neutral-600 dark:text-neutral-300">
          {t('verify.wrongEmail')}
        </button>
        <button type="button" onClick={done} className="mt-2 text-neutral-500">
          {t('verify.later')}
        </button>
      </div>
      <p className="mt-4 text-xs leading-relaxed text-neutral-500">
        {user.trusted ? t('verify.whyOptional') : user.kind === 'provider' ? t('verify.whyPro') : t('verify.whyClient')}
      </p>
    </AuthFrame>
  );
}
