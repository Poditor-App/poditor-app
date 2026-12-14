import type { Episode, Segment } from '../../lib/types.ts';
import { updateEpisode } from '../../lib/store.ts';
import { uid } from '../../lib/util.ts';

export default function RundownTab({ episode }: { episode: Episode }) {
  const segments = episode.rundown;
  const save = (next: Segment[]) => updateEpisode(episode.id, { rundown: next });
  const patch = (id: string, p: Partial<Segment>) => save(segments.map((s) => (s.id === id ? { ...s, ...p } : s)));
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= segments.length) return;
    const next = [...segments];
    [next[i], next[j]] = [next[j], next[i]];
    save(next);
  };
  const total = segments.reduce((n, s) => n + (s.minutes || 0), 0);
  let clock = 0;

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h2>Rundown</h2>
          <p className="small muted">{segments.length} segments · {total} minutes planned</p>
        </div>
        <button className="btn" onClick={() => save([...segments, { id: uid(), title: '', minutes: 10, points: '' }])}>
          Add segment
        </button>
      </div>
      {segments.length === 0 && <p className="muted">Add segments with a length and talking points.</p>}
      {segments.map((s, i) => {
        const startsAt = clock;
        clock += s.minutes || 0;
        return (
          <div key={s.id} className="segment">
            <div className="num">{i + 1}</div>
            <div className="stack" style={{ gap: 6 }}>
              <input type="text" placeholder="Segment title" value={s.title} onChange={(e) => patch(s.id, { title: e.target.value })} />
              <textarea rows={2} placeholder="Talking points" value={s.points} onChange={(e) => patch(s.id, { points: e.target.value })} style={{ minHeight: 56 }} />
            </div>
            <div className="stack" style={{ gap: 4 }}>
              <input type="number" min={0} value={s.minutes} onChange={(e) => patch(s.id, { minutes: Number(e.target.value) || 0 })} aria-label="Minutes" />
              <span className="small muted">min · starts {startsAt}m</span>
            </div>
            <div className="stack" style={{ gap: 4 }}>
              <button className="btn sm ghost" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up">↑</button>
              <button className="btn sm ghost" onClick={() => move(i, 1)} disabled={i === segments.length - 1} aria-label="Move down">↓</button>
              <button className="btn sm ghost danger" onClick={() => save(segments.filter((x) => x.id !== s.id))} aria-label="Remove">✕</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
