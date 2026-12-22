// Browser checks for earlier versions. Run one scenario, or all: node tests/versions-browser.mjs [flow|startup|perf|upgrade|shots]
// Screenshots and the 1x1 test picture go to /tmp/versions.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
const { chromium } = createRequire('/opt/npm-tools/node_modules/')('playwright');

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..'), OUT = '/tmp/versions';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.zip': 'application/zip', '.webmanifest': 'application/manifest+json' };
const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

const server = http.createServer((q, r) => {
  const f = path.join(ROOT, decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/^\/$/, '/index.html'));
  if (!TYPES[path.extname(f)] || !fs.existsSync(f)) return r.writeHead(404).end();
  r.writeHead(200, { 'Content-Type': TYPES[path.extname(f)], 'Cache-Control': 'no-store' });
  fs.createReadStream(f).pipe(r);
});
await new Promise(ok => server.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
const failures = [];
const check = (name, ok, detail = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`); if (!ok) failures.push(name); };
const settle = page => page.waitForTimeout(700);

async function newPage({ width = 1180, height = 820, dark = false, minutes } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: dark ? 'dark' : 'light' });
  if (minutes !== undefined) await ctx.addInitScript(m => localStorage.setItem('vn-version-minutes', m), String(minutes));
  const page = await ctx.newPage(), errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => m.type() === 'error' && errors.push(m.text()));
  await page.goto(url);
  await page.waitForSelector('.step');
  await page.waitForTimeout(600); // the start-up version is written in the background
  return { page, ctx, errors };
}
const records = page => page.evaluate(() => new Promise((ok, no) => {
  const r = indexedDB.open('vn-editor');
  r.onerror = () => no(r.error);
  r.onsuccess = () => { const db = r.result, q = db.transaction('history').objectStore('history').getAll(); q.onsuccess = () => { db.close(); ok(q.result.sort((a, b) => b.at - a.at)); }; };
}));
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
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(`${OUT}/pixel.png`, Buffer.from(PIXEL, 'base64'));

// ---------- flow: edit, reload, go back, bring back one scene, picture, another story, 60+ versions ----------
async function flow() {
  const { page, ctx, errors } = await newPage({ minutes: 0 });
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
  await chooser.setFiles(`${OUT}/pixel.png`);
  await settle(page);
  const replaced = await imageHash(tile.locator('img'));
  check('the picture is replaced', replaced !== original);
  await openList(page);
  const replacedRow = (await rowTexts(page)).findIndex(t => t.includes('Pictures or sounds changed'));
  check('the list says a picture changed', replacedRow === 0, `row ${replacedRow}`);
  await page.locator('#dlg .ver').nth(replacedRow + 1).getByRole('button', { name: 'Go back to this version' }).click();
  await confirmBack(page);
  await page.click('#views button:has-text("Library")');
  await page.click('button[data-tab="backgrounds"]');
  check('a replaced picture comes back', await imageHash(page.locator('.tile[data-kind="backgrounds"]').first().locator('img')) === original);

  await page.fill('#story', 'Mine'); await settle(page);
  page.once('dialog', d => d.accept());
  await page.click('button.dots[data-a="storyMenu"]');
  await page.click('#pop button[data-pick="sample"]');
  await page.waitForFunction(() => document.querySelector('#story').value === 'Riverside Summer');
  check('opening the sample replaces the story', await page.inputValue('#story') === 'Riverside Summer');
  await openList(page);
  check('the story before opening the sample is kept', (await rowTexts(page)).some(t => t.includes('Mine')));
  await row(page, 'Mine').getByRole('button', { name: 'Go back to this version' }).click();
  await confirmBack(page);
  check('going back to the story from before the sample', await page.inputValue('#story') === 'Mine');

  await openList(page);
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
  await ctx.close();
}

// ---------- startup: no version without a change, one when the interval has passed ----------
async function startup() {
  const { page, ctx, errors } = await newPage();
  check('first start makes one version', await countOf(page) === 1);
  await page.reload(); await page.waitForSelector('.step');
  check('reload with no change makes none', await countOf(page) === 1);
  await page.fill('#story', 'Changed'); await settle(page);
  check('a change within 15 minutes makes none yet', await countOf(page) === 1);
  await page.reload(); await page.waitForSelector('.step');
  check('start-up after a change makes a version', await countOf(page) === 2);
  check('no page errors', errors.length === 0, errors.join(' | '));
  await ctx.close();
}

// ---------- perf: a 60-scene story with 40 versions, and typing ----------
// A 60-scene story, built from the sample, written as a zip the editor can open.
async function bigStoryZip() {
  const { fromZip, toZip } = await import('../story.js');
  const { story, assets } = await fromZip(new Uint8Array(fs.readFileSync(path.join(ROOT, 'sample-story.zip'))));
  const base = Object.values(story.scenes)[0], ids = Array.from({ length: 60 }, (_, n) => `bulk_${String(n).padStart(2, '0')}`);
  story.scenes = Object.fromEntries(ids.map((id, n) => [id, { ...structuredClone(base), id, title: `Scene ${n + 1}` }]));
  story.project.start = ids[0];
  story.project.chapters = [{ id: 'ch01', name: 'One', scenes: ids }];
  fs.writeFileSync(`${OUT}/big-story.zip`, toZip(story, assets));
  return `${OUT}/big-story.zip`;
}
// Types in short bursts with pauses, so that a version is made between them. Returns the long tasks.
async function typeWithPauses(page) {
  await page.evaluate(() => { window.__long = []; new PerformanceObserver(l => l.getEntries().forEach(e => window.__long.push(e.duration))).observe({ entryTypes: ['longtask'] }); });
  const box = page.locator('#list textarea').first();
  await box.click();
  for (let i = 0; i < 8; i++) { await page.keyboard.type('The lamp flickers while the rain keeps falling outside. ', { delay: 30 }); await page.waitForTimeout(350); }
  await page.waitForTimeout(500);
  return page.evaluate(() => window.__long);
}
async function loadBig(page) {
  page.once('dialog', d => d.accept());
  await page.setInputFiles('#file', await bigStoryZip());
  await page.waitForFunction(() => document.querySelectorAll('button.sc').length === 60);
  await page.waitForTimeout(500);
}
async function perf() {
  const { page: typing, ctx: typingCtx, errors } = await newPage({ minutes: 0 });
  await loadBig(typing);
  for (let i = 0; i < 40; i++) { await typing.locator('button.sc').nth(i % 60).click(); await typing.fill('#title', `Scene ${i % 60 + 1}, edit ${i}`); await settle(typing); }
  const versions = await countOf(typing);
  check('60 scenes with 40 edits make 40 versions', versions >= 40, `${versions} versions`);
  const long = await typeWithPauses(typing);
  const worst = long.length ? Math.max(...long) : 0;
  check('typing while versions are made has no stall over 100 ms', worst < 100, `${long.length} long tasks, slowest ${worst.toFixed(0)} ms`);
  check('no page errors', errors.length === 0, errors.join(' | '));
  await typingCtx.close();
  const { page, ctx } = await newPage({ minutes: 15 });
  await loadBig(page);
  const base = await typeWithPauses(page);
  console.log(`   for comparison, with versions every 15 minutes: ${base.length} long tasks, slowest ${(base.length ? Math.max(...base) : 0).toFixed(0)} ms`);
  await ctx.close();
  const { page: p2, ctx: c2 } = await newPage({ minutes: 0 });
  const result = await p2.evaluate(async () => {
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
  await c2.close();
}

// ---------- upgrade: a database made before versions existed keeps its story ----------
async function upgrade() {
  // The database is made first, the way the editor made it before versions: version 2, three stores.
  const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 } }), page = await ctx.newPage(), errors = [];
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
  await ctx.close();
}

// ---------- shots: the list and the look view, each size and both themes ----------
async function shots() {
  for (const [width, height] of [[1180, 820], [820, 1180], [390, 800]]) for (const dark of [false, true]) {
    const name = `${width}x${height}-${dark ? 'dark' : 'light'}`;
    const { page, ctx, errors } = await newPage({ width, height, dark, minutes: 0 });
    if (width <= 1000) await page.click('#menu');
    for (const t of ['Draft one', 'Draft two']) { await page.fill('#story', t); await settle(page); }
    if (width === 1180) { await page.locator('#list textarea').first().fill('A new first line.'); await settle(page); }
    await openList(page);
    await page.screenshot({ path: `${OUT}/shots/list-${name}.png` });
    await row(page, 'Draft one').getByRole('button', { name: 'Look' }).click();
    await page.waitForSelector('#dlg .versions');
    await page.screenshot({ path: `${OUT}/shots/look-${name}.png` });
    check(`look view opens (${name})`, await page.locator('#dlg .versions li').count() > 0 && errors.length === 0, errors.join(' | '));
    if (width === 1180) check('look marks the lines that differ from now', await page.locator('#dlg .versions li.diff').count() === 1, `${await page.locator('#dlg .versions li.diff').count()} marked`);
    await ctx.close();
  }
}

const only = process.argv[2];
const scenarios = { flow, startup, perf, upgrade, shots };
try {
  for (const [name, run] of Object.entries(scenarios)) if (!only || only === name) { console.log(`-- ${name}`); await run(); }
} catch (e) {
  console.log('FAIL scenario threw:', e.message);
  failures.push('exception');
} finally {
  await browser.close();
  server.close();
}
console.log(failures.length ? `${failures.length} failed` : 'ALL PASSED');
process.exitCode = failures.length ? 1 : 0;
