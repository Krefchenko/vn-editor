// The rules in STORY_FORMAT.md, one test per rule, run through runner.js. Godot's own cases
// in visual-novel/tests/cases cover many of these too; these keep the editor's runner honest on
// its own. The snapshot tests walk the sample story at every beat.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Runner } from '../runner.js';
import { fromZip } from '../story.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ---------- small stories ----------
const scene = (id, steps, extra = {}) => ({ id, title: id, background: '', music: '', next: '', ...extra, steps });
const say = (id, character, text, extra = {}) => ({ id, type: 'text', character, pose: 'neutral', position: 'left', background: '', music: '', boxes: [{ id: id + '-1', text }], ...extra });
function story(scenes, { variables = {}, start = Object.keys(scenes)[0] } = {}) {
  return {
    project: { format: 3, title: 'Test', start, variables, chapters: [{ id: 'c', name: 'C', scenes: Object.keys(scenes) }] },
    library: { characters: {}, backgrounds: {}, music: {}, sounds: {} },
    scenes,
  };
}
const beat = (s, opts) => new Runner(s, opts?.vars).start(opts?.id ?? s.project.start, opts?.step, opts?.box);
const plainBeat = b => JSON.parse(JSON.stringify(b, (k, v) => (k === 'sounds' || k === 'effects' ? undefined : v)));

// ---------- stage and background ----------

test('an empty background or music keeps the one already playing', () => {
  const s = story({
    a: scene('a', [say('1', 'x', 'One', { background: 'day' }), say('2', 'x', 'Two', { music: 'song' }), say('3', 'x', 'Three')], { background: 'night', music: 'rain' }),
  });
  const r = new Runner(s);
  r.start('a');
  assert.equal(r.background, 'day');
  assert.equal(r.music, 'rain');
  r.advance();
  assert.equal(r.background, 'day', 'an empty background keeps it');
  assert.equal(r.music, 'song');
  r.advance();
  assert.equal(r.background, 'day');
  assert.equal(r.music, 'song', 'an empty music keeps it');
});

test('"none" as music is silence, and it stops the music rather than keeping it', () => {
  const s = story({ a: scene('a', [say('1', '', 'Quiet', { music: 'none' })], { music: 'song' }) });
  const r = new Runner(s);
  r.start('a');
  assert.equal(r.music, 'none');
});

test('a background step changes the background for the beats after it', () => {
  const s = story({ a: scene('a', [{ id: 'bg', type: 'background', background: 'street' }, say('1', '', 'Here')], { background: 'cafe' }) });
  const r = new Runner(s);
  const b = r.start('a');
  assert.equal(b.type, 'text');
  assert.equal(r.background, 'street');
});

test('entering a scene clears the characters from the stage', () => {
  const s = story({
    a: scene('a', [say('1', 'mia', 'Hi', { position: 'left' }), say('2', 'ren', 'Hello', { position: 'right' })], { next: 'b' }),
    b: scene('b', [say('3', '', 'Next scene')]),
  });
  const r = new Runner(s);
  r.start('a');
  r.advance();
  assert.deepEqual(Object.keys(r.cast).sort(), ['mia', 'ren']);
  r.advance();
  assert.equal(r.beat.text, 'Next scene');
  assert.deepEqual(r.cast, {});
});

test('one character per position: a newcomer replaces whoever stood there', () => {
  const s = story({ a: scene('a', [say('1', 'x', 'x here'), say('2', 'y', 'y takes the left')]) });
  const r = new Runner(s);
  r.start('a');
  assert.equal(r.cast.x.position, 'left');
  r.advance();
  assert.equal(r.cast.x, undefined, 'the newcomer replaces x');
  assert.deepEqual(Object.keys(r.cast), ['y']);
  assert.equal(r.cast.y.position, 'left');
});

test('moving a character leaves them in one place only', () => {
  const s = story({ a: scene('a', [say('1', 'x', 'x left', { position: 'left' }), say('2', 'x', 'x right', { position: 'right' })]) });
  const r = new Runner(s);
  r.start('a');
  assert.deepEqual(r.cast, { x: { pose: 'neutral', position: 'left' } });
  r.advance();
  assert.deepEqual(r.cast, { x: { pose: 'neutral', position: 'right' } });
});

test('off removes the speaker from the stage, but they still speak', () => {
  const s = story({ a: scene('a', [say('1', 'y', 'Leaving', { position: 'off' })]) });
  const r = new Runner(s);
  const b = r.start('a');
  assert.equal(b.type, 'text');
  assert.equal(b.character, 'y');
  assert.equal(b.text, 'Leaving');
  assert.equal(r.cast.y, undefined);
});

test('show puts someone on stage without a line, and hide takes them off', () => {
  const s = story({ a: scene('a', [
    { id: 'sh', type: 'show', character: 'mia', pose: 'happy', position: 'center' },
    say('1', '', 'Mia is there'),
    { id: 'hd', type: 'hide', character: 'mia' },
    say('2', '', 'Gone'),
  ]) });
  const r = new Runner(s);
  r.start('a');
  assert.deepEqual(r.cast, { mia: { pose: 'happy', position: 'center' } });
  r.advance();
  assert.equal(r.beat.text, 'Gone');
  assert.deepEqual(r.cast, {});
});

test('a show step does not stop the story or make a beat by itself', () => {
  const s = story({ a: scene('a', [{ id: 'sh', type: 'show', character: 'ren', pose: 'happy', position: 'right' }, say('1', '', 'Next')]) });
  const b = beat(s);
  assert.equal(b.type, 'text');
  assert.equal(b.text, 'Next');
});

// ---------- steps that show something ----------

test('a text step with an empty box list shows nothing and carries on', () => {
  const s = story({ a: scene('a', [say('1', '', '', { boxes: [] }), say('2', '', 'Shown')]) });
  assert.equal(beat(s).text, 'Shown');
});

test('a text box is shown with its id, its speaker and its pose', () => {
  const s = story({ a: scene('a', [say('1', 'mia', 'Hi', { pose: 'shy' })]) });
  const b = beat(s);
  assert.equal(b.type, 'text');
  assert.equal(b.id, '1-1');
  assert.equal(b.character, 'mia');
  assert.equal(b.pose, 'shy');
});

test('a text step with no speaker is the narrator, with an empty character', () => {
  const b = beat(story({ a: scene('a', [say('1', '', 'The rain began.')]) }));
  assert.equal(b.character, '');
});

test('sounds and effects play as the story reaches them, without stopping it', () => {
  const s = story({ a: scene('a', [
    { id: 's1', type: 'sound', sound: 'bell' },
    { id: 'e1', type: 'effect', effect: 'shake' },
    { id: 's2', type: 'sound', sound: 'door' },
    { id: 'e2', type: 'effect', effect: 'fade' },
    { id: 'empty', type: 'sound', sound: '' },
    say('1', '', 'After the noise'),
    say('2', '', 'Next line'),
  ]) });
  const r = new Runner(s);
  const b = r.start('a');
  assert.equal(b.type, 'text');
  assert.equal(b.text, 'After the noise');
  assert.deepEqual(b.sounds, ['bell', 'door']);
  assert.deepEqual(b.effects, ['shake', 'fade']);
  const next = r.advance();
  assert.equal(next.text, 'Next line');
  assert.equal(next.sounds, undefined, 'sounds are played once');
  assert.equal(next.effects, undefined);
});

test('a sound or effect with no name is skipped', () => {
  const s = story({ a: scene('a', [{ id: 'e', type: 'effect', effect: '' }, { id: 's', type: 'sound', sound: '' }, say('1', '', 'Quiet')]) });
  const b = beat(s);
  assert.equal(b.sounds, undefined);
  assert.equal(b.effects, undefined);
});

test('an effect before a wait travels with the wait beat', () => {
  const s = story({ a: scene('a', [{ id: 'f', type: 'effect', effect: 'flash' }, { id: 'q', type: 'wait', seconds: 2 }]) });
  const b = beat(s);
  assert.deepEqual(b.effects, ['flash']);
  assert.equal(b.type, 'wait');
});

// ---------- choices and jumps ----------

test('an option without a rule always shows, and an option with one shows only when it passes', () => {
  const s = story({ a: scene('a', [{ id: 'c', type: 'choice', prompt: 'Pick', options: [
    { id: 'o1', text: 'Always', to: '' },
    { id: 'o2', text: 'Rich', to: '', if: { var: 'gold', op: '>=', value: 5 } },
    { id: 'o3', text: 'Poor', to: '', if: { var: 'gold', op: '<', value: 5 } },
  ] }]) }, { variables: { gold: 2 } });
  const b = beat(s);
  assert.equal(b.type, 'choice');
  assert.deepEqual(b.options.map(o => o.text), ['Always', 'Poor']);
  assert.deepEqual(b.options.map(o => o.index), [0, 2], 'index is the option’s place in the step, not in the list shown');
});

test('a choice where no option can be shown is skipped', () => {
  const s = story({ a: scene('a', [
    { id: 'c', type: 'choice', prompt: 'None fit', options: [{ id: 'o', text: 'No', to: '', if: { var: 'n', op: '>', value: 9 } }] },
    say('1', '', 'After the choice'),
  ]) }, { variables: { n: 1 } });
  assert.equal(beat(s).text, 'After the choice');
});

test('an option with an empty destination carries on with the next step', () => {
  const s = story({ a: scene('a', [
    { id: 'c', type: 'choice', prompt: 'Pick', options: [{ id: 'o', text: 'Carry on', to: '' }] },
    say('1', '', 'Carried on'),
  ]) });
  const r = new Runner(s);
  r.start('a');
  const b = r.choose(0);
  assert.equal(b.text, 'Carried on');
});

test('choosing an option goes to its scene', () => {
  const s = story({
    a: scene('a', [{ id: 'c', type: 'choice', prompt: 'Pick', options: [{ id: 'o', text: 'Go', to: 'b' }] }]),
    b: scene('b', [say('1', '', 'In b')]),
  });
  const r = new Runner(s);
  r.start('a');
  assert.equal(r.choose(0).text, 'In b');
  assert.equal(r.scene, 'b');
});

test('an if step jumps to its scene when there is no rule, or when the rule passes', () => {
  const s = story({
    a: scene('a', [{ id: 'j', type: 'if', to: 'b' }, say('1', '', 'Never shown')]),
    b: scene('b', [say('2', '', 'Jumped')]),
  });
  assert.equal(beat(s).text, 'Jumped');
  const t = story({
    a: scene('a', [{ id: 'j', type: 'if', if: { var: 'n', op: '==', value: 2 }, to: 'b' }, say('1', '', 'Stayed')]),
    b: scene('b', [say('2', '', 'Jumped')]),
  }, { variables: { n: 2 } });
  assert.equal(beat(t).text, 'Jumped');
});

test('an if step whose rule fails carries on to the next step', () => {
  const s = story({
    a: scene('a', [{ id: 'j', type: 'if', if: { var: 'n', op: '>', value: 5 }, to: 'b' }, say('1', '', 'Stayed')]),
    b: scene('b', [say('2', '', 'Jumped')]),
  }, { variables: { n: 2 } });
  assert.equal(beat(s).text, 'Stayed');
});

test('an if step whose destination is not a scene carries on', () => {
  const s = story({ a: scene('a', [{ id: 'j', type: 'if', to: 'nowhere' }, say('1', '', 'Carried on')]) });
  assert.equal(beat(s).text, 'Carried on');
});

test('the story ends when the last step has no next scene, or the next scene is missing', () => {
  assert.equal(beat(story({ a: scene('a', [say('1', '', 'Bye')]) })).text, 'Bye');
  const r = new Runner(story({ a: scene('a', [say('1', '', 'Bye')], { next: 'missing' }) }));
  r.start('a');
  assert.equal(r.advance().type, 'end');
});

test('a story that loops through scenes with no steps stops instead of hanging', () => {
  const s = story({
    l1: scene('l1', [], { next: 'l2' }),
    l2: scene('l2', [], { next: 'l1' }),
  });
  assert.equal(beat(s).type, 'end');
});

test('an if step with a rule on a missing variable treats it as 0', () => {
  const r = new Runner(story({ a: scene('a', []) }));
  assert.equal(r.passes({ var: 'missing', op: '==', value: 0 }), true);
  assert.equal(r.passes({ var: 'missing', op: '>=', value: 1 }), false);
  assert.equal(r.passes(undefined), true, 'no rule always passes');
});

test('every comparison operator works on numbers as the format says', () => {
  const r = new Runner(story({ a: scene('a', []) }), { n: 5 });
  assert.equal(r.passes({ var: 'n', op: '>=', value: 5 }), true);
  assert.equal(r.passes({ var: 'n', op: '>=', value: 6 }), false);
  assert.equal(r.passes({ var: 'n', op: '<=', value: 5 }), true);
  assert.equal(r.passes({ var: 'n', op: '<=', value: 4 }), false);
  assert.equal(r.passes({ var: 'n', op: '==', value: 5 }), true);
  assert.equal(r.passes({ var: 'n', op: '==', value: 4 }), false);
  assert.equal(r.passes({ var: 'n', op: '!=', value: 4 }), true);
  assert.equal(r.passes({ var: 'n', op: '!=', value: 5 }), false);
  assert.equal(r.passes({ var: 'n', op: '>', value: 4 }), true);
  assert.equal(r.passes({ var: 'n', op: '>', value: 5 }), false);
  assert.equal(r.passes({ var: 'n', op: '<', value: 6 }), true);
  assert.equal(r.passes({ var: 'n', op: '<', value: 5 }), false);
});

test('text and numbers are never equal, and text is never more or less than a number', () => {
  const r = new Runner(story({ a: scene('a', []) }), { who: 'Sam', n: 1 });
  assert.equal(r.passes({ var: 'who', op: '==', value: 0 }), false);
  assert.equal(r.passes({ var: 'who', op: '!=', value: 0 }), true);
  assert.equal(r.passes({ var: 'who', op: '>=', value: 0 }), false);
  assert.equal(r.passes({ var: 'who', op: '<=', value: 0 }), false);
  assert.equal(r.passes({ var: 'who', op: '>', value: 0 }), false);
  assert.equal(r.passes({ var: 'who', op: '<', value: 0 }), false);
  assert.equal(r.passes({ var: 'n', op: '==', value: '1' }), false, 'a number is not the same as the text “1”');
  assert.equal(r.passes({ var: 'who', op: '==', value: 'Sam' }), true);
});

test('add treats text as 0, and set replaces it', () => {
  const s = story({ a: scene('a', [
    { id: 's1', type: 'set', var: 'who', op: 'add', value: 2 },
    { id: 's2', type: 'set', var: 'who', op: 'set', value: 'Kit' },
    say('1', '', 'x'),
  ]) }, { variables: { who: 'Alex' } });
  const r = new Runner(s);
  r.start('a');
  assert.equal(r.vars.who, 'Kit');
  const t = story({ a: scene('a', [{ id: 's1', type: 'set', var: 'who', op: 'add', value: 2 }, say('1', '', 'x')]) }, { variables: { who: 'Alex' } });
  const u = new Runner(t);
  u.start('a');
  assert.equal(u.vars.who, 2);
});

test('a set step adds to a number, and a missing variable starts at 0', () => {
  const s = story({ a: scene('a', [
    { id: 's1', type: 'set', var: 'f', op: 'add', value: 0.25 },
    { id: 's2', type: 'set', var: 'new', op: 'add', value: 3 },
    { id: 's3', type: 'set', var: 'f', op: 'set', value: 7 },
    say('1', '', 'x'),
  ]) }, { variables: { f: 0.5 } });
  const r = new Runner(s);
  r.start('a');
  assert.equal(r.vars.f, 7);
  assert.equal(r.vars.new, 3);
});

// ---------- waiting, asking, gameplay ----------

test('a wait step pauses and carries on by itself when advanced', () => {
  const s = story({ a: scene('a', [{ id: 'w', type: 'wait', seconds: 1.5 }, say('1', '', 'After the pause')]) });
  const r = new Runner(s);
  const b = r.start('a');
  assert.deepEqual(plainBeat(b), { type: 'wait', seconds: 1.5 });
  assert.equal(r.advance().text, 'After the pause');
});

test('a wait step with no time given waits one second', () => {
  const b = beat(story({ a: scene('a', [{ id: 'w', type: 'wait' }]) }));
  assert.equal(b.seconds, 1);
});

test('an ask step shows its prompt with names filled in, and keeps the typed answer', () => {
  const s = story({ a: scene('a', [{ id: 'k', type: 'ask', prompt: 'Name, {who}?', var: 'who', default: 'Robin' }, say('1', '', 'Hi')]) }, { variables: { who: 'Alex' } });
  const r = new Runner(s);
  const b = r.start('a');
  assert.equal(b.type, 'ask');
  assert.equal(b.prompt, 'Name, Alex?');
  assert.equal(r.answer('  Kit  ').text, 'Hi');
  assert.equal(r.vars.who, 'Kit', 'the answer is trimmed and saved');
});

test('an ask step uses its default when the player types nothing', () => {
  const s = story({ a: scene('a', [{ id: 'k', type: 'ask', prompt: 'Name?', var: 'who', default: 'Robin' }, say('1', '', 'Hi')]) });
  const r = new Runner(s);
  r.start('a');
  r.answer('   ');
  assert.equal(r.vars.who, 'Robin');
});

test('an ask step with no variable carries on and saves nothing', () => {
  const s = story({ a: scene('a', [{ id: 'k', type: 'ask', prompt: 'Name?', var: '', default: '' }, say('1', '', 'Hi')]) }, { variables: { who: 'Alex' } });
  const r = new Runner(s);
  r.start('a');
  r.answer('Sam');
  assert.deepEqual(r.vars, { who: 'Alex' });
});

test('an event step waits for Godot’s result and saves it when it has a variable', () => {
  const s = story({ a: scene('a', [{ id: 'g', type: 'event', name: 'fishing', args: { level: 2 }, save_as: 'fish' }, say('1', '', 'Done')]) }, { variables: { fish: 0 } });
  const r = new Runner(s);
  const b = r.start('a');
  assert.deepEqual(plainBeat(b), { type: 'event', name: 'fishing', args: { level: 2 }, save_as: 'fish' });
  assert.equal(r.finishEvent(3).text, 'Done');
  assert.equal(r.vars.fish, 3);
});

test('a gameplay result of true or false is saved as 1 or 0, as in Godot', () => {
  const s = story({ a: scene('a', [{ id: 'g', type: 'event', name: 'fishing', args: {}, save_as: 'fish' }, say('1', '', 'Done')]) }, { variables: { fish: 0, won: 0, lost: 0 } });
  const r = new Runner(s);
  r.start('a');
  r.finishEvent(true);
  assert.equal(r.vars.fish, 1);
  const again = new Runner(s);
  again.start('a');
  again.finishEvent({ won: true, lost: false });
  assert.deepEqual([again.vars.won, again.vars.lost], [1, 0]);
});

test('an event step with no variable to save into saves nothing', () => {
  const s = story({ a: scene('a', [{ id: 'g', type: 'event', name: 'cutscene', args: {}, save_as: '' }, say('1', '', 'Done')]) }, { variables: { fish: 0 } });
  const r = new Runner(s);
  r.start('a');
  r.finishEvent(1);
  assert.deepEqual(r.vars, { fish: 0 });
});

test('a beat that is not waiting for an answer ignores the answer', () => {
  const s = story({ a: scene('a', [say('1', '', 'One'), say('2', '', 'Two')]) });
  const r = new Runner(s);
  r.start('a');
  assert.equal(r.answer('x').text, 'One', 'a text beat is not an ask, so nothing changes');
  assert.equal(r.choose(0).text, 'One');
  assert.equal(r.finishEvent(1).text, 'One');
});

// ---------- text ----------

test('a name in braces is replaced with that variable’s value, and a missing name is left alone', () => {
  const r = new Runner(story({ a: scene('a', []) }), { who: 'Sam', n: 2 });
  assert.equal(r.fill('Hello, {who}. {unknown} {} {who'), 'Hello, Sam. {unknown} {} {who');
  assert.equal(r.fill('No names here'), 'No names here');
});

test('numbers show at most two decimals', () => {
  const r = new Runner(story({ a: scene('a', []) }), { n: 2, f: 0.625, g: 1 / 3, h: 0.5, big: 1234.5 });
  assert.equal(r.fill('{n} {f} {g} {h} {big}'), '2 0.63 0.33 0.5 1234.5');
});

test('a value filled in is not filled again', () => {
  const r = new Runner(story({ a: scene('a', []) }), { a: '{b}', b: 'X' });
  assert.equal(r.fill('Hi {a}'), 'Hi {b}');
});

test('a choice prompt and its options are filled in', () => {
  const s = story({ a: scene('a', [{ id: 'c', type: 'choice', prompt: 'Well, {who}?', options: [{ id: 'o', text: 'I am {who}', to: '' }] }]) }, { variables: { who: 'Alex' } });
  const b = beat(s);
  assert.equal(b.prompt, 'Well, Alex?');
  assert.equal(b.options[0].text, 'I am Alex');
});

test('options keep their text as the writer typed it, formatting included, for the view to strip', () => {
  const s = story({ a: scene('a', [{ id: 'c', type: 'choice', prompt: 'Pick', options: [{ id: 'o', text: '**Brave** choice', to: '' }] }]) });
  assert.equal(beat(s).options[0].text, '**Brave** choice');
});

// ---------- snapshot and restore ----------

const sampleStory = async () => (await fromZip(new Uint8Array(fs.readFileSync(path.join(root, 'sample-story.zip'))))).story;

// Plays a story. answers are used in order, one for each choice (index), ask (text) or gameplay
// (result) beat. each(beat, runner, used) is called before every beat. Stops, giving the beat
// that needs an answer, when the answers run out. A runner can be given to carry on from.
function play(s, answers, each, from) {
  const r = from ?? new Runner(s);
  let b = from ? r.beat : r.start(s.project.start), used = 0;
  for (let guard = 0; guard < 2000; guard++) {
    each?.(b, r, used);
    if (b.type === 'end') return {};
    if (b.type === 'text' || b.type === 'wait') { b = r.advance(); continue; }
    if (used === answers.length) return { waiting: b };
    const a = answers[used++];
    b = b.type === 'choice' ? r.choose(a) : b.type === 'ask' ? r.answer(a) : r.finishEvent(a);
  }
  throw new Error('the story did not end');
}

// Every answer sequence that reaches the end of the story, up to a limit.
function pathsOf(s) {
  const out = [];
  const grow = answers => {
    if (out.length >= 300 || answers.length > 30) return;
    const { waiting } = play(s, answers);
    if (!waiting) return out.push(answers);
    const choices = waiting.type === 'choice' ? waiting.options.map(o => o.index) : waiting.type === 'ask' ? ['Sam', ''] : [0, 1];
    for (const a of choices) grow([...answers, a]);
  };
  grow([]);
  return out;
}

// Every step type the format has, in one story, since the sample does not use ask or wait.
const everything = () => story({
  start: { id: 'start', title: 'Start', background: 'cafe', music: 'song', next: 'end', steps: [
    { id: 'bg', type: 'background', background: 'street' },
    { id: 'show', type: 'show', character: 'mia', pose: 'happy', position: 'left' },
    { id: 'snd', type: 'sound', sound: 'bell' },
    say('hi', 'mia', 'Hi {who}', { position: 'left', boxes: [{ id: 'hi1', text: 'Hi {who}' }, { id: 'hi2', text: '**Bold** line' }] }),
    { id: 'name', type: 'ask', prompt: 'Name?', var: 'who', default: 'Robin' },
    { id: 'pause', type: 'wait', seconds: 0.5 },
    { id: 'fx', type: 'effect', effect: 'shake' },
    { id: 'add', type: 'set', var: 'n', op: 'add', value: 2 },
    { id: 'pick', type: 'choice', prompt: 'Pick', options: [
      { id: 'o1', text: 'Game', to: 'game' },
      { id: 'o2', text: 'Rich only', to: '', if: { var: 'n', op: '>=', value: 100 } },
      { id: 'o3', text: 'Carry on', to: '' },
    ] },
    { id: 'hide', type: 'hide', character: 'mia' },
    { id: 'jump', type: 'if', if: { var: 'n', op: '>', value: 1 }, to: 'end' },
  ] },
  game: { id: 'game', title: 'Game', background: '', music: 'none', next: 'end', steps: [
    { id: 'g', type: 'event', name: 'fishing', args: { level: 2 }, save_as: 'fish' },
    { id: 'after', type: 'text', character: '', pose: '', position: '', background: '', music: '', boxes: [{ id: 'after1', text: 'You caught {fish} fish' }] },
  ] },
  end: { id: 'end', title: 'End', background: '', music: '', next: '', steps: [say('bye', '', 'The end')] },
}, { variables: { who: 'Alex', n: 0, fish: 0 }, start: 'start' });

test('the story used for snapshots covers every kind of beat', () => {
  const s = everything();
  const types = new Set();
  for (const answers of pathsOf(s)) play(s, answers, b => types.add(b.type));
  assert.deepEqual([...types].sort(), ['ask', 'choice', 'end', 'event', 'text', 'wait']);
});

test('the sample story has paths that reach its end', async () => {
  const s = await sampleStory();
  const paths = pathsOf(s);
  assert.ok(paths.length >= 2, `only ${paths.length} paths`);
  for (const answers of paths) play(s, answers, () => {});
});

for (const [name, load] of [['the sample story', sampleStory], ['the story with every kind of step', async () => everything()]]) {
test(`restoring a snapshot at every beat of every path through ${name} gives the same beat and stage`, async () => {
  const s = await load();
  let beats = 0;
  for (const answers of pathsOf(s)) {
    const seen = [];
    play(s, answers, (b, r, used) => seen.push({ beat: plainBeat(b), snap: r.snapshot(), used }));
    beats += seen.length;
    seen.forEach(({ beat, snap, used }, k) => {
      const r = new Runner(s);
      const restored = r.restore(snap);
      assert.deepEqual(plainBeat(restored), beat, `beat ${k} (${beat.type})`);
      assert.deepEqual(r.snapshot(), snap, `stage at beat ${k}`);
      assert.equal(restored.sounds, undefined, `beat ${k} does not play its sounds again`);
      // Carrying on from the restored beat, with the answers not yet given, gives the same beats.
      const rest = [];
      play(s, answers.slice(used), b => rest.push(plainBeat(b)), r);
      assert.deepEqual(rest, seen.slice(k).map(x => x.beat), `from beat ${k} on`);
    });
  }
  assert.ok(beats > 20, `only ${beats} beats were checked`);
});
}

test('starting from the middle of a scene, as “Play from here” does, applies the changes made before it', () => {
  const s = story({ a: scene('a', [
    { id: 'set', type: 'set', var: 'n', op: 'add', value: 3 },
    say('1', '', 'You have {n}'),
    { id: 'c', type: 'choice', prompt: 'Pick', options: [{ id: 'o1', text: 'Rich', to: '', if: { var: 'n', op: '>=', value: 3 } }, { id: 'o2', text: 'Always', to: '' }] },
  ]) }, { variables: { n: 0 } });
  const r = new Runner(s);
  const from = r.start('a', 1);
  assert.equal(from.text, 'You have 3');
});

test('a snapshot is a copy, so changing the runner afterwards does not change it', () => {
  const s = story({ a: scene('a', [say('1', 'mia', 'One'), say('2', '', 'Two')]) });
  const r = new Runner(s);
  r.start('a');
  const snap = r.snapshot();
  r.advance();
  assert.equal(snap.box_id, '1-1');
  assert.equal(snap.cast.mia.position, 'left');
});

test('restore finds the step and box by id after steps are added before them', () => {
  const s = story({ a: scene('a', [say('s1', '', 'One'), say('s2', '', 'Two'), say('s3', '', 'Three', { boxes: [{ id: 'b1', text: 'Three a' }, { id: 'b2', text: 'Three b' }] })]) });
  const r = new Runner(s);
  r.start('a', 2, 1);
  const snap = r.snapshot();
  assert.equal(snap.box_id, 'b2');
  const edited = story({ a: scene('a', [say('new', '', 'Inserted'), say('s1', '', 'One'), say('s2', '', 'Two'), say('s3', '', 'Three', { boxes: [{ id: 'b1', text: 'Three a' }, { id: 'b2', text: 'Three b' }] })]) });
  const back = new Runner(edited).restore(snap);
  assert.equal(back.text, 'Three b');
  assert.equal(back.id, 'b2');
});

test('restore finds a step after steps before it are removed or moved', () => {
  const s = story({ a: scene('a', [say('s1', '', 'One'), say('s2', '', 'Two'), say('s3', '', 'Three')]) });
  const r = new Runner(s);
  r.start('a', 2);
  const snap = r.snapshot();
  const moved = story({ a: scene('a', [say('s3', '', 'Three'), say('s1', '', 'One')]) });
  assert.equal(new Runner(moved).restore(snap).text, 'Three', 'found by id, even though it moved to the front');
});

test('restore keeps a place in the scene when its own step was removed', () => {
  const s = story({ a: scene('a', [say('s1', '', 'One'), say('s2', '', 'Two'), say('s3', '', 'Three')]) });
  const r = new Runner(s);
  r.start('a', 1);
  const snap = r.snapshot();
  const removed = story({ a: scene('a', [say('s1', '', 'One'), say('s3', '', 'Three')]) });
  const back = new Runner(removed).restore(snap);
  assert.equal(back.type, 'text');
  assert.equal(back.text, 'Three', 'the step now in the same place');
});

test('restore keeps a place in the text box when its box was removed', () => {
  const s = story({ a: scene('a', [say('s1', '', 'Only', { boxes: [{ id: 'b1', text: 'A' }, { id: 'b2', text: 'B' }, { id: 'b3', text: 'C' }] })]) });
  const r = new Runner(s);
  r.start('a', 0, 2);
  const snap = r.snapshot();
  const removed = story({ a: scene('a', [say('s1', '', 'Only', { boxes: [{ id: 'b1', text: 'A' }, { id: 'b2', text: 'B' }] })]) });
  const back = new Runner(removed).restore(snap);
  assert.equal(back.type, 'text');
  assert.ok(['A', 'B'].includes(back.text), back.text);
});

test('restore gives null when the scene no longer exists', () => {
  const s = story({ a: scene('a', [say('s1', '', 'One')]), b: scene('b', [say('s2', '', 'Two')]) });
  const r = new Runner(s);
  r.start('b');
  const snap = r.snapshot();
  const without = story({ a: scene('a', [say('s1', '', 'One')]) });
  assert.equal(new Runner(without).restore(snap), null);
});

test('restore brings back the variables and the stage as they were', () => {
  const s = story({ a: scene('a', [say('s1', 'mia', 'Hi', { background: 'cafe' }), { id: 'set', type: 'set', var: 'n', op: 'add', value: 4 }, say('s2', '', 'Bye')]) }, { variables: { n: 1 } });
  const r = new Runner(s);
  r.start('a');
  const snap = r.snapshot();
  assert.equal(snap.vars.n, 1);
  r.advance();
  assert.equal(r.vars.n, 5, 'the set step runs when the story reaches it');
  const back = new Runner(s);
  back.restore(snap);
  assert.equal(back.vars.n, 1);
  assert.equal(back.background, 'cafe');
  assert.deepEqual(Object.keys(back.cast), ['mia']);
});

// ---------- once options and timed choices ----------
const onceStory = () => story({
  a: scene('a', [{ id: 'c', type: 'choice', prompt: 'Ask?', options: [
    { id: 'bus', text: 'Bus', to: 'b', once: true }, { id: 'cake', text: 'Cake', to: 'b', once: true }, { id: 'stay', text: 'Stay', to: '' }] }]),
  b: scene('b', [say('t', '', 'Done.')], { next: 'a' }),
});

test('a once option is hidden after the player picks it, and the others stay', () => {
  const r = new Runner(onceStory());
  let now = r.start('a');
  assert.deepEqual(now.options.map(o => o.text), ['Bus', 'Cake', 'Stay']);
  now = r.choose(0);
  assert.equal(now.text, 'Done.');
  now = r.advance();
  assert.deepEqual(now.options.map(o => o.text), ['Cake', 'Stay']);
  assert.deepEqual(r.picked, ['bus']);
});

test('only once options are remembered, so an ordinary option can be picked again', () => {
  const r = new Runner(onceStory());
  r.start('a');
  r.choose(2);
  assert.deepEqual(r.picked, []);
});

test('a choice whose options have all been picked is skipped', () => {
  const r = new Runner(story({
    a: scene('a', [{ id: 'c', type: 'choice', prompt: 'Ask?', options: [{ id: 'bus', text: 'Bus', to: 'b', once: true }] }], { next: '' }),
    b: scene('b', [say('t', '', 'Done.')], { next: 'a' }),
  }));
  r.start('a');
  assert.equal(r.choose(0).text, 'Done.');
  assert.equal(r.advance().type, 'end');
});

test('the picked options are kept in a save, and an old save without them loads with every option', () => {
  const r = new Runner(onceStory());
  r.start('a');
  r.choose(0);
  r.advance();
  const saved = JSON.parse(JSON.stringify(r.snapshot()));
  assert.deepEqual(saved.picked, ['bus']);
  const loaded = new Runner(onceStory()).restore(saved);
  assert.deepEqual(loaded.options.map(o => o.text), ['Cake', 'Stay']);
  const old = new Runner(onceStory()).restore({ scene: 'a', step_id: 'c', step: 0, box: 0, background: '', music: 'none', cast: {}, vars: {} });
  assert.deepEqual(old.options.map(o => o.text), ['Bus', 'Cake', 'Stay']);
});

test('a timed choice shows its limit, and when the time runs out the option its timeout names is taken', () => {
  const r = new Runner(story({
    a: scene('a', [{ id: 'c', type: 'choice', prompt: 'Quick?', seconds: 5, timeout: 'quiet', options: [
      { id: 'hurry', text: 'Hurry', to: 'h' }, { id: 'quiet', text: 'Quiet', to: 'q' }] }]),
    h: scene('h', [say('th', '', 'Hurry.')]),
    q: scene('q', [say('tq', '', 'Quiet.')]),
  }));
  assert.equal(r.start('a').seconds, 5);
  assert.equal(r.timeOut().text, 'Quiet.');
});

test('when the timeout names no option, or one that is not shown, the story carries on with the next step', () => {
  const missing = new Runner(story({
    a: scene('a', [{ id: 'c', type: 'choice', prompt: 'Quick?', seconds: 3, timeout: 'gone', options: [{ id: 'go', text: 'Go', to: 'x' }] },
      say('t', '', 'Next.')]),
    x: scene('x', [say('tx', '', 'Went.')]),
  }));
  missing.start('a');
  assert.equal(missing.timeOut().text, 'Next.');

  const hidden = new Runner(story({
    a: scene('a', [{ id: 'c', type: 'choice', prompt: 'Again?', seconds: 3, timeout: 'again', options: [
      { id: 'again', text: 'Again', to: 'a', once: true }, { id: 'stop', text: 'Stop', to: 'x' }] },
      say('t', '', 'Time is up.')]),
    x: scene('x', [say('tx', '', 'Stopped.')]),
  }));
  hidden.start('a');
  assert.deepEqual(hidden.choose(0).options.map(o => o.text), ['Stop']);
  assert.equal(hidden.timeOut().text, 'Time is up.');
});
