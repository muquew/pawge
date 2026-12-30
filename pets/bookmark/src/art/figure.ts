/**
 * Bookmark Sprite: the figure. A rig (rig.ts) becomes a card that bends along its length and at its printed fold, two
 * arms and two legs with real joints, a face that slides round the card as it turns, and the paper clip. The shapes are
 * the design sheets' own outlines (shapes.ts), bent point by point and inked with one line, so nothing tears or blurs.
 *
 * Sheet pixels, y up, facing right, origin on the ground under the figure.
 */
import { drawFace, type FaceState } from './face.js';
import { clamp, D2R, lerp, sm, type Rig } from './rig.js';
import {
  ANKLE, ARM, ARM_LEN, CARD, CARD_H, CARD_HW, CLIP_AT, CLIP_INNER, CLIP_OUTER, COLORS, FACE_AREA, FINGERS, FIST, FOLD_LINES, FOLD_Y, INK_W, KNUCKLES, LEG, LEG_LEN, LEG_SHADE, SIDE_WIDTH, WIRE_W, type Pt,
} from './shapes.js';

export type XY = [number, number];

// ———————————————— the card ————————————————

const SPINE_N = 40;
const SPINE_DS = CARD_H / SPINE_N;

export interface Card {
  /** Middle line from the bottom edge up: x, y and heading (radians, + forward) every SPINE_DS */
  readonly sx: Float64Array;
  readonly sy: Float64Array;
  readonly sa: Float64Array;
  readonly width: number;
  readonly turned: number;
  readonly back: boolean;
}

function cardOf(r: Rig): Card {
  const siny = Math.sin(clamp(r.yaw, 0, 2) * 90 * D2R);
  const cosy = Math.abs(Math.cos(clamp(r.yaw, 0, 2) * 90 * D2R));
  const sx = new Float64Array(SPINE_N + 1);
  const sy = new Float64Array(SPINE_N + 1);
  const sa = new Float64Array(SPINE_N + 1);
  const at = (ly: number): number => {
    const top = sm((ly - FOLD_Y + 22) / 44);
    return (r.lean + r.bend * sm(ly / CARD_H) + siny * lerp(r.lower, r.upper, top)) * D2R;
  };
  let x = r.x;
  let y = r.hip;
  sx[0] = x;
  sy[0] = y;
  sa[0] = at(0);
  for (let i = 1; i <= SPINE_N; i++) {
    const ly = (i - 0.5) * SPINE_DS;
    const a = at(ly);
    // tipped toward the viewer a panel looks shorter; turned side-on the same tip shows as an angle instead
    const tip = ly < FOLD_Y ? r.lower : r.upper;
    const short = lerp(1, Math.cos(clamp(tip, -80, 80) * D2R), cosy * cosy);
    const d = SPINE_DS * r.sy * short;
    x += Math.sin(a) * d;
    y += Math.cos(a) * d;
    sx[i] = x;
    sy[i] = y;
    sa[i] = at(i * SPINE_DS);
  }
  return { sx, sy, sa, width: (lerp(1, SIDE_WIDTH, sm(siny)) * r.sx) / Math.sqrt(Math.max(0.3, r.sy)), turned: siny, back: r.yaw > 1.02 };
}

/** A point of the card (across, up) where the card is now. */
export function onCard(c: Card, lx: number, ly: number, out: XY = [0, 0]): XY {
  const f = clamp(ly / SPINE_DS, 0, SPINE_N - 1e-6);
  const i = Math.floor(f);
  const t = f - i;
  const a = lerp(c.sa[i] ?? 0, c.sa[i + 1] ?? 0, t);
  const sn = Math.sin(a);
  const cs = Math.cos(a);
  const past = ly < 0 ? ly : ly > CARD_H ? ly - CARD_H : 0;
  const X = lx * c.width;
  out[0] = lerp(c.sx[i] ?? 0, c.sx[i + 1] ?? 0, t) + sn * past + cs * X;
  out[1] = lerp(c.sy[i] ?? 0, c.sy[i + 1] ?? 0, t) + cs * past - sn * X;
  return out;
}

/** The card's heading at a height (radians, + forward). */
export function cardAngle(c: Card, ly: number): number {
  const f = clamp(ly / SPINE_DS, 0, SPINE_N - 1e-6);
  const i = Math.floor(f);
  return lerp(c.sa[i] ?? 0, c.sa[i + 1] ?? 0, f - i);
}

/** Splits long straight edges so they bend. */
function dense(pts: ReadonlyArray<Pt>, step: number, closed: boolean): Pt[] {
  const out: Pt[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i] as Pt;
    out.push(a);
    const b = i + 1 < n ? pts[i + 1] : closed ? pts[0] : undefined;
    if (!b) continue;
    const k = Math.floor(Math.hypot(b[0] - a[0], b[1] - a[1]) / step);
    for (let j = 1; j <= k; j++) out.push([lerp(a[0], b[0], j / (k + 1)), lerp(a[1], b[1], j / (k + 1))]);
  }
  return out;
}

const CARD_PTS = dense(CARD, 22, true);
const FOLD_PTS = FOLD_LINES.map((l) => dense(l, 40, true));
const AREA_PTS = dense(FACE_AREA, 40, true);

// ———————————————— limbs ————————————————

const LIMB_N = 28;

/** A limb's middle line: position and direction (0 = down, + forward) at even steps, plus how sharply it turns there */
interface Limb {
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly a: Float64Array;
  readonly k: Float64Array;
  readonly ds: number;
}

/** Two bones from `at`, turning from angle a1 to a2 (radians) around `joint` along the way, `half` either side of it. */
function limb(at: XY, len: number, joint: number, half: number, a1: number, a2: number, scale: number): Limb {
  const x = new Float64Array(LIMB_N + 1);
  const y = new Float64Array(LIMB_N + 1);
  const a = new Float64Array(LIMB_N + 1);
  const k = new Float64Array(LIMB_N + 1);
  const ds = len / LIMB_N;
  const dir = (s: number): number => a1 + (a2 - a1) * sm((s - joint + half) / (2 * half));
  let px = at[0];
  let py = at[1];
  x[0] = px;
  y[0] = py;
  a[0] = dir(0);
  for (let i = 1; i <= LIMB_N; i++) {
    const m = dir((i - 0.5) * ds);
    px += Math.sin(m) * ds * scale;
    py -= Math.cos(m) * ds * scale;
    x[i] = px;
    y[i] = py;
    a[i] = dir(i * ds);
    k[i] = (dir(i * ds + 1) - dir(i * ds - 1)) / (2 * scale);
  }
  return { x, y, a, k, ds };
}

/** The point `s` along a limb and `n` off its middle (+ forward side when it hangs). On the inside of a bend the outline closes up to a crease. */
function onLimb(l: Limb, s: number, n: number, out: XY): XY {
  const f = clamp(s / l.ds, 0, LIMB_N - 1e-6);
  const i = Math.floor(f);
  const t = f - i;
  const a = lerp(l.a[i] ?? 0, l.a[i + 1] ?? 0, t);
  const k = lerp(l.k[i] ?? 0, l.k[i + 1] ?? 0, t);
  let m = n;
  if (k * n > 0) {
    const r = 0.92 / Math.abs(k);
    if (Math.abs(n) > r * 0.6) m = Math.sign(n) * (r - (r * 0.4) ** 2 / (Math.abs(n) - r * 0.6 + r * 0.4));
  }
  const past = s < 0 ? s : Math.max(0, s - LIMB_N * l.ds);
  out[0] = lerp(l.x[i] ?? 0, l.x[i + 1] ?? 0, t) + Math.sin(a) * past + Math.cos(a) * m;
  out[1] = lerp(l.y[i] ?? 0, l.y[i + 1] ?? 0, t) - Math.cos(a) * past + Math.sin(a) * m;
  return out;
}

/** The two bone angles that reach from `from` to `to`; `side` picks the elbow (or knee), `most` how far the limb may stretch to get there. */
function reach(from: XY, to: XY, l1: number, l2: number, side: number, most = 1.3, tight = Math.abs(l1 - l2) + 22): { a1: number; a2: number; scale: number } {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const d0 = Math.hypot(dx, dy);
  // a limb that stretches keeps a little bend, so it still shows which way it goes
  const scale = clamp((d0 / (l1 + l2 - 1)) * (most > 1.3 ? 1.24 : 1), 1, most);
  const d = clamp(d0 / scale, tight, l1 + l2 - 1);
  const base = Math.atan2(dx, -dy);
  const A = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
  const B = Math.acos(clamp((l2 * l2 + d * d - l1 * l1) / (2 * l2 * d), -1, 1));
  return { a1: base + side * A, a2: base - side * B, scale };
}

const ELBOW = 62;
/** No closer to the shoulder than this does a hand come: folded any tighter an arm is a coil */
const ARM_TIGHT = 84;
/** Shoulder to the middle of the palm */
const PALM = 132;
const wrap = (a: number): number => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));

/** An arm or leg ready to draw: its outline (open at the root) and what goes on it */
interface LimbArt {
  readonly line: ReadonlyArray<XY>;
  readonly shade: ReadonlyArray<XY> | null;
  /** Small lines on it, left out on a sprite too small to show them */
  readonly marks: ReadonlyArray<ReadonlyArray<XY>> | null;
  readonly closed?: boolean;
}

const ARM_PTS = dense(ARM, 12, false);
const FIST_PTS = dense(FIST, 12, false);
const LEG_PTS = dense(LEG, 14, false);

function armOf(c: Card, r: Rig, near: boolean): { art: LimbArt; hand: XY } {
  const t = sm(c.turned);
  const s = near ? -1 : 1;
  // in front of the card the arm starts far enough in that its open end doesn't rub out the card's edge
  const inset = 17 * clamp(near ? r.nTop : r.fTop, 0, 1);
  const across = near ? lerp(inset - 133, -10, t) : lerp(133 - inset, 78, t);
  const at = onCard(c, across, lerp(185, near ? 208 : 200, t));
  let a1 = (near ? r.nA : r.fA) * D2R;
  let a2 = (near ? r.nB : r.fB) * D2R;
  const long = near ? r.nLen : r.fLen;
  let scale = long;
  const put = near ? r.nPut : r.fPut;
  if (put > 0.001) {
    const hx = near ? r.nHx : r.fHx;
    const hy = near ? r.nHy : r.fHy;
    const on = near ? r.nOn : r.fOn;
    const p = onCard(c, hx, hy);
    const to: XY = [lerp(hx, p[0], on), lerp(hy, p[1], on)];
    const ik = reach(at, to, ELBOW, PALM - ELBOW, near ? r.nEl : r.fEl, Math.max(1.3, long), ARM_TIGHT);
    a1 += wrap(ik.a1 - a1) * put;
    a2 += wrap(ik.a2 - a2) * put;
    // the forearm goes with the shorter way round from the upper arm, or the elbow would turn inside out
    a2 = a1 + wrap(a2 - a1);
    scale = lerp(scale, ik.scale, put);
  }
  const l = limb(at, ARM_LEN, ELBOW, 32, a1, a2, scale);
  const fist = clamp(near ? r.nFist : r.fFist, 0, 1) > 0.5;
  const thumb = clamp(near ? r.nThumb : r.fThumb, -1, 1);
  const side = Math.abs(thumb) < 0.2 ? 0.2 * s : thumb;
  const line = (fist ? FIST_PTS : ARM_PTS).map(([q, n]) => {
    // a hand turned halfway shows its thumb over the palm; seen from its back it is a plain mitten
    const m = q > 98 && n > 27 ? 27 + (n - 27) * Math.abs(side) : n;
    const big = lerp(1, r.hands, sm((q - 78) / 40));
    return onLimb(l, q > 104 ? 104 + (q - 104) * (1 + (big - 1) * 0.3) : q, m * big * Math.sign(side), [0, 0]);
  });
  const lines = Math.abs(side) > 0.5 ? KNUCKLES : FINGERS;
  const marks = fist ? lines.map((k) => k.map(([q, n]) => onLimb(l, q, n * Math.sign(side), [0, 0]))) : null;
  return { art: { line, shade: null, marks }, hand: onLimb(l, PALM, 0, [0, 0]) };
}

function legOf(c: Card, r: Rig, near: boolean): LimbArt {
  const t = sm(c.turned);
  const hipAcross = near ? lerp(-64, -20, t) : lerp(64, 18, t);
  const hip = onCard(c, hipAcross / Math.max(0.4, c.width), 92);
  const short = near ? r.nLeg : r.fLeg;
  const pitch = (near ? r.nPitch : r.fPitch) * D2R;
  const toe = clamp(near ? r.nToe : r.fToe, -1, 1);
  const knee = clamp(near ? r.nKnee : r.fKnee, -1, 1);
  const L1 = 86 * short;
  const L2 = (ANKLE - 86) * short;
  // the ankle stands above the sole, back from the toes when the foot tips
  const sole = LEG_LEN - ANKLE;
  const fx = near ? r.nFx : r.fFx;
  const fy = near ? r.nFy : r.fFy;
  const tipped = pitch * (toe < 0 ? -1 : 1);
  const ankle: XY = [fx - Math.sin(tipped) * sole, fy + Math.cos(tipped) * sole];
  const ik = reach(hip, ankle, L1, L2, knee === 0 ? 1 : Math.sign(knee));
  // pointing at the viewer a knee bends without showing sideways
  const flat = Math.abs(knee);
  const mid = Math.atan2(ankle[0] - hip[0], hip[1] - ankle[1]);
  const l = limb(hip, L1 + L2, L1, 27, mid + wrap(ik.a1 - mid) * flat, mid + wrap(ik.a2 - mid) * flat, ik.scale);
  // whatever is left over (soft joint, knee toward the viewer) is spread along the limb so the foot lands where it should
  const ex = ankle[0] - (l.x[LIMB_N] ?? 0);
  const ey = ankle[1] - (l.y[LIMB_N] ?? 0);
  for (let i = 0; i <= LIMB_N; i++) {
    l.x[i] = (l.x[i] ?? 0) + (ex * i) / LIMB_N;
    l.y[i] = (l.y[i] ?? 0) + (ey * i) / LIMB_N;
  }
  const dir = toe < 0 ? -1 : 1;
  const wide = Math.max(0.14, Math.abs(toe));
  const end = L1 + L2;
  const place = ([q, n0]: Pt): XY => {
    const n = (n0 > 36 ? 36 + (n0 - 36) * wide : n0) * dir;
    const s = q < ANKLE ? q * short : end + (q - ANKLE);
    const turn = sm((q - 128) / 44);
    if (turn <= 0) return onLimb(l, s, n, [0, 0]);
    // the foot turns about the ankle
    const p = onLimb(l, Math.min(s, end), n, [0, 0]);
    const a = tipped;
    const o = q - ANKLE;
    const fxp = ankle[0] + Math.sin(a) * o + Math.cos(a) * n;
    const fyp = ankle[1] - Math.cos(a) * o + Math.sin(a) * n;
    if (q >= ANKLE) return [fxp, fyp];
    return [lerp(p[0], fxp, turn), lerp(p[1], fyp, turn)];
  };
  if (r.legTop > 0.5) {
    // pointing at the viewer: the shin and foot in front of the card, closed off by the round of the knee
    const knee = 74;
    const down = LEG_PTS.filter((p) => p[0] > knee);
    const half = 35;
    const cap: XY[] = [];
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8) * Math.PI;
      cap.push(place([knee - 34 * Math.sin(a), -half * Math.cos(a)]));
    }
    return { line: [...cap, ...down.map(place)], shade: null, marks: null, closed: true };
  }
  const line = LEG_PTS.map(place);
  const shade: XY[] = [];
  for (const p of LEG_PTS) if (p[1] > 0 && p[0] <= LEG_SHADE) shade.push(place(p));
  shade.push(place([LEG_SHADE - 5, 33.5]), place([LEG_SHADE + 5, -34.5]));
  for (const p of LEG_PTS) if (p[1] < 0 && p[0] <= LEG_SHADE + 5) shade.push(place(p));
  return { line, shade, marks: null };
}

// ———————————————— solving a frame ————————————————

export interface Figure {
  readonly rig: Rig;
  readonly card: Card;
  readonly nearArm: LimbArt;
  readonly farArm: LimbArt;
  readonly nearLeg: LimbArt;
  readonly farLeg: LimbArt;
  readonly nearHand: XY;
  readonly farHand: XY;
}

export function solve(r: Rig): Figure {
  const card = cardOf(r);
  const n = armOf(card, r, true);
  const f = armOf(card, r, false);
  return { rig: r, card, nearArm: n.art, farArm: f.art, nearHand: n.hand, farHand: f.hand, nearLeg: legOf(card, r, true), farLeg: legOf(card, r, false) };
}

/** Where a figure point ends up once the whole figure is lifted and turned about its middle. */
export function placed(r: Rig, p: XY): XY {
  const y = p[1] + r.lift;
  if (r.spin === 0) return [p[0], y];
  const a = r.spin * D2R;
  const cy = CENTRE + r.lift;
  const dx = p[0] - r.x;
  const dy = y - cy;
  return [r.x + dx * Math.cos(a) + dy * Math.sin(a), cy - dx * Math.sin(a) + dy * Math.cos(a)];
}
/** Middle of the standing figure, what it tumbles about */
const CENTRE = 320;

// ———————————————— drawing ————————————————

export interface Brush {
  /** Ink widths here, sheet pixels: around the figure, and in the face. On a small sprite they are held to a readable width. */
  readonly ink: number;
  readonly face: number;
  /** The pass that lays an outline under the figure: this wide past the ink, in this colour. */
  readonly rim: { readonly width: number; readonly color: string } | null;
}

/** A smooth line through the middles between points. */
export function trace(ctx: CanvasRenderingContext2D, p: ReadonlyArray<XY>, closed: boolean): void {
  const n = p.length;
  if (n < 2) return;
  const at = (i: number): XY => p[((i % n) + n) % n] as XY;
  ctx.beginPath();
  if (closed) {
    const a = at(-1);
    const b = at(0);
    ctx.moveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    for (let i = 0; i < n; i++) {
      const c = at(i);
      const d = at(i + 1);
      ctx.quadraticCurveTo(c[0], c[1], (c[0] + d[0]) / 2, (c[1] + d[1]) / 2);
    }
    ctx.closePath();
    return;
  }
  ctx.moveTo(at(0)[0], at(0)[1]);
  for (let i = 1; i < n - 1; i++) {
    const c = at(i);
    const d = at(i + 1);
    if (i === n - 2) ctx.quadraticCurveTo(c[0], c[1], d[0], d[1]);
    else ctx.quadraticCurveTo(c[0], c[1], (c[0] + d[0]) / 2, (c[1] + d[1]) / 2);
  }
  if (n === 2) ctx.lineTo(at(1)[0], at(1)[1]);
}

/** Straight from point to point (the card's edges and corners are crisp). */
export function polygon(ctx: CanvasRenderingContext2D, p: ReadonlyArray<XY>): void {
  ctx.beginPath();
  p.forEach((q, i) => {
    if (i === 0) ctx.moveTo(q[0], q[1]);
    else ctx.lineTo(q[0], q[1]);
  });
  ctx.closePath();
}

function drawLimb(ctx: CanvasRenderingContext2D, l: LimbArt, b: Brush, paper: string): void {
  if (b.rim) {
    trace(ctx, l.line, l.closed === true);
    ctx.strokeStyle = b.rim.color;
    ctx.fillStyle = b.rim.color;
    ctx.lineWidth = b.ink + 2 * b.rim.width;
    ctx.fill();
    ctx.stroke();
    return;
  }
  trace(ctx, l.line, l.closed === true);
  ctx.fillStyle = paper;
  ctx.fill();
  if (l.shade) {
    trace(ctx, l.shade, true);
    ctx.fillStyle = COLORS.shade;
    ctx.fill();
  }
  trace(ctx, l.line, l.closed === true);
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = b.ink;
  ctx.stroke();
  if (l.marks && b.ink <= INK_W * 1.02) {
    ctx.lineWidth = b.ink * 0.72;
    for (const m of l.marks) {
      trace(ctx, m, false);
      ctx.stroke();
    }
  }
}

function drawCard(ctx: CanvasRenderingContext2D, f: Figure, b: Brush, face: FaceState): void {
  // seen from behind the card's corners change sides
  const flip = f.card.back ? -1 : 1;
  const pts = CARD_PTS.map(([x, y]) => onCard(f.card, x * flip, y));
  polygon(ctx, pts);
  if (b.rim) {
    ctx.strokeStyle = b.rim.color;
    ctx.fillStyle = b.rim.color;
    ctx.lineWidth = b.ink + 2 * b.rim.width;
    ctx.fill();
    ctx.stroke();
    return;
  }
  ctx.fillStyle = f.card.back ? COLORS.shade : COLORS.paper;
  ctx.fill();
  ctx.fillStyle = COLORS.ink;
  for (const line of FOLD_PTS) {
    polygon(ctx, line.map(([x, y]) => onCard(f.card, x * flip, y)));
    ctx.fill();
  }
  if (!f.card.back) {
    ctx.save();
    polygon(ctx, AREA_PTS.map(([x, y]) => onCard(f.card, x, y)));
    ctx.clip();
    drawFace(ctx, f, face, b.face);
    ctx.restore();
  }
  polygon(ctx, pts);
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = b.ink;
  ctx.stroke();
}

function drawClip(ctx: CanvasRenderingContext2D, f: Figure, b: Brush, side: number): void {
  // it sits toward the ribbon's corner, and turns over with it
  const mirrored = side < 0 ? Math.max(-side, 0.35) : Math.min(-side, -0.35);
  const at = onCard(f.card, CLIP_AT[0] * mirrored, CLIP_AT[1]);
  const a = cardAngle(f.card, CLIP_AT[1]) + f.rig.clip * D2R;
  const cs = Math.cos(a);
  const sn = Math.sin(a);
  const w = lerp(1, 0.8, sm(f.card.turned));
  const put = ([x, y]: Pt): XY => [at[0] + cs * x * w * mirrored + sn * y, at[1] - sn * x * w * mirrored + cs * y];
  drawWire(ctx, put, b);
}

/** The paper clip's wire, `put` placing its points (shapes.ts). */
export function drawWire(ctx: CanvasRenderingContext2D, put: (p: Pt) => XY, b: Brush): void {
  const wires: ReadonlyArray<readonly [ReadonlyArray<XY>, boolean]> = [
    [CLIP_OUTER.map(put), false],
    [CLIP_INNER.map(put), true],
  ];
  // thin wire keeps its light core on a small sprite
  const wide = Math.max(WIRE_W, b.ink * 1.12);
  for (const [line, closed] of wires) {
    trace(ctx, line, closed);
    if (b.rim) {
      ctx.strokeStyle = b.rim.color;
      ctx.lineWidth = wide + 2 * b.rim.width;
      ctx.stroke();
      continue;
    }
    ctx.strokeStyle = COLORS.wireEdge;
    ctx.lineWidth = wide;
    ctx.stroke();
    ctx.strokeStyle = COLORS.wire;
    ctx.lineWidth = wide * 0.56;
    ctx.stroke();
  }
  if (b.rim) return;
  // the light on the bends
  ctx.strokeStyle = COLORS.wireShine;
  ctx.lineWidth = wide * 0.24;
  trace(ctx, CLIP_OUTER.slice(5, 9).map(put), false);
  ctx.stroke();
  trace(ctx, CLIP_INNER.slice(5, 8).map(put), false);
  ctx.stroke();
}

/** The whole figure, `ctx` in sheet pixels with y up. `ribbonSide`: which side the ribbon's corner is on, -1 trailing .. 1 leading. */
export function drawFigure(ctx: CanvasRenderingContext2D, f: Figure, face: FaceState, b: Brush, ribbonSide: number = f.card.back ? 1 : -1): void {
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const side = f.card.turned > 0.42;
  const back = f.card.back;
  const paper = back ? COLORS.shade : COLORS.paper;
  const far = side && !b.rim ? mixPaper(sm((f.card.turned - 0.42) / 0.4), back) : paper;
  // from behind everything on the near side of the card is on its far side
  const nearFront = back ? f.rig.nTop < -0.5 : side || f.rig.nTop > 0.5;
  const farFront = !back && f.rig.fTop > 0.5;
  const legs = (): void => {
    drawLimb(ctx, f.farLeg, b, far);
    drawLimb(ctx, f.nearLeg, b, paper);
  };
  // slipped into a card its arms are in there too, only the hands come over the edge (drawPaws)
  const arms = !hasPaws(f.rig);
  if (!farFront && arms) drawLimb(ctx, f.farArm, b, far);
  if (f.rig.legTop < 0.5) legs();
  if (!nearFront && arms) drawLimb(ctx, f.nearArm, b, paper);
  drawCard(ctx, f, b, face);
  drawClip(ctx, f, b, ribbonSide);
  if (f.rig.legTop >= 0.5) legs();
  if (farFront && arms) drawLimb(ctx, f.farArm, b, paper);
  if (nearFront && arms) drawLimb(ctx, f.nearArm, b, paper);
}

/** A hand hooked over an edge, seen from its back: outline round the point where the edge runs under it, and the creases between its fingers. */
const PAW: ReadonlyArray<XY> = [[-29, 16], [-31, -4], [-28, -20], [-18, -28], [-4, -30], [12, -29], [25, -22], [31, -6], [30, 14], [20, 28], [0, 33], [-20, 28]];
const PAW_FINGERS: ReadonlyArray<ReadonlyArray<XY>> = [[[-10, -29], [-9, -11]], [[11, -28], [10, -11]]];
/** How far the fingers hang down over that edge */
export const PAW_OVER = 31;

/** On its way into a card, in it, or on its way out: whatever is below the card's edge is behind the card */
export function isTucked(r: { readonly tuck: number }): boolean {
  return r.tuck > 0.02;
}

/** Its hands are over the card's edge: those are drawn, the arms they belong to are not */
export function hasPaws(r: { readonly tuck: number; readonly paws: number }): boolean {
  return isTucked(r) && r.paws > 0.02;
}

/** Slipped into a card: both hands over the card's edge, in front of it. */
export function drawPaws(ctx: CanvasRenderingContext2D, f: Figure, b: Brush): void {
  const r = f.rig;
  if (!hasPaws(r)) return;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // up from inside the card, where the arms went, and then over its edge
  const k = clamp(r.paws, 0, 1);
  const up = -46 * (1 - sm(k / 0.7));
  const over = lerp(0, -2 * PAW_OVER, sm((k - 0.35) / 0.65));
  if (k < 1) {
    ctx.beginPath();
    ctx.rect(-1e4, over, 2e4, 2e4);
    ctx.clip();
  }
  for (const [x, y] of [[Math.min(r.nHx, -84), r.nHy], [Math.max(r.fHx, 100), r.fHy]] as const) {
    const put = (p: XY): XY => [x + p[0], y + up + p[1]];
    drawLimb(ctx, { line: PAW.map(put), shade: null, marks: PAW_FINGERS.map((m) => m.map(put)), closed: true }, b, COLORS.paper);
  }
}

/** Paper on the far side of the figure, a touch in shadow. */
function mixPaper(t: number, back: boolean): string {
  if (back) return COLORS.shade;
  const k = 0.55 * t;
  return `rgb(${String(Math.round(lerp(255, 235, k)))}, ${String(Math.round(lerp(240, 219, k)))}, ${String(Math.round(lerp(233, 208, k)))})`;
}

/** The figure's corners, for its boxes: the card, the soles, and (wide) hands and clip too. */
export function corners(f: Figure, wide: boolean): XY[] {
  const pts: XY[] = [];
  for (const [x, y] of [[-CARD_HW, CARD_H], [CARD_HW, CARD_H], [-CARD_HW, FOLD_Y], [CARD_HW, FOLD_Y], [-CARD_HW, 0], [CARD_HW, 0]] as const) pts.push(placed(f.rig, onCard(f.card, x, y)));
  if (!isTucked(f.rig)) {
    for (const l of [f.nearLeg, f.farLeg]) for (const [i, p] of l.line.entries()) if (i % 3 === 0 || wide) pts.push(placed(f.rig, p));
  }
  if (wide) {
    for (const l of [f.nearArm, f.farArm]) for (const p of l.line) pts.push(placed(f.rig, p));
    for (const [x, y] of [[-85, 170], [0, 172], [45, 120]] as const) pts.push(placed(f.rig, onCard(f.card, CLIP_AT[0] + x, CLIP_AT[1] + y)));
  }
  return pts;
}

