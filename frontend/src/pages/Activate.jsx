import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import useAuthStore from '../store/authStore';
import { isNetworkError } from '../lib/api';
import { AuthFrame } from './Welcome';
import Icon from '../components/Icons';
import { Button, Input, PasswordInput, Spinner, inputClass } from '../components/ui';
import { QrScanner, formatCode, parseActivationQr } from '../components/Qr';
import { parseJoinLink } from './Join';

/** A sign-in code QR, or a business's join QR. */
function parseAnyQr(text) {
  const a = parseActivationQr(text);
  if (a) return a;
  const join = /\/j\//.test(text) ? parseJoinLink(text) : null;
  return join ? { join } : null;
}
import { errorText } from '../lib/errors';

// First sign-in: find the waiting account (QR, or username + code by hand),
// then set a password. The username is shown throughout so people know
// which account they are activating.

function strength(pw) {
  let s = 0;
  if (pw.length >= 8) s++;
  if (pw.length >= 12) s++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) s++;
  if (/\d/.test(pw)) s++;
  if (/[^A-Za-z0-9]/.test(pw)) s++;
  return Math.min(4, s);
}

export default function Activate() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const check = useAuthStore((s) => s.checkActivation);
  const complete = useAuthStore((s) => s.completeActivation);
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);

  const initialU = params.get('u') || '';
  const initialC = (params.get('c') || '').replace(/\D/g, '');
  const [step, setStep] = useState(initialU && initialC.length === 6 ? 'checking' : params.get('scan') ? 'scan' : initialU ? 'code' : 'username');
  const [username, setUsername] = useState(initialU);
  const [code, setCode] = useState(initialC);
  const [info, setInfo] = useState(null); // { username, kind, created_by }
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');

  const explain = useCallback(
    (err) => {
      if (isNetworkError(err)) return t('auth.needsConnection');
      if (err.code === 'expired') return t('activation.codeExpired');
      if (err.code === 'no_match') return t('activation.noMatch');
      if (err.status === 429) return t('auth.tooMany');
      return errorText(t, err);
    },
    [t]
  );

  const verify = useCallback(
    async (u, c) => {
      setError('');
      setBusy(true);
      try {
        const res = await check(u.trim(), c);
        setInfo(res);
        setUsername(res.username);
        setStep('password');
      } catch (err) {
        setError(explain(err));
        setStep('code');
      } finally {
        setBusy(false);
      }
    },
    [check, explain]
  );

  // Opened from a QR code link: everything is in the address already.
  useEffect(() => {
    if (step === 'checking') verify(initialU, initialC);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onScan = useCallback(
    (r) => {
      // A business's join QR scanned here: that's the join page.
      if (r.join) {
        navigate(`/j/${r.join}`);
        return;
      }
      setUsername(r.username);
      setCode(r.code);
      setStep('checking');
      verify(r.username, r.code);
    },
    [verify]
  );

  const score = useMemo(() => strength(pw), [pw]);
  const tooShort = pw.length > 0 && pw.length < 8;
  const mismatch = pw2.length > 0 && pw !== pw2;
  const canSubmit = pw.length >= 8 && pw === pw2;

  async function finish(e) {
    e.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError('');
    try {
      if (user) await logout({ force: true });
      await complete(username, code, pw);
      navigate('/setup', { replace: true });
    } catch (err) {
      setError(explain(err));
    } finally {
      setBusy(false);
    }
  }

  const back = (
    <Link to="/welcome" className="mt-5 flex items-center justify-center gap-1 text-sm text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200">
      <Icon name="arrow-left" size={16} />
      {t('auth.backToSignIn')}
    </Link>
  );

  if (step === 'checking') {
    return (
      <AuthFrame>
        <div className="flex flex-col items-center gap-3 py-6 text-neutral-500">
          <Spinner size={28} className="text-accent" />
          {t('activation.checking')}
        </div>
      </AuthFrame>
    );
  }

  if (step === 'scan') {
    return (
      <AuthFrame>
        <h2 className="mb-1 text-lg font-semibold">{t('activation.scanTitle')}</h2>
        <p className="mb-4 text-sm text-neutral-500">{t('activation.scanIntro')}</p>
        <QrScanner onResult={onScan} parse={parseAnyQr} />
        <button type="button" onClick={() => setStep('username')} className="mt-5 w-full text-center text-sm font-medium text-accent hover:underline">
          {t('activation.typeInstead')}
        </button>
        {back}
      </AuthFrame>
    );
  }

  if (step === 'username' || step === 'code') {
    return (
      <AuthFrame>
        <h2 className="text-lg font-semibold">{t('activation.title')}</h2>
        <p className="mb-5 mt-1 text-sm text-neutral-500">{t('activation.intro')}</p>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (step === 'username') {
              if (username.trim()) setStep('code');
            } else if (code.length === 6) verify(username, code);
          }}
        >
          {step === 'username' ? (
            <Input
              label={t('auth.username')}
              hint={t('activation.usernameHint')}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="username"
              autoFocus
            />
          ) : (
            <>
              <button
                type="button"
                onClick={() => setStep('username')}
                className="flex items-center gap-2 self-start rounded-full bg-neutral-100 py-1.5 pl-3 pr-2 text-sm font-medium dark:bg-neutral-800"
              >
                <Icon name="user" size={15} />
                {username}
                <Icon name="edit" size={13} className="text-neutral-400" />
              </button>
              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-medium text-neutral-700 dark:text-neutral-300" htmlFor="code">
                  {t('activation.code')}
                </label>
                <input
                  id="code"
                  className={`${inputClass} text-center font-mono text-2xl tracking-[0.4em]`}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="000 000"
                  value={formatCode(code)}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  autoFocus
                />
                <p className="text-xs text-neutral-500">{t('activation.codeHint')}</p>
              </div>
            </>
          )}
          {error && <p className="animate-shake rounded-xl bg-rose-50 px-3 py-2.5 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">{error}</p>}
          <Button type="submit" size="lg" busy={busy} disabled={step === 'username' ? !username.trim() : code.length !== 6}>
            {t('common.continue')}
          </Button>
        </form>
        <button type="button" onClick={() => setStep('scan')} className="mt-4 flex w-full items-center justify-center gap-2 text-sm font-medium text-accent hover:underline">
          <Icon name="scan" size={16} />
          {t('activation.scanInstead')}
        </button>
        {back}
      </AuthFrame>
    );
  }

  // step === 'password'
  const bars = ['bg-rose-500', 'bg-amber-500', 'bg-lime-500', 'bg-emerald-500'];
  return (
    <AuthFrame>
      <div className="mb-5 flex flex-col items-center text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent dark:bg-accent/15 dark:text-accent-light">
          <Icon name="lock" size={26} />
        </div>
        <h2 className="mt-3 text-lg font-semibold">{t('activation.createPassword')}</h2>
        <div className="mt-2 rounded-full bg-neutral-100 px-3 py-1 font-mono text-[15px] font-semibold dark:bg-neutral-800" data-testid="activation-username">
          {username}
        </div>
        {info?.created_by?.name && (
          <p className="mt-2 text-sm text-neutral-500">{t(info.kind === 'provider' ? 'activation.createdByAdmin' : 'activation.createdBy', { name: info.created_by.name })}</p>
        )}
      </div>
      <form onSubmit={finish} className="flex flex-col gap-4">
        <input type="text" autoComplete="username" value={username} readOnly hidden />
        <div>
          <PasswordInput label={t('activation.newPassword')} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" autoFocus error={tooShort ? t('activation.min8') : ''} />
          {pw && (
            <div className="mt-2 flex gap-1" aria-hidden>
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className={`h-1 flex-1 rounded-full ${i < score ? bars[score - 1] : 'bg-neutral-200 dark:bg-neutral-800'}`} />
              ))}
            </div>
          )}
        </div>
        <PasswordInput
          label={t('activation.repeatPassword')}
          value={pw2}
          onChange={(e) => setPw2(e.target.value)}
          autoComplete="new-password"
          error={mismatch ? t('activation.noMatchPw') : ''}
          hint={canSubmit ? t('activation.matches') : ''}
        />
        {error && <p className="rounded-xl bg-rose-50 px-3 py-2.5 text-sm text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">{error}</p>}
        <Button type="submit" size="lg" busy={busy} disabled={!canSubmit}>
          {t('activation.saveAndSignIn')}
        </Button>
      </form>
      {back}
    </AuthFrame>
  );
}
