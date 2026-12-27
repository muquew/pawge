/**
 * Bookmark Sprite: the red ribbon tied to its corner. A physics chain (kit-motion) decides where it swings; on top of
 * that it keeps the S it has on the design sheets, and the drawn ribbon's own outline is bent along the result.
 *
 * World coordinates here: y down, `scale` = world pixels per character pixel.
 */
import type { ChainSlot } from '@pawge/kit-render-2d';
import { polygon, trace, type XY } from './figure.js';
import { clamp, D2R, lerp, sm } from './rig.js';
import { COLORS, RIBBON, RIBBON_LEN, RIBBON_SHADES, RIBBON_SWAY, RIBBON_TWIST, RIBBON_W } from './shapes.js';

interface Point {
  readonly x: number;
  readonly y: number;
}

/** Character pixels per sheet pixel. */
export const K: number = 72 / 612;

const SEGMENTS = 10;
/** It hangs a touch shorter than drawn, so standing its tail stays clear of the ground */
const HANG = 0.91;
/** Half the ribbon's width where it is widest, character pixels */
const RIBBON_HALF = 40 * K;

export const RIBBON_CHAIN: ChainSlot = {
  id: 'ribbon',
  spec: { segments: SEGMENTS, segmentLengthPx: (HANG * RIBBON_LEN * K) / SEGMENTS, restAngleRad: 0, stiffness: 0.05, damping: 0.87, gravityScale: 1, maxBendRad: 0.3, wave: { ampRad: 0.05, freqHz: 0.45, phasePerSeg: 0.75 } },
  // drawn by hand (drawRibbon): the width only sizes the paint bounds
  width: [RIBBON_HALF * 2.4, RIBBON_HALF * 2.4],
  token: 'accent',
  layer: 'back',
};

/** Poses with no ground under the feet (off the ground the distance to it comes with the frame, when there is any) */
const OFF_GROUND: ReadonlySet<string> = new Set(['climb', 'hang', 'jump', 'fall', 'dragged', 'thrown', 'x-plane']);
/** With the knot this close to the middle of the body (character pixels) the sprite is turning: see `ribbonPath` */
const RIBBON_TURNING = 12;

/** The drawn ribbon's swing at a share of its length, degrees */
function swayAt(u: number): number {
  const f = clamp(u, 0, 1) * (RIBBON_SWAY.length - 1);
  const i = Math.min(RIBBON_SWAY.length - 2, Math.floor(f));
  return lerp(RIBBON_SWAY[i] ?? 0, RIBBON_SWAY[i + 1] ?? 0, f - i);
}

/** Adds the drawn S to a hanging line: `sway` = how much, + when away from the body is to the right. */
function swayed(pts: ReadonlyArray<Point>, sway: number): Point[] {
  const first = pts[0];
  if (!first || sway === 0) return [...pts];
  const out: Point[] = [first];
  let { x, y } = first;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1] ?? first;
    const q = pts[i] ?? first;
    const a = Math.atan2(q.x - p.x, q.y - p.y) + sway * swayAt((i - 0.5) / (pts.length - 1)) * D2R;
    const len = Math.hypot(q.x - p.x, q.y - p.y);
    x += Math.sin(a) * len;
    y += Math.cos(a) * len;
    out.push({ x, y });
  }
  return out;
}

/**
 * The ribbon's centre line, in world coordinates. It can't hang through the page the sprite stands on: where it would,
 * it curls back in behind the feet and runs on along the ground. In, not out: laid out to the side it would cover the
 * words next to the pet, which keeps only its body clear of them. The line stays half the ribbon's width (and its
 * outline) above the ground, so lying flat the ribbon rests on it instead of half of it sinking through.
 */
export function ribbonPath(chain: ReadonlyArray<Point>, scale: number, input: { readonly x: number; readonly y: number; readonly pose: string; readonly groundDistancePx: number }, padPx: number, sway = 0): Point[] {
  const smooth = swayed(smoothChain(chain), sway);
  const first = smooth[0];
  if (!first || (OFF_GROUND.has(input.pose) && input.groundDistancePx <= 0)) return smooth;
  const half = RIBBON_HALF * scale + padPx;
  const floor = input.y + input.groundDistancePx - half;
  // hanging clear of the ground it keeps its shape; the more of it would go through, the more it curls
  const over = sm((Math.max(...smooth.map((p) => p.y)) - floor) / (6 * scale));
  if (over <= 0) return smooth;
  // wide enough that the inner edge of the bend keeps over half its length: any tighter and a swallow-tail that ends
  // in the bend is squeezed off at the tip
  const radius = half * 2.4;
  const inward = first.x < input.x ? 1 : -1;
  // turning round, the knot passes behind the body to the other side: the curl shrinks away and grows out again
  const curl = clamp(Math.abs(first.x - input.x) / (RIBBON_TURNING * scale), 0, 1);
  let x = first.x;
  let y = Math.min(first.y, floor);
  const out: Point[] = [{ x, y }];
  for (let i = 1; i < smooth.length; i++) {
    const p = smooth[i - 1] ?? first;
    const q = smooth[i] ?? first;
    let dx = q.x - p.x;
    let dy = q.y - p.y;
    const len = Math.hypot(dx, dy);
    // its heading, from straight in along the ground (0) over straight down to straight out (π) and up from there; this
    // near the ground it can be no further round than the circle that lands flat
    const angle = Math.atan2(dy, dx * inward);
    const heading = angle < -Math.PI / 2 ? angle + 2 * Math.PI : angle;
    const flat = Math.acos(clamp(1 - (floor - y) / radius, -1, 1));
    const most = lerp(Math.max(heading, flat), flat, over);
    if (heading > most) {
      dx = inward * len * Math.cos(most) * curl;
      dy = len * Math.sin(most);
    }
    x += dx;
    y = Math.min(y + dy, floor);
    out.push({ x, y });
  }
  return out;
}

/** Points per chain segment on the smoothed ribbon */
const RIBBON_SUBDIV = 4;

/** The chain as a Catmull-Rom curve through its nodes, so the ribbon follows smooth turns instead of corners. */
export function smoothChain(chain: ReadonlyArray<Point>): Point[] {
  const out: Point[] = [];
  const n = chain.length;
  const node = (i: number): Point => chain[clamp(i, 0, n - 1)] ?? { x: 0, y: 0 };
  for (let i = 0; i < n - 1; i++) {
    const p0 = node(i - 1);
    const p1 = node(i);
    const p2 = node(i + 1);
    const p3 = node(i + 2);
    for (let j = 0; j < RIBBON_SUBDIV; j++) {
      const t = j / RIBBON_SUBDIV;
      const t2 = t * t;
      const t3 = t2 * t;
      out.push({
        x: 0.5 * (2 * p1.x + (p2.x - p0.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (3 * p1.x - p0.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * (2 * p1.y + (p2.y - p0.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (3 * p1.y - p0.y - 3 * p2.y + p3.y) * t3),
      });
    }
  }
  const last = chain[n - 1];
  if (last) out.push({ x: last.x, y: last.y });
  return out;
}

export interface RibbonPen {
  /** Ink width, world pixels */
  readonly ink: number;
  /** The pass under it on dark pages: this wide past the ink, in this colour */
  readonly rim: { readonly width: number; readonly color: string } | null;
}

/** The drawn ribbon bent along `path`. `side`: + when away from the body is to the right; near 0 it is turning over, seen narrower but never as a bare line. */
export function drawRibbon(ctx: CanvasRenderingContext2D, path: ReadonlyArray<Point>, scale: number, side: number, pen: RibbonPen): void {
  const n = path.length;
  const first = path[0];
  if (!first || n < 3) return;
  const at = (i: number): Point => path[clamp(i, 0, n - 1)] ?? first;
  // headings at the points, averaged, and how sharply it turns there
  const ang: number[] = [];
  let prev = 0;
  for (let i = 0; i < n; i++) {
    const a = at(i - 1);
    const b = at(i + 1);
    let h = Math.atan2(b.x - a.x, b.y - a.y);
    if (i > 0) h = prev + Math.atan2(Math.sin(h - prev), Math.cos(h - prev));
    ang.push(h);
    prev = h;
  }
  const seg = Math.hypot(at(1).x - at(0).x, at(1).y - at(0).y) || 1;
  const w = side < 0 ? Math.min(side, -0.5) : Math.max(side, 0.5);
  const k = K * scale;
  const put = ([s, across]: readonly [number, number]): XY => {
    const f = clamp((s / RIBBON_LEN) * (n - 1), 0, n - 1 - 1e-6);
    const i = Math.floor(f);
    const t = f - i;
    const a = lerp(ang[i] ?? 0, ang[i + 1] ?? 0, t);
    const curve = (((ang[Math.min(n - 1, i + 1)] ?? 0) - (ang[Math.max(0, i - 1)] ?? 0)) / (2 * seg)) * 1;
    let m = across * k * w;
    // on the inside of a tight bend the edge closes up instead of folding over itself
    if (curve * m > 0) {
      const r = 0.92 / Math.abs(curve);
      if (Math.abs(m) > r * 0.6) m = Math.sign(m) * (r - (r * 0.4) ** 2 / (Math.abs(m) - r * 0.2));
    }
    const p = at(i);
    const q = at(i + 1);
    const past = Math.max(0, s - RIBBON_LEN) * k + Math.min(0, s) * k;
    return [lerp(p.x, q.x, t) + Math.cos(a) * m + Math.sin(a) * past, lerp(p.y, q.y, t) - Math.sin(a) * m + Math.cos(a) * past];
  };
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const line = RIBBON.map(put);
  if (pen.rim) {
    trace(ctx, line, true);
    ctx.fillStyle = pen.rim.color;
    ctx.strokeStyle = pen.rim.color;
    ctx.lineWidth = pen.ink + 2 * pen.rim.width;
    ctx.fill();
    ctx.stroke();
    return;
  }
  trace(ctx, line, true);
  ctx.fillStyle = COLORS.coral;
  ctx.fill();
  ctx.fillStyle = COLORS.coralShade;
  for (const s of RIBBON_SHADES) {
    trace(ctx, s.map(put), true);
    ctx.fill();
  }
  ctx.fillStyle = COLORS.ink;
  polygon(ctx, RIBBON_TWIST.map(put));
  ctx.fill();
  trace(ctx, line, true);
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = pen.ink;
  ctx.stroke();
}

export { RIBBON_W };
