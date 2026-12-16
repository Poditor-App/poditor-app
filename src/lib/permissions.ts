/**
 * Team roles and what each one can change. Shared by the app (to lock tabs and
 * skip saves that would be refused) and the Worker (which enforces it on every
 * save), so both always agree. Pure code, no browser or Worker APIs.
 *
 * Roles are per show. There is no account-wide role: whoever adds a show is its
 * Producer, and whoever is invited gets the role on the invite.
 */

export type Role = 'producer' | 'talent' | 'guest';
export const ROLES: Role[] = ['producer', 'talent', 'guest'];

export const ROLE_LABEL: Record<Role, string> = { producer: 'Producer', talent: 'Talent', guest: 'Guest' };
export const ROLE_HELP: Record<Role, string> = {
  producer: 'Full control: every tab, the show settings, the team, and deleting the show.',
  talent: 'Edits Plan, Rundown, Research and Films. Can view post-production.',
  guest: 'Sees the Plan and Rundown of the episodes you pick, and can only approve them.',
};

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as string[]).includes(value);
}

/** The parts of an episode, matching the episode tabs (plus status). */
export type Section = 'plan' | 'rundown' | 'research' | 'films' | 'transcript' | 'producer' | 'publish' | 'status' | 'other';

const FIELD_SECTION: Record<string, Section> = {
  workingTitle: 'plan',
  topic: 'plan',
  airDate: 'plan',
  guests: 'plan',
  notes: 'plan',
  rundown: 'rundown',
  research: 'research',
  films: 'films',
  videoId: 'transcript',
  videoTitle: 'transcript',
  transcript: 'transcript',
  nameFixes: 'transcript',
  ai: 'producer',
  checklist: 'publish',
  published: 'publish',
  destinations: 'publish',
  driveFolderId: 'publish',
  driveDocId: 'publish',
  status: 'status',
};

/** Written only by the Worker: who edited each section, and guest approvals. */
export const SERVER_FIELDS = ['edits', 'approvals'] as const;
/** Never changed by a save. */
const FIXED_FIELDS = ['id', 'showId', 'createdAt'];

export function sectionOf(field: string): Section {
  return FIELD_SECTION[field] ?? 'other';
}

/** Statuses Talent can move an episode between. */
export const TALENT_STATUSES = ['Idea', 'Planned', 'Scheduled', 'Streamed'];

const TALENT_SECTIONS: Section[] = ['plan', 'rundown', 'research', 'films'];

export function canEditSection(role: Role | null | undefined, section: Section, statusBefore?: unknown, statusAfter?: unknown): boolean {
  if (role === 'producer') return true;
  if (role !== 'talent') return false;
  if (section === 'status') return TALENT_STATUSES.includes(String(statusBefore)) && TALENT_STATUSES.includes(String(statusAfter));
  return TALENT_SECTIONS.includes(section);
}

export const canEditShow = (role: Role | null | undefined) => role === 'producer';
export const canManageTeam = (role: Role | null | undefined) => role === 'producer';
export const canCreateEpisode = (role: Role | null | undefined) => role === 'producer' || role === 'talent';
export const canDeleteEpisode = (role: Role | null | undefined) => role === 'producer';

export type EpisodeTab = 'plan' | 'rundown' | 'research' | 'films' | 'transcript' | 'writing' | 'publish';
export type Access = 'edit' | 'view' | 'hidden';

export function tabAccess(role: Role | null | undefined, tab: EpisodeTab): Access {
  if (role === 'producer') return 'edit';
  if (role === 'talent') return ['plan', 'rundown', 'research', 'films'].includes(tab) ? 'edit' : 'view';
  if (role === 'guest') return tab === 'plan' || tab === 'rundown' ? 'view' : 'hidden';
  return 'view';
}

type Doc = Record<string, unknown>;
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Applies a save to the stored episode, keeping only the changes this role is
 * allowed to make. Returns the new document, the sections that changed, and the
 * sections whose changes were left out.
 */
export function applyEpisodeEdit(stored: Doc, incoming: Doc, role: Role | null | undefined) {
  const data: Doc = { ...stored };
  const changed = new Set<Section>();
  const ignored = new Set<Section>();
  const keys = new Set([...Object.keys(stored), ...Object.keys(incoming)]);
  for (const k of keys) {
    if ((SERVER_FIELDS as readonly string[]).includes(k) || FIXED_FIELDS.includes(k)) continue;
    if (k === 'updatedAt') {
      if (incoming.updatedAt !== undefined) data.updatedAt = incoming.updatedAt;
      continue;
    }
    if (same(stored[k], incoming[k])) continue;
    const section = sectionOf(k);
    if (canEditSection(role, section, stored.status, incoming.status)) {
      if (incoming[k] === undefined) delete data[k];
      else data[k] = incoming[k];
      changed.add(section);
    } else {
      ignored.add(section);
    }
  }
  return { data, changed: [...changed], ignored: [...ignored] };
}

/** True when a save from this role would change something it's allowed to change. */
export function hasAllowedChange(stored: Doc, incoming: Doc, role: Role | null | undefined): boolean {
  return applyEpisodeEdit(stored, incoming, role).changed.length > 0;
}

/** Fields a guest can see. The Worker strips everything else before sending an episode to a guest. */
export const GUEST_FIELDS = ['id', 'showId', 'workingTitle', 'topic', 'airDate', 'guests', 'notes', 'rundown', 'status', 'approvals', 'createdAt', 'updatedAt'];

export function guestView(episode: Doc): Doc {
  const out: Doc = {
    research: [],
    films: [],
    checklist: [],
    ai: { titles: [], chosenTitle: '', spotifySummary: '', youtubeDescription: '', chapters: [], keywords: [] },
  };
  for (const k of GUEST_FIELDS) if (episode[k] !== undefined) out[k] = episode[k];
  const edits = episode.edits as Record<string, unknown> | undefined;
  if (edits) out.edits = { plan: edits.plan, rundown: edits.rundown };
  return out;
}

export function guestShowView(show: Doc): Doc {
  return {
    id: show.id,
    name: show.name,
    youtubeSource: '',
    profile: { tone: '', titleFormat: '', avoidWords: '', titleMaxChars: 70, summaryMaxChars: 600, descriptionMaxChars: 1500 },
    filmLookup: false,
    checklistTemplate: [],
    feed: show.feed,
    createdAt: show.createdAt,
  };
}
