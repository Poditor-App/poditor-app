import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chapterProblems, composeDescription, fitTags, mergeSnippet, tagsLength, validateField, changedFields } from './ytmeta.ts';
import { pruneEpisode, stripYouTubeData } from './retention.ts';
import type { Episode } from './types.ts';

const current = {
  title: 'Old title',
  description: 'Old description',
  tags: ['heat', 'michael mann'],
  categoryId: '24',
  defaultLanguage: 'en',
  defaultAudioLanguage: 'en-US',
  channelId: 'UC123',
  channelTitle: 'Popcorn Tribunal',
  publishedAt: '2026-12-01T00:00:00Z',
  thumbnails: {},
};

test('merge keeps every field that was not approved', () => {
  const out = mergeSnippet(current, { title: 'New title' });
  assert.equal(out.title, 'New title');
  assert.equal(out.description, 'Old description');
  assert.deepEqual(out.tags, ['heat', 'michael mann']);
  assert.equal(out.categoryId, '24');
  assert.equal(out.defaultAudioLanguage, 'en-US');
  assert.equal(out.defaultLanguage, 'en');
});

test('merge never sends read-only snippet fields', () => {
  const out = mergeSnippet(current, { tags: ['a', 'b'] });
  assert.equal('channelId' in out, false);
  assert.equal('publishedAt' in out, false);
  assert.equal('thumbnails' in out, false);
  assert.deepEqual(out.tags, ['a', 'b']);
});

test('merge always sends description and tags so YouTube does not clear them', () => {
  const out = mergeSnippet({ title: 'T', categoryId: '22' }, { title: 'New' });
  assert.equal(out.description, '');
  assert.deepEqual(out.tags, []);
});

test('chapters are added under the description', () => {
  const d = composeDescription('Body text.', [
    { start: 0, title: 'Intro' },
    { start: 95, title: 'Heist' },
    { start: 3700, title: 'Verdict' },
  ]);
  assert.equal(d, 'Body text.\n\n00:00 Intro\n01:35 Heist\n1:01:40 Verdict');
  assert.deepEqual(chapterProblems(d), []);
});

test('chapter rules', () => {
  assert.deepEqual(chapterProblems('No chapters here'), []);
  assert.ok(chapterProblems('00:05 Intro\n01:00 A\n02:00 B').includes('Chapters must start at 00:00.'));
  assert.ok(chapterProblems('00:00 Intro\n01:00 A').includes('YouTube needs at least three chapters.'));
  assert.ok(chapterProblems('00:00 Intro\n00:05 A\n02:00 B').includes('Each chapter must be at least 10 seconds long.'));
});

test('tags are counted the way YouTube counts them and trimmed to fit', () => {
  assert.equal(tagsLength(['a b', 'cd']), 5 + 1 + 2);
  const many = Array.from({ length: 80 }, (_, i) => `keyword number ${i}`);
  const { tags, dropped } = fitTags(many);
  assert.ok(tagsLength(tags) <= 500);
  assert.equal(tags.length + dropped, 80);
  assert.deepEqual(fitTags(['Heat', 'heat', 'x', '<bb>']).tags, ['Heat', 'bb']);
});

test('field validation', () => {
  const v = { title: 'x'.repeat(101), description: 'ok', tags: [] };
  assert.equal(validateField('title', v).length, 1);
  assert.deepEqual(validateField('description', v), []);
  assert.equal(validateField('description', { ...v, description: 'a <b>' }).length, 1);
});

test('changed fields compares tags by value', () => {
  const a = { title: 'T', description: 'D', tags: ['x', 'y'], categoryId: '1' };
  assert.deepEqual(changedFields(a, { ...a, tags: ['x', 'y'] }), []);
  assert.deepEqual(changedFields(a, { ...a, tags: ['y', 'x'], title: 'U' }), ['title', 'tags']);
});

const base = {
  id: 'e1', showId: 's1', workingTitle: 'W', topic: '', airDate: '', guests: '', status: 'Ready', notes: '',
  rundown: [], research: [], films: [],
  ai: { titles: [], chosenTitle: 'T', spotifySummary: '', youtubeDescription: '', chapters: [], keywords: [] },
  checklist: [], createdAt: '', updatedAt: '',
} as unknown as Episode;
const now = Date.parse('2026-12-31T00:00:00Z');

test('transcripts older than 30 days are removed, newer ones kept', () => {
  const old = { ...base, transcript: { videoId: 'v', trackKind: 'asr', language: 'en', cues: [], fetchedAt: '2026-11-20T00:00:00Z' } };
  const fresh = { ...base, transcript: { ...old.transcript, fetchedAt: '2026-12-20T00:00:00Z' } };
  assert.equal(pruneEpisode(old, now).transcript, undefined);
  assert.equal(pruneEpisode(fresh, now), fresh);
});

test('snapshots older than 30 days are removed', () => {
  const snap = (at: string) => ({ id: at, at, by: '', videoId: 'v', channel: '', fields: [], before: { title: '', description: '', tags: [] }, result: {} });
  const e = { ...base, destinations: { youtube: { videoId: 'v', overrides: {}, snapshots: [snap('2026-11-01T00:00:00Z'), snap('2026-12-25T00:00:00Z')] } } };
  assert.deepEqual(pruneEpisode(e, now).destinations?.youtube?.snapshots.map((s) => s.at), ['2026-12-25T00:00:00Z']);
});

test('disconnecting YouTube removes transcripts and snapshots but keeps Digital Producer text', () => {
  const e = { ...base, transcript: { videoId: 'v', trackKind: 'asr', language: 'en', cues: [], fetchedAt: '2026-12-20T00:00:00Z' } };
  const out = stripYouTubeData(e);
  assert.equal(out.transcript, undefined);
  assert.equal(out.ai.chosenTitle, 'T');
});
