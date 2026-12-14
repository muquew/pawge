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
import { clamp, lerp } from './math.js';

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

export function easeFn(spec) {
  if (Array.isArray(spec)) return cubicBezier(spec[0], spec[1], spec[2], spec[3]);
  return EASES[spec] || EASES.linear;
}

export const EASE_NAMES = Object.keys(EASES);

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

export class Animation {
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
export class AnimationState {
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
