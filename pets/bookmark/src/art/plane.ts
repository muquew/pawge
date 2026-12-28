/**
 * Bookmark Sprite: how it folds itself into a paper plane. One number, 0 a figure to 1 a plane (Rig.plane), runs
 * through the folds a sheet of paper really takes: arms and legs in, so only the sheet is left standing; both top
 * corners back to the middle; in half, into a dart standing on its tail; and over on to its keel, where the wing opens.
 * Read backwards it unfolds.
 *
 * Sheet pixels, y up, like figure.ts, unless a name says character pixels (y down).
 */
import { drawFace, type FaceState } from './face.js';
import { drawWire, polygon, solve, type Brush, type Figure, type XY } from './figure.js';
import { clamp, D2R, front, lerp, REST, sm, type Rig } from './rig.js';
import { K } from './ribbon.js';
import { CLIP_AT, COLORS, FOLD_LINES } from './shapes.js';

/** Where one fold ends and the next begins */
export const TUCKED = 0.2;
const CORNERS = 0.48;
const HALVED = 0.7;

/** Folded away far enough that there is no figure left to draw */
export const isFolded = (r: Rig): boolean => r.plane > TUCKED;

/** Past the last crease: a plane coming over on to its keel, no longer a sheet */
export const isPaperPlane = (q: number): boolean => q >= HALVED;

/** The sheet it stands as before the first fold: arms and legs in behind it */
export const SHEET: Rig = front({ yaw: 0, hip: 4, nA: 12, nB: 12, fA: -12, fB: -12, nLen: 0.5, fLen: 0.5, nFx: -56, nFy: 40, fFx: 56, fFy: 40, nLeg: 0.2, fLeg: 0.2 });

/** The plane, folded out of its own card and no bigger than that makes it: nose, tail, root of the tail and keel, character pixels, y down. */
export const PLANE: { readonly n: XY; readonly t: XY; readonly r: XY; readonly k: XY; readonly face: XY } = { n: [49, -31], t: [-38, -61], r: [-38, -36], k: [-24, -12], face: [-12, -45.5] };
/** What it turns about in the air, character pixels, y down */
const MIDDLE: XY = [2, -40];

/** How the paper plane lies in the air */
export interface Flying {
  /** Share of its length to be seen: 1 side on, next to nothing where it turns towards you or away */
  readonly fore: number;
  /** Nose down, radians (all the way round in a loop) */
  readonly pitch: number;
  /** 0 still sitting on the ground, 1 in the air */
  readonly air: number;
}

const up = ([x, y]: XY): XY => [x / K, -y / K];
const minus = (a: XY, b: XY): XY => [a[0] - b[0], a[1] - b[1]];
const mix = (a: XY, b: XY, t: number): XY => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];

/** The dart standing on its tail, folded in half: half as wide as this at the bottom */
const DART_HALF = 62;
const TOP = 496;
const DART_MIDDLE: XY = [0, 250];
const CENTRE = up(MIDDLE);
/** Each corner of the plane about its middle, nose forward: as the dart leaves it, and opened out */
const LOCAL: Readonly<Record<'n' | 't' | 'r' | 'k', readonly [XY, XY]>> = {
  n: [[TOP - DART_MIDDLE[1], 0], minus(up(PLANE.n), CENTRE)],
  t: [[-242, DART_HALF], minus(up(PLANE.t), CENTRE)],
  r: [[-242, 0], minus(up(PLANE.r), CENTRE)],
  k: [[-242, -DART_HALF], minus(up(PLANE.k), CENTRE)],
};

const overshoot = (t: number): number => (t >= 1 ? 1 : 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2);

/** The last fold: how far over the dart has come, and how far its wing is open */
function opening(q: number): { readonly over: number; readonly open: number } {
  const t = clamp((q - HALVED) / (1 - HALVED), 0, 1);
  return { over: overshoot(clamp(t / 0.8, 0, 1)), open: overshoot(clamp((t - 0.2) / 0.8, 0, 1)) };
}

type Corner = keyof typeof LOCAL;
const CORNER_NAMES: ReadonlyArray<Corner> = ['n', 't', 'r', 'k'];
/** Its lowest corner clears the ground by its ink */
const RESTS_AT = 8;

/** A point given about the plane's middle, turned the way the plane lies */
function turnedBy(p: XY, q: number, fly: Flying): XY {
  const { over } = opening(q);
  const a = 90 * D2R * (1 - over) - fly.pitch;
  const c = mix(DART_MIDDLE, CENTRE, over);
  const x = p[0] * lerp(1, fly.fore, over);
  return [c[0] + x * Math.cos(a) - p[1] * Math.sin(a), c[1] + x * Math.sin(a) + p[1] * Math.cos(a)];
}

/** And where that is: until it takes off it lies on the ground, whichever way it is turned */
function lay(p: XY, q: number, fly: Flying): XY {
  const at = turnedBy(p, q, fly);
  if (fly.air >= 1) return at;
  const { open } = opening(q);
  const low = Math.min(...CORNER_NAMES.map((c) => turnedBy(mix(...LOCAL[c], open), q, fly)[1]));
  return [at[0], at[1] + (RESTS_AT - low) * (1 - fly.air)];
}

/** Where a corner of the plane is */
const corner = (name: Corner, q: number, fly: Flying): XY => lay(mix(...LOCAL[name], opening(q).open), q, fly);

/** Where a point of the finished plane (character pixels, y down) is by now, having set out from `from` on the figure */
export function carried(from: XY, to: XY, q: number, fly: Flying): XY {
  return mix(from, lay(minus(up(to), CENTRE), Math.max(q, HALVED), fly), along(q));
}

/** As a plane it trails its ribbon from the end of the wing, this far up from the root of the tail */
const TIED = 0.35;

/** Where the ribbon's knot is, having set out from `from`: down the side of the sheet with the shoulder the folds leave, to the tail */
export function knotAt(from: XY, q: number, fly: Flying): XY {
  if (q >= HALVED) return mix(corner('r', q, fly), corner('t', q, fly), lerp(1, TIED, opening(q).open));
  // it slides down the edge that is turning over, and is at the shoulder before that has gone behind
  const { a, side } = sheetAt(q);
  const y = lerp(from[1], side, clamp(a * 2, 0, 1));
  return a < 0.5 ? turned([lerp(from[0], -154, clamp(a * 2, 0, 1)), y], a) : sheetAt(q).shoulder;
}

/** How far along it is from figure to plane, once the arms and legs are in: 0..1 */
export const along = (q: number): number => sm((q - TUCKED) / (1 - TUCKED));

/** The outline of whatever it is folded to by now, for its bounds */
export function foldedCorners(q: number, fly: Flying): XY[] {
  if (q >= HALVED) return CORNER_NAMES.map((c) => corner(c, q, fly));
  return sheetAt(q).line;
}

/** Where the clip has got to, down the slope, when the sheet is folded in half: this far out from the middle, of 154 */
const HELD = 104;

/** A point of a top corner as that turns over its crease, from (0, TOP) to (154, 341), `a` of the way round */
function turned([x, y]: XY, a: number): XY {
  const d = (Math.abs(x) + (y - TOP)) / 2;
  return [Math.sign(x) * (Math.abs(x) - 2 * a * d), y - 2 * a * d];
}

/** The sheet with its corners coming back and its two halves coming together: outline, the corners on their way, and how much of its width is left */
function sheetAt(q: number): { readonly line: XY[]; readonly ears: ReadonlyArray<ReadonlyArray<XY>>; readonly wide: number; readonly a: number; readonly side: number; readonly shoulder: XY; readonly slope: XY } {
  const a = sm((q - TUCKED) / (CORNERS - TUCKED));
  const h = sm((q - CORNERS) / (HALVED - CORNERS));
  const wide = lerp(1, DART_HALF / 153, h);
  // the shoulders the first fold leaves run down the sides into the dart's long edges
  const side = lerp(341, 14, h);
  const notch = lerp(60, 8, h);
  const at = (x: number, y: number): XY => [x * wide, y];
  const half = (s: 1 | -1): XY[] => [at(s * 154, side), at(s * 153, Math.min(side, 130)), at(s * 152, 8), at(s * 50 * (1 - h), 8), at(s * 5 * (1 - h), notch)];
  const line = [at(0, TOP), ...half(1), ...half(-1).reverse()];
  // a corner turns over its crease and away behind the sheet: seen shrinking to the crease, then gone
  const folds = (x: number, y: number): XY => turned([x, y], a);
  const ears = a < 0.5 ? [[at(0, TOP), folds(104, TOP), folds(118, 494), folds(131, 490), folds(141, 481), folds(149, 450), at(154, 341)], [at(0, TOP), folds(-158, TOP), at(-154, 341)]] : [];
  // where the clip holds on: near the top of the slope the first fold makes
  const out = h > 0 ? lerp(26, HELD, h) : lerp(-CLIP_AT[0], 26, a);
  return { line, ears, wide, a, side, shoulder: at(-154, side), slope: at(-out, TOP - a * out * ((TOP - side) / 154)) };
}

/** Lying flat to be printed on the wing */
const FACING: Figure = solve({ ...REST, yaw: 0 });
const PRINTED: Figure = solve(SHEET);

export function drawFolded(ctx: CanvasRenderingContext2D, q: number, fly: Flying, face: FaceState, b: Brush): void {
  ctx.lineJoin = 'round';
  ctx.strokeStyle = b.rim ? b.rim.color : COLORS.ink;
  ctx.lineWidth = b.ink + (b.rim ? 2 * b.rim.width : 0);
  const part = (p: ReadonlyArray<XY>, paper: string): void => {
    polygon(ctx, p);
    ctx.fillStyle = b.rim ? b.rim.color : paper;
    ctx.fill();
    ctx.stroke();
  };
  if (q < HALVED) {
    const { line, ears, wide } = sheetAt(q);
    for (const e of ears) part(e, COLORS.shade);
    part(line, COLORS.paper);
    if (b.rim) return;
    ctx.save();
    polygon(ctx, line);
    ctx.clip();
    ctx.fillStyle = COLORS.ink;
    for (const f of FOLD_LINES) {
      polygon(ctx, f.map(([x, y]) => [x * wide, y + SHEET.hip]));
      ctx.fill();
    }
    if (wide < 0.99) {
      // the half that comes round is in shadow
      ctx.globalAlpha = 1 - wide;
      ctx.fillStyle = COLORS.shade;
      ctx.fillRect(0, -100, 400, 700);
      ctx.globalAlpha = 1;
    }
    ctx.scale(wide, 1);
    drawFace(ctx, PRINTED, face, b.face);
    ctx.restore();
    polygon(ctx, line);
    ctx.stroke();
    return;
  }
  const [n, t, r, k] = (['n', 't', 'r', 'k'] as const).map((c) => corner(c, q, fly)) as [XY, XY, XY, XY];
  part([n, r, k], COLORS.shade);
  part([n, t, r], COLORS.paper);
  if (b.rim) return;
  // its face, printed on the wing, comes into sight as that opens
  const { open } = opening(q);
  if (open < 0.3) return;
  ctx.save();
  polygon(ctx, [n, t, r]);
  ctx.clip();
  const at = lay(minus(up(PLANE.face), CENTRE), q, fly);
  ctx.translate(at[0], at[1]);
  ctx.rotate(90 * D2R * (1 - opening(q).over) - fly.pitch);
  ctx.scale(fly.fore, 1);
  ctx.rotate(-4 * D2R);
  ctx.scale(0.76, 0.63 * Math.min(1, open));
  ctx.translate(0, -(111 + 325));
  drawFace(ctx, FACING, face, b.face);
  ctx.restore();
  polygon(ctx, [n, t, r]);
  ctx.stroke();
}

/** How far along the wing's edge from the tail the clip ends up */
const CLIPPED = 0.14;

/** The paper clip holds on to the edge all the way: from the top of the card, down the slope, to the tail end of the wing, lying back along it. */
export function drawClip(ctx: CanvasRenderingContext2D, q: number, fly: Flying, b: Brush): void {
  const w = sm((q - CORNERS) / (1 - CORNERS));
  const at = q < HALVED ? sheetAt(q).slope : mix(corner('t', q, fly), corner('n', q, fly), lerp(1 - HELD / 154, CLIPPED, opening(q).open));
  const edge = Math.atan2(PLANE.t[1] - PLANE.n[1], PLANE.n[0] - PLANE.t[0]);
  const a = lerp(0, edge + 62 * D2R - fly.pitch, w);
  const size = lerp(1, 0.72, w);
  const cs = Math.cos(a) * size;
  const sn = Math.sin(a) * size;
  drawWire(ctx, ([x, y]) => [at[0] + lerp(1, fly.fore, w) * (cs * x - sn * y), at[1] + sn * x + cs * y], b);
}
