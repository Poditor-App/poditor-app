import { useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import type { Show } from '../lib/types.ts';
import { connectYouTube, signIn, signOut, useAuth } from '../lib/google.ts';
import LegalLinks from './LegalLinks.tsx';
import { useData } from '../lib/store.ts';
import { useSyncStatus } from '../lib/sync.ts';

function SyncLabel() {
  const s = useSyncStatus();
  const where = s.mode === 'cloud' ? 'Poditor' : 'Drive';
  const text: Record<string, string> = {
    off: 'Saved on this device only',
    loading: s.mode ? `Loading from ${where}…` : 'Loading…',
    saving: `Saving to ${where}…`,
    saved: `Saved to ${where}`,
    error: s.mode === 'cloud' ? 'Not saved yet, retrying' : 'Drive sync failed',
  };
  return (
    <span className="small muted" title={s.message}>
      {text[s.state]}
    </span>
  );
}

export default function Layout({ children, onExitLocal }: { children: ReactNode; onExitLocal: () => void }) {
  const auth = useAuth();
  const data = useData();
  const location = useLocation();
  const cls = ({ isActive }: { isActive: boolean }) => `nav-link${isActive ? ' active' : ''}`;
  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <img src="/favicon.svg" alt="" />
          Poditor Studio
        </div>
        <NavLink to="/" end className={cls}>Dashboard</NavLink>
        <NavLink to="/shows" end className={cls}>Shows</NavLink>
        <div className="nav-tree">
          {data.shows.map((s) => (
            <ShowNav key={s.id} show={s} />
          ))}
          {data.shows.length > 0 && (
            <NavLink to="/episodes" end className={({ isActive }) => `nav-link sub${isActive && !location.search ? ' active' : ''}`}>
              All episodes
            </NavLink>
          )}
        </div>
        <div className="nav-section">App</div>
        <NavLink to="/settings" className={cls}>Settings</NavLink>
        <div className="sidebar-footer">
          {auth.user ? (
            <>
              <div className="user-row">
                {auth.user.picture && <img src={auth.user.picture} alt="" referrerPolicy="no-referrer" />}
                <span>{auth.user.name}</span>
              </div>
              {auth.user.name !== auth.user.email && (
                <span className="small muted truncate" title={auth.user.email}>{auth.user.email}</span>
              )}
              <SyncLabel />
              <div className="row small" style={{ gap: 6, justifyContent: 'space-between', flexWrap: 'nowrap' }}>
                <span
                  className="truncate muted"
                  title={auth.youtube.token ? 'Connected YouTube channel' : auth.youtube.channel ? 'Reconnects on your next YouTube action' : undefined}
                >
                  {auth.youtube.channel || auth.youtube.token ? `YouTube: ${auth.youtube.channel ?? 'connected'}` : 'YouTube not connected'}
                </span>
                <button className="btn sm ghost" style={{ padding: '2px 6px' }} onClick={() => connectYouTube().catch(() => undefined)}>
                  {auth.youtube.token || auth.youtube.channel ? 'Change' : 'Connect'}
                </button>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <button className="btn sm" style={{ flex: 1 }} onClick={() => signIn().catch(() => undefined)}>Switch account</button>
                <button className="btn sm" style={{ flex: 1 }} onClick={signOut}>Sign out</button>
              </div>
              <LegalLinks />
            </>
          ) : (
            <>
              <SyncLabel />
              <button className="btn sm primary" onClick={() => signIn().catch((e) => alert(e.message))}>
                Sign in with Google
              </button>
              <button className="btn sm ghost" onClick={onExitLocal}>Back to sign-in page</button>
              <LegalLinks />
            </>
          )}
        </div>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}

const RECENT = 6;

function ShowNav({ show }: { show: Show }) {
  const data = useData();
  const location = useLocation();
  const episodes = data.episodes
    .filter((e) => e.showId === show.id)
    .sort((a, b) => (b.airDate || b.createdAt).localeCompare(a.airDate || a.createdAt));
  const params = new URLSearchParams(location.search);
  const inThisShow =
    location.pathname === `/shows/${show.id}` ||
    (location.pathname === '/episodes' && params.get('show') === show.id) ||
    episodes.some((e) => location.pathname === `/episodes/${e.id}`);
  const [open, setOpen] = useState<boolean | null>(null);
  const expanded = open ?? inThisShow;
  const cls = ({ isActive }: { isActive: boolean }) => `nav-link sub${isActive ? ' active' : ''}`;
  // Show the most recent episodes, plus the open one if it is older.
  const visible = episodes.slice(0, RECENT);
  const current = episodes.find((e) => location.pathname === `/episodes/${e.id}`);
  if (current && !visible.includes(current)) visible.push(current);

  return (
    <div>
      <div className="nav-row">
        <button
          className="nav-toggle"
          aria-label={expanded ? `Collapse ${show.name}` : `Expand ${show.name}`}
          aria-expanded={expanded}
          onClick={() => setOpen(!expanded)}
        >
          <span className={`chev${expanded ? ' open' : ''}`}>›</span>
        </button>
        <NavLink to={`/shows/${show.id}`} end className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`} style={{ flex: 1, minWidth: 0 }}>
          <span className="truncate">{show.name}</span>
        </NavLink>
      </div>
      {expanded && (
        <div className="nav-children">
          {visible.map((e) => (
            <NavLink key={e.id} to={`/episodes/${e.id}`} className={cls} title={e.ai.chosenTitle || e.workingTitle}>
              <span className="truncate">{e.ai.chosenTitle || e.workingTitle}</span>
            </NavLink>
          ))}
          <NavLink
            to={`/episodes?show=${show.id}`}
            className={() => `nav-link sub muted-link${location.pathname === '/episodes' && params.get('show') === show.id ? ' active' : ''}`}
          >
            {episodes.length > RECENT ? `All ${episodes.length} episodes` : episodes.length ? 'Episode list' : 'No episodes yet'}
          </NavLink>
        </div>
      )}
    </div>
  );
}
