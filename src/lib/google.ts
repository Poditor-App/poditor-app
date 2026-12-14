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

const BASE_SCOPES = [SCOPES.profile, SCOPES.drive, SCOPES.youtubeRead];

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
  callback: (resp: TokenResponse) => void;
  error_callback?: (err: { type: string; message?: string }) => void;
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

interface AuthState {
  token: string | null;
  expiresAt: number;
  scopes: Set<string>;
  user: GoogleUser | null;
}

let auth: AuthState = { token: null, expiresAt: 0, scopes: new Set(), user: null };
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

let gisLoading: Promise<void> | null = null;
function loadGis(): Promise<void> {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (!gisLoading) {
    gisLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('Could not load Google sign-in.'));
      document.head.appendChild(s);
    });
  }
  return gisLoading;
}

function requestToken(scopes: string[], prompt: string, loginHint?: string): Promise<void> {
  if (!GOOGLE_CLIENT_ID) {
    return Promise.reject(new Error('Google sign-in is not configured. Set VITE_GOOGLE_CLIENT_ID (see README).'));
  }
  if (!CLIENT_ID_LOOKS_VALID) {
    return Promise.reject(
      new Error(
        `The Google client ID in this build doesn't look right ("${GOOGLE_CLIENT_ID.slice(0, 24)}…"). It should end in .apps.googleusercontent.com.`,
      ),
    );
  }
  return loadGis().then(
    () =>
      new Promise<void>((resolve, reject) => {
        const client = window.google!.accounts.oauth2.initTokenClient({
          client_id: GOOGLE_CLIENT_ID,
          scope: scopes.join(' '),
          include_granted_scopes: true,
          callback: async (resp) => {
            if (resp.error || !resp.access_token) {
              reject(new Error(resp.error_description || resp.error || 'Sign-in was cancelled.'));
              return;
            }
            const granted = new Set((resp.scope ?? '').split(' ').filter(Boolean));
            auth = {
              ...auth,
              token: resp.access_token,
              expiresAt: Date.now() + (resp.expires_in ?? 3600) * 1000 - 60_000,
              scopes: granted,
            };
            if (!auth.user || prompt.includes('select_account')) {
              try {
                const r = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
                  headers: { Authorization: `Bearer ${resp.access_token}` },
                });
                if (r.ok) {
                  const u = await r.json();
                  auth = { ...auth, user: { email: u.email, name: u.name ?? u.email, picture: u.picture } };
                } else {
                  auth = { ...auth, user: null };
                }
              } catch {
                /* profile is optional */
              }
            }
            notify();
            resolve();
          },
          error_callback: (err) => reject(new Error(err.message || err.type || 'Sign-in failed.')),
        });
        client.requestAccessToken(loginHint ? { prompt, login_hint: loginHint } : { prompt });
      }),
  );
}

/**
 * Always shows Google's account chooser, and the consent step where Google
 * asks which channel (personal or Brand Account) to use for YouTube.
 * Without "consent", Google silently reuses the channel picked last time.
 */
export function signIn(): Promise<void> {
  return requestToken(BASE_SCOPES, 'select_account consent');
}

export function signOut() {
  const token = auth.token;
  auth = { token: null, expiresAt: 0, scopes: new Set(), user: null };
  notify();
  if (token && window.google?.accounts?.oauth2) window.google.accounts.oauth2.revoke(token);
}

/** Returns a valid token that includes `scope`, asking the user for it if needed. */
export async function getToken(scope?: string): Promise<string> {
  const needsScope = scope && !auth.scopes.has(scope);
  if (!auth.token || Date.now() > auth.expiresAt || needsScope) {
    const scopes = [...BASE_SCOPES, ...auth.scopes, ...(scope ? [scope] : [])];
    // Stay on the account the user picked instead of whatever Google session is active.
    await requestToken([...new Set(scopes)], needsScope ? 'consent' : '', auth.user?.email);
  }
  if (!auth.token) throw new Error('Please sign in with Google first.');
  return auth.token;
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

export function getAccountEmail(): string {
  return auth.user?.email ?? '';
}
