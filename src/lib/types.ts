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

export interface ShowProfile {
  tone: string;
  titleFormat: string;
  avoidWords: string;
  titleMaxChars: number;
  summaryMaxChars: number;
  descriptionMaxChars: number;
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
  ai: AiOutput;
  checklist: ChecklistItem[];
  driveFolderId?: string;
  driveDocId?: string;
  /** Set when the episode was found in the show's RSS feed. */
  published?: { title: string; date: string; guid: string; link?: string };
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
