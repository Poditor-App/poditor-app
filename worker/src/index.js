/**
 * Poditor Worker.
 * - TMDB proxy: keeps the TMDB key on Cloudflare so it never reaches the browser or the repo.
 * - Data API under /api (see api.js): shows and episodes in Cloudflare D1.
 *
 * Secrets:  TMDB_TOKEN (TMDB "API Read Access Token")
 * Vars:     ALLOWED_ORIGINS (comma separated), GOOGLE_CLIENT_ID
 * Bindings: DB (D1 database)
 *
 * Cron:     once a day, runRetention (erase deleted items after 7 days,
 *           YouTube transcripts and snapshots after 30 days)
 *
 * GET /health                         -> { ok, db }
 * GET /search?query=Heat&year=1995  -> { results: [{ id, title, year, posterPath, overview }] }
 * GET /movie/949                     -> { tmdbId, title, year, posterPath, director, cast, writers, characters, runtime, overview }
 */
import { handleApi, HttpError } from './api.js';
import { runRetention } from './retention.js';

const TMDB = 'https://api.themoviedb.org/3';

function cors(origin, allowed) {
  const ok = allowed.includes(origin);
  return {
    'Access-Control-Allow-Origin': ok ? origin : allowed[0] || '',
    'Access-Control-Allow-Methods': 'GET, PUT, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(body, status, headers) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600', ...headers },
  });
}

async function tmdb(path, env) {
  const res = await fetch(`${TMDB}${path}`, {
    headers: { Authorization: `Bearer ${env.TMDB_TOKEN}`, accept: 'application/json' },
    cf: { cacheTtl: 86400, cacheEverything: true },
  });
  if (!res.ok) throw new Error(`TMDB ${res.status}`);
  return res.json();
}

export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(runRetention(env).then((r) => console.log('retention', JSON.stringify(r))));
  },

  async fetch(request, env) {
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
    const origin = request.headers.get('Origin') || '';
    const headers = cors(origin, allowed);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (origin && !allowed.includes(origin)) return json({ error: 'Origin not allowed' }, 403, headers);

    const url = new URL(request.url);
    const noStore = { ...headers, 'Cache-Control': 'no-store' };

    if (url.pathname === '/health') return json({ ok: true, db: !!env.DB }, 200, noStore);

    if (url.pathname.startsWith('/api/')) {
      try {
        return json(await handleApi(request, env, url), 200, noStore);
      } catch (err) {
        if (err instanceof HttpError) return json({ error: err.message, ...(err.extra || {}) }, err.status, noStore);
        console.error(err);
        return json({ error: 'Something went wrong on the server.' }, 500, noStore);
      }
    }

    if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405, headers);
    if (!env.TMDB_TOKEN) return json({ error: 'TMDB_TOKEN is not set' }, 500, headers);
    try {
      if (url.pathname === '/search') {
        const query = (url.searchParams.get('query') || '').slice(0, 200);
        if (!query) return json({ error: 'query is required' }, 400, headers);
        const params = new URLSearchParams({ query, include_adult: 'false', language: 'en-US' });
        const year = url.searchParams.get('year');
        if (year && /^\d{4}$/.test(year)) params.set('year', year);
        const data = await tmdb(`/search/movie?${params}`, env);
        const results = (data.results || []).slice(0, 10).map((m) => ({
          id: m.id,
          title: m.title,
          year: (m.release_date || '').slice(0, 4) || undefined,
          posterPath: m.poster_path,
          overview: m.overview,
        }));
        return json({ results }, 200, headers);
      }

      const movie = url.pathname.match(/^\/movie\/(\d{1,10})$/);
      if (movie) {
        const m = await tmdb(`/movie/${movie[1]}?append_to_response=credits&language=en-US`, env);
        const crew = m.credits?.crew || [];
        return json(
          {
            tmdbId: m.id,
            title: m.title,
            year: (m.release_date || '').slice(0, 4) || undefined,
            posterPath: m.poster_path,
            director: crew.filter((c) => c.job === 'Director').map((c) => c.name).join(', ') || undefined,
            cast: (m.credits?.cast || []).slice(0, 10).map((c) => c.name),
            writers: [...new Set(crew.filter((c) => c.department === 'Writing').map((c) => c.name))].slice(0, 6),
            characters: (m.credits?.cast || [])
              .slice(0, 10)
              .flatMap((c) => (c.character || '').split(/\s*\/\s*/))
              .map((c) => c.replace(/\s*\((voice|uncredited)\)/gi, '').trim())
              .filter((c) => c && !/^(himself|herself|themselves|self)$/i.test(c)),
            runtime: m.runtime || null,
            overview: m.overview,
          },
          200,
          headers,
        );
      }

      return json({ error: 'Not found' }, 404, headers);
    } catch (err) {
      return json({ error: String(err.message || err) }, 502, headers);
    }
  },
};
