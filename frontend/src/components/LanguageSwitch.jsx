import { useTranslation } from 'react-i18next';
import useSettings from '../store/settingsStore';
import Icon from './Icons';

/** EN / TR toggle for the sign-in screens. */
export default function LanguageSwitch() {
  const { i18n } = useTranslation();
  const update = useSettings((s) => s.update);
  const current = i18n.language?.startsWith('tr') ? 'tr' : 'en';
  const next = current === 'tr' ? 'en' : 'tr';
  return (
    <button
      type="button"
      onClick={() => {
        update({ language: next });
        i18n.changeLanguage(next);
      }}
      className="flex items-center gap-1.5 rounded-full bg-white/70 px-3 py-1.5 text-xs font-semibold text-neutral-600 shadow-sm ring-1 ring-neutral-200 backdrop-blur hover:bg-white dark:bg-neutral-900/70 dark:text-neutral-300 dark:ring-neutral-800"
    >
      <Icon name="globe" size={14} />
      {current.toUpperCase()}
    </button>
  );
}
