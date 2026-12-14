/**
 * Poditor TMDB proxy.
 * Keeps the TMDB key on Cloudflare so it never reaches the browser or the repo.
 *
 * Secrets: TMDB_TOKEN (TMDB "API Read Access Token")
 * Vars:    ALLOWED_ORIGINS (comma separated)
 *
 * GET /search?query=Heat&year=1995  -> { results: [{ id, title, year, posterPath, overview }] }
 * GET /movie/949                     -> { tmdbId, title, year, posterPath, director, cast, runtime, overview }
 */
const TMDB = 'https://api.themoviedb.org/3';

function cors(origin, allowed) {
  const ok = allowed.includes(origin);
  return {
    'Access-Control-Allow-Origin': ok ? origin : allowed[0] || '',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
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
  async fetch(request, env) {
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
    const origin = request.headers.get('Origin') || '';
    const headers = cors(origin, allowed);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== 'GET') return json({ error: 'Method not allowed' }, 405, headers);
    if (origin && !allowed.includes(origin)) return json({ error: 'Origin not allowed' }, 403, headers);
    if (!env.TMDB_TOKEN) return json({ error: 'TMDB_TOKEN is not set' }, 500, headers);

    const url = new URL(request.url);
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
