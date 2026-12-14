import { useSyncExternalStore } from 'react';
import { getData, getSetting, onLocalChange, replaceData, setSetting } from './store.ts';
import { loadAppData, saveAppData } from './drive.ts';
import { getAccountEmail, isSignedIn } from './google.ts';

export type SyncStatus = 'off' | 'loading' | 'saving' | 'saved' | 'error';

let status: { state: SyncStatus; message?: string; at?: string } = { state: 'off' };
const listeners = new Set<() => void>();
function set(next: typeof status) {
  status = next;
  listeners.forEach((l) => l());
}

export function useSyncStatus() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => status,
  );
}

let timer: ReturnType<typeof setTimeout> | undefined;
let started = false;

async function saveNow() {
  if (!isSignedIn()) return;
  set({ state: 'saving' });
  try {
    await saveAppData(getData());
    set({ state: 'saved', at: new Date().toISOString() });
  } catch (err) {
    set({ state: 'error', message: (err as Error).message });
  }
}

/** Loads the Drive copy (if newer) and then saves every local change after a short pause. */
export async function startDriveSync() {
  // Drop any save queued for the previous account.
  clearTimeout(timer);
  set({ state: 'loading' });
  try {
    const remote = await loadAppData();
    const local = getData();
    const email = getAccountEmail();
    const owner = getSetting<string>('dataOwner', '');
    if (email && owner && owner !== email) {
      // Switched to a different Google account: never copy the last account's
      // shows into this one. Load this account's data, or start empty.
      replaceData(remote ?? { version: 1, shows: [], episodes: [], updatedAt: new Date(0).toISOString() }, true);
      setSetting('dataOwner', email);
      set({ state: 'saved', at: new Date().toISOString() });
    } else if (remote && remote.updatedAt > local.updatedAt) {
      replaceData(remote, true);
      set({ state: 'saved', at: new Date().toISOString() });
    } else if (local.shows.length || local.episodes.length) {
      await saveNow();
    } else {
      set({ state: 'saved', at: new Date().toISOString() });
    }
    if (email) setSetting('dataOwner', email);
  } catch (err) {
    set({ state: 'error', message: (err as Error).message });
  }
  if (!started) {
    started = true;
    onLocalChange(() => {
      clearTimeout(timer);
      timer = setTimeout(saveNow, 1500);
    });
  }
}

export function stopDriveSync() {
  clearTimeout(timer);
  set({ state: 'off' });
}
