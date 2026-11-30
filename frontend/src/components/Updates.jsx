import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import Icon from './Icons';
import { Button, Spinner } from './ui';
import { toast } from '../store/uiStore';
import {
  RELEASES_URL,
  STORE_BUILD,
  TEST_BUILD,
  TEST_BUILDS_URL,
  storeUrl,
  checkForUpdate,
  compareVersions,
  hasUpdate,
  installUpdate,
  installedVersion,
  platform,
  requiredVersion,
  useUpdates,
} from '../lib/updates';
import { openExternal, plugin } from '../lib/native';

async function install(t, url, version) {
  const how = await installUpdate(url, version).catch(() => null);
  if (how === 'downloading') toast(t('updates.downloadingHint'), { kind: 'info', duration: 8000 });
}

/** Slim bar at the top of the app when the installed app (Android / desktop) has a newer release. */
export function UpdateBanner() {
  const { t } = useTranslation();
  const s = useUpdates();
  if (!hasUpdate(s) || s.dismissed) return null;
  return (
    <div className="flex items-center justify-center gap-2 bg-accent px-3 py-2 text-sm font-medium text-white" style={{ paddingTop: 'max(0.5rem, var(--safe-area-inset-top, env(safe-area-inset-top, 0px)))' }}>
      <Icon name="refresh" size={16} />
      <span className="truncate">{t('updates.available', { version: s.latest })}</span>
      <button type="button" onClick={() => install(t, s.url, s.latest)} className="rounded-full bg-white/20 px-3 py-0.5 font-semibold hover:bg-white/30">
        {t('updates.installNow')}
      </button>
      <button type="button" onClick={() => useUpdates.setState({ dismissed: true })} className="rounded-full p-1 hover:bg-white/20" aria-label={t('common.close')}>
        <Icon name="x" size={16} />
      </button>
    </div>
  );
}

/** Settings → Updates: versions, install, check again. On the web: where to get the apps. */
export function UpdateSection({ Section, Item }) {
  const { t } = useTranslation();
  const s = useUpdates();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (s.platform !== 'web' && Date.now() - s.checkedAt > 60000) checkForUpdate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (s.platform === 'web') {
    return (
      <Section title={t('updates.title')} icon="refresh">
        <Item>
          <p className="text-sm text-neutral-600 dark:text-neutral-300">{t('updates.webAlwaysCurrent')}</p>
          <Button size="sm" variant="secondary" icon="link" className="mt-3" onClick={() => openExternal(RELEASES_URL)}>
            {t('updates.getApps')}
          </Button>
        </Item>
      </Section>
    );
  }

  if (TEST_BUILD) {
    // "Orthena Test" talks to the private test server; a new test build replaces it.
    return (
      <Section title={t('updates.title')} icon="refresh">
        <Item className="flex items-center justify-between text-sm">
          <span className="text-neutral-500">{t('updates.installed')}</span>
          <span className="font-medium tabular-nums">{s.current ? `v${s.current}` : '—'}</span>
        </Item>
        <Item>
          <p className="text-sm text-neutral-600 dark:text-neutral-300">{t('updates.testBuild')}</p>
          <Button size="sm" variant="secondary" icon="link" className="mt-3" onClick={() => openExternal(TEST_BUILDS_URL)}>
            {t('updates.testBuilds')}
          </Button>
        </Item>
      </Section>
    );
  }

  if (STORE_BUILD) {
    // Google Play / the App Store update the app; this only shows the version.
    return (
      <Section title={t('updates.title')} icon="refresh">
        <Item className="flex items-center justify-between text-sm">
          <span className="text-neutral-500">{t('updates.installed')}</span>
          <span className="font-medium tabular-nums">{s.current ? `v${s.current}` : '—'}</span>
        </Item>
        <Item>
          <p className="text-sm text-neutral-600 dark:text-neutral-300">{t('updates.byStore')}</p>
          <Button size="sm" variant="secondary" icon="link" className="mt-3" onClick={() => openExternal(storeUrl())}>
            {t('updates.openStore')}
          </Button>
        </Item>
      </Section>
    );
  }

  const newer = hasUpdate(s);
  return (
    <Section title={t('updates.title')} icon="refresh">
      <Item className="flex items-center justify-between text-sm">
        <span className="text-neutral-500">{t('updates.installed')}</span>
        <span className="font-medium tabular-nums">{s.current ? `v${s.current}` : '—'}</span>
      </Item>
      <Item className="flex items-center justify-between text-sm">
        <span className="text-neutral-500">{t('updates.latest')}</span>
        <span className="font-medium tabular-nums">{s.checking ? <Spinner size={14} /> : s.latest ? `v${s.latest}` : '—'}</span>
      </Item>
      <Item>
        {s.error && !s.checking ? (
          <p className="text-sm text-neutral-500">{t('updates.error')}</p>
        ) : (
          <p className={`rounded-xl px-3 py-2 text-sm font-medium ${newer ? 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'}`}>
            {s.checking ? t('updates.checking') : newer ? t('updates.available', { version: s.latest }) : s.latest ? t('updates.upToDate') : t('updates.checking')}
          </p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          {newer && (
            <Button
              size="sm"
              icon="refresh"
              busy={busy}
              onClick={async () => {
                setBusy(true);
                await install(t, s.url, s.latest);
                setTimeout(() => setBusy(false), 3000);
              }}
            >
              {t('updates.install')}
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={checkForUpdate} disabled={s.checking}>
            {t('updates.checkAgain')}
          </Button>
        </div>
      </Item>
    </Section>
  );
}

/**
 * Blocks the installed app with "Update required" when its version is older
 * than the minimum this app's server asks for (MIN_APP_VERSION). Android and
 * desktop only; never blocks over a network problem.
 */
export function RequiredUpdateGate() {
  const { t } = useTranslation();
  const [blocked, setBlocked] = useState(null);

  const check = useCallback(async () => {
    const p = platform();
    if (p === 'web') return;
    const [current, min] = await Promise.all([installedVersion(p), requiredVersion()]);
    if (current && min && compareVersions(current, min) < 0) {
      setBlocked({ current, min });
      checkForUpdate();
    } else setBlocked(null);
  }, []);

  useEffect(() => {
    check();
    const handle = plugin('App')?.addListener?.('resume', check);
    const onFocus = () => check();
    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      Promise.resolve(handle)
        .then((h) => h?.remove?.())
        .catch(() => {});
    };
  }, [check]);

  const s = useUpdates();
  if (!blocked) return null;
  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-neutral-950 p-6 text-center text-white">
      <div className="w-full max-w-sm">
        <img src="/logo.png" alt="" className="mx-auto mb-5 h-16 w-16 rounded-2xl" />
        <h1 className="text-xl font-semibold">{t('updates.requiredTitle')}</h1>
        <p className="mt-2 text-sm leading-relaxed text-neutral-400">{t('updates.requiredBody', { current: blocked.current })}</p>
        <Button size="lg" className="mt-6 w-full" icon="refresh" onClick={() => install(t, s.url, s.latest || blocked.min)}>
          {STORE_BUILD ? t('updates.openStore') : s.latest ? t('updates.installVersion', { version: s.latest }) : t('updates.install')}
        </Button>
        <button type="button" onClick={check} className="mt-4 text-xs text-neutral-500 underline-offset-2 hover:underline">
          {t('updates.checkAgainDone')}
        </button>
      </div>
    </div>
  );
}
