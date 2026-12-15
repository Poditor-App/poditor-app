import { test } from 'node:test';
import assert from 'node:assert/strict';
import { combineForImport, mergeRemote, pendingChanges, type Known } from './merge.ts';
import type { AppData, Episode, Show } from './types.ts';

const show = (id: string, name = id) => ({ id, name }) as unknown as Show;
const ep = (id: string, showId: string, title = id, updatedAt = '2026-01-01') =>
  ({ id, showId, workingTitle: title, updatedAt }) as unknown as Episode;
const data = (shows: Show[], episodes: Episode[]): AppData => ({ version: 1, shows, episodes, updatedAt: '' });
const k = (entries: [string, unknown, number][]): Known => new Map(entries.map(([key, rec, v]) => [key, { version: v, json: JSON.stringify(rec) }]));

test('pendingChanges finds new, edited and deleted records in a safe order', () => {
  const s1 = show('s1');
  const e1 = ep('e1', 's1');
  const known = k([
    ['show:s1', s1, 3],
    ['episode:e1', e1, 2],
    ['episode:gone', ep('gone', 's1'), 5],
    ['show:old', show('old'), 1],
  ]);
  const changes = pendingChanges(data([s1, show('s2')], [ep('e1', 's1', 'edited'), ep('e2', 's2')]), known);
  assert.deepEqual(
    changes.map((c) => `${c.op} ${c.kind}:${c.id}@${c.baseVersion}`),
    ['put show:s2@0', 'put episode:e1@2', 'put episode:e2@0', 'delete episode:gone@5', 'delete show:old@1'],
  );
});

test('mergeRemote takes server updates but keeps unsaved local edits', () => {
  const known = k([
    ['show:s1', show('s1'), 1],
    ['episode:e1', ep('e1', 's1'), 1],
    ['episode:e2', ep('e2', 's1'), 1],
  ]);
  const local = data([show('s1')], [ep('e1', 's1', 'my edit'), ep('e2', 's1'), ep('e3', 's1', 'new here')]);
  const remote = {
    shows: [{ id: 's1', version: 2, data: show('s1', 'Renamed elsewhere') }],
    episodes: [
      { id: 'e1', version: 2, data: ep('e1', 's1', 'their edit') },
      { id: 'e2', version: 2, data: ep('e2', 's1', 'their edit 2') },
      { id: 'e4', version: 1, data: ep('e4', 's1', 'added elsewhere') },
    ],
  };
  const { data: out, known: next } = mergeRemote(local, remote, known);
  assert.equal(out.shows[0].name, 'Renamed elsewhere');
  const titles = Object.fromEntries(out.episodes.map((e) => [e.id, e.workingTitle]));
  assert.deepEqual(titles, { e1: 'my edit', e2: 'their edit 2', e4: 'added elsewhere', e3: 'new here' });
  // The unsaved edit is pushed against the version we knew, so the server can flag the conflict.
  assert.equal(next.get('episode:e1')!.version, 1);
  assert.equal(next.get('episode:e2')!.version, 2);
});

test('mergeRemote drops records deleted elsewhere and keeps local deletes pending', () => {
  const known = k([
    ['show:s1', show('s1'), 1],
    ['episode:e1', ep('e1', 's1'), 1],
    ['episode:e2', ep('e2', 's1'), 1],
  ]);
  const local = data([show('s1')], [ep('e1', 's1')]); // e2 deleted here, not saved yet
  const remote = { shows: [{ id: 's1', version: 1, data: show('s1') }], episodes: [{ id: 'e2', version: 1, data: ep('e2', 's1') }] }; // e1 deleted elsewhere
  const { data: out, known: next } = mergeRemote(local, remote, known);
  assert.deepEqual(out.episodes, []);
  assert.ok(next.has('episode:e2'));
  assert.deepEqual(pendingChanges(out, next).map((c) => `${c.op} ${c.id}`), ['delete e2']);
});

test('combineForImport merges Drive and browser copies, newest episode wins', () => {
  const drive = { shows: [show('s1')], episodes: [ep('e1', 's1', 'old', '2026-01-01'), ep('orphan', 'nope')] };
  const browser = { shows: [show('s1'), show('s2')], episodes: [ep('e1', 's1', 'new', '2026-02-01'), ep('e2', 's2')] };
  const out = combineForImport(drive, browser, null);
  assert.deepEqual(out.shows.map((s) => s.id), ['s1', 's2']);
  assert.deepEqual(out.episodes.map((e) => `${e.id}:${e.workingTitle}`), ['e1:new', 'e2:e2']);
});
