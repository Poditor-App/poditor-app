/**
 * Daily cleanup, run by a Cron Trigger (see wrangler.toml):
 * - shows and episodes deleted more than 7 days ago are erased for good;
 * - transcripts fetched from YouTube more than 30 days ago are removed, and
 * - YouTube metadata snapshots older than 30 days are removed,
 * - expired invites and Drive links to erased items are removed,
 * because YouTube's developer policies let apps keep that data for 30 days.
 * The app applies the same 30-day rule in the browser (src/lib/retention.ts).
 * All work happens in SQL so it fits the free plan's CPU limit.
 */
const DAY = 86_400_000;
const BY = 'poditor-retention';

export async function runRetention(env, now = Date.now()) {
  if (!env.DB) return { skipped: true };
  const ts = new Date(now).toISOString();
  const graceCutoff = new Date(now - 7 * DAY).toISOString();
  const youtubeCutoff = new Date(now - 30 * DAY).toISOString();
  const snapshots = '$.destinations.youtube.snapshots';
  const results = await env.DB.batch([
    env.DB.prepare('DELETE FROM episodes WHERE deleted_at IS NOT NULL AND deleted_at < ?').bind(graceCutoff),
    env.DB.prepare(
      'DELETE FROM episodes WHERE show_id IN (SELECT id FROM shows WHERE deleted_at IS NOT NULL AND deleted_at < ?)',
    ).bind(graceCutoff),
    env.DB.prepare(
      'DELETE FROM show_members WHERE show_id IN (SELECT id FROM shows WHERE deleted_at IS NOT NULL AND deleted_at < ?)',
    ).bind(graceCutoff),
    env.DB.prepare('DELETE FROM shows WHERE deleted_at IS NOT NULL AND deleted_at < ?').bind(graceCutoff),
    env.DB.prepare(
      `UPDATE episodes SET data = json_remove(data, '$.transcript'), version = version + 1, updated_by = ?, updated_at = ?
       WHERE json_extract(data, '$.transcript.fetchedAt') < ?`,
    ).bind(BY, ts, youtubeCutoff),
    env.DB.prepare(
      `UPDATE episodes SET
         data = json_set(data, '${snapshots}', json((
           SELECT json_group_array(json(s.value)) FROM json_each(episodes.data, '${snapshots}') AS s
           WHERE json_extract(s.value, '$.at') >= ?1))),
         version = version + 1, updated_by = ?2, updated_at = ?3
       WHERE EXISTS (
         SELECT 1 FROM json_each(episodes.data, '${snapshots}') AS s WHERE json_extract(s.value, '$.at') < ?1)`,
    ).bind(youtubeCutoff, BY, ts),
    env.DB.prepare('DELETE FROM invites WHERE expires_at < ? OR show_id NOT IN (SELECT id FROM shows WHERE deleted_at IS NULL)').bind(ts),
    env.DB.prepare(
      `DELETE FROM drive_links WHERE item_id NOT IN (SELECT id FROM shows) AND item_id NOT IN (SELECT id FROM episodes)`,
    ),
  ]);
  const changes = results.map((r) => r.meta?.changes ?? 0);
  return {
    erasedEpisodes: changes[0] + changes[1],
    erasedShows: changes[3],
    transcriptsRemoved: changes[4],
    snapshotsPruned: changes[5],
    invitesRemoved: changes[6],
  };
}
