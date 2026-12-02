import { create } from 'zustand';

// Per-device preferences (not synced), in localStorage.
const KEY = 'orthena_settings';

const DEFAULTS = {
  theme: 'system', // 'light' | 'dark' | 'system'
  language: 'tr', // 'tr' (default) | 'en'
  weekStartsOn: 1,
  calendarView: 'week', // 'month' | 'week' | 'day' | 'list'
  defaultDuration: 30, // minutes, new appointments (provider)
  dayStart: 8, // first hour shown in the day/week grid
  notifications: true,
  // Client: reminders before each appointment, in minutes (system notifications on Android, in-app elsewhere)
  reminders: [1440, 120],
  // Provider: reminders before each of their appointments, in minutes ([] = none)
  providerReminders: [15],
  selectedProvider: 'all', // client: which provider's records the home screen shows
  emailHintDismissed: [], // account ids that were offered "add an email" here and chose to skip it (or did)
  // Weather
  weatherEnabled: true,
  tempUnit: 'C',
  weatherHome: null, // a fixed place { name, detail, latitude, longitude }, or null = this device's location
  lastPosition: null, // last location fix { latitude, longitude, name, detail, at }
};

function load() {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...DEFAULTS };
  }
}

export function applyTheme(theme) {
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#0a0a0a' : '#ffffff');
}

const useSettings = create((set, get) => ({
  ...load(),
  update(patch) {
    const { update, ...rest } = { ...get(), ...patch }; // eslint-disable-line no-unused-vars
    try {
      localStorage.setItem(KEY, JSON.stringify(rest));
    } catch {
      /* storage unavailable: applies for this session */
    }
    set(patch);
    if (patch.theme) applyTheme(patch.theme);
  },
}));

export default useSettings;
