// A scene's mood: saved with the story, shown in the editor and in the Play view.
// The browser parts need Playwright, found through PLAYWRIGHT (see tests/app.test.mjs).
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MOODS, fromZip, issues, toZip } from '../story.js';
import { fromScript, toScript } from '../script.js';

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
const skip = chromium ? false : 'Playwright was not found. Set PLAYWRIGHT to the folder that holds it';

test('the moods a writer can pick', () => {
  assert.deepEqual(Object.keys(MOODS), ['dim', 'dark', 'cold', 'off-kilter']);
});

test('a scene keeps its mood through a zip', async () => {
  const scene = { id: 'a', title: 'A', background: '', music: 'none', next: '', mood: 'dark', steps: [] };
  const story = { project: { format: 3, title: 'T', start: 'a', variables: {}, chapters: [{ id: 'c', name: 'C', scenes: ['a'] }] }, library: { characters: {}, backgrounds: {}, music: {}, sounds: {} }, scenes: { a: scene } };
  const back = await fromZip(await toZip(story, new Map()));
  assert.equal(back.story.scenes.a.mood, 'dark');
});

test('a mood the stage does not know is reported', () => {
  const story = { project: { format: 3, title: 'T', start: 'a', variables: {}, chapters: [{ id: 'c', name: 'C', scenes: ['a'] }] }, library: { characters: {}, backgrounds: {}, music: {}, sounds: {} }, scenes: { a: { id: 'a', title: 'A', background: '', music: 'none', next: '', mood: 'eerie', steps: [] } } };
  assert.ok(issues(story).some(f => f.id === 'a' && f.step === 0 && f.message.includes('“eerie”')));
});

test('@mood is written and read back, and an unknown one is a problem', () => {
  const library = { characters: {}, backgrounds: {}, music: {}, sounds: {} };
  const scene = { id: 'a', title: 'A', background: '', music: 'none', next: '', mood: 'dark', steps: [{ id: 's', type: 'text', character: '', background: '', music: '', boxes: [{ id: 't', text: 'The door is open.' }] }] };
  const story = { project: { format: 3, title: 'T', start: 'a', variables: {}, chapters: [] }, library, scenes: { a: scene } };
  const text = toScript(scene, story);
  assert.ok(text.split('\n').includes('@mood dark'));
  const back = fromScript(text, scene, story);
  assert.equal(back.scene.mood, 'dark');
  assert.deepEqual(back.problems, []);
  const bad = fromScript(text.replace('@mood dark', '@mood eerie'), scene, story);
  assert.equal(bad.scene.mood, 'dark');
  assert.equal(bad.problems.length, 1);
});

let browser, server;
before(async () => {
  if (skip) return;
  server = http.createServer((req, res) => {
    const name = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(root, name === '/' ? 'index.html' : name);
    if (!TYPES[path.extname(file)] || path.dirname(file).indexOf(root) !== 0 || !fs.existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)], 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  server?.close();
});

test('a mood shows in the copy to share', { skip }, async () => {
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const html = await page.evaluate(async () => {
    const { fromZip } = await import('/story.js');
    const { toWebPage } = await import('/webplayer.js');
    const { story, assets } = await fromZip(new Uint8Array(await (await fetch('/sample-story.zip')).arrayBuffer()));
    story.scenes[story.project.start].mood = 'dark';
    return toWebPage(story, assets);
  });
  await page.setContent(html);
  await page.getByRole('button', { name: 'Start' }).click();
  await page.waitForSelector('.mood.dark');
  assert.deepEqual(errors, []);
  await context.close();
});

test('a mood shows in the editor and in the Play view', { skip }, async () => {
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 } });
  await context.addInitScript(() => localStorage.setItem('vn-welcomed', '1'));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForSelector('.step');

  assert.equal(await page.locator('#stage .mood').count(), 0);
  await page.selectOption('select[data-a="mood"]', 'dark');
  await page.waitForSelector('#stage .mood.dark');
  await page.selectOption('select[data-a="mood"]', 'off-kilter');
  assert.equal(await page.locator('#stage .mood.dark').count(), 0);
  assert.equal(await page.locator('#stage .mood.off-kilter').count(), 1);

  await page.click('[data-a="play"].pri');
  await page.waitForSelector('#play .stage .mood.off-kilter');
  await page.keyboard.press('Escape');
  assert.deepEqual(errors, []);
  await context.close();
});
