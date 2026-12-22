// The stories on this device, and the shelf that shows them. Each story has a database of its own, so
// its pictures, sounds, sync settings and earlier versions stay with it. The first story, from before
// there was a shelf, keeps the database it always had, so nothing is copied.

import * as store from './store.js';
import { newId } from './story.js';
import { wordsOf } from './versions.js';

export const FIRST = 'first';
const LIST = 'vn-shelf', LAST = 'vn-last', GONE = 'vn-gone';
const read = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`);
const TYPES = { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };
const CROSS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';

export const dbName = id => id === FIRST ? 'vn-editor' : 'vn-story-' + id;
export const unsavedKey = id => 'vn-unsaved:' + id;
// Stories in the order they were added. Before the shelf existed there was only the first story.
export const ids = () => read(LIST, [FIRST]);

// The story this tab opens: the one named in its address, else the one opened last, else the first.
export function currentId() {
  const list = ids(), named = new URLSearchParams(location.hash.slice(1)).get('story'), last = localStorage.getItem(LAST);
  return list.includes(named) ? named : list.includes(last) ? last : list[0];
}
export const remember = id => localStorage.setItem(LAST, id);

// Adds a story. Its database is written first, so an interrupted add leaves only an unlisted database.
export async function add(story, assets) {
  const id = newId('st');
  await store.create(dbName(id), story, assets, { cur: story.project.start, sel: 0, sub: 0, unexported: false, unsynced: true });
  write(LIST, [...ids(), id]);
  return id;
}

export async function duplicate(id) {
  const copy = newId('st'), { project } = await store.summaryOf(dbName(id));
  await store.copy(dbName(id), dbName(copy), `Copy of ${project?.title || 'Untitled story'}`);
  write(LIST, [...ids(), copy]);
  return copy;
}

export const rename = (id, title) => store.rename(dbName(id), title);

// A story leaves the shelf first, and its database goes after. If the editor stops in between, the
// database is deleted the next time it starts (see finishDeletes).
export function remove(id) {
  write(LIST, ids().filter(x => x !== id));
  write(GONE, [...read(GONE, []), id]);
  finishDeletes();
}

// Deletes the databases of removed stories. A database another copy of the editor still holds open
// is deleted once that copy lets go, so this does not wait.
export function finishDeletes() {
  for (const id of read(GONE, [])) {
    const request = indexedDB.deleteDatabase(dbName(id));
    request.onsuccess = () => write(GONE, read(GONE, []).filter(x => x !== id));
  }
}

const syncText = c => !c.synced ? 'Not on GitHub' : c.unsynced ? 'Changes not on GitHub yet' : 'On GitHub';

// Each story as a card, with what the card shows.
export async function cards(ago) {
  const out = [];
  for (const id of ids()) {
    const s = await store.summaryOf(dbName(id));
    out.push({
      id, title: s.project?.title || 'Untitled story', scenes: s.scenes.length, words: s.scenes.reduce((n, scene) => n + wordsOf(scene), 0),
      changed: s.view.changed ? `Changed ${ago(s.view.changed)}` : '', sync: syncText({ synced: s.synced, unsynced: s.view.unsynced }),
      picture: s.picture && { data: s.picture.data, type: TYPES[s.picture.path.split('.').pop().toLowerCase()] ?? '' },
    });
  }
  return out;
}

// ---------- the shelf screen ----------
// host: current (the open story’s id), go(id), add(story, files), newStory(), openFile(), openSample(),
// addSample(), ask(), sure(), ago(), rename(id, title), exportStory(id), notice(text).
let shown = null, urls = [];

export async function show(host) {
  shown = host;
  document.getElementById('shelf').hidden = false;
  await render();
}

function hide() {
  document.getElementById('shelf').hidden = true;
  for (const url of urls) URL.revokeObjectURL(url);
  urls = [];
}

async function render(focus) {
  const el = document.getElementById('shelf'), list = await cards(shown.ago);
  for (const url of urls) URL.revokeObjectURL(url);
  urls = [];
  const thumb = c => {
    if (!c.picture) return '<i class="blank"></i>';
    const url = URL.createObjectURL(new Blob([c.picture.data], { type: c.picture.type }));
    urls.push(url);
    return `<img src="${url}" alt="">`;
  };
  el.innerHTML = `<header><h2>My stories</h2><button class="ic" data-s="close" aria-label="Close My stories">${CROSS}</button></header>
    <div class="cards">${list.map(c => `<article class="card">
      <button class="open" data-s="open" data-id="${esc(c.id)}"><span class="thumb">${thumb(c)}</span>
      <span class="text"><b>${esc(c.title)}</b><small>${c.scenes} ${c.scenes === 1 ? 'scene' : 'scenes'} · ${c.words.toLocaleString()} ${c.words === 1 ? 'word' : 'words'}</small>
      ${c.changed && `<small>${esc(c.changed)}</small>`}<small>${esc(c.sync)}</small>${c.id === shown.current ? '<em>Open now</em>' : ''}</span></button>
      <div class="acts"><button data-s="rename" data-id="${esc(c.id)}" aria-label="Rename ${esc(c.title)}">Rename</button><button data-s="duplicate" data-id="${esc(c.id)}" aria-label="Duplicate ${esc(c.title)}">Duplicate</button><button data-s="export" data-id="${esc(c.id)}" aria-label="Export ${esc(c.title)}">Export</button><button data-s="delete" data-id="${esc(c.id)}" aria-label="Delete ${esc(c.title)}">Delete</button></div>
    </article>`).join('')}</div>
    <footer><button class="out" data-s="new">New story</button><button class="out" data-s="file">Open a zip</button><button class="out" data-s="sample">Sample story</button></footer>`;
  const again = focus && el.querySelector(`[data-s="${focus.s}"][data-id="${focus.id}"]`);
  (again ?? el.querySelector('.card .open') ?? el.querySelector('footer button'))?.focus({ preventScroll: true });
}

// Other tabs are not affected: each tab has its own address, and so its own story.
async function act(e) {
  const b = e.target.closest('[data-s]');
  if (!b) return;
  const id = b.dataset.id, s = b.dataset.s;
  if (s === 'close') return hide();
  if (s === 'new') { hide(); return shown.newStory(); }
  if (s === 'file') { hide(); return shown.openFile(); }
  if (s === 'sample') { hide(); return shown.openSample(); }
  if (s === 'open') return id === shown.current ? hide() : shown.go(id);
  if (s === 'rename') {
    const { project } = await store.summaryOf(dbName(id));
    const title = await shown.ask({ title: 'Rename story', label: 'Story title', value: project?.title ?? '', ok: 'Rename', check: v => v.trim() ? '' : 'Give the story a name.' });
    if (title) { await shown.rename(id, title.trim()); await render({ s, id }); }
  }
  if (s === 'duplicate') { await duplicate(id); await render({ s, id }); }
  if (s === 'export') await shown.exportStory(id);
  if (s === 'delete') {
    const { project, scenes } = await store.summaryOf(dbName(id)), n = scenes.length;
    const sure = await shown.sure({ title: `Delete “${project?.title || 'Untitled story'}”?`, text: `Its ${n} ${n === 1 ? 'scene' : 'scenes'}, its pictures and sounds, its earlier versions and its sync settings are removed from this device. This can’t be undone. A copy on GitHub is not deleted.`, ok: 'Delete', danger: true });
    if (!sure) return;
    if (ids().length === 1) await shown.addSample();
    remove(id);
    if (id === shown.current) return shown.go(currentId());
    await render();
  }
}

// Set up once: the shelf is always in the page.
document.getElementById('shelf').addEventListener('click', act);
document.getElementById('shelf').addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });
