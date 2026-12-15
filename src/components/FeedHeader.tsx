import type { Show } from '../lib/types.ts';
import { formatDate } from './bits.tsx';

/** The top of a show's page: what the podcast's RSS feed says about it. */
export default function FeedHeader({ show, busy, onRefresh }: { show: Show; busy: boolean; onRefresh?: () => void }) {
  const f = show.feed;
  if (!f) return null;
  return (
    <div className="card feed-header">
      {f.image ? <img className="feed-cover" src={f.image} alt={`${f.title} cover art`} /> : <div className="feed-cover" />}
      <div className="feed-body">
        <h2 className="feed-title">{f.title || show.name}</h2>
        {f.author && <p className="feed-author">{f.author}</p>}
        <div className="row feed-meta">
          {f.categories.slice(0, 3).map((c) => (
            <span key={c} className="badge">{c}</span>
          ))}
          {f.explicit && <span className="badge">Explicit</span>}
          <span className="small muted">{f.episodeCount} episodes</span>
        </div>
        {f.description && <p className="feed-description muted">{f.description}</p>}
        {f.latest && (
          <p className="small">
            <span className="muted">Latest: </span>
            {f.latest.link ? (
              <a href={f.latest.link} target="_blank" rel="noreferrer">{f.latest.title}</a>
            ) : (
              f.latest.title
            )}
            {f.latest.pubDate && <span className="muted">, {formatDate(f.latest.pubDate)}</span>}
          </p>
        )}
        <div className="row small">
          {f.link && (
            <a href={f.link} target="_blank" rel="noreferrer">Show website</a>
          )}
          <span className="muted">From the RSS feed, checked {formatDate(f.fetchedAt)}</span>
          {onRefresh && <button className="btn sm ghost" onClick={onRefresh} disabled={busy}>{busy ? 'Checking…' : 'Check now'}</button>}
        </div>
      </div>
    </div>
  );
}
