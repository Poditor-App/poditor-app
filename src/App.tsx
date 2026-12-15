import { useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout.tsx';
import SignIn from './pages/SignIn.tsx';
import Dashboard from './pages/Dashboard.tsx';
import Shows from './pages/Shows.tsx';
import ShowDetail from './pages/ShowDetail.tsx';
import Episodes from './pages/Episodes.tsx';
import EpisodeDetail from './pages/EpisodeDetail.tsx';
import Settings from './pages/Settings.tsx';
import InvitePage from './pages/InvitePage.tsx';
import { useAuth } from './lib/google.ts';
import { getSetting, pruneExpired, setSetting } from './lib/store.ts';
import { startSync, stopSync } from './lib/sync.ts';

export default function App() {
  const auth = useAuth();
  const [localMode, setLocalMode] = useState(() => getSetting('localMode', false));

  // YouTube's 30-day storage rule: drop expired transcripts and snapshots while the app stays open.
  useEffect(() => {
    pruneExpired();
    const t = setInterval(pruneExpired, 60 * 60 * 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (auth.token) void startSync();
    else stopSync();
    // Only when the signed-in account changes, not on every token refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.user?.email, !!auth.token]);

  if (!auth.token && !localMode) {
    return (
      <SignIn
        onLocal={() => {
          setSetting('localMode', true);
          setLocalMode(true);
        }}
      />
    );
  }

  return (
    <Layout
      onExitLocal={() => {
        setSetting('localMode', false);
        setLocalMode(false);
      }}
    >
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/shows" element={<Shows />} />
        <Route path="/shows/:showId" element={<ShowDetail />} />
        <Route path="/episodes" element={<Episodes />} />
        <Route path="/episodes/:episodeId" element={<EpisodeDetail />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/invite/:inviteId" element={<InvitePage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}
