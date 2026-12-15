import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { deleteEpisode, updateEpisode, useEpisode, useShow } from '../lib/store.ts';
import { ALL_STATUSES, type EpisodeStatus } from '../lib/types.ts';
import { StatusBadge } from '../components/bits.tsx';
import PlanTab from './episode/PlanTab.tsx';
import RundownTab from './episode/RundownTab.tsx';
import ResearchTab from './episode/ResearchTab.tsx';
import FilmsTab from './episode/FilmsTab.tsx';
import TranscriptTab from './episode/TranscriptTab.tsx';
import WritingTab from './episode/WritingTab.tsx';
import PublishTab from './episode/PublishTab.tsx';

type Tab = 'plan' | 'rundown' | 'research' | 'films' | 'transcript' | 'writing' | 'publish';

const GROUPS = [
  { id: 'pre', label: 'Pre-production' },
  { id: 'post', label: 'Post-production' },
] as const;

export default function EpisodeDetail() {
  const { episodeId } = useParams();
  const episode = useEpisode(episodeId);
  const show = useShow(episode?.showId);
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>('plan');

  if (!episode || !show) {
    return <div className="card empty"><h3>Episode not found</h3><Link to="/episodes">Back to episodes</Link></div>;
  }

  const tabs: { id: Tab; label: string; group: 'pre' | 'post' }[] = [
    { id: 'plan', label: 'Plan', group: 'pre' },
    { id: 'rundown', label: 'Rundown', group: 'pre' },
    { id: 'research', label: 'Research', group: 'pre' },
    { id: 'films', label: 'Films', group: 'pre' },
    { id: 'transcript', label: 'Replay & transcript', group: 'post' },
    { id: 'writing', label: 'Digital Producer', group: 'post' },
    { id: 'publish', label: 'Publish', group: 'post' },
  ];

  return (
    <>
      <div className="page-header">
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="small muted">
            <Link to={`/shows/${show.id}`}>{show.name}</Link>
          </div>
          <h1 style={{ marginTop: 4 }}>{episode.ai.chosenTitle || episode.workingTitle}</h1>
        </div>
        <div className="row">
          <StatusBadge status={episode.status} />
          <select
            value={episode.status}
            onChange={(e) => updateEpisode(episode.id, { status: e.target.value as EpisodeStatus })}
            style={{ width: 150 }}
            aria-label="Status"
          >
            {ALL_STATUSES.map((s) => <option key={s}>{s}</option>)}
          </select>
        </div>
      </div>

      <div className="tabs" role="tablist">
        {GROUPS.map((g) => (
          <div key={g.id} className="tab-group" role="presentation">
            <span className="tab-group-label" aria-hidden="true">{g.label}</span>
            <div className="tab-group-tabs" role="presentation">
              {tabs
                .filter((t) => t.group === g.id)
                .map((t) => (
                  <button
                    key={t.id}
                    role="tab"
                    aria-selected={tab === t.id}
                    className={`tab${tab === t.id ? ' active' : ''}`}
                    onClick={() => setTab(t.id)}
                  >
                    {t.label}
                  </button>
                ))}
            </div>
          </div>
        ))}
      </div>

      {tab === 'plan' && <PlanTab episode={episode} />}
      {tab === 'rundown' && <RundownTab episode={episode} />}
      {tab === 'research' && <ResearchTab episode={episode} />}
      {tab === 'films' && <FilmsTab episode={episode} show={show} />}
      {tab === 'transcript' && <TranscriptTab episode={episode} show={show} />}
      {tab === 'writing' && <WritingTab episode={episode} show={show} />}
      {tab === 'publish' && <PublishTab episode={episode} show={show} />}

      <div className="row" style={{ marginTop: 28 }}>
        <span className="spacer" />
        <button
          className="btn danger"
          onClick={() => {
            if (confirm('Delete this episode from Poditor? It is removed now and erased for good after 7 days. Files already in Drive stay there.')) {
              deleteEpisode(episode.id);
              navigate('/episodes');
            }
          }}
        >
          Delete episode
        </button>
      </div>
    </>
  );
}
