// Earlier versions of the story, kept on this device. A version is a small record that lists what the
// story was made of. Each scene, the project, the library and each picture or sound is kept once, under
// a hash of its content, so a version costs little when little has changed.

import * as store from './store.js';
import { clone, refs, sceneIds, usedFiles } from './story.js';

const DAY = 864e5, WEEK = 7 * DAY, MAX = 60;
const LIBRARY = { character: 'characters', background: 'backgrounds', music: 'music', sound: 'sounds' };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ---------- pure parts ----------

// The same content always gives the same text, whatever order its keys were made in.
export const stable = value => JSON.stringify(value, (key, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);

export async function hash(content) {
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content;
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Words in what the player reads, and the choices they see.
export function wordsOf(scene) {
  const text = scene.steps.flatMap(s => s.type === 'text' ? s.boxes.map(b => b.text) : s.type === 'choice' ? [s.prompt, ...s.options.map(o => o.text)] : []);
  return text.join(' ').split(/\s+/).filter(Boolean).length;
}

const sameMap = (a, b) => Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => b[k] === a[k]);
export const sameState = (a, b) => a.project === b.project && a.library === b.library && sameMap(a.scenes, b.scenes) && sameMap(a.files, b.files);

// Which versions to drop: all from the last day, the last of each day for 30 days, the last of each
// week before that, at most 60 unnamed ones (the oldest go first), and every named one.
export function thin(list, now) {
  const named = new Set(list.filter(v => v.name).map(v => v.id)), keep = new Set(named), days = new Set(), weeks = new Set();
  const newest = [...list].sort((a, b) => b.at - a.at);
  for (const v of newest) {
    if (named.has(v.id)) continue;
    const age = now - v.at;
    if (age < DAY) keep.add(v.id);
    else if (age < 30 * DAY) {
      const day = new Date(v.at).toDateString();
      if (!days.has(day)) { days.add(day); keep.add(v.id); }
    } else {
      const week = Math.floor(v.at / WEEK);
      if (!weeks.has(week)) { weeks.add(week); keep.add(v.id); }
    }
  }
  const unnamed = newest.filter(v => keep.has(v.id) && !named.has(v.id));
  for (const v of unnamed.slice(Math.max(0, MAX - named.size))) keep.delete(v.id);
  return list.filter(v => !keep.has(v.id)).map(v => v.id);
}

const names = (ids, titles) => ids.map(id => titles[id] ?? id).join('; ');

// What changed since the version before, in words. Both are records from the history.
export function changesOf(prev, next) {
  if (!prev) return 'The first version.';
  const now = Object.keys(next.scenes), was = Object.keys(prev.scenes);
  const changed = now.filter(id => id in prev.scenes && prev.scenes[id] !== next.scenes[id]);
  const added = now.filter(id => !(id in prev.scenes)), removed = was.filter(id => !(id in next.scenes));
  const parts = [];
  if (changed.length) parts.push(`${plural(changed.length, 'scene')} changed: ${names(changed, next.titles)}`);
  if (added.length) parts.push(`${plural(added.length, 'scene')} added: ${names(added, next.titles)}`);
  if (removed.length) parts.push(`${plural(removed.length, 'scene')} removed: ${names(removed, prev.titles)}`);
  if (next.project !== prev.project) parts.push('Story settings changed');
  if (next.library !== prev.library) parts.push('Characters, backgrounds, music or sounds changed');
  if (!sameMap(prev.files, next.files)) parts.push('Pictures or sounds changed');
  return parts.length ? parts.join('. ') + '.' : 'Nothing in the story changed.';
}

export function wordChange(prev, next) {
  if (!prev) return `${next.words} ${next.words === 1 ? 'word' : 'words'}`;
  const d = next.words - prev.words;
  return d ? `${d > 0 ? '+' : '−'}${Math.abs(d)} ${Math.abs(d) === 1 ? 'word' : 'words'}` : 'Same number of words';
}

// Versions grouped by day, newest first. Each item is [record, record before it].
export function groupByDay(list, now) {
  const groups = new Map();
  [...list].sort((a, b) => b.at - a.at).forEach((v, i, all) => {
    const day = new Date(v.at).toDateString(), today = new Date(now).toDateString(), yesterday = new Date(now - DAY).toDateString();
    const label = day === today ? 'Today' : day === yesterday ? 'Yesterday' : new Date(v.at).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push([v, all[i + 1] ?? null]);
  });
  return [...groups];
}

// ---------- keeping versions ----------

let history = null, known = null, lastAt = 0, loading = null, queue = Promise.resolve(), timer = 0, source = null, lastSave = 0;
// Scenes and pictures are replaced rather than changed in place (see change in app.js), so what
// is worked out about one can be remembered for as long as the object lives.
const memo = new WeakMap();
const memoized = (object, make) => { if (!memo.has(object)) memo.set(object, make()); return memo.get(object); };
const sceneInfo = scene => memoized(scene, async () => ({ hash: await hash(stable(scene)), title: scene.title || scene.id, words: wordsOf(scene) }));
const pictureHash = bytes => memoized(bytes, () => hash(bytes));

const ready = () => loading ??= (async () => {
  history = (await store.versionRecords()).sort((a, b) => a.at - b.at);
  known = new Set(await store.pieceKeys());
  lastAt = history.at(-1)?.at ?? 0;
})();

async function write(story, assets, name) {
  await ready();
  const now = Date.now(), pieces = new Map(), scenes = {}, titles = {}, files = {};
  const put = (h, value) => { if (!known.has(h)) pieces.set(h, value); return h; };
  let words = 0;
  for (const id of Object.keys(story.scenes)) {
    const info = await sceneInfo(story.scenes[id]);
    scenes[id] = put(info.hash, story.scenes[id]);
    titles[id] = info.title;
    words += info.words;
  }
  for (const path of usedFiles(story.library)) if (assets.has(path)) files[path] = put(await pictureHash(assets.get(path)), assets.get(path));
  const project = put(await hash(stable(story.project)), story.project), library = put(await hash(stable(story.library)), story.library);
  const record = { id: 'v' + now.toString(36) + Math.random().toString(36).slice(2, 6), at: now, name, title: story.project.title, words, project, library, scenes, titles, files };
  if (!name && history.length && sameState(history.at(-1), record)) return null;

  const all = [...history, record], dropped = thin(all, now), extra = [];
  for (;;) {
    const remove = [...dropped, ...extra], kept = all.filter(v => !remove.includes(v.id));
    const live = new Set(kept.flatMap(v => [v.project, v.library, ...Object.values(v.scenes), ...Object.values(v.files)]));
    const gone = [...known].filter(h => !live.has(h) && !pieces.has(h));
    try {
      await store.commitVersion({ record, pieces, remove, gone });
      for (const h of gone) known.delete(h);
      for (const h of pieces.keys()) known.add(h);
      history = kept;
      lastAt = now;
      return record;
    } catch (e) {
      // Out of space: the oldest unnamed version goes, and the attempt is made again.
      const oldest = all.filter(v => v !== record && !v.name && !remove.includes(v.id)).sort((a, b) => a.at - b.at)[0];
      if (e.name !== 'QuotaExceededError' || !oldest) throw e;
      extra.push(oldest.id);
    }
  }
}

// Keeps the story as it is now, if it has changed since the last version (or always, when named).
// Never throws: a failure here must not stop the story being saved or opened.
export function keep(story, assets, name = '') {
  return keepOrFail(story, assets, name).catch(() => null);
}
// As keep, but a failure is thrown. Going back, bringing back a scene or replacing the story must not
// go ahead unless the story as it is now has been kept.
export function keepOrFail(story, assets, name = '') {
  if (!story) return Promise.resolve(null);
  const snapshot = { project: story.project, library: story.library, scenes: { ...story.scenes } }, pictures = new Map(assets);
  const job = queue.then(() => write(snapshot, pictures, name.trim()));
  queue = job.catch(() => null);
  return job.catch(e => { throw new Error(`The story couldn’t be kept as a version first, so it was not replaced (${e.message}).`); });
}

// Called after each save. Makes a version when the story has changed, at most once every
// 'vn-version-minutes' (15 unless set), which lets a test shorten it.
export function watch(current) { source = current; }
export function touch() {
  if (!source) return;
  lastSave = Date.now();
  ready().then(() => {
    if (timer) return;
    const m = parseFloat(localStorage.getItem('vn-version-minutes')), gap = (m >= 0 ? m : 15) * 60000;
    // Copying the pictures takes a moment, so a version waits until the writer has paused for 2 seconds.
    const due = () => {
      const wait = lastSave + Math.min(gap, 2000) - Date.now();
      if (wait > 0) return void (timer = setTimeout(due, wait));
      timer = 0; const { story, assets } = source(); keep(story, assets);
    };
    timer = setTimeout(due, Math.max(0, lastAt + gap - Date.now()));
  });
}

// The story as it was in a version, ready to open.
export async function read(record) {
  const hashes = [...new Set([record.project, record.library, ...Object.values(record.scenes), ...Object.values(record.files)])];
  const pieces = await store.readPieces(hashes), get = h => {
    if (pieces.get(h) === undefined) throw new Error('This version is missing parts, so it can’t be opened.');
    return pieces.get(h);
  };
  return {
    story: { project: get(record.project), library: get(record.library), scenes: Object.fromEntries(Object.entries(record.scenes).map(([id, h]) => [id, get(h)])) },
    assets: new Map(Object.entries(record.files).map(([path, h]) => [path, get(h)])),
  };
}

// One scene from a version, with what it needs from the library and the project, for the story as it is now.
export async function sceneFrom(record, id, current) {
  const { story, assets } = await read(record), scene = story.scenes[id];
  if (!scene) throw new Error('That scene is not in this version.');
  const project = clone(current.project), library = { ...current.library }, files = new Map();
  if (!sceneIds(current).includes(id)) {
    const from = story.project.chapters.find(c => c.scenes.includes(id))?.id;
    const to = project.chapters.find(c => c.id === from) ?? project.chapters[0];
    to.scenes.push(id);
  }
  for (const [kind, what] of refs(scene)) {
    if ((kind === 'variable' || kind === 'name') && !(what in project.variables) && what in story.project.variables) project.variables[what] = story.project.variables[what];
    const lib = LIBRARY[kind], entry = story.library[lib]?.[what];
    if (!lib || !entry || library[lib]?.[what]) continue;
    library[lib] = { ...library[lib], [what]: entry };
    for (const path of [...Object.values(entry.poses ?? {}).map(p => p.image), entry.image, entry.file]) if (assets.has(path)) files.set(path, assets.get(path));
  }
  return { id, scene, project, library, files };
}

// ---------- the window ----------

const recordOf = id => {
  const v = history.find(x => x.id === id);
  if (!v) throw new Error('That version has been removed.');
  return v;
};
const timeOf = at => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const label = v => v.name ? `${esc(v.name)} <span class="tag">${esc(v.title)}</span>` : `<b>${esc(v.title || 'Untitled story')}</b>`;

async function listScreen() {
  await ready();
  const groups = groupByDay(history, Date.now());
  const body = groups.length ? groups.map(([day, items]) => `<h3>${esc(day)}</h3><ol class="hist">${items.map(([v, prev]) => `<li class="ver">
      <time>${timeOf(v.at)}</time>
      <div class="what"><p>${label(v)}</p><p class="changes">${esc(changesOf(prev, v))}</p><small>${esc(wordChange(prev, v))}</small></div>
      <div class="acts"><button data-dlg="look:${v.id}">Look</button><button data-dlg="back:${v.id}">Go back to this version</button><button data-dlg="one:${v.id}">Bring back one scene</button></div>
    </li>`).join('')}</ol>`).join('')
    : '<p>No earlier versions yet. A version is kept every 15 minutes while you make changes, and before the story is replaced.</p>';
  return { html: `<h2>Earlier versions</h2><p class="hint">Copies of the story are kept on this device, so you can go back even after closing the editor. Nothing here is sent anywhere.</p>${body}`,
    buttons: [['name', 'Name this version…'], ['', 'Close', 'pri']], cls: 'history' };
}

async function lookScreen(host, id, part) {
  const record = recordOf(id), { story } = await read(record), now = host.current().story;
  const order = story.project.chapters.flatMap(c => c.scenes).filter(s => s in story.scenes);
  const shown = order.includes(part) ? part : order[0];
  const other = now.scenes[shown] ? host.script(now.scenes[shown]) : [];
  const lines = shown ? host.script(story.scenes[shown]) : [];
  return { html: `<h2>${esc(timeOf(record.at))}, ${esc(record.title)}</h2><p class="hint">Lines that differ from the story now are marked.</p>
    <div class="versions"><section><h3>Scenes</h3>${order.map(s => `<button class="pick-scene" data-dlg="look:${id}:${s}" aria-current="${s === shown}">${esc(story.scenes[s].title || s)}</button>`).join('')}</section>
    <section><h3>${esc(story.scenes[shown]?.title || shown || 'No scenes')}</h3><ol>${lines.map(l => `<li${other.includes(l) ? '' : ' class="diff"'}>${esc(l)}</li>`).join('')}</ol></section></div>`,
    buttons: [['list', 'Back to the versions']], cls: 'history wide' };
}

async function oneScreen(id) {
  const record = recordOf(id), { story } = await read(record);
  const order = story.project.chapters.flatMap(c => c.scenes).filter(s => s in story.scenes);
  return { html: `<h2>Bring back one scene</h2><p class="hint">Only the scene you choose changes. If the story has a scene with that name now, it is replaced. Otherwise it is added to the chapter it was in. The rest of the story stays as it is.</p>
    <div class="scene-picks">${order.map(s => `<button class="pick-scene" data-dlg="pick:${id}:${s}">${esc(story.scenes[s].title || s)}</button>`).join('')}</div>`,
    buttons: [['list', 'Back to the versions']], cls: 'history' };
}

function backScreen(id) {
  return { html: '<h2>Go back to this version?</h2><p>The story on this device is kept as a version first, so you can come back to it from Earlier versions. Nothing is lost.</p>',
    buttons: [['go:' + id, 'Go back to this version', 'pri'], ['list', 'Cancel']] };
}

function nameScreen() {
  return { html: '<h2>Name this version</h2><p class="hint">The story as it is now is kept as a named version. Named versions are never removed by the automatic clean-up.</p><label>Name<input id="vname" maxlength="60" placeholder="Before the big rewrite" autocomplete="off"></label>',
    buttons: [['save', 'Save the name', 'pri'], ['list', 'Cancel']] };
}

// Opens the list and carries out what the writer chooses, one window after another.
export async function open(host) {
  const now = host.current();
  await keep(now.story, now.assets);
  let screen = ['list'];
  for (;;) {
    let view;
    try {
      view = screen[0] === 'list' ? await listScreen()
        : screen[0] === 'look' ? await lookScreen(host, screen[1], screen[2])
        : screen[0] === 'one' ? await oneScreen(screen[1])
        : screen[0] === 'back' ? backScreen(screen[1]) : nameScreen();
    } catch (e) {
      host.notice(e.message);
      if (screen[0] === 'list') return host.close();
      screen = ['list'];
      continue;
    }
    const answer = await host.dialog(view.html, view.buttons, view.cls);
    if (!answer) return host.close();
    const [what, id, part] = String(answer).split(':');
    try {
      if (['list', 'name', 'look', 'one', 'back'].includes(what)) screen = what === 'list' ? ['list'] : [what, id, part];
      else if (what === 'save') {
        const name = document.querySelector('#vname')?.value.trim();
        if (name) await keep(host.current().story, host.current().assets, name);
        screen = ['list'];
      } else {
        const record = recordOf(id), cur = host.current();
        await keepOrFail(cur.story, cur.assets);
        if (what === 'go') {
          const { story, assets } = await read(record);
          await host.replace(story, assets);
        } else await host.bringBack(await sceneFrom(record, part, cur.story));
        return host.close();
      }
    } catch (e) {
      host.notice(e.message);
      screen = ['list'];
    }
  }
}
