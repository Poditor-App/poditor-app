import { useSyncExternalStore } from 'react';
import { getData, onLocalChange, replaceData } from './store.ts';
import { loadAppData, saveAppData } from './drive.ts';
import { isSignedIn } from './google.ts';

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
  set({ state: 'loading' });
  try {
    const remote = await loadAppData();
    const local = getData();
    if (remote && remote.updatedAt > local.updatedAt) {
      replaceData(remote, true);
      set({ state: 'saved', at: new Date().toISOString() });
    } else if (local.shows.length || local.episodes.length) {
      await saveNow();
    } else {
      set({ state: 'saved', at: new Date().toISOString() });
    }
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
