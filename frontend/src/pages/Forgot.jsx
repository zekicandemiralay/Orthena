import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import useAuthStore from '../store/authStore';
import { errorText } from '../lib/errors';
import { isEmail } from '../lib/people';
import { AuthError, AuthFrame } from './Welcome';
import { Button, Input, PasswordInput } from '../components/ui';
import { toast } from '../store/uiStore';

/** Forgotten password: a code to the confirmed email address, then a new password. */
export default function Forgot() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const user = useAuthStore((s) => s.user);
  const requestReset = useAuthStore((s) => s.requestReset);
  const completeReset = useAuthStore((s) => s.completeReset);
  const [step, setStep] = useState('email');
  const [email, setEmail] = useState(params.get('email') || '');
  const [code, setCode] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (user) return <Navigate to="/" replace />;

  async function send(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await requestReset(email.trim());
      setStep('code');
    } catch (ex) {
      setError(errorText(t, ex, t('auth.needsConnection')));
    } finally {
      setBusy(false);
    }
  }

  async function finish(e) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await completeReset(email.trim(), code, pw);
      toast(t('forgot.done'), { kind: 'success' });
      navigate(result?.signin ? '/welcome' : '/', { replace: true });
    } catch (ex) {
      setError(errorText(t, ex, t('auth.needsConnection')));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthFrame>
      <h2 className="mb-1 text-lg font-semibold">{t('forgot.title')}</h2>
      {step === 'email' ? (
        <form onSubmit={send} className="flex flex-col gap-3.5">
          <p className="text-sm text-neutral-500">{t('forgot.intro')}</p>
          <Input label={t('profile.email')} type="email" inputMode="email" autoCapitalize="none" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
          {error && <AuthError>{error}</AuthError>}
          <Button type="submit" size="lg" busy={busy} disabled={!isEmail(email.trim())}>
            {t('forgot.send')}
          </Button>
          <p className="text-xs leading-relaxed text-neutral-500">{t('forgot.noEmail')}</p>
        </form>
      ) : (
        <form onSubmit={finish} className="flex flex-col gap-3.5">
          <p className="text-sm text-neutral-500">{t('forgot.codeIntro', { email: email.trim() })}</p>
          <Input
            label={t('verify.code')}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            inputClassName="text-center font-mono text-2xl tracking-[0.4em]"
            autoFocus
          />
          <PasswordInput label={t('activation.newPassword')} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" error={pw && pw.length < 8 ? t('activation.min8') : ''} />
          <PasswordInput
            label={t('activation.repeatPassword')}
            value={pw2}
            onChange={(e) => setPw2(e.target.value)}
            autoComplete="new-password"
            error={pw2 && pw !== pw2 ? t('activation.noMatchPw') : ''}
          />
          {error && <AuthError>{error}</AuthError>}
          <Button type="submit" size="lg" busy={busy} disabled={code.length !== 6 || pw.length < 8 || pw !== pw2}>
            {t('forgot.save')}
          </Button>
          <button type="button" className="text-sm font-medium text-neutral-500" onClick={() => setStep('email')}>
            {t('forgot.again')}
          </button>
        </form>
      )}
      <p className="mt-4 text-center text-sm">
        <Link to="/welcome" className="font-semibold text-accent hover:underline">
          {t('forgot.back')}
        </Link>
      </p>
    </AuthFrame>
  );
}
