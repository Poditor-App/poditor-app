import { useState } from 'react';
import type { Episode, YouTubeDestination, YouTubeField, YouTubeMetadata, YouTubeSnapshot } from '../../lib/types.ts';
import { updateEpisode } from '../../lib/store.ts';
import { getAccountEmail, isSignedIn, useAuth } from '../../lib/google.ts';
import { explainUpdateError, getVideoSnippet, updateVideoSnippet } from '../../lib/youtube.ts';
import {
  changedFields,
  DESCRIPTION_MAX,
  FIELD_LABELS,
  FIELDS,
  fitTags,
  fromSnippet,
  mergeSnippet,
  parseProposed,
  proposedText,
  sameValue,
  snapshotExpired,
  tagsLength,
  TAGS_MAX,
  TITLE_MAX,
  validateField,
  type Snippet,
} from '../../lib/ytmeta.ts';
import { nowIso, uid } from '../../lib/util.ts';
import { ErrorNote, formatDate } from '../../components/bits.tsx';

type Values = Pick<YouTubeMetadata, YouTubeField>;

interface Pending {
  mode: 'update' | 'restore';
  fields: YouTubeField[];
  values: Values;
}

interface Outcome {
  ok: boolean;
  lines: { field: YouTubeField; text: string; ok: boolean }[];
  note?: string;
}

const LIMITS: Record<YouTubeField, number> = { title: TITLE_MAX, description: DESCRIPTION_MAX, tags: TAGS_MAX };

function destinationFor(episode: Episode): YouTubeDestination {
  const d = episode.destinations?.youtube;
  return { videoId: episode.videoId ?? '', overrides: d?.overrides ?? {}, snapshots: d?.snapshots ?? [], lastPushAt: d?.lastPushAt };
}

function saveDestination(episodeId: string, change: (d: YouTubeDestination) => YouTubeDestination) {
  updateEpisode(episodeId, (e) => ({ destinations: { ...e.destinations, youtube: change(destinationFor(e)) } }));
}

function show(field: YouTubeField, v: Values): string {
  return field === 'tags' ? v.tags.join(', ') : v[field];
}

function length(field: YouTubeField, v: Values): number {
  return field === 'tags' ? tagsLength(v.tags) : v[field].length;
}

export default function YouTubeCard({ episode }: { episode: Episode }) {
  const auth = useAuth();
  const [remote, setRemote] = useState<Snippet | null>(null);
  const [selected, setSelected] = useState<Set<YouTubeField>>(new Set());
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState<'' | 'load' | 'send'>('');
  const [error, setError] = useState('');
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const dest = destinationFor(episode);
  const text = proposedText(episode, dest);
  const proposed = parseProposed(text);
  const current = remote ? fromSnippet(remote) : null;
  const videoId = episode.videoId;
  const wrongChannel = !!remote?.channelId && !!auth.youtube.channelId && remote.channelId !== auth.youtube.channelId;
  const droppedTags = fitTags(episode.ai.keywords).dropped;

  const setText = (field: YouTubeField, value: string) =>
    saveDestination(episode.id, (d) => ({ ...d, overrides: { ...d.overrides, [field]: value } }));
  const resetText = (field: YouTubeField) =>
    saveDestination(episode.id, (d) => {
      const overrides = { ...d.overrides };
      delete overrides[field];
      return { ...d, overrides };
    });

  async function load() {
    if (!videoId) return;
    setBusy('load');
    setError('');
    setOutcome(null);
    try {
      setRemote(await getVideoSnippet(videoId));
    } catch (e) {
      setError(explainUpdateError(e));
    } finally {
      setBusy('');
    }
  }

  const toggle = (f: YouTubeField) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(f)) n.delete(f);
      else n.add(f);
      return n;
    });

  const chosen = FIELDS.filter((f) => selected.has(f));
  const problems = chosen.flatMap((f) => validateField(f, proposed).map((p) => `${FIELD_LABELS[f]}: ${p}`));
  const noChange = current ? chosen.filter((f) => sameValue(f, proposed, current)) : [];

  async function send(p: Pending) {
    if (!videoId || !remote) return;
    setBusy('send');
    setError('');
    try {
      // 1. Read the video again right before sending.
      const fresh = await getVideoSnippet(videoId);
      const moved = changedFields(fromSnippet(remote), fromSnippet(fresh));
      if (moved.length) {
        setRemote(fresh);
        setPending(null);
        setError(
          `${moved.map((f) => FIELD_LABELS[f]).join(', ')} changed on YouTube since you loaded it. Poditor didn't send anything. Check the new values and review again.`,
        );
        return;
      }
      // 2. Save what YouTube has now, so it can be restored.
      const before = fromSnippet(fresh);
      const snap: YouTubeSnapshot = {
        id: uid(),
        at: nowIso(),
        by: getAccountEmail(),
        videoId,
        channel: fresh.channelTitle ?? auth.youtube.channel ?? '',
        fields: p.fields,
        before: { title: before.title, description: before.description, tags: before.tags },
        result: {},
      };
      saveDestination(episode.id, (d) => ({ ...d, snapshots: [snap, ...d.snapshots].slice(0, 20) }));
      const finish = (patch: Partial<YouTubeSnapshot>) =>
        saveDestination(episode.id, (d) => ({
          ...d,
          lastPushAt: nowIso(),
          snapshots: d.snapshots.map((s) => (s.id === snap.id ? { ...s, ...patch } : s)),
        }));

      // 3. Merge only the approved fields into the fresh snippet and send it.
      const approved: Partial<Values> = {};
      for (const f of p.fields) (approved as Record<string, unknown>)[f] = p.values[f];
      try {
        await updateVideoSnippet(videoId, mergeSnippet(fresh, approved));
      } catch (e) {
        const message = explainUpdateError(e);
        finish({ error: message, result: Object.fromEntries(p.fields.map((f) => [f, 'not updated'])) });
        setOutcome({ ok: false, lines: p.fields.map((f) => ({ field: f, text: 'not updated', ok: false })), note: message });
        setPending(null);
        return;
      }

      // 4. Read it back and report each field honestly.
      let after: Snippet | null = null;
      try {
        after = await getVideoSnippet(videoId);
      } catch {
        after = null;
      }
      if (!after) {
        finish({ error: 'Sent, but Poditor could not read the video back to check it.' });
        setOutcome({ ok: false, lines: [], note: 'YouTube accepted the update, but Poditor could not read the video back to check it. Load it again to see what YouTube has.' });
        setPending(null);
        return;
      }
      const got = fromSnippet(after);
      const lines = p.fields.map((f) => {
        const ok = sameValue(f, approved as Values, got);
        return { field: f, ok, text: ok ? 'updated' : f === 'tags' ? 'YouTube dropped or changed some tags' : 'YouTube saved a different value' };
      });
      const untouched = FIELDS.filter((f) => !p.fields.includes(f) && !sameValue(f, before, got));
      finish({ result: Object.fromEntries(lines.map((l) => [l.field, l.ok ? 'updated' : 'not updated'])) });
      setRemote(after);
      setSelected(new Set());
      setPending(null);
      setOutcome({
        ok: lines.every((l) => l.ok) && untouched.length === 0,
        lines,
        note: untouched.length
          ? `${untouched.map((f) => FIELD_LABELS[f]).join(', ')} also changed on YouTube, which Poditor did not ask for. Check the video.`
          : undefined,
      });
    } catch (e) {
      setError(explainUpdateError(e));
    } finally {
      setBusy('');
    }
  }

  const restorable = dest.snapshots.filter((s) => s.videoId === videoId && !snapshotExpired(s.at));

  return (
    <div className="card stack">
      <div className="card-header" style={{ marginBottom: 0 }}>
        <div>
          <h2>YouTube</h2>
          <p className="small muted">
            Update the replay's title, description and tags without re-uploading. Its link, views and comments stay the same.
          </p>
        </div>
        {videoId && (
          <div className="row">
            <a className="small" href={`https://studio.youtube.com/video/${videoId}/edit`} target="_blank" rel="noreferrer noopener">
              Open in YouTube Studio
            </a>
            <button className={`btn sm${remote ? '' : ' primary'}`} onClick={load} disabled={!isSignedIn() || !!busy}>
              {busy === 'load' ? 'Loading…' : remote ? 'Reload' : 'Load from YouTube'}
            </button>
          </div>
        )}
      </div>

      {!videoId && <p className="muted">Link the stream replay on the Replay &amp; transcript tab first.</p>}
      {videoId && !isSignedIn() && <p className="notice small">Sign in with Google to update YouTube.</p>}
      {videoId && isSignedIn() && !remote && (
        <p className="small muted">
          Poditor reads the video's current title, description and tags and shows them next to the Digital Producer text. Nothing changes on YouTube
          until you review and approve it.
        </p>
      )}
      <ErrorNote error={error} />

      {remote && current && (
        <>
          <p className="small muted">
            {remote.title} on <b>{remote.channelTitle ?? auth.youtube.channel ?? 'your channel'}</b>. Tick what you want to change.
          </p>
          {wrongChannel && (
            <p className="notice error">
              This video is on {remote.channelTitle ?? 'another channel'}, but Poditor is connected to {auth.youtube.channel ?? 'a different channel'}. Change
              the channel in Settings to update it.
            </p>
          )}
          <div className="yt-fields">
            {FIELDS.map((f) => {
              const errs = selected.has(f) ? validateField(f, proposed) : [];
              const over = length(f, proposed) > LIMITS[f];
              const same = sameValue(f, proposed, current);
              return (
                <div key={f} className={`yt-field${selected.has(f) ? ' on' : ''}`}>
                  <label className="checkbox">
                    <input type="checkbox" checked={selected.has(f)} onChange={() => toggle(f)} disabled={!!pending} />
                    {FIELD_LABELS[f]}
                    {same && <span className="badge">same as YouTube</span>}
                  </label>
                  <div className="yt-cols">
                    <div>
                      <div className="small muted">On YouTube now</div>
                      <div className="yt-current">{show(f, current) || <span className="muted">(empty)</span>}</div>
                    </div>
                    <div>
                      <div className="small muted row" style={{ justifyContent: 'space-between' }}>
                        <span>Proposed</span>
                        {dest.overrides[f] !== undefined && (
                          <button className="btn sm ghost" style={{ padding: '0 6px' }} onClick={() => resetText(f)} disabled={!!pending}>
                            Use Digital Producer text
                          </button>
                        )}
                      </div>
                      {f === 'title' ? (
                        <input type="text" value={text.title} onChange={(e) => setText('title', e.target.value)} disabled={!!pending} />
                      ) : (
                        <textarea
                          rows={f === 'description' ? 10 : 3}
                          value={text[f]}
                          onChange={(e) => setText(f, e.target.value)}
                          disabled={!!pending}
                        />
                      )}
                      <div className={`counter${over ? ' over' : ''}`}>
                        {length(f, proposed).toLocaleString()} / {LIMITS[f].toLocaleString()} characters
                        {f === 'tags' ? ', separate tags with commas' : ''}
                      </div>
                      {f === 'tags' && droppedTags > 0 && dest.overrides.tags === undefined && (
                        <div className="small muted">{droppedTags} keywords were left out to fit YouTube's limit.</div>
                      )}
                      {errs.map((m) => (
                        <div key={m} className="small" style={{ color: 'var(--danger)' }}>{m}</div>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {!pending && (
            <div className="row">
              <button
                className="btn primary"
                disabled={chosen.length === 0 || problems.length > 0 || wrongChannel || !!busy}
                onClick={() => {
                  setOutcome(null);
                  setPending({ mode: 'update', fields: chosen, values: proposed });
                }}
              >
                Review changes
              </button>
              {chosen.length === 0 && <span className="small muted">Tick at least one field.</span>}
              {noChange.length > 0 && <span className="small muted">{noChange.map((f) => FIELD_LABELS[f]).join(', ')} already match YouTube.</span>}
            </div>
          )}
        </>
      )}

      {pending && remote && current && (
        <div className="review stack">
          <h3>{pending.mode === 'restore' ? 'Restore previous values on YouTube?' : 'Update YouTube?'}</h3>
          <p className="small">
            Poditor will change <b>{pending.fields.map((f) => FIELD_LABELS[f].toLowerCase()).join(', ')}</b> on "{remote.title}" on the{' '}
            <b>{remote.channelTitle ?? auth.youtube.channel ?? 'connected'}</b> channel. Everything else on the video stays exactly as it is.
          </p>
          {pending.fields.map((f) => (
            <div key={f} className="yt-cols">
              <div>
                <div className="small muted">{FIELD_LABELS[f]} now</div>
                <div className="yt-current">{show(f, current) || <span className="muted">(empty)</span>}</div>
              </div>
              <div>
                <div className="small muted">{FIELD_LABELS[f]} after</div>
                <div className="yt-current new">{show(f, pending.values) || <span className="muted">(empty)</span>}</div>
              </div>
            </div>
          ))}
          <p className="small muted">
            Poditor reads the video again right before sending, and saves the current values so you can restore them for 30 days.
          </p>
          <div className="row">
            <button className="btn primary" disabled={busy === 'send'} onClick={() => send(pending)}>
              {busy === 'send' ? 'Updating…' : pending.mode === 'restore' ? 'Restore on YouTube' : 'Update YouTube'}
            </button>
            <button className="btn" disabled={busy === 'send'} onClick={() => setPending(null)}>Cancel</button>
          </div>
        </div>
      )}

      {outcome && (
        <div className={`notice${outcome.ok ? '' : ' error'}`}>
          <b>{outcome.ok ? 'YouTube is updated.' : 'Not everything was updated.'}</b>
          {outcome.lines.length > 0 && (
            <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
              {outcome.lines.map((l) => (
                <li key={l.field}>{FIELD_LABELS[l.field]}: {l.text}</li>
              ))}
            </ul>
          )}
          {outcome.note && <div style={{ marginTop: 6 }}>{outcome.note}</div>}
        </div>
      )}

      {restorable.length > 0 && (
        <div className="stack" style={{ gap: 6 }}>
          <h3>Previous values</h3>
          {restorable.map((s) => (
            <div key={s.id} className="row small" style={{ justifyContent: 'space-between', borderTop: '1px solid var(--border)', paddingTop: 6 }}>
              <span>
                {formatDate(s.at)}: {s.fields.map((f) => FIELD_LABELS[f].toLowerCase()).join(', ')}
                {s.error ? ' (update failed)' : ''}
                {s.by ? ` by ${s.by}` : ''}
              </span>
              <button
                className="btn sm"
                disabled={!remote || !!pending || !!busy || wrongChannel}
                title={remote ? undefined : 'Load from YouTube first'}
                onClick={() => {
                  // Restore goes through the same review and fresh-read steps.
                  setOutcome(null);
                  setPending({ mode: 'restore', fields: s.fields, values: { ...proposed, ...s.before } });
                }}
              >
                Restore previous
              </button>
            </div>
          ))}
          <p className="small muted">Saved copies are deleted 30 days after each update, as YouTube's rules require.</p>
        </div>
      )}
    </div>
  );
}
