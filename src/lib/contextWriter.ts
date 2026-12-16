/**
 * Digital Producer without AI. Builds each section from what the episode
 * already holds (Plan, Rundown, Films, transcript) and the show's writing
 * profile. Runs entirely in the browser with no provider or key.
 */
import type { Chapter, Cue, DescBlock, Episode, Film, Segment, Show } from './types.ts';
import { normalizeChapters } from './writing.ts';
import {
  applyTextRules,
  coversLead,
  dropNeverUseSentences,
  hasNeverUse,
  isDateOnly,
  rulesOf,
  withAlwaysUse,
  type DpRules,
} from './dpRules.ts';

const STOP = new Set(
  `a about above after again against all also am an and any are aren't as at be because been before being below between both
but by can can't cannot could couldn't did didn't do does doesn't doing don't down during each few for from further get gets
got gonna gotta had hadn't has hasn't have haven't having he he'd he'll he's her here here's hers herself him himself his how
how's i i'd i'll i'm i've if in into is isn't it it's its itself just let's like me more most much must mustn't my myself no nor
not now of off on once only or other ought our ours ourselves out over own really right same say said says shan't she she'd
she'll she's should shouldn't so some something such than that that's the their theirs them themselves then there there's
these they they'd they'll they're they've thing things think this those though through to too under until up upon us very
was wasn't way we we'd we'll we're we've well were weren't what what's when when's where where's which while who who's whom
why why's will with won't would wouldn't yeah yes yep you you'd you'll you're you've your yours yourself yourselves okay ok
oh um uh uh-huh hmm mean know kind sort going actually basically literally pretty little lot lots stuff guys guy people
gonna wanna kinda even still back first good great made make makes making many maybe never next another anything everything
look looks looking come comes coming going goes went thats dont didnt doesnt isnt cant wont youre theyre were weve ive
whatever whole always every getting give given takes take took want wanted wants feel feels felt talk talking talked
episode show live chat stream streaming today tonight time times year years definitely probably absolutely totally honestly anyway else need two three one`.split(/\s+/),
);

const INTRO_OUTRO = /^(intro|introduction|welcome|cold open|open|opening|outro|wrap|wrap up|wrap-up|closing|close|sign off|sign-off|end)$/i;

function clean(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

function words(s: string): string[] {
  return (s.toLowerCase().match(/[a-z0-9][a-z0-9']*/g) ?? []).map((w) => w.replace(/'s$/, ''));
}

function listJoin(items: string[]): string {
  if (items.length <= 1) return items.join('');
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** Cuts text to max characters at a word boundary. */
export function fit(text: string, max: number): string {
  if (!max || text.length <= max) return text;
  const cut = text.slice(0, max + 1);
  const space = cut.lastIndexOf(' ');
  return (space > max * 0.6 ? cut.slice(0, space) : text.slice(0, max)).replace(/[\s,;:|-]+$/, '');
}

/** Cuts text to max characters at a sentence or line boundary where it can. */
export function fitSentences(text: string, max: number): string {
  if (!max || text.length <= max) return text;
  const cut = text.slice(0, max);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('.\n'), cut.lastIndexOf('\n'), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
  if (end > max * 0.5) return cut.slice(0, end + 1).trim();
  return `${fit(text, max - 1)}…`;
}

function filmLabel(f: Film): string {
  return f.year ? `${f.title} (${f.year})` : f.title;
}

function guestNames(episode: Episode): string[] {
  return episode.guests
    .split(/[,;\n]/)
    .flatMap((g) => (g.includes('(') ? [g] : g.split(/\s+(?:and|&)\s+/i)))
    .map(clean)
    .filter(Boolean);
}

/** Segments that carry the episode's content, leaving out intro and outro. */
function mainSegments(episode: Episode): Segment[] {
  return episode.rundown.filter((s) => clean(s.title) && !INTRO_OUTRO.test(clean(s.title)));
}

/** The working title, or the YouTube replay's title when the working title was never set. */
function workingTitle(episode: Episode): string {
  const t = clean(episode.workingTitle);
  if (t && !/^untitled/i.test(t)) return t;
  return clean(episode.videoTitle ?? '');
}

function titleCase(s: string): string {
  return s.replace(/\b([a-z])([a-z']*)/g, (_, a: string, b: string) => a.toUpperCase() + b);
}

const NOTHING = 'Request the transcript on the Replay & transcript tab, or add a working title, topic or film on the Plan or Films tab, so Digital Producer has something to work from.';

/** Counts the words and two-word phrases said most in a stretch of transcript. */
function termCounts(ws: string[]): { words: Map<string, number>; pairs: Map<string, number> } {
  const counts = new Map<string, number>();
  const pairs = new Map<string, number>();
  const ok = (w?: string) => !!w && w.length >= 4 && !STOP.has(w) && !/^\d+$/.test(w);
  ws.forEach((w, i) => {
    if (!ok(w)) return;
    counts.set(w, (counts.get(w) ?? 0) + 1);
    const n = ws[i + 1];
    if (ok(n) && n !== w) pairs.set(`${w} ${n}`, (pairs.get(`${w} ${n}`) ?? 0) + 1);
  });
  return { words: counts, pairs };
}

/** The main things talked about in the transcript, most said first. */
function transcriptTopics(episode: Episode, limit = 8): string[] {
  const cues = episode.transcript?.cues ?? [];
  if (!cues.length) return [];
  const { words: counts, pairs } = termCounts(cueWords(cues).flat());
  const out: string[] = [];
  const used = new Set<string>();
  [...pairs]
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1])
    .forEach(([p]) => {
      const [a, b] = p.split(' ');
      if (out.length >= 4 || used.has(a) || used.has(b)) return;
      out.push(p);
      used.add(a).add(b);
    });
  [...counts]
    .filter(([w, n]) => n >= 2 && !used.has(w))
    .sort((a, b) => b[1] - a[1])
    .forEach(([w]) => out.push(w));
  return out.slice(0, limit);
}

/** Pieces a title pattern can use. */
interface TitleVars {
  film?: string;
  year?: string;
  show: string;
  title?: string;
  topic?: string;
  guest?: string;
  segment?: string;
  talked?: string;
}

/** Fills one title pattern. Returns '' when the pattern needs a piece this episode doesn't have. */
export function fillPattern(pattern: string, v: TitleVars, credit: DpRules['guestCredit'] = 'description'): string {
  if (!pattern.trim()) return '';
  let missing = false;
  let used = false;
  const out = pattern.replace(/\{\s*(film|year|show|title|guest|guests|topic|segment|talked about)\s*\}/gi, (_, k: string) => {
    used = true;
    const key = k.toLowerCase().replace(/\s+/g, ' ');
    let val: string | undefined;
    if (key === 'film') val = v.film;
    else if (key === 'year') val = v.year;
    else if (key === 'show') val = v.show;
    else if (key === 'title') val = v.title;
    else if (key === 'topic') val = v.topic;
    else if (key === 'segment') val = v.segment;
    else if (key === 'talked about') val = v.talked;
    else val = credit === 'never' ? undefined : v.guest;
    if (!val && key !== 'year') missing = true;
    return val ?? '';
  });
  if (!used || missing) return '';
  return clean(out.replace(/\(\s*\)/g, '').replace(/\s+([:,])/g, '$1').replace(/\s+\|/g, ' |').replace(/^[\s|:,-]+|[\s|:,-]+$/g, ''));
}

/** The show's name, or nothing when the replay title is only a date or "live stream". */
function descriptiveTitle(title: string, show: Show): string {
  return title && !isDateOnly(title, show.name) ? title : '';
}

export function contextTitles(show: Show, episode: Episode, rules: DpRules = rulesOf(show)): string[] {
  const max = rules.titleMax;
  const film = episode.films[0];
  const guests = guestNames(episode);
  const title = descriptiveTitle(workingTitle(episode), show);
  const topic = clean(episode.topic);
  const segs = mainSegments(episode);
  const topics = transcriptTopics(episode, 4).map(titleCase);
  const vars: TitleVars = {
    film: film?.title,
    year: film?.year,
    show: show.name,
    title: title && film && title.toLowerCase().includes(film.title.toLowerCase()) && title.length <= film.title.length + 3 ? '' : title,
    guest: listJoin(guests.slice(0, 2)),
    topic: topic && film && topic.toLowerCase().includes(film.title.toLowerCase()) ? '' : topic,
    segment: segs[0] ? clean(segs[0].title) : undefined,
    talked: topics.length ? listJoin(topics.slice(0, 2)) : undefined,
  };
  // A topic that already names the film stands on its own.
  const extra: string[] = [];
  if (topic && vars.topic === '') extra.push(topic);

  const options: string[] = [];
  for (const p of rules.titlePatterns) {
    options.push(fillPattern(p, vars, rules.guestCredit));
    if (extra.length && /^\s*\{\s*topic\s*\}\s*$/i.test(p)) options.push(...extra.splice(0));
  }
  options.push(...extra);
  if (episode.films.length > 1) options.push(listJoin(episode.films.slice(0, 3).map((f) => f.title)));

  const credit = (t: string) => {
    if (!guests.length || !t || rules.guestCredit === 'description' || rules.guestCredit === 'never') return t;
    if (guests.some((g) => t.includes(g))) return t;
    const who = listJoin(guests.slice(0, 2));
    const add = rules.guestCredit === 'featuring' ? ` ft. ${who}` : ` with ${who}`;
    return (t + add).length <= max ? t + add : t;
  };

  const seen = new Set<string>();
  const out: string[] = [];
  for (const o of options) {
    let t = applyTextRules(credit(clean(o)), rules);
    t = fit(t, max);
    const k = t.toLowerCase();
    if (!t || seen.has(k) || hasNeverUse(t, rules) || isDateOnly(t, show.name)) continue;
    if (!rules.allowQuestions && /\?\s*$/.test(t)) continue;
    seen.add(k);
    out.push(t);
    if (out.length === 5) break;
  }
  if (!out.length) throw new Error(NOTHING);
  return out;
}

/** Ends a line with a question mark when it reads as a question, otherwise a full stop. */
function punctuate(s: string): string {
  const t = clean(s).replace(/[.!]+$/, '');
  if (!t || /\?$/.test(t)) return t;
  return /^(is|are|was|were|do|does|did|can|could|should|would|will|who|what|which|why|how|where|when)\b/i.test(t) ? `${t}?` : `${t}.`;
}

/** What the episode is about, in one or two sentences, without the opening line. */
function aboutText(show: Show, episode: Episode): string {
  const films = episode.films;
  const topic = clean(episode.topic);
  const parts: string[] = [];
  if (films.length === 1) {
    const f = films[0];
    let s = filmLabel(f);
    if (f.director) s += `, directed by ${f.director}`;
    if (f.cast.length) s += `${f.director ? ' and' : ','} starring ${listJoin(f.cast.slice(0, 3))}`;
    parts.push(`${s}.`);
    if (topic && !topic.toLowerCase().includes(f.title.toLowerCase())) parts.push(punctuate(topic));
  } else if (films.length > 1) {
    parts.push(`${listJoin(films.map(filmLabel))}.`);
    if (topic) parts.push(punctuate(topic));
  } else if (topic) {
    parts.push(punctuate(topic));
  } else if (descriptiveTitle(workingTitle(episode), show)) {
    parts.push(punctuate(workingTitle(episode)));
  } else if (transcriptTopics(episode).length) {
    parts.push(`${listJoin(transcriptTopics(episode, 3).map(titleCase))}.`);
  }
  return parts.join(' ');
}

function capitalize(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

function openingText(show: Show, episode: Episode, rules: DpRules, withLine: boolean): string {
  const about = aboutText(show, episode);
  if (!about) return '';
  const line = withLine ? clean(rules.openingLine.replace(/\{\s*show\s*\}/gi, show.name)) : '';
  return line ? `${line} ${about}` : capitalize(about);
}

function notesText(episode: Episode): string[] {
  return episode.notes
    .split(/\n+/)
    .map((l) => clean(l.replace(/^\s*([-*•]|\d+[.)])\s+/, '')))
    .filter(Boolean);
}

/** Builds text from the blocks in order. `list` makes the Rundown and Films blocks bullet lists. */
function buildBlocks(
  show: Show,
  episode: Episode,
  rules: DpRules,
  order: DescBlock[],
  list: boolean,
  counts: { segs: number; films: number },
): string {
  const on = order.filter((b) => b.on).map((b) => b.id);
  const guests = guestNames(episode);
  const segs = mainSegments(episode);
  const topics = transcriptTopics(episode, 8);
  const hasOpening = on.includes('opening');
  const parts: string[] = [];
  const about = openingText(show, episode, rules, hasOpening);
  let aboutUsed = false;
  for (const id of on) {
    if (id === 'opening' && about) {
      parts.push(about);
      aboutUsed = true;
    } else if (id === 'guests' && guests.length) {
      parts.push(`Joined by ${listJoin(guests)}.`);
    } else if (id === 'notes') {
      const n = notesText(episode).map(punctuate).join(' ');
      if (n) parts.push(n);
    } else if (id === 'rundown') {
      if (list) {
        let items = segs.map((s) => {
          const pts = clean(s.points.split('\n')[0] ?? '');
          return `- ${clean(s.title)}${pts ? `: ${pts}` : ''}`;
        });
        if (!items.length) items = topics.slice(0, 6).map((t) => `- ${titleCase(t)}`);
        items = items.slice(0, counts.segs);
        if (items.length) parts.push(`In this episode:\n${items.join('\n')}`);
      } else if (segs.length) {
        parts.push(`${coversLead(rules, show.name)} ${listJoin(segs.slice(0, counts.segs).map((s) => clean(s.title)))}.`);
      } else if (topics.length > 3 && aboutUsed) {
        parts.push(`Also talked about: ${listJoin(topics.slice(3))}.`);
      } else if (topics.length && !aboutUsed) {
        parts.push(`${coversLead(rules, show.name)} ${listJoin(topics.slice(0, 4))}.`);
      }
    } else if (id === 'films' && episode.films.length > (list && hasOpening ? 1 : 0)) {
      const films = episode.films.slice(0, counts.films);
      if (!films.length) continue;
      if (list) parts.push(`Films discussed:\n${films.map((f) => `- ${filmLabel(f)}${f.director ? `, directed by ${f.director}` : ''}`).join('\n')}`);
      else parts.push(`Films discussed: ${listJoin(films.map(filmLabel))}.`);
    } else if (id === 'signoff' && rules.signOff.trim()) {
      parts.push(rules.signOff.trim().replace(/\{\s*show\s*\}/gi, show.name));
    } else if (id === 'links' && rules.links.trim()) {
      parts.push(rules.links.trim());
    }
  }
  if (!list) {
    // The summary reads as one or two short paragraphs.
    const [first, ...rest] = parts;
    return [first, rest.join(' ')].filter(Boolean).join('\n\n');
  }
  return parts.join('\n\n');
}

/** Builds with fewer list items until the text fits, then trims at a sentence. */
function buildFitted(show: Show, episode: Episode, rules: DpRules, order: DescBlock[], list: boolean, max: number): string {
  const counts = { segs: 50, films: 20 };
  let text = buildBlocks(show, episode, rules, order, list, counts);
  counts.segs = Math.min(counts.segs, Math.max(mainSegments(episode).length, 6));
  counts.films = episode.films.length;
  const reserve = rules.alwaysUse.join(' ').length + (rules.alwaysUse.length ? 2 : 0);
  while (max && text.length + reserve > max && (counts.films > 0 || counts.segs > 0)) {
    if (counts.films > 0) counts.films--;
    else counts.segs--;
    text = buildBlocks(show, episode, rules, order, list, counts);
  }
  text = applyTextRules(text, rules);
  text = dropNeverUseSentences(text, rules);
  if (!text) throw new Error(NOTHING);
  return withAlwaysUse(text, rules, max, fitSentences);
}

export function contextSummary(show: Show, episode: Episode, rules: DpRules = rulesOf(show)): string {
  return buildFitted(show, episode, rules, rules.summaryBlocks, false, rules.summaryMax);
}

export function contextDescription(show: Show, episode: Episode, rules: DpRules = rulesOf(show)): string {
  return buildFitted(show, episode, rules, rules.descriptionBlocks, true, rules.descriptionMax);
}

function cueWords(cues: Cue[]): string[][] {
  return cues.map((c) => words(c.text.replace(/\[[^\]]*\]/g, ' ')));
}

/**
 * Chapters from the Rundown. Each segment's start is found in the transcript
 * where its words are first said near the planned time; the planned minutes
 * are used when there is no match or no transcript.
 */
export function contextChapters(episode: Episode, rules?: DpRules): Chapter[] {
  const titleMax = rules?.chapterTitleMax || 60;
  const segs = episode.rundown.filter((s) => clean(s.title));
  const cues = episode.transcript?.cues ?? [];
  if (!segs.length && cues.length) return transcriptChapters(cues, titleMax);
  if (!segs.length) throw new Error('Add segments on the Rundown tab, or request the transcript, so Digital Producer can build chapters.');
  const duration = cues.length ? cues[cues.length - 1].end : 0;
  const plannedTotal = segs.reduce((n, s) => n + Math.max(0, s.minutes || 0), 0) * 60;
  const scale = duration && plannedTotal ? duration / plannedTotal : 1;
  const cw = cueWords(cues);

  const raw: { time: string; title: string }[] = [];
  let planned = 0;
  let prev = 0;
  segs.forEach((s, i) => {
    const expected = planned * scale;
    planned += Math.max(0, s.minutes || 0) * 60;
    let start = i === 0 ? 0 : expected;
    if (i > 0 && cues.length) {
      const keys = new Set(words(`${s.title} ${s.points}`).filter((w) => w.length >= 4 && !STOP.has(w)));
      const window = Math.max(300, (Math.max(0, s.minutes || 0) * 60 * scale) / 2 + 180);
      let best = -1;
      let bestScore = 0;
      for (let c = 0; c < cues.length && keys.size; c++) {
        const t = cues[c].start;
        if (t <= prev + 10) continue;
        if (t < expected - window) continue;
        if (t > expected + window) break;
        let score = 0;
        for (let k = c; k < Math.min(cues.length, c + 4); k++) for (const w of cw[k]) if (keys.has(w)) score++;
        const better = score > bestScore || (score === bestScore && score > 0 && Math.abs(t - expected) < Math.abs(cues[best].start - expected));
        if (better) {
          best = c;
          bestScore = score;
        }
      }
      if (best >= 0) start = cues[best].start;
    }
    if (i > 0 && start <= prev + 10) start = prev + 11;
    if (duration && start >= duration) return;
    prev = start;
    const h = Math.floor(start / 3600);
    const m = Math.floor((start % 3600) / 60);
    const sec = Math.floor(start % 60);
    raw.push({ time: `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`, title: fit(clean(s.title), titleMax) });
  });
  return normalizeChapters(raw, duration);
}

/**
 * Chapters from the transcript alone: splits the video into even parts of
 * about 10 minutes and names each by the words said most in it compared with
 * the rest of the video.
 */
function transcriptChapters(cues: Cue[], titleMax = 60): Chapter[] {
  const duration = cues[cues.length - 1].end;
  const n = Math.max(1, Math.min(12, Math.round(duration / 600)));
  const cw = cueWords(cues);
  const parts: { start: number; ws: string[] }[] = [];
  for (let i = 0; i < n; i++) parts.push({ start: 0, ws: [] });
  cues.forEach((c, i) => {
    const k = Math.min(n - 1, Math.floor((c.start / duration) * n));
    if (!parts[k].ws.length) parts[k].start = c.start;
    parts[k].ws.push(...cw[i]);
  });
  const stats = parts.map((p) => termCounts(p.ws));
  const df = new Map<string, number>();
  stats.forEach((st) => new Set([...st.words.keys(), ...st.pairs.keys()]).forEach((t) => df.set(t, (df.get(t) ?? 0) + 1)));
  const usedLabels = new Set<string>();
  const raw: { time: string; title: string }[] = [];
  parts.forEach((p, i) => {
    if (!p.ws.length) return;
    let title = i === 0 ? 'Intro' : '';
    if (!title) {
      const score = (t: string, count: number) => count * Math.log(1 + n / (df.get(t) ?? 1));
      const cands = [
        ...[...stats[i].pairs].filter(([, c]) => c >= 2).map(([t, c]) => [t, score(t, c) * 1.5] as const),
        ...[...stats[i].words].filter(([, c]) => c >= 2).map(([t, c]) => [t, score(t, c)] as const),
      ].sort((a, b) => b[1] - a[1]);
      const picked: string[] = [];
      for (const [t] of cands) {
        if (usedLabels.has(t) || picked.some((x) => x.split(' ').some((w) => t.split(' ').includes(w)))) continue;
        picked.push(t);
        if (picked.length === 2 || t.includes(' ')) break;
      }
      picked.forEach((t) => usedLabels.add(t));
      title = picked.length ? listJoin(picked.map(titleCase)) : `Part ${i + 1}`;
    }
    const s = Math.floor(p.start);
    raw.push({ time: `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`, title: fit(title, titleMax) });
  });
  return normalizeChapters(raw, duration);
}

export function contextKeywords(show: Show, episode: Episode, rules: DpRules = rulesOf(show)): string[] {
  const out: string[] = [];
  const add = (k: string) => {
    const t = applyTextRules(clean(k), rules).toLowerCase();
    if (t && !out.includes(t) && !hasNeverUse(t, rules)) out.push(t);
  };
  episode.films.forEach((f) => {
    add(f.title);
    if (f.year) add(`${f.title} ${f.year}`);
    add(`${f.title} review`);
  });
  episode.films.forEach((f) => {
    if (f.director) add(f.director);
    f.cast.slice(0, 3).forEach(add);
  });
  guestNames(episode).forEach(add);
  add(show.name);
  if (clean(episode.topic) && clean(episode.topic).length <= 40) add(episode.topic);

  transcriptTopics(episode, 15).forEach(add);
  const keywords = out.slice(0, 15);
  if (!keywords.length) throw new Error(NOTHING);
  return keywords;
}
