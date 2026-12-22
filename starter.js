// Start a new story from a few taps: who is in it, where, and what they say.
// The writer gets a scene that plays, instead of an empty page.

import { FORMAT, newBox, newId } from './story.js';

// Builds the story from the picks. Picks are character ids, with '' for the narrator.
export function firstStory({ title, picks, background, lines, library }) {
  const named = picks.filter(Boolean);
  const onStage = named.map((character, n) => ({
    character,
    pose: Object.keys(library.characters[character].poses)[0],
    position: named.length === 1 ? 'center' : ['left', 'right'][n],
  }));
  const speak = picks.filter(id => lines[id]?.trim()).map(id => {
    const placed = onStage.find(c => c.character === id);
    return { id: newId('s'), type: 'text', character: id, ...(placed && { pose: placed.pose, position: placed.position }), background: '', music: '', boxes: [newBox(lines[id].trim())] };
  });
  const id = 'scene_1';
  const scene = {
    id, title: 'Scene 1', background, music: 'none', next: '',
    steps: [...onStage.map(c => ({ id: newId('s'), type: 'show', ...c })), ...speak],
  };
  return {
    project: { format: FORMAT, title: title.trim() || 'My story', start: id, variables: {}, chapters: [{ id: 'ch01', name: 'One', scenes: [id] }] },
    library,
    scenes: { [id]: scene },
  };
}

// The sheet for a new story, shown in the dialog. Resolves with the story, or null if the writer backs out.
export function startSheet({ library, title, esc, face, picture }) {
  const d = document.querySelector('#dlg'), people = library.characters, places = library.backgrounds;
  const cast = Object.keys(people).filter(id => Object.keys(people[id].poses ?? {}).length);
  let picks = cast.slice(0, 2), place = Object.keys(places)[0] ?? '', lines = {};
  const who = () => picks.length ? picks : [''];
  const name = id => id ? people[id].name : 'Narrator';

  const draw = focus => {
    d.innerHTML = `<div class="dbody">
<h2>The first scene of “${esc(title)}”</h2>
<h3>Who is in it? Pick up to two</h3>
<div class="picks">${[...cast, ''].map(id => `<button data-who="${esc(id)}" aria-pressed="${picks.includes(id)}">${face(id)}${esc(name(id))}</button>`).join('')}</div>
<h3>Where is it?</h3>
<div class="places">${Object.keys(places).map(id => `<button data-place="${esc(id)}" aria-pressed="${place === id}">${picture(places[id].image)}<span>${esc(places[id].name)}</span></button>`).join('') || '<p class="hint">There are no backgrounds yet, so the story starts without one.</p>'}</div>
<h3>What do they say?</h3>
${who().map((id, n) => `<label>${esc(name(id))}<div class="tb"><textarea data-line="${n}" rows="1" placeholder="Type a line" aria-label="Line for ${esc(name(id))}">${esc(lines[id] ?? '')}</textarea></div></label>`).join('')}
<p class="bad" id="stMsg"></p>
</div>
<div class="btns"><button class="out" data-go="cancel">Cancel</button><button class="pri" data-go="start">Start my story</button></div>`;
    if (focus) d.querySelector(focus)?.focus({ preventScroll: true });
  };

  return new Promise(resolve => {
    const finish = story => { d.onclick = d.oninput = d.oncancel = null; if (d.open) d.close(); resolve(story); };
    d.oncancel = () => finish(null);
    d.onclick = ev => {
      const b = ev.target.closest('button');
      if (b?.dataset.who !== undefined) {
        const id = b.dataset.who;
        if (!(picks.length === 1 && picks[0] === id)) picks = picks.includes(id) ? picks.filter(x => x !== id) : [...picks, id].slice(-2);
        return draw(`[data-who="${id}"]`);
      }
      if (b?.dataset.place !== undefined) { place = b.dataset.place; return draw(`[data-place="${b.dataset.place}"]`); }
      if (b?.dataset.go === 'cancel') return finish(null);
      if (b?.dataset.go === 'start') {
        if (!who().some(id => lines[id]?.trim())) {
          d.querySelector('#stMsg').textContent = 'Write a line for at least one of them.';
          return d.querySelector('textarea').focus();
        }
        finish(firstStory({ title, picks: who(), background: place, lines, library }));
      }
    };
    d.oninput = ev => {
      if (ev.target.dataset.line !== undefined) lines[who()[+ev.target.dataset.line]] = ev.target.value;
    };
    d.className = '';
    draw();
    if (!d.open) d.showModal();
    d.querySelector('textarea').focus({ preventScroll: true });
  });
}
