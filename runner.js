// Works out what happens next in a story. Draws nothing.
// Godot has the same logic in addons/vn_player/vn_runner.gd: change both together,
// then run the tests in both.

const MAX_SILENT_STEPS = 1000;

export class Runner {
  constructor(story, vars) {
    this.story = story;
    this.vars = vars ?? { ...story.project.variables };
    this.background = '';
    this.music = 'none';
    this.cast = {};
    this.beat = null;
    this.sounds = [];
  }

  // A later step or text box can be given, to preview from the middle of a scene.
  start(id, step = 0, box = 0) {
    this.lookAt(id, step - 1);
    this.step = step;
    this.box = box;
    return this.run();
  }

  // Sets the stage as it is once the given step has happened.
  lookAt(id, step) {
    this.enter(id);
    for (const now of this.steps().slice(0, step + 1)) this.apply(now);
    return this;
  }

  advance() {
    if (this.beat?.type !== 'text') return this.beat;
    this.box++;
    if (this.box >= this.steps()[this.step].boxes.length) this.nextStep();
    return this.run();
  }

  choose(index) {
    if (this.beat?.type !== 'choice') return this.beat;
    const to = this.steps()[this.step].options[index].to;
    if (this.story.scenes[to]) this.enter(to);
    else this.nextStep();
    return this.run();
  }

  finishEvent(result = 0) {
    if (this.beat?.type !== 'event') return this.beat;
    if (this.beat.save_as) this.vars[this.beat.save_as] = result;
    this.nextStep();
    return this.run();
  }

  enter(id) {
    this.scene = id;
    this.step = this.box = 0;
    this.cast = {};
    this.setLook(this.story.scenes[id] ?? {});
  }

  nextStep() {
    this.step++;
    this.box = 0;
  }

  steps() {
    return this.story.scenes[this.scene]?.steps ?? [];
  }

  run() {
    for (let guard = 0; guard < MAX_SILENT_STEPS; guard++) {
      const now = this.steps()[this.step];
      if (!now) {
        const next = this.story.scenes[this.scene]?.next;
        if (!this.story.scenes[next]) break;
        this.enter(next);
        continue;
      }
      this.apply(now);
      if (now.type === 'sound' && now.sound) this.sounds.push(now.sound);
      if (now.type === 'if' && this.story.scenes[now.to] && this.passes(now.if)) {
        this.enter(now.to);
        continue;
      }
      if (now.type === 'text' && this.box < now.boxes.length) {
        return this.show({ type: 'text', character: now.character, pose: now.pose ?? '', text: now.boxes[this.box].text });
      }
      if (now.type === 'choice') {
        const options = now.options.map((o, index) => ({ index, text: o.text, if: o.if })).filter(o => this.passes(o.if));
        if (options.length) return this.show({ type: 'choice', prompt: now.prompt, options });
      }
      if (now.type === 'event') return this.show({ type: 'event', name: now.name, args: now.args ?? {}, save_as: now.save_as ?? '' });
      if (now.type === 'set') this.vars[now.var] = now.op === 'set' ? now.value : (this.vars[now.var] ?? 0) + now.value;
      this.nextStep();
    }
    return this.show({ type: 'end' });
  }

  // Sounds that played since the last beat travel with it.
  show(beat) {
    if (this.sounds.length) beat.sounds = this.sounds;
    this.sounds = [];
    return (this.beat = beat);
  }

  // What a step does to the stage, apart from its words.
  apply(now) {
    if (now.type === 'background') this.setLook(now);
    if (now.type === 'hide') delete this.cast[now.character];
    if (now.type !== 'text' && now.type !== 'show') return;
    this.setLook(now);
    if (!now.character) return;
    for (const id in this.cast) if (this.cast[id].position === now.position) delete this.cast[id];
    delete this.cast[now.character];
    if (now.position !== 'off') this.cast[now.character] = { pose: now.pose, position: now.position };
  }

  setLook(from) {
    this.background = from.background || this.background;
    this.music = from.music || this.music;
  }

  passes(rule) {
    if (!rule) return true;
    const have = this.vars[rule.var] ?? 0;
    switch (rule.op) {
      case '>=': return have >= rule.value;
      case '<=': return have <= rule.value;
      case '==': return have === rule.value;
      case '!=': return have !== rule.value;
      case '>': return have > rule.value;
      case '<': return have < rule.value;
    }
    return true;
  }
}
