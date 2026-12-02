import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import useAuthStore from '../store/authStore';
import { api, isNetworkError } from '../lib/api';
import { errorText } from '../lib/errors';
import { solveChallenge } from '../lib/pow';
import { roleKind } from '../lib/appRole';
import { isEmail } from '../lib/people';
import { AuthError, AuthFrame, KindSwitch, useAuthKind } from './Welcome';
import { Button, Input, Modal, PasswordInput, Spinner } from '../components/ui';
import DocText from '../components/DocText';

function Check({ id, checked, onChange, children }) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start gap-2.5 text-sm leading-snug">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-5 w-5 flex-shrink-0 accent-purple-700" />
      <span>{children}</span>
    </label>
  );
}

/** Open sign-up: clients in Orthena, businesses in Orthena Pro. */
export default function Signup() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const user = useAuthStore((s) => s.user);
  const signup = useAuthStore((s) => s.signup);
  const [kind, setKind] = useAuthKind();
  const asked = params.get('kind');
  useEffect(() => {
    if (!roleKind && (asked === 'provider' || asked === 'client')) setKind(asked);
  }, [asked]); // eslint-disable-line react-hooks/exhaustive-deps
  const k = roleKind || kind;

  const [v, setV] = useState({ first_name: '', last_name: '', business_name: '', email: '', password: '', password2: '', website: '' });
  const [accept, setAccept] = useState(false);
  const [tried, setTried] = useState(false);
  const [phase, setPhase] = useState(null); // null | 'check' | 'send'
  const [error, setError] = useState('');
  const [texts, setTexts] = useState(null);
  const [showing, setShowing] = useState(null); // 'notice' | 'terms'
  const set = (key) => (e) => setV((s) => ({ ...s, [key]: e.target.value }));
  const lang = i18n.language?.startsWith('en') ? 'en' : 'tr';

  useEffect(() => {
    api('/api/privacy/texts')
      .then(setTexts)
      .catch(() => {});
  }, []);

  if (user) return <Navigate to="/" replace />;

  const errors = {
    first_name: !v.first_name.trim() ? t('profile.required') : '',
    last_name: !v.last_name.trim() ? t('profile.required') : '',
    email: !isEmail(v.email.trim()) ? t('profile.badEmail') : '',
    password: v.password.length < 8 ? t('activation.min8') : '',
    password2: v.password2 !== v.password ? t('activation.noMatchPw') : '',
  };
  const invalid = Object.values(errors).some(Boolean) || !accept;
  const err = (key) => (tried ? errors[key] : '');

  async function submit(e) {
    e.preventDefault();
    setTried(true);
    setError('');
    if (invalid) return;
    try {
      setPhase('check');
      const { challenge } = await api('/api/auth/challenge');
      const nonce = await solveChallenge(challenge);
      setPhase('send');
      await signup({
        kind: k,
        first_name: v.first_name.trim(),
        last_name: v.last_name.trim(),
        business_name: k === 'provider' ? v.business_name.trim() : undefined,
        email: v.email.trim(),
        password: v.password,
        website: v.website, // the hidden field: only bots fill it in
        accept: true,
        lang,
        challenge,
        nonce,
      });
      navigate('/verify-email', { replace: true });
    } catch (ex) {
      setError(isNetworkError(ex) ? t('auth.needsConnection') : errorText(t, ex));
    } finally {
      setPhase(null);
    }
  }

  return (
    <AuthFrame wide kind={k}>
      <KindSwitch kind={kind} onChange={setKind} />
      <h2 className="mb-1 text-lg font-semibold">{k === 'provider' ? t('signup.titlePro') : t('signup.title')}</h2>
      <p className="mb-4 text-sm text-neutral-500">{k === 'provider' ? t('signup.introPro') : t('signup.intro')}</p>
      <form onSubmit={submit} className="flex flex-col gap-3.5" noValidate>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <Input label={t('profile.firstName')} value={v.first_name} onChange={set('first_name')} autoComplete="given-name" error={err('first_name')} />
          <Input label={t('profile.lastName')} value={v.last_name} onChange={set('last_name')} autoComplete="family-name" error={err('last_name')} />
        </div>
        {k === 'provider' && (
          <Input
            label={t('profile.businessName')}
            optional
            value={v.business_name}
            onChange={set('business_name')}
            autoComplete="organization"
            placeholder={t('profile.businessNamePh')}
          />
        )}
        <Input
          label={t('profile.email')}
          type="email"
          value={v.email}
          onChange={set('email')}
          autoComplete="email"
          autoCapitalize="none"
          inputMode="email"
          error={err('email')}
          hint={t('signup.emailHint')}
        />
        <PasswordInput label={t('activation.newPassword')} value={v.password} onChange={set('password')} autoComplete="new-password" error={err('password')} />
        <PasswordInput label={t('activation.repeatPassword')} value={v.password2} onChange={set('password2')} autoComplete="new-password" error={err('password2')} />
        {/* Never shown to people: a field only bots fill in. */}
        <input
          type="text"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          value={v.website}
          onChange={set('website')}
          className="absolute -left-[9999px] h-px w-px opacity-0"
        />
        <Check id="signup-accept" checked={accept} onChange={setAccept}>
          {k === 'provider' ? (
            <>
              {t('signup.acceptPro1')}{' '}
              <button type="button" className="font-semibold text-accent underline" onClick={() => setShowing('notice')}>
                {t('signup.noticeLink')}
              </button>{' '}
              {t('signup.acceptPro2')}{' '}
              <button type="button" className="font-semibold text-accent underline" onClick={() => setShowing('terms')}>
                {t('signup.termsLink')}
              </button>
              {t('signup.acceptPro3')}
            </>
          ) : (
            <>
              {t('signup.accept1')}{' '}
              <button type="button" className="font-semibold text-accent underline" onClick={() => setShowing('notice')}>
                {t('signup.noticeLink')}
              </button>
              {t('signup.accept2')}
            </>
          )}
        </Check>
        {tried && !accept && <p className="-mt-2 text-xs text-rose-600">{t('signup.mustAccept')}</p>}
        {error && <AuthError>{error}</AuthError>}
        <p className="text-xs leading-relaxed text-neutral-500">{t('connection.rules')}</p>
        <Button type="submit" size="lg" busy={!!phase} data-testid="signup-submit">
          {phase === 'check' ? t('signup.checking') : t('signup.create')}
        </Button>
      </form>
      <p className="mt-4 text-center text-sm text-neutral-600 dark:text-neutral-300">
        {t('signup.haveAccount')}{' '}
        <Link to="/welcome" className="font-semibold text-accent hover:underline">
          {t('auth.signIn')}
        </Link>
      </p>
      <Modal open={!!showing} onClose={() => setShowing(null)} title={showing === 'terms' ? t('consent.termsTitle') : t('consent.noticeTitle')} size="lg">
        {texts ? (
          <DocText text={texts[showing || 'notice'][lang]} />
        ) : (
          <div className="flex justify-center p-8">
            <Spinner className="text-accent" />
          </div>
        )}
      </Modal>
    </AuthFrame>
  );
}
