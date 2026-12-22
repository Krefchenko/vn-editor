import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { script, toText } from '../readthrough.js';
import { fromZip } from '../story.js';

const story = () => ({
  project: {
    title: 'Riverside', start: 'a', variables: { mia_trust: 0 },
    chapters: [
      { id: 'ch1', name: 'Back in town', scenes: ['a', 'b'] },
      { id: 'ch2', name: 'The long rain', scenes: ['c'] },
    ],
  },
  library: {
    characters: { mia: { name: 'Mia', color: '#c2415f' }, jo: { name: 'Jo', color: '#a3601a' } },
    backgrounds: { cafe: { name: 'Cafe' } }, music: { piano: { name: 'Soft piano' } }, sounds: { bell: { name: 'Door bell' } },
  },
  scenes: {
    a: { id: 'a', title: 'Pancakes first', steps: [
      { id: '1', type: 'text', character: 'mia', background: 'cafe', music: 'piano', boxes: [{ id: 'x', text: 'Pancakes. **Of course.**' }, { id: 'y', text: 'Really, *so* much.' }] },
      { id: '2', type: 'text', character: 'jo', boxes: [{ id: 'z', text: 'One stack, coming up!' }] },
      { id: '3', type: 'hide', character: 'jo' },
      { id: '4', type: 'text', character: '', boxes: [{ id: 'n', text: 'The bell rings.' }] },
      { id: '5', type: 'sound', sound: 'bell' },
      { id: '6', type: 'set', var: 'mia_trust', op: 'add', value: 1 },
      { id: '7', type: 'choice', prompt: 'What now?', options: [
        { id: 'o1', text: 'Stay', to: 'b', if: { var: 'mia_trust', op: '>=', value: 2 } },
        { id: 'o2', text: 'Leave', to: '' },
      ] },
    ], next: '' },
    b: { id: 'b', title: '', steps: [
      { id: '8', type: 'text', character: 'mia', boxes: [{ id: 'q', text: 'Back at the pier.' }] },
      { id: '9', type: 'if', to: 'c', if: { var: 'mia_trust', op: '>', value: 0 } },
    ], next: '' },
    c: { id: 'c', title: 'Rain', steps: [
      { id: '10', type: 'background', background: 'cafe' },
      { id: '11', type: 'text', character: 'jo', boxes: [{ id: 'r', text: 'It is raining.' }] },
      { id: '12', type: 'text', character: 'mia', boxes: [{ id: 's', text: 'Then we wait.' }] },
    ], next: '' },
  },
});

test('the whole story reads in order, with headings, notes and choices', () => {
  const sc = script(story(), { scope: 'whole' });
  assert.equal(sc.title, 'Riverside');
  assert.deepEqual(sc.blocks.map(b => b.type), [
    'chapter', 'scene', 'note', 'note', 'line', 'line', 'line', 'note', 'line', 'note', 'note', 'choice',
    'scene', 'line', 'note', 'chapter', 'scene', 'note', 'line', 'line',
  ]);
  assert.equal(sc.blocks[0].name, 'Back in town');
  assert.equal(sc.blocks[1].title, 'Pancakes first');
  assert.equal(sc.blocks[12].title, 'Untitled scene');
  assert.deepEqual(sc.blocks.filter(b => b.type === 'note').map(b => b.text), [
    'Background: Cafe', 'Music: Soft piano', 'Jo leaves', 'Sound: Door bell', 'mia_trust changes by 1',
    'If mia_trust is more than 0, jump to Rain', 'Background: Cafe',
  ]);
  assert.deepEqual(sc.blocks.filter(b => b.type === 'line').map(b => b.at), [
    ['a', 0, 0], ['a', 0, 1], ['a', 1, 0], ['a', 3, 0], ['b', 0, 0], ['c', 1, 0], ['c', 2, 0],
  ]);
  assert.equal(sc.blocks.find(b => b.type === 'line' && b.speaker === 'mia').color, '#c2415f');
  assert.equal(sc.blocks.find(b => b.type === 'line' && b.speaker === '').name, '');
});

test('choices say where each option leads, and where a tap goes', () => {
  const choice = script(story(), { scope: 'whole' }).blocks.find(b => b.type === 'choice');
  assert.equal(choice.prompt, 'What now?');
  assert.deepEqual(choice.options.map(o => o.detail), ['only if mia_trust is at least 2, goes to Untitled scene', 'carries on below']);
  assert.deepEqual(choice.options.map(o => o.at), [['b', 0, 0], ['a', 6, 0]]);
});

test('the copy is a tidy script such as Mia: Hello', () => {
  const text = toText(script(story(), { scope: 'whole' }));
  assert.equal(text, [
    'Chapter: Back in town', '', 'Scene: Pancakes first', '',
    '[Background: Cafe]', '[Music: Soft piano]',
    'Mia: Pancakes. Of course.', 'Mia: Really, so much.', 'Jo: One stack, coming up!',
    '[Jo leaves]', 'The bell rings.', '[Sound: Door bell]', '[mia_trust changes by 1]',
    'Choice: What now?', '  - Stay (only if mia_trust is at least 2, goes to Untitled scene)', '  - Leave (carries on below)',
    '', 'Scene: Untitled scene', '',
    'Mia: Back at the pier.', '[If mia_trust is more than 0, jump to Rain]',
    '', 'Chapter: The long rain', '',
    'Scene: Rain', '',
    '[Background: Cafe]', 'Jo: It is raining.', 'Mia: Then we wait.',
  ].join('\n') + '\n');
});

test('one chapter reads only that chapter', () => {
  const sc = script(story(), { scope: 'chapter', chapter: 'ch2' });
  assert.deepEqual(sc.blocks.map(b => b.type), ['chapter', 'scene', 'note', 'line', 'line']);
  assert.equal(sc.blocks[0].name, 'The long rain');
  assert.equal(sc.blocks[1].title, 'Rain');
  assert.doesNotMatch(toText(sc), /Pancakes/);
});

test("one character's lines come with the line before each, and a count", () => {
  const sc = script(story(), { scope: 'character', character: 'mia' });
  assert.equal(sc.name, 'Mia');
  assert.equal(sc.total, 4);
  const mine = sc.blocks.filter(b => b.type === 'line' && !b.context);
  assert.deepEqual(mine.map(l => [l.n, l.total, l.text]), [
    [1, 4, 'Pancakes. **Of course.**'], [2, 4, 'Really, *so* much.'], [3, 4, 'Back at the pier.'], [4, 4, 'Then we wait.'],
  ]);
  assert.deepEqual(sc.blocks.filter(b => b.context).map(b => b.text), ['Pancakes. **Of course.**', 'The bell rings.', 'It is raining.']);
  assert.ok(!sc.blocks.some(b => b.type === 'choice' || b.type === 'note'));
  assert.deepEqual(sc.blocks.filter(b => b.type === 'scene').map(b => b.title), ['Pancakes first', 'Untitled scene', 'Rain']);
  assert.deepEqual(sc.blocks.filter(b => b.type === 'chapter').map(b => b.name), ['Back in town', 'The long rain']);
  assert.match(toText(sc), /^Lines for Mia: 4\n\nChapter: Back in town\n/);
});

test('a line of context comes before the heading of the scene it follows', () => {
  const blocks = script(story(), { scope: 'character', character: 'mia' }).blocks;
  const scene = blocks.findIndex(b => b.type === 'scene' && b.title === 'Untitled scene');
  assert.equal(blocks[scene - 1].text, 'The bell rings.');
  assert.equal(blocks[scene - 1].context, true);
  assert.equal(blocks[scene + 1].text, 'Back at the pier.');
});

test('a character with no lines has nothing to read', () => {
  const sc = script(story(), { scope: 'character', character: 'nobody' });
  assert.equal(sc.total, 0);
  assert.deepEqual(sc.blocks, []);
});

test('the sample story reads with a line for every text box', async () => {
  const bytes = await fs.readFile(new URL('../sample-story.zip', import.meta.url));
  const { story: sample } = await fromZip(new Uint8Array(bytes));
  const boxes = Object.values(sample.scenes).flatMap(s => s.steps.filter(st => st.type === 'text').flatMap(st => st.boxes)).length;
  const sc = script(sample, { scope: 'whole' });
  assert.equal(sc.blocks.filter(b => b.type === 'line').length, boxes);
  assert.equal(sc.blocks.filter(b => b.type === 'chapter').length, sample.project.chapters.length);
});
