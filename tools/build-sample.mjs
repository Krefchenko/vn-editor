// Packs the Godot project's story folder into sample-story.zip, the story the editor opens
// with, and records how the preview plays every path so Godot's tests can compare.
// Run from the editor folder: npm run sample. It looks for the project beside this folder,
// or wherever VN_PROJECT says.

import fs from 'node:fs';
import path from 'node:path';
import { Runner } from '../runner.js';
import { fromZip } from '../story.js';
import { writeZip } from '../zip.js';

const MAX_INPUTS = 14;
const TIME_OUT = -1; // An input for a timed choice: the time runs out.
const beside = ['visual-novel', 'godot-project'].map(name => path.resolve(import.meta.dirname, '../..', name));
const project = process.env.VN_PROJECT ?? beside.find(folder => fs.existsSync(path.join(folder, 'project.godot')));
if (!project) throw new Error('The Godot project was not found. Put it beside this folder, or set VN_PROJECT to its folder.');
const files = fs.readdirSync(path.join(project, 'story'), { recursive: true, withFileTypes: true })
  .filter(f => f.isFile() && !f.name.endsWith('.import'))
  .map(f => path.join(f.parentPath, f.name)).sort()
  .map(f => [path.relative(project, f).replaceAll('\\', '/'), new Uint8Array(fs.readFileSync(f))]);
const zip = writeZip(files, new Date(2026, 0, 1));
fs.writeFileSync(path.join(import.meta.dirname, '../sample-story.zip'), zip);

function line(beat, r) {
  return [beat.type, r.scene, r.step, r.box, beat.character ?? '', beat.pose ?? '', beat.text ?? beat.prompt ?? beat.name ?? beat.seconds ?? '',
    (beat.options ?? []).map(o => `${o.index}:${o.text}`).join(';'), r.background, r.music,
    Object.keys(r.cast).sort().map(id => `${id}:${r.cast[id].pose}@${r.cast[id].position}`).join(','),
    Object.keys(r.vars).sort().map(n => `${n}=${r.vars[n]}`).join(','), (beat.sounds ?? []).join(','), (beat.effects ?? []).join(',')].join('|').replaceAll('\n', '\\n');
}

function explore(story, inputs = [], out = []) {
  const r = new Runner(story), lines = ['path ' + inputs.join(',')];
  let beat = r.start(story.project.start), used = 0;
  for (;;) {
    lines.push(line(beat, r));
    if (beat.type === 'end') break;
    if (beat.type === 'text' || beat.type === 'wait') { beat = r.advance(); continue; }
    if (used === inputs.length) {
      const answers = beat.type === 'choice' ? beat.options.map(o => o.index) : [0, 1];
      if (beat.type === 'choice' && beat.seconds) answers.push(TIME_OUT);
      if (used < MAX_INPUTS) for (const a of answers) explore(story, [...inputs, a], out);
      return out;
    }
    const input = inputs[used];
    beat = beat.type === 'event' ? r.finishEvent(input) : beat.type === 'ask' ? r.answer(['', ' Sam '][input]) : input === TIME_OUT ? r.timeOut() : r.choose(input);
    used++;
  }
  out.push(...lines);
  return out;
}

const record = (name, story) => {
  const lines = explore(story);
  fs.mkdirSync(path.join(project, 'tests/expected'), { recursive: true });
  fs.writeFileSync(path.join(project, 'tests/expected', name + '.txt'), lines.join('\n') + '\n');
  console.log(`${name}: ${lines.length} lines`);
};
record('sample', (await fromZip(zip)).story);
for (const file of fs.readdirSync(path.join(project, 'tests/cases'))) record(path.parse(file).name, JSON.parse(fs.readFileSync(path.join(project, 'tests/cases', file), 'utf8')));
