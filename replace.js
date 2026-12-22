// Find and replace across the whole story. The matching and the changes are pure (tested in
// tests/replace.test.mjs). findAndReplace() shows the dialog for them.

import { clone } from './story.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`);
const WORD = '[\\p{L}\\p{M}\\p{N}_]';
const APOSTROPHES = ["'", '’', '‘'], QUOTES = ['"', '“', '”'];
const BRACES = /\{[^{}\n]*\}/g;

// A pattern for what the writer typed. Curly and straight quotes count as the same.
export function findPattern(find, { matchCase = false, wholeWords = false } = {}) {
  if (!find) return null;
  const chars = [...find], word = c => /[\p{L}\p{M}\p{N}_]/u.test(c);
  const body = chars.map(c => APOSTROPHES.includes(c) ? `[${APOSTROPHES.join('')}]` : QUOTES.includes(c) ? `[${QUOTES.join('')}]` : c.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('');
  // A word edge only matters where the search starts or ends with a letter or digit.
  const before = wholeWords && word(chars[0]) ? `(?<!${WORD})` : '', after = wholeWords && word(chars.at(-1)) ? `(?!${WORD})` : '';
  return new RegExp(before + body + after, matchCase ? 'gu' : 'giu');
}

// Where the pattern matches in a text. Nothing inside {names} counts.
export function matchesIn(text, pattern) {
  if (!pattern || !text) return [];
  const braces = [...text.matchAll(BRACES)].map(m => [m.index, m.index + m[0].length]);
  return [...text.matchAll(pattern)]
    .map(m => ({ start: m.index, end: m.index + m[0].length }))
    .filter(r => !braces.some(([a, b]) => r.start < b && a < r.end));
}

// With “Match capitals” off, a found word that began with a capital keeps one: mia → Anna, Mia → Anna.
export function replacement(found, to, matchCase) {
  if (matchCase || !to || !/^\p{Lu}/u.test(found) || !/^\p{Ll}/u.test(to)) return to;
  return to[0].toUpperCase() + to.slice(1);
}

export function replaceText(text, pattern, to, matchCase = false) {
  let out = '', at = 0;
  for (const r of matchesIn(text, pattern)) {
    out += text.slice(at, r.start) + replacement(text.slice(r.start, r.end), to, matchCase);
    at = r.end;
  }
  return out + text.slice(at);
}

const sceneTitle = (story, id) => story.scenes[id]?.title || 'Untitled scene';
const speakerName = (story, id) => id ? story.library.characters[id]?.name ?? id : 'Narrator';

// Every place with a match, in story order. A place is one text box, one choice prompt, one option,
// one scene title or one chapter name. path is where the text sits, so it can be changed.
function hitsOf(story, pattern) {
  const hits = [], add = (hit, text) => {
    const matches = matchesIn(text, pattern);
    if (matches.length) hits.push({ ...hit, text, matches });
  };
  for (const c of story.project.chapters) {
    add({ key: `chapter:${c.id}`, kind: 'chapter', chapter: c.id, scene: null, at: [c.scenes[0], 0, 0], path: ['name'], label: 'Name' }, c.name);
    for (const id of c.scenes) {
      const scene = story.scenes[id];
      add({ key: `title:${id}`, kind: 'title', scene: id, at: [id, 0, 0], path: ['title'], label: 'Scene title' }, scene.title);
      scene.steps.forEach((s, i) => {
        if (s.type === 'text') s.boxes.forEach((b, k) => add({ key: `text:${id}:${i}:${k}`, kind: 'text', scene: id, at: [id, i, k], path: ['steps', i, 'boxes', k, 'text'], label: speakerName(story, s.character) }, b.text));
        if (s.type === 'choice') {
          add({ key: `prompt:${id}:${i}`, kind: 'prompt', scene: id, at: [id, i, 0], path: ['steps', i, 'prompt'], label: 'Choice prompt' }, s.prompt);
          s.options.forEach((o, n) => add({ key: `option:${id}:${i}:${n}`, kind: 'option', scene: id, at: [id, i, 0], path: ['steps', i, 'options', n, 'text'], label: `Option ${n + 1}` }, o.text));
        }
      });
    }
  }
  return hits;
}

export function scan(story, find, options) {
  return hitsOf(story, findPattern(find, options));
}

// The story with the ticked places changed, as one new story. Only changed scenes and chapters are new
// objects, so the story before stays whole for undo.
export function replaceIn(story, ticked, find, to, options) {
  const pattern = findPattern(find, options), scenes = {}, names = {};
  let count = 0;
  for (const hit of hitsOf(story, pattern)) {
    if (!ticked.has(hit.key)) continue;
    count++;
    const value = replaceText(hit.text, pattern, to, options.matchCase);
    if (hit.kind === 'chapter') names[hit.chapter] = value;
    else {
      scenes[hit.scene] ??= clone(story.scenes[hit.scene]);
      let at = scenes[hit.scene];
      hit.path.slice(0, -1).forEach(k => { at = at[k]; });
      at[hit.path.at(-1)] = value;
    }
  }
  const chapters = story.project.chapters.map(c => c.id in names ? { ...c, name: names[c.id] } : c);
  return { count, story: { ...story, project: { ...story.project, chapters }, scenes: { ...story.scenes, ...scenes } } };
}

// The text around the first match, with every match in it marked.
function marked(text, matches) {
  const from = matches[0].start > 50 ? matches[0].start - 40 : 0, to = Math.min(text.length, from + 160);
  let out = from ? '…' : '', at = from;
  for (const m of matches) {
    if (m.start < from || m.end > to) continue;
    out += esc(text.slice(at, m.start)) + `<mark>${esc(text.slice(m.start, m.end))}</mark>`;
    at = m.end;
  }
  return out + esc(text.slice(at, to)) + (to < text.length ? '…' : '');
}

// The dialog. It finds as the writer types and changes only the ticked places, as one undo step.
// host: story() gives the story, commit(story) replaces it, open(sceneId, step, box) opens the editor.
export function findAndReplace(host) {
  const d = document.querySelector('#dlg');
  const q = { find: '', to: '', matchCase: false, wholeWords: false };
  let off = new Set(), shown = [], note = '', timer;
  d.className = 'wide find';
  d.innerHTML = `<div class="dbody">
<h2>Find and replace</h2>
<div class="fr-fields">
<label>Find<input id="frFind" type="search" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="A word or phrase"></label>
<label>Replace with<input id="frTo" type="text" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Leave empty to delete"></label>
</div>
<div class="fr-switches">
<label><input id="frCase" type="checkbox" role="switch"> Match capitals</label>
<label><input id="frWords" type="checkbox" role="switch"> Whole words</label>
</div>
<p class="hint" id="frCount" aria-live="polite"></p>
<div id="frHits"></div>
</div>
<div class="btns"><button class="out" data-fr="close">Close</button><button class="fr-go" id="frGo" data-fr="replace" disabled>Replace 0</button></div>`;
  const $ = sel => d.querySelector(sel);
  const ticked = () => shown.filter(h => !off.has(h.key));

  const sum = () => {
    const n = ticked().length;
    $('#frGo').textContent = `Replace ${n}`;
    $('#frGo').disabled = !n;
    $('#frCount').textContent = note || (!q.find ? 'Type a word or phrase to find it in the text, choices, scene titles and chapter names.'
      : shown.length ? `${shown.length} ${shown.length === 1 ? 'place' : 'places'} found, ${ticked().length} ticked` : 'Nothing found.');
  };
  const list = () => {
    const story = host.story();
    shown = scan(story, q.find, q);
    shown.forEach((h, n) => { h.n = n; });
    const groups = [];
    for (const h of shown) {
      const key = h.scene ?? h.key, last = groups.at(-1);
      if (last?.key === key) last.hits.push(h);
      else groups.push({ key, title: h.scene ? sceneTitle(story, h.scene) : 'Chapter name', hits: [h] });
    }
    $('#frHits').innerHTML = groups.map(g => `<section class="fr-group"><h3>${esc(g.title)}</h3>${g.hits.map(h => `<div class="fr-hit"><label class="fr-tick"><input type="checkbox" data-key="${esc(h.key)}" aria-label="Replace in ${esc(h.label)}"${off.has(h.key) ? '' : ' checked'}></label><button class="fr-open" data-n="${h.n}"><span class="fr-who">${esc(h.label)}</span>${marked(h.text, h.matches)}</button></div>`).join('')}</section>`).join('');
    sum();
  };

  d.onclick = e => {
    const open = e.target.closest('.fr-open'), go = e.target.closest('[data-fr]')?.dataset.fr;
    if (open) {
      const hit = shown[+open.dataset.n];
      d.close();
      return host.open(...hit.at);
    }
    if (go === 'close') return d.close();
    if (go === 'replace') {
      const done = replaceIn(host.story(), new Set(ticked().map(h => h.key)), q.find, q.to, q);
      host.commit(done.story);
      note = `Replaced ${done.count} ${done.count === 1 ? 'place' : 'places'}.`;
      off = new Set();
      list();
    }
  };
  d.oninput = e => {
    if (e.target.id === 'frTo') {
      q.to = e.target.value;
      return;
    }
    if (e.target.id !== 'frFind') return;
    q.find = e.target.value;
    note = '';
    // Replace waits for the list to catch up, so it never acts on the results of an older search.
    $('#frGo').disabled = true;
    clearTimeout(timer);
    timer = setTimeout(list, 120);
  };
  d.onchange = e => {
    const t = e.target;
    if (t.id === 'frCase' || t.id === 'frWords') {
      q[t.id === 'frCase' ? 'matchCase' : 'wholeWords'] = t.checked;
      note = '';
      list();
    } else if (t.dataset.key) {
      if (t.checked) off.delete(t.dataset.key);
      else off.add(t.dataset.key);
      note = '';
      sum();
    }
  };
  d.showModal();
  $('#frFind').focus();
  sum();
}
