import { test } from 'node:test';
import assert from 'node:assert/strict';
import { explore, numbers, playedIssues } from '../check.js';
import { issues } from '../story.js';

// Small stories written out here, so each test says exactly what the story does.
const line = (t, character = '') => ({ type: 'text', character, pose: 'neutral', position: 'center', background: '', music: '', boxes: [{ id: 'b' + t.length, text: t }] });
const choice = (prompt, options) => ({ type: 'choice', prompt, options: options.map(([id, text, to, cond]) => ({ id, text, to, ...(cond ? { if: cond } : {}) })) });
const scene = (steps, next = '') => ({ title: '', background: '', music: 'none', next, steps });
const story = (scenes, start = Object.keys(scenes)[0], variables = {}) => ({
  project: { format: 3, title: 'Test', start, variables, chapters: [{ id: 'c1', name: 'One', scenes: Object.keys(scenes) }] },
  library: { characters: {}, backgrounds: {}, music: {}, sounds: {} },
  scenes,
});
const messages = found => found.map(f => `${f.id}: ${f.message}`);

test('a scene a condition keeps out is reported, and not played', () => {
  const s = story({
    a: scene([line('Hello.'), { type: 'if', if: { var: 'gold', op: '>=', value: 5 }, to: 'rich' }, line('Back to work.')], 'poor'),
    rich: scene([line('Gold!')]),
    poor: scene([line('Nothing.')]),
  });
  const played = explore(s);
  assert.equal(played.complete, true);
  assert.equal(played.scenes.has('rich'), false);
  assert.ok(played.scenes.has('poor'));
  assert.deepEqual(messages(playedIssues(s, played)), ['rich: Linked from “Untitled scene”, but no play gets here']);
});

test('an option that is never offered is reported, and the scene it leads to is too', () => {
  const s = story({
    a: scene([choice('Where to?', [['o1', 'Up', 'b', { var: 'gold', op: '>=', value: 5 }], ['o2', 'Stay', 'c']])]),
    b: scene([line('Up.')]),
    c: scene([line('Stay.')]),
  });
  const played = explore(s);
  assert.equal(played.options.has('o1'), false);
  assert.equal(played.options.get('o2'), 1);
  assert.deepEqual(messages(playedIssues(s, played)), [
    'b: Linked from “Untitled scene”, but no play gets here',
    'a: Option 1 in step 1 is never offered',
  ]);
});

test('a loop through a choice is reported as endless', () => {
  const s = story({
    a: scene([choice('Again?', [['o1', 'Again', 'a'], ['o2', 'Leave', 'b']])]),
    b: scene([line('Bye.')]),
  });
  const played = explore(s);
  assert.deepEqual(played.endless, ['a']);
  assert.deepEqual(played.endings.map(e => e.scene), ['b']);
  assert.deepEqual(messages(playedIssues(s, played)), ['a: A play can loop here for ever']);
});

test('a scene that only links to itself, with no lines, is endless after the 1000 silent steps', () => {
  const s = story({ a: scene([], 'a') });
  const played = explore(s);
  assert.deepEqual(played.endless, ['a']);
  assert.deepEqual(played.endings, []);
  assert.equal(played.reading, null);
});

test('a counter that grows on every loop stops at the limit and is not complete', () => {
  const s = story({
    a: scene([{ type: 'set', var: 'n', op: 'add', value: 1 }, choice('More?', [['o1', 'More', 'a'], ['o2', 'Stop', 'b']])]),
    b: scene([line('Done after {n} trips.')]),
  }, 'a', { n: 0 });
  const started = performance.now();
  const played = explore(s, { states: 500 });
  assert.equal(played.complete, false);
  assert.ok(played.states < 1000);
  assert.deepEqual(played.endless, []);
  assert.deepEqual(played.endings.map(e => e.scene), ['b']);
  const full = explore(s);
  assert.equal(full.complete, false);
  assert.ok(performance.now() - started < 3000);
});

test('both results of a gameplay step are played', () => {
  const s = story({
    a: scene([{ type: 'event', name: 'fishing', args: {}, save_as: 'caught' }, choice('Next?', [['show', 'Show the catch', 'b', { var: 'caught', op: '>=', value: 1 }], ['walk', 'Walk home', 'c']])]),
    b: scene([line('Look!')]),
    c: scene([line('Home.')]),
  }, 'a', { caught: 0 });
  const played = explore(s);
  assert.equal(played.complete, true);
  assert.ok(played.scenes.has('b'), 'the win leads to b');
  assert.ok(played.scenes.has('c'), 'the loss leads to c');
  assert.equal(played.options.get('show'), 1);
  assert.equal(played.options.get('walk'), 2);
  const paths = Object.fromEntries(played.endings.map(e => [e.scene, e.path]));
  assert.deepEqual(paths.b, ['Won fishing', 'Show the catch']);
  assert.deepEqual(paths.c, ['Won fishing', 'Walk home']);
});

test('a text variable is kept, and a condition on it decides the way', () => {
  const s = story({
    a: scene([{ type: 'ask', prompt: 'Your name?', var: 'name', default: 'Ren' }, { type: 'if', if: { var: 'name', op: '==', value: 'Ren' }, to: 'b' }, line('Hello, stranger.')], 'c'),
    b: scene([line('Hello, Ren.')]),
    c: scene([line('Hello, nobody.')]),
  }, 'a', { name: '' });
  const played = explore(s);
  assert.equal(played.scenes.has('b'), true);
  assert.equal(played.scenes.has('c'), false);
  assert.deepEqual(messages(playedIssues(s, played)), ['c: Linked from “Untitled scene”, but no play gets here']);
});

test('a story of 60 scenes with 3 choices each, and a counter, is played through completely', () => {
  const scenes = {};
  for (let i = 0; i < 60; i++) {
    const to = k => `s${String(Math.min(i + k, 59)).padStart(2, '0')}`;
    const steps = [{ type: 'set', var: 'steps', op: 'add', value: 1 }, line(`Scene ${i}.`)];
    if (i < 59) steps.push(choice('Which way?', [[`o${i}a`, 'One', to(1)], [`o${i}b`, 'Two', to(2)], [`o${i}c`, 'Three', to(3)]]));
    scenes[`s${String(i).padStart(2, '0')}`] = scene(steps);
  }
  const s = story(scenes, 's00', { steps: 0 });
  const played = explore(s, { ms: 10000 }); // about 0.2 s when nothing else is running
  assert.equal(played.complete, true);
  assert.equal(played.scenes.size, 60);
  assert.deepEqual(played.endless, []);
  assert.deepEqual(played.endings.map(e => e.scene), ['s59']);
  assert.ok(played.endings[0].states > 1);
  assert.equal(numbers(s, played).scenes, 60);
});

test('the shortest path to an ending is given as the choices made', () => {
  const s = story({
    a: scene([choice('Pancakes?', [['o1', 'Pancakes first', 'b'], ['o2', 'Coffee first', 'c']])]),
    b: scene([choice('More?', [['o3', 'Syrup', 'd']])]),
    c: scene([line('Coffee.')]),
    d: scene([line('Sweet.')]),
  });
  const played = explore(s);
  const path = Object.fromEntries(played.endings.map(e => [e.scene, e.path]));
  assert.deepEqual(path.c, ['Coffee first']);
  assert.deepEqual(path.d, ['Pancakes first', 'Syrup']);
  assert.deepEqual(played.reading, { shortest: 6, longest: 8 });
});

test('numbers count words, with {name} as one word, and lines per character', () => {
  const s = story({
    a: scene([
      line('Hi, {player_name}! How are you?', 'mia'),
      line('Fine.', 'mia'),
      line('Narrator says hello.'),
      line('Ren waves.', 'ren'),
      choice('Reply?', [['o1', 'Hello there', 'a'], ['o2', 'Bye', 'b']]),
    ]),
    b: scene([line('')]),
  });
  s.library.characters = { mia: { name: 'Mia', color: '#ff0000', poses: {} }, ren: { name: 'Ren', color: '#00ff00', poses: {} } };
  const n = numbers(s);
  assert.equal(n.words, 5 + 1 + 3 + 2 + 1 + 2 + 1);
  assert.equal(n.scenes, 2);
  assert.equal(n.choices, 2);
  assert.deepEqual(n.perCharacter, [['mia', 2, 6], ['ren', 1, 2]]);
  assert.deepEqual(n.minutes, [1, 1]);
});

test('a missing start scene gives an empty, complete result', () => {
  const played = explore(story({ a: scene([line('Hi.')]) }, 'nowhere'));
  assert.equal(played.complete, true);
  assert.equal(played.states, 0);
  assert.deepEqual(played.endings, []);
});

test('a time limit that runs out is a way on, and an option that is never shown is never offered', () => {
  const played = explore(story({
    quiz: scene([{ ...choice('Quick?', [['yes', 'Yes', 'loop'], ['quiet', 'Say nothing', '', { var: 'never', op: '==', value: 1 }]]), seconds: 5, timeout: 'quiet' }], 'end'),
    loop: scene([], 'loop'),
    end: scene([line('The end.')]),
  }, 'quiz', { never: 0 }));
  assert.equal(played.complete, true);
  assert.deepEqual(played.endings.map(e => e.scene), ['end']);
  assert.deepEqual(played.endings[0].path, ['Time ran out']);
  assert.equal(played.options.has('quiet'), false);
  assert.ok(played.states < 20, `states: ${played.states}`);
});

test('once options are followed without the explorer growing with every visit', () => {
  const menu = { id: 'm', type: 'choice', prompt: 'Ask?', options: [
    { id: 'bus', text: 'Bus', to: 'bus', once: true }, { id: 'cake', text: 'Cake', to: 'cake', once: true }] };
  const played = explore(story({
    menu: scene([menu], 'quiz'),
    bus: scene([line('The bus.')], 'menu'),
    cake: scene([line('The cake.')], 'menu'),
    quiz: scene([line('Quiz.')]),
  }, 'menu'));
  assert.equal(played.complete, true);
  assert.deepEqual(played.endings.map(e => e.scene), ['quiz']);
  assert.ok(played.states < 20, `states: ${played.states}`);
});

test('a search that stops early reports nothing it could not prove', () => {
  const s = story({
    a: scene([line('Hello.'), choice('Where?', [['o1', 'Left', 'b', { var: 'gate', op: '>=', value: 1 }], ['o2', 'Right', 'c']])]),
    b: scene([line('Left.')]),
    c: scene([line('Right.')]),
  }, 'a', { gate: 0 });
  const played = explore(s, { ms: 0 });
  assert.equal(played.complete, false);
  assert.deepEqual(playedIssues(s, played).filter(f => /never offered|no play gets here|can loop/.test(f.message)), []);
});

test('a scene nothing links to is reported even when the search is not finished', () => {
  const s = story({ a: scene([line('Hello.')]), island: scene([line('Alone.')]) }, 'a');
  assert.ok(issues(s, null).some(f => f.id === 'island' && /Nothing leads to this scene/.test(f.message)));
});

test('a counter nothing reads does not stop the search from finishing', () => {
  const s = story({
    a: scene([line('Again?'), choice('Again?', [['again', 'Again', 'a'], ['done', 'Done', 'b']])]),
    b: scene([line('The end.')]),
  }, 'a', { count: 0 });
  // Every trip round the loop adds one to count, which only the writer can see, so the search
  // must leave it out to finish.
  s.scenes.a.steps.splice(1, 0, { id: 'add', type: 'set', var: 'count', op: 'add', value: 1 });
  const played = explore(s);
  assert.equal(played.complete, true);
  assert.ok(played.scenes.has('b'));
  assert.ok(played.endings.some(e => e.scene === 'b'));
  assert.ok(played.endless.includes('a'));
});
