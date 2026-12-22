// An in-memory GitHub for the sync tests. It implements only the endpoints that GitHub in sync.js
// calls, with the same shapes and the same refusals (a push that is not a fast-forward answers 422).
// Install it with globalThis.fetch = fake.fetch, or fake.install(), which gives back a restore function.
import { createHash } from 'node:crypto';

const sha1 = (...parts) => {
  const h = createHash('sha1');
  for (const p of parts) h.update(p);
  return h.digest('hex');
};
export const blobSha = bytes => sha1(`blob ${bytes.length}\0`, bytes);

export function fakeGitHub({ repo = 'writer/story', branch = 'main', token = 'good-token' } = {}) {
  const blobs = new Map(), trees = new Map(), commits = new Map();
  let head = null, counter = 0, fail = 0, beforeMove = null;
  const gh = { repo, branch, token, offline: false, readOnly: false, requests: [], install, fetch: handle };

  const newSha = () => sha1(`object ${++counter}`);
  const storeBlob = bytes => { const sha = blobSha(bytes); blobs.set(sha, bytes); return sha; };
  const storeTree = entries => { const sha = newSha(); trees.set(sha, new Map(entries)); return sha; };
  const storeCommit = (entries, message, parent) => {
    const sha = newSha();
    commits.set(sha, { sha, message, tree: { sha: storeTree(entries) }, parents: parent ? [parent] : [] });
    return sha;
  };
  // Adds, replaces or (with null) removes files on top of the current head, as someone else's push would.
  const pushFiles = (changes, message = 'Someone else pushed') => {
    const base = head ? new Map(trees.get(commits.get(head).tree.sha)) : new Map();
    for (const [path, bytes] of Object.entries(changes)) {
      if (bytes === null) base.delete(path);
      else base.set(path, storeBlob(typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes));
    }
    head = storeCommit([...base], message, head);
    return head;
  };

  // The files at the head of the branch, as path -> bytes.
  gh.files = () => {
    if (!head) return new Map();
    return new Map([...trees.get(commits.get(head).tree.sha)].map(([path, sha]) => [path, blobs.get(sha)]));
  };
  gh.head = () => head;
  gh.message = () => commits.get(head).message;
  gh.commitCount = () => commits.size;
  gh.blobCount = () => blobs.size;
  // Makes the repository hold these files, as its first commit (or one more commit if it has some).
  gh.seed = (files, message = 'Seed') => {
    const changes = Object.fromEntries(files);
    if (head) return pushFiles(changes, message);
    head = storeCommit([...new Map([...files].map(([p, b]) => [p, storeBlob(b)]))], message, null);
    return head;
  };
  gh.push = (changes, message) => pushFiles(changes, message);
  // The next PATCH runs `fn` first, which is someone else pushing, so the sync's move is refused.
  gh.pushBeforeNextMove = fn => { beforeMove = fn; };
  // The next PATCH answers 422 without anything else happening.
  gh.refuseNextMove = (n = 1) => { fail = n; };
  gh.install = install;

  function install() {
    const original = globalThis.fetch;
    globalThis.fetch = handle;
    return () => { globalThis.fetch = original; };
  }

  const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  async function handle(url, init = {}) {
    if (gh.offline) throw new TypeError('fetch failed');
    const method = init.method ?? 'GET', u = new URL(url), prefix = `/repos/${repo}`;
    gh.requests.push(`${method} ${u.pathname}${u.search}`);
    if ((init.headers?.Authorization ?? '') !== `Bearer ${gh.token}`) return reply(401, { message: 'Bad credentials' });
    if (!u.pathname.startsWith(prefix)) return reply(404, { message: 'Not Found' });
    const path = u.pathname.slice(prefix.length), body = init.body ? JSON.parse(init.body) : undefined;
    const isWrite = method !== 'GET';
    if (isWrite && gh.readOnly) return reply(403, { message: 'Resource not accessible by personal access token' });

    if (method === 'GET' && path === '') return reply(200, { full_name: repo, permissions: { push: !gh.readOnly, pull: true } });
    if (method === 'GET' && path === `/git/ref/heads/${encodeURIComponent(branch)}`) {
      if (!head) return reply(409, { message: 'Git Repository is empty.' });
      return reply(200, { ref: `refs/heads/${branch}`, object: { sha: head } });
    }
    if (method === 'GET' && path.startsWith('/git/commits/')) {
      const c = commits.get(path.slice('/git/commits/'.length));
      return c ? reply(200, { sha: c.sha, tree: { sha: c.tree.sha } }) : reply(404, { message: 'Not Found' });
    }
    if (method === 'GET' && path.startsWith('/git/trees/')) {
      const t = trees.get(path.slice('/git/trees/'.length).split('?')[0]);
      if (!t) return reply(404, { message: 'Not Found' });
      return reply(200, { truncated: false, tree: [...t].map(([p, sha]) => ({ path: p, mode: '100644', type: 'blob', sha })) });
    }
    if (method === 'GET' && path.startsWith('/git/blobs/')) {
      const bytes = blobs.get(path.slice('/git/blobs/'.length));
      return bytes ? reply(200, { content: Buffer.from(bytes).toString('base64'), encoding: 'base64' }) : reply(404, { message: 'Not Found' });
    }
    if (method === 'POST' && path === '/git/blobs') {
      return reply(201, { sha: storeBlob(Uint8Array.from(Buffer.from(body.content, 'base64'))) });
    }
    if (method === 'POST' && path === '/git/trees') {
      const base = body.base_tree ? trees.get(body.base_tree) : null;
      if (body.base_tree && !base) return reply(422, { message: 'tree not found' });
      const entries = new Map(base ?? []);
      for (const e of body.tree) {
        if (e.sha === null) entries.delete(e.path);
        else if (!blobs.has(e.sha)) return reply(422, { message: `No blob ${e.sha}` });
        else entries.set(e.path, e.sha);
      }
      const sha = newSha();
      trees.set(sha, entries);
      return reply(201, { sha });
    }
    if (method === 'POST' && path === '/git/commits') {
      if (!trees.has(body.tree)) return reply(422, { message: 'tree not found' });
      const sha = newSha();
      commits.set(sha, { sha, message: body.message, tree: { sha: body.tree }, parents: body.parents });
      return reply(201, { sha });
    }
    if (method === 'PATCH' && path === `/git/refs/heads/${encodeURIComponent(branch)}`) {
      if (fail > 0) { fail--; return reply(422, { message: 'Update is not a fast forward' }); }
      if (beforeMove) { const fn = beforeMove; beforeMove = null; fn(); }
      const c = commits.get(body.sha);
      if (!c) return reply(422, { message: 'Object does not exist' });
      if (!body.force && c.parents[0] !== head) return reply(422, { message: 'Update is not a fast forward' });
      head = body.sha;
      return reply(200, { ref: `refs/heads/${branch}`, object: { sha: head } });
    }
    return reply(404, { message: 'Not Found' });
  }

  return gh;
}
