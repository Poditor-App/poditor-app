/**
 * YouTube Data API calls. Poditor reads videos and captions, and writes only
 * video metadata (title, description, tags) after the user approves each
 * update on the Publish tab. It never changes visibility or uploads anything.
 */
import { gfetch, SCOPES } from './google.ts';
import { parseCaptions } from './captions.ts';
import type { Cue } from './types.ts';
import type { Snippet } from './ytmeta.ts';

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

interface SourceRef {
  playlistId?: string;
  channelParams?: Record<string, string>;
}

/** Works out what a channel or playlist link points at, without calling YouTube. */
function parseSource(source: string): SourceRef {
  const value = source.trim();
  if (!value) throw new Error('Add a YouTube channel or playlist link first.');
  let url: URL | null = null;
  try {
    url = new URL(value.startsWith('http') ? value : `https://${value}`);
  } catch {
    url = null;
  }
  const list = url?.searchParams.get('list');
  if (list) return { playlistId: list };
  if (/^(PL|UU|OL|FL)[\w-]{10,}$/.test(value)) return { playlistId: value };

  const path = url?.hostname.includes('youtube.com') ? url.pathname : '';
  const handle = value.startsWith('@') ? value.split(/[/?#]/)[0] : path.match(/^\/(@[^/?#]+)/)?.[1];
  const channelId = /^UC[\w-]{22}$/.test(value) ? value : path.match(/^\/channel\/(UC[\w-]{22})/)?.[1];
  const username = path.match(/^\/user\/([^/?#]+)/)?.[1];
  if (handle) return { channelParams: { forHandle: decodeURIComponent(handle) } };
  if (channelId) return { channelParams: { id: channelId } };
  if (username) return { channelParams: { forUsername: decodeURIComponent(username) } };
  throw new Error('Use a channel link like youtube.com/@yourshow, a channel ID, or a playlist link.');
}

interface ChannelItem {
  snippet: { title: string };
  contentDetails: { relatedPlaylists: { uploads: string } };
}

async function lookupChannel(source: string, params: Record<string, string>): Promise<ChannelItem> {
  const data = await get<{ items?: ChannelItem[] }>('channels', { part: 'snippet,contentDetails', ...params });
  const item = data.items?.[0];
  if (!item) throw new Error(`YouTube couldn't find a channel for "${source.trim()}". Check the link, or copy it from the channel page.`);
  return item;
}

/**
 * Accepts a channel URL, @handle, channel ID (UC...), playlist URL or playlist ID,
 * and returns the playlist to list videos from.
 */
export async function resolvePlaylistId(source: string): Promise<string> {
  const ref = parseSource(source);
  if (ref.playlistId) return ref.playlistId;
  return (await lookupChannel(source, ref.channelParams!)).contentDetails.relatedPlaylists.uploads;
}

/** The channel's name (or the playlist's name for a playlist link), for naming a show. */
export async function getSourceName(source: string): Promise<string> {
  const ref = parseSource(source);
  if (ref.playlistId) {
    const data = await get<{ items?: { snippet: { title: string } }[] }>('playlists', { part: 'snippet', id: ref.playlistId });
    const title = data.items?.[0]?.snippet.title;
    if (!title) throw new Error("YouTube couldn't find that playlist.");
    return title;
  }
  return (await lookupChannel(source, ref.channelParams!)).snippet.title;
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

/**
 * Reads a video's snippet for editing. Uses the same permission as captions
 * (youtube.force-ssl), which is also what videos.update needs. 1 quota unit.
 */
export async function getVideoSnippet(videoId: string): Promise<Snippet> {
  const data = await get<{ items?: { id: string; snippet: Snippet }[] }>(
    'videos',
    { part: 'snippet', id: videoId },
    SCOPES.captions,
  );
  const item = data.items?.[0];
  if (!item) throw new Error("YouTube couldn't find that video, or it isn't on the connected channel.");
  return item.snippet;
}

/**
 * Sends a whole snippet to videos.update (50 quota units). The caller builds
 * it with mergeSnippet so nothing the user didn't approve changes.
 */
export async function updateVideoSnippet(videoId: string, snippet: Record<string, unknown>): Promise<Snippet> {
  const res = await gfetch(
    `${API}/videos?part=snippet`,
    { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: videoId, snippet }) },
    SCOPES.captions,
  );
  const body = (await res.json()) as { snippet?: Snippet };
  if (!body.snippet) throw new Error('YouTube did not return the updated video.');
  return body.snippet;
}

/** Plain words for the errors people are likely to hit when updating a video. */
export function explainUpdateError(err: unknown): string {
  const status = (err as { status?: number }).status;
  const message = (err as Error).message ?? String(err);
  if (/title.*(test|experiment)/i.test(message)) return 'YouTube is running a title test on this video, so the title cannot be changed until the test ends.';
  if (status === 403) return `YouTube refused the change. The video has to be on the channel you connected. (${message})`;
  if (status === 400) return `YouTube rejected the values. (${message})`;
  if (status === 404) return "YouTube couldn't find that video.";
  return message;
}
