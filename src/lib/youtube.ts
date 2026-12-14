/** Read-only YouTube Data API calls. Poditor never writes to YouTube. */
import { gfetch, SCOPES } from './google.ts';
import { parseCaptions } from './captions.ts';
import type { Cue } from './types.ts';

const API = 'https://www.googleapis.com/youtube/v3';

export interface VideoSummary {
  id: string;
  title: string;
  publishedAt: string;
  thumbnail?: string;
  isLiveReplay: boolean;
  liveStartedAt?: string;
}

async function get<T>(path: string, params: Record<string, string>, scope: string = SCOPES.youtubeRead): Promise<T> {
  const qs = new URLSearchParams(params).toString();
  const res = await gfetch(`${API}/${path}?${qs}`, {}, scope);
  return res.json() as Promise<T>;
}

/**
 * Accepts a channel URL, @handle, channel ID (UC...), playlist URL or playlist ID,
 * and returns the playlist to list videos from.
 */
export async function resolvePlaylistId(source: string): Promise<string> {
  const value = source.trim();
  if (!value) throw new Error('Add a YouTube channel or playlist link first.');
  let url: URL | null = null;
  try {
    url = new URL(value.startsWith('http') ? value : `https://${value}`);
  } catch {
    url = null;
  }
  const list = url?.searchParams.get('list');
  if (list) return list;
  if (/^(PL|UU|OL|FL)[\w-]{10,}$/.test(value)) return value;

  let channelParams: Record<string, string> | null = null;
  const path = url?.hostname.includes('youtube.com') ? url.pathname : '';
  const handle = value.startsWith('@') ? value : path.match(/^\/(@[\w.-]+)/)?.[1];
  const channelId = /^UC[\w-]{22}$/.test(value) ? value : path.match(/^\/channel\/(UC[\w-]{22})/)?.[1];
  if (handle) channelParams = { forHandle: handle };
  else if (channelId) channelParams = { id: channelId };
  if (!channelParams) {
    throw new Error('Use a channel link like youtube.com/@yourshow, a channel ID, or a playlist link.');
  }
  const data = await get<{ items?: { contentDetails: { relatedPlaylists: { uploads: string } } }[] }>('channels', {
    part: 'contentDetails',
    ...channelParams,
  });
  const uploads = data.items?.[0]?.contentDetails.relatedPlaylists.uploads;
  if (!uploads) throw new Error('Could not find that channel on YouTube.');
  return uploads;
}

export async function listRecentVideos(playlistId: string, max = 25): Promise<VideoSummary[]> {
  const items = await get<{
    items?: { contentDetails: { videoId: string } }[];
  }>('playlistItems', { part: 'contentDetails', playlistId, maxResults: String(Math.min(max, 50)) });
  const ids = (items.items ?? []).map((i) => i.contentDetails.videoId);
  if (ids.length === 0) return [];
  const videos = await get<{
    items?: {
      id: string;
      snippet: { title: string; publishedAt: string; thumbnails?: { medium?: { url: string } } };
      liveStreamingDetails?: { actualStartTime?: string };
    }[];
  }>('videos', { part: 'snippet,liveStreamingDetails', id: ids.join(',') });
  const byId = new Map((videos.items ?? []).map((v) => [v.id, v]));
  return ids
    .map((id) => byId.get(id))
    .filter((v): v is NonNullable<typeof v> => !!v)
    .map((v) => ({
      id: v.id,
      title: v.snippet.title,
      publishedAt: v.snippet.publishedAt,
      thumbnail: v.snippet.thumbnails?.medium?.url,
      isLiveReplay: !!v.liveStreamingDetails?.actualStartTime,
      liveStartedAt: v.liveStreamingDetails?.actualStartTime,
    }));
}

export async function importRecentTitles(source: string, count = 20): Promise<{ playlistId: string; titles: string[] }> {
  const playlistId = await resolvePlaylistId(source);
  const videos = await listRecentVideos(playlistId, count);
  return { playlistId, titles: videos.map((v) => v.title) };
}

export function parseVideoId(value: string): string | null {
  const v = value.trim();
  if (/^[\w-]{11}$/.test(v)) return v;
  try {
    const url = new URL(v.startsWith('http') ? v : `https://${v}`);
    if (url.hostname === 'youtu.be') return url.pathname.slice(1, 12) || null;
    const q = url.searchParams.get('v');
    if (q) return q;
    const m = url.pathname.match(/^\/(?:live|shorts|embed)\/([\w-]{11})/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

interface CaptionTrack {
  id: string;
  snippet: { language: string; trackKind: string; name: string; status?: string };
}

/**
 * Requests the replay transcript. Uses captions.list and captions.download,
 * which only work for videos on a channel the signed-in account manages.
 */
export async function fetchTranscript(videoId: string): Promise<{ cues: Cue[]; trackKind: string; language: string }> {
  const list = await get<{ items?: CaptionTrack[] }>('captions', { part: 'snippet', videoId }, SCOPES.captions);
  const tracks = (list.items ?? []).filter((t) => t.snippet.status !== 'failed');
  if (tracks.length === 0) {
    throw new Error(
      'No captions yet. YouTube usually makes auto captions a few hours after a stream ends, so try again later.',
    );
  }
  const english = (t: CaptionTrack) => t.snippet.language.toLowerCase().startsWith('en');
  const pick =
    tracks.find((t) => t.snippet.trackKind === 'standard' && english(t)) ??
    tracks.find((t) => t.snippet.trackKind.toLowerCase() === 'asr' && english(t)) ??
    tracks.find((t) => t.snippet.trackKind === 'standard') ??
    tracks[0];
  const res = await gfetch(`${API}/captions/${encodeURIComponent(pick.id)}?tfmt=srt`, {}, SCOPES.captions);
  const cues = parseCaptions(await res.text());
  if (cues.length === 0) throw new Error('The caption track came back empty.');
  return { cues, trackKind: pick.snippet.trackKind, language: pick.snippet.language };
}
