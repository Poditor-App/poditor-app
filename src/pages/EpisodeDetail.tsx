import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { deleteEpisode, updateEpisode, useEpisode, useShow } from '../lib/store.ts';
import { ALL_STATUSES, type EpisodeStatus } from '../lib/types.ts';
import { StatusBadge } from '../components/bits.tsx';
import { useRole } from '../lib/team.ts';
import { canDeleteEpisode, tabAccess, TALENT_STATUSES, type EpisodeTab } from '../lib/permissions.ts';
import { Approvals, EditedBy, LockedNote } from '../components/TeamBits.tsx';
import PlanTab from './episode/PlanTab.tsx';
import RundownTab from './episode/RundownTab.tsx';
import ResearchTab from './episode/ResearchTab.tsx';
import FilmsTab from './episode/FilmsTab.tsx';
import TranscriptTab from './episode/TranscriptTab.tsx';
import WritingTab from './episode/WritingTab.tsx';
import PublishTab from './episode/PublishTab.tsx';

type Tab = EpisodeTab;

/** Which part of the episode each tab edits, for "Edited by". */
const TAB_SECTION: Record<Tab, string> = {
  plan: 'plan',
  rundown: 'rundown',
  research: 'research',
  films: 'films',
  transcript: 'transcript',
  writing: 'producer',
  publish: 'publish',
};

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
  const role = useRole(episode?.showId);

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
  ].filter((t) => tabAccess(role, t.id as Tab) !== 'hidden') as { id: Tab; label: string; group: 'pre' | 'post' }[];
  const current: Tab = tabs.some((t) => t.id === tab) ? tab : 'plan';
  const access = tabAccess(role, current);
  const statusOptions = role === 'producer' ? ALL_STATUSES : ALL_STATUSES.filter((s) => TALENT_STATUSES.includes(s));
  const canSetStatus = role === 'producer' || (role === 'talent' && TALENT_STATUSES.includes(episode.status));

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
          {canSetStatus && (
            <select
              value={episode.status}
              onChange={(e) => updateEpisode(episode.id, { status: e.target.value as EpisodeStatus })}
              style={{ width: 150 }}
              aria-label="Status"
            >
              {statusOptions.map((s) => <option key={s}>{s}</option>)}
            </select>
          )}
        </div>
      </div>

      <Approvals episode={episode} role={role} />

      <div className="tabs" role="tablist">
        {GROUPS.filter((g) => tabs.some((t) => t.group === g.id)).map((g) => (
          <div key={g.id} className="tab-group" role="presentation">
            <span className="tab-group-label" aria-hidden="true">{g.label}</span>
            <div className="tab-group-tabs" role="presentation">
              {tabs
                .filter((t) => t.group === g.id)
                .map((t) => (
                  <button
                    key={t.id}
                    role="tab"
                    aria-selected={current === t.id}
                    className={`tab${current === t.id ? ' active' : ''}`}
                    onClick={() => setTab(t.id)}
                  >
                    {t.label}
                  </button>
                ))}
            </div>
          </div>
        ))}
      </div>

      <EditedBy edit={episode.edits?.[TAB_SECTION[current]]} />
      {access === 'view' && current !== 'publish' && <LockedNote />}
      {/* A disabled fieldset locks every field and button in a tab this role can only view. */}
      <fieldset className="tab-panel" disabled={access === 'view' && current !== 'publish'}>
        {current === 'plan' && <PlanTab episode={episode} />}
        {current === 'rundown' && <RundownTab episode={episode} />}
        {current === 'research' && <ResearchTab episode={episode} />}
        {current === 'films' && <FilmsTab episode={episode} show={show} />}
        {current === 'transcript' && <TranscriptTab episode={episode} show={show} />}
        {current === 'writing' && <WritingTab episode={episode} show={show} />}
        {current === 'publish' && <PublishTab episode={episode} show={show} readOnly={access === 'view'} />}
      </fieldset>

      {canDeleteEpisode(role) && <div className="row" style={{ marginTop: 28 }}>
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
      </div>}
    </>
  );
}
