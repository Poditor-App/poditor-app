import { test } from 'node:test';
import assert from 'node:assert/strict';
import { airDateOf, episodeFieldsFrom, linkedVideos, videoPager, type YouTubeGet } from './ytlist.ts';
import type { Episode } from './types.ts';

/** A pretend YouTube with `n` videos: v0 is the oldest. `order` is the playlist's own order. */
function fake(n: number, order: 'newest' | 'oldest') {
  const day = (i: number) => new Date(Date.UTC(2026, 0, 1 + i, 12)).toISOString();
  const ids = Array.from({ length: n }, (_, i) => i);
  if (order === 'newest') ids.reverse();
  const calls: string[] = [];
  const state = { failVideosOnce: false };
  const get = (async (path: string, p: Record<string, string>) => {
    calls.push(path);
    if (path === 'playlistItems') {
      const at = Number(p.pageToken ?? 0);
      const size = Number(p.maxResults);
      return {
        items: ids.slice(at, at + size).map((i) => ({ contentDetails: { videoId: `v${i}`, videoPublishedAt: day(i) } })),
        nextPageToken: at + size < n ? String(at + size) : undefined,
      };
    }
    if (state.failVideosOnce) {
      state.failVideosOnce = false;
      throw new Error('network');
    }
    return { items: p.id.split(',').map((id) => ({ id, snippet: { title: id, publishedAt: day(Number(id.slice(1))) } })) };
  }) as YouTubeGet;
  return { get, calls, state };
}

async function all(pager: ReturnType<typeof videoPager>) {
  const pages: string[][] = [];
  while (pager.hasMore()) pages.push((await pager.next()).map((v) => v.id));
  return pages;
}

test('a channel lists every upload, 50 at a time', async () => {
  const { get } = fake(120, 'newest');
  const pages = await all(videoPager(get, 'UUabc'));
  assert.deepEqual(pages.map((p) => p.length), [50, 50, 20]);
  assert.equal(pages[0][0], 'v119');
  assert.equal(new Set(pages.flat()).size, 120);
});

test('an oldest-first playlist still lists newest first', async () => {
  const { get } = fake(70, 'oldest');
  const pages = await all(videoPager(get, 'PLabc'));
  assert.deepEqual(pages.map((p) => p.length), [50, 20]);
  assert.equal(pages[0][0], 'v69');
  assert.equal(pages[1].at(-1), 'v0');
});

test('an empty playlist ends after one call', async () => {
  for (const id of ['UUabc', 'PLabc']) {
    const { get, calls } = fake(0, 'newest');
    assert.deepEqual(await all(videoPager(get, id)), [[]]);
    assert.deepEqual(calls, ['playlistItems']);
  }
});

test('a failed page can be retried without skipping videos', async () => {
  for (const id of ['UUabc', 'PLabc']) {
    const { get, state } = fake(60, 'newest');
    const pager = videoPager(get, id);
    state.failVideosOnce = true;
    await assert.rejects(pager.next());
    assert.equal((await all(pager)).flat().length, 60);
  }
});

test('a video becomes a Streamed episode, an upcoming stream a Scheduled one', () => {
  const v = { id: 'x', title: 'Heat (1995)', publishedAt: '2026-12-10T17:00:00Z', liveStartedAt: '2026-12-09T17:00:00Z', isLiveReplay: true };
  assert.deepEqual(episodeFieldsFrom(v), { workingTitle: 'Heat (1995)', airDate: airDateOf(v), videoId: 'x', videoTitle: 'Heat (1995)', status: 'Streamed' });
  assert.equal(airDateOf(v), '2026-12-09');
  const up = { ...v, isLiveReplay: false, liveStartedAt: undefined, scheduledFor: '2026-12-20T17:00:00Z' };
  assert.equal(episodeFieldsFrom(up).status, 'Scheduled');
  assert.equal(airDateOf(up), '2026-12-20');
});

test('linkedVideos finds replays and Publish tab links', () => {
  const eps = [{ id: 'a', videoId: 'x' }, { id: 'b', destinations: { youtube: { videoId: 'y' } } }, { id: 'c' }] as unknown as Episode[];
  assert.deepEqual([...linkedVideos(eps)], [['x', 'a'], ['y', 'b']]);
});
