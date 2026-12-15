import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchPublished, normalizeTitle } from './feed.ts';
import type { Episode, FeedEpisode } from './types.ts';

const ep = (id: string, workingTitle: string, chosenTitle = '', published?: Episode['published']) =>
  ({ id, workingTitle, ai: { chosenTitle }, published }) as unknown as Episode;
const item = (guid: string, title: string): FeedEpisode => ({ guid, title, pubDate: '2026-12-01T00:00:00.000Z' });

test('normalizeTitle ignores case, punctuation and accents', () => {
  assert.equal(normalizeTitle('Heat (1995) | Popcorn Tribunal!'), 'heat 1995 popcorn tribunal');
  assert.equal(normalizeTitle('Amélie: A Review'), 'amelie a review');
});

test('matchPublished matches chosen or working titles, once each', () => {
  const episodes = [
    ep('a', 'Heat draft', 'Heat (1995): Pacino vs De Niro'),
    ep('b', 'Alien 1979 with special guest'),
    ep('c', 'Untitled episode'),
    ep('d', 'Jaws', '', { title: 'Jaws', date: '', guid: 'g-jaws' }),
    ep('e', 'Up'),
  ];
  const items = [
    item('g-heat', 'Heat (1995): Pacino vs. De Niro'),
    item('g-alien', 'Alien 1979 with special guest | Popcorn Tribunal'),
    item('g-jaws', 'Jaws'),
    item('g-up', 'Upgrade (2018)'),
  ];
  const m = matchPublished(episodes, items);
  assert.deepEqual(Object.fromEntries([...m].map(([k, v]) => [k, v.guid])), { a: 'g-heat', b: 'g-alien' });
});
