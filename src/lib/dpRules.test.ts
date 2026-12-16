import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contextDescription, contextSummary, contextTitles } from './contextWriter.ts';
import { applyRules } from './writing.ts';
import { isDateOnly, rulesOf } from './dpRules.ts';
import { suggestRules } from './learnRules.ts';
import type { Episode, Show, ShowProfile } from './types.ts';

const profile: ShowProfile = { tone: '', titleFormat: '', avoidWords: '', titleMaxChars: 70, summaryMaxChars: 600, descriptionMaxChars: 1500 };
const show = (p: Partial<ShowProfile> = {}) =>
  ({ id: 's', name: 'Popcorn Tribunal', youtubeSource: '', filmLookup: true, checklistTemplate: [], createdAt: '', profile: { ...profile, ...p } }) as Show;

const episode = {
  id: 'e', showId: 's', workingTitle: 'Popcorn Tribunal Live 12/14/2026', videoTitle: '', topic: 'Is the diner scene the best in crime films',
  airDate: '', guests: 'Sam Lee', status: 'Transcribed', notes: 'The movie still holds up', research: [], checklist: [], createdAt: '', updatedAt: '',
  rundown: [{ id: '2', title: 'Bank heist', minutes: 20, points: '' }],
  films: [{ tmdbId: 1, title: 'Heat', year: '1995', director: 'Michael Mann', cast: ['Al Pacino'] }],
  ai: { titles: [], chosenTitle: '', spotifySummary: '', youtubeDescription: '', chapters: [], keywords: [] },
} as unknown as Episode;

test('old Writing profile carries over', () => {
  const r = rulesOf(show({ titleFormat: 'Film Title (Year) | Popcorn Tribunal', avoidWords: 'Epic, insane' }));
  assert.equal(r.titlePatterns[0], '{film} ({year}) | Popcorn Tribunal');
  assert.deepEqual(r.neverUse, ['epic', 'insane']);
  assert.equal(r.guestCredit, 'description');
});

test('titles lead with the film or topic, never a date, and leave guests out by default', () => {
  const t = contextTitles(show(), episode);
  assert.equal(t[0], 'Heat (1995) | Popcorn Tribunal');
  assert.ok(t.every((x) => !/12\/14/.test(x)));
  assert.ok(t.every((x) => !x.includes('Sam Lee')));
});

test('guest credit adds names to titles when asked', () => {
  const t = contextTitles(show({ titlePatterns: ['{film} ({year})'], guestCredit: 'featuring' }), episode);
  assert.equal(t[0], 'Heat (1995) ft. Sam Lee');
});

test('questions in titles off drops question titles', () => {
  const ep = { ...episode, films: [] } as unknown as Episode;
  const s = show({ titlePatterns: ['{topic}?', '{segment}'], allowQuestions: false });
  assert.deepEqual(contextTitles(s, { ...ep, topic: 'Is the diner scene the best' } as Episode), ['Bank heist']);
});

test('swap words, never use, opening line, sign-off, links and always use', () => {
  const s = show({
    swapWords: 'movie > film', avoidWords: 'holds', openingLine: 'This week on {show}:', signOff: 'New episodes every Tuesday.',
    links: 'patreon.com/popcorn', alwaysUse: '#PopcornTribunal',
  });
  const d = contextDescription(s, episode);
  assert.match(d, /^This week on Popcorn Tribunal: Heat \(1995\)/);
  assert.ok(!/holds up/.test(d));
  assert.match(d, /New episodes every Tuesday\.\n\npatreon\.com\/popcorn/);
  assert.match(d, /#PopcornTribunal$/);
  const sum = contextSummary(show({ swapWords: 'movie > film' }), { ...episode, notes: 'The movie still holds up' } as Episode);
  assert.match(sum, /The film still holds up/);
});

test('blocks can be reordered and switched off', () => {
  const d = contextDescription(
    show({ descriptionBlocks: [{ id: 'guests', on: true }, { id: 'opening', on: true }, { id: 'notes', on: false }, { id: 'rundown', on: false }] }),
    episode,
  );
  assert.match(d, /^Joined by Sam Lee\.\n\nOn this episode of Popcorn Tribunal: Heat/);
  assert.ok(!d.includes('In this episode'));
});

test('date-only titles are spotted', () => {
  assert.ok(isDateOnly('Popcorn Tribunal Live 12/14/2026', 'Popcorn Tribunal'));
  assert.ok(isDateOnly('Live stream - Dec 14'));
  assert.ok(!isDateOnly('Heat at 30'));
});

test('AI output still follows Never use, Swap words and limits', () => {
  const r = rulesOf(show({ avoidWords: 'epic', swapWords: 'movie > film', titleMaxChars: 30 }));
  const out = applyRules({ section: 'titles', titles: ['An epic night', 'The movie that started it all and then some more'] }, r);
  assert.deepEqual(out, { section: 'titles', titles: ['The film that started it all'] });
});

test('learns rules from past titles and descriptions', () => {
  const titles = ['Heat (1995) | Popcorn Tribunal', 'Alien (1979) | Popcorn Tribunal', 'Jaws (1975) | Popcorn Tribunal', 'Rocky (1976) | Popcorn Tribunal', 'Up (2009) | Popcorn Tribunal'];
  const descs = ['This week on Popcorn Tribunal we watch Heat.\n\nNew episodes every Tuesday.', 'This week on Popcorn Tribunal we watch Alien.\n\nNew episodes every Tuesday.'].join('\n---\n');
  const s = suggestRules({ ...profile, titlePatterns: ['{topic}'] }, 'Popcorn Tribunal', titles.join('\n'), descs);
  const by = Object.fromEntries(s.map((x) => [x.id, x]));
  assert.equal(by.pattern.patch.titlePatterns?.[0], '{film} ({year}) | {show}');
  assert.equal(by.signoff.patch.signOff, 'New episodes every Tuesday.');
  assert.equal(by.opening.patch.openingLine, 'This week on {show}:');
  assert.equal(by.questions.patch.allowQuestions, false);
});
