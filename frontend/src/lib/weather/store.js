import { useEffect, useMemo } from 'react';
import { create } from 'zustand';
import { format } from 'date-fns';
import i18n from 'i18next';
import { db } from '../db';
import useSettings from '../../store/settingsStore';
import { fetchRecent, getCurrentPositionSafe, hourKey, reverseGeocode } from './provider';

// Weather for the home screen and the calendar, fetched straight from
// Open-Meteo by the device — no Quarc server and no other Quarc app involved.
//
// Place: a fixed place chosen in Settings, otherwise this device's location.
// Data: memory -> IndexedDB (shows offline) -> network when older than an
// hour. One chunk per place covers the last 92 days and the next 16.

const RECENT_MAX_AGE = 60 * 60 * 1000;
const RETRY_AFTER = 5 * 60 * 1000;
const POSITION_EVERY = 30 * 60 * 1000;

export const toDateStr = (d) => format(d, 'yyyy-MM-dd');
const locKey = (lat, lon) => `${lat.toFixed(2)},${lon.toFixed(2)}`;
const online = () => typeof navigator === 'undefined' || navigator.onLine !== false;

export const useWeatherStore = create(() => ({
  chunks: {}, // key -> { days, hours, current, fetchedAt }
  version: 0,
  tick: 0,
  locating: false,
  error: null,
}));

const inflight = new Map();
const failedAt = new Map();

function putChunk(key, chunk) {
  useWeatherStore.setState((s) => ({ chunks: { ...s.chunks, [key]: chunk }, version: s.version + 1, error: null }));
}

async function ensure(loc) {
  const key = `r:${loc.key}`;
  if (inflight.has(key)) return inflight.get(key);
  const job = (async () => {
    let chunk = useWeatherStore.getState().chunks[key];
    if (!chunk) {
      const row = await db.weather.get(key).catch(() => null);
      if (row) {
        chunk = row.data;
        putChunk(key, chunk);
      }
    }
    const fresh = chunk && Date.now() - chunk.fetchedAt < RECENT_MAX_AGE;
    if (fresh || !online() || Date.now() - (failedAt.get(key) || 0) < RETRY_AFTER) return;
    try {
      const data = { ...(await fetchRecent(loc.latitude, loc.longitude)), fetchedAt: Date.now() };
      putChunk(key, data);
      await db.weather.put({ key, fetchedAt: data.fetchedAt, data });
      const all = await db.weather.toArray();
      if (all.length > 12) await db.weather.bulkDelete(all.sort((a, b) => a.fetchedAt - b.fetchedAt).slice(0, all.length - 12).map((r) => r.key));
    } catch (e) {
      failedAt.set(key, Date.now());
      useWeatherStore.setState({ error: e.message });
    }
  })().finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}

export function locationOf(settings) {
  const p = settings.weatherHome || settings.lastPosition;
  if (!p) return null;
  return {
    key: locKey(p.latitude, p.longitude),
    latitude: p.latitude,
    longitude: p.longitude,
    name: p.name || `${p.latitude.toFixed(2)}, ${p.longitude.toFixed(2)}`,
    detail: p.detail || '',
    source: settings.weatherHome ? 'fixed' : 'device',
  };
}

export function useWeatherLocation() {
  const home = useSettings((s) => s.weatherHome);
  const last = useSettings((s) => s.lastPosition);
  return useMemo(() => locationOf({ weatherHome: home, lastPosition: last }), [home, last]);
}

/** The loaded chunk for the current place (kept fresh), or null. */
function useChunk() {
  const enabled = useSettings((s) => s.weatherEnabled);
  const loc = useWeatherLocation();
  const tick = useWeatherStore((s) => s.tick);
  const chunk = useWeatherStore((s) => (loc ? s.chunks[`r:${loc.key}`] : null));
  useEffect(() => {
    if (enabled && loc) ensure(loc);
  }, [enabled, loc, tick]);
  return { enabled, loc, chunk: enabled ? chunk : null };
}

/**
 * For the home screen: { loc, now: [temp, code, isDay] | null, today: [max, min, code] | null,
 * hours: next 24 h [{ ms, temp, code, isDay }], days: next 7 [{ date, max, min, code }] }.
 */
export function useForecast() {
  const { enabled, loc, chunk } = useChunk();
  const tick = useWeatherStore((s) => s.tick);
  return useMemo(() => {
    if (!enabled) return { enabled: false };
    if (!loc || !chunk) return { enabled: true, loc, now: null, today: null, hours: [], days: [] };
    const nowMs = Date.now();
    const thisHour = nowMs - (nowMs % 3600000);
    const live = chunk.current && nowMs - chunk.fetchedAt < 90 * 60000 ? [chunk.current.t, chunk.current.c, chunk.current.d] : null;
    const hours = [];
    for (let i = 0; i < 24; i++) {
      const ms = thisHour + i * 3600000;
      const h = chunk.hours[hourKey(ms)];
      if (h) hours.push({ ms, temp: h[0], code: h[1], isDay: !!h[2] });
    }
    const days = [];
    const d0 = new Date();
    for (let i = 0; i < 7; i++) {
      const date = toDateStr(new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + i));
      const v = chunk.days[date];
      if (v) days.push({ date, max: v[0], min: v[1], code: v[2] });
    }
    return {
      enabled: true,
      loc,
      now: live || (hours[0] ? [hours[0].temp, hours[0].code, hours[0].isDay ? 1 : 0] : null),
      today: chunk.days[toDateStr(new Date())] || null,
      hours,
      days,
      fetchedAt: chunk.fetchedAt,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, loc, chunk, tick]);
}

/** For the calendar: dayAt('YYYY-MM-DD') -> [max, min, code] | null, hourAt(ms) -> [temp, code, isDay] | null */
export function useWeatherLookup() {
  const { enabled, chunk } = useChunk();
  return useMemo(
    () => ({
      enabled: enabled && !!chunk,
      dayAt: (date) => chunk?.days?.[date] || null,
      hourAt: (ms) => chunk?.hours?.[hourKey(ms - (ms % 3600000))] || null,
    }),
    [enabled, chunk]
  );
}

// ---- device location ------------------------------------------------------------------

const distKm = (a, b) => {
  const dLat = ((b.latitude - a.latitude) * Math.PI) / 180;
  const dLon = (((b.longitude - a.longitude) * Math.PI) / 180) * Math.cos((a.latitude * Math.PI) / 180);
  return 6371 * Math.hypot(dLat, dLon);
};

/** A fresh location fix (when following the device). Resolves true when one was obtained. */
export async function refreshPosition() {
  const s = useSettings.getState();
  if (!s.weatherEnabled || s.weatherHome || useWeatherStore.getState().locating) return false;
  useWeatherStore.setState({ locating: true });
  try {
    const pos = await getCurrentPositionSafe();
    if (!pos) return false;
    const last = useSettings.getState().lastPosition;
    if (last?.name && distKm(last, pos) < 2) {
      useSettings.getState().update({ lastPosition: { ...last, at: Date.now() } });
      return true;
    }
    const lang = (i18n.language || 'en').slice(0, 2);
    const named = await reverseGeocode(pos.latitude, pos.longitude, { language: lang });
    useSettings.getState().update({
      lastPosition: {
        latitude: Math.round(pos.latitude * 1000) / 1000,
        longitude: Math.round(pos.longitude * 1000) / 1000,
        name: named?.name || null,
        detail: named?.detail || '',
        at: Date.now(),
      },
    });
    return true;
  } finally {
    useWeatherStore.setState({ locating: false });
  }
}

/** While signed in: keep the location and forecast fresh. */
export function startWeather() {
  const bump = () => useWeatherStore.setState((s) => ({ tick: s.tick + 1 }));
  const onVisible = () => {
    if (document.visibilityState !== 'visible') return;
    bump();
    const last = useSettings.getState().lastPosition;
    if (!last || Date.now() - (last.at || 0) > POSITION_EVERY) refreshPosition();
  };
  refreshPosition();
  const timer = setInterval(() => {
    bump();
    refreshPosition();
  }, POSITION_EVERY);
  const minute = setInterval(bump, 10 * 60000);
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', bump);
  return () => {
    clearInterval(timer);
    clearInterval(minute);
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('online', bump);
  };
}
