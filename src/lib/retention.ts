/**
 * YouTube's developer policies let an app keep data it got from YouTube
 * (caption text, video metadata) for 30 days, after which it must be
 * refreshed or deleted. These helpers apply that rule to episodes. The Worker
 * runs the same rule in the database every day (worker/src/retention.js).
 */
import type { AppData, Episode } from './types.ts';
import { snapshotExpired } from './ytmeta.ts';

export const TRANSCRIPT_DAYS = 30;
const DAY = 86_400_000;

export function transcriptExpiresAt(fetchedAt: string): Date {
  return new Date(Date.parse(fetchedAt) + TRANSCRIPT_DAYS * DAY);
}

export function transcriptExpired(fetchedAt: string, now = Date.now()): boolean {
  const t = Date.parse(fetchedAt);
  return Number.isNaN(t) || now - t > TRANSCRIPT_DAYS * DAY;
}

/** Removes an expired transcript and expired YouTube snapshots. Returns the same object when nothing changed. */
export function pruneEpisode(e: Episode, now = Date.now()): Episode {
  let next = e;
  if (e.transcript && transcriptExpired(e.transcript.fetchedAt, now)) {
    const { transcript: _gone, ...rest } = next;
    next = rest as Episode;
  }
  const yt = e.destinations?.youtube;
  if (yt && yt.snapshots.some((s) => snapshotExpired(s.at, now))) {
    next = {
      ...next,
      destinations: { ...next.destinations, youtube: { ...yt, snapshots: yt.snapshots.filter((s) => !snapshotExpired(s.at, now)) } },
    };
  }
  return next;
}

/** Applies pruneEpisode to every episode. Returns null when nothing changed. */
export function pruneData(data: AppData, now = Date.now()): AppData | null {
  let changed = false;
  const episodes = data.episodes.map((e) => {
    const p = pruneEpisode(e, now);
    if (p !== e) changed = true;
    return p;
  });
  return changed ? { ...data, episodes } : null;
}

/** Everything Poditor got from YouTube, removed when YouTube is disconnected. Digital Producer text stays. */
export function stripYouTubeData(e: Episode): Episode {
  if (!e.transcript && !e.destinations?.youtube?.snapshots.length) return e;
  const { transcript: _gone, ...rest } = e;
  const yt = e.destinations?.youtube;
  return {
    ...(rest as Episode),
    ...(yt ? { destinations: { ...e.destinations, youtube: { ...yt, snapshots: [] } } } : {}),
  };
}
