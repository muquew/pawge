/**
 * RigPet: the behaviour contract between the page runtime (walker + brain) and
 * any pet pack. The runtime says WHAT to do (an action name plus speed, facing,
 * gaze, motion); the pack decides HOW, by mapping actions to its own clips.
 *
 * Tracks (apply order): 0 expression · 1 blink · 2 action · 3 reaction (additive) · 4 turn
 */
import { clamp, lerp } from './math.js';
import { Skeleton } from './skeleton.js';
import { Animation, AnimationState } from './animation.js';
import { IkConstraint, PhysicsConstraint } from './constraints.js';
import { SvgRigRenderer } from './renderer-svg.js';

/** Actions the page runtime may request, with the fallback used when a pack lacks one. */
export const ACTION_FALLBACKS = {
  stand: null,
  sit: 'stand',
  sleep: 'sit',
  drag: 'fall',
  fall: 'stand',
  jump: 'fall',
  land: 'stand',
  toss: 'fall',
  flutter: 'fall',
  climb_edge: 'stand',
  climb_hold: 'climb_edge',
  climb_crest: 'climb_edge',
  peek: 'look_around',
  read: 'stand',
  look_around: 'stand',
  yawn_stretch: 'stand',
  happy_hop: 'bounce',
  bounce: 'stand',
  startle: 'stand',
  wave: 'stand',
  cover_eyes: 'stand',
  groom: 'stand',
  eat: 'stand',
  pounce: 'stand',
};
export const REQUIRED_ACTIONS = ['stand', 'fall', 'drag', 'sleep', 'cover_eyes'];
export const CONTRACT_EXPRESSIONS = ['neutral', 'happy', 'sad', 'angry', 'surprised', 'sleepy', 'shy', 'dizzy', 'smug', 'thinking', 'content'];

// Apply order: expression, blink, then the action — so an action that keys face
// slots (e.g. an "o" mouth while falling) wins over the expression.
const T_FACE = 0;
const T_BLINK = 1;
const T_ACTION = 2;
const T_REACT = 3;
const T_TURN = 4;

export class RigPet {
  constructor(container, pack, opts = {}) {
    this.container = container;
    this.renderer = opts.renderer || new SvgRigRenderer();
    this.listeners = new Set();
    this.timeScale = 1;
    this.paused = false;
    this.load(pack);
  }

  load(pack) {
    this.pack = pack;
    const sk = new Skeleton({ bones: pack.skeleton.bones, slots: pack.slots });
    this.sk = sk;
    this.anims = new Map(Object.entries(pack.animations || {}).map(([n, a]) => [n, new Animation(n, a, sk)]));
    this.state = new AnimationState(sk);
    this.state.listener = (name, anim) => this._emit('event', { name, anim });
    this.ik = (pack.constraints?.ik || []).map((c) => new IkConstraint(c, sk));
    this.physics = (pack.constraints?.physics || []).map((c) => new PhysicsConstraint(c, sk));
    this.look = (pack.look || []).map((l) => ({ bone: sk.boneIndex.get(l.bone), x: l.x || [0, 0], y: l.y || [0, 0] }));

    this.facing = 1; // requested facing in the world: 1 right, -1 left
    this.visual = 1; // mirror sign actually rendered
    this.speed = 0;
    this.lookIn = [0, 0];
    this.lookOut = [0, 0];
    this.vel = [0, 0];
    this.groundY = 0;
    this.blinkIn = 2 + Math.random() * 3;
    this.pendingBlinks = 0;
    this.action = null;
    this.actionDef = null;
    this.phase = null;
    this.locoClip = null;
    this.turnLeft = 0;
    this.expression = null;

    this.renderer.mount(this.container, pack, sk);
    this.setExpression('neutral');
    this.setAction('stand', { immediate: true });
    this.step(0);
    return this;
  }

  /* ------------------------------------------------------------ queries */
  on(cb) { this.listeners.add(cb); return () => this.listeners.delete(cb); }
  _emit(type, detail) { for (const cb of this.listeners) cb(type, detail); }
  can(action) { return !!this.pack.actions?.[action]; }
  resolve(action) {
    let a = action;
    const seen = new Set();
    while (a && !this.can(a) && !seen.has(a)) { seen.add(a); a = ACTION_FALLBACKS[a]; }
    return a && this.can(a) ? a : 'stand';
  }
  getState() {
    return {
      action: this.action,
      phase: this.phase,
      clip: this.state.current(T_ACTION)?.anim.name ?? null,
      expression: this.expression,
      facing: this.facing,
      speed: this.speed,
      eyesClosed: this._eyesBusy(),
      paused: this.paused,
    };
  }

  /* ------------------------------------------------------------ actions */
  setAction(name, opts = {}) {
    const resolved = this.resolve(name);
    if (resolved === this.action && !opts.restart && this.phase !== 'exit') return this;
    const cur = this.actionDef;
    const next = () => this._start(resolved);
    if (cur && cur.exit && !opts.immediate && this.phase !== 'exit' && this.anims.has(cur.exit)) {
      this.phase = 'exit';
      this._queued = resolved;
      this._play(cur.exit, { loop: false, mix: cur.mix, onComplete: () => this._start(this._queued) });
      return this;
    }
    next();
    if (opts.immediate) this.state.tracks[T_ACTION] && (this.state.tracks[T_ACTION].from = null);
    return this;
  }

  _start(name) {
    const def = this.pack.actions[name];
    this.action = name;
    this.actionDef = def;
    this.locoClip = null;
    this._emit('action', { action: name });
    if (name === 'stand' || def.idle) {
      this.phase = 'loop';
      this._loco(true);
      return;
    }
    const loop = () => {
      this.phase = 'loop';
      const anim = this.anims.get(def.anim);
      const once = def.loop === false || (anim && !anim.loop);
      this._play(def.anim, {
        loop: !once,
        mix: def.mix,
        onComplete: once && def.then ? () => this.setAction(def.then) : null,
      });
    };
    if (def.enter && this.anims.has(def.enter)) {
      this.phase = 'enter';
      this._play(def.enter, { loop: false, mix: def.mix, onComplete: loop });
    } else {
      loop();
    }
  }

  _play(clip, { loop, mix, onComplete } = {}) {
    const anim = this.anims.get(clip);
    if (!anim) return;
    this.state.set(T_ACTION, anim, { loop, mix: mix ?? 0.18, onComplete });
  }

  // Idle / walk / run inside `stand`, chosen by speed.
  _loco(force = false) {
    const def = this.actionDef;
    const s = this.speed;
    let clip = def.idle;
    let rate = 1;
    const walk = def.walk;
    const run = def.run;
    if (run && s >= run.from) {
      clip = run.anim;
      rate = lerp(run.rate?.[0] ?? 1, run.rate?.[1] ?? 1, clamp((s - run.from) / (100 - run.from || 1), 0, 1));
    } else if (walk && s >= walk.from) {
      clip = walk.anim;
      const top = run ? run.from : 100;
      rate = lerp(walk.rate?.[0] ?? 1, walk.rate?.[1] ?? 1, clamp((s - walk.from) / (top - walk.from || 1), 0, 1));
    }
    if (clip !== this.locoClip || force) {
      this.locoClip = clip;
      this._play(clip, { loop: true, mix: def.mix ?? 0.2 });
    }
    const e = this.state.current(T_ACTION);
    if (e) e.timeScale = rate;
  }

  /* ----------------------------------------------------------- controls */
  setSpeed(v) {
    this.speed = clamp(Number(v) || 0, 0, 100);
    return this;
  }

  setFacing(dir) {
    const f = dir < 0 ? -1 : 1;
    if (f === this.facing) return this;
    this.facing = f;
    const turn = this.pack.turn && this.anims.get(this.pack.turn);
    if (turn) {
      this.state.set(T_TURN, turn, { loop: false, mix: 0.06, onComplete: () => this.state.set(T_TURN, null, { mix: 0.1 }) });
      this.turnLeft = turn.duration / 2;
    } else {
      this.turnLeft = 0;
    }
    return this;
  }

  setExpression(name) {
    const exprs = this.pack.expressions || {};
    const key = exprs[name] ? name : 'neutral';
    if (key === this.expression) return this;
    this.expression = key;
    const def = exprs[key];
    const clip = typeof def === 'string' ? def : def?.anim;
    this.exprDef = typeof def === 'string' ? { anim: def } : def || {};
    this.state.set(T_FACE, this.anims.get(clip) || null, { loop: true, mix: 0.12 });
    return this;
  }

  /** Normalized gaze, -1..1 on each axis. */
  setLook(x, y) {
    this.lookIn = [clamp(x, -1, 1), clamp(y, -1, 1)];
    return this;
  }

  /** Pet motion in the world (canvas units per second), for secondary motion. */
  setVelocity(vx, vy) {
    this.vel = [vx || 0, vy || 0];
    return this;
  }

  /**
   * Where the floor is, relative to the pet's feet (canvas units, + = below).
   * 0 while standing; larger while carried or airborne; null = no floor.
   */
  setGround(offset) {
    this.groundY = offset == null ? null : Math.max(0, offset);
    return this;
  }

  react(type) {
    const clip = this.pack.reactions?.[type];
    const anim = clip && this.anims.get(clip);
    if (!anim) return this;
    this.state.set(T_REACT, anim, { loop: false, mix: 0.05, additive: true, onComplete: () => this.state.set(T_REACT, null, { mix: 0.1 }) });
    return this;
  }

  blink(times = 1) {
    if (this._eyesBusy() || !this.pack.blink) return this;
    const anim = this.anims.get(this.pack.blink);
    if (!anim) return this;
    this.pendingBlinks = times - 1;
    const again = () => {
      if (this.pendingBlinks-- > 0) this.state.set(T_BLINK, anim, { loop: false, mix: 0, onComplete: again });
      else this.state.set(T_BLINK, null, { mix: 0 });
    };
    this.state.set(T_BLINK, anim, { loop: false, mix: 0, onComplete: again });
    return this;
  }

  _eyesBusy() {
    return !!(this.actionDef?.face === 'action' || this.exprDef?.eyesClosed);
  }

  setTimeScale(s) { this.timeScale = Math.max(0, s); return this; }
  setPaused(p) { this.paused = !!p; return this; }

  /* -------------------------------------------------------------- frame */
  step(dt) {
    const sk = this.sk;
    if (this.actionDef && (this.action === 'stand' || this.actionDef.idle)) this._loco();

    // facing: mirror at the middle of the turn clip (or at once)
    if (this.visual !== this.facing * (this.pack.facing || 1)) {
      this.turnLeft -= dt;
      if (this.turnLeft <= 0) {
        this.visual = this.facing * (this.pack.facing || 1);
        for (const p of this.physics) p.mirror();
      }
    }

    // blinking
    if (!this._eyesBusy()) {
      this.blinkIn -= dt;
      if (this.blinkIn <= 0) {
        this.blink(Math.random() < 0.18 ? 2 : 1);
        this.blinkIn = 2.4 + Math.random() * 3.6;
      }
    }

    this.state.update(dt);
    sk.resetDeltas();
    this.state.apply();

    // gaze
    const lookAllowed = this.actionDef?.look !== false && !this._eyesBusy();
    const want = Array.isArray(this.actionDef?.look) ? this.actionDef.look : lookAllowed ? this.lookIn : [0, 0];
    const k = 1 - Math.exp(-dt * 14);
    this.lookOut = [lerp(this.lookOut[0], want[0], k), lerp(this.lookOut[1], want[1], k)];
    for (const l of this.look) {
      if (l.bone == null) continue;
      const d = sk.bones[l.bone].d;
      d.x += lerp(l.x[0], l.x[1], (this.lookOut[0] + 1) / 2);
      d.y += lerp(l.y[0], l.y[1], (this.lookOut[1] + 1) / 2);
    }

    sk.updateWorld();
    for (const c of this.ik) c.apply(sk);

    // secondary motion: hand the physics the pet's world displacement (character space)
    if (dt > 0) {
      const env = { dx: this.vel[0] * this.visual * dt, dy: this.vel[1] * dt, ground: this.groundY };
      for (const p of this.physics) p.apply(sk, dt, env);
    }

    this.renderer.render(this.visual);
  }

  start() {
    if (this._raf) return this;
    let last = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!this.paused) this.step(dt * this.timeScale);
      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
    return this;
  }

  stop() {
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = 0;
    return this;
  }

  destroy() {
    this.stop();
    this.renderer.destroy();
  }
}

export function createRigPet(container, pack, opts = {}) {
  const pet = new RigPet(container, pack, opts);
  if (opts.autoStart !== false) pet.start();
  return pet;
}
