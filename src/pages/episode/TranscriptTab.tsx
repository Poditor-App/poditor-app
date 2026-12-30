import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { findNameFixes, withNameFixes } from '../../lib/nameFix.ts';
import type { Episode, NameFix, Show } from '../../lib/types.ts';
import { updateEpisode } from '../../lib/store.ts';
import { fetchTranscript, parseVideoId } from '../../lib/youtube.ts';
import { useShowVideos } from '../../lib/useShowVideos.ts';
import { cleanCues, toParagraphs, toSrt, toTxt, wordCount } from '../../lib/captions.ts';
import { isSignedIn } from '../../lib/google.ts';
import { downloadText, formatTimestamp, nowIso, slugify } from '../../lib/util.ts';
import { ErrorNote, formatDate } from '../../components/bits.tsx';
import { TRANSCRIPT_DAYS, transcriptExpiresAt } from '../../lib/retention.ts';

export default function TranscriptTab({ episode, show }: { episode: Episode; show: Show }) {
  const { videos, more, busy: loading, error: listError, load } = useShowVideos(show);
  const [picking, setPicking] = useState(false);
  const [manual, setManual] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const signedIn = isSignedIn();

  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  }

  const findReplays = () => {
    setPicking(true);
    if (!videos) void load();
  };

  const link = (id: string, title: string) => {
    updateEpisode(episode.id, (e) => ({
      videoId: id,
      videoTitle: title,
      status: ['Idea', 'Planned', 'Scheduled'].includes(e.status) ? 'Streamed' : e.status,
    }));
    setPicking(false);
  };

  const requestTranscript = () =>
    run('transcript', async () => {
      if (!episode.videoId) return;
      const { cues, trackKind, language } = await fetchTranscript(episode.videoId);
      updateEpisode(episode.id, (e) => ({
        transcript: { videoId: e.videoId!, trackKind, language, cues: cleanCues(cues), fetchedAt: nowIso() },
        status: ['Idea', 'Planned', 'Scheduled', 'Streamed'].includes(e.status) ? 'Transcribed' : e.status,
      }));
    });

  const base = slugify(episode.ai.chosenTitle || episode.workingTitle);
  const raw = episode.transcript;
  // The transcript as Digital Producer reads it: accepted name fixes applied.
  const t = useMemo(() => withNameFixes(episode).transcript, [episode]);
  const suggestions = useMemo(() => (raw ? findNameFixes(show, episode) : []), [raw, show, episode]);
  const accepted = (episode.nameFixes ?? []).filter((f) => f.status === 'accepted');
  const decide = (list: { from: string; to: string }[], status: NameFix['status']) =>
    updateEpisode(episode.id, (e) => {
      const keys = new Set(list.map((f) => `${f.from}|${f.to}`));
      const kept = (e.nameFixes ?? []).filter((f) => !keys.has(`${f.from}|${f.to}`));
      return { nameFixes: [...kept, ...list.map((f) => ({ from: f.from, to: f.to, status }))] };
    });
  const undo = (f: NameFix) =>
    updateEpisode(episode.id, (e) => ({ nameFixes: (e.nameFixes ?? []).filter((x) => !(x.from === f.from && x.to === f.to)) }));

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="card stack">
        <div className="card-header" style={{ marginBottom: 0 }}>
          <h2>Stream replay</h2>
          {episode.videoId && (
            <a className="small" href={`https://www.youtube.com/watch?v=${episode.videoId}`} target="_blank" rel="noreferrer noopener">
              Open on YouTube
            </a>
          )}
        </div>
        {episode.videoId ? (
          <div className="row">
            <img src={`https://i.ytimg.com/vi/${episode.videoId}/mqdefault.jpg`} alt="" style={{ width: 160, borderRadius: 6 }} />
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 550 }}>{episode.videoTitle || episode.videoId}</div>
              <div className="small muted">Linked to this episode</div>
            </div>
            <button className="btn sm" onClick={findReplays} disabled={!signedIn || loading || !show.youtubeSource}>Change</button>
          </div>
        ) : (
          <p className="muted">Link the replay of this episode's stream to request its transcript.</p>
        )}
        {!signedIn && <p className="notice small">Sign in with Google to find replays and request transcripts.</p>}
        {signedIn && !episode.videoId && (
          <div className="row">
            <button className="btn primary" onClick={findReplays} disabled={!!busy || loading || !show.youtubeSource}>
              {loading ? 'Loading…' : `Find replays on ${show.name}`}
            </button>
            <span className="muted small">or paste a link</span>
            <input type="text" placeholder="youtube.com/watch?v=…" value={manual} onChange={(e) => setManual(e.target.value)} style={{ maxWidth: 300 }} />
            <button
              className="btn"
              onClick={() => {
                const id = parseVideoId(manual);
                if (id) link(id, '');
                else setError("That doesn't look like a YouTube video link.");
              }}
            >
              Link
            </button>
          </div>
        )}
        {signedIn && !show.youtubeSource && <p className="small muted">Add the show's YouTube channel on the show page to list its replays.</p>}
        <ErrorNote error={error || listError} />
        {picking && videos && (
          <div>
            {videos.length === 0 && <p className="muted">No videos found.</p>}
            {videos.map((v) => (
              <div key={v.id} className="video-pick">
                {v.thumbnail ? <img src={v.thumbnail} alt="" /> : <div />}
                <div>
                  <div style={{ fontWeight: 550 }}>{v.title}</div>
                  <div className="small muted">
                    {formatDate(v.liveStartedAt || v.publishedAt)} {v.isLiveReplay && <span className="badge accent">Stream replay</span>}
                  </div>
                </div>
                <button className="btn sm" onClick={() => link(v.id, v.title)}>Use this</button>
              </div>
            ))}
            {more && (
              <button className="btn" style={{ marginTop: 12 }} onClick={load} disabled={loading}>
                {loading ? 'Loading…' : 'Load more'}
              </button>
            )}
          </div>
        )}
      </div>

      <div className="card stack">
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div>
            <h2>Transcript</h2>
            {t && (
              <p className="small muted">
                {wordCount(t.cues).toLocaleString()} words · {formatTimestamp(t.cues[t.cues.length - 1]?.end ?? 0, true)} ·{' '}
                {t.trackKind.toLowerCase() === 'asr' ? 'auto captions' : 'uploaded captions'} · fetched {formatDate(t.fetchedAt)}
              </p>
            )}
            {t && (
              <p className="small muted">
                Kept until {formatDate(transcriptExpiresAt(t.fetchedAt).toISOString())}. YouTube's rules let Poditor keep caption text for{' '}
                {TRANSCRIPT_DAYS} days; request it again to keep it longer. Your titles, descriptions and chapters stay.
              </p>
            )}
          </div>
          <div className="row">
            {t && (
              <>
                <button className="btn sm" onClick={() => downloadText(`${base}.txt`, toTxt(t.cues))}>Export TXT</button>
                <button className="btn sm" onClick={() => downloadText(`${base}.srt`, toSrt(t.cues), 'application/x-subrip')}>Export SRT</button>
              </>
            )}
            <button className={`btn sm${t ? '' : ' primary'}`} onClick={requestTranscript} disabled={!episode.videoId || !signedIn || !!busy}>
              {busy === 'transcript' ? 'Requesting…' : t ? 'Request again' : 'Request transcript'}
            </button>
          </div>
        </div>
        {t && (suggestions.length > 0 || accepted.length > 0) && (
          <div className="stack" style={{ gap: 6 }}>
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <b>Name fixes</b>
              {suggestions.length > 1 && (
                <button className="btn sm" onClick={() => decide(suggestions, 'accepted')}>Accept all</button>
              )}
            </div>
            <p className="small muted">
              Names in the captions that look misspelled, checked against the films' cast, characters, director and writers, the guests and the{' '}
              <Link to={`/settings?show=${show.id}#digital-producer`}>Names in Digital Producer settings</Link>. Accepted fixes are used for everything
              Digital Producer writes. YouTube's captions are not changed.
            </p>
            {suggestions.map((f) => (
              <div key={`${f.from}|${f.to}`} className="name-fix">
                <span style={{ flex: 1 }}>
                  <s className="muted">{f.from}</s> {'>'} <b>{f.to}</b>
                  <span className="small muted">, {f.count} {f.count === 1 ? 'time' : 'times'}, first at {formatTimestamp(f.at, true)}</span>
                </span>
                <button className="btn sm primary" onClick={() => decide([f], 'accepted')}>Accept</button>
                <button className="btn sm ghost" onClick={() => decide([f], 'rejected')}>Reject</button>
              </div>
            ))}
            {accepted.map((f) => (
              <div key={`a|${f.from}|${f.to}`} className="name-fix">
                <span style={{ flex: 1 }} className="small">
                  Fixed: {f.from} {'>'} {f.to}
                </span>
                <button className="btn sm ghost" onClick={() => undo(f)}>Undo</button>
              </div>
            ))}
          </div>
        )}
        {!t ? (
          <p className="muted">
            Poditor requests the captions YouTube made for the replay, then removes the repeated words that live auto
            captions have. The first time, Google asks you to allow caption access.
          </p>
        ) : (
          <div className="transcript">
            {toParagraphs(t.cues).map((p) => (
              <p key={p.start}>
                <a className="ts" href={`https://www.youtube.com/watch?v=${t.videoId}&t=${Math.floor(p.start)}s`} target="_blank" rel="noreferrer noopener">
                  {formatTimestamp(p.start, true)}
                </a>
                {p.text}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
