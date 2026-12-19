/**
 * Pixel Chameleon: procedural pixel art drawn at native asset resolution (one design unit = one asset pixel).
 *
 * Every frame is rasterised from a small parametric model: a deep, arched body with a dorsal crest, a helmet
 * casque, a big turret eye, two-bone legs with mitten feet and a spiral tail. Each part is filled with a
 * hue-shifted ramp built from the four palette tokens (lit green, base green, teal shade) and gets its own
 * selective outline, so overlapping parts stay readable at 64 px. pixel.ts packs the frames into a
 * PixelPackV1: body frames carry no pupils and no mouth line; pupils, lids, brows, blush and mouths are
 * overlays, so gaze, blinks and expressions combine at runtime and camouflage recolours everything at once.
 */

/** Frame canvas (asset pixels). The chameleon stands ~31 rows tall; pixelScale 2 gives the 64 px spec height. */
export const FRAME_W = 72;
export const FRAME_H = 72;
/** Design grid origin inside the frame */
const X0 = 10;
const Y0 = 36;
/** Foot anchor: the bottom edge of the planted feet, centred between front and hind feet */
export const ANCHOR = { x: 35, y: 69 } as const;

/** Palette indices (0 = transparent); order matches CHAMELEON_PIXEL_PALETTE in pixel.ts */
export const C = {
  outline: 1,
  hi: 2,
  lit: 3,
  base: 4,
  shade: 5,
  deep: 6,
  belly: 7,
  stripe: 8,
  band: 9,
  spot: 10,
  crest: 11,
  rim: 12,
  mouth: 13,
  tongue: 14,
  iris: 15,
  irisDark: 16,
  pupil: 17,
  glint: 18,
  blush: 19,
} as const;

type Pt = readonly [number, number];

/** Indexed raster (one byte per pixel) */
export class Raster {
  readonly px: Uint8Array;
  readonly w: number;
  readonly h: number;

  constructor(w: number = FRAME_W, h: number = FRAME_H) {
    this.w = w;
    this.h = h;
    this.px = new Uint8Array(w * h);
  }

  set(x: number, y: number, c: number): void {
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.px[y * this.w + x] = c;
  }

  get(x: number, y: number): number {
    return x >= 0 && y >= 0 && x < this.w && y < this.h ? (this.px[y * this.w + x] ?? 0) : 0;
  }

  blit(src: Raster, dx: number = 0, dy: number = 0): void {
    for (let y = 0; y < src.h; y++)
      for (let x = 0; x < src.w; x++) {
        const c = src.get(x, y);
        if (c !== 0) this.set(x + dx, y + dy, c);
      }
  }
}

// ———————————————————————————————————————————— geometry ————————————————————————————————————————————

/** 2D affine transform [a b c d e f]: x' = a x + c y + e, y' = b x + d y + f */
type Xf = readonly [number, number, number, number, number, number];
const ID: Xf = [1, 0, 0, 1, 0, 0];

function apply(m: Xf, p: Pt): Pt {
  return [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];
}

function mul(m: Xf, n: Xf): Xf {
  return [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
}

function invert(m: Xf): Xf {
  const det = m[0] * m[3] - m[1] * m[2] || 1;
  const a = m[3] / det;
  const b = -m[1] / det;
  const c = -m[2] / det;
  const d = m[0] / det;
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
}

function translate(x: number, y: number): Xf {
  return [1, 0, 0, 1, x, y];
}

/** Rotation by `ang` (radians, y down: positive turns clockwise on screen) around a pivot */
function rotateAbout(ang: number, p: Pt): Xf {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  return [c, s, -s, c, p[0] - c * p[0] + s * p[1], p[1] - s * p[0] - c * p[1]];
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Binary coverage mask over the frame */
class Mask {
  readonly bits = new Uint8Array(FRAME_W * FRAME_H);

  has(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < FRAME_W && y < FRAME_H && this.bits[y * FRAME_W + x] === 1;
  }

  put(x: number, y: number): void {
    if (x >= 0 && y >= 0 && x < FRAME_W && y < FRAME_H) this.bits[y * FRAME_W + x] = 1;
  }

  /** Ellipse given in design space under transform m */
  ell(m: Xf, cx: number, cy: number, rx: number, ry: number): this {
    const inv = invert(mul(translate(X0, Y0), m));
    const r = Math.max(rx, ry) * Math.max(Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3])) + 2;
    const c = apply(mul(translate(X0, Y0), m), [cx, cy]);
    for (let y = Math.floor(c[1] - r); y <= c[1] + r; y++)
      for (let x = Math.floor(c[0] - r); x <= c[0] + r; x++) {
        const p = apply(inv, [x + 0.5, y + 0.5]);
        if (((p[0] - cx) / rx) ** 2 + ((p[1] - cy) / ry) ** 2 <= 1) this.put(x, y);
      }
    return this;
  }

  /** Polygon given in design space under transform m (even-odd scanline fill at pixel centres) */
  poly(m: Xf, pts: ReadonlyArray<Pt>): this {
    const q = pts.map((p) => apply(mul(translate(X0, Y0), m), p));
    let y0 = Infinity;
    let y1 = -Infinity;
    for (const p of q) {
      y0 = Math.min(y0, p[1]);
      y1 = Math.max(y1, p[1]);
    }
    for (let y = Math.floor(y0); y <= y1; y++) {
      const py = y + 0.5;
      const xs: number[] = [];
      for (let i = 0; i < q.length; i++) {
        const a = q[i] ?? [0, 0];
        const b = q[(i + 1) % q.length] ?? [0, 0];
        if (a[1] > py !== b[1] > py) xs.push(a[0] + ((py - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
      }
      xs.sort((u, v) => u - v);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.ceil((xs[k] ?? 0) - 0.5); x + 0.5 <= (xs[k + 1] ?? 0); x++) this.put(x, y);
    }
    return this;
  }

  /** Tapered tube along a polyline (radius r0 at the start → r1 at the end), design space under m */
  tube(m: Xf, pts: ReadonlyArray<Pt>, r0: number, r1: number): this {
    const q = pts.map((p) => apply(mul(translate(X0, Y0), m), p));
    let total = 0;
    for (let i = 1; i < q.length; i++) total += Math.hypot((q[i]?.[0] ?? 0) - (q[i - 1]?.[0] ?? 0), (q[i]?.[1] ?? 0) - (q[i - 1]?.[1] ?? 0));
    let acc = 0;
    for (let i = 1; i < q.length; i++) {
      const a = q[i - 1] ?? [0, 0];
      const b = q[i] ?? [0, 0];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(2, Math.ceil(l * 4));
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        const x = lerp(a[0], b[0], t);
        const y = lerp(a[1], b[1], t);
        const r = lerp(r0, r1, total > 0 ? (acc + l * t) / total : 0);
        for (let yy = Math.floor(y - r - 1); yy <= y + r + 1; yy++) for (let xx = Math.floor(x - r - 1); xx <= x + r + 1; xx++) if ((xx + 0.5 - x) ** 2 + (yy + 0.5 - y) ** 2 <= r * r) this.put(xx, yy);
      }
      acc += l;
    }
    return this;
  }

  union(o: Mask): this {
    for (let i = 0; i < this.bits.length; i++) if (o.bits[i] === 1) this.bits[i] = 1;
    return this;
  }

  minus(o: Mask): this {
    for (let i = 0; i < this.bits.length; i++) if (o.bits[i] === 1) this.bits[i] = 0;
    return this;
  }

  /** Topmost / bottommost covered row in a column (or null) */
  top(x: number): number | null {
    for (let y = 0; y < FRAME_H; y++) if (this.has(x, y)) return y;
    return null;
  }

  bottom(x: number): number | null {
    for (let y = FRAME_H - 1; y >= 0; y--) if (this.has(x, y)) return y;
    return null;
  }
}

/** Frame coordinates of a design point under m (rounded down to the pixel that contains it) */
function framePx(m: Xf, p: Pt): Pt {
  const q = apply(mul(translate(X0, Y0), m), p);
  return [Math.floor(q[0]), Math.floor(q[1])];
}

// ———————————————————————————————————————————— painting ————————————————————————————————————————————

/** Per-pixel colours for one part, painted after its outline */
type Paint = Map<number, number>;

/**
 * Column shading: the top `rim` pixels of every run are lit, the bottom `low` are shaded, the rest base.
 * Runs are measured inside the mask, so a coil of the tail or a raised limb gets its own lit top edge.
 */
function shadeColumns(m: Mask, lit: number, base: number, shade: number, rim = 1, low = 1): Paint {
  const out: Paint = new Map();
  for (let x = 0; x < FRAME_W; x++) {
    let y = 0;
    while (y < FRAME_H) {
      if (!m.has(x, y)) {
        y++;
        continue;
      }
      let e = y;
      while (m.has(x, e + 1)) e++;
      for (let yy = y; yy <= e; yy++) out.set(yy * FRAME_W + x, yy - y < rim ? lit : e - yy < low ? shade : base);
      y = e + 1;
    }
  }
  return out;
}

/**
 * Selective outline: every empty pixel 4-adjacent to the part becomes outline; a pixel that only touches the
 * part from below (a lit top edge with open sky on both sides) gets the softer rim colour instead.
 */
function paintOutline(r: Raster, m: Mask, color: number = C.outline, rim: number = C.rim): void {
  for (let y = 0; y < FRAME_H; y++)
    for (let x = 0; x < FRAME_W; x++) {
      if (m.has(x, y)) continue;
      const below = m.has(x, y + 1);
      const any = below || m.has(x, y - 1) || m.has(x - 1, y) || m.has(x + 1, y);
      if (!any) continue;
      const onlyBelow = below && !m.has(x, y - 1) && !m.has(x - 1, y) && !m.has(x + 1, y) && m.has(x - 1, y + 1) && m.has(x + 1, y + 1);
      r.set(x, y, onlyBelow ? rim : color);
    }
}

function paint(r: Raster, p: Paint): void {
  for (const [i, c] of p) r.set(i % FRAME_W, Math.floor(i / FRAME_W), c);
}

/** A part: outline first (so it overwrites what lies behind), then its fill */
function part(r: Raster, m: Mask, fill: Paint, outline: number = C.outline): void {
  paintOutline(r, m, outline);
  paint(r, fill);
}

// ———————————————————————————————————————————— the model ————————————————————————————————————————————

export type MouthShape = 'neutral' | 'smile' | 'sad' | 'wavy' | 'o' | 'flat' | 'smug' | 'yawn' | 'blep' | 'open' | 'wide' | 'shot' | 'hold';
export type ArmMode = 'stretch' | 'scratch' | 'wave' | 'cover' | 'up' | 'reach';
export type EyeStyle = 'none' | 'happy' | 'focused' | 'angry' | 'sad' | 'dizzy';

/** One body frame's pose parameters (defaults: standing idle) */
export interface BodyPose {
  /** Animation time in ms (tail and idle-foot drift) */
  readonly t: number;
  /** Body vertical offset (asset px, + = down) */
  readonly bob: number;
  /** Side-to-side rock (−1 … 1): tilts the body and nudges the head */
  readonly rock: number;
  readonly sit: number;
  readonly sleep: number;
  readonly startle: number;
  readonly air: number;
  readonly landK: number;
  readonly puff: number;
  readonly gulp: number;
  /** Head dips to aim the tongue (0 … 1.2) */
  readonly aimDip: number;
  readonly headX: number;
  readonly headY: number;
  /** 0 = tail swung out loose, 1 = tight spiral */
  readonly tailCurl: number;
  readonly tailSway: number;
  /** Gait phase 0 … 1 and how much of the gait applies */
  readonly gait: number;
  readonly gaitBlend: number;
  readonly climb: boolean;
  readonly dangle: boolean;
  readonly hang: boolean;
  readonly armUp: boolean;
  readonly armK: number;
  readonly armMode: ArmMode;
  readonly armPhase: number;
  /** Near front foot raised (stomp wind-up) */
  readonly stomp: number;
  /** 1 = camouflage blotches instead of bands */
  readonly pattern: number;
  /** Pressed flat against the surface (camouflage freeze): longer, lower, head forward */
  readonly crouch: number;
  /** Dorsal and throat crests raised */
  readonly flash: boolean;
  /** Mouth baked into the body frame (open mouth, tongue shot, holding something); null = expression overlay */
  readonly mouth: MouthShape | null;
  /** Eyes baked into the body frame (covered or upside down); null = pupils are overlays */
  readonly bakeEyes: { readonly lid: number; readonly lookA: Pt; readonly lookB: Pt } | null;
}

export const IDLE_POSE: BodyPose = {
  t: 0,
  bob: 0,
  rock: 0,
  sit: 0,
  sleep: 0,
  startle: 0,
  air: 0,
  landK: 0,
  puff: 0,
  gulp: 0,
  aimDip: 0,
  headX: 0,
  headY: 0,
  tailCurl: 0.75,
  tailSway: 0,
  gait: 0,
  gaitBlend: 0,
  climb: false,
  dangle: false,
  hang: false,
  armUp: false,
  armK: 1,
  armMode: 'stretch',
  armPhase: 0,
  stomp: 0,
  pattern: 0,
  crouch: 0,
  flash: false,
  mouth: null,
  bakeEyes: null,
};

// Design-space landmarks (standing idle). The chameleon faces right; ground is y = 32.
const SHOULDER: Pt = [31.4, 20.8];
const SHOULDER_FAR: Pt = [29.8, 20.6];
const HIP: Pt = [18.0, 21.0];
const HIP_FAR: Pt = [19.4, 20.8];
const FOOT_FRONT: Pt = [33.6, 30.9];
const FOOT_HIND: Pt = [16.6, 30.9];
/** Far feet sit just inside the near ones */
const FAR_SHIFT = 2.2;
const NECK: Pt = [33.4, 16.2];
const BODY_PIVOT: Pt = [30.0, 21.0];
const TAIL_BASE: Pt = [15.4, 19.4];
/** Near (big) eye: turret centre and radius; the iris sits a little forward in the turret */
const EYE_A: Pt = [40.2, 10.6];
const EYE_R = 4.1;
const IRIS_DX = 0.4;
/** Far eye (hidden behind the head in profile; it only exists for gaze bookkeeping) */
const EYE_B: Pt = [44.6, 9.0];
/** Snout tip where the mouth line starts (the tongue leaves from here) */
const MOUTH_TIP: Pt = [49.8, 13.8];

/** Mouth tip in frame pixels for the standing pose (tongue.ts roots the tongue here) */
export const MOUTH: Pt = [MOUTH_TIP[0] + X0 + 0.5, MOUTH_TIP[1] + Y0 + 0.5];

const STRIDE = 6.4;
const DUTY = 0.62;
const REACH = (STRIDE * DUTY) / 2;

function gaitStep(u0: number): { readonly rel: number; readonly lift: number; readonly planted: boolean } {
  const u = ((u0 % 1) + 1) % 1;
  if (u < DUTY) return { rel: REACH * (1 - (2 * u) / DUTY), lift: 0, planted: true };
  const v = (u - DUTY) / (1 - DUTY);
  const e = v * v * (3 - 2 * v);
  return { rel: -REACH + 2 * REACH * e, lift: Math.sin(Math.PI * v) * 2.2, planted: false };
}

interface Frame {
  /** Body space → design space */
  readonly body: Xf;
  /** Head space → design space */
  readonly head: Xf;
}

/** Rearing up (cheer) pivots on the hind hip, just above the ground */
const REAR_PIVOT: Pt = [17.5, 27.5];
const REAR_TILT = 0.46;
const GROUND_Y = 32;

/** Rearing amount for a pose (0 … 1) */
const rearOf = (P: BodyPose): number => (P.armUp && P.armMode === 'up' ? P.armK : 0);

/** Scale about the ground line (x about the body's middle): squashing a sleeping or crouching body */
function squash(sx: number, sy: number): Xf {
  return [sx, 0, 0, sy, 24 * (1 - sx), GROUND_Y * (1 - sy)];
}

function frameOf(P: BodyPose): Frame {
  const drop = P.bob + P.sit * 1.2 + P.sleep * 2.2 + P.landK * 1.6 - P.startle * 1.3 - P.air * 0.6 + P.crouch * 1.4;
  const rear = rearOf(P);
  const tilt = -P.sit * 0.14 + P.rock * 0.035 - P.sleep * 0.02 - (P.dangle ? 0.16 : 0);
  const body = mul(translate(0, drop), mul(rotateAbout(-rear * REAR_TILT, REAR_PIVOT), mul(squash(1 + P.crouch * 0.07, 1 - P.sleep * 0.16 - P.crouch * 0.14), rotateAbout(tilt, BODY_PIVOT))));
  const lean = P.rock * 0.5;
  // A rearing chameleon keeps its head nearly level (it looks up, it does not tip over backwards)
  const headRot = P.aimDip * 0.13 + P.sleep * 0.34 - P.startle * 0.08 + P.headY * 0.03 + rear * REAR_TILT * 0.7 + P.crouch * 0.12;
  const head = mul(body, mul(translate(P.headX + lean + P.crouch * 1.6 - P.sleep * 0.8, P.headY + P.sleep * 1.8), rotateAbout(headRot, NECK)));
  return { body, head };
}

/** Eye and mouth landmarks for a pose, in frame pixels (overlays are offset by the difference to idle) */
export interface HeadPoints {
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
  readonly mx: number;
  readonly my: number;
}

export function headPoints(P: BodyPose): HeadPoints {
  const f = frameOf(P);
  const a = framePx(f.head, [EYE_A[0] + IRIS_DX, EYE_A[1]]);
  const b = framePx(f.head, EYE_B);
  const m = framePx(f.head, MOUTH_TIP);
  return { ax: a[0], ay: a[1], bx: b[0], by: b[1], mx: m[0], my: m[1] };
}

/** Overlay offset (asset px) of the face for a pose, relative to idle */
export function faceOffset(P: BodyPose): Pt {
  const a = headPoints(P);
  const b = headPoints(IDLE_POSE);
  return [a.ax - b.ax, a.ay - b.ay];
}

/** Two-bone IK: elbow for a limb from root to target; `bend` picks the side (+1 = elbow toward +x) */
function ik(root: Pt, target: Pt, l1: number, l2: number, bend: number): { readonly elbow: Pt; readonly end: Pt } {
  let dx = target[0] - root[0];
  let dy = target[1] - root[1];
  let d = Math.hypot(dx, dy) || 0.001;
  const max = l1 + l2 - 0.05;
  const min = Math.abs(l1 - l2) + 0.3;
  if (d > max) {
    dx *= max / d;
    dy *= max / d;
    d = max;
  } else if (d < min) {
    dx *= min / d;
    dy *= min / d;
    d = min;
  }
  const a = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
  const base = Math.atan2(dy, dx);
  const e1: Pt = [root[0] + Math.cos(base + a) * l1, root[1] + Math.sin(base + a) * l1];
  const e2: Pt = [root[0] + Math.cos(base - a) * l1, root[1] + Math.sin(base - a) * l1];
  const elbow = (e1[0] - e2[0]) * bend >= 0 ? e1 : e2;
  return { elbow, end: [root[0] + dx, root[1] + dy] };
}

interface LegPlan {
  readonly root: Pt;
  readonly elbow: Pt;
  readonly wrist: Pt;
  readonly foot: Pt;
  readonly front: boolean;
  readonly lifted: boolean;
}

/** Where a leg's foot goes this frame (design space) and the resulting joint chain */
function planLeg(P: BodyPose, f: Frame, front: boolean, far: boolean, phase: number): LegPlan {
  const root = apply(f.body, front ? (far ? SHOULDER_FAR : SHOULDER) : far ? HIP_FAR : HIP);
  const rest: Pt = front ? [FOOT_FRONT[0] - (far ? FAR_SHIFT : 0), FOOT_FRONT[1]] : [FOOT_HIND[0] + (far ? FAR_SHIFT : 0), FOOT_HIND[1]];
  const dir = front ? 1 : -1;
  let fx = rest[0];
  let fy = rest[1];
  let lifted = false;
  // Gait (diagonal pairs) blended over the idle stance
  if (P.gaitBlend > 0) {
    const s = gaitStep(P.gait + phase);
    fx += s.rel * P.gaitBlend * (P.climb ? 0.85 : 1);
    fy -= s.lift * P.gaitBlend;
    lifted = !s.planted && P.gaitBlend > 0.3;
  }
  if (P.climb) fx += far ? -1.2 : 1.2;
  // Sitting tucks the hind feet forward; sleeping folds every foot under the belly
  if (!front) fx += P.sit * 1.6;
  fx -= dir * P.sleep * 1.6;
  fy -= P.sleep * 0.4;
  // Landing splays the feet; startle braces them
  fx += dir * (P.landK * 1.4 + P.startle * 0.8);
  // Airborne, dragged or hanging: feet are placed relative to the body and dangle
  const loose = P.air > 0 || P.dangle || P.hang;
  if (loose) {
    const k = P.dangle || P.hang ? 1 : P.air;
    const sway = P.dangle || P.hang ? Math.sin(P.t / (P.hang ? 340 : 300) + phase * 6.28) * 1.6 : 0;
    const hang: Pt = [root[0] + dir * (P.dangle || P.hang ? 0.6 : 2.6) + sway, root[1] + (P.dangle || P.hang ? 9.6 : 8.2)];
    fx = lerp(fx, hang[0], k);
    fy = lerp(fy, hang[1], k);
    lifted = true;
  }
  // Rearing: the front feet leave the ground and tuck under the chest
  const rear = rearOf(P);
  if (front && rear > 0) {
    const tuck = apply(f.body, [35.4, 24.4]);
    fx = lerp(fx, tuck[0], rear);
    fy = lerp(fy, tuck[1], rear);
    lifted = true;
  }
  // Crouching spreads the feet wide, like a lizard pressed to a wall
  fx += dir * P.crouch * 1.8;
  // Stomp wind-up lifts the near front foot
  if (front && !far && P.stomp > 0) {
    fx += P.stomp * 1.2;
    fy -= P.stomp * 5.5;
    lifted = true;
  }
  const foot: Pt = [fx, fy];
  const wristOff: Pt = [dir * 0.8, 1.3];
  const target: Pt = [foot[0] - wristOff[0], foot[1] - wristOff[1]];
  const chain = front ? ik(root, target, 4.9, 5.3, -1) : ik(root, target, 5.1, 5.3, 1);
  return { root, elbow: chain.elbow, wrist: chain.end, foot: [chain.end[0] + wristOff[0], chain.end[1] + wristOff[1]], front, lifted };
}

/** Raised near front leg (wave, cover eyes, stretch …): target in head or body space */
function planArm(P: BodyPose, f: Frame, h: HeadPoints): LegPlan {
  const root = apply(f.body, SHOULDER);
  const rest: Pt = [FOOT_FRONT[0] - 0.8, FOOT_FRONT[1] - 1.3];
  const wave = Math.sin(P.armPhase * Math.PI * 2);
  let target: Pt;
  // Chameleon legs are short: a raised paw lives in front of the chest, under the chin, where it reads
  // against open space instead of the head
  switch (P.armMode) {
    case 'scratch':
      target = apply(f.head, [40.2 + wave * 0.8, 19.2 + Math.cos(P.armPhase * Math.PI * 2) * 0.6]);
      break;
    case 'stretch':
      target = apply(f.body, [41.0, 28.6]);
      break;
    case 'wave':
      target = apply(f.body, [41.6 + wave * 1.2, 20.6 - Math.abs(Math.cos(P.armPhase * Math.PI * 2)) * 1.6]);
      break;
    case 'cover':
      target = [h.ax - X0 - 0.6, h.ay - Y0 + 0.8];
      break;
    case 'up':
      target = apply(f.body, [41.4, 17.4]);
      break;
    case 'reach':
      target = apply(f.body, [42.6, 22.4]);
      break;
  }
  const t: Pt = [lerp(rest[0], target[0], P.armK), lerp(rest[1], target[1], P.armK)];
  const chain = ik(root, t, 5.6, 6.0, -1);
  return { root, elbow: chain.elbow, wrist: chain.end, foot: [chain.end[0] + 0.7, chain.end[1] + 0.2], front: true, lifted: true };
}

function legMask(l: LegPlan, near: boolean, arm = false): Mask {
  const m = new Mask();
  m.tube(ID, [l.root, l.elbow, l.wrist], near ? 0.95 : 0.85, near ? 0.78 : 0.7);
  // Mitten foot: a flat pad on the ground, a curled fist in the air
  const dir = l.front ? 1 : -1;
  if (arm) m.ell(ID, l.foot[0], l.foot[1], 1.4, 1.2);
  else if (l.lifted) m.ell(ID, l.foot[0] - dir * 0.3, l.foot[1] - 0.2, 1.5, 1.0);
  else m.ell(ID, l.foot[0], l.foot[1], near ? 2.1 : 1.9, 0.95);
  return m;
}

/** Tail centreline (body space): a short root arc into a spiral that tightens with tailCurl */
function tailPoints(P: BodyPose): Pt[] {
  const c = clamp(P.tailCurl, 0, 1);
  const r0 = 3.6 + (1 - c) * 2.6;
  const drift = Math.sin(P.t / 780) * 0.35;
  const cx = 9.2 - (0.75 - c) * 2.8 + P.tailSway * 0.45 + drift;
  const cy = 32.8 - r0 + P.sleep * -0.6;
  const a0 = -2.59 + (0.75 - c) * 0.5;
  const sweep = Math.PI * 2 * (0.4 + 0.56 * c);
  const start: Pt = [cx + Math.cos(a0) * r0, cy + Math.sin(a0) * r0];
  const ctrl: Pt = [lerp(TAIL_BASE[0], start[0], 0.55) + 1.2, lerp(TAIL_BASE[1], start[1], 0.2) + 0.2];
  const pts: Pt[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const u = 1 - t;
    pts.push([u * u * TAIL_BASE[0] + 2 * u * t * ctrl[0] + t * t * start[0], u * u * TAIL_BASE[1] + 2 * u * t * ctrl[1] + t * t * start[1]]);
  }
  for (let i = 1; i <= 22; i++) {
    const k = i / 22;
    const a = a0 - k * sweep;
    const rr = r0 * (1 - 0.8 * k);
    pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
  }
  return pts;
}

/** Body, neck, head and casque as one mass (head parts under the head transform) */
function massMask(P: BodyPose, f: Frame): { readonly mass: Mask; readonly head: Mask } {
  const puff = P.puff;
  const m = new Mask();
  m.ell(f.body, 23.6, 16.4 + puff * 0.2, 8.6 + puff * 0.5, 6.6 + puff * 0.9);
  m.ell(f.body, 17.2, 18.6, 4.0, 3.6);
  m.ell(f.body, 30.4, 15.6, 4.6, 6.0 + puff * 0.6);
  const head = new Mask();
  head.ell(f.head, 38.2, 13.2, 7.6, 6.8);
  head.poly(f.head, [[39, 7.0], [46.2, 9.4], [50.8, 12.4], [50.8, 15.0], [46.4, 17.8], [38.4, 19.6]]);
  head.ell(f.head, 39.2, 16.8 + P.gulp * 0.4, 7.0, 4.0 + P.gulp * 0.9);
  // Helmet casque, swept up and back
  head.poly(f.head, [[30.6, 11.4], [31.4, 6.8], [33.4, 3.6], [36.2, 2.2], [38.8, 3.0], [41.4, 6.2], [36, 9.6]]);
  m.union(head);
  return { mass: m, head };
}

/** Fill of the body mass: column ramp, belly, lateral stripe and bands (or camouflage blotches) */
function massPaint(P: BodyPose, f: Frame, mass: Mask): Paint {
  const fill = shadeColumns(mass, C.lit, C.base, C.shade, 1, 2);
  const inv = invert(mul(translate(X0, Y0), f.body));
  const invHead = invert(mul(translate(X0, Y0), f.head));
  for (const [i] of fill) {
    const x = i % FRAME_W;
    const y = Math.floor(i / FRAME_W);
    const below = mass.bottom(x);
    const b = below === null ? 99 : below - y;
    const d = apply(inv, [x + 0.5, y + 0.5]);
    const dh = apply(invHead, [x + 0.5, y + 0.5]);
    // Belly and jaw: pale underside with an accent seam
    if (b <= 1 && d[0] >= 13.5 && d[0] < 32.5) fill.set(i, b === 1 ? C.belly : C.stripe);
    else if (b <= 1 && dh[0] >= 32.5) fill.set(i, C.belly);
    // Lateral stripe, a soft wave along the flank
    else if (d[0] >= 14.5 && d[0] < 32.5 && Math.abs(d[1] - (18.4 + 0.8 * Math.sin((d[0] - 15) / 2.4))) < 0.5) fill.set(i, C.stripe);
    else if (fill.get(i) === C.base) {
      if (P.pattern > 0.5) {
        // Camouflage: bands break into blotches
        const blot = [
          [19.5, 13.2, 2.4, 1.8],
          [26.2, 12.4, 2.6, 2.0],
          [23.2, 16.8, 1.6, 1.3],
          [29.8, 17.6, 1.5, 1.2],
          [36.4, 6.4, 1.6, 1.4],
        ] as const;
        if (blot.some(([bx, by, rx, ry]) => ((d[0] - bx) / rx) ** 2 + ((d[1] - by) / ry) ** 2 <= 1)) fill.set(i, C.spot);
      } else {
        // Three slanted bands across the flank
        for (const bx of [19.4, 24.4, 29.2]) if (d[1] > 10.2 && d[1] < 17.4 && Math.abs(d[0] - (bx + (d[1] - 11) * 0.22)) < 1.0) fill.set(i, C.band);
      }
    }
  }
  return fill;
}

function eyeDome(r: Raster, f: Frame, center: Pt, rad: number, far: boolean): Mask {
  const m = new Mask().ell(f.head, center[0], center[1], rad, rad);
  const fill: Paint = new Map();
  const c = apply(mul(translate(X0, Y0), f.head), center);
  for (let i = 0; i < m.bits.length; i++) {
    if (m.bits[i] !== 1) continue;
    const x = i % FRAME_W;
    const y = Math.floor(i / FRAME_W);
    const dx = x + 0.5 - c[0];
    const dy = y + 0.5 - c[1];
    const d = Math.hypot(dx, dy);
    const ang = Math.atan2(dy, dx);
    let col: number = far ? C.shade : C.base;
    if (d > rad - 1.5 && ang > -2.7 && ang < -0.4) col = far ? C.base : C.lit;
    else if (d > rad - 1.4 && ang > 0.4 && ang < 2.7) col = far ? C.deep : C.shade;
    fill.set(i, col);
  }
  part(r, m, fill);
  return m;
}

/** Body frame: everything except pupils, lids and the mouth line (unless the pose bakes them in) */
export function drawBody(r: Raster, P: BodyPose): void {
  const f = frameOf(P);
  const h = headPoints(P);

  // —— far legs (behind everything) ——
  const farFront = P.armUp ? planLeg({ ...P, armUp: false }, f, true, true, 0.5) : planLeg(P, f, true, true, 0.5);
  const farHind = planLeg(P, f, false, true, 0);
  for (const l of [farFront, farHind]) {
    const m = legMask(l, false);
    part(r, m, shadeColumns(m, C.shade, C.deep, C.deep, 1, 0));
  }

  // —— tail ——
  {
    const rear = rearOf(P);
    const tailXf = rear > 0 ? mul(f.body, rotateAbout(rear * REAR_TILT * 0.85, TAIL_BASE)) : f.body;
    const m = new Mask().tube(tailXf, tailPoints(P), 2.5, 1.0);
    const fill = shadeColumns(m, C.lit, C.base, C.shade, 1, 1);
    part(r, m, fill);
  }

  // —— body, head and casque ——
  const { mass } = massMask(P, f);
  part(r, mass, massPaint(P, f, mass));

  // Dorsal crest: a row of small teeth along the spine (taller when flashing or startled)
  const crestH = P.flash || P.startle > 0.5 ? 2 : 1;
  for (let x = 16; x <= 31; x += 2) {
    const q = framePx(f.body, [x, 10]);
    const top = mass.top(q[0]);
    if (top === null) continue;
    for (let k = 1; k < crestH; k++) r.set(q[0], top - 1 - k, C.crest);
    r.set(q[0], top - 1 - crestH, C.outline);
  }

  // Throat crest: serrated beard under the jaw (fans out with puff or flash)
  const fan = P.flash ? 2 : P.puff > 0.4 ? 2 : 1;
  for (let x = 35; x <= 42; x += 2) {
    const q = framePx(f.head, [x, 18]);
    const bot = mass.bottom(q[0]);
    if (bot === null) continue;
    for (let k = 1; k < fan; k++) r.set(q[0], bot + 1 + k, C.crest);
    r.set(q[0], bot + 1 + fan, C.outline);
  }

  // Nostril and the casque's leading ridge
  {
    const n = framePx(f.head, [47.2, 11.6]);
    r.set(n[0], n[1], C.shade);
    for (let i = 0; i <= 4; i++) {
      const q = framePx(f.head, [36.6 + i * 0.95, 3.6 + i * 0.75]);
      if (r.get(q[0], q[1] + 1) !== C.outline) r.set(q[0], q[1] + 1, C.hi);
    }
  }

  // —— near legs ——
  const nearHind = planLeg(P, f, false, false, 0.5);
  const nearFront = P.armUp ? null : planLeg(P, f, true, false, 0);
  for (const l of nearFront ? [nearHind, nearFront] : [nearHind]) {
    const m = legMask(l, true);
    part(r, m, shadeColumns(m, C.lit, C.base, C.shade, 1, 1));
    toes(r, l);
  }

  // —— near eye turret ——
  eyeDome(r, f, EYE_A, EYE_R, false);

  if (P.mouth) mouth(r, h.mx, h.my, P.mouth);
  if (P.bakeEyes) {
    pupil(r, 'far', h, P.bakeEyes.lid, 1, 'none', P.bakeEyes.lookB);
    pupil(r, 'near', h, P.bakeEyes.lid, 1, 'none', P.bakeEyes.lookA);
  }

  // —— raised arm (over the face) ——
  if (P.armUp) {
    const l = planArm(P, f, h);
    const m = legMask(l, true, true);
    part(r, m, shadeColumns(m, C.lit, C.base, C.shade, 1, 1));
  }
}

/** Split the planted mitten into two toe bundles with a one-pixel notch */
function toes(r: Raster, l: LegPlan): void {
  if (l.lifted) return;
  const q = framePx(ID, [l.foot[0], l.foot[1]]);
  if (r.get(q[0], q[1] + 1) === C.outline || r.get(q[0], q[1] + 1) === C.rim) r.set(q[0], q[1], C.shade);
}

// ———————————————————————————————————————————— face overlays ————————————————————————————————————————————

/**
 * Pupil overlay for one eye at its idle place (the puppet shifts it by gaze). The aperture is an amber iris
 * with a dark pupil and a glint; lids are turret skin closing from above and below.
 * lid 0 = open … 1 = shut (a dark slit).
 */
export function pupil(r: Raster, which: 'near' | 'far', h: HeadPoints, lid: number, pupilK: number, style: EyeStyle, look: Pt = [0, 0]): void {
  const far = which === 'far';
  const cx = (far ? h.bx : h.ax) + 0.5 + Math.round(look[0] * (far ? 1 : 2));
  const cy = (far ? h.by : h.ay) + 0.5 + Math.round(look[1] * (far ? 1 : 1.2));
  const ri = far ? 1.25 : clamp(2.3 * (0.85 + 0.15 * pupilK), 1.8, 2.75);
  const skin = far ? C.shade : C.base;
  const x0 = Math.floor(cx - ri - 1);
  const x1 = Math.ceil(cx + ri + 1);
  const y0 = Math.floor(cy - ri - 1);
  const y1 = Math.ceil(cy + ri + 1);
  const inIris = (x: number, y: number): boolean => Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= ri;
  if (lid >= 0.85) {
    // Shut: skin over the aperture, a short dark slit (a soft smile curve on the near eye)
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (inIris(x, y)) r.set(x, y, skin);
    const yy = Math.floor(cy);
    if (far) r.set(Math.floor(cx), yy, C.outline);
    else {
      for (let x = Math.floor(cx - ri + 0.6); x <= Math.floor(cx + ri - 0.6); x++) r.set(x, yy, C.outline);
      r.set(Math.floor(cx - ri + 0.6) - 1, yy - 1, C.outline);
    }
    return;
  }
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      if (!inIris(x, y)) continue;
      const lower = y + 0.5 - cy > 0.3 && x + 0.5 - cx < 0.6;
      r.set(x, y, far ? C.iris : lower ? C.irisDark : C.iris);
    }
  const px = Math.floor(cx);
  const py = Math.floor(cy);
  if (far) r.set(px, py, C.pupil);
  else if (style === 'dizzy') {
    r.set(px, py, C.pupil);
    r.set(px - 1, py - 1, C.pupil);
    r.set(px + 1, py - 1, C.pupil);
    r.set(px + 1, py + 1, C.pupil);
    r.set(px - 1, py + 1, C.pupil);
  } else {
    const big = pupilK > 0.9 && pupilK < 1.25;
    r.set(px, py, C.pupil);
    if (big) {
      r.set(px - 1, py, C.pupil);
      r.set(px, py - 1, C.pupil);
      r.set(px - 1, py - 1, C.pupil);
      r.set(px - 2, py - 2, C.glint);
    } else r.set(px - 1, py - 1, C.glint);
  }
  // Lids: skin closes from the top (and a little from below), with a dark edge
  if (lid > 0.05 && style !== 'happy') {
    const edge = cy - ri + 2 * ri * lid * 0.62;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        if (!inIris(x, y)) continue;
        const tilt = style === 'angry' ? (x + 0.5 - cx) * 0.55 : style === 'sad' ? -(x + 0.5 - cx) * 0.45 : style === 'focused' ? 0.6 : 0;
        if (y + 0.5 < edge + tilt) r.set(x, y, skin);
        else if (y + 0.5 < edge + tilt + 1) r.set(x, y, C.outline);
      }
  } else if (style === 'angry' || style === 'sad' || style === 'focused') {
    for (let x = x0; x <= x1; x++) {
      const tilt = style === 'angry' ? (x + 0.5 - cx) * 0.55 : style === 'sad' ? -(x + 0.5 - cx) * 0.45 : 0.6;
      const yy = Math.floor(cy - ri + tilt + 0.6);
      for (let y = y0; y <= yy; y++) if (inIris(x, y)) r.set(x, y, skin);
      if (inIris(x, yy + 1)) r.set(x, yy + 1, C.outline);
    }
  }
  if (style === 'happy' && !far) {
    // Happy: the lower lid rises in an arc (a smiling eye)
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        if (!inIris(x, y)) continue;
        const arc = cy + ri * 0.15 + Math.abs(x + 0.5 - cx) * 0.45 - lid * ri * 0.4;
        if (y + 0.5 > arc + 1) r.set(x, y, C.lit);
        else if (y + 0.5 > arc) r.set(x, y, C.outline);
      }
  }
}

/** Brow ridge over the near turret (pinned to the head, it does not follow gaze): focused, angry, sad */
export function brow(r: Raster, h: HeadPoints, style: EyeStyle): void {
  if (style !== 'focused' && style !== 'angry' && style !== 'sad') return;
  const cx = h.ax + 0.5;
  const top = h.ay + 0.5 - EYE_R;
  for (let i = -3; i <= 3; i++) {
    const slope = style === 'angry' ? 0.42 : style === 'sad' ? -0.36 : 0.12;
    const y = Math.floor(top + 0.6 + i * slope + (style === 'sad' ? 1.2 : 0.4));
    r.set(Math.floor(cx + i), y, C.outline);
  }
}

/** Cheek blush under the near eye */
export function blush(r: Raster, h: HeadPoints): void {
  for (const [dx, dy] of [
    [-3, 4],
    [-2, 4],
    [-1, 5],
  ] as const)
    r.set(h.ax + dx, h.ay + dy, C.blush);
}

/** Mouth line and shapes; (mx, my) is the snout tip pixel. The line runs under the eye turret to a corner. */
export function mouth(r: Raster, mx: number, my: number, shape: MouthShape): void {
  const set = (pts: ReadonlyArray<Pt>, c: number): void => {
    for (const [dx, dy] of pts) r.set(mx + dx, my + dy, c);
  };
  const line: Pt[] = [[0, 0], [-1, 1], [-2, 1], [-3, 2], [-4, 2], [-5, 2], [-6, 2], [-7, 2]];
  const open = (depth: number, from: number): void => {
    // The lower jaw drops: a cavity under the line, a tongue on its floor, the jaw's new edge below
    for (let dy = 1; dy <= depth; dy++)
      for (let dx = from; dx >= -7; dx--) {
        const edge = (line[-dx]?.[1] ?? 2) + dy;
        r.set(mx + dx, my + edge, dy === depth && dx <= -2 && dx >= -5 ? C.tongue : C.mouth);
      }
    for (let dx = from + 1; dx >= -7; dx--) r.set(mx + dx, my + (line[Math.min(7, -dx)]?.[1] ?? 2) + depth + 1, C.outline);
  };
  switch (shape) {
    case 'flat':
      set([...line, [-8, 2]], C.outline);
      return;
    case 'sad':
      set([...line, [-8, 3]], C.outline);
      return;
    case 'wavy':
      set([[0, 0], [-1, 1], [-2, 2], [-3, 1], [-4, 2], [-5, 3], [-6, 2], [-7, 3]], C.outline);
      return;
    case 'smile':
      set([...line, [-8, 1], [-9, 0]], C.outline);
      return;
    case 'smug':
      set([...line, [-8, 1], [-9, 0], [-9, -1]], C.outline);
      return;
    case 'o':
      set(line, C.outline);
      set([[-1, 2], [-2, 2], [-2, 3], [-3, 3]], C.mouth);
      set([[0, 1], [0, 2], [-1, 3], [-2, 4], [-3, 4], [-4, 3]], C.outline);
      return;
    case 'blep':
      set([...line, [-8, 1]], C.outline);
      set([[0, 1], [-1, 2]], C.tongue);
      set([[1, 1], [0, 2], [0, 3], [-1, 3], [1, 0]], C.outline);
      return;
    case 'hold':
      // Something held in the jaws: the corner bulges
      set([...line, [-8, 1], [-8, 3], [-7, 3]], C.outline);
      return;
    case 'open':
      set(line, C.outline);
      open(2, -1);
      set([[0, 1], [0, 2]], C.outline);
      return;
    case 'wide':
      set(line, C.outline);
      open(3, -1);
      set([[0, 1], [0, 2], [0, 3]], C.outline);
      return;
    case 'yawn':
      set(line.map(([x, y]): Pt => [x, y - 1]), C.outline);
      open(4, -1);
      set([[0, 1], [0, 2], [0, 3], [0, 4]], C.outline);
      return;
    case 'shot':
      // The instant of the shot: jaws wide, the tongue's root thrust out (the long tongue itself is a skill prop)
      set(line, C.outline);
      open(3, -1);
      for (let dx = -3; dx <= 3; dx++) {
        r.set(mx + dx, my + 1, C.outline);
        r.set(mx + dx, my + 2, C.tongue);
        r.set(mx + dx, my + 3, C.tongue);
        r.set(mx + dx, my + 4, C.outline);
      }
      set([[4, 2], [4, 3]], C.outline);
      return;
    default:
      // neutral: a soft upturn at the corner
      set([...line, [-8, 1]], C.outline);
  }
}

/** Rotate the whole frame 90° (head down, tail up: hanging by the tail); the result stands on the anchor */
export function rotateHanging(src: Raster): Raster {
  let x0 = src.w;
  let y0 = src.h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < src.h; y++)
    for (let x = 0; x < src.w; x++)
      if (src.get(x, y) !== 0) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
  const out = new Raster(src.w, src.h);
  if (x1 < 0) return out;
  const w = y1 - y0 + 1;
  const h = x1 - x0 + 1;
  const ox = ANCHOR.x - Math.floor(w / 2);
  const oy = ANCHOR.y - h;
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const c = src.get(x, y);
      if (c !== 0) out.set(ox + (y1 - y), oy + (x - x0), c);
    }
  return out;
}
