// Browser checks for two copies (tabs) of the editor on the same device. They share one store, so
// a copy must not write over what the other one changed.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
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

// Two editors in one browser context, so they share the same storage, with the sample story open.
async function twoCopies() {
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 } });
  await context.addInitScript(() => localStorage.setItem('vn-welcomed', '1'));
  const a = await context.newPage(), b = await context.newPage();
  await a.goto(url); await a.waitForSelector('.step'); await a.waitForTimeout(600);
  await b.goto(url); await b.waitForSelector('.step'); await b.waitForTimeout(600);
  return { a, b, context };
}
const storedTitle = page => page.evaluate(() => new Promise(ok => {
  const r = indexedDB.open('vn-editor');
  r.onsuccess = () => { const db = r.result, q = db.transaction('story').objectStore('story').get('project'); q.onsuccess = () => { db.close(); ok(q.result.title); }; };
}));

test('a copy keeps a story change made in another copy when it saves a scene', { skip }, async () => {
  const { a, b, context } = await twoCopies();
  try {
    await b.fill('#story', 'Title from the other tab'); await b.waitForTimeout(900);
    await a.click('button.sc:has-text("Pancakes first")');
    await a.fill('#title', 'Pancakes from this tab'); await a.waitForTimeout(900);
    assert.equal(await storedTitle(a), 'Title from the other tab');
    await a.reload(); await a.waitForSelector('.step');
    assert.equal(await a.inputValue('#story'), 'Title from the other tab');
    assert.equal(await a.locator('button.sc:has-text("Pancakes from this tab")').count(), 1);
  } finally {
    await context.close();
  }
});

test('a copy does not save over a story that another copy has replaced', { skip }, async () => {
  const { a, b, context } = await twoCopies();
  try {
    // The other copy puts another story in this one's place, as going back to an earlier version does.
    await b.goto(new URL('store.js', b.url()).href);
    await b.evaluate(async () => {
      const store = await import('./store.js');
      await store.open('vn-editor');
      const { story } = await store.load(), [id, scene] = Object.entries(story.scenes)[0];
      const project = { ...story.project, title: 'Other story', start: id, chapters: [{ id: 'ch01', name: 'One', scenes: [id] }] };
      await store.replaceAll({ project, library: story.library, scenes: { [id]: { ...scene, title: 'Scene 1' } } }, new Map(), { cur: id, sel: 0, sub: 0 });
    });
    await a.click('button.sc:has-text("Pancakes first")');
    await a.fill('#title', 'Pancakes from the old tab'); await a.waitForTimeout(900);
    assert.match(await a.textContent('#notice'), /aren’t saved on this device/);
    await b.goto(new URL('./', b.url()).href); await b.waitForSelector('.step');
    assert.equal(await b.inputValue('#story'), 'Other story');
    assert.deepEqual(await b.locator('button.sc').allTextContents(), ['Scene 1']);
  } finally {
    await context.close();
  }
});
