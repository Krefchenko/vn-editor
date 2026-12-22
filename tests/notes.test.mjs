import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toZip, fromZip } from '../story.js';

const scene = (id, notes) => ({ id, title: id, background: '', music: 'none', steps: [], next: '', ...(notes === undefined ? {} : { notes }) });
const story = () => ({
  project: { title: 'T', start: 'a', format: 3, variables: {}, chapters: [{ id: 'c1', name: 'One', scenes: ['a', 'b'] }] },
  library: { characters: {}, backgrounds: {}, music: {}, sounds: {} },
  scenes: { a: scene('a', 'Remember the lighthouse'), b: scene('b') },
});

test('notes survive an export and coming back in', async () => {
  const back = await fromZip(toZip(story(), new Map()));
  assert.equal(back.story.scenes.a.notes, 'Remember the lighthouse');
  assert.equal(back.story.scenes.b.notes, undefined);
});
