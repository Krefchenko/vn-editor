// Keeps the story on this device, in the browser's IndexedDB. Each scene is saved
// separately, so saving stays quick however long the story gets.

let db, saved = { project: null, library: null, scenes: {} };

const done = tx => new Promise((ok, fail) => {
  tx.oncomplete = () => ok();
  tx.onerror = tx.onabort = () => fail(tx.error ?? new Error('Saving was stopped.'));
});
const all = request => new Promise((ok, fail) => {
  request.onsuccess = () => ok(request.result);
  request.onerror = () => fail(request.error);
});

// 'history' holds the records of earlier versions, 'pieces' the content they point to (see versions.js).
const STORES = ['story', 'scenes', 'assets', 'history', 'pieces'];

// Opens whatever version is there, and upgrades only if a store is missing. An upgrade waits
// for every other copy of the editor to let go, so each copy closes its connection when asked.
export async function open(blocked) {
  db = await all(indexedDB.open('vn-editor'));
  if (STORES.some(name => !db.objectStoreNames.contains(name))) {
    const version = db.version + 1;
    db.close();
    const request = indexedDB.open('vn-editor', version);
    request.onupgradeneeded = () => { for (const name of STORES) if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name); };
    request.onblocked = blocked;
    db = await all(request);
  }
  db.onversionchange = () => db.close();
  navigator.storage?.persist?.(); // asks the browser not to clear this when space is short
}

export async function load() {
  const tx = db.transaction(['story', 'scenes', 'assets']);
  const [project, library, view, list, paths, data] = await Promise.all([
    all(tx.objectStore('story').get('project')), all(tx.objectStore('story').get('library')), all(tx.objectStore('story').get('view')),
    all(tx.objectStore('scenes').getAll()), all(tx.objectStore('assets').getAllKeys()), all(tx.objectStore('assets').getAll()),
  ]);
  if (!project) return null;
  const scenes = Object.fromEntries(list.map(s => [s.id, s]));
  saved = { project, library, scenes: { ...scenes } };
  return { story: { project, library, scenes }, assets: new Map(paths.map((p, i) => [p, data[i]])), view: view ?? {} };
}

// What has changed since the last save, or null if nothing has.
export function unsaved(story) {
  const rest = { scenes: {}, gone: Object.keys(saved.scenes).filter(id => !story.scenes[id]) };
  for (const part of ['project', 'library']) if (story[part] !== saved[part]) rest[part] = story[part];
  for (const id in story.scenes) if (story.scenes[id] !== saved.scenes[id]) rest.scenes[id] = story.scenes[id];
  return rest.project || rest.library || rest.gone.length || Object.keys(rest.scenes).length ? rest : null;
}

// Writes only what changed since the last save.
export async function save(story, view) {
  const tx = db.transaction(['story', 'scenes'], 'readwrite'), base = tx.objectStore('story'), scenes = tx.objectStore('scenes');
  const next = { project: story.project, library: story.library, scenes: { ...story.scenes } };
  if (story.project !== saved.project) base.put(story.project, 'project');
  if (story.library !== saved.library) base.put(story.library, 'library');
  base.put(view, 'view');
  for (const id in story.scenes) if (story.scenes[id] !== saved.scenes[id]) scenes.put(story.scenes[id], id);
  for (const id in saved.scenes) if (!story.scenes[id]) scenes.delete(id);
  await done(tx);
  saved = next;
}

// Sync settings and the last synced state, kept beside the story. Opening another story leaves these alone.
export async function getSync(key) {
  return all(db.transaction('story').objectStore('story').get('sync:' + key));
}
export async function setSync(key, value) {
  const tx = db.transaction('story', 'readwrite');
  if (value === undefined || value === null) tx.objectStore('story').delete('sync:' + key);
  else tx.objectStore('story').put(value, 'sync:' + key);
  await done(tx);
}

export async function putAsset(path, data) {
  const tx = db.transaction('assets', 'readwrite');
  tx.objectStore('assets').put(data, path);
  await done(tx);
}

// Removes pictures and sounds nothing points to any more.
export async function prune(keep) {
  const tx = db.transaction('assets', 'readwrite'), files = tx.objectStore('assets');
  for (const path of await all(files.getAllKeys())) if (!keep.has(path)) files.delete(path);
  await done(tx);
}

// Earlier versions. Each piece (a scene, the project, the library or a picture or sound) is kept once, under its hash.
export const versionRecords = () => all(db.transaction('history').objectStore('history').getAll());
export const pieceKeys = () => all(db.transaction('pieces').objectStore('pieces').getAllKeys());
export async function readPieces(hashes) {
  const files = db.transaction('pieces').objectStore('pieces'), values = await Promise.all(hashes.map(hash => all(files.get(hash))));
  return new Map(hashes.map((hash, i) => [hash, values[i]]));
}
// One transaction, so a version is either fully there or not at all.
export async function commitVersion({ record, pieces, remove, gone }) {
  const tx = db.transaction(['history', 'pieces'], 'readwrite');
  for (const [hash, value] of pieces) tx.objectStore('pieces').put(value, hash);
  for (const hash of gone) tx.objectStore('pieces').delete(hash);
  tx.objectStore('history').put(record, record.id);
  for (const id of remove) tx.objectStore('history').delete(id);
  await done(tx);
}

export async function replaceAll(story, assets, view) {
  const tx = db.transaction(['story', 'scenes', 'assets'], 'readwrite');
  for (const name of ['scenes', 'assets']) tx.objectStore(name).clear();
  tx.objectStore('story').put(story.project, 'project');
  tx.objectStore('story').put(story.library, 'library');
  tx.objectStore('story').put(view, 'view');
  for (const id in story.scenes) tx.objectStore('scenes').put(story.scenes[id], id);
  for (const [path, data] of assets) tx.objectStore('assets').put(data, path);
  await done(tx);
  saved = { project: story.project, library: story.library, scenes: { ...story.scenes } };
}
