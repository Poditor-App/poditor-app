/** Pure helpers for syncing with the database. Kept free of browser APIs so they can be unit tested. */
import type { AppData, Episode, Show } from './types.ts';

export type Kind = 'show' | 'episode';
export const key = (kind: Kind, id: string) => `${kind}:${id}`;

/** What the server last confirmed for each record: its version and the exact JSON we agreed on. */
export type Known = Map<string, { version: number; json: string }>;

export interface Change {
  kind: Kind;
  id: string;
  op: 'put' | 'delete';
  baseVersion: number;
  record?: Show | Episode;
  json?: string;
}

/** Local edits that the server hasn't seen yet. Shows go first so new episodes have a show to belong to. */
export function pendingChanges(data: AppData, known: Known): Change[] {
  const puts: Change[] = [];
  const present = new Set<string>();
  const add = (kind: Kind, record: Show | Episode) => {
    const k = key(kind, record.id);
    present.add(k);
    const json = JSON.stringify(record);
    const prev = known.get(k);
    if (!prev || prev.json !== json) puts.push({ kind, id: record.id, op: 'put', baseVersion: prev?.version ?? 0, record, json });
  };
  data.shows.forEach((s) => add('show', s));
  data.episodes.forEach((e) => add('episode', e));
  const deletes: Change[] = [];
  for (const [k, v] of known) {
    if (present.has(k)) continue;
    const [kind, id] = k.split(/:(.*)/s) as [Kind, string];
    deletes.push({ kind, id, op: 'delete', baseVersion: v.version });
  }
  // Episodes before shows when deleting, shows before episodes when saving.
  deletes.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'episode' ? -1 : 1));
  return [...puts, ...deletes];
}

export interface RemoteRecords {
  shows: { id: string; version: number; data: Show }[];
  episodes: { id: string; version: number; data: Episode }[];
}

/**
 * Brings in the server's copy while keeping local edits that haven't been
 * saved yet. Returns the merged data and the new `known` map.
 */
export function mergeRemote(local: AppData, remote: RemoteRecords, known: Known): { data: AppData; known: Known } {
  const nextKnown: Known = new Map();
  const dirty = (kind: Kind, record: Show | Episode) => {
    const prev = known.get(key(kind, record.id));
    return !prev || prev.json !== JSON.stringify(record);
  };

  function mergeList<T extends Show | Episode>(kind: Kind, localList: T[], remoteList: { id: string; version: number; data: T }[]): T[] {
    const localById = new Map(localList.map((r) => [r.id, r]));
    const out: T[] = [];
    const seen = new Set<string>();
    for (const r of remoteList) {
      seen.add(r.id);
      nextKnown.set(key(kind, r.id), { version: r.version, json: JSON.stringify(r.data) });
      const mine = localById.get(r.id);
      if (mine && dirty(kind, mine)) {
        // Keep the unsaved local edit; it is pushed against the version we last knew.
        const prev = known.get(key(kind, r.id));
        if (prev) nextKnown.set(key(kind, r.id), prev);
        out.push(mine);
      } else if (mine || !known.has(key(kind, r.id)) || known.get(key(kind, r.id))!.version < r.version) {
        out.push(r.data);
      } else {
        // We deleted it locally and haven't told the server yet: keep it deleted.
        nextKnown.set(key(kind, r.id), known.get(key(kind, r.id))!);
      }
    }
    for (const r of localList) {
      if (seen.has(r.id)) continue;
      // Never saved: keep. Saved before but gone from the server: deleted elsewhere, drop it.
      if (!known.has(key(kind, r.id))) out.push(r);
    }
    return out;
  }

  const shows = mergeList('show', local.shows, remote.shows);
  const showIds = new Set(shows.map((s) => s.id));
  const episodes = mergeList('episode', local.episodes, remote.episodes).filter((e) => showIds.has(e.showId));
  return { data: { ...local, shows, episodes }, known: nextKnown };
}

/** Combines the old Drive file and this browser's copy for the one-time import. Newer episode edits win. */
export function combineForImport(...sources: (Pick<AppData, 'shows' | 'episodes'> | null | undefined)[]) {
  const shows = new Map<string, Show>();
  const episodes = new Map<string, Episode>();
  for (const src of sources) {
    if (!src) continue;
    for (const s of src.shows ?? []) if (!shows.has(s.id)) shows.set(s.id, s);
    for (const e of src.episodes ?? []) {
      const prev = episodes.get(e.id);
      if (!prev || (e.updatedAt ?? '') > (prev.updatedAt ?? '')) episodes.set(e.id, e);
    }
  }
  return { shows: [...shows.values()], episodes: [...episodes.values()].filter((e) => shows.has(e.showId)) };
}
