import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import DocText from '../components/DocText';
import LanguageSwitch from '../components/LanguageSwitch';
import { Card, Spinner } from '../components/ui';

// Pages anyone can open without an account — the stores link to them:
//   /privacy          the privacy notice (Google Play / App Store "privacy policy URL")
//   /terms            the provider terms
//   /support          help and contact ("support URL")
//   /delete-account   how to delete an account (Google Play "account deletion URL")

function Frame({ title, children }) {
  const { t } = useTranslation();
  return (
    <div className="min-h-full bg-neutral-50 pb-16 dark:bg-neutral-950">
      <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-5" style={{ paddingTop: 'calc(1.25rem + var(--safe-area-inset-top, env(safe-area-inset-top, 0px)))' }}>
        <Link to="/" className="flex items-center gap-2.5">
          <img src="/logo.png" alt="" className="h-9 w-9 rounded-xl" />
          <span className="font-semibold">Orthena</span>
        </Link>
        <div className="ml-auto">
          <LanguageSwitch />
        </div>
      </div>
      <main className="mx-auto max-w-3xl px-4">
        <h1 className="mb-4 text-2xl font-semibold tracking-tight">{title}</h1>
        <Card className="p-5 sm:p-7">{children}</Card>
        <nav className="mt-6 flex flex-wrap gap-x-4 gap-y-1 text-sm text-neutral-500">
          <Link to="/privacy" className="hover:underline">
            {t('public.privacy')}
          </Link>
          <Link to="/terms" className="hover:underline">
            {t('public.terms')}
          </Link>
          <Link to="/support" className="hover:underline">
            {t('public.support')}
          </Link>
          <Link to="/delete-account" className="hover:underline">
            {t('public.deleteAccount')}
          </Link>
        </nav>
      </main>
    </div>
  );
}

function useTexts() {
  const [texts, setTexts] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    api('/api/privacy/texts')
      .then(setTexts)
      .catch(() => setFailed(true));
  }, []);
  return { texts, failed };
}

function Loading({ failed }) {
  const { t } = useTranslation();
  return failed ? <p className="text-sm text-neutral-500">{t('errors.network')}</p> : <Spinner className="text-accent" />;
}

export function PrivacyPage({ which = 'notice' }) {
  const { t, i18n } = useTranslation();
  const { texts, failed } = useTexts();
  const lang = i18n.language?.startsWith('en') ? 'en' : 'tr';
  return (
    <Frame title={which === 'terms' ? t('consent.termsTitle') : t('consent.noticeTitle')}>
      {texts ? <DocText text={texts[which][lang]} /> : <Loading failed={failed} />}
    </Frame>
  );
}

export function SupportPage() {
  const { t } = useTranslation();
  const { texts } = useTexts();
  const contact = texts?.controller?.email;
  return (
    <Frame title={t('public.support')}>
      <div className="flex flex-col gap-4 text-sm leading-relaxed">
        <p>{t('public.supportIntro')}</p>
        <h2 className="font-semibold">{t('public.faqForgot')}</h2>
        <p>{t('public.faqForgotText')}</p>
        <h2 className="font-semibold">{t('public.faqJoin')}</h2>
        <p>{t('public.faqJoinText')}</p>
        <h2 className="font-semibold">{t('public.faqDelete')}</h2>
        <p>{t('public.faqDeleteText')}</p>
        <h2 className="font-semibold">{t('public.contact')}</h2>
        <p>{contact ? <a href={`mailto:${contact}`} className="font-medium text-accent">{contact}</a> : t('public.contactInApp')}</p>
      </div>
    </Frame>
  );
}

export function DeleteAccountPage() {
  const { t } = useTranslation();
  const { texts } = useTexts();
  const contact = texts?.controller?.email;
  return (
    <Frame title={t('public.deleteAccount')}>
      <div className="flex flex-col gap-4 text-sm leading-relaxed">
        <p>{t('public.deleteIntro')}</p>
        <ol className="list-decimal space-y-1 pl-5">
          <li>{t('public.deleteStep1')}</li>
          <li>{t('public.deleteStep2')}</li>
          <li>{t('public.deleteStep3')}</li>
        </ol>
        <h2 className="font-semibold">{t('public.deleteWhat')}</h2>
        <p>{t('public.deleteWhatClient')}</p>
        <p>{t('public.deleteWhatPro')}</p>
        <p>{t('public.deleteKept')}</p>
        <h2 className="font-semibold">{t('public.deleteNoApp')}</h2>
        <p>
          {t('public.deleteNoAppText')} {contact && <a href={`mailto:${contact}?subject=Orthena`} className="font-medium text-accent">{contact}</a>}
        </p>
      </div>
    </Frame>
  );
}
