/**
 * Name spelling fixes for auto captions. Finds words in the transcript that
 * sound or look like a name Digital Producer knows (film cast, characters,
 * director and writers, the episode's guests, the show's hosts and the Names
 * list) and offers them as fixes to accept or reject. No AI involved.
 */
import type { Cue, Episode, NameFix, Show } from './types.ts';
import { rulesOf, splitList } from './dpRules.ts';

export interface NameSuggestion {
  from: string;
  to: string;
  count: number;
  /** Where the first match is said, in seconds. */
  at: number;
}

interface Token {
  word: string;
  cue: number;
  start: number;
  end: number;
}

/** Words of the transcript with where each sits in its caption line. */
function tokenize(cues: Cue[]): Token[] {
  const out: Token[] = [];
  cues.forEach((c, i) => {
    const re = /[A-Za-z][A-Za-z']*/g;
    let m: RegExpExecArray | null;
    const text = plain(c.text);
    while ((m = re.exec(text))) {
      // "Man's" is matched as "man", and the "'s" stays in the line.
      const core = m[0].replace(/'s$/i, '');
      const word = core.toLowerCase().replace(/'/g, '');
      if (word) out.push({ word, cue: i, start: m.index, end: m.index + core.length });
    }
  });
  return out;
}

/** Drops accents one character at a time, so positions in the line stay the same. */
function plain(s: string): string {
  return Array.from(s, (ch) => (ch.length === 1 ? ch.normalize('NFD')[0] : ch)).join('');
}

function nameWords(name: string): string[] {
  const ws = (plain(name).toLowerCase().match(/[a-z][a-z']*/g) ?? []).map((w) => w.replace(/'/g, ''));
  return ws.length > 1 && ws[0] === 'the' ? ws.slice(1) : ws;
}

/** A rough English sound key: similar-sounding spellings share a key. */
export function soundKey(word: string): string {
  let w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return '';
  w = w
    .replace(/^kn|^gn|^pn|^wr/, (m) => m[1])
    .replace(/^x/, 's')
    .replace(/^sean/, 'shawn')
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/sch/g, 'sk')
    .replace(/sh|ch/g, 'x')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/[cq]/g, 'k')
    .replace(/dg(?=[eiy])/g, 'j')
    .replace(/gh(?![aeiou])/g, '')
    .replace(/th/g, '0')
    .replace(/z/g, 's')
    .replace(/v/g, 'f');
  const first = w[0];
  const rest = w
    .slice(1)
    .replace(/[aeiouyhw]/g, '')
    .replace(/(.)\1+/g, '$1');
  return (/[aeiou]/.test(first) ? 'a' : first) + rest;
}

function lev(a: string, b: string): number {
  if (a === b) return 0;
  const prev = new Array(b.length + 1).fill(0).map((_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

function similarity(a: string, b: string): number {
  const n = Math.max(a.length, b.length);
  return n ? 1 - lev(a, b) / n : 1;
}

/** How alike two spellings are, by letters and by sound, from 0 to 1. */
function score(said: string[], name: string[]): number {
  const a = said.join('');
  const b = name.join('');
  const keyA = said.map(soundKey).join('');
  const keyB = name.map(soundKey).join('');
  return Math.max(similarity(a, b), keyA === keyB ? 0.95 : similarity(keyA, keyB) - 0.05);
}

/** Words that are never taken for a name, however close they look. */
const COMMON = new Set(
  `the and but for with that this was were have from they them then than there their what when where which while would could
should about after again also because been before being both down each few more most other some such only over same very
just like know think really right well yeah okay good great love movie movies film films scene scenes actor actress director
story people thing things time year years make made said says going gonna watch watched watching show episode heat stone
pine hardy wood woods young king black white green brown gray grey rock bell hall moore more less best rest west north south`.split(/\s+/),
);

/** Every name Digital Producer knows for this episode. */
export function knownNames(show: Show, episode: Episode): string[] {
  const r = rulesOf(show);
  const names: string[] = [];
  episode.films.forEach((f) => {
    names.push(...f.cast);
    if (f.director) names.push(...f.director.split(/\s*,\s*/));
    names.push(...(f.writers ?? []), ...(f.characters ?? []));
    names.push(f.title);
  });
  names.push(
    ...episode.guests
      .split(/[,;\n]/)
      .map((g) => g.replace(/\(.*?\)/g, '').trim())
      .flatMap((g) => g.split(/\s+(?:and|&)\s+/i)),
  );
  names.push(...r.hosts, ...r.names, ...splitList(show.name));
  const seen = new Set<string>();
  return names
    .map((n) => n.replace(/\s+/g, ' ').trim())
    .filter((n) => {
      const k = n.toLowerCase();
      if (!n || seen.has(k) || nameWords(n).join('').length < 4) return false;
      seen.add(k);
      return true;
    });
}

const MIN_SCORE = 0.72;

/**
 * Finds likely misspellings of known names. Full names are matched over the
 * same number of words or one more (captions often split a name). A lone
 * surname is only offered when the film or that person's first name is said
 * nearby, since surnames are often ordinary words too.
 */
export function findNameFixes(show: Show, episode: Episode, decided: NameFix[] = episode.nameFixes ?? []): NameSuggestion[] {
  const cues = episode.transcript?.cues ?? [];
  if (!cues.length) return [];
  const tokens = tokenize(cues);
  const names = knownNames(show, episode).map((n) => ({ name: n, words: nameWords(n) })).filter((n) => n.words.length);
  const skip = new Set(decided.map((d) => `${d.from}|${d.to.toLowerCase()}`));
  const exact = new Set(names.map((n) => n.words.join(' ')));
  const found = new Map<string, NameSuggestion>();
  const used = new Set<number>();
  const firstLetter = (w: string) => soundKey(w)[0];
  const filmWords = new Set(episode.films.flatMap((f) => nameWords(f.title)).filter((w) => w.length >= 4 && !COMMON.has(w)));

  const near = (i: number, words: Set<string>) => {
    for (let k = Math.max(0, i - 60); k < Math.min(tokens.length, i + 60); k++) if (words.has(tokens[k].word)) return true;
    return false;
  };

  const add = (i: number, len: number, to: string) => {
    const from = tokens.slice(i, i + len).map((t) => t.word).join(' ');
    if (exact.has(from) || skip.has(`${from}|${to.toLowerCase()}`)) return false;
    const key = `${from}|${to}`;
    const s = found.get(key);
    if (s) s.count++;
    else found.set(key, { from, to, count: 1, at: cues[tokens[i].cue].start });
    for (let k = i; k < i + len; k++) used.add(k);
    return true;
  };

  for (let i = 0; i < tokens.length; i++) {
    if (used.has(i)) continue;
    const w = tokens[i].word;
    let best: { len: number; to: string; s: number } | null = null;
    let exactLen = 0;
    names: for (const n of names) {
      if (firstLetter(w) !== firstLetter(n.words[0])) continue;
      for (const len of n.words.length > 1 ? [n.words.length, n.words.length + 1] : [1, 2]) {
        if (i + len > tokens.length) continue;
        const said = tokens.slice(i, i + len).map((t) => t.word);
        if (said.join(' ') === n.words.join(' ')) {
          exactLen = len;
          break names;
        }
        const a = said.join('');
        const b = n.words.join('');
        if (Math.abs(a.length - b.length) > Math.max(3, b.length * 0.4)) continue;
        if (said.some((x, k) => COMMON.has(x) && x !== n.words[k])) continue;
        if (n.words.length === 1 && len === 1 && (COMMON.has(w) || w.length < 4)) continue;
        const s = score(said, n.words);
        if (s >= MIN_SCORE && (!best || s > best.s)) best = { len, to: n.name, s };
      }
    }
    if (exactLen) {
      i += exactLen - 1;
      continue;
    }
    if (best) {
      add(i, best.len, best.to);
      i += best.len - 1;
      continue;
    }
    // A lone surname, offered only when the person or the film comes up nearby.
    if (w.length < 5 || COMMON.has(w)) continue;
    for (const n of names) {
      if (n.words.length < 2) continue;
      const last = n.words[n.words.length - 1];
      if (last === w || firstLetter(w) !== firstLetter(last) || Math.abs(w.length - last.length) > 3) continue;
      if (score([w], [last]) < 0.78) continue;
      const context = new Set([...filmWords, n.words[0]]);
      if (!near(i, context)) continue;
      if (add(i, 1, n.name.split(' ').slice(-1)[0])) break;
    }
  }
  return [...found.values()].sort((a, b) => b.count - a.count || a.at - b.at);
}

/** The transcript with accepted name fixes applied. YouTube's copy is never changed. */
export function applyNameFixes(cues: Cue[], fixes: NameFix[]): Cue[] {
  const accepted = fixes.filter((f) => f.status === 'accepted' && f.from.trim());
  if (!accepted.length || !cues.length) return cues;
  const tokens = tokenize(cues);
  const edits: { cue: number; start: number; end: number; text: string }[] = [];
  for (let i = 0; i < tokens.length; i++) {
    for (const f of accepted) {
      const words = f.from.split(' ');
      if (i + words.length > tokens.length) continue;
      if (!words.every((w, k) => tokens[i + k].word === w)) continue;
      // Put the name where the first word was and remove the rest.
      edits.push({ cue: tokens[i].cue, start: tokens[i].start, end: tokens[i].end, text: f.to });
      for (let k = 1; k < words.length; k++) {
        const t = tokens[i + k];
        const prev = tokens[i + k - 1];
        const from = t.cue === prev.cue ? prev.end : 0;
        edits.push({ cue: t.cue, start: t.cue === prev.cue ? from : t.start, end: t.end, text: '' });
      }
      i += words.length - 1;
      break;
    }
  }
  if (!edits.length) return cues;
  const out = cues.map((c) => ({ ...c }));
  // Apply from the end of each line so earlier positions stay valid.
  edits
    .sort((a, b) => a.cue - b.cue || b.start - a.start)
    .forEach((e) => {
      const c = out[e.cue];
      c.text = c.text.slice(0, e.start) + e.text + c.text.slice(e.end);
    });
  out.forEach((c) => (c.text = c.text.replace(/\s{2,}/g, ' ').trim()));
  return out;
}

/** The episode as Digital Producer should read it: accepted name fixes applied. */
export function withNameFixes(episode: Episode): Episode {
  if (!episode.transcript || !episode.nameFixes?.some((f) => f.status === 'accepted')) return episode;
  return { ...episode, transcript: { ...episode.transcript, cues: applyNameFixes(episode.transcript.cues, episode.nameFixes) } };
}
