// The editor must open without internet, so every file it loads has to be in sw.js.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

const root = new URL('..', import.meta.url), read = f => fs.readFileSync(new URL(f, root), 'utf8');

test('every script and style is saved for offline use', () => {
  const saved = read('sw.js').match(/const FILES = \[(.*?)\]/s)[1];
  for (const f of fs.readdirSync(root)) if (/\.(js|css)$/.test(f) && f !== 'sw.js') assert.ok(saved.includes(`'${f}'`), `${f} is missing from FILES in sw.js`);
  for (const [, f] of saved.matchAll(/'([^']+)'/g)) assert.ok(f === './' || fs.existsSync(new URL(f, root)), `${f} is in sw.js but doesn’t exist`);
});
