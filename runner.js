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
    // The ids of the “once” options picked so far. Such an option is hidden once it is here.
    this.picked = [];
    this.sounds = [];
    this.effects = [];
  }

  // A later step or text box can be given, to preview from the middle of a scene.
  start(id, step = 0, box = 0) {
    this.lookAt(id, step - 1);
    this.step = step;
    this.box = box;
    return this.run();
  }

  // Sets the stage and the variables as they are once the given step has happened.
  lookAt(id, step) {
    this.enter(id);
    for (const now of this.steps().slice(0, step + 1)) now.type === 'set' ? this.assign(now) : this.apply(now);
    return this;
  }

  advance() {
    if (this.beat?.type === 'wait') {
      this.nextStep();
      return this.run();
    }
    if (this.beat?.type !== 'text') return this.beat;
    this.box++;
    if (this.box >= this.steps()[this.step].boxes.length) this.nextStep();
    return this.run();
  }

  choose(index) {
    if (this.beat?.type !== 'choice') return this.beat;
    const option = this.steps()[this.step].options[index];
    if (option.once) this.picked.push(option.id);
    if (this.story.scenes[option.to]) this.enter(option.to);
    else this.nextStep();
    return this.run();
  }

  // The index of the option that a time-out takes, or -1 if the story carries on instead.
  timeoutIndex() {
    if (this.beat?.type !== 'choice') return -1;
    const now = this.steps()[this.step];
    const named = now.timeout ? this.beat.options.find(o => now.options[o.index].id === now.timeout) : undefined;
    return named ? named.index : -1;
  }

  // The time ran out on a timed choice. The option named by its "timeout" is taken as if picked,
  // if it is on screen. Otherwise the story carries on with the next step.
  timeOut() {
    if (this.beat?.type !== 'choice') return this.beat;
    const index = this.timeoutIndex();
    if (index >= 0) return this.choose(index);
    this.nextStep();
    return this.run();
  }

  // What the player typed. Typing nothing keeps the suggestion.
  answer(text) {
    if (this.beat?.type !== 'ask') return this.beat;
    if (this.beat.var) this.vars[this.beat.var] = text.trim() || this.beat.default;
    this.nextStep();
    return this.run();
  }

  // A result can also be an object, which sets each of its variables.
  finishEvent(result = 0) {
    if (this.beat?.type !== 'event') return this.beat;
    const number = v => typeof v === 'boolean' ? Number(v) : v; // true and false are 1 and 0, as in Godot
    if (typeof result === 'object') for (const name in result) this.vars[name] = number(result[name]);
    else if (this.beat.save_as) this.vars[this.beat.save_as] = number(result);
    this.nextStep();
    return this.run();
  }

  // Everything needed to come back to this moment.
  snapshot() {
    const now = this.steps()[this.step];
    return structuredClone({
      scene: this.scene, step: this.step, step_id: now?.id ?? '', box: this.box, box_id: now?.boxes?.[this.box]?.id ?? '',
      background: this.background, music: this.music, cast: this.cast, vars: this.vars, picked: this.picked,
    });
  }

  // Goes back to a snapshot. Steps are found by id, so it survives edits to the story.
  // Gives null if the scene no longer exists.
  restore(from) {
    if (!this.story.scenes[from.scene]) return null;
    const find = (list, id, otherwise) => {
      const at = id ? list.findIndex(x => x.id === id) : -1;
      return at >= 0 ? at : Math.max(0, Math.min(otherwise, list.length));
    };
    this.scene = from.scene;
    this.step = find(this.steps(), from.step_id, from.step);
    this.box = find(this.steps()[this.step]?.boxes ?? [], from.box_id, 0);
    this.background = from.background;
    this.music = from.music;
    this.cast = structuredClone(from.cast);
    this.vars = { ...this.story.project.variables, ...structuredClone(from.vars) };
    this.picked = structuredClone(from.picked ?? []);
    this.sounds = [];
    this.effects = [];
    return this.run();
  }

  // Gameplay settings with the story's values in them. "{gold}" alone gives the value itself, so a number stays a number.
  args(from) {
    return Object.fromEntries(Object.entries(from).map(([key, value]) => {
      if (typeof value !== 'string') return [key, value];
      const name = value.match(/^\{(.+)\}$/)?.[1];
      return [key, name !== undefined && Object.hasOwn(this.vars, name) ? this.vars[name] : this.fill(value)];
    }));
  }

  // Puts variables into a line: "Hello, {player_name}". Unknown names are left as they are.
  fill(text) {
    return text.replace(/\{([^{}]+)\}/g, (all, name) => Object.hasOwn(this.vars, name) ? shown(this.vars[name]) : all);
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
      if (now.type === 'effect' && now.effect) this.effects.push(now.effect);
      if (now.type === 'if' && this.story.scenes[now.to] && this.passes(now.if)) {
        this.enter(now.to);
        continue;
      }
      if (now.type === 'text' && this.box < now.boxes.length) {
        return this.show({ type: 'text', id: now.boxes[this.box].id ?? '', character: now.character, pose: now.pose ?? '', text: this.fill(now.boxes[this.box].text) });
      }
      if (now.type === 'choice') {
        const options = [];
        now.options.forEach((o, index) => {
          if (this.passes(o.if) && !this.used(o)) options.push({ index, text: this.fill(o.text), if: o.if });
        });
        if (options.length) {
          const beat = { type: 'choice', prompt: this.fill(now.prompt), options };
          if (typeof now.seconds === 'number' && now.seconds > 0) beat.seconds = now.seconds;
          return this.show(beat);
        }
      }
      if (now.type === 'event') return this.show({ type: 'event', name: now.name, args: this.args(now.args ?? {}), save_as: now.save_as ?? '' });
      if (now.type === 'ask') return this.show({ type: 'ask', prompt: this.fill(now.prompt ?? ''), var: now.var ?? '', default: now.default ?? '' });
      if (now.type === 'wait') return this.show({ type: 'wait', seconds: now.seconds ?? 1 });
      if (now.type === 'set') this.assign(now);
      this.nextStep();
    }
    return this.show({ type: 'end' });
  }

  // Sounds and effects since the last beat travel with it.
  show(beat) {
    if (this.sounds.length) beat.sounds = this.sounds;
    if (this.effects.length) beat.effects = this.effects;
    this.sounds = [];
    this.effects = [];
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

  assign({ var: name, op, value }) {
    this.vars[name] = op === 'set' ? value : number(this.vars[name]) + number(value);
  }

  setLook(from) {
    this.background = from.background || this.background;
    this.music = from.music || this.music;
  }

  // A “once” option stays hidden after it has been picked.
  used(option) {
    return Boolean(option.once) && this.picked.includes(option.id);
  }

  // Text and numbers are never equal, and only numbers can be more or less than each other.
  passes(rule) {
    if (!rule) return true;
    const have = this.vars[rule.var] ?? 0, want = rule.value;
    if (rule.op === '==') return have === want;
    if (rule.op === '!=') return have !== want;
    if (!['>=', '<=', '>', '<'].includes(rule.op)) return true;
    if (typeof have !== 'number' || typeof want !== 'number') return false;
    return { '>=': have >= want, '<=': have <= want, '>': have > want, '<': have < want }[rule.op];
  }
}

const number = value => typeof value === 'number' ? value : 0;
const shown = value => typeof value === 'number' ? String(Math.round(value * 100) / 100) : String(value);
