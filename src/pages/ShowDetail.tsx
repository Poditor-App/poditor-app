import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { createEpisode, deleteShow, updateShow, useData, useShow } from '../lib/store.ts';
import { getSourceName } from '../lib/youtube.ts';
import { hasYouTube, isSignedIn } from '../lib/google.ts';
import { ErrorNote, StatusBadge, formatDate } from '../components/bits.tsx';
import type { ShowProfile } from '../lib/types.ts';
import { refreshFeed } from '../lib/rss.ts';
import { refreshFromServer, useSyncStatus } from '../lib/sync.ts';
import FeedHeader from '../components/FeedHeader.tsx';
import { InviteDialog, TeamCard } from '../components/Team.tsx';
import { useRole } from '../lib/team.ts';
import { canCreateEpisode, canEditShow, canManageTeam } from '../lib/permissions.ts';
import { getAccountEmail } from '../lib/google.ts';
import { removeMember } from '../lib/cloud.ts';

export default function ShowDetail() {
  const { showId } = useParams();
  const show = useShow(showId);
  const data = useData();
  const navigate = useNavigate();
  const [lookingUp, setLookingUp] = useState(false);
  const [error, setError] = useState('');
  const [feedBusy, setFeedBusy] = useState(false);
  const [feedError, setFeedError] = useState('');
  const [feedNote, setFeedNote] = useState('');
  const sync = useSyncStatus();
  const role = useRole(showId);
  const editable = canEditShow(role);
  const teams = sync.mode === 'cloud';
  const [inviteOpen, setInviteOpen] = useState(false);
  const [teamKey, setTeamKey] = useState(0);

  async function checkFeed() {
    if (!show) return;
    setFeedBusy(true);
    setFeedError('');
    setFeedNote('');
    try {
      const marked = await refreshFeed(show);
      if (marked) setFeedNote(`Marked ${marked} episode${marked === 1 ? '' : 's'} as Published because they're in the feed.`);
    } catch (e) {
      setFeedError((e as Error).message);
    } finally {
      setFeedBusy(false);
    }
  }

  // Check the feed when the page opens, at most once an hour.
  const stale = !!show?.rssUrl && (!show.feed || Date.now() - new Date(show.feed.fetchedAt).getTime() > 60 * 60 * 1000);
  useEffect(() => {
    // Only producers save the show, so only they refresh it automatically.
    if (stale && sync.mode === 'cloud' && isSignedIn() && editable) void checkFeed();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show?.id, sync.mode]);

  if (!show) return <div className="card empty"><h3>Show not found</h3><Link to="/shows">Back to shows</Link></div>;
  const episodes = data.episodes
    .filter((e) => e.showId === show.id)
    .sort((a, b) => (b.airDate || b.createdAt).localeCompare(a.airDate || a.createdAt));
  const setProfile = (patch: Partial<ShowProfile>) => updateShow(show.id, { profile: { ...show.profile, ...patch } });

  const id = show.id;
  async function fillChannelName() {
    setError('');
    setLookingUp(true);
    try {
      updateShow(id, { name: await getSourceName(show!.youtubeSource) });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLookingUp(false);
    }
  }

  // Fill in a blank or placeholder name from the channel, but only when that
  // won't open a Google window the user didn't ask for.
  function autoName() {
    const unnamed = !show!.name.trim() || show!.name.trim() === 'New show';
    if (unnamed && show!.youtubeSource.trim() && hasYouTube()) {
      getSourceName(show!.youtubeSource)
        .then((name) => updateShow(id, { name }))
        .catch(() => undefined);
    }
  }

  return (
    <>
      <div className="page-header">
        <div style={{ flex: 1 }}>
          <h1>{show.name.trim() || 'Untitled show'}</h1>
          <p className="sub muted">{episodes.length} episodes</p>
        </div>
        <div className="row">
          {teams && canManageTeam(role) && (
            <button className="btn" onClick={() => setInviteOpen(true)}>
              Invite team
            </button>
          )}
          {canCreateEpisode(role) && (
            <button className="btn primary" onClick={() => navigate(`/episodes/${createEpisode(show.id).id}`)}>
              New episode
            </button>
          )}
        </div>
      </div>

      {teams && canManageTeam(role) && (
        <InviteDialog
          show={show}
          episodes={episodes}
          open={inviteOpen}
          onClose={(changed) => {
            setInviteOpen(false);
            if (changed) setTeamKey((k) => k + 1);
          }}
        />
      )}

      <FeedHeader show={show} busy={feedBusy} onRefresh={editable ? checkFeed : undefined} />
      {feedNote && <p className="notice" style={{ marginBottom: 16 }}>{feedNote}</p>}

      {role === 'guest' ? (
        <GuestEpisodes episodes={episodes} />
      ) : (
      <>
      {!editable && <p className="notice small" style={{ marginBottom: 16 }}>You can view this show's settings. Ask a producer to make changes.</p>}
      <fieldset className="locked" disabled={!editable}>
      <div className="grid grid-2">
        <div className="card stack">
          <h2>Show</h2>
          <label className="field">
            Show name
            <input
              type="text"
              placeholder="e.g. Popcorn Tribunal"
              value={show.name}
              onChange={(e) => updateShow(show.id, { name: e.target.value })}
            />
          </label>
          <label className="field">
            YouTube channel or playlist
            <input
              type="text"
              placeholder="youtube.com/@yourshow or a playlist link"
              value={show.youtubeSource}
              onChange={(e) => updateShow(show.id, { youtubeSource: e.target.value, youtubePlaylistId: undefined })}
              onBlur={autoName}
            />
            <span className="hint">Used to list the show's stream replays when you request a transcript. Read only.</span>
          </label>
          <label className="field">
            Podcast RSS feed
            <input
              type="url"
              placeholder="https://anchor.fm/s/…/podcast/rss"
              value={show.rssUrl ?? ''}
              onChange={(e) => updateShow(show.id, { rssUrl: e.target.value })}
            />
            <span className="hint">
              Fills in the show header and marks episodes Published once they're in the feed. In Spotify for Creators it's under
              Settings &gt; Distribution.
            </span>
          </label>
          <div className="row">
            <button className="btn" disabled={!show.rssUrl?.trim() || feedBusy || !isSignedIn()} onClick={checkFeed}>
              {feedBusy ? 'Loading feed…' : show.feed ? 'Reload feed' : 'Load feed'}
            </button>
            {!isSignedIn() && <span className="small muted">Sign in with Google to load the feed.</span>}
          </div>
          <ErrorNote error={feedError} />
          <div className="row">
            <button className="btn" disabled={!show.youtubeSource.trim() || lookingUp || !isSignedIn()} onClick={fillChannelName}>
              {lookingUp ? 'Looking up…' : 'Use channel name'}
            </button>
            {!isSignedIn() && <span className="small muted">Sign in with Google to look up the channel.</span>}
          </div>
          <ErrorNote error={error} />
        </div>

        <div className="card stack">
          <h2>Writing profile</h2>
          <label className="field">
            Tone
            <textarea rows={2} value={show.profile.tone} onChange={(e) => setProfile({ tone: e.target.value })} />
          </label>
          <label className="field">
            Title format
            <input
              type="text"
              placeholder="e.g. Film Title (Year) | Popcorn Tribunal"
              value={show.profile.titleFormat}
              onChange={(e) => setProfile({ titleFormat: e.target.value })}
            />
          </label>
          <label className="field">
            Words to avoid
            <input
              type="text"
              placeholder="comma separated"
              value={show.profile.avoidWords}
              onChange={(e) => setProfile({ avoidWords: e.target.value })}
            />
          </label>
          <div className="grid grid-3">
            <label className="field">
              Title max
              <input type="number" min={20} value={show.profile.titleMaxChars} onChange={(e) => setProfile({ titleMaxChars: Number(e.target.value) || 70 })} />
            </label>
            <label className="field">
              Summary max
              <input type="number" min={100} max={4000} value={show.profile.summaryMaxChars} onChange={(e) => setProfile({ summaryMaxChars: Number(e.target.value) || 600 })} />
            </label>
            <label className="field">
              Description max
              <input type="number" min={200} max={5000} value={show.profile.descriptionMaxChars} onChange={(e) => setProfile({ descriptionMaxChars: Number(e.target.value) || 1500 })} />
            </label>
          </div>
          <label className="checkbox">
            <input type="checkbox" checked={show.filmLookup} onChange={(e) => updateShow(show.id, { filmLookup: e.target.checked })} />
            Film lookup (TMDB) for this show
          </label>
        </div>
      </div>
      </fieldset>

      {teams && (
        <div style={{ marginTop: 16 }}>
          <TeamCard
            show={show}
            episodes={episodes}
            canManage={canManageTeam(role)}
            reloadKey={teamKey}
            onLeft={() => {
              void refreshFromServer();
              navigate('/shows');
            }}
          />
        </div>
      )}

      <div className="grid grid-2" style={{ marginTop: 16 }}>
        <fieldset className="locked" disabled={!editable}><div className="card stack">
          <h2>Publish checklist</h2>
          <label className="field">
            <span className="hint">One step per line. New episodes start with this list.</span>
            <textarea
              rows={7}
              value={show.checklistTemplate.join('\n')}
              onChange={(e) => updateShow(show.id, { checklistTemplate: e.target.value.split('\n') })}
              onBlur={(e) => updateShow(show.id, { checklistTemplate: e.target.value.split('\n').map((t) => t.trim()).filter(Boolean) })}
            />
          </label>
        </div></fieldset>
        <div className="card">
          <div className="card-header"><h2>Episodes</h2></div>
          {episodes.length === 0 ? (
            <p className="muted">No episodes yet.</p>
          ) : (
            <div className="stack">
              {episodes.slice(0, 8).map((e) => (
                <Link key={e.id} to={`/episodes/${e.id}`} className="row" style={{ color: 'inherit' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 550 }}>{e.ai.chosenTitle || e.workingTitle}</div>
                    <div className="small muted">{formatDate(e.airDate) || 'No air date'}</div>
                  </div>
                  <StatusBadge status={e.status} />
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      </>
      )}

      <div className="row" style={{ marginTop: 24 }}>
        <span className="spacer" />
        {role === 'guest' && (
          <button
            className="btn danger"
            onClick={() => {
              if (confirm(`Leave ${show.name}? You'll lose access to it.`)) {
                void removeMember(show.id, getAccountEmail()).then(() => {
                  void refreshFromServer();
                  navigate('/shows');
                });
              }
            }}
          >
            Leave show
          </button>
        )}
        {editable && <button
          className="btn danger"
          onClick={() => {
            if (confirm(`Delete ${show.name} and its ${episodes.length} episodes from Poditor? They are removed now and erased for good after 7 days. Files already in Drive stay there.`)) {
              deleteShow(show.id);
              navigate('/shows');
            }
          }}
        >
          Delete show
        </button>}
      </div>
    </>
  );
}

function GuestEpisodes({ episodes }: { episodes: ReturnType<typeof useData>['episodes'] }) {
  return (
    <div className="card">
      <div className="card-header"><h2>Your episodes</h2></div>
      <p className="small muted" style={{ marginBottom: 12 }}>You're a guest on this show. Open an episode to see its plan and rundown, and approve them.</p>
      <div className="stack">
        {episodes.map((e) => (
          <Link key={e.id} to={`/episodes/${e.id}`} className="row" style={{ color: 'inherit' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 550 }}>{e.workingTitle}</div>
              <div className="small muted">{formatDate(e.airDate) || 'No air date'}</div>
            </div>
            <StatusBadge status={e.status} />
          </Link>
        ))}
      </div>
    </div>
  );
}
