// Notes from a reader: the message format, both ways, and the whole loop in the browser:
// make a copy for testing, mark two lines in it, share the message, paste it into the editor and open a line.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fromZip } from '../story.js';
import { parseShare, shareText } from '../notes.js';
import { plain } from '../text.js';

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

// ---------- the message, both ways ----------

const nasty = [
  { id: 't0002', title: 'Riverside “Summer”: part 2', speaker: 'Ren: the guard', line: 'He said: “no” [t9] and “yes”, then left.\nSecond  line', why: 'Who is “she”? Not sure.' },
  { id: 't0003', title: 'The old pier', speaker: '', line: 'Plain line with [brackets] and “quotes”', why: '' },
];

test('a message reads back with the same box ids, lines and reasons, even with nasty text', () => {
  const found = parseShare(shareText('Riverside “Summer”, the [sequel]', nasty));
  assert.deepEqual(found, [
    { id: 't0002', text: 'He said: “no” [t9] and “yes”, then left. Second line', why: 'Who is “she”? Not sure.' },
    { id: 't0003', text: 'Plain line with [brackets] and “quotes”', why: '' },
  ]);
});

test('the message is one bullet to a line, with the names free of curly quotes', () => {
  const lines = shareText('Riverside Summer', nasty).split('\n');
  assert.equal(lines[0], 'Riverside Summer, 2 unclear lines');
  assert.equal(lines.length, 3);
  assert.equal(lines[1], '• Riverside Summer: part 2, Ren: the guard: “He said: “no” [t9] and “yes”, then left. Second line” [t0002] Why: Who is “she”? Not sure.');
  assert.equal(lines[2], '• The old pier: “Plain line with [brackets] and “quotes”” [t0003]');
});

test('a single line reads 1 unclear line', () => {
  assert.equal(shareText('Harbour', [nasty[1]]).split('\n')[0], 'Harbour, 1 unclear line');
});

test('words around the lines are ignored when a message is pasted', () => {
  const pasted = [
    'hey, loved it! the bell rang.',
    'Riverside Summer, 2 unclear lines',
    '• Café, morning, Jo: “Wait.” [t0002] Why: who is she?',
    'a note with “quotes” and [nope]',
    '• Café, morning: “A line” [t0003]',
    '',
    'thanks!',
  ].join('\r\n');
  assert.deepEqual(parseShare(pasted), [
    { id: 't0002', text: 'Wait.', why: 'who is she?' },
    { id: 't0003', text: 'A line', why: '' },
  ]);
  assert.deepEqual(parseShare('nothing to see here'), []);
});

// ---------- the whole loop, in the browser ----------

let browser, server, url, dir;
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
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'partner-loop-'));
  browser = await chromium.launch();
});
after(async () => {
  await browser?.close();
  server?.close();
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

test('a reader marks two lines in a test copy, and the editor opens each one', { skip }, async () => {
  const sample = (await fromZip(sampleBytes)).story;
  const first = sample.scenes.cafe_morning.steps[1].boxes[0], second = sample.scenes.cafe_morning.steps[1].boxes[1];
  const firstText = plain(first.text), secondText = plain(second.text);

  // The editor, with the sample story.
  const editorContext = await browser.newContext({ viewport: { width: 1180, height: 820 }, acceptDownloads: true });
  await editorContext.addInitScript(() => localStorage.setItem('vn-welcomed', '1'));
  const editor = await editorContext.newPage();
  const errors = [];
  editor.on('pageerror', e => errors.push(String(e)));
  editor.on('dialog', d => { errors.push('A browser dialog appeared'); d.dismiss(); });
  await editor.goto(url);
  await editor.waitForSelector('.step');

  // Make the copy for friends to test.
  await editor.click('button[data-a="storyMenu"]');
  await editor.click('#pop button[data-pick="webpage"]');
  const [download] = await Promise.all([editor.waitForEvent('download'), editor.click('#dlg [data-m="testers"]')]);
  const copy = path.join(dir, 'copy.html');
  await download.saveAs(copy);

  // The reader marks the first two lines.
  const reader = await browser.newContext({ viewport: { width: 1180, height: 820 } });
  await reader.addInitScript(() => {
    window.sharedText = undefined;
    Object.defineProperty(navigator, 'share', { value: async data => { window.sharedText = data.text; }, configurable: true });
  });
  const friend = await reader.newPage();
  friend.on('pageerror', e => errors.push(String(e)));
  await friend.goto('file://' + copy);
  await friend.click('button:text-is("Start")');
  await friend.waitForFunction(t => document.querySelector('.say')?.textContent === t, firstText);
  await friend.click('.mark');
  await friend.keyboard.press('ArrowRight');
  await friend.waitForFunction(t => document.querySelector('.say')?.textContent === t, secondText);
  await friend.click('.mark');

  // Back on the title screen, the reader says why for the second line, and shares the list.
  await friend.reload();
  await friend.click('button:text-is("Unclear lines (2)")');
  await friend.fill('#reader > .log .marks li:nth-child(2) input', 'Who is she?');
  await friend.press('#reader > .log .marks li:nth-child(2) input', 'Enter');
  await friend.click('#reader > .log button:text-is("Share")');
  await friend.waitForFunction(() => window.sharedText !== undefined);
  const message = await friend.evaluate(() => window.sharedText);
  assert.deepEqual(parseShare(message), [
    { id: first.id, text: firstText, why: '' },
    { id: second.id, text: secondText, why: 'Who is she?' },
  ]);

  // The writer pastes the message, opens the second line, and sorts out the first.
  await editor.click('button[data-a="storyMenu"]');
  await editor.click('#pop button[data-pick="notes"]');
  await editor.fill('#notes-paste', 'Thanks, that was fun!\n' + message);
  await editor.click('#dlg [data-m="add"]');
  await editor.waitForFunction(() => document.querySelector('#dlg [role=status]')?.textContent === 'Added 2 lines.');
  await editor.click(`#dlg button[data-m="open:1"]`);
  await editor.waitForFunction(() => !document.querySelector('#dlg').open);
  assert.equal(await editor.evaluate(() => document.activeElement.id), 'tx1-1');
  assert.equal(await editor.evaluate(() => document.activeElement.value), second.text);

  await editor.click('button[data-a="storyMenu"]');
  assert.equal(await editor.locator('#pop button[data-pick="notes"]').textContent(), 'Notes from a reader (2)');
  await editor.click('#pop button[data-pick="notes"]');
  await editor.click('#dlg button[data-m="done:0"]');
  await editor.waitForFunction(() => document.querySelector('#dlg .notes-list')?.children.length === 1);
  await editor.click('#dlg [data-m="close"]');
  await editor.waitForFunction(() => !document.querySelector('#dlg').open);
  await editor.click('button[data-a="storyMenu"]');
  assert.equal(await editor.locator('#pop button[data-pick="notes"]').textContent(), 'Notes from a reader (1)');
  assert.deepEqual(errors, []);
  await editorContext.close();
  await reader.close();
});
