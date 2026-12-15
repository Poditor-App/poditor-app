import { useCallback, useEffect, useRef, useState } from 'react';
import type { Episode, Show } from '../lib/types.ts';
import { ROLE_HELP, ROLE_LABEL, ROLES, type Role } from '../lib/permissions.ts';
import {
  createInvite,
  deleteInvite,
  getTeam,
  removeMember,
  resendInvite,
  updateMember,
  type Invite,
  type Member,
} from '../lib/cloud.ts';
import { getAccountEmail, getAccountName } from '../lib/google.ts';
import { refreshFromServer } from '../lib/sync.ts';
import { ErrorNote, formatDate } from './bits.tsx';

export const inviteLink = (id: string) => `${window.location.origin}/invite/${id}`;

function inviteMailto(show: Show, invite: Invite) {
  const subject = `Join ${show.name} on Poditor Studio`;
  const body = [
    'Hi,',
    '',
    `I'm inviting you to work on ${show.name} in Poditor Studio as ${ROLE_LABEL[invite.role]}.`,
    '',
    `Open this link and sign in with Google using this email address (${invite.email}):`,
    inviteLink(invite.id),
    '',
    `The invite expires on ${formatDate(invite.expiresAt)}.`,
    '',
    getAccountName() || '',
  ].join('\n');
  return `mailto:${encodeURIComponent(invite.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function CopyLink({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="btn sm"
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(inviteLink(id)).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        });
      }}
    >
      {copied ? 'Copied' : 'Copy link'}
    </button>
  );
}

/** Role choice with one line on each, plus episode picks for a guest. */
function RolePicker(props: {
  role: Role;
  episodeIds: string[];
  episodes: Episode[];
  onChange: (role: Role, episodeIds: string[]) => void;
}) {
  const { role, episodeIds, episodes } = props;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <span style={{ fontWeight: 500, fontSize: 13 }}>Role</span>
      {ROLES.map((r) => (
        <label key={r} className="checkbox" style={{ alignItems: 'flex-start' }}>
          <input type="radio" name="role" checked={role === r} onChange={() => props.onChange(r, episodeIds)} style={{ marginTop: 3 }} />
          <span>
            <b>{ROLE_LABEL[r]}</b>
            <br />
            <span className="small muted">{ROLE_HELP[r]}</span>
          </span>
        </label>
      ))}
      {role === 'guest' && (
        <div className="stack" style={{ gap: 6 }}>
          <span style={{ fontWeight: 500, fontSize: 13 }}>Episodes this guest can see</span>
          {episodes.length === 0 ? (
            <p className="small muted">This show has no episodes yet. Add the episode first, then invite the guest.</p>
          ) : (
            <div className="episode-picks">
              {episodes.map((e) => (
                <label key={e.id} className="checkbox">
                  <input
                    type="checkbox"
                    checked={episodeIds.includes(e.id)}
                    onChange={(ev) =>
                      props.onChange(role, ev.target.checked ? [...episodeIds, e.id] : episodeIds.filter((id) => id !== e.id))
                    }
                  />
                  {e.ai.chosenTitle || e.workingTitle}
                  {e.airDate ? <span className="small muted"> · {formatDate(e.airDate)}</span> : null}
                </label>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** The Invite team form. After saving, offers the user's own mail app or a link to copy. */
export function InviteDialog({ show, episodes, open, onClose }: { show: Show; episodes: Episode[]; open: boolean; onClose: (changed: boolean) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('talent');
  const [episodeIds, setEpisodeIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState<Invite | null>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      setEmail('');
      setRole('talent');
      setEpisodeIds([]);
      setError('');
      setSent(null);
      d.showModal();
    } else if (!open && d.open) d.close();
  }, [open]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { invite } = await createInvite(show.id, email.trim(), role, role === 'guest' ? episodeIds : undefined);
      setSent(invite);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={ref} className="modal" onClose={() => onClose(!!sent)} aria-labelledby="invite-title">
      {sent ? (
        <div className="modal-body">
          <h2 id="invite-title">Send the invite</h2>
          <p>
            {sent.email} is invited to {show.name} as {ROLE_LABEL[sent.role]}. Send them the link from your own email, or copy it into a
            text or chat. They sign in with Google using {sent.email} and click Accept.
          </p>
          <div className="row">
            <a className="btn primary" href={inviteMailto(show, sent)}>
              Email invite
            </a>
            <CopyLink id={sent.id} />
            <span className="spacer" />
            <button className="btn" type="button" onClick={() => ref.current?.close()}>
              Done
            </button>
          </div>
          <p className="small muted">The invite expires on {formatDate(sent.expiresAt)}.</p>
        </div>
      ) : (
        <form className="modal-body" onSubmit={submit}>
          <h2 id="invite-title">Invite team</h2>
          <label className="field">
            Email
            <input type="email" required autoFocus placeholder="Their Google account email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <RolePicker
            role={role}
            episodeIds={episodeIds}
            episodes={episodes}
            onChange={(r, ids) => {
              setRole(r);
              setEpisodeIds(ids);
            }}
          />
          <ErrorNote error={error} />
          <div className="row">
            <span className="spacer" />
            <button className="btn" type="button" onClick={() => ref.current?.close()}>
              Cancel
            </button>
            <button className="btn primary" type="submit" disabled={busy || !email.trim() || (role === 'guest' && episodeIds.length === 0)}>
              {busy ? 'Saving…' : 'Send invite'}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}

function MemberRow(props: { show: Show; member: Member; episodes: Episode[]; canManage: boolean; onChanged: (left?: boolean) => void }) {
  const { show, member, episodes, canManage } = props;
  const me = member.email === getAccountEmail().toLowerCase();
  const [editing, setEditing] = useState(false);
  const [role, setRole] = useState<Role>(member.role);
  const [ids, setIds] = useState<string[]>(member.episodeIds);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(fn: () => Promise<unknown>, left = false) {
    setBusy(true);
    setError('');
    try {
      await fn();
      setEditing(false);
      props.onChanged(left);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const guestOn = member.role === 'guest' ? episodes.filter((e) => member.episodeIds.includes(e.id)) : [];
  return (
    <div className="team-row">
      <div className="who">
        <div style={{ fontWeight: 550 }}>
          {member.name || member.email}
          {me ? <span className="muted"> (you)</span> : null}
        </div>
        <div className="small muted">
          {member.name ? `${member.email} · ` : ''}Joined {formatDate(member.addedAt)}
          {guestOn.length > 0 ? ` · Guest on ${guestOn.map((e) => e.ai.chosenTitle || e.workingTitle).join(', ')}` : ''}
        </div>
      </div>
      <span className="badge">{ROLE_LABEL[member.role]}</span>
      {canManage && !editing && (
        <button className="btn sm" onClick={() => setEditing(true)}>
          Change role
        </button>
      )}
      {(canManage || me) && !editing && (
        <button
          className="btn sm ghost danger"
          disabled={busy}
          onClick={() => {
            const msg = me ? `Leave ${show.name}? You'll lose access to it.` : `Remove ${member.name || member.email} from ${show.name}?`;
            if (confirm(msg)) void run(() => removeMember(show.id, member.email), me);
          }}
        >
          {me ? 'Leave show' : 'Remove'}
        </button>
      )}
      {editing && (
        <div style={{ flexBasis: '100%' }} className="stack">
          <RolePicker
            role={role}
            episodeIds={ids}
            episodes={episodes}
            onChange={(r, next) => {
              setRole(r);
              setIds(next);
            }}
          />
          <div className="row">
            <button
              className="btn primary sm"
              disabled={busy || (role === 'guest' && ids.length === 0)}
              onClick={() => void run(() => updateMember(show.id, member.email, role, role === 'guest' ? ids : undefined))}
            >
              Save
            </button>
            <button className="btn sm" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {error && <div style={{ flexBasis: '100%' }}><ErrorNote error={error} /></div>}
    </div>
  );
}

function InviteRow({ show, invite, onChanged }: { show: Show; invite: Invite; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const expired = invite.expiresAt < new Date().toISOString();
  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await fn();
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="team-row">
      <div className="who">
        <div style={{ fontWeight: 550 }}>{invite.email}</div>
        <div className="small muted">{expired ? 'Invite expired' : `Invited, expires ${formatDate(invite.expiresAt)}`}</div>
      </div>
      <span className="badge">{ROLE_LABEL[invite.role]}</span>
      {!expired && (
        <a className="btn sm" href={inviteMailto(show, invite)}>
          Email invite
        </a>
      )}
      {!expired && <CopyLink id={invite.id} />}
      <button className="btn sm" disabled={busy} onClick={() => void run(() => resendInvite(invite.id))}>
        Resend
      </button>
      <button className="btn sm ghost danger" disabled={busy} onClick={() => void run(() => deleteInvite(invite.id))}>
        Cancel invite
      </button>
      {error && <div style={{ flexBasis: '100%' }}><ErrorNote error={error} /></div>}
    </div>
  );
}

/** The Team card on a show's page: who's on the team, their roles, and pending invites. */
export function TeamCard(props: { show: Show; episodes: Episode[]; canManage: boolean; reloadKey: number; onLeft: () => void }) {
  const { show, episodes, canManage } = props;
  const [team, setTeam] = useState<{ members: Member[]; invites: Invite[] } | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    getTeam(show.id)
      .then((t) => {
        setTeam(t);
        setError('');
      })
      .catch((e: Error) => setError(e.message));
  }, [show.id]);

  useEffect(load, [load, props.reloadKey]);

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h2>Team</h2>
          <p className="small muted">Roles apply to this show only.</p>
        </div>
      </div>
      <ErrorNote error={error} />
      {!team && !error && <p className="muted">Loading…</p>}
      {team && (
        <div>
          {team.members.map((m) => (
            <MemberRow
              key={m.email}
              show={show}
              member={m}
              episodes={episodes}
              canManage={canManage}
              onChanged={(left) => {
                if (left) props.onLeft();
                else {
                  load();
                  void refreshFromServer();
                }
              }}
            />
          ))}
          {team.invites.map((i) => (
            <InviteRow key={i.id} show={show} invite={i} onChanged={load} />
          ))}
        </div>
      )}
    </div>
  );
}
