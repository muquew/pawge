/**
 * Pixel Chameleon sprite: Pixel Frog's Pixel Adventure 2 chameleon (CC0, art/CREDITS.md), turned to face right.
 *
 * The original frames (idle, run, tongue, hit) are used as drawn. Every other pose is made the way a pixel
 * artist extends a sheet: by editing those frames (folding the legs under to sit, stretching them to leap,
 * lifting a foot, turning the whole sprite on its side to climb) and re-sealing the outline wherever an edit
 * opens it. Nothing is drawn from geometry.
 *
 * Both eyes are lifted out of the body frames into overlays, so blinking, sleep and expressions reshape them
 * on any frame. Frames whose eyes PA2 already drew shut or squinting (the tongue shot, the hit) keep them.
 *
 * Colours: outline, base green, shade teal and casque pink are palette tokens; the other greens, teals, pinks
 * and violets are the original colours, marked to follow camouflage, so the sprite looks exactly like the
 * sheet until it changes colour, and then the whole body (eyes excepted) turns into the page colour.
 */
import type { CharacterSpec, ContactMarker } from '@pawge/contracts';
import { encodePixelFrame, type FrameClip, type PixelColor, type PixelExpression, type PixelPackV1 } from '@pawge/kit-render-2d';
import { PA2_FRAMES, PA2_H, PA2_W } from './pa2-frames.js';

/** Frame canvas (logical pixels) and where the original 56×38 frame sits on it. */
export const FRAME_W = 72;
export const FRAME_H = 44;
const OX = 14;
const OY = 6;
/** Foot anchor: between the two feet, on the ground line. */
export const ANCHOR = { x: 37, y: 44 } as const;

/** Palette index of each sheet character (0 = transparent). Order matches CHAMELEON_PIXEL_PALETTE. */
const INDEX: Readonly<Record<string, number>> = { '.': 0, '#': 1, g: 2, G: 3, t: 4, T: 5, p: 6, P: 7, q: 8, m: 9, v: 10, w: 11 };
const OUTLINE = 1;
const GREEN = 2;
const WHITE = 11;
/** Body greens (base, highlight, shade, dark) and the tail pinks used when re-laying the tail */
const GREENS: ReadonlySet<number> = new Set([2, 3, 4, 5]);
const PINK = 6;
const PINK_DARK = 7;

export const CHAMELEON_PIXEL_PALETTE: ReadonlyArray<PixelColor> = [
  { token: 'outline' },
  { token: 'base' },
  { color: '#64d88c', camo: true },
  { token: 'shade' },
  { color: '#11596e', camo: true },
  { token: 'accent' },
  { color: '#ea71bd', camo: true },
  { color: '#fbcdd6', camo: true },
  { color: '#ba3faf', camo: true },
  { color: '#7a2996', camo: true },
  { color: '#ffffff' },
];

/** Long tongue (drawn by the tongue prop, not part of the sprite): PA2's tongue pinks with a violet underside. */
export const TONGUE_COLOR = '#ea71bd';
export const TONGUE_DARK = '#7a2996';
export const TONGUE_LIGHT = '#fbcdd6';

// ———————————————— pixel grid ————————————————

class Grid {
  readonly px: Uint8Array;

  constructor(px?: Uint8Array) {
    this.px = px ?? new Uint8Array(FRAME_W * FRAME_H);
  }

  static of(name: string): Grid {
    const src = PA2_FRAMES[name];
    if (!src) throw new Error(`PA2 frame ${name} missing`);
    const g = new Grid();
    for (let y = 0; y < PA2_H; y++) {
      const row = src[y] ?? '';
      for (let x = 0; x < PA2_W && x < row.length; x++) g.put(x + OX, y + OY, INDEX[row[x] ?? '.'] ?? 0);
    }
    return g;
  }

  at(x: number, y: number): number {
    return x < 0 || y < 0 || x >= FRAME_W || y >= FRAME_H ? 0 : (this.px[y * FRAME_W + x] ?? 0);
  }

  put(x: number, y: number, c: number): void {
    if (x >= 0 && y >= 0 && x < FRAME_W && y < FRAME_H) this.px[y * FRAME_W + x] = c;
  }

  clone(): Grid {
    return new Grid(this.px.slice());
  }

  bbox(): { x0: number; y0: number; x1: number; y1: number } {
    let x0 = FRAME_W;
    let y0 = FRAME_H;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < FRAME_H; y++)
      for (let x = 0; x < FRAME_W; x++)
        if (this.at(x, y) !== 0) {
          x0 = Math.min(x0, x);
          y0 = Math.min(y0, y);
          x1 = Math.max(x1, x);
          y1 = Math.max(y1, y);
        }
    return { x0, y0, x1, y1 };
  }
}

/** Move the whole sprite. */
function shift(g: Grid, dx: number, dy: number): Grid {
  const out = new Grid();
  for (let y = 0; y < FRAME_H; y++) for (let x = 0; x < FRAME_W; x++) out.put(x + dx, y + dy, g.at(x, y));
  return out;
}

/** Rebuild the rows: row y of the result takes row map(y) of the source (null = empty). */
function remapRows(g: Grid, map: (y: number) => number | null): Grid {
  const out = new Grid();
  for (let y = 0; y < FRAME_H; y++) {
    const s = map(y);
    if (s === null) continue;
    for (let x = 0; x < FRAME_W; x++) out.put(x, y, g.at(x, s));
  }
  return out;
}

/** Close the outline wherever an edit left a coloured pixel touching transparency. */
function seal(g: Grid): Grid {
  const out = g.clone();
  for (let y = 0; y < FRAME_H; y++)
    for (let x = 0; x < FRAME_W; x++) {
      if (g.at(x, y) !== 0) continue;
      const n = [g.at(x - 1, y), g.at(x + 1, y), g.at(x, y - 1), g.at(x, y + 1)];
      if (n.some((c) => c !== 0 && c !== OUTLINE)) out.put(x, y, OUTLINE);
    }
  return out;
}

/** Remove `n` rows just above the feet: the body settles onto folded legs (rows above move down). */
function fold(g: Grid, n: number): Grid {
  const bottom = g.bbox().y1;
  return seal(remapRows(g, (y) => (y === bottom ? bottom : y < bottom ? y - n : null)));
}

/** Insert `n` copies of the leg row above the feet: the legs straighten and the body rises. */
function stretch(g: Grid, n: number): Grid {
  const bottom = g.bbox().y1;
  const leg = bottom - 1;
  return remapRows(g, (y) => (y >= bottom ? y : y >= leg - n + 1 ? leg : y + n));
}

/** Erase every pixel at or right of column x inside rows y0..y1 (a baked tongue that the prop now draws). */
function cutRight(g: Grid, x: number, y0: number, y1: number): Grid {
  const out = g.clone();
  for (let y = y0; y <= y1; y++) for (let c = x; c < FRAME_W; c++) out.put(c, y, 0);
  return seal(out);
}

/** Mirror around the anchor (facing the other way, e.g. turning its back). */
function mirror(g: Grid): Grid {
  const out = new Grid();
  for (let y = 0; y < FRAME_H; y++) for (let x = 0; x < FRAME_W; x++) out.put(2 * ANCHOR.x - 1 - x, y, g.at(x, y));
  return out;
}

/**
 * Turn the sprite a quarter turn and stand the result on the ground line.
 * 'up' (counter-clockwise): head up, feet toward the right, for clinging to a wall on the right; the feet
 * edge lands `reach` pixels right of the anchor (the locomotion hugs the wall a little inside the body).
 * 'down' (clockwise): head down, tail up, for hanging by the tail.
 */
function quarter(g: Grid, dir: 'up' | 'down', reach = 0): Grid {
  const b = g.bbox();
  const w = b.x1 - b.x0 + 1;
  const h = b.y1 - b.y0 + 1;
  const out = new Grid();
  // rotated size: h wide, w tall
  const left = dir === 'up' ? ANCHOR.x + reach - h : ANCHOR.x - Math.round(h / 2);
  const top = FRAME_H - w;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = g.at(b.x0 + x, b.y0 + y);
      if (c === 0) continue;
      if (dir === 'up') out.put(left + y, top + (w - 1 - x), c);
      else out.put(left + (h - 1 - y), top + x, c);
    }
  return out;
}

/**
 * Tail hang: on a head-down frame (see quarter), the tail curl above the body becomes a hook over the anchor and
 * a straight run of tail (PA2's tail cross-section, repeated) joins it to the body, so the whole length hangs from it.
 */
function hookTail(g: Grid, dx = 5): Grid {
  let c0 = FRAME_H;
  let body = FRAME_H;
  for (let y = 0; y < FRAME_H; y++)
    for (let x = 0; x < FRAME_W; x++) {
      const c = g.at(x, y);
      if (c === 0) continue;
      c0 = Math.min(c0, y);
      if (GREENS.has(c)) body = Math.min(body, y);
    }
  body -= 1; // the outline row on top of the body
  const base = body - 1; // last row of tail above it
  const out = new Grid();
  for (let y = 0; y < FRAME_H; y++)
    for (let x = 0; x < FRAME_W; x++) {
      const c = g.at(x, y);
      if (c === 0) continue;
      if (y >= body) out.put(x, y, c);
      else if (y < base) out.put(x + dx, y - c0, c);
    }
  const leftOf = (row: number): number => {
    for (let x = 0; x < FRAME_W; x++) if (g.at(x, row) !== 0) return x;
    return 0;
  };
  const hookBottom = base - 1 - c0;
  const bottomLeft = leftOf(base);
  const topLeft = leftOf(base - 1) + dx;
  const n = base - hookBottom;
  const O = OUTLINE;
  const P = PINK_DARK;
  const p = PINK;
  for (let i = 0; i < n; i++) {
    const y = hookBottom + 1 + i;
    const left = Math.round(topLeft + ((bottomLeft - topLeft) * (i + 1)) / n);
    const row = y < base ? [O, P, p, p, p, O] : [O, P, P, P, P, O];
    row.forEach((c, k) => out.put(left + k, y, c));
  }
  return out;
}

// ———————————————— eyes ————————————————

/** Near eye origin (top-left of its white) in the reference frame, and the far eye relative to it. */
const EYE_REF = { x: 19 + OX, y: 18 + OY } as const;
const FAR = { x: 15, y: -3 } as const;

/** Lift both eye whites out of a frame (sockets filled like a shut PA2 eye); returns the face offset. */
function liftEyes(g: Grid): { readonly grid: Grid; readonly face: readonly [number, number] } | null {
  const seen = new Uint8Array(FRAME_W * FRAME_H);
  const parts: Array<{ cells: Array<readonly [number, number]>; x0: number; y0: number }> = [];
  for (let y = 0; y < FRAME_H; y++)
    for (let x = 0; x < FRAME_W; x++) {
      if (g.at(x, y) !== WHITE || seen[y * FRAME_W + x] === 1) continue;
      const cells: Array<readonly [number, number]> = [];
      const stack: Array<readonly [number, number]> = [[x, y]];
      seen[y * FRAME_W + x] = 1;
      while (stack.length > 0) {
        const p = stack.pop();
        if (!p) break;
        cells.push(p);
        for (const [nx, ny] of [[p[0] + 1, p[1]], [p[0] - 1, p[1]], [p[0], p[1] + 1], [p[0], p[1] - 1]] as const) {
          if (g.at(nx, ny) !== WHITE || seen[ny * FRAME_W + nx] === 1) continue;
          seen[ny * FRAME_W + nx] = 1;
          stack.push([nx, ny]);
        }
      }
      parts.push({ cells, x0: Math.min(...cells.map((c) => c[0])), y0: Math.min(...cells.map((c) => c[1])) });
    }
  if (parts.length === 0) return null;
  parts.sort((a, b) => b.cells.length - a.cells.length);
  const near = parts[0];
  if (!near) return null;
  const out = g.clone();
  for (const p of parts) for (const [x, y] of p.cells) out.put(x, y, GREEN);
  return { grid: out, face: [near.x0 - EYE_REF.x, near.y0 - EYE_REF.y] };
}

/** Eye shapes, drawn over the socket. '.' leaves the socket showing. Rows start at the eye origin. */
interface EyeShape {
  readonly near: ReadonlyArray<string>;
  readonly far: ReadonlyArray<string>;
  /** Row of the near shape that lines up with the eye origin (shapes that reach above it). */
  readonly top?: number;
}

const EYES: Readonly<Record<string, EyeShape>> = {
  open: { near: ['wwwwwwww', '.wwwwww.', '..wwww..'], far: ['ww', 'w.', 'w.'] },
  wide: { near: ['.TwwwwT.', 'wwwwwwww', '.wwwwww.', '..wwww..'], far: ['ww', 'ww', 'w.'], top: 1 },
  half: { near: ['TTTTTTTT', '.wwwwww.', '..wwww..'], far: ['TT', 'w.', 'w.'] },
  low: { near: ['gggggggg', '.TTTTTT.', '..wwww..'], far: ['gg', 'T.', 'w.'] },
  glare: { near: ['TTTTTTTT', '.TTTwww.', '..wwww..'], far: ['TT', 'T.', 'w.'] },
  worried: { near: ['wwwwTTTT', '.wwwwwT.', '..wwww..'], far: ['TT', 'w.', 'w.'] },
  arc: { near: ['.wwwwww.', '.w....w.', '........'], far: ['ww', '..', '..'] },
  cross: { near: ['.ww..ww.', '...ww...', '.ww..ww.'], far: ['w.', '.w', '..'] },
  shut: { near: ['........', '.TTTTTT.', '........'], far: ['gg', 'T.', 'g.'] },
};

/** Expression → eye shape, cheek blush, and a mouth detail (x-blep pokes the tongue tip out). */
const EXPRESSIONS: Readonly<Record<string, { readonly eyes: keyof typeof EYES; readonly blush?: boolean; readonly blep?: boolean }>> = {
  neutral: { eyes: 'open' },
  happy: { eyes: 'arc' },
  joy: { eyes: 'arc', blush: true },
  curious: { eyes: 'wide' },
  focused: { eyes: 'half' },
  surprised: { eyes: 'wide' },
  shy: { eyes: 'low', blush: true },
  sleepy: { eyes: 'low' },
  annoyed: { eyes: 'glare' },
  sad: { eyes: 'worried' },
  dizzy: { eyes: 'cross' },
  love: { eyes: 'arc', blush: true },
  'x-sneaky': { eyes: 'half' },
  'x-blep': { eyes: 'open', blep: true },
};

export const CHAMELEON_EXPRESSIONS: ReadonlyArray<string> = Object.keys(EXPRESSIONS);

/** Paint a small char pattern into an overlay grid at (x, y). */
function stamp(g: Grid, rows: ReadonlyArray<string>, x: number, y: number): void {
  rows.forEach((row, dy) => {
    for (let dx = 0; dx < row.length; dx++) {
      const ch = row[dx] ?? '.';
      if (ch !== '.') g.put(x + dx, y + dy, INDEX[ch] ?? 0);
    }
  });
}

function eyeOverlay(shape: EyeShape, which: 'near' | 'far'): Grid {
  const g = new Grid();
  const top = shape.top ?? 0;
  if (which === 'near') stamp(g, shape.near, EYE_REF.x, EYE_REF.y - top);
  else stamp(g, shape.far, EYE_REF.x + FAR.x, EYE_REF.y + FAR.y);
  return g;
}

// ———————————————— frames ————————————————

interface Built {
  readonly grid: Grid;
  readonly face: readonly [number, number];
  /** Mouth (tongue root) in canvas pixels: the front of the lips. */
  readonly mouth: readonly [number, number];
  /** The eyes were lifted out (overlays draw them) rather than left as PA2 drew them. */
  readonly lifted: boolean;
}

/** Front of the lips: the last violet lip pixel, one row down (the seam between the lips). */
function mouthOfGrid(g: Grid): readonly [number, number] {
  let best: readonly [number, number] | null = null;
  for (let y = 0; y < FRAME_H; y++) for (let x = 0; x < FRAME_W; x++) if (g.at(x, y) === INDEX['v'] && (!best || x >= best[0])) best = [x, y];
  return best ? [best[0] + 1, best[1]] : [ANCHOR.x + 12, ANCHOR.y - 18];
}

function build(grid: Grid, liftEyesToo = true): Built {
  const mouth = mouthOfGrid(grid);
  if (!liftEyesToo) return { grid, face: [0, 0], mouth, lifted: false };
  const l = liftEyes(grid);
  return l ? { grid: l.grid, face: l.face, mouth, lifted: true } : { grid, face: [0, 0], mouth, lifted: false };
}

const I = (n: number): Grid => Grid.of(`idle${String(n).padStart(2, '0')}`);
const RN = (n: number): Grid => Grid.of(`run${String(n).padStart(2, '0')}`);
const TG = (n: number): Grid => Grid.of(`tongue${String(n).padStart(2, '0')}`);
const HT = (n: number): Grid => Grid.of(`hit${String(n).padStart(2, '0')}`);
const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

interface ClipSpec {
  readonly frames: ReadonlyArray<() => Built>;
  readonly ms: number | ReadonlyArray<number>;
  readonly loop?: boolean;
  readonly gait?: boolean;
  readonly markers?: Partial<Record<ContactMarker, number | ReadonlyArray<number>>>;
  readonly eyes?: 'open' | 'closed' | 'hidden';
  readonly mouth?: 'baked';
  readonly look?: ReadonlyArray<ReadonlyArray<readonly [number, number]>>;
}

const f = (g: () => Grid, lift = true) => (): Built => build(g(), lift);

/** Sitting: legs folded under, breathing by a pixel. */
const sitting = (n: number, down: number): (() => Built) => f(() => shift(fold(I(n), 2), 0, down));

/** All clips: the 18 core poses, the action poses the skills use and the four private poses. */
export const CHAMELEON_CLIPS: Readonly<Record<string, ClipSpec>> = {
  idle: { frames: range(13).map((n) => f(() => I(n))), ms: 90 },
  walk: { frames: range(8).map((n) => f(() => RN(n))), ms: 85, gait: true, markers: { footDown: [1, 5] } },
  run: { frames: range(8).map((n) => f(() => RN(n))), ms: 55, gait: true, markers: { footDown: [1, 5] } },
  jump: { frames: [f(() => stretch(I(0), 2)), f(() => stretch(I(1), 2))], ms: 140 },
  fall: { frames: [f(() => stretch(RN(2), 1)), f(() => stretch(RN(3), 1))], ms: 140 },
  land: { frames: [f(() => fold(I(0), 2)), f(() => fold(I(0), 1)), f(() => I(0))], ms: [90, 90, 120], loop: false, markers: { landImpact: 0 } },
  climb: { frames: range(8).map((n) => f(() => quarter(RN(n), 'up', 7), false)), ms: 85, gait: true, markers: { footDown: [1, 5] } },
  hang: { frames: range(4).map((n) => f(() => quarter(I(n * 3), 'down'), false)), ms: 260 },
  sit: { frames: [sitting(0, 0), sitting(4, 0), sitting(8, 0), sitting(4, 0)], ms: 320 },
  lie: { frames: [sitting(0, 1), sitting(6, 1)], ms: 700 },
  sleep: { frames: [sitting(0, 1), sitting(0, 1), sitting(6, 1), sitting(6, 1)], ms: 520 },
  dragged: { frames: [f(() => HT(2), false), f(() => HT(3), false), f(() => HT(4), false), f(() => HT(3), false)], ms: 120, eyes: 'hidden' },
  thrown: { frames: [f(() => HT(2), false), f(() => HT(3), false)], ms: 100, eyes: 'hidden' },
  dizzy: { frames: [f(() => HT(3), false), f(() => shift(HT(3), 1, 0), false), f(() => HT(4), false), f(() => shift(HT(3), -1, 0), false)], ms: 150, eyes: 'hidden' },
  peek: { frames: [f(() => fold(I(0), 2)), f(() => fold(I(1), 2))], ms: 500 },
  coverEyes: { frames: [f(() => fold(HT(4), 1), false), f(() => fold(HT(4), 2), false)], ms: 600, eyes: 'hidden' },
  turnAway: { frames: [f(() => mirror(fold(HT(3), 1)), false), f(() => mirror(fold(HT(3), 2)), false)], ms: 600, eyes: 'hidden' },
  interrupted: { frames: [f(() => HT(2), false), f(() => HT(3), false), f(() => I(0))], ms: [90, 120, 160], loop: false, eyes: 'hidden' },
  // —— action poses ——
  // Wave: the arms are tucked under the head, so it says hello the way it cheers, with a little hop
  wave: { frames: [f(() => I(0)), f(() => shift(stretch(I(1), 1), 0, -1)), f(() => shift(stretch(I(2), 1), 0, -2)), f(() => shift(stretch(I(3), 1), 0, -1))], ms: 120 },
  cheer: { frames: [f(() => RN(1)), f(() => shift(stretch(RN(2), 1), 0, -2)), f(() => shift(stretch(RN(3), 1), 0, -3)), f(() => shift(RN(4), 0, -1))], ms: 120 },
  stretch: { frames: [f(() => HT(4), false), f(() => stretch(HT(4), 1), false), f(() => stretch(HT(4), 2), false), f(() => stretch(HT(4), 2), false)], ms: [160, 160, 260, 400], eyes: 'hidden' },
  look: { frames: range(13).map((n) => f(() => I(n))), ms: 120 },
  read: { frames: [sitting(0, 0), sitting(6, 0)], ms: 600 },
  shrug: { frames: [f(() => I(0)), f(() => stretch(I(4), 1)), f(() => stretch(I(8), 1))], ms: [120, 260, 260], loop: false },
  windup: { frames: [f(() => TG(1), false), f(() => TG(2), false)], ms: [140, 400], loop: false, eyes: 'hidden' },
  stomp: { frames: [f(() => stretch(I(0), 1)), f(() => stretch(I(0), 2)), f(() => stretch(I(0), 2)), f(() => fold(I(0), 2)), f(() => fold(I(0), 1))], ms: [90, 90, 70, 90, 160], loop: false, markers: { footDown: 3 } },
  press: { frames: [f(() => stretch(I(0), 1)), f(() => fold(I(0), 2)), f(() => fold(I(0), 1))], ms: [100, 120, 160], loop: false, markers: { handHit: 1 } },
  push: { frames: [f(() => TG(3), false), f(() => TG(4), false), f(() => TG(5), false)], ms: [120, 200, 200], loop: false, markers: { handHit: 1 }, eyes: 'hidden' },
  pull: { frames: [f(() => TG(9), false), f(() => shift(TG(9), -1, 0), false)], ms: 140, markers: { grabClose: 0 }, eyes: 'hidden', mouth: 'baked' },
  grab: { frames: [f(() => TG(3), false), f(() => TG(4), false), f(() => TG(5), false), f(() => TG(5), false)], ms: [100, 120, 160, 300], loop: false, markers: { grabClose: 2 }, eyes: 'hidden', mouth: 'baked' },
  carry: { frames: range(8).map((n) => f(() => RN(n))), ms: 85, gait: true, markers: { footDown: [1, 5] } },
  toss: { frames: [f(() => TG(5), false), f(() => TG(4), false), f(() => TG(3), false), f(() => I(0))], ms: [120, 90, 120, 220], loop: false, markers: { release: 2 }, eyes: 'hidden', mouth: 'baked' },
  catch: { frames: [f(() => TG(4), false), f(() => TG(5), false), f(() => TG(5), false), f(() => I(0))], ms: [120, 120, 120, 260], loop: false, markers: { grabClose: 2 }, eyes: 'hidden', mouth: 'baked' },
  kick: { frames: [f(() => stretch(I(0), 1)), f(() => fold(I(0), 2)), f(() => I(0))], ms: [100, 120, 160], loop: false, markers: { footDown: 1 } },
  lick: { frames: [f(() => TG(3), false), f(() => TG(5), false), f(() => TG(9), false), f(() => TG(9), false), f(() => TG(5), false)], ms: [100, 100, 260, 100, 200], loop: false, markers: { tongueReach: 1, tongueRetract: 3 }, eyes: 'hidden', mouth: 'baked' },
  // —— private poses ——
  'x-tongueShot': {
    frames: [
      f(() => TG(0), false),
      f(() => TG(1), false),
      f(() => TG(2), false),
      f(() => TG(5), false),
      f(() => cutRight(TG(6), 46 + OX, 22 + OY, 28 + OY), false),
      f(() => cutRight(TG(7), 46 + OX, 22 + OY, 28 + OY), false),
      f(() => cutRight(TG(8), 46 + OX, 22 + OY, 28 + OY), false),
      f(() => TG(9), false),
    ],
    ms: [140, 140, 120, 110, 90, 240, 180, 200],
    loop: false,
    markers: { tongueReach: 4, tongueRetract: 6 },
    eyes: 'hidden',
    mouth: 'baked',
  },
  'x-camoFreeze': { frames: [f(() => shift(fold(I(0), 2), 0, 1))], ms: 1000 },
  'x-eyeSwivel': {
    frames: range(8).map((n) => f(() => stretch(I(n), 1))),
    ms: 200,
    look: range(8).map((i): ReadonlyArray<readonly [number, number]> => [[-Math.cos((i / 8) * Math.PI * 2), -Math.sin((i / 8) * Math.PI * 2) * 0.9], [0, 0]]),
  },
  'x-tailHang': { frames: range(4).map((n) => f(() => hookTail(quarter(I(n * 3), 'down')), false)), ms: 260 },
};

class FrameTable {
  readonly frames: string[] = [];
  readonly #seen = new Map<string, number>();

  add(g: Grid): number {
    const data = encodePixelFrame(g.px, 4);
    const hit = this.#seen.get(data);
    if (hit !== undefined) return hit;
    this.frames.push(data);
    this.#seen.set(data, this.frames.length - 1);
    return this.frames.length - 1;
  }
}

/** Per pose, per clip frame: the mouth (tongue root) relative to the foot anchor, in asset pixels. */
const MOUTHS = new Map<string, ReadonlyArray<readonly [number, number]>>();

/** Mouth of a pose's frame, relative to the foot anchor (asset pixels); the standing mouth by default. */
export function chameleonMouth(pose?: string, frame = 0): readonly [number, number] {
  if (MOUTHS.size === 0) buildChameleonPixelPack(null);
  const m = (pose ? MOUTHS.get(pose)?.[frame] : undefined) ?? MOUTHS.get('idle')?.[0] ?? [12, -21];
  return m;
}

/** Build the PixelPack (pure computation; callers cache it). `character` limits the clips to its poses. */
export function buildChameleonPixelPack(character: CharacterSpec | null): PixelPackV1 {
  const table = new FrameTable();
  table.add(new Grid());
  const open = EYES['open'];
  const shut = EYES['shut'];
  if (!open || !shut) throw new Error('eye shapes missing');
  const eyeNear = table.add(eyeOverlay(open, 'near'));
  const eyeFar = table.add(eyeOverlay(open, 'far'));
  const shutNear = table.add(eyeOverlay(shut, 'near'));
  const shutFar = table.add(eyeOverlay(shut, 'far'));

  const expressions: Record<string, PixelExpression> = {};
  for (const [name, e] of Object.entries(EXPRESSIONS)) {
    const shape = EYES[e.eyes];
    if (!shape) continue;
    const over = new Grid();
    // Blush: two pink pixels on the teal cheek under the near eye
    if (e.blush === true) stamp(over, ['PP'], EYE_REF.x + 3, EYE_REF.y + 4);
    const mouth = new Grid();
    if (e.blep === true) stamp(mouth, ['P', 'p'], EYE_REF.x + 17, EYE_REF.y + 4);
    expressions[name] = {
      frame: table.add(over),
      x: 0,
      y: 0,
      over: true,
      pupils: [table.add(eyeOverlay(shape, 'near')), table.add(eyeOverlay(shape, 'far'))],
      mouth: { frame: table.add(mouth), x: 0, y: 0 },
    };
  }

  const poses = character ? new Set<string>(character.poses) : null;
  const clips: Record<string, FrameClip> = {};
  for (const [pose, spec] of Object.entries(CHAMELEON_CLIPS)) {
    if (poses && !poses.has(pose)) continue;
    const built = spec.frames.map((make) => make());
    const lifted = built.every((b) => b.lifted);
    clips[pose] = {
      frames: built.map((b) => table.add(b.grid)),
      durationMs: spec.ms,
      loop: spec.loop ?? true,
      drive: spec.gait === true ? 'gait' : 'time',
      ...(spec.markers ? { markers: spec.markers } : {}),
      face: built.map((b) => b.face),
      ...(spec.look ? { look: spec.look } : {}),
      // Frames that keep PA2's own eyes (shut in the hit, squinting in the tongue shot) take no eye overlay
      ...(spec.eyes ? { eyes: spec.eyes } : lifted ? {} : { eyes: 'hidden' as const }),
      ...(spec.mouth ? { mouth: spec.mouth } : {}),
    };
    MOUTHS.set(pose, built.map((b) => [b.mouth[0] - ANCHOR.x, b.mouth[1] - ANCHOR.y] as const));
  }

  return {
    format: 'pawge-pixel',
    version: 1,
    width: FRAME_W,
    height: FRAME_H,
    // 32 rows standing × 2 = 64 px (CharacterSpec.heightPx); the pipeline snaps to round(pixelScale × scale)
    pixelScale: 2,
    anchor: { x: ANCHOR.x, y: ANCHOR.y },
    bitsPerPixel: 4,
    palette: CHAMELEON_PIXEL_PALETTE,
    frames: table.frames,
    clips,
    expressions,
    eyes: [
      { x: EYE_REF.x + 4, y: EYE_REF.y + 1, frame: eyeNear, closed: shutNear, range: 1, independence: 0 },
      { x: EYE_REF.x + FAR.x, y: EYE_REF.y + FAR.y + 1, frame: eyeFar, closed: shutFar, range: 0, independence: 0 },
    ],
    paletteSweepSec: 0.55,
  };
}

/** Palette indices by sheet character (tests and Studio). */
export const CHAMELEON_PIXEL_INDEX: Readonly<Record<string, number>> = INDEX;
