/**
 * Google sign-in with Google Identity Services (token model).
 * The access token lives in memory only. Nothing is written to cookies or storage.
 */
import { useSyncExternalStore } from 'react';
import { cleanClientId, isValidClientId } from './util.ts';

export const SCOPES = {
  profile: 'openid email profile',
  drive: 'https://www.googleapis.com/auth/drive.file',
  youtubeRead: 'https://www.googleapis.com/auth/youtube.readonly',
  // Required by captions.list and captions.download. Poditor only reads with it.
  captions: 'https://www.googleapis.com/auth/youtube.force-ssl',
} as const;

/**
 * Google won't put YouTube scopes in the same request as other Google scopes,
 * because YouTube access belongs to a channel (which may be a Brand Account
 * with no Drive). So Poditor keeps two separate tokens:
 * - the Google account token: profile + Drive
 * - the YouTube channel token: YouTube read (+ captions)
 */
const ACCOUNT_SCOPES = [SCOPES.profile, SCOPES.drive];
const YOUTUBE_SCOPES = new Set<string>([SCOPES.youtubeRead, SCOPES.captions]);

export const GOOGLE_CLIENT_ID: string = cleanClientId(import.meta.env.VITE_GOOGLE_CLIENT_ID);

/** A Google OAuth web client ID looks like 1234567890-abc123.apps.googleusercontent.com */
export const CLIENT_ID_LOOKS_VALID = isValidClientId(GOOGLE_CLIENT_ID);

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface TokenClient {
  requestAccessToken(overrides?: { prompt?: string; scope?: string; login_hint?: string }): void;
}

declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient(config: {
            client_id: string;
            scope: string;
            include_granted_scopes?: boolean;
            callback: (resp: TokenResponse) => void;
            error_callback?: (err: { type: string; message?: string }) => void;
          }): TokenClient;
          revoke(token: string, done?: () => void): void;
        };
      };
    };
  }
}

export interface GoogleUser {
  email: string;
  name: string;
  picture?: string;
}

interface Grant {
  token: string | null;
  expiresAt: number;
  scopes: Set<string>;
}

export interface AuthState extends Grant {
  user: GoogleUser | null;
  /** Separate grant for the chosen YouTube channel. */
  youtube: Grant & { channel: string | null };
}

const emptyGrant = (): Grant => ({ token: null, expiresAt: 0, scopes: new Set() });
let auth: AuthState = { ...emptyGrant(), user: null, youtube: { ...emptyGrant(), channel: null } };
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export function useAuth(): AuthState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => auth,
  );
}

export function isSignedIn(): boolean {
  return !!auth.token;
}

/** True once a YouTube channel is connected, so YouTube calls won't open a Google window. */
export function hasYouTube(): boolean {
  return !!auth.youtube.token && Date.now() < auth.youtube.expiresAt;
}

export function getAccountEmail(): string {
  return auth.user?.email ?? '';
}

let gisLoading: Promise<void> | null = null;
function loadGis(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (!gisLoading) {
    gisLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => {
        gisLoading = null;
        reject(new Error('Could not load Google sign-in.'));
      };
      document.head.appendChild(s);
    });
  }
  return gisLoading;
}

async function requestGrant(scopes: string[], prompt: string, loginHint?: string): Promise<Grant> {
  if (!GOOGLE_CLIENT_ID) throw new Error('Google sign-in is not configured. Set VITE_GOOGLE_CLIENT_ID (see README).');
  if (!CLIENT_ID_LOOKS_VALID) {
    throw new Error(
      `The Google client ID in this build doesn't look right ("${GOOGLE_CLIENT_ID.slice(0, 24)}…"). It should end in .apps.googleusercontent.com.`,
    );
  }
  await loadGis();
  return new Promise<Grant>((resolve, reject) => {
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: scopes.join(' '),
      // Must stay off: merging earlier grants would mix YouTube and Drive scopes again.
      include_granted_scopes: false,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error_description || resp.error || 'Sign-in was cancelled.'));
          return;
        }
        resolve({
          token: resp.access_token,
          expiresAt: Date.now() + (resp.expires_in ?? 3600) * 1000 - 60_000,
          scopes: new Set((resp.scope ?? '').split(' ').filter(Boolean)),
        });
      },
      error_callback: (err) => reject(new Error(err.message || err.type || 'Sign-in failed.')),
    });
    client.requestAccessToken(loginHint ? { prompt, login_hint: loginHint } : { prompt });
  });
}

async function fetchUser(token: string): Promise<GoogleUser | null> {
  try {
    const r = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) return null;
    const u = await r.json();
    return { email: u.email, name: u.name ?? u.email, picture: u.picture };
  } catch {
    return null;
  }
}

async function fetchChannelTitle(token: string): Promise<string | null> {
  try {
    const r = await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!r.ok) return null;
    const data = await r.json();
    return data.items?.[0]?.snippet?.title ?? null;
  } catch {
    return null;
  }
}

/** Signs in to a Google account (Drive and profile). Always shows the account chooser. */
export async function signIn(): Promise<void> {
  const grant = await requestGrant(ACCOUNT_SCOPES, 'select_account');
  const user = await fetchUser(grant.token!);
  const switched = user?.email !== auth.user?.email;
  auth = {
    ...auth,
    ...grant,
    user,
    // A different account means a different channel choice too.
    youtube: switched ? { ...emptyGrant(), channel: null } : auth.youtube,
  };
  notify();
}

/**
 * Picks the YouTube channel (personal or Brand Account). Google shows the
 * account and channel chooser every time this runs.
 */
export async function connectYouTube(extraScopes: string[] = []): Promise<void> {
  const scopes = [...new Set([SCOPES.youtubeRead, ...auth.youtube.scopes, ...extraScopes])];
  const grant = await requestGrant(scopes, 'select_account consent', auth.user?.email);
  const channel = await fetchChannelTitle(grant.token!);
  auth = { ...auth, youtube: { ...grant, channel } };
  notify();
}

export function signOut() {
  const tokens = [auth.token, auth.youtube.token].filter(Boolean) as string[];
  auth = { ...emptyGrant(), user: null, youtube: { ...emptyGrant(), channel: null } };
  notify();
  if (window.google?.accounts?.oauth2) tokens.forEach((t) => window.google!.accounts.oauth2.revoke(t));
}

/** Returns a valid token for `scope`, asking the user only when needed. */
export async function getToken(scope?: string): Promise<string> {
  if (scope && YOUTUBE_SCOPES.has(scope)) {
    const yt = auth.youtube;
    if (!yt.token || !yt.scopes.has(scope)) {
      // First use, or a new permission (captions): show the channel chooser.
      await connectYouTube([scope]);
    } else if (Date.now() > yt.expiresAt) {
      const grant = await requestGrant([...yt.scopes], '', auth.user?.email);
      auth = { ...auth, youtube: { ...grant, channel: yt.channel } };
      notify();
    }
    if (!auth.youtube.token) throw new Error('Connect your YouTube channel first.');
    return auth.youtube.token;
  }
  if (!auth.token) throw new Error('Please sign in with Google first.');
  if (Date.now() > auth.expiresAt) {
    const grant = await requestGrant(ACCOUNT_SCOPES, '', auth.user?.email);
    auth = { ...auth, ...grant };
    notify();
  }
  return auth.token!;
}

export class GoogleApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** fetch() against a Google API with the bearer token and readable errors. */
export async function gfetch(url: string, init: RequestInit = {}, scope?: string): Promise<Response> {
  const token = await getToken(scope);
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  const res = await fetch(url, { ...init, headers });
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      message = body?.error?.message ?? message;
    } catch {
      /* not JSON */
    }
    throw new GoogleApiError(res.status, message);
  }
  return res;
}
