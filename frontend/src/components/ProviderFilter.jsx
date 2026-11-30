import { useTranslation } from 'react-i18next';
import { Avatar } from './ui';
import useSettings from '../store/settingsStore';
import { useMyProviders } from '../lib/hooks';

/** Client: choose whose appointments / records to show — one provider, or all. Hidden with only one provider. */
export default function ProviderFilter({ className = '', always }) {
  const { t } = useTranslation();
  const { providers } = useMyProviders();
  const selected = useSettings((s) => s.selectedProvider);
  const update = useSettings((s) => s.update);
  if (providers.length < 2 && !always) return null;
  const chip = (active) =>
    `flex items-center gap-2 whitespace-nowrap rounded-full py-1 pl-1 pr-3 text-sm font-medium transition ${
      active ? 'bg-accent text-white shadow-sm' : 'bg-white text-neutral-700 ring-1 ring-neutral-200 hover:bg-neutral-50 dark:bg-neutral-900 dark:text-neutral-200 dark:ring-neutral-700'
    }`;
  const valid = selected === 'all' || providers.some((d) => d.link.provider_id === selected);
  const current = valid ? selected : 'all';
  return (
    <div className={`-mx-1 flex gap-2 overflow-x-auto px-1 py-0.5 [scrollbar-width:none] ${className}`}>
      {providers.length > 1 && (
        <button type="button" className={`${chip(current === 'all')} !pl-3`} onClick={() => update({ selectedProvider: 'all' })}>
          {t('providers.all')}
        </button>
      )}
      {providers.map((d) => (
        <button key={d.link.id} type="button" className={chip(current === d.link.provider_id)} onClick={() => update({ selectedProvider: d.link.provider_id })}>
          <Avatar name={d.name} photo={d.profile?.photo} size={26} />
          {d.name}
        </button>
      ))}
    </div>
  );
}
