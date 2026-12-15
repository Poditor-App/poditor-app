import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createD1 } from './d1.js';
import { handleApi } from '../src/api.js';

const CLIENT = 'client.apps.googleusercontent.com';
// Google's token check, faked: a token "tok:<email>" belongs to <email>.
globalThis.fetch = async (url) => {
  const token = decodeURIComponent(String(url).split('access_token=')[1] || '');
  if (!token.startsWith('tok:')) return new Response('{}', { status: 400 });
  return Response.json({ aud: CLIENT, email: token.slice(4), email_verified: 'true', expires_in: 3600 });
};

function client(env, email) {
  return async (method, path, body) => {
    const req = new Request(`https://w.test${path}`, {
      method,
      headers: { Authorization: `Bearer tok:${email}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    try {
      return { status: 200, body: await handleApi(req, env, new URL(req.url)) };
    } catch (err) {
      return { status: err.status ?? 500, body: { error: err.message, ...(err.extra || {}) } };
    }
  };
}

const show = (id, name = 'Popcorn Tribunal') => ({ id, name, youtubeSource: '', profile: {}, filmLookup: false, checklistTemplate: [], createdAt: '2026-12-01' });
const episode = (id, showId, extra = {}) => ({
  id,
  showId,
  workingTitle: 'Heat',
  topic: '',
  airDate: '',
  guests: '',
  status: 'Idea',
  notes: 'secret notes',
  rundown: [],
  research: [{ id: 'r1', url: 'https://x.test', note: '' }],
  films: [],
  ai: { titles: [], chosenTitle: '', spotifySummary: '', youtubeDescription: '', chapters: [], keywords: [] },
  checklist: [],
  createdAt: '2026-12-01',
  updatedAt: '2026-12-01',
  ...extra,
});

async function setup() {
  const env = { DB: createD1(), GOOGLE_CLIENT_ID: CLIENT };
  const tony = client(env, 'tony@x.test');
  const sam = client(env, 'sam@x.test');
  const gus = client(env, 'gus@x.test');
  await tony('PUT', '/api/me', { name: 'Tony' });
  await sam('PUT', '/api/me', { name: 'Sam' });
  await tony('PUT', '/api/shows/pt', { data: show('pt'), baseVersion: 0 });
  await tony('PUT', '/api/episodes/heat', { showId: 'pt', data: episode('heat', 'pt'), baseVersion: 0 });
  await tony('PUT', '/api/episodes/other', { showId: 'pt', data: episode('other', 'pt'), baseVersion: 0 });
  return { env, tony, sam, gus };
}

async function invite(from, to, email, role, episodeIds) {
  const r = await from('POST', '/api/shows/pt/invites', { email, role, episodeIds });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const a = await to('POST', `/api/invites/${r.body.invite.id}/accept`);
  assert.equal(a.status, 200, JSON.stringify(a.body));
  return r.body.invite;
}

test('whoever adds a show is its Producer', async () => {
  const { tony } = await setup();
  const d = await tony('GET', '/api/data');
  assert.equal(d.body.shows[0].role, 'producer');
  assert.equal(d.body.episodes.length, 2);
});

test('invite, accept, and the invite only works for its own email', async () => {
  const { tony, sam, gus } = await setup();
  const r = await tony('POST', '/api/shows/pt/invites', { email: 'Sam@X.test', role: 'talent' });
  assert.equal(r.body.invite.email, 'sam@x.test');
  const pending = await sam('GET', '/api/data');
  assert.equal(pending.body.invites.length, 1);
  assert.equal(pending.body.invites[0].showName, 'Popcorn Tribunal');
  assert.equal(pending.body.invites[0].invitedByName, 'Tony');
  assert.equal(pending.body.shows.length, 0);
  assert.equal((await gus('POST', `/api/invites/${r.body.invite.id}/accept`)).status, 403);
  assert.equal((await sam('POST', `/api/invites/${r.body.invite.id}/accept`)).status, 200);
  const after = await sam('GET', '/api/data');
  assert.equal(after.body.shows[0].role, 'talent');
  assert.equal(after.body.invites.length, 0);
  assert.equal((await tony('POST', '/api/shows/pt/invites', { email: 'sam@x.test', role: 'guest' })).status, 409);
});

test('talent edits pre-production only; other changes are left out', async () => {
  const { tony, sam } = await setup();
  await invite(tony, sam, 'sam@x.test', 'talent');
  const d = await sam('GET', '/api/data');
  const ep = d.body.episodes.find((e) => e.id === 'heat');
  const edited = { ...ep.data, workingTitle: 'Heat (1995)', status: 'Planned', ai: { ...ep.data.ai, chosenTitle: 'Hacked' } };
  const r = await sam('PUT', '/api/episodes/heat', { showId: 'pt', data: edited, baseVersion: ep.version });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.ignored, ['producer']);
  const stored = (await tony('GET', '/api/data')).body.episodes.find((e) => e.id === 'heat');
  assert.equal(stored.data.workingTitle, 'Heat (1995)');
  assert.equal(stored.data.status, 'Planned');
  assert.equal(stored.data.ai.chosenTitle, '');
  assert.equal(stored.data.edits.plan.by, 'Sam');
  // Talent can't move an episode past Streamed, delete it, or change the show.
  const ready = await sam('PUT', '/api/episodes/heat', { showId: 'pt', data: { ...stored.data, status: 'Ready' }, baseVersion: stored.version });
  assert.deepEqual(ready.body.ignored, ['status']);
  assert.equal((await sam('DELETE', '/api/episodes/heat')).status, 403);
  assert.equal((await sam('PUT', '/api/shows/pt', { data: show('pt', 'Mine'), baseVersion: 1 })).status, 403);
  // But can add an episode.
  assert.equal((await sam('PUT', '/api/episodes/new1', { showId: 'pt', data: episode('new1', 'pt'), baseVersion: 0 })).status, 200);
});

test('guests see only their episodes, only plan and rundown, and can only approve', async () => {
  const { tony, gus } = await setup();
  await invite(tony, gus, 'gus@x.test', 'guest', ['heat']);
  const d = await gus('GET', '/api/data');
  assert.equal(d.body.episodes.length, 1);
  const ep = d.body.episodes[0];
  assert.equal(ep.data.notes, 'secret notes');
  assert.deepEqual(ep.data.research, []);
  assert.equal(d.body.shows[0].role, 'guest');
  assert.equal((await gus('PUT', '/api/episodes/heat', { showId: 'pt', data: ep.data, baseVersion: ep.version })).status, 403);
  assert.equal((await gus('GET', '/api/shows/pt/team')).status, 403);
  assert.equal((await gus('POST', '/api/episodes/other/approve')).status, 404);
  assert.equal((await gus('POST', '/api/episodes/heat/approve')).status, 200);
  const stored = (await tony('GET', '/api/data')).body.episodes.find((e) => e.id === 'heat');
  assert.ok(stored.data.approvals['gus@x.test'].at);
  // A producer's save can't wipe the approval.
  const { approvals: _a, ...withoutApprovals } = stored.data;
  await tony('PUT', '/api/episodes/heat', { showId: 'pt', data: { ...withoutApprovals, topic: 'x' }, baseVersion: stored.version });
  const again = (await tony('GET', '/api/data')).body.episodes.find((e) => e.id === 'heat');
  assert.ok(again.data.approvals['gus@x.test']);
});

test('a show always keeps a Producer, and every Producer manages the team', async () => {
  const { tony, sam } = await setup();
  assert.equal((await tony('DELETE', '/api/shows/pt/members/tony@x.test')).status, 409);
  assert.equal((await tony('PUT', '/api/shows/pt/members/tony@x.test', { role: 'talent' })).status, 409);
  await invite(tony, sam, 'sam@x.test', 'producer');
  // Sam, also a Producer, can now change Tony's role, and Tony can leave.
  assert.equal((await sam('PUT', '/api/shows/pt/members/tony@x.test', { role: 'talent' })).status, 200);
  assert.equal((await sam('DELETE', '/api/shows/pt/members/sam@x.test')).status, 409);
  assert.equal((await tony('DELETE', '/api/shows/pt/members/tony@x.test')).status, 200);
  const team = await sam('GET', '/api/shows/pt/team');
  assert.deepEqual(team.body.members.map((m) => m.email), ['sam@x.test']);
});

test('removed members lose access; cancelled and declined invites disappear', async () => {
  const { tony, sam, gus } = await setup();
  await invite(tony, sam, 'sam@x.test', 'talent');
  assert.equal((await tony('DELETE', '/api/shows/pt/members/sam@x.test')).status, 200);
  assert.equal((await sam('GET', '/api/data')).body.shows.length, 0);
  const r = await tony('POST', '/api/shows/pt/invites', { email: 'gus@x.test', role: 'guest', episodeIds: ['heat'] });
  assert.equal((await gus('DELETE', `/api/invites/${r.body.invite.id}`)).status, 200);
  assert.equal((await gus('GET', '/api/data')).body.invites.length, 0);
  assert.equal((await tony('POST', '/api/shows/pt/invites', { email: 'gus@x.test', role: 'guest', episodeIds: [] })).status, 400);
});

test('Drive links are per person', async () => {
  const { tony, sam } = await setup();
  await invite(tony, sam, 'sam@x.test', 'talent');
  await tony('PUT', '/api/drive-links/heat', { folderId: 'f-tony', docId: 'd-tony' });
  await sam('PUT', '/api/drive-links/heat', { folderId: 'f-sam' });
  assert.deepEqual((await tony('GET', '/api/data')).body.driveLinks, [{ itemId: 'heat', folderId: 'f-tony', docId: 'd-tony' }]);
  assert.deepEqual((await sam('GET', '/api/data')).body.driveLinks, [{ itemId: 'heat', folderId: 'f-sam', docId: undefined }]);
});

test('deleting my data keeps shows that have another Producer', async () => {
  const { tony, sam } = await setup();
  await sam('PUT', '/api/shows/solo', { data: show('solo', 'Solo'), baseVersion: 0 });
  await invite(tony, sam, 'sam@x.test', 'producer');
  const r = await sam('DELETE', '/api/me');
  assert.equal(r.body.shows, 1);
  const d = await tony('GET', '/api/data');
  assert.equal(d.body.shows.length, 1);
  assert.equal(d.body.episodes.length, 2);
});

test('migration 0002 turns owners into producers and keeps their Drive folders', async () => {
  const db = createD1({ upTo: '0001_init.sql' });
  db.sqlite.exec(`INSERT INTO shows VALUES ('pt', '{"id":"pt","driveFolderId":"F1"}', 1, 'tony@x.test', 't', 'tony@x.test', 't', NULL);
    INSERT INTO show_members VALUES ('pt', 'tony@x.test', 'owner', 'tony@x.test', 't');
    INSERT INTO episodes VALUES ('heat', 'pt', '{"id":"heat","driveFolderId":"F2","driveDocId":"D2"}', 1, 'tony@x.test', 't', 'tony@x.test', 't', NULL);`);
  db.migrate();
  assert.equal(db.sqlite.prepare('SELECT role FROM show_members').get().role, 'producer');
  const links = db.sqlite.prepare('SELECT item_id, folder_id, doc_id FROM drive_links ORDER BY item_id').all();
  assert.deepEqual(links.map((l) => [l.item_id, l.folder_id, l.doc_id]), [['heat', 'F2', 'D2'], ['pt', 'F1', null]]);
});
