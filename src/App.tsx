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
import { useAuth } from './lib/google.ts';
import { getSetting, setSetting } from './lib/store.ts';
import { startDriveSync, stopDriveSync } from './lib/sync.ts';

export default function App() {
  const auth = useAuth();
  const [localMode, setLocalMode] = useState(() => getSetting('localMode', false));

  useEffect(() => {
    if (auth.token) void startDriveSync();
    else stopDriveSync();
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
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}
