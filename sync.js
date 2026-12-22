// Two-way sync between the story on this device and the story folder in a GitHub repository.
// It uses GitHub's Git Data API, so everything sent goes up as one commit.
//
// Each scene, the project, the library and every picture or sound is compared with how it
// was at the last sync (the "base"). What changed on one side only is taken from that side.
// The project and library are merged field by field. When both sides changed the same thing,
// ask() lets the writer choose, and "keep both" is offered for scenes, so nothing is lost.

import { clone, sceneIds, slug, upgrade, usedFiles } from './story.js';

const enc = new TextEncoder(), dec = new TextDecoder();
export const jsonText = o => JSON.stringify(o, null, 2) + '\n';
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');

// The id git gives a file's contents, so local files can be compared with GitHub's without downloading.
export async function gitSha(bytes) {
  const head = enc.encode(`blob ${bytes.length}\0`), all = new Uint8Array(head.length + bytes.length);
  all.set(head);
  all.set(bytes, head.length);
  return hex(await crypto.subtle.digest('SHA-1', all));
}
const shaCache = new WeakMap();
const fileSha = async data => shaCache.get(data) ?? (shaCache.set(data, await gitSha(data)), shaCache.get(data));
const textSha = text => gitSha(enc.encode(text));

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const fromBase64 = s => Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0));

// Runs jobs a few at a time.
async function pool(items, size, job) {
  const out = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) { const n = next++; out[n] = await job(items[n]); }
  }));
  return out;
}

export class SyncError extends Error {}
class Moved extends Error {} // someone else pushed while this sync ran

export class GitHub {
  constructor({ repo, branch, token, api }) {
    Object.assign(this, { repo: repo.trim(), branch: branch.trim() || 'main', token: token.trim(), api: api || 'https://api.github.com' });
  }

  async call(method, path, body) {
    let reply;
    try {
      reply = await fetch(`${this.api}/repos/${this.repo}${path}`, {
        method, cache: 'no-store', body: body && JSON.stringify(body),
        headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${this.token}`, 'X-GitHub-Api-Version': '2022-11-28', ...(body && { 'Content-Type': 'application/json' }) },
      });
    } catch {
      throw new SyncError('GitHub can’t be reached. Your work is safe on this device: sync again when you’re online.');
    }
    if (reply.ok) return reply.json();
    const said = (await reply.json().catch(() => ({}))).message ?? '';
    if (method === 'PATCH' && reply.status === 422) throw new Moved();
    throw new SyncError({
      401: 'GitHub didn’t accept the token. It may have expired: make a new one and enter it in the sync settings.',
      403: /rate limit/i.test(said) ? 'GitHub asks you to wait a little before syncing again.' : 'The token isn’t allowed to change this repository. It needs “Contents: Read and write” for it.',
      404: `GitHub can’t find ${this.repo}${path.includes('/ref/') ? `, or its ${this.branch} branch` : ''}. Check the name, and that the token includes this repository.`,
      409: 'This repository is empty. Push the Godot project to it first.',
    }[reply.status] ?? `GitHub said: ${said || reply.status}`);
  }

  async check() {
    const repo = await this.call('GET', '');
    if (repo.permissions && !repo.permissions.push) throw new SyncError('The token can read this repository but not change it. It needs “Contents: Read and write”.');
    await this.call('GET', `/git/ref/heads/${encodeURIComponent(this.branch)}`);
    return repo;
  }
  head = async () => (await this.call('GET', `/git/ref/heads/${encodeURIComponent(this.branch)}`)).object.sha;
  commit = sha => this.call('GET', `/git/commits/${sha}`);
  async tree(sha) {
    const t = await this.call('GET', `/git/trees/${sha}?recursive=1`);
    if (t.truncated) throw new SyncError('This repository has too many files for the editor to read.');
    return t.tree;
  }
  blob = async sha => fromBase64((await this.call('GET', `/git/blobs/${sha}`)).content);
  putBlob = async bytes => (await this.call('POST', '/git/blobs', { content: toBase64(bytes), encoding: 'base64' })).sha;
  putTree = async (base, entries) => (await this.call('POST', '/git/trees', { base_tree: base, tree: entries })).sha;
  putCommit = async (message, tree, parent) => (await this.call('POST', '/git/commits', { message, tree, parents: [parent] })).sha;
  move = sha => this.call('PATCH', `/git/refs/heads/${encodeURIComponent(this.branch)}`, { sha, force: false });
}

// ---------- merging ----------

const stable = v => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(n => [n, x[n]])) : x);
const same = (a, b) => stable(a) === stable(b);
const isObject = v => v && typeof v === 'object' && !Array.isArray(v);
const byId = list => Array.isArray(list) && list.every(x => isObject(x) && typeof x.id === 'string');
const names = list => Array.isArray(list) && list.every(x => typeof x === 'string');

// Three-way merge of JSON. Lists of names merge as sets; lists of things with ids merge by id.
// Where both sides changed the same value, mine is kept for now and the spot is listed.
export function merge(base, mine, theirs, conflicts = [], path = []) {
  if (same(mine, theirs)) return mine;
  if (same(base, mine)) return theirs;
  if (same(base, theirs)) return mine;
  if (isObject(mine) && isObject(theirs)) {
    const b = isObject(base) ? base : {}, out = {};
    for (const k of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
      const v = merge(b[k], mine[k], theirs[k], conflicts, [...path, k]);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  if (names(mine) && names(theirs)) {
    const b = names(base) ? base : [];
    return [...mine.filter(x => theirs.includes(x) || !b.includes(x)), ...theirs.filter(x => !mine.includes(x) && !b.includes(x))];
  }
  if (byId(mine) && byId(theirs)) {
    const b = byId(base) ? base : [], find = (list, id) => list.find(x => x.id === id), out = [];
    for (const m of mine) {
      const t = find(theirs, m.id), was = find(b, m.id);
      if (!t && was) { // they removed it
        if (same(was, m)) continue;
        conflicts.push({ path: [...path, m.id], mine: m, theirs: undefined });
      }
      out.push(t ? merge(was, m, t, conflicts, [...path, m.id]) : m);
    }
    for (const t of theirs) {
      const was = find(b, t.id);
      if (!find(mine, t.id) && !was) out.push(t);
      else if (!find(mine, t.id) && !same(was, t)) conflicts.push({ path: [...path, t.id], mine: undefined, theirs: t }); // I removed what they changed
    }
    return out;
  }
  conflicts.push({ path, mine, theirs });
  return mine;
}

// Puts a value in at a path made by merge(), where list items are found by id.
export function setAt(root, path, value) {
  if (!path.length) return value;
  let at = root;
  for (let i = 0; i < path.length - 1; i++) at = Array.isArray(at) ? at.find(x => x.id === path[i]) : at[path[i]];
  const last = path.at(-1);
  if (Array.isArray(at)) {
    const n = at.findIndex(x => x.id === last);
    if (value === undefined) { if (n >= 0) at.splice(n, 1); } else if (n >= 0) at[n] = value; else at.push(value);
  } else if (value === undefined) delete at[last];
  else at[last] = value;
  return root;
}

// ---------- syncing ----------

const sceneKey = id => 'scene:' + id;

// Reads the story folder in a GitHub tree: key -> { sha, path }.
function remoteItems(tree, folder) {
  const out = {}, start = folder ? folder + '/' : '';
  for (const e of tree) {
    if (e.type !== 'blob' || !e.path.startsWith(start)) continue;
    const rel = e.path.slice(start.length);
    if (rel === 'project.json') out.project = { sha: e.sha, path: e.path };
    else if (rel === 'library.json') out.library = { sha: e.sha, path: e.path };
    else if (/^chapters\/[^/]+\/[^/]+\.json$/.test(rel)) out[sceneKey(rel.split('/').pop().slice(0, -5))] = { sha: e.sha, path: e.path };
    else if (/^(art|audio)\//.test(rel) && !/\.(import|uid)$/.test(rel)) out['file:' + rel] = { sha: e.sha, path: e.path };
  }
  return out;
}

// story: { project, library, scenes }. assets: Map of path -> bytes. base: from the last sync, or null.
// ask(question) resolves to the writer's choice; see the calls below for each kind of question.
// Returns { story, files (new or changed pictures and sounds), base, report } or null if cancelled.
export async function sync(gh, folder, story, assets, base, ask) {
  for (let tries = 0; ; tries++) {
    try { return await syncOnce(gh, folder, story, assets, base, ask); } catch (e) {
      if (!(e instanceof Moved) || tries === 2) throw e instanceof Moved ? new SyncError('GitHub kept changing while syncing. Try again in a moment.') : e;
    }
  }
}

async function syncOnce(gh, folder, story, assets, base, ask) {
  const head = await gh.head(), commit = await gh.commit(head), tree = await gh.tree(commit.tree.sha);
  const remote = remoteItems(tree, folder), report = { got: [], sent: [], both: [], notes: [] };
  const readJson = async sha => JSON.parse(dec.decode(await gh.blob(sha)));
  const fetched = {};
  const theirs = async key => fetched[key] ??= await readJson(remote[key].sha);

  // First sync from this device, or after opening another story: decide which side wins.
  let items = base?.commit ? base.items : null;
  if (!items) {
    if (remote.project) {
      const project = await theirs('project');
      const choice = await ask({ type: 'first', title: project.title, scenes: Object.keys(remote).filter(k => k.startsWith('scene:')).length });
      if (!choice) return null;
      // Downloading: act as if nothing changed here. Uploading: as if nothing changed on GitHub.
      items = {};
      if (choice === 'upload') for (const k in remote) items[k] = { sha: remote[k].sha, canon: remote[k].sha };
      else {
        for (const k in remote) items[k] = { sha: null };
        items.download = true;
      }
    } else items = {};
  }
  const downloading = !!items.download;

  // What each side looks like now, as canonical text, so that layout-only edits don't count.
  const mineText = { project: jsonText(story.project), library: jsonText(story.library) };
  for (const id of sceneIds(story)) if (story.scenes[id]) mineText[sceneKey(id)] = jsonText(story.scenes[id]);
  const mineCanon = {};
  for (const k in mineText) mineCanon[k] = await textSha(mineText[k]);
  const changedHere = k => !downloading && mineCanon[k] !== items[k]?.canon;
  const changedThere = async k => {
    if (downloading) return true;
    if (remote[k]?.sha === items[k]?.sha) return false;
    if (!remote[k] || !items[k]) return true;
    return await textSha(jsonText(await theirs(k))) !== items[k].canon;
  };
  const baseOf = async k => items[k]?.sha ? readJson(items[k].sha).catch(() => undefined) : undefined;

  // Where each part of the result came from: 'mine', 'theirs' or 'merged'. Only mine and merged are sent.
  const origin = {};
  // Project and library: merge field by field.
  const merged = {};
  for (const k of ['project', 'library']) {
    const here = story[k], there = remote[k] ? await theirs(k) : undefined;
    origin[k] = 'mine';
    if (!there) { merged[k] = clone(here); continue; }
    const [h, t] = [changedHere(k), await changedThere(k)];
    if (!t) { merged[k] = clone(here); continue; }
    origin[k] = 'theirs';
    if (!h) { merged[k] = clone(there); if (!downloading) report.got.push(k === 'project' ? 'Story settings and chapters' : 'The library'); continue; }
    origin[k] = 'merged';
    const conflicts = [];
    let value = merge(await baseOf(k), clone(here), clone(there), conflicts);
    if (conflicts.length) {
      const choice = await ask({ type: 'fields', file: k, conflicts });
      if (!choice) return null;
      if (choice === 'theirs') for (const c of conflicts) value = setAt(value, c.path, clone(c.theirs));
    }
    merged[k] = value;
    report.got.push(k === 'project' ? 'Story settings and chapters, merged with this device’s' : 'The library, merged with this device’s');
  }
  upgrade(merged);
  merged.project.chapters = merged.project.chapters ?? [];

  // Scenes: whichever side changed; both changed means asking.
  const scenes = {}, kept = [], keys = new Set([...Object.keys(mineText), ...Object.keys(remote), ...Object.keys(items)].filter(k => k.startsWith('scene:')));
  for (const k of keys) {
    const id = k.slice(6), here = downloading ? undefined : story.scenes[id], name = s => s?.title || id;
    const [h, t] = [changedHere(k), await changedThere(k)];
    const there = remote[k] ? await (t ? theirs(k) : undefined) : undefined;
    if (!t) { if (here) { scenes[id] = here; origin[k] = 'mine'; } continue; }
    if (!there && !here) continue; // removed on both sides
    if (!h || (there && here && jsonText(there) === mineText[k])) {
      if (there) scenes[id] = there;
      if (!downloading) report.got.push(there ? `Scene “${name(there)}”` : `Removed scene “${name(here ?? (await baseOf(k)))}”`);
      continue;
    }
    if (!there || !here) { // removed on one side, changed on the other: keep the changes
      scenes[id] = here ?? there;
      origin[k] = here ? 'mine' : 'theirs';
      kept.push(id);
      report.notes.push(`“${name(scenes[id])}” was deleted ${here ? 'on GitHub' : 'on this device'} but changed ${here ? 'here' : 'on GitHub'}, so it was kept.`);
      continue;
    }
    const choice = await ask({ type: 'scene', id, mine: here, theirs: there });
    if (!choice) return null;
    scenes[id] = choice === 'theirs' ? there : here;
    origin[k] = choice === 'theirs' ? 'theirs' : 'mine';
    if (choice === 'both') {
      const copy = slug(id + ' github', { ...scenes, ...story.scenes, ...Object.fromEntries([...keys].map(x => [x.slice(6), 1])) });
      scenes[copy] = { ...there, id: copy, title: `${there.title || id} (GitHub’s version)` };
      origin[sceneKey(copy)] = 'theirs';
      const chapter = merged.project.chapters.find(c => c.scenes.includes(id)) ?? merged.project.chapters[0];
      chapter.scenes.splice(chapter.scenes.indexOf(id) + 1, 0, copy);
      report.both.push(`“${name(here)}”: GitHub’s version is now the scene after it`);
    } else report.got.push(choice === 'theirs' ? `Scene “${name(there)}”, chosen over this device’s` : '');
  }
  // Merging the chapters took out scenes that one side deleted. Kept ones go back where they were.
  for (const id of kept) {
    const was = (story.scenes[id] ? story.project : await theirs('project')).chapters.find(c => c.scenes.includes(id));
    if (!was || sceneIds(merged).includes(id)) continue;
    let chapter = merged.project.chapters.find(c => c.id === was.id);
    if (!chapter) merged.project.chapters.push(chapter = { ...was, scenes: [] });
    chapter.scenes.splice(was.scenes.indexOf(id), 0, id);
  }
  // A scene is in the story when a chapter lists it and its file exists.
  for (const c of merged.project.chapters) c.scenes = c.scenes.filter((id, n, all) => scenes[id] && all.indexOf(id) === n);
  merged.project.chapters = merged.project.chapters.filter(c => c.scenes.length);
  if (!merged.project.chapters.length) throw new SyncError('After merging, the story would have no scenes, so nothing was changed.');
  if (!scenes[merged.project.start]) merged.project.start = sceneIds(merged)[0];
  merged.scenes = Object.fromEntries(sceneIds(merged).map(id => [id, scenes[id]]));

  // Pictures and sounds the merged library uses.
  const files = new Map(), wanted = [...usedFiles(merged.library)], fileShas = {};
  for (const path of wanted) {
    const k = 'file:' + path, here = downloading ? undefined : assets.get(path), mine = here && await fileSha(here);
    const there = remote[k]?.sha, was = items[k]?.sha;
    if (mine === there) { fileShas[path] = there; continue; }
    const h = mine !== was && !!here, t = there !== was && !!there;
    let take = 'mine';
    if (!here) take = there ? 'theirs' : 'none';
    else if (t && !h) take = 'theirs';
    else if (t && h) {
      const choice = await ask({ type: 'file', path, mine: here, theirs: await gh.blob(there) });
      if (!choice) return null;
      take = choice;
    }
    if (take === 'theirs') {
      files.set(path, await gh.blob(there));
      fileShas[path] = there;
      if (!downloading) report.got.push(`File ${path.split('/').pop()}`);
    } else if (take === 'mine') fileShas[path] = mine;
  }

  // Send what GitHub doesn't have yet.
  const at = rel => (folder ? folder + '/' : '') + rel, want = new Map(), sceneFiles = new Set();
  want.set('project', [at('project.json'), enc.encode(jsonText(merged.project))]);
  want.set('library', [at('library.json'), enc.encode(jsonText(merged.library))]);
  for (const c of merged.project.chapters) for (const id of c.scenes) {
    want.set(sceneKey(id), [at(`chapters/${c.id}/${id}.json`), enc.encode(jsonText(merged.scenes[id]))]);
    sceneFiles.add(at(`chapters/${c.id}/${id}.json`));
  }
  const entries = [], uploads = [], newItems = {};
  for (const [k, [path, bytes]] of want) {
    const sha = await gitSha(bytes);
    newItems[k] = { sha, canon: sha };
    if (tree.some(e => e.path === path && e.sha === sha)) continue;
    uploads.push([path, bytes]);
    if (!downloading && origin[k] !== 'theirs') {
      report.sent.push(k === 'project' ? 'Story settings and chapters' : k === 'library' ? 'The library' : `Scene “${merged.scenes[k.slice(6)].title || k.slice(6)}”`);
    }
  }
  for (const path of wanted) {
    newItems['file:' + path] = { sha: fileShas[path] };
    if (fileShas[path] && fileShas[path] !== remote['file:' + path]?.sha && assets.has(path)) {
      uploads.push([at(path), assets.get(path)]);
      report.sent.push(`File ${path.split('/').pop()}`);
    }
  }
  // Scene files that moved or went away. Pictures and sounds are never deleted from GitHub.
  for (const e of tree) {
    const rel = folder && e.path.startsWith(folder + '/') ? e.path.slice(folder.length + 1) : e.path;
    if (e.type === 'blob' && /^chapters\/[^/]+\/[^/]+\.json$/.test(rel) && (!folder || e.path.startsWith(folder + '/')) && !sceneFiles.has(e.path)) {
      entries.push({ path: e.path, mode: '100644', type: 'blob', sha: null });
      if (!sceneIds(merged).includes(rel.split('/').pop().slice(0, -5))) report.sent.push(`Removed ${rel}`);
    }
  }
  let newHead = head;
  const shas = await pool(uploads, 4, ([, bytes]) => gh.putBlob(bytes));
  uploads.forEach(([path], n) => entries.push({ path, mode: '100644', type: 'blob', sha: shas[n] }));
  if (entries.length) {
    const what = report.sent.filter(Boolean);
    const message = what.length ? `Story edits from the editor: ${what.length} ${what.length === 1 ? 'change' : 'changes'}\n\n${what.join('\n')}` : 'Story edits from the editor';
    newHead = await gh.putCommit(message, await gh.putTree(commit.tree.sha, entries), head);
    await gh.move(newHead);
  }
  report.got = report.got.filter(Boolean);
  if (downloading) report.got.unshift(`GitHub’s story, “${merged.project.title}”, with ${sceneIds(merged).length} scenes`);
  return { story: merged, files, base: { commit: newHead, items: newItems }, report };
}

