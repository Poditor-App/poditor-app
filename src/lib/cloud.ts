/**
 * Poditor's database: shows and episodes live in Cloudflare D1 behind the
 * Poditor Worker (the same Worker that does film lookup). The browser sends the
 * Google sign-in token; the Worker checks it with Google. LLM keys never go here.
 */
import type { AppData, Episode, Show } from './types.ts';
import type { Role } from './permissions.ts';
import { getToken } from './google.ts';
import { tmdbProxyUrl } from './tmdb.ts';

export class ApiError extends Error {
  status: number;
  body: Record<string, unknown>;
  constructor(status: number, message: string, body: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

export interface Versioned<T> {
  id: string;
  version: number;
  data: T;
}

export interface DriveLink {
  itemId: string;
  folderId?: string;
  docId?: string;
}

export interface Invite {
  id: string;
  showId: string;
  email: string;
  role: Role;
  episodeIds: string[];
  invitedBy: string;
  createdAt: string;
  expiresAt: string;
  /** Only on invites sent to me. */
  showName?: string;
  invitedByName?: string;
}

export interface Member {
  email: string;
  name: string;
  role: Role;
  episodeIds: string[];
  addedAt: string;
}

export interface RemoteData {
  shows: (Versioned<Show> & { role: string })[];
  episodes: (Versioned<Episode> & { showId: string })[];
  driveLinks?: DriveLink[];
  invites?: Invite[];
}

const base = () => tmdbProxyUrl();

/** True when the Worker is reachable and has its database connected. */
export async function backendAvailable(): Promise<boolean> {
  if (!base()) return false;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(`${base()}/health`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return false;
    const body = (await res.json()) as { db?: boolean };
    return body.db === true;
  } catch {
    return false;
  }
}

async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = await getToken();
  let res: Response;
  try {
    res = await fetch(`${base()}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "Can't reach the Poditor server. Check your connection.");
  }
  let parsed: Record<string, unknown> = {};
  try {
    parsed = await res.json();
  } catch {
    /* empty body */
  }
  if (!res.ok) throw new ApiError(res.status, String(parsed.error ?? `Server error ${res.status}`), parsed);
  return parsed as T;
}

export const getMe = () => api<{ email: string; name: string; importedAt: string | null }>('GET', '/api/me');
/** The name teammates see next to my edits and on the team list. */
export const putMyName = (name: string) => api<{ ok: true }>('PUT', '/api/me', { name });
export const getRemoteData = () => api<RemoteData>('GET', '/api/data');
export const putShow = (show: Show, baseVersion: number) =>
  api<{ version: number }>('PUT', `/api/shows/${encodeURIComponent(show.id)}`, { data: show, baseVersion });
export const putEpisode = (episode: Episode, baseVersion: number) =>
  api<{ version: number; ignored?: string[] }>('PUT', `/api/episodes/${encodeURIComponent(episode.id)}`, {
    showId: episode.showId,
    data: episode,
    baseVersion,
  });
export const deleteRemoteShow = (id: string) => api<{ ok: true }>('DELETE', `/api/shows/${encodeURIComponent(id)}`);
export const deleteRemoteEpisode = (id: string) => api<{ ok: true }>('DELETE', `/api/episodes/${encodeURIComponent(id)}`);
export const importData = (data: Pick<AppData, 'shows' | 'episodes'>) =>
  api<{ shows: number; episodes: number; alreadyImported?: boolean }>('POST', '/api/import', {
    shows: data.shows,
    episodes: data.episodes,
  });

export const getRss = (feedUrl: string) =>
  api<{ xml: string; fetchedAt: string }>('GET', `/api/rss?url=${encodeURIComponent(feedUrl)}`);

/** Erases the signed-in user's shows, episodes, memberships and account record from the database. */
export const deleteMyData = () => api<{ shows: number; episodes: number }>('DELETE', '/api/me');

// ---- Teams ----

const enc = encodeURIComponent;
export const getTeam = (showId: string) => api<{ members: Member[]; invites: Invite[] }>('GET', `/api/shows/${enc(showId)}/team`);
export const createInvite = (showId: string, email: string, role: Role, episodeIds?: string[]) =>
  api<{ invite: Invite }>('POST', `/api/shows/${enc(showId)}/invites`, { email, role, episodeIds });
export const getInvite = (id: string) => api<{ invite: Invite }>('GET', `/api/invites/${enc(id)}`);
export const acceptInvite = (id: string) => api<{ showId: string }>('POST', `/api/invites/${enc(id)}/accept`);
export const resendInvite = (id: string) => api<{ invite: Invite }>('POST', `/api/invites/${enc(id)}/resend`);
/** Cancels an invite (producers) or declines it (the invited person). */
export const deleteInvite = (id: string) => api<{ ok: true }>('DELETE', `/api/invites/${enc(id)}`);
export const updateMember = (showId: string, email: string, role: Role, episodeIds?: string[]) =>
  api<{ ok: true }>('PUT', `/api/shows/${enc(showId)}/members/${enc(email)}`, { role, episodeIds });
/** Removes someone from the team, or leaves it when it's my own email. */
export const removeMember = (showId: string, email: string) =>
  api<{ ok: true }>('DELETE', `/api/shows/${enc(showId)}/members/${enc(email)}`);
export const approveEpisode = (id: string) => api<{ version: number }>('POST', `/api/episodes/${enc(id)}/approve`);
export const putDriveLink = (link: DriveLink) =>
  api<{ ok: true }>('PUT', `/api/drive-links/${enc(link.itemId)}`, { folderId: link.folderId, docId: link.docId });
