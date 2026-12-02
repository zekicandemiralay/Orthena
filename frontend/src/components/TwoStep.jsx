import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Card, Input, PasswordInput } from './ui';
import { QrCode } from './Qr';
import Icon from './Icons';
import { api } from '../lib/api';
import { errorText } from '../lib/errors';
import useAuthStore from '../store/authStore';
import { toast } from '../store/uiStore';

/**
 * An administrator sets up two-step sign-in: password → scan the QR with an
 * authenticator app → enter its code → keep the recovery codes. Administration
 * opens only after this.
 */
export default function TwoStepSetup() {
  const { t } = useTranslation();
  const patchUser = useAuthStore((s) => s.patchUser);
  const [password, setPassword] = useState('');
  const [setup, setSetup] = useState(null); // { secret, uri }
  const [code, setCode] = useState('');
  const [done, setDone] = useState(null); // { recovery_codes, account }
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function run(e, request, then) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      then(await request());
    } catch (ex) {
      setError(errorText(t, ex, t('admin.offline')));
    } finally {
      setBusy(false);
    }
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(done.recovery_codes.join('\n'));
      toast(t('twoStep.copied'), { kind: 'success' });
    } catch {
      /* the codes are on the screen */
    }
  };

  return (
    <Card className="mx-auto max-w-md p-5" data-testid="two-step-setup">
      <div className="mb-3 flex items-center gap-2">
        <Icon name="shield" size={20} className="text-accent" />
        <h2 className="text-lg font-semibold">{t('twoStep.title')}</h2>
      </div>

      {done ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-neutral-600 dark:text-neutral-300">{t('twoStep.recoveryIntro')}</p>
          <ul className="grid grid-cols-2 gap-1.5 rounded-xl bg-neutral-50 p-3 text-center font-mono text-sm dark:bg-neutral-800/60" data-testid="recovery-codes">
            {done.recovery_codes.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <Button variant="secondary" icon="copy" onClick={copy}>
            {t('twoStep.copy')}
          </Button>
          <Button onClick={() => patchUser(done.account)} data-testid="two-step-done">
            {t('twoStep.done')}
          </Button>
        </div>
      ) : !setup ? (
        <form className="flex flex-col gap-3" onSubmit={(e) => run(e, () => api('/api/auth/2fa/setup', { method: 'POST', body: { password } }), setSetup)}>
          <p className="text-sm text-neutral-600 dark:text-neutral-300">{t('twoStep.intro')}</p>
          <PasswordInput label={t('settings.currentPassword')} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
          {error && <p className="text-sm text-rose-600">{error}</p>}
          <Button type="submit" busy={busy} disabled={!password} data-testid="two-step-start">
            {t('twoStep.start')}
          </Button>
        </form>
      ) : (
        <form className="flex flex-col items-center gap-3" onSubmit={(e) => run(e, () => api('/api/auth/2fa/enable', { method: 'POST', body: { code } }), setDone)}>
          <p className="self-stretch text-sm text-neutral-600 dark:text-neutral-300">{t('twoStep.scan')}</p>
          <QrCode text={setup.uri} size={200} />
          <p className="text-center text-xs text-neutral-500">{t('twoStep.manual')}</p>
          <p className="select-all break-all text-center font-mono text-sm" data-testid="totp-secret">
            {setup.secret}
          </p>
          <Input
            className="self-stretch"
            label={t('twoStep.code')}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            data-testid="two-step-enter"
          />
          {error && <p className="self-stretch text-sm text-rose-600">{error}</p>}
          <Button type="submit" className="self-stretch" busy={busy} disabled={code.length !== 6} data-testid="two-step-enable">
            {t('twoStep.enable')}
          </Button>
        </form>
      )}
    </Card>
  );
}
