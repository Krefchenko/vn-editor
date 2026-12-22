// Read it through: the whole story as a script to proofread, print or copy. script() and toText()
// make the text (tested in tests/readthrough.test.mjs). openRead() shows it full screen.

import { plain, toHtml } from './text.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt()};`);
const OPS = { '>=': 'is at least', '<=': 'is at most', '==': 'is', '!=': 'is not', '>': 'is more than', '<': 'is less than' };
const SPOTS = { left: 'on the left', center: 'in the middle', right: 'on the right', off: 'off stage' };

const sceneTitle = (story, id) => story.scenes[id]?.title || 'Untitled scene';
const condition = r => r ? `${r.var} ${OPS[r.op] ?? r.op} ${r.value}` : '';
const at = (scene, i = 0, k = 0) => [scene, i, k];

// A step that is not spoken, as a short note. Null for steps that show nothing in a script.
function noteOf(story, s) {
  const name = id => story.library.characters[id]?.name ?? id;
  switch (s.type) {
    case 'background': return `Background: ${story.library.backgrounds[s.background]?.name ?? s.background}`;
    case 'show': return `${name(s.character)} comes on, ${SPOTS[s.position] ?? 'on stage'}`;
    case 'hide': return `${name(s.character)} leaves`;
    case 'sound': return `Sound: ${story.library.sounds[s.sound]?.name ?? s.sound}`;
    case 'set': return s.op === 'set' ? `${s.var} is set to ${s.value}` : `${s.var} changes by ${s.value}`;
    case 'if': return `${s.if ? `If ${condition(s.if)}, ` : ''}jump to ${s.to ? sceneTitle(story, s.to) : 'a scene not yet chosen'}`;
    case 'event': return `Gameplay: ${s.name}${s.save_as ? `, result saved as ${s.save_as}` : ''}`;
    default: return null;
  }
}

// Every block of the story in reading order. Each block says which chapter it is in.
function flow(story) {
  const out = [];
  for (const c of story.project.chapters) {
    out.push({ type: 'chapter', chapter: c.id, name: c.name });
    for (const id of c.scenes) {
      const scene = story.scenes[id];
      out.push({ type: 'scene', chapter: c.id, title: sceneTitle(story, id) });
      scene.steps.forEach((s, i) => {
        if (s.type === 'text') {
          if (s.background) out.push({ type: 'note', chapter: c.id, text: `Background: ${story.library.backgrounds[s.background]?.name ?? s.background}`, at: at(id, i) });
          if (s.music) out.push({ type: 'note', chapter: c.id, text: s.music === 'none' ? 'Music stops' : `Music: ${story.library.music[s.music]?.name ?? s.music}`, at: at(id, i) });
          s.boxes.forEach((b, k) => out.push({
            type: 'line', kind: 'text', chapter: c.id, speaker: s.character,
            name: story.library.characters[s.character]?.name ?? s.character, color: story.library.characters[s.character]?.color ?? '',
            text: b.text, at: at(id, i, k),
          }));
        } else if (s.type === 'choice') {
          out.push({
            type: 'choice', chapter: c.id, prompt: s.prompt, at: at(id, i),
            options: s.options.map(o => {
              const lead = o.to ? `goes to ${sceneTitle(story, o.to)}` : 'carries on below';
              return { text: o.text, detail: [o.if && `only if ${condition(o.if)}`, lead].filter(Boolean).join(', '), at: o.to ? at(o.to) : at(id, i) };
            }),
          });
        } else {
          const note = noteOf(story, s);
          if (note) out.push({ type: 'note', chapter: c.id, text: note, at: at(id, i) });
        }
      });
    }
  }
  return out;
}

// The script to show. scope is 'whole', 'chapter' (the chapter with that id) or 'character' (that
// character's lines in the whole story, each with the line before it for context and a count).
export function script(story, { scope = 'whole', chapter = '', character = '' } = {}) {
  const all = flow(story), blocks = [];
  if (scope !== 'character') {
    for (const e of all) if (scope === 'whole' || e.chapter === chapter) blocks.push(e);
  } else {
    const mine = e => e.type === 'line' && e.speaker !== '' && e.speaker === character;
    const total = all.filter(mine).length;
    let n = 0, pending = [], prev = null;
    for (const e of all) {
      if (e.type === 'chapter') pending = [e];
      else if (e.type === 'scene') pending = [...pending.filter(p => p.type === 'chapter'), e];
      else if (mine(e)) {
        blocks.push(...(prev ? [{ ...prev, context: true }] : []), ...pending, { ...e, n: ++n, total });
        pending = [];
      }
      if (e.type === 'line') prev = e;
    }
  }
  return {
    title: story.project.title, scope, chapter, character,
    name: story.library.characters[character]?.name ?? '', total: blocks.filter(b => b.n).length, blocks,
  };
}

// A plain script, such as Mia: Hello, for pasting into a document.
export function toText(sc) {
  const lines = [];
  if (sc.scope === 'character') lines.push(`Lines for ${sc.name}: ${sc.total}`, '');
  for (const b of sc.blocks) {
    if (b.type === 'chapter') lines.push('', `Chapter: ${b.name}`, '');
    else if (b.type === 'scene') lines.push('', `Scene: ${b.title}`, '');
    else if (b.type === 'line') {
      const said = b.speaker ? `${b.name}: ${plain(b.text)}` : plain(b.text);
      lines.push(b.context ? `  ${said}` : said);
    }
    else if (b.type === 'choice') lines.push(`Choice: ${plain(b.prompt)}`, ...b.options.map(o => `  - ${plain(o.text)}${o.detail ? ` (${o.detail})` : ''}`), '');
    else lines.push(`[${b.text}]`);
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

// ---------- the full-screen view ----------

const text = s => toHtml(esc(s));
const where = b => esc(b.at.join('|'));

function html(b) {
  if (b.type === 'chapter') return `<h2 class="rd-chapter">${esc(b.name)}</h2>`;
  if (b.type === 'scene') return `<h3 class="rd-scene">${esc(b.title)}</h3>`;
  if (b.type === 'line') {
    const count = b.n ? `<span class="rd-no">${b.n} of ${b.total}</span>` : '';
    const who = b.speaker ? `<span class="rd-who"${b.color ? ` style="color:${esc(b.color)}"` : ''}>${esc(b.name)}</span>: ` : '';
    return `<div class="rd-line${b.context ? ' rd-ctx' : ''}"><button class="rd-go" data-at="${where(b)}">${count}${who}${text(b.text)}</button></div>`;
  }
  if (b.type === 'choice') {
    const options = b.options.map(o => `<li><button class="rd-go" data-at="${where(o)}">${text(o.text)}${o.detail ? ` <small>(${esc(o.detail)})</small>` : ''}</button></li>`).join('');
    return `<div class="rd-choice"><button class="rd-go rd-prompt" data-at="${where(b)}">Choice: ${text(b.prompt)}</button><ul>${options}</ul></div>`;
  }
  return `<p class="rd-note"><button class="rd-go" data-at="${where(b)}">${esc(b.text)}</button></p>`;
}

async function copy(value) {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    const field = Object.assign(document.createElement('textarea'), { value });
    document.body.append(field);
    field.select();
    const done = document.execCommand('copy');
    field.remove();
    return done;
  }
}

// Shows the story in full screen. host: story() gives the story, chapter() the chapter the writer is in,
// open(sceneId, step, box) opens the editor at a line.
export function openRead(host) {
  const story = host.story();
  const st = { scope: 'whole', character: Object.keys(story.library.characters)[0] ?? '', size: 'medium' };
  const el = document.createElement('div');
  el.id = 'read';
  el.dataset.size = st.size;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Read it through');
  el.innerHTML = `<div class="rd-tools">
<div class="seg" role="group" aria-label="What to read">
<button data-scope="whole" aria-pressed="true">Whole story</button><button data-scope="chapter" aria-pressed="false">This chapter</button><button data-scope="character" aria-pressed="false">One character’s lines</button>
</div>
<select id="rdChar" aria-label="Character" hidden>${Object.entries(story.library.characters).map(([id, c]) => `<option value="${esc(id)}">${esc(c.name)}</option>`).join('')}</select>
<div class="seg" role="group" aria-label="Text size">
<button data-size="small" aria-pressed="false">Small</button><button data-size="medium" aria-pressed="true">Medium</button><button data-size="large" aria-pressed="false">Large</button>
</div>
<span class="rd-spacer"></span>
<button class="out" data-rd="copy">Copy as text</button>
<button class="out" data-rd="print">Print or save as PDF</button>
<button class="pri" data-rd="close">Close</button>
</div>
<article class="rd-page"></article>`;
  const chapter = host.chapter();
  const current = () => script(story, { scope: st.scope, chapter, character: st.character });
  const draw = () => {
    const sc = current();
    el.querySelector('.rd-page').innerHTML = `<h1>${esc(story.project.title)}</h1>`
      + (sc.scope === 'character' && !sc.total ? '<p class="rd-note">No lines for this character.</p>' : sc.blocks.map(html).join(''));
    el.querySelector('#rdChar').hidden = st.scope !== 'character';
    el.querySelectorAll('[data-scope]').forEach(b => b.setAttribute('aria-pressed', b.dataset.scope === st.scope));
    el.querySelectorAll('[data-size]').forEach(b => b.setAttribute('aria-pressed', b.dataset.size === st.size));
  };
  const close = () => el.remove();

  el.onclick = async e => {
    const go = e.target.closest('[data-at]'), act = e.target.closest('button')?.dataset;
    if (go) {
      const [scene, i, k] = go.dataset.at.split('|');
      close();
      return host.open(scene, +i, +k);
    }
    if (act?.scope) { st.scope = act.scope; draw(); }
    if (act?.size) { st.size = act.size; el.dataset.size = act.size; draw(); }
    if (act?.rd === 'close') close();
    if (act?.rd === 'print') window.print();
    if (act?.rd === 'copy') {
      const done = await copy(toText(current()));
      e.target.closest('button').textContent = done ? 'Copied' : 'Could not copy';
    }
  };
  el.onchange = e => {
    if (e.target.id === 'rdChar') { st.character = e.target.value; draw(); }
  };
  el.onkeydown = e => {
    e.stopPropagation();
    if (e.key === 'Escape') close();
  };
  document.body.append(el);
  draw();
  el.querySelector('[data-scope]').focus();
}
