import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { Episode, Show } from '../../lib/types.ts';
import { updateEpisode, updateShow } from '../../lib/store.ts';
import { roleFor } from '../../lib/team.ts';
import { TMDB_IMAGE, getFilm, searchFilms, tmdbProxyUrl, type FilmSearchResult } from '../../lib/tmdb.ts';
import { ErrorNote } from '../../components/bits.tsx';

/** "Heat 1995" or "Heat (1995)" searches for Heat from 1995. */
function splitYear(text: string): { title: string; year?: string } {
  const m = text.trim().match(/^(.*?)[\s(]+((?:19|20)\d{2})\)?$/);
  return m && m[1].trim().length >= 2 ? { title: m[1].trim(), year: m[2] } : { title: text.trim() };
}

export default function FilmsTab({ episode, show }: { episode: Episode; show: Show }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<FilmSearchResult[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState<number | null>(null);
  const [error, setError] = useState('');
  const requestId = useRef(0);
  const listId = useId();
  const refreshed = useRef(false);

  // Films added before v0.5.0 have no writers or character names yet, which
  // name fixes use. Fill them in once when the tab is opened.
  useEffect(() => {
    if (refreshed.current || !tmdbProxyUrl() || roleFor(show.id) === 'guest') return;
    const missing = episode.films.filter((f) => f.writers === undefined);
    if (!missing.length) return;
    refreshed.current = true;
    Promise.all(missing.map((f) => getFilm(f.tmdbId).catch(() => null))).then((found) => {
      const extra = new Map(found.filter((f) => f && f.writers).map((f) => [f!.tmdbId, f!]));
      if (!extra.size) return;
      updateEpisode(episode.id, (e) => ({
        films: e.films.map((f) => {
          const x = extra.get(f.tmdbId);
          return x ? { ...f, writers: x.writers, characters: x.characters } : f;
        }),
      }));
    });
  }, [episode.films, episode.id, show.id]);

  // Search as you type, a moment after the last keystroke.
  useEffect(() => {
    const { title, year } = splitYear(query);
    if (title.length < 2 || !tmdbProxyUrl()) {
      requestId.current++;
      setResults([]);
      setBusy(false);
      return;
    }
    const id = ++requestId.current;
    setBusy(true);
    const timer = setTimeout(async () => {
      try {
        const found = await searchFilms(title, year);
        if (id !== requestId.current) return;
        setResults(found);
        setActive(0);
        setOpen(true);
        setError('');
      } catch (e) {
        if (id === requestId.current) setError((e as Error).message);
      } finally {
        if (id === requestId.current) setBusy(false);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  async function add(id: number) {
    setError('');
    setAdding(id);
    try {
      const film = await getFilm(id);
      updateEpisode(episode.id, (e) => ({ films: [...e.films.filter((f) => f.tmdbId !== id), film] }));
      setResults([]);
      setOpen(false);
      setQuery('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAdding(null);
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' && results.length) {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i + 1) % results.length);
    } else if (e.key === 'ArrowUp' && results.length) {
      e.preventDefault();
      setActive((i) => (i - 1 + results.length) % results.length);
    } else if (e.key === 'Enter' && open && results[active]) {
      e.preventDefault();
      void add(results[active].id);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  }

  const showList = open && results.length > 0;

  if (!show.filmLookup) {
    return (
      <div className="card empty">
        <h3>Film lookup is off for {show.name}</h3>
        <p>Turn it on to search TMDB for films and add their posters, directors and cast to episodes.</p>
        {roleFor(show.id) === 'producer' ? (
          <div className="row" style={{ justifyContent: 'center', marginTop: 12 }}>
            <button className="btn primary" onClick={() => updateShow(show.id, { filmLookup: true })}>
              Turn on film lookup
            </button>
          </div>
        ) : (
          <p className="small muted">A producer on this show can turn it on.</p>
        )}
      </div>
    );
  }
  const { title: typed } = splitYear(query);

  return (
    <div className="grid grid-2">
      <div className="card stack">
        <h2>Find a film</h2>
        {!tmdbProxyUrl() && <p className="notice small">Film lookup needs the TMDB Worker. Add its URL in Settings.</p>}
        <div className="combo">
          <input
            type="text"
            placeholder="Start typing a film title, e.g. Heat or Heat 1995"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onKeyDown={onKeyDown}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            role="combobox"
            aria-expanded={showList}
            aria-controls={listId}
            aria-activedescendant={showList ? `${listId}-${active}` : undefined}
            aria-autocomplete="list"
            aria-label="Search for a film"
          />
          {showList && (
            <ul className="combo-list" id={listId} role="listbox">
              {results.map((r, i) => (
                <li
                  key={r.id}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  className={i === active ? 'active' : ''}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    void add(r.id);
                  }}
                >
                  {r.posterPath ? <img src={`${TMDB_IMAGE}${r.posterPath}`} alt="" /> : <span className="combo-noposter" />}
                  <span className="combo-text">
                    <span className="combo-title">{r.title}</span>
                    {r.year && <span className="muted"> ({r.year})</span>}
                  </span>
                  {adding === r.id && <span className="small muted">Adding…</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className="small muted" aria-live="polite">
          {busy
            ? 'Searching…'
            : typed.length >= 2 && !results.length && !error
              ? 'No films found. Try another spelling, or add the year.'
              : 'Use the arrow keys and Enter, or click a film to add it.'}
        </p>
        <ErrorNote error={error} />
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
