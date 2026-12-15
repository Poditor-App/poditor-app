import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { createShow, updateShow, useData } from '../lib/store.ts';
import { getSourceName } from '../lib/youtube.ts';
import { isSignedIn } from '../lib/google.ts';
import { ErrorNote } from '../components/bits.tsx';

function NewShowForm({ onCancel }: { onCancel: () => void }) {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function fetchName(): Promise<string> {
    setBusy(true);
    setError('');
    try {
      const title = await getSourceName(link);
      setName(title);
      return title;
    } catch (e) {
      setError((e as Error).message);
      return '';
    } finally {
      setBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    let finalName = name.trim();
    if (!finalName && link.trim() && isSignedIn()) finalName = await fetchName();
    if (!finalName) {
      setError(link.trim() ? 'Type a name for the show.' : 'Type a name for the show, or add its YouTube channel.');
      return;
    }
    const show = createShow(finalName);
    if (link.trim()) updateShow(show.id, { youtubeSource: link.trim() });
    navigate(`/shows/${show.id}`);
  }

  return (
    <form className="card stack" onSubmit={submit} style={{ marginBottom: 16 }}>
      <h2>New show</h2>
      <div className="grid grid-2">
        <label className="field">
          YouTube channel (optional)
          <input
            type="text"
            placeholder="youtube.com/@yourshow"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            autoFocus
          />
          <span className="hint">Used to find stream replays. Read only.</span>
        </label>
        <label className="field">
          Show name
          <div className="row" style={{ flexWrap: 'nowrap' }}>
            <input type="text" placeholder="e.g. Popcorn Tribunal" value={name} onChange={(e) => setName(e.target.value)} style={{ flex: 1 }} />
            <button
              type="button"
              className="btn"
              disabled={!link.trim() || busy || !isSignedIn()}
              onClick={fetchName}
              title={isSignedIn() ? 'Fill in the name from YouTube' : 'Sign in with Google to look up the channel'}
            >
              {busy ? 'Looking up…' : 'Use channel name'}
            </button>
          </div>
          <span className="hint">Leave it empty to use the channel's name.</span>
        </label>
      </div>
      <ErrorNote error={error} />
      <div className="row">
        <button className="btn primary" type="submit" disabled={busy}>Add show</button>
        <button className="btn" type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

export default function Shows() {
  const data = useData();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const adding = params.get('new') === '1';
  const setAdding = (on: boolean) => setParams(on ? { new: '1' } : {});
  return (
    <>
      <div className="page-header">
        <div>
          <h1>Shows</h1>
          <p className="sub muted">Each show has its own YouTube source, writing style and publish checklist.</p>
        </div>
        {!adding && (
          <button className="btn primary" onClick={() => setAdding(true)}>
            Add a show
          </button>
        )}
      </div>
      {adding && <NewShowForm onCancel={() => setAdding(false)} />}
      {data.shows.length === 0 ? (
        !adding && (
        <div className="card empty">
          <h3>No shows yet</h3>
          <p>Add Popcorn Tribunal, Lock Stock &amp; Talk, or any other show you make.</p>
        </div>
        )
      ) : (
        <div className="card table-wrap" style={{ padding: 0 }}>
          <table>
            <thead>
              <tr><th>Show</th><th>YouTube</th><th>Film lookup</th><th>Episodes</th></tr>
            </thead>
            <tbody>
              {data.shows.map((s) => (
                <tr key={s.id} className="clickable" onClick={() => navigate(`/shows/${s.id}`)}>
                  <td style={{ fontWeight: 550 }}>{s.name}</td>
                  <td className="muted">{s.youtubeSource || 'Not linked'}</td>
                  <td>{s.filmLookup ? <span className="badge accent">On</span> : <span className="badge">Off</span>}</td>
                  <td>{data.episodes.filter((e) => e.showId === s.id).length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
