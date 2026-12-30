import { useRef, useState } from 'react';
import { updateShow } from './store.ts';
import { listVideos, resolvePlaylistId } from './youtube.ts';
import type { VideoPager, VideoSummary } from './ytlist.ts';
import type { Show } from './types.ts';

/** Loads a show's YouTube videos a page at a time. Changing the show's channel link starts over. */
export function useShowVideos(show: Show) {
  const source = `${show.id}|${show.youtubeSource.trim()}`;
  const [loaded, setLoaded] = useState<{ source: string; videos: VideoSummary[]; more: boolean } | null>(null);
  const [failed, setFailed] = useState<{ source: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const pager = useRef<{ source: string; pager: VideoPager } | null>(null);
  const latest = useRef(source);
  latest.current = source;
  const running = useRef(false);
  const current = loaded?.source === source ? loaded : null;

  /** Loads the first page, or the next one when some are already listed. */
  async function load() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setFailed(null);
    try {
      if (pager.current?.source !== source) {
        const playlistId = show.youtubePlaylistId ?? (await resolvePlaylistId(show.youtubeSource));
        if (latest.current !== source) return;
        if (!show.youtubePlaylistId) updateShow(show.id, { youtubePlaylistId: playlistId });
        pager.current = { source, pager: listVideos(playlistId) };
      }
      const p = pager.current.pager;
      const page = await p.next();
      setLoaded((prev) => ({ source, videos: [...(prev?.source === source ? prev.videos : []), ...page], more: p.hasMore() }));
    } catch (e) {
      const status = (e as { status?: number }).status;
      const message = status === 404 ? "YouTube couldn't find that playlist. Check the YouTube link on the show's page." : (e as Error).message;
      setFailed({ source, message });
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return { videos: current?.videos ?? null, more: current?.more ?? false, busy, error: failed?.source === source ? failed.message : '', load };
}
