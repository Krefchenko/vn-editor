// The reader inside a story's web copy. It plays the way the editor's preview does.
// webplayer.js puts this file in the copy with its imports removed, so it can only use
// what runner.js and text.js define, and nothing else.

import { Runner } from './runner.js';
import { plain } from './text.js';

const LETTER_MS = 28;
const EFFECTS = ['shake', 'flash', 'fade'];
const ICONS = {
  back: 'M15 6l-6 6 6 6',
  history: 'M4 6h16M4 12h16M4 18h10',
  sound: 'M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 0 1 0 6',
  mute: 'M4 9h4l5-4v14l-5-4H4zM17 9l5 6M22 9l-5 6',
};
// Same rule as fitStyle in fit.js: the feet stay on one line, and scaling grows up from there.
const fitStyle = pose => {
  const size = Number.isFinite(pose?.fit?.size) ? pose.fit.size : 1;
  const lift = Number.isFinite(pose?.fit?.lift) ? pose.fit.lift : 0;
  return `translateY(${-lift}%) scale(${size})`;
};
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids.filter(Boolean));
  return node;
};
// The drawings are fixed in this file, never story text.
const icon = name => el('span', { className: 'icon', innerHTML: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>` });

// Writers can use ***both***, **bold** and *italic*. Each piece keeps its style, so it can be typed out.
const STYLES = [
  [/\*\*\*(\S(?:.*?\S)?)\*\*\*/, { b: true, i: true }],
  [/\*\*(\S(?:.*?\S)?)\*\*/, { b: true }],
  [/\*(\S(?:.*?\S)?)\*/, { i: true }],
];
const pieces = (text, rules = STYLES, style = {}) => {
  if (!rules.length) return text ? [{ t: text, ...style }] : [];
  const [rule, add] = rules[0];
  return text.split(rule).flatMap((part, n) => pieces(part, rules.slice(1), n % 2 ? { ...style, ...add } : style));
};
const piece = ({ t, b, i }) => {
  let node = document.createTextNode(t);
  if (i) node = el('em', {}, node);
  if (b) node = el('strong', {}, node);
  return node;
};
const formatted = text => pieces(text).map(piece);
// The first count letters of a line, with their styles.
const partial = (parts, count) => {
  const out = [];
  for (const p of parts) {
    if (count <= 0) break;
    out.push(piece({ ...p, t: p.t.slice(0, count) }));
    count -= p.t.length;
  }
  return out;
};

let typing = null; // the line being typed out, as { finish }

function typeOut(parts, host) {
  const total = parts.reduce((n, p) => n + p.t.length, 0);
  let count = 0, timer = 0;
  const paint = () => host.replaceChildren(...partial(parts, count));
  typing = { finish: () => { clearTimeout(timer); typing = null; count = total; paint(); } };
  if (!total || reduced()) return typing.finish();
  const tick = () => {
    count++;
    paint();
    if (count < total) timer = setTimeout(tick, LETTER_MS);
    else typing = null;
  };
  timer = setTimeout(tick, LETTER_MS);
}

export function mountReader(root, { story, files }) {
  const { project, library } = story;
  const title = project.title || 'Untitled story';
  const key = `vn-story:${title}`;
  let runner = null, beat = null, back = [], log = [], playing = 'none', unlocked = false, muted = false, waitTimer = 0;
  const tune = new Audio();
  tune.loop = true;

  const picture = (path, cls) => path && files[path] ? el('img', { className: cls, src: files[path], alt: '', draggable: false }) : null;
  const speaker = id => plain(library.characters[id]?.name ?? id);

  // ---------- the parts of the page ----------
  const firstPicture = picture(library.backgrounds[story.scenes[project.start]?.background]?.image, 'cover-art');
  const start = el('button', { textContent: 'Start', onclick: () => startStory() });
  const resume = el('button', { textContent: 'Continue', onclick: () => continueStory() });
  resume.hidden = !load();
  // As on the Godot title screen, the button that makes most sense is the coloured one.
  start.className = resume.hidden ? 'pri' : 'out';
  resume.className = resume.hidden ? 'out' : 'pri';
  const cover = el('section', { className: 'cover' }, firstPicture, el('div', { className: 'shade' }),
    el('div', { className: 'column' }, el('h1', { textContent: title }), resume, start));

  const layer = el('div', { className: 'layer' });
  const backButton = el('button', { onclick: () => goBack() }, icon('back'), el('span', { textContent: 'Back' }));
  const logButton = el('button', { onclick: () => openLog(true) }, icon('history'), el('span', { textContent: 'History' }));
  const soundButton = el('button', { onclick: () => toggleSound() }, icon('sound'), el('span', { textContent: 'Mute' }));
  const bar = el('div', { className: 'bar' }, el('div', { className: 'group' }, backButton), el('div', { className: 'group' }, logButton, soundButton));
  const logList = el('ol');
  const logEmpty = el('p', { textContent: 'Nothing yet.' });
  const logPanel = el('section', { className: 'log', hidden: true },
    el('h2', { textContent: 'History' }), logEmpty, logList,
    el('button', { className: 'pri', textContent: 'Close', onclick: () => openLog(false) }));
  const stage = el('div', { className: 'stage', tabIndex: -1, hidden: true }, layer, bar, logPanel);

  // ---------- saving ----------
  // Private browsing can refuse storage, and the story still plays without it.
  function save() {
    try { localStorage.setItem(key, JSON.stringify({ state: runner.snapshot(), back, log })); } catch {}
  }
  function load() {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  }
  function forget() {
    try { localStorage.removeItem(key); } catch {}
  }

  // ---------- starting, moving and going back ----------
  function startStory() {
    runner = new Runner(story);
    back = [];
    log = [];
    show(runner.start(project.start));
  }
  function continueStory() {
    const saved = load();
    runner = new Runner(story);
    const next = saved ? runner.restore(saved.state) : null;
    if (!next) return startStory();
    back = saved.back;
    log = saved.log;
    show(next);
  }
  // Records where the reader is before a beat is passed, so Back can return to it.
  function move(line, step) {
    back.push({ snap: runner.snapshot(), log: log.length });
    if (line) log.push(line);
    show(step());
  }
  function advance() {
    if (typing) return typing.finish();
    if (beat.type === 'text') return move({ who: speaker(beat.character), text: plain(beat.text) }, () => runner.advance());
    if (beat.type === 'wait') return move(null, () => runner.advance());
  }
  function goBack() {
    const last = back.pop();
    if (!last) return;
    log.length = last.log;
    show(runner.restore(last.snap));
  }
  function pick(option) {
    move({ who: 'You', text: plain(option.text) }, () => runner.choose(option.index));
  }
  function answer(text) {
    const said = text.trim() || beat.default;
    move({ who: 'You', text: said }, () => runner.answer(text));
  }
  function finish(won) {
    move({ text: `${beat.name}: ${won ? 'won' : 'lost'}` }, () => runner.finishEvent(won ? 1 : 0));
  }

  // ---------- showing a beat ----------
  function show(next) {
    typing?.finish();
    clearTimeout(waitTimer);
    beat = next;
    cover.hidden = true;
    stage.hidden = false;
    if (beat.type === 'end') forget();
    else save();
    draw();
    syncMusic();
    for (const id of beat.sounds ?? []) playSound(id);
    for (const name of beat.effects ?? []) effect(name);
    if (beat.type === 'wait') waitTimer = setTimeout(advance, beat.seconds * 1000);
    backButton.disabled = !back.length;
    (layer.querySelector('input, .opts button') ?? stage).focus({ preventScroll: true });
  }

  function draw() {
    const parts = [picture(library.backgrounds[runner.background]?.image, 'back')];
    for (const [id, at] of Object.entries(runner.cast)) {
      const dim = beat.character && beat.character !== id ? ' dim' : '';
      const pose = library.characters[id]?.poses?.[at.pose];
      const who = el('div', { className: `who ${at.position}${dim}` }, picture(pose?.image, ''));
      who.style.transform = fitStyle(pose);
      parts.push(who);
    }
    const mood = story.scenes[runner.scene]?.mood;
    if (mood) parts.push(el('i', { className: `mood ${mood}` }));
    if (beat.type === 'text') parts.push(talk(beat));
    if (beat.type === 'choice') parts.push(options(el('p', {}, ...formatted(beat.prompt)), ...beat.options.map(o => el('button', { textContent: plain(o.text) || '…', onclick: () => pick(o) }))));
    if (beat.type === 'event') parts.push(options(el('p', { textContent: `A minigame goes here: ${beat.name}` }),
      el('button', { textContent: 'Pretend I won', onclick: () => finish(true) }), el('button', { textContent: 'Pretend I lost', onclick: () => finish(false) })));
    if (beat.type === 'ask') parts.push(askBox(beat));
    if (beat.type === 'end') parts.push(options(el('p', { textContent: 'The end' }), el('button', { textContent: 'Read again', onclick: () => startStory() })));
    layer.replaceChildren(...parts.filter(Boolean));
  }
  const options = (...kids) => el('div', { className: 'opts' }, ...kids);

  // The name tag sits above the text box, so it is never cut off by the box.
  function talk(b) {
    const who = library.characters[b.character];
    const color = /^#[0-9a-f]{6}$/i.test(who?.color ?? '') ? who.color : '#2440e0';
    const line = el('span');
    typeOut(pieces(b.text || '…'), line);
    const tag = b.character ? el('div', { className: 'speaker' }, ...formatted(who?.name ?? b.character)) : null;
    if (tag) tag.style.background = color;
    return el('div', { className: 'talk' }, tag, el('div', { className: 'say' }, line));
  }

  function askBox(b) {
    const input = el('input', { type: 'text', value: b.default, autocomplete: 'off', enterKeyHint: 'done' });
    input.setAttribute('aria-label', plain(b.prompt) || 'Your answer');
    return el('form', { className: 'opts', onsubmit: e => { e.preventDefault(); answer(input.value); } },
      el('p', {}, ...formatted(b.prompt)), input, el('button', { textContent: 'Done' }));
  }

  // ---------- sound ----------
  // Audio can only start after the first tap or key press.
  function unlock() {
    unlocked = true;
    syncMusic();
  }
  function syncMusic() {
    if (!unlocked || !runner || runner.music === playing) return;
    playing = runner.music;
    tune.pause();
    const src = files[library.music[playing]?.file];
    if (src) {
      tune.src = src;
      tune.play().catch(() => {});
    }
  }
  function playSound(id) {
    const src = files[library.sounds[id]?.file];
    if (src && unlocked && !muted) new Audio(src).play().catch(() => {});
  }
  function toggleSound() {
    muted = !muted;
    tune.muted = muted;
    soundButton.lastChild.textContent = muted ? 'Unmute' : 'Mute';
    soundButton.setAttribute('aria-pressed', String(muted));
  }

  function effect(name) {
    if (!EFFECTS.includes(name) || reduced()) return;
    stage.classList.remove(...EFFECTS);
    void stage.offsetWidth; // so the same effect can play again
    stage.classList.add(name);
  }

  // ---------- history and keys ----------
  function openLog(open) {
    logPanel.hidden = !open;
    if (!open) return stage.focus({ preventScroll: true });
    logList.replaceChildren(...log.map(entry => el('li', {}, entry.who ? el('b', { textContent: `${entry.who}: ` }) : null, entry.text)));
    logEmpty.hidden = log.length > 0;
    logList.scrollTop = logList.scrollHeight;
    logPanel.querySelector('.pri').focus({ preventScroll: true });
  }

  // Space and Enter go on when a button isn't focused, so a focused button keeps its own key.
  document.addEventListener('keydown', e => {
    if (stage.hidden) return;
    if (!logPanel.hidden) {
      if (e.key === 'Escape') openLog(false);
      return;
    }
    if (e.target.closest?.('input')) return;
    const typed = beat.type === 'text' || beat.type === 'wait';
    if (typed && (e.key === 'ArrowRight' || e.key === 'ArrowDown' || ((e.key === ' ' || e.key === 'Enter') && !e.target.closest?.('button')))) {
      e.preventDefault();
      return advance();
    }
    if (typed && (e.key === 'ArrowLeft' || e.key === 'ArrowUp')) {
      e.preventDefault();
      return goBack();
    }
    if (!typed && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      const buttons = [...layer.querySelectorAll('.opts button')];
      const at = buttons.indexOf(document.activeElement), step = e.key === 'ArrowDown' ? 1 : -1;
      e.preventDefault();
      buttons[Math.min(Math.max(at + step, 0), buttons.length - 1)]?.focus();
    }
  });
  stage.addEventListener('click', e => {
    if (!e.target.closest('button, input, form, .log')) advance();
  });
  for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, unlock, { once: true });

  root.replaceChildren(cover, stage);
}
