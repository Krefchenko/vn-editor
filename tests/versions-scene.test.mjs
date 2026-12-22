// Browser check: bringing back one scene brings back the variables it shows in {braces}, as well as the ones it changes or checks.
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

test('bringing back a scene that shows {name} also brings back that variable when the story no longer has it', { skip }, async () => {
  const context = await browser.newContext();
  await context.addInitScript(() => localStorage.setItem('vn-welcomed', '1'));
  const page = await context.newPage();
  try {
    await page.goto(url);
    await page.waitForSelector('.step');
    await page.waitForTimeout(800); // the start-up version is written in the background
    const variables = await page.evaluate(async () => {
      const versions = await import('/versions.js');
      const db = await new Promise((ok, no) => { const r = indexedDB.open('vn-editor'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
      const read = (store, key) => new Promise(ok => { const q = db.transaction(store).objectStore(store).get(key); q.onsuccess = () => ok(q.result); });
      const records = await new Promise(ok => { const q = db.transaction('history').objectStore('history').getAll(); q.onsuccess = () => ok(q.result.sort((a, b) => b.at - a.at)); });
      const project = await read('story', 'project'), library = await read('story', 'library');
      db.close();
      // The story as it is now has no player_name variable, but the version has it and the scene shows {player_name}.
      const now = { project: { ...project, variables: Object.fromEntries(Object.entries(project.variables).filter(([k]) => k !== 'player_name')) }, library };
      const back = await versions.sceneFrom(records[0], 'ending_stay', now);
      return Object.keys(back.project.variables);
    });
    assert.ok(variables.includes('player_name'), `variables now: ${variables.join(', ')}`);
  } finally {
    await context.close();
  }
});
