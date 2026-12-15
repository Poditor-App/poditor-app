import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contextChapters, contextDescription, contextKeywords, contextSummary, contextTitles } from './contextWriter.ts';
import type { Episode, Show } from './types.ts';

const show = {
  id: 's', name: 'Popcorn Tribunal', youtubeSource: '', filmLookup: true, checklistTemplate: [], createdAt: '',
  profile: { tone: '', titleFormat: 'Film Title (Year) | Popcorn Tribunal', avoidWords: 'masterpiece', titleMaxChars: 70, summaryMaxChars: 600, descriptionMaxChars: 1500 },
} as Show;

const cue = (start: number, text: string) => ({ start, end: start + 5, text });
const episode = {
  id: 'e', showId: 's', workingTitle: 'Heat at 30', topic: 'Is the diner scene the best in crime films', airDate: '', guests: 'Sam Lee',
  status: 'Transcribed', notes: '- Rewatch in 4K\n- Debate the ending', research: [], checklist: [], createdAt: '', updatedAt: '',
  rundown: [
    { id: '1', title: 'Intro', minutes: 5, points: '' },
    { id: '2', title: 'Bank heist', minutes: 20, points: 'shootout downtown' },
    { id: '3', title: 'Diner scene', minutes: 20, points: 'Pacino and De Niro coffee' },
    { id: '4', title: 'Verdict', minutes: 5, points: '' },
  ],
  films: [{ tmdbId: 1, title: 'Heat', year: '1995', director: 'Michael Mann', cast: ['Al Pacino', 'Robert De Niro', 'Val Kilmer'] }],
  transcript: {
    cues: [
      cue(0, 'welcome to popcorn tribunal'), cue(200, 'hello'), cue(320, 'so the bank heist and that shootout'),
      cue(900, 'shootout downtown is loud'), cue(1500, 'okay the diner scene'), cue(1510, 'coffee with pacino'),
      cue(2700, 'our verdict'), cue(2990, 'bye'),
    ],
  },
  ai: { titles: [], chosenTitle: '', spotifySummary: '', youtubeDescription: '', chapters: [], keywords: [] },
} as unknown as Episode;

test('titles use the show format and stay unique and short', () => {
  const t = contextTitles(show, episode);
  assert.equal(t[0], 'Heat (1995) | Popcorn Tribunal');
  assert.ok(t.length >= 3 && t.length <= 5);
  assert.equal(new Set(t).size, t.length);
  t.forEach((x) => assert.ok(x.length <= 70));
});

test('summary names the film and fits the limit', () => {
  const s = contextSummary(show, episode);
  assert.match(s, /^On this episode of Popcorn Tribunal: Heat \(1995\), directed by Michael Mann/);
  assert.match(s, /Bank heist, Diner scene and Verdict/);
  assert.ok(s.length <= 600);
  assert.ok(contextSummary({ ...show, profile: { ...show.profile, summaryMaxChars: 120 } }, episode).length <= 120);
});

test('description lists the rundown', () => {
  const d = contextDescription(show, episode);
  assert.match(d, /In this episode:\n- Bank heist: shootout downtown/);
});

test('chapters follow the transcript where the segment is said', () => {
  const ch = contextChapters(episode);
  assert.deepEqual(ch.map((c) => c.title), ['Intro', 'Bank heist', 'Diner scene', 'Verdict']);
  assert.equal(ch[0].start, 0);
  assert.equal(ch[1].start, 320);
  assert.equal(ch[2].start, 1500);
  assert.equal(ch[3].start, 2700);
});

test('chapters use rundown minutes without a transcript', () => {
  const ch = contextChapters({ ...episode, transcript: undefined });
  assert.deepEqual(ch.map((c) => c.start), [0, 300, 1500, 2700]);
});

test('keywords start with the film and skip avoided words', () => {
  const k = contextKeywords(show, episode);
  assert.equal(k[0], 'heat');
  assert.ok(k.includes('michael mann'));
  assert.ok(k.length <= 15);
});

test('says what to add when there is nothing to work from', () => {
  const empty = { ...episode, workingTitle: '', topic: '', films: [], guests: '', rundown: [], notes: '', transcript: undefined } as Episode;
  assert.throws(() => contextTitles({ ...show, profile: { ...show.profile, titleFormat: '' } }, empty));
  assert.throws(() => contextChapters(empty));
});

test('the transcript alone is enough for every section', () => {
  const said = (start: number, text: string) => ({ start, end: start + 8, text });
  const cues = [];
  for (let t = 0; t < 1800; t += 30) {
    const part = t < 600 ? 'the bank heist was wild and the bank heist score' : t < 1200 ? 'that diner scene with the coffee and the diner scene talk' : 'our final verdict on the ending and the final verdict vote';
    cues.push(said(t, part));
  }
  const bare = {
    ...episode, workingTitle: 'Untitled episode', topic: '', guests: '', notes: '', rundown: [], films: [],
    videoTitle: '', transcript: { cues },
  } as unknown as Episode;
  const plain = { ...show, profile: { ...show.profile, titleFormat: '' } };
  const titles = contextTitles(plain, bare);
  assert.ok(titles.length >= 2);
  assert.match(titles.join(' '), /Bank Heist|Diner Scene|Final Verdict/);
  assert.match(contextSummary(plain, bare), /^On this episode of Popcorn Tribunal: /);
  assert.match(contextDescription(plain, bare), /In this episode:\n- /);
  const ch = contextChapters(bare);
  assert.deepEqual(ch.map((c) => c.start), [0, 600, 1200]);
  assert.equal(ch[0].title, 'Intro');
  assert.match(ch[1].title, /Diner Scene/);
  assert.match(ch[2].title, /Final Verdict/);
  assert.ok(contextKeywords(plain, bare).includes('bank heist'));
});

test('uses the replay title when the working title was never set', () => {
  const ep = { ...episode, workingTitle: 'Untitled episode', films: [], topic: '', videoTitle: 'Heat live review' } as unknown as Episode;
  assert.ok(contextTitles({ ...show, profile: { ...show.profile, titleFormat: '' } }, ep).includes('Heat live review'));
});
