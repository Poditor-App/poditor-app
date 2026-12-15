import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getInvite, type Invite } from '../lib/cloud.ts';
import { getAccountEmail, isSignedIn } from '../lib/google.ts';
import { useSyncStatus } from '../lib/sync.ts';
import { InviteCard } from '../components/Invites.tsx';

/** Where an invite link lands: shows the invite to the person it was sent to. */
export default function InvitePage() {
  const { inviteId } = useParams();
  const sync = useSyncStatus();
  const [invite, setInvite] = useState<Invite | null>(null);
  const [error, setError] = useState('');
  const [answered, setAnswered] = useState(false);

  useEffect(() => {
    if (!inviteId || sync.mode !== 'cloud') return;
    getInvite(inviteId)
      .then((r) => setInvite(r.invite))
      .catch((e: Error) => setError(e.message));
  }, [inviteId, sync.mode]);

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Team invite</h1>
          {isSignedIn() && <p className="sub muted">Signed in as {getAccountEmail()}</p>}
        </div>
      </div>
      {!isSignedIn() && <p className="notice">Sign in with Google, using the email address the invite was sent to, to see it.</p>}
      {error && (
        <div className="card empty">
          <h3>This invite can't be opened</h3>
          <p>{error}</p>
          <Link to="/">Go to the Dashboard</Link>
        </div>
      )}
      {!error && !invite && isSignedIn() && <p className="muted">Loading the invite…</p>}
      {invite && !answered && <InviteCard invite={invite} onDone={() => setAnswered(true)} />}
      {answered && (
        <div className="card empty">
          <h3>Invite declined</h3>
          <Link to="/">Go to the Dashboard</Link>
        </div>
      )}
    </>
  );
}
