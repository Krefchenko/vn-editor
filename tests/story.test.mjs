import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FORMAT, fromZip, issues, links, reachable, slug, toZip, upgrade, usage, usedFiles } from '../story.js';
import { readZip, writeZip } from '../zip.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sampleBytes = new Uint8Array(fs.readFileSync(path.join(root, 'sample-story.zip')));
const json = o => new TextEncoder().encode(JSON.stringify(o));
const text = (over = {}) => ({ id: 't1', type: 'text', character: '', pose: '', position: '', background: '', music: '', boxes: [{ id: 'b1', text: 'Hello' }], ...over });

// A small, correct story. Tests change one thing at a time.
function smallStory() {
  return {
    project: { format: 3, title: 'Small', start: 'a', variables: { trust: 0 }, chapters: [{ id: 'c1', name: 'One', scenes: ['a', 'b'] }] },
    library: { characters: { mia: { name: 'Mia', color: '#c2415f', poses: { happy: { name: 'Happy', image: 'art/characters/mia/happy.png' } } } },
      backgrounds: { cafe: { name: 'Café', image: 'art/backgrounds/cafe.png' } }, music: {}, sounds: {} },
    scenes: {
      a: { id: 'a', title: 'A', background: 'cafe', music: 'none', next: 'b', steps: [text()] },
      b: { id: 'b', title: 'B', background: '', music: '', next: '', steps: [text({ id: 't2', boxes: [{ id: 'b2', text: 'Bye' }] })] },
    },
  };
}

// Puts a story into the zip layout the editor reads.
function zipOf(story, extra = []) {
  const files = [['story/project.json', json(story.project)], ['story/library.json', json(story.library)]];
  for (const c of story.project.chapters) for (const id of c.scenes) files.push([`story/chapters/${c.id}/${id}.json`, json(story.scenes[id])]);
  return writeZip([...files, ...extra]);
}

test('the sample story round trips through toZip and fromZip unchanged', async () => {
  const { story, assets } = await fromZip(sampleBytes);
  const again = await fromZip(toZip(story, assets));
  assert.deepEqual(again.story, story);
  assert.equal(again.assets.size, assets.size);
  for (const [p, data] of assets) assert.deepEqual(again.assets.get(p), data, p);
});

test('the sample story has nothing to fix', async () => {
  const { story, assets } = await fromZip(sampleBytes);
  assert.deepEqual(issues(story, assets), []);
  assert.equal(story.project.format, FORMAT);
});

test('a picture nothing in the library uses is left out of the export', async () => {
  const story = smallStory();
  const { assets } = await fromZip(toZip(story, new Map([['art/backgrounds/unused.png', new Uint8Array([1, 2, 3])]])));
  assert.equal(assets.size, 0);
});

test('a format 1 story is upgraded: variables and the library’s missing kinds are filled in', () => {
  const old = { project: { format: 1, title: 'Old', start: 'a', chapters: [{ id: 'c', name: 'C', scenes: ['a'] }] }, library: { characters: {}, backgrounds: {} }, scenes: { a: { id: 'a', steps: [] } } };
  const up = upgrade(old);
  assert.equal(up.project.format, FORMAT);
  assert.deepEqual(up.project.variables, {});
  assert.deepEqual(up.library.sounds, {});
  assert.deepEqual(up.library.music, {});
  assert.deepEqual(up.library.characters, {});
});

test('a format 1 zip is opened and upgraded', async () => {
  const story = smallStory();
  story.project.format = 1;
  delete story.project.variables;
  delete story.library.music;
  delete story.library.sounds;
  const { story: got } = await fromZip(zipOf(story));
  assert.equal(got.project.format, FORMAT);
  assert.deepEqual(got.project.variables, {});
  assert.deepEqual(got.library.music, {});
  assert.deepEqual(got.library.sounds, {});
  assert.equal(got.scenes.a.steps[0].boxes[0].text, 'Hello');
});

test('a format 2 zip is opened as version 3, keeping its scenes', async () => {
  const story = smallStory();
  story.project.format = 2;
  const { story: got } = await fromZip(zipOf(story));
  assert.equal(got.project.format, 3);
  assert.deepEqual(got.scenes, story.scenes);
});

test('a story made with a newer editor is refused and nothing is returned', async () => {
  const story = smallStory();
  story.project.format = 4;
  await assert.rejects(fromZip(zipOf(story)), /made with a newer version of the editor/);
});

test('a story with no scenes is refused', async () => {
  const story = smallStory();
  story.project.chapters = [{ id: 'c1', name: 'Empty', scenes: [] }];
  await assert.rejects(fromZip(zipOf(story)), /has no scenes/);
});

test('a zip without project.json or library.json is refused and names the missing file', async () => {
  const story = smallStory();
  const noProject = writeZip([['story/library.json', json(story.library)], ['story/chapters/c1/a.json', json(story.scenes.a)]]);
  await assert.rejects(fromZip(noProject), /missing story\/project\.json/);
  const noLibrary = writeZip([['story/project.json', json(story.project)], ['story/chapters/c1/a.json', json(story.scenes.a)]]);
  await assert.rejects(fromZip(noLibrary), /missing story\/library\.json/);
});

test('a scene listed by the project but missing from the zip is refused', async () => {
  const story = smallStory();
  const files = [['story/project.json', json(story.project)], ['story/library.json', json(story.library)], ['story/chapters/c1/a.json', json(story.scenes.a)]];
  await assert.rejects(fromZip(writeZip(files)), /missing story\/chapters\/c1\/b\.json/);
});

test('scene files the project does not list are left out', async () => {
  const story = smallStory();
  const { story: got } = await fromZip(zipOf(story, [['story/chapters/c1/leftover.json', json({ id: 'leftover', steps: [] })]]));
  assert.deepEqual(Object.keys(got.scenes).sort(), ['a', 'b']);
});

test('pictures and sounds come out of a zip, but .import files and other folders do not', async () => {
  const story = smallStory();
  const extra = [
    ['story/art/backgrounds/cafe.png', new Uint8Array([137, 80, 78, 71])],
    ['story/art/backgrounds/cafe.png.import', new Uint8Array([1])],
    ['story/audio/music/rain.ogg', new Uint8Array([79, 103, 103, 83])],
    ['story/other/notes.txt', new Uint8Array([2])],
  ];
  const { assets } = await fromZip(zipOf(story, extra));
  assert.deepEqual([...assets.keys()].sort(), ['art/backgrounds/cafe.png', 'audio/music/rain.ogg']);
});

test('a zip that is not a zip is refused by fromZip with the zip message', async () => {
  await assert.rejects(fromZip(new TextEncoder().encode('{"title":"x"}')), /This is not a zip file/);
});

// ---------- slugs ----------

test('slug makes a plain lowercase id from accents and spaces', () => {
  assert.equal(slug('Café Ñandú'), 'cafe_nandu');
  assert.equal(slug('  Meet Mia!  '), 'meet_mia');
  assert.equal(slug('Scene 1 — the end'), 'scene_1_the_end');
});

test('slug adds a number when the name is taken', () => {
  assert.equal(slug('Hello', { hello: 1 }), 'hello_2');
  assert.equal(slug('Hello', { hello: 1, hello_2: 1 }), 'hello_3');
  assert.equal(slug('Hello', { hello_2: 1 }), 'hello');
});

test('slug falls back for empty names and names with no letters or digits', () => {
  assert.equal(slug(''), 'scene');
  assert.equal(slug('   '), 'scene');
  assert.equal(slug('...'), 'scene');
  assert.equal(slug('..'), 'scene');
  assert.equal(slug('/../../'), 'scene');
  assert.equal(slug('', {}, 'variable'), 'variable');
  assert.equal(slug('', { scene: 1 }), 'scene_2');
});

test('slug gives fallback names for scripts without Latin letters, and numbers them apart', () => {
  assert.equal(slug('東京'), 'scene');
  assert.equal(slug('東京', { scene: 1 }), 'scene_2');
});

test('slug keeps very long names to 40 characters before any number', () => {
  const long = slug('x'.repeat(200));
  assert.equal(long.length, 40);
  assert.match(long, /^[a-z0-9_]+$/);
  assert.equal(slug('x'.repeat(200), { [long]: 1 }).length, 42);
});

test('slug never gives back something outside a-z, 0-9 and underscore', () => {
  for (const name of ['../etc/passwd', 'a/b\\c', 'Tab\tnew\nline', 'emoji 😀 here', '"quoted" <tag>', 'é'.repeat(3)]) {
    assert.match(slug(name), /^[a-z0-9_]+$/, name);
  }
});

// ---------- links, reachable, usage, issues ----------

test('links lists every scene a scene can go to, once, without empty ones', () => {
  const scene = {
    next: 'b',
    steps: [
      { type: 'choice', options: [{ to: 'c' }, { to: '' }, { to: 'b' }] },
      { type: 'if', to: 'd' },
      { type: 'if', to: '' },
    ],
  };
  assert.deepEqual(links(scene).sort(), ['b', 'c', 'd']);
  assert.deepEqual(links({ next: '', steps: [] }), []);
});

test('reachable follows links from the first scene and stops at missing scenes', () => {
  const story = smallStory();
  story.scenes.c = { id: 'c', title: 'Lost', background: '', music: '', next: '', steps: [] };
  story.scenes.a.steps.push({ id: 'g', type: 'if', to: 'missing' });
  assert.deepEqual([...reachable(story)].sort(), ['a', 'b']);
});

test('reachable handles loops without running forever', () => {
  const story = smallStory();
  story.scenes.b.next = 'a';
  assert.deepEqual([...reachable(story)].sort(), ['a', 'b']);
});

test('usage counts pictures, music, sounds and variables used in scenes', () => {
  const story = smallStory();
  story.library.music = { rain: { name: 'Rain', file: 'audio/music/rain.ogg' } };
  story.scenes.b.music = 'rain';
  story.scenes.b.steps.push({ id: 's', type: 'set', var: 'trust', op: 'add', value: 1 }, { id: 'i', type: 'if', if: { var: 'trust', op: '>=', value: 1 }, to: 'a' });
  const used = usage(story);
  assert.equal(used.get('background:cafe'), 1);
  assert.equal(used.get('variable:trust'), 2);
  assert.equal(used.get('music:rain'), 1);
  assert.equal(used.get('background:missing'), undefined);
});

test('usedFiles lists every picture and sound the library points to, and nothing empty', () => {
  const story = smallStory();
  story.library.music = { rain: { name: 'Rain', file: 'audio/music/rain.ogg' }, blank: { name: 'Blank', file: '' } };
  assert.deepEqual([...usedFiles(story.library)].sort(), ['art/backgrounds/cafe.png', 'art/characters/mia/happy.png', 'audio/music/rain.ogg']);
});

test('issues reports an unreachable scene, a missing scene and empty text', () => {
  const story = smallStory();
  story.scenes.c = { id: 'c', title: 'Alone', background: '', music: '', next: '', steps: [text({ boxes: [{ id: 'x', text: '  ' }] })] };
  story.project.chapters[0].scenes.push('c');
  story.scenes.b.next = 'nowhere';
  const found = issues(story).map(i => `${i.id}: ${i.message}`);
  assert.ok(found.includes('c: Nothing leads to this scene'), found.join('\n'));
  assert.ok(found.some(m => m.startsWith('b: Leads to “nowhere”, which doesn’t exist')), found.join('\n'));
  assert.ok(found.some(m => m.startsWith('c: Step 1, text box 1 is empty')), found.join('\n'));
});

test('issues reports a choice with no options, an option with no text, and an option that goes nowhere at the end', () => {
  const story = smallStory();
  story.scenes.b.steps.push({ id: 'ch', type: 'choice', prompt: 'Pick', options: [] });
  story.scenes.b.steps.push({ id: 'ch2', type: 'choice', prompt: 'Pick', options: [{ id: 'o', text: ' ', to: '' }] });
  story.scenes.b.next = '';
  const found = issues(story).filter(i => i.id === 'b').map(i => i.message);
  assert.ok(found.includes('The choice in step 2 has no options'), found.join('\n'));
  assert.ok(found.includes('Option 1 in step 3 has no text'), found.join('\n'));
  assert.ok(found.includes('Option 1 in step 3 goes nowhere'), found.join('\n'));
});

test('issues flags a jump with no scene, a gameplay with no name, a sound not chosen and a show with no character', () => {
  const story = smallStory();
  story.scenes.b.steps.push(
    { id: 'j', type: 'if', to: '' },
    { id: 'g', type: 'event', name: '', args: {}, save_as: '' },
    { id: 's', type: 'sound', sound: '' },
    { id: 'h', type: 'show', character: '', pose: '', position: 'left' },
  );
  const found = issues(story).filter(i => i.id === 'b').map(i => i.message);
  assert.ok(found.includes('The jump in step 2 has no scene to go to'), found.join('\n'));
  assert.ok(found.includes('The gameplay in step 3 has no name'), found.join('\n'));
  assert.ok(found.includes('The sound in step 4 isn’t chosen'), found.join('\n'));
  assert.ok(found.includes('Step 5 has no character'), found.join('\n'));
});

test('issues flags a gameplay setting with spaces in its name, no variable chosen, or an unknown variable', () => {
  const story = smallStory();
  story.scenes.b.steps.push({ id: 'g', type: 'event', name: 'fishing', args: { 'two words': 1, sides: '{}', hi: 'Hi {nobody}' }, save_as: '' });
  const found = issues(story).filter(i => i.id === 'b').map(i => i.message);
  assert.ok(found.some(m => m.includes('“two words”') && m.includes('spaces')), found.join('\n'));
  assert.ok(found.includes('The setting “sides” in step 2 has no variable chosen'), found.join('\n'));
  assert.ok(found.some(m => m.includes('nobody')), found.join('\n'));
});

test('issues reports a step that uses a character, variable, background or pose the library does not have', () => {
  const story = smallStory();
  story.scenes.b.steps.push(
    { id: 'p', type: 'text', character: 'ren', pose: 'happy', position: 'left', background: 'nowhere', music: '', boxes: [{ id: 'q', text: 'Hi' }] },
    { id: 'v', type: 'set', var: 'money', op: 'add', value: 1 },
    { id: 'm', type: 'text', character: 'mia', pose: 'sad', position: 'left', background: '', music: '', boxes: [{ id: 'r', text: 'Hi' }] },
  );
  const found = issues(story).filter(i => i.id === 'b').map(i => i.message);
  assert.ok(found.includes('Step 2 uses a character that isn’t in the library (“ren”)'), found.join('\n'));
  assert.ok(found.includes('Step 2 uses a background that isn’t in the library (“nowhere”)'), found.join('\n'));
  assert.ok(found.includes('Step 3 uses a variable that isn’t in the library (“money”)'), found.join('\n'));
  assert.ok(found.includes('Step 4 uses a pose that Mia doesn’t have (“sad”)'), found.join('\n'));
});

test('issues reports missing pictures once, in the library, when the files are given', () => {
  const story = smallStory();
  const assets = new Map([['art/characters/mia/happy.png', new Uint8Array([1])]]);
  const found = issues(story, assets);
  const lib = found.filter(i => i.lib);
  assert.equal(lib.length, 1);
  assert.equal(lib[0].lib, 'backgrounds');
  assert.match(lib[0].message, /Café/);
  assert.deepEqual(issues(story).filter(i => i.lib), [], 'without files, nothing is checked');
});

test('a variable used in a choice option that is not defined is reported', () => {
  const story = smallStory();
  story.scenes.a.steps.push({ id: 'c', type: 'choice', prompt: 'Pick', options: [{ id: 'o', text: 'Yes', to: '', if: { var: 'nope', op: '>=', value: 1 } }] });
  const found = issues(story).filter(i => i.id === 'a').map(i => i.message);
  assert.ok(found.some(m => m.includes('“nope”')), found.join('\n'));
});

test('issues ignores a scene with no steps, since it carries on to its next scene', () => {
  const story = smallStory();
  story.scenes.b.steps = [];
  story.scenes.b.next = 'a';
  assert.deepEqual(issues(story).filter(i => i.id === 'b'), []);
});

test('a small story keeps its chapters and start scene through toZip and fromZip', async () => {
  const story = smallStory();
  const { story: got } = await fromZip(toZip(story, new Map()));
  assert.deepEqual(got.project.chapters, story.project.chapters);
  assert.equal(got.project.start, 'a');
});

test('a zip whose story folder sits inside another folder, as Windows can make it, opens the same story', async () => {
  const story = smallStory();
  const outer = zipOf(story, [['story/art/backgrounds/cafe.png', new Uint8Array([137, 80, 78, 71])]]);
  const files = await readZip(outer);
  const wrapped = writeZip([...files].map(([p, data]) => [`My Story/${p}`, data]));
  const { story: got, assets } = await fromZip(wrapped);
  assert.deepEqual(got.scenes, (await fromZip(outer)).story.scenes);
  assert.deepEqual([...assets.keys()], ['art/backgrounds/cafe.png']);
});

test('issues reports a time limit under a second, and a timeout that names no option of its choice', () => {
  const story = smallStory();
  story.scenes.b.steps.push({ id: 'ch', type: 'choice', prompt: 'Quick', seconds: 0.5, options: [{ id: 'o', text: 'Go', to: '' }] });
  story.scenes.b.steps.push({ id: 'ch2', type: 'choice', prompt: 'Quick', seconds: 5, timeout: 'gone', options: [{ id: 'p', text: 'Go', to: '' }] });
  story.scenes.b.steps.push({ id: 'ch3', type: 'choice', prompt: 'Quick', seconds: 5, timeout: 'p', options: [{ id: 'p', text: 'Go', to: '' }] });
  const found = issues(story).filter(i => i.id === 'b' && i.message.startsWith('The time limit')).map(i => i.message);
  assert.ok(found.includes('The time limit in step 2 must be at least 1 second'), found.join('\n'));
  assert.ok(found.includes('The time limit in step 3 runs out to an option that isn’t in that choice'), found.join('\n'));
  assert.equal(found.length, 2, found.join('\n'));
});
