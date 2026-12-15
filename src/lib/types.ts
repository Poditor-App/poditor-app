export type EpisodeStatus =
  | 'Idea'
  | 'Planned'
  | 'Scheduled'
  | 'Streamed'
  | 'Transcribed'
  | 'Ready'
  | 'Published';

export const PRE_STATUSES: EpisodeStatus[] = ['Idea', 'Planned', 'Scheduled'];
export const POST_STATUSES: EpisodeStatus[] = ['Streamed', 'Transcribed', 'Ready', 'Published'];
export const ALL_STATUSES: EpisodeStatus[] = [...PRE_STATUSES, ...POST_STATUSES];

export type GuestCredit = 'description' | 'end' | 'featuring' | 'never';
export type Voice = 'we' | 'hosts' | 'show';
export type BlockId = 'opening' | 'guests' | 'notes' | 'rundown' | 'films' | 'signoff' | 'links';
export interface DescBlock {
  id: BlockId;
  on: boolean;
}

/**
 * A show's Digital Producer rules (Settings > Digital Producer). The first six
 * fields date from the old Writing profile. The rest are optional so older
 * saves still load; rulesOf() in dpRules.ts fills in the defaults.
 */
export interface ShowProfile {
  /** Free-text tone note, passed to AI when Use AI is on. */
  tone: string;
  /** Old single Title format. Becomes the first title pattern. */
  titleFormat: string;
  /** Never use: comma separated. */
  avoidWords: string;
  titleMaxChars: number;
  summaryMaxChars: number;
  descriptionMaxChars: number;
  titlePatterns?: string[];
  guestCredit?: GuestCredit;
  /** Always use: one word or line per line. */
  alwaysUse?: string;
  /** Swap words: one "from > to" pair per line. */
  swapWords?: string;
  voice?: Voice;
  allowQuestions?: boolean;
  allowExclamations?: boolean;
  openingLine?: string;
  signOff?: string;
  links?: string;
  summaryBlocks?: DescBlock[];
  descriptionBlocks?: DescBlock[];
  chapterTitleMax?: number;
  /** The show's hosts, one per line or comma separated. Used for name fixes. */
  hosts?: string;
  /** Extra names for name fixes, one per line. */
  names?: string;
}

export interface Show {
  id: string;
  name: string;
  /** Channel URL, @handle, channel ID, or playlist URL/ID. */
  youtubeSource: string;
  /** Resolved uploads or playlist ID used to list videos. */
  youtubePlaylistId?: string;
  profile: ShowProfile;
  filmLookup: boolean;
  checklistTemplate: string[];
  driveFolderId?: string;
  /** The show's podcast RSS feed (Spotify for Creators: Settings > Distribution). */
  rssUrl?: string;
  /** What Poditor last read from the feed, for the show header. */
  feed?: FeedSummary;
  createdAt: string;
}

export interface FeedEpisode {
  guid: string;
  title: string;
  pubDate: string; // ISO
  link?: string;
}

export interface FeedSummary {
  title: string;
  author: string;
  description: string;
  image?: string;
  link?: string;
  categories: string[];
  explicit: boolean;
  language?: string;
  episodeCount: number;
  latest?: FeedEpisode;
  fetchedAt: string;
}

export interface Segment {
  id: string;
  title: string;
  minutes: number;
  points: string;
}

export interface ResearchLink {
  id: string;
  url: string;
  note: string;
}

export interface Film {
  tmdbId: number;
  title: string;
  year?: string;
  posterPath?: string | null;
  director?: string;
  cast: string[];
  /** Writers and character names. Missing on films added before v0.5.0. */
  writers?: string[];
  characters?: string[];
  runtime?: number | null;
  overview?: string;
}

export interface Cue {
  start: number; // seconds
  end: number;
  text: string;
}

export interface Transcript {
  videoId: string;
  trackKind: string;
  language: string;
  cues: Cue[];
  fetchedAt: string;
}

export interface NameFix {
  /** What the captions say, lower case, words separated by single spaces. */
  from: string;
  to: string;
  status: 'accepted' | 'rejected';
}

export interface Chapter {
  start: number;
  title: string;
}

export interface AiOutput {
  titles: string[];
  chosenTitle: string;
  spotifySummary: string;
  youtubeDescription: string;
  chapters: Chapter[];
  keywords: string[];
}

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface Episode {
  id: string;
  showId: string;
  workingTitle: string;
  topic: string;
  airDate: string;
  guests: string;
  status: EpisodeStatus;
  notes: string;
  rundown: Segment[];
  research: ResearchLink[];
  films: Film[];
  videoId?: string;
  videoTitle?: string;
  transcript?: Transcript;
  /** Name fixes accepted or rejected on the Transcript card. */
  nameFixes?: NameFix[];
  ai: AiOutput;
  checklist: ChecklistItem[];
  driveFolderId?: string;
  driveDocId?: string;
  /** Set when the episode was found in the show's RSS feed. */
  published?: { title: string; date: string; guid: string; link?: string };
  /** Where this episode is published, one record per provider (see providers/types.ts). */
  destinations?: Destinations;
  /** Written by the server: who last changed each part of the episode. */
  edits?: Partial<Record<string, { by: string; email?: string; at: string }>>;
  /** Written by the server: guests who approved the plan and rundown, by email. */
  approvals?: Record<string, { name: string; at: string }>;
  createdAt: string;
  updatedAt: string;
}

export interface AppData {
  version: 1;
  shows: Show[];
  episodes: Episode[];
  updatedAt: string;
}

export type LlmProvider = 'anthropic' | 'openai' | 'gemini';

export interface LlmSettings {
  provider: LlmProvider;
  model: string;
}

// ---- Publishing destinations ----

/** The YouTube fields Poditor can update. Chapters live inside the description. */
export type YouTubeField = 'title' | 'description' | 'tags';

export interface YouTubeMetadata {
  title: string;
  description: string;
  tags: string[];
  categoryId: string;
}

export interface YouTubeSnapshot {
  id: string;
  /** When the update was approved (ISO). Snapshots are deleted 30 days after this. */
  at: string;
  by: string;
  videoId: string;
  channel: string;
  fields: YouTubeField[];
  /** Values on YouTube right before the update. */
  before: Pick<YouTubeMetadata, YouTubeField>;
  /** Per field: updated, or the reason it did not stick. */
  result: Partial<Record<YouTubeField, 'updated' | 'not updated'>>;
  error?: string;
}

export interface YouTubeDestination {
  videoId: string;
  /** Text the user changed for YouTube only. Empty means "use the episode's Digital Producer text". */
  overrides: Partial<Record<YouTubeField, string>>;
  snapshots: YouTubeSnapshot[];
  lastPushAt?: string;
}

export interface Destinations {
  youtube?: YouTubeDestination;
}
