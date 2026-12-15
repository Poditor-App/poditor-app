/**
 * Team state from the database: my role on each show, my own Drive export
 * locations, and invites waiting for me. Filled in by sync.ts each time data
 * loads from the server.
 */
import { useSyncExternalStore } from 'react';
import { getSetting, setSetting } from './store.ts';
import { isRole, type Role } from './permissions.ts';
import type { DriveLink, Invite } from './cloud.ts';

interface TeamState {
  roles: Record<string, Role>;
  driveLinks: Record<string, DriveLink>;
  invites: Invite[];
}

let state: TeamState = {
  roles: getSetting<Record<string, Role>>('roles', {}),
  driveLinks: getSetting<Record<string, DriveLink>>('driveLinks', {}),
  invites: [],
};
const listeners = new Set<() => void>();

function set(next: Partial<TeamState>) {
  state = { ...state, ...next };
  setSetting('roles', state.roles);
  setSetting('driveLinks', state.driveLinks);
  listeners.forEach((l) => l());
}

function useTeamState(): TeamState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

export function setTeamData(data: { shows: { id: string; role: string }[]; driveLinks?: DriveLink[]; invites?: Invite[] }) {
  const roles: Record<string, Role> = {};
  for (const s of data.shows) if (isRole(s.role)) roles[s.id] = s.role;
  const driveLinks: Record<string, DriveLink> = {};
  for (const l of data.driveLinks ?? []) driveLinks[l.itemId] = l;
  set({ roles, driveLinks, invites: data.invites ?? [] });
}

export function clearTeamData() {
  set({ roles: {}, driveLinks: {}, invites: [] });
}

/**
 * My role on a show. A show the server doesn't know about yet is one I just
 * added, so I'm its Producer. Without the database (Drive mode or no sign-in)
 * everything is mine.
 */
export function roleFor(showId: string | undefined): Role {
  return (showId && state.roles[showId]) || 'producer';
}

export function useRole(showId: string | undefined): Role {
  const s = useTeamState();
  return (showId && s.roles[showId]) || 'producer';
}

export function useInvites(): Invite[] {
  return useTeamState().invites;
}

export function removeInviteLocally(id: string) {
  set({ invites: state.invites.filter((i) => i.id !== id) });
}

export function getDriveLink(itemId: string): DriveLink | undefined {
  return state.driveLinks[itemId];
}

export function useDriveLink(itemId: string): DriveLink | undefined {
  return useTeamState().driveLinks[itemId];
}

export function setDriveLinkLocally(link: DriveLink) {
  set({ driveLinks: { ...state.driveLinks, [link.itemId]: link } });
}
