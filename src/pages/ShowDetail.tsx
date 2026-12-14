import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { createEpisode, deleteShow, updateShow, useData, useShow } from '../lib/store.ts';
import { importRecentTitles } from '../lib/youtube.ts';
import { isSignedIn } from '../lib/google.ts';
import { ErrorNote, StatusBadge, formatDate } from '../components/bits.tsx';
import type { ShowProfile } from '../lib/types.ts';

export default function ShowDetail() {
  const { showId } = useParams();
  const show = useShow(showId);
  const data = useData();
  const navigate = useNavigate();
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');

  if (!show) return <div className="card empty"><h3>Show not found</h3><Link to="/shows">Back to shows</Link></div>;
  const episodes = data.episodes
    .filter((e) => e.showId === show.id)
    .sort((a, b) => (b.airDate || b.createdAt).localeCompare(a.airDate || a.createdAt));
  const setProfile = (patch: Partial<ShowProfile>) => updateShow(show.id, { profile: { ...show.profile, ...patch } });

  async function doImport() {
    if (!show) return;
    setError('');
    setImporting(true);
    try {
      const { playlistId, titles } = await importRecentTitles(show.youtubeSource, 20);
      updateShow(show.id, { youtubePlaylistId: playlistId, exampleTitles: titles });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setImporting(false);
    }
  }

  return (
    <>
      <div className="page-header">
        <div style={{ flex: 1 }}>
          <input
            type="text"
            value={show.name}
            onChange={(e) => updateShow(show.id, { name: e.target.value })}
            style={{ fontSize: 22, fontWeight: 650, border: 'none', padding: 0, background: 'transparent' }}
            aria-label="Show name"
          />
          <p className="sub muted">{episodes.length} episodes</p>
        </div>
        <button className="btn primary" onClick={() => navigate(`/episodes/${createEpisode(show.id).id}`)}>
          New episode
        </button>
      </div>

      <div className="grid grid-2">
        <div className="card stack">
          <h2>YouTube</h2>
          <label className="field">
            Channel or playlist
            <input
              type="text"
              placeholder="youtube.com/@yourshow or a playlist link"
              value={show.youtubeSource}
              onChange={(e) => updateShow(show.id, { youtubeSource: e.target.value, youtubePlaylistId: undefined })}
            />
            <span className="hint">Used to find stream replays and to import recent titles as style examples. Read only.</span>
          </label>
          <div className="row">
            <button className="btn" disabled={!show.youtubeSource || importing || !isSignedIn()} onClick={doImport}>
              {importing ? 'Importing…' : 'Import last 20 titles'}
            </button>
            {!isSignedIn() && <span className="small muted">Sign in with Google to import.</span>}
          </div>
          <ErrorNote error={error} />
          <label className="field">
            Style examples
            <span className="hint">One title per line. The AI matches their style.</span>
            <textarea
              rows={8}
              value={show.exampleTitles.join('\n')}
              onChange={(e) => updateShow(show.id, { exampleTitles: e.target.value.split('\n') })}
              onBlur={(e) => updateShow(show.id, { exampleTitles: e.target.value.split('\n').map((t) => t.trim()).filter(Boolean) })}
            />
          </label>
        </div>

        <div className="card stack">
          <h2>Writing profile</h2>
          <label className="field">
            Tone
            <textarea rows={2} value={show.profile.tone} onChange={(e) => setProfile({ tone: e.target.value })} />
          </label>
          <label className="field">
            Title format
            <input
              type="text"
              placeholder="e.g. Film Title (Year) | Popcorn Tribunal"
              value={show.profile.titleFormat}
              onChange={(e) => setProfile({ titleFormat: e.target.value })}
            />
          </label>
          <label className="field">
            Words to avoid
            <input
              type="text"
              placeholder="comma separated"
              value={show.profile.avoidWords}
              onChange={(e) => setProfile({ avoidWords: e.target.value })}
            />
          </label>
          <div className="grid grid-3">
            <label className="field">
              Title max
              <input type="number" min={20} value={show.profile.titleMaxChars} onChange={(e) => setProfile({ titleMaxChars: Number(e.target.value) || 70 })} />
            </label>
            <label className="field">
              Summary max
              <input type="number" min={100} max={4000} value={show.profile.summaryMaxChars} onChange={(e) => setProfile({ summaryMaxChars: Number(e.target.value) || 600 })} />
            </label>
            <label className="field">
              Description max
              <input type="number" min={200} max={5000} value={show.profile.descriptionMaxChars} onChange={(e) => setProfile({ descriptionMaxChars: Number(e.target.value) || 1500 })} />
            </label>
          </div>
          <label className="checkbox">
            <input type="checkbox" checked={show.filmLookup} onChange={(e) => updateShow(show.id, { filmLookup: e.target.checked })} />
            Film lookup (TMDB) for this show
          </label>
        </div>
      </div>

      <div className="grid grid-2" style={{ marginTop: 16 }}>
        <div className="card stack">
          <h2>Publish checklist</h2>
          <label className="field">
            <span className="hint">One step per line. New episodes start with this list.</span>
            <textarea
              rows={7}
              value={show.checklistTemplate.join('\n')}
              onChange={(e) => updateShow(show.id, { checklistTemplate: e.target.value.split('\n') })}
              onBlur={(e) => updateShow(show.id, { checklistTemplate: e.target.value.split('\n').map((t) => t.trim()).filter(Boolean) })}
            />
          </label>
        </div>
        <div className="card">
          <div className="card-header"><h2>Episodes</h2></div>
          {episodes.length === 0 ? (
            <p className="muted">No episodes yet.</p>
          ) : (
            <div className="stack">
              {episodes.slice(0, 8).map((e) => (
                <Link key={e.id} to={`/episodes/${e.id}`} className="row" style={{ color: 'inherit' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 550 }}>{e.ai.chosenTitle || e.workingTitle}</div>
                    <div className="small muted">{formatDate(e.airDate) || 'No air date'}</div>
                  </div>
                  <StatusBadge status={e.status} />
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="row" style={{ marginTop: 24 }}>
        <span className="spacer" />
        <button
          className="btn danger"
          onClick={() => {
            if (confirm(`Delete ${show.name} and its ${episodes.length} episodes from Poditor? Files already in Drive stay there.`)) {
              deleteShow(show.id);
              navigate('/shows');
            }
          }}
        >
          Delete show
        </button>
      </div>
    </>
  );
}
