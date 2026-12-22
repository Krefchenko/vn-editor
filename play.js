// The play view: runs the story from a point the writer chose, with a bar above the picture.
// app.js passes in a host with what it needs (the stage, names, sound files, and what Edit this line does).

import { Runner } from './runner.js';

const tune = new Audio();
tune.loop = true;
const EFFECTS = ['shake', 'flash', 'fade'];
let open = null;

// The music pauses while the page is hidden, and carries on when it comes back.
document.addEventListener('visibilitychange', () => {
  if (!open) return;
  if (document.hidden) tune.pause();
  else if (open.playing !== 'none') tune.play().catch(() => {});
});
document.addEventListener('submit', ev => {
  const form = ev.target;
  if (!open || form.closest('#play') === null) return;
  ev.preventDefault();
  const value = form.querySelector('input').value;
  if (form.dataset.form === 'ask') open.answer(value);
  else open.setVar(form.dataset.var, value);
});

export class Play {
  constructor(story, host, from) {
    this.story = story;
    this.host = host;
    this.root = host.root;
    this.from = from;
    this.history = [];
    this.sfx = new Set();
    this.playing = 'none';
    this.editing = '';
    this.timer = 0;
    open = this;
    this.begin();
  }

  begin() {
    clearTimeout(this.timer);
    this.silence();
    this.history = [];
    this.runner = new Runner(this.story);
    this.root.classList.add('open');
    this.show(this.runner.start(this.from.id, this.from.step, this.from.box));
  }

  close() {
    clearTimeout(this.timer);
    this.silence();
    open = null;
    this.root.classList.remove('open', 'more');
    this.root.innerHTML = '';
  }

  silence() {
    for (const sound of this.sfx) sound.pause();
    this.sfx.clear();
    tune.pause();
    this.playing = 'none';
  }

  show(beat) {
    clearTimeout(this.timer);
    this.beat = beat;
    this.history.push({ type: beat.type, snap: this.runner.snapshot() });
    this.editing = '';
    this.root.innerHTML = `${this.bar()}<div class="screen">${this.screen(beat)}</div>`;
    this.root.querySelector('#hit, .opts form input, .opts button')?.focus({ preventScroll: true });
    for (const id of beat.sounds ?? []) this.sound(id);
    this.playMusic();
    if (beat.type === 'wait') this.timer = setTimeout(() => this.advance(), beat.seconds * 1000);
    if (beat.type === 'choice' && beat.seconds) this.timer = setTimeout(() => this.move(this.runner.timeOut()), beat.seconds * 1000);
  }

  // Moves on to the next beat. Nothing is redrawn when a key or tap does nothing.
  move(next) {
    if (next !== this.beat) this.show(next);
  }

  advance() {
    clearTimeout(this.timer);
    this.move(this.runner.advance());
  }

  choose(index) {
    this.move(this.runner.choose(index));
  }

  answer(text) {
    this.move(this.runner.answer(text));
  }

  finish(result) {
    this.move(this.runner.finishEvent(result));
  }

  // Goes back past any waits to the beat shown before. Restores what the story had then, variables included.
  back() {
    clearTimeout(this.timer);
    let at = this.history.length - 2;
    while (at >= 0 && this.history[at].type === 'wait') at--;
    if (at < 0) return;
    const { snap } = this.history[at];
    this.history.length = at;
    const next = this.runner.restore(snap);
    if (next) this.show(next);
  }

  // Taps and clicks on the play view.
  click(ev) {
    const t = ev.target;
    if (t.id === 'hit') return this.advance();
    const option = t.closest('[data-option]'), result = t.closest('[data-result]'), control = t.closest('[data-p]');
    if (option) return this.choose(+option.dataset.option);
    if (result) return this.finish(+result.dataset.result);
    switch (control?.dataset.p) {
      case 'close': return this.host.close();
      case 'back': return this.back();
      case 'restart': return this.begin();
      case 'edit': return this.host.edit(this.runner.scene, this.runner.step, this.runner.box);
      case 'info': this.root.classList.toggle('more'); return this.drawBar('[data-p=info]');
      case 'var': return this.editVar(control.dataset.var);
    }
  }

  // Keys. Nothing acts while a field is being typed in, except Escape cancelling a variable edit.
  key(ev) {
    const target = ev.target;
    if (target.tagName === 'INPUT') {
      if (ev.key === 'Escape' && target.form?.dataset.form === 'var') { ev.preventDefault(); this.cancelVar(); }
      return;
    }
    if (ev.key === 'Escape') return this.host.close();
    if (ev.key === 'ArrowLeft' || ev.key === 'Backspace') { ev.preventDefault(); return this.back(); }
    if (/^[1-9]$/.test(ev.key)) {
      const option = this.beat.type === 'choice' ? this.beat.options[+ev.key - 1] : null;
      if (option) { ev.preventDefault(); this.choose(option.index); }
      return;
    }
    // A focused button keeps its own Enter and Space, so Close or Back still work from the keyboard.
    if (target.closest('button') && target.id !== 'hit') return;
    if (['Enter', ' ', 'ArrowRight'].includes(ev.key) && (this.beat.type === 'text' || this.beat.type === 'wait')) {
      ev.preventDefault();
      this.advance();
    }
  }

  // Changing a variable keeps its kind: a number stays a number.
  setVar(name, text) {
    if (typeof this.runner.vars[name] === 'number') {
      const value = Number(text);
      if (text.trim() !== '' && Number.isFinite(value)) this.runner.vars[name] = value;
    } else this.runner.vars[name] = text;
    this.editing = '';
    this.drawBar();
    this.focusVar(name);
  }

  editVar(name) {
    this.editing = name;
    this.drawBar();
    const input = this.root.querySelector('.bar form input');
    input?.focus();
    input?.select();
  }

  cancelVar() {
    const name = this.editing;
    this.editing = '';
    this.drawBar();
    this.focusVar(name);
  }

  focusVar(name) {
    [...this.root.querySelectorAll('[data-p=var]')].find(b => b.dataset.var === name)?.focus({ preventScroll: true });
  }

  drawBar(focus = '') {
    this.root.querySelector('.bar').outerHTML = this.bar();
    if (focus) this.root.querySelector(focus)?.focus({ preventScroll: true });
  }

  bar() {
    const { runner: r } = this;
    const vars = Object.entries(r.vars).map(([name, value]) => this.editing === name
      ? `<form data-form="var" data-var="${this.host.esc(name)}"><input value="${this.host.esc(value)}" type="${typeof value === 'number' ? 'number' : 'text'}" step="any" aria-label="New value for ${this.host.esc(name)}"></form>`
      : `<button data-p="var" data-var="${this.host.esc(name)}" title="Change ${this.host.esc(name)}">${this.host.esc(name)}: ${this.host.esc(value)}</button>`).join('');
    return `<div class="bar"><button data-p="close">Close</button><button data-p="back"${this.canBack() ? '' : ' disabled'}>Back</button><button data-p="restart">Restart</button><button class="pri" data-p="edit">Edit this line</button><button class="more" data-p="info" aria-expanded="${this.root.classList.contains('more')}">Info</button><div class="info"><span>Music: ${this.host.esc(this.host.tuneName(r.music))}</span>${vars}</div></div>`;
  }

  canBack() {
    return this.history.slice(0, -1).some(h => h.type !== 'wait');
  }

  screen(beat) {
    const fx = (beat.effects ?? []).filter(e => EFFECTS.includes(e));
    const shake = fx.includes('shake') ? ' shake' : '';
    const overlays = fx.filter(e => e !== 'shake').map(e => `<i class="fx ${e}"></i>`).join('');
    const hit = beat.type === 'text' || beat.type === 'wait' ? '<button id="hit" aria-label="Next"></button>' : '';
    return `<div class="stage${shake}">${this.host.stage(this.runner, beat, true)}${overlays}${hit}</div>`;
  }

  sound(id) {
    const url = this.host.soundFile(id);
    if (!url) return;
    const sound = new Audio(url);
    this.sfx.add(sound);
    sound.onended = () => this.sfx.delete(sound);
    sound.play().catch(() => {});
  }

  playMusic() {
    const id = this.runner.music;
    if (id === this.playing) return;
    this.playing = id;
    tune.pause();
    const url = this.host.tuneFile(id);
    if (url) { tune.src = url; tune.play().catch(() => {}); }
  }
}
