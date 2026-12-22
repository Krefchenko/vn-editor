import { test } from 'node:test';
import assert from 'node:assert/strict';
import { variableUses } from '../variable-uses.js';

const story = {
  project: { chapters: [{ id: 'c1', name: 'One', scenes: ['a', 'b'] }, { id: 'c2', name: 'Two', scenes: ['c'] }] },
  scenes: {
    a: { id: 'a', steps: [
      { type: 'text', boxes: [{ text: 'Hi' }] },
      { type: 'set', var: 'trust', op: 'add', value: 1 },
      { type: 'if', if: { var: 'trust', op: '>=', value: 2 }, to: 'c' },
    ] },
    b: { id: 'b', steps: [
      { type: 'set', var: 'trust', op: 'set', value: 0 },
      { type: 'event', name: 'fishing', save_as: 'trust' },
      { type: 'choice', prompt: '?', options: [{ text: 'x', to: '', if: { var: 'money', op: '>=', value: 1 } }, { text: 'y', to: '', if: { var: 'trust', op: '<', value: 1 } }] },
    ] },
    c: { id: 'c', steps: [{ type: 'set', var: 'money', op: 'add', value: 1 }] },
  },
};

test('lists every step that changes or checks a variable, in story order', () => {
  assert.deepEqual(variableUses(story, 'trust'), [
    { id: 'a', step: 1, box: 0, role: 'Adds to it' },
    { id: 'a', step: 2, box: 0, role: 'Checks it before a jump' },
    { id: 'b', step: 0, box: 0, role: 'Sets it' },
    { id: 'b', step: 1, box: 0, role: 'Saves the gameplay result in it' },
    { id: 'b', step: 2, box: 1, role: 'Checks it to show an option' },
  ]);
});

test('option checks point at the option, and unused variables give no steps', () => {
  assert.deepEqual(variableUses(story, 'money'), [
    { id: 'b', step: 2, box: 0, role: 'Checks it to show an option' },
    { id: 'c', step: 0, box: 0, role: 'Adds to it' },
  ]);
  assert.deepEqual(variableUses(story, 'nothing'), []);
});

test('scenes outside any chapter are not searched', () => {
  const loose = { ...story, project: { chapters: [] } };
  assert.deepEqual(variableUses(loose, 'trust'), []);
});
