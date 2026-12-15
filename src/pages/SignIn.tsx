import { useState } from 'react';
import { forgetLastAccount, getLastAccount, GOOGLE_CLIENT_ID, signIn } from '../lib/google.ts';
import { PRIVACY_URL, TERMS_URL } from '../lib/legal.ts';

export default function SignIn({ onLocal }: { onLocal: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState(getLastAccount);

  async function go(hint?: string) {
    setBusy(true);
    setError('');
    try {
      await signIn(hint);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="signin">
      <div className="card stack">
        <div className="brand">
          <img src="/favicon.svg" alt="" />
          Poditor Studio <span className="badge accent">Alpha</span>
        </div>
        <p className="muted">Plan your episodes, pull the replay transcript, and finish the publishing copy.</p>
        {last ? (
          <>
            <button className="btn primary lg" disabled={busy} onClick={() => go(last.email)}>
              Continue as {last.email}
            </button>
            <div className="row" style={{ justifyContent: 'center', gap: 6 }}>
              <button className="btn ghost sm" disabled={busy} onClick={() => go()}>Use another account</button>
              <button
                className="btn ghost sm"
                disabled={busy}
                onClick={() => {
                  forgetLastAccount();
                  setLast(null);
                }}
              >
                Forget this account
              </button>
            </div>
          </>
        ) : (
          <button className="btn primary lg" disabled={busy} onClick={() => go()}>
            Sign in with Google
          </button>
        )}
        <p className="small muted">
          By signing in, you agree to the{' '}
          <a href={TERMS_URL} target="_blank" rel="noreferrer noopener">Terms of Service</a> and{' '}
          <a href={PRIVACY_URL} target="_blank" rel="noreferrer noopener">Privacy Policy</a>.
        </p>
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
