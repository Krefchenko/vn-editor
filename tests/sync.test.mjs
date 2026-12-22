// Sync between this device and a GitHub repository, against fake-github.mjs. Each test starts from
// a repository and a device that have the sample story, unless it says otherwise.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GitHub, SyncError, jsonText, sync } from '../sync.js';
import { fromZip, usedFiles } from '../story.js';
import { fakeGitHub } from './fake-github.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sampleBytes = new Uint8Array(fs.readFileSync(path.join(root, 'sample-story.zip')));
const enc = new TextEncoder(), text = b => new TextDecoder().decode(b);
const clone = o => structuredClone(o);

// ---------- helpers ----------

// The files a story folder holds, as path -> bytes, the way the editor writes them.
function storyFiles(story, assets, folder = 'story') {
  const out = new Map(), put = (p, t) => out.set(`${folder}/${p}`, enc.encode(t));
  put('project.json', jsonText(story.project));
  put('library.json', jsonText(story.library));
  for (const c of story.project.chapters) for (const id of c.scenes) put(`chapters/${c.id}/${id}.json`, jsonText(story.scenes[id]));
  for (const [p, bytes] of assets) if (usedFiles(story.library).has(p)) out.set(`${folder}/${p}`, bytes);
  return out;
}

// The story as GitHub holds it, read back from the fake's files.
function remoteStory(gh, folder = 'story') {
  const files = gh.files(), get = p => JSON.parse(text(files.get(`${folder}/${p}`)));
  const project = get('project.json'), library = get('library.json'), scenes = {};
  for (const c of project.chapters) for (const id of c.scenes) scenes[id] = get(`chapters/${c.id}/${id}.json`);
  return { project, library, scenes };
}
const localOf = dev => ({ project: dev.story.project, library: dev.story.library, scenes: dev.story.scenes });

// Answers the questions sync asks, in order. A question with no answer left fails the test.
function answers(...list) {
  const asked = [];
  const ask = async q => {
    asked.push(q);
    if (!list.length) throw new Error(`unexpected question: ${q.type}`);
    return list.shift();
  };
  return { ask, asked };
}

const TOKEN = 'good-token';
// The GitHub client the editor uses, with fetch pointed at the fake. Tests run one at a time, so this is safe.
function client(gh, token = TOKEN) {
  globalThis.fetch = gh.fetch;
  return new GitHub({ repo: gh.repo, branch: gh.branch, token });
}

async function loadSample() {
  const { story, assets } = await fromZip(sampleBytes);
  return { story, assets };
}

// A device that has the given story (the sample by default) and no sync history yet.
async function deviceWith(story, assets) {
  const sample = await loadSample();
  return { story: clone(story ?? sample.story), assets: new Map(assets ?? sample.assets), base: null };
}

async function syncDevice(dev, gh, ask, token) {
  const out = await sync(client(gh, token), 'story', dev.story, dev.assets, dev.base, ask);
  if (out) {
    dev.story = out.story;
    for (const [p, bytes] of out.files) dev.assets.set(p, bytes);
    dev.base = out.base;
    dev.report = out.report;
  }
  return out;
}

// A repository with the sample story, and a device that has synced it once.
async function connected() {
  const gh = fakeGitHub();
  const sample = await loadSample();
  gh.seed(storyFiles(sample.story, sample.assets));
  const dev = await deviceWith(sample.story, sample.assets);
  assert.ok(await syncDevice(dev, gh, answers('upload').ask));
  return { gh, dev };
}

const sceneFile = (story, id) => `story/chapters/${story.project.chapters.find(c => c.scenes.includes(id)).id}/${id}.json`;

// ---------- first sync ----------

test('first sync into a story folder that does not exist yet uploads the story and asks nothing', async () => {
  const gh = fakeGitHub();
  const readme = enc.encode('# Games\n'), notes = enc.encode('keep me');
  gh.seed(new Map([['README.md', readme], ['other/notes.txt', notes]]));
  const commits = gh.commitCount();
  const dev = await deviceWith();
  const q = answers();
  await syncDevice(dev, gh, q.ask);
  assert.deepEqual(q.asked, []);
  assert.deepEqual(remoteStory(gh), localOf(dev));
  assert.deepEqual(gh.files().get('README.md'), readme);
  assert.deepEqual(gh.files().get('other/notes.txt'), notes);
  assert.equal(gh.commitCount(), commits + 1);
  assert.ok(dev.report.sent.length > 0);
});

test('first sync into an empty repository says to push the project first, and changes nothing', async () => {
  const gh = fakeGitHub();
  const dev = await deviceWith();
  await assert.rejects(syncDevice(dev, gh, answers().ask), err => err instanceof SyncError && /repository is empty/.test(err.message));
  assert.equal(gh.commitCount(), 0);
});

test('first sync with a story already on GitHub asks, and “upload” makes GitHub hold this device’s story', async () => {
  const gh = fakeGitHub();
  const sample = await loadSample();
  const old = clone(sample.story);
  old.project.title = 'Old title';
  old.scenes.old_scene = { id: 'old_scene', title: 'Only on GitHub', background: '', music: '', next: '', steps: [] };
  old.project.chapters[0].scenes.push('old_scene');
  gh.seed(storyFiles(old, sample.assets));
  const dev = await deviceWith(sample.story, sample.assets);
  const q = answers('upload');
  await syncDevice(dev, gh, q.ask);
  assert.equal(q.asked[0].type, 'first');
  assert.equal(q.asked[0].title, 'Old title');
  assert.equal(q.asked[0].scenes, Object.keys(sample.story.scenes).length + 1, 'the sample’s scenes and old_scene');
  assert.deepEqual(remoteStory(gh), localOf(dev));
  assert.equal(gh.files().has('story/chapters/ch01/old_scene.json'), false, 'the scene only GitHub had is removed');
});

test('first sync with a story already on GitHub: “download” makes this device hold GitHub’s story', async () => {
  const gh = fakeGitHub();
  const sample = await loadSample();
  const remote = clone(sample.story);
  remote.project.title = 'Remote title';
  remote.scenes.cafe_warm.steps[0].boxes[0].text = 'Changed on GitHub';
  gh.seed(storyFiles(remote, sample.assets));
  const commits = gh.commitCount();
  const dev = await deviceWith(sample.story, new Map());
  dev.story.project.title = 'Local title';
  const q = answers('download');
  await syncDevice(dev, gh, q.ask);
  assert.equal(q.asked[0].type, 'first');
  assert.equal(dev.story.project.title, 'Remote title');
  assert.equal(dev.story.scenes.cafe_warm.steps[0].boxes[0].text, 'Changed on GitHub');
  assert.equal(dev.assets.size, usedFiles(sample.story.library).size, 'the pictures and sounds in use come down too');
  assert.equal(gh.commitCount(), commits, 'downloading changes nothing on GitHub');
  assert.ok(dev.report.got[0].includes('GitHub’s story'));
});

test('first sync that is cancelled at the question changes nothing on either side', async () => {
  const gh = fakeGitHub();
  const sample = await loadSample();
  gh.seed(storyFiles(sample.story, sample.assets));
  const head = gh.head(), commits = gh.commitCount(), blobs = gh.blobCount();
  const dev = await deviceWith(sample.story, sample.assets);
  dev.story.project.title = 'Mine';
  const before = clone(dev.story);
  assert.equal(await syncDevice(dev, gh, answers(null).ask), null);
  assert.equal(gh.head(), head);
  assert.equal(gh.commitCount(), commits);
  assert.equal(gh.blobCount(), blobs);
  assert.deepEqual(dev.story, before);
});

test('the first sync of an identical story makes no commit', async () => {
  const gh = fakeGitHub();
  const sample = await loadSample();
  gh.seed(storyFiles(sample.story, sample.assets));
  const commits = gh.commitCount();
  const dev = await deviceWith(sample.story, sample.assets);
  await syncDevice(dev, gh, answers('upload').ask);
  assert.equal(gh.commitCount(), commits);
});

// ---------- later syncs ----------

test('a change made on this device only is sent, and no question is asked', async () => {
  const { gh, dev } = await connected();
  dev.story.scenes.river_pier = { ...dev.story.scenes.river_pier, title: 'Pier, at dusk' };
  const q = answers();
  await syncDevice(dev, gh, q.ask);
  assert.deepEqual(q.asked, []);
  assert.equal(remoteStory(gh).scenes.river_pier.title, 'Pier, at dusk');
  assert.ok(dev.report.sent.some(x => x.includes('Pier, at dusk')));
});

test('a change made on GitHub only is taken, and no question is asked', async () => {
  const { gh, dev } = await connected();
  const scene = clone(dev.story.scenes.rain_street);
  scene.steps[0].boxes[0].text = 'Edited on GitHub';
  gh.push({ [sceneFile(dev.story, 'rain_street')]: jsonText(scene) });
  const q = answers();
  await syncDevice(dev, gh, q.ask);
  assert.deepEqual(q.asked, []);
  assert.equal(dev.story.scenes.rain_street.steps[0].boxes[0].text, 'Edited on GitHub');
  assert.ok(dev.report.got.some(x => x.includes(scene.title)));
});

test('changes on both sides to different scenes are both kept, with no question', async () => {
  const { gh, dev } = await connected();
  dev.story.scenes.river_pier = { ...dev.story.scenes.river_pier, title: 'Local pier' };
  const remote = clone(dev.story.scenes.home_quiet);
  remote.title = 'Remote quiet';
  gh.push({ [sceneFile(dev.story, 'home_quiet')]: jsonText(remote) });
  const q = answers();
  await syncDevice(dev, gh, q.ask);
  assert.deepEqual(q.asked, []);
  assert.equal(dev.story.scenes.river_pier.title, 'Local pier');
  assert.equal(dev.story.scenes.home_quiet.title, 'Remote quiet');
  assert.equal(remoteStory(gh).scenes.river_pier.title, 'Local pier');
  assert.equal(remoteStory(gh).scenes.home_quiet.title, 'Remote quiet');
});

for (const choice of ['mine', 'theirs', 'both']) {
  test(`the same scene changed in both places, answered “${choice}”`, async () => {
    const { gh, dev } = await connected();
    dev.story.scenes.river_pier = { ...dev.story.scenes.river_pier, title: 'Mine' };
    const remote = clone(dev.story.scenes.river_pier);
    remote.title = 'Theirs';
    remote.steps.find(x => x.type === 'text').boxes[0].text = 'Theirs too';
    gh.push({ [sceneFile(dev.story, 'river_pier')]: jsonText(remote) });
    const q = answers(choice);
    await syncDevice(dev, gh, q.ask);
    assert.equal(q.asked.length, 1);
    assert.equal(q.asked[0].type, 'scene');
    assert.equal(q.asked[0].mine.title, 'Mine');
    assert.equal(q.asked[0].theirs.title, 'Theirs');
    const there = remoteStory(gh);
    if (choice === 'mine') {
      assert.equal(dev.story.scenes.river_pier.title, 'Mine');
      assert.equal(there.scenes.river_pier.title, 'Mine');
      assert.equal(dev.story.project.chapters[0].scenes.includes('river_pier_github'), false);
    }
    if (choice === 'theirs') {
      assert.equal(dev.story.scenes.river_pier.title, 'Theirs');
      assert.equal(there.scenes.river_pier.title, 'Theirs');
    }
    if (choice === 'both') {
      assert.equal(dev.story.scenes.river_pier.title, 'Mine');
      assert.equal(dev.story.scenes.river_pier_github.title, 'Theirs (GitHub’s version)');
      assert.equal(dev.story.scenes.river_pier_github.steps.find(x => x.type === 'text').boxes[0].text, 'Theirs too');
      const scenes = dev.story.project.chapters[0].scenes;
      assert.equal(scenes[scenes.indexOf('river_pier') + 1], 'river_pier_github', 'GitHub’s copy comes after it');
      assert.equal(there.scenes.river_pier_github.title, 'Theirs (GitHub’s version)');
      assert.equal(dev.report.both.length, 1);
    }
    assert.deepEqual(remoteStory(gh), localOf(dev), 'both places now agree');
  });
}

test('the library merges when each side added something different, with no question', async () => {
  const { gh, dev } = await connected();
  dev.story.library.characters.lee = { name: 'Lee', color: '#2f7d32', poses: {} };
  const hall = enc.encode('<svg xmlns="http://www.w3.org/2000/svg"><rect width="4" height="4"/></svg>');
  const remote = clone(dev.story.library);
  remote.backgrounds.hall = { name: 'Hall', image: 'art/backgrounds/hall.svg' };
  gh.push({ 'story/library.json': jsonText(remote), 'story/art/backgrounds/hall.svg': hall });
  const q = answers();
  await syncDevice(dev, gh, q.ask);
  assert.deepEqual(q.asked, []);
  assert.equal(dev.story.library.characters.lee.name, 'Lee');
  assert.equal(dev.story.library.backgrounds.hall.name, 'Hall');
  assert.deepEqual(dev.assets.get('art/backgrounds/hall.svg'), hall, 'the picture from GitHub came down');
  assert.deepEqual(remoteStory(gh).library, dev.story.library);
});

test('the story settings merge when each side changed a different part, with no question', async () => {
  const { gh, dev } = await connected();
  dev.story.project.title = 'Local title';
  const remote = clone(dev.story.project);
  remote.variables.luck = 0;
  gh.push({ 'story/project.json': jsonText(remote) });
  const q = answers();
  await syncDevice(dev, gh, q.ask);
  assert.deepEqual(q.asked, []);
  assert.equal(dev.story.project.title, 'Local title');
  assert.equal(dev.story.project.variables.luck, 0);
  assert.equal(remoteStory(gh).project.title, 'Local title');
});

test('a library conflict asks, and each answer keeps the chosen name', async () => {
  for (const [choice, name] of [['mine', 'Mia Chen'], ['theirs', 'Mia L.']]) {
    const { gh, dev } = await connected();
    dev.story.library.characters.mia.name = 'Mia Chen';
    const remote = clone(dev.story.library);
    remote.characters.mia.name = 'Mia L.';
    gh.push({ 'story/library.json': jsonText(remote) });
    const q = answers(choice);
    await syncDevice(dev, gh, q.ask);
    assert.equal(q.asked[0].type, 'fields');
    assert.equal(q.asked[0].file, 'library');
    assert.deepEqual(q.asked[0].conflicts.map(c => c.path), [['characters', 'mia', 'name']]);
    assert.equal(dev.story.library.characters.mia.name, name, choice);
    assert.equal(remoteStory(gh).library.characters.mia.name, name, `GitHub after “${choice}”`);
  }
});

test('a story-settings conflict asks, and cancelling it changes nothing', async () => {
  const { gh, dev } = await connected();
  dev.story.project.title = 'Local title';
  const remote = clone(dev.story.project);
  remote.title = 'Remote title';
  gh.push({ 'story/project.json': jsonText(remote) });
  const head = gh.head();
  const q = answers(null);
  assert.equal(await syncDevice(dev, gh, q.ask), null);
  assert.equal(q.asked[0].type, 'fields');
  assert.equal(q.asked[0].file, 'project');
  assert.equal(gh.head(), head);
  assert.equal(dev.story.project.title, 'Local title');
});


test('a scene deleted on this device and changed on GitHub is kept, with a note', async () => {
  const { gh, dev } = await connected();
  const file = 'story/chapters/ch01/cafe_order.json';
  const theirs = clone(dev.story.scenes.cafe_order);
  theirs.steps[0].boxes[0].text = 'Edited on GitHub while deleted here';
  gh.push({ [file]: jsonText(theirs) });
  dev.story.project.chapters[0].scenes = dev.story.project.chapters[0].scenes.filter(id => id !== 'cafe_order');
  delete dev.story.scenes.cafe_order;
  const q = answers();
  await syncDevice(dev, gh, q.ask);
  assert.deepEqual(q.asked, []);
  assert.ok(dev.report.notes.some(n => n.includes('was deleted on this device')), JSON.stringify(dev.report.notes));
  assert.equal(dev.story.scenes.cafe_order?.steps[0].boxes[0].text, 'Edited on GitHub while deleted here', 'the changed scene is still in the story');
  assert.equal(dev.story.project.chapters[0].scenes.includes('cafe_order'), true, 'and still listed in its chapter');
  assert.match(text(gh.files().get(file)), /Edited on GitHub while deleted here/, 'and still on GitHub');
});

test('a scene deleted on GitHub and changed on this device is kept, with a note', async () => {
  const { gh, dev } = await connected();
  const file = 'story/chapters/ch01/cafe_order.json';
  dev.story.scenes.cafe_order = { ...dev.story.scenes.cafe_order, title: 'Changed here' };
  const project = clone(dev.story.project);
  project.chapters[0].scenes = project.chapters[0].scenes.filter(id => id !== 'cafe_order');
  gh.push({ 'story/project.json': jsonText(project), [file]: null });
  const q = answers();
  await syncDevice(dev, gh, q.ask);
  assert.deepEqual(q.asked, []);
  assert.ok(dev.report.notes.some(n => n.includes('was deleted on GitHub')), JSON.stringify(dev.report.notes));
  assert.equal(dev.story.scenes.cafe_order?.title, 'Changed here', 'the changed scene is still in the story');
  assert.equal(dev.story.project.chapters[0].scenes.includes('cafe_order'), true, 'and still listed in its chapter');
});

test('a picture replaced on this device only is sent', async () => {
  const { gh, dev } = await connected();
  const bytes = enc.encode('<svg xmlns="http://www.w3.org/2000/svg"><circle r="9"/></svg>');
  dev.assets.set('art/backgrounds/cafe.svg', bytes);
  const q = answers();
  await syncDevice(dev, gh, q.ask);
  assert.deepEqual(q.asked, []);
  assert.deepEqual(gh.files().get('story/art/backgrounds/cafe.svg'), bytes);
});

test('a picture replaced on GitHub only is taken, with no question', async () => {
  const { gh, dev } = await connected();
  const bytes = enc.encode('<svg xmlns="http://www.w3.org/2000/svg"><path d=""/></svg>');
  gh.push({ 'story/art/backgrounds/river.svg': bytes });
  const q = answers();
  await syncDevice(dev, gh, q.ask);
  assert.deepEqual(q.asked, []);
  assert.deepEqual(dev.assets.get('art/backgrounds/river.svg'), bytes);
});

test('a picture replaced in both places asks, and each answer keeps that picture', async () => {
  for (const choice of ['mine', 'theirs']) {
    const { gh, dev } = await connected();
    const mine = enc.encode('<svg xmlns="http://www.w3.org/2000/svg"><g id="mine"/></svg>');
    const theirs = enc.encode('<svg xmlns="http://www.w3.org/2000/svg"><g id="theirs"/></svg>');
    dev.assets.set('art/backgrounds/cafe.svg', mine);
    gh.push({ 'story/art/backgrounds/cafe.svg': theirs });
    const q = answers(choice);
    await syncDevice(dev, gh, q.ask);
    assert.equal(q.asked[0].type, 'file');
    assert.equal(q.asked[0].path, 'art/backgrounds/cafe.svg');
    const expected = choice === 'mine' ? mine : theirs;
    assert.deepEqual(dev.assets.get('art/backgrounds/cafe.svg'), expected, choice);
    assert.deepEqual(gh.files().get('story/art/backgrounds/cafe.svg'), expected, `GitHub after “${choice}”`);
  }
});

test('someone pushing while a sync runs is retried, and both changes end up in the story', async () => {
  const { gh, dev } = await connected();
  dev.story.scenes.river_pier = { ...dev.story.scenes.river_pier, title: 'Mine during a race' };
  const pushed = clone(dev.story.scenes.rain_street);
  pushed.title = 'Pushed during the sync';
  gh.pushBeforeNextMove(() => gh.push({ [sceneFile(dev.story, 'rain_street')]: jsonText(pushed) }, 'Someone else'));
  const patches = () => gh.requests.filter(r => r.startsWith('PATCH')).length;
  const before = patches();
  const q = answers();
  await syncDevice(dev, gh, q.ask);
  assert.equal(patches() - before, 2, 'the first move was refused, and the second went through');
  assert.equal(remoteStory(gh).scenes.river_pier.title, 'Mine during a race');
  assert.equal(remoteStory(gh).scenes.rain_street.title, 'Pushed during the sync');
  assert.equal(dev.story.scenes.rain_street.title, 'Pushed during the sync');
});

test('a move refused once, with nothing else pushed, is tried again', async () => {
  const { gh, dev } = await connected();
  dev.story.project.title = 'Once refused';
  gh.refuseNextMove(1);
  await syncDevice(dev, gh, answers().ask);
  assert.equal(remoteStory(gh).project.title, 'Once refused');
});

test('GitHub that keeps refusing gives up with a plain message', async () => {
  const { gh, dev } = await connected();
  dev.story.project.title = 'Never lands';
  gh.refuseNextMove(10);
  await assert.rejects(syncDevice(dev, gh, answers().ask), err => err instanceof SyncError && /kept changing/.test(err.message));
});

test('cancelling in the middle of a sync changes nothing on GitHub', async () => {
  const { gh, dev } = await connected();
  dev.story.scenes.river_pier = { ...dev.story.scenes.river_pier, title: 'Mine' };
  dev.story.scenes.cafe_order = { ...dev.story.scenes.cafe_order, title: 'Mine too' };
  const remote1 = clone(dev.story.scenes.river_pier);
  remote1.title = 'Theirs';
  const remote2 = clone(dev.story.scenes.cafe_order);
  remote2.title = 'Theirs too';
  gh.push({ [sceneFile(dev.story, 'river_pier')]: jsonText(remote1), [sceneFile(dev.story, 'cafe_order')]: jsonText(remote2) });
  const head = gh.head(), commits = gh.commitCount(), blobs = gh.blobCount(), base = dev.base;
  const q = answers('mine', null);
  assert.equal(await syncDevice(dev, gh, q.ask), null);
  assert.equal(q.asked.length, 2, 'the first answer was given, then the sync was cancelled');
  assert.equal(gh.head(), head);
  assert.equal(gh.commitCount(), commits);
  assert.equal(gh.blobCount(), blobs);
  assert.equal(dev.base, base);
});

test('an expired token says so, and nothing is changed', async () => {
  const { gh, dev } = await connected();
  dev.story.project.title = 'Not sent';
  gh.token = 'a-new-token'; // GitHub now wants the new token; the device still holds the old one
  const head = gh.head();
  await assert.rejects(syncDevice(dev, gh, answers().ask), err => err instanceof SyncError && /didn’t accept the token/.test(err.message));
  assert.equal(gh.head(), head);
});

test('a token that cannot change the repository says what it needs', async () => {
  const { gh, dev } = await connected();
  dev.story.project.title = 'Not sent';
  gh.readOnly = true;
  await assert.rejects(syncDevice(dev, gh, answers().ask), err => err instanceof SyncError && /Contents: Read and write/.test(err.message));
  await assert.rejects(client(gh).check(), err => err instanceof SyncError && /can read this repository but not change it/.test(err.message));
});

test('no network says the work is safe on this device, and changes nothing', async () => {
  const { gh, dev } = await connected();
  dev.story.project.title = 'Still here';
  const story = dev.story;
  gh.offline = true;
  await assert.rejects(syncDevice(dev, gh, answers().ask), err => err instanceof SyncError && /can’t be reached.*safe on this device/.test(err.message));
  assert.equal(dev.story, story);
  assert.equal(dev.story.project.title, 'Still here');
});

test('files outside the story folder, and .import files, are never touched', async () => {
  const sample = await loadSample();
  const gh = fakeGitHub();
  const outside = {
    'README.md': '# Mine',
    'docs/story/project.json': '{"title":"Not the story"}',
    'story_backup/chapters/ch01/old.json': '{"id":"old"}',
    'story/art/backgrounds/cafe.svg.import': 'importer settings',
    'story/audio/music/night_rain.wav.import': 'more settings',
  };
  gh.seed(new Map([...storyFiles(sample.story, sample.assets), ...Object.entries(outside).map(([p, t]) => [p, enc.encode(t)])]));
  const before = new Map(gh.files());
  const dev = await deviceWith(sample.story, sample.assets);
  await syncDevice(dev, gh, answers('upload').ask);
  dev.story.project.title = 'Edited here';
  dev.story.scenes.river_pier = { ...dev.story.scenes.river_pier, title: 'Edited pier' };
  await syncDevice(dev, gh, answers().ask);
  for (const p of Object.keys(outside)) assert.deepEqual(gh.files().get(p), before.get(p), `${p} changed or went missing`);
});

test('a download never brings in .import files from GitHub', async () => {
  const sample = await loadSample();
  const gh = fakeGitHub();
  gh.seed(new Map([...storyFiles(sample.story, sample.assets), ['story/art/backgrounds/cafe.svg.import', enc.encode('x')]]));
  const dev = await deviceWith(sample.story, new Map());
  await syncDevice(dev, gh, answers('download').ask);
  assert.equal([...dev.assets.keys()].some(k => k.endsWith('.import')), false);
});

test('syncing twice in a row makes no second commit', async () => {
  const { gh, dev } = await connected();
  dev.story.scenes.river_pier = { ...dev.story.scenes.river_pier, title: 'Once' };
  await syncDevice(dev, gh, answers().ask);
  const commits = gh.commitCount(), head = gh.head();
  const q = answers();
  await syncDevice(dev, gh, q.ask);
  assert.deepEqual(q.asked, []);
  assert.equal(gh.commitCount(), commits);
  assert.equal(gh.head(), head);
  assert.deepEqual(dev.report.sent, []);
});

test('a sync commit says what it sent, so the history reads well', async () => {
  const { gh, dev } = await connected();
  dev.story.scenes.river_pier = { ...dev.story.scenes.river_pier, title: 'Message test' };
  await syncDevice(dev, gh, answers().ask);
  assert.equal(gh.message(), 'Story edits from the editor: 1 change\n\nScene “Message test”');
});
