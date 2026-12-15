import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyNameFixes, findNameFixes, withNameFixes } from './nameFix.ts';
import type { Episode, Show } from './types.ts';

const show = {
  id: 's', name: 'Popcorn Tribunal', youtubeSource: '', filmLookup: true, checklistTemplate: [], createdAt: '',
  profile: { tone: '', titleFormat: '', avoidWords: '', titleMaxChars: 70, summaryMaxChars: 600, descriptionMaxChars: 1500, hosts: 'Tony Tellez' },
} as Show;

const cue = (start: number, text: string) => ({ start, end: start + 5, text });
const ep = (texts: string[], films = [] as Episode['films']) =>
  ({
    id: 'e', showId: 's', workingTitle: '', topic: '', airDate: '', guests: '', notes: '', rundown: [], research: [], checklist: [],
    films, transcript: { cues: texts.map((t, i) => cue(i * 10, t)) },
    ai: { titles: [], chosenTitle: '', spotifySummary: '', youtubeDescription: '', chapters: [], keywords: [] },
  }) as unknown as Episode;

const batman = [{ tmdbId: 1, title: 'The Batman', year: '2022', director: 'Matt Reeves', cast: ['Robert Pattinson', 'Zoë Kravitz', 'Paul Dano'], characters: ['Bruce Wayne'] }];
const bond = [{ tmdbId: 2, title: 'Goldfinger', year: '1964', director: 'Guy Hamilton', cast: ['Sean Connery', 'Gert Fröbe'] }];

test('finds misheard full names from the film cast', () => {
  const s = findNameFixes(show, ep(['i think robert patson was great', 'robert patson again', 'and shan conry too'], [...batman, ...bond]));
  assert.deepEqual(s.map((x) => [x.from, x.to, x.count]), [
    ['robert patson', 'Robert Pattinson', 2],
    ['shan conry', 'Sean Connery', 1],
  ]);
});

test('finds a name split across two caption lines', () => {
  const s = findNameFixes(show, ep(['what about robert', 'patson in the suit'], batman));
  assert.equal(s[0]?.to, 'Robert Pattinson');
});

test('leaves names that are already right and ordinary words alone', () => {
  const s = findNameFixes(show, ep(['robert pattinson and the heat of the moment', 'it was a great movie'], batman));
  assert.equal(s.length, 0);
});

test('a lone surname needs the film or first name nearby', () => {
  assert.equal(findNameFixes(show, ep(['pattison is cool'], [])).length, 0);
  const s = findNameFixes(show, ep(['the batman is dark', 'pattison is cool'], batman));
  assert.deepEqual(s.map((x) => x.to), ['Pattinson']);
});

test('rejected fixes are not offered again', () => {
  const e = ep(['robert patson'], batman);
  assert.equal(findNameFixes(show, e, [{ from: 'robert patson', to: 'Robert Pattinson', status: 'rejected' }]).length, 0);
});

test('accepted fixes are applied, also across lines', () => {
  const cues = [cue(0, 'what about Robert'), cue(5, 'Patson in the suit'), cue(10, 'shan conry rules')];
  const out = applyNameFixes(cues, [
    { from: 'robert patson', to: 'Robert Pattinson', status: 'accepted' },
    { from: 'shan conry', to: 'Sean Connery', status: 'accepted' },
  ]);
  assert.deepEqual(out.map((c) => c.text), ['what about Robert Pattinson', 'in the suit', 'Sean Connery rules']);
  const e = { ...ep(['shan conry rules'], bond), nameFixes: [{ from: 'shan conry', to: 'Sean Connery', status: 'accepted' as const }] };
  assert.equal(withNameFixes(e).transcript?.cues[0].text, 'Sean Connery rules');
});

test('a possessive keeps its s', () => {
  const out = applyNameFixes([cue(0, "Michael Man's Heat")], [{ from: 'michael man', to: 'Michael Mann', status: 'accepted' }]);
  assert.equal(out[0].text, "Michael Mann's Heat");
});
