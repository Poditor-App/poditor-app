/** Builds prompts for post-production writing and validates the results. */
import type { Chapter, Episode, Show } from './types.ts';
import { toPromptTranscript } from './captions.ts';
import { complete, extractJson } from './llm.ts';
import { formatTimestamp, parseTimestamp } from './util.ts';
import { contextChapters, contextDescription, contextKeywords, contextSummary, contextTitles } from './contextWriter.ts';

export type Section = 'titles' | 'spotifySummary' | 'youtubeDescription' | 'chapters' | 'keywords';

export const SECTION_LABELS: Record<Section, string> = {
  titles: 'Title options',
  spotifySummary: 'Spotify summary',
  youtubeDescription: 'YouTube description',
  chapters: 'Chapters',
  keywords: 'Keywords',
};

const SYSTEM = `You write publishing copy for a podcast that streams live on YouTube and is published on Spotify.
Work only from the transcript and plan you are given. Do not invent guests, films, facts or quotes.
Spell people, films and places exactly as they appear in the plan and film details, even when the transcript spells them differently, since the transcript comes from auto captions.
Write like a person, not a marketer: plain words, no hype, no em dashes, no emoji.
Be specific to this episode. Name the films, people and ideas actually discussed, and use the best moments and opinions from the transcript, not generic phrases that could fit any episode.
Follow the show's tone and title format when they are given.
Reply with one JSON object only, no other text.`;

export function buildContext(show: Show, episode: Episode): string {
  const p = show.profile;
  const lines: string[] = [];
  lines.push(`# Show: ${show.name}`);
  if (p.tone) lines.push(`Tone: ${p.tone}`);
  if (p.titleFormat) lines.push(`Title format: ${p.titleFormat}`);
  if (p.avoidWords) lines.push(`Never use these words: ${p.avoidWords}`);
  lines.push('', '# Episode plan');
  lines.push(`Working title: ${episode.workingTitle}`);
  if (episode.topic) lines.push(`Topic: ${episode.topic}`);
  if (episode.guests) lines.push(`Guests: ${episode.guests}`);
  if (episode.airDate) lines.push(`Air date: ${episode.airDate}`);
  if (episode.rundown.length) {
    lines.push('Rundown:');
    episode.rundown.forEach((s) => lines.push(`- ${s.title} (${s.minutes} min)${s.points ? `: ${s.points}` : ''}`));
  }
  if (episode.notes) lines.push(`Notes: ${episode.notes}`);
  if (episode.films.length) {
    lines.push('', '# Films discussed');
    episode.films.forEach((f) => {
      lines.push(
        `- ${f.title}${f.year ? ` (${f.year})` : ''}${f.director ? `, directed by ${f.director}` : ''}${
          f.cast.length ? `, starring ${f.cast.slice(0, 6).join(', ')}` : ''
        }`,
      );
    });
  }
  if (episode.transcript) {
    lines.push('', '# Transcript (auto captions, [mm:ss] or [h:mm:ss] timestamps)');
    lines.push(toPromptTranscript(episode.transcript.cues));
  }
  return lines.join('\n');
}

function instructions(section: Section, show: Show, durationSec: number): string {
  const p = show.profile;
  switch (section) {
    case 'titles':
      return `Write 5 different episode title options, each at most ${p.titleMaxChars} characters.
Each title should make someone who has never heard the show want to click, and should be easy to find in search: put the film or main subject near the start, spelled exactly as in the plan.
Base each one on something specific from this episode, such as the hottest take, a verdict, a surprising moment or a strong quote from the transcript. Make the 5 options take different angles.
${p.titleFormat ? `Fit every title to the show's title format: ${p.titleFormat}.\n` : ''}Avoid clickbait, vague teasers, ALL CAPS, and filler like "Episode", "Discussion" or "Review" on its own. Return {"titles": ["...", "..."]}.`;
    case 'spotifySummary':
      return `Write the Spotify episode summary: at most ${p.summaryMaxChars} characters, one or two short paragraphs, plain text with no links or timestamps. Open with what the episode is about and why it is worth a listen, naming the film or main subject in the first sentence. Then cover the main points and where the hosts landed, using specifics from the transcript. Return {"text": "..."}.`;
    case 'youtubeDescription':
      return `Write the YouTube description body: at most ${p.descriptionMaxChars} characters. Open with two sentences that say what the episode covers, then a short list of the main topics. Do not include chapters or hashtags; those are added separately. Return {"text": "..."}.`;
    case 'chapters':
      return `Write YouTube chapters for the video, which is about ${formatTimestamp(durationSec)} long. The first chapter must start at 00:00. Use the transcript timestamps for where each topic actually starts. Each chapter must be at least 10 seconds long, and aim for one chapter every 5 to 15 minutes. Titles should be short (under 50 characters). Return {"chapters": [{"time": "00:00", "title": "..."}]}.`;
    case 'keywords':
      return 'Write 10 to 15 search keywords and phrases for this episode, lower case, most important first. Return {"keywords": ["..."]}.';
  }
}

export function normalizeChapters(raw: { time: string; title: string }[], durationSec: number): Chapter[] {
  const parsed = raw
    .map((c) => ({ start: parseTimestamp(String(c.time)), title: String(c.title ?? '').trim() }))
    .filter((c) => !Number.isNaN(c.start) && c.title && (durationSec === 0 || c.start < durationSec))
    .sort((a, b) => a.start - b.start);
  const out: Chapter[] = [];
  for (const c of parsed) {
    const prev = out[out.length - 1];
    if (prev && c.start - prev.start < 10) continue;
    out.push(c);
  }
  if (out.length) out[0].start = 0;
  return out;
}

export function chaptersToText(chapters: Chapter[]): string {
  const long = chapters.some((c) => c.start >= 3600);
  return chapters.map((c) => `${formatTimestamp(c.start, long)} ${c.title}`).join('\n');
}

export function textToChapters(text: string): Chapter[] {
  return text
    .split('\n')
    .map((line) => line.trim().match(/^(\d{1,2}(?::\d{2}){1,2})\s+[-–]?\s*(.+)$/))
    .filter((m): m is RegExpMatchArray => !!m)
    .map((m) => ({ start: parseTimestamp(m[1]), title: m[2].trim() }));
}

export type SectionResult =
  | { section: 'titles'; titles: string[] }
  | { section: 'spotifySummary' | 'youtubeDescription'; text: string }
  | { section: 'chapters'; chapters: Chapter[] }
  | { section: 'keywords'; keywords: string[] };

/** Writes one section from the episode's own context, with no AI. */
export function writeFromContext(section: Section, show: Show, episode: Episode): SectionResult {
  switch (section) {
    case 'titles':
      return { section, titles: contextTitles(show, episode) };
    case 'spotifySummary':
      return { section, text: contextSummary(show, episode) };
    case 'youtubeDescription':
      return { section, text: contextDescription(show, episode) };
    case 'chapters':
      return { section, chapters: contextChapters(episode) };
    case 'keywords':
      return { section, keywords: contextKeywords(show, episode) };
  }
}

/** Writes one section: from context by default, or with the user's AI provider when useAi is on. */
export async function generateSection(section: Section, show: Show, episode: Episode, useAi = false): Promise<SectionResult> {
  if (!useAi) return writeFromContext(section, show, episode);
  const cues = episode.transcript?.cues ?? [];
  const duration = cues.length ? cues[cues.length - 1].end : 0;
  if (section === 'chapters' && !cues.length) throw new Error('Chapters need the transcript first.');
  const prompt = `${buildContext(show, episode)}\n\n# Task\n${instructions(section, show, duration)}`;
  const reply = await complete(SYSTEM, prompt, section === 'youtubeDescription' ? 3000 : 2000);
  const json = extractJson<Record<string, unknown>>(reply);
  const empty = () => new Error('Digital Producer came back empty. Try again.');
  switch (section) {
    case 'titles': {
      const titles = Array.isArray(json.titles) ? json.titles.map(String).filter(Boolean).slice(0, 5) : [];
      if (!titles.length) throw empty();
      return { section, titles };
    }
    case 'spotifySummary':
    case 'youtubeDescription': {
      const text = typeof json.text === 'string' ? json.text.trim() : '';
      if (!text) throw empty();
      return { section, text };
    }
    case 'chapters': {
      const chapters = normalizeChapters(Array.isArray(json.chapters) ? (json.chapters as { time: string; title: string }[]) : [], duration);
      if (!chapters.length) throw empty();
      return { section, chapters };
    }
    case 'keywords': {
      const keywords = Array.isArray(json.keywords) ? json.keywords.map(String).filter(Boolean) : [];
      if (!keywords.length) throw empty();
      return { section, keywords };
    }
  }
}
