import { MOODS, newId, plainSetting, variableRef } from './story.js';

// The writing script: a whole scene as plain text, one line per text box.
//
//   # Title                              first line only, optional
//   @background Café                     scene background, before the first step. "@background" alone means none
//   @music Soft piano                    scene music, before the first step. "none" is silence
//   @mood dark                           scene mood, before the first step: dim, dark, cold or off-kilter
//   The bell still sticks.               a plain line is its own text box, in the narrator's group
//   Jo (Waving, right): Hello.           a speaker line starts a group: name, (pose, position), text
//   Sit, sit.                            a plain line under a speaker is the next box of that group
//   (blank line)                         ends the group, so the next plain line is the narrator
//   Narrator: text                       the narrator, by name
//   Mia (Shy, left, background Riverside, music Soft piano): text
//                                        extras in the brackets set that step's background and music
//   \text                                a leading backslash: the rest is text, exactly as written
//   Line one\                            a backslash at the end: the box goes on to the next line
//   Mia (Shy, left)                      a speaker with no text: an empty step (“Narrator” for the narrator)
//   @background Café   @music none       on their own: a background step, or music for the next group
//   @show Mia (Shy, left)  @hide Mia  @sound Door bell  @wait 1.5  @effect shake
//   @set var 3  @add var 1  @set var "text"  @ask var "default": question
//   @jump scene  @jump scene if var >= 2  @play gameplay -> var  @next scene
//   @play dice_roll (sides 4, name "Mia", gold {gold}) -> roll   a gameplay step: its settings in brackets, then the result variable
//   ? Question                           then “- option -> scene if var >= 2” lines; no target carries on
//   - Ask about the bus. -> bus_talk once  “once” after the target: the option is hidden once it has been picked
//   ? What do you say? (5 seconds, then 2)  a time limit; “then” names the option, by its number, taken when time runs out
//
// Names are written when they are unambiguous, otherwise by id. Scenes are written by id.
// Titles, prompts and option texts are single lines.

const isNameSafe = (name, others) => name && name === name.trim() && !/[():,\n\\\[\]"]/.test(name)
  && !/^[@?#-]/.test(name) && !['narrator', 'none'].includes(name.toLowerCase()) && !others.includes(name.toLowerCase());

// A list entry as the script writes it: its name, or its id when the name would be unclear.
function label(list, id) {
  if (!list[id]) return id;
  const name = list[id].name ?? '';
  const others = Object.entries(list).filter(([k]) => k !== id).flatMap(([k, v]) => [k.toLowerCase(), (v.name ?? '').toLowerCase()]);
  return isNameSafe(name, others) ? name : id;
}

const value = v => typeof v === 'string' ? JSON.stringify(v) : String(v);
// A gameplay step's settings: a name as written, or quoted when it is not a plain name. A variable is written as {name}.
const settingName = name => plainSetting(name) ? name : JSON.stringify(name);
const settingValue = v => typeof v === 'number' ? String(v) : variableRef(v) ? v : JSON.stringify(v);
const settingsText = args => Object.entries(args ?? {}).map(([name, v]) => `${settingName(name)} ${settingValue(v)}`).join(', ');
const rule = r => `${r.var} ${r.op} ${value(r.value)}`;

// Backslashes at the end of a line: an odd number means the box goes on to the next line.
function endLine(seg, more) {
  const trailing = seg.match(/\\*$/)[0].length;
  return seg.slice(0, seg.length - trailing) + '\\'.repeat(trailing * 2 + (more ? 1 : 0));
}

// A plain line that could be read as something else gets a leading backslash.
// That covers empty lines, syntax characters, colons, and lines that would read as an empty speaker.
const looksLikeSpeaker = s => s.toLowerCase() === 'narrator' || (s.includes(' (') && /^[^():]+ \([^()]*\)$/.test(s));
const plainLine = s => s === '' || /^[\\@?#-]/.test(s) || s.includes(':') || looksLikeSpeaker(s) ? '\\' + s : s;

export function toScript(scene, story) {
  const lib = story.library, out = [];
  const who = id => label(lib.characters, id);
  const pose = (c, id) => label(lib.characters[c]?.poses ?? {}, id);
  const bg = id => label(lib.backgrounds, id);
  const music = id => id === 'none' ? 'none' : label(lib.music, id);

  if (scene.title) out.push('# ' + scene.title);
  const first = scene.steps[0];
  if (scene.background || first?.type === 'background') out.push('@background ' + (scene.background ? bg(scene.background) : ''));
  if (scene.music) out.push('@music ' + music(scene.music));
  if (scene.mood) out.push('@mood ' + scene.mood);

  // A blank line before each step that follows other steps, but not between a run of @ lines.
  const header = out.length;
  let prev = '';
  const gap = kind => {
    if (out.length > header && out.at(-1) !== '' && (kind !== 'cmd' || prev !== 'cmd')) out.push('');
    prev = kind;
  };
  scene.steps.forEach(s => {
    gap(s.type === 'text' ? 'text' : s.type === 'choice' ? 'choice' : 'cmd');
    if (s.type === 'text') {
      const extras = [s.background && `background ${bg(s.background)}`, s.music && `music ${music(s.music)}`].filter(Boolean);
      const speaker = s.character ? `${who(s.character)} (${[pose(s.character, s.pose), s.position, ...extras].join(', ')}): `
        : extras.length ? `Narrator (${extras.join(', ')}): ` : '';
      if (!s.boxes.length) { out.push(speaker ? speaker.slice(0, -2) : 'Narrator'); return; }
      s.boxes.forEach((box, k) => {
        const lines = box.text.split('\n');
        lines.forEach((seg, n) => {
          const line = endLine(seg, n < lines.length - 1);
          out.push(k === 0 && n === 0 && speaker ? speaker + line : plainLine(line));
        });
      });
      return;
    }
    if (s.type === 'choice') {
      const named = s.timeout ? s.options.findIndex(o => o.id === s.timeout) : -1;
      const limit = s.seconds == null ? '' : `(${s.seconds} ${s.seconds === 1 ? 'second' : 'seconds'}${named >= 0 ? `, then ${named + 1}` : ''})`;
      out.push('? ' + [s.prompt, limit].filter(Boolean).join(' '));
      for (const o of s.options) {
        const arrow = o.to || o.once || /->|\sif(\s|$)|\sonce$/.test(o.text);
        out.push('- ' + o.text + (arrow ? ' ->' + (o.to ? ' ' + o.to : '') + (o.once ? ' once' : '') : '') + (o.if ? ' if ' + rule(o.if) : ''));
      }
      return;
    }
    if (s.type === 'background') out.push('@background ' + bg(s.background));
    if (s.type === 'show') out.push(`@show ${who(s.character)} (${pose(s.character, s.pose)}, ${s.position})`);
    if (s.type === 'hide') out.push('@hide ' + who(s.character));
    if (s.type === 'if') out.push(`@jump ${s.to}` + (s.if ? ' if ' + rule(s.if) : ''));
    if (s.type === 'sound') out.push('@sound ' + label(lib.sounds, s.sound));
    if (s.type === 'wait') out.push('@wait ' + s.seconds);
    if (s.type === 'effect') out.push('@effect ' + s.effect);
    if (s.type === 'set') out.push(`@${s.op === 'set' ? 'set' : 'add'} ${s.var} ${value(s.value)}`);
    if (s.type === 'ask') out.push(`@ask ${[s.var, s.default && JSON.stringify(s.default)].filter(Boolean).join(' ')}: ${s.prompt}`);
    if (s.type === 'event') out.push(`@play ${s.name}` + (settingsText(s.args) ? ` (${settingsText(s.args)})` : '') + (s.save_as ? ' -> ' + s.save_as : ''));
  });
  if (scene.next) { gap('cmd'); out.push('@next ' + scene.next); }
  return out.length ? out.join('\n') + '\n' : '';
}

// ---------- reading the script back ----------

const POSITIONS = ['left', 'center', 'right', 'off'];
// A name the script can write back unchanged.
const writable = t => t === t.trim() && !/[():,\n\\\[\]"]/.test(t) && !/^[@?#-]/.test(t);
const EFFECTS = ['shake', 'flash', 'fade', ''];
const SPEAKER = /^([^:(]*?)(?: \(([^()]*)\))?: ?(.*)$/;
const OP = '(==|!=|>=|<=|>|<)';
// The value in a condition is a quoted text, or runs to the end of the line but never past an arrow, so “if” in an option’s text stays text.
const VALUE = String.raw`(?:"(?:[^"\\]|\\.)*"|(?:(?! ->)[^\n])+)`;

// “? Question (5 seconds, then 2)”: the time limit, and the option number taken when it runs out.
const LIMIT = /^(.*?)\s*\((\d+(?:\.\d+)?) seconds?(?:, then (\d+))?\)$/;

// The trailing backslashes of a line: an odd count means the box goes on to the next line.
function decodeEnd(line) {
  const run = line.match(/\\*$/)[0].length, more = run % 2 === 1;
  return { text: line.slice(0, line.length - run) + '\\'.repeat((run - +more) / 2), more };
}

// Matches a name or an id, ignoring case. Names win over ids.
function find(list, text) {
  const t = text.toLowerCase();
  return Object.keys(list).find(k => (list[k].name ?? '').toLowerCase() === t) ?? Object.keys(list).find(k => k.toLowerCase() === t);
}

// The fields the script writes for each step type. Anything else on a step is kept as it was.
const FIELDS = {
  text: ['character', 'pose', 'position', 'background', 'music'], choice: ['prompt', 'seconds', 'timeout'], background: ['background'],
  show: ['character', 'pose', 'position'], hide: ['character'], if: ['if', 'to'], sound: ['sound'], set: ['var', 'op', 'value'],
  ask: ['prompt', 'var', 'default'], wait: ['seconds'], effect: ['effect'], event: ['name', 'args', 'save_as'],
};
const contentOf = step => JSON.stringify([step.type, ...(FIELDS[step.type] ?? []).map(k => step[k]), ...(step.boxes ?? []).map(b => b.text), ...(step.options ?? []).map(o => [o.text, o.to, o.if])]);

// Pairs each new item with an old one: equal content in order (longest common run) first, then the nearest unpaired one of the same kind.
function pair(news, olds, key, same = () => true) {
  const n = news.length, m = olds.length, dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0)), out = new Array(n).fill(-1), used = new Set();
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = key(news[i]) === key(olds[j]) ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  for (let i = 0, j = 0; i < n && j < m;) {
    if (key(news[i]) === key(olds[j])) { out[i] = j; used.add(j); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  news.forEach((item, a) => {
    if (out[a] >= 0) return;
    let best = -1;
    for (let b = 0; b < m; b++) if (!used.has(b) && same(item, olds[b]) && (best < 0 || Math.abs(b - a) < Math.abs(best - a))) best = b;
    if (best >= 0) { out[a] = best; used.add(best); }
  });
  return out;
}

// Gives each new step, box and option the id of the old one it matches, and keeps the old unknown fields.
function keepIds(steps, old) {
  const carry = (item, from, known) => { for (const k in from) if (!known.includes(k)) item[k] = from[k]; };
  pair(steps, old, contentOf, (a, b) => a.type === b.type).forEach((j, i) => {
    if (j < 0) return;
    const step = steps[i], was = old[j];
    step.id = was.id;
    carry(step, was, ['id', 'type', 'boxes', 'options', ...(FIELDS[step.type] ?? [])]);
    if (step.boxes) pair(step.boxes, was.boxes ?? [], b => b.text).forEach((k, a) => { if (k >= 0) { step.boxes[a].id = was.boxes[k].id; carry(step.boxes[a], was.boxes[k], ['id', 'text']); } });
    if (step.options) pair(step.options, was.options ?? [], o => JSON.stringify([o.text, o.to, o.if])).forEach((k, a) => { if (k >= 0) { step.options[a].id = was.options[k].id; carry(step.options[a], was.options[k], ['id', 'text', 'to', 'if', 'once']); } });
  });
}

export function fromScript(text, scene, story, makeId = newId) {
  const lib = story.library, problems = [], steps = [], lines = text.split('\n');
  const result = { id: scene.id, title: scene.title, background: scene.background, music: scene.music, next: scene.next, ...(scene.mood !== undefined && { mood: scene.mood }), steps };
  const stage = {}, lastOf = {};
  let group = null, choice = null, open = null, pendingMusic = null, n = 0;
  const headers = new Set();
  const thens = [];
  const problem = (message, missing) => problems.push({ line: n + 1, message, ...(missing && { missing }) });
  // What the scene already uses, so an id missing from the library is read back without a problem.
  const used = { characters: new Set(), poses: new Set(), backgrounds: new Set(), music: new Set(), sounds: new Set(), variables: new Set() };
  const note = (kind, id) => id && used[kind].add(id);
  note('backgrounds', scene.background); note('music', scene.music);
  for (const st of scene.steps) {
    note('backgrounds', st.background); note('music', st.music); note('sounds', st.sound);
    if (['text', 'show', 'hide'].includes(st.type)) note('characters', st.character);
    if (st.type === 'text' || st.type === 'show') note('poses', st.pose);
    for (const v of [st.var, st.save_as, st.if?.var, ...(st.options ?? []).map(o => o.if?.var), ...Object.values(st.args ?? {}).filter(variableRef).map(v => v.slice(1, -1))]) note('variables', v);
  }
  // A variable the story does not have yet is a problem, unless the scene already uses it.
  const variable = (name, text) => {
    if (name && !(name in story.project.variables) && !used.variables.has(name)) problem(`There is no variable called ${name}.`, { kind: 'variable', name, text });
    return name;
  };
  const named = (kind, text, what) => {
    if (text === '') return '';
    const id = find(lib[kind], text) ?? (used[kind].has(text) ? text : undefined);
    if (id !== undefined) return id;
    if (!writable(text)) return problem(`${text} is not a name the script can hold, so it is left empty.`), '';
    problem(`There is no ${what} called ${text} in the library.`, { kind: what, name: text });
    return text;
  };
  const parseValue = s => {
    if (s.startsWith('"')) try { return JSON.parse(s); } catch { /* reported below */ }
    if (s.trim() !== '' && Number.isFinite(Number(s))) return Number(s);
    problem(`“${s}” is not a number or a quoted text`);
    return s;
  };
  // The settings in a gameplay step's brackets. Each is a name and a value, separated by a space; a problem is reported, never guessed.
  const settings = text => {
    const args = {};
    if (text === undefined) return args;
    for (const part of text.match(/(?:"(?:[^"\\]|\\.)*"|[^,"])+/g) ?? []) {
      const m = part.trim().match(/^("(?:[^"\\]|\\.)*"|\S+)\s+(.+)$/);
      if (!m) { if (part.trim()) problem(`“${part.trim()}” needs a name and a value, such as sides 4`); continue; }
      let name = m[1];
      if (name.startsWith('"')) try { name = JSON.parse(name); } catch { problem(`“${m[1]}” is not a name the script can read`); continue; }
      else if (!plainSetting(name)) { problem(`“${name}” is not a setting name. Use letters, numbers and underscores, or put the name in quotes.`); continue; }
      if (name in args) { problem(`The setting “${name}” is given twice`); continue; }
      const v = m[2].trim();
      const ref = v.match(/^\{([^{}]*)\}$/);
      if (ref) { variable(ref[1], false); args[name] = v; }
      else if (v.startsWith('"')) { try { args[name] = JSON.parse(v); } catch { problem(`“${v}” is not a quoted text`); } }
      else if (v !== '' && Number.isFinite(Number(v))) args[name] = Number(v);
      else problem(`“${v}” is not a number, a quoted text or a {variable}`);
    }
    return args;
  };
  const parseRule = s => {
    const m = s.match(new RegExp(`^(\\S+) ${OP} (.+)$`));
    if (!m) return problem(`“${s}” is not a condition like “var >= 2”`), undefined;
    const value = parseValue(m[3]);
    return { var: variable(m[1], typeof value === 'string'), op: m[2], value };
  };
  const sceneRef = s => {
    if (s === '' || story.scenes[s]) return s;
    problem(`There is no scene called ${s}.`, { kind: 'scene', name: s });
    return s;
  };
  // A character's pose and position on stage. Missing ones are the last ones in this scene, else the first pose and a free place.
  const placed = (character, parts) => {
    const last = lastOf[character], poses = lib.characters[character]?.poses ?? {};
    const raw = parts?.[0];
    const pose = raw === undefined ? last?.pose ?? Object.keys(poses)[0] ?? '' : find(poses, raw) ?? (used.poses.has(raw) ? raw : '');
    if (raw && !find(poses, raw) && !used.poses.has(raw)) problem(writable(raw) ? `There is no pose called ${raw} for ${lib.characters[character]?.name ?? character} in the library.` : `${raw} is not a pose name the script can hold, so it is left empty.`, writable(raw) ? { kind: 'pose', name: raw } : undefined);
    const free = ['left', 'right', 'center'].find(p => !Object.values(stage).some(x => x.position === p)) ?? 'center';
    const given = parts?.[1];
    if (given !== undefined && !POSITIONS.includes(given)) problem(`“${given}” is not a place on stage (left, center, right or off)`);
    const position = POSITIONS.includes(given) ? given : last && last.position !== 'off' ? last.position : free;
    lastOf[character] = { pose, position };
    if (position === 'off') delete stage[character];
    else {
      for (const k in stage) if (stage[k].position === position) delete stage[k];
      stage[character] = { pose, position };
    }
    return { pose, position };
  };
  const extras = parts => {
    const out = {};
    for (const part of parts) {
      const m = part.match(/^(background|music) (.+)$/);
      if (m && m[1] === 'background') out.background = named('backgrounds', m[2], 'background');
      else if (m) out.music = m[2] === 'none' ? 'none' : named('music', m[2], 'music');
    }
    return out;
  };
  const newText = (character, paren) => {
    const parts = paren === undefined ? [] : paren.split(', ');
    const s = { id: makeId('s'), type: 'text', character, background: '', music: '', boxes: [], ...(character && placed(character, parts)), ...extras(character ? parts.slice(2) : parts) };
    if (pendingMusic !== null) { s.music = pendingMusic; pendingMusic = null; }
    steps.push(s);
    return s;
  };
  const addBox = (s, body) => {
    const box = { id: makeId('t'), text: body.text };
    s.boxes.push(box);
    open = body.more ? box : null;
  };
  const plainBox = raw => {
    const s = group ?? newText('');
    addBox(s, decodeEnd(raw.startsWith('\\') ? raw.slice(1) : raw));
    group = s;
  };
  const command = raw => {
    const [, word, rest = ''] = raw.match(/^@(\w+)(?: (.*))?$/) ?? [];
    const text = rest.trim();
    switch (word) {
      case 'background': return { type: 'background', background: named('backgrounds', text, 'background') };
      case 'sound': return { type: 'sound', sound: named('sounds', text, 'sound') };
      case 'wait': return { type: 'wait', seconds: Number.isFinite(Number(text)) && text !== '' ? Number(text) : (problem(`“${text}” is not a number of seconds`), 1) };
      case 'effect':
        if (!EFFECTS.includes(text)) problem(`“${text}” is not an effect. Use shake, flash or fade.`);
        return { type: 'effect', effect: text };
      case 'set': case 'add': {
        const m = text.match(/^(\S+)\s+(.+)$/);
        if (!m) return problem(`@${word} needs a variable and a value`), null;
        const value = parseValue(m[2]);
        return { type: 'set', var: variable(m[1], typeof value === 'string'), op: word, value };
      }
      case 'hide': return { type: 'hide', character: named('characters', text, 'character') };
      case 'show': {
        const m = text.match(/^([^(]*?)\s*\(([^()]*)\)$/);
        if (!m) return problem('@show needs a character and (pose, position)'), null;
        const character = named('characters', m[1], 'character');
        return { type: 'show', character, ...placed(character, m[2].split(', ')) };
      }
      case 'ask': {
        const m = rest.match(/^(\w*)\s*("(?:[^"\\]|\\.)*")?\s*:\s?(.*)$/);
        if (!m) return problem('@ask needs a question after a colon'), null;
        return { type: 'ask', prompt: m[3], var: variable(m[1], true), default: m[2] ? JSON.parse(m[2]) : '' };
      }
      case 'jump': {
        const m = text.match(/^(\S*)(?:\s+if\s+(.+))?$/);
        return { type: 'if', to: sceneRef(m[1]), ...(m[2] && { if: parseRule(m[2]) }) };
      }
      case 'play': {
        const m = text.match(/^(.*?)(?:\s*\((.*)\))?(?:\s*->\s+(\S+))?$/);
        return { type: 'event', name: m[1], args: settings(m[2]), save_as: variable(m[3] ?? '', false) };
      }
      case 'music': pendingMusic = text === 'none' ? 'none' : named('music', text, 'music'); return undefined;
      case 'next': result.next = sceneRef(text); return undefined;
      default: problem(`“@${word}” is not a known step, so this line is narrator text`); return null;
    }
  };
  // Scene settings come first, before any step.
  let start = 0;
  if (lines[0] === '#' || lines[0]?.startsWith('# ')) { result.title = lines[0] === '#' ? '' : lines[0].slice(2); start = 1; }
  for (; start < lines.length; start++) {
    const m = lines[start].match(/^@(background|music|mood)(?: (.*))?$/);
    if (!m || headers.has(m[1])) break;
    headers.add(m[1]);
    n = start;
    const value = (m[2] ?? '').trim();
    if (m[1] === 'background') result.background = named('backgrounds', value, 'background');
    else if (m[1] === 'music') result.music = value === 'none' ? 'none' : named('music', value, 'music');
    else if (Object.hasOwn(MOODS, value)) result.mood = value;
    else problem(`“${value}” is not a mood. Use dim, dark, cold or off-kilter, or leave the line out.`);
  }
  const where = Array(Math.max(0, start)).fill([0, 0]);
  const each = () => {
    const raw = lines[n];
    if (open) {
      if (raw === '') { open = null; group = null; return; }
      const body = decodeEnd(raw.startsWith('\\') ? raw.slice(1) : raw);
      open.text += '\n' + body.text;
      if (!body.more) open = null;
      return;
    }
    if (raw === '') { group = null; choice = null; return; }
    const bare = raw.startsWith('\\') ? null : raw.match(/^([^():]+?)(?: \(([^()]*)\))?$/);
    const bareWho = bare && (bare[1].toLowerCase() === 'narrator' ? '' : find(lib.characters, bare[1]));
    if (bare && (bare[2] !== undefined || bare[1].toLowerCase() === 'narrator') && bareWho !== undefined) { choice = null; group = null; newText(bareWho, bare[2]); return; }
    if (raw.startsWith('#') && n > 0) { problem('A title can only be on the first line, so this line is narrator text'); plainBox(raw); return; }
    if (raw.startsWith('@')) {
      const step = command(raw);
      choice = null;
      if (step === null) { group = null; plainBox(raw); }
      else if (step) { steps.push({ id: makeId('s'), ...step }); group = null; }
      return;
    }
    if (raw.startsWith('? ')) {
      const limit = raw.slice(2).match(LIMIT);
      choice = { id: makeId('s'), type: 'choice', prompt: limit ? limit[1] : raw.slice(2), options: [] };
      if (limit) {
        choice.seconds = Number(limit[2]);
        if (limit[3]) thens.push({ choice, number: Number(limit[3]), line: n + 1 });
      }
      steps.push(choice); group = null;
      return;
    }
    if (raw.startsWith('- ') && choice) {
      const m = raw.match(new RegExp(`^- ([^\\n]*?)(?: ->(?: (?!if(?: |$)|once(?: |$))(\\w*))?( once)?)?(?: if (\\S+ ${OP} ${VALUE}))?$`));
      choice.options.push({ id: makeId('o'), text: m[1], to: sceneRef(m[2] ?? ''), ...(m[3] && { once: true }), ...(m[4] && { if: parseRule(m[4]) }) });
      return;
    }
    if (raw.startsWith('- ')) problem('An option needs a “?” question above it, so this line is narrator text');
    choice = null;
    const m = raw.startsWith('\\') ? null : raw.match(SPEAKER);
    const character = m && (m[1].trim().toLowerCase() === 'narrator' ? '' : find(lib.characters, m[1]) ?? (used.characters.has(m[1]) ? m[1] : undefined));
    if (m && character !== undefined) {
      const s = newText(character, m[2]);
      group = s;
      addBox(s, decodeEnd(m[3]));
      return;
    }
    if (m) problem(`There is no character called ${m[1]}. Add them in the library, or put a \\ before the line.`, { kind: 'character', name: m[1] });
    plainBox(raw);
  };
  for (n = start; n < lines.length; n++) {
    each();
    where.push(steps.length ? [steps.length - 1, Math.max(0, (steps.at(-1).boxes?.length ?? 1) - 1)] : [0, 0]);
  }
  if (pendingMusic !== null) problem('@music needs a text line after it');
  keepIds(steps, scene.steps);
  // Options get their ids last, so the time limit can name them.
  for (const { choice, number, line } of thens) {
    if (choice.options[number - 1]) choice.timeout = choice.options[number - 1].id;
    else problems.push({ line, message: `The time limit names option ${number}, but this choice has ${choice.options.length}` });
  }
  return { scene: result, problems, lines: where };
}
