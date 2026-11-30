import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './en.json';
import tr from './tr.json';
import useSettings from '../store/settingsStore';

// Turkish by default; English only when chosen (Settings, or the button on the
// sign-in screens). Anything else — including the old "auto" — is Turkish.
function resolve() {
  return useSettings.getState().language === 'en' ? 'en' : 'tr';
}

i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, tr: { translation: tr } },
  lng: resolve(),
  fallbackLng: 'tr',
  interpolation: { escapeValue: false },
  returnNull: false,
});

if (typeof document !== 'undefined') document.documentElement.lang = i18n.language;

let onChange = () => {};
/** Called with the new language, e.g. to tell the server (push texts). */
export const onLanguageChange = (fn) => {
  onChange = fn;
};

/** 'tr' | 'en' */
export function setLanguage(choice) {
  useSettings.getState().update({ language: choice });
  const lang = resolve();
  i18n.changeLanguage(lang);
  document.documentElement.lang = lang;
  onChange(lang);
}

export default i18n;
