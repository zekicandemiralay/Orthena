import { create } from 'zustand';
import { api, isNetworkError } from '../lib/api';

// KVKK: has this client consented to the CURRENT texts? Clients without it
// are sent to /consent (the server also refuses their records until then).
// Providers are never asked here.

const KEY = 'orthena_consent';

const cached = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || 'null');
  } catch {
    return null;
  }
};

const usePrivacy = create(() => ({
  needs: false, // send to /consent
  known: false, // answered (by the server, or from last time) — until then clients see a splash
  texts: null, // { version, controller, notice: {tr,en}, consent: {tr,en} }
  status: null, // { current, version, given_at, withdrawn_at }
}));

function remember(accountId, status) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ accountId, current: !!status?.current, version: status?.version }));
  } catch {
    /* ignore */
  }
}

/** On sign-in (clients): ask the server; offline, trust what was known last time. */
export async function loadPrivacy(user) {
  if (user?.kind !== 'client') {
    usePrivacy.setState({ needs: false, known: true, status: null });
    return;
  }
  const c = cached();
  if (c?.accountId === user.id) usePrivacy.setState({ needs: !c.current, known: true });
  try {
    const data = await api('/api/privacy');
    const { status, ...texts } = data;
    usePrivacy.setState({ texts, status, needs: !status?.current, known: true });
    remember(user.id, status);
  } catch (e) {
    // Offline (or the server is down): don't lock the app; the server still
    // refuses records without consent, and sync then asks (consentRequired).
    usePrivacy.setState({ known: true });
    if (!isNetworkError(e)) throw e;
  }
}

/** The server refused records for lack of consent (e.g. the texts changed). */
export function consentRequired(user) {
  usePrivacy.setState({ needs: true });
  if (user) remember(user.id, { current: false });
  loadPrivacy(user).catch(() => {});
}

export async function giveConsent(user, version) {
  const { status } = await api('/api/privacy/consent', { method: 'POST', body: { version } });
  usePrivacy.setState({ status, needs: !status.current });
  remember(user.id, status);
  return status;
}

export async function withdrawConsent(user) {
  const { status } = await api('/api/privacy/withdraw', { method: 'POST' });
  usePrivacy.setState({ status, needs: true });
  remember(user.id, status);
  return status;
}

export function resetPrivacy() {
  usePrivacy.setState({ needs: false, known: false, texts: null, status: null });
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

export default usePrivacy;
