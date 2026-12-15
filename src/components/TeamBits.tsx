import { useState } from 'react';
import type { Episode } from '../lib/types.ts';
import type { Role } from '../lib/permissions.ts';
import { approveEpisode } from '../lib/cloud.ts';
import { getAccountEmail } from '../lib/google.ts';
import { refreshFromServer } from '../lib/sync.ts';
import { ErrorNote, formatDate } from './bits.tsx';

export function timeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(ms)) return '';
  const min = Math.round(ms / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} hr ago`;
  return formatDate(iso);
}

/** "Edited by Sam, 5 min ago" at the top of a tab. */
export function EditedBy({ edit }: { edit?: { by: string; at: string } }) {
  if (!edit) return null;
  return <p className="small muted edited-by">Edited by {edit.by}, {timeAgo(edit.at)}</p>;
}

export function LockedNote() {
  return <p className="notice small" style={{ marginBottom: 12 }}>You can view this tab. Ask a producer to make changes.</p>;
}

function changedSince(episode: Episode, at: string): boolean {
  const e = episode.edits ?? {};
  return [e.plan?.at, e.rundown?.at].some((t) => !!t && t > at);
}

/** Guest approvals of the plan and rundown, and the Approve button for guests. */
export function Approvals({ episode, role }: { episode: Episode; role: Role }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const approvals = Object.entries(episode.approvals ?? {});
  const me = getAccountEmail().toLowerCase();
  const mine = episode.approvals?.[me];
  const needsMine = role === 'guest' && (!mine || changedSince(episode, mine.at));
  if (approvals.length === 0 && role !== 'guest') return null;

  async function approve() {
    setBusy(true);
    setError('');
    try {
      await approveEpisode(episode.id);
      await refreshFromServer();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card approvals" style={{ marginBottom: 16 }}>
      {role === 'guest' && (
        <div className="row">
          <p style={{ flex: 1, margin: 0 }}>
            {needsMine
              ? 'Look over the Plan and Rundown. When they look right to you, approve them.'
              : 'You approved this episode. You can approve again if the plan or rundown changes.'}
          </p>
          <button className="btn primary" disabled={busy || !needsMine} onClick={approve}>
            {busy ? 'Approving…' : 'Approve'}
          </button>
        </div>
      )}
      {approvals.length > 0 && (
        <div className="stack" style={{ gap: 4, marginTop: role === 'guest' ? 10 : 0 }}>
          {approvals.map(([email, a]) => (
            <div key={email} className="small">
              <span className="badge success">Approved</span> by {a.name || email}, {formatDate(a.at)}
              {changedSince(episode, a.at) && <span className="muted"> (the plan or rundown changed after that)</span>}
            </div>
          ))}
        </div>
      )}
      <ErrorNote error={error} />
    </div>
  );
}
