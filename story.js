// The story itself: making ids, reading and writing the story folder, and finding mistakes.
// The format is described in STORY_FORMAT.md, in the Godot project.

import { readZip, writeZip } from './zip.js';

export const FORMAT = 3;

// The screen effects a step can play, as the writer sees them.
export const EFFECTS = { shake: 'Shake', flash: 'Flash', fade: 'Fade through black' };

// The moods a scene can be set to. A mood changes the pictures for as long as the scene lasts, and leaves the text alone.
export const MOODS = { dim: 'Dim', dark: 'Dark', cold: 'Cold', 'off-kilter': 'Off-kilter' };

// A variable holds text when its starting value is text.
export const isText = (variables, name) => typeof variables[name] === 'string';
// A setting name a game can be given by name, and the Text view writes without quotes.
export const plainSetting = name => /^[A-Za-z_][A-Za-z0-9_]*$/.test(name);
// A setting's value is a number, a quoted text, or "{variable}" (which is "{}" until a variable is chosen).
export const variableRef = value => typeof value === 'string' && /^\{[^{}]*\}$/.test(value);

export const newId = prefix => prefix + [...crypto.getRandomValues(new Uint8Array(6))].map(b => b.toString(36).padStart(2, '0')).join('');
export const clone = o => JSON.parse(JSON.stringify(o));
export const newBox = (text = '') => ({ id: newId('t'), text });
export const newOption = () => ({ id: newId('o'), text: '', to: '' });

// A name that is safe as a file name and in Godot code.
export function slug(text, taken = {}, fallback = 'scene') {
  const base = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || fallback;
  let id = base;
  for (let n = 2; id in taken; n++) id = `${base}_${n}`;
  return id;
}

export const sceneIds = story => story.project.chapters.flatMap(c => c.scenes);

// Brings a story from an older editor up to date. Older stories need nothing else.
export function upgrade(story) {
  story.project.format = FORMAT;
  story.project.variables ??= {};
  for (const kind of ['characters', 'backgrounds', 'music', 'sounds']) story.library[kind] ??= {};
  return story;
}

// Every picture and sound the library points to. Other files are left out of exports.
export function usedFiles(library) {
  const paths = new Set();
  for (const c of Object.values(library.characters)) for (const p of Object.values(c.poses ?? {})) paths.add(p.image);
  for (const b of Object.values(library.backgrounds)) paths.add(b.image);
  for (const kind of ['music', 'sounds']) for (const m of Object.values(library[kind])) paths.add(m.file);
  paths.delete(undefined); paths.delete('');
  return paths;
}

// ---------- the story folder, as a zip ----------

const json = o => new TextEncoder().encode(JSON.stringify(o, null, 2) + '\n');

export function toZip(story, assets) {
  const files = [['story/project.json', json(story.project)], ['story/library.json', json(story.library)]];
  for (const c of story.project.chapters) for (const id of c.scenes) files.push([`story/chapters/${c.id}/${id}.json`, json(story.scenes[id])]);
  const used = usedFiles(story.library);
  for (const [path, data] of assets) if (used.has(path)) files.push([`story/${path}`, data]);
  return writeZip(files);
}

// A zip made from a folder that holds the story folder (as Windows makes it) has one more folder outside.
function unwrapped(files) {
  const at = [...files.keys()].find(p => p.endsWith('story/project.json'));
  if (!at || at === 'story/project.json') return files;
  const outer = at.slice(0, at.length - 'story/project.json'.length);
  return new Map([...files].filter(([p]) => p.startsWith(outer)).map(([p, data]) => [p.slice(outer.length), data]));
}

export async function fromZip(bytes) {
  const files = unwrapped(await readZip(bytes)), assets = new Map(), scenes = {};
  const read = path => {
    const data = files.get('story/' + path);
    if (!data) throw new Error(`This zip is missing story/${path}, so it was not imported.`);
    return JSON.parse(new TextDecoder().decode(data));
  };
  const project = read('project.json'), library = read('library.json');
  if (project.format > FORMAT) throw new Error('This story was made with a newer version of the editor.');
  for (const c of project.chapters) for (const id of c.scenes) scenes[id] = read(`chapters/${c.id}/${id}.json`);
  if (!Object.keys(scenes).length) throw new Error('This story has no scenes, so it was not imported.');
  for (const [path, data] of files) if (/^story\/(art|audio)\//.test(path) && !path.endsWith('.import')) assets.set(path.slice(6), data);
  return { story: upgrade({ project, library, scenes }), assets };
}

// ---------- finding mistakes ----------

const linkCache = new WeakMap(), emptyCache = new WeakMap(), refCache = new WeakMap();
const cached = (cache, scene, make) => cache.get(scene) ?? (cache.set(scene, make()), cache.get(scene));

// Scenes are replaced rather than changed in place, so results can be remembered per scene.
export const links = scene => cached(linkCache, scene, () => [...new Set([scene.next, ...scene.steps.flatMap(s => s.type === 'choice' ? s.options.map(o => o.to) : s.type === 'if' ? [s.to] : [])].filter(Boolean))]);

// The names in {braces} in what a step says or asks.
const braced = s => {
  const said = [...(s.boxes ?? []).map(b => b.text), s.prompt, ...(s.options ?? []).map(o => o.text)].filter(Boolean);
  return [...new Set(said.flatMap(text => [...text.matchAll(/\{(\w+)\}/g)].map(m => m[1])))];
};

// What a scene uses from the library: [kind, id, step]. Poses are "character/pose".
// A "name" is a {name} in text, which counts as a use of that variable only if it exists.
export const refs = scene => cached(refCache, scene, () => {
  const out = [], add = (kind, id, step) => id && out.push([kind, id, step]);
  add('background', scene.background, 0);
  if (scene.music !== 'none') add('music', scene.music, 0);
  scene.steps.forEach((s, i) => {
    if (['text', 'show', 'hide'].includes(s.type)) add('character', s.character, i);
    if ((s.type === 'text' || s.type === 'show') && s.character) add('pose', `${s.character}/${s.pose}`, i);
    if (s.type === 'text' || s.type === 'background') add('background', s.background, i);
    if (s.type === 'text' && s.music !== 'none') add('music', s.music, i);
    if (s.type === 'sound') add('sound', s.sound, i);
    if (s.type === 'set' || s.type === 'ask') add('variable', s.var, i);
    if (s.type === 'event') add('variable', s.save_as, i);
    for (const v of Object.values(s.args ?? {})) if (typeof v === 'string') for (const m of v.matchAll(/\{(\w+)\}/g)) add('name', m[1], i);
    if (s.type === 'if') add('variable', s.if?.var, i);
    for (const o of s.options ?? []) add('variable', o.if?.var, i);
    for (const name of braced(s)) add('name', name, i);
  });
  return out;
});

// How often each thing is used, keyed "kind:id".
export function usage(story) {
  const count = new Map();
  for (const id of sceneIds(story)) for (const [kind, what] of refs(story.scenes[id])) {
    if (kind === 'name' && !Object.hasOwn(story.project.variables, what)) continue;
    const key = `${kind === 'name' ? 'variable' : kind}:${what}`;
    count.set(key, (count.get(key) ?? 0) + 1);
  }
  return count;
}

export function reachable(story) {
  const seen = new Set(), queue = [story.project.start];
  while (queue.length) {
    const id = queue.pop();
    if (seen.has(id) || !story.scenes[id]) continue;
    seen.add(id);
    queue.push(...links(story.scenes[id]));
  }
  return seen;
}

const KINDS = { character: 'characters', background: 'backgrounds', music: 'music', sound: 'sounds' };
const WORDS = { character: 'a character', background: 'a background', music: 'music', sound: 'a sound', variable: 'a variable', pose: 'a pose' };

export function issues(story, assets) {
  const found = [], seen = reachable(story), lib = story.library, vars = story.project.variables;
  const has = (kind, id) => kind === 'variable' || kind === 'name' ? Object.hasOwn(vars, id)
    : kind === 'pose' ? !!lib.characters[id.split('/')[0]]?.poses?.[id.split('/').slice(1).join('/')] || !lib.characters[id.split('/')[0]]
    : !!lib[KINDS[kind]][id];
  // Missing files are reported once, in the library, rather than wherever they are used.
  if (assets) {
    const missing = (path, tab, what) => path && !assets.has(path) && found.push({ lib: tab, message: `The picture or sound for ${what} is missing` });
    for (const c of Object.values(lib.characters)) for (const p of Object.values(c.poses ?? {})) missing(p.image, 'characters', `${c.name}, ${p.name}`);
    for (const b of Object.values(lib.backgrounds)) missing(b.image, 'backgrounds', b.name);
    for (const kind of ['music', 'sounds']) for (const m of Object.values(lib[kind])) missing(m.file, 'sounds', m.name);
  }
  for (const id of sceneIds(story)) {
    const scene = story.scenes[id];
    if (!seen.has(id)) found.push({ id, step: 0, box: 0, message: 'Nothing leads to this scene' });
    found.push(...cached(emptyCache, scene, () => sceneIssues(id, scene)), ...kindIssues(id, scene, vars));
    for (const [kind, what, step] of refs(scene)) if (!has(kind, what)) found.push({ id, step, box: 0, message: kind === 'pose'
      ? `Step ${step + 1} uses a pose that ${lib.characters[what.split('/')[0]].name} doesn’t have (“${what.split('/').slice(1).join('/')}”)`
      : kind === 'name' ? `Step ${step + 1} uses {${what}}, which isn’t a variable`
      : `Step ${step + 1} uses ${WORDS[kind]} that isn’t in the library (“${what}”)` });
    for (const to of links(scene)) if (!story.scenes[to]) found.push({ id, step: 0, box: 0, message: `Leads to “${to}”, which doesn’t exist` });
  }
  found.push(...unchecked(story));
  return found;
}

function sceneIssues(id, scene) {
  const found = [], add = (step, message, box = 0) => found.push({ id, step, box, message });
  if (scene.mood && !Object.hasOwn(MOODS, scene.mood)) add(0, `The mood “${scene.mood}” isn’t one the stage knows. Use dim, dark, cold or Off-kilter, or Normal.`);
  scene.steps.forEach((s, i) => {
    if (s.type === 'text') s.boxes.forEach((b, k) => b.text.trim() || add(i, `Step ${i + 1}, text box ${k + 1} is empty`, k));
    if (s.type === 'ask') {
      if (!s.prompt?.trim()) add(i, `The question in step ${i + 1} is empty`);
      if (!s.var) add(i, `Step ${i + 1} asks a question but doesn’t save the answer anywhere`);
    }
    if (s.type === 'wait' && !(s.seconds > 0)) add(i, `The pause in step ${i + 1} must be more than 0 seconds`);
    if (s.type === 'effect' && !Object.hasOwn(EFFECTS, s.effect)) add(i, `Step ${i + 1} uses an effect that isn’t known`);
    if (s.type === 'choice') {
      if (!s.options.length) add(i, `The choice in step ${i + 1} has no options`);
      s.options.forEach((o, n) => {
        if (!o.text.trim()) add(i, `Option ${n + 1} in step ${i + 1} has no text`);
        if (!o.to && i === scene.steps.length - 1 && !scene.next) add(i, `Option ${n + 1} in step ${i + 1} goes nowhere`);
      });
      if (s.seconds != null && !(s.seconds >= 1)) add(i, `The time limit in step ${i + 1} must be at least 1 second`);
      if (s.seconds != null && s.timeout && !s.options.some(o => o.id === s.timeout)) add(i, `The time limit in step ${i + 1} runs out to an option that isn’t in that choice`);
    }
    if (s.type === 'event' && !s.name) add(i, `The gameplay in step ${i + 1} has no name`);
    if (s.type === 'event') for (const [name, v] of Object.entries(s.args ?? {})) {
      if (!name.trim()) add(i, `A setting in step ${i + 1} has no name`);
      else if (!plainSetting(name)) add(i, `The setting “${name}” in step ${i + 1} has spaces or other characters. Use letters, numbers and underscores.`);
      if (v === '{}') add(i, `The setting “${name}” in step ${i + 1} has no variable chosen`);
    }
    if (s.type === 'if' && !s.to) add(i, `The jump in step ${i + 1} has no scene to go to`);
    if (s.type === 'sound' && !s.sound) add(i, `The sound in step ${i + 1} isn’t chosen`);
    if ((s.type === 'show' || s.type === 'hide') && !s.character) add(i, `Step ${i + 1} has no character`);
  });
  return found;
}

// Checks that depend on what kind each variable is, so they are not remembered per scene.
function kindIssues(id, scene, vars) {
  const found = [], add = (step, message) => found.push({ id, step, box: 0, message });
  scene.steps.forEach((s, i) => {
    if (s.type === 'ask' && Object.hasOwn(vars, s.var) && !isText(vars, s.var)) add(i, `Step ${i + 1} saves the answer in ${s.var}, which is a number`);
    for (const r of [s.if, ...(s.options ?? []).map(o => o.if)]) {
      if (!r || !Object.hasOwn(vars, r.var)) continue;
      const text = isText(vars, r.var);
      if (text && typeof r.value === 'number') add(i, `Step ${i + 1} compares ${r.var} with a number, but it holds text`);
      else if (text && !['==', '!='].includes(r.op)) add(i, `Step ${i + 1} can’t check whether ${r.var} is more or less, because it holds text`);
      else if (!text && typeof r.value === 'string') add(i, `Step ${i + 1} compares ${r.var} with text, but it is a number`);
    }
  });
  return found;
}

// Advice rather than a fault: a variable the story changes but never checks or shows.
function unchecked(story) {
  const checked = new Set(), changed = new Set();
  for (const id of sceneIds(story)) {
    const scene = story.scenes[id];
    for (const [kind, what] of refs(scene)) if (kind === 'name') checked.add(what);
    for (const s of scene.steps) {
      for (const r of [s.if, ...(s.options ?? []).map(o => o.if)]) if (r) checked.add(r.var);
      if (s.type === 'set' || s.type === 'ask') changed.add(s.var);
      if (s.type === 'event') changed.add(s.save_as);
    }
  }
  return Object.keys(story.project.variables).filter(v => changed.has(v) && !checked.has(v))
    .map(v => ({ lib: 'variables', message: `${v} is changed but never checked` }));
}
