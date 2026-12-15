/**
 * Pure helpers for YouTube metadata updates: building the proposed values,
 * checking YouTube's limits, and merging approved changes into the video's
 * current snippet without losing anything. No browser APIs, so they are unit tested.
 */
import type { Chapter, Episode, YouTubeDestination, YouTubeField, YouTubeMetadata } from './types.ts';
import { formatTimestamp } from './util.ts';

/** Chapter lines for a YouTube description: 00:00 first, hours only where needed (1:08:00). */
function chaptersToText(chapters: Chapter[]): string {
  return chapters.map((c) => `${formatTimestamp(c.start)} ${c.title}`).join('\n');
}

export const TITLE_MAX = 100;
export const DESCRIPTION_MAX = 5000;
export const TAGS_MAX = 500;
export const SNAPSHOT_DAYS = 30;
export const FIELDS: YouTubeField[] = ['title', 'description', 'tags'];
export const FIELD_LABELS: Record<YouTubeField, string> = {
  title: 'Title',
  description: 'Description and chapters',
  tags: 'Tags',
};

/** The snippet as YouTube returns it. Only the fields Poditor sends back are typed. */
export interface Snippet {
  title: string;
  description?: string;
  tags?: string[];
  categoryId: string;
  defaultLanguage?: string;
  defaultAudioLanguage?: string;
  channelId?: string;
  channelTitle?: string;
  [other: string]: unknown;
}

export function fromSnippet(s: Snippet): YouTubeMetadata {
  return { title: s.title ?? '', description: s.description ?? '', tags: s.tags ?? [], categoryId: s.categoryId ?? '' };
}

/** Description body plus the chapter list, the way YouTube expects chapters. */
export function composeDescription(body: string, chapters: Chapter[]): string {
  const text = body.trim();
  if (!chapters.length) return text;
  return `${text}${text ? '\n\n' : ''}${chaptersToText(chapters)}`;
}

/** YouTube counts tags with spaces as if quoted, plus one separator between tags. */
export function tagsLength(tags: string[]): number {
  return tags.reduce((n, t, i) => n + t.length + (/\s/.test(t) ? 2 : 0) + (i ? 1 : 0), 0);
}

/** Cleans tags and keeps as many as fit in YouTube's 500 characters, in order. */
export function fitTags(raw: string[]): { tags: string[]; dropped: number } {
  const seen = new Set<string>();
  const clean = raw
    .map((t) => t.replace(/[<>,]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((t) => t.length > 1 && t.length <= 100 && !seen.has(t.toLowerCase()) && (seen.add(t.toLowerCase()), true));
  const tags: string[] = [];
  for (const t of clean) if (tagsLength([...tags, t]) <= TAGS_MAX) tags.push(t);
  return { tags, dropped: clean.length - tags.length };
}

export function tagsToText(tags: string[]): string {
  return tags.join(', ');
}

export function textToTags(text: string): string[] {
  return text.split(/[,\n]/).map((t) => t.trim()).filter(Boolean);
}

/** What Poditor proposes for each field, as editable text. Overrides win over Digital Producer text. */
export function proposedText(episode: Episode, dest?: YouTubeDestination): Record<YouTubeField, string> {
  const o = dest?.overrides ?? {};
  return {
    title: o.title ?? episode.ai.chosenTitle,
    description: o.description ?? composeDescription(episode.ai.youtubeDescription, episode.ai.chapters),
    tags: o.tags ?? tagsToText(fitTags(episode.ai.keywords).tags),
  };
}

/** Turns the editable text into the values YouTube will get. */
export function parseProposed(text: Record<YouTubeField, string>): Pick<YouTubeMetadata, YouTubeField> {
  return { title: text.title.trim(), description: text.description.trim(), tags: textToTags(text.tags) };
}

/** Problems that would make YouTube reject the field, or break chapters. Empty list means OK. */
export function validateField(field: YouTubeField, value: Pick<YouTubeMetadata, YouTubeField>): string[] {
  const errors: string[] = [];
  if (field === 'title') {
    if (!value.title) errors.push('The title is empty.');
    if (value.title.length > TITLE_MAX) errors.push(`YouTube titles can be at most ${TITLE_MAX} characters.`);
    if (/[<>]/.test(value.title)) errors.push('YouTube does not allow < or > in titles.');
  }
  if (field === 'description') {
    if (value.description.length > DESCRIPTION_MAX) errors.push(`YouTube descriptions can be at most ${DESCRIPTION_MAX.toLocaleString()} characters.`);
    if (/[<>]/.test(value.description)) errors.push('YouTube does not allow < or > in descriptions.');
    errors.push(...chapterProblems(value.description));
  }
  if (field === 'tags') {
    if (tagsLength(value.tags) > TAGS_MAX) errors.push(`Tags can use at most ${TAGS_MAX} characters in total.`);
    if (value.tags.some((t) => /[<>]/.test(t))) errors.push('YouTube does not allow < or > in tags.');
  }
  return errors;
}

/** Reads timestamp lines like "00:00 Intro" or "1:02:03 Verdict" from a description. */
export function chaptersInText(text: string): number[] {
  return text
    .split('\n')
    .map((line) => line.trim().match(/^\(?(\d{1,2}(?::\d{2}){1,2})\)?\s+\S/))
    .filter((m): m is RegExpMatchArray => !!m)
    .map((m) => m[1].split(':').reduce((acc, p) => acc * 60 + Number(p), 0));
}

/** YouTube's chapter rules: first at 00:00, at least three, ascending, each at least 10 seconds. */
export function chapterProblems(description: string): string[] {
  const starts = chaptersInText(description);
  if (starts.length === 0) return [];
  const out: string[] = [];
  if (starts[0] !== 0) out.push('Chapters must start at 00:00.');
  if (starts.length < 3) out.push('YouTube needs at least three chapters.');
  for (let i = 1; i < starts.length; i++) {
    if (starts[i] <= starts[i - 1]) {
      out.push('Chapter times must go up in order.');
      break;
    }
    if (starts[i] - starts[i - 1] < 10) {
      out.push('Each chapter must be at least 10 seconds long.');
      break;
    }
  }
  return out;
}

export function sameValue(field: YouTubeField, a: Pick<YouTubeMetadata, YouTubeField>, b: Pick<YouTubeMetadata, YouTubeField>): boolean {
  if (field === 'tags') return a.tags.length === b.tags.length && a.tags.every((t, i) => t === b.tags[i]);
  return a[field] === b[field];
}

/** Fields whose YouTube value differs between two reads. */
export function changedFields(before: YouTubeMetadata, after: YouTubeMetadata): YouTubeField[] {
  return FIELDS.filter((f) => !sameValue(f, before, after));
}

/** Snippet fields YouTube lets a client set. Everything else in the snippet is read only. */
const WRITABLE = ['title', 'description', 'tags', 'categoryId', 'defaultLanguage', 'defaultAudioLanguage'] as const;

/**
 * Builds the snippet to send: starts from the video's current snippet (read
 * right before sending), copies every writable field as it is, and replaces
 * only the approved fields. YouTube clears description and tags and resets the
 * audio language when they are left out, so they are always sent.
 */
export function mergeSnippet(
  current: Snippet,
  approved: Partial<Pick<YouTubeMetadata, YouTubeField>>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of WRITABLE) if (current[k] !== undefined) out[k] = current[k];
  out.title = current.title;
  out.categoryId = current.categoryId;
  out.description = current.description ?? '';
  out.tags = current.tags ?? [];
  for (const f of FIELDS) if (approved[f] !== undefined) out[f] = approved[f];
  return out;
}

export function snapshotExpired(at: string, now = Date.now()): boolean {
  return now - Date.parse(at) > SNAPSHOT_DAYS * 86_400_000;
}
