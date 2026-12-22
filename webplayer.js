// Makes one HTML file that plays a story in any browser: the story, its pictures and sounds,
// and the reader, all inside the file. It needs no other file and no internet.

import { usedFiles } from './story.js';

const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml', wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg' };
// Read from the app’s own files, so the service worker serves them offline.
const CODE = ['runner.js', 'text.js', 'notes.js', 'reader.js'], STYLE = 'reader.css';

async function read(name) {
  const res = await fetch(name);
  if (!res.ok) throw new Error(`${name} could not be read`);
  return res.text();
}

// The page is one script, so the imports and exports between the modules are removed.
const inline = source => source.replace(/^import [^;]*;\s*$/gm, '').replace(/^export /gm, '');

// Converted in pieces, since a big picture is too long for one call.
function base64(bytes) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

// The story sits inside a script tag, so these characters become escapes that JSON.parse reads back.
const forScript = json => json.replace(/[<>&\u2028\u2029]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const forHtml = text => text.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);

// testers: the copy is for friends to test, so each line can be marked as unclear.
export async function toWebPage(story, assets, { testers = false } = {}) {
  const [runner, text, notes, reader, css] = await Promise.all([...CODE, STYLE].map(read));
  const files = {};
  for (const path of usedFiles(story.library)) {
    const bytes = assets.get(path);
    if (!bytes) continue;
    const kind = path.split('.').pop().toLowerCase();
    files[path] = `data:${TYPES[kind] ?? 'application/octet-stream'};base64,${base64(bytes)}`;
  }
  const data = forScript(JSON.stringify({ story: { project: story.project, library: story.library, scenes: story.scenes }, files, testers }));
  const title = forHtml(story.project.title || 'Untitled story');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; media-src data:">
<title>${title}</title>
<style>
${css}
</style>
</head>
<body>
<main id="reader"></main>
<script id="data" type="application/json">${data}</script>
<script type="module">
${inline(runner)}
${inline(text)}
${inline(notes)}
${inline(reader)}
mountReader(document.getElementById('reader'), JSON.parse(document.getElementById('data').textContent));
</script>
</body>
</html>
`;
}
