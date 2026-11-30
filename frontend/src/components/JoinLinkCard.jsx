import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../lib/api';
import { errorText } from '../lib/errors';
import { QrCode } from './Qr';
import { Button, Card, Modal, Spinner } from './ui';
import Icon from './Icons';
import { ask, toast } from '../store/uiStore';

/**
 * The provider's join link and QR code: clients who open it (or scan it in
 * the Orthena app) are added to the provider's list at once.
 */
export function JoinLinkModal({ open, onClose }) {
  const { t } = useTranslation();
  const [link, setLink] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError('');
    api('/api/provider/join-link')
      .then(setLink)
      .catch((e) => setError(errorText(t, e, t('clients.needsConnection'))));
  }, [open, t]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(link.url);
      toast(t('activation.linkCopied'), { kind: 'success' });
    } catch {
      toast(link.url, { duration: 10000 });
    }
  }
  async function share() {
    try {
      await navigator.share({ title: t('joinLink.shareTitle'), text: t('joinLink.shareText'), url: link.url });
    } catch {
      copy();
    }
  }
  async function renew() {
    const ok = await ask({ title: t('joinLink.renewTitle'), message: t('joinLink.renewMsg'), confirmLabel: t('joinLink.renew'), danger: true });
    if (!ok) return;
    setBusy(true);
    try {
      setLink(await api('/api/provider/join-link', { method: 'POST' }));
      toast(t('joinLink.renewed'), { kind: 'success' });
    } catch (e) {
      toast(errorText(t, e, t('clients.needsConnection')), { kind: 'error' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={t('joinLink.title')}>
      {error ? (
        <p className="rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">{error}</p>
      ) : !link ? (
        <div className="flex justify-center p-10">
          <Spinner className="text-accent" />
        </div>
      ) : (
        <div className="flex flex-col items-center gap-4" data-testid="join-link">
          <p className="text-center text-sm text-neutral-600 dark:text-neutral-300">{t('joinLink.intro')}</p>
          <QrCode text={link.url} size={220} />
          <code className="w-full break-all rounded-xl bg-neutral-50 px-3 py-2 text-center text-xs dark:bg-neutral-800" data-testid="join-url">
            {link.url}
          </code>
          <div className="grid w-full grid-cols-2 gap-2">
            <Button variant="secondary" icon="copy" onClick={copy}>
              {t('common.copy')}
            </Button>
            <Button icon="share" onClick={share}>
              {t('common.share')}
            </Button>
          </div>
          <button type="button" disabled={busy} onClick={renew} className="text-sm font-medium text-rose-600 disabled:opacity-50">
            {t('joinLink.renew')}
          </button>
          <p className="text-center text-xs text-neutral-500">{t('joinLink.renewHint')}</p>
        </div>
      )}
    </Modal>
  );
}

/** A card on the clients page that opens the link + QR. */
export default function JoinLinkCard() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Card as="button" onClick={() => setOpen(true)} className="flex w-full items-center gap-3 p-4 text-left transition hover:shadow-md" data-testid="join-link-card">
        <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent dark:bg-accent/10">
          <Icon name="qr" size={22} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{t('joinLink.cardTitle')}</span>
          <span className="block text-sm text-neutral-500">{t('joinLink.cardText')}</span>
        </span>
        <Icon name="chevron-right" size={18} className="text-neutral-300" />
      </Card>
      <JoinLinkModal open={open} onClose={() => setOpen(false)} />
    </>
  );
}
