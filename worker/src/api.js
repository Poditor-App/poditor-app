/**
 * Poditor data API, backed by Cloudflare D1 (binding: DB).
 *
 * Every request carries the user's Google access token. The Worker asks Google
 * who it belongs to and checks it was issued to Poditor's own client ID
 * (var: GOOGLE_CLIENT_ID), so only signed-in Poditor users get through.
 *
 * GET    /api/me                 -> { email, importedAt }
 * DELETE /api/me                 -> { shows, episodes }  (erases the user's data right away)
 * GET    /api/data               -> { shows: [{ id, version, role, data }], episodes: [{ id, showId, version, data }] }
 * PUT    /api/shows/:id          { data, baseVersion }          -> { version }
 * DELETE /api/shows/:id                                         -> { ok }
 * PUT    /api/episodes/:id       { showId, data, baseVersion }  -> { version }
 * DELETE /api/episodes/:id                                      -> { ok }
 * POST   /api/import             { shows, episodes }            -> { shows, episodes }  (once per user)
 * GET    /api/rss?url=...                                       -> { xml, fetchedAt }  (a podcast feed, for the show header)
 *
 * A PUT whose baseVersion is not the stored version gets 409 with the stored
 * copy, so a stale tab or device can't overwrite newer work.
 */

const ROLES_EDIT_SHOW = ['owner', 'producer'];
const ROLES_EDIT_EPISODE = ['owner', 'producer', 'host', 'editor'];
const MAX_DOC_BYTES = 1_800_000; // D1 rows top out at 2 MB
const ID = /^[\w-]{1,64}$/;

export class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const now = () => new Date().toISOString();

// Token checks are cached for a few minutes per Worker instance.
const tokenCache = new Map();

export async function verifyUser(request, env) {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) throw new HttpError(401, 'Sign in with Google first.');
  if (!env.GOOGLE_CLIENT_ID) throw new HttpError(500, 'GOOGLE_CLIENT_ID is not set on the Worker.');

  const cached = tokenCache.get(token);
  if (cached && cached.until > Date.now()) return cached.email;

  const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`);
  if (!res.ok) throw new HttpError(401, 'Your Google sign-in has expired. Sign in again.');
  const info = await res.json();
  const clientId = env.GOOGLE_CLIENT_ID.trim();
  if (info.aud !== clientId && info.azp !== clientId) throw new HttpError(401, 'That sign-in was not made for Poditor.');
  if (!info.email || String(info.email_verified) !== 'true') throw new HttpError(401, 'Your Google account email is not verified.');

  const email = String(info.email).toLowerCase();
  const expiresMs = Math.max(0, Number(info.expires_in || 0) * 1000);
  tokenCache.set(token, { email, until: Date.now() + Math.min(expiresMs, 5 * 60 * 1000) });
  if (tokenCache.size > 500) tokenCache.delete(tokenCache.keys().next().value);
  return email;
}

async function readBody(request) {
  const text = await request.text();
  if (text.length > MAX_DOC_BYTES * 4) throw new HttpError(413, 'That request is too large.');
  try {
    return JSON.parse(text || '{}');
  } catch {
    throw new HttpError(400, 'The request body is not valid JSON.');
  }
}

function docJson(data, id, extra = {}) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new HttpError(400, 'data must be an object.');
  const text = JSON.stringify({ ...data, id, ...extra });
  if (text.length > MAX_DOC_BYTES) {
    throw new HttpError(413, 'This item is too large to save (over about 1.8 MB). A very long transcript is the usual cause.');
  }
  return text;
}

async function ensureUser(env, email) {
  await env.DB.prepare('INSERT OR IGNORE INTO users (email, created_at) VALUES (?, ?)').bind(email, now()).run();
  return env.DB.prepare('SELECT email, imported_at FROM users WHERE email = ?').bind(email).first();
}

async function roleFor(env, showId, email) {
  const row = await env.DB.prepare(
    `SELECT m.role FROM show_members m JOIN shows s ON s.id = m.show_id
     WHERE m.show_id = ? AND m.email = ? AND s.deleted_at IS NULL`,
  )
    .bind(showId, email)
    .first();
  return row ? row.role : null;
}

async function requireRole(env, showId, email, allowed) {
  const role = await roleFor(env, showId, email);
  if (!role) throw new HttpError(404, 'Show not found, or you are not a member of it.');
  if (!allowed.includes(role)) throw new HttpError(403, `Your role (${role}) can't make this change.`);
  return role;
}

async function getData(env, email) {
  const shows = await env.DB.prepare(
    `SELECT s.id, s.version, s.data, m.role FROM shows s JOIN show_members m ON m.show_id = s.id
     WHERE m.email = ? AND s.deleted_at IS NULL ORDER BY s.created_at`,
  )
    .bind(email)
    .all();
  const episodes = await env.DB.prepare(
    `SELECT e.id, e.show_id, e.version, e.data FROM episodes e
     JOIN show_members m ON m.show_id = e.show_id
     JOIN shows s ON s.id = e.show_id
     WHERE m.email = ? AND e.deleted_at IS NULL AND s.deleted_at IS NULL ORDER BY e.created_at`,
  )
    .bind(email)
    .all();
  return {
    shows: shows.results.map((r) => ({ id: r.id, version: r.version, role: r.role, data: JSON.parse(r.data) })),
    episodes: episodes.results.map((r) => ({ id: r.id, showId: r.show_id, version: r.version, data: JSON.parse(r.data) })),
  };
}

async function putShow(env, email, id, body) {
  const data = docJson(body.data, id);
  const row = await env.DB.prepare('SELECT version, deleted_at FROM shows WHERE id = ?').bind(id).first();
  const ts = now();
  if (!row) {
    await ensureUser(env, email);
    await env.DB.batch([
      env.DB.prepare(
        'INSERT INTO shows (id, data, version, created_by, created_at, updated_by, updated_at) VALUES (?, ?, 1, ?, ?, ?, ?)',
      ).bind(id, data, email, ts, email, ts),
      env.DB.prepare('INSERT INTO show_members (show_id, email, role, added_by, added_at) VALUES (?, ?, ?, ?, ?)').bind(
        id,
        email,
        'owner',
        email,
        ts,
      ),
    ]);
    return { version: 1 };
  }
  if (row.deleted_at) throw new HttpError(410, 'This show was deleted.');
  await requireRole(env, id, email, ROLES_EDIT_SHOW);
  return update(env, 'shows', id, data, body.baseVersion, email, ts);
}

async function update(env, table, id, data, baseVersion, email, ts, showId) {
  const sql =
    table === 'episodes'
      ? 'UPDATE episodes SET data = ?, show_id = ?, version = version + 1, updated_by = ?, updated_at = ? WHERE id = ? AND version = ? AND deleted_at IS NULL'
      : 'UPDATE shows SET data = ?, version = version + 1, updated_by = ?, updated_at = ? WHERE id = ? AND version = ? AND deleted_at IS NULL';
  const args = table === 'episodes' ? [data, showId, email, ts, id, Number(baseVersion)] : [data, email, ts, id, Number(baseVersion)];
  const res = await env.DB.prepare(sql).bind(...args).run();
  if (res.meta.changes === 1) return { version: Number(baseVersion) + 1 };
  const current = await env.DB.prepare(`SELECT version, data FROM ${table} WHERE id = ?`).bind(id).first();
  throw new HttpError(409, 'This was changed somewhere else.', {
    current: current ? { version: current.version, data: JSON.parse(current.data) } : null,
  });
}

async function putEpisode(env, email, id, body) {
  const showId = String(body.showId || '');
  if (!ID.test(showId)) throw new HttpError(400, 'showId is required.');
  await requireRole(env, showId, email, ROLES_EDIT_EPISODE);
  const data = docJson(body.data, id, { showId });
  const row = await env.DB.prepare('SELECT show_id, version, deleted_at FROM episodes WHERE id = ?').bind(id).first();
  const ts = now();
  if (!row) {
    await env.DB.prepare(
      'INSERT INTO episodes (id, show_id, data, version, created_by, created_at, updated_by, updated_at) VALUES (?, ?, ?, 1, ?, ?, ?, ?)',
    )
      .bind(id, showId, data, email, ts, email, ts)
      .run();
    return { version: 1 };
  }
  if (row.deleted_at) throw new HttpError(410, 'This episode was deleted.');
  // Moving an episode between shows needs edit rights on the old show too.
  if (row.show_id !== showId) await requireRole(env, row.show_id, email, ROLES_EDIT_EPISODE);
  return update(env, 'episodes', id, data, body.baseVersion, email, ts, showId);
}

async function deleteShow(env, email, id) {
  await requireRole(env, id, email, ['owner']);
  const ts = now();
  await env.DB.batch([
    env.DB.prepare('UPDATE shows SET deleted_at = ?, updated_by = ?, updated_at = ? WHERE id = ?').bind(ts, email, ts, id),
    env.DB.prepare('UPDATE episodes SET deleted_at = ?, updated_by = ?, updated_at = ? WHERE show_id = ? AND deleted_at IS NULL').bind(
      ts,
      email,
      ts,
      id,
    ),
  ]);
  return { ok: true };
}

async function deleteEpisode(env, email, id) {
  const row = await env.DB.prepare('SELECT show_id FROM episodes WHERE id = ? AND deleted_at IS NULL').bind(id).first();
  if (!row) return { ok: true };
  await requireRole(env, row.show_id, email, ROLES_EDIT_EPISODE);
  const ts = now();
  await env.DB.prepare('UPDATE episodes SET deleted_at = ?, updated_by = ?, updated_at = ? WHERE id = ?').bind(ts, email, ts, id).run();
  return { ok: true };
}

/**
 * "Delete my data": erases, right away, every show the user owns with its
 * episodes and members, the user's memberships in other shows, and the user's
 * account record. Shows owned by someone else stay with their owner.
 */
async function deleteMe(env, email) {
  const owned = await env.DB.prepare("SELECT show_id FROM show_members WHERE email = ? AND role = 'owner'").bind(email).all();
  const ids = JSON.stringify(owned.results.map((r) => r.show_id));
  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM episodes WHERE show_id IN (SELECT value FROM json_each(?))')
    .bind(ids)
    .first();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM episodes WHERE show_id IN (SELECT value FROM json_each(?))').bind(ids),
    env.DB.prepare('DELETE FROM show_members WHERE show_id IN (SELECT value FROM json_each(?))').bind(ids),
    env.DB.prepare('DELETE FROM shows WHERE id IN (SELECT value FROM json_each(?))').bind(ids),
    env.DB.prepare('DELETE FROM show_members WHERE email = ?').bind(email),
    env.DB.prepare('DELETE FROM users WHERE email = ?').bind(email),
  ]);
  return { shows: owned.results.length, episodes: Number(count?.n ?? 0) };
}

/** One-time copy of the old Drive data file into the database. Never overwrites existing rows. */
async function importData(env, email, body) {
  const user = await ensureUser(env, email);
  if (user.imported_at) return { shows: 0, episodes: 0, alreadyImported: true };
  const shows = Array.isArray(body.shows) ? body.shows : [];
  const episodes = Array.isArray(body.episodes) ? body.episodes : [];
  const ts = now();
  const stmts = [];
  const mine = new Set();
  let showCount = 0;
  let episodeCount = 0;

  for (const s of shows) {
    if (!s || !ID.test(String(s.id))) continue;
    const exists = await env.DB.prepare('SELECT 1 FROM shows WHERE id = ?').bind(s.id).first();
    if (exists) {
      if (await roleFor(env, s.id, email)) mine.add(s.id);
      continue;
    }
    stmts.push(
      env.DB.prepare(
        'INSERT INTO shows (id, data, version, created_by, created_at, updated_by, updated_at) VALUES (?, ?, 1, ?, ?, ?, ?)',
      ).bind(s.id, docJson(s, s.id), email, String(s.createdAt || ts), email, ts),
      env.DB.prepare('INSERT INTO show_members (show_id, email, role, added_by, added_at) VALUES (?, ?, ?, ?, ?)').bind(
        s.id,
        email,
        'owner',
        email,
        ts,
      ),
    );
    mine.add(s.id);
    showCount++;
  }
  for (const e of episodes) {
    if (!e || !ID.test(String(e.id)) || !mine.has(e.showId)) continue;
    const exists = await env.DB.prepare('SELECT 1 FROM episodes WHERE id = ?').bind(e.id).first();
    if (exists) continue;
    stmts.push(
      env.DB.prepare(
        'INSERT INTO episodes (id, show_id, data, version, created_by, created_at, updated_by, updated_at) VALUES (?, ?, ?, 1, ?, ?, ?, ?)',
      ).bind(e.id, e.showId, docJson(e, e.id), email, String(e.createdAt || ts), email, ts),
    );
    episodeCount++;
  }
  stmts.push(env.DB.prepare('UPDATE users SET imported_at = ? WHERE email = ?').bind(ts, email));
  await env.DB.batch(stmts);
  return { shows: showCount, episodes: episodeCount };
}

const MAX_FEED_BYTES = 8_000_000;

/** Fetches a podcast RSS feed for a signed-in user. Browsers can't read other sites' feeds directly. */
async function fetchFeed(raw) {
  let feedUrl;
  try {
    feedUrl = new URL(raw);
  } catch {
    throw new HttpError(400, 'That RSS link is not a valid web address.');
  }
  if (!['http:', 'https:'].includes(feedUrl.protocol)) throw new HttpError(400, 'Use an http or https RSS link.');
  let res;
  try {
    res = await fetch(feedUrl.toString(), {
      headers: { Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.5', 'User-Agent': 'PoditorStudio/0.2 (+https://poditor.app)' },
      redirect: 'follow',
      cf: { cacheTtl: 900, cacheEverything: true },
    });
  } catch {
    throw new HttpError(502, "Couldn't reach that RSS feed.");
  }
  if (!res.ok) throw new HttpError(502, `The RSS feed answered with an error (${res.status}).`);
  const declared = Number(res.headers.get('Content-Length') || 0);
  if (declared > MAX_FEED_BYTES) throw new HttpError(413, 'That RSS feed is too large.');
  const xml = await res.text();
  if (xml.length > MAX_FEED_BYTES) throw new HttpError(413, 'That RSS feed is too large.');
  if (!/<rss[\s>]|<feed[\s>]/i.test(xml.slice(0, 5000))) throw new HttpError(422, "That link doesn't look like an RSS feed.");
  return { xml, fetchedAt: now() };
}

/** Routes /api/* requests. Returns [status, body]. */
export async function handleApi(request, env, url) {
  if (!env.DB) throw new HttpError(503, 'The Poditor database is not connected to this Worker yet.');
  const email = await verifyUser(request, env);
  const path = url.pathname.replace(/\/+$/, '');
  const method = request.method;

  if (path === '/api/me' && method === 'GET') {
    const user = await ensureUser(env, email);
    return { email, importedAt: user.imported_at };
  }
  if (path === '/api/me' && method === 'DELETE') return deleteMe(env, email);
  if (path === '/api/data' && method === 'GET') return getData(env, email);
  if (path === '/api/import' && method === 'POST') return importData(env, email, await readBody(request));
  if (path === '/api/rss' && method === 'GET') return fetchFeed(url.searchParams.get('url') || '');

  const m = path.match(/^\/api\/(shows|episodes)\/([^/]+)$/);
  if (m) {
    const id = decodeURIComponent(m[2]);
    if (!ID.test(id)) throw new HttpError(400, 'Invalid id.');
    if (m[1] === 'shows' && method === 'PUT') return putShow(env, email, id, await readBody(request));
    if (m[1] === 'shows' && method === 'DELETE') return deleteShow(env, email, id);
    if (m[1] === 'episodes' && method === 'PUT') return putEpisode(env, email, id, await readBody(request));
    if (m[1] === 'episodes' && method === 'DELETE') return deleteEpisode(env, email, id);
  }
  throw new HttpError(404, 'Not found');
}
