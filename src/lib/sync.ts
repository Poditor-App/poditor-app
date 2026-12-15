/**
 * Keeps this browser's copy of shows and episodes saved.
 * - Database mode (the Worker has its database connected): each show and
 *   episode is saved to Poditor's database on its own, with conflict checks.
 * - Drive mode (fallback when the database isn't set up): the whole data file
 *   is saved to poditor-data.json in the user's Drive, as in v0.1.
 */
import { useSyncExternalStore } from 'react';
import { getData, getSetting, onLocalChange, replaceData, setSetting } from './store.ts';
import { loadAppData, saveAppData } from './drive.ts';
import { getAccountEmail, getAccountName, isSignedIn } from './google.ts';
import {
  ApiError,
  backendAvailable,
  deleteRemoteEpisode,
  deleteRemoteShow,
  getMe,
  getRemoteData,
  importData,
  putEpisode,
  putMyName,
  putShow,
} from './cloud.ts';
import { clearTeamData, roleFor, setTeamData } from './team.ts';
import { canEditShow, hasAllowedChange } from './permissions.ts';
import { combineForImport, key, mergeRemote, pendingChanges, type Known } from './merge.ts';
import type { AppData, Episode, Show } from './types.ts';

export type SyncStatus = 'off' | 'loading' | 'saving' | 'saved' | 'error';
export type SyncMode = 'drive' | 'cloud' | null;

let status: { state: SyncStatus; mode: SyncMode; message?: string; at?: string } = { state: 'off', mode: null };
const listeners = new Set<() => void>();
function set(next: Partial<typeof status>) {
  status = { ...status, message: undefined, ...next };
  listeners.forEach((l) => l());
}

export function syncMode(): SyncMode {
  return status.mode;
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

const emptyData = (): AppData => ({ version: 1, shows: [], episodes: [], updatedAt: new Date(0).toISOString() });

let timer: ReturnType<typeof setTimeout> | undefined;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let hooked = false;
let session = 0; // bumps on every start/stop so stale async work can tell it's stale

// ---------- Drive mode (v0.1 behaviour) ----------

async function driveSaveNow() {
  if (!isSignedIn()) return;
  set({ state: 'saving' });
  try {
    await saveAppData(getData());
    set({ state: 'saved', at: new Date().toISOString() });
  } catch (err) {
    set({ state: 'error', message: (err as Error).message });
  }
}

async function startDrive() {
  const remote = await loadAppData();
  const local = getData();
  const email = getAccountEmail();
  const owner = getSetting<string>('dataOwner', '');
  if (email && owner && owner !== email) {
    // Switched Google account: never copy the last account's shows into this one.
    replaceData(remote ?? emptyData(), true);
    set({ state: 'saved', at: new Date().toISOString() });
  } else if (remote && remote.updatedAt > local.updatedAt) {
    replaceData(remote, true);
    set({ state: 'saved', at: new Date().toISOString() });
  } else if (local.shows.length || local.episodes.length) {
    await driveSaveNow();
  } else {
    set({ state: 'saved', at: new Date().toISOString() });
  }
}

// ---------- Database mode ----------

let known: Known = new Map();
let pushing: Promise<void> | null = null;
let pushAgain = false;

function applyServerCopy(kind: 'show' | 'episode', id: string, current: { version: number; data: Show | Episode } | null) {
  const data = getData();
  if (kind === 'show') {
    const shows = current
      ? data.shows.some((s) => s.id === id)
        ? data.shows.map((s) => (s.id === id ? (current.data as Show) : s))
        : [...data.shows, current.data as Show]
      : data.shows.filter((s) => s.id !== id);
    replaceData({ ...data, shows, episodes: current ? data.episodes : data.episodes.filter((e) => e.showId !== id) }, true);
  } else {
    const episodes = current
      ? data.episodes.some((e) => e.id === id)
        ? data.episodes.map((e) => (e.id === id ? (current.data as Episode) : e))
        : [...data.episodes, current.data as Episode]
      : data.episodes.filter((e) => e.id !== id);
    replaceData({ ...data, episodes }, true);
  }
  if (current) known.set(key(kind, id), { version: current.version, json: JSON.stringify(current.data) });
  else known.delete(key(kind, id));
}

async function pushOnce(mySession: number) {
  const changes = pendingChanges(getData(), known);
  if (changes.length === 0) {
    if (status.state !== 'error') set({ state: 'saved', at: new Date().toISOString() });
    return;
  }
  set({ state: 'saving' });
  let note: string | undefined;
  let refresh = false;
  for (const c of changes) {
    if (mySession !== session) return;
    const k = key(c.kind, c.id);
    const prev = known.get(k);
    if (c.op === 'put' && prev) {
      // Skip saves the server would refuse or ignore for my role on this show,
      // such as an automatic feed check by Talent. The server copy comes back on the next refresh.
      const role = roleFor(c.kind === 'show' ? c.id : (c.record as Episode).showId);
      const allowed =
        c.kind === 'show'
          ? canEditShow(role)
          : role === 'producer' || hasAllowedChange(JSON.parse(prev.json), c.record as unknown as Record<string, unknown>, role);
      if (!allowed) {
        known.set(k, { version: prev.version, json: c.json! });
        continue;
      }
    }
    try {
      if (c.op === 'put') {
        const res =
          c.kind === 'show' ? await putShow(c.record as Show, c.baseVersion) : await putEpisode(c.record as Episode, c.baseVersion);
        known.set(k, { version: res.version, json: c.json! });
      } else {
        if (c.kind === 'show') await deleteRemoteShow(c.id);
        else await deleteRemoteEpisode(c.id);
        known.delete(k);
        if (c.kind === 'show') for (const kk of [...known.keys()]) if (kk.startsWith('episode:')) {
          // The server deletes a show's episodes with it.
          const id = kk.slice('episode:'.length);
          if (!getData().episodes.some((e) => e.id === id)) known.delete(kk);
        }
      }
    } catch (err) {
      if (mySession !== session) return;
      if (err instanceof ApiError && err.status === 409) {
        applyServerCopy(c.kind, c.id, (err.body.current as { version: number; data: Show | Episode }) ?? null);
        note = 'Someone changed this on another device, so Poditor loaded the newer copy.';
      } else if (err instanceof ApiError && err.status === 403) {
        // My role doesn't allow this. Stop retrying and load the team's copy.
        if (c.op === 'put') known.set(k, { version: c.baseVersion, json: c.json! });
        else known.delete(k);
        note = err.message;
        refresh = true;
      } else if (err instanceof ApiError && (err.status === 410 || err.status === 404) && c.op === 'put' && c.baseVersion > 0) {
        applyServerCopy(c.kind, c.id, null);
        note = 'An item was deleted on another device.';
      } else {
        set({ state: 'error', message: (err as Error).message });
        clearTimeout(retryTimer);
        retryTimer = setTimeout(schedulePush, 30_000);
        return;
      }
    }
  }
  set({ state: 'saved', at: new Date().toISOString(), message: note });
  if (refresh) void refreshFromServer();
}

function schedulePush() {
  if (status.mode !== 'cloud') return;
  const mySession = session;
  if (pushing) {
    pushAgain = true;
    return;
  }
  pushing = pushOnce(mySession).finally(() => {
    pushing = null;
    if (pushAgain && mySession === session) {
      pushAgain = false;
      schedulePush();
    }
  });
}

/** Pulls changes made elsewhere, keeping any local edits that are still waiting to save. */
export async function refreshFromServer() {
  if (status.mode !== 'cloud' || !isSignedIn()) return;
  const mySession = session;
  try {
    const remote = await getRemoteData();
    if (mySession !== session) return;
    const merged = mergeRemote(getData(), remote, known);
    known = merged.known;
    setTeamData(remote);
    replaceData({ ...merged.data, updatedAt: new Date().toISOString() }, true);
    schedulePush();
  } catch (err) {
    if (mySession === session) set({ state: 'error', message: (err as Error).message });
  }
}

async function startCloud(mySession: number) {
  const email = getAccountEmail();
  const owner = getSetting<string>('dataOwner', '');
  const local = owner && owner !== email ? null : getData();

  const me = await getMe();
  const name = getAccountName();
  if (name && name !== me.name) void putMyName(name).catch(() => undefined);
  if (!me.importedAt) {
    // One time: bring over everything saved in v0.1 (Drive file and this browser).
    let drive: AppData | null = null;
    try {
      drive = await loadAppData();
    } catch {
      drive = null;
    }
    const combined = combineForImport(drive, local);
    const result = await importData(combined);
    if (!result.alreadyImported && (result.shows || result.episodes)) {
      set({ message: `Moved ${result.shows} shows and ${result.episodes} episodes into Poditor's database.` });
    }
  }
  if (mySession !== session) return;
  const remote = await getRemoteData();
  if (mySession !== session) return;
  // The server is the source of truth at sign-in.
  known = new Map();
  const merged = mergeRemote(emptyData(), remote, known);
  known = merged.known;
  setTeamData(remote);
  replaceData({ ...merged.data, updatedAt: new Date().toISOString() }, true);
  const message = status.message;
  set({ state: 'saved', at: new Date().toISOString(), message });
}

function onVisible() {
  if (document.visibilityState === 'visible') void refreshFromServer();
}

/** Picks database or Drive mode, loads the data, then saves every change after a short pause. */
export async function startSync() {
  clearTimeout(timer);
  clearTimeout(retryTimer);
  const mySession = ++session;
  known = new Map();
  set({ state: 'loading', mode: null });
  try {
    const cloud = await backendAvailable();
    if (mySession !== session) return;
    set({ state: 'loading', mode: cloud ? 'cloud' : 'drive' });
    if (cloud) await startCloud(mySession);
    else await startDrive();
    if (mySession !== session) return;
    const email = getAccountEmail();
    if (email) setSetting('dataOwner', email);
  } catch (err) {
    if (mySession === session) set({ state: 'error', message: (err as Error).message });
  }
  if (!hooked) {
    hooked = true;
    onLocalChange(() => {
      clearTimeout(timer);
      timer = setTimeout(() => (status.mode === 'cloud' ? schedulePush() : void driveSaveNow()), 1500);
    });
    document.addEventListener('visibilitychange', onVisible);
  }
}

export function stopSync() {
  session++;
  clearTeamData();
  clearTimeout(timer);
  clearTimeout(retryTimer);
  known = new Map();
  set({ state: 'off', mode: null });
}

/** Saves pending changes now instead of after the usual pause. */
export async function flushNow(): Promise<void> {
  clearTimeout(timer);
  if (status.mode === 'cloud') {
    schedulePush();
    while (pushing) await pushing;
  } else if (status.mode === 'drive') {
    await driveSaveNow();
  }
}
