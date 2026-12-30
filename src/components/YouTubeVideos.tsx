import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { Episode, Show } from '../lib/types.ts';
import { createEpisodes } from '../lib/store.ts';
import { hasYouTube, isSignedIn, useAuth } from '../lib/google.ts';
import { useShowVideos } from '../lib/useShowVideos.ts';
import { episodeFieldsFrom, linkedVideos, type VideoSummary } from '../lib/ytlist.ts';
import { ErrorNote, formatDate } from './bits.tsx';

/** The show page's list of the channel's videos, to add as episodes. Reads from YouTube, never writes to it. */
export default function YouTubeVideos({ show, episodes }: { show: Show; episodes: Episode[] }) {
  useAuth(); // re-render when YouTube connects
  const { videos, more, busy, error, load } = useShowVideos(show);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [replaysOnly, setReplaysOnly] = useState(false);
  const [note, setNote] = useState('');
  const signedIn = isSignedIn();
  const connected = signedIn && hasYouTube();
  const hasSource = !!show.youtubeSource.trim();

  // List them right away, but only when that won't open a Google window the user didn't ask for.
  useEffect(() => {
    if (connected && hasSource) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show.id, connected]);

  const linked = linkedVideos(episodes);
  const shown = (videos ?? []).filter((v) => !replaysOnly || v.isLiveReplay);
  const addable = shown.filter((v) => !linked.has(v.id));
  const selected = addable.filter((v) => picked.has(v.id));

  function add(list: VideoSummary[]) {
    // Oldest first, so the newest video is also the newest episode.
    createEpisodes(show.id, [...list].reverse().map(episodeFieldsFrom));
    setPicked(new Set());
    setNote(`Added ${list.length} episode${list.length === 1 ? '' : 's'}.`);
  }

  function toggle(id: string) {
    setNote('');
    setPicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  return (
    <div className="card stack">
      <div className="card-header" style={{ marginBottom: 0 }}>
        <div>
          <h2>From YouTube</h2>
          <p className="small muted">Your channel's videos, newest first. Add the ones you want to work on as episodes. Nothing on YouTube changes.</p>
        </div>
        {!videos && (
          <button className="btn primary" onClick={load} disabled={!signedIn || !hasSource || busy}>
            {busy ? 'Loading…' : 'Load videos'}
          </button>
        )}
      </div>
      {!hasSource && <p className="small muted">Add the show's YouTube channel or playlist above to list its videos.</p>}
      {hasSource && !signedIn && <p className="small muted">Sign in with Google to list the videos.</p>}
      {videos && (
        <>
          <div className="row">
            <button className="btn primary" disabled={selected.length === 0} onClick={() => add(selected)}>
              Add selected{selected.length > 0 ? ` (${selected.length})` : ''}
            </button>
            <button className="btn" disabled={addable.length === 0} onClick={() => add(addable)}>
              Add all shown{addable.length > 0 ? ` (${addable.length})` : ''}
            </button>
            <span className="spacer" />
            <label className="checkbox">
              <input type="checkbox" checked={replaysOnly} onChange={(e) => setReplaysOnly(e.target.checked)} />
              Stream replays only
            </label>
          </div>
          {note && <p className="notice small" role="status">{note}</p>}
          {shown.length === 0 ? (
            <p className="muted">
              {videos.length > 0 ? `No stream replays in the ${videos.length} videos loaded.` : more ? 'No videos on this page. Load more to keep looking.' : 'No videos found on this channel or playlist.'}
            </p>
          ) : (
            <div className="video-list">
              {shown.map((v) => {
                const episodeId = linked.get(v.id);
                return (
                  <label key={v.id} className="video-pick selectable">
                    {episodeId ? <span /> : <input type="checkbox" checked={picked.has(v.id)} onChange={() => toggle(v.id)} aria-label={`Select ${v.title}`} />}
                    {v.thumbnail ? <img src={v.thumbnail} alt="" /> : <div />}
                    <div className="video-text">
                      <div style={{ fontWeight: 550 }}>{v.title}</div>
                      <div className="row small muted">
                        {formatDate(v.scheduledFor || v.liveStartedAt || v.publishedAt)}
                        {v.isLiveReplay && <span className="badge accent">Stream replay</span>}
                        {v.scheduledFor && <span className="badge">Upcoming</span>}
                        {episodeId && <Link to={`/episodes/${episodeId}`}>Open episode</Link>}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          )}
          <div className="row">
            {more && <button className="btn" onClick={load} disabled={busy}>{busy ? 'Loading…' : 'Load more'}</button>}
            <span className="small muted">{videos.length} videos loaded{more ? '' : ', that is all of them'}.</span>
          </div>
        </>
      )}
      <ErrorNote error={error} />
    </div>
  );
}
