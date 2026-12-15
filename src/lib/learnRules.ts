/**
 * Learn from past episodes: reads pasted titles and descriptions and suggests
 * Digital Producer rules. Nothing pasted is kept or reused as a title; it only
 * proposes rules the person can read, add or skip.
 */
import type { GuestCredit, ShowProfile } from './types.ts';
import { rulesOf } from './dpRules.ts';

export interface RuleSuggestion {
  id: string;
  label: string;
  detail: string;
  examples: string[];
  patch: Partial<ShowProfile>;
}

const HYPE = ['epic', 'insane', 'shocking', 'mind-blowing', 'unbelievable', 'must-watch', 'ultimate', 'masterpiece', 'jaw-dropping', 'crazy', 'you won\'t believe', 'smash'];

function share(n: number, total: number): boolean {
  return total >= 2 && n >= 2 && n / total >= 0.4;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Splits pasted descriptions on blank lines or "---" lines. */
export function splitDescriptions(text: string): string[] {
  return text
    .split(/\n\s*(?:-{3,}\s*)?\n/)
    .map((d) => d.trim())
    .filter(Boolean);
}

/** Pasted descriptions where each one may span several paragraphs: split on "---" lines when present. */
function descriptionList(text: string): string[] {
  if (/^\s*-{3,}\s*$/m.test(text)) return text.split(/^\s*-{3,}\s*$/m).map((d) => d.trim()).filter(Boolean);
  return splitDescriptions(text);
}

export function suggestRules(profile: ShowProfile, showName: string, titlesText: string, descriptionsText: string): RuleSuggestion[] {
  const r = rulesOf({ profile });
  const titles = titlesText.split('\n').map((t) => t.trim()).filter(Boolean);
  const descs = descriptionList(descriptionsText);
  const out: RuleSuggestion[] = [];

  if (titles.length) {
    // A shared ending such as " | Popcorn Tribunal".
    const endings = new Map<string, string[]>();
    titles.forEach((t) => {
      const m = t.match(/\s*([|:\-–])\s*([^|:\-–]{3,})$/);
      if (m) {
        const k = `${m[1]}\t${m[2].trim()}`;
        endings.set(k, [...(endings.get(k) ?? []), t]);
      }
    });
    const [endKey, endEx] = [...endings].sort((a, b) => b[1].length - a[1].length)[0] ?? ['', []];
    const withYear = titles.filter((t) => /\(\s*(19|20)\d{2}\s*\)/.test(t));
    const yearShare = share(withYear.length, titles.length);
    if (endKey && share(endEx.length, titles.length)) {
      const [sep, end] = endKey.split('\t');
      const endPart = end.toLowerCase() === showName.toLowerCase() ? '{show}' : end;
      const pattern = `${yearShare ? '{film} ({year})' : '{topic}'} ${sep === '|' ? '|' : sep} ${endPart}`.replace(' : ', ': ');
      if (r.titlePatterns[0] !== pattern) {
        out.push({
          id: 'pattern',
          label: `Title pattern: ${pattern}`,
          detail: `${endEx.length} of ${titles.length} titles end with "${sep} ${end}"${yearShare ? ' and name a film with its year' : ''}. Added at the top of Title patterns.`,
          examples: endEx.slice(0, 2),
          patch: { titlePatterns: [pattern, ...r.titlePatterns.filter((p) => p !== pattern)] },
        });
      }
    } else if (yearShare && !r.titlePatterns[0]?.includes('{year}')) {
      const pattern = '{film} ({year})';
      out.push({
        id: 'pattern',
        label: `Title pattern: ${pattern}`,
        detail: `${withYear.length} of ${titles.length} titles name a film with its year. Added at the top of Title patterns.`,
        examples: withYear.slice(0, 2),
        patch: { titlePatterns: [pattern, ...r.titlePatterns.filter((p) => p !== pattern)] },
      });
    }

    // Length.
    const longest = Math.max(...titles.map((t) => t.length));
    const max = Math.ceil(longest / 5) * 5;
    if (titles.length >= 3 && max < r.titleMax - 5) {
      out.push({
        id: 'titleMax',
        label: `Title max: ${max}`,
        detail: `Your longest past title is ${longest} characters. Title max is ${r.titleMax} now.`,
        examples: [titles.reduce((a, b) => (b.length > a.length ? b : a))],
        patch: { titleMaxChars: max },
      });
    }

    // Questions.
    const questions = titles.filter((t) => /\?\s*$/.test(t));
    if (titles.length >= 5 && !questions.length && r.allowQuestions) {
      out.push({ id: 'questions', label: 'Questions in titles: off', detail: `None of your ${titles.length} past titles is a question.`, examples: [], patch: { allowQuestions: false } });
    }

    // Guest credit.
    const ft = titles.filter((t) => /\b(ft\.?|feat\.?|featuring)\s+[A-Z]/.test(t));
    const withName = titles.filter((t) => /\bwith\s+[A-Z][a-z]+(\s+[A-Z][a-z]+)?\s*$/.test(t));
    const credit: [GuestCredit, string[]] | null = ft.length >= 2 ? ['featuring', ft] : withName.length >= 2 ? ['end', withName] : null;
    if (credit && credit[0] !== r.guestCredit) {
      out.push({
        id: 'guestCredit',
        label: `Guest credit: ${credit[0] === 'featuring' ? 'Featuring' : 'End of title'}`,
        detail: `${credit[1].length} past titles credit guests this way.`,
        examples: credit[1].slice(0, 2),
        patch: { guestCredit: credit[0] },
      });
    }
  }

  if (descs.length) {
    const paras = descs.map((d) => d.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean));
    // A repeated last paragraph: links when it holds URLs, otherwise the sign-off.
    const lasts = new Map<string, number>();
    paras.forEach((ps) => {
      const seen = new Set<string>();
      ps.slice(-2).forEach((p) => {
        if (!seen.has(p)) lasts.set(p, (lasts.get(p) ?? 0) + 1);
        seen.add(p);
      });
    });
    [...lasts]
      .filter(([, n]) => share(n, descs.length))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .forEach(([p, n]) => {
        const isLinks = /https?:\/\/|www\.|@\w/.test(p);
        if (isLinks && p !== r.links) {
          out.push({ id: 'links', label: 'Links block', detail: `The same links close ${n} of ${descs.length} descriptions.`, examples: [p], patch: { links: p } });
        } else if (!isLinks && p.length <= 200 && p !== r.signOff) {
          const signOff = p.split(showName).join('{show}');
          out.push({ id: 'signoff', label: 'Sign-off', detail: `${n} of ${descs.length} descriptions end with this line.`, examples: [p], patch: { signOff } });
        }
      });

    // A shared opening, such as "This week on Popcorn Tribunal".
    const starts = descs.map((d) => d.split(/\s+/).slice(0, 6));
    for (let len = 6; len >= 3; len--) {
      const counts = new Map<string, number>();
      starts.forEach((w) => w.length >= len && counts.set(w.slice(0, len).join(' '), (counts.get(w.slice(0, len).join(' ')) ?? 0) + 1));
      const best = [...counts].sort((a, b) => b[1] - a[1])[0];
      if (best && share(best[1], descs.length)) {
        const cut = showName && best[0].includes(showName) ? best[0].slice(0, best[0].indexOf(showName) + showName.length) : best[0];
        const line = `${cut.split(showName).join('{show}').replace(/[\s,.:;-]+$/, '')}:`;
        if (line !== r.openingLine) {
          out.push({
            id: 'opening',
            label: `Opening line: ${line}`,
            detail: `${best[1]} of ${descs.length} descriptions start this way.`,
            examples: descs.filter((d) => d.startsWith(best[0])).slice(0, 1).map((d) => d.split('\n')[0]),
            patch: { openingLine: line },
          });
        }
        break;
      }
    }

    // Hashtags used again and again.
    const tags = new Map<string, number>();
    descs.forEach((d) => new Set(d.match(/#[A-Za-z][\w]*/g) ?? []).forEach((t) => tags.set(t, (tags.get(t) ?? 0) + 1)));
    const always = [...tags].filter(([t, n]) => share(n, descs.length) && !r.alwaysUse.includes(t)).map(([t]) => t);
    if (always.length) {
      out.push({
        id: 'alwaysUse',
        label: `Always use: ${always.join(' ')}`,
        detail: `These hashtags appear in most of your descriptions.`,
        examples: [],
        patch: { alwaysUse: [...r.alwaysUse, always.join(' ')].join('\n') },
      });
    }

    // Exclamation marks.
    const bangs = descs.filter((d) => d.includes('!')).length + titles.filter((t) => t.includes('!')).length;
    if (bangs === 0 && descs.length + titles.length >= 5 && r.allowExclamations) {
      out.push({ id: 'exclaim', label: 'Exclamation marks: off', detail: 'None of your past titles or descriptions use one.', examples: [], patch: { allowExclamations: false } });
    }
  }

  // Hype words never used.
  const all = `${titles.join('\n')}\n${descs.join('\n')}`.toLowerCase();
  if (titles.length + descs.length >= 5) {
    const never = HYPE.filter((w) => !new RegExp(`\\b${escapeRe(w)}\\b`).test(all) && !r.neverUse.includes(w));
    if (never.length >= 3) {
      out.push({
        id: 'neverUse',
        label: `Never use: ${never.join(', ')}`,
        detail: 'Your past episodes never use these hype words, so Digital Producer will leave them out too.',
        examples: [],
        patch: { avoidWords: [...r.neverUse, ...never].join(', ') },
      });
    }
  }

  return out;
}
