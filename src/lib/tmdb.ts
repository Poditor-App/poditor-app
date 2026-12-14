/** Film lookup through the Poditor Worker, which holds the TMDB key. */
import type { Film } from './types.ts';
import { getSetting } from './store.ts';

export const TMDB_IMAGE = 'https://image.tmdb.org/t/p/w185';

export function tmdbProxyUrl(): string {
  return (getSetting<string>('tmdbProxyUrl', '') || import.meta.env.VITE_TMDB_PROXY_URL || '').replace(/\/+$/, '');
}

export interface FilmSearchResult {
  id: number;
  title: string;
  year?: string;
  posterPath?: string | null;
  overview?: string;
}

async function call<T>(path: string): Promise<T> {
  const base = tmdbProxyUrl();
  if (!base) throw new Error('Film lookup is not set up yet. Add the Worker URL in Settings (see README).');
  const res = await fetch(`${base}${path}`);
  if (!res.ok) throw new Error(`Film lookup failed (${res.status}).`);
  return res.json() as Promise<T>;
}

export function searchFilms(query: string, year?: string): Promise<FilmSearchResult[]> {
  const params = new URLSearchParams({ query });
  if (year) params.set('year', year);
  return call<{ results: FilmSearchResult[] }>(`/search?${params}`).then((r) => r.results);
}

export function getFilm(id: number): Promise<Film> {
  return call<Film>(`/movie/${id}`);
}
