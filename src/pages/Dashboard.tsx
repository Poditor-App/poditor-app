import { Link, useNavigate } from 'react-router-dom';
import { createEpisode, useData } from '../lib/store.ts';
import { POST_STATUSES, PRE_STATUSES } from '../lib/types.ts';
import { StatusBadge, formatDate } from '../components/bits.tsx';
import { PendingInvites } from '../components/Invites.tsx';
import { roleFor, useInvites } from '../lib/team.ts';
import { canCreateEpisode } from '../lib/permissions.ts';

export default function Dashboard() {
  const data = useData();
  const navigate = useNavigate();
  const showName = (id: string) => data.shows.find((s) => s.id === id)?.name ?? '';
  const pre = data.episodes.filter((e) => PRE_STATUSES.includes(e.status));
  const post = data.episodes.filter((e) => POST_STATUSES.includes(e.status) && e.status !== 'Published');
  const published = data.episodes.filter((e) => e.status === 'Published');
  const upcoming = [...pre].sort((a, b) => (a.airDate || '9999').localeCompare(b.airDate || '9999')).slice(0, 6);
  const finishing = [...post].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 6);
  useInvites(); // re-render when roles or invites load
  const newEpisodeShow = data.shows.find((s) => canCreateEpisode(roleFor(s.id)));

  if (data.shows.length === 0) {
    return (
      <>
      <PendingInvites />
      <div className="card empty">
        <h3>Add your first show</h3>
        <p>Each show links to its YouTube channel and has its own style for titles and descriptions.</p>
        <div className="row" style={{ justifyContent: 'center', marginTop: 16 }}>
          <button
            className="btn primary"
            onClick={() => navigate('/shows?new=1')}
          >
            Add a show
          </button>
        </div>
      </div>
      </>
    );
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Dashboard</h1>
          <p className="sub muted">What's coming up and what still needs finishing.</p>
        </div>
        {newEpisodeShow && (
          <button className="btn primary" onClick={() => navigate(`/episodes/${createEpisode(newEpisodeShow.id).id}`)}>
            New episode
          </button>
        )}
      </div>
      <PendingInvites />
      <div className="grid grid-3" style={{ marginBottom: 16 }}>
        <div className="card stat"><div className="muted">In pre-production</div><div className="value">{pre.length}</div></div>
        <div className="card stat"><div className="muted">In post-production</div><div className="value">{post.length}</div></div>
        <div className="card stat"><div className="muted">Published</div><div className="value">{published.length}</div></div>
      </div>
      <div className="grid grid-2">
        <EpisodeCard title="Coming up" empty="No planned episodes." episodes={upcoming} showName={showName} dateField="airDate" />
        <EpisodeCard title="Needs finishing" empty="Nothing waiting on post-production." episodes={finishing} showName={showName} dateField="updatedAt" />
      </div>
    </>
  );
}

function EpisodeCard(props: {
  title: string;
  empty: string;
  episodes: ReturnType<typeof useData>['episodes'];
  showName: (id: string) => string;
  dateField: 'airDate' | 'updatedAt';
}) {
  return (
    <div className="card">
      <div className="card-header">
        <h2>{props.title}</h2>
        <Link to="/episodes" className="small">All episodes</Link>
      </div>
      {props.episodes.length === 0 ? (
        <p className="muted">{props.empty}</p>
      ) : (
        <div className="stack">
          {props.episodes.map((e) => (
            <Link key={e.id} to={`/episodes/${e.id}`} className="row" style={{ color: 'inherit' }}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontWeight: 550 }}>{e.ai.chosenTitle || e.workingTitle}</div>
                <div className="small muted">
                  {props.showName(e.showId)}
                  {e[props.dateField] ? ` · ${formatDate(e[props.dateField])}` : ''}
                </div>
              </div>
              <StatusBadge status={e.status} />
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
