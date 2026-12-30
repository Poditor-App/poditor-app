/**
 * Listing a channel's or playlist's videos page by page, and turning videos
 * into episodes. No browser APIs, so it can be unit tested. YouTube is only read.
 */
import type { Episode, EpisodeStatus } from './types.ts';

export interface VideoSummary {
  id: string;
  title: string;
  publishedAt: string;
  thumbnail?: string;
  isLiveReplay: boolean;
  liveStartedAt?: string;
  /** Set for a stream that is scheduled but hasn't started. */
  scheduledFor?: string;
}

/** Calls a YouTube Data API list endpoint and returns its JSON. */
export type YouTubeGet = <T>(path: string, params: Record<string, string>) => Promise<T>;

export interface VideoPager {
  /** The next page of videos, newest first. */
  next(): Promise<VideoSummary[]>;
  /** False once everything has been listed. */
  hasMore(): boolean;
}

/** YouTube's largest page. */
export const PAGE_SIZE = 50;

interface PlaylistPage {
  items?: { contentDetails: { videoId: string; videoPublishedAt?: string } }[];
  nextPageToken?: string;
}

interface VideoItem {
  id: string;
  snippet: { title: string; publishedAt: string; liveBroadcastContent?: string; thumbnails?: { medium?: { url: string } } };
  liveStreamingDetails?: { actualStartTime?: string; scheduledStartTime?: string };
}

async function videoDetails(get: YouTubeGet, ids: string[]): Promise<VideoSummary[]> {
  if (ids.length === 0) return [];
  const data = await get<{ items?: VideoItem[] }>('videos', { part: 'snippet,liveStreamingDetails', id: ids.join(',') });
  const byId = new Map((data.items ?? []).map((v) => [v.id, v]));
  return ids
    .map((id) => byId.get(id))
    .filter((v): v is VideoItem => !!v)
    .map((v) => {
      const live = v.liveStreamingDetails;
      return {
        id: v.id,
        title: v.snippet.title,
        publishedAt: v.snippet.publishedAt,
        thumbnail: v.snippet.thumbnails?.medium?.url,
        isLiveReplay: !!live?.actualStartTime,
        liveStartedAt: live?.actualStartTime,
        scheduledFor: v.snippet.liveBroadcastContent === 'upcoming' ? live?.scheduledStartTime : undefined,
      };
    });
}

/**
 * A channel's uploads playlist (UU...) is already newest first, so it is read
 * one page at a time. Any other playlist can be in any order, often oldest
 * first, so its video IDs are all read once and sorted before the first page.
 * Each API call costs 1 quota unit.
 */
export function videoPager(get: YouTubeGet, playlistId: string): VideoPager {
  const uploads = playlistId.startsWith('UU');
  let pageToken: string | undefined;
  let more = true;
  let queue: string[] | null = null;
  const seen = new Set<string>();

  async function readPage(token?: string) {
    const page = await get<PlaylistPage>('playlistItems', {
      part: 'contentDetails',
      playlistId,
      maxResults: String(PAGE_SIZE),
      ...(token ? { pageToken: token } : {}),
    });
    return { items: (page.items ?? []).map((i) => i.contentDetails), token: page.nextPageToken };
  }

  async function nextUploads() {
    const page = await readPage(pageToken);
    const videos = await videoDetails(get, page.items.map((i) => i.videoId).filter((id) => !seen.has(id)));
    // Only move on once both calls worked, so a failed page can be retried.
    page.items.forEach((i) => seen.add(i.videoId));
    pageToken = page.token;
    more = !!page.token;
    return videos;
  }

  async function nextSorted() {
    if (!queue) {
      const all = new Map<string, string>();
      let token: string | undefined;
      do {
        const page = await readPage(token);
        page.items.forEach((i) => all.set(i.videoId, i.videoPublishedAt ?? ''));
        token = page.token;
      } while (token);
      queue = [...all].sort((a, b) => b[1].localeCompare(a[1])).map(([id]) => id);
    }
    const videos = await videoDetails(get, queue.slice(0, PAGE_SIZE));
    queue = queue.slice(PAGE_SIZE);
    more = queue.length > 0;
    return videos;
  }

  return { next: uploads ? nextUploads : nextSorted, hasMore: () => more };
}

/** The day a video aired in this device's time zone, as YYYY-MM-DD. */
export function airDateOf(v: VideoSummary): string {
  const d = new Date(v.scheduledFor || v.liveStartedAt || v.publishedAt);
  if (Number.isNaN(d.getTime())) return '';
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** What a new episode made from a video starts with. */
export function episodeFieldsFrom(v: VideoSummary): Pick<Episode, 'workingTitle' | 'airDate' | 'videoId' | 'videoTitle' | 'status'> {
  const status: EpisodeStatus = v.scheduledFor ? 'Scheduled' : 'Streamed';
  return { workingTitle: v.title, airDate: airDateOf(v), videoId: v.id, videoTitle: v.title, status };
}

/** Which video each of a show's episodes is linked to: video ID to episode ID. */
export function linkedVideos(episodes: Episode[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const e of episodes) {
    for (const id of [e.videoId, e.destinations?.youtube?.videoId]) if (id && !out.has(id)) out.set(id, e.id);
  }
  return out;
}
