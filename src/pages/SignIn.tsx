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
        <p className="small muted">
          Your shows and episodes are saved to your Poditor account. Transcripts and show notes go to a Poditor Studio folder in your Google Drive.
          You'll pick your YouTube channel the first time you use YouTube.
        </p>
      </div>
    </div>
  );
}
