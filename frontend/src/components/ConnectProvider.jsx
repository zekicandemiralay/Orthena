import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button, Card, Input, Modal } from './ui';
import Icon from './Icons';
import { QrScanner } from './Qr';
import { parseJoinLink } from '../pages/Join';

const parseJoin = (text) => {
  const token = parseJoinLink(text);
  return token ? { join: token } : null;
};

/**
 * Clients: connect to a business by scanning its QR code or pasting its link.
 * (Opening the link from a message works too: it lands on the join page.)
 */
export default function ConnectProvider({ compact }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [scan, setScan] = useState(false);
  const [text, setText] = useState('');
  const token = parseJoinLink(text);

  const go = (tk) => {
    setOpen(false);
    setScan(false);
    navigate(`/j/${tk}`);
  };

  return (
    <>
      {compact ? (
        <Button variant="secondary" icon="link" onClick={() => setOpen(true)} data-testid="connect-provider">
          {t('connect.button')}
        </Button>
      ) : (
        <Card as="button" onClick={() => setOpen(true)} className="flex w-full items-center gap-3 p-4 text-left transition hover:shadow-md" data-testid="connect-provider">
          <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-2xl bg-accent-soft text-accent dark:bg-accent/10">
            <Icon name="link" size={22} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{t('connect.title')}</span>
            <span className="block text-sm text-neutral-500">{t('connect.text')}</span>
          </span>
          <Icon name="chevron-right" size={18} className="text-neutral-300" />
        </Card>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title={t('connect.title')}>
        {scan ? (
          <QrScanner onResult={(r) => go(r.join)} onClose={() => setScan(false)} parse={parseJoin} />
        ) : (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-neutral-600 dark:text-neutral-300">{t('connect.intro')}</p>
            <Button icon="scan" size="lg" onClick={() => setScan(true)}>
              {t('connect.scan')}
            </Button>
            <div className="flex items-center gap-3 text-xs text-neutral-400">
              <span className="h-px flex-1 bg-neutral-200 dark:bg-neutral-800" />
              {t('connect.or')}
              <span className="h-px flex-1 bg-neutral-200 dark:bg-neutral-800" />
            </div>
            <Input label={t('connect.paste')} value={text} onChange={(e) => setText(e.target.value)} autoCapitalize="none" placeholder="https://…/j/…" data-testid="connect-link" />
            <Button variant="secondary" disabled={!token} onClick={() => go(token)}>
              {t('connect.go')}
            </Button>
          </div>
        )}
      </Modal>
    </>
  );
}
