/**
 * Poditor data API, backed by Cloudflare D1 (binding: DB).
 *
 * Every request carries the user's Google access token. The Worker asks Google
 * who it belongs to and checks it was issued to Poditor's own client ID
 * (var: GOOGLE_CLIENT_ID), so only signed-in Poditor users get through.
 *
 * Roles are per show: producer, talent or guest (src/lib/permissions.ts).
 *
 * GET    /api/me                 -> { email, name, importedAt }
 * PUT    /api/me                 { name }                       -> { ok }  (the name teammates see)
 * DELETE /api/me                 -> { shows, episodes }  (erases the user's data right away)
 * GET    /api/data               -> { shows: [{ id, version, role, data }], episodes: [{ id, showId, version, data }],
 *                                     driveLinks: [{ itemId, folderId, docId }], invites: [pending invites for me] }
 * PUT    /api/shows/:id          { data, baseVersion }          -> { version }
 * DELETE /api/shows/:id                                         -> { ok }
 * PUT    /api/episodes/:id       { showId, data, baseVersion }  -> { version, ignored? }
 * DELETE /api/episodes/:id                                      -> { ok }
 * POST   /api/episodes/:id/approve                              -> { version }  (guests)
 * GET    /api/shows/:id/team                                    -> { members, invites }
 * POST   /api/shows/:id/invites  { email, role, episodeIds? }   -> { invite }
 * PUT    /api/shows/:id/members/:email { role, episodeIds? }    -> { ok }
 * DELETE /api/shows/:id/members/:email                          -> { ok }  (remove someone, or leave)
 * GET    /api/invites/:id                                       -> { invite }  (only for the invited email)
 * POST   /api/invites/:id/accept                                -> { showId }
 * POST   /api/invites/:id/resend                                -> { invite }
 * DELETE /api/invites/:id                                       -> { ok }  (cancel, or decline)
 * PUT    /api/drive-links/:itemId { folderId, docId }           -> { ok }
 * POST   /api/import             { shows, episodes }            -> { shows, episodes }  (once per user)
 * GET    /api/rss?url=...                                       -> { xml, fetchedAt }  (a podcast feed, for the show header)
 *
 * A PUT whose baseVersion is not the stored version gets 409 with the stored
 * copy, so a stale tab or device can't overwrite newer work. An episode save
 * keeps only the changes the person's role allows; the rest are left out and
 * listed in `ignored`.
 */
import { applyEpisodeEdit, guestShowView, guestView, isRole, SERVER_FIELDS } from '../../src/lib/permissions.ts';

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

function checkSize(text) {
  if (text.length > MAX_DOC_BYTES) {
    throw new HttpError(413, 'This item is too large to save (over about 1.8 MB). A very long transcript is the usual cause.');
  }
  return text;
}

function docJson(data, id, extra = {}) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new HttpError(400, 'data must be an object.');
  return checkSize(JSON.stringify({ ...data, id, ...extra }));
}

function withoutServerFields(data) {
  const out = { ...data };
  for (const f of SERVER_FIELDS) delete out[f];
  return out;
}

const DAY = 86_400_000;
const INVITE_DAYS = 14;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normEmail(raw) {
  const email = String(raw || '').trim().toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) throw new HttpError(400, 'Enter a valid email address.');
  return email;
}

async function ensureUser(env, email) {
  await env.DB.prepare('INSERT OR IGNORE INTO users (email, created_at) VALUES (?, ?)').bind(email, now()).run();
  return env.DB.prepare('SELECT email, name, imported_at FROM users WHERE email = ?').bind(email).first();
}

async function displayName(env, email) {
  const row = await env.DB.prepare('SELECT name FROM users WHERE email = ?').bind(email).first();
  return (row && row.name) || email;
}

async function membership(env, showId, email) {
  return env.DB.prepare(
    `SELECT m.role, m.episode_ids FROM show_members m JOIN shows s ON s.id = m.show_id
     WHERE m.show_id = ? AND m.email = ? AND s.deleted_at IS NULL`,
  )
    .bind(showId, email)
    .first();
}

async function requireRole(env, showId, email, allowed) {
  const m = await membership(env, showId, email);
  if (!m) throw new HttpError(404, 'Show not found, or you are not on its team.');
  if (!allowed.includes(m.role)) throw new HttpError(403, `Your role on this show (${m.role}) can't do that.`);
  return m;
}

const parseIds = (text) => {
  try {
    const v = JSON.parse(text || '[]');
    return Array.isArray(v) ? v.map(String) : [];
  } catch {
    return [];
  }
};

async function getData(env, email) {
  const shows = await env.DB.prepare(
    `SELECT s.id, s.version, s.data, m.role, m.episode_ids FROM shows s JOIN show_members m ON m.show_id = s.id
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
  const links = await env.DB.prepare('SELECT item_id, folder_id, doc_id FROM drive_links WHERE email = ?').bind(email).all();

  const byShow = new Map(shows.results.map((r) => [r.id, r]));
  const outEpisodes = [];
  for (const r of episodes.results) {
    const m = byShow.get(r.show_id);
    if (!m) continue;
    let data = JSON.parse(r.data);
    if (m.role === 'guest') {
      if (!parseIds(m.episode_ids).includes(r.id)) continue;
      data = guestView(data);
    }
    outEpisodes.push({ id: r.id, showId: r.show_id, version: r.version, data });
  }
  return {
    shows: shows.results.map((r) => {
      const data = JSON.parse(r.data);
      return { id: r.id, version: r.version, role: r.role, data: r.role === 'guest' ? guestShowView(data) : data };
    }),
    episodes: outEpisodes,
    driveLinks: links.results.map((r) => ({ itemId: r.item_id, folderId: r.folder_id || undefined, docId: r.doc_id || undefined })),
    invites: await myInvites(env, email),
  };
}

// ---------- Shows and episodes ----------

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
      // Whoever adds a show is its Producer.
      env.DB.prepare('INSERT INTO show_members (show_id, email, role, added_by, added_at) VALUES (?, ?, ?, ?, ?)').bind(
        id,
        email,
        'producer',
        email,
        ts,
      ),
    ]);
    return { version: 1 };
  }
  if (row.deleted_at) throw new HttpError(410, 'This show was deleted.');
  await requireRole(env, id, email, ['producer']);
  const res = await env.DB.prepare(
    'UPDATE shows SET data = ?, version = version + 1, updated_by = ?, updated_at = ? WHERE id = ? AND version = ? AND deleted_at IS NULL',
  )
    .bind(data, email, ts, id, Number(body.baseVersion))
    .run();
  if (res.meta.changes === 1) return { version: Number(body.baseVersion) + 1 };
  const current = await env.DB.prepare('SELECT version, data FROM shows WHERE id = ?').bind(id).first();
  throw new HttpError(409, 'This was changed somewhere else.', {
    current: current ? { version: current.version, data: JSON.parse(current.data) } : null,
  });
}

async function putEpisode(env, email, id, body) {
  let showId = String(body.showId || '');
  if (!ID.test(showId)) throw new HttpError(400, 'showId is required.');
  if (!body.data || typeof body.data !== 'object' || Array.isArray(body.data)) throw new HttpError(400, 'data must be an object.');
  const row = await env.DB.prepare('SELECT show_id, version, data, deleted_at FROM episodes WHERE id = ?').bind(id).first();
  const ts = now();

  if (!row) {
    await requireRole(env, showId, email, ['producer', 'talent']);
    const data = docJson(withoutServerFields(body.data), id, { showId });
    await env.DB.prepare(
      'INSERT INTO episodes (id, show_id, data, version, created_by, created_at, updated_by, updated_at) VALUES (?, ?, ?, 1, ?, ?, ?, ?)',
    )
      .bind(id, showId, data, email, ts, email, ts)
      .run();
    return { version: 1 };
  }
  if (row.deleted_at) throw new HttpError(410, 'This episode was deleted.');
  const member = await requireRole(env, row.show_id, email, ['producer', 'talent']);
  if (row.show_id !== showId) {
    // Moving an episode to another show takes Producer on both shows.
    if (member.role === 'producer') await requireRole(env, showId, email, ['producer']);
    else showId = row.show_id;
  }

  const stored = JSON.parse(row.data);
  if (Number(body.baseVersion) !== row.version) {
    throw new HttpError(409, 'This was changed somewhere else.', { current: { version: row.version, data: stored } });
  }
  const { data, changed, ignored } = applyEpisodeEdit(stored, body.data, member.role);
  const moved = showId !== row.show_id;
  if (changed.length === 0 && !moved) return { version: row.version, ignored };

  const by = await displayName(env, email);
  const edits = { ...(stored.edits || {}) };
  for (const section of changed) edits[section] = { by, email, at: ts };
  const text = checkSize(JSON.stringify({ ...data, id, showId, edits, approvals: stored.approvals }));
  const res = await env.DB.prepare(
    'UPDATE episodes SET data = ?, show_id = ?, version = version + 1, updated_by = ?, updated_at = ? WHERE id = ? AND version = ? AND deleted_at IS NULL',
  )
    .bind(text, showId, email, ts, id, row.version)
    .run();
  if (res.meta.changes !== 1) {
    const current = await env.DB.prepare('SELECT version, data FROM episodes WHERE id = ?').bind(id).first();
    throw new HttpError(409, 'This was changed somewhere else.', {
      current: current ? { version: current.version, data: JSON.parse(current.data) } : null,
    });
  }
  return { version: row.version + 1, ...(ignored.length ? { ignored } : {}) };
}

async function approveEpisode(env, email, id) {
  const row = await env.DB.prepare('SELECT show_id, version, data FROM episodes WHERE id = ? AND deleted_at IS NULL').bind(id).first();
  if (!row) throw new HttpError(404, 'Episode not found.');
  const m = await requireRole(env, row.show_id, email, ['guest']);
  if (!parseIds(m.episode_ids).includes(id)) throw new HttpError(404, 'Episode not found.');
  const data = JSON.parse(row.data);
  const approvals = { ...(data.approvals || {}), [email]: { name: await displayName(env, email), at: now() } };
  const res = await env.DB.prepare('UPDATE episodes SET data = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?')
    .bind(JSON.stringify({ ...data, approvals }), now(), id, row.version)
    .run();
  if (res.meta.changes !== 1) throw new HttpError(409, 'The episode changed while you were approving. Try again.');
  return { version: row.version + 1 };
}

async function deleteShow(env, email, id) {
  await requireRole(env, id, email, ['producer']);
  const ts = now();
  await env.DB.batch([
    env.DB.prepare('UPDATE shows SET deleted_at = ?, updated_by = ?, updated_at = ? WHERE id = ?').bind(ts, email, ts, id),
    env.DB.prepare('UPDATE episodes SET deleted_at = ?, updated_by = ?, updated_at = ? WHERE show_id = ? AND deleted_at IS NULL').bind(
      ts,
      email,
      ts,
      id,
    ),
    env.DB.prepare('DELETE FROM invites WHERE show_id = ?').bind(id),
  ]);
  return { ok: true };
}

async function deleteEpisode(env, email, id) {
  const row = await env.DB.prepare('SELECT show_id FROM episodes WHERE id = ? AND deleted_at IS NULL').bind(id).first();
  if (!row) return { ok: true };
  await requireRole(env, row.show_id, email, ['producer']);
  const ts = now();
  await env.DB.prepare('UPDATE episodes SET deleted_at = ?, updated_by = ?, updated_at = ? WHERE id = ?').bind(ts, email, ts, id).run();
  return { ok: true };
}

// ---------- Team ----------

async function validEpisodeIds(env, showId, role, raw) {
  if (role !== 'guest') return null;
  const ids = Array.isArray(raw) ? [...new Set(raw.map(String))] : [];
  if (ids.length === 0) throw new HttpError(400, 'Pick at least one episode for a guest.');
  const rows = await env.DB.prepare(
    'SELECT id FROM episodes WHERE show_id = ? AND deleted_at IS NULL AND id IN (SELECT value FROM json_each(?))',
  )
    .bind(showId, JSON.stringify(ids))
    .all();
  const found = rows.results.map((r) => r.id);
  if (found.length === 0) throw new HttpError(400, 'Those episodes are not in this show.');
  return JSON.stringify(found);
}

function inviteOut(r) {
  return {
    id: r.id,
    showId: r.show_id,
    email: r.email,
    role: r.role,
    episodeIds: parseIds(r.episode_ids),
    invitedBy: r.invited_by,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
  };
}

async function myInvites(env, email) {
  const rows = await env.DB.prepare(
    `SELECT i.*, s.data AS show_data, u.name AS inviter_name FROM invites i
     JOIN shows s ON s.id = i.show_id AND s.deleted_at IS NULL
     LEFT JOIN users u ON u.email = i.invited_by
     WHERE i.email = ? AND i.expires_at > ? ORDER BY i.created_at`,
  )
    .bind(email, now())
    .all();
  return rows.results.map((r) => ({
    ...inviteOut(r),
    showName: JSON.parse(r.show_data).name || 'a show',
    invitedByName: r.inviter_name || r.invited_by,
  }));
}

async function getTeam(env, email, showId) {
  const me = await requireRole(env, showId, email, ['producer', 'talent']);
  const members = await env.DB.prepare(
    `SELECT m.email, m.role, m.episode_ids, m.added_at, u.name FROM show_members m LEFT JOIN users u ON u.email = m.email
     WHERE m.show_id = ? ORDER BY m.added_at`,
  )
    .bind(showId)
    .all();
  const invites =
    me.role === 'producer'
      ? (await env.DB.prepare('SELECT * FROM invites WHERE show_id = ? ORDER BY created_at').bind(showId).all()).results.map(inviteOut)
      : [];
  return {
    members: members.results.map((r) => ({
      email: r.email,
      name: r.name || '',
      role: r.role,
      episodeIds: parseIds(r.episode_ids),
      addedAt: r.added_at,
    })),
    invites,
  };
}

async function createInvite(env, email, showId, body) {
  await requireRole(env, showId, email, ['producer']);
  const to = normEmail(body.email);
  if (!isRole(body.role)) throw new HttpError(400, 'Pick a role: Producer, Talent or Guest.');
  if (await membership(env, showId, to)) throw new HttpError(409, `${to} is already on this show's team.`);
  const episodeIds = await validEpisodeIds(env, showId, body.role, body.episodeIds);
  const ts = now();
  const expires = new Date(Date.now() + INVITE_DAYS * DAY).toISOString();
  const id = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO invites (id, show_id, email, role, episode_ids, invited_by, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (show_id, email) DO UPDATE SET id = excluded.id, role = excluded.role, episode_ids = excluded.episode_ids,
       invited_by = excluded.invited_by, created_at = excluded.created_at, expires_at = excluded.expires_at`,
  )
    .bind(id, showId, to, body.role, episodeIds, email, ts, expires)
    .run();
  const row = await env.DB.prepare('SELECT * FROM invites WHERE id = ?').bind(id).first();
  return { invite: inviteOut(row) };
}

async function getInvite(env, email, id) {
  const row = await env.DB.prepare(
    `SELECT i.*, s.data AS show_data, u.name AS inviter_name FROM invites i
     JOIN shows s ON s.id = i.show_id AND s.deleted_at IS NULL
     LEFT JOIN users u ON u.email = i.invited_by WHERE i.id = ?`,
  )
    .bind(id)
    .first();
  if (!row || row.expires_at <= now()) throw new HttpError(404, 'This invite has expired or was cancelled. Ask a producer to send a new one.');
  if (row.email !== email) throw new HttpError(403, 'This invite was sent to another email. Sign in with that Google account, or ask a producer to invite this one.');
  return {
    invite: { ...inviteOut(row), showName: JSON.parse(row.show_data).name || 'a show', invitedByName: row.inviter_name || row.invited_by },
  };
}

async function acceptInvite(env, email, id) {
  const { invite } = await getInvite(env, email, id);
  await ensureUser(env, email);
  const ids = invite.role === 'guest' ? JSON.stringify(invite.episodeIds) : null;
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO show_members (show_id, email, role, episode_ids, added_by, added_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (show_id, email) DO UPDATE SET role = excluded.role, episode_ids = excluded.episode_ids`,
    ).bind(invite.showId, email, invite.role, ids, invite.invitedBy, now()),
    env.DB.prepare('DELETE FROM invites WHERE id = ?').bind(id),
  ]);
  return { showId: invite.showId };
}

async function resendInvite(env, email, id) {
  const row = await env.DB.prepare('SELECT * FROM invites WHERE id = ?').bind(id).first();
  if (!row) throw new HttpError(404, 'Invite not found.');
  await requireRole(env, row.show_id, email, ['producer']);
  const expires = new Date(Date.now() + INVITE_DAYS * DAY).toISOString();
  await env.DB.prepare('UPDATE invites SET expires_at = ?, invited_by = ? WHERE id = ?').bind(expires, email, id).run();
  return { invite: inviteOut({ ...row, expires_at: expires, invited_by: email }) };
}

async function deleteInvite(env, email, id) {
  const row = await env.DB.prepare('SELECT * FROM invites WHERE id = ?').bind(id).first();
  if (!row) return { ok: true };
  // The invited person can decline; a producer can cancel.
  if (row.email !== email) await requireRole(env, row.show_id, email, ['producer']);
  await env.DB.prepare('DELETE FROM invites WHERE id = ?').bind(id).run();
  return { ok: true };
}

async function producerCount(env, showId) {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM show_members WHERE show_id = ? AND role = 'producer'").bind(showId).first();
  return Number(r?.n ?? 0);
}

const LAST_PRODUCER = 'A show always needs a Producer. Make someone else a Producer first, or delete the show.';

async function updateMember(env, email, showId, target, body) {
  await requireRole(env, showId, email, ['producer']);
  const who = normEmail(target);
  const current = await membership(env, showId, who);
  if (!current) throw new HttpError(404, 'That person is not on this team.');
  if (!isRole(body.role)) throw new HttpError(400, 'Pick a role: Producer, Talent or Guest.');
  if (current.role === 'producer' && body.role !== 'producer' && (await producerCount(env, showId)) <= 1) {
    throw new HttpError(409, LAST_PRODUCER);
  }
  const ids = await validEpisodeIds(env, showId, body.role, body.episodeIds);
  await env.DB.prepare('UPDATE show_members SET role = ?, episode_ids = ? WHERE show_id = ? AND email = ?')
    .bind(body.role, ids, showId, who)
    .run();
  return { ok: true };
}

async function removeMember(env, email, showId, target) {
  const who = normEmail(target);
  if (who !== email) await requireRole(env, showId, email, ['producer']);
  const current = await membership(env, showId, who);
  if (!current) return { ok: true };
  if (current.role === 'producer' && (await producerCount(env, showId)) <= 1) throw new HttpError(409, LAST_PRODUCER);
  await env.DB.prepare('DELETE FROM show_members WHERE show_id = ? AND email = ?').bind(showId, who).run();
  return { ok: true };
}

async function putDriveLink(env, email, itemId, body) {
  const clean = (v) => (typeof v === 'string' && /^[\w-]{1,200}$/.test(v) ? v : null);
  await env.DB.prepare(
    `INSERT INTO drive_links (email, item_id, folder_id, doc_id, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (email, item_id) DO UPDATE SET folder_id = excluded.folder_id, doc_id = excluded.doc_id, updated_at = excluded.updated_at`,
  )
    .bind(email, itemId, clean(body.folderId), clean(body.docId), now())
    .run();
  return { ok: true };
}

/**
 * "Delete my data": erases, right away, every show where the user is the only
 * Producer, with its episodes, team and invites; the user's place on every
 * other team; their invites, Drive links and account record. Shows that have
 * another Producer stay with that team.
 */
async function deleteMe(env, email) {
  const owned = await env.DB.prepare(
    `SELECT m.show_id FROM show_members m WHERE m.email = ? AND m.role = 'producer'
     AND NOT EXISTS (SELECT 1 FROM show_members o WHERE o.show_id = m.show_id AND o.role = 'producer' AND o.email != m.email)`,
  )
    .bind(email)
    .all();
  const ids = JSON.stringify(owned.results.map((r) => r.show_id));
  const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM episodes WHERE show_id IN (SELECT value FROM json_each(?))')
    .bind(ids)
    .first();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM episodes WHERE show_id IN (SELECT value FROM json_each(?))').bind(ids),
    env.DB.prepare('DELETE FROM show_members WHERE show_id IN (SELECT value FROM json_each(?))').bind(ids),
    env.DB.prepare('DELETE FROM invites WHERE show_id IN (SELECT value FROM json_each(?))').bind(ids),
    env.DB.prepare('DELETE FROM shows WHERE id IN (SELECT value FROM json_each(?))').bind(ids),
    env.DB.prepare('DELETE FROM show_members WHERE email = ?').bind(email),
    env.DB.prepare('DELETE FROM invites WHERE email = ?').bind(email),
    env.DB.prepare('DELETE FROM drive_links WHERE email = ?').bind(email),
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
      const m = await membership(env, s.id, email);
      if (m && m.role === 'producer') mine.add(s.id);
      continue;
    }
    stmts.push(
      env.DB.prepare(
        'INSERT INTO shows (id, data, version, created_by, created_at, updated_by, updated_at) VALUES (?, ?, 1, ?, ?, ?, ?)',
      ).bind(s.id, docJson(s, s.id), email, String(s.createdAt || ts), email, ts),
      env.DB.prepare('INSERT INTO show_members (show_id, email, role, added_by, added_at) VALUES (?, ?, ?, ?, ?)').bind(
        s.id,
        email,
        'producer',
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
      ).bind(e.id, e.showId, docJson(withoutServerFields(e), e.id), email, String(e.createdAt || ts), email, ts),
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

/** Routes /api/* requests. Returns the response body. */
export async function handleApi(request, env, url) {
  if (!env.DB) throw new HttpError(503, 'The Poditor database is not connected to this Worker yet.');
  const email = await verifyUser(request, env);
  const path = url.pathname.replace(/\/+$/, '');
  const method = request.method;
  const dec = (s) => decodeURIComponent(s);
  const id = (s) => {
    const v = dec(s);
    if (!ID.test(v)) throw new HttpError(400, 'Invalid id.');
    return v;
  };

  if (path === '/api/me' && method === 'GET') {
    const user = await ensureUser(env, email);
    return { email, name: user.name || '', importedAt: user.imported_at };
  }
  if (path === '/api/me' && method === 'PUT') {
    const body = await readBody(request);
    const name = String(body.name || '').trim().slice(0, 100);
    await ensureUser(env, email);
    if (name) await env.DB.prepare('UPDATE users SET name = ? WHERE email = ?').bind(name, email).run();
    return { ok: true };
  }
  if (path === '/api/me' && method === 'DELETE') return deleteMe(env, email);
  if (path === '/api/data' && method === 'GET') return getData(env, email);
  if (path === '/api/import' && method === 'POST') return importData(env, email, await readBody(request));
  if (path === '/api/rss' && method === 'GET') return fetchFeed(url.searchParams.get('url') || '');

  let m = path.match(/^\/api\/(shows|episodes)\/([^/]+)$/);
  if (m) {
    const itemId = id(m[2]);
    if (m[1] === 'shows' && method === 'PUT') return putShow(env, email, itemId, await readBody(request));
    if (m[1] === 'shows' && method === 'DELETE') return deleteShow(env, email, itemId);
    if (m[1] === 'episodes' && method === 'PUT') return putEpisode(env, email, itemId, await readBody(request));
    if (m[1] === 'episodes' && method === 'DELETE') return deleteEpisode(env, email, itemId);
  }
  if ((m = path.match(/^\/api\/episodes\/([^/]+)\/approve$/)) && method === 'POST') return approveEpisode(env, email, id(m[1]));
  if ((m = path.match(/^\/api\/shows\/([^/]+)\/team$/)) && method === 'GET') return getTeam(env, email, id(m[1]));
  if ((m = path.match(/^\/api\/shows\/([^/]+)\/invites$/)) && method === 'POST') {
    return createInvite(env, email, id(m[1]), await readBody(request));
  }
  if ((m = path.match(/^\/api\/shows\/([^/]+)\/members\/([^/]+)$/))) {
    if (method === 'PUT') return updateMember(env, email, id(m[1]), dec(m[2]), await readBody(request));
    if (method === 'DELETE') return removeMember(env, email, id(m[1]), dec(m[2]));
  }
  if ((m = path.match(/^\/api\/invites\/([^/]+)$/))) {
    if (method === 'GET') return getInvite(env, email, id(m[1]));
    if (method === 'DELETE') return deleteInvite(env, email, id(m[1]));
  }
  if ((m = path.match(/^\/api\/invites\/([^/]+)\/(accept|resend)$/)) && method === 'POST') {
    return m[2] === 'accept' ? acceptInvite(env, email, id(m[1])) : resendInvite(env, email, id(m[1]));
  }
  if ((m = path.match(/^\/api\/drive-links\/([^/]+)$/)) && method === 'PUT') {
    return putDriveLink(env, email, id(m[1]), await readBody(request));
  }
  throw new HttpError(404, 'Not found');
}
