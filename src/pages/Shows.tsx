import { useNavigate } from 'react-router-dom';
import { createShow, useData } from '../lib/store.ts';

export default function Shows() {
  const data = useData();
  const navigate = useNavigate();
  return (
    <>
      <div className="page-header">
        <div>
          <h1>Shows</h1>
          <p className="sub muted">Each show has its own YouTube source, writing style and publish checklist.</p>
        </div>
        <button className="btn primary" onClick={() => navigate(`/shows/${createShow('New show').id}`)}>
          Add a show
        </button>
      </div>
      {data.shows.length === 0 ? (
        <div className="card empty">
          <h3>No shows yet</h3>
          <p>Add Popcorn Tribunal, Lock Stock &amp; Talk, or any other show you make.</p>
        </div>
      ) : (
        <div className="card table-wrap" style={{ padding: 0 }}>
          <table>
            <thead>
              <tr><th>Show</th><th>YouTube</th><th>Style examples</th><th>Film lookup</th><th>Episodes</th></tr>
            </thead>
            <tbody>
              {data.shows.map((s) => (
                <tr key={s.id} className="clickable" onClick={() => navigate(`/shows/${s.id}`)}>
                  <td style={{ fontWeight: 550 }}>{s.name}</td>
                  <td className="muted">{s.youtubeSource || 'Not linked'}</td>
                  <td>{s.exampleTitles.length} titles</td>
                  <td>{s.filmLookup ? <span className="badge accent">On</span> : <span className="badge">Off</span>}</td>
                  <td>{data.episodes.filter((e) => e.showId === s.id).length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
