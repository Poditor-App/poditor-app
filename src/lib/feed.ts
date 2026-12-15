/** Matching podcast feed episodes to Poditor episodes. No browser APIs, so it can be unit tested. */
import type { Episode, FeedEpisode } from './types.ts';

/** Lower case, no punctuation or extra spaces, so "Heat (1995) | Popcorn Tribunal" ~ "heat 1995 popcorn tribunal". */
export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&amp;/g, '&')
    .replace(/[^a-z0-9&]+/g, ' ')
    .trim();
}

function candidates(e: Episode): string[] {
  return [e.ai?.chosenTitle, e.videoTitle, e.workingTitle]
    .filter((t): t is string => !!t && t.trim().length > 0 && t !== 'Untitled episode')
    .map(normalizeTitle)
    .filter((t) => t.length >= 4);
}

/**
 * Finds the feed item for each episode that isn't marked published yet.
 * A match is an exact title match, or one title containing the other when
 * the shorter one is long enough not to be a coincidence.
 */
export function matchPublished(episodes: Episode[], items: FeedEpisode[]): Map<string, FeedEpisode> {
  const out = new Map<string, FeedEpisode>();
  const used = new Set(episodes.map((e) => e.published?.guid).filter(Boolean) as string[]);
  const feed = items.map((i) => ({ item: i, norm: normalizeTitle(i.title) }));
  for (const e of episodes) {
    if (e.published) continue;
    const names = candidates(e);
    if (!names.length) continue;
    const exact = feed.find((f) => !used.has(f.item.guid) && names.includes(f.norm));
    const loose =
      exact ??
      feed.find(
        (f) =>
          !used.has(f.item.guid) &&
          names.some((n) => {
            const [short, long] = n.length < f.norm.length ? [n, f.norm] : [f.norm, n];
            return short.length >= 12 && long.includes(short);
          }),
      );
    if (loose) {
      out.set(e.id, loose.item);
      used.add(loose.item.guid);
    }
  }
  return out;
}
