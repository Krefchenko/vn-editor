import { test } from 'node:test';
import assert from 'node:assert/strict';
import { firstStory } from '../starter.js';
import { fromZip, issues, toZip } from '../story.js';

const library = {
  characters: {
    mia: { name: 'Mia', poses: { happy: { name: 'Happy', image: 'art/characters/mia/happy.png' }, sad: { name: 'Sad', image: 'art/characters/mia/sad.png' } } },
    ren: { name: 'Ren', poses: { calm: { name: 'Calm', image: 'art/characters/ren/calm.png' } } },
  },
  backgrounds: { cafe: { name: 'Café', image: 'art/backgrounds/cafe.png' } },
  music: {},
  sounds: {},
};

test('two characters stand on either side, then each says their line', () => {
  const story = firstStory({ title: ' Night Walk ', picks: ['mia', 'ren'], background: 'cafe', lines: { mia: 'Hi there.', ren: '  Hello.  ' }, library });
  assert.equal(story.project.title, 'Night Walk');
  assert.equal(story.project.start, 'scene_1');
  const { steps, background } = story.scenes.scene_1;
  assert.equal(background, 'cafe');
  assert.deepEqual(steps.map(s => s.type), ['show', 'show', 'text', 'text']);
  assert.deepEqual(steps.slice(0, 2).map(s => [s.character, s.pose, s.position]), [['mia', 'happy', 'left'], ['ren', 'calm', 'right']]);
  assert.deepEqual(steps.slice(2).map(s => [s.character, s.pose, s.position, s.boxes[0].text]), [['mia', 'happy', 'left', 'Hi there.'], ['ren', 'calm', 'right', 'Hello.']]);
  assert.equal(new Set(steps.map(s => s.id)).size, steps.length);
});

test('one character stands in the middle, and a line left empty is skipped', () => {
  const story = firstStory({ title: '', picks: ['mia', ''], background: 'cafe', lines: { mia: 'Look.', '': '   ' }, library });
  assert.equal(story.project.title, 'My story');
  const { steps } = story.scenes.scene_1;
  assert.deepEqual(steps.map(s => [s.type, s.character]), [['show', 'mia'], ['text', 'mia']]);
  assert.equal(steps[0].position, 'center');
});

test('the narrator alone gets a text group with no one on stage', () => {
  const story = firstStory({ title: 'Quiet', picks: [''], background: '', lines: { '': 'It was late.' }, library });
  const { steps } = story.scenes.scene_1;
  assert.equal(steps.length, 1);
  assert.deepEqual([steps[0].type, steps[0].character, steps[0].boxes[0].text], ['text', '', 'It was late.']);
  assert.ok(!('pose' in steps[0]) && !('position' in steps[0]));
});

test('the story survives the zip round trip with no problems found', async () => {
  const story = firstStory({ title: 'Round trip', picks: ['mia', 'ren'], background: 'cafe', lines: { mia: 'Hi.', ren: 'Yes.' }, library });
  const pictures = ['art/characters/mia/happy.png', 'art/characters/mia/sad.png', 'art/characters/ren/calm.png', 'art/backgrounds/cafe.png'];
  const back = await fromZip(await toZip(story, new Map(pictures.map(p => [p, new Uint8Array([1])]))));
  assert.equal(back.story.scenes.scene_1.steps.length, 4);
  assert.deepEqual(issues(back.story, back.assets).map(f => f.message), []);
});
