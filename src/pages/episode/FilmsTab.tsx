import { useState } from 'react';
import type { Episode } from '../../lib/types.ts';
import { updateEpisode } from '../../lib/store.ts';
import { TMDB_IMAGE, getFilm, searchFilms, tmdbProxyUrl, type FilmSearchResult } from '../../lib/tmdb.ts';
import { ErrorNote } from '../../components/bits.tsx';

export default function FilmsTab({ episode }: { episode: Episode }) {
  const [query, setQuery] = useState('');
  const [year, setYear] = useState('');
  const [results, setResults] = useState<FilmSearchResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function search() {
    if (!query.trim()) return;
    setBusy(true);
    setError('');
    try {
      setResults(await searchFilms(query.trim(), year.trim() || undefined));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function add(id: number) {
    setError('');
    try {
      const film = await getFilm(id);
      updateEpisode(episode.id, (e) => ({ films: [...e.films.filter((f) => f.tmdbId !== id), film] }));
      setResults([]);
      setQuery('');
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="grid grid-2">
      <div className="card stack">
        <h2>Find a film</h2>
        {!tmdbProxyUrl() && <p className="notice small">Film lookup needs the TMDB Worker. Add its URL in Settings.</p>}
        <div className="row">
          <input type="text" placeholder="Film title" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && search()} style={{ flex: 1 }} />
          <input type="text" placeholder="Year" value={year} onChange={(e) => setYear(e.target.value)} style={{ width: 80 }} />
          <button className="btn" onClick={search} disabled={busy}>{busy ? 'Searching…' : 'Search'}</button>
        </div>
        <ErrorNote error={error} />
        {results.map((r) => (
          <div key={r.id} className="row" style={{ alignItems: 'flex-start' }}>
            {r.posterPath ? <img src={`${TMDB_IMAGE}${r.posterPath}`} alt="" style={{ width: 46, borderRadius: 4 }} /> : <div style={{ width: 46 }} />}
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 550 }}>{r.title} {r.year && <span className="muted">({r.year})</span>}</div>
              <div className="small muted" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{r.overview}</div>
            </div>
            <button className="btn sm" onClick={() => add(r.id)}>Add</button>
          </div>
        ))}
        <p className="small muted">Film data from TMDB. This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
      </div>
      <div className="card">
        <div className="card-header"><h2>Films in this episode</h2></div>
        {episode.films.length === 0 && <p className="muted">None yet. Names and spellings from here are used by Digital Producer.</p>}
        {episode.films.map((f) => (
          <div key={f.tmdbId} className="film">
            {f.posterPath ? <img src={`${TMDB_IMAGE}${f.posterPath}`} alt={`${f.title} poster`} /> : <div className="poster" />}
            <div className="stack" style={{ gap: 4 }}>
              <h3>{f.title} {f.year && <span className="muted">({f.year})</span>}</h3>
              {f.director && <div className="small"><span className="muted">Director</span> {f.director}</div>}
              {f.runtime ? <div className="small"><span className="muted">Runtime</span> {f.runtime} min</div> : null}
              {f.cast.length > 0 && <div className="small"><span className="muted">Cast</span> {f.cast.slice(0, 6).join(', ')}</div>}
              {f.overview && <p className="small muted">{f.overview}</p>}
            </div>
            <button className="btn sm ghost danger" aria-label="Remove" onClick={() => updateEpisode(episode.id, { films: episode.films.filter((x) => x.tmdbId !== f.tmdbId) })}>✕</button>
          </div>
        ))}
      </div>
    </div>
  );
}
