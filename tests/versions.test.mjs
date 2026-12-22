import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stable, hash, wordsOf, thin, changesOf, wordChange, sameState, groupByDay } from '../versions.js';

const DAY = 864e5, NOW = Date.UTC(2026, 11, 22, 12);
const scene = (title, text = 'Hello there') => ({ id: title.toLowerCase(), title, background: '', music: 'none', next: '', steps: [{ type: 'text', character: '', boxes: [{ text }] }] });

test('stable ignores the order of keys', () => {
  assert.equal(stable({ b: 1, a: { d: [2, { z: 1, y: 2 }], c: 3 } }), stable({ a: { c: 3, d: [2, { y: 2, z: 1 }] }, b: 1 }));
  assert.notEqual(stable({ a: [1, 2] }), stable({ a: [2, 1] }));
});

test('hash is the same for the same content and differs otherwise', async () => {
  assert.equal(await hash('story'), await hash('story'));
  assert.notEqual(await hash('story'), await hash('stories'));
  assert.equal(await hash(new TextEncoder().encode('story')), await hash('story'));
  assert.match(await hash('story'), /^[0-9a-f]{64}$/);
});

test('wordsOf counts what the player reads and the choices', () => {
  const s = {
    steps: [
      { type: 'text', boxes: [{ text: 'One two three.' }, { text: '' }] },
      { type: 'choice', prompt: 'Go where?', options: [{ text: 'Left' }, { text: 'Right now' }] },
      { type: 'sound', sound: 'bell' },
    ],
  };
  assert.equal(wordsOf(s), 8);
  assert.equal(wordsOf({ steps: [] }), 0);
});

test('thin keeps the last day, then one a day, then one a week, and every named one', () => {
  const at = (days, extra = 0) => ({ id: `${days}-${extra}`, at: NOW - days * DAY - extra * 60000, name: '' });
  const recent = [at(0, 1), at(0, 2), at(0.5, 3)];
  assert.deepEqual(thin(recent, NOW), []);

  const sameDay = [at(3, 0), at(3, 60), at(3, 120)];
  assert.deepEqual(thin(sameDay, NOW).sort(), ['3-60', '3-120'].sort());

  const sameWeek = [at(40, 0), at(40.5, 0), at(41.5, 0), at(60, 0)];
  const weeks = new Set(sameWeek.map(v => Math.floor(v.at / (7 * DAY))));
  assert.equal(sameWeek.length - thin(sameWeek, NOW).length, weeks.size);

  const named = { id: 'old', at: NOW - 3 * DAY, name: 'Before the rewrite' };
  assert.deepEqual(thin([named, at(3, 0), at(3, 30)], NOW), ['3-30']);
  assert.deepEqual(thin([{ ...named, at: NOW - 400 * DAY }], NOW), []);
});

test('thin keeps at most 60 unnamed versions, dropping the oldest first', () => {
  const list = Array.from({ length: 70 }, (_, n) => ({ id: `v${n}`, at: NOW - n * 60000, name: '' }));
  const dropped = thin(list, NOW);
  assert.equal(dropped.length, 10);
  assert.deepEqual(dropped.sort(), Array.from({ length: 10 }, (_, n) => `v${60 + n}`).sort());
});

test('named versions count outside the limit of 60', () => {
  const named = Array.from({ length: 5 }, (_, n) => ({ id: `n${n}`, at: NOW - (100 + n) * DAY, name: 'Mark' }));
  const list = [...named, ...Array.from({ length: 62 }, (_, n) => ({ id: `v${n}`, at: NOW - n * 60000, name: '' }))];
  assert.equal(thin(list, NOW).length, 7);
  assert.equal(thin(list, NOW).some(id => id.startsWith('n')), false);
});

test('changesOf names the scenes that changed, were added or removed', () => {
  const prev = { project: 'p1', library: 'l1', scenes: { cafe: 'a', pier: 'b', gone: 'c' }, titles: { cafe: 'Café, morning', pier: 'The old pier', gone: 'Shed' }, files: { 'art/x.png': 'f1' } };
  const next = { project: 'p1', library: 'l1', scenes: { cafe: 'a2', pier: 'b', new: 'd' }, titles: { cafe: 'Café, morning', pier: 'The old pier', new: 'Harbour' }, files: { 'art/x.png': 'f1' } };
  assert.equal(changesOf(prev, next), '1 scene changed: Café, morning. 1 scene added: Harbour. 1 scene removed: Shed.');
  assert.equal(changesOf(null, next), 'The first version.');
  assert.equal(changesOf(prev, { ...prev, titles: prev.titles }), 'Nothing in the story changed.');
  assert.equal(changesOf(prev, { project: 'p2', library: 'l1', scenes: { cafe: 'a', pier: 'x' }, titles: { cafe: 'Café, morning', pier: 'The old pier' }, files: prev.files }), '1 scene changed: The old pier. 1 scene removed: Shed. Story settings changed.');
  assert.equal(changesOf(prev, { ...prev, files: { 'art/x.png': 'f2' } }), 'Pictures or sounds changed.');
});

test('wordChange gives the difference in words', () => {
  assert.equal(wordChange({ words: 10 }, { words: 22 }), '+12 words');
  assert.equal(wordChange({ words: 10 }, { words: 9 }), '−1 word');
  assert.equal(wordChange({ words: 10 }, { words: 10 }), 'Same number of words');
  assert.equal(wordChange(null, { words: 1 }), '1 word');
});

test('sameState compares the pieces, not the times', () => {
  const a = { at: 1, project: 'p', library: 'l', scenes: { s: 'h' }, files: { 'art/x.png': 'f' } };
  assert.equal(sameState(a, { ...a, at: 2, id: 'other' }), true);
  assert.equal(sameState(a, { ...a, scenes: { s: 'h', t: 'k' } }), false);
  assert.equal(sameState(a, { ...a, files: {} }), false);
});

test('groupByDay groups by day, newest day first', () => {
  const list = [
    { id: 'a', at: NOW - 1000 },
    { id: 'b', at: NOW - DAY - 1000 },
    { id: 'c', at: NOW - 2 * DAY - 1000 },
    { id: 'd', at: NOW - 3000 },
  ];
  const groups = groupByDay(list, NOW);
  assert.deepEqual(groups.map(([day]) => day).slice(0, 2), ['Today', 'Yesterday']);
  assert.deepEqual(groups[0][1].map(([v, prev]) => [v.id, prev.id]), [['a', 'd'], ['d', 'b']]);
});
