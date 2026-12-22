import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EFFECTS, issues, isText, refs, usage } from '../story.js';

// A one-scene story, so each test reads as the steps it checks.
const story = (steps, variables = {}) => ({
  project: { format: 3, title: 'Test', start: 'a', variables, chapters: [{ id: 'c', name: 'C', scenes: ['a'] }] },
  library: { characters: {}, backgrounds: {}, music: {}, sounds: {} },
  scenes: { a: { id: 'a', title: 'A', background: '', music: 'none', next: '', steps } },
});
const text = (...lines) => ({ id: 'x', type: 'text', character: '', background: '', music: '', boxes: lines.map((t, k) => ({ id: 'b' + k, text: t })) });
const ask = (prompt, v = 'player_name') => ({ id: 'q', type: 'ask', prompt, var: v, default: '' });
const messages = s => issues(s).map(f => f.message);

test('isText follows the starting value', () => {
  assert.equal(isText({ name: '', trust: 0 }, 'name'), true);
  assert.equal(isText({ name: '', trust: 0 }, 'trust'), false);
});

test('an ask step uses its variable, and {name} in text counts as a use', () => {
  const s = story([ask('What is your name?'), text('Hello, {player_name}.', 'Hi {player_name} and {player_name}.')], { player_name: '' });
  assert.deepEqual(refs(s.scenes.a).filter(([k]) => k === 'variable' || k === 'name'), [
    ['variable', 'player_name', 0],
    ['name', 'player_name', 1],
  ]);
  assert.equal(usage(s).get('variable:player_name'), 2);
});

test('{name} in choices, options and asks counts too, and only when the variable exists', () => {
  const choice = { id: 'c', type: 'choice', prompt: 'Hi {mia}', options: [{ id: 'o', text: 'Say {mia_trust}', to: 'a' }] };
  const s = story([choice], { mia: 0 });
  assert.equal(usage(s).get('variable:mia'), 1);
  assert.equal(usage(s).has('variable:mia_trust'), false);
  assert.ok(messages(s).includes('Step 1 uses {mia_trust}, which isn’t a variable'));
});

test('a {name} that is not a variable is reported in the step that uses it', () => {
  const s = story([text('Hello, {nmae}.')], { player_name: '' });
  assert.deepEqual(messages(s), ['Step 1 uses {nmae}, which isn’t a variable']);
});

test('an ask needs a question and somewhere to save the answer', () => {
  const found = messages(story([ask('  ', '')], {}));
  assert.ok(found.includes('The question in step 1 is empty'));
  assert.ok(found.includes('Step 1 asks a question but doesn’t save the answer anywhere'));
});

test('an ask that saves into a number variable is reported', () => {
  const found = messages(story([ask('Name?', 'points')], { points: 0 }));
  assert.ok(found.includes('Step 1 saves the answer in points, which is a number'));
});

test('a pause must be above 0 seconds', () => {
  assert.ok(messages(story([{ id: 'w', type: 'wait', seconds: 0 }])).includes('The pause in step 1 must be more than 0 seconds'));
  assert.deepEqual(messages(story([{ id: 'w', type: 'wait', seconds: 0.5 }])), []);
});

test('an effect must be one the player knows', () => {
  assert.deepEqual(Object.keys(EFFECTS), ['shake', 'flash', 'fade']);
  assert.ok(messages(story([{ id: 'e', type: 'effect', effect: 'spin' }])).includes('Step 1 uses an effect that isn’t known'));
  assert.deepEqual(messages(story([{ id: 'e', type: 'effect', effect: 'fade' }])), []);
});

test('a rule that compares text with a number is reported', () => {
  const s = story([{ id: 'j', type: 'if', if: { var: 'name', op: '==', value: 2 }, to: 'a' }], { name: '' });
  assert.deepEqual(messages(s), ['Step 1 compares name with a number, but it holds text']);
});

test('more and less are reported for text', () => {
  const s = story([{ id: 'j', type: 'if', if: { var: 'name', op: '>=', value: 'Ann' }, to: 'a' }], { name: '' });
  assert.deepEqual(messages(s), ['Step 1 can’t check whether name is more or less, because it holds text']);
});

test('text is "is" or "is not" only, and a number is not compared with text', () => {
  const ok = story([{ id: 'j', type: 'if', if: { var: 'name', op: '!=', value: 'Ann' }, to: 'a' }], { name: '' });
  assert.deepEqual(messages(ok), []);
  const bad = story([{ id: 'j', type: 'if', if: { var: 'trust', op: '==', value: 'high' }, to: 'a' }], { trust: 0 });
  assert.deepEqual(messages(bad), ['Step 1 compares trust with text, but it is a number']);
});

test('rules inside choice options are checked too', () => {
  const choice = { id: 'c', type: 'choice', prompt: 'Pick', options: [{ id: 'o', text: 'Yes', to: 'a', if: { var: 'name', op: '<', value: 'Ann' } }] };
  assert.deepEqual(messages(story([choice], { name: '' })), ['Step 1 can’t check whether name is more or less, because it holds text']);
});

test('a variable that is changed but never checked is advice in the library', () => {
  const s = story([{ id: 'v', type: 'set', var: 'mia_trust', op: 'add', value: 1 }], { mia_trust: 0 });
  const found = issues(s).find(f => f.message === 'mia_trust is changed but never checked');
  assert.deepEqual(found, { lib: 'variables', message: 'mia_trust is changed but never checked' });
});

test('a variable is not advised about once a rule or text checks it', () => {
  const byRule = story([{ id: 'v', type: 'set', var: 'mia_trust', op: 'add', value: 1 }, { id: 'j', type: 'if', if: { var: 'mia_trust', op: '>=', value: 1 }, to: 'a' }], { mia_trust: 0 });
  assert.deepEqual(messages(byRule), []);
  const byText = story([{ id: 'v', type: 'set', var: 'mia_trust', op: 'add', value: 1 }, text('Trust: {mia_trust}')], { mia_trust: 0 });
  assert.deepEqual(messages(byText), []);
});

test('an answer that is shown in text is not advised about', () => {
  const s = story([ask('Name?'), text('Hi {player_name}')], { player_name: '' });
  assert.deepEqual(messages(s), []);
});
