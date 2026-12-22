// Browser tests for the shelf of stories: switching, adding, duplicating, deleting, and the upgrade of a
// database kept by the editor before there was a shelf. Playwright is found as in app.test.mjs.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.zip': 'application/zip', '.webmanifest': 'application/manifest+json' };

function loadChromium() {
  const from = [process.env.PLAYWRIGHT && createRequire(path.resolve(process.env.PLAYWRIGHT) + '/'), createRequire(import.meta.url)].filter(Boolean);
  for (const req of from) {
    try { return req('playwright').chromium; } catch { /* try the next place */ }
  }
  return null;
}
const chromium = loadChromium();
const skip = chromium ? false : 'Playwright was not found. Set PLAYWRIGHT to the folder that holds it, for example PLAYWRIGHT=/opt/npm-tools/node_modules';
const browserTest = (name, fn) => test(name, { skip }, fn);

let browser, server, url;
before(async () => {
  if (skip) return;
  server = http.createServer((req, res) => {
    const name = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(root, name === '/' ? 'index.html' : name);
    if (!TYPES[path.extname(file)] || path.dirname(file).indexOf(root) !== 0 || !fs.existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)], 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  server?.close();
});

// A fresh editor with the sample story, in its own browser context so nothing carries over.
async function open({ width = 1180, height = 820, dark = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: dark ? 'dark' : 'light' });
  await context.addInitScript(() => localStorage.setItem('vn-welcomed', '1'));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('dialog', d => { errors.push(`The browser’s own ${d.type()} window appeared`); d.dismiss(); });
  await page.goto(url);
  await page.waitForSelector('.step');
  return { page, errors, close: () => context.close() };
}

const titleOf = page => page.locator('#story').inputValue();
const currentScene = page => page.locator('#scenes .sc[aria-current="true"]').innerText();
const wait = (page, ms) => page.waitForTimeout(ms);
// A card by its title, through its Rename button’s label, so “Riverside Summer” does not match the copy.
const card = (page, title) => page.locator('#shelf .card').filter({ has: page.locator(`button[aria-label="Rename ${title}"]`) });
const cardCount = page => page.locator('#shelf .card').count();

async function openShelf(page) {
  // Up to 1000 px wide the sidebar is a drawer, so the shelf button needs the drawer opened first.
  if (!(await page.locator('#side').isVisible())) await page.click('#menu');
  await page.click('button[data-a="shelf"]');
  await page.waitForSelector('#shelf:not([hidden]) .card');
}
async function closeShelf(page) {
  await page.click('#shelf button[data-s="close"]');
  await page.waitForSelector('#shelf', { state: 'hidden' });
}
// Opens a story from the shelf. Opening reloads the editor, so this waits for the new page.
async function openCard(page, title) {
  await openShelf(page);
  const loaded = page.waitForEvent('load');
  await card(page, title).locator('button.open').click();
  await loaded;
  await page.waitForSelector('.step');
}
async function duplicate(page, title) {
  await openShelf(page);
  const before = await cardCount(page);
  await card(page, title).locator('button[data-s="duplicate"]').click();
  await page.waitForFunction(n => document.querySelectorAll('#shelf .card').length === n + 1, before);
  await closeShelf(page);
}
// Every database this browser context holds, by name.
const databases = page => page.evaluate(async () => (await indexedDB.databases()).map(d => d.name).sort());
// How many earlier versions a story’s database holds.
const versionsIn = (page, name) => page.evaluate(name => new Promise((ok, no) => {
  const r = indexedDB.open(name);
  r.onerror = () => no(r.error);
  r.onsuccess = () => { const db = r.result, q = db.transaction('history').objectStore('history').count(); q.onsuccess = () => { db.close(); ok(q.result); }; };
}), name);
// Settles the save after an edit, so the next step does not race it.
const settle = page => wait(page, 600);

// ---------- upgrade ----------

browserTest('a story kept before the shelf becomes the first story, with its sync settings and versions', async () => {
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 } });
  const setup = await context.newPage();
  await setup.goto(url + 'story.js');
  // The database as the editor before the shelf left it: version 3, five stores, and a sync setting
  // and an earlier version kept beside it.
  await setup.evaluate(async () => {
    const { fromZip } = await import('/story.js');
    const { story, assets } = await fromZip(new Uint8Array(await (await fetch('/sample-story.zip')).arrayBuffer()));
    const first = story.project.start;
    story.project.title = 'Old story';
    const req = indexedDB.open('vn-editor', 3);
    req.onupgradeneeded = () => { for (const name of ['story', 'scenes', 'assets', 'history', 'pieces']) req.result.createObjectStore(name); };
    const db = await new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error); });
    const tx = db.transaction(['story', 'scenes', 'assets', 'history', 'pieces'], 'readwrite');
    const story_ = tx.objectStore('story');
    story_.put(story.project, 'project');
    story_.put(story.library, 'library');
    story_.put({ cur: first, sel: 0, sub: 0, writing: 'cards', unexported: false, unsynced: true }, 'view');
    story_.put({ repo: 'me/old-story', branch: 'main', folder: 'story', token: 'not-a-real-token' }, 'sync:conf');
    story_.put(1000, 'sync:last');
    for (const id in story.scenes) tx.objectStore('scenes').put(story.scenes[id], id);
    for (const [path, data] of assets) tx.objectStore('assets').put(data, path);
    const hashes = Object.fromEntries(Object.keys(story.scenes).map(id => [id, 'scene:' + id]));
    tx.objectStore('pieces').put(story.project, 'project:1');
    tx.objectStore('pieces').put(story.library, 'library:1');
    for (const id in story.scenes) tx.objectStore('pieces').put(story.scenes[id], hashes[id]);
    tx.objectStore('history').put({ id: 'vold1', at: Date.now() - 3600e3, name: 'Before the rewrite', title: 'Old story', words: 1, project: 'project:1', library: 'library:1', scenes: hashes, titles: {}, files: {} }, 'vold1');
    await new Promise((ok, no) => { tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
    db.close();
    localStorage.setItem('vn-welcomed', '1');
  });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(url);
  await page.waitForSelector('.step');
  await wait(page, 800);
  assert.equal(await titleOf(page), 'Old story', 'the title is kept');
  await openShelf(page);
  assert.equal(await cardCount(page), 1, 'the one story is on the shelf');
  assert.match(await card(page, 'Old story').innerText(), /Changes not on GitHub yet/, 'its sync settings are still there');
  await closeShelf(page);
  await page.click('button[data-a="storyMenu"]');
  await page.click('#pop button[data-pick="versions"]');
  await page.waitForSelector('#dlg[open] .hist');
  assert.match(await page.locator('#dlg').innerText(), /Before the rewrite/, 'the earlier version is kept');
  await page.click('#dlg [data-dlg=""]');
  assert.deepEqual(await databases(page), ['vn-editor'], 'nothing was copied: the story is still in its own database');
  assert.deepEqual(errors, []);
  await context.close();
});

// ---------- switching ----------

browserTest('switching back and forth keeps each story’s scene, with a quick edit before each switch', async () => {
  const { page, errors, close } = await open();
  try {
    await page.locator('#scenes .sc').nth(2).click();
    const scene = await currentScene(page);
    await page.fill('#story', 'Alpha');
    await openShelf(page);
    const loaded = page.waitForEvent('load');
    await page.click('#shelf button[data-s="sample"]');
    await loaded;
    await page.waitForSelector('.step');
    assert.equal(await titleOf(page), 'Riverside Summer', 'the sample is a second story and is open');
    await page.fill('#story', 'Beta');
    await openCard(page, 'Alpha');
    assert.equal(await titleOf(page), 'Alpha', 'the quick edit before the switch was kept');
    assert.equal(await currentScene(page), scene, 'the scene open in Alpha is the one it was');
    await openCard(page, 'Beta');
    assert.equal(await titleOf(page), 'Beta', 'the quick edit in the second story was kept');
    await page.goto(url);
    await page.waitForSelector('.step');
    assert.equal(await titleOf(page), 'Beta', 'the story opened last is the one that opens at start-up');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

browserTest('two tabs with different stories never show each other’s story', async () => {
  const { page, errors, close } = await open();
  try {
    await openShelf(page);
    await page.click('#shelf button[data-s="sample"]');
    await page.waitForSelector('.step');
    await wait(page, 300);
    await page.fill('#story', 'Beta');
    await settle(page);
    const other = await page.context().newPage();
    await other.goto(url + '#story=first');
    await other.waitForSelector('.step');
    assert.equal(await titleOf(other), 'Riverside Summer', 'the other tab opens the first story');
    await other.fill('#story', 'Alpha');
    await settle(other);
    await page.reload();
    await page.waitForSelector('.step');
    await other.reload();
    await other.waitForSelector('.step');
    assert.equal(await titleOf(page), 'Beta', 'the first tab still shows its own story');
    assert.equal(await titleOf(other), 'Alpha');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

// ---------- adding, duplicating and deleting ----------

browserTest('duplicate, then edit the copy: the original stays as it was', async () => {
  const { page, errors, close } = await open();
  try {
    await duplicate(page, 'Riverside Summer');
    assert.equal(await cardCount(page), 2);
    await openCard(page, 'Copy of Riverside Summer');
    assert.equal(await titleOf(page), 'Copy of Riverside Summer');
    await page.fill('#story', 'Copy edited');
    await settle(page);
    await openCard(page, 'Riverside Summer');
    assert.equal(await titleOf(page), 'Riverside Summer', 'the original was not changed');
    await openShelf(page);
    assert.ok(await card(page, 'Copy edited').count() === 1, 'the copy has the edit');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

browserTest('delete a story that is not open: it asks first, names the story, and goes', async () => {
  const { page, errors, close } = await open();
  try {
    await duplicate(page, 'Riverside Summer');
    const before = (await databases(page)).length;
    await openShelf(page);
    await card(page, 'Copy of Riverside Summer').locator('button[data-s="delete"]').click();
    const dialog = page.locator('#dlg');
    await dialog.waitFor();
    assert.match(await dialog.innerText(), /Delete “Copy of Riverside Summer”\?/, 'the question names the story');
    assert.match(await dialog.innerText(), /can’t be undone/, 'it says what is lost');
    await page.click('#dlg button.danger');
    await page.waitForFunction(() => !document.querySelector('#dlg').open);
    await page.waitForFunction(() => document.querySelectorAll('#shelf .card').length === 1);
    assert.equal(await cardCount(page), 1, 'the card is gone');
    await closeShelf(page);
    await page.reload();
    await page.waitForSelector('.step');
    await openShelf(page);
    assert.equal(await cardCount(page), 1, 'still gone after a reload');
    assert.equal((await databases(page)).length, before - 1, 'its database is deleted');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

browserTest('delete the story that is open: the editor moves to another story', async () => {
  const { page, errors, close } = await open();
  try {
    await duplicate(page, 'Riverside Summer');
    await openShelf(page);
    await card(page, 'Riverside Summer').locator('button[data-s="delete"]').click();
    await page.locator('#dlg button.danger').click();
    await page.waitForEvent('load');
    await page.waitForSelector('.step');
    assert.equal(await titleOf(page), 'Copy of Riverside Summer', 'the other story is open now');
    assert.deepEqual(await databases(page), ['vn-story-' + (await page.evaluate(() => location.hash.slice('#story='.length)))], 'only the remaining story is kept');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

browserTest('each story keeps its own sync settings and earlier versions', async () => {
  const { page, errors, close } = await open();
  try {
    await page.evaluate(() => new Promise((ok, no) => {
      const r = indexedDB.open('vn-editor');
      r.onsuccess = () => { const db = r.result, tx = db.transaction('story', 'readwrite'); tx.objectStore('story').put({ repo: 'me/first', branch: 'main', folder: 'story', token: 'not-real' }, 'sync:conf'); tx.oncomplete = () => { db.close(); ok(); }; tx.onerror = () => no(tx.error); };
    }));
    await page.reload();
    await page.waitForSelector('.step');
    await duplicate(page, 'Riverside Summer');
    await openShelf(page);
    assert.match(await card(page, 'Riverside Summer').innerText(), /GitHub/, 'the first story still has its sync');
    assert.match(await card(page, 'Copy of Riverside Summer').innerText(), /Not on GitHub/, 'the copy does not inherit sync');
    await closeShelf(page);
    const firstVersions = await versionsIn(page, 'vn-editor');
    await openCard(page, 'Copy of Riverside Summer');
    await page.fill('#story', 'Only the copy changes');
    await settle(page);
    await page.fill('#story', 'Only the copy changes again');
    await settle(page);
    const copyName = await page.evaluate(() => 'vn-story-' + location.hash.slice('#story='.length));
    assert.ok(await versionsIn(page, copyName) > firstVersions, 'the copy has its own new versions');
    assert.equal(await versionsIn(page, 'vn-editor'), firstVersions, 'the first story’s versions are unchanged');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

// ---------- the shelf screenshots ----------

const SHOTS = process.env.SHELF_SHOTS || path.join(os.tmpdir(), 'shelf-shots');
for (const count of [1, 3, 12]) {
  browserTest(`the shelf with ${count} ${count === 1 ? 'story' : 'stories'} at each size, light and dark`, async () => {
    fs.mkdirSync(SHOTS, { recursive: true });
    const { page, errors, close } = await open();
    try {
      for (let n = 1; n < count; n++) await duplicate(page, 'Riverside Summer');
      for (const [width, height] of [[1180, 820], [820, 1180], [390, 800]]) {
        await page.setViewportSize({ width, height });
        for (const scheme of ['light', 'dark']) {
          await page.emulateMedia({ colorScheme: scheme });
          await openShelf(page);
          assert.equal(await cardCount(page), count);
          await page.screenshot({ path: path.join(SHOTS, `shelf-${count}-${width}x${height}-${scheme}.png`) });
          await closeShelf(page);
        }
      }
      assert.deepEqual(errors, []);
    } finally { await close(); }
  });
}
