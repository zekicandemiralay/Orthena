import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, IconButton, Modal, Textarea, Toggle } from './ui';
import { api } from '../lib/api';
import { syncNow } from '../lib/sync';
import { errorText } from '../lib/errors';
import { toast } from '../store/uiStore';

// Ending a connection (optionally blocking) and reporting the other side.
// `side` is who is using it ('client' or 'provider'). Online only.

/**
 * variant 'menu' (a ⋯ button that opens the choices) or 'buttons' (both choices
 * shown). `pending` is a client's unanswered request: it can only be blocked.
 */
export default function Connection({ link, name, side, variant = 'menu', pending = false, onEnded }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(null); // null | 'menu' | 'end' | 'report'
  const [block, setBlock] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const endLabel = pending ? t('connection.block') : side === 'client' ? t('connection.disconnect') : t('connection.removeClient');

  const show = (what) => {
    setBlock(false);
    setReason('');
    setOpen(what);
  };

  async function run(request, done) {
    setBusy(true);
    try {
      await request();
      setOpen(null);
      toast(done, { kind: 'success' });
      await syncNow();
      return true;
    } catch (e) {
      toast(errorText(t, e, t('auth.needsConnection')), { kind: 'error' });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function end() {
    const ok = await run(
      () => api(`/api/safety/links/${link.id}/end`, { method: 'POST', body: { block: pending || block } }),
      pending ? t('connection.blocked') : t('connection.ended')
    );
    if (ok) onEnded?.();
  }

  const report = () => run(() => api('/api/safety/reports', { method: 'POST', body: { link_id: link.id, reason } }), t('connection.reportSent'));

  const choices = (
    <div className="flex flex-col gap-2">
      <Button variant="secondary" icon="alert" className="w-full" onClick={() => show('report')} data-testid="connection-report">
        {t('connection.report')}
      </Button>
      <Button variant="danger-soft" icon="ban" className="w-full" onClick={() => show('end')} data-testid="connection-end">
        {endLabel}
      </Button>
    </div>
  );

  return (
    <>
      {variant === 'menu' ? <IconButton icon="more" label={t('connection.options', { name })} onClick={() => show('menu')} data-testid="connection-menu" /> : choices}

      <Modal open={open === 'menu'} onClose={() => setOpen(null)} title={name} size="sm">
        {choices}
      </Modal>

      <Modal
        open={open === 'end'}
        onClose={() => setOpen(null)}
        title={endLabel}
        size="sm"
        footer={
          <>
            <Button variant="secondary" className="flex-1" onClick={() => setOpen(null)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" className="flex-1" busy={busy} onClick={end} data-testid="connection-end-confirm">
              {endLabel}
            </Button>
          </>
        }
      >
        <p className="text-[15px] leading-relaxed text-neutral-600 dark:text-neutral-300">
          {pending ? t('connection.blockRequestMsg', { name }) : side === 'client' ? t('connection.disconnectMsg', { name }) : t('connection.removeMsg', { name })}
        </p>
        {!pending && (
          <div className="mt-4">
            <Toggle
              checked={block}
              onChange={setBlock}
              label={t('connection.alsoBlock')}
              description={side === 'client' ? t('connection.alsoBlockClientHint') : t('connection.alsoBlockProviderHint')}
            />
          </div>
        )}
      </Modal>

      <Modal
        open={open === 'report'}
        onClose={() => setOpen(null)}
        title={t('connection.reportTitle', { name })}
        size="sm"
        footer={
          <>
            <Button variant="secondary" className="flex-1" onClick={() => setOpen(null)}>
              {t('common.cancel')}
            </Button>
            <Button className="flex-1" busy={busy} disabled={reason.trim().length < 3} onClick={report} data-testid="connection-report-send">
              {t('connection.send')}
            </Button>
          </>
        }
      >
        <Textarea label={t('connection.reason')} hint={t('connection.reasonHint')} rows={5} maxLength={2000} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Modal>
    </>
  );
}
