import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeChapters, chaptersToText, textToChapters } from './writing.ts';

test('chapters start at zero, sorted, at least 10s apart', () => {
  const ch = normalizeChapters(
    [
      { time: '05:00', title: 'Review' },
      { time: '00:12', title: 'Intro' },
      { time: '05:05', title: 'Too close' },
      { time: '1:10:00', title: 'Wrap' },
      { time: 'bad', title: 'Skip' },
    ],
    5000,
  );
  assert.deepEqual(ch.map((c) => c.start), [0, 300, 4200]);
  assert.equal(chaptersToText(ch).split('\n')[0], '0:00:00 Intro');
});

test('round trips chapter text', () => {
  const ch = textToChapters('00:00 Intro\n12:30 - Heat review\nnot a chapter');
  assert.deepEqual(ch, [
    { start: 0, title: 'Intro' },
    { start: 750, title: 'Heat review' },
  ]);
});
