import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { createEpisode, useData } from '../lib/store.ts';
import { roleFor, useRole } from '../lib/team.ts';
import { canCreateEpisode } from '../lib/permissions.ts';
import { ALL_STATUSES, POST_STATUSES, PRE_STATUSES } from '../lib/types.ts';
import { StatusBadge, formatDate } from '../components/bits.tsx';

type Stage = 'all' | 'pre' | 'post';

export default function Episodes() {
  const data = useData();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const showId = params.get('show') ?? 'all';
  const setShowId = (id: string) => setParams(id === 'all' ? {} : { show: id });
  const [stage, setStage] = useState<Stage>('all');
  const [query, setQuery] = useState('');

  const showName = (id: string) => data.shows.find((s) => s.id === id)?.name ?? '';
  const q = query.trim().toLowerCase();
  const rows = data.episodes
    .filter((e) => showId === 'all' || e.showId === showId)
    .filter((e) => stage === 'all' || (stage === 'pre' ? PRE_STATUSES : POST_STATUSES).includes(e.status))
    .filter((e) => !q || `${e.workingTitle} ${e.ai.chosenTitle} ${e.topic} ${e.guests}`.toLowerCase().includes(q))
    .sort((a, b) => (b.airDate || b.createdAt).localeCompare(a.airDate || a.createdAt));

  useRole(showId); // re-render when roles load
  const targetShow =
    showId !== 'all'
      ? canCreateEpisode(roleFor(showId)) ? showId : undefined
      : data.shows.find((s) => canCreateEpisode(roleFor(s.id)))?.id;

  return (
    <>
      <div className="page-header">
        <div>
          <h1>{showId !== 'all' && showName(showId) ? `${showName(showId)} episodes` : 'Episodes'}</h1>
          <p className="sub muted">{ALL_STATUSES.join(' → ')}</p>
        </div>
        {targetShow && (
          <button className="btn primary" onClick={() => navigate(`/episodes/${createEpisode(targetShow).id}`)}>
            New episode
          </button>
        )}
      </div>
      <div className="row" style={{ marginBottom: 14 }}>
        <select value={showId} onChange={(e) => setShowId(e.target.value)} style={{ width: 200 }}>
          <option value="all">All shows</option>
          {data.shows.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <select value={stage} onChange={(e) => setStage(e.target.value as Stage)} style={{ width: 180 }}>
          <option value="all">All stages</option>
          <option value="pre">Pre-production</option>
          <option value="post">Post-production</option>
        </select>
        <input type="text" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} style={{ maxWidth: 260 }} />
      </div>
      {data.shows.length === 0 ? (
        <div className="card empty"><h3>Add a show first</h3><p>Episodes belong to a show.</p></div>
      ) : rows.length === 0 ? (
        <div className="card empty"><h3>No episodes here</h3><p>Start one with New episode.</p></div>
      ) : (
        <div className="card table-wrap" style={{ padding: 0 }}>
          <table>
            <thead>
              <tr><th>Episode</th><th>Show</th><th>Air date</th><th>Status</th><th>Checklist</th></tr>
            </thead>
            <tbody>
              {rows.map((e) => {
                const done = e.checklist.filter((c) => c.done).length;
                return (
                  <tr key={e.id} className="clickable" onClick={() => navigate(`/episodes/${e.id}`)}>
                    <td style={{ fontWeight: 550 }}>{e.ai.chosenTitle || e.workingTitle}</td>
                    <td className="muted">{showName(e.showId)}</td>
                    <td>{formatDate(e.airDate)}</td>
                    <td><StatusBadge status={e.status} /></td>
                    <td className="muted">{e.checklist.length ? `${done}/${e.checklist.length}` : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
