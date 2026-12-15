import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { acceptInvite, deleteInvite, type Invite } from '../lib/cloud.ts';
import { ROLE_HELP, ROLE_LABEL } from '../lib/permissions.ts';
import { refreshFromServer } from '../lib/sync.ts';
import { removeInviteLocally, useInvites } from '../lib/team.ts';
import { ErrorNote } from './bits.tsx';

export function InviteCard({ invite, onDone }: { invite: Invite; onDone?: (accepted: boolean) => void }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function answer(accept: boolean) {
    setBusy(true);
    setError('');
    try {
      if (accept) await acceptInvite(invite.id);
      else await deleteInvite(invite.id);
      removeInviteLocally(invite.id);
      await refreshFromServer();
      onDone?.(accept);
      if (accept) navigate(`/shows/${invite.showId}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card stack" style={{ gap: 10 }}>
      <div>
        <b>{invite.invitedByName || invite.invitedBy}</b> invited you to <b>{invite.showName || 'a show'}</b> as {ROLE_LABEL[invite.role]}.
        <div className="small muted">{ROLE_HELP[invite.role].replace('you pick', 'they picked')}</div>
      </div>
      <div className="row">
        <button className="btn primary" disabled={busy} onClick={() => void answer(true)}>
          Accept
        </button>
        <button className="btn" disabled={busy} onClick={() => void answer(false)}>
          Decline
        </button>
      </div>
      <ErrorNote error={error} />
    </div>
  );
}

/** Invites waiting for me, shown at the top of the Dashboard. */
export function PendingInvites() {
  const invites = useInvites();
  if (invites.length === 0) return null;
  return (
    <div className="stack" style={{ gap: 12, marginBottom: 16 }}>
      {invites.map((i) => (
        <InviteCard key={i.id} invite={i} />
      ))}
    </div>
  );
}
