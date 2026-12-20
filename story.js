// The story itself: making ids, reading and writing the story folder, and finding mistakes.
// The format is described in godot-project/STORY_FORMAT.md.

import { readZip, writeZip } from './zip.js';

export const FORMAT = 1;

export const newId = prefix => prefix + [...crypto.getRandomValues(new Uint8Array(6))].map(b => b.toString(36).padStart(2, '0')).join('');
export const clone = o => JSON.parse(JSON.stringify(o));
export const newBox = (text = '') => ({ id: newId('t'), text });
export const newOption = () => ({ id: newId('o'), text: '', to: '' });

// A name that is safe as a file name and in Godot code.
export function slug(text, taken = {}) {
  const base = text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'scene';
  let id = base;
  for (let n = 2; id in taken; n++) id = `${base}_${n}`;
  return id;
}

export const sceneIds = story => story.project.chapters.flatMap(c => c.scenes);

// ---------- the story folder, as a zip ----------

const json = o => new TextEncoder().encode(JSON.stringify(o, null, 2) + '\n');

export function toZip(story, assets) {
  const files = [['story/project.json', json(story.project)], ['story/library.json', json(story.library)]];
  for (const c of story.project.chapters) for (const id of c.scenes) files.push([`story/chapters/${c.id}/${id}.json`, json(story.scenes[id])]);
  for (const [path, data] of assets) files.push([`story/${path}`, data]);
  return writeZip(files);
}

export async function fromZip(bytes) {
  const files = await readZip(bytes), assets = new Map(), scenes = {};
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
  return { story: { project, library, scenes }, assets };
}

// ---------- finding mistakes ----------

const linkCache = new WeakMap(), emptyCache = new WeakMap();
const cached = (cache, scene, make) => cache.get(scene) ?? (cache.set(scene, make()), cache.get(scene));

// Scenes are replaced rather than changed in place, so results can be remembered per scene.
export const links = scene => cached(linkCache, scene, () => [...new Set([scene.next, ...scene.steps.flatMap(s => s.type === 'choice' ? s.options.map(o => o.to) : [])].filter(Boolean))]);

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

export function issues(story) {
  const found = [], seen = reachable(story);
  for (const id of sceneIds(story)) {
    const scene = story.scenes[id];
    if (!seen.has(id)) found.push({ id, step: 0, box: 0, message: 'Nothing leads to this scene' });
    found.push(...cached(emptyCache, scene, () => sceneIssues(id, scene)));
    for (const to of links(scene)) if (!story.scenes[to]) found.push({ id, step: 0, box: 0, message: `Leads to “${to}”, which doesn’t exist` });
  }
  return found;
}

function sceneIssues(id, scene) {
  const found = [], add = (step, message, box = 0) => found.push({ id, step, box, message });
  scene.steps.forEach((s, i) => {
    if (s.type === 'text') s.boxes.forEach((b, k) => b.text.trim() || add(i, `Step ${i + 1}, text box ${k + 1} is empty`, k));
    if (s.type === 'choice') {
      if (!s.options.length) add(i, `The choice in step ${i + 1} has no options`);
      s.options.forEach((o, n) => {
        if (!o.text.trim()) add(i, `Option ${n + 1} in step ${i + 1} has no text`);
        if (!o.to && i === scene.steps.length - 1 && !scene.next) add(i, `Option ${n + 1} in step ${i + 1} goes nowhere`);
      });
    }
    if (s.type === 'event' && !s.name) add(i, `The gameplay in step ${i + 1} has no name`);
  });
  return found;
}
