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
import { RAD, clamp, matAngle, matApply, wrapDeg } from './math.js';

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

export class IkConstraint {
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

export class PhysicsConstraint {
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
