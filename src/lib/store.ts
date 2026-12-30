import { useSyncExternalStore } from 'react';
import type { AppData, Episode, Show, ShowProfile } from './types.ts';
import { nowIso, uid } from './util.ts';
import { pruneData, stripYouTubeData } from './retention.ts';

const STORAGE_KEY = 'poditor.data.v1';

export const DEFAULT_PROFILE: ShowProfile = {
  tone: 'Conversational and fun, never clickbait.',
  titleFormat: '',
  avoidWords: '',
  titleMaxChars: 70,
  summaryMaxChars: 600,
  descriptionMaxChars: 1500,
};

export const DEFAULT_CHECKLIST = [
  'Title chosen',
  'Spotify summary pasted',
  'YouTube description and chapters pasted',
  'Thumbnail ready',
  'Episode uploaded to Spotify',
  'Shared on socials',
];

function emptyData(): AppData {
  return { version: 1, shows: [], episodes: [], updatedAt: new Date(0).toISOString() };
}

function load(): AppData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyData();
    const parsed = JSON.parse(raw) as AppData;
    if (parsed.version !== 1) return emptyData();
    return pruneData(parsed) ?? parsed;
  } catch {
    return emptyData();
  }
}

let state: AppData = load();
const listeners = new Set<() => void>();
const changeHooks = new Set<(data: AppData) => void>();

/** True when the browser refused to save locally (storage full). Drive still has the data. */
export let localStorageFull = false;

function emit() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    localStorageFull = false;
  } catch {
    localStorageFull = true;
  }
  listeners.forEach((l) => l());
}

function commit(next: Omit<AppData, 'updatedAt'>) {
  state = { ...next, updatedAt: nowIso() };
  emit();
  changeHooks.forEach((h) => h(state));
}

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Called after every local change; used by Drive sync. */
export function onLocalChange(hook: (data: AppData) => void) {
  changeHooks.add(hook);
  return () => changeHooks.delete(hook);
}

export function getData(): AppData {
  return state;
}

/** Replaces all data. `fromDrive` skips saving it back to Drive. */
export function replaceData(data: AppData, fromDrive = false) {
  const pruned = pruneData(data);
  state = pruned ?? data;
  emit();
  // A pruned copy differs from what the server has, so save it back.
  if (!fromDrive || pruned) changeHooks.forEach((h) => h(state));
}

/** Removes transcripts and YouTube snapshots older than 30 days (YouTube's storage rule). */
export function pruneExpired() {
  const pruned = pruneData(state);
  if (pruned) commit(pruned);
}

/** Removes everything Poditor got from YouTube from every episode (after Disconnect YouTube). */
export function removeYouTubeData() {
  commit({ ...state, episodes: state.episodes.map(stripYouTubeData) });
}

/** Clears Poditor's data and settings from this browser. */
export function clearDevice() {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith('poditor.')) keys.push(k);
  }
  keys.forEach((k) => localStorage.removeItem(k));
  for (let i = sessionStorage.length - 1; i >= 0; i--) {
    const k = sessionStorage.key(i);
    if (k && k.startsWith('poditor.')) sessionStorage.removeItem(k);
  }
  state = emptyData();
  listeners.forEach((l) => l());
}

export function useData(): AppData {
  return useSyncExternalStore(subscribe, getData);
}

export function useShow(id: string | undefined): Show | undefined {
  const data = useData();
  return data.shows.find((s) => s.id === id);
}

export function useEpisode(id: string | undefined): Episode | undefined {
  const data = useData();
  return data.episodes.find((e) => e.id === id);
}

export function createShow(name: string): Show {
  const show: Show = {
    id: uid(),
    name,
    youtubeSource: '',
    profile: { ...DEFAULT_PROFILE },
    filmLookup: false,
    checklistTemplate: [...DEFAULT_CHECKLIST],
    createdAt: nowIso(),
  };
  commit({ ...state, shows: [...state.shows, show] });
  return show;
}

export function updateShow(id: string, patch: Partial<Show>) {
  commit({ ...state, shows: state.shows.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
}

export function deleteShow(id: string) {
  commit({
    ...state,
    shows: state.shows.filter((s) => s.id !== id),
    episodes: state.episodes.filter((e) => e.showId !== id),
  });
}

function newEpisode(showId: string): Episode {
  const show = state.shows.find((s) => s.id === showId);
  const ts = nowIso();
  return {
    id: uid(),
    showId,
    workingTitle: 'Untitled episode',
    topic: '',
    airDate: '',
    guests: '',
    status: 'Idea',
    notes: '',
    rundown: [],
    research: [],
    films: [],
    ai: { titles: [], chosenTitle: '', spotifySummary: '', youtubeDescription: '', chapters: [], keywords: [] },
    checklist: (show?.checklistTemplate ?? DEFAULT_CHECKLIST).map((text) => ({ id: uid(), text, done: false })),
    createdAt: ts,
    updatedAt: ts,
  };
}

export function createEpisode(showId: string): Episode {
  return createEpisodes(showId, [{}])[0];
}

/** Adds several episodes in one save, each starting with the given fields. */
export function createEpisodes(showId: string, starts: Partial<Episode>[]): Episode[] {
  const added = starts.map((fields) => ({ ...newEpisode(showId), ...fields }));
  commit({ ...state, episodes: [...state.episodes, ...added] });
  return added;
}

export function updateEpisode(id: string, patch: Partial<Episode> | ((e: Episode) => Partial<Episode>)) {
  commit({
    ...state,
    episodes: state.episodes.map((e) => {
      if (e.id !== id) return e;
      const p = typeof patch === 'function' ? patch(e) : patch;
      return { ...e, ...p, updatedAt: nowIso() };
    }),
  });
}

export function deleteEpisode(id: string) {
  commit({ ...state, episodes: state.episodes.filter((e) => e.id !== id) });
}

// ---- Small settings stored on this device only (never secrets unless the user opts in) ----

export function getSetting<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`poditor.setting.${key}`);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function setSetting<T>(key: string, value: T) {
  localStorage.setItem(`poditor.setting.${key}`, JSON.stringify(value));
}

export function getEpisodeById(id: string): Episode | undefined {
  return state.episodes.find((e) => e.id === id);
}
