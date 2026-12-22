// Browser checks: going back to an earlier version must not replace the story unless it was kept first.
// The copy of the story is written to the version stores, which fail here as if the device were full.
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

// An editor with the sample story, where writes to the version stores fail from now on.
async function fullStorage() {
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 } });
  await context.addInitScript(() => localStorage.setItem('vn-welcomed', '1'));
  const page = await context.newPage();
  await page.goto(url);
  await page.waitForSelector('.step');
  await page.waitForTimeout(600);
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === 'history' || this.name === 'pieces') throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
      return put.apply(this, args);
    };
  });
  return { page, context };
}

async function openVersions(page) {
  await page.click('button.dots[data-a="storyMenu"]');
  await page.click('#pop button[data-pick="versions"]');
  await page.waitForSelector('#dlg[open] .hist');
}

test('going back does not replace the story when it cannot be kept as a version first', { skip }, async () => {
  const { page, context } = await fullStorage();
  try {
    await page.fill('#story', 'Draft title');
    await page.waitForTimeout(900);
    await openVersions(page);
    await page.locator('#dlg .ver').first().getByRole('button', { name: 'Go back to this version' }).click();
    await page.locator('#dlg button.pri').click();
    await page.waitForTimeout(1000);
    assert.equal(await page.inputValue('#story'), 'Draft title');
    assert.match(await page.textContent('#notice'), /couldn’t be kept as a version first/);
  } finally {
    await context.close();
  }
});

test('bringing back one scene does not replace it when the story cannot be kept first', { skip }, async () => {
  const { page, context } = await fullStorage();
  try {
    await page.click('button.sc:has-text("Pancakes first")');
    await page.fill('#title', 'Pancakes edited'); await page.waitForTimeout(900);
    await openVersions(page);
    await page.locator('#dlg .ver').first().getByRole('button', { name: 'Bring back one scene' }).click();
    await page.locator('#dlg .pick-scene', { hasText: 'Pancakes first' }).click();
    await page.waitForTimeout(1000);
    assert.equal(await page.locator('button.sc:has-text("Pancakes edited")').count(), 1);
    assert.match(await page.textContent('#notice'), /not replaced/);
  } finally {
    await context.close();
  }
});
