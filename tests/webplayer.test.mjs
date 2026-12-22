import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toWebPage } from '../webplayer.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Reads the app's own files from disk, as the browser would from the app's folder.
const diskFetch = async name => fs.existsSync(path.join(root, name))
  ? new Response(fs.readFileSync(path.join(root, name), 'utf8'))
  : new Response('', { status: 404 });

const nasty = 'Hi </script><img src=x onerror="window.pwned=1"> “quotes” \'single\' `ticks` ${window.pwned} line\u2028break\u2029 🌙 <!-- not a comment -->';
const story = {
  project: { title: 'Odd </script> "title" <img onerror=x>', format: 3, start: 'one', variables: { name: 'Ana' }, chapters: [{ id: 'c1', name: 'One', scenes: ['one'] }] },
  library: {
    characters: { mia: { name: 'Mia </script>', color: '#ff0000', poses: { happy: { name: 'Happy', image: 'art/mia.svg' } } } },
    backgrounds: { hall: { name: 'Hall', image: 'art/hall.png' }, unused: { name: 'Unused', image: 'art/unused.png' } },
    music: { theme: { name: 'Theme', file: 'audio/theme.mp3' } },
    sounds: { ding: { name: 'Ding', file: 'audio/ding.wav' } },
  },
  scenes: {
    one: {
      id: 'one', title: 'One', background: 'hall', music: 'theme', next: '',
      steps: [
        { id: 's1', type: 'text', character: 'mia', pose: 'happy', position: 'center', background: '', music: '', boxes: [{ id: 'b1', text: nasty }] },
        { id: 's2', type: 'sound', sound: 'ding' },
      ],
    },
  },
};
const assets = new Map([
  ['art/hall.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])],
  ['art/mia.svg', new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>window.pwned=1</script></svg>')],
  ['art/unused.png', new Uint8Array([9, 9, 9])],
  ['audio/theme.mp3', new Uint8Array([0x49, 0x44, 0x33, 4])],
  ['audio/ding.wav', new Uint8Array([0x52, 0x49, 0x46, 0x46, 5])],
]);

async function makePage(s = story, a = assets, fetcher = diskFetch) {
  const real = globalThis.fetch;
  globalThis.fetch = fetcher;
  try { return await toWebPage(s, a); } finally { globalThis.fetch = real; }
}
const between = (html, open, close) => {
  const m = html.match(new RegExp(`${open}([\\s\\S]*?)${close}`));
  assert.ok(m, `missing ${open}`);
  return m[1];
};

test('gives a complete HTML page', async () => {
  const html = await makePage();
  assert.ok(html.startsWith('<!DOCTYPE html>'));
  assert.ok(html.trimEnd().endsWith('</html>'));
  assert.match(html, /<meta http-equiv="Content-Security-Policy" content="default-src 'none'/);
});

test('every script tag is closed exactly once, so story text cannot end one early', async () => {
  const html = await makePage();
  const opens = html.match(/<script[\s>]/g).length;
  const closes = html.match(/<\/script>/g).length;
  assert.equal(opens, closes);
  assert.equal(opens, 2);
  assert.ok(!html.includes('<!--'));
});

test('the story survives the round trip, including tricky characters', async () => {
  const html = await makePage();
  const data = JSON.parse(between(html, '<script id="data" type="application/json">', '</script>'));
  assert.deepEqual(data.story, JSON.parse(JSON.stringify({ project: story.project, library: story.library, scenes: story.scenes })));
  assert.equal(data.story.scenes.one.steps[0].boxes[0].text, nasty);
  assert.ok(!html.includes('\u2028') && !html.includes('\u2029'));
});

test('story text never appears as markup in the page', async () => {
  const html = await makePage();
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('<img onerror'));
  assert.equal(html.match(/<title>([^<]*)<\/title>/)[1], 'Odd &#60;/script&#62; &#34;title&#34; &#60;img onerror=x&#62;');
});

test('every picture and sound in the library goes in, as data URLs with the right type', async () => {
  const html = await makePage();
  const files = JSON.parse(between(html, '<script id="data" type="application/json">', '</script>')).files;
  assert.deepEqual(Object.keys(files).sort(), ['art/hall.png', 'art/mia.svg', 'art/unused.png', 'audio/ding.wav', 'audio/theme.mp3']);
  assert.ok(files['art/hall.png'].startsWith('data:image/png;base64,'));
  assert.ok(files['art/mia.svg'].startsWith('data:image/svg+xml;base64,'));
  assert.ok(files['audio/theme.mp3'].startsWith('data:audio/mpeg;base64,'));
  assert.ok(files['audio/ding.wav'].startsWith('data:audio/wav;base64,'));
  for (const [p, bytes] of assets) {
    if (!files[p]) continue;
    assert.deepEqual(Buffer.from(files[p].split(',')[1], 'base64'), Buffer.from(bytes));
  }
});

test('the page script is one plain module with no imports or exports left', async () => {
  const html = await makePage();
  const code = between(html, '<script type="module">', '</script>');
  assert.ok(!/^\s*(import|export)\b/m.test(code));
  assert.doesNotThrow(() => new Function(code));
  assert.ok(code.includes('class Runner'));
  assert.ok(code.includes('mountReader('));
  assert.ok(html.includes('.stage'));
});

test('a story with no pictures or sounds still makes a page', async () => {
  const html = await makePage({ ...story, library: { characters: {}, backgrounds: {}, music: {}, sounds: {} } }, new Map());
  const files = JSON.parse(between(html, '<script id="data" type="application/json">', '</script>')).files;
  assert.deepEqual(files, {});
});

test('a missing app file stops the copy with a clear message', async () => {
  await assert.rejects(makePage(story, assets, async name => name === 'reader.js' ? new Response('', { status: 404 }) : diskFetch(name)), /reader\.js could not be read/);
});
