import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button, Card, Spinner } from '../components/ui';
import Icon from '../components/Icons';
import useAuthStore from '../store/authStore';
import usePrivacy, { giveConsent, loadPrivacy } from '../store/privacyStore';
import { ask, toast } from '../store/uiStore';
import { syncNow } from '../lib/sync';
import { errorText } from '../lib/errors';
import { useFmt } from '../lib/format';
import DocText from '../components/DocText';

// KVKK: before a client's records are shown, the information notice
// (aydınlatma metni) and the explicit consent (açık rıza) for processing
// health data in this app. Asked again whenever the texts change.

function Check({ checked, onChange, children, id }) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-start gap-3 rounded-xl p-2 hover:bg-neutral-50 dark:hover:bg-neutral-800/50">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-5 w-5 flex-shrink-0 rounded border-neutral-300 accent-teal-600"
      />
      <span className="text-[15px] leading-snug">{children}</span>
    </label>
  );
}

function TextBox({ title, text }) {
  return (
    <Card className="p-4">
      <h2 className="mb-2 font-semibold">{title}</h2>
      <div className="max-h-72 overflow-y-auto rounded-xl bg-neutral-50 p-3 text-neutral-700 dark:bg-neutral-800/60 dark:text-neutral-200" tabIndex={0}>
        <DocText text={text} />
      </div>
    </Card>
  );
}

export default function Consent() {
  const { t, i18n } = useTranslation();
  const fmt = useFmt();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const { texts, status, needs } = usePrivacy();
  const [read, setRead] = useState(false);
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const lang = i18n.language?.startsWith('en') ? 'en' : 'tr';

  const reload = () => {
    setFailed(false);
    loadPrivacy(user).catch(() => setFailed(true));
  };
  useEffect(() => {
    if (!texts) reload();
  }, [texts, user]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (user?.kind !== 'client' || (status && !needs)) navigate('/', { replace: true });
  }, [user, status, needs, navigate]);
  // Offline with nothing loaded: say so instead of spinning forever.
  useEffect(() => {
    if (texts) return undefined;
    const timer = setTimeout(() => setFailed(true), 8000);
    return () => clearTimeout(timer);
  }, [texts]);

  async function accept() {
    setBusy(true);
    try {
      await giveConsent(user, texts.version);
      syncNow();
      navigate('/', { replace: true });
    } catch (e) {
      if (e.code === 'version_changed') {
        toast(t('consent.changed'), { kind: 'info', duration: 8000 });
        setRead(false);
        setAgree(false);
        await loadPrivacy(user).catch(() => {});
      } else {
        toast(errorText(t, e, t('auth.needsConnection')), { kind: 'error' });
      }
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    const ok = await ask({ title: t('settings.signOutTitle'), message: t('settings.signOutMsg'), confirmLabel: t('settings.signOut') });
    if (ok && !(await logout())) await logout({ force: true });
  }

  return (
    <div className="min-h-full bg-gradient-to-b from-teal-50 to-white pb-16 dark:from-neutral-950 dark:to-neutral-950">
      <div className="mx-auto flex max-w-2xl flex-col gap-4 px-4 pt-8" style={{ paddingTop: 'calc(2rem + env(safe-area-inset-top))' }}>
        <div className="flex items-center gap-3">
          <img src="/logo.png" alt="" className="h-12 w-12 rounded-2xl shadow-soft" />
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight">{t('consent.title')}</h1>
            <p className="text-sm text-neutral-500">{t('consent.intro')}</p>
          </div>
        </div>

        {!texts ? (
          <div className="flex flex-col items-center gap-3 p-10 text-center text-sm text-neutral-500">
            {failed ? (
              <>
                <Icon name="offline" size={28} />
                {t('consent.offline')}
                <Button variant="secondary" onClick={reload}>
                  {t('common.retry')}
                </Button>
              </>
            ) : (
              <Spinner size={28} className="text-accent" />
            )}
          </div>
        ) : (
          <>
            {status?.withdrawn_at && (
              <p className="rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
                {t('consent.withdrawnOn', { date: fmt.f(status.withdrawn_at, 'dd.MM.yyyy') })}
              </p>
            )}
            {status?.given_version && status.given_version !== texts.version && !status.withdrawn_at && (
              <p className="rounded-xl bg-sky-50 px-3 py-2.5 text-sm text-sky-800 dark:bg-sky-500/10 dark:text-sky-200">{t('consent.updated')}</p>
            )}
            <TextBox title={t('consent.noticeTitle')} text={texts.notice[lang]} />
            <TextBox title={t('consent.consentTitle')} text={texts.consent[lang]} />
            <Card className="flex flex-col gap-1 p-2">
              <Check id="consent-read" checked={read} onChange={setRead}>
                {t('consent.readNotice')}
              </Check>
              <Check id="consent-agree" checked={agree} onChange={setAgree}>
                {t('consent.agree')}
              </Check>
            </Card>
            <Button size="lg" busy={busy} disabled={!read || !agree} onClick={accept} data-testid="consent-accept">
              {t('consent.accept')}
            </Button>
            <p className="text-center text-xs leading-relaxed text-neutral-500">{t('consent.without')}</p>
          </>
        )}
        <button type="button" onClick={signOut} className="mx-auto mt-2 text-sm font-medium text-neutral-500 underline-offset-2 hover:underline">
          {t('settings.signOut')}
        </button>
      </div>
    </div>
  );
}
