// Plays a story the way Godot would, and reports what only playing it can show: scenes the
// conditions never let through, options never offered, loops, the length of a play, and lines
// that show a fact before the story has set it. Draws nothing. issues() in story.js finds
// mistakes in the story itself.

import { Runner } from './runner.js';
import { isText, links, sceneIds } from './story.js';
import { plain } from './text.js';

const MAX_STATES = 20000, MAX_MS = 400, WORDS_A_MINUTE = 180;

// {name} counts as one word, and formatting marks are not counted.
const words = text => plain(text ?? '').replace(/\{\w+\}/g, 'x').split(/\s+/).filter(Boolean).length;
const titleOf = (story, id) => story.scenes[id]?.title || 'Untitled scene';

// The facts of a story are the texts it learns on the way, such as a name it asks for. Numbers
// have a sensible value from the start (“You have 0 coins”), so they are left alone.
const factsOf = story => new Set(sceneIds(story).flatMap(id => story.scenes[id].steps.filter(s => s.type === 'set' || s.type === 'ask').map(s => s.var))
  .filter(name => isText(story.project.variables, name)));

// Records the names a play sets. A set to the value a variable already has still counts.
const tracked = (vars, facts, told) => new Proxy(vars, { set: (target, name, value) => (facts.has(name) && told.add(name), Reflect.set(target, name, value)) });

// The words on the screen for a beat, from the story itself.
function beatWords(story, scene, step, box, beat) {
  const now = story.scenes[scene].steps[step];
  if (beat.type === 'text') return words(now.boxes[box].text);
  if (beat.type === 'choice') return words(now.prompt) + beat.options.reduce((n, o) => n + words(now.options[o.index].text), 0);
  if (beat.type === 'ask') return words(now.prompt);
  return 0;
}

// A state is a place in the story (scene, step, text box) and the variables there. Each state
// is kept once, so the work grows with the number of states rather than the number of paths.
// explore(story, limits) gives:
//   scenes: scene id -> number of states in it
//   options: option id -> number of states it is offered in
//   endings: one per scene where a play can end: { scene, states, path }. states counts the
//     ending states in that scene; path is the shortest list of choices, in words, to it
//   endless: scene ids where a play loops for ever, or runs 1000 steps without a line
//   unseen: { id, step, box, message } for each line that shows a fact before any play of it has set it
//   complete: false when a limit was reached, so some states were not checked
//   states: how many states were kept
//   reading: fewest and most words read on a way to an ending, or null when there is none
// Links that loop back are left out of the reading lengths, so the longest play is finite.
export function explore(story, limits = {}) {
  const { ms = MAX_MS } = limits;
  // Most stories are tried in full at once. A story too large for that is searched again, leaving out
  // the variables nothing reads any more, with the rest of the time. That reaches further, but its
  // ending ranges then cover only the states tried.
  const exact = search(story, { ...limits, ms: ms / 3 }, false);
  return exact.complete ? exact : search(story, { ...limits, ms: ms - ms / 3 }, true);
}

function search(story, limits, merged) {
  const { states: maxStates = MAX_STATES, ms: maxMs = MAX_MS } = limits;
  if (!story.scenes[story.project.start]) return { scenes: new Map(), options: new Map(), endings: [], endless: [], unseen: [], complete: true, states: 0, reading: null };
  const began = performance.now(), nodes = [], known = new Map(), stuck = new Set(), offered = new Map(), unseen = [], reported = new Set(), live = merged ? liveVars(story) : null;
  const facts = factsOf(story);
  let complete = true;

  // A Runner with the variables a play has, and the names it has set so far.
  const fresh = (vars, told) => Object.assign(new Runner(story, tracked(vars, facts, told)), { told });
  // A Runner placed at a state. Only its position, variables, one-time options and names set so far matter for what comes next.
  const place = node => Object.assign(fresh(structuredClone(node.vars), new Set(node.told)), { scene: node.scene, step: node.step, box: node.box, beat: node.beat, picked: [...node.picked] });
  const normalEnd = r => !r.steps()[r.step] && !story.scenes[story.scenes[r.scene]?.next];
  // Only lines are checked. A condition on a fact may ask whether it has happened yet, so it is left alone.
  const checkLines = r => {
    const now = story.scenes[r.scene]?.steps[r.step], beat = r.beat;
    const lines = beat.type === 'text' ? [[r.box, now.boxes[r.box].text]]
      : beat.type === 'choice' ? [[0, now.prompt], ...beat.options.map(o => [0, now.options[o.index].text])]
      : beat.type === 'ask' ? [[0, now.prompt]] : [];
    for (const [box, text] of lines) for (const [, name] of (text ?? '').matchAll(/\{([^{}]+)\}/g)) {
      const key = [r.scene, r.step, box, name].join('|');
      if (!facts.has(name) || r.told.has(name) || reported.has(key)) continue;
      reported.add(key);
      unseen.push({ id: r.scene, step: r.step, box, message: `Shows “${name}” before the story sets it, on some plays` });
    }
  };
  const add = (r, parent, label) => {
    const names = merged ? live.get(r.scene) : Object.keys(r.vars).sort();
    const kept = (vars, list) => Object.fromEntries(list.filter(k => k in vars).map(k => [k, vars[k]]));
    // Only names still to be shown can make a difference to “shown before it was set”.
    const told = merged ? [...r.told].filter(k => names.includes(k)).sort() : [...r.told].sort();
    const key = JSON.stringify([r.scene, r.step, r.box, names.map(k => [k, r.vars[k]]), told, [...r.picked].sort()]);
    if (known.has(key)) return known.get(key);
    known.set(key, nodes.length);
    nodes.push({
      scene: r.scene, step: r.step, box: r.box, vars: merged ? kept(r.vars, names) : { ...r.vars }, told: [...r.told], picked: [...r.picked], beat: r.beat, parent, label, edges: [],
      end: r.beat.type === 'end', words: beatWords(story, r.scene, r.step, r.box, r.beat),
    });
    checkLines(r);
    return nodes.length - 1;
  };
  // Keeps the state a Runner has reached. A run that ends only because it used up its silent
  // steps is not kept: it is reported as endless instead.
  const keep = (r, parent, label) => {
    if (r.beat.type !== 'end' || normalEnd(r)) return add(r, parent, label);
    stuck.add(r.scene);
    return -1;
  };
  // Takes one choice, result or advance from node u, and keeps where it leads.
  const go = (u, act, label) => {
    const r = place(nodes[u]);
    act(r);
    const v = keep(r, u, label);
    if (v >= 0) nodes[u].edges.push(v);
  };

  const begin = fresh({ ...story.project.variables }, new Set());
  begin.start(story.project.start);
  keep(begin, -1, '');

  for (let u = 0; u < nodes.length; u++) {
    if (nodes.length >= maxStates || performance.now() - began > maxMs) {
      complete = false;
      break;
    }
    const { beat, scene, step } = nodes[u];
    if (beat.type === 'text' || beat.type === 'wait') go(u, r => r.advance(), '');
    if (beat.type === 'choice') {
      for (const option of beat.options) {
        const id = story.scenes[scene].steps[step].options[option.index].id;
        offered.set(id, (offered.get(id) ?? 0) + 1);
        go(u, r => r.choose(option.index), plain(option.text) || 'An option with no text');
      }
      if (beat.seconds) go(u, r => r.timeOut(), 'Time ran out');
    }
    if (beat.type === 'event') {
      const name = beat.name || 'gameplay';
      go(u, r => r.finishEvent(1), `Won ${name}`);
      go(u, r => r.finishEvent(0), `Lost ${name}`);
    }
    if (beat.type === 'ask') go(u, r => r.answer(beat.default), beat.default ? `Answered “${beat.default}”` : 'Left the answer blank');
  }

  // Walks the states depth first. A link to a state already on the way is a loop. Leaving the
  // loops out gives a tree, so the fewest and most words can be added up from the ends.
  const state = new Uint8Array(nodes.length), low = [], high = [], loops = new Set();
  const settle = u => {
    if (nodes[u].end) {
      low[u] = high[u] = 0;
      return;
    }
    let lo, hi;
    for (const v of nodes[u].edges) if (low[v] !== undefined) {
      lo = lo === undefined ? low[v] : Math.min(lo, low[v]);
      hi = hi === undefined ? high[v] : Math.max(hi, high[v]);
    }
    if (lo !== undefined) {
      low[u] = lo + nodes[u].words;
      high[u] = hi + nodes[u].words;
    }
  };
  const stack = nodes.length ? [[0, 0]] : [];
  if (stack.length) state[0] = 1;
  while (stack.length) {
    const top = stack[stack.length - 1], u = top[0];
    if (top[1] < nodes[u].edges.length) {
      const v = nodes[u].edges[top[1]++];
      if (state[v] === 1) loops.add(nodes[v].scene);
      else if (state[v] === 0) {
        state[v] = 1;
        stack.push([v, 0]);
      }
    } else {
      stack.pop();
      state[u] = 2;
      settle(u);
    }
  }

  const scenes = new Map(), endings = new Map();
  nodes.forEach((node, u) => {
    scenes.set(node.scene, (scenes.get(node.scene) ?? 0) + 1);
    if (!node.end) return;
    if (!endings.has(node.scene)) {
      // Nodes come in the order they were found, so the first one to an ending is the shortest.
      const path = [];
      for (let v = u; nodes[v].parent !== -1; v = nodes[v].parent) if (nodes[v].label) path.unshift(nodes[v].label);
      endings.set(node.scene, { scene: node.scene, states: 0, path, ranges: {} });
    }
    const ending = endings.get(node.scene);
    ending.states++;
    // The lowest and highest value each number variable has at this ending, over every way to it.
    for (const [name, value] of Object.entries(node.vars)) if (typeof value === 'number' && !merged) {
      const range = ending.ranges[name];
      ending.ranges[name] = range ? [Math.min(range[0], value), Math.max(range[1], value)] : [value, value];
    }
  });
  const reading = endings.size && low[0] !== undefined ? { shortest: low[0], longest: high[0] } : null;
  return { scenes, options: offered, endings: [...endings.values()], endless: [...new Set([...loops, ...stuck])], unseen, complete, states: nodes.length, reading };
}

// Which variables a scene reads: in a condition, an option rule, or a {braces} name in any text of
// the step. A value nothing later reads can't change what happens, so states may differ in it.
const readsOf = scene => {
  const names = new Set();
  for (const s of scene.steps) {
    for (const r of [s.if, ...(s.options ?? []).map(o => o.if)]) if (r) names.add(r.var);
    for (const [, name] of JSON.stringify(s).matchAll(/\{([^{}"]+)\}/g)) names.add(name);
  }
  return names;
};
// For each scene, the variables read in it or in any scene a play can go on to from it.
function liveVars(story) {
  const reads = new Map(Object.keys(story.scenes).map(id => [id, readsOf(story.scenes[id])])), live = new Map();
  for (const id of Object.keys(story.scenes)) {
    const seen = new Set([id]), todo = [id], names = new Set();
    while (todo.length) {
      const u = todo.pop();
      for (const name of reads.get(u)) names.add(name);
      for (const to of links(story.scenes[u])) if (story.scenes[to] && !seen.has(to)) {
        seen.add(to);
        todo.push(to);
      }
    }
    live.set(id, [...names].sort());
  }
  return live;
}

// What the played part of the story shows, in the same shape as issues() in story.js:
// [{ id, step, box, message }]. Scenes and options are only reported when every state was checked.
export function playedIssues(story, played) {
  const found = [], ids = sceneIds(story), linked = new Map();
  for (const id of ids) for (const to of links(story.scenes[id])) if (!linked.has(to)) linked.set(to, id);
  if (played.complete) {
    for (const id of ids) if (!played.scenes.has(id) && linked.has(id)) found.push({ id, step: 0, box: 0, message: `Linked from “${titleOf(story, linked.get(id))}”, but no play gets here` });
    for (const id of ids) if (played.scenes.has(id)) story.scenes[id].steps.forEach((s, i) => {
      if (s.type === 'choice') s.options.forEach((o, n) => {
        if (!played.options.has(o.id)) found.push({ id, step: i, box: 0, message: `Option ${n + 1} in step ${i + 1} is never offered` });
      });
    });
  }
  for (const id of played.endless) found.push({ id, step: 0, box: 0, message: 'A play can loop here for ever' });
  found.push(...played.unseen);
  return found;
}

// Counts for the writer. The minutes are read along the shortest and the longest play in played.
export function numbers(story, played = explore(story)) {
  const ids = sceneIds(story), perName = new Map();
  let total = 0, choices = 0;
  for (const id of ids) for (const s of story.scenes[id].steps) {
    if (s.type === 'text') for (const b of s.boxes) {
      const n = words(b.text);
      total += n;
      if (s.character) {
        const line = perName.get(s.character) ?? { lines: 0, words: 0 };
        perName.set(s.character, { lines: line.lines + 1, words: line.words + n });
      }
    }
    if (s.type === 'choice') {
      total += words(s.prompt);
      choices += s.options.length;
      for (const o of s.options) total += words(o.text);
    }
    if (s.type === 'ask') total += words(s.prompt);
  }
  const minutes = w => w ? Math.max(1, Math.round(w / WORDS_A_MINUTE)) : 0;
  return {
    words: total,
    scenes: ids.length,
    choices,
    endings: played.endings.length,
    minutes: played.reading ? [minutes(played.reading.shortest), minutes(played.reading.longest)] : null,
    perCharacter: [...perName].map(([id, c]) => [id, c.lines, c.words]).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)),
  };
}
