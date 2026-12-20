import { Runner } from './runner.js';
import * as store from './store.js';
import { clone, fromZip, issues, links, newBox, newId, newOption, reachable, sceneIds, slug, toZip, FORMAT } from './story.js';

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`);
const icon = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const DOTS = `<span class="dots">${icon('M5 12h.01M12 12h.01M19 12h.01')}</span>`, CROSS = icon('M6 6l12 12M18 6 6 18');
const GRIP = `<button class="ic grip dots" aria-label="Drag to reorder">${icon('M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01')}</button>`;
const SPOTS = [['left', 'L', 'Left'], ['center', 'C', 'Middle'], ['right', 'R', 'Right'], ['off', 'Off', 'Off screen']];
const TYPES = { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg' };

// S is the story plus where the writer is in it. Scenes and the project are replaced on
// every change, never edited in place, so undo can simply keep the old ones.
let S, assets = new Map(), urls = new Map(), unexported = false;
let mode = 'edit', past = [], future = [], lastKey = '', lastTime = 0, player = null, popped = null;

// ---------- reading the story ----------
const scene = () => S.scenes[S.cur];
const people = () => S.library.characters, places = () => S.library.backgrounds, tunes = () => S.library.music;
const personName = id => id ? people()[id]?.name ?? id : 'Narrator';
const poseName = (id, pose) => people()[id]?.poses[pose]?.name ?? pose;
const sceneName = id => S.scenes[id]?.title || 'Untitled scene';
const tuneName = id => id === 'none' ? 'None' : tunes()[id]?.name ?? id;
const chapterOf = id => S.project.chapters.find(c => c.scenes.includes(id));
const stageAt = step => new Runner(S).lookAt(S.cur, step);

// ---------- changing the story ----------
// key groups quick repeats, such as typing, into one undo step and skips a full redraw.
function change(edit, key = '') {
  const now = Date.now();
  if (!key || key !== lastKey || now - lastTime > 1500) {
    past.push({ ...S });
    if (past.length > 200) past.shift();
  }
  lastKey = key; lastTime = now; future = []; unexported = true;
  S = { ...S, project: clone(S.project), scenes: { ...S.scenes, [S.cur]: clone(scene()) } };
  edit(scene());
  save();
  key ? refresh() : draw();
}
function travel(from, to) {
  if (!from.length) return;
  to.push({ ...S });
  S = { ...from.pop(), library: S.library };
  lastKey = ''; unexported = true;
  save(); draw();
}

let saveTimer, saving = Promise.resolve();
const viewState = () => ({ cur: S.cur, sel: S.sel, sub: S.sub, unexported });
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 250);
}
function saveNow() {
  clearTimeout(saveTimer);
  saving = saving.then(() => store.save(S, viewState())).then(() => notice(''), e => notice(`Your latest changes aren’t saved on this device (${e.message}). Export a copy now.`));
  return saving;
}
function notice(text) {
  $('#notice').textContent = text;
  $('#notice').hidden = !text;
}

// ---------- pictures ----------
function setAssets(next) {
  for (const url of urls.values()) URL.revokeObjectURL(url);
  assets = next;
  urls = new Map([...assets].map(([path, data]) => [path, URL.createObjectURL(new Blob([data], { type: TYPES[path.split('.').pop().toLowerCase()] ?? '' }))]));
}
const img = (path, cls = '') => urls.has(path) ? `<img class="${cls}" src="${urls.get(path)}" alt="" draggable="false">` : `<i class="${cls} blank"></i>`;
const sprite = (id, pose, cls) => img(people()[id]?.poses[pose]?.image, cls);
const face = (id, pose) => id ? `<span class="av">${sprite(id, pose ?? Object.keys(people()[id]?.poses ?? {})[0], '')}</span>` : `<span class="av">${icon('M6 8h12M6 12h12M6 16h7')}</span>`;
const place = (id, cls = 'bgth') => img(places()[id]?.image, cls);

// look is a Runner, which knows who is on stage; beat is what is being said or asked.
function stage(look, beat, live) {
  let h = place(look.background, 'back');
  for (const [id, at] of Object.entries(look.cast)) h += `<div class="who ${at.position}${beat?.character && beat.character !== id ? ' dim' : ''}">${sprite(id, at.pose, '')}</div>`;
  if (beat?.type === 'text') {
    const color = /^#[0-9a-f]{6}$/i.test(people()[beat.character]?.color) ? people()[beat.character].color : '#2440e0';
    h += `<div class="say">${beat.character ? `<b style="background:${color}">${esc(personName(beat.character))}</b>` : ''}${esc(beat.text) || '…'}</div>`;
  }
  const button = (attrs, text) => live ? `<button ${attrs}>${text}</button>` : `<span>${text}</span>`;
  if (beat?.type === 'choice') h += `<div class="opts"><p>${esc(beat.prompt)}</p>${beat.options.map(o => button(`data-option="${o.index}"`, esc(o.text) || '…')).join('')}</div>`;
  if (beat?.type === 'event') h += `<div class="opts"><p>Godot runs “${esc(beat.name)}” here</p>${live ? button('data-result="1"', 'Pretend the player won') + button('data-result="0"', 'Pretend the player lost') : ''}</div>`;
  if (beat?.type === 'end') h += `<div class="opts"><p>End of this path</p><button data-a="stop">Back to the editor</button></div>`;
  return h;
}
function beatOf(s, box) {
  if (s?.type === 'text') return { type: 'text', character: s.character, text: s.boxes[box]?.text };
  if (s?.type === 'choice') return { type: 'choice', prompt: s.prompt, options: s.options.map((o, index) => ({ index, text: o.text })) };
  if (s?.type === 'event') return s;
}

// ---------- drawing the editor ----------
const select = (a, options, value, label, extra = '') => `<select data-a="${a}" aria-label="${label}" ${extra}>${options.map(([v, text]) => `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(text)}</option>`).join('')}</select>`;
const sceneOptions = first => [['', first], ...sceneIds(S).map(id => [id, sceneName(id)])];
const tuneOptions = () => [['none', 'No music'], ...Object.keys(tunes()).map(id => [id, tuneName(id)])];
const varOptions = (value, before = []) => [...before, ...[...new Set([...Object.keys(S.project.variables), value].filter(Boolean))].map(v => [v, v]), ['+new', 'New variable…']];
const area = (id, a, value, hint, label) => `<textarea id="${id}" data-a="${a}" rows="1" placeholder="${hint}" aria-label="${label}">${esc(value)}</textarea>`;

function card(s, i) {
  const more = `<button class="ic" data-a="stepMenu" aria-label="Step options">${DOTS}</button>`;
  const who = `<button class="pick" data-a="character" aria-label="Character: ${esc(personName(s.character))}">${face(s.character, s.pose)}<span>${esc(personName(s.character))}</span></button>`;
  const row = html => `<div class="row">${GRIP}${html}${more}</div>`;
  let h = '';
  if (s.type === 'text') {
    const before = stageAt(i - 1);
    h = row(who + (s.character ? `<button class="pick pose" data-a="pose" aria-label="Pose: ${esc(poseName(s.character, s.pose))}"><span>${esc(poseName(s.character, s.pose))}</span></button><div class="seg" role="group" aria-label="Position">${SPOTS.map(([v, short, name]) => `<button data-a="position" data-v="${v}" aria-pressed="${s.position === v}" aria-label="${name}" title="${name}">${short}</button>`).join('')}</div>` : ''))
      + `<div class="row setup"><button class="pick" data-a="background" aria-label="Background for this group">${place(s.background || before.background)}<span>${s.background ? esc(places()[s.background]?.name ?? s.background) : 'Same background'}</span></button><div>${select('music', [['', `Same music (${tuneName(before.music)})`], ...tuneOptions()], s.music, 'Music for this group')}</div></div>`
      + s.boxes.map((b, k) => `<div class="tb" data-k="${k}">${area(`tx${i}-${k}`, 'text', b.text, 'Type the dialogue', `Text box ${k + 1} of ${s.boxes.length}`)}<button class="ic" data-a="boxMenu" aria-label="Options for text box ${k + 1}">${DOTS}</button></div>`).join('')
      + '<div><button class="add" data-a="addBox">Add text box</button></div>';
  }
  if (s.type === 'choice') {
    h = row('<b>Choice</b>') + area(`tx${i}-0`, 'prompt', s.prompt, 'Question or prompt', 'Choice prompt')
      + s.options.map((o, n) => `<div class="opt" data-n="${n}"><input id="op${i}-${n}" data-a="optionText" value="${esc(o.text)}" placeholder="What the player picks" aria-label="Option ${n + 1}">${select('optionTo', sceneOptions('Carry on below'), o.to, 'Goes to')}${select('optionIf', varOptions(o.if?.var, [['', 'Always shown']]).map(([v, t]) => [v, !v || v === '+new' ? t : `Only if ${v} ${v === o.if?.var ? `${o.if.op} ${o.if.value}` : '>= 1'}`]), o.if?.var ?? '', 'Condition')}<button class="ic" data-a="removeOption" aria-label="Remove option ${n + 1}">${CROSS}</button></div>`).join('')
      + '<div><button class="add" data-a="addOption">Add an option</button></div>';
  }
  if (s.type === 'background') h = row(`<b>Change background</b><button class="pick" data-a="background">${place(s.background)}<span>${esc(places()[s.background]?.name ?? s.background)}</span></button>`);
  if (s.type === 'hide') h = row(who + '<b>leaves the stage</b>');
  if (s.type === 'set') h = row(`<div class="w90">${select('op', [['add', 'Add'], ['set', 'Set']], s.op, 'Add or set')}</div><input id="nu${i}" class="w90" data-a="value" type="number" step="any" value="${esc(s.value)}" aria-label="Amount"><b>${s.op === 'set' ? 'as' : 'to'}</b><div class="w170">${select('var', varOptions(s.var), s.var, 'Variable')}</div>`);
  if (s.type === 'event') h = row('<b>Run gameplay in Godot</b>') + `<div class="row setup"><input id="ev${i}" data-a="name" value="${esc(s.name)}" placeholder="fishing_minigame" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Gameplay name"><div>${select('saveAs', varOptions(s.save_as, [['', 'Don’t save the result']]).map(([v, t]) => [v, v && v !== '+new' ? 'Save result as ' + t : t]), s.save_as, 'Save the result')}</div></div>`;
  return `<article class="step" data-i="${i}">${h}</article>`;
}

function drawSide() {
  const find = $('#find').value.trim().toLowerCase();
  const words = s => [s.title, ...s.steps.flatMap(x => [x.prompt, ...(x.boxes ?? x.options ?? []).map(b => b.text)])].join(' ').toLowerCase();
  const h = S.project.chapters.map((c, n) => {
    const ids = c.scenes.filter(id => !find || words(S.scenes[id]).includes(find));
    return ids.length ? `<h2>Chapter ${n + 1}: ${esc(c.name)}</h2>` + ids.map(id => `<button class="sc" data-a="open" data-id="${esc(id)}" aria-current="${id === S.cur}">${place(S.scenes[id].background)}<span>${esc(sceneName(id))}</span></button>`).join('') : '';
  }).join('');
  $('#scenes').innerHTML = h || '<p>No scenes match.</p>';
}

// The parts that follow the cursor. Leaves the text boxes alone, so typing isn't disturbed.
function refresh() {
  const s = scene(), now = s.steps[S.sel], found = issues(S).length, look = stageAt(S.sel);
  $('#stage').innerHTML = stage(look, beatOf(now, S.sub));
  $('#views').innerHTML = [['edit', 'Write'], ['map', 'Map'], ['check', 'Check']].map(([v, t]) => `<button data-a="view" data-v="${v}" aria-pressed="${mode === v}">${t}${v === 'check' && found ? `<span class="count">${found}</span>` : ''}</button>`).join('');
  $('#undo').disabled = !past.length;
  $('#redo').disabled = !future.length;
  $('#where').innerHTML = `<span>Step ${Math.min(S.sel + 1, s.steps.length)} of ${s.steps.length}${now?.type === 'text' ? `, text ${S.sub + 1} of ${now.boxes.length}` : ''}</span><span>Music: ${esc(tuneName(look.music))}</span>`;
  $('#backup').textContent = unexported ? 'You have changes that aren’t exported yet.' : 'Everything is exported.';
  $$('.step').forEach(e => e.classList.toggle('on', +e.dataset.i === S.sel));
  $$('.tb').forEach(e => e.classList.toggle('on', +e.dataset.k === S.sub && +e.closest('.step').dataset.i === S.sel));
}

function draw() {
  if (!scene()) S.cur = sceneIds(S)[0];
  const s = scene(), top = $('#list').scrollTop;
  S.sel = Math.max(0, Math.min(S.sel, s.steps.length - 1));
  S.sub = Math.max(0, Math.min(S.sub, (s.steps[S.sel]?.boxes?.length ?? 1) - 1));
  $('#story').value = S.project.title;
  $('#title').value = s.title;
  $('#app').classList.toggle('wide', mode !== 'edit');
  drawSide();
  $('#list').innerHTML = `<div class="set"><label>Background<button class="pick" data-a="background" data-scene>${place(s.background)}<span>${esc(places()[s.background]?.name ?? 'Choose')}</span></button></label><label>Music${select('music', [['', 'Keep what’s playing'], ...tuneOptions()], s.music, 'Music', 'data-scene')}</label></div>`
    + s.steps.map(card).join('')
    + `<div class="end"><label>When this scene ends, go to${select('next', sceneOptions('Nowhere, unless a choice leads on'), s.next, 'Next scene')}</label><label>Scene name in Godot<input id="sid" value="${esc(S.cur)}" autocapitalize="off" autocorrect="off" spellcheck="false"></label></div>`;
  $('#list').scrollTop = top;
  $$('textarea').forEach(grow);
  $('#people').innerHTML = [...Object.keys(people()), ''].map(id => `<button class="cast" data-a="addGroup" data-v="${esc(id)}" aria-label="New group for ${esc(personName(id))}">${face(id)}${esc(personName(id))}</button>`).join('');
  if (mode === 'map') drawMap();
  if (mode === 'check') drawCheck();
  refresh();
}
function grow(t) {
  if (CSS.supports('field-sizing', 'content')) return;
  t.style.height = 'auto';
  t.style.height = t.scrollHeight + 'px';
}

function drawMap() {
  const chapter = chapterOf(S.cur), first = chapter.scenes.includes(S.project.start) ? S.project.start : chapter.scenes[0];
  const depth = { [first]: 0 }, queue = [first], ok = reachable(S), rows = [], at = {};
  while (queue.length) {
    const id = queue.shift();
    if (chapter.scenes.includes(id)) for (const to of links(S.scenes[id])) if (!(to in depth) && S.scenes[to]) { depth[to] = depth[id] + 1; queue.push(to); }
  }
  for (const id in depth) (rows[depth[id]] ??= []).push(id);
  const tallest = Math.max(...rows.map(r => r.length)), loose = chapter.scenes.filter(id => !(id in depth));
  rows.forEach((r, d) => r.forEach((id, n) => at[id] = [d * 218, (n + (tallest - r.length) / 2) * 140]));
  loose.forEach((id, n) => at[id] = [n * 178, tallest * 140 + 24]);
  const width = Math.max(rows.length * 218, loose.length * 178), height = tallest * 140 + (loose.length ? 150 : 0);
  let lines = '';
  for (const id in at) if (chapter.scenes.includes(id)) for (const to of links(S.scenes[id])) if (at[to]) {
    const [x, y] = [at[id][0] + 158, at[id][1] + 58], [u, v] = [at[to][0], at[to][1] + 58];
    lines += `<path d="M${x} ${y}C${x + 40} ${y} ${u - 40} ${v} ${u - 4} ${v}"/><circle cx="${u - 3}" cy="${v}" r="5" fill="var(--act)"/>`;
  }
  $('#wide').innerHTML = `<h2>${esc(chapter.name)}</h2><p>Tap a scene to open it.${loose.length ? ' Scenes along the bottom aren’t connected to the rest of this chapter.' : ''}</p><div class="map" style="width:${width}px;height:${height}px"><svg width="${width}" height="${height}" aria-hidden="true">${lines}</svg>${Object.keys(at).map(id => `<button class="node${chapter.scenes.includes(id) ? ok.has(id) ? '' : ' lost' : ' far'}" data-a="open" data-id="${esc(id)}" aria-current="${id === S.cur}" style="left:${at[id][0]}px;top:${at[id][1]}px">${place(S.scenes[id].background)}<span>${esc(sceneName(id))}</span></button>`).join('')}</div>`;
}
function drawCheck() {
  const found = issues(S);
  $('#wide').innerHTML = `<h2>${found.length ? `${found.length} ${found.length === 1 ? 'thing' : 'things'} to fix` : 'Everything connects'}</h2><p>${found.length ? 'Tap one to go straight to it.' : 'Every scene can be reached and no text is missing.'}</p>`
    + found.map(f => `<button class="issue" data-a="open" data-id="${esc(f.id)}" data-i="${f.step}" data-k="${f.box}">${place(S.scenes[f.id].background)}<span><b>${esc(sceneName(f.id))}</b>${esc(f.message)}</span></button>`).join('');
}

// ---------- pop-up menus ----------
// items: [value, html, selected]
function pop(from, items, cls, then) {
  const p = $('#pop');
  popped = { from, then };
  p.className = cls + ' open';
  p.innerHTML = items.map(([v, html, on]) => `<button data-pick="${esc(v)}" aria-selected="${!!on}">${html}</button>`).join('');
  const b = from.getBoundingClientRect(), w = p.offsetWidth, h = p.offsetHeight, below = b.bottom + 6;
  p.style.left = Math.max(8, Math.min(b.left, innerWidth - w - 8)) + 'px';
  p.style.top = (below + h < innerHeight ? below : Math.max(8, b.top - h - 6)) + 'px';
  (p.querySelector('[aria-selected=true]') ?? p.firstChild).focus({ preventScroll: true });
}
function closePop() {
  $('#pop').className = '';
  popped = null;
}

// ---------- editing ----------
function textStep(character, after, texts = ['']) {
  const step = { id: newId('s'), type: 'text', character };
  if (character) {
    const before = scene().steps.slice(0, after + 1).findLast(s => s.type === 'text' && s.character === character);
    const used = Object.values(stageAt(after).cast).map(c => c.position);
    step.pose = before?.pose ?? Object.keys(people()[character].poses)[0] ?? '';
    step.position = before?.position ?? ['left', 'right', 'center'].find(p => !used.includes(p)) ?? 'center';
  }
  return { ...step, background: '', music: '', boxes: texts.map(newBox) };
}
function setCharacter(steps, i, character) {
  const s = steps[i];
  if (s.type === 'hide') { s.character = character; return; }
  const { id, background, music, boxes } = s;
  steps[i] = { ...textStep(character, i - 1), id, background, music, boxes };
}
function fresh(type) {
  const id = newId('s'), onStage = Object.keys(stageAt(S.sel).cast), variables = Object.keys(S.project.variables);
  return {
    choice: () => ({ id, type, prompt: '', options: [newOption(), newOption()] }),
    background: () => ({ id, type, background: Object.keys(places()).find(b => b !== stageAt(S.sel).background) ?? scene().background }),
    hide: () => ({ id, type, character: onStage[0] ?? Object.keys(people())[0] }),
    set: () => ({ id, type, var: variables[0] ?? 'points', op: 'add', value: 1 }),
    event: () => ({ id, type, name: '', args: {}, save_as: '' }),
  }[type]();
}
function insert(step) {
  const at = scene().steps.length ? S.sel + 1 : 0;
  change(s => {
    s.steps.splice(at, 0, step);
    if (step.type === 'set') S.project.variables[step.var] ??= 0;
    S.sel = at; S.sub = 0;
  });
  focusBox(at);
}
function focusBox(i, box = 0, end = false) {
  const t = $(`#tx${i}-${box}`) ?? $(`#ev${i}`) ?? $(`#nu${i}`);
  if (!t) return $(`.step[data-i="${i}"]`)?.scrollIntoView({ block: 'nearest' });
  t.focus({ preventScroll: true });
  if (end) t.setSelectionRange(t.value.length, t.value.length);
  (t.closest('.tb') ?? t).scrollIntoView({ block: 'nearest' });
}
function addBox(i, k) {
  change(s => { s.steps[i].boxes.splice(k, 0, newBox()); S.sel = i; S.sub = k; });
  focusBox(i, k);
}
function removeBox(i, k) {
  change(s => { s.steps[i].boxes.splice(k, 1); S.sel = i; S.sub = Math.max(0, k - 1); });
  focusBox(i, S.sub, true);
}
// Follow whichever step and text box the writer touches.
function follow(target) {
  const step = target.closest?.('.step');
  if (!step) return;
  const i = +step.dataset.i, box = target.closest('.tb'), k = box ? +box.dataset.k : i === S.sel ? S.sub : 0;
  if (i === S.sel && k === S.sub) return;
  S.sel = i; S.sub = k;
  refresh();
}
function openScene(id, i = 0, k = 0) {
  Object.assign(S, { cur: id, sel: i, sub: k });
  mode = 'edit';
  $('#app').classList.remove('drawer');
  save(); draw();
  $('#list').scrollTop = 0;
  if (i || k) focusBox(i, k);
}
function addScene(chapter) {
  const old = scene(), id = slug('new scene', S.scenes);
  change(() => {
    chapter = S.project.chapters.find(c => c.id === chapter);
    chapter.scenes.push(id);
    S.scenes[id] = { id, title: '', background: old.background, music: old.music, next: '', steps: [{ id: newId('s'), type: 'text', character: '', background: '', music: '', boxes: [newBox()] }] };
  });
  openScene(id);
  $('#title').focus();
}
// Changes a scene's Godot name everywhere it is used. An empty name takes the scene out.
function renameScene(from, to) {
  change(() => {
    const point = id => id === from ? to : id, next = {};
    for (const id in S.scenes) {
      let s = S.scenes[id];
      if (links(s).includes(from)) {
        s = clone(s);
        s.next = point(s.next);
        for (const x of s.steps) for (const o of x.options ?? []) o.to = point(o.to);
      }
      if (id !== from) next[id] = s;
      else if (to) next[to] = { ...s, id: to };
    }
    S.scenes = next;
    for (const c of S.project.chapters) c.scenes = c.scenes.map(point).filter(Boolean);
    S.project.chapters = S.project.chapters.filter(c => c.scenes.length);
    S.project.start = point(S.project.start) || sceneIds(S)[0];
    S.cur = to || sceneIds(S)[0];
  });
}
function askVariable() {
  const name = prompt('Name for the new variable, such as mia_trust');
  if (!name?.trim()) return null;
  const id = slug(name);
  return id in S.project.variables ? id : (S.project.variables = { ...S.project.variables, [id]: 0 }, id);
}

// ---------- buttons ----------
const A = {
  open: e => openScene(e.dataset.id, +(e.dataset.i ?? 0), +(e.dataset.k ?? 0)),
  view: e => { mode = e.dataset.v; draw(); },
  drawer: () => $('#app').classList.toggle('drawer'),
  undo: () => travel(past, future),
  redo: () => travel(future, past),
  addScene: () => addScene(chapterOf(S.cur).id),
  addGroup: e => insert(textStep(e.dataset.v, S.sel)),
  addStep: e => insert(fresh(e.dataset.v)),
  character: (e, s, i) => pop(e, [...Object.keys(people()), ...(s.type === 'hide' ? [] : [''])].map(id => [id, face(id) + esc(personName(id)), id === s.character]), '', id => change(x => setCharacter(x.steps, i, id))),
  pose: (e, s, i) => pop(e, Object.keys(people()[s.character].poses).map(p => [p, sprite(s.character, p, 'pic') + esc(poseName(s.character, p)), p === s.pose]), 'grid', p => change(x => { x.steps[i].pose = p; })),
  position: (e, s, i) => change(x => { x.steps[i].position = e.dataset.v; }),
  background(e, s, i) {
    const whole = 'scene' in e.dataset, now = whole ? scene().background : s.background;
    const same = !whole && s.type === 'text' ? [['', place(stageAt(i - 1).background, 'wide') + 'Same background', !now]] : [];
    pop(e, [...same, ...Object.keys(places()).map(id => [id, place(id, 'wide') + esc(places()[id].name), id === now])], 'grid two', id => change(x => { (whole ? x : x.steps[i]).background = id; }));
  },
  addBox: (e, s, i) => addBox(i, s.boxes.length),
  boxMenu(e, s, i) {
    const k = +e.closest('.tb').dataset.k, n = s.boxes.length;
    pop(e, [...(k ? [['split', 'Start a new group here'], ['up', 'Move up']] : []), ...(k < n - 1 ? [['down', 'Move down']] : []), ['delete', n > 1 ? 'Delete text box' : 'Clear text']], '', what => {
      if (what === 'delete' && n > 1) return removeBox(i, k);
      change(x => {
        const boxes = x.steps[i].boxes;
        if (what === 'delete') boxes[0].text = '';
        if (what === 'split') {
          x.steps.splice(i + 1, 0, { ...clone(s), id: newId('s'), background: '', music: '', boxes: boxes.splice(k) });
          S.sel = i + 1; S.sub = 0;
        }
        if (what === 'up' || what === 'down') {
          const to = k + (what === 'up' ? -1 : 1);
          [boxes[k], boxes[to]] = [boxes[to], boxes[k]];
          S.sub = to;
        }
      });
    });
  },
  stepMenu(e, s, i) {
    const steps = scene().steps, above = steps[i - 1];
    pop(e, [
      ...(s.type === 'text' && above?.type === 'text' && above.character === s.character ? [['join', 'Join to the group above']] : []),
      ['copy', 'Duplicate'], ...(i ? [['up', 'Move up']] : []), ...(i < steps.length - 1 ? [['down', 'Move down']] : []), ['delete', 'Delete'],
    ], '', what => change(x => {
      const a = x.steps, to = i + (what === 'up' ? -1 : 1);
      if (what === 'delete') a.splice(i, 1);
      if (what === 'copy') { a.splice(i + 1, 0, renew(clone(s))); S.sel = i + 1; }
      if (what === 'up' || what === 'down') { [a[i], a[to]] = [a[to], a[i]]; S.sel = to; }
      if (what === 'join') { S.sub = a[i - 1].boxes.length; a[i - 1].boxes.push(...a.splice(i, 1)[0].boxes); S.sel = i - 1; }
    }));
  },
  addOption: (e, s, i) => { change(x => x.steps[i].options.push(newOption())); $(`#op${i}-${s.options.length}`).focus(); },
  removeOption: (e, s, i) => { const n = +e.closest('.opt').dataset.n; change(x => x.steps[i].options.splice(n, 1)); },
  sceneMenu: e => pop(e, [['start', S.project.start === S.cur ? 'The story starts here' : 'Start the story here', S.project.start === S.cur], ...(sceneIds(S).length > 1 ? [['delete', 'Delete this scene']] : [])], '', what => {
    if (what === 'start') change(() => { S.project.start = S.cur; });
    else renameScene(S.cur, '');
  }),
  storyMenu: e => pop(e, [['import', 'Open a story zip'], ['chapter', 'Add a chapter'], ['new', 'Start a new story'], ['sample', 'Open the sample story']], '', what => ({ import: () => $('#file').click(), chapter: addChapter, new: newStory, sample: openSample })[what]()),
  export: exportStory,
  play: () => play(),
  stop: () => stop(),
};
// Copies need ids of their own.
const renew = s => ({ ...s, id: newId('s'), ...(s.boxes && { boxes: s.boxes.map(b => newBox(b.text)) }), ...(s.options && { options: s.options.map(o => ({ ...o, id: newId('o') })) }) });

// ---------- fields ----------
const typed = { // (step, value, box or option number)
  text: (s, v, n) => { s.boxes[n].text = v; },
  prompt: (s, v) => { s.prompt = v; },
  optionText: (s, v, n) => { s.options[n].text = v; },
  value: (s, v) => { s.value = Number(v) || 0; },
  name: (s, v) => { s.name = v; },
};
const chosen = {
  op: (s, v) => { s.op = v; },
  var: (s, v) => { s.var = v; },
  saveAs: (s, v) => { s.save_as = v; },
  optionTo: (s, v, n) => { s.options[n].to = v; },
  optionIf: (s, v, n) => {
    if (!v) delete s.options[n].if;
    else if (s.options[n].if?.var !== v) s.options[n].if = { var: v, op: '>=', value: 1 };
  },
};
document.addEventListener('input', ev => {
  const e = ev.target, a = e.dataset.a;
  if (e.id === 'find') return drawSide();
  if (e.id === 'title') { change(s => { s.title = e.value; }, 'title' + S.cur); return drawSide(); }
  if (e.id === 'story') return change(() => { S.project.title = e.value; }, 'story');
  const step = e.closest('.step'), i = +(step?.dataset.i ?? -1), n = +(e.closest('.opt')?.dataset.n ?? e.closest('.tb')?.dataset.k ?? 0);
  if (typed[a]) {
    if (a === 'name') e.value = e.value.toLowerCase().replace(/[^a-z0-9_]/g, '_');
    change(s => typed[a](s.steps[i], e.value, n), `${a}${i}-${n}${S.cur}`);
    if (e.tagName === 'TEXTAREA') grow(e);
    return;
  }
  if (e.tagName !== 'SELECT') return;
  let value = e.value;
  if (value === '+new') {
    const before = S.project;
    value = askVariable();
    if (value === null) return draw();
    const added = S.project; // put it back so that undo removes the variable too
    S.project = before;
    change(s => { S.project.variables = { ...added.variables }; chosen[a](s.steps[i], value, n); });
  } else if (a === 'next') change(s => { s.next = value; });
  else if (a === 'music') change(s => { (step ? s.steps[i] : s).music = value; });
  else if (chosen[a]) change(s => chosen[a](s.steps[i], value, n));
  $(`${step ? `.step[data-i="${i}"] ` : ''}${e.closest('.opt') ? `.opt[data-n="${n}"] ` : ''}select[data-a="${a}"]`)?.focus({ preventScroll: true });
});
document.addEventListener('change', async ev => {
  const e = ev.target;
  if (e.id === 'sid') {
    const others = { ...S.scenes };
    delete others[S.cur];
    const id = slug(e.value, others);
    id === S.cur ? e.value = id : renameScene(S.cur, id);
  }
  // A new scene takes its Godot name from its title, once.
  if (e.id === 'title' && /^new_scene(_\d+)?$/.test(S.cur) && e.value.trim()) renameScene(S.cur, slug(e.value, S.scenes));
  if (e.id === 'file' && e.files[0]) {
    const file = e.files[0];
    await openZip(() => file.arrayBuffer(), `Open ${file.name}? It replaces the story in the editor${unexported ? ', including changes you haven’t exported' : ''}.`);
    e.value = '';
  }
});

// ---------- taps and keys ----------
document.addEventListener('click', ev => {
  const pick = ev.target.closest('[data-pick]');
  if (pick) {
    const { from, then } = popped, i = from.closest('.step')?.dataset.i, k = from.closest('.tb')?.dataset.k;
    closePop();
    then(pick.dataset.pick);
    if (i !== undefined && k === undefined) $(`.step[data-i="${i}"] [data-a="${from.dataset.a}"]`)?.focus({ preventScroll: true });
    return;
  }
  if (popped && !ev.target.closest('#pop')) {
    const same = popped.from.contains(ev.target);
    closePop();
    if (same) return;
  }
  if (player) {
    const option = ev.target.closest('[data-option]'), result = ev.target.closest('[data-result]');
    if (ev.target.id === 'hit') return showPlay(player.advance());
    if (option) return showPlay(player.choose(+option.dataset.option));
    if (result) return showPlay(player.finishEvent(+result.dataset.result));
  }
  if ($('#app').classList.contains('drawer') && !ev.target.closest('#side, #menu')) return $('#app').classList.remove('drawer');
  follow(ev.target);
  const e = ev.target.closest('button[data-a]'), i = +(e?.closest('.step')?.dataset.i ?? 0);
  if (e) A[e.dataset.a](e, scene().steps[i], i);
});
document.addEventListener('focusin', ev => follow(ev.target));
document.addEventListener('keydown', ev => {
  if (ev.key === 'Escape') {
    if (popped) { const { from } = popped; closePop(); from.focus(); }
    else if (player) stop();
    else $('#app').classList.remove('drawer');
    return;
  }
  if (popped && /^Arrow/.test(ev.key)) {
    ev.preventDefault();
    const all = [...$('#pop').children], to = all.indexOf(document.activeElement) + (/Down|Right/.test(ev.key) ? 1 : -1);
    return all[(to + all.length) % all.length].focus();
  }
  if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'z') {
    ev.preventDefault();
    return ev.shiftKey ? A.redo() : A.undo();
  }
  const step = ev.target.closest('.step'), i = +(step?.dataset.i ?? -1), s = scene().steps[i];
  if (s?.type !== 'text') return;
  if (ev.altKey && /^Digit[1-9]$/.test(ev.code)) {
    const id = [...Object.keys(people()), ''][ev.code.slice(-1) - 1];
    if (id === undefined) return;
    ev.preventDefault();
    change(x => setCharacter(x.steps, i, id));
    return focusBox(i, S.sub, true);
  }
  if (ev.target.dataset.a !== 'text' || ev.isComposing) return;
  const k = +ev.target.closest('.tb').dataset.k, n = s.boxes.length;
  if (ev.key === 'Enter' && !ev.shiftKey) {
    ev.preventDefault();
    if (ev.target.value.trim()) return addBox(i, k + 1);
    if (n > 1 && k === n - 1) {
      change(x => { x.steps[i].boxes.pop(); x.steps.splice(i + 1, 0, textStep(s.character, i)); S.sel = i + 1; S.sub = 0; });
      focusBox(i + 1);
    }
  }
  if (ev.key === 'Backspace' && !ev.target.value && n > 1) {
    ev.preventDefault();
    removeBox(i, k);
  }
});
// Pasting a script: “Mia: Hello” lines become groups, one per run of the same speaker.
document.addEventListener('paste', ev => {
  const e = ev.target;
  if (e.dataset?.a !== 'text') return;
  const lines = (ev.clipboardData.getData('text') || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean), i = +e.closest('.step').dataset.i;
  if (lines.length < 2) return;
  ev.preventDefault();
  const speaker = name => {
    const want = name.trim().toLowerCase();
    return want === 'narrator' ? '' : Object.keys(people()).find(id => id === want || people()[id].name.toLowerCase() === want);
  };
  change(x => {
    let at = i, k = +e.closest('.tb').dataset.k, rest = [];
    for (const line of lines) {
      const m = line.match(/^([^:]{1,30}):\s*(.+)$/), named = m ? speaker(m[1]) : undefined;
      const who = named ?? x.steps[at].character, text = named === undefined ? line : m[2];
      if (who !== x.steps[at].character && x.steps[at].boxes.every(b => !b.text.trim())) setCharacter(x.steps, at, who);
      const group = x.steps[at];
      if (who === group.character) {
        if (group.boxes[k].text.trim()) group.boxes.splice(++k, 0, newBox(text));
        else group.boxes[k].text = text;
      } else {
        if (at === i) rest = group.boxes.splice(k + 1);
        x.steps.splice(++at, 0, textStep(who, at - 1, [text]));
        k = 0;
      }
    }
    if (rest.length) x.steps.splice(at + 1, 0, { ...clone(x.steps[i]), id: newId('s'), background: '', music: '', boxes: rest });
    S.sel = at; S.sub = k;
  });
  focusBox(S.sel, S.sub, true);
});
let drag = null;
document.addEventListener('pointerdown', ev => {
  const grip = ev.target.closest('.grip');
  if (!grip) return;
  ev.preventDefault();
  drag = grip.closest('.step');
  drag.classList.add('drag');
  grip.setPointerCapture(ev.pointerId);
});
document.addEventListener('pointermove', ev => {
  if (!drag) return;
  const over = $$('.step').find(s => { const b = s.getBoundingClientRect(); return s !== drag && ev.clientY > b.top && ev.clientY < b.bottom; });
  if (over) { const b = over.getBoundingClientRect(); over[ev.clientY < b.top + b.height / 2 ? 'before' : 'after'](drag); }
  const list = $('#list'), b = list.getBoundingClientRect();
  if (ev.clientY < b.top + 50) list.scrollTop -= 10;
  if (ev.clientY > b.bottom - 50) list.scrollTop += 10;
});
function drop() {
  if (!drag) return;
  const order = $$('.step').map(s => +s.dataset.i), moved = +drag.dataset.i;
  drag.classList.remove('drag');
  drag = null;
  if (order.some((v, n) => v !== n)) change(x => { const old = x.steps; x.steps = order.map(n => old[n]); S.sel = order.indexOf(moved); });
}
document.addEventListener('pointerup', drop);
document.addEventListener('pointercancel', drop);

// ---------- playing ----------
const tune = new Audio();
tune.loop = true;
let playing = 'none';
function play() {
  player = new Runner(S);
  $('#play').classList.add('open');
  showPlay(player.start(S.cur, S.sel, S.sub));
}
function showPlay(beat) {
  $('#play').innerHTML = `<div class="stage">${stage(player, beat, true)}${beat.type === 'text' ? '<button id="hit" aria-label="Next"></button>' : ''}</div><div class="bar"><button data-a="stop">Close</button><span>Music: ${esc(tuneName(player.music))}</span>${Object.entries(player.vars).map(([k, v]) => `<span>${esc(k)}: ${esc(v)}</span>`).join('')}</div>`;
  $('#play').querySelector('#hit, .opts button, .bar button').focus({ preventScroll: true });
  if (player.music === playing) return;
  playing = player.music;
  tune.pause();
  const url = urls.get(tunes()[playing]?.file);
  if (url) { tune.src = url; tune.play().catch(() => {}); }
}
function stop() {
  player = null;
  playing = 'none';
  tune.pause();
  $('#play').className = '';
  $('#play').innerHTML = '';
}

// ---------- opening and exporting ----------
async function exportStory() {
  const when = new Date(), two = n => String(n).padStart(2, '0');
  const name = `${slug(S.project.title)}-${when.getFullYear()}-${two(when.getMonth() + 1)}-${two(when.getDate())}-${two(when.getHours())}${two(when.getMinutes())}.zip`;
  const file = new File([toZip(S, assets)], name, { type: 'application/zip' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch (e) {
      if (e.name !== 'AbortError') notice(`The story could not be exported (${e.message}).`);
      return;
    }
  } else {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  unexported = false;
  save(); refresh();
}
async function openZip(read, question) {
  if (question && !confirm(question)) return;
  try {
    const { story, assets: files } = await fromZip(new Uint8Array(await read()));
    await replaceStory(story, files);
  } catch (e) { notice(e.message); }
}
async function replaceStory(story, files) {
  await saving;
  clearTimeout(saveTimer);
  const next = { ...story, cur: story.project.start, sel: 0, sub: 0 };
  await store.replaceAll(story, files, { cur: next.cur, sel: 0, sub: 0, unexported: false });
  S = next;
  past = []; future = []; unexported = false; mode = 'edit';
  setAssets(files);
  $('#app').classList.remove('drawer');
  notice('');
  draw();
  $('#list').scrollTop = 0;
}
const sampleZip = async () => {
  const reply = await fetch('sample-story.zip');
  if (!reply.ok) throw new Error('The sample story could not be loaded.');
  return reply.arrayBuffer();
};
const losing = () => unexported ? 'You have changes that aren’t exported, and they will be lost. ' : '';
const openSample = () => openZip(sampleZip, `${losing()}Replace the story in the editor with the sample?`);
function newStory() {
  const title = prompt(`${losing()}Characters, backgrounds and music are kept. What is the new story called?`);
  if (!title?.trim()) return;
  const id = 'scene_1';
  replaceStory({
    project: { format: FORMAT, title: title.trim(), start: id, variables: {}, chapters: [{ id: 'ch01', name: 'One', scenes: [id] }] },
    library: S.library,
    scenes: { [id]: { id, title: 'Scene 1', background: Object.keys(places())[0] ?? '', music: 'none', next: '', steps: [{ id: newId('s'), type: 'text', character: '', background: '', music: '', boxes: [newBox()] }] } },
  }, assets);
}
function addChapter() {
  const name = prompt('What is the new chapter called?');
  if (!name?.trim()) return;
  const ids = Object.fromEntries(S.project.chapters.map(c => [c.id, 1]));
  let n = 1;
  while (`ch${String(n).padStart(2, '0')}` in ids) n++;
  const id = `ch${String(n).padStart(2, '0')}`;
  const before = S.project;
  S.project = { ...before, chapters: [...before.chapters, { id, name: name.trim(), scenes: [] }] };
  addScene(id);
  past.at(-1).project = before;
}

// ---------- starting up ----------
// Keep the app above the iPad's on-screen keyboard.
const fit = () => document.documentElement.style.setProperty('--h', `${visualViewport.height}px`);
visualViewport?.addEventListener('resize', fit);
if (window.visualViewport) fit();
document.addEventListener('visibilitychange', () => { if (document.hidden && S) saveNow(); });
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');

try {
  await store.open();
  const found = await store.load();
  if (found) {
    S = { ...found.story, cur: found.view.cur ?? found.story.project.start, sel: found.view.sel ?? 0, sub: found.view.sub ?? 0 };
    unexported = !!found.view.unexported;
    setAssets(found.assets);
    draw();
    $('.step.on')?.scrollIntoView({ block: 'nearest' });
  } else {
    const { story, assets: files } = await fromZip(new Uint8Array(await sampleZip()));
    await replaceStory(story, files);
  }
} catch (e) {
  notice(`The editor could not start (${e.message}). Reload the page to try again.`);
}
