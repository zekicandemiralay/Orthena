import { create } from 'zustand';
import { liveQuery } from 'dexie';
import { db } from '../lib/db';

// Does the signed-in account still have to fill in its profile (/setup)?
//
// One shared answer instead of a live query per route: the routes all render
// the same <Protected> wrapper, which React reuses across navigations, so a
// per-instance query would still hold the OLD answer for a moment right after
// Setup saved — and bounce the user straight back to /setup. Setup also sets
// this store itself, synchronously, before it navigates away.

const useSetupStore = create(() => ({ needs: false }));

let sub = null;

/** Follow the account's profile; returns a stop function. */
export function watchSetup(user) {
  sub?.unsubscribe();
  if (!user) {
    useSetupStore.setState({ needs: false });
    return () => {};
  }
  sub = liveQuery(async () => {
    if (user.kind === 'client') {
      const p = await db.client_profiles.get(user.id);
      return !!p && !p.completed_at;
    }
    const d = await db.provider_profiles.get(user.id);
    return !!d && !d.completed_at;
  }).subscribe({
    next: (needs) => useSetupStore.setState({ needs }),
    error: () => {},
  });
  return () => sub?.unsubscribe();
}

export const setupDone = () => useSetupStore.setState({ needs: false });

export default useSetupStore;
