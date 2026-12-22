import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { crc32, readZip, writeZip } from '../zip.js';

const bytes = (text) => new TextEncoder().encode(text);
const text = (data) => new TextDecoder().decode(data);
// Deterministic bytes that are not just one repeated value, so a shifted or truncated copy is noticed.
const pattern = (size) => Uint8Array.from({ length: size }, (_, i) => (i * 131 + (i >> 8) * 7) & 255);

// Writes a zip with Python's zipfile, in its own temporary folder.
function pythonZip(entries, { deflate = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vn-zip-'));
  const out = path.join(dir, 'made-by-python.zip');
  const spec = path.join(dir, 'entries.json');
  fs.writeFileSync(spec, JSON.stringify(entries.map(([name, data]) => [name, Buffer.from(data).toString('base64')])));
  const script = `
import base64, json, sys, zipfile
entries = json.load(open(sys.argv[1]))
with zipfile.ZipFile(sys.argv[2], 'w', zipfile.${deflate ? 'ZIP_DEFLATED' : 'ZIP_STORED'}) as z:
    for name, data in entries:
        z.writestr(name, base64.b64decode(data))
`;
  execFileSync('python3', ['-I', '-c', script, spec, out]);
  const made = new Uint8Array(fs.readFileSync(out));
  fs.rmSync(dir, { recursive: true, force: true });
  return made;
}

// Where the central directory starts, and a view of the zip, for the tests that alter it.
function locate(zip) {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const end = zip.length - 22, central = v.getUint32(end + 16, true);
  return { central, end, v };
}

test('crc32 matches the standard check value', () => {
  assert.equal(crc32(bytes('123456789')), 0xcbf43926);
  assert.equal(crc32(new Uint8Array(0)), 0);
});

test('an empty file and a zip with no files round trip', async () => {
  const one = await readZip(writeZip([['story/empty.json', new Uint8Array(0)]]));
  assert.equal(one.get('story/empty.json').length, 0);
  const none = await readZip(writeZip([]));
  assert.equal(none.size, 0);
});

test('UTF-8 names round trip, including accents, spaces and non-Latin letters', async () => {
  const names = ['story/art/backgrounds/café.png', 'story/audio/music/Mi  ñu.ogg', 'story/chapters/ch01/東京.json'];
  const files = names.map((n, i) => [n, bytes(`file ${i}`)]);
  const back = await readZip(writeZip(files));
  assert.deepEqual([...back.keys()], names);
  for (const [n, data] of files) assert.deepEqual(back.get(n), data);
});

test('a 1 MB file round trips exactly', async () => {
  const data = pattern(1024 * 1024);
  const back = await readZip(writeZip([['story/art/big.png', data]]));
  assert.equal(back.get('story/art/big.png').length, data.length);
  assert.ok(back.get('story/art/big.png').every((b, i) => b === data[i]));
});

test('many files keep their order and contents', async () => {
  const files = Array.from({ length: 300 }, (_, i) => [`story/chapters/c/s${i}.json`, bytes(JSON.stringify({ i }))]);
  const back = await readZip(writeZip(files));
  assert.equal(back.size, 300);
  for (const [n, data] of files) assert.equal(text(back.get(n)), text(data));
});

test('a zip made by Python zipfile with deflate compression is read', async () => {
  const entries = [['story/project.json', bytes('{"title": "Deflated ' + 'x'.repeat(5000) + '"}')], ['story/art/café.txt', bytes('café')]];
  const back = await readZip(pythonZip(entries));
  for (const [n, data] of entries) assert.deepEqual(back.get(n), data);
});

test('a zip made by Python zipfile without compression is read', async () => {
  const entries = [['story/library.json', bytes('{}')], ['story/art/bin.dat', pattern(70000)]];
  const back = await readZip(pythonZip(entries, { deflate: false }));
  for (const [n, data] of entries) assert.deepEqual(back.get(n), data);
});

test('a folder entry in a zip is skipped and not returned as a file', async () => {
  const back = await readZip(pythonZip([['story/', new Uint8Array(0)], ['story/project.json', bytes('{}')]], { deflate: false }));
  assert.deepEqual([...back.keys()], ['story/project.json']);
});

test('a byte changed inside a file is reported as damaged, and names the file', async () => {
  const zip = writeZip([['story/project.json', bytes('{"title":"Keep me"}')]]);
  zip[50] ^= 0xff; // inside the stored data: 30 bytes of local header, then the 18-byte name
  await assert.rejects(readZip(zip), /damaged \(story\/project\.json\)/);
});

test('a wrong checksum in the central directory is reported as damaged', async () => {
  const zip = writeZip([['story/project.json', bytes('{}')]]);
  const { central, v, end } = locate(zip);
  assert.ok(end > central);
  v.setUint32(central + 16, 0x12345678, true);
  await assert.rejects(readZip(zip), /This zip is damaged/);
});

test('a broken central directory signature is reported as damaged', async () => {
  const zip = writeZip([['story/project.json', bytes('{}')]]);
  const { central, v } = locate(zip);
  v.setUint32(central, 0, true);
  await assert.rejects(readZip(zip), /This zip is damaged\./);
});

test('a zip with an unknown compression method is refused with a plain message', async () => {
  const zip = writeZip([['story/project.json', bytes('{}')]]);
  const { central, v } = locate(zip);
  v.setUint16(central + 10, 12, true); // 12 is bzip2
  await assert.rejects(readZip(zip), /kind of compression the editor can’t read/);
});

test('a zip cut off after its last file is refused, not read as partial', async () => {
  const zip = writeZip([['story/project.json', bytes('{"a":1}')], ['story/library.json', bytes('{"b":2}')]]);
  for (const cut of [1, 10, 60]) {
    // Cutting bytes off the end removes the end record, so the zip has to be refused.
    await assert.rejects(readZip(zip.subarray(0, zip.length - cut)), /This is not a zip file|damaged/);
  }
});

test('cut-off zip is described as damaged, not as not a zip file', async () => {
  const zip = writeZip([['story/project.json', bytes('{"a":1}')]]);
  await assert.rejects(readZip(zip.subarray(0, zip.length - 10)), /damaged/);
});

test('a file that is not a zip is refused', async () => {
  await assert.rejects(readZip(bytes('{"title": "This is JSON, not a zip"}')), /This is not a zip file\./);
  await assert.rejects(readZip(new Uint8Array(0)), /This is not a zip file\./);
  await assert.rejects(readZip(new Uint8Array(10)), /This is not a zip file\./);
});

test('a zip with a trailing comment is still read', async () => {
  const zip = writeZip([['story/project.json', bytes('{}')]]);
  const comment = bytes('a note added by a tool');
  const withComment = new Uint8Array(zip.length + comment.length);
  withComment.set(zip);
  withComment.set(comment, zip.length);
  const v = new DataView(withComment.buffer);
  v.setUint16(zip.length - 22 + 20, comment.length, true);
  const back = await readZip(withComment);
  assert.equal(text(back.get('story/project.json')), '{}');
});
