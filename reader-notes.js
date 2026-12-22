// Notes from a reader: the message a test reader sent is pasted here, and each line can be opened
// in the story. The lines are kept on this device, per story, until each one is done with.

import { plain } from './text.js';
import { oneLine, parseShare } from './notes.js';

const keyFor = title => `vn-notes:${title}`;

export function loadNotes(title) {
  try {
    const saved = JSON.parse(localStorage.getItem(keyFor(title)));
    return Array.isArray(saved) ? saved : [];
  } catch { return []; }
}
function saveNotes(title, notes) {
  try { localStorage.setItem(keyFor(title), JSON.stringify(notes)); } catch {}
}

// The menu item, with how many lines are left to do.
export function notesLabel(title) {
  const left = loadNotes(title).length;
  return left ? `Notes from a reader (${left})` : 'Notes from a reader';
}

// Where the box with this id is in the story now, or null when it has been taken out.
function findBox(story, id) {
  for (const [scene, s] of Object.entries(story.scenes)) {
    for (const [i, step] of s.steps.entries()) {
      const k = (step.boxes ?? []).findIndex(b => b.id === id);
      if (k >= 0) return { scene, i, k, step, box: step.boxes[k] };
    }
  }
  return null;
}

// deps: story (a function giving the story), modal, esc and openScene, as in the editor.
export async function openReaderNotes(deps, notice = '', paste = '') {
  const { story, modal, esc, openScene } = deps;
  const s = story(), title = s.project.title || 'Untitled story';
  const notes = loadNotes(title);
  const rows = notes.map((n, at) => {
    const done = `<button data-m="done:${at}">Done with this one</button>`;
    const hit = findBox(s, n.id);
    if (!hit) return `<li><p>“${esc(n.text)}”</p><p class="bad">Not in the story any more.</p><div class="acts">${done}</div></li>`;
    const now = oneLine(plain(hit.box.text));
    const scene = s.scenes[hit.scene].title || 'Untitled scene';
    const who = hit.step.character ? plain(s.library.characters[hit.step.character]?.name ?? hit.step.character) : '';
    return `<li><p><b>${esc(scene)}</b>${who ? `, ${esc(who)}` : ''}: “${esc(now)}”${now !== n.text ? ' <small>changed since</small>' : ''}</p>${n.why ? `<p><small>Why: ${esc(n.why)}</small></p>` : ''}`
      + `<div class="acts"><button data-m="open:${at}">Open</button>${done}</div></li>`;
  });
  const html = `<h2>Notes from a reader</h2>
<p>Paste the message a reader sent. Anything around the lines is ignored.</p>
<label>Message<textarea id="notes-paste" rows="4">${esc(paste)}</textarea></label>
${notice ? `<p role="status">${esc(notice)}</p>` : ''}
${rows.length ? `<ol class="notes-list">${rows.join('')}</ol>` : '<p>No lines to look at yet.</p>'}`;
  const pick = await modal(html, [['add', 'Add these lines', 'pri'], ['close', 'Close']], 'wide', v => {
    paste = document.querySelector('#notes-paste').value;
    return v;
  }, null);
  if (pick === 'add') {
    const found = parseShare(paste);
    if (!found.length) return openReaderNotes(deps, 'No unclear lines in that message.', paste);
    const fresh = found.filter((f, at) => !notes.some(n => n.id === f.id) && found.findIndex(g => g.id === f.id) === at);
    saveNotes(title, [...notes, ...fresh]);
    return openReaderNotes(deps, fresh.length ? `Added ${fresh.length} ${fresh.length === 1 ? 'line' : 'lines'}.` : 'Those lines are already in the list.');
  }
  if (pick?.startsWith('done:')) {
    const at = +pick.slice(5);
    saveNotes(title, notes.filter((_, n) => n !== at));
    return openReaderNotes(deps);
  }
  if (pick?.startsWith('open:')) {
    const hit = findBox(s, notes[+pick.slice(5)].id);
    if (hit) openScene(hit.scene, hit.i, hit.k);
  }
}
