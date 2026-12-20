// Serves the editor on this PC for testing: npm start, then open http://localhost:8321
// Only this PC can reach it. Add -- --lan to let other devices on your network in too.

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..'), port = 8321, lan = process.argv.includes('--lan');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.zip': 'application/zip', '.webmanifest': 'application/manifest+json' };

http.createServer((req, res) => {
  const name = decodeURIComponent(new URL(req.url, 'http://x').pathname), file = path.join(root, name === '/' ? 'index.html' : name);
  const type = TYPES[path.extname(file)];
  if (!type || path.dirname(file) !== root || !fs.existsSync(file)) return res.writeHead(404).end('Not found');
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  fs.createReadStream(file).pipe(res);
}).listen(port, lan ? '0.0.0.0' : '127.0.0.1', () => console.log(`Editor running at http://localhost:${port}`));
