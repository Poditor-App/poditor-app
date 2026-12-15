/** Builds prompts for post-production writing and validates the results. */
import type { Chapter, Episode, Show } from './types.ts';
import { toPromptTranscript } from './captions.ts';
import { complete, extractJson } from './llm.ts';
import { formatTimestamp, parseTimestamp } from './util.ts';
import { contextChapters, contextDescription, contextKeywords, contextSummary, contextTitles, fit, fitSentences } from './contextWriter.ts';
import { applyTextRules, BLOCK_LABELS, dropNeverUseSentences, hasNeverUse, rulesOf, withAlwaysUse, type DpRules } from './dpRules.ts';
import { withNameFixes } from './nameFix.ts';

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
Follow the show's Digital Producer rules when they are given.
Reply with one JSON object only, no other text.`;

const GUEST_CREDIT: Record<DpRules['guestCredit'], string> = {
  description: 'Name guests in the summary and description, not in titles.',
  end: 'When there are guests, titles may end with "with" and their names.',
  featuring: 'When there are guests, titles may end with "ft." and their names.',
  never: 'Do not name guests in titles.',
};

const VOICE: Record<DpRules['voice'], string> = {
  we: 'Write as the hosts, using "we".',
  hosts: 'Refer to the hosts in the third person ("the hosts").',
  show: 'Refer to the show by its name rather than "we".',
};

/** The show's Digital Producer rules, written out for the AI. */
export function rulesText(show: Show, r: DpRules = rulesOf(show)): string[] {
  const lines: string[] = ['', "# Digital Producer rules"];
  if (r.tone) lines.push(`Tone: ${r.tone}`);
  if (r.hosts.length) lines.push(`Hosts: ${r.hosts.join(', ')}`);
  if (r.names.length) lines.push(`Names to spell exactly as written: ${r.names.join(', ')}`);
  lines.push(`Title patterns, in order of preference (pieces in braces are filled from the episode): ${r.titlePatterns.join(' ; ')}`);
  lines.push(GUEST_CREDIT[r.guestCredit]);
  lines.push(VOICE[r.voice]);
  if (!r.allowQuestions) lines.push('No questions in titles.');
  if (!r.allowExclamations) lines.push('No exclamation marks.');
  if (r.neverUse.length) lines.push(`Never use these words: ${r.neverUse.join(', ')}`);
  if (r.alwaysUse.length) lines.push(`Always include in the summary and description: ${r.alwaysUse.join(' | ')}`);
  if (r.swaps.length) lines.push(`Word choices: ${r.swaps.map(([a, b]) => `say "${b}" instead of "${a}"`).join(', ')}`);
  if (r.openingLine) lines.push(`Opening line: start the summary and description with "${r.openingLine.replace(/\{\s*show\s*\}/gi, show.name)}" when it fits.`);
  const order = (bs: DpRules['summaryBlocks']) => bs.filter((b) => b.on).map((b) => BLOCK_LABELS[b.id]).join(', ');
  lines.push(`Spotify summary parts, in order: ${order(r.summaryBlocks)}.`);
  lines.push(`YouTube description parts, in order: ${order(r.descriptionBlocks)}.`);
  if (r.signOff) lines.push(`Sign-off line, word for word: ${r.signOff.replace(/\{\s*show\s*\}/gi, show.name)}`);
  if (r.links) lines.push(`Links block, word for word:\n${r.links}`);
  return lines;
}

export function buildContext(show: Show, episode: Episode): string {
  const lines: string[] = [];
  lines.push(`# Show: ${show.name}`);
  lines.push(...rulesText(show));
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
        }${f.writers?.length ? `, written by ${f.writers.join(', ')}` : ''}${f.characters?.length ? `, characters ${f.characters.slice(0, 6).join(', ')}` : ''}`,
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
  const r = rulesOf(show);
  const p = { titleMaxChars: r.titleMax, summaryMaxChars: r.summaryMax, descriptionMaxChars: r.descriptionMax };
  switch (section) {
    case 'titles':
      return `Write 5 different episode title options, each at most ${p.titleMaxChars} characters.
Each title should make someone who has never heard the show want to click, and should be easy to find in search: put the film or main subject near the start, spelled exactly as in the plan.
Base each one on something specific from this episode, such as the hottest take, a verdict, a surprising moment or a strong quote from the transcript. Make the 5 options take different angles.
Follow the show's title patterns where they fit, filled with this episode's film, topic and other details.\nAvoid clickbait, vague teasers, ALL CAPS, and filler like "Episode", "Discussion" or "Review" on its own. Return {"titles": ["...", "..."]}.`;
    case 'spotifySummary':
      return `Write the Spotify episode summary: at most ${p.summaryMaxChars} characters, one or two short paragraphs, plain text with no links or timestamps. Open with what the episode is about and why it is worth a listen, naming the film or main subject in the first sentence. Then cover the main points and where the hosts landed, using specifics from the transcript. Return {"text": "..."}.`;
    case 'youtubeDescription':
      return `Write the YouTube description body: at most ${p.descriptionMaxChars} characters. Open with two sentences that say what the episode covers, then a short list of the main topics. Do not include chapters or hashtags; those are added separately. Return {"text": "..."}.`;
    case 'chapters':
      return `Write YouTube chapters for the video, which is about ${formatTimestamp(durationSec)} long. The first chapter must start at 00:00. Use the transcript timestamps for where each topic actually starts. Each chapter must be at least 10 seconds long, and aim for one chapter every 5 to 15 minutes. Titles should be short (at most ${r.chapterTitleMax} characters). Return {"chapters": [{"time": "00:00", "title": "..."}]}.`;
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
export function writeFromContext(section: Section, show: Show, episode: Episode, rules: DpRules = rulesOf(show)): SectionResult {
  switch (section) {
    case 'titles':
      return { section, titles: contextTitles(show, episode, rules) };
    case 'spotifySummary':
      return { section, text: contextSummary(show, episode, rules) };
    case 'youtubeDescription':
      return { section, text: contextDescription(show, episode, rules) };
    case 'chapters':
      return { section, chapters: contextChapters(episode, rules) };
    case 'keywords':
      return { section, keywords: contextKeywords(show, episode, rules) };
  }
}

/** Writes one section: from context by default, or with the user's AI provider when useAi is on. */
export async function generateSection(section: Section, show: Show, original: Episode, useAi = false): Promise<SectionResult> {
  const episode = withNameFixes(original);
  if (!useAi) return writeFromContext(section, show, episode);
  return applyRules(await writeWithAi(section, show, episode), rulesOf(show));
}

/** Never use, Swap words, punctuation and length limits, applied to what the AI sent back. */
export function applyRules(r: SectionResult, rules: DpRules): SectionResult {
  switch (r.section) {
    case 'titles': {
      const titles = r.titles
        .map((t) => fit(applyTextRules(t, rules), rules.titleMax))
        .filter((t) => t && !hasNeverUse(t, rules) && (rules.allowQuestions || !/\?\s*$/.test(t)));
      if (!titles.length) throw new Error('Every title Digital Producer wrote broke a rule (Never use or Questions in titles). Try again.');
      return { section: 'titles', titles };
    }
    case 'spotifySummary':
    case 'youtubeDescription': {
      const max = r.section === 'spotifySummary' ? rules.summaryMax : rules.descriptionMax;
      return { section: r.section, text: withAlwaysUse(dropNeverUseSentences(applyTextRules(r.text, rules), rules), rules, max, fitSentences) };
    }
    case 'chapters':
      return { section: 'chapters', chapters: r.chapters.map((c) => ({ ...c, title: fit(applyTextRules(c.title, rules), rules.chapterTitleMax) })) };
    case 'keywords':
      return { section: 'keywords', keywords: r.keywords.map((k) => applyTextRules(k, rules)).filter((k) => !hasNeverUse(k, rules)) };
  }
}

async function writeWithAi(section: Section, show: Show, episode: Episode): Promise<SectionResult> {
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
