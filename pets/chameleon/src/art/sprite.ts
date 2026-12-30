/**
 * Pixel Chameleon sprite: Pixel Frog's Pixel Adventure 2 chameleon (CC0, art/CREDITS.md), turned to face right.
 *
 * The original frames (idle, run, tongue, hit) are used as drawn. Every other pose is made the way a pixel
 * artist extends a sheet. Small changes are edits of those frames (folding the legs under to sit, stretching
 * them to leap), re-sealing the outline wherever an edit opens it. Poses that need a new silhouette (asleep,
 * climbing, hanging by the tail, frozen in camouflage, looking around, stomping) are drawn pixel by pixel on
 * the same grid in pawge-frames.ts, starting from PA2's own frames. Nothing is drawn from geometry.
 *
 * Both eyes are lifted out of the body frames into overlays, so blinking, sleep and expressions reshape them
 * on any frame. Frames whose eyes PA2 already drew shut or squinting (the tongue shot, the hit) keep them.
 *
 * Colours: outline, base green, shade teal and casque pink are palette tokens; the other greens, teals, pinks
 * and violets are the original colours, marked to follow camouflage, so the sprite looks exactly like the
 * sheet until it changes colour, and then the whole body (eyes excepted) turns into the page colour.
 */
import type { CharacterSpec, ContactMarker } from '@pawge/contracts';
import { encodePixelFrame, type EyeMode, type FrameClip, type PixelColor, type PixelExpression, type PixelPackV1 } from '@pawge/kit-render-2d';
import { PIXEL_SCALE } from '../size.js';
import { PA2_FRAMES, PA2_H, PA2_W } from './pa2-frames.js';
import { PAWGE_FRAMES } from './pawge-frames.js';

/** One camouflage colour wave from head to tail: slow enough to be seen crossing the body, not a blink (the skill waits for it) */
export const CAMO_WAVE_SEC = 1.1;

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

// Mood colours tint the greens only; the ink line, the pink casque and tail keep their colours (mood: false)
// unless it really camouflages
export const CHAMELEON_PIXEL_PALETTE: ReadonlyArray<PixelColor> = [
  { token: 'outline', mood: false },
  { token: 'base' },
  { color: '#64d88c', camo: true },
  { token: 'shade' },
  { color: '#11596e', camo: true },
  { token: 'accent', mood: false },
  { color: '#ea71bd', camo: true, mood: false },
  { color: '#fbcdd6', camo: true, mood: false },
  { color: '#ba3faf', camo: true, mood: false },
  { color: '#7a2996', camo: true, mood: false },
  // the whites of the eyes: they keep their colour, but on a white card they are toned down, or they'd be gone
  { color: '#ffffff', apart: true },
];

/**
 * Long tongue (drawn by the tongue prop, not part of the sprite), in PA2's own tongue colours: a pink core inside the
 * sprite's ink outline, and a sticky ball whose far half catches the light. Fixed colours: the tongue keeps them
 * while the body camouflages.
 */
export const TONGUE_COLOR = '#ea71bd';
export const TONGUE_LIGHT = '#f89cc0';
/** The glint on the sticky ball (PA2's palest pink). */
export const TONGUE_SHINE = '#fbcdd6';
/** The sprite's ink (palette token "outline"): the tongue's outline is the same line as the body's. */
export const TONGUE_OUTLINE = '#211f30';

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

  /** A frame Pawge added on PA2's grid (pawge-frames.ts): already full-frame, no offset. */
  static added(name: string): Grid {
    const src = PAWGE_FRAMES[name];
    if (!src) throw new Error(`added frame ${name} missing`);
    const g = new Grid();
    for (let y = 0; y < FRAME_H; y++) {
      const row = src[y] ?? '';
      for (let x = 0; x < FRAME_W && x < row.length; x++) g.put(x, y, INDEX[row[x] ?? '.'] ?? 0);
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

/**
 * Lean the body: row y moves round((pivot - y) * k) pixels forward (k > 0) or back (k < 0), at most `cap` pixels;
 * the feet stay put. With a cap the whole head moves as one block (eyes and casque keep their shape) and only the
 * neck, torso and legs slant.
 */
function lean(g: Grid, k: number, pivot = ANCHOR.y - 2, cap = Infinity): Grid {
  const out = new Grid();
  for (let y = 0; y < FRAME_H; y++) {
    const r = Math.round((pivot - y) * k);
    const s = Math.sign(r) * Math.min(cap, Math.abs(r));
    for (let x = 0; x < FRAME_W; x++) out.put(x + s, y, g.at(x, y));
  }
  return out;
}

/** Drop stray outline pixels that no longer touch any colour (left behind by an edit). */
function tidy(g: Grid): Grid {
  const out = g.clone();
  for (let y = 0; y < FRAME_H; y++)
    for (let x = 0; x < FRAME_W; x++) {
      if (g.at(x, y) !== OUTLINE) continue;
      let lone = true;
      for (let dy = -1; dy <= 1 && lone; dy++) for (let dx = -1; dx <= 1; dx++) if (g.at(x + dx, y + dy) > OUTLINE) lone = false;
      if (lone) out.put(x, y, 0);
    }
  return out;
}

/** Ink in every enclosed see-through hole from row y0 down (a slit between two legs that opens and shuts as the frame leans). */
function plug(g: Grid, y0: number): Grid {
  const out = g.clone();
  const outside = new Uint8Array(FRAME_W * FRAME_H);
  const stack: Array<readonly [number, number]> = [];
  const visit = (x: number, y: number): void => {
    if (x < 0 || y < 0 || x >= FRAME_W || y >= FRAME_H || outside[y * FRAME_W + x] === 1 || g.at(x, y) !== 0) return;
    outside[y * FRAME_W + x] = 1;
    stack.push([x, y]);
  };
  for (let x = 0; x < FRAME_W; x++) [0, FRAME_H - 1].forEach((y) => visit(x, y));
  for (let y = 0; y < FRAME_H; y++) [0, FRAME_W - 1].forEach((x) => visit(x, y));
  for (let p = stack.pop(); p; p = stack.pop()) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) visit(p[0] + dx, p[1] + dy);
  for (let y = y0; y < FRAME_H; y++) for (let x = 0; x < FRAME_W; x++) if (g.at(x, y) === 0 && outside[y * FRAME_W + x] !== 1) out.put(x, y, OUTLINE);
  return out;
}

/** Erase every pixel inside the box (inclusive). */
function cutBox(g: Grid, x0: number, y0: number, x1: number, y1: number): Grid {
  const out = g.clone();
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.put(x, y, 0);
  return out;
}

/** Copy the coloured pixels of `src` inside the box onto empty pixels of `g`, moved by (dx, dy). */
function pasteBox(g: Grid, src: Grid, box: readonly [number, number, number, number], dx: number, dy: number): Grid {
  const out = g.clone();
  const [x0, y0, x1, y1] = box;
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const c = src.at(x, y);
      if (c !== 0 && out.at(x + dx, y + dy) === 0) out.put(x + dx, y + dy, c);
    }
  return out;
}

const PINKS: ReadonlySet<number | undefined> = new Set([INDEX['p'], INDEX['P'], INDEX['q']]);

/** Top row of the casque (the first pink row): how high the head rides in a frame. */
function headTop(g: Grid): number {
  for (let y = 0; y < FRAME_H; y++) for (let x = 0; x < FRAME_W; x++) if (PINKS.has(g.at(x, y))) return y;
  return 0;
}

/** Mirror around the anchor (facing the other way, e.g. turning its back). */
function mirror(g: Grid): Grid {
  const out = new Grid();
  for (let y = 0; y < FRAME_H; y++) for (let x = 0; x < FRAME_W; x++) out.put(2 * ANCHOR.x - 1 - x, y, g.at(x, y));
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

function build(grid: Grid, liftEyesToo = true, root?: readonly [number, number]): Built {
  const mouth = root ?? mouthOfGrid(grid);
  if (!liftEyesToo) return { grid, face: [0, 0], mouth, lifted: false };
  const l = liftEyes(grid);
  return l ? { grid: l.grid, face: l.face, mouth, lifted: true } : { grid, face: [0, 0], mouth, lifted: false };
}

const I = (n: number): Grid => Grid.of(`idle${String(n).padStart(2, '0')}`);
const RN = (n: number): Grid => Grid.of(`run${String(n).padStart(2, '0')}`);
const TG = (n: number): Grid => Grid.of(`tongue${String(n).padStart(2, '0')}`);
const HT = (n: number): Grid => Grid.of(`hit${String(n).padStart(2, '0')}`);
/** A frame Pawge drew on PA2's grid (pawge-frames.ts) */
const PW = (name: string): Grid => Grid.added(name);
const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

interface ClipSpec {
  readonly frames: ReadonlyArray<() => Built>;
  readonly ms: number | ReadonlyArray<number>;
  readonly loop?: boolean;
  readonly gait?: boolean;
  readonly markers?: Partial<Record<ContactMarker, number | ReadonlyArray<number>>>;
  readonly eyes?: EyeMode | ReadonlyArray<EyeMode>;
  /** Frames with the eyes drawn in: how far the face sits from the standing one (cells), so the blush lands on the cheek */
  readonly face?: readonly [number, number];
  readonly mouth?: 'baked';
  readonly look?: ReadonlyArray<ReadonlyArray<readonly [number, number]>>;
}

const f = (g: () => Grid, lift = true) => (): Built => build(g(), lift);

/**
 * A frame with PA2's baked tongue cut off at column `x` (the tongue prop draws it from there, to any length and
 * angle). The root is the first cut cell on the tongue's core row, so the prop's first cell continues the tube.
 */
const tongueCut = (g: () => Grid, x: number, row: number) => (): Built => build(cutRight(g(), x, row - 3, row + 3), false, [x, row]);

/**
 * Running: PA2's run cycle leaning into the stride, the tail streaming out behind instead of curled. The curl is cut
 * off at the rump and PA2's own stretched-out tail (the tongue-shot lunge, tongue06) is set on in its place, at the
 * height the rump rides in that frame.
 */
const STREAM_TAIL: readonly [number, number, number, number] = [0, 29, 29, 40];
function running(n: number): Grid {
  const src = RN(n);
  const ride = headTop(src) - headTop(RN(0));
  let g = lean(seal(cutBox(src, 0, 22, 28, 37)), 0.2, ANCHOR.y - 2, 3);
  const dy = -4 + Math.round(ride / 2);
  const row = 36 + dy;
  let left = FRAME_W;
  for (let x = 0; x < FRAME_W; x++)
    if (g.at(x, row) !== 0) {
      left = x;
      break;
    }
  g = pasteBox(g, TG(6), STREAM_TAIL, left - STREAM_TAIL[2], dy);
  return tidy(seal(g));
}

/** Take-off: legs pushed out straight, leaning back so the head points up. */
const leaping = (n: number): Grid => lean(stretch(RN(n), 3), -0.08);
/** Top of a jump: legs tucked up under the body. */
const tucked = (n: number): Grid => fold(I(n), 3);

/**
 * Cheering: PA2's head-back, mouth-open wind-up frame (tongue03/04) on stretched legs, with the near arm thrown up
 * past the jaw (the stub under the chin is redrawn as a raised arm).
 */
const RAISED_ARM = ['...##', '..#gG#', '..#tg#', '.#tg#', '.#tg#', '#tg#', '#t#'];
function cheering(n: 3 | 4, lift: number): Grid {
  let g = cutBox(stretch(TG(n), 2), 40, 32, FRAME_W - 1, 37);
  g = seal(g);
  stamp(g, RAISED_ARM, 39, 27);
  return shift(tidy(seal(g)), 0, -lift);
}

/**
 * Hanging by the tail: the whole chameleon upside down in one piece, the tail hooked over the edge and one hind foot
 * gripping it, the crest pointing down and the snout tipped up and forward; the eye is drawn in (lid below, pupil
 * looking up), so the upright eye overlays stay off. It swings a pixel each way. Picked up: held by the tail tip and
 * dangling upside down, mouth open, the round eye wide with a pupil, all four legs paddling in turn.
 */
/** The curl of the hanging tail takes these rows at the top of the frame: the hole in it stays open */
const HOOK_ROWS = 7;
const hanging = (): Array<() => Built> => range(4).map((n) => f(() => plug(PW(`tailHang${String(n)}`), HOOK_ROWS), false));
const kicking = (): Array<() => Built> => range(4).map((n) => f(() => PW(`picked${String(n)}`), false));

/** How far it leans back in each frame of the pull (columns per row), 0 with the tongue slack */
export const PULL_LEAN: ReadonlyArray<number> = [0, 0.18, 0.34, 0.27, 0.37, 0.18];

const PULL_MS: ReadonlyArray<number> = [150, 110, 200, 110, 200, 130];
/** One heave, start to finish (seconds) */
export const PULL_SEC: number = PULL_MS.reduce((a, b) => a + b, 0) / 1000;

/** Heaving back on the tongue: the whole body slants away from it, feet planted, and the mouth goes with it. */
const tugging = (k: number): (() => Built) => {
  const row = 23 + OY;
  return tongueCut(() => tidy(seal(lean(TG(9), -k))), 41 + OX + Math.round((ANCHOR.y - 2 - row) * -k), row);
};

/** One swing by the tail, there and back: the slant of each frame */
const SWING: ReadonlyArray<number> = [0, 0.07, 0.12, 0.14, 0.12, 0.07, 0, -0.07, -0.12, -0.14, -0.12, -0.07];
const SWING_MS = 170;
/** Out, back, out the other way and back (seconds) */
export const SWING_SEC: number = (SWING.length * SWING_MS) / 1000;
const swinging = (k: number, i: number): (() => Built) => f(() => {
  const g = PW(`tailHang${String(Math.floor(i / 3))}`);
  return plug(tidy(seal(lean(g, k, g.bbox().y0 + 3))), HOOK_ROWS);
}, false);

/** Sitting: legs folded under, breathing by a pixel. */
const sitting = (n: number, down: number): (() => Built) => f(() => shift(fold(I(n), 2), 0, down));

/**
 * Idle with fidgets: five breaths, an eye roll, five breaths, a lick, five breaths, up on its toes. A long clip (about
 * 20 s) so the little moves come every 6-7 s without the mind having to ask for them.
 */
function idleWithFidgets(): ClipSpec {
  const breath = range(13).map((n) => f(() => I(n)));
  const frames: Array<() => Built> = [];
  const ms: number[] = [];
  const eyes: EyeMode[] = [];
  const add = (fr: ReadonlyArray<() => Built>, t: number | ReadonlyArray<number>, e: EyeMode): void => {
    fr.forEach((x, i) => {
      frames.push(x);
      ms.push(typeof t === 'number' ? t : (t[i] ?? 90));
      eyes.push(e);
    });
  };
  const breathe = (): void => {
    for (let i = 0; i < 8; i++) add(breath, 190, 'open');
  };
  breathe();
  add(range(4).map((n) => f(() => PW(`look${String(n)}`), false)), [380, 300, 380, 260], 'hidden');
  breathe();
  add([f(() => TG(3), false), f(() => TG(5), false), f(() => TG(3), false)], [90, 170, 90], 'hidden');
  breathe();
  add([f(() => stretch(I(0), 1)), f(() => stretch(I(0), 2)), f(() => stretch(I(0), 1))], [160, 420, 160], 'open');
  return { frames, ms, eyes };
}

/**
 * Its walk is one little hop per cycle: off the ground in the first four frames, on its feet in the last four. The clip
 * goes by distance, so these are shares of the way: it covers ground in the air and hardly any while its feet are down,
 * or they'd skate. chameleonWalkPulse slows it down over the same frames, so it still rests on them as long as it flies
 */
const WALK_MS = [150, 150, 150, 130, 50, 25, 25, 45];

/** All clips: the 18 core poses, the action poses the skills use and the four private poses. */
export const CHAMELEON_CLIPS: Readonly<Record<string, ClipSpec>> = {
  // Idle: PA2's breathing loop, slowed to a breath every 2.5 s, and about every 20 s one small thing: an eye rolls round to look at you (PA2-style look
  // frames), a quick lick, up on its toes for a peek. The fidget frames keep the eyes as drawn (eyes per frame)
  idle: idleWithFidgets(),
  walk: { frames: range(8).map((n) => f(() => RN(n))), ms: WALK_MS, gait: true, markers: { footDown: [1, 5] } },
  // Run: leaning into it, the tail streaming out behind (walk keeps PA2's upright cycle)
  run: { frames: range(8).map((n) => f(() => running(n))), ms: 55, gait: true, markers: { footDown: [1, 5] } },
  // Jump: pushes off with straight legs, head up, then tucks the legs at the top; falling it reaches down to land
  jump: { frames: [f(() => leaping(2)), f(() => leaping(3)), f(() => tucked(0)), f(() => tucked(1))], ms: [90, 110, 150, 220], loop: false },
  fall: { frames: [f(() => tucked(1)), f(() => lean(stretch(RN(3), 2), 0.05))], ms: [140, 200], loop: false },
  land: { frames: [f(() => fold(I(0), 2)), f(() => fold(I(0), 1)), f(() => I(0))], ms: [90, 90, 120], loop: false, markers: { landImpact: 0 } },
  // Climb: upright against the wall on its right (PA2's head-up wind-up head), hand and foot take turns
  climb: { frames: range(4).map((n) => f(() => PW(`climb${String(n)}`), false)), ms: 85, gait: true, markers: { footDown: [0, 2] }, eyes: 'hidden' },
  // A chameleon hangs by its tail: upside down, the tail run up to a curl over the ledge, swaying
  hang: { frames: hanging(), ms: [360, 300, 360, 300], eyes: 'hidden' },
  // Sits at the pace it stands at: the same thirteen-frame breath, not a pant
  sit: { frames: range(13).map((n) => sitting(n, 0)), ms: 190 },
  // Lying down awake: PA2's squash frame pressed flat (legs folded away)
  lie: { frames: [f(() => fold(RN(5), 2)), f(() => fold(RN(5), 3))], ms: 900 },
  // Asleep: flat on its belly, eyes shut, a nose bubble that grows on the in-breath. Stroked, it blushes under the shut eye
  sleep: { frames: [f(() => PW('sleep0'), false), f(() => PW('sleep1'), false)], ms: 900, eyes: 'baked', face: [0, 5] },
  // Picked up by the tail: dangles upside down, mouth open and eye wide, all four legs paddling
  dragged: { frames: kicking(), ms: 110, eyes: 'hidden', mouth: 'baked' },
  thrown: { frames: [f(() => HT(2), false), f(() => HT(3), false)], ms: 100, eyes: 'hidden' },
  // Dizzy: on wobbly legs, its head going round; the eyes are drawn over it (crossed), so it isn't taken for asleep
  dizzy: { frames: [0, 1, 0, -1].map((side) => f(() => tidy(seal(lean(fold(I(0), side === 0 ? 1 : 2), side * 0.2, ANCHOR.y - 2, 3))))), ms: [170, 260, 170, 260] },
  peek: { frames: [f(() => fold(I(0), 2)), f(() => fold(I(1), 2))], ms: 500 },
  coverEyes: { frames: [f(() => fold(HT(4), 1), false), f(() => fold(HT(4), 2), false)], ms: 600, eyes: 'hidden' },
  turnAway: { frames: [f(() => mirror(fold(HT(3), 1)), false), f(() => mirror(fold(HT(3), 2)), false)], ms: 600, eyes: 'hidden' },
  interrupted: { frames: [f(() => HT(2), false), f(() => HT(3), false), f(() => I(0))], ms: [90, 120, 160], loop: false },
  // —— action poses ——
  // Wave: the arms are tucked under the head, so it says hello the way it cheers, with a little hop
  wave: { frames: [f(() => I(0)), f(() => shift(stretch(I(1), 1), 0, -1)), f(() => shift(stretch(I(2), 1), 0, -2)), f(() => shift(stretch(I(3), 1), 0, -1))], ms: 120 },
  // Cheer: crouches, then hops with its head thrown back, mouth open and an arm up
  cheer: { frames: [f(() => fold(TG(3), 1), false), f(() => cheering(3, 3), false), f(() => cheering(4, 4), false), f(() => cheering(3, 2), false)], ms: 120, eyes: 'hidden', mouth: 'baked' },
  stretch: { frames: [f(() => HT(4), false), f(() => stretch(HT(4), 1), false), f(() => stretch(HT(4), 2), false), f(() => stretch(HT(4), 2), false)], ms: [160, 160, 260, 400], eyes: 'hidden' },
  look: { frames: range(13).map((n) => f(() => I(n))), ms: 120 },
  read: { frames: range(13).map((n) => sitting(n, 0)), ms: 230 },
  shrug: { frames: [f(() => I(0)), f(() => stretch(I(4), 1)), f(() => stretch(I(8), 1))], ms: [120, 260, 260], loop: false },
  windup: { frames: [f(() => TG(1), false), f(() => TG(2), false)], ms: [140, 400], loop: false, eyes: 'hidden' },
  // Stomp: knee up, head thrown back, then the squash frame as the foot slams down
  stomp: { frames: [f(() => lean(PW('stomp0'), -0.05), false), f(() => lean(PW('stomp1'), -0.1), false), f(() => PW('stomp2'), false), f(() => I(0))], ms: [110, 170, 90, 200], loop: false, markers: { footDown: 2 } },
  press: { frames: [f(() => stretch(I(0), 1)), f(() => fold(I(0), 2)), f(() => fold(I(0), 1))], ms: [100, 120, 160], loop: false, markers: { handHit: 1 } },
  push: { frames: [f(() => TG(3), false), f(() => TG(4), false), f(() => TG(5), false)], ms: [120, 200, 200], loop: false, markers: { handHit: 1 }, eyes: 'hidden' },
  // Pull: heaves back on its heels with the tongue out taut, strains there, and gives way for the next go (PULL_LEAN)
  pull: { frames: PULL_LEAN.map((k) => tugging(k)), ms: PULL_MS, markers: { grabClose: 0 }, eyes: 'hidden', mouth: 'baked' },
  grab: { frames: [f(() => TG(3), false), f(() => TG(4), false), f(() => TG(5), false), f(() => TG(5), false)], ms: [100, 120, 160, 300], loop: false, markers: { grabClose: 2 }, eyes: 'hidden', mouth: 'baked' },
  carry: { frames: range(8).map((n) => f(() => RN(n))), ms: WALK_MS, gait: true, markers: { footDown: [1, 5] } },
  toss: { frames: [f(() => TG(5), false), f(() => TG(4), false), f(() => TG(3), false), f(() => I(0))], ms: [120, 90, 120, 220], loop: false, markers: { release: 2 }, mouth: 'baked' },
  catch: { frames: [f(() => TG(4), false), f(() => TG(5), false), f(() => TG(5), false), f(() => I(0))], ms: [120, 120, 120, 260], loop: false, markers: { grabClose: 2 }, mouth: 'baked' },
  kick: { frames: [f(() => PW('stomp0'), false), f(() => PW('stomp1'), false), f(() => I(0))], ms: [100, 140, 180], loop: false, markers: { footDown: 1 } },
  lick: { frames: [f(() => TG(3), false), f(() => TG(5), false), f(() => TG(9), false), f(() => TG(9), false), f(() => TG(5), false)], ms: [100, 100, 260, 100, 200], loop: false, markers: { tongueReach: 1, tongueRetract: 3 }, eyes: 'hidden', mouth: 'baked' },
  // —— private poses ——
  'x-tongueShot': {
    frames: [
      f(() => TG(0), false),
      f(() => TG(1), false),
      f(() => TG(2), false),
      f(() => TG(5), false),
      tongueCut(() => TG(6), 46 + OX, 25 + OY),
      tongueCut(() => TG(7), 46 + OX, 25 + OY),
      tongueCut(() => TG(8), 46 + OX, 24 + OY),
      tongueCut(() => TG(9), 41 + OX, 23 + OY),
    ],
    ms: [140, 140, 120, 110, 90, 240, 180, 200],
    loop: false,
    markers: { tongueReach: 4, tongueRetract: 6 },
    eyes: 'hidden',
    mouth: 'baked',
  },
  // Camouflage freeze: pressed flat to the surface and holding still; the palette sweep does the colour, and the
  // eyes stay open (the whites don't change colour), so only two eyes are left following you about
  'x-camoFreeze': { frames: [f(() => fold(I(0), 3)), f(() => fold(I(0), 3)), f(() => fold(I(6), 3))], ms: [1400, 900, 1100] },
  // Come down flat: one little bounce, then pressed to the ground with its legs folded away
  'x-flat': { frames: [f(() => fold(RN(5), 3)), f(() => shift(fold(RN(5), 1), 0, -2)), f(() => fold(RN(5), 3)), f(() => fold(RN(5), 3))], ms: [80, 90, 120, 900], loop: false },
  // Eye swivel: up on its toes, the turret eye turning back, up, down and forward while the far eye flicks
  'x-eyeSwivel': { frames: range(4).map((n) => f(() => PW(`look${String(n)}`), false)), ms: [520, 420, 520, 380], eyes: 'hidden' },
  // Hanging under a card it swings: out and back like a pendulum from the hook of its tail
  'x-tailHang': { frames: SWING.map((k, i) => swinging(k, i)), ms: SWING_MS, eyes: 'hidden' },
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
      face: built.map((b) => spec.face ?? b.face),
      ...(spec.look ? { look: spec.look } : {}),
      // Frames that keep PA2's own eyes (shut in the hit, squinting in the tongue shot) take no eye overlay
      ...(spec.eyes ? { eyes: spec.eyes } : lifted ? {} : { eyes: built.some((b) => b.lifted) ? built.map((b): EyeMode => (b.lifted ? 'open' : 'hidden')) : ('hidden' as const) }),
      ...(spec.mouth ? { mouth: spec.mouth } : {}),
    };
    MOUTHS.set(pose, built.map((b) => [b.mouth[0] - ANCHOR.x, b.mouth[1] - ANCHOR.y] as const));
  }

  return {
    format: 'pawge-pixel',
    version: 1,
    width: FRAME_W,
    height: FRAME_H,
    // 32 rows standing × 2 = 64 px (CharacterSpec.heightPx); on screen each art pixel is a whole number of screen pixels
    pixelScale: PIXEL_SCALE,
    anchor: { x: ANCHOR.x, y: ANCHOR.y },
    bitsPerPixel: 4,
    palette: CHAMELEON_PIXEL_PALETTE,
    frames: table.frames,
    clips,
    expressions,
    // The near eye follows what it's looking at (your pointer); the far eye roams on its own
    eyes: [
      { x: EYE_REF.x + 4, y: EYE_REF.y + 1, frame: eyeNear, closed: shutNear, range: 1, independence: 0 },
      { x: EYE_REF.x + FAR.x, y: EYE_REF.y + FAR.y + 1, frame: eyeFar, closed: shutFar, range: 1, independence: 0.85 },
    ],
    paletteSweepSec: CAMO_WAVE_SEC,
    moodTints: CHAMELEON_MOOD_TINTS,
  };
}

/**
 * Its mood is written in its colour, not on its face: happy brightens the green, joy flashes bright green, a fright
 * lightens it a touch (no more, or it looks switched off), shy and love turn it pink, sleepy pales it, annoyed darkens
 * it and sad greys it.
 */
export const CHAMELEON_MOOD_TINTS: Readonly<Record<string, { readonly color: string; readonly strength: number; readonly asleep?: number }>> = {
  happy: { color: '#7DF0A8', strength: 0.3 },
  joy: { color: '#9CFF9A', strength: 0.5 },
  surprised: { color: '#FFFFFF', strength: 0.1 },
  shy: { color: '#FF6FAE', strength: 0.68 },
  // stroked in its sleep it only goes a little pink, over whatever colour its bed has given it
  love: { color: '#FF6FAE', strength: 0.85, asleep: 0.45 },
  sleepy: { color: '#D4E8DC', strength: 0.4 },
  annoyed: { color: '#1C4D3C', strength: 0.4 },
  sad: { color: '#8FA597', strength: 0.55 },
};

/** Palette indices by sheet character (tests and Studio). */
export const CHAMELEON_PIXEL_INDEX: Readonly<Record<string, number>> = INDEX;
