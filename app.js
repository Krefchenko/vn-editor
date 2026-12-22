import { Runner } from './runner.js';
import { explore, numbers, playedIssues } from './check.js';
import { Play } from './play.js';
import { toHtml, plain } from './text.js';
import { GitHub, sync, SyncError } from './sync.js';
import { background, character, designBackground, designCharacter, POSES, randomBackground, randomLook } from './maker.js';
import * as store from './store.js';
import { adjust, fitOf, fitStyle, setFit } from './fit.js';
import * as versions from './versions.js';
import * as shelf from './shelf.js';
import { clone, fromZip, issues, isText, links, newBox, newId, newOption, plainSetting, reachable, sceneIds, slug, toZip, upgrade, usage, usedFiles, variableRef, EFFECTS, FORMAT, MOODS } from './story.js';
import { variableUses } from './variable-uses.js';
import { HELP, TEXT_HELP } from './help.js';
import { startSheet } from './starter.js';
import { findAndReplace } from './replace.js';
import { openRead } from './readthrough.js';
import { toWebPage } from './webplayer.js';
import { notesLabel, openReaderNotes } from './reader-notes.js';
import { fromScript } from './script.js';
import { drawHelpers, drawText, remember as keepText, syncTitle, writeSwitch } from './scriptview.js';

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`);
const icon = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const DOTS = `<span class="dots">${icon('M5 12h.01M12 12h.01M19 12h.01')}</span>`, CROSS = icon('M6 6l12 12M18 6 6 18');
const GRIP = `<button class="ic grip dots" aria-label="Drag to reorder">${icon('M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01')}</button>`;
const SPOTS = [['left', 'L', 'Left'], ['center', 'C', 'Middle'], ['right', 'R', 'Right'], ['off', 'Off', 'Off screen']];
const OPS = [['>=', 'is at least'], ['<=', 'is at most'], ['==', 'is'], ['!=', 'is not'], ['>', 'is more than'], ['<', 'is less than']];
const PLAY = icon('M8 5v14l11-7z');
const TYPES = { svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg' };

// S is the story plus where the writer is in it. Scenes and the project are replaced on
// every change, never edited in place, so undo can simply keep the old ones.
let S, assets = new Map(), urls = new Map(), unexported = false, unsynced = false, storyId = null, changedAt = 0;
// Cards or Text for the Write view. Remembered on this device.
let writing = localStorage.getItem('vn-write') === 'text' ? 'text' : 'cards';
const addBar = $('#add').innerHTML;
let barShown = false;
let mode = 'edit', libTab = 'characters', openVar = '', past = [], future = [], lastKey = '', lastTime = 0, player = null, popped = null;
// Where the writer last was in each scene.
const lastAt = new Map();
// Recently picked characters and backgrounds come first in pickers.
const recent = JSON.parse(localStorage.getItem('vn-recent') ?? '{}');

// ---------- reading the story ----------
const scene = () => S.scenes[S.cur];
const people = () => S.library.characters, places = () => S.library.backgrounds, tunes = () => S.library.music;
const personName = id => id ? people()[id]?.name ?? id : 'Narrator';
const poseName = (id, pose) => people()[id]?.poses[pose]?.name ?? pose;
const sceneName = id => S.scenes[id]?.title || 'Untitled scene';
const tuneName = id => id === 'none' ? 'None' : tunes()[id]?.name ?? id;
const sounds = () => S.library.sounds;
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
  lastKey = key; lastTime = now; future = []; unexported = unsynced = true; changedAt = now;
  S = { ...S, project: clone(S.project), scenes: { ...S.scenes, [S.cur]: clone(scene()) } };
  edit(scene());
  save();
  key ? refresh() : draw();
}
function travel(from, to) {
  if (!from.length) return;
  const old = S, typing = !!document.activeElement?.closest('#list');
  to.push({ ...S });
  S = { ...from.pop() };
  lastKey = ''; unexported = unsynced = true; changedAt = Date.now();
  for (const [path, data] of Object.entries(S.replaced ?? {})) if (old.replaced?.[path] !== data) addAsset(path, data).catch(cantKeep);
  save(); draw();
  // The boxes are drawn again, so a writer who undid with the keyboard goes back to where they were typing.
  if (!typing) return;
  const ta = $('#script');
  if (ta) { ta.focus({ preventScroll: true }); ta.setSelectionRange(ta.value.length, ta.value.length); }
  else focusBox(S.sel, S.sub, true);
}

let saveTimer, saving = Promise.resolve();
const viewState = () => ({ cur: S.cur, sel: S.sel, sub: S.sub, writing, unexported, unsynced, changed: changedAt });
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 250);
}
function saveNow() {
  clearTimeout(saveTimer);
  saving = saving.then(() => store.save(S, viewState())).then(() => { notice(''); remainder(null); versions.touch(); }, e => notice(`Your latest changes aren’t saved on this device (${e.message}). Export a copy now.`));
  return saving;
}
// The database can't finish a save while the page is closing, so the last edits are put aside
// here, and picked up when the editor opens again.
function remainder(rest) {
  try { rest ? localStorage.setItem(shelf.unsavedKey(storyId), JSON.stringify(rest)) : localStorage.removeItem(shelf.unsavedKey(storyId)); } catch { /* no room: the save itself usually still finishes */ }
}
function pickUp(story, owner) {
  try {
    const rest = JSON.parse(localStorage.getItem(shelf.unsavedKey(storyId)));
    if (!rest || rest.owner !== owner) return;
    for (const part of ['project', 'library']) if (rest[part]) story[part] = rest[part];
    Object.assign(story.scenes, rest.scenes);
    for (const id of rest.gone) delete story.scenes[id];
  } catch { /* nothing usable was put aside */ }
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
function addAsset(path, data) {
  if (urls.has(path)) URL.revokeObjectURL(urls.get(path));
  assets.set(path, data);
  urls.set(path, URL.createObjectURL(new Blob([data], { type: TYPES[path.split('.').pop().toLowerCase()] ?? '' })));
  return store.putAsset(path, data);
}
const img = (path, cls = '') => urls.has(path) ? `<img class="${cls}" src="${urls.get(path)}" alt="" draggable="false">` : `<i class="${cls} blank"></i>`;
const sprite = (id, pose, cls) => img(people()[id]?.poses[pose]?.image, cls);
const face = (id, pose) => id ? `<span class="av">${sprite(id, pose ?? Object.keys(people()[id]?.poses ?? {})[0], '')}</span>` : `<span class="av">${icon('M6 8h12M6 12h12M6 16h7')}</span>`;
const place = (id, cls = 'bgth') => img(places()[id]?.image, cls);

// look is a Runner, which knows who is on stage; beat is what is being said or asked.
function stage(look, beat, live) {
  let h = place(look.background, 'back');
  for (const [id, at] of Object.entries(look.cast)) h += `<div class="who ${at.position}${beat?.character && beat.character !== id ? ' dim' : ''}" style="${fitStyle(people()[id]?.poses?.[at.pose])}">${sprite(id, at.pose, '')}</div>`;
  const mood = look.story.scenes[look.scene]?.mood;
  if (mood) h += `<i class="mood ${esc(mood)}"></i>`;
  if (beat?.type === 'text') {
    const color = /^#[0-9a-f]{6}$/i.test(people()[beat.character]?.color) ? people()[beat.character].color : '#2440e0';
    h += `<div class="say">${beat.character ? `<b style="background:${color}">${esc(look.fill(personName(beat.character)))}</b>` : ''}${toHtml(esc(beat.text)) || '…'}</div>`;
  }
  const button = (attrs, text) => live ? `<button ${attrs}>${text}</button>` : `<span>${text}</span>`;
  if (beat?.type === 'choice') h += `<div class="opts"><p>${toHtml(esc(beat.prompt))}</p>${live && beat.seconds ? `<i class="timebar"><b style="animation-duration:${beat.seconds}s"></b></i>` : ''}${beat.options.map(o => button(`data-option="${o.index}"`, esc(plain(o.text)) || '…')).join('')}</div>`;
  if (beat?.type === 'ask') h += `<div class="opts"><p>${toHtml(esc(beat.prompt))}</p>${live ? `<form data-form="ask"><input aria-label="Your answer" placeholder="${esc(beat.default)}" autocomplete="off"><button>OK</button></form>` : `<span class="field">${esc(beat.default)}</span>`}</div>`;
  if (beat?.type === 'wait' && !live) h += `<div class="opts"><p>Pause, ${beat.seconds} ${beat.seconds === 1 ? 'second' : 'seconds'}</p></div>`;
  if (beat?.type === 'event') h += gameplay(beat, live);
  if (beat?.type === 'end') h += `<div class="opts"><p>End of this path</p>${button('data-p="close"', 'Back to the editor')}</div>`;
  return h;
}
// The gameplay panel: the game’s name, the settings it gets, and, while playing, the result the writer picks.
function gameplay(beat, live) {
  const list = Object.entries(beat.args ?? {});
  const rows = list.length ? `<dl class="game-settings">${list.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(typeof v === 'number' || variableRef(v) ? v : `“${v}”`)}</dd></div>`).join('')}</dl>` : '<p class="note">It gets no settings.</p>';
  const result = !live ? '' : `<form class="result" data-form="result">${beat.save_as ? `<p>Result, saved as ${esc(beat.save_as)}</p><input type="number" step="any" inputmode="decimal" value="1" aria-label="Result">` : '<p>The result isn’t saved.</p>'}<button class="pri">Carry on</button></form>`;
  return `<div class="opts"><p>Godot runs “${esc(beat.name)}” here</p>${rows}${result}</div>`;
}
// Fills in variables from look, so the editor's preview shows their starting values.
function beatOf(look, s, box) {
  if (s?.type === 'text') return { type: 'text', character: s.character, text: look.fill(s.boxes[box]?.text ?? '') };
  if (s?.type === 'choice') return { type: 'choice', prompt: look.fill(s.prompt), options: s.options.map((o, index) => ({ index, text: look.fill(o.text) })) };
  if (s?.type === 'ask') return { type: 'ask', prompt: look.fill(s.prompt ?? ''), default: s.default ?? '' };
  if (s?.type === 'wait') return { type: 'wait', seconds: s.seconds ?? 1 };
  if (s?.type === 'event') return s;
}

// ---------- drawing the editor ----------
const select = (a, options, value, label, extra = '') => `<select data-a="${a}" aria-label="${label}" ${extra}>${options.map(([v, text]) => `<option value="${esc(v)}"${v === value ? ' selected' : ''}>${esc(text)}</option>`).join('')}</select>`;
const sceneOptions = first => [['', first], ...sceneIds(S).map(id => [id, sceneName(id)])];
const tuneOptions = () => [['none', 'No music'], ...Object.keys(tunes()).map(id => [id, tuneName(id)])];
const textVar = name => isText(S.project.variables, name);
// What a typed value is stored as: text for a text variable, otherwise a number.
const valueOf = (name, v) => textVar(name) ? String(v ?? '') : Number(v) || 0;
// only: true lists text variables, false lists number variables, undefined lists both. The current value is always listed.
const varOptions = (value, before = [], only) => [...before, ...[...new Set([...Object.keys(S.project.variables).filter(v => only === undefined || textVar(v) === only), value].filter(Boolean))].map(v => [v, v]), ['+new', 'New variable…']];
// Time limits a choice can be given, in seconds. A limit that is not in the list is still shown.
const LIMITS = [5, 10, 15, 20, 30, 60];
const limitOptions = s => [['', 'Off'], ...[...new Set([...LIMITS, ...(s.seconds == null ? [] : [s.seconds])])].sort((a, b) => a - b).map(sec => [String(sec), `${sec} seconds`])];
const area = (id, a, value, hint, label) => `<textarea id="${id}" data-a="${a}" rows="1" placeholder="${hint}" aria-label="${label}">${esc(value)}</textarea>`;
const notesBox = s => `<details class="notes"${s.notes ? ' open' : ''}><summary>Notes to self <small>Players never see these.</small></summary><textarea data-a="notes" rows="1" placeholder="Ideas, reminders, what this scene needs to do" aria-label="Notes to self">${esc(s.notes)}</textarea></details>`;

function card(s, i) {
  const more = `<button class="ic" data-a="stepMenu" aria-label="Step options">${DOTS}</button>`;
  const who = `<button class="pick" data-a="character" aria-label="Character: ${esc(personName(s.character))}">${face(s.character, s.pose)}<span>${esc(personName(s.character))}</span></button>`;
  const row = html => `<div class="row">${GRIP}${html}${more}</div>`;
  const posePick = s => `<button class="pick pose" data-a="pose" aria-label="Pose: ${esc(poseName(s.character, s.pose))}"><span>${esc(poseName(s.character, s.pose))}</span></button>`;
  const spots = (s, list) => `<div class="seg" role="group" aria-label="Position">${list.map(([v, short, name]) => `<button data-a="position" data-v="${v}" aria-pressed="${s.position === v}" aria-label="${name}" title="${name}">${short}</button>`).join('')}</div>`;
  let h = '';
  if (s.type === 'text') {
    const before = stageAt(i - 1);
    h = row(who + (s.character ? posePick(s) + spots(s, SPOTS) : ''))
      + `<div class="row setup"><button class="pick" data-a="background" aria-label="Background for this group">${place(s.background || before.background)}<span>${s.background ? esc(places()[s.background]?.name ?? s.background) : 'Same background'}</span></button><div>${select('music', [['', `Same music (${tuneName(before.music)})`], ...tuneOptions()], s.music, 'Music for this group')}</div></div>`
      + s.boxes.map((b, k) => `<div class="tb" data-k="${k}">${area(`tx${i}-${k}`, 'text', b.text, 'Type the dialogue', `Text box ${k + 1} of ${s.boxes.length}`)}<button class="ic" data-a="boxMenu" aria-label="Options for text box ${k + 1}">${DOTS}</button></div>`).join('')
      + '<div><button class="add" data-a="addBox">Add text box</button></div>';
  }
  if (s.type === 'choice') {
    const timeUp = s.options.map((o, n) => [o.id, plain(o.text).trim() || `Option ${n + 1}`]);
    h = row('<b>Choice</b>') + area(`tx${i}-0`, 'prompt', s.prompt, 'Question or prompt', 'Choice prompt')
      + `<div class="timer"><span>Time limit</span>${select('limit', limitOptions(s), s.seconds == null ? '' : String(s.seconds), 'Time limit')}${s.seconds == null ? '' : `<span>When time runs out</span>${select('timeout', [['', 'Carry on below'], ...timeUp], s.timeout ?? '', 'When time runs out')}`}</div>`
      + s.options.map((o, n) => `<div class="opt" data-n="${n}"><input id="op${i}-${n}" data-a="optionText" value="${esc(o.text)}" placeholder="What the player picks" aria-label="Option ${n + 1}"><button class="ic" data-a="removeOption" aria-label="Remove option ${n + 1}">${CROSS}</button>${select('optionTo', sceneOptions('Carry on below'), o.to, 'Goes to')}${rule('option', o.if, 'Always shown', 'Only if ')}<label class="once"><input type="checkbox" data-a="optionOnce"${o.once ? ' checked' : ''}> Only once</label></div>`).join('')
      + '<div><button class="add" data-a="addOption">Add an option</button></div>';
  }
  if (s.type === 'background') h = row(`<b>Change background</b><button class="pick" data-a="background">${place(s.background)}<span>${esc(places()[s.background]?.name ?? s.background)}</span></button>`);
  if (s.type === 'hide') h = row(who + '<b>leaves the stage</b>');
  if (s.type === 'show') h = row('<b>Show</b>' + who + posePick(s) + spots(s, SPOTS.slice(0, 3)));
  if (s.type === 'sound') h = row(`<b>Play sound</b>${Object.keys(sounds()).length ? `<div class="w170">${select('sound', [...(s.sound in sounds() ? [] : [['', 'Choose a sound']]), ...Object.keys(sounds()).map(id => [id, sounds()[id].name])], s.sound, 'Sound')}</div><button class="ic" data-a="listen" data-kind="sounds" data-v="${esc(s.sound)}" aria-label="Listen">${PLAY}</button>` : '<button class="out" data-a="view" data-v="library" data-tab="sounds">Add sounds to the library</button>'}`);
  if (s.type === 'if') h = row('<b>Jump to another scene</b>') + `<div class="row setup">${rule('jump', s.if, 'Always', 'If ')}<div>${select('jumpTo', sceneOptions('Choose a scene').map(([v, t]) => [v, v ? 'Go to ' + t : t]), s.to, 'Scene to go to')}</div></div>`;
  if (s.type === 'set') {
    const text = textVar(s.var);
    h = row((text ? '<b>Set</b>' : `<div class="w90">${select('op', [['add', 'Add'], ['set', 'Set']], s.op, 'Add or set')}</div>`)
      + (text ? `<input id="nu${i}" class="w170" data-a="value" value="${esc(s.value)}" placeholder="Text" aria-label="Text">` : `<input id="nu${i}" class="w90" data-a="value" type="number" step="any" value="${esc(s.value)}" aria-label="Amount">`)
      + `<b>${s.op === 'set' ? 'as' : 'to'}</b><div class="w170">${select('var', varOptions(s.var), s.var, 'Variable')}</div>`);
  }
  if (s.type === 'wait') h = row(`<b>Pause for</b><input id="nu${i}" class="w90" data-a="seconds" type="number" min="0.5" step="0.5" value="${esc(s.seconds)}" aria-label="Seconds"><b>seconds</b>`);
  if (s.type === 'effect') h = row(`<b>Effect</b><div class="w170">${select('effect', [...(Object.hasOwn(EFFECTS, s.effect) ? [] : [['', 'Choose an effect']]), ...Object.entries(EFFECTS)], s.effect, 'Effect')}</div>`);
  if (s.type === 'ask') h = row('<b>Ask</b>') + area(`tx${i}-0`, 'prompt', s.prompt, 'Question, such as “What is your name?”', 'Question')
    + `<div class="row"><b>Saved as</b><div class="w170">${select('askVar', varOptions(s.var, [['', 'Choose a variable']], true), s.var, 'Variable for the answer')}</div><input class="w170" data-a="default" value="${esc(s.default)}" placeholder="If left empty" aria-label="Answer if left empty"></div>`;
  if (s.type === 'event') h = row('<b>Run gameplay in Godot</b>') + `<div class="row setup"><input id="ev${i}" data-a="name" value="${esc(s.name)}" placeholder="fishing_minigame" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Gameplay name"><div>${select('saveAs', varOptions(s.save_as, [['', 'Don’t save the result']], false).map(([v, t]) => [v, v && v !== '+new' ? 'Save result as ' + t : t]), s.save_as, 'Save the result')}</div></div>` + settings(s, i);
  return `<article class="step" data-i="${i}">${h}</article>`;
}

// Settings the game is given when it starts: a name, a number, text or a variable. None shows as one quiet button.
const settingKind = v => typeof v === 'number' ? 'number' : variableRef(v) ? 'variable' : 'text';
function settings(s, i) {
  const list = Object.entries(s.args ?? {});
  if (!list.length) return '<div><button class="add" data-a="addSetting">Add a setting</button></div>';
  return '<div class="row"><b>Settings for the game</b></div>' + list.map(([name, v], n) => {
    const kind = settingKind(v), label = `setting ${n + 1}`;
    const value = kind === 'variable' ? select('argVar', varOptions(v.slice(1, -1), [['', 'Choose a variable']]), v.slice(1, -1), `Variable for ${label}`)
      : kind === 'number' ? `<input type="number" step="any" inputmode="decimal" data-a="argValue" value="${v}" aria-label="Number for ${label}">`
      : `<input data-a="argValue" value="${esc(v)}" placeholder="Text" aria-label="Text for ${label}">`;
    const hint = name.trim() && plainSetting(name) ? '' : `<small class="setting-hint">${name.trim() ? 'Use letters, numbers and underscores, such as sides. Other names are written in quotes in the Text view.' : 'Give this setting a name.'}</small>`;
    return `<div class="opt setting" data-n="${n}"><input id="ar${i}-${n}" data-a="argName" value="${esc(name)}" placeholder="Name, such as sides" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Name of ${label}">${select('argKind', [['number', 'Number'], ['text', 'Text'], ['variable', 'Variable']], kind, `Kind of ${label}`)}${value}<button class="ic" data-a="removeSetting" aria-label="Remove ${label}">${CROSS}</button>${hint}</div>`;
  }).join('') + '<div><button class="add" data-a="addSetting">Add a setting</button></div>';
}

// A rule such as "mia_trust is at least 2". none labels having no rule. Text can only be "is" or "is not".
function rule(prefix, r, none, lead) {
  const vars = varOptions(r?.var, [['', none]]).map(([v, t]) => [v, v && v !== '+new' ? lead + t : t]);
  const text = r && textVar(r.var), ops = text ? OPS.filter(([op]) => op === '==' || op === '!=') : OPS;
  return `<div class="cond">${select(prefix + 'If', vars, r?.var ?? '', 'Condition')}${r ? select(prefix + 'Op', ops, r.op, 'Comparison') + (text
    ? `<input class="w170" data-a="${prefix}Value" value="${esc(r.value)}" aria-label="Text">`
    : `<input class="w90" data-a="${prefix}Value" type="number" step="any" inputmode="decimal" value="${esc(r.value)}" aria-label="Value">`) : ''}</div>`;
}

// Each line of a scene with where it is, and in lower case, so a search can jump straight to it.
// Scenes are replaced rather than changed in place, so each scene's lines are worked out once.
const sceneLines = new WeakMap();
const linesOf = s => {
  if (!sceneLines.has(s)) sceneLines.set(s, s.steps.flatMap((x, i) => [...(x.prompt ? [[i, 0, x.prompt]] : []), ...(x.boxes ?? x.options ?? []).map((b, k) => [i, x.boxes ? k : 0, b.text])])
    .map(l => [...l, l[2].toLowerCase()]));
  return sceneLines.get(s);
};
function drawSide() {
  const find = $('#find').value.trim().toLowerCase();
  const h = S.project.chapters.map((c, n) => {
    const found = c.scenes.map(id => [id, find ? linesOf(S.scenes[id]).filter(l => l[3].includes(find)) : []])
      .filter(([id, hits]) => !find || hits.length || sceneName(id).toLowerCase().includes(find));
    if (!found.length) return '';
    return `<div class="ch"><h2>Chapter ${n + 1}: ${esc(c.name)}</h2>${find ? '' : `<button class="ic dots" data-a="chapterMenu" data-c="${esc(c.id)}" aria-label="Options for chapter ${n + 1}">${DOTS}</button>`}</div>`
      + found.map(([id, hits]) => `<button class="sc" data-a="open" data-id="${esc(id)}" aria-current="${id === S.cur}">${place(S.scenes[id].background)}<span>${esc(sceneName(id))}</span></button>`
        + hits.slice(0, 3).map(([i, k, text]) => `<button class="hit" data-a="open" data-id="${esc(id)}" data-i="${i}" data-k="${k}">${esc(snippet(text, find))}</button>`).join('')
        + (hits.length > 3 ? `<small class="more">and ${hits.length - 3} more</small>` : '')).join('');
  }).join('');
  $('#scenes').innerHTML = h || '<p>No scenes match.</p>';
}

const snippet = (text, find) => { const at = text.toLowerCase().indexOf(find); return (at > 24 ? '…' + text.slice(at - 20) : text).slice(0, 70); };

// The parts that follow the cursor. Leaves the text boxes alone, so typing isn't disturbed.
function refresh() {
  const s = scene(), now = s.steps[S.sel], found = issues(S, assets).length, look = stageAt(S.sel);
  $('#stage').innerHTML = stage(look, beatOf(look, now, S.sub));
  $('#views').innerHTML = [['edit', 'Write'], ['map', 'Map'], ['check', 'Check'], ['library', 'Library']].map(([v, t]) => `<button data-a="view" data-v="${v}" aria-pressed="${mode === v}">${t}${v === 'check' && found ? `<span class="count">${found}</span>` : ''}</button>`).join('');
  if ($('#people')) $('#people').innerHTML = [...Object.keys(people()), ''].map(id => `<button class="cast" data-a="addGroup" data-v="${esc(id)}" aria-label="New group for ${esc(personName(id))}">${face(id)}${esc(personName(id))}</button>`).join('');
  if (mode === 'edit' && writing === 'text') syncTitle(scriptHost);
  $('#tiptext').textContent = mode === 'edit' && writing === 'text' ? 'Each line is a text box. Start a line with a name and a colon to speak.' : 'Return adds a text box to the group.';
  $('#undo').disabled = !past.length;
  $('#redo').disabled = !future.length;
  $('#where').innerHTML = `<span>Step ${Math.min(S.sel + 1, s.steps.length)} of ${s.steps.length}${now?.type === 'text' ? `, text ${S.sub + 1} of ${now.boxes.length}` : ''}</span><span>Music: ${esc(tuneName(look.music))}</span>`;
  $('#backup').textContent = syncStatus();
  $('#actions').innerHTML = syncConf
    ? `<button class="pri" data-a="sync">${syncing ? 'Syncing…' : 'Sync'}</button>`
    : '<button class="pri" data-a="export">Export</button>';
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
  if (mode === 'edit' && writing === 'text') {
    drawHelpers(scriptHost);
    barShown = true;
    drawText(scriptHost);
  } else {
    if (barShown) { $('#add').innerHTML = addBar; barShown = false; }
    $('#list').innerHTML = writeSwitch('cards') + `<div class="set"><label>Background<button class="pick" data-a="background" data-scene>${place(s.background)}<span>${esc(places()[s.background]?.name ?? 'Choose')}</span></button></label><label>Music${select('music', [['', 'Keep what’s playing'], ...tuneOptions()], s.music, 'Music', 'data-scene')}</label><label>Mood${select('mood', [['', 'Normal'], ...Object.entries(MOODS)], s.mood ?? '', 'Mood', 'data-scene')}</label></div>`
    + notesBox(s)
    + s.steps.map(card).join('')
    + `<div class="end"><label>When this scene ends, go to${select('next', sceneOptions('Nowhere, unless a choice leads on'), s.next, 'Next scene')}</label><label>Scene name in Godot<input id="sid" value="${esc(S.cur)}" autocapitalize="off" autocorrect="off" spellcheck="false"></label></div>`;
  }
  $('#list').scrollTop = top;
  $$('textarea').forEach(grow);
  if (mode === 'map') drawMap();
  if (mode === 'check') drawCheck();
  if (mode === 'library') drawLibrary();
  refresh();
}
function grow(t) {
  if (CSS.supports('field-sizing', 'content')) return;
  t.style.height = 'auto';
  t.style.height = t.scrollHeight + 'px';
}

// How the story plays. Found only when a Check or Map page needs it, and kept until the story changes.
let plays = null, mapAll = false, mapZoom = 0, mapNow = 1;
const playFresh = () => plays?.scenes === S.scenes && plays.project === S.project;
function playedNow() {
  if (!playFresh()) plays = { scenes: S.scenes, project: S.project, result: explore(S) };
  return plays.result;
}
const colourOf = id => /^#[0-9a-f]{6}$/i.test(people()[id]?.color) ? people()[id].color : '#2440e0';

// Columns are the number of steps from the start; each scene is 218 px across and 140 px down.
// Links that skip a column or go back run along the gap under the row they leave, then up
// the gutter beside the scene they reach, so they never cross a scene.
function drawMap() {
  const chapter = chapterOf(S.cur), all = mapAll, scope = all ? sceneIds(S) : chapter.scenes;
  const first = scope.includes(S.project.start) ? S.project.start : scope[0];
  const ready = playFresh(), how = ready ? plays.result : null;
  if (!ready) setTimeout(() => { if (mode === 'map') { playedNow(); drawMap(); } });
  const depth = { [first]: 0 }, queue = [first], ok = reachable(S), rows = [], at = {}, problems = new Map();
  while (queue.length) {
    const id = queue.shift();
    if (all || chapter.scenes.includes(id)) for (const to of links(S.scenes[id])) if (!(to in depth) && S.scenes[to]) { depth[to] = depth[id] + 1; queue.push(to); }
  }
  for (const id in depth) (rows[depth[id]] ??= []).push(id);
  const loose = scope.filter(id => !(id in depth)), tallest = Math.max(1, ...rows.map(r => r.length));
  rows.forEach((r, d) => r.forEach((id, n) => at[id] = [24 + d * 218, (n + Math.floor((tallest - r.length) / 2)) * 140]));
  loose.forEach((id, n) => at[id] = [24 + n * 178, tallest * 140]);
  const right = Math.max(...Object.values(at).map(p => p[0])) + 182, bottom = Math.max(...Object.values(at).map(p => p[1])) + 156;
  const zoom = mapZoom || Math.max(0.2, Math.min(1, ($('#wide').clientWidth - 48) / right, ($('#wide').clientHeight - 200) / bottom));
  mapNow = zoom;
  for (const f of [...issues(S, assets), ...(how ? playedIssues(S, how) : [])]) if (f.id) problems.set(f.id, (problems.get(f.id) ?? 0) + 1);
  const ends = new Set(how?.endings.map(e => e.scene));

  let lines = '', lanes = 0;
  const drawn = new Set();
  for (const id in at) if (scope.includes(id)) for (const to of links(S.scenes[id])) if (at[to] && !drawn.has(id + '>' + to)) {
    drawn.add(id + '>' + to);
    const [sx, sy] = at[id], [tx, ty] = at[to];
    const next = id in depth && to in depth && depth[to] === depth[id] + 1;
    const route = next
      ? `M${sx + 158} ${sy + 58}C${sx + 200} ${sy + 58} ${tx - 40} ${ty + 58} ${tx} ${ty + 58}`
      : `M${sx + 79} ${sy + 116}V${sy + 120 + (lanes++ % 4) * 5}H${tx - 10}V${ty + 58}H${tx}`;
    lines += `<path d="${route}" marker-end="url(#arrow)"/>`;
  }
  const nodes = Object.keys(at).map(id => {
    const tags = (id === S.project.start ? '<b class="tag">Start</b>' : '') + (ends.has(id) ? '<b class="tag end">End</b>' : '');
    const flag = problems.get(id) ? `<b class="flag" title="Things to fix here">${problems.get(id)}</b>` : '';
    return `<button class="node${scope.includes(id) ? ok.has(id) ? '' : ' lost' : ' far'}" data-a="open" data-id="${esc(id)}" aria-current="${id === S.cur}" style="left:${at[id][0]}px;top:${at[id][1]}px">${place(S.scenes[id].background)}<span>${esc(sceneName(id))}</span><span class="tags">${tags}</span>${flag}</button>`;
  }).join('');

  $('#wide').innerHTML = `<h2>${all ? 'Whole story' : esc(chapter.name)}</h2><p>Tap a scene to open it.${loose.length ? (all ? ' Scenes along the bottom can’t be reached from the start.' : ' Scenes along the bottom aren’t connected to the rest of this chapter.') : ''}</p>`
    + `<div class="mapbar"><div class="seg" role="group" aria-label="Scenes shown"><button data-a="scope" data-v="chapter" aria-pressed="${!all}">This chapter</button><button data-a="scope" data-v="story" aria-pressed="${all}">Whole story</button></div>`
    + `<div class="seg" role="group" aria-label="Zoom"><button data-a="zoom" data-v="out" aria-label="Zoom out">−</button><button data-a="zoom" data-v="fit">Fit</button><button data-a="zoom" data-v="in" aria-label="Zoom in">+</button></div></div>`
    + `<div class="mapbox" style="width:${right * zoom}px;height:${bottom * zoom}px"><div class="map" style="width:${right}px;height:${bottom}px;transform:scale(${zoom})"><svg width="${right}" height="${bottom}" aria-hidden="true"><defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0 10 5 0 10z" style="fill:var(--act);stroke:none"/></marker></defs>${lines}</svg>${nodes}</div></div>`;
  $('.mapbox').addEventListener('pointerdown', panMap);
}
// Dragging on empty space moves the map. Scenes are left alone, so a tap still opens them.
function panMap(e) {
  if (e.button || e.target.closest('button')) return;
  const wide = $('#wide'), x = e.clientX, y = e.clientY, left = wide.scrollLeft, top = wide.scrollTop;
  const move = m => { wide.scrollLeft = left - (m.clientX - x); wide.scrollTop = top - (m.clientY - y); };
  const stop = () => {
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', stop);
    removeEventListener('pointercancel', stop);
  };
  addEventListener('pointermove', move);
  addEventListener('pointerup', stop);
  addEventListener('pointercancel', stop);
}

// A long way to an ending keeps its first and last three choices, with a count in between.
const shortPath = path => path.length > 6 ? [...path.slice(0, 3), `… ${path.length - 6} more`, ...path.slice(-3)].join(' › ') : path.join(' › ');
// What each number variable can be when a play gets to an ending, e.g. “ana 4–9 · ben 0”.
// Variables that never leave their starting value are left out.
const levels = ranges => Object.entries(ranges).filter(([name, [low, high]]) => low !== high || low !== S.project.variables[name]).map(([name, [low, high]]) => `${esc(name)} ${Math.round(low * 100) / 100}${low === high ? '' : '–' + Math.round(high * 100) / 100}`).join(' · ');

function drawCheck() {
  const fix = issues(S, assets), ready = playFresh(), how = ready ? plays.result : null;
  if (!ready) setTimeout(() => { if (mode === 'check') { playedNow(); drawCheck(); } });
  const problems = how ? playedIssues(S, how) : [], total = fix.length + problems.length;
  const n = numbers(S, how ?? { endings: [], reading: null }), plus = how && !how.complete ? '+' : '';
  const jump = f => f.lib
    ? `<button class="issue" data-a="view" data-v="library" data-tab="${f.lib}"><i class="bgth blank"></i><span><b>Library</b>${esc(f.message)}</span></button>`
    : `<button class="issue" data-a="open" data-id="${esc(f.id)}" data-i="${f.step}" data-k="${f.box}">${place(S.scenes[f.id].background)}<span><b>${esc(sceneName(f.id))}</b>${esc(f.message)}</span></button>`;
  const heading = total ? `${total} ${total === 1 ? 'thing' : 'things'} to fix` : !how ? 'Checking the story' : how.complete ? 'Everything connects' : 'Nothing wrong found yet';
  const sub = total ? 'Tap one to go straight to it.' : !how ? 'Checking how the story plays…' : how.complete ? 'Every scene can be reached, no text is missing, and every picture and sound is there.' : 'Nothing wrong was found in the routes that were checked.';
  const most = Math.max(1, ...n.perCharacter.map(c => c[1]));
  const minutes = !how ? '…' : !how.complete ? 'Unknown' : n.minutes ? (n.minutes[0] === n.minutes[1] ? `${n.minutes[0]}` : `${n.minutes[0]}–${n.minutes[1]}`) : 'Unknown';
  $('#wide').innerHTML = `<h2>${heading}</h2><p>${sub}</p>`
    + '<h3>What to fix</h3>' + (fix.length ? fix.map(jump).join('') : '<p>Nothing to fix.</p>')
    + '<h3>When played</h3>' + (!how ? '<p>Checking the routes…</p>' : (problems.length ? problems.map(jump).join('') : `<p>${how.complete ? 'Every scene and option can be reached.' : 'Nothing found in the routes that were checked.'}</p>`))
    + (how && !how.complete ? `<p>This story is too large to try every path. ${how.scenes.size} of ${n.scenes} scenes were tried, so anything the check doesn’t list may still be wrong.</p>` : '')
    + '<h3>Endings</h3>' + (!how ? '<p>Checking the routes…</p>' : how.endings.length
      ? how.endings.map(e => `<button class="issue" data-a="open" data-id="${esc(e.scene)}">${place(S.scenes[e.scene].background)}<span><b>${esc(sceneName(e.scene))}</b>${esc(shortPath(e.path) || 'Starts here')}${levels(e.ranges) ? `<br><small>${levels(e.ranges)}</small>` : ''}</span></button>`).join('')
      : `<p>${how?.complete === false ? 'No ending has been found yet, because not every path was tried.' : 'No play reaches an ending.'}</p>`)
    + '<h3>Your story in numbers</h3>'
    + `<div class="stats"><div><b>${n.words.toLocaleString('en-GB')}</b><small>words</small></div><div><b>${n.scenes}</b><small>${n.scenes === 1 ? 'scene' : 'scenes'}</small></div><div><b>${n.choices}</b><small>${n.choices === 1 ? 'choice' : 'choices'}</small></div><div><b>${how ? n.endings + plus : '…'}</b><small>${how && n.endings === 1 ? 'ending' : 'endings'}</small></div><div><b>${minutes}</b><small>${minutes === '1' || minutes === 1 ? 'minute' : 'minutes'} to read</small></div></div>`
    + '<h3>Lines per character</h3>' + (n.perCharacter.length
      ? n.perCharacter.map(([id, lines, words]) => `<div class="bar"><span>${esc(personName(id))}</span><span class="track"><i style="width:${lines / most * 100}%;background:${colourOf(id)}"></i></span><small>${lines} ${lines === 1 ? 'line' : 'lines'}, ${words.toLocaleString('en-GB')} words</small></div>`).join('')
      : '<p>No one speaks in this story yet.</p>');
}

// ---------- pop-up menus ----------
// items: [value, html, selected, disabled]. A kind puts recent picks first and is remembered.
function pop(from, items, cls, then, kind) {
  const p = $('#pop');
  if (kind) {
    const order = recent[kind] ?? [], rank = v => v === '' ? -1 : order.includes(v) ? order.indexOf(v) : order.length;
    items = items.map((x, n) => [x, n]).sort((a, b) => rank(a[0][0]) - rank(b[0][0]) || a[1] - b[1]).map(([x]) => x);
  }
  popped = { from, then, kind };
  p.className = cls + ' open';
  p.innerHTML = (items.length > 8 && cls !== 'menu' ? '<input id="popfind" type="search" placeholder="Search" aria-label="Search this list">' : '')
    + items.map(([v, html, on, off]) => v === '-' ? '<hr>' : v === '#' ? `<p class="group">${html}</p>` : `<button data-pick="${esc(v)}" aria-selected="${!!on}"${off ? ' disabled' : ''}>${html}</button>`).join('');
  const b = from.getBoundingClientRect(), w = p.offsetWidth, h = p.offsetHeight, below = b.bottom + 6;
  p.style.left = Math.max(8, Math.min(b.left, innerWidth - w - 8)) + 'px';
  p.style.top = (below + h < innerHeight ? below : Math.max(8, b.top - h - 6)) + 'px';
  (p.querySelector('[aria-selected=true]') ?? p.querySelector('button:enabled'))?.focus({ preventScroll: true });
}
function closePop() {
  $('#pop').className = '';
  popped = null;
}
function remember(kind, value) {
  if (!kind || value === '') return;
  recent[kind] = [value, ...(recent[kind] ?? []).filter(v => v !== value)].slice(0, 6);
  localStorage.setItem('vn-recent', JSON.stringify(recent));
}

// ---------- editing ----------
// A character's last pose and place, or a free place on stage.
function placement(character, after) {
  const before = scene().steps.slice(0, after + 1).findLast(s => (s.type === 'text' || s.type === 'show') && s.character === character);
  const used = Object.values(stageAt(after).cast).map(c => c.position);
  return {
    pose: before?.pose ?? Object.keys(people()[character]?.poses ?? {})[0] ?? '',
    position: before && before.position !== 'off' ? before.position : ['left', 'right', 'center'].find(p => !used.includes(p)) ?? 'center',
  };
}
function textStep(character, after, texts = ['']) {
  return { id: newId('s'), type: 'text', character, ...(character && placement(character, after)), background: '', music: '', boxes: texts.map(newBox) };
}
function setCharacter(steps, i, character) {
  const s = steps[i];
  if (s.type === 'hide') { s.character = character; return; }
  if (s.type === 'show') { Object.assign(s, { character }, placement(character, i - 1)); return; }
  const { id, background, music, boxes } = s;
  steps[i] = { ...textStep(character, i - 1), id, background, music, boxes };
}
function fresh(type) {
  const id = newId('s'), onStage = Object.keys(stageAt(S.sel).cast), vars = S.project.variables;
  const numbers = Object.keys(vars).filter(v => !textVar(v)), texts = Object.keys(vars).filter(textVar);
  return {
    choice: () => ({ id, type, prompt: '', options: [newOption(), newOption()] }),
    background: () => ({ id, type, background: Object.keys(places()).find(b => b !== stageAt(S.sel).background) ?? scene().background }),
    hide: () => ({ id, type, character: onStage[0] ?? Object.keys(people())[0] ?? '' }),
    show: () => { const character = Object.keys(people()).find(c => !onStage.includes(c)) ?? Object.keys(people())[0] ?? ''; return { id, type, character, ...placement(character, S.sel) }; },
    sound: () => ({ id, type, sound: recent.sound?.find(v => v in sounds()) ?? Object.keys(sounds())[0] ?? '' }),
    wait: () => ({ id, type, seconds: 1 }),
    effect: () => ({ id, type, effect: 'shake' }),
    // Saves the answer in the first text variable, or makes player_name (see insert).
    ask: () => { const name = texts[0] ?? (vars.player_name === undefined ? 'player_name' : ''); return { id, type, prompt: '', var: name, default: vars[name] ?? '' }; },
    if: () => ({ id, type, ...(numbers.length && { if: { var: numbers[0], op: '>=', value: 1 } }), to: '' }),
    set: () => ({ id, type, var: numbers[0] ?? 'points', op: 'add', value: 1 }),
    event: () => ({ id, type, name: '', args: {}, save_as: '' }),
  }[type]();
}
function insert(step) {
  const at = scene().steps.length ? S.sel + 1 : 0;
  change(s => {
    s.steps.splice(at, 0, step);
    if (step.type === 'set') S.project.variables[step.var] ??= 0;
    if (step.type === 'ask' && step.var) S.project.variables[step.var] ??= '';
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
// Writes text into a text box in place of the selection, then selects [from, to] in the new text.
function writeInBox(i, k, [start, end], text, [from, to], extra = () => {}) {
  const old = scene().steps[i].boxes[k].text;
  change(x => { x.steps[i].boxes[k].text = old.slice(0, start) + text + old.slice(end); S.sel = i; S.sub = k; extra(); });
  focusBox(i, k);
  $(`#tx${i}-${k}`).setSelectionRange(from, to);
}
// Puts the mark around the selection, or between two marks at the cursor. The selection stays on the same words.
function wrapInBox(i, k, [start, end], mark) {
  const body = scene().steps[i].boxes[k].text.slice(start, end);
  writeInBox(i, k, [start, end], mark + body + mark, [start + mark.length, end + mark.length]);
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
// Without a step, goes back to where the writer last was in that scene.
function openScene(id, i, k = 0) {
  lastAt.set(S.cur, [S.sel, S.sub]);
  const [sel, sub] = i === undefined ? lastAt.get(id) ?? [0, 0] : [i, k];
  Object.assign(S, { cur: id, sel, sub });
  mode = 'edit';
  $('#app').classList.remove('drawer');
  save(); draw();
  $('#list').scrollTop = 0;
  if (i !== undefined) focusBox(i, k);
  else if (sel) $(`.step[data-i="${S.sel}"]`)?.scrollIntoView({ block: 'center' });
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
const renameScene = (from, to) => change(() => relink({ [from]: to }));
// Points every link at new scene names. A scene renamed to '' is taken out, and links to it carry on instead.
function relink(names) {
  const point = id => id in names ? names[id] : id, next = {};
  for (const id in S.scenes) {
    let s = S.scenes[id];
    if (links(s).some(to => to in names)) {
      s = clone(s);
      s.next = point(s.next);
      for (const x of s.steps) {
        for (const o of x.options ?? []) o.to = point(o.to);
        if (x.type === 'if') x.to = point(x.to);
      }
    }
    if (!(id in names)) next[id] = s;
    else if (names[id]) next[names[id]] = { ...s, id: names[id] };
  }
  S.scenes = next;
  for (const c of S.project.chapters) c.scenes = c.scenes.map(point).filter(Boolean);
  S.project.chapters = S.project.chapters.filter(c => c.scenes.length);
  S.project.start = point(S.project.start) || sceneIds(S)[0];
  if (S.cur in names) Object.assign(S, { cur: names[S.cur] || sceneIds(S)[0], sel: 0, sub: 0 });
}
function copyScene() {
  const from = scene(), id = slug(S.cur + ' copy', S.scenes);
  change(() => {
    const c = chapterOf(S.cur).scenes;
    c.splice(c.indexOf(S.cur) + 1, 0, id);
    S.scenes[id] = { ...clone(from), id, title: from.title ? from.title + ' (copy)' : '', steps: from.steps.map(s => renew(clone(s))) };
  });
  openScene(id);
}
async function askVariable() {
  const name = await ask({ title: 'New variable', text: 'Variables count things such as trust or money.', label: 'Variable name', placeholder: 'mia_trust', ok: 'Add', check: v => v ? '' : 'Give the variable a name.' });
  return name ? slug(name, {}, 'variable') : null;
}

// ---------- the library ----------
const TABS = [['characters', 'Characters'], ['backgrounds', 'Backgrounds'], ['sounds', 'Music and sounds'], ['variables', 'Variables']];
const COLORS = ['#c2415f', '#23727f', '#a3601a', '#6a4bc4', '#2f7d32', '#b0407f', '#3d5fa8', '#8a6d1f'];
const usedText = n => n ? `Used ${n === 1 ? 'once' : `${n} times`}` : 'Not used yet';
const field = (lib, value, label, extra = '') => `<input data-lib="${lib}" value="${esc(value)}" aria-label="${label}" ${extra}>`;
const dots = (a, label, extra = '') => `<button class="ic" data-a="${a}" aria-label="${label}" ${extra}>${DOTS}</button>`;

function drawLibrary() {
  const used = usage(S), n = (kind, id) => used.get(`${kind}:${id}`) ?? 0;
  let h = `<h2>Library</h2><p>Pictures and sounds are kept on this device and go into the export. Tap a picture to replace it.</p><div class="seg tabs">${TABS.map(([v, t]) => `<button data-a="view" data-v="library" data-tab="${v}" aria-pressed="${libTab === v}">${t}</button>`).join('')}</div>`;
  if (libTab === 'characters') {
    h += Object.entries(people()).map(([id, c]) => `<section class="ent" data-kind="characters" data-id="${esc(id)}"><div class="row">${face(id)}${field('name', c.name, 'Character name', 'class="big"')}<input type="color" data-lib="color" value="${esc(/^#[0-9a-f]{6}$/i.test(c.color) ? c.color : '#2440e0')}" aria-label="Name tag colour for ${esc(c.name)}"><small>${usedText(n('character', id))}</small>${dots('libMenu', `Options for ${esc(c.name)}`)}</div>
      <div class="tiles poses">${Object.entries(c.poses ?? {}).map(([p, pose]) => `<div class="tile" data-pose="${esc(p)}"><button class="pic" data-a="replace" aria-label="Replace the picture for ${esc(pose.name)}">${img(pose.image)}</button><div class="row">${field('pose', pose.name, 'Pose name')}${dots('poseMenu', `Options for ${esc(pose.name)}`)}</div><small>${usedText(n('pose', `${id}/${p}`))}</small></div>`).join('')}
      <button class="tile addtile" data-a="addFiles" data-what="pose">Add poses</button></div></section>`).join('')
      + '<div class="row"><button class="out" data-a="addCharacter">Add a character</button><button class="out" data-a="makeCharacter">Make a character</button></div>';
  }
  if (libTab === 'backgrounds') {
    h += `<div class="tiles wide">${Object.entries(places()).map(([id, b]) => `<div class="tile" data-kind="backgrounds" data-id="${esc(id)}"><button class="pic" data-a="replace" aria-label="Replace the picture for ${esc(b.name)}">${img(b.image)}</button><div class="row">${field('name', b.name, 'Background name')}${dots('libMenu', `Options for ${esc(b.name)}`)}</div><small>${usedText(n('background', id))}</small></div>`).join('')}
      <button class="tile addtile" data-a="addFiles" data-what="backgrounds">Add backgrounds</button><button class="tile addtile" data-a="makeBackground">Make a background</button></div>`;
  }
  if (libTab === 'sounds') {
    const list = (kind, title, word) => `<h3>${title}</h3>${Object.entries(S.library[kind]).map(([id, m]) => `<div class="ent row" data-kind="${kind}" data-id="${esc(id)}"><button class="ic" data-a="listen" data-kind="${kind}" data-v="${esc(id)}" aria-label="Listen to ${esc(m.name)}">${PLAY}</button>${field('name', m.name, `Name of ${word}`, 'class="big"')}<small>${esc(m.file?.split('/').pop() ?? '')}<br>${usedText(n(kind === 'music' ? 'music' : 'sound', id))}</small>${dots('libMenu', `Options for ${esc(m.name)}`)}</div>`).join('')}<button class="out" data-a="addFiles" data-what="${kind}">Add ${title.toLowerCase()}</button>`;
    h += list('music', 'Music', 'the music') + list('sounds', 'Sounds', 'the sound') + '<p>Music loops until it changes. Sounds play once. Godot plays MP3, OGG and WAV files.</p>';
  }
  if (libTab === 'variables') {
    h += `<p>Variables hold a number, such as trust or money, or text, such as a name. Choices, jumps, gameplay and questions can change them and check them.</p>${Object.entries(S.project.variables).map(([v, start]) => `<div class="ent row" data-kind="variables" data-id="${esc(v)}">${field('varName', v, 'Variable name', 'class="big" autocapitalize="off" autocorrect="off" spellcheck="false"')}<select class="w170" data-lib="kind" aria-label="Kind of ${esc(v)}"><option value="number"${textVar(v) ? '' : ' selected'}>Number</option><option value="text"${textVar(v) ? ' selected' : ''}>Text</option></select><label>Starts at${textVar(v)
      ? `<input class="w170" data-lib="start" value="${esc(start)}" aria-label="Starting text">`
      : `<input class="w90" data-lib="start" type="number" step="any" inputmode="decimal" value="${esc(start)}">`}</label>${n('variable', v) ? `<button class="tally" data-a="whereVar" data-id="${esc(v)}" aria-expanded="${openVar === v}">${usedText(n('variable', v))}</button>` : `<small>${usedText(0)}</small>`}<button class="ic" data-a="dropVariable" aria-label="Delete ${esc(v)}"${n('variable', v) ? ' disabled title="Still used"' : ''}>${CROSS}</button>${openVar === v ? usesOf(v) : ''}</div>`).join('')}<button class="out" data-a="addVariable">Add a variable</button>`;
  }
  $('#wide').innerHTML = `<div class="lib">${h}</div>`;
}

// Every step that changes or checks a variable, so a writer can find them in a long story.
const usesOf = v => `<div class="uses">${variableUses(S, v).map(u => `<button data-a="open" data-id="${esc(u.id)}" data-i="${u.step}" data-k="${u.box}"><b>${esc(sceneName(u.id))}</b>Step ${u.step + 1}: ${u.role}</button>`).join('') || '<small>Nothing uses it yet.</small>'}</div>`;

// Where a library control is: the kind ("characters"), the id and, for poses, the pose.
function libSpot(e) {
  const ent = e.closest('[data-kind]');
  return { kind: ent.dataset.kind, id: ent.dataset.id, pose: e.closest('[data-pose]')?.dataset.pose };
}
function changeLibrary(edit, key) {
  change(() => { S.library = clone(S.library); edit(S.library); }, key);
}
function libInput(e) {
  const { kind, id, pose } = libSpot(e), v = e.value;
  if (e.dataset.lib === 'start') return change(() => { S.project.variables[id] = valueOf(id, v); }, 'start' + id);
  if (e.dataset.lib === 'kind') return changeKind(id, v);
  if (e.dataset.lib === 'varName') return;
  changeLibrary(lib => {
    const what = lib[kind][id];
    if (e.dataset.lib === 'pose') what.poses[pose].name = v;
    else what[e.dataset.lib] = v;
  }, `lib${kind}${id}${pose}${e.dataset.lib}`);
}
// Changes every step of every scene, keeping scenes that don't change as they are.
function everyStep(edit) {
  for (const sid in S.scenes) {
    const s = clone(S.scenes[sid]);
    s.steps.forEach(edit);
    if (JSON.stringify(s) !== JSON.stringify(S.scenes[sid])) S.scenes[sid] = s;
  }
}
// Puts a variable name into {braces} wherever a step or a character says it.
function renameBraces(x, from, to) {
  const put = text => text.replaceAll(`{${from}}`, `{${to}}`);
  for (const b of x.boxes ?? []) b.text = put(b.text);
  for (const o of x.options ?? []) o.text = put(o.text);
  if (x.prompt !== undefined) x.prompt = put(x.prompt);
  for (const k in x.args ?? {}) if (typeof x.args[k] === 'string') x.args[k] = put(x.args[k]);
}
function renameVariable(from, wanted) {
  const to = slug(wanted, {}, '');
  if (!to || to === from) return draw();
  if (to in S.project.variables) { draw(); return notice(`There is already a variable called ${to}.`); }
  change(() => {
    S.project.variables = Object.fromEntries(Object.entries(S.project.variables).map(([k, v]) => [k === from ? to : k, v]));
    const point = r => { if (r?.var === from) r.var = to; };
    everyStep(x => {
      if ((x.type === 'set' || x.type === 'ask') && x.var === from) x.var = to;
      if (x.type === 'event' && x.save_as === from) x.save_as = to;
      point(x.if);
      for (const o of x.options ?? []) point(o.if);
      renameBraces(x, from, to);
    });
    S.library = clone(S.library);
    for (const c of Object.values(S.library.characters)) c.name = c.name.replaceAll(`{${from}}`, `{${to}}`);
  });
  notice('');
}
// A variable’s kind decides what its starting value and its uses look like: "" for text, 0 for numbers.
function changeKind(name, kind) {
  const text = kind === 'text';
  if (text === textVar(name)) return;
  change(() => {
    S.project.variables = { ...S.project.variables, [name]: text ? '' : 0 };
    everyStep(x => {
      if (x.type === 'set' && x.var === name) Object.assign(x, { op: text ? 'set' : x.op, value: valueOf(name, x.value) });
      if (x.type === 'event' && x.save_as === name && text) x.save_as = '';
      for (const r of [x.if, ...(x.options ?? []).map(o => o.if)]) if (r?.var === name) Object.assign(r, text ? { op: '==', value: '' } : { op: '>=', value: 1 });
    });
  });
}

// Made pictures are drawn from their look, so each one can be drawn again. Only pictures still at the made path are redrawn.
function madePictures(kind, id, item) {
  const bytes = text => new TextEncoder().encode(text);
  if (kind === 'characters') return Object.entries(item.poses ?? {}).filter(([p, pose]) => pose.image === `art/characters/${id}/${p}.svg`).map(([p, pose]) => [pose.image, bytes(character(item.look, p))]);
  return item.image === `art/backgrounds/${id}.svg` ? [[item.image, bytes(background(item.look.kind, item.look.time, item.look.palette))]] : [];
}
const cantKeep = err => notice(`The files couldn’t be saved on this device (${err.message}).`);
// Saves files ([path, bytes]) and puts them in the library as one change. S.replaced holds the
// bytes of files that were replaced since the editor opened, so undo brings the old ones back.
async function keepFiles(files, edit) {
  const before = { ...S.replaced };
  for (const [path] of files) if (assets.has(path)) before[path] ??= assets.get(path);
  try { for (const [path, data] of files) await addAsset(path, data); } catch (err) { return cantKeep(err); }
  S = { ...S, replaced: before };
  change(() => { S.replaced = { ...before, ...Object.fromEntries(files) }; S.library = clone(S.library); edit(S.library); });
  notice('');
}

// Files from the iPad: Photos, Files or the camera.
let picking = null;
function pickFiles(accept, multiple, then) {
  const f = $('#pick');
  f.accept = accept; f.multiple = multiple; f.value = '';
  picking = then;
  f.click();
}
const niceName = file => { const s = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Untitled'; return s[0].toUpperCase() + s.slice(1); };
// What a file really is, from its first bytes, since names can be wrong.
function kindOf(b) {
  const text = (from, to) => String.fromCharCode(...b.slice(from, to));
  if (b[0] === 0x89 && text(1, 4) === 'PNG') return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return 'webp';
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WAVE') return 'wav';
  if (text(0, 4) === 'OggS') return 'ogg';
  if (text(0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'mp3';
  if (/^\s*(<\?xml|<svg|<!--)/i.test(new TextDecoder().decode(b.slice(0, 200)))) return 'svg';
  return '';
}
async function readFile(file, audio) {
  const data = new Uint8Array(await file.arrayBuffer()), kind = kindOf(data);
  if (audio) {
    if (!['mp3', 'ogg', 'wav'].includes(kind)) throw new Error(`${file.name} can’t be played in Godot. Use an MP3, OGG or WAV file`);
    return [kind, data];
  }
  if (['png', 'jpg', 'webp', 'svg'].includes(kind)) return [kind, data];
  // Anything else, such as a HEIC photo, becomes a PNG that Godot can read.
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Error(`${file.name} couldn’t be read as a picture`); }
  const canvas = Object.assign(document.createElement('canvas'), { width: bitmap.width, height: bitmap.height });
  canvas.getContext('2d').drawImage(bitmap, 0, 0);
  const blob = await new Promise(done => canvas.toBlob(done, 'image/png'));
  return ['png', new Uint8Array(await blob.arrayBuffer())];
}
const FOLDERS = { backgrounds: 'art/backgrounds', music: 'audio/music', sounds: 'audio/sounds' };
// Adds files as new poses, backgrounds, music or sounds, or replaces one entry's file.
async function takeFiles(files, { kind, id, pose, replace }) {
  const audio = kind === 'music' || kind === 'sounds', added = [];
  try {
    for (const file of files) {
      const [ext, data] = await readFile(file, audio);
      added.push({ name: niceName(file), ext, data });
    }
  } catch (err) { return notice(err.message + '. Nothing was added.'); }
  const lib = clone(S.library), writes = [];
  for (const { name, ext, data } of added) {
    if (kind === 'characters') {
      const poses = lib.characters[id].poses ??= {}, p = replace ? pose : slug(name, poses, 'pose');
      const path = `art/characters/${id}/${p}.${ext}`;
      poses[p] = { name: replace ? poses[p].name : name, image: path };
      writes.push([path, data]);
    } else {
      const own = replace ? id : slug(name, lib[kind], kind === 'backgrounds' ? 'background' : 'sound');
      const path = `${FOLDERS[kind]}/${own}.${ext}`;
      lib[kind][own] = { ...lib[kind][own], name: replace ? lib[kind][own].name : name, [audio ? 'file' : 'image']: path };
      writes.push([path, data]);
    }
  }
  await keepFiles(writes, into => Object.assign(into, lib));
}
const libActions = {
  async addCharacter() {
    const name = await ask({ title: 'New character', label: 'What is the character called?', placeholder: 'Mia', ok: 'Add', check: v => v ? '' : 'Give the character a name.' });
    if (!name) return;
    const id = slug(name, people(), 'character');
    changeLibrary(lib => { lib.characters[id] = { name, color: COLORS[Object.keys(lib.characters).length % COLORS.length], poses: {} }; });
  },
  addFiles(e) {
    const what = e.dataset.what, spot = what === 'pose' ? { ...libSpot(e), kind: 'characters' } : { kind: what };
    pickFiles(what === 'music' || what === 'sounds' ? 'audio/*,.mp3,.ogg,.wav' : 'image/*', true, files => takeFiles(files, spot));
  },
  replace(e) {
    const spot = libSpot(e);
    pickFiles(spot.kind === 'music' || spot.kind === 'sounds' ? 'audio/*,.mp3,.ogg,.wav' : 'image/*', false, files => takeFiles(files, { ...spot, replace: true }));
  },
  libMenu(e) {
    const { kind, id } = libSpot(e), word = { characters: 'character', backgrounds: 'background', music: 'music', sounds: 'sound' }[kind];
    const n = usage(S).get(`${word}:${id}`) ?? 0, audio = kind === 'music' || kind === 'sounds';
    const made = S.library[kind][id]?.look;
    pop(e, [...(made ? [['look', kind === 'characters' ? 'Change how they look' : 'Change how it looks']] : []), ...(kind === 'characters' ? [] : [['replace', audio ? 'Replace the file' : 'Replace the picture']]),
      ['delete', n ? `Can’t delete: ${usedText(n).toLowerCase()}` : 'Delete', false, !!n]], '', what => {
      if (what === 'look') return libActions.changeLook(e);
      if (what === 'replace') return libActions.replace(e);
      changeLibrary(lib => { delete lib[kind][id]; });
    });
  },
  poseMenu(e) {
    const { id, pose } = libSpot(e), n = usage(S).get(`pose:${id}/${pose}`) ?? 0;
    pop(e, [['replace', 'Replace the picture'], ['fit', 'Size and place'], ['delete', n ? `Can’t delete: ${usedText(n).toLowerCase()}` : 'Delete this pose', false, !!n]], '', what => {
      if (what === 'replace') return libActions.replace(e);
      if (what === 'fit') return fitPose(id, pose);
      changeLibrary(lib => { delete lib.characters[id].poses[pose]; });
    });
  },
  async makeCharacter() {
    const made = await designCharacter(randomLook(), '');
    if (!made) return;
    const id = slug(made.name, people(), 'character');
    const next = { name: made.name, color: COLORS[Object.keys(people()).length % COLORS.length], look: made.look, poses: Object.fromEntries(POSES.map(([p, name]) => [p, { name, image: `art/characters/${id}/${p}.svg` }])) };
    await keepFiles(madePictures('characters', id, next), lib => { lib.characters[id] = next; });
  },
  async makeBackground() {
    const made = await designBackground(randomBackground(), '');
    if (!made) return;
    const id = slug(made.name, places(), 'background');
    const next = { name: made.name, image: `art/backgrounds/${id}.svg`, look: made.look };
    await keepFiles(madePictures('backgrounds', id, next), lib => { lib.backgrounds[id] = next; });
  },
  async changeLook(e) {
    const { kind, id } = libSpot(e), item = S.library[kind][id];
    const made = await (kind === 'characters' ? designCharacter : designBackground)(item.look);
    if (!made) return;
    const next = { ...item, look: made.look };
    await keepFiles(madePictures(kind, id, next), lib => { lib[kind][id] = next; });
  },
  async addVariable() {
    const id = await askVariable();
    if (id) change(() => { S.project.variables = { ...S.project.variables, [id]: S.project.variables[id] ?? 0 }; });
  },
  dropVariable(e) {
    const { id } = libSpot(e);
    change(() => { delete S.project.variables[id]; });
  },
};

// Sizing a pose. The picture is shown on a stage, so the writer sees where it will sit.
let fitting = { id: '', pose: '', where: 'center' };
const FIT_PLACES = [['left', 'Left'], ['center', 'Middle'], ['right', 'Right']];
const FIT_ACTIONS = [['size-', 'Smaller'], ['size+', 'Bigger'], ['lift+', 'Higher'], ['lift-', 'Lower'], ['reset', 'Reset']];
function fitPose(id, pose) {
  fitting = { id, pose, where: 'center' };
  dialog(fitHtml(), [['done', 'Done', 'pri']], 'fit').then(closeDialog);
}
function fitHtml() {
  const { id, pose, where } = fitting, c = people()[id], p = c.poses[pose], fit = fitOf(p), bg = Object.keys(places())[0];
  return `<h2>Size and place ${esc(p.name)}</h2>
  <p class="hint">Set this once. It applies wherever this pose is shown.</p>
  <div class="stage">${img(places()[bg]?.image, 'back')}<div class="who ${where}" style="${fitStyle(p)}">${sprite(id, pose, '')}</div></div>
  <div class="row" role="group" aria-label="Where to preview">${FIT_PLACES.map(([v, t]) => `<button class="out" data-fit="where" data-v="${v}" aria-pressed="${where === v}">${t}</button>`).join('')}</div>
  <div class="row" role="group" aria-label="Adjust">${FIT_ACTIONS.map(([v, t]) => `<button class="out" data-fit="${v}">${t}</button>`).join('')}</div>
  <p class="hint">Size ${Math.round(fit.size * 100)}%, height ${fit.lift}%.</p>
  <div class="row"><button class="out" data-fit="copy">Use these for every pose of ${esc(c.name)}</button></div>`;
}
function fitStep(b) {
  const { id, pose } = fitting, k = b.dataset.fit;
  if (k === 'where') fitting.where = b.dataset.v;
  else if (k === 'copy') changeLibrary(lib => { const poses = lib.characters[id].poses, fit = fitOf(poses[pose]); for (const p in poses) poses[p] = setFit(poses[p], fit); });
  else changeLibrary(lib => { const poses = lib.characters[id].poses; poses[pose] = setFit(poses[pose], adjust(fitOf(poses[pose]), k)); }, `fit${id}${pose}`);
  $('#dlg .dbody').innerHTML = fitHtml();
  $$('#dlg [data-fit]').find(x => x.dataset.fit === k && x.dataset.v === b.dataset.v)?.focus();
}

// ---------- buttons ----------
// What the find and read-through views need from the editor.
const tools = {
  story: () => S,
  chapter: () => chapterOf(S.cur).id,
  commit: next => change(() => Object.assign(S, { project: next.project, scenes: next.scenes })),
  open: (id, i, k) => openScene(id, i, k),
};
const A = {
  open: e => openScene(e.dataset.id, ...(e.dataset.i ? [+e.dataset.i, +(e.dataset.k ?? 0)] : [])),
  whereVar: e => { openVar = openVar === e.dataset.id ? '' : e.dataset.id; drawLibrary(); },
  scope: e => { mapAll = e.dataset.v === 'story'; mapZoom = 0; drawMap(); },
  zoom: e => { mapZoom = e.dataset.v === 'fit' ? 0 : Math.min(1.5, Math.max(0.2, (mapZoom || mapNow) * (e.dataset.v === 'in' ? 1.25 : 0.8))); drawMap(); },
  writing: e => { writing = e.dataset.v; localStorage.setItem('vn-write', writing); draw(); },
  view: e => { mode = e.dataset.v; libTab = e.dataset.tab ?? libTab; draw(); $('#wide').scrollTop = 0; },
  listen: e => { const file = S.library[e.dataset.kind][e.dataset.v]?.file; if (urls.has(file)) { sample.src = urls.get(file); sample.play().catch(() => {}); } },
  drawer: () => $('#app').classList.toggle('drawer'),
  undo: () => travel(past, future),
  redo: () => travel(future, past),
  addScene: () => addScene(chapterOf(S.cur).id),
  addGroup: e => insert(textStep(e.dataset.v, S.sel)),
  addStep: e => insert(fresh(e.dataset.v)),
  character: (e, s, i) => pop(e, [...Object.keys(people()), ...(s.type === 'text' ? [''] : [])].map(id => [id, face(id) + esc(personName(id)), id === s.character]), '', id => change(x => setCharacter(x.steps, i, id)), 'character'),
  pose: (e, s, i) => pop(e, Object.keys(people()[s.character].poses).map(p => [p, sprite(s.character, p, 'pic') + esc(poseName(s.character, p)), p === s.pose]), 'grid', p => change(x => { x.steps[i].pose = p; })),
  position: (e, s, i) => change(x => { x.steps[i].position = e.dataset.v; }),
  background(e, s, i) {
    const whole = 'scene' in e.dataset, now = whole ? scene().background : s.background;
    const same = !whole && s.type === 'text' ? [['', place(stageAt(i - 1).background, 'wide') + 'Same background', !now]] : [];
    pop(e, [...same, ...Object.keys(places()).map(id => [id, place(id, 'wide') + esc(places()[id].name), id === now])], 'grid two', id => change(x => { (whole ? x : x.steps[i]).background = id; }), 'background');
  },
  addBox: (e, s, i) => addBox(i, s.boxes.length),
  boxMenu(e, s, i) {
    // Opening the menu moves focus, so the selection is remembered first.
    const k = +e.closest('.tb').dataset.k, n = s.boxes.length, ta = e.closest('.tb').querySelector('textarea'), at = [ta.selectionStart, ta.selectionEnd];
    pop(e, [['bold', 'Bold'], ['italic', 'Italic'], ['variable', 'Insert a variable'], ...(k ? [['split', 'Start a new group here'], ['up', 'Move up']] : []), ...(k < n - 1 ? [['down', 'Move down']] : []), ['delete', n > 1 ? 'Delete text box' : 'Clear text']], '', what => {
      if (what === 'bold') return wrapInBox(i, k, at, '**');
      if (what === 'italic') return wrapInBox(i, k, at, '*');
      if (what === 'variable') return pop(e, [...Object.keys(S.project.variables).map(v => [v, esc(v)]), ['+new', 'New variable…']], '', async name => {
        const v = name === '+new' ? await askVariable() : name;
        if (!v) return;
        const put = `{${v}}`;
        writeInBox(i, k, at, put, [at[0] + put.length, at[0] + put.length], () => { S.project.variables = { ...S.project.variables, [v]: S.project.variables[v] ?? 0 }; });
      });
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
      // A group with its own background or music keeps them, so it can’t be joined onto the group above.
      ...(s.type === 'text' && above?.type === 'text' && above.character === s.character && !s.background && !s.music ? [['join', 'Join to the group above']] : []),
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
  addSetting: (e, s, i) => {
    const args = s.args ?? {}, n = Object.keys(args).length;
    let name = 'setting', k = 2;
    while (name in args) name = `setting_${k++}`;
    change(x => { x.steps[i].args = { ...(x.steps[i].args ?? {}), [name]: 0 }; });
    $(`#ar${i}-${n}`)?.focus({ preventScroll: true });
  },
  removeSetting: (e, s, i) => {
    const n = +e.closest('.opt').dataset.n;
    change(x => { x.steps[i].args = Object.fromEntries(Object.entries(x.steps[i].args ?? {}).filter((_, j) => j !== n)); });
    $(`.step[data-i="${i}"] [data-a="addSetting"]`)?.focus({ preventScroll: true });
  },
  sceneMenu(e) {
    const ch = chapterOf(S.cur), n = ch.scenes.indexOf(S.cur), others = S.project.chapters.filter(c => c !== ch);
    pop(e, [['start', S.project.start === S.cur ? 'The story starts here' : 'Start the story here', S.project.start === S.cur],
      ['copy', 'Duplicate this scene'], ...(n ? [['up', 'Move up']] : []), ...(n < ch.scenes.length - 1 ? [['down', 'Move down']] : []),
      ...(others.length ? [['move', 'Move to another chapter']] : []), ['delete', 'Delete this scene', false, sceneIds(S).length < 2]], '', what => {
      if (what === 'start') change(() => { S.project.start = S.cur; });
      if (what === 'delete') renameScene(S.cur, '');
      if (what === 'copy') copyScene();
      if (what === 'up' || what === 'down') change(() => { const c = S.project.chapters.find(c => c.id === ch.id).scenes, to = n + (what === 'up' ? -1 : 1); [c[n], c[to]] = [c[to], c[n]]; });
      if (what === 'move') pop(e, others.map(c => [c.id, esc(c.name)]), '', to => change(() => {
        for (const c of S.project.chapters) c.scenes = c.scenes.filter(id => id !== S.cur);
        S.project.chapters.find(c => c.id === to).scenes.push(S.cur);
        S.project.chapters = S.project.chapters.filter(c => c.scenes.length);
      }));
    });
  },
  chapterMenu(e) {
    const all = S.project.chapters, n = all.findIndex(c => c.id === e.dataset.c), ch = all[n];
    pop(e, [['rename', 'Rename'], ['add', 'Add a scene'], ...(n ? [['up', 'Move up']] : []), ...(n < all.length - 1 ? [['down', 'Move down']] : []),
      ['delete', `Delete with its ${ch.scenes.length === 1 ? 'scene' : `${ch.scenes.length} scenes`}`, false, all.length < 2]], '', async what => {
      if (what === 'add') return addScene(ch.id);
      if (what === 'rename') {
        const name = await ask({ title: 'Rename chapter', label: 'Chapter name', value: ch.name, ok: 'Rename', check: v => v ? '' : 'Give the chapter a name.' });
        if (name) change(() => { S.project.chapters[n].name = name; });
      }
      if (what === 'up' || what === 'down') change(() => { const c = S.project.chapters, to = n + (what === 'up' ? -1 : 1); [c[n], c[to]] = [c[to], c[n]]; });
      if (what === 'delete' && await sure({ title: `Delete “${ch.name}”?`, text: `${ch.scenes.length === 1 ? 'Its one scene' : `Its ${ch.scenes.length} scenes`} will go too. Links to them will carry on to the next step instead. You can undo this.`, ok: 'Delete', danger: true })) {
        change(() => { S.project.chapters.splice(n, 1); relink(Object.fromEntries(ch.scenes.map(id => [id, '']))); });
      }
    });
  },
  storyMenu: e => pop(e, [['#', 'This story'], ['chapter', 'Add a chapter'], ['find', 'Find and replace'], ['read', 'Read it through'], ['versions', 'Earlier versions'],
    ['-'], ['#', 'Share and test'], ['webpage', 'Make a copy to share'], ['notes', notesLabel(S.project.title || 'Untitled story')], ['sync', syncConf ? 'GitHub sync settings' : 'Sync with GitHub'], ...(syncConf ? [['export', 'Export a zip']] : []),
    ['-'], ['#', 'All stories'], ['shelf', 'My stories'], ['-'], ['help', 'How to write a story']], 'menu', what => {
    e.focus({ preventScroll: true });
    ({ shelf: openShelf, help: openHelp, read: () => openRead(tools), find: () => findAndReplace(tools), versions: openVersions, chapter: addChapter, webpage: makeWebPage, notes: () => openReaderNotes({ story: () => S, modal, esc, openScene }), sync: () => syncSettings(), export: exportStory })[what]();
  }),
  help: () => openHelp(),
  shelf: openShelf,
  sync: () => runSync(),
  export: exportStory,
  ...libActions,
  play: e => play(e.dataset.start !== undefined),
};
// Copies need ids of their own.
const renew = s => ({ ...s, id: newId('s'), ...(s.boxes && { boxes: s.boxes.map(b => newBox(b.text)) }), ...(s.options && { options: s.options.map(o => ({ ...o, id: newId('o') })) }) });

// ---------- fields ----------
const typed = { // (step, value, box or option number)
  text: (s, v, n) => { s.boxes[n].text = v; },
  prompt: (s, v) => { s.prompt = v; },
  optionText: (s, v, n) => { s.options[n].text = v; },
  value: (s, v) => { s.value = valueOf(s.var, v); },
  optionValue: (s, v, n) => { s.options[n].if.value = valueOf(s.options[n].if.var, v); },
  jumpValue: (s, v) => { s.if.value = valueOf(s.if.var, v); },
  seconds: (s, v) => { s.seconds = Math.max(0.1, Number(v) || 0); },
  default: (s, v) => { s.default = v; },
  name: (s, v) => { s.name = v; },
  argValue: (s, v, n) => { const [name, old] = Object.entries(s.args)[n]; s.args = withSetting(s.args, n, name, typeof old === 'number' ? Number(v) || 0 : v); },
};
const chosen = {
  op: (s, v) => { s.op = v; },
  var: (s, v) => { s.var = v; s.value = valueOf(v, s.value); if (textVar(v)) s.op = 'set'; },
  askVar: (s, v) => { s.var = v; },
  effect: (s, v) => { s.effect = v; },
  saveAs: (s, v) => { s.save_as = v; },
  optionTo: (s, v, n) => { s.options[n].to = v; },
  optionOnce: (s, v, n) => { if (v) s.options[n].once = true; else delete s.options[n].once; },
  limit: (s, v) => { if (v === '') { delete s.seconds; delete s.timeout; } else s.seconds = Number(v); },
  timeout: (s, v) => { if (v) s.timeout = v; else delete s.timeout; },
  optionIf: (s, v, n) => setRule(s.options[n], v),
  optionOp: (s, v, n) => { s.options[n].if.op = v; },
  jumpIf: (s, v) => setRule(s, v),
  jumpOp: (s, v) => { s.if.op = v; },
  jumpTo: (s, v) => { s.to = v; },
  sound: (s, v) => { s.sound = v; remember('sound', v); },
  argKind: (s, v, n) => { const [name, old] = Object.entries(s.args)[n]; s.args = withSetting(s.args, n, name, kindValue(v, old)); },
  argVar: (s, v, n) => { const [name] = Object.entries(s.args)[n]; s.args = withSetting(s.args, n, name, `{${v}}`); },
};
// A setting keeps its place in the list when it is renamed or changed.
const withSetting = (args, n, name, value) => Object.fromEntries(Object.entries(args).map(([k, v], j) => j === n ? [name, value] : [k, v]));
// A new kind starts from the old value where it can: a number stays a number, text keeps its words.
function kindValue(kind, old) {
  if (kind === 'number') return typeof old === 'number' ? old : 0;
  if (kind === 'text') return variableRef(old) ? '' : String(old);
  return `{${Object.keys(S.project.variables)[0] ?? ''}}`;
}
// A setting can be renamed, but not to a name another setting has, and not to nothing.
function renameSetting(e) {
  const i = +e.closest('.step').dataset.i, n = +e.closest('.opt').dataset.n, name = e.value;
  const names = Object.keys(scene().steps[i].args ?? {});
  if (name === names[n]) return;
  if (!name.trim()) { draw(); return notice('A setting needs a name.'); }
  if (names.includes(name)) { draw(); return notice(`There is already a setting called “${name}”.`); }
  change(s => { const old = s.steps[i].args ?? {}; s.steps[i].args = withSetting(old, n, name, Object.values(old)[n]); });
}
function setRule(holder, v) {
  if (!v) delete holder.if;
  else if (holder.if?.var !== v) holder.if = textVar(v) ? { var: v, op: '==', value: '' } : { var: v, op: '>=', value: 1 };
}
document.addEventListener('input', async ev => {
  const e = ev.target, a = e.dataset.a;
  if (e.id === 'find') return drawSide();
  if (e.id === 'popfind') {
    const want = e.value.trim().toLowerCase();
    for (const b of $$('#pop button')) b.hidden = !!want && !b.textContent.toLowerCase().includes(want);
    return;
  }
  if (e.dataset.lib) return libInput(e);
  if (e.id === 'title') { change(s => { s.title = e.value; }, 'title' + S.cur); return drawSide(); }
  if (e.id === 'story') return change(() => { S.project.title = e.value; }, 'story');
  if (a === 'notes') { change(s => { s.notes = e.value; }, 'notes' + S.cur); return grow(e); }
  const step = e.closest('.step'), i = +(step?.dataset.i ?? -1), n = +(e.closest('.opt')?.dataset.n ?? e.closest('.tb')?.dataset.k ?? 0);
  if (typed[a]) {
    if (a === 'name') e.value = e.value.toLowerCase().replace(/[^a-z0-9_]/g, '_');
    change(s => typed[a](s.steps[i], e.value, n), `${a}${i}-${n}${S.cur}`);
    if (e.tagName === 'TEXTAREA') grow(e);
    return;
  }
  if (e.type === 'checkbox') return change(s => chosen[a](s.steps[i], e.checked, n));
  if (e.tagName !== 'SELECT') return;
  let value = e.value;
  if (value === '+new') {
    // A new variable is a number, except for an ask step, which needs text.
    const text = scene().steps[i]?.type === 'ask';
    value = await askVariable();
    if (value === null) return draw();
    change(s => { S.project.variables[value] ??= text ? '' : 0; chosen[a](s.steps[i], value, n); });
  } else if (a === 'next') change(s => { s.next = value; });
  else if (a === 'music') change(s => { (step ? s.steps[i] : s).music = value; });
  else if (a === 'mood') change(s => { s.mood = value; });
  else if (chosen[a]) change(s => chosen[a](s.steps[i], value, n));
  $(`${step ? `.step[data-i="${i}"] ` : ''}${e.closest('.opt') ? `.opt[data-n="${n}"] ` : ''}select[data-a="${a}"]`)?.focus({ preventScroll: true });
});
document.addEventListener('change', async ev => {
  const e = ev.target;
  if (e.dataset.lib === 'varName') return renameVariable(libSpot(e).id, e.value);
  if (e.dataset.a === 'argName') return renameSetting(e);
  if (e.id === 'pick' && e.files.length && picking) { picking([...e.files]); picking = null; return; }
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
    await openZip(() => file.arrayBuffer());
    e.value = '';
  }
});

// The Text view (scriptview.js) reads and changes the scene through this.
const scriptHost = {
  story: () => S, scene, sceneId: () => S.cur,
  change: (edit, key) => change(edit, key),
  select: (step, box) => { S.sel = step; S.sub = box; refresh(); },
  addSpeaker,
  addVariable,
  makeScene,
  face,
  openHelp: () => modal(TEXT_HELP, [['ok', 'Done']], 'wide', () => true),
};
// A new character from a line the writer typed, and the text read again so that line now speaks.
function addSpeaker(name, text) {
  const id = slug(name, people());
  change(s => {
    S.library = clone(S.library);
    S.library.characters[id] = { name, color: COLORS[Object.keys(people()).length % COLORS.length], poses: {} };
    Object.assign(s, fromScript(text, s, S).scene);
  }, 'speaker' + id);
  keepText(scene(), text);
}
// A variable a line uses, made with the text that was typed so the line reads it at once.
function addVariable(name, text, typed) {
  change(s => {
    S.project.variables[name] ??= text ? '' : 0;
    Object.assign(s, fromScript(typed, s, S).scene);
  }, 'variable' + name);
  keepText(scene(), typed);
}
// A scene that a line goes to, made in the same chapter as the scene being written.
function makeScene(id) {
  if (!/^[a-z0-9_]+$/.test(id) || S.scenes[id]) return notice(`“${id}” can’t be a scene name yet. Use small letters, numbers and underscores.`);
  const old = scene(), chapter = chapterOf(S.cur).id, title = id.replace(/_/g, ' ');
  change(() => {
    S.project.chapters.find(c => c.id === chapter).scenes.push(id);
    S.scenes[id] = { id, title: title[0].toUpperCase() + title.slice(1), background: old.background, music: old.music, next: '', steps: [{ id: newId('s'), type: 'text', character: '', background: '', music: '', boxes: [newBox()] }] };
  }, 'make' + id);
  drawSide();
}

// ---------- taps and keys ----------
document.addEventListener('click', ev => {
  if (ev.target.closest('#dlg')) {
    const b = ev.target.closest('[data-dlg]');
    if (b) reply(b.dataset.dlg);
    if (ev.target.closest('[data-fit]')) fitStep(ev.target.closest('[data-fit]'));
    return;
  }
  const pick = ev.target.closest('[data-pick]');
  if (pick) {
    const { from, then, kind } = popped, i = from.closest('.step')?.dataset.i, k = from.closest('.tb')?.dataset.k;
    remember(kind, pick.dataset.pick);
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
  if (player) return player.click(ev);
  if ($('#app').classList.contains('drawer') && !ev.target.closest('#side, #menu')) return $('#app').classList.remove('drawer');
  follow(ev.target);
  const e = ev.target.closest('button[data-a]'), i = +(e?.closest('.step')?.dataset.i ?? 0);
  if (e) A[e.dataset.a](e, scene().steps[i], i);
});
document.addEventListener('focusin', ev => follow(ev.target));
document.addEventListener('keydown', ev => {
  if ($('#dlg').open) {
    if (ev.key === 'Enter' && ev.target.tagName === 'INPUT') { ev.preventDefault(); $('#dlg .btns .pri')?.click(); }
    return;
  }
  if (!$('#shelf').hidden) return;
  if (player) return player.key(ev);
  if (ev.key === 'Escape') {
    if (popped) { const { from } = popped; closePop(); from.focus(); }
    else $('#app').classList.remove('drawer');
    return;
  }
  if (popped && /^Arrow/.test(ev.key)) {
    ev.preventDefault();
    const all = $$('#pop button:not([hidden]):enabled'), to = all.indexOf(document.activeElement) + (/Down|Right/.test(ev.key) ? 1 : -1);
    return all[(to + all.length) % all.length]?.focus();
  }
  // Typing in a long list searches it.
  if (popped && ev.key.length === 1 && !ev.metaKey && !ev.ctrlKey && ev.target.id !== 'popfind') $('#popfind')?.focus();
  if (popped && ev.key === 'Enter' && ev.target.id === 'popfind') { ev.preventDefault(); return $('#pop button:not([hidden]):enabled')?.click(); }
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
// The play view is in play.js. This is what it is given from the editor.
const sample = new Audio();
const host = {
  root: $('#play'),
  stage, esc, tuneName,
  soundFile: id => urls.get(sounds()[id]?.file),
  tuneFile: id => urls.get(tunes()[id]?.file),
  edit: (id, i, k) => { stop(); openScene(id, i, k); },
  close: () => { stop(); $('[data-a="play"].pri')?.focus({ preventScroll: true }); },
};
function play(fromStart) {
  stop();
  player = new Play(S, host, fromStart ? { id: S.project.start, step: 0, box: 0 } : { id: S.cur, step: S.sel, box: S.sub });
}
function stop() {
  player?.close();
  player = null;
}

// ---------- opening and exporting ----------
async function exportStory() {
  if (await sendZip(S, assets)) { unexported = false; save(); refresh(); }
}
// Makes a zip of a story, then shares it or downloads it. False if it was not sent.
async function sendZip(story, files) {
  const when = new Date(), two = n => String(n).padStart(2, '0');
  const name = `${slug(story.project.title)}-${when.getFullYear()}-${two(when.getMonth() + 1)}-${two(when.getDate())}-${two(when.getHours())}${two(when.getMinutes())}.zip`;
  const file = new File([toZip(story, files)], name, { type: 'application/zip' });
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch (e) {
      if (e.name !== 'AbortError') notice(`The story could not be exported (${e.message}).`);
      return false;
    }
  } else {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  return true;
}
// One .html file that plays the story in any browser, with its pictures and sounds inside.
async function makeWebPage() {
  const kind = await modal(`<h2>Who is the copy for?</h2><p>A copy for friends to test has an “Unclear?” button on each line. They can mark the lines that confuse them and send the list back to you.</p>`,
    [['testers', 'For friends to test', 'pri'], ['readers', 'Just to read']], '', v => v, null);
  if (!kind) return;
  const bytes = [...usedFiles(S.library)].reduce((n, path) => n + (assets.get(path)?.length ?? 0), 0);
  const mb = bytes * 4 / 3 / 1e6;
  if (mb > 25 && !await sure({ title: 'Make a large copy?', text: `It will be about ${Math.round(mb)} MB, because it holds every picture and sound the story uses.`, ok: 'Make it' })) return;
  try {
    const file = new File([await toWebPage(S, assets, { testers: kind === 'testers' })], `${slug(S.project.title, {}, 'story')}.html`, { type: 'text/html' });
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
    else {
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }
  } catch (e) {
    if (e.name !== 'AbortError') notice(`The copy could not be made (${e.message}).`);
  }
}
// Opens a zip as a story of its own on the shelf.
async function openZip(read) {
  try {
    const { story, assets: files } = await fromZip(new Uint8Array(await read()));
    await addStory(story, files);
  } catch (e) { notice(e.message); }
}
async function replaceStory(story, files) {
  await saving;
  clearTimeout(saveTimer);
  try { await versions.keepOrFail(S, assets); } catch (e) { await saveNow(); return notice(e.message); }
  const next = { ...story, cur: story.project.start, sel: 0, sub: 0 };
  await store.replaceAll(story, files, { cur: next.cur, sel: 0, sub: 0, unexported: false, unsynced: true });
  // The story was replaced, so the next sync asks which one to keep.
  syncBase = null;
  await store.setSync('base', null);
  S = next;
  past = []; future = []; unexported = false; unsynced = true; changedAt = Date.now(); mode = 'edit';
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
const openSample = () => openZip(sampleZip);
// A story with nothing in it, or with the pictures and sounds kept. Offers to export changes first.
async function newStory(draft = {}) {
  const begin = await modal(`<h2>Start a new story</h2>
    <label>Story title<input id="dlg-field" value="${esc(draft.title ?? '')}" placeholder="Name the story"></label>
    <fieldset><legend>What to begin with</legend>
    ${[['scene', 'A first scene with the characters here. You pick who, where and what they say'], ['library', 'An empty story, with the pictures and sounds already here'], ['bare', 'An empty story, with nothing in it']]
    .map(([v, t]) => `<label class="radio"><input type="radio" name="begin" value="${v}"${v === (draft.how ?? 'scene') ? ' checked' : ''}><span>${t}</span></label>`).join('')}</fieldset>
    <p class="bad" id="dlg-bad" role="alert" hidden></p>`,
  [['start', 'Start the story', 'pri'], ['cancel', 'Cancel']], '', () => {
    const title = $('#dlg-field').value.trim(), how = $('input[name=begin]:checked').value;
    return title ? { title, how } : complain('Give the story a name.');
  }, null);
  if (!begin) return;
  if (begin.how === 'scene') {
    const story = await startSheet({ library: S.library, title: begin.title, esc, face, picture: img });
    return story ? addStory(story, assets) : newStory(begin);
  }
  const bare = begin.how === 'bare', id = 'scene_1', empty = { characters: {}, backgrounds: {}, music: {}, sounds: {} };
  addStory({
    project: { format: FORMAT, title: begin.title, start: id, variables: {}, chapters: [{ id: 'ch01', name: 'One', scenes: [id] }] },
    library: bare ? empty : S.library,
    scenes: { [id]: { id, title: 'Scene 1', background: bare ? '' : Object.keys(places())[0] ?? '', music: 'none', next: '', steps: [{ id: newId('s'), type: 'text', character: '', background: '', music: '', boxes: [newBox()] }] } },
  }, bare ? new Map() : assets);
}
// ---------- stories on the shelf ----------
// Opening another story starts the editor again on it, so nothing from this one (undo, pictures, the
// open scene) carries over. Everything is saved first, and the scene and line of each story are kept.
async function switchTo(id) {
  if (id === storyId) return;
  await saveNow();
  shelf.remember(id);
  history.replaceState(null, '', `#story=${id}`);
  location.reload();
}
async function addStory(story, files) {
  await switchTo(await shelf.add(story, files));
}
const sampleStory = async () => {
  const { story, assets: files } = await fromZip(new Uint8Array(await sampleZip()));
  return shelf.add(story, files);
};
async function renameStory(id, title) {
  if (id !== storyId) return shelf.rename(id, title);
  change(() => { S.project.title = title; });
  await saveNow();
}
async function exportById(id) {
  if (id === storyId) return exportStory();
  const { story, assets: files } = await store.readAll(shelf.dbName(id));
  await sendZip(story, files);
}
async function openShelf() {
  await saveNow();
  return shelf.show({ current: storyId, go: switchTo, newStory, openFile: () => $('#file').click(), openSample, addSample: sampleStory, ask, sure, ago, rename: renameStory, exportStory: exportById });
}

// Puts one scene back from an earlier version, as one undo step.
async function bringBack(part) {
  await keepFiles([...part.files], () => { S.project = part.project; S.library = part.library; S.scenes[part.id] = part.scene; S.cur = part.id; S.sel = 0; S.sub = 0; });
}
function openVersions() {
  return versions.open({ current: () => ({ story: S, assets }), dialog, close: closeDialog, notice, script: scriptOf, replace: replaceStory, bringBack });
}
async function addChapter() {
  const name = await ask({ title: 'New chapter', label: 'What is the chapter called?', placeholder: 'Back in town', ok: 'Add', check: v => v ? '' : 'Give the chapter a name.' });
  if (!name) return;
  const ids = Object.fromEntries(S.project.chapters.map(c => [c.id, 1]));
  let n = 1;
  while (`ch${String(n).padStart(2, '0')}` in ids) n++;
  const id = `ch${String(n).padStart(2, '0')}`;
  const before = S.project;
  S.project = { ...before, chapters: [...before.chapters, { id, name: name.trim(), scenes: [] }] };
  addScene(id);
  past.at(-1).project = before;
}

// ---------- syncing with GitHub ----------
let syncConf = null, syncBase = null, lastSync = 0, syncing = false, answer = null;
const API = () => localStorage.getItem('vn-github-api') || undefined; // lets tests use a stand-in for GitHub
const TOKEN_URL = 'https://github.com/settings/personal-access-tokens/new?name=VN%20editor&description=Lets%20the%20visual%20novel%20editor%20sync%20one%20story%20repository&expires_in=90&contents=write';

// A window that asks something. Resolves to the value of the button pressed, or null for Escape.
function dialog(html, buttons = [], cls = '') {
  if (modalDone) return modalDone.then(() => dialog(html, buttons, cls));
  const d = $('#dlg');
  d.className = cls;
  d.innerHTML = `<div class="dbody">${html}</div>${buttons.length ? `<div class="btns">${buttons.map(([v, t, c]) => `<button data-dlg="${esc(v)}" class="${c ?? 'out'}">${t}</button>`).join('')}</div>` : ''}`;
  if (!d.open) d.showModal();
  (d.querySelector('input') ?? d.querySelector('.btns .pri') ?? d.querySelector('.btns button'))?.focus();
  return new Promise(done => { answer = done; });
}
function closeDialog() {
  answer = null;
  if (!modalDone && $('#dlg').open) $('#dlg').close();
}
function reply(value) {
  const done = answer;
  answer = null;
  done?.(value);
}
$('#dlg').addEventListener('cancel', () => reply(null));

// A question of its own, such as ask or sure. It waits for any open window to close, shows its
// buttons and resolves to what act returns. act returns undefined to keep the window open.
// Escape gives cancel.
let modalDone = null;
async function modal(html, buttons, cls, act, cancel) {
  const d = $('#dlg');
  while (d.open) await new Promise(done => d.addEventListener('close', done, { once: true }));
  const back = document.activeElement;
  d.className = cls;
  d.innerHTML = `<div class="dbody" tabindex="-1">${html}</div><div class="btns">${buttons.map(([v, t, c]) => `<button data-m="${v}" class="${c ?? 'out'}">${t}</button>`).join('')}</div>`;
  d.showModal();
  let release;
  modalDone = new Promise(done => { release = done; });
  return new Promise(done => {
    let ended = false;
    const end = value => {
      if (ended) return;
      ended = true;
      d.removeEventListener('click', press);
      d.removeEventListener('cancel', escape);
      if (d.open) d.close();
      modalDone = null;
      release();
      back?.focus?.({ preventScroll: true });
      done(value);
    };
    // Only Escape fires cancel. A close that the script asks for comes late, so it must not count.
    const escape = ev => { ev.preventDefault(); end(cancel); };
    const press = ev => {
      const b = ev.target.closest('[data-m]');
      if (!b) return;
      if (b.dataset.m === 'cancel') return end(cancel);
      const value = act(b.dataset.m);
      if (value !== undefined) end(value);
    };
    d.addEventListener('click', press);
    d.addEventListener('cancel', escape);
    (d.querySelector('input') ?? d.querySelector('.pri, [data-m=cancel]') ?? d.querySelector('.dbody')).focus();
  });
}
// Asks for a line of text. Resolves to the text, or null if cancelled. check returns a message
// to show in the window, which then stays open, when the text won’t do.
function ask({ title, text = '', label, value = '', placeholder = '', ok = 'OK', check = () => '' }) {
  return modal(`<h2>${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}<label>${esc(label)}<input id="dlg-field" value="${esc(value)}" placeholder="${esc(placeholder)}"></label><p class="bad" id="dlg-bad" role="alert" hidden></p>`,
    [['ok', ok, 'pri'], ['cancel', 'Cancel']], '', () => {
      const got = $('#dlg-field').value.trim(), message = check(got);
      return message ? complain(message) : got;
    }, null);
}
// Asks a yes or no question. Resolves to true for OK, and false for Cancel or Escape.
function sure({ title, text = '', ok = 'OK', danger = false }) {
  return modal(`<h2>${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}`,
    [['ok', ok, danger ? 'danger' : 'pri'], ['cancel', 'Cancel']], '', v => v === 'ok', false);
}
// Shows a message in the open window, which stays open.
function complain(message) {
  $('#dlg-bad').textContent = message;
  $('#dlg-bad').hidden = false;
  $('#dlg-field')?.focus();
}
const openHelp = () => modal(HELP, [['ok', 'Done']], 'wide', () => true);
// Shown once, the first time the sample opens.
async function welcome() {
  const next = await modal(`<h2>Welcome</h2><p>This editor makes visual novels: scenes of dialogue, choices, pictures and sounds. A sample story is open so you can see how one is put together. Changes are saved on this device as you go.</p>`,
    [['look', 'Look around the sample', 'pri'], ['new', 'Start my own story'], ['help', 'How to write a story']], '', v => v);
  if (next === 'new') return newStory();
  if (next === 'help') return openHelp();
}
function firstTime() {
  try {
    if (localStorage.getItem('vn-welcomed')) return false;
    localStorage.setItem('vn-welcomed', '1');
    return true;
  } catch { return false; }
}

const ago = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : new Date(t).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' }); };
function syncStatus() {
  if (!syncConf) return unexported ? 'You have changes that aren’t exported yet.' : 'Everything is exported.';
  if (!syncBase) return 'Not synced with GitHub yet.';
  return unsynced ? `Changes since ${ago(lastSync)} aren’t synced yet.` : `Synced ${ago(lastSync)}.`;
}

async function syncSettings(problem = '', draft = null) {
  const c = draft ?? syncConf ?? { repo: '', branch: 'main', folder: 'story' };
  const choice = await dialog(`<h2>Sync with GitHub</h2>
    <p>Keeps this story in a private GitHub repository, so it reaches your PC and has a full history.</p>
    <label>Repository<input id="gh-repo" value="${esc(c.repo)}" placeholder="your-name/your-game" autocapitalize="off" autocorrect="off" spellcheck="false"></label>
    <div class="two"><label>Branch<input id="gh-branch" value="${esc(c.branch)}" autocapitalize="off" autocorrect="off" spellcheck="false"></label>
    <label>Story folder<input id="gh-folder" value="${esc(c.folder)}" autocapitalize="off" autocorrect="off" spellcheck="false"></label></div>
    <label>Access token<input id="gh-token" type="password" autocomplete="off" placeholder="${syncConf ? 'Leave empty to keep the current one' : 'github_pat_…'}"></label>
    <p class="hint">Use a fine-grained token that can reach only this repository, with “Contents: Read and write”. It’s kept on this device only. <a href="${TOKEN_URL}" target="_blank" rel="noopener">Make one on GitHub</a></p>
    ${problem ? `<p class="bad" role="alert">${esc(problem)}</p>` : ''}`,
  [['save', syncConf ? 'Save and sync' : 'Connect and sync', 'pri'], ...(syncConf ? [['off', 'Disconnect']] : []), ['', 'Cancel']], 'form');
  const read = id => $('#' + id)?.value.trim() ?? '';
  const conf = { repo: read('gh-repo').replace(/^https:\/\/github\.com\//, '').replace(/\.git$/, ''), branch: read('gh-branch') || 'main', folder: read('gh-folder').replace(/^\/+|\/+$/g, ''), token: read('gh-token') || syncConf?.token || '', api: API() };
  if (choice === 'off') {
    syncConf = syncBase = null;
    await store.setSync('conf', null); await store.setSync('base', null);
    closeDialog(); refresh();
    return;
  }
  if (choice !== 'save') return closeDialog();
  if (!/^[\w.-]+\/[\w.-]+$/.test(conf.repo)) return syncSettings('Enter the repository as owner/name, such as your-name/your-game.', conf);
  if (!conf.token) return syncSettings('Enter an access token.', conf);
  dialog('<h2>Checking…</h2><p>Asking GitHub about the repository.</p>');
  try { await new GitHub(conf).check(); } catch (e) { return syncSettings(e.message, conf); }
  // A different repository or folder means starting afresh.
  if (syncConf && (syncConf.repo !== conf.repo || syncConf.branch !== conf.branch || syncConf.folder !== conf.folder)) { syncBase = null; await store.setSync('base', null); }
  syncConf = conf;
  await store.setSync('conf', conf);
  runSync();
}

// How a scene reads, for comparing two versions of it.
function scriptOf(scene) {
  const say = s => {
    if (s.type === 'text') return s.boxes.map(b => `${personName(s.character)}: ${b.text}`);
    if (s.type === 'choice') return [`Choice: ${s.prompt}`, ...s.options.map(o => `→ ${o.text}${o.to ? ` (to ${sceneName(o.to)})` : ''}`)];
    return [`[${{ background: () => `Background: ${places()[s.background]?.name ?? s.background}`, show: () => `${personName(s.character)} appears`, hide: () => `${personName(s.character)} leaves`,
      set: () => `${s.op === 'set' ? 'Set' : 'Add'} ${s.value} ${s.op === 'set' ? 'as' : 'to'} ${s.var}`, if: () => `Jump to ${sceneName(s.to)}`, sound: () => `Sound: ${sounds()[s.sound]?.name ?? s.sound}`, event: () => `Gameplay: ${s.name}`,
      wait: () => `Pause for ${s.seconds} ${s.seconds === 1 ? 'second' : 'seconds'}`, effect: () => `Effect: ${EFFECTS[s.effect] ?? s.effect}`,
      ask: () => `Asks “${s.prompt}”, saved as ${s.var}${s.default ? `, or “${s.default}” if left empty` : ''}` }[s.type]?.() ?? s.type}]`];
  };
  return [`# ${scene.title || scene.id}`, ...scene.steps.flatMap(say)];
}
// "characters › ren › name" in words.
function fieldName(file, path) {
  const [a, b, c, d, e] = path, lib = S.library, cap = t => t[0].toUpperCase() + t.slice(1);
  if (file === 'project') {
    if (a === 'title') return 'Story title';
    if (a === 'start') return 'First scene';
    if (a === 'variables') return b ? `Starting value of ${b}` : 'Variables';
    if (a === 'chapters') return !b ? 'Chapters' : `Chapter “${S.project.chapters.find(x => x.id === b)?.name ?? b}”${c === 'name' ? ': name' : c === 'scenes' ? ': its scenes' : ''}`;
  } else if (a in lib) {
    const word = { characters: 'Character', backgrounds: 'Background', music: 'Music', sounds: 'Sound' }[a] ?? cap(a), named = lib[a]?.[b]?.name ?? b;
    if (!b) return cap(a);
    if (c === 'poses') return `${named}’s pose “${lib[a]?.[b]?.poses?.[d]?.name ?? d}”${e ? `: ${e === 'image' ? 'picture' : e}` : ''}`;
    return `${word} “${named}”${c ? `: ${{ name: 'name', color: 'name tag colour', image: 'picture', file: 'file' }[c] ?? c}` : ''}`;
  }
  return path.join(' › ') || file;
}
const short = v => v === undefined ? '(removed)' : typeof v === 'string' ? v : JSON.stringify(v).slice(0, 80);
const objectUrl = (bytes, path) => URL.createObjectURL(new Blob([bytes], { type: TYPES[path.split('.').pop()] ?? '' }));

async function askSync(q) {
  const cancel = ['', 'Stop syncing'];
  if (q.type === 'first') return dialog(`<h2>GitHub already has “${esc(q.title)}”</h2>
    <p>It has ${q.scenes} ${q.scenes === 1 ? 'scene' : 'scenes'}. This is the first sync for the story on this device, so choose which story both places keep.</p>
    <p class="hint">Using GitHub’s replaces the story on this device${unexported ? ', including changes you haven’t exported: export first if you want them' : ''}. Using this device’s replaces the story on GitHub, though GitHub’s history keeps the old one.</p>`,
  [['download', 'Use GitHub’s story here', 'pri'], ['upload', 'Send this device’s story'], cancel]);
  if (q.type === 'scene') {
    const a = scriptOf(q.mine), b = scriptOf(q.theirs), col = (lines, other) => `<ol>${lines.map(l => `<li${other.includes(l) ? '' : ' class="diff"'}>${esc(l)}</li>`).join('')}</ol>`;
    return dialog(`<h2>“${esc(q.mine.title || q.id)}” changed in both places</h2><p>Lines that differ are marked. Keeping both adds GitHub’s version as a new scene after this one.</p>
      <div class="versions"><section><h3>This device</h3>${col(a, b)}</section><section><h3>GitHub</h3>${col(b, a)}</section></div>`,
    [['both', 'Keep both', 'pri'], ['mine', 'Keep this device’s'], ['theirs', 'Keep GitHub’s'], cancel], 'wide');
  }
  if (q.type === 'fields') {
    return dialog(`<h2>${q.file === 'project' ? 'Story settings' : 'The library'} changed in both places</h2><p>Everything else was merged. These were changed differently:</p>
      <table><tr><th></th><th>This device</th><th>GitHub</th></tr>${q.conflicts.map(c => `<tr><th>${esc(fieldName(q.file, c.path))}</th><td>${esc(short(c.mine))}</td><td>${esc(short(c.theirs))}</td></tr>`).join('')}</table>`,
    [['mine', 'Keep this device’s', 'pri'], ['theirs', 'Keep GitHub’s'], cancel], 'wide');
  }
  if (q.type === 'file') {
    const audio = /^audio\//.test(q.path), show = bytes => audio ? `<audio controls src="${objectUrl(bytes, q.path)}"></audio>` : `<img src="${objectUrl(bytes, q.path)}" alt="">`;
    return dialog(`<h2>${esc(q.path.split('/').pop())} was replaced in both places</h2><div class="versions"><section><h3>This device</h3>${show(q.mine)}</section><section><h3>GitHub</h3>${show(q.theirs)}</section></div>`,
      [['mine', 'Keep this device’s', 'pri'], ['theirs', 'Keep GitHub’s'], cancel], 'wide');
  }
}

async function runSync() {
  if (syncing) return;
  if (!syncConf) return syncSettings();
  syncing = true;
  const busy = () => dialog('<h2>Syncing…</h2><p>Comparing this device’s story with GitHub’s.</p>');
  busy();
  try {
    await saveNow();
    const out = await sync(new GitHub(syncConf), syncConf.folder, { project: S.project, library: S.library, scenes: S.scenes }, assets, syncBase,
      async q => { const a = await askSync(q); busy(); return a; });
    if (!out) { closeDialog(); return notice('Syncing stopped. Nothing was changed.'); }
    if (out.report.got.length) await versions.keepOrFail(S, assets);
    for (const [path, data] of out.files) await addAsset(path, data);
    S = { ...out.story, cur: out.story.scenes[S.cur] ? S.cur : out.story.project.start, sel: S.sel, sub: S.sub };
    past = []; future = [];
    syncBase = out.base; lastSync = Date.now(); unsynced = false;
    await store.setSync('base', syncBase); await store.setSync('last', lastSync);
    await saveNow(); draw(); notice('');
    const r = out.report, list = (title, items) => items.length ? `<h3>${title}</h3><ul>${items.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
    const nothing = !r.got.length && !r.sent.length && !r.both.length && !r.notes.length;
    await dialog(`<h2>${nothing ? 'Already in sync' : 'Synced'}</h2>${nothing ? '<p>This device and GitHub have the same story.</p>' : ''}${list('From GitHub', r.got)}${list('Sent to GitHub', r.sent)}${list('Kept both versions', r.both)}${list('Good to know', r.notes)}`, [['ok', 'Done', 'pri']]);
    closeDialog();
  } catch (e) {
    await dialog(`<h2>Not synced</h2><p>${esc(e instanceof SyncError ? e.message : `Something went wrong (${e.message}). Your work is safe on this device.`)}</p>`, [['settings', 'Sync settings'], ['ok', 'OK', 'pri']]).then(a => a === 'settings' ? syncSettings() : closeDialog());
  } finally {
    syncing = false;
    refresh();
  }
}

// ---------- starting up ----------
// Keep the app above the iPad's on-screen keyboard.
const fit = () => document.documentElement.style.setProperty('--h', `${visualViewport.height}px`);
visualViewport?.addEventListener('resize', fit);
if (window.visualViewport) fit();
document.addEventListener('visibilitychange', () => { if (document.hidden && S) saveNow(); });
addEventListener('pagehide', () => {
  if (!S) return;
  remainder(store.unsaved(S));
  saveNow();
});
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');

try {
  shelf.finishDeletes();
  storyId = shelf.currentId();
  shelf.remember(storyId);
  history.replaceState(null, '', `#story=${storyId}`);
  const stuck = setTimeout(() => notice('The editor is waiting for its storage. Close any other copies of it (other tabs or windows), or close the app fully and open it again.'), 5000);
  await store.open(shelf.dbName(storyId), () => notice('Close any other copies of the editor (in other tabs or windows) so this one can start.'));
  clearTimeout(stuck);
  [syncConf, syncBase, lastSync] = await Promise.all(['conf', 'base', 'last'].map(store.getSync));
  syncConf ??= null; syncBase ??= null; lastSync ??= 0;
  const found = await store.load();
  if (found) {
    pickUp(found.story, found.id);
    upgrade(found.story);
    store.prune(usedFiles(found.story.library)).catch(() => {});
    for (const path of [...found.assets.keys()]) if (!usedFiles(found.story.library).has(path)) found.assets.delete(path);
    S = { ...found.story, cur: found.view.cur ?? found.story.project.start, sel: found.view.sel ?? 0, sub: found.view.sub ?? 0 };
    unexported = !!found.view.unexported;
    unsynced = found.view.unsynced ?? true;
    changedAt = found.view.changed ?? 0;
    setAssets(found.assets);
    draw(); save();
    $('.step.on')?.scrollIntoView({ block: 'nearest' });
  } else {
    const { story, assets: files } = await fromZip(new Uint8Array(await sampleZip()));
    await replaceStory(story, files);
    if (firstTime()) welcome();
  }
  versions.watch(() => ({ story: S, assets }));
  versions.keep(S, assets);
} catch (e) {
  notice(`The editor could not start (${e.message}). Reload the page to try again.`);
}
