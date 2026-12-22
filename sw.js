// Keeps a copy of the editor on the iPad so it opens without internet.
// Change VERSION whenever any file below changes, or iPads keep the old one.
const VERSION = 'vn-editor-6';
const FILES = ['./', 'index.html', 'app.js', 'check.js', 'fit.js', 'help.js', 'maker.css', 'maker.js', 'notes.css', 'notes.js', 'play.js', 'reader-notes.js', 'reader.css', 'reader.js', 'readthrough.css', 'readthrough.js', 'replace.js', 'runner.js', 'script.js', 'scriptview.css', 'scriptview.js', 'shelf.css', 'shelf.js', 'starter.js', 'store.js', 'story.js', 'style.css', 'sync.js', 'text.js', 'variable-uses.js', 'versions.css', 'versions.js', 'webplayer.js', 'zip.js', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png', 'sample-story.zip'];

self.addEventListener('install', e => e.waitUntil(
  caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('vn-editor-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit ?? fetch(e.request)));
});
