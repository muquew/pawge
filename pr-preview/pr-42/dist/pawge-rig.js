/*!
 * Pawge rig — generic 2D skeletal runtime (zero dependencies)
 * PawgeRig.createRigPet(el, petPack)
 */
(function (global) {
  'use strict';

// ===== packages/rig/src/math.js =====
/**
 * 2D affine helpers in SVG matrix order [a, b, c, d, e, f]:
 *   x' = a·x + c·y + e,  y' = b·x + d·y + f
 * Coordinates are SVG-like (y points down), so a positive rotation turns
 * clockwise on screen, matching SVG `rotate()`.
 */

const RAD = Math.PI / 180;

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/** Wrap an angle in degrees to (-180, 180]. */
function wrapDeg(a) {
  a %= 360;
  if (a > 180) a -= 360;
  else if (a <= -180) a += 360;
  return a;
}

/** translate(x, y) · rotate(rot°) · scale(sx, sy) */
function matLocal(x, y, rot, sx, sy) {
  const r = rot * RAD;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [c * sx, s * sx, -s * sy, c * sy, x, y];
}

function matMul(m, n) {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

function matInvert(m) {
  const det = m[0] * m[3] - m[1] * m[2] || 1e-9;
  const ia = m[3] / det;
  const ib = -m[1] / det;
  const ic = -m[2] / det;
  const id = m[0] / det;
  return [ia, ib, ic, id, -(ia * m[4] + ic * m[5]), -(ib * m[4] + id * m[5])];
}

function matApply(m, x, y) {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/** World-space direction (degrees) of a matrix's local +x axis. */
function matAngle(m) {
  return Math.atan2(m[1], m[0]) / RAD;
}

const MAT_IDENTITY = [1, 0, 0, 1, 0, 0];

// ===== packages/rig/src/skeleton.js =====
/**
 * Skeleton: a pack-defined bone tree plus slots (draw-order entries that hold
 * one visible attachment each). Nothing here knows what the bones mean.
 *
 * Every frame: reset deltas -> animation tracks write deltas -> look offsets ->
 * resolve local pose (setup + delta) -> world matrices -> IK -> physics.
 */

class Skeleton {
  constructor(data) {
    this.bones = [];
    this.boneIndex = new Map();
    for (const b of data.bones) {
      const parentIndex = b.parent == null ? -1 : this.boneIndex.get(b.parent);
      const bone = {
        name: b.name,
        parent: parentIndex,
        length: b.length ?? 0,
        setup: { x: b.x ?? 0, y: b.y ?? 0, rot: b.rotation ?? 0, sx: b.scaleX ?? 1, sy: b.scaleY ?? 1 },
        // animated deltas (rotation/translation add, scale multiplies)
        d: { r: 0, x: 0, y: 0, sx: 1, sy: 1 },
        // resolved local pose
        x: 0, y: 0, rot: 0, sx: 1, sy: 1,
        world: [1, 0, 0, 1, 0, 0],
      };
      this.boneIndex.set(b.name, this.bones.length);
      this.bones.push(bone);
    }

    this.slots = [];
    this.slotIndex = new Map();
    for (const s of data.slots) {
      this.slotIndex.set(s.name, this.slots.length);
      this.slots.push({
        name: s.name,
        bone: this.boneIndex.get(s.bone) ?? 0,
        setupAttachment: s.attachment ?? null,
        attachment: s.attachment ?? null,
        alpha: 1,
      });
    }
    this.setupOrder = this.slots.map((_, i) => i);
    this.order = this.setupOrder.slice();
    this.ikState = new Map(); // per-frame IK overrides from animation: name -> { mix, bend }
    this.resetDeltas();
    this.updateWorld();
    this.setupWorld = this.bones.map((b) => b.world.slice());
  }

  findBone(name) {
    const i = this.boneIndex.get(name);
    return i == null ? null : this.bones[i];
  }

  resetDeltas() {
    for (const b of this.bones) {
      b.d.r = 0; b.d.x = 0; b.d.y = 0; b.d.sx = 1; b.d.sy = 1;
    }
    for (const s of this.slots) {
      s.attachment = s.setupAttachment;
      s.alpha = 1;
    }
    this.order = this.setupOrder;
    this.ikState.clear();
  }

  /** setup + deltas -> local pose -> world matrices (bones are parent-first). */
  updateWorld() {
    for (const b of this.bones) {
      b.x = b.setup.x + b.d.x;
      b.y = b.setup.y + b.d.y;
      b.rot = b.setup.rot + b.d.r;
      b.sx = b.setup.sx * b.d.sx;
      b.sy = b.setup.sy * b.d.sy;
      this._world(b);
    }
  }

  /** Recompute world matrices only (local pose already resolved), e.g. after IK edits rot. */
  refreshWorld() {
    for (const b of this.bones) this._world(b);
  }

  _world(b) {
    const local = matLocal(b.x, b.y, b.rot, b.sx, b.sy);
    b.world = b.parent < 0 ? local : matMul(this.bones[b.parent].world, local);
  }
}

// ===== packages/rig/src/animation.js =====
/**
 * Keyframed animation clips and a multi-track player.
 *
 * Clip data (all times in seconds):
 *   { duration, loop?,
 *     bones:  { <bone>: { rotate: [[t, deg, ease?]...], translate: [[t, x, y, ease?]...], scale: [[t, sx, sy, ease?]...] } },
 *     slots:  { <slot>: { attachment: [[t, name|null]...], alpha: [[t, a, ease?]...] } },
 *     order:  [[t, [slot, slot, ...]]...],      // full back-to-front draw order
 *     ik:     { <constraint>: [[t, mix, bend]...] },  // mix eases, bend steps
 *     events: [[t, name]...] }
 * Bone values are deltas on the setup pose (rotation/translation add, scale
 * multiplies). `ease` shapes the segment from that key to the next one.
 */

const EASES = {
  linear: (t) => t,
  step: () => 0,
  smooth: (t) => t * t * (3 - 2 * t),
  in: (t) => t * t,
  out: (t) => 1 - (1 - t) * (1 - t),
};

function cubicBezier(x1, y1, x2, y2) {
  const bx = (t) => 3 * (1 - t) * (1 - t) * t * x1 + 3 * (1 - t) * t * t * x2 + t * t * t;
  const by = (t) => 3 * (1 - t) * (1 - t) * t * y1 + 3 * (1 - t) * t * t * y2 + t * t * t;
  return (x) => {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 18; i++) {
      const mid = (lo + hi) / 2;
      if (bx(mid) < x) lo = mid;
      else hi = mid;
    }
    return by((lo + hi) / 2);
  };
}

function easeFn(spec) {
  if (Array.isArray(spec)) return cubicBezier(spec[0], spec[1], spec[2], spec[3]);
  return EASES[spec] || EASES.linear;
}

const EASE_NAMES = Object.keys(EASES);

/** Compile a numeric channel: keys [[t, v1, (v2,) ease?]] -> { t[], v[][], ease[] } */
function compileChannel(keys, width) {
  return keys.map((k) => ({
    t: k[0],
    v: k.slice(1, 1 + width),
    ease: easeFn(k[1 + width] ?? 'linear'),
  }));
}

function sampleChannel(ch, time) {
  if (time <= ch[0].t) return ch[0].v;
  const last = ch[ch.length - 1];
  if (time >= last.t) return last.v;
  let i = 0;
  while (i < ch.length - 1 && ch[i + 1].t <= time) i++;
  const a = ch[i];
  const b = ch[i + 1];
  const u = a.ease(clamp((time - a.t) / (b.t - a.t || 1), 0, 1));
  return a.v.map((v, k) => lerp(v, b.v[k], u));
}

function sampleDiscrete(keys, time) {
  let val = keys[0][1];
  for (const k of keys) {
    if (k[0] <= time) val = k[1];
    else break;
  }
  return val;
}

class Animation {
  constructor(name, data, skeleton) {
    this.name = name;
    this.duration = data.duration ?? 1;
    this.loop = data.loop ?? true;
    this.bones = [];
    for (const [boneName, tl] of Object.entries(data.bones || {})) {
      const index = skeleton.boneIndex.get(boneName);
      if (index == null) continue;
      this.bones.push({
        index,
        rotate: tl.rotate?.length ? compileChannel(tl.rotate, 1) : null,
        translate: tl.translate?.length ? compileChannel(tl.translate, 2) : null,
        scale: tl.scale?.length ? compileChannel(tl.scale, 2) : null,
      });
    }
    this.slots = [];
    for (const [slotName, tl] of Object.entries(data.slots || {})) {
      const index = skeleton.slotIndex.get(slotName);
      if (index == null) continue;
      this.slots.push({
        index,
        attachment: tl.attachment?.length ? tl.attachment : null,
        alpha: tl.alpha?.length ? compileChannel(tl.alpha, 1) : null,
      });
    }
    this.ik = Object.entries(data.ik || {}).map(([name, keys]) => ({
      name,
      mix: compileChannel(keys.map((k) => [k[0], k[1], 'linear']), 1),
      bend: keys.map((k) => [k[0], k[2]]),
    }));
    this.order = (data.order || []).map(([t, names]) => [t, names.map((n) => skeleton.slotIndex.get(n)).filter((i) => i != null)]);
    this.events = (data.events || []).slice().sort((a, b) => a[0] - b[0]);
  }

  /** Sample into a pose: { bones: Map<idx,{r?,x?,y?,sx?,sy?}>, slots: Map<idx,{att?,alpha?}>, order? } */
  sample(time) {
    const bones = new Map();
    for (const tl of this.bones) {
      const p = {};
      if (tl.rotate) p.r = sampleChannel(tl.rotate, time)[0];
      if (tl.translate) { const v = sampleChannel(tl.translate, time); p.x = v[0]; p.y = v[1]; }
      if (tl.scale) { const v = sampleChannel(tl.scale, time); p.sx = v[0]; p.sy = v[1]; }
      bones.set(tl.index, p);
    }
    const slots = new Map();
    for (const tl of this.slots) {
      const p = {};
      if (tl.attachment) p.att = sampleDiscrete(tl.attachment, time);
      if (tl.alpha) p.alpha = sampleChannel(tl.alpha, time)[0];
      slots.set(tl.index, p);
    }
    const order = this.order.length ? sampleDiscrete(this.order, time) : null;
    const ik = new Map();
    for (const tl of this.ik) ik.set(tl.name, { mix: sampleChannel(tl.mix, time)[0], bend: sampleDiscrete(tl.bend, time) });
    return { bones, slots, order, ik };
  }
}

const NEUTRAL = { r: 0, x: 0, y: 0, sx: 1, sy: 1, alpha: 1 };

/** Cross-fade two sampled poses; channels missing on one side blend from/to neutral. */
function blendPoses(from, to, a) {
  const bones = new Map();
  const keys = new Set([...from.bones.keys(), ...to.bones.keys()]);
  for (const k of keys) {
    const p = from.bones.get(k) || {};
    const q = to.bones.get(k) || {};
    const o = {};
    for (const ch of ['r', 'x', 'y', 'sx', 'sy']) {
      if (ch in p || ch in q) o[ch] = lerp(p[ch] ?? NEUTRAL[ch], q[ch] ?? NEUTRAL[ch], a);
    }
    bones.set(k, o);
  }
  const slots = new Map();
  const skeys = new Set([...from.slots.keys(), ...to.slots.keys()]);
  for (const k of skeys) {
    const p = from.slots.get(k) || {};
    const q = to.slots.get(k) || {};
    const o = {};
    // discrete switch at the midpoint; a side that does not key the
    // attachment leaves it to lower tracks instead of forcing a value
    const side = a >= 0.5 ? q : p;
    if ('att' in side) o.att = side.att;
    if ('alpha' in p || 'alpha' in q) o.alpha = lerp(p.alpha ?? 1, q.alpha ?? 1, a);
    slots.set(k, o);
  }
  const ik = new Map(from.ik || []);
  for (const [k, q] of to.ik || []) {
    const p = ik.get(k);
    ik.set(k, p ? { mix: lerp(p.mix, q.mix, a), bend: a >= 0.5 ? q.bend : p.bend } : q);
  }
  return { bones, slots, order: a >= 0.5 ? (to.order || from.order) : (from.order || to.order), ik };
}

/**
 * Track player. Tracks apply in index order; a later track overrides only the
 * channels it keys. An additive track adds its deltas instead.
 */
class AnimationState {
  constructor(skeleton) {
    this.skeleton = skeleton;
    this.tracks = [];
    this.listener = null;
  }

  /**
   * @param {number} track
   * @param {Animation|null} anim
   * @param {{loop?: boolean, mix?: number, timeScale?: number, additive?: boolean, onComplete?: Function}} opts
   */
  set(track, anim, opts = {}) {
    const prev = this.tracks[track] || null;
    if (!anim) {
      this.tracks[track] = prev && prev.entry ? { entry: null, from: prev.entry, mixTime: 0, mix: opts.mix ?? 0.12, additive: prev.additive } : null;
      return null;
    }
    const entry = {
      anim,
      time: 0,
      timeScale: opts.timeScale ?? 1,
      loop: opts.loop ?? anim.loop,
      onComplete: opts.onComplete || null,
      completed: false,
    };
    const mix = opts.mix ?? 0.15;
    this.tracks[track] = {
      entry,
      from: prev && mix > 0 ? prev.entry : null,
      mixTime: 0,
      mix,
      additive: !!opts.additive,
    };
    return entry;
  }

  current(track) {
    return this.tracks[track]?.entry || null;
  }

  update(dt) {
    for (const tr of this.tracks) {
      if (!tr) continue;
      if (tr.from) {
        tr.mixTime += dt;
        tr.from.time += dt * tr.from.timeScale;
        if (tr.mixTime >= tr.mix) tr.from = null;
      }
      const e = tr.entry;
      if (!e) continue;
      const before = e.time;
      e.time += dt * e.timeScale;
      this._events(e, before, e.time);
      if (!e.loop && !e.completed && e.time >= e.anim.duration) {
        e.completed = true;
        if (e.onComplete) e.onComplete(e);
      }
    }
    this.tracks = this.tracks.map((tr) => (tr && !tr.entry && !tr.from ? null : tr));
  }

  _localTime(e) {
    const d = e.anim.duration || 1;
    return e.loop ? ((e.time % d) + d) % d : Math.min(e.time, d);
  }

  _events(e, from, to) {
    if (!this.listener || !e.anim.events.length) return;
    const d = e.anim.duration || 1;
    for (const [t, name] of e.anim.events) {
      if (e.loop) {
        const n0 = Math.floor((from - t) / d);
        const n1 = Math.floor((to - t) / d);
        if (n1 > n0) this.listener(name, e.anim.name);
      } else if (from < t && to >= t) {
        this.listener(name, e.anim.name);
      }
    }
  }

  _sampleTrack(tr) {
    const empty = { bones: new Map(), slots: new Map(), order: null, ik: new Map() };
    const cur = tr.entry ? tr.entry.anim.sample(this._localTime(tr.entry)) : empty;
    if (!tr.from) return cur;
    const prev = tr.from.anim.sample(this._localTime(tr.from));
    return blendPoses(prev, cur, Math.min(1, tr.mixTime / (tr.mix || 1)));
  }

  /** Write all tracks into the skeleton's deltas and slot state. */
  apply() {
    const sk = this.skeleton;
    for (const tr of this.tracks) {
      if (!tr) continue;
      const pose = this._sampleTrack(tr);
      for (const [i, p] of pose.bones) {
        const d = sk.bones[i].d;
        if (tr.additive) {
          if (p.r != null) d.r += p.r;
          if (p.x != null) d.x += p.x;
          if (p.y != null) d.y += p.y;
          if (p.sx != null) d.sx *= p.sx;
          if (p.sy != null) d.sy *= p.sy;
        } else {
          if (p.r != null) d.r = p.r;
          if (p.x != null) d.x = p.x;
          if (p.y != null) d.y = p.y;
          if (p.sx != null) d.sx = p.sx;
          if (p.sy != null) d.sy = p.sy;
        }
      }
      for (const [i, p] of pose.slots) {
        const s = sk.slots[i];
        if ('att' in p) s.attachment = p.att;
        if (p.alpha != null) s.alpha = tr.additive ? s.alpha * p.alpha : p.alpha;
      }
      if (pose.order && !tr.additive) sk.order = completeOrder(pose.order, sk.setupOrder);
      if (!tr.additive) for (const [k, v] of pose.ik || []) sk.ikState.set(k, v);
    }
  }
}

/** An order key may list only some slots; unlisted slots keep setup order after them. */
function completeOrder(listed, setup) {
  if (listed.length === setup.length) return listed;
  const seen = new Set(listed);
  return [...listed, ...setup.filter((i) => !seen.has(i))];
}

// ===== packages/rig/src/constraints.js =====
/**
 * Constraints solved after animation, in character space (before facing flip).
 *
 * IK:      { name, bones: [parent, child], target: <bone>, bend: 1|-1, mix: 0..1 }
 *          Rotates two bones so the child's tip reaches the target bone's origin.
 * Physics: { name, bones: [b0, b1, ...], gravity, damping, stiffness, inertia, wind, limit, ground }
 *          Secondary motion for ribbons, tails, ears. Each bone tip is a Verlet
 *          point simulated as if in the world: when the pet moves, the points
 *          stay behind (inertia) and air damping slows them, so the chain trails
 *          and swings by itself. `limit` caps how far a joint may bend away from
 *          its rest bend (degrees), like the bending stiffness of real material.
 *          Bones are only rotated toward their points —
 *          lengths never change, so nothing stretches. `stiffness` pulls back
 *          toward the animated shape.
 */

const tip = (b) => matApply(b.world, b.length, 0);
const origin = (b) => [b.world[4], b.world[5]];
const angleTo = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]) / RAD;

/** Rotate bone so that world point `from` (moved rigidly with it) points at angle `want` around its origin. */
function rotateToward(sk, b, fromPoint, wantDeg, mix = 1) {
  const o = origin(b);
  const have = angleTo(o, fromPoint);
  b.rot += wrapDeg(wantDeg - have) * mix;
  sk.refreshWorld();
}

class IkConstraint {
  constructor(data, sk) {
    this.name = data.name;
    this.parent = sk.findBone(data.bones[0]);
    this.child = sk.findBone(data.bones[1]);
    this.target = sk.findBone(data.target);
    this.bend = data.bend === -1 ? -1 : 1;
    this.mix = data.mix ?? 1;
  }

  apply(sk) {
    const { parent, child, target } = this;
    const over = sk.ikState?.get(this.name);
    const mix = over ? over.mix : this.mix;
    const bend = over ? (over.bend === -1 ? -1 : 1) : this.bend;
    if (!parent || !child || !target || mix <= 0) return;
    const P = origin(parent);
    const C = origin(child);
    const E = tip(child);
    const T = origin(target);
    const l1 = Math.hypot(C[0] - P[0], C[1] - P[1]);
    const l2 = Math.hypot(E[0] - C[0], E[1] - C[1]);
    if (l1 < 1e-6 || l2 < 1e-6) return;
    const dist = clamp(Math.hypot(T[0] - P[0], T[1] - P[1]), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
    const toT = angleTo(P, T);
    const cosA = clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1);
    const elbowDeg = toT - bend * (Math.acos(cosA) / RAD);
    rotateToward(sk, parent, C, elbowDeg, mix);
    const C2 = origin(child);
    const reach = [P[0] + Math.cos(toT * RAD) * dist, P[1] + Math.sin(toT * RAD) * dist];
    // child's own tip direction, measured in world space
    const E2 = tip(child);
    const have = angleTo(C2, E2);
    child.rot += wrapDeg(angleTo(C2, reach) - have) * mix;
    sk.refreshWorld();
  }
}

const STEP = 1 / 120;

class PhysicsConstraint {
  constructor(data, sk) {
    this.name = data.name;
    this.bones = data.bones.map((n) => sk.findBone(n)).filter(Boolean);
    this.gravity = data.gravity ?? 600;
    this.damping = data.damping ?? 0.9; // velocity kept per 1/60 s
    this.stiffness = data.stiffness ?? 8; // pull toward animated shape, per second
    this.inertia = data.inertia ?? 1; // 1 = points fully stay put in the world while the pet moves
    this.wind = data.wind ?? 0; // constant sideways force (character space)
    this.limit = (data.limit ?? 55) * RAD; // max bend away from the rest bend, per joint
    this.ground = data.ground ?? true;
    this.mix = data.mix ?? 1;
    this.pts = null;
    this.prev = null;
    this.acc = 0;
    this.shift = [0, 0];
  }

  reset() {
    this.pts = null;
  }

  /** Keep world positions continuous when the pet mirrors (x -> -x in character space). */
  mirror() {
    if (!this.pts) return;
    for (const p of this.pts) p[0] = -p[0];
    for (const p of this.prev) p[0] = -p[0];
  }

  /**
   * @param sk skeleton (world matrices are the animated pose)
   * @param dt seconds
   * @param env { dx, dy, ground } pet displacement this frame and the floor's y
   *            (character space, canvas units; ground null = no floor in reach)
   */
  apply(sk, dt, env) {
    const bones = this.bones;
    if (!bones.length || this.mix <= 0) return;
    const tips = bones.map(tip);
    if (!this.pts) {
      this.pts = tips.map((p) => p.slice());
      this.prev = tips.map((p) => p.slice());
    }
    // animated shape as angles: the root segment's absolute angle, then each
    // segment's bend relative to the previous one
    const anchor = origin(bones[0]);
    const animAng = bones.map((b, i) => angleTo(i === 0 ? anchor : tips[i - 1], tips[i]) * RAD);
    const rel = animAng.map((a, i) => (i === 0 ? a : a - animAng[i - 1]));
    const lens = bones.map((b) => b.length * Math.hypot(b.world[0], b.world[1]));
    this.acc = Math.min(this.acc + dt, 0.1);
    this.shift[0] -= (env.dx || 0) * this.inertia;
    this.shift[1] -= (env.dy || 0) * this.inertia;
    const steps = Math.floor(this.acc / STEP);
    const keep = Math.pow(this.damping, STEP * 60);
    const pull = 1 - Math.exp(-this.stiffness * STEP);
    for (let n = 0; n < steps; n++) {
      this.acc -= STEP;
      // spread the pet's displacement over the substeps: points keep their world position
      const sx = this.shift[0] / (steps - n);
      const sy = this.shift[1] / (steps - n);
      this.shift[0] -= sx;
      this.shift[1] -= sy;
      for (let i = 0; i < this.pts.length; i++) {
        const p = this.pts[i];
        const q = this.prev[i];
        p[0] += sx; p[1] += sy; q[0] += sx; q[1] += sy;
        const vx = (p[0] - q[0]) * keep;
        const vy = (p[1] - q[1]) * keep;
        q[0] = p[0];
        q[1] = p[1];
        p[0] += vx + this.wind * STEP * STEP;
        p[1] += vy + this.gravity * STEP * STEP;
      }
      // each segment springs back toward its rest bend relative to the
      // simulated segment before it: the root follows the body, the tip lags,
      // and motion travels down the chain like a whip
      let base = anchor;
      let baseAng = 0;
      for (let i = 0; i < this.pts.length; i++) {
        const want = i === 0 ? rel[0] : baseAng + rel[i];
        const tx = base[0] + Math.cos(want) * lens[i];
        const ty = base[1] + Math.sin(want) * lens[i];
        const p = this.pts[i];
        p[0] += (tx - p[0]) * pull;
        p[1] += (ty - p[1]) * pull;
        let a = Math.atan2(p[1] - base[1], p[0] - base[0]);
        if (i > 0) {
          let dev = a - want;
          dev = Math.atan2(Math.sin(dev), Math.cos(dev));
          if (Math.abs(dev) > this.limit) {
            a = want + Math.sign(dev) * this.limit;
            const r = Math.hypot(p[0] - base[0], p[1] - base[1]);
            p[0] = base[0] + Math.cos(a) * r;
            p[1] = base[1] + Math.sin(a) * r;
          }
        }
        baseAng = a;
        base = p;
      }
      this._lengths(bones, anchor, lens, env.ground);
    }
    // rotate bones toward the simulated tips, root first
    for (let i = 0; i < bones.length; i++) {
      const b = bones[i];
      rotateToward(sk, b, tip(b), angleTo(origin(b), this.pts[i]), this.mix);
    }
  }

  // Follow-the-leader: every segment keeps its bone length exactly.
  _lengths(bones, anchor, lens, ground) {
    for (let i = 0; i < bones.length; i++) {
      const a = i === 0 ? anchor : this.pts[i - 1];
      const p = this.pts[i];
      const len = lens[i];
      const dx = p[0] - a[0];
      const dy = p[1] - a[1];
      const d = Math.hypot(dx, dy) || 1e-6;
      p[0] = a[0] + (dx / d) * len;
      p[1] = a[1] + (dy / d) * len;
      if (this.ground && ground != null && p[1] > ground) p[1] = ground;
    }
  }
}

// ===== packages/rig/src/skin.js =====
/**
 * Skinned vector paths: an authored SVG path (absolute M/L/C/Q/Z only, drawn in
 * character space at the setup pose) whose points follow several bones with
 * blended weights. A ribbon, tail or limb drawn this way bends as one smooth
 * shape — no segment seams — while its outline stays exactly as authored.
 *
 * Weights: either explicit per point (`weights`: [[bone, w, bone, w, ...], ...]
 * in point order) or automatic from distance to each listed bone's segment.
 */

const ARITY = { M: 1, L: 1, Q: 2, C: 3, Z: 0 };

function parseSkinPath(d) {
  const tok = String(d).match(/[A-Za-z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) || [];
  const cmds = [];
  let i = 0;
  let cmd = null;
  while (i < tok.length) {
    if (/^[A-Za-z]$/.test(tok[i])) {
      cmd = tok[i++];
      if (!(cmd in ARITY)) throw new Error(`skinned path supports absolute M/L/Q/C/Z only, got "${cmd}"`);
      if (cmd === 'Z') {
        cmds.push({ c: 'Z', p: [] });
        continue;
      }
    }
    if (cmd == null) throw new Error('skinned path must start with a command');
    const p = [];
    for (let k = 0; k < ARITY[cmd]; k++) {
      p.push([+tok[i], +tok[i + 1]]);
      i += 2;
    }
    cmds.push({ c: cmd, p });
    if (cmd === 'M') cmd = 'L';
  }
  return cmds;
}

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

/**
 * @param d path string
 * @param boneNames bones this path may follow
 * @param sk skeleton (uses setupWorld)
 * @param weights optional explicit weights
 */
function bindSkinPath(d, boneNames, sk, weights = null) {
  const cmds = parseSkinPath(d);
  const idx = boneNames.map((n) => sk.boneIndex.get(n)).filter((i) => i != null);
  const inv = new Map(idx.map((i) => [i, matInvert(sk.setupWorld[i])]));
  const segs = idx.map((i) => {
    const m = sk.setupWorld[i];
    const len = sk.bones[i].length;
    return { i, a: [m[4], m[5]], b: matApply(m, len, 0) };
  });
  let n = 0;
  const bound = cmds.map(({ c, p }) => ({
    c,
    p: p.map(([x, y]) => {
      let infl;
      const w = weights && weights[n++];
      if (w) {
        infl = [];
        for (let k = 0; k < w.length; k += 2) {
          const bi = sk.boneIndex.get(w[k]);
          if (bi != null) infl.push([bi, w[k + 1]]);
        }
      } else {
        // two nearest bones, sharp falloff: rigid along a bone, blended at joints
        const ranked = segs
          .map((s) => ({ i: s.i, d: segDist(x, y, s.a[0], s.a[1], s.b[0], s.b[1]) }))
          .sort((u, v) => u.d - v.d)
          .slice(0, 2);
        const raw = ranked.map((r) => [r.i, 1 / Math.pow(r.d + 1.5, 4)]);
        infl = raw;
      }
      const sum = infl.reduce((s, v) => s + v[1], 0) || 1;
      return infl.map(([bi, wt]) => {
        const local = matApply(inv.get(bi) || matInvert(sk.setupWorld[bi]), x, y);
        return [bi, wt / sum, local[0], local[1]];
      });
    }),
  }));
  return bound;
}

const f = (v) => (Math.round(v * 100) / 100).toString();

function deformSkinPath(bound, sk) {
  let s = '';
  for (const { c, p } of bound) {
    s += c;
    for (const infl of p) {
      let x = 0;
      let y = 0;
      for (const [bi, w, lx, ly] of infl) {
        const q = matApply(sk.bones[bi].world, lx, ly);
        x += q[0] * w;
        y += q[1] * w;
      }
      s += f(x) + ' ' + f(y) + ' ';
    }
  }
  return s.trim();
}

// ===== packages/rig/src/renderer-svg.js =====
/**
 * SVG renderer for a Skeleton. Builds one <g> per slot holding every
 * attachment of that slot (only the active one is displayed), then per frame
 * writes bone world matrices, slot alpha, draw order and skinned path data.
 *
 * Pack art is plain SVG element data ({ tag, attrs, children? }); `$name`
 * attribute values resolve from the palette and `url(#id)` references are
 * scoped per instance so several pets can share a page.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
const ART_TAGS = new Set([
  'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'image',
  'linearGradient', 'radialGradient', 'stop', 'clipPath',
]);
let uidSeq = 0;

const fmt = (v) => (Math.round(v * 1000) / 1000).toString();

class SvgRigRenderer {
  mount(container, pack, sk) {
    this.destroy();
    this.uid = `pr${(uidSeq++).toString(36)}`;
    this.pack = pack;
    this.sk = sk;
    const c = pack.canvas;
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', `${-c.originX} ${-c.originY} ${c.width} ${c.height}`);
    svg.setAttribute('width', '100%');
    svg.setAttribute('height', '100%');
    svg.setAttribute('overflow', 'visible');
    svg.style.overflow = 'visible';
    svg.style.display = 'block';
    if (pack.defs?.length) {
      const defs = document.createElementNS(SVG_NS, 'defs');
      for (const d of pack.defs) this._build(d, defs);
      svg.appendChild(defs);
    }
    this.flipNode = document.createElementNS(SVG_NS, 'g');
    svg.appendChild(this.flipNode);

    this.slotNodes = [];
    for (const slot of sk.slots) {
      const g = document.createElementNS(SVG_NS, 'g');
      const atts = new Map();
      const defsForSlot = pack.attachments?.[slot.name] || {};
      for (const [name, att] of Object.entries(defsForSlot)) {
        const ag = document.createElementNS(SVG_NS, 'g');
        ag.setAttribute('display', 'none');
        const entry = { node: ag, skinned: [] };
        if (att.skin) {
          for (const part of att.parts || []) {
            const node = this._build({ tag: 'path', attrs: { ...part.attrs, d: '' } }, ag);
            entry.skinned.push({ node, bound: bindSkinPath(part.attrs.d, att.skin, sk, part.weights || null) });
          }
        } else {
          for (const part of att.parts || []) this._build(part, ag);
        }
        g.appendChild(ag);
        atts.set(name, entry);
      }
      this.slotNodes.push({ g, atts, skin: Object.values(defsForSlot).some((a) => a.skin), shown: undefined, alpha: -1 });
    }
    this._order = null;
    container.appendChild(svg);
    this.svg = svg;
  }

  _ref(v) {
    if (typeof v !== 'string') return v;
    if (v[0] === '$') {
      const p = this.pack.palette?.[v.slice(1)];
      return p != null ? p : v;
    }
    return v.replace(/url\(#([^)]+)\)/g, (_, id) => `url(#${this.uid}-${id})`);
  }

  _build(def, parent) {
    if (!def || !ART_TAGS.has(def.tag)) return null;
    const node = document.createElementNS(SVG_NS, def.tag);
    for (const [k, v] of Object.entries(def.attrs || {})) {
      if (k === 'id') node.setAttribute('id', `${this.uid}-${v}`);
      else if (k === 'href') node.setAttribute('href', v);
      else node.setAttribute(k, String(this._ref(v)));
    }
    for (const ch of def.children || []) this._build(ch, node);
    parent.appendChild(node);
    return node;
  }

  /** @param flip -1 mirrors the whole pet around its ground origin */
  render(flip = 1) {
    if (!this.svg) return;
    const sk = this.sk;
    this.flipNode.setAttribute('transform', flip < 0 ? 'scale(-1 1)' : '');
    if (this._order !== sk.order) {
      for (const i of sk.order) this.flipNode.appendChild(this.slotNodes[i].g);
      this._order = sk.order;
    }
    for (let i = 0; i < sk.slots.length; i++) {
      const slot = sk.slots[i];
      const sn = this.slotNodes[i];
      if (sn.shown !== slot.attachment) {
        if (sn.shown != null) sn.atts.get(sn.shown)?.node.setAttribute('display', 'none');
        sn.atts.get(slot.attachment)?.node.setAttribute('display', '');
        sn.shown = slot.attachment;
      }
      if (sn.alpha !== slot.alpha) {
        sn.g.setAttribute('opacity', fmt(slot.alpha));
        sn.alpha = slot.alpha;
      }
      const active = sn.atts.get(slot.attachment);
      if (!active) continue;
      if (active.skinned.length) {
        sn.g.removeAttribute('transform');
        for (const s of active.skinned) s.node.setAttribute('d', deformSkinPath(s.bound, sk));
      } else {
        const m = sk.bones[slot.bone].world;
        sn.g.setAttribute('transform', `matrix(${m.map(fmt).join(' ')})`);
      }
    }
  }

  destroy() {
    if (this.svg) this.svg.remove();
    this.svg = null;
  }
}

// ===== packages/rig/src/pet.js =====
/**
 * RigPet: the behaviour contract between the page runtime (walker + brain) and
 * any pet pack. The runtime says WHAT to do (an action name plus speed, facing,
 * gaze, motion); the pack decides HOW, by mapping actions to its own clips.
 *
 * Tracks (apply order): 0 expression · 1 blink · 2 action · 3 reaction (additive) · 4 turn
 */





/** Actions the page runtime may request, with the fallback used when a pack lacks one. */
const ACTION_FALLBACKS = {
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
const REQUIRED_ACTIONS = ['stand', 'fall', 'drag', 'sleep', 'cover_eyes'];
const CONTRACT_EXPRESSIONS = ['neutral', 'happy', 'sad', 'angry', 'surprised', 'sleepy', 'shy', 'dizzy', 'smug', 'thinking', 'content'];

// Apply order: expression, blink, then the action — so an action that keys face
// slots (e.g. an "o" mouth while falling) wins over the expression.
const T_FACE = 0;
const T_BLINK = 1;
const T_ACTION = 2;
const T_REACT = 3;
const T_TURN = 4;

class RigPet {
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

function createRigPet(container, pack, opts = {}) {
  const pet = new RigPet(container, pack, opts);
  if (opts.autoStart !== false) pet.start();
  return pet;
}


  const api = {
    createRigPet,
    RigPet,
    Skeleton,
    Animation,
    AnimationState,
    IkConstraint,
    PhysicsConstraint,
    SvgRigRenderer,
    parseSkinPath,
    bindSkinPath,
    deformSkinPath,
    easeFn,
    EASE_NAMES,
    ART_TAGS,
    ACTION_FALLBACKS,
    REQUIRED_ACTIONS,
    CONTRACT_EXPRESSIONS,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.PawgeRig = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
