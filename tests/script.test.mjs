import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fromZip } from '../story.js';
import { toScript, fromScript } from '../script.js';

const seeded = seed => () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const pick = (rand, list) => list[Math.floor(rand() * list.length)];
const NASTY = ['"', ':', '(', ')', '[', ']', ' -> ', '*', '**', '\\', '\\\\', '@', '?', '- ', '#', 'if ', ' ', '  ', '😀', 'é', 'Jo: ', 'Narrator: ', ', ', '…', '“', '’', '', 'x', 'Mia', '>= 2', '{player_name}'];
const nasty = (rand, lines = false) => Array.from({ length: Math.floor(rand() * 6) }, () => pick(rand, lines ? [...NASTY, '\n'] : NASTY)).join('');

// A random scene built from a library, using every step type and nasty text.
function randomScene(rand, library, n) {
  const chars = Object.keys(library.characters), scenes = ['s1', 's2', ''], vars = ['v1', 'v2'];
  const posesOf = c => Object.keys(library.characters[c].poses);
  const step = i => {
    const type = pick(rand, ['text', 'text', 'text', 'choice', 'background', 'show', 'hide', 'if', 'sound', 'set', 'ask', 'wait', 'effect', 'event']);
    const rule = () => rand() < 0.5 ? undefined : { var: pick(rand, vars), op: pick(rand, ['>=', '==', '!=', '<', '>', '<=']), value: rand() < 0.5 ? Math.floor(rand() * 5) : nasty(rand) };
    const withRule = (o, r) => r ? { ...o, if: r } : o;
    const character = pick(rand, chars);
    const base = { id: `g${n}_${i}`, type };
    switch (type) {
      case 'text': {
        const who = rand() < 0.3 ? '' : character;
        const boxes = Array.from({ length: 1 + Math.floor(rand() * 3) }, (_, k) => ({ id: `b${n}_${i}_${k}`, text: nasty(rand, true) }));
        const extra = { background: rand() < 0.3 ? pick(rand, ['', 'b1', 'b2']) : '', music: rand() < 0.3 ? pick(rand, ['', 'm1', 'none']) : '', boxes };
        return who ? { ...base, character: who, pose: pick(rand, [...posesOf(who), '']), position: pick(rand, ['left', 'center', 'right', 'off']), ...extra }
          : { ...base, character: '', ...extra };
      }
      case 'choice': return { ...base, prompt: nasty(rand), options: Array.from({ length: 1 + Math.floor(rand() * 3) }, (_, k) => withRule({ id: `o${n}_${i}_${k}`, text: nasty(rand), to: pick(rand, scenes) }, rule())) };
      case 'background': return { ...base, background: pick(rand, ['b1', 'b2']) };
      case 'show': return { ...base, character, pose: pick(rand, posesOf(character)), position: pick(rand, ['left', 'center', 'right']) };
      case 'hide': return { ...base, character };
      case 'if': return withRule({ ...base, to: pick(rand, scenes.slice(0, 2)) }, rule());
      case 'sound': return { ...base, sound: pick(rand, ['s1', '']) };
      case 'set': return { ...base, var: pick(rand, vars), op: pick(rand, ['set', 'add']), value: rand() < 0.5 ? Math.floor(rand() * 9) - 4 : nasty(rand) };
      case 'ask': return { ...base, prompt: nasty(rand), var: pick(rand, [...vars, '']), default: pick(rand, ['', nasty(rand)]) };
      case 'wait': return { ...base, seconds: pick(rand, [0.25, 1, 1.5, 2]) };
      case 'effect': return { ...base, effect: pick(rand, ['shake', 'flash', 'fade', '']) };
      case 'event': return { ...base, name: pick(rand, ['fishing', 'chase', '']), args: pick(rand, [{}, { sides: 4, speed: -2.5 }, { 'two words': 'Mia, "Ren"', gold: '{v1}' }, { hi: 'Hi {v1}', none: '{}' }]), save_as: pick(rand, ['', 'v1']) };
    }
  };
  return { id: 's1', title: pick(rand, ['', 'Café, morning', '# not a title', nasty(rand)]), background: pick(rand, ['', 'b1']), music: pick(rand, ['', 'm1', 'none']), next: pick(rand, ['', 's2']), steps: Array.from({ length: Math.floor(rand() * 12) }, (_, i) => step(i)) };
}

const library = {
  characters: {
    c1: { name: 'Mia', poses: { p1: { name: 'Shy', image: '' }, p2: { name: 'Waving', image: '' } } },
    c2: { name: 'Auntie Jo', poses: { p1: { name: 'Neutral', image: '' } } },
    c3: { name: 'Dr. Ng', poses: { p1: { name: 'Thinking', image: '' } } },
    x: { name: 'Ren', poses: { p1: { name: 'x', image: '' } } },
  },
  backgrounds: { b1: { name: 'Café', image: '' }, b2: { name: 'Riverside', image: '' } },
  music: { m1: { name: 'Soft piano', file: '' } },
  sounds: { s1: { name: 'Door bell', file: '' } },
};
const story = { project: { variables: {} }, library, scenes: {} };
const frame = (scene) => ({ ...story, scenes: { s1: scene, s2: { id: 's2', title: '', background: '', music: '', next: '', steps: [] } } });

test('sample story scenes come back unchanged, ids included', async () => {
  const sample = (await fromZip(new Uint8Array(fs.readFileSync(new URL('../sample-story.zip', import.meta.url))))).story;
  for (const id of Object.keys(sample.scenes)) {
    const scene = sample.scenes[id], text = toScript(scene, sample);
    const back = fromScript(text, scene, sample);
    assert.deepStrictEqual(back.scene, scene, id);
    assert.deepEqual(back.problems, [], id);
    assert.equal(toScript(back.scene, sample), text, id);
  }
});

test('gameplay settings are written in brackets, quoted where a name is not plain, and read back', () => {
  const st = { project: { variables: { v1: 0, gold: 3 } }, library: { characters: {}, backgrounds: {}, music: {}, sounds: {} } };
  const scene = { id: 's1', title: '', background: '', music: '', next: '', steps: [
    { id: 'g', type: 'event', name: 'dice_roll', args: { sides: 4, name: 'Mia', 'odd name': 'x, "y"', gold: '{gold}', hi: 'Hi {v1}', none: '{}', ratio: 0.5 }, save_as: 'v1' },
    { id: 'h', type: 'event', name: 'fishing', args: {}, save_as: '' },
  ] };
  const text = toScript(scene, st);
  assert.match(text, /^@play dice_roll \(sides 4, name "Mia", "odd name" "x, \\"y\\"", gold \{gold\}, hi "Hi \{v1\}", none \{\}, ratio 0\.5\) -> v1$/m);
  const back = fromScript(text, scene, st);
  assert.deepEqual(back.problems, []);
  assert.deepEqual(back.scene.steps[0].args, scene.steps[0].args);
  assert.deepEqual(back.scene.steps[1].args, {});
});

test('a gameplay setting the Text view cannot read is reported, not guessed', () => {
  const st = { project: { variables: { v1: 0 } }, library: { characters: {}, backgrounds: {}, music: {}, sounds: {} } };
  const scene = { id: 's1', title: '', background: '', music: '', next: '', steps: [{ id: 'g', type: 'event', name: 'x', args: { sides: 4 }, save_as: '' }] };
  const { problems, scene: out } = fromScript('@play x (sides 4, sides 5, bad! 2, ratio fish)', scene, st);
  const messages = problems.map(p => p.message);
  assert.ok(messages.some(m => m.includes('given twice')), messages.join('\n'));
  assert.ok(messages.some(m => m.includes('“bad!”')), messages.join('\n'));
  assert.ok(messages.some(m => m.includes('“fish”')), messages.join('\n'));
  assert.ok(messages.some(m => m.includes('given twice')), messages.join('\n'));
  assert.deepEqual(out.steps[0].args, { sides: 4 });
});

test('random scenes with nasty text round trip, with no problems', () => {
  const rand = seeded(7);
  for (let n = 0; n < 400; n++) {
    const scene = randomScene(rand, library, n), st = frame(scene), text = toScript(scene, st);
    const back = fromScript(text, scene, st);
    assert.deepStrictEqual(back.scene, scene, text);
    assert.deepEqual(back.problems, [], text);
  }
});

test('a once option and a time limit are written as “-> once” and “(5 seconds, then 2)”, and read back', async () => {
  const story = (await fromZip(new Uint8Array(fs.readFileSync(new URL('../sample-story.zip', import.meta.url))))).story;
  const scene = { id: 'x', title: 'X', background: '', music: '', next: '', steps: [
    { id: 's1', type: 'choice', prompt: 'What do you say?', seconds: 5, timeout: 'o2', options: [
      { id: 'o1', text: 'Ask about the bus.', to: '', once: true },
      { id: 'o2', text: 'Say nothing.', to: '' },
      { id: 'o3', text: 'Ask once', to: '', once: true, if: { var: 'n', op: '>=', value: 2 } }] },
    { id: 's2', type: 'choice', prompt: '', seconds: 1, options: [{ id: 'o4', text: 'Plain', to: '' }] }] };
  const text = toScript(scene, story);
  assert.ok(text.includes('- Ask about the bus. -> once\n'), text);
  assert.ok(text.includes('? What do you say? (5 seconds, then 2)\n'), text);
  assert.ok(text.includes('? (1 second)\n'), text);
  const back = fromScript(text, scene, story);
  assert.deepEqual(back.problems, []);
  assert.deepEqual(back.scene.steps, scene.steps);
});

test('writing again after one pass gives the same script', () => {
  const rand = seeded(11);
  for (let n = 0; n < 300; n++) {
    const scene = randomScene(rand, library, n), st = frame(scene);
    const once = toScript(fromScript(toScript(scene, st), scene, st).scene, st);
    assert.equal(toScript(fromScript(once, scene, st).scene, st), once);
  }
});

test('any text is read without throwing, and writing it again is stable', () => {
  const rand = seeded(23), lines = ['', '#', '# Title', '@background', '@music none', '@wait x', '@ask : ', '? ', '- ', '- x -> ', '\\', 'A: b', '@jump', '@set a', '@play', '@next'];
  for (let n = 0; n < 300; n++) {
    const text = Array.from({ length: 1 + Math.floor(rand() * 10) }, () => rand() < 0.5 ? pick(rand, lines) + nasty(rand, true) : nasty(rand, true)).join('\n');
    const scene = randomScene(rand, library, n), st = frame(scene);
    const { scene: parsed } = fromScript(text, scene, st);
    const again = toScript(parsed, st);
    assert.equal(toScript(fromScript(again, parsed, st).scene, st), again, text);
  }
});

test('story cases in the Godot project come back unchanged, with an empty library and no problems', () => {
  const dir = '/home/claude/visual-novel/tests/cases';
  if (!fs.existsSync(dir)) return;
  for (const file of fs.readdirSync(dir)) {
    const data = JSON.parse(fs.readFileSync(`${dir}/${file}`, 'utf8'));
    const st = { project: data.project, library: { characters: {}, backgrounds: {}, music: {}, sounds: {} }, scenes: data.scenes };
    for (const scene of Object.values(data.scenes)) {
      const text = toScript(scene, st), back = fromScript(text, scene, st);
      assert.deepStrictEqual(back.scene, scene, file);
      // rules.json points at a scene it never defines, on purpose.
      assert.deepEqual(back.problems.filter(p => !p.message.startsWith('There is no scene')), [], file);
    }
  }
});

test('names missing from the library are kept and reported, with what the screen needs to add them', () => {
  const st = { project: {}, library, scenes: {} };
  const scene = { id: 's1', title: '', background: '', music: '', next: '', steps: [] };
  const { scene: out, problems } = fromScript('@background Mars\n- orphan\n@effect explode\nSam: Hello\nMia (Shy, left): Hi', scene, st);
  assert.equal(out.background, 'Mars');
  assert.deepEqual(problems.map(p => p.line), [1, 2, 3, 4]);
  assert.deepEqual(problems[0].missing, { kind: 'background', name: 'Mars' });
  assert.equal(problems[3].message, 'There is no character called Sam. Add them in the library, or put a \\ before the line.');
  assert.deepEqual(problems[3].missing, { kind: 'character', name: 'Sam' });
  const sam = out.steps.find(st => st.type === 'text' && st.boxes.some(b => b.text === 'Sam: Hello'));
  assert.equal(sam.character, '');
});

test('typing one letter into a line keeps every id, and the input scene is not changed', async () => {
  const sample = (await fromZip(new Uint8Array(fs.readFileSync(new URL('../sample-story.zip', import.meta.url))))).story;
  for (const id of Object.keys(sample.scenes)) {
    const scene = sample.scenes[id], before = JSON.stringify(scene), lines = toScript(scene, sample).split('\n');
    const ids = s => JSON.stringify(s.steps.map(st => [st.id, (st.boxes ?? []).map(b => b.id), (st.options ?? []).map(o => o.id)]));
    lines.forEach((line, k) => {
      if (!line || /^[@?#]/.test(line)) return;
      const edited = lines.slice();
      edited[k] += 'x';
      assert.equal(ids(fromScript(edited.join('\n'), scene, sample).scene), ids(scene), `${id}, line ${k + 1}`);
    });
    assert.equal(JSON.stringify(scene), before);
  }
});

test('a first line that is not “# Title” is text, and unknown variables are reported with a way to add them', () => {
  const st = { project: { variables: { coins: 0 } }, library, scenes: {} };
  const scene = { id: 's1', title: '', background: '', music: '', next: '', steps: [] };
  const { scene: out, problems } = fromScript('#Mia: Hi\n@set keeper 2\n@ask gold "x": Name?', scene, st);
  assert.equal(out.title, '');
  assert.deepEqual(problems.filter(p => p.missing?.kind === 'variable').map(p => p.missing), [{ kind: 'variable', name: 'keeper', text: false }, { kind: 'variable', name: 'gold', text: true }]);
});

test('a library name with a comma is written as its id, and blank lines separate groups', () => {
  const lib = { characters: { mia: { name: 'Mia', poses: { shy: { name: 'Shy, sad' } } } }, backgrounds: {}, music: {}, sounds: {} };
  const scene = { id: 's1', title: '', background: '', music: '', next: '', steps: [
    { id: 'a', type: 'text', character: 'mia', pose: 'shy', position: 'left', background: '', music: '', boxes: [{ id: 'b', text: 'Hi' }] },
    { id: 'c', type: 'text', character: '', background: '', music: '', boxes: [{ id: 'd', text: 'Later.' }] },
  ] };
  const st = { project: { variables: {} }, library: lib, scenes: {} };
  const text = toScript(scene, st);
  assert.equal(text, 'Mia (shy, left): Hi\n\nLater.\n');
  assert.deepEqual(fromScript(text, scene, st).problems, []);
});

// An option’s text can say “if” and a comparison without being a condition, and can hold any character.
test('option text that reads like a condition, or has a line separator, is kept as written', () => {
  const library = { characters: {}, backgrounds: {}, music: {}, sounds: {} }, story = { library, scenes: { other: { id: 'other', steps: [] } }, project: { variables: { trust: 0 } } };
  const scene = { id: 'a', title: '', background: '', music: 'none', next: '', steps: [{ id: 'c', type: 'choice', prompt: 'Pick', options: [
    { id: 'o1', text: 'Ask if trust >= 2', to: '' }, { id: 'o2', text: 'Ask if trust >= 2', to: 'other' }, { id: 'o3', text: 'Go\u2028on', to: '' }, { id: 'o4', text: 'Go if trust >= 2', to: 'other', if: { var: 'trust', op: '>=', value: 2 } }] }] };
  const read = fromScript(toScript(scene, story), { ...scene, steps: [] }, story);
  assert.deepEqual(read.problems, []);
  assert.deepEqual(read.scene.steps[0].options.map(o => [o.text, o.to, o.if]), [
    ['Ask if trust >= 2', '', undefined], ['Ask if trust >= 2', 'other', undefined], ['Go\u2028on', '', undefined], ['Go if trust >= 2', 'other', { var: 'trust', op: '>=', value: 2 }]]);
});
