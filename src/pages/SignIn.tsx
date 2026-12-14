import { useState } from 'react';
import { GOOGLE_CLIENT_ID, signIn } from '../lib/google.ts';

export default function SignIn({ onLocal }: { onLocal: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div className="signin">
      <div className="card stack">
        <div className="brand">
          <img src="/favicon.svg" alt="" />
          Poditor Studio
        </div>
        <p className="muted">Plan your episodes, pull the replay transcript, and finish the publishing copy.</p>
        <button
          className="btn primary lg"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError('');
            try {
              await signIn();
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          Sign in with Google
        </button>
        {!GOOGLE_CLIENT_ID && <p className="notice small">Google sign-in isn't configured on this build yet.</p>}
        {error && <p className="notice error">{error}</p>}
        <button className="btn ghost sm" onClick={onLocal}>
          Try it without signing in
        </button>
        {GOOGLE_CLIENT_ID && (
          <p className="small muted mono" style={{ wordBreak: 'break-all' }} title="Google OAuth client ID used by this build">
            Client ID: {GOOGLE_CLIENT_ID}
          </p>
        )}
        <p className="small muted">
          Poditor saves to a Poditor Studio folder in your Google Drive. You'll pick your YouTube channel separately the first time you use YouTube. It never
          posts or changes anything on YouTube.
        </p>
      </div>
    </div>
  );
}
