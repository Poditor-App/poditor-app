/** Reads a show's podcast RSS feed (fetched through the Poditor Worker) and keeps the show header current. */
import type { FeedEpisode, FeedSummary, Show } from './types.ts';
import { getRss } from './cloud.ts';
import { getData, updateEpisode, updateShow } from './store.ts';
import { matchPublished } from './feed.ts';

const ITUNES = 'http://www.itunes.com/dtds/podcast-1.0.dtd';

function text(el: Element | null | undefined): string {
  return (el?.textContent ?? '').trim();
}

function itunes(parent: Element, name: string): Element | null {
  return parent.getElementsByTagNameNS(ITUNES, name)[0] ?? null;
}

function stripHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function toIso(date: string): string {
  const d = new Date(date);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}

export function parseFeed(xml: string): { summary: Omit<FeedSummary, 'fetchedAt'>; items: FeedEpisode[] } {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error("Poditor couldn't read that RSS feed.");
  const channel = doc.getElementsByTagName('channel')[0];
  if (!channel) throw new Error("That link doesn't look like a podcast RSS feed.");
  const direct = (name: string) => Array.from(channel.children).find((c) => c.tagName === name) ?? null;

  const items: FeedEpisode[] = Array.from(channel.getElementsByTagName('item')).map((item, i) => {
    const child = (name: string) => Array.from(item.children).find((c) => c.tagName === name) ?? null;
    const title = text(child('title')) || text(itunes(item, 'title'));
    return {
      guid: text(child('guid')) || text(child('link')) || `${title}#${i}`,
      title,
      pubDate: toIso(text(child('pubDate'))),
      link: text(child('link')) || undefined,
    };
  });
  items.sort((a, b) => b.pubDate.localeCompare(a.pubDate));

  const categories = Array.from(channel.getElementsByTagNameNS(ITUNES, 'category'))
    .map((c) => c.getAttribute('text') ?? '')
    .filter(Boolean);
  const explicitText = text(itunes(channel, 'explicit')).toLowerCase();
  const imageEl = itunes(channel, 'image');
  const image = imageEl?.getAttribute('href') || text(direct('image')?.getElementsByTagName('url')[0]) || undefined;
  const description = text(itunes(channel, 'summary')) || text(direct('description'));

  return {
    summary: {
      title: text(direct('title')),
      author: text(itunes(channel, 'author')) || text(direct('managingEditor')),
      description: stripHtml(description),
      image,
      link: text(direct('link')) || undefined,
      categories: [...new Set(categories)],
      explicit: ['yes', 'true', 'explicit'].includes(explicitText),
      language: text(direct('language')) || undefined,
      episodeCount: items.length,
      latest: items[0],
    },
    items,
  };
}

/** Loads the feed, updates the show header, and marks matching episodes Published. Returns how many were marked. */
export async function refreshFeed(show: Show): Promise<number> {
  if (!show.rssUrl?.trim()) throw new Error('Add the show’s RSS feed link first.');
  const { xml, fetchedAt } = await getRss(show.rssUrl.trim());
  const { summary, items } = parseFeed(xml);
  updateShow(show.id, { feed: { ...summary, fetchedAt } });

  const episodes = getData().episodes.filter((e) => e.showId === show.id);
  const matches = matchPublished(episodes, items);
  for (const [id, item] of matches) {
    updateEpisode(id, {
      status: 'Published',
      published: { title: item.title, date: item.pubDate, guid: item.guid, link: item.link },
    });
  }
  return matches.size;
}
