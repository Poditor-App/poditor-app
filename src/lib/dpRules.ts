/**
 * Digital Producer rules: defaults, migration from the old Writing profile,
 * and the small text rules (swap words, never use, punctuation) applied to
 * everything Digital Producer writes, with or without AI.
 */
import type { BlockId, DescBlock, GuestCredit, Show, ShowProfile, Voice } from './types.ts';

export interface DpRules {
  tone: string;
  titlePatterns: string[];
  guestCredit: GuestCredit;
  alwaysUse: string[];
  neverUse: string[];
  swaps: [string, string][];
  voice: Voice;
  allowQuestions: boolean;
  allowExclamations: boolean;
  openingLine: string;
  signOff: string;
  links: string;
  summaryBlocks: DescBlock[];
  descriptionBlocks: DescBlock[];
  titleMax: number;
  summaryMax: number;
  descriptionMax: number;
  chapterTitleMax: number;
  hosts: string[];
  names: string[];
}

export const DEFAULT_TITLE_PATTERNS = [
  '{film} ({year}) | {show}',
  '{film}: {topic}',
  '{film}: {title}',
  '{topic}',
  '{title}',
  '{film}: {segment}',
  '{film}: {talked about}',
  '{talked about} | {show}',
  '{talked about}',
];

export const DEFAULT_OPENING = 'On this episode of {show}:';

export const BLOCK_LABELS: Record<BlockId, string> = {
  opening: 'Opening line',
  guests: 'Guests',
  notes: 'Notes',
  rundown: 'In this episode (Rundown)',
  films: 'Films discussed',
  signoff: 'Sign-off',
  links: 'Links',
};

export const DEFAULT_SUMMARY_BLOCKS: DescBlock[] = [
  { id: 'opening', on: true },
  { id: 'guests', on: true },
  { id: 'rundown', on: true },
  { id: 'notes', on: true },
  { id: 'films', on: false },
  { id: 'signoff', on: false },
  { id: 'links', on: false },
];

export const DEFAULT_DESCRIPTION_BLOCKS: DescBlock[] = [
  { id: 'opening', on: true },
  { id: 'guests', on: true },
  { id: 'notes', on: true },
  { id: 'rundown', on: true },
  { id: 'films', on: true },
  { id: 'signoff', on: true },
  { id: 'links', on: true },
];

export const PLACEHOLDERS = ['{film}', '{year}', '{show}', '{title}', '{topic}', '{guest}', '{segment}', '{talked about}'];

/** Splits a list typed one per line or comma separated. */
export function splitList(s: string | undefined): string[] {
  return (s ?? '')
    .split(/[\n,]/)
    .map((x) => x.trim())
    .filter(Boolean);
}

function lines(s: string | undefined): string[] {
  return (s ?? '')
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);
}

/** Parses "movie > film" pairs, one per line. "->" and "=" also work. */
export function parseSwaps(s: string | undefined): [string, string][] {
  return lines(s)
    .map((l) => l.split(/\s*(?:->|=>|>|=)\s*/))
    .filter((p) => p.length === 2 && p[0] && p[1])
    .map((p) => [p[0], p[1]] as [string, string]);
}

/** Keeps the saved order, adds any block missing from an older save. */
function blocks(saved: DescBlock[] | undefined, defaults: DescBlock[]): DescBlock[] {
  if (!saved?.length) return defaults.map((b) => ({ ...b }));
  const out = saved.filter((b) => defaults.some((d) => d.id === b.id)).map((b) => ({ ...b }));
  defaults.forEach((d) => {
    if (!out.some((b) => b.id === d.id)) out.push({ ...d, on: false });
  });
  return out;
}

/** The old "Film Title (Year) | Show" example format, as a pattern. */
function formatAsPattern(format: string): string {
  if (!format.trim()) return '';
  if (/\{[a-z ]+\}/i.test(format)) return format.trim();
  if (/film title/i.test(format)) {
    const f = format.replace(/film title/i, '{film}');
    return (/\(\s*year\s*\)/i.test(f) ? f.replace(/\(\s*year\s*\)/i, '({year})') : f.replace(/\byear\b/i, '{year}')).trim();
  }
  return '';
}

/** Default title patterns for a show, with its old Title format first. */
export function defaultPatterns(profile: Pick<ShowProfile, 'titleFormat'>): string[] {
  const first = formatAsPattern(profile.titleFormat ?? '');
  return first ? [first, ...DEFAULT_TITLE_PATTERNS.filter((p) => p !== first)] : [...DEFAULT_TITLE_PATTERNS];
}

/** A show's rules with defaults filled in. Older saves carry over. */
export function rulesOf(show: Pick<Show, 'profile'>): DpRules {
  const p = show.profile;
  return {
    tone: p.tone ?? '',
    titlePatterns: p.titlePatterns?.length ? p.titlePatterns.filter((x) => x.trim()) : defaultPatterns(p),
    guestCredit: p.guestCredit ?? 'description',
    alwaysUse: lines(p.alwaysUse),
    neverUse: splitList(p.avoidWords).map((w) => w.toLowerCase()),
    swaps: parseSwaps(p.swapWords),
    voice: p.voice ?? 'show',
    allowQuestions: p.allowQuestions ?? true,
    allowExclamations: p.allowExclamations ?? false,
    openingLine: p.openingLine ?? DEFAULT_OPENING,
    signOff: p.signOff ?? '',
    links: p.links ?? '',
    summaryBlocks: blocks(p.summaryBlocks, DEFAULT_SUMMARY_BLOCKS),
    descriptionBlocks: blocks(p.descriptionBlocks, DEFAULT_DESCRIPTION_BLOCKS),
    titleMax: p.titleMaxChars || 70,
    summaryMax: p.summaryMaxChars || 600,
    descriptionMax: p.descriptionMaxChars || 1500,
    chapterTitleMax: p.chapterTitleMax || 50,
    hosts: splitList(p.hosts),
    names: lines(p.names),
  };
}

/** A full profile with every rule written out, for the Settings editor. */
export function filledProfile(profile: ShowProfile): ShowProfile {
  const r = rulesOf({ profile });
  return {
    ...profile,
    titlePatterns: r.titlePatterns,
    guestCredit: r.guestCredit,
    alwaysUse: profile.alwaysUse ?? '',
    swapWords: profile.swapWords ?? '',
    voice: r.voice,
    allowQuestions: r.allowQuestions,
    allowExclamations: r.allowExclamations,
    openingLine: r.openingLine,
    signOff: r.signOff,
    links: r.links,
    summaryBlocks: r.summaryBlocks,
    descriptionBlocks: r.descriptionBlocks,
    chapterTitleMax: r.chapterTitleMax,
    hosts: profile.hosts ?? '',
    names: profile.names ?? '',
  };
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function wordRe(w: string, flags = 'i'): RegExp {
  return new RegExp(`(^|[^A-Za-z0-9])(${escapeRe(w)})(?=$|[^A-Za-z0-9])`, flags);
}

export function hasNeverUse(text: string, r: DpRules): boolean {
  return r.neverUse.some((w) => wordRe(w).test(text));
}

/** Applies Swap words, keeping a capital first letter where the original had one. */
export function applySwaps(text: string, r: DpRules): string {
  let out = text;
  for (const [from, to] of r.swaps) {
    out = out.replace(wordRe(from, 'gi'), (_m, pre: string, word: string) => {
      const cap = word[0] !== word[0].toLowerCase();
      return pre + (cap ? to[0].toUpperCase() + to.slice(1) : to);
    });
  }
  return out;
}

/** Swap words plus the punctuation rules. */
export function applyTextRules(text: string, r: DpRules): string {
  let out = applySwaps(text, r);
  if (!r.allowExclamations) out = out.replace(/!+(?=\s|$)/g, '.').replace(/\.{2,}/g, '.').replace(/!+/g, '');
  return out;
}

/** Drops sentences that contain a Never use word. */
export function dropNeverUseSentences(text: string, r: DpRules): string {
  if (!r.neverUse.length) return text;
  return text
    .split('\n')
    .map((line) => {
      const parts = line.match(/[^.!?]+[.!?]*\s*/g) ?? [line];
      return parts.filter((s) => !hasNeverUse(s, r)).join('').trimEnd();
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Adds each Always use line that the text doesn't already contain, keeping it inside max. */
export function withAlwaysUse(text: string, r: DpRules, max: number, fit: (t: string, m: number) => string): string {
  const missing = r.alwaysUse.filter((a) => !text.toLowerCase().includes(a.toLowerCase()));
  if (!missing.length) return fit(text, max);
  const tail = missing.join(' ');
  const room = max ? max - tail.length - 2 : 0;
  if (max && room < 40) return fit(text, max);
  return `${max ? fit(text, room) : text}\n\n${tail}`;
}

const MONTHS = 'jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec|january|february|march|april|june|july|august|september|october|november|december';
const DAYS = 'mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun|monday|tuesday|wednesday|thursday|friday|saturday|sunday';

/**
 * True when a title says nothing about the episode: only a date, "live",
 * "stream", an episode number or the show's name.
 */
export function isDateOnly(title: string, showName = ''): boolean {
  let t = title.toLowerCase();
  if (showName) t = t.split(showName.toLowerCase()).join(' ');
  t = t
    .replace(new RegExp(`\\b(${MONTHS}|${DAYS})\\b\\.?`, 'g'), ' ')
    .replace(/\b(live|stream|streaming|livestream|live-stream|streamed|replay|episode|ep|part|untitled|vod|podcast|show|recording|session|edition|special|the|of|on|at|for|with|from)\b/g, ' ')
    .replace(/\b\d+(st|nd|rd|th)?\b/g, ' ')
    .replace(/[^a-z]+/g, ' ')
    .trim();
  return t.length === 0;
}

const VOICE_COVERS: Record<Voice, (show: string) => string> = {
  we: () => 'We get into',
  hosts: () => 'The hosts get into',
  show: (show) => `${show} gets into`,
};

/** "The episode covers" sentence start in the chosen voice. */
export function coversLead(r: DpRules, showName: string): string {
  return VOICE_COVERS[r.voice](showName);
}
