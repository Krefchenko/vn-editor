import { test } from 'node:test';
import assert from 'node:assert/strict';
import { explore } from '../check.js';

// Small stories written out here, so each test says exactly what the story does.
const line = (t, character = '') => ({ type: 'text', character, pose: 'neutral', position: 'center', background: '', music: '', boxes: [{ id: 'b' + t.length, text: t }] });
const choice = (prompt, options) => ({ type: 'choice', prompt, options: options.map(([id, text, to]) => ({ id, text, to })) });
const add = (name, value) => ({ type: 'set', var: name, op: 'add', value });
const scene = (steps, next = '') => ({ title: '', background: '', music: 'none', next, steps });
const story = (scenes, start, variables) => ({
  project: { format: 3, title: 'Test', start, variables, chapters: [{ id: 'c1', name: 'One', scenes: Object.keys(scenes) }] },
  library: { characters: {}, backgrounds: {}, music: {}, sounds: {} },
  scenes,
});

test('each ending shows the lowest and highest value of every number variable over the ways to it', () => {
  const s = story({
    a: scene([choice('Pick', [['o1', 'Soft', 'p'], ['o2', 'Bold', 'q']])]),
    p: scene([add('ana', 1)], 'b'),
    q: scene([add('ana', 5)], 'b'),
    b: scene([line('The end.')]),
  }, 'a', { ana: 1, ben: 0, name: 'Mia' });
  const played = explore(s);
  assert.deepEqual(played.endings.find(e => e.scene === 'b').ranges, { ana: [2, 6], ben: [0, 0] });
});

test('an ending reached by one way shows one value, and a text variable is left out', () => {
  const s = story({ a: scene([add('ben', 2), line('Bye.')]) }, 'a', { ana: 3, ben: 0, name: 'Mia' });
  assert.deepEqual(explore(s).endings[0].ranges, { ana: [3, 3], ben: [2, 2] });
});
