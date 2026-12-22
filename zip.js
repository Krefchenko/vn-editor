// A small zip reader and writer. Files are stored without compression, since most of a
// story's size is images and audio that are already compressed.

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// files: [[path, Uint8Array], ...]
export function writeZip(files, when = new Date()) {
  const parts = [], index = [];
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  const date = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  let offset = 0;
  const record = (size, write) => {
    const view = new DataView(new ArrayBuffer(size));
    write(view);
    return new Uint8Array(view.buffer);
  };
  for (const [path, data] of files) {
    const name = new TextEncoder().encode(path), crc = crc32(data);
    // These fields are the same in the file's own header and in the index at the end.
    const shared = (v, at) => {
      v.setUint16(at, 20, true);
      v.setUint16(at + 2, 0x0800, true); // names are UTF-8
      v.setUint16(at + 6, time, true);
      v.setUint16(at + 8, date, true);
      v.setUint32(at + 10, crc, true);
      v.setUint32(at + 14, data.length, true);
      v.setUint32(at + 18, data.length, true);
      v.setUint16(at + 22, name.length, true);
    };
    parts.push(record(30, v => { v.setUint32(0, 0x04034b50, true); shared(v, 4); }), name, data);
    const start = offset;
    index.push(record(46, v => { v.setUint32(0, 0x02014b50, true); v.setUint16(4, 20, true); shared(v, 6); v.setUint32(42, start, true); }), name);
    offset += 30 + name.length + data.length;
  }
  const indexSize = index.reduce((n, p) => n + p.length, 0);
  const end = record(22, v => {
    v.setUint32(0, 0x06054b50, true);
    v.setUint16(8, files.length, true);
    v.setUint16(10, files.length, true);
    v.setUint32(12, indexSize, true);
    v.setUint32(16, offset, true);
  });
  const all = new Uint8Array(offset + indexSize + 22);
  let at = 0;
  for (const p of [...parts, ...index, end]) { all.set(p, at); at += p.length; }
  return all;
}

// Returns Map(path -> Uint8Array). Also reads compressed zips, such as one made in Windows.
export async function readZip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), files = new Map();
  let end = bytes.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error(bytes[0] === 0x50 && bytes[1] === 0x4b ? 'This zip is damaged or incomplete.' : 'This is not a zip file.');
  let at = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    if (v.getUint32(at, true) !== 0x02014b50) throw new Error('This zip is damaged.');
    const method = v.getUint16(at + 10, true), crc = v.getUint32(at + 16, true), size = v.getUint32(at + 20, true);
    const nameSize = v.getUint16(at + 28, true), start = v.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameSize)).replaceAll('\\', '/');
    const from = start + 30 + v.getUint16(start + 26, true) + v.getUint16(start + 28, true);
    let data = bytes.slice(from, from + size);
    if (method === 8) data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else if (method !== 0) throw new Error('This zip uses a kind of compression the editor can’t read.');
    if (crc32(data) !== crc) throw new Error(`This zip is damaged (${name}).`);
    if (!name.endsWith('/')) files.set(name, data);
    at += 46 + nameSize + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return files;
}
