// Browser tests for the Text view of the Write screen: the real page, with Chromium through Playwright.
// Run with PLAYWRIGHT=/opt/npm-tools/node_modules node --test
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
    if (!TYPES[path.extname(file)] || !fs.existsSync(file)) return res.writeHead(404).end();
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

// The editor with the sample story, in Text mode, in its own browser context.
async function textEditor({ width = 1180, height = 820, scheme = 'light' } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: scheme });
  await context.addInitScript(() => { localStorage.setItem('vn-welcomed', '1'); });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('dialog', d => { errors.push(`The browser’s own ${d.type()} window appeared`); d.dismiss(); });
  await page.goto(url);
  await page.waitForSelector('[data-a="writing"]');
  await page.click('[data-a="writing"][data-v="text"]');
  await page.waitForSelector('#script');
  return { page, errors, close: () => context.close() };
}
const end = async page => { await page.click('#script'); await page.keyboard.press('Control+End'); };

test('Text mode is the script of the scene, remembered on this device', async () => {
  const { page, errors, close } = await textEditor();
  try {
    assert.match(await page.inputValue('#script'), /^# Café, morning\n@background Café/);
    await page.reload();
    await page.waitForSelector('#script');
    assert.ok(await page.locator('#script').isVisible(), 'the choice is kept after a reload');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('typing a line changes the scene at once, and undo brings back the exact text', async () => {
  const { page, errors, close } = await textEditor();
  try {
    const before = await page.inputValue('#script');
    await end(page);
    await page.keyboard.type('\nMia (Shy, left): Hello there.');
    await page.waitForTimeout(400);
    assert.match(await page.textContent('#where'), /Step 10 of 10/);
    await page.click('[data-a="undo"]');
    await page.waitForTimeout(200);
    assert.equal(await page.inputValue('#script'), before);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a speaker nobody has added is a problem with an Add button, which clears it', async () => {
  const { page, errors, close } = await textEditor();
  try {
    await end(page);
    await page.keyboard.type('\nSam: Hello.');
    await page.waitForTimeout(300);
    assert.match(await page.textContent('#probs'), /There is no character called Sam\./);
    await page.click('#probs button[data-s="addSpeaker"]');
    await page.waitForTimeout(300);
    assert.equal(await page.textContent('#probs'), '');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a helper inserts its line at the cursor with the part to change selected', async () => {
  const { page, errors, close } = await textEditor();
  try {
    await end(page);
    await page.click('[data-h="r5"]');
    const v = await page.inputValue('#script');
    assert.ok(v.endsWith('\n@wait 1\n'), v.slice(-30));
    const sel = await page.evaluate(() => { const t = document.querySelector('#script'); return t.value.slice(t.selectionStart, t.selectionEnd); });
    assert.equal(sel, '1');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('@ lists the commands, Enter picks only after the list is moved into', async () => {
  const { page, errors, close } = await textEditor();
  try {
    await end(page);
    await page.keyboard.press('Enter');
    await page.keyboard.type('@');
    await page.waitForSelector('#hint:not([hidden])');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    assert.ok((await page.inputValue('#script')).endsWith('\n@music '));
    await page.keyboard.press('Enter');
    await page.keyboard.type('Mi');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#hint').count(), 0, 'Escape closes the list');
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Mi');
    assert.ok(await page.locator('#hint').isVisible());
    await page.keyboard.press('Enter');
    assert.ok((await page.inputValue('#script')).endsWith('Mi\n'), 'Enter starts a new line without picking');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('“-> a new scene” offers to make it, and making it clears the problem', async () => {
  const { page, errors, close } = await textEditor();
  try {
    await end(page);
    await page.keyboard.type('\n? Pick\n- Go on -> new_place');
    await page.waitForTimeout(300);
    await page.click('#probs button[data-s="makeScene"]');
    await page.waitForTimeout(300);
    assert.equal(await page.textContent('#probs'), '');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the cheat sheet opens from the script', async () => {
  const { page, errors, close } = await textEditor();
  try {
    await page.click('button[data-s="help"]');
    assert.match(await page.textContent('#dlg'), /Writing a scene as text/);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('Cards brings the cards and the add bar back', async () => {
  const { page, errors, close } = await textEditor();
  try {
    await page.click('[data-a="writing"][data-v="cards"]');
    await page.waitForSelector('.step');
    assert.ok(await page.locator('[data-a="addStep"]').count() >= 10);
    assert.equal(await page.locator('#script').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the script fits a phone and a dark screen', async () => {
  for (const [width, height, scheme] of [[390, 800, 'light'], [1180, 820, 'dark'], [820, 1180, 'light']]) {
    const { page, errors, close } = await textEditor({ width, height, scheme });
    try {
      assert.ok(await page.locator('#script').isVisible(), `${width}x${height} ${scheme}`);
      assert.deepEqual(errors, []);
    } finally { await close(); }
  }
});

test('a problem’s line is brought into view, not the end of the script', async () => {
  const { page, errors, close } = await textEditor();
  try {
    const lines = Array.from({ length: 200 }, (_, i) => i === 150 ? 'Ghost: bad speaker' : `Mia (Shy, left): line ${i}`);
    await page.evaluate(text => { const ta = document.querySelector('#script'); ta.value = text; ta.dispatchEvent(new Event('input')); }, lines.join('\n'));
    await page.locator('#probs button').first().click();
    const box = await page.evaluate(() => {
      const ta = document.querySelector('#script'), at = ta.value.slice(0, ta.selectionStart).split('\n').length;
      const top = ta.getBoundingClientRect().top + (at - 1) * parseFloat(getComputedStyle(ta).lineHeight);
      return { at: ta.value.split('\n')[at - 1], top, list: document.querySelector('#list').getBoundingClientRect().bottom };
    });
    assert.equal(box.at, 'Ghost: bad speaker');
    assert.ok(box.top > 0 && box.top < box.list, `the line at ${box.top}, list ends at ${box.list}`);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the suggestions stay on a phone screen', async () => {
  const { page, errors, close } = await textEditor({ width: 390, height: 800 });
  try {
    await page.click('#script');
    await page.keyboard.press('Control+End');
    await page.keyboard.type('\n@');
    await page.waitForSelector('#hint');
    const bottom = await page.evaluate(() => document.querySelector('#hint').getBoundingClientRect().bottom);
    assert.ok(bottom <= 800, `the list ends at ${bottom} on an 800 pixel screen`);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the Write and Text switches and the chapter menus are at least 44 pixels high', async () => {
  const { page, errors, close } = await textEditor({ width: 390, height: 800 });
  try {
    const small = await page.evaluate(() => [...document.querySelectorAll('.write-mode button, #views button, .ch .ic')]
      .filter(b => b.offsetParent && b.getBoundingClientRect().height < 44).map(b => b.textContent.trim() || b.getAttribute('aria-label')));
    assert.deepEqual(small, []);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('undo with the keyboard keeps the writer in the box they were typing in', async () => {
  const { page, errors, close } = await textEditor();
  try {
    await page.click('#script');
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' typo');
    await page.waitForTimeout(1700);
    await page.keyboard.type('\nMia (Shy, left): more');
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'script', 'the script keeps the focus after undo');
    await page.keyboard.type('X');
    assert.ok((await page.$eval('#script', t => t.value)).endsWith('typoX'), 'typing goes on in the script');
    await page.click('[data-a="writing"][data-v="cards"]');
    await page.waitForSelector('.step');
    await page.locator('.step textarea').nth(1).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' more');
    await page.waitForTimeout(1700);
    await page.keyboard.type(' again');
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(300);
    assert.equal(await page.evaluate(() => document.activeElement.tagName), 'TEXTAREA', 'a text box keeps the focus after undo');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});
