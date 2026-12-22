// Browser tests for the reader's unclear lines: the real web copy of a story, opened from a file, with Chromium through Playwright.
// Playwright is found through the PLAYWRIGHT environment variable (a folder that holds it), or from this project.
// If it is not found, every test here is skipped with a message.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { toWebPage } from '../webplayer.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Reads the app's own files from disk, as the browser would from the app's folder.
const diskFetch = async name => fs.existsSync(path.join(root, name))
  ? new Response(fs.readFileSync(path.join(root, name), 'utf8'))
  : new Response('', { status: 404 });

function loadChromium() {
  const from = [process.env.PLAYWRIGHT && createRequire(path.resolve(process.env.PLAYWRIGHT) + '/'), createRequire(import.meta.url)].filter(Boolean);
  for (const req of from) {
    try { return req('playwright').chromium; } catch { /* try the next place */ }
  }
  return null;
}
const chromium = loadChromium();
const skip = chromium ? false : 'Playwright was not found. Set PLAYWRIGHT to the folder that holds it, for example PLAYWRIGHT=/opt/npm-tools/node_modules';

const story = {
  project: { title: 'Harbour Lights', format: 3, start: 'one', variables: {}, chapters: [{ id: 'c1', name: 'One', scenes: ['one', 'two'] }] },
  library: { characters: {}, backgrounds: {}, music: {}, sounds: {} },
  scenes: {
    one: {
      id: 'one', title: 'Quay', background: '', music: '', next: 'two',
      steps: [{ id: 's1', type: 'text', character: '', pose: '', position: '', background: '', music: '', boxes: [{ id: 'b1', text: 'Mara looked at the **sea**.' }, { id: 'b2', text: 'The tide was out.' }] }],
    },
    two: {
      id: 'two', title: 'Boat', background: '', music: '', next: '',
      steps: [{ id: 's2', type: 'text', character: '', pose: '', position: '', background: '', music: '', boxes: [{ id: 'b3', text: 'Nobody came.' }] }],
    },
  },
};

let browser, dir, file, readersFile;
before(async () => {
  if (skip) return;
  const real = globalThis.fetch;
  globalThis.fetch = diskFetch;
  try {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'partner-marks-'));
    file = path.join(dir, 'story.html');
    fs.writeFileSync(file, await toWebPage(story, new Map(), { testers: true }));
    readersFile = path.join(dir, 'readers.html');
    fs.writeFileSync(readersFile, await toWebPage(story, new Map()));
  } finally {
    globalThis.fetch = real;
  }
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

// The web copy as a reader opens it, in its own browser context so nothing carries over.
async function open({ width = 1180, height = 820, init } = {}) {
  const context = await browser.newContext({ viewport: { width, height } });
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('dialog', d => { errors.push('A browser dialog appeared'); d.dismiss(); });
  await page.goto(pathToFileURL(file).href);
  return { page, errors, close: () => context.close() };
}

// Waits until the line has been typed out in full.
const lineShown = (page, text) => page.waitForFunction(t => document.querySelector('.say')?.textContent === t, text);
const storedMarks = page => page.evaluate(() => JSON.parse(localStorage.getItem('vn-marks:Harbour Lights')));

test('the title screen has no unclear lines button until a line is marked', { skip }, async () => {
  const { page, errors, close } = await open();
  assert.equal(await page.locator('.cover button', { hasText: 'Unclear lines' }).isVisible(), false);
  assert.deepEqual(errors, []);
  await close();
});

test('marking a line keeps the story in place, and tapping again unmarks it', { skip }, async () => {
  const { page, errors, close } = await open();
  await page.click('button:text-is("Start")');
  await lineShown(page, 'Mara looked at the sea.');
  await page.click('.mark');
  assert.equal(await page.locator('.mark').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('.mark').textContent(), 'Marked');
  assert.equal(await page.locator('.say').textContent(), 'Mara looked at the sea.');
  assert.deepEqual(await storedMarks(page), [{ id: 'b1', title: 'Quay', speaker: '', line: 'Mara looked at the sea.', why: '' }]);
  await page.click('.mark');
  assert.equal(await page.locator('.mark').getAttribute('aria-pressed'), 'false');
  assert.equal(await page.locator('.mark').textContent(), 'Unclear?');
  assert.deepEqual(await storedMarks(page), []);
  assert.deepEqual(errors, []);
  await close();
});

test('marks survive a reload, are listed on the title screen, and can be shared by tapping Share', { skip }, async () => {
  const { page, errors, close } = await open({ init: () => {
    window.sharedText = undefined;
    Object.defineProperty(navigator, 'share', { value: async data => { window.sharedText = data.text; }, configurable: true });
  } });
  await page.click('button:text-is("Start")');
  await lineShown(page, 'Mara looked at the sea.');
  await page.click('.mark');
  await page.keyboard.press('ArrowRight');
  await lineShown(page, 'The tide was out.');
  await page.click('.mark');
  await page.keyboard.press('ArrowRight');
  await lineShown(page, 'Nobody came.');
  await page.click('.mark');
  assert.equal(await page.locator('.say').textContent(), 'Nobody came.');
  await page.reload();
  assert.equal(await page.locator('.cover button', { hasText: 'Unclear lines (3)' }).isVisible(), true);
  await page.click('button:text-is("Unclear lines (3)")');
  assert.equal(await page.locator('.marks li').count(), 3);
  assert.equal(await page.evaluate(() => window.sharedText), undefined, 'nothing is shared before the tap');
  await page.click('#reader > .log button:text-is("Share")');
  await page.waitForFunction(() => window.sharedText !== undefined);
  assert.equal(await page.evaluate(() => window.sharedText), [
    'Harbour Lights, 3 unclear lines',
    '• Quay: “Mara looked at the sea.” [b1]',
    '• Quay: “The tide was out.” [b2]',
    '• Boat: “Nobody came.” [b3]',
  ].join('\n'));
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#reader > .log').isVisible(), false);
  assert.deepEqual(errors, []);
  await close();
});

test('without a share sheet the list is copied, and an unmarked line leaves the list', { skip }, async () => {
  const { page, errors, close } = await open({ width: 390, height: 844, init: () => {
    Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copied = text; } }, configurable: true });
  } });
  await page.click('button:text-is("Start")');
  await lineShown(page, 'Mara looked at the sea.');
  await page.click('.mark');
  await page.reload();
  await page.click('button:text-is("Unclear lines (1)")');
  await page.click('#reader > .log button:text-is("Share")');
  assert.equal(await page.locator('#reader > .log [role=status]').textContent(), 'Copied. Paste it into a message.');
  assert.equal(await page.evaluate(() => window.copied), 'Harbour Lights, 1 unclear line\n• Quay: “Mara looked at the sea.” [b1]');
  await page.click('.marks button:text-is("Unmark")');
  assert.equal(await page.locator('.marks li').count(), 0);
  assert.equal(await page.locator('#reader > .log p', { hasText: 'Nothing marked yet' }).isVisible(), true);
  await page.click('#reader > .log button:text-is("Close")');
  assert.equal(await page.locator('.cover button', { hasText: 'Unclear lines' }).isVisible(), false);
  assert.deepEqual(errors, []);
  await close();
});

test('the end of the story offers the list too', { skip }, async () => {
  const { page, errors, close } = await open();
  await page.click('button:text-is("Start")');
  await lineShown(page, 'Mara looked at the sea.');
  await page.click('.mark');
  for (const line of ['The tide was out.', 'Nobody came.']) {
    await page.keyboard.press('ArrowRight');
    await lineShown(page, line);
  }
  await page.keyboard.press('ArrowRight');
  await page.click('.opts button:text-is("Unclear lines (1)")');
  assert.equal(await page.locator('#reader > .log li').count(), 1);
  await page.click('#reader > .log button:text-is("Close")');
  assert.equal(await page.locator('.opts p', { hasText: 'The end' }).isVisible(), true);
  assert.deepEqual(errors, []);
  await close();
});

test('a copy just to read has no unclear-line marks', { skip }, async () => {
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(pathToFileURL(readersFile).href);
  await page.click('button:text-is("Start")');
  await lineShown(page, 'Mara looked at the sea.');
  assert.equal(await page.locator('.mark').isVisible(), false);
  assert.deepEqual(errors, []);
  await context.close();
});
