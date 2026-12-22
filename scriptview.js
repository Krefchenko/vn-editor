// The Text view of the Write screen: a whole scene as one script, with helpers above and problems below.
// app.js gives it a host with what it needs (the story, the current scene, change, select and a few actions).

import { fromScript, toScript } from './script.js';

// The script the writer last had for each scene object. Undo brings back a scene object, so its text comes back exactly.
const texts = new WeakMap();
let shown = null, shownId = null, found = { problems: [], lines: [] };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`);
const $ = s => document.querySelector(s);

// A scene with one empty line and no words is shown empty, so the placeholder can say what to type.
// Its background and music are kept when text is typed, because a script without them keeps them.
const blank = scene => scene.steps.length === 1 && scene.steps[0].type === 'text' && !scene.steps[0].character
  && scene.steps[0].boxes.length === 1 && scene.steps[0].boxes[0].text === '' && !scene.title && !scene.next;
export const scriptFor = (scene, story) => texts.get(scene) ?? (blank(scene) ? '' : toScript(scene, story));
export const remember = (scene, text) => texts.set(scene, text);

export const writeSwitch = mode => `<div class="seg write-mode" role="group" aria-label="How to write">`
  + `<button data-a="writing" data-v="cards" aria-pressed="${mode === 'cards'}">Cards</button>`
  + `<button data-a="writing" data-v="text" aria-pressed="${mode === 'text'}">Text</button></div>`;

// Where the line starts in the text, counting from line 1.
const lineStart = (text, line) => text.split('\n').slice(0, line - 1).reduce((at, l) => at + l.length + 1, 0);

export function drawText(host) {
  const story = host.story(), scene = host.scene(), sameScene = shownId === host.sceneId();
  const hadFocus = document.activeElement?.id === 'script', before = $('#script')?.value ?? '';
  if (!$('#script') || shown !== scene) {
    $('#list').innerHTML = writeSwitch('text')
      + '<div class="pane"><textarea id="script" class="script" aria-label="Scene script" spellcheck="true" placeholder="Type the first line. Start with a name and a colon for dialogue, such as Mia: Hello"></textarea>'
      + '<ol id="probs" class="probs" aria-label="Problems"></ol>'
      + '<p class="how"><button data-s="help">How this works</button></p></div>';
    const ta = $('#script');
    ta.value = scriptFor(scene, story);
    shown = scene;
    shownId = host.sceneId();
    found = fromScript(ta.value, scene, story);
    ta.addEventListener('input', () => typed(host));
    ta.addEventListener('keydown', e => keys(host, e));
    ta.addEventListener('blur', close);
    ta.addEventListener('click', () => { follow(host); suggest(host); });
    ta.addEventListener('keyup', e => /^(Arrow|Home|End|Page)/.test(e.key) && follow(host));
    $('.pane').addEventListener('click', e => tapped(host, e));
    // After undo or redo, the cursor goes to the first change, which stays in view.
    const at = sameScene ? commonStart(before, ta.value) : 0;
    ta.setSelectionRange(at, at);
    if (hadFocus) ta.focus({ preventScroll: true });
    grow(ta);
    if (sameScene && at) reveal(ta);
  }
  problems(host);
}

// Where two texts first differ.
function commonStart(a, b) {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return i;
}

// Scrolls the list so the cursor line is in its upper part, not under the helper bar.
function reveal(ta) {
  const list = $('#list'), y = caretAt(ta).y - list.getBoundingClientRect().top;
  if (y < 80 || y > list.clientHeight - 160) list.scrollTop += y - list.clientHeight * 0.4;
}

// Every change parses the text at once. The scene is replaced through change(), keyed so typing is one undo step.
function typed(host, quiet = false) {
  const ta = $('#script'), before = host.scene();
  found = fromScript(ta.value, before, host.story());
  host.change(s => Object.assign(s, found.scene), 'script' + host.sceneId());
  remember(host.scene(), ta.value);
  shown = host.scene();
  shownId = host.sceneId();
  $('#title').value = host.scene().title;
  grow(ta);
  follow(host);
  problems(host);
  quiet ? close() : suggest(host);
}

// The preview and Play from here follow the line the cursor is on.
function follow(host) {
  const ta = $('#script');
  if (!ta) return;
  const line = ta.value.slice(0, ta.selectionStart).split('\n').length - 1;
  const [step, box] = found.lines[line] ?? [0, 0];
  host.select(step, box);
}

function problems(host) {
  const list = $('#probs');
  if (!list) return;
  list.innerHTML = found.problems.map(p => `<li><button data-s="line" data-line="${p.line}">Line ${p.line}: ${esc(p.message)}</button>${action(p)}</li>`).join('');
}

const action = p => {
  if (p.missing?.kind === 'character') return `<button class="out" data-s="addSpeaker" data-name="${esc(p.missing.name)}">Add ${esc(p.missing.name)}</button>`;
  if (p.missing?.kind === 'variable') return `<button class="out" data-s="addVariable" data-name="${esc(p.missing.name)}" data-text="${p.missing.text ? 1 : 0}">Add ${esc(p.missing.name)}</button>`;
  if (p.missing?.kind === 'scene') return `<button class="out" data-s="makeScene" data-name="${esc(p.missing.name)}">Make this scene</button>`;
  return '';
};

function tapped(host, e) {
  const b = e.target.closest('[data-s]');
  if (!b) return;
  const ta = $('#script');
  if (b.dataset.s === 'help') return host.openHelp();
  if (b.dataset.s === 'line') {
    const at = lineStart(ta.value, +b.dataset.line), list = $('#list');
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(at, at);
    // The text box grows with its text, so the list scrolls to bring the line near its top.
    list.scrollTop += ta.getBoundingClientRect().top - list.getBoundingClientRect().top + (+b.dataset.line - 2) * parseFloat(getComputedStyle(ta).lineHeight);
    return follow(host);
  }
  if (b.dataset.s === 'addSpeaker') host.addSpeaker(b.dataset.name, ta.value);
  if (b.dataset.s === 'makeScene') host.makeScene(b.dataset.name);
  if (b.dataset.s === 'addVariable') host.addVariable(b.dataset.name, b.dataset.text === '1', ta.value);
  remember(host.scene(), ta.value);
  shown = host.scene();
  found = fromScript(ta.value, host.scene(), host.story());
  problems(host);
}

// The # Title line and the title field show the same title.
const withTitle = (text, title) => {
  const lines = text.split('\n'), has = lines[0] === '#' || !!lines[0]?.startsWith('# ');
  if (title) has ? lines[0] = '# ' + title : lines.unshift('# ' + title);
  else if (has) lines.shift();
  return lines.join('\n');
};
// Called when the title field changes, so the script's title line follows it.
export function syncTitle(host) {
  const ta = $('#script');
  if (!ta || shownId !== host.sceneId()) return;
  const want = withTitle(ta.value, host.scene().title);
  if (want === ta.value) return;
  ta.value = want;
  remember(host.scene(), want);
  shown = host.scene();
  found = fromScript(want, host.scene(), host.story());
  problems(host);
}

function grow(ta) {
  ta.style.height = 'auto';
  ta.style.height = ta.scrollHeight + 'px';
}

// ---------- helpers: the add bar in Text mode ----------
// Two rows like the Cards view: the speakers with their faces, then the steps. Each inserts a line with the part to change selected.
function items(host) {
  const story = host.story(), lib = story.library;
  const first = list => Object.values(list)[0]?.name ?? '';
  const speakers = Object.entries(lib.characters).map(([id, c]) => ({ id, label: c.name, insert: [c.name + ': ', [c.name.length + 2, c.name.length + 2]] }));
  speakers.push({ id: '', label: 'Narrator', insert: ['Narrator: ', [10, 10]] });
  const show = Object.values(lib.characters)[0];
  const variable = Object.keys(story.project.variables)[0] ?? 'points';
  const other = Object.keys(story.scenes).find(id => id !== host.sceneId()) ?? 'next_scene';
  return {
    speakers,
    rest: [
      ['Choice', ['? Question\n- First option\n- Second option', [2, 10]]],
      ['Background', [`@background ${first(lib.backgrounds)}`, [12, 12 + first(lib.backgrounds).length]]],
      ['Show', show ? [`@show ${show.name} (${Object.values(show.poses)[0]?.name ?? ''}, left)`, [6, 6 + show.name.length]] : ['@show Name (Pose, left)', [6, 10]]],
      ['Exit', [`@hide ${show?.name ?? 'Name'}`, [6, 6 + (show?.name ?? 'Name').length]]],
      ['Sound', [`@sound ${first(lib.sounds)}`, [7, 7 + first(lib.sounds).length]]],
      ['Pause', ['@wait 1', [6, 7]]],
      ['Effect', ['@effect shake', [8, 13]]],
      ['Ask', ['@ask name: What is your name?', [11, 30]]],
      ['Variable', [`@add ${variable} 1`, [5, 5 + variable.length]]],
      ['Jump', [`@jump ${other}`, [6, 6 + other.length]]],
      ['Gameplay', ['@play fishing -> ', [6, 13]]],
    ],
  };
}

export function drawHelpers(host) {
  const bar = $('#add'), all = items(host);
  bar.innerHTML = `<div class="line"><div class="speakers">${all.speakers.map((sp, i) => `<button class="cast" data-h="s${i}" aria-label="Speak as ${esc(sp.label)}">${host.face(sp.id)}${esc(sp.label)}</button>`).join('')}</div></div>`
    + `<div>${all.rest.map(([label], i) => `<button class="out" data-h="r${i}">${esc(label)}</button>`).join('')}</div>`;
  bar.onclick = e => {
    const b = e.target.closest('[data-h]');
    if (!b) return;
    const i = +b.dataset.h.slice(1);
    insert(host, b.dataset.h[0] === 's' ? all.speakers[i].insert : all.rest[i][1]);
  };
}

// Inserts at the cursor, on a line of its own, then selects the part to change.
function insert(host, [text, [from, to]]) {
  const ta = $('#script');
  if (!ta) return;
  ta.focus();
  const at = ta.selectionStart, pre = at === 0 || ta.value[at - 1] === '\n' ? '' : '\n';
  ta.setRangeText(pre + text + '\n', at, ta.selectionEnd, 'end');
  ta.setSelectionRange(at + pre.length + from, at + pre.length + to);
  ta.dispatchEvent(new Event('input'));
}

// ---------- suggestions while typing ----------
// A small list at the cursor. Enter picks only after the writer moved into the list, or just typed @ or ->.
const COMMANDS = ['background', 'music', 'mood', 'show', 'hide', 'sound', 'wait', 'effect', 'set', 'add', 'ask', 'jump', 'play', 'next'];
const PLACES = ['left', 'center', 'right', 'off'];
let hint = null, armed = false;

// The items for the text before the cursor on this line: [items, start of what they replace, typed just now].
function offers(host, before, story) {
  const lib = story.library, scenes = Object.entries(story.scenes).filter(([id]) => id !== host.sceneId());
  const names = list => Object.values(list).map(x => x.name);
  const sceneItems = prefix => scenes.filter(([id, sc]) => (id + ' ' + sc.title).toLowerCase().includes(prefix.toLowerCase()))
    .map(([id, sc]) => ({ label: sc.title || id, insert: id, note: id }));
  let m = before.match(/^@(\w*)$/);
  if (m) return [COMMANDS.filter(c => c.startsWith(m[1])).map(c => ({ label: '@' + c, insert: '@' + c + ' ', note: '' })), m[1].length + 1, before.endsWith('@')];
  m = before.match(/(?:->\s*|^@(?:jump|next)\s+)(\w*)$/);
  if (m) return [sceneItems(m[1]), m[1].length, /->\s*$/.test(before)];
  m = before.match(/^(@\w+\s+)?([^():]+?)\s*\(([^()]*)$/);
  if (m) {
    const seg = m[3].split(',').pop().trimStart(), who = Object.entries(lib.characters).find(([, c]) => c.name === m[2]);
    if (/^background /.test(seg)) return [Object.values(lib.backgrounds).filter(b => b.name.toLowerCase().startsWith(seg.slice(11).toLowerCase())).map(b => ({ label: b.name, insert: b.name, note: '' })), seg.slice(11).length, false];
    if (m[3].includes(',')) return [PLACES.filter(p => p.startsWith(seg)).map(p => ({ label: p, insert: p, note: '' })), seg.length, false];
    if (!who) return [[], 0, false];
    return [Object.entries(who[1].poses).filter(([, p]) => p.name.toLowerCase().startsWith(seg.toLowerCase())).map(([, p]) => ({ label: p.name, insert: p.name, note: '' })), seg.length, false];
  }
  m = before.match(/^([^():@?#\-\\]*)$/);
  if (m) return [names(lib.characters).filter(n => n.toLowerCase().startsWith(m[1].toLowerCase())).map(n => ({ label: n, insert: n + ': ', note: '' })), m[1].length, false];
  return [[], 0, false];
}

function suggest(host) {
  const ta = $('#script');
  if (!ta || ta.selectionStart !== ta.selectionEnd) return close();
  const at = ta.selectionStart, start = ta.value.lastIndexOf('\n', at - 1) + 1;
  const [items, back, fresh] = offers(host, ta.value.slice(start, at), host.story());
  if (!items.length) return close();
  hint = { items, at: at - back, end: at, index: 0 };
  armed = fresh;
  showHint(host, ta);
}

function showHint(host, ta) {
  if (!hint) return;
  let box = $('#hint');
  if (!box) { box = document.createElement('div'); box.id = 'hint'; box.setAttribute('role', 'listbox'); document.body.append(box); }
  box.innerHTML = hint.items.slice(0, 8).map((it, i) => `<button role="option" aria-selected="${i === hint.index}" data-i="${i}">${esc(it.label)}${it.note ? `<small>${esc(it.note)}</small>` : ''}</button>`).join('');
  box.onmousedown = e => e.preventDefault();
  box.onclick = e => { const b = e.target.closest('[data-i]'); if (b) pick(host, +b.dataset.i); };
  // The caret is moved up the list if it is too low, so the list shows below it.
  const list = $('#list'), low = caretAt(ta).y - list.getBoundingClientRect().top;
  if (low > list.clientHeight - 140) list.scrollTop += low - list.clientHeight * 0.4;
  box.hidden = false;
  const at = caretAt(ta), line = parseFloat(getComputedStyle(ta).lineHeight);
  box.style.left = Math.min(at.x, innerWidth - 260) + 'px';
  // Above the line when there is no room below it, so the last items are not off the screen.
  box.style.top = (at.y + box.offsetHeight > innerHeight ? Math.max(0, at.y - line - 4 - box.offsetHeight) : at.y) + 'px';
}

// Where the caret is on the screen, measured with a copy of the text box.
function caretAt(ta) {
  const mirror = document.createElement('div'), r = ta.getBoundingClientRect(), cs = getComputedStyle(ta);
  for (const k of ['font', 'lineHeight', 'letterSpacing', 'paddingTop', 'paddingLeft', 'paddingRight', 'width', 'whiteSpace', 'wordBreak']) mirror.style[k] = cs[k];
  mirror.style.cssText += ';position:fixed;visibility:hidden;white-space:pre-wrap;overflow-wrap:break-word';
  mirror.style.left = r.left + 'px';
  mirror.style.top = r.top + 'px';
  mirror.textContent = ta.value.slice(0, ta.selectionStart);
  const mark = document.createElement('span');
  mark.textContent = '|';
  mirror.append(mark);
  document.body.append(mirror);
  const x = r.left + mark.offsetLeft, y = r.top + mark.offsetTop - ta.scrollTop + parseFloat(cs.lineHeight) + 2;
  mirror.remove();
  return { x, y };
}

function close() {
  hint = null;
  armed = false;
  $('#hint')?.remove();
}

function keys(host, e) {
  if (!hint) return;
  const n = hint.items.length;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    armed = true;
    hint.index = (hint.index + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
    return showHint(host, $('#script'));
  }
  if (e.key === 'Tab' || (e.key === 'Enter' && armed)) {
    e.preventDefault();
    return pick(host, hint.index);
  }
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    close();
  }
}

// Replaces what was typed with the chosen item. Typing again brings the list back.
function pick(host, i) {
  const ta = $('#script'), it = hint.items[i];
  ta.setRangeText(it.insert, hint.at, hint.end, 'end');
  close();
  typed(host, true);
  ta.focus();
}
