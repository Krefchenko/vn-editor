import { test } from 'node:test';
import assert from 'node:assert/strict';
import { explore, playedIssues } from '../check.js';

const line = (t, character = '') => ({ type: 'text', character, pose: 'neutral', position: 'center', background: '', music: '', boxes: [{ id: 'b' + t.length, text: t }] });
const choice = (prompt, options) => ({ type: 'choice', prompt, options: options.map(([id, text, to, cond]) => ({ id, text, to, ...(cond ? { if: cond } : {}) })) });
const scene = (steps, next = '') => ({ title: '', background: '', music: 'none', next, steps });
const story = (scenes, start = Object.keys(scenes)[0], variables = {}) => ({
  project: { format: 3, title: 'Test', start, variables, chapters: [{ id: 'c1', name: 'One', scenes: Object.keys(scenes) }] },
  library: { characters: {}, backgrounds: {}, music: {}, sounds: {} },
  scenes,
});
const unseen = s => playedIssues(s, explore(s)).filter(f => f.message.startsWith('Shows'));
const set = (name, value) => ({ type: 'set', var: name, op: 'set', value });

test('a line that shows a fact before the story sets it is reported at that line', () => {
  const s = story({ a: scene([line('The glove is {glove}.'), set('glove', 'muddy')]) }, 'a', { glove: 'none' });
  assert.deepEqual(unseen(s), [{ id: 'a', step: 0, box: 0, message: 'Shows “glove” before the story sets it, on some plays' }]);
});

test('a fact set on one branch only is reported on the branch that does not set it', () => {
  const s = story({
    a: scene([choice('Where?', [['o1', 'Search the garden', 'b'], ['o2', 'Stay in', 'c']])]),
    b: scene([set('glove', 'muddy')], 'd'),
    c: scene([], 'd'),
    d: scene([line('You hold up the {glove}.')]),
  }, 'a', { glove: 'none' });
  assert.deepEqual(unseen(s), [{ id: 'd', step: 0, box: 0, message: 'Shows “glove” before the story sets it, on some plays' }]);
});

test('a fact set on every route before the line is not reported', () => {
  const s = story({
    a: scene([choice('Where?', [['o1', 'Search the garden', 'b'], ['o2', 'Search the hall', 'c']])]),
    b: scene([set('glove', 'muddy')], 'd'),
    c: scene([set('glove', 'dry')], 'd'),
    d: scene([line('You hold up the {glove}.')]),
  }, 'a', { glove: 'none' });
  assert.deepEqual(unseen(s), []);
});

test('a fact set to the value it already has still counts as set', () => {
  const s = story({ a: scene([set('count', 0), line('Count: {count}.')]) }, 'a', { count: 0 });
  assert.deepEqual(unseen(s), []);
});

test('a choice whose prompt or option shows an unset fact is reported', () => {
  const s = story({
    a: scene([choice('Show the {glove}?', [['o1', 'Show {glove}', 'b'], ['o2', 'No', 'b']])]),
    b: scene([set('glove', 'muddy'), line('Done.')]),
  }, 'a', { glove: 'none' });
  assert.deepEqual(unseen(s).map(f => [f.step, f.message]), [[0, 'Shows “glove” before the story sets it, on some plays']]);
});

test('a text step that asks for a name shows it only after the ask', () => {
  const s = story({
    a: scene([
      { type: 'ask', prompt: 'Your name?', var: 'player_name', default: 'Ren' },
      line('Hello, {player_name}.'),
      { type: 'ask', prompt: 'Your name again, {player_name}?', var: 'name2', default: 'Ren' },
    ]),
  }, 'a', { player_name: '', name2: '' });
  assert.deepEqual(unseen(s), []);
});

test('a prompt that shows a fact before its own ask is reported', () => {
  const s = story({
    a: scene([{ type: 'ask', prompt: 'Your name, {player_name}?', var: 'player_name', default: 'Ren' }]),
  }, 'a', { player_name: '' });
  assert.deepEqual(unseen(s).map(f => f.step), [0]);
});

test('a condition on a fact is not a line, so it is not reported', () => {
  const s = story({
    a: scene([{ type: 'if', if: { var: 'glove', op: '==', value: 'none' }, to: 'b' }, line('Still nothing.')], 'c'),
    b: scene([line('Not found yet.')]),
    c: scene([set('glove', 'muddy')]),
  }, 'a', { glove: 'none' });
  assert.deepEqual(unseen(s), []);
});

test('a name in braces that the story never sets is not a fact, so it is not reported', () => {
  const s = story({ a: scene([line('Hello, {nobody}.')]) }, 'a', {});
  assert.deepEqual(unseen(s), []);
});

test('a fact set in an earlier scene counts in the scenes after it', () => {
  const s = story({
    a: scene([set('glove', 'muddy'), line('Found it.')], 'b'),
    b: scene([line('The {glove} is in the bag.')]),
  }, 'a', { glove: 'none' });
  assert.deepEqual(unseen(s), []);
});

test('a line that is reached again on another route is reported once', () => {
  const s = story({
    a: scene([choice('Which?', [['o1', 'One', 'c'], ['o2', 'Two', 'c']])]),
    c: scene([line('The {glove} is missing.')], 'z'),
    z: scene([set('glove', 'muddy')]),
  }, 'a', { glove: 'none' });
  assert.equal(unseen(s).length, 1);
});
