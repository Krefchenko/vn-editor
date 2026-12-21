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

export async function open() {
  const request = indexedDB.open('vn-editor', 2);
  request.onupgradeneeded = () => {
    for (const name of ['story', 'scenes', 'assets', 'sync']) if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name);
  };
  db = await all(request);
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

// Sync settings and the last synced state. Opening another story leaves these alone.
export async function getSync(key) {
  return all(db.transaction('sync').objectStore('sync').get(key));
}
export async function setSync(key, value) {
  const tx = db.transaction('sync', 'readwrite');
  if (value === undefined || value === null) tx.objectStore('sync').delete(key);
  else tx.objectStore('sync').put(value, key);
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

export async function replaceAll(story, assets, view) {
  const tx = db.transaction(['story', 'scenes', 'assets'], 'readwrite');
  for (const name of ['story', 'scenes', 'assets']) tx.objectStore(name).clear();
  tx.objectStore('story').put(story.project, 'project');
  tx.objectStore('story').put(story.library, 'library');
  tx.objectStore('story').put(view, 'view');
  for (const id in story.scenes) tx.objectStore('scenes').put(story.scenes[id], id);
  for (const [path, data] of assets) tx.objectStore('assets').put(data, path);
  await done(tx);
  saved = { project: story.project, library: story.library, scenes: { ...story.scenes } };
}
