// Every step that changes, checks or shows a variable, in the order the scenes are in the story.

import { sceneIds } from './story.js';

export function variableUses(story, name) {
  const uses = [];
  for (const id of sceneIds(story)) {
    story.scenes[id].steps.forEach((s, step) => {
      const use = (role, box = 0) => uses.push({ id, step, box, role });
      if (s.type === 'set' && s.var === name) use(s.op === 'set' ? 'Sets it' : 'Adds to it');
      if (s.type === 'event' && s.save_as === name) use('Saves the gameplay result in it');
      if (s.type === 'event' && Object.values(s.args ?? {}).some(v => typeof v === 'string' && v.includes(`{${name}}`))) use('Gives it to the gameplay as a setting');
      if (s.type === 'if' && s.if?.var === name) use('Checks it before a jump');
      if (s.type === 'ask' && s.var === name) use('Saves the player’s answer in it');
      if ([s.prompt, ...(s.boxes ?? s.options ?? []).map(b => b.text)].some(t => t?.includes(`{${name}}`))) use('Shows it in the text');
      (s.options ?? []).forEach((o, option) => { if (o.if?.var === name) use('Checks it to show an option', option); });
    });
  }
  return uses;
}
