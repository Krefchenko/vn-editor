import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { findPattern, matchesIn, replaceText, replacement, scan, replaceIn } from '../replace.js';
import { fromZip } from '../story.js';

const story = () => ({
  project: {
    title: 'Test', start: 's1', variables: { mia_trust: 0 },
    chapters: [{ id: 'ch1', name: 'Mia’s chapter', scenes: ['s1', 's2'] }, { id: 'ch2', name: 'Later', scenes: ['s3'] }],
  },
  library: { characters: { mia: { name: 'Mia', color: '#c2415f', poses: {} }, ren: { name: 'Ren', color: '#23727f', poses: {} } }, backgrounds: {}, music: {}, sounds: {} },
  scenes: {
    s1: { id: 's1', title: 'Mia at the cafe', background: '', music: 'none', next: '', steps: [
      { id: 'a', type: 'text', character: 'mia', boxes: [{ id: 'b1', text: 'Mia said hello. {mia_trust} is high.' }, { id: 'b2', text: 'Ask mia, not Ren.' }] },
      { id: 'b', type: 'choice', prompt: 'Does mia stay?', options: [{ id: 'o1', text: 'Mia stays', to: 's2' }, { id: 'o2', text: 'Leave', to: '' }] },
    ] },
    s2: { id: 's2', title: '', background: '', music: 'none', next: '', steps: [
      { id: 'c', type: 'text', character: '', boxes: [{ id: 'b3', text: 'The café was quiet. Don’t look.' }] },
    ] },
    s3: { id: 's3', title: 'Later mia', background: '', music: 'none', next: '', steps: [
      { id: 'd', type: 'text', character: 'ren', boxes: [{ id: 'b4', text: 'Don\'t look, Mia.' }] },
    ] },
  },
});

test('special characters in the search are taken literally', () => {
  for (const find of ['(', '[', '.', '*', 'a+b', '?', '$1', 'a|b', '\\']) {
    const hits = matchesIn(`x ${find} y`, findPattern(find, { matchCase: true }));
    assert.equal(hits.length, 1, find);
  }
  assert.equal(matchesIn('a.b axb', findPattern('a.b')).length, 1);
  assert.equal(matchesIn('f(1) f1', findPattern('f(1)')).length, 1);
});

test('an empty search finds nothing', () => {
  assert.equal(findPattern(''), null);
  assert.deepEqual(matchesIn('anything', null), []);
  assert.deepEqual(scan(story(), '', {}), []);
});

test('capitals are ignored unless Match capitals is on', () => {
  assert.equal(matchesIn('Mia and mia', findPattern('mia')).length, 2);
  assert.equal(matchesIn('Mia and mia', findPattern('mia', { matchCase: true })).length, 1);
});

test('curly and straight quotes and apostrophes match each other', () => {
  assert.equal(matchesIn('Don’t and don\'t', findPattern("don't")).length, 2);
  assert.equal(matchesIn('Don’t and don\'t', findPattern('don’t')).length, 2);
  assert.equal(matchesIn('He said “hi”', findPattern('"hi"')).length, 1);
});

test('whole words respect accents, apostrophes and word edges', () => {
  assert.equal(matchesIn('cat concatenate cat.', findPattern('cat', { wholeWords: true })).length, 2);
  assert.equal(matchesIn('café cafés', findPattern('café', { wholeWords: true })).length, 1);
  assert.equal(matchesIn('żaba żabka', findPattern('żaba', { wholeWords: true })).length, 1);
  assert.equal(matchesIn('I don’t know, don’t', findPattern('don’t', { wholeWords: true })).length, 2);
  assert.equal(matchesIn("I don't know", findPattern('don’t', { wholeWords: true })).length, 1);
  assert.equal(matchesIn('Mia’s and Mia', findPattern('Mia', { wholeWords: true })).length, 2);
});

test('punctuation in a whole-word search still finds itself', () => {
  assert.equal(matchesIn('Ago. Now.', findPattern('.', { wholeWords: true })).length, 2);
  assert.equal(matchesIn('(a) (b)', findPattern('(', { wholeWords: true })).length, 2);
});

test('a match inside {names} is never found', () => {
  assert.equal(matchesIn('{mia_trust} mia {mia}', findPattern('mia')).length, 1);
});

test('replacements keep the first capital of the found word when Match capitals is off', () => {
  assert.equal(replacement('mia', 'anna', false), 'anna');
  assert.equal(replacement('Mia', 'anna', false), 'Anna');
  assert.equal(replacement('Mia', 'anna', true), 'anna');
  assert.equal(replacement('mia', 'Anna', false), 'Anna');
  assert.equal(replaceText('Mia, mia, MIA', findPattern('mia'), 'anna'), 'Anna, anna, Anna');
  assert.equal(replaceText('Mia, mia', findPattern('mia', { matchCase: true }), 'anna', true), 'Mia, anna');
  assert.equal(replaceText('a {mia} mia', findPattern('mia'), 'anna'), 'a {mia} anna');
  assert.equal(replaceText('Mia said', findPattern('Mia'), ''), ' said');
});

test('scan lists each place once, in story order, with its speaker and where it is', () => {
  const hits = scan(story(), 'mia', {});
  assert.deepEqual(hits.map(h => h.key), [
    'chapter:ch1', 'title:s1', 'text:s1:0:0', 'text:s1:0:1', 'prompt:s1:1', 'option:s1:1:0', 'title:s3', 'text:s3:0:0',
  ]);
  assert.equal(hits.find(h => h.key === 'text:s1:0:1').label, 'Mia');
  assert.equal(hits.find(h => h.key === 'text:s1:0:1').matches.length, 1);
  assert.deepEqual(hits.find(h => h.key === 'text:s1:0:1').at, ['s1', 0, 1]);
  assert.equal(hits.find(h => h.key === 'text:s1:0:0').matches.length, 1);
  assert.equal(hits.find(h => h.key === 'option:s1:1:0').label, 'Option 1');
  assert.equal(hits.find(h => h.key === 'text:s3:0:0').label, 'Ren');
  assert.equal(hits.find(h => h.key === 'chapter:ch1').matches.length, 1);
  assert.deepEqual(scan(story(), 'mia', { matchCase: true }).map(h => h.key), ['text:s1:0:1', 'prompt:s1:1', 'title:s3']);
  assert.equal(scan(story(), 'Mia', { matchCase: true }).length, 5);
});

test('scan finds nothing that is only in ids, variables and file-like names', () => {
  assert.deepEqual(scan(story(), 'mia_trust', {}), []);
  assert.deepEqual(scan(story(), 'Mia said hello', {}).map(h => h.key), ['text:s1:0:0']);
  assert.deepEqual(scan(story(), 's1', {}), []);
  assert.deepEqual(scan(story(), 'nothing like this', {}), []);
});

test('replaceIn changes only the ticked places, and leaves the old story untouched', () => {
  const before = JSON.stringify(story());
  const original = story();
  const ticked = new Set(['text:s1:0:0', 'title:s3', 'chapter:ch1']);
  const { count, story: next } = replaceIn(original, ticked, 'mia', 'anna', { matchCase: false, wholeWords: false });
  assert.equal(count, 3);
  assert.equal(next.scenes.s1.steps[0].boxes[0].text, 'Anna said hello. {mia_trust} is high.');
  assert.equal(next.scenes.s1.steps[0].boxes[1].text, 'Ask mia, not Ren.');
  assert.equal(next.scenes.s1.steps[1].prompt, 'Does mia stay?');
  assert.equal(next.scenes.s3.title, 'Later anna');
  assert.equal(next.project.chapters[0].name, 'Anna’s chapter');
  assert.equal(next.project.variables.mia_trust, 0);
  assert.equal(next.scenes.s3.steps[0].boxes[0].text, "Don't look, Mia.");
  assert.equal(JSON.stringify(original), before);
  assert.equal(next.scenes.s2, original.scenes.s2);
  assert.equal(next.project.chapters[1], original.project.chapters[1]);
});

test('replaceIn reaches options, prompts and chapter names', () => {
  const ticked = new Set(scan(story(), 'stay', {}).map(h => h.key).concat(scan(story(), 'Leave', {}).map(h => h.key)));
  const { story: next } = replaceIn(story(), ticked, 'stay', 'remain', {});
  assert.equal(next.scenes.s1.steps[1].options[0].text, 'Mia remains');
  assert.equal(next.scenes.s1.steps[1].prompt, 'Does mia remain?');
});

test('whole words and Match capitals apply to replacing too', () => {
  const options = { wholeWords: true };
  const { story: next, count } = replaceIn(story(), new Set(scan(story(), 'don’t', options).map(h => h.key)), 'don’t', 'do not', options);
  assert.equal(count, 2);
  assert.equal(next.scenes.s2.steps[0].boxes[0].text, 'The café was quiet. Do not look.');
  assert.equal(next.scenes.s3.steps[0].boxes[0].text, 'Do not look, Mia.');
  assert.equal(matchesIn('cafés café', findPattern('café', { wholeWords: true, matchCase: true })).length, 1);
  assert.equal(replaceIn(story(), new Set(), 'mia', 'anna', {}).count, 0);
});

test('the sample story has places to find and replace', async () => {
  const bytes = await fs.readFile(new URL('../sample-story.zip', import.meta.url));
  const { story: sample } = await fromZip(new Uint8Array(bytes));
  const hits = scan(sample, 'the', { wholeWords: true });
  assert.ok(hits.length > 5);
  const { count, story: next } = replaceIn(sample, new Set(hits.map(h => h.key)), 'the', 'a', { wholeWords: true });
  assert.equal(count, hits.length);
  assert.equal(scan(next, 'the', { wholeWords: true }).length, 0);
});
