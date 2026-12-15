import { useState } from 'react';
import type { Episode, Show } from '../../lib/types.ts';
import { updateEpisode } from '../../lib/store.ts';
import { myDriveLocation, syncEpisodeToDrive } from '../../lib/exports.ts';
import { useDriveLink } from '../../lib/team.ts';
import { LockedNote } from '../../components/TeamBits.tsx';
import { docUrl, folderUrl } from '../../lib/drive.ts';
import { isSignedIn } from '../../lib/google.ts';
import { uid } from '../../lib/util.ts';
import { ErrorNote, formatDate } from '../../components/bits.tsx';
import YouTubeCard from './YouTubeCard.tsx';

export default function PublishTab({ episode, show, readOnly = false }: { episode: Episode; show: Show; readOnly?: boolean }) {
  const [newItem, setNewItem] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useDriveLink(episode.id); // re-render when my Drive location changes
  const drive = myDriveLocation(episode);
  const items = episode.checklist;
  const done = items.filter((i) => i.done).length;
  const pct = items.length ? Math.round((done / items.length) * 100) : 0;

  const toggle = (id: string) => {
    const next = items.map((i) => (i.id === id ? { ...i, done: !i.done } : i));
    const allDone = next.length > 0 && next.every((i) => i.done);
    updateEpisode(episode.id, { checklist: next, ...(allDone ? { status: 'Published' as const } : {}) });
  };

  async function sync() {
    setBusy(true);
    setError('');
    try {
      await syncEpisodeToDrive(show, episode);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack" style={{ gap: 16 }}>
    {readOnly && <LockedNote />}
    <fieldset className="locked" disabled={readOnly}>
      <YouTubeCard episode={episode} />
    </fieldset>
    <div className="grid grid-2">
      <fieldset className="locked" disabled={readOnly}><div className="card">
        <div className="card-header">
          <div>
            <h2>Publish checklist</h2>
            <p className="small muted">{done} of {items.length} done. Ticking the last one marks the episode Published.</p>
          </div>
        </div>
        {episode.published && (
          <p className="notice small" style={{ marginBottom: 12 }}>
            In the podcast feed{episode.published.date ? ` since ${formatDate(episode.published.date)}` : ''}:{' '}
            {episode.published.link ? (
              <a href={episode.published.link} target="_blank" rel="noreferrer">{episode.published.title}</a>
            ) : (
              episode.published.title
            )}
          </p>
        )}
        <div className="progress" style={{ marginBottom: 12 }}><div style={{ width: `${pct}%` }} /></div>
        {items.map((i) => (
          <div key={i.id} className={`check-item${i.done ? ' done' : ''}`}>
            <input type="checkbox" checked={i.done} onChange={() => toggle(i.id)} style={{ width: 16, height: 16, accentColor: 'var(--accent)' }} />
            <span style={{ flex: 1 }}>{i.text}</span>
            <button className="btn sm ghost danger" aria-label="Remove" onClick={() => updateEpisode(episode.id, { checklist: items.filter((x) => x.id !== i.id) })}>✕</button>
          </div>
        ))}
        <div className="row" style={{ marginTop: 12 }}>
          <input
            type="text"
            placeholder="Add a step for this episode"
            value={newItem}
            onChange={(e) => setNewItem(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newItem.trim()) {
                updateEpisode(episode.id, { checklist: [...items, { id: uid(), text: newItem.trim(), done: false }] });
                setNewItem('');
              }
            }}
            style={{ flex: 1 }}
          />
        </div>
      </div></fieldset>

      <div className="card stack">
        <h2>Google Drive</h2>
        <p className="muted small">
          Saves this episode into your own Drive: Poditor Studio / {show.name} / {episode.airDate ? `${episode.airDate} ` : ''}
          {episode.ai.chosenTitle || episode.workingTitle}: the transcript as TXT and SRT, and a show notes Google Doc with the
          titles, summary, description, chapters, keywords, plan and film details.
        </p>
        <div className="row">
          <button className="btn primary" onClick={sync} disabled={busy || !isSignedIn()}>
            {busy ? 'Saving…' : drive.folderId ? 'Update in Drive' : 'Save to Drive'}
          </button>
          {drive.folderId && <a href={folderUrl(drive.folderId)} target="_blank" rel="noreferrer noopener">Open folder</a>}
          {drive.docId && <a href={docUrl(drive.docId)} target="_blank" rel="noreferrer noopener">Open show notes</a>}
        </div>
        {!isSignedIn() && <p className="notice small">Sign in with Google to save to Drive.</p>}
        <ErrorNote error={error} />
      </div>
    </div>
    </div>
  );
}
