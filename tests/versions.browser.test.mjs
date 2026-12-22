// Browser checks for earlier versions, with one story open per tab. Playwright is found as in app.test.mjs.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(os.tmpdir(), 'versions-browser');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.zip': 'application/zip', '.webmanifest': 'application/manifest+json' };
const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

function loadChromium() {
  const from = [process.env.PLAYWRIGHT && createRequire(path.resolve(process.env.PLAYWRIGHT) + '/'), createRequire(import.meta.url)].filter(Boolean);
  for (const req of from) {
    try { return req('playwright').chromium; } catch { /* try the next place */ }
  }
  return null;
}
const chromium = loadChromium();
const skip = chromium ? false : 'Playwright was not found. Set PLAYWRIGHT to the folder that holds it, for example PLAYWRIGHT=/opt/npm-tools/node_modules';
const browserTest = (name, fn) => test(name, { skip, timeout: 240000 }, fn);

let browser, server, url;
before(async () => {
  if (skip) return;
  server = http.createServer((req, res) => {
    const file = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/$/, '/index.html'));
    if (!TYPES[path.extname(file)] || path.dirname(file).indexOf(root) !== 0 || !fs.existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)], 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  url = `http://127.0.0.1:${server.address().port}/`;
  browser = await chromium.launch();
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, 'pixel.png'), Buffer.from(PIXEL, 'base64'));
});
after(async () => {
  await browser?.close();
  server?.close();
});

const check = (name, ok, detail = '') => assert.ok(ok, detail ? `${name} (${detail})` : name);
const settle = page => page.waitForTimeout(700);

async function newPage({ width = 1180, height = 820, dark = false, minutes } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: dark ? 'dark' : 'light' });
  await ctx.addInitScript(() => localStorage.setItem('vn-welcomed', '1'));
  if (minutes !== undefined) await ctx.addInitScript(m => localStorage.setItem('vn-version-minutes', m), String(minutes));
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  page.on('dialog', d => { errors.push(`unexpected ${d.type()}: ${d.message()}`); d.dismiss(); });
  await page.goto(url);
  await page.waitForSelector('.step');
  await page.waitForTimeout(600); // the start-up version is written in the background
  return { page, ctx, errors };
}
async function withPage(options, run) {
  const { page, ctx, errors } = await newPage(options);
  try { await run(page, errors); } finally { await ctx.close(); }
}

// The database of the story open in this tab: the first story keeps its old name.
const dbName = page => page.evaluate(() => { const id = location.hash.slice('#story='.length); return id === 'first' ? 'vn-editor' : 'vn-story-' + id; });
const records = async page => {
  const name = await dbName(page);
  return page.evaluate(name => new Promise((ok, no) => {
    const r = indexedDB.open(name);
    r.onerror = () => no(r.error);
    r.onsuccess = () => { const db = r.result, q = db.transaction('history').objectStore('history').getAll(); q.onsuccess = () => { db.close(); ok(q.result.sort((a, b) => b.at - a.at)); }; };
  }), name);
};
const countOf = async page => (await records(page)).length;

async function openList(page) {
  await page.click('button.dots[data-a="storyMenu"]');
  await page.click('#pop button[data-pick="versions"]');
  await page.waitForSelector('#dlg[open] .hist');
}
const rowTexts = page => page.$$eval('#dlg .ver', els => els.map(e => e.innerText));
const row = (page, text) => page.locator('#dlg .ver', { hasText: text });
async function confirmBack(page) {
  await page.locator('#dlg button.pri').click();
  await page.waitForFunction(() => !document.querySelector('#dlg').open);
  await page.waitForSelector('.step');
}
async function imageHash(locator) {
  return locator.evaluate(async img => {
    const d = await crypto.subtle.digest('SHA-256', await (await fetch(img.src)).arrayBuffer());
    return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
  });
}
async function openShelf(page) {
  if (!(await page.locator('#side').isVisible())) await page.click('#menu');
  await page.click('button[data-a="shelf"]');
  await page.waitForSelector('#shelf:not([hidden]) .card');
}
const cardCount = page => page.locator('#shelf .card').count();
async function openCard(page, title) {
  await openShelf(page);
  await Promise.all([page.waitForEvent('load'), page.locator('#shelf .card').filter({ has: page.locator(`button[aria-label="Rename ${title}"]`) }).locator('button.open').click()]);
  await page.waitForSelector('.step');
}

// ---------- flow: edit, reload, go back, bring back one scene, picture, another story, 60 versions at most ----------
browserTest('the flow: edits, reload, going back, bringing back one scene, a picture, a second story and the 60-version limit', () => withPage({ minutes: 0 }, async (page, errors) => {
  check('start-up keeps the first version', await countOf(page) === 1);
  await page.fill('#story', 'Draft title'); await settle(page);
  check('a change makes a version', await countOf(page) === 2);
  await page.click('button.sc:has-text("Pancakes first")');
  await page.fill('#title', 'Pancakes edited'); await settle(page);
  await page.click('button.sc:has-text("Café, morning")');
  await page.fill('#title', 'Café edited'); await settle(page);
  const before = await countOf(page);
  check('three changes make three versions', before === 4, `${before} versions`);

  await page.reload(); await page.waitForSelector('.step');
  check('reload keeps the story', await page.inputValue('#story') === 'Draft title' && await page.locator('button.sc:has-text("Pancakes edited")').count() === 1);
  check('reload with no change makes no version', await countOf(page) === before);

  await openList(page);
  const texts = await rowTexts(page);
  check('the list says what changed', texts[0].includes('1 scene changed: Café edited') && texts[1].includes('1 scene changed: Pancakes edited') && texts[2].includes('Story settings changed'), texts[0].split('\n').slice(-2).join(' | '));
  await row(page, 'The first version.').getByRole('button', { name: 'Go back to this version' }).click();
  await confirmBack(page);
  check('going back brings the old title and scene names', await page.inputValue('#story') === 'Riverside Summer' && await page.locator('button.sc:has-text("Pancakes first")').count() === 1);
  check('the present is not kept twice', await countOf(page) === before, 'it is already the latest version');

  await openList(page);
  await row(page, 'Café edited').getByRole('button', { name: 'Go back to this version' }).click();
  await confirmBack(page);
  check('going back again returns to the latest state', await page.inputValue('#story') === 'Draft title' && await page.locator('button.sc:has-text("Café edited")').count() === 1);

  await openList(page);
  await row(page, 'The first version.').getByRole('button', { name: 'Bring back one scene' }).click();
  await page.locator('#dlg .pick-scene', { hasText: 'Pancakes first' }).click();
  await page.waitForFunction(() => !document.querySelector('#dlg').open);
  await page.waitForSelector('.step');
  check('bring back one scene restores only that scene', await page.locator('button.sc:has-text("Pancakes first")').count() === 1 && await page.locator('button.sc:has-text("Café edited")').count() === 1 && await page.inputValue('#story') === 'Draft title');
  await page.click('#undo'); await page.waitForSelector('.step');
  check('one undo takes the scene back', await page.locator('button.sc:has-text("Pancakes edited")').count() === 1);

  await page.click('#views button:has-text("Library")');
  await page.click('button[data-tab="backgrounds"]');
  const tile = page.locator('.tile[data-kind="backgrounds"]').first();
  const original = await imageHash(tile.locator('img'));
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), tile.locator('button[data-a="replace"]').click()]);
  await chooser.setFiles(path.join(OUT, 'pixel.png'));
  await settle(page);
  check('the picture is replaced', await imageHash(tile.locator('img')) !== original);
  await openList(page);
  const replacedRow = (await rowTexts(page)).findIndex(t => t.includes('Pictures or sounds changed'));
  check('the list says a picture changed', replacedRow === 0, `row ${replacedRow}`);
  await page.locator('#dlg .ver').nth(replacedRow + 1).getByRole('button', { name: 'Go back to this version' }).click();
  await confirmBack(page);
  await page.click('#views button:has-text("Library")');
  await page.click('button[data-tab="backgrounds"]');
  check('a replaced picture comes back', await imageHash(page.locator('.tile[data-kind="backgrounds"]').first().locator('img')) === original);

  // Opening the sample adds a second story. This one is kept, with its own versions.
  await page.fill('#story', 'Mine'); await settle(page);
  await openShelf(page);
  await Promise.all([page.waitForEvent('load'), page.click('#shelf button[data-s="sample"]')]);
  await page.waitForSelector('.step');
  check('opening the sample keeps this story', await page.inputValue('#story') === 'Riverside Summer');
  await openShelf(page);
  check('both stories are on the shelf', await cardCount(page) === 2);
  await page.click('#shelf button[data-s="close"]');
  await openCard(page, 'Mine');
  check('the story from before the sample is still there', await page.inputValue('#story') === 'Mine');
  await openList(page);
  check('its versions are kept apart from the sample’s', (await rowTexts(page)).some(t => t.includes('Mine')));
  await page.getByRole('button', { name: 'Close' }).click();

  for (let i = 0; i < 62; i++) { await page.fill('#story', `Title ${i}`); await page.waitForTimeout(500); }
  await page.waitForTimeout(500);
  const total = await countOf(page);
  check('62 changes keep at most 60 versions', total === 60, `${total} versions`);
  await openList(page);
  await page.getByRole('button', { name: 'Name this version' }).click();
  await page.fill('#vname', 'Named one');
  await page.getByRole('button', { name: 'Save the name' }).click();
  await page.waitForSelector('#dlg .hist');
  const named = (await records(page)).filter(v => v.name === 'Named one');
  check('a named version is kept and the total stays at 60', named.length === 1 && await countOf(page) === 60, `${await countOf(page)} versions`);
  check('no page errors', errors.length === 0, errors.join(' | '));
}));

// ---------- start-up: no version without a change, one when the interval has passed ----------
browserTest('start-up makes a version only after a change and once the interval has passed', () => withPage({}, async (page, errors) => {
  check('first start makes one version', await countOf(page) === 1);
  await page.reload(); await page.waitForSelector('.step');
  check('reload with no change makes none', await countOf(page) === 1);
  await page.fill('#story', 'Changed'); await settle(page);
  check('a change within 15 minutes makes none yet', await countOf(page) === 1);
  await page.reload(); await page.waitForSelector('.step');
  check('start-up after a change makes a version', await countOf(page) === 2);
  check('no page errors', errors.length === 0, errors.join(' | '));
}));

// ---------- perf: a 60-scene story with 40 versions, and typing ----------
// A 60-scene story, built from the sample, written as a zip the editor can open.
async function bigStoryZip() {
  const { fromZip, toZip } = await import('../story.js');
  const { story, assets } = await fromZip(new Uint8Array(fs.readFileSync(path.join(root, 'sample-story.zip'))));
  const base = Object.values(story.scenes)[0], ids = Array.from({ length: 60 }, (_, n) => `bulk_${String(n).padStart(2, '0')}`);
  story.scenes = Object.fromEntries(ids.map((id, n) => [id, { ...structuredClone(base), id, title: `Scene ${n + 1}` }]));
  story.project.start = ids[0];
  story.project.chapters = [{ id: 'ch01', name: 'One', scenes: ids }];
  fs.writeFileSync(path.join(OUT, 'big-story.zip'), toZip(story, assets));
  return path.join(OUT, 'big-story.zip');
}
// Types in short bursts with pauses, so that a version is made between them. Returns the long tasks.
async function typeWithPauses(page) {
  await page.evaluate(() => { window.__long = []; new PerformanceObserver(l => l.getEntries().forEach(e => window.__long.push(e.duration))).observe({ entryTypes: ['longtask'] }); });
  const box = page.locator('#list textarea:not([data-a="notes"])').first();
  await box.click();
  for (let i = 0; i < 8; i++) { await page.keyboard.type('The lamp flickers while the rain keeps falling outside. ', { delay: 30 }); await page.waitForTimeout(350); }
  await page.waitForTimeout(500);
  return page.evaluate(() => window.__long);
}
// Opening a zip adds a story and reloads the tab into it.
async function loadBig(page) {
  await Promise.all([page.waitForEvent('load'), page.setInputFiles('#file', await bigStoryZip())]);
  await page.waitForSelector('.step');
  await page.waitForFunction(() => document.querySelectorAll('button.sc').length === 60);
  await page.waitForTimeout(500);
}
browserTest('a 60-scene story keeps typing free of long stalls while versions are made', () => withPage({ minutes: 0 }, async (typing, errors) => {
  await loadBig(typing);
  for (let i = 0; i < 40; i++) { await typing.locator('button.sc').nth(i % 60).click(); await typing.fill('#title', `Scene ${i % 60 + 1}, edit ${i}`); await settle(typing); }
  const versions = await countOf(typing);
  check('60 scenes with 40 edits make 40 versions', versions >= 40, `${versions} versions`);
  const long = await typeWithPauses(typing);
  const worst = long.length ? Math.max(...long) : 0;
  check('typing while versions are made has no stall over 100 ms', worst < 100, `${long.length} long tasks, slowest ${worst.toFixed(0)} ms`);
  check('no page errors', errors.length === 0, errors.join(' | '));
  await withPage({ minutes: 15 }, async page => {
    await loadBig(page);
    const base = await typeWithPauses(page);
    console.log(`   for comparison, with versions every 15 minutes: ${base.length} long tasks, slowest ${(base.length ? Math.max(...base) : 0).toFixed(0)} ms`);
  });
  const { page, ctx } = await newPage({ minutes: 0 });
  try {
    const result = await page.evaluate(async () => {
      const v = await import('/versions.js'), st = await import('/story.js');
      const { story, assets } = await st.fromZip(new Uint8Array(await (await fetch('/sample-story.zip')).arrayBuffer()));
      const base = Object.values(story.scenes)[0];
      story.scenes = Object.fromEntries(Array.from({ length: 60 }, (_, n) => [`bulk_${n}`, { ...structuredClone(base), id: `bulk_${n}`, title: `Scene ${n}` }]));
      const ids = Object.keys(story.scenes), times = [];
      await v.keep(story, assets);
      for (let i = 0; i < 40; i++) {
        const id = ids[i % ids.length];
        story.scenes[id] = { ...story.scenes[id], title: `Scene ${i % 60} edit ${i}` };
        const t0 = performance.now(), made = await v.keep(story, assets);
        times.push({ ms: performance.now() - t0, made: !!made });
      }
      const sorted = times.map(t => t.ms).sort((a, b) => a - b);
      return { max: sorted.at(-1), median: sorted[Math.floor(sorted.length / 2)], all: times.every(t => t.made) };
    });
    check('each version is stored', result.all);
    check('storing a version takes under 100 ms (60 scenes, 40 versions)', result.max < 100, `median ${result.median.toFixed(1)} ms, slowest ${result.max.toFixed(1)} ms`);
  } finally { await ctx.close(); }
}));

// ---------- upgrade: a database made before versions existed keeps its story ----------
browserTest('a database made before versions upgrades and keeps its story', async () => {
  // The database is made first, the way the editor made it before versions: version 2, three stores.
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 } }), page = await ctx.newPage(), errors = [];
  try {
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(`${url}manifest.webmanifest`);
    await page.evaluate(async () => {
      const { fromZip } = await import('/story.js');
      const { story, assets } = await fromZip(new Uint8Array(await (await fetch('/sample-story.zip')).arrayBuffer()));
      const req = indexedDB.open('vn-editor', 2);
      req.onupgradeneeded = () => { for (const name of ['story', 'scenes', 'assets']) req.result.createObjectStore(name); };
      const db = await new Promise((ok, no) => { req.onsuccess = () => ok(req.result); req.onerror = () => no(req.error); });
      const tx = db.transaction(['story', 'scenes', 'assets'], 'readwrite');
      tx.objectStore('story').put({ ...story.project, title: 'Kept from the old database' }, 'project');
      tx.objectStore('story').put(story.library, 'library');
      tx.objectStore('story').put({ cur: story.project.start, sel: 0, sub: 0, unexported: false, unsynced: true }, 'view');
      for (const id in story.scenes) tx.objectStore('scenes').put(story.scenes[id], id);
      for (const [path, data] of assets) tx.objectStore('assets').put(data, path);
      await new Promise((ok, no) => { tx.oncomplete = ok; tx.onerror = () => no(tx.error); });
      db.close();
    });
    await page.goto(url);
    await page.waitForSelector('.step');
    await page.waitForTimeout(600);
    check('the old story opens after the upgrade', await page.inputValue('#story') === 'Kept from the old database');
    check('its scenes are there', await page.locator('button.sc').count() > 0);
    const version = await page.evaluate(() => new Promise(ok => { const r = indexedDB.open('vn-editor'); r.onsuccess = () => { const v = r.result.version; r.result.close(); ok(v); }; }));
    check('the database is upgraded', version === 3, `version ${version}`);
    check('the upgrade keeps a first version', await countOf(page) === 1);
    check('the pictures show', await page.locator('.sc .bgth').count() > 0 && await page.locator('.sc img').count() > 0);
    check('no page errors', errors.length === 0, errors.join(' | '));
  } finally { await ctx.close(); }
});

// ---------- shots: the list and the look view, each size and both themes ----------
browserTest('the list and the look view at each size, in light and dark', async () => {
  const shots = path.join(OUT, 'shots');
  fs.mkdirSync(shots, { recursive: true });
  for (const [width, height] of [[1180, 820], [820, 1180], [390, 800]]) for (const dark of [false, true]) {
    const name = `${width}x${height}-${dark ? 'dark' : 'light'}`;
    await withPage({ width, height, dark, minutes: 0 }, async (page, errors) => {
      if (width <= 1000) await page.click('#menu');
      for (const t of ['Draft one', 'Draft two']) { await page.fill('#story', t); await settle(page); }
      if (width === 1180) { await page.locator('textarea[data-a="text"]').first().fill('A new first line.'); await settle(page); }
      await openList(page);
      await page.screenshot({ path: path.join(shots, `list-${name}.png`) });
      await row(page, 'Draft one').getByRole('button', { name: 'Look' }).click();
      await page.waitForSelector('#dlg .versions');
      await page.screenshot({ path: path.join(shots, `look-${name}.png`) });
      check(`look view opens (${name})`, await page.locator('#dlg .versions li').count() > 0 && errors.length === 0, errors.join(' | '));
      if (width === 1180) check('look marks the lines that differ from now', await page.locator('#dlg .versions li.diff').count() === 1, `${await page.locator('#dlg .versions li.diff').count()} marked`);
    });
  }
});
