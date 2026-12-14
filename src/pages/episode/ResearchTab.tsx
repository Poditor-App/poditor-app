import { useState } from 'react';
import type { Episode } from '../../lib/types.ts';
import { updateEpisode } from '../../lib/store.ts';
import { uid } from '../../lib/util.ts';

export default function ResearchTab({ episode }: { episode: Episode }) {
  const [url, setUrl] = useState('');
  const [note, setNote] = useState('');
  const add = () => {
    if (!url.trim()) return;
    updateEpisode(episode.id, { research: [...episode.research, { id: uid(), url: url.trim(), note: note.trim() }] });
    setUrl('');
    setNote('');
  };
  const safeHref = (u: string) => (/^https?:\/\//i.test(u) ? u : `https://${u}`);
  return (
    <div className="card">
      <div className="card-header"><h2>Research links</h2></div>
      <div className="row" style={{ marginBottom: 14 }}>
        <input type="url" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} style={{ flex: 2, minWidth: 220 }} />
        <input type="text" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} style={{ flex: 2, minWidth: 180 }} />
        <button className="btn" onClick={add}>Add link</button>
      </div>
      {episode.research.length === 0 ? (
        <p className="muted">No links yet.</p>
      ) : (
        <table>
          <tbody>
            {episode.research.map((r) => (
              <tr key={r.id}>
                <td style={{ wordBreak: 'break-all' }}><a href={safeHref(r.url)} target="_blank" rel="noreferrer noopener">{r.url}</a></td>
                <td className="muted">{r.note}</td>
                <td style={{ width: 40 }}>
                  <button className="btn sm ghost danger" aria-label="Remove" onClick={() => updateEpisode(episode.id, { research: episode.research.filter((x) => x.id !== r.id) })}>✕</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
