// Browser tests for the editor: the real page, served from this folder, with Chromium through Playwright.
// Playwright is found through the PLAYWRIGHT environment variable (a folder that holds it), or from
// this project. If it is not found, every test here is skipped with a message.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fromZip, links, usedFiles } from '../story.js';
import { writeZip } from '../zip.js';
import { fakeGitHub } from './fake-github.mjs';
import { jsonText } from '../sync.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sampleBytes = new Uint8Array(fs.readFileSync(path.join(root, 'sample-story.zip')));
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

// Every test in this file is skipped, with the reason, when Playwright is missing.
const browserTest = (name, ...rest) => {
  const fn = rest.pop(), options = rest[0] ?? {};
  return test(name, { ...options, skip }, fn);
};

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
async function open({ width = 1180, height = 820 } = {}) {
  const context = await browser.newContext({ viewport: { width, height } });
  await context.addInitScript(() => localStorage.setItem('vn-welcomed', '1')); // skips the welcome window
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('dialog', d => { errors.push(`The browser’s own ${d.type()} window appeared`); d.dismiss(); });
  await page.goto(url);
  await page.waitForSelector('.step');
  return { page, errors, close: () => context.close() };
}

const sample = () => fromZip(sampleBytes);
const textOf = (page, sel) => page.locator(sel).inputValue();
const count = (page, sel) => page.locator(sel).count();
const wait = (page, ms) => page.waitForTimeout(ms);

// Downloads the story the editor would export now, and reads it back.
async function exported(page) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('button[data-a="export"]')]);
  const bytes = new Uint8Array(fs.readFileSync(await download.path()));
  return fromZip(bytes);
}

// ---------- typing and keys ----------

browserTest('typing survives a reload', async () => {
  const { page, errors, close } = await open();
  try {
    await page.locator('#tx1-0').fill('Typed before a reload.');
    await wait(page, 600);
    await page.reload();
    await page.waitForSelector('.step');
    assert.equal(await textOf(page, '#tx1-0'), 'Typed before a reload.');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

browserTest('Enter adds a text box to the group, and Backspace in an empty box removes it again', async () => {
  const { page, close } = await open();
  try {
    const boxes = () => count(page, '.step[data-i="1"] .tb');
    const n = await boxes();
    await page.locator('#tx1-0').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    assert.equal(await boxes(), n + 1);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'tx1-1', 'the new box has the cursor');
    await page.keyboard.press('Backspace');
    assert.equal(await boxes(), n);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'tx1-0');
  } finally { await close(); }
});

browserTest('Enter in an empty last text box starts a new group below', async () => {
  const { page, close } = await open();
  try {
    // A new scene has one group with one box, so the boxes can be counted from the start.
    await page.click('button[data-a="addScene"]');
    await page.waitForSelector('#tx0-0');
    await page.locator('#tx0-0').fill('First line of the new scene');
    const steps = () => count(page, '.step');
    const boxes = () => count(page, '.step[data-i="0"] .tb');
    const n = await steps();
    await page.locator('#tx0-0').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    assert.equal(await boxes(), 2);
    await page.keyboard.press('Enter');
    assert.equal(await steps(), n + 1, 'a new group was made');
    assert.equal(await boxes(), 1, 'the empty box went with it');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'tx1-0', 'the cursor is in the new group');
  } finally { await close(); }
});

browserTest('pasting a script makes a group for each speaker', async () => {
  const { page, close } = await open();
  try {
    await page.locator('#tx1-0').click();
    await page.locator('#tx1-0').evaluate((el, text) => {
      const data = new DataTransfer();
      data.setData('text', text);
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, 'Mia: Pasted line one\nRen: Pasted line two\nNarrator: Pasted narrator line');
    const speakerOf = line => page.evaluate(l => {
      const step = [...document.querySelectorAll('.step')].find(s => [...s.querySelectorAll('textarea')].some(t => t.value === l));
      return step?.querySelector('button[data-a="character"] span:last-child')?.textContent ?? null;
    }, line);
    assert.equal(await speakerOf('Pasted line two'), 'Ren');
    assert.equal(await speakerOf('Pasted line one'), 'Mia');
    assert.equal(await speakerOf('Pasted narrator line'), 'Narrator');
  } finally { await close(); }
});

// ---------- undo and redo ----------

browserTest('undo and redo cover typing, adding a scene, dragging a step and renaming a scene', async () => {
  const { page, close } = await open();
  try {
    // Typing
    const original = await textOf(page, '#tx1-0');
    await page.locator('#tx1-0').fill('Undo me');
    await page.click('#undo');
    assert.equal(await textOf(page, '#tx1-0'), original, 'typing is undone');
    await page.click('#redo');
    assert.equal(await textOf(page, '#tx1-0'), 'Undo me', 'and redone');
    await page.click('#undo');

    // Renaming a scene
    const title = await textOf(page, '#title');
    await page.locator('#title').fill('Renamed for undo');
    await page.click('#undo');
    assert.equal(await textOf(page, '#title'), title, 'renaming is undone');
    await page.click('#redo');
    assert.equal(await textOf(page, '#title'), 'Renamed for undo');
    await page.click('#undo');

    // Dragging a step below the next one
    const order = () => page.$$eval('.step', els => els.map(e => e.textContent.replace(/\s+/g, ' ').slice(0, 60)));
    const before = await order();
    const grip = await page.locator('.step[data-i="1"] .grip').boundingBox();
    const below = await page.locator('.step[data-i="2"]').boundingBox();
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(grip.x + grip.width / 2, below.y + below.height * 0.8, { steps: 12 });
    await page.mouse.up();
    const moved = await order();
    assert.notDeepEqual(moved, before, 'the step moved');
    await page.click('#undo');
    assert.deepEqual(await order(), before, 'the drag is undone');
    await page.click('#redo');
    assert.deepEqual(await order(), moved, 'and redone');
    await page.click('#undo');

    // Adding a scene
    const scenes = () => count(page, '#scenes .sc');
    const n = await scenes();
    await page.click('button[data-a="addScene"]');
    assert.equal(await scenes(), n + 1);
    await page.click('#undo');
    assert.equal(await scenes(), n, 'adding is undone');
    await page.click('#redo');
    assert.equal(await scenes(), n + 1, 'and redone');
  } finally { await close(); }
});

browserTest('two quick edits followed at once by a reload keep the last one', async () => {
  const { page, close } = await open();
  try {
    await page.locator('#tx1-0').fill('First quick edit');
    await page.locator('#tx1-0').fill('Second quick edit');
    await page.reload();
    await page.waitForSelector('.step');
    assert.equal(await textOf(page, '#tx1-0'), 'Second quick edit');
  } finally { await close(); }
});

browserTest('two quick edits, then a short wait, then a reload keep the last one', async () => {
  const { page, close } = await open();
  try {
    await page.locator('#tx1-0').fill('First quick edit');
    await page.locator('#tx1-0').fill('Second quick edit');
    await wait(page, 600);
    await page.reload();
    await page.waitForSelector('.step');
    assert.equal(await textOf(page, '#tx1-0'), 'Second quick edit');
  } finally { await close(); }
});

// ---------- scenes, chapters and pictures ----------

browserTest('renaming a scene keeps the links to it', async () => {
  const { story: before } = await sample();
  const linking = Object.keys(before.scenes).filter(id => links(before.scenes[id]).includes('cafe_warm'));
  assert.ok(linking.length > 0, 'the sample has links to cafe_warm to check');
  const { page, close } = await open();
  try {
    await page.click('.sc[data-id="cafe_warm"]');
    await page.locator('#sid').fill('cafe_warm_renamed');
    await page.locator('#sid').evaluate(el => el.dispatchEvent(new Event('change', { bubbles: true })));
    await wait(page, 400);
    const { story } = await exported(page);
    for (const id of linking) assert.ok(links(story.scenes[id]).includes('cafe_warm_renamed'), `${id} now points to the new name`);
    assert.equal(Object.keys(story.scenes).includes('cafe_warm'), false);
    assert.equal(story.scenes.cafe_warm_renamed.id, 'cafe_warm_renamed');
  } finally { await close(); }
});

browserTest('deleting a chapter, then undoing it, brings the chapter and its links back', async () => {
  const { story: before } = await sample();
  const { page, errors, close } = await open();
  try {
    const chapters = () => count(page, '#scenes h2');
    assert.equal(await chapters(), 2);
    await page.click('button[data-a="chapterMenu"][data-c="ch02"]');
    await page.click('[data-pick="delete"]');
    await page.click('#dlg .danger');
    await wait(page, 300);
    assert.equal(await chapters(), 1, 'the chapter is gone');
    await page.click('#undo');
    assert.equal(await chapters(), 2, 'the chapter is back after undo');
    const { story } = await exported(page);
    assert.deepEqual(story.project.chapters, before.project.chapters);
    assert.deepEqual(story.scenes, before.scenes);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

browserTest('replacing a picture, then undoing it, brings the old picture back', async () => {
  const { page, close } = await open();
  try {
    await page.click('#views button[data-v="library"]');
    await page.click('button[data-a="view"][data-tab="backgrounds"]');
    const pictureText = () => page.evaluate(async () => {
      const img = document.querySelector('.tile[data-id="cafe"] img');
      return img ? (await fetch(img.src)).text() : null;
    });
    const original = await pictureText();
    assert.ok(original?.includes('<svg'), 'the sample picture is an SVG');
    const replacement = '<svg xmlns="http://www.w3.org/2000/svg"><rect id="replaced" width="9" height="9"/></svg>';
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('.tile[data-id="cafe"] button.pic[data-a="replace"]')]);
    await chooser.setFiles({ name: 'cafe.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(replacement) });
    await wait(page, 400);
    assert.equal(await pictureText(), replacement, 'the new picture shows');
    await page.click('#undo');
    await wait(page, 300);
    assert.equal(await pictureText(), original, 'after undo the old picture is back');
  } finally { await close(); }
});

// ---------- broken zips, export ----------

browserTest('opening a broken zip leaves the current story alone and says why', async () => {
  const { page, close } = await open();
  try {
    const title = await textOf(page, '#story'), scenes = await count(page, '#scenes .sc');
    const cut = sampleBytes.slice(0, sampleBytes.length - 100);
    await page.setInputFiles('#file', { name: 'cut-off.zip', mimeType: 'application/zip', buffer: Buffer.from(cut) });
    await page.click('#dlg [data-m=ok]');
    await wait(page, 400);
    assert.equal(await textOf(page, '#story'), title);
    assert.equal(await count(page, '#scenes .sc'), scenes);
    assert.match(await page.locator('#notice').innerText(), /zip/i);
  } finally { await close(); }
});

browserTest('opening a zip with a damaged file leaves the current story alone', async () => {
  const { page, close } = await open();
  try {
    const title = await textOf(page, '#story');
    const damaged = Buffer.from(sampleBytes);
    damaged[1200] ^= 0xff;
    await page.setInputFiles('#file', { name: 'damaged.zip', mimeType: 'application/zip', buffer: damaged });
    await page.click('#dlg [data-m=ok]');
    await wait(page, 400);
    assert.equal(await textOf(page, '#story'), title);
    assert.match(await page.locator('#notice').innerText(), /damaged|not a zip/);
  } finally { await close(); }
});

browserTest('exporting gives a zip that opens as the same story', async () => {
  const { story, assets } = await sample();
  const { page, close } = await open();
  try {
    const got = await exported(page);
    assert.equal(got.story.project.title, story.project.title);
    assert.deepEqual(got.story.project.chapters, story.project.chapters);
    assert.deepEqual(got.story.scenes, story.scenes);
    assert.deepEqual(got.story.library, story.library);
    assert.deepEqual([...got.assets.keys()].sort(), [...usedFiles(story.library)].sort());
    for (const [p, data] of got.assets) assert.deepEqual(data, assets.get(p), p);
  } finally { await close(); }
});

// ---------- formatting in the preview ----------

browserTest('the preview shows **bold** and *soft* text as bold and italic', async () => {
  const { page, close } = await open();
  try {
    await page.locator('#tx1-0').fill('**Bold** and *soft* words');
    await wait(page, 200);
    const html = await page.locator('#stage .say').innerHTML();
    assert.match(html, /<strong>Bold<\/strong>/);
    assert.match(html, /<em>soft<\/em>/);
  } finally { await close(); }
});

browserTest('options are shown without the formatting marks', async () => {
  const { page, close } = await open();
  try {
    await page.click('button[data-a="addStep"][data-v="choice"]');
    await page.locator('input[data-a="optionText"]').first().fill('**Brave** choice');
    await wait(page, 200);
    const shown = await page.locator('#stage .opts').innerText();
    assert.equal(shown.includes('**'), false, shown);
    assert.equal(shown.includes('Brave choice'), true, shown);
  } finally { await close(); }
});

browserTest('a choice can have a time limit that runs out to an option, and an option can be picked only once', async () => {
  const { page, close } = await open();
  try {
    await page.click('button[data-a="addStep"][data-v="choice"]');
    const card = page.getByRole('article').last();
    await card.locator('select[data-a="limit"]').selectOption('5');
    await wait(page, 200);
    assert.equal(await card.locator('select[data-a="limit"]').inputValue(), '5');
    await card.locator('select[data-a="timeout"]').selectOption({ index: 1 });
    assert.notEqual(await card.locator('select[data-a="timeout"]').inputValue(), '');
    await card.locator('input[data-a="optionOnce"]').first().check();
    await wait(page, 200);
    assert.equal(await card.locator('input[data-a="optionOnce"]').first().isChecked(), true);
    await card.locator('select[data-a="limit"]').selectOption('');
    await wait(page, 200);
    assert.equal(await card.locator('select[data-a="timeout"]').count(), 0);
  } finally { await close(); }
});

// ---------- syncing with GitHub ----------

// Sends the page’s GitHub requests to the fake, which answers as GitHub would.
async function routeGitHub(page, gh) {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,OPTIONS' };
  await page.route('https://api.github.com/**', async route => {
    const req = route.request();
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const reply = await gh.fetch(req.url(), { method: req.method(), headers: { Authorization: req.headers().authorization }, body: req.postData() ?? undefined });
    return route.fulfill({ status: reply.status, headers: { ...cors, 'Content-Type': 'application/json' }, body: await reply.text() });
  });
}

// A repository that already holds the sample story, with a title changed, so the first sync asks.
async function repositoryWithStory() {
  const { story, assets } = await sample();
  const gh = fakeGitHub();
  const files = new Map([['story/project.json', jsonText(story.project)], ['story/library.json', jsonText(story.library)]]);
  for (const c of story.project.chapters) for (const id of c.scenes) files.set(`story/chapters/${c.id}/${id}.json`, jsonText(story.scenes[id]));
  for (const p of usedFiles(story.library)) files.set(`story/${p}`, assets.get(p));
  gh.seed(new Map([...files].map(([p, v]) => [p, typeof v === 'string' ? new TextEncoder().encode(v) : v])));
  return gh;
}

// Opens the sync settings, connects to the fake repository and waits for the first-sync question.
async function connectToGitHub(page) {
  await page.click('button[data-a="storyMenu"]');
  await page.click('[data-pick="sync"]');
  await page.fill('#gh-repo', 'writer/story');
  await page.fill('#gh-token', 'good-token');
  await page.click('#dlg [data-dlg="save"]');
  await page.waitForSelector('#dlg h2:has-text("already has")');
}

browserTest('choosing “Stop syncing” on the first-sync question ends the sync', async () => {
  const gh = await repositoryWithStory();
  const { page, close } = await open();
  try {
    await routeGitHub(page, gh);
    await connectToGitHub(page);
    await page.click('#dlg [data-dlg=""]');
    await wait(page, 400);
    assert.equal(await page.locator('#actions .pri').innerText(), 'Sync');
    assert.match(await page.locator('#notice').innerText(), /Syncing stopped/);
    assert.equal(gh.commitCount(), 1, 'nothing was sent');
  } finally { await close(); }
});

browserTest('pressing Escape on the first-sync question ends the sync, so the next one can start', async () => {
  const gh = await repositoryWithStory();
  const { page, close } = await open();
  try {
    await routeGitHub(page, gh);
    await connectToGitHub(page);
    await page.keyboard.press('Escape');
    await wait(page, 800);
    await page.click('#views button[data-v="edit"]');
    assert.equal(await page.locator('#actions .pri').innerText(), 'Sync');
  } finally { await close(); }
});

browserTest('a group with its own background is not offered “Join to the group above”, so the background is not lost', async () => {
  const json = o => new TextEncoder().encode(JSON.stringify(o));
  const text = (id, background) => ({ id, type: 'text', character: 'mia', pose: 'shy', position: 'left', background, music: '', boxes: [{ id: id + 'b', text: 'Line ' + id }] });
  const story = {
    project: { format: 3, title: 'Join test', start: 'a', variables: {}, chapters: [{ id: 'c1', name: 'One', scenes: ['a'] }] },
    library: { characters: { mia: { name: 'Mia', color: '#c2415f', poses: { shy: { name: 'Shy', image: 'art/characters/mia/shy.svg' } } } }, backgrounds: { cafe: { name: 'Café', image: 'art/backgrounds/cafe.svg' } }, music: {}, sounds: {} },
    scenes: { a: { id: 'a', title: 'A', background: '', music: 'none', next: '', steps: [text('t1', ''), text('t2', 'cafe'), text('t3', '')] } },
  };
  const zip = writeZip([['story/project.json', json(story.project)], ['story/library.json', json(story.library)], ['story/chapters/c1/a.json', json(story.scenes.a)]]);
  const { page, close } = await open();
  try {
    await page.setInputFiles('#file', { name: 'join.zip', mimeType: 'application/zip', buffer: Buffer.from(zip) });
    await page.click('#dlg button[data-m="ok"]');
    await page.waitForSelector('.step[data-i="2"]');
    await page.click('.step[data-i="1"] button[data-a="stepMenu"]');
    await page.waitForSelector('#pop button');
    assert.equal(await page.locator('#pop button', { hasText: 'Join to the group above' }).count(), 0);
    await page.keyboard.press('Escape');
    await page.click('.step[data-i="2"] button[data-a="stepMenu"]');
    await page.waitForSelector('#pop button');
    assert.equal(await page.locator('#pop button', { hasText: 'Join to the group above' }).count(), 1);
  } finally { await close(); }
});
