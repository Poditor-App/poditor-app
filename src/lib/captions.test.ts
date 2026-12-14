import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCaptions, cleanCues, toSrt, toTxt } from './captions.ts';

const rolling = `1
00:00:00,000 --> 00:00:02,000
welcome back to the

2
00:00:02,000 --> 00:00:04,000
welcome back to the show tonight we

3
00:00:04,000 --> 00:00:06,000
show tonight we are talking [Music]

4
00:00:06,000 --> 00:00:09,000
about Heat from 1995
`;

test('parses SRT', () => {
  const cues = parseCaptions(rolling);
  assert.equal(cues.length, 4);
  assert.equal(cues[1].start, 2);
  assert.equal(cues[3].text, 'about Heat from 1995');
});

test('parses SBV', () => {
  const cues = parseCaptions('0:00:01.000,0:00:03.500\nhello there\n\n0:00:03.500,0:00:05.000\ngeneral &amp; friends\n');
  assert.deepEqual(cues.map((c) => c.text), ['hello there', 'general & friends']);
  assert.equal(cues[0].end, 3.5);
});

test('parses WebVTT with tags', () => {
  const cues = parseCaptions('WEBVTT\n\n00:00:01.000 --> 00:00:02.000 align:start\n<c>hi</c> <00:00:01.500><c>you</c>\n');
  assert.equal(cues[0].text, 'hi you');
});

test('removes rolling overlap and sound tags', () => {
  const cleaned = cleanCues(parseCaptions(rolling));
  const text = cleaned.map((c) => c.text).join(' ');
  assert.equal(text, 'welcome back to the show tonight we are talking about Heat from 1995');
});

test('exports SRT and TXT', () => {
  const cleaned = cleanCues(parseCaptions(rolling));
  const srt = toSrt(cleaned);
  assert.match(srt, /^1\n00:00:00,000 --> /);
  const txt = toTxt(cleaned);
  assert.match(txt, /^\[0:00:00\] welcome back/);
});
