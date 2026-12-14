import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { signIn, signOut, useAuth } from '../lib/google.ts';
import { useData } from '../lib/store.ts';
import { useSyncStatus } from '../lib/sync.ts';

function SyncLabel() {
  const s = useSyncStatus();
  const text: Record<string, string> = {
    off: 'Saved on this device only',
    loading: 'Loading from Drive…',
    saving: 'Saving to Drive…',
    saved: 'Saved to Drive',
    error: 'Drive sync failed',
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
  const cls = ({ isActive }: { isActive: boolean }) => `nav-link${isActive ? ' active' : ''}`;
  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <img src="/favicon.svg" alt="" />
          Poditor Studio
        </div>
        <NavLink to="/" end className={cls}>Dashboard</NavLink>
        <NavLink to="/episodes" className={cls}>Episodes</NavLink>
        <NavLink to="/shows" end className={cls}>Shows</NavLink>
        {data.shows.length > 0 && <div className="nav-section">Your shows</div>}
        {data.shows.map((s) => (
          <NavLink key={s.id} to={`/shows/${s.id}`} className={cls}>
            <span className="dot" />
            {s.name}
          </NavLink>
        ))}
        <div className="nav-section">App</div>
        <NavLink to="/settings" className={cls}>Settings</NavLink>
        <div className="sidebar-footer">
          {auth.user ? (
            <>
              <div className="user-row">
                {auth.user.picture && <img src={auth.user.picture} alt="" referrerPolicy="no-referrer" />}
                <span>{auth.user.name}</span>
              </div>
              <SyncLabel />
              <button className="btn sm" onClick={signOut}>Sign out</button>
            </>
          ) : (
            <>
              <SyncLabel />
              <button className="btn sm primary" onClick={() => signIn().catch((e) => alert(e.message))}>
                Sign in with Google
              </button>
              <button className="btn sm ghost" onClick={onExitLocal}>Back to sign-in page</button>
            </>
          )}
        </div>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}
