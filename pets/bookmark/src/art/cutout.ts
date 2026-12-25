/**
 * Bookmark Sprite: the cut-out puppet.
 *
 * Every pixel on screen comes from the character's original design sheets (art/parts, art/face, packed into
 * atlas.ts); this module only moves, turns and folds the pieces, like a paper doll. The tag is two panels
 * joined at the printed fold line: the upper one carries the face, the lower one tips toward the viewer to sit.
 * A flat card turned on the spot is a card squeezed sideways, so turning round, page-turns and the 3/4 walk
 * are the same texture compressed, with the printed back (body-back) once it passes edge-on. The red ribbon
 * tied to the corner hangs on a physics chain and is drawn as strips of its own texture along the chain.
 *
 * Units are design units (standing height 72, origin at the feet, facing right, y down), and the pose library
 * (poses.ts) sets the rig. The atlas decodes asynchronously; until it is ready a plain paper tag stands in.
 */
import { type ChainSlot, type LocalBox, type VectorBody, type VectorDrawState } from '@pawge/kit-render-2d';
import { CONTACT_MARKERS, CORE_EXPRESSIONS } from '@pawge/vocab';
import { BOOKMARK_PRIVATE_EXPRESSIONS } from '../character.js';
import { ATLAS_REGIONS, ATLAS_SCALE, ATLAS_WEBP, type AtlasPart } from './atlas.js';
import { blendRig, clamp, evalPose, lerp, moodRig, POSE_NAMES, REST, smooth, TAU, timing, type Rig } from './poses.js';

// ———————————————— geometry (body texture pixels → design units) ————————————————

const H0 = 72;
/** Body texture landmarks: the tag's centre line, the printed fold, its top and bottom edges, and the ground. */
const TEX = { cx: 146, crease: 216, top: 3, bottom: 413, feet: 526 } as const;
/** Design units per body texture pixel. */
const K = H0 / (TEX.feet - TEX.top);
const CREASE_Y = -(TEX.feet - TEX.crease) * K;
const UPPER = (TEX.crease - TEX.top) * K;
const HALF_W = ((285 - 6) / 2) * K;
/** Shoulders (where the arms come out of the tag, at the fold) and hips (inside the lower panel), card coordinates. */
const SHOULDER_N: P = card(22, 218);
const SHOULDER_F: P = card(278, 218);
/** Where the far arm comes out at full fDrop: low on the tag's edge, about where an elbow rests at the waist. */
const ELBOW_F: P = card(282, 300);
/** The near arm's root at full nDrop, the same place on the other edge */
const ELBOW_N: P = card(18, 300);
/** Side-on, the shoulder on the trailing edge comes round nearly to the leading one: this far across at full `side` */
const SIDE_SHOULDER = 1;
const HIP_N: P = card(84, 322);
const HIP_F: P = card(214, 322);
/** Rest length of a leg, hip to sole. */
const LEG = (218 - 14) * K;
/** Ribbon knot on the tag's top corner; paper clip at the top edge. */
const KNOT: P = card(286, 14);
const CLIP_AT: P = card(151, 0);
/** Face layers come from the expression sheet's cards: sheet pixel → body texture pixel. */
const FACE_SCALE = 0.8;
const FACE_DX = -14;
const FACE_DY = 3;
/** Length of the ribbon loop when the sprite hangs from a hook. */
const HOOK_LEN = 13;
/** How far the gaze solver's turn rotates the card (radians at turn = 1). */
const YAW_PER_TURN = 0.78;
/** How far round a pose's `side` turns the card: about 70°, narrow enough to read as side-on, wide enough to keep a face. */
const SIDE_YAW = 1.22;

/** Pivots in each part's own pixels: the shoulder end of an arm, the hip end of a leg, the clip's grip. */
const PIVOT = {
  'arm-l': [124, 21],
  'arm-r': [20, 30],
  'leg-l': [66, 14],
  'leg-r': [68, 14],
  clip: [65, 150],
} as const satisfies Partial<Record<AtlasPart, readonly [number, number]>>;
/** How far the drawn arms stand out from the tag when a pose lets them hang (radians). */
const REST_SPREAD = 0.45;
/** Direction each arm is drawn in, from hanging straight down (radians, outward positive). */
const ARM_REST = { 'arm-l': 0.693, 'arm-r': 1.059 } as const;

type P = [number, number];
interface Point {
  readonly x: number;
  readonly y: number;
}
/** Canvas affine [a, b, c, d, e, f]. */
type M = [number, number, number, number, number, number];

/** Body texture pixel → card coordinates (x across from the centre line, y from the fold, negative up). */
function card(x: number, y: number): P {
  return [(x - TEX.cx) * K, (y - TEX.crease) * K];
}

function ap(m: M, x: number, y: number): P {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function rotate(p: P, r: number): P {
  if (r === 0) return p;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [p[0] * c - p[1] * s, p[0] * s + p[1] * c];
}

function lerpP(a: P, b: P, t: number): P {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

// ———————————————— the atlas ————————————————

let atlas: ImageBitmap | null = null;
let loading: Promise<void> | null = null;

/**
 * Decodes the cut-out art once per page (createImageBitmap from inlined bytes: no URL, no img-src). Resolves when
 * the sprite draws its real pieces; in environments without createImageBitmap it resolves and the stand-in stays.
 */
export function whenBookmarkArtReady(): Promise<void> {
  if (loading) return loading;
  loading = (async () => {
    if (typeof createImageBitmap !== 'function' || typeof Blob === 'undefined' || typeof atob !== 'function') return;
    const bin = atob(ATLAS_WEBP);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    atlas = await createImageBitmap(new Blob([bytes], { type: 'image/webp' }));
  })().catch(() => undefined);
  return loading;
}

/** Whether the cut-out art has decoded (before that the sprite draws a plain paper stand-in). */
export function bookmarkArtDecoded(): boolean {
  return atlas !== null;
}

/** What a drawing pass paints with: the atlas itself, or its outline mask grown by `pad` atlas pixels. */
interface Pen {
  readonly src: CanvasImageSource;
  readonly pad: number;
  readonly rim: boolean;
  /** Device pixels the grown atlas falls short of the wanted outline width (its growth is capped at RIM_MAX). */
  readonly shortPx?: number;
}

/**
 * Draw part `name` with its pixel (px, py) at the origin, in design units; optionally only source rows y0..y1.
 * The part's own pixels map to body texture pixels by its region's sx / sy, then to design units by K.
 */
function part(ctx: CanvasRenderingContext2D, pen: Pen, name: AtlasPart, px: number, py: number, y0 = 0, y1?: number): void {
  const r = ATLAS_REGIONS[name];
  const kx = r.sx * K;
  const ky = r.sy * K;
  const ax = r.w / r.nw;
  const ay = r.h / r.nh;
  const top = Math.max(0, y0);
  const bottom = Math.min(r.nh, y1 ?? r.nh);
  if (bottom <= top) return;
  const g = pen.pad;
  ctx.drawImage(pen.src, r.x - g, r.y + top * ay - g, r.w + 2 * g, (bottom - top) * ay + 2 * g, (-px - g / ax) * kx, (top - py - g / ay) * ky, (r.nw + (2 * g) / ax) * kx, (bottom - top + (2 * g) / ay) * ky);
}

// ———————————————— the sticker outline ————————————————

/**
 * How far the outline grows past the art, in device pixels: a hair on light pages (it keeps the ink crisp where a
 * small sprite's outline would blur away), a die-cut sticker edge on dark ones (growing a little with the sprite).
 */
const RIM_LIGHT_PX = 0.85;
/** On light pages the silhouette line is this much heavier than the art's own lines (a share of their width) */
const RIM_LIGHT_WEIGHT = 0.4;
/** Width of the ink line drawn around the parts on the design sheets (body texture pixels) */
const ART_INK = 9;
/**
 * The art's own ink line is barely 1.6:1 against a dark page, so on dark pages the paper rim has to read wider than
 * that line does on a small sprite: below about 2 device pixels the ink, not the rim, becomes the silhouette.
 */
const RIM_DARK_PX = 2.2;
/**
 * A whole figure lying on its side is one long flat silhouette whose top edge is all the art's ink line, so it gets a
 * slightly wider rim. On a small sprite the grown atlas can't reach that width (RIM_MAX atlas pixels are under a
 * device pixel each there): a whole figure is one image, so it makes up the rest by stamping its rim around a ring.
 */
const RIM_DARK_WHOLE_PX = 3;
const RIM_RING = 8;
const RIM_DARK_GROW = 0.5;
/** The outline is grown in whole atlas pixels, never past the atlas padding (pack.mjs PAD) */
const RIM_MAX = 6;
/** Grown atlases kept at once (one per colour and width in use; a resize may need a new width) */
const RIM_CACHE = 4;
const rims = new Map<string, CanvasImageSource>();

/**
 * The atlas with every piece grown by `radius` and filled flat with `color`: drawn under the figure, it leaves a thin
 * outline around the whole silhouette (the pieces themselves cover it everywhere else): it keeps a >= 3:1 edge
 * on dark pages and thickens the ink on light ones.
 */
type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;

function newCanvas(w: number, h: number): AnyCanvas | null {
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(w, h);
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

let mask: AnyCanvas | null = null;

/**
 * The atlas's pieces as a clean mask: lossy WebP leaves faint specks of alpha around each piece, which growing the
 * outline would multiply into a fuzzy halo, so alpha is cut to the piece's own edge (with a short ramp for smoothing).
 */
function pieceMask(img: ImageBitmap): AnyCanvas | null {
  if (mask) return mask;
  const c = newCanvas(img.width, img.height);
  const g = c?.getContext('2d');
  if (!c || !g) return null;
  g.drawImage(img, 0, 0);
  const data = g.getImageData(0, 0, img.width, img.height);
  const px = data.data;
  for (let i = 3; i < px.length; i += 4) px[i] = clamp(((px[i] ?? 0) - 96) * 4, 0, 255);
  g.putImageData(data, 0, 0);
  mask = c;
  return c;
}

function rimAtlas(color: string, radius: number): CanvasImageSource | null {
  const img = atlas;
  if (!img) return null;
  const key = `${color}/${String(radius)}`;
  const hit = rims.get(key);
  if (hit) return hit;
  const src = pieceMask(img);
  const canvas = newCanvas(img.width, img.height);
  const g = canvas?.getContext('2d');
  if (!src || !canvas || !g) return null;
  for (const name of Object.keys(ATLAS_REGIONS) as AtlasPart[]) {
    if (name.startsWith('eyes-') || name.startsWith('mouth-')) continue;
    const r = ATLAS_REGIONS[name];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      g.drawImage(src, r.x, r.y, r.w, r.h, r.x + Math.cos(a) * radius, r.y + Math.sin(a) * radius, r.w, r.h);
    }
  }
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = color;
  g.fillRect(0, 0, img.width, img.height);
  if (rims.size >= RIM_CACHE) {
    const oldest = rims.keys().next().value;
    if (oldest !== undefined) rims.delete(oldest);
  }
  rims.set(key, canvas);
  return canvas;
}

/** Whether the outline is the light one drawn on dark pages */
function onDark(s: VectorDrawState): boolean {
  const o = s.palette.rgb('outline');
  return 0.2126 * o[0] + 0.7152 * o[1] + 0.0722 * o[2] > INK_LUM + 12;
}

/**
 * The outline pass: the art's ink on light pages; on dark pages (the palette lifts its ink there) a paper rim,
 * like a die-cut sticker, well past 3:1 against the page. Its width is set in device pixels from the current
 * transform, so it stays a hair on a large sprite and doesn't vanish on a small one.
 */
function rimPen(ctx: CanvasRenderingContext2D, s: VectorDrawState, unit = 1, darkPx = RIM_DARK_PX): Pen | null {
  const dark = onDark(s);
  const m = ctx.getTransform();
  // device pixels per design unit here (`unit` design units per drawing unit), and per atlas pixel of the body texture
  const dev = Math.hypot(m.a, m.b) * unit;
  const perAtlas = (dev * K) / ATLAS_SCALE;
  // on light pages the outline adds weight to the outer line only (a sticker's silhouette is drawn heavier than
  // the lines inside it), and keeps a small sprite's outline from thinning to grey
  const want = dark ? Math.max(darkPx, RIM_DARK_GROW * dev) : Math.max(RIM_LIGHT_PX, RIM_LIGHT_WEIGHT * dev * K * ART_INK);
  const pad = Math.min(RIM_MAX, Math.max(1, Math.round(want / Math.max(perAtlas, 1e-3))));
  const src = rimAtlas(dark ? PAPER_RIM : INK, pad);
  return src ? { src, pad, rim: true, shortPx: Math.max(0, want - pad * perAtlas) } : null;
}
const INK = '#3c3633';
const INK_LUM = 0.2126 * 0x3c + 0.7152 * 0x36 + 0.0722 * 0x33;
const PAPER_RIM = '#ebdbd0';

// ———————————————— expressions ————————————————

/** Each expression is an eye layer and a mouth layer cut from the ten faces on the expression sheet. */
const FACES: Readonly<Record<string, readonly [AtlasPart, AtlasPart]>> = {
  neutral: ['eyes-neutral', 'mouth-neutral'],
  happy: ['eyes-happy', 'mouth-happy'],
  joy: ['eyes-joy', 'mouth-happy'],
  curious: ['eyes-surprised', 'mouth-neutral'],
  focused: ['eyes-neutral', 'mouth-content'],
  surprised: ['eyes-surprised', 'mouth-surprised'],
  shy: ['eyes-content', 'mouth-content'],
  sleepy: ['eyes-sleepy', 'mouth-sleepy'],
  annoyed: ['eyes-angry', 'mouth-angry'],
  sad: ['eyes-sad', 'mouth-sad'],
  dizzy: ['eyes-dizzy', 'mouth-dizzy'],
  love: ['eyes-content', 'mouth-happy'],
  'x-proud': ['eyes-smug', 'mouth-smug'],
  'x-squint': ['eyes-smug', 'mouth-neutral'],
};
/** A few poses wear their own face whatever the mood: a yawn behind the hand. */
const POSE_FACE: Readonly<Record<string, readonly [AtlasPart, AtlasPart]>> = {
  'x-yawn': ['eyes-joy', 'mouth-surprised'],
};
/** Poses the sprite sleeps in: eyes shut whatever the expression says. */
const ASLEEP: ReadonlySet<string> = new Set(['sleep', 'x-curlSleep', 'x-sleepInCard']);
/** Eyes that are already shut don't blink. */
const SHUT: ReadonlySet<AtlasPart> = new Set(['eyes-joy', 'eyes-content', 'eyes-sleepy']);
/** How thick the face's thin lines (shut eyes, mouths) are on the expression sheet, in its own pixels. */
const FACE_LINE = 9.5;
/** How thick a sleeping whole figure's closed eyes are, in its own pixels. */
const WHOLE_FACE_LINE = 3;
/** Thinnest a face line may look, in device pixels; below it the line is drawn again a hair to each side. */
const INK_MIN_PX = 3.2;
/** At most this much is added on each side, in device pixels. */
const INK_GROW_PX = 0.6;

/**
 * A face's lines are thinner than the outline, and on a small sprite they fade to a hairline (shut eyes on the paper
 * plane, a sleeping face). When a line of `line` local units would come out under INK_MIN_PX device pixels, `draw`
 * runs again shifted a hair each way with 'darken': ink gains up to a device pixel of weight and paper over paper
 * changes nothing. At design-sheet sizes nothing is added.
 */
function boldInk(ctx: CanvasRenderingContext2D, line: number, draw: () => void): void {
  const m = ctx.getTransform();
  const unit = Math.max(Math.hypot(m.a, m.b), 1e-3);
  const px = line * unit;
  if (px >= INK_MIN_PX) return;
  const d = Math.min(INK_GROW_PX, (INK_MIN_PX - px) / 2) / unit;
  ctx.save();
  ctx.globalCompositeOperation = 'darken';
  for (const [dx, dy] of [
    [d, 0],
    [-d, 0],
    [0, d],
    [0, -d],
  ] as const) {
    ctx.save();
    ctx.translate(dx, dy);
    draw();
    ctx.restore();
  }
  ctx.restore();
}
const EXPRESSIONS = [...CORE_EXPRESSIONS, ...BOOKMARK_PRIVATE_EXPRESSIONS];

// ———————————————— whole poses ————————————————

/**
 * A few poses are drawn as one whole figure cut from the design sheets' pose sheet instead of being assembled
 * from parts: lying asleep on its side reads as a sprawl of pieces when built from front-view parts.
 */
interface Whole {
  readonly part: AtlasPart;
  /** The image pixel that sits on the origin (the ground line, under the middle of the card), its own pixels. */
  readonly at: P;
  /** Where the ribbon is tied (the knot under the clip) and the middle of the face, its own pixels. */
  readonly knot: P;
  readonly head: P;
}
const LIE_WHOLE: Whole = { part: 'pose-lie', at: [262, 217], knot: [430, 178], head: [318, 96] };
const WHOLE: Readonly<Record<string, Whole>> = { sleep: LIE_WHOLE, 'x-curlSleep': LIE_WHOLE };

/** Whole-figure pixel → design units (no rotation: the drawing is already lying down). */
function wholePoint(w: Whole, x: number, y: number): P {
  const r = ATLAS_REGIONS[w.part];
  return [(x - w.at[0]) * r.sx * K, (y - w.at[1]) * r.sy * K];
}

function drawWhole(ctx: CanvasRenderingContext2D, pen: Pen, f: Frame, w: Whole): void {
  ctx.save();
  // breathing: the paper swells a hair from the ground up
  ctx.scale(f.rig.sx, f.rig.sy);
  const short = pen.shortPx ?? 0;
  if (f.rig.curl > 0.01) {
    const ring = short > 0.25 ? RIM_RING : 0;
    const m = ctx.getTransform();
    const rad = short / Math.max(Math.hypot(m.a, m.b), 1e-3);
    for (let k = 0; k < ring; k++) {
      const a = (k / ring) * Math.PI * 2;
      ctx.save();
      ctx.translate(Math.cos(a) * rad, Math.sin(a) * rad);
      drawWholeCurled(ctx, pen, w, f.rig.curl, f.rig.rot);
      ctx.restore();
    }
    drawWholeCurled(ctx, pen, w, f.rig.curl, f.rig.rot);
    if (!pen.rim) boldInk(ctx, wholeLine(w), () => drawWholeCurled(ctx, pen, w, f.rig.curl, f.rig.rot));
    ctx.restore();
    return;
  }
  if (short > 0.25) {
    const m = ctx.getTransform();
    const r = short / Math.max(Math.hypot(m.a, m.b), 1e-3);
    for (let k = 0; k < RIM_RING; k++) {
      const a = (k / RIM_RING) * Math.PI * 2;
      ctx.save();
      ctx.translate(Math.cos(a) * r, Math.sin(a) * r);
      part(ctx, pen, w.part, w.at[0], w.at[1]);
      ctx.restore();
    }
  }
  part(ctx, pen, w.part, w.at[0], w.at[1]);
  if (!pen.rim) boldInk(ctx, wholeLine(w), () => part(ctx, pen, w.part, w.at[0], w.at[1]));
  ctx.restore();
}

/** A whole figure's face line in local units. */
function wholeLine(w: Whole): number {
  return WHOLE_FACE_LINE * ATLAS_REGIONS[w.part].sx * K;
}

// ———————————————— the paper plane ————————————————

/**
 * Folded into a paper plane, seen from the side, nose forward: the top of the card becomes the wing, the bottom
 * the keel under it; the face rides on the wing and the clip on its top edge like a fin. Points in design units.
 */
interface Plane {
  /** Nose, wing tip at the tail, wing root at the tail, bottom of the keel. */
  readonly n: P;
  readonly t: P;
  readonly r: P;
  readonly k: P;
  /** Card coordinates → local: upright and small, for the face near the nose and for the fin on the tail. */
  readonly face: M;
  readonly fin: M;
}

const PLANE: { readonly n: P; readonly t: P; readonly r: P; readonly k: P } = { n: [56, -30], t: [-44, -64], r: [-44, -36], k: [-27, -8] };
/** The face rides on the wing, upright and larger than on the card so it reads at a glance; the clip becomes a fin on the tail. */
const PLANE_FACE_AT: P = [-12, -45];
const PLANE_FACE_SCALE = 1.5;
const PLANE_FIN_AT: P = [-37, -61];
const PLANE_FIN_SCALE = 0.55;
/** Body texture points that land on the plane's corners. */
const WING_TEX: readonly [P, P, P] = [[6, 3], [6, 216], [292, 118]];
const KEEL_TEX: readonly [P, P, P] = [[6, 216], [292, 216], [40, 413]];

function planeOf(s: VectorDrawState, rig: Rig): Plane {
  // pitch with the flight path (nose down when diving), and a slow bob
  const vx = Math.abs(s.input.vx);
  const pitch = vx + Math.abs(s.input.vy) > 20 ? clamp(Math.atan2(s.input.vy, Math.max(vx, 1)), -0.55, 0.55) : 0;
  const bob = Math.sin(s.poseTime * 2.4) * 1.2;
  const centre: P = [4, -31];
  const place = (p: P): P => {
    const q = rotate([(p[0] - centre[0]) * rig.sx, (p[1] - centre[1]) * rig.sy], pitch);
    return [q[0] + centre[0], q[1] + centre[1] + bob];
  };
  const n = place(PLANE.n);
  const t = place(PLANE.t);
  const r = place(PLANE.r);
  const k = place(PLANE.k);
  const upright = (at: P, scale: number, tilt: number): M => {
    const o = place(at);
    const c = Math.cos(pitch + tilt) * scale;
    const sn = Math.sin(pitch + tilt) * scale;
    return [c, sn, -sn, c, o[0], o[1]];
  };
  // the face: card coordinates centred on the eyes; the fin: the clip leans back like a tail fin
  const face = upright(PLANE_FACE_AT, PLANE_FACE_SCALE, 0);
  const eyes = card(TEX.cx, 130);
  const faceM: M = [face[0], face[1], face[2], face[3], face[4] - face[0] * eyes[0] - face[2] * eyes[1], face[5] - face[1] * eyes[0] - face[3] * eyes[1]];
  const fin = upright(PLANE_FIN_AT, PLANE_FIN_SCALE, -0.5);
  const finM: M = [fin[0], fin[1], fin[2], fin[3], fin[4] - fin[0] * CLIP_AT[0] - fin[2] * CLIP_AT[1], fin[5] - fin[1] * CLIP_AT[0] - fin[3] * CLIP_AT[1]];
  return { n, t, r, k, face: faceM, fin: finM };
}

/** Body texture pixel → atlas pixel. */
function bodyAtlas(x: number, y: number): P {
  const r = ATLAS_REGIONS.body;
  return [r.x + (x * r.w) / r.nw, r.y + (y * r.h) / r.nh];
}

function drawPlane(ctx: CanvasRenderingContext2D, pen: Pen, s: VectorDrawState, f: Frame, pl: Plane): void {
  const r = ATLAS_REGIONS.body;
  const grow = pen.pad > 0 ? pen.pad * K * (r.nw / r.w) : 0.35;
  // the fin first, so the wing's edge crosses its foot
  drawClip(ctx, pen, { ...f, upper: pl.fin, back: false, rig: { ...f.rig, clip: 0 } });
  const [k0, k1, k2] = KEEL_TEX.map(([x, y]) => bodyAtlas(x, y)) as [P, P, P];
  texTri(ctx, pen.src, k0, k1, k2, pl.r, pl.n, pl.k, grow);
  if (!pen.rim) {
    // the keel is the far side of the fold: a shade darker
    ctx.save();
    ctx.globalAlpha *= 0.13;
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.moveTo(pl.r[0], pl.r[1]);
    ctx.lineTo(pl.n[0], pl.n[1]);
    ctx.lineTo(pl.k[0], pl.k[1]);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  const [w0, w1, w2] = WING_TEX.map(([x, y]) => bodyAtlas(x, y)) as [P, P, P];
  texTri(ctx, pen.src, w0, w1, w2, pl.t, pl.r, pl.n, grow);
  if (pen.rim) return;
  // the fold along the wing root, in the art's ink
  ctx.save();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(pl.r[0], pl.r[1]);
  ctx.lineTo(pl.n[0], pl.n[1]);
  ctx.stroke();
  ctx.restore();
  drawFace(ctx, pen, s, { ...f, upper: pl.face, back: false });
}

// ———————————————— curling up ————————————————

/**
 * Rolling up from the feet: the head end stays flat on the page, and from a third of the way along the paper curls
 * up ever tighter toward the feet, CURL_TURN radians round at the very end at full curl.
 */
const CURL_TURN = 1.35;
const CURL_FLAT = 0.3;
const CURL_SAMPLES = 48;
const CURL_STRIPS = 22;

/** Design point of the lying figure → where it lands once rolled by `curl` (0..1) and rocked by `roll` radians. */
function curlMap(w: Whole, curl: number, roll: number): (x: number, y: number) => P {
  const r = ATLAS_REGIONS[w.part];
  const [lx] = wholePoint(w, 0, 0);
  const [rx] = wholePoint(w, r.nw, 0);
  const len = rx - lx;
  const d0 = len * CURL_FLAT;
  const kmax = (2 * CURL_TURN * curl) / Math.max(1e-3, len - d0);
  // the bottom line, walked from the head end (right) toward the feet (left): position and turn at each sample
  const step = len / CURL_SAMPLES;
  const bx: number[] = [rx];
  const by: number[] = [0];
  const th: number[] = [0];
  for (let i = 1; i <= CURL_SAMPLES; i++) {
    const dm = (i - 0.5) * step;
    const thm = dm <= d0 ? 0 : (kmax * (dm - d0) ** 2) / (2 * (len - d0));
    bx.push((bx[i - 1] ?? 0) - Math.cos(thm) * step);
    by.push((by[i - 1] ?? 0) - Math.sin(thm) * step);
    const d = i * step;
    th.push(d <= d0 ? 0 : (kmax * (d - d0) ** 2) / (2 * (len - d0)));
  }
  // rock about the point where the curl begins (it stays on the page)
  const px = rx - d0;
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  return (x, y) => {
    const d = clamp(rx - x, 0, len);
    const f = d / step;
    const i = Math.min(CURL_SAMPLES - 1, Math.floor(f));
    const t = f - i;
    const lerpA = (a: number[]): number => (a[i] ?? 0) + ((a[i + 1] ?? 0) - (a[i] ?? 0)) * t;
    let qx = lerpA(bx);
    let qy = lerpA(by);
    const q = lerpA(th);
    // past the ends (the outline mask's margin) carry on straight
    const over = rx - x - d;
    qx -= Math.cos(q) * over;
    qy -= Math.sin(q) * over;
    // up from the bottom line along the curl's inward normal (y is negative above the page)
    const h = -y;
    const ox = qx + Math.sin(q) * h - px;
    const oy = qy - Math.cos(q) * h;
    return [px + ox * cr - oy * sr, ox * sr + oy * cr];
  };
}

function drawWholeCurled(ctx: CanvasRenderingContext2D, pen: Pen, w: Whole, curl: number, roll: number): void {
  const r = ATLAS_REGIONS[w.part];
  const ax = r.w / r.nw;
  const ay = r.h / r.nh;
  const g = pen.pad;
  const bend = curlMap(w, curl, roll);
  const x0 = -g / ax;
  const x1 = r.nw + g / ax;
  const y0 = -g / ay;
  const y1 = r.nh + g / ay;
  // from the head end to the feet, so the rolled-up part lies over the flat part it rolls onto
  for (let i = CURL_STRIPS - 1; i >= 0; i--) {
    const a = x0 + ((x1 - x0) * i) / CURL_STRIPS;
    const b = x0 + ((x1 - x0) * (i + 1)) / CURL_STRIPS;
    const src = (x: number, y: number): P => [r.x + x * ax, r.y + y * ay];
    const dst = (x: number, y: number): P => {
      const [dx, dy] = wholePoint(w, x, y);
      return bend(dx, dy);
    };
    texTri(ctx, pen.src, src(a, y0), src(b, y0), src(a, y1), dst(a, y0), dst(b, y0), dst(a, y1), 0.6);
    texTri(ctx, pen.src, src(b, y0), src(b, y1), src(a, y1), dst(b, y0), dst(b, y1), dst(a, y1), 0.6);
  }
}

// ———————————————— frame ————————————————

interface Frame {
  readonly rig: Rig;
  /** Card turned past edge-on: draw the printed back, no face. */
  readonly back: boolean;
  /** Upper panel (card coords → local), lower panel (same, folds toward the viewer). */
  readonly upper: M;
  readonly lower: M;
  readonly rot: number;
  readonly shoulderN: P;
  readonly shoulderF: P;
  readonly hipN: P;
  readonly hipF: P;
  readonly footN: P;
  readonly footF: P;
  /** Card width factor (|cos yaw|): legs and arms narrow with it. */
  readonly width: number;
  /** Drawn as one whole figure from the pose sheet (null: assembled from parts). */
  readonly whole: Whole | null;
  /** Folded into a paper plane (null: the usual figure). */
  readonly plane: Plane | null;
}

function frameOf(s: VectorDrawState, rig: Rig): Frame {
  const turn = Math.abs(s.gaze.turn);
  const yaw = lerp(lerp(turn * YAW_PER_TURN, SIDE_YAW, rig.side), Math.PI - 0.35, rig.back);
  const cy = Math.cos(yaw);
  const sny = Math.sin(yaw);
  const w = Math.max(0.06, Math.abs(cy));
  const C: P = [rig.dx, CREASE_Y + rig.dy];
  // curling up (asleep on its side) folds both panels in their own plane, toward each other
  const bend = rig.bend + rig.curl * 0.24;
  const kink = -rig.curl * 0.2;
  const cb = Math.cos(bend);
  const sb = Math.sin(bend);
  const cp = Math.cos(rig.bow);
  const sp = Math.sin(rig.bow);
  const ck = Math.cos(kink);
  const sk = Math.sin(kink);
  const cf = Math.cos(rig.fold);
  const sf = Math.sin(rig.fold);
  const lowerAcross: P = [ck * w * rig.sx, sk * rig.sx];
  const down: P = [(-sk * w * cf + sf * sny) * rig.sy, ck * cf * rig.sy];
  const lower: M = [lowerAcross[0], lowerAcross[1], down[0], down[1], C[0], C[1]];
  // Both panels share the printed fold line: the upper one leans by shearing along it (not by turning about its
  // middle), so the two halves always meet edge to edge, with no wedge of page or doubled crease at the waist
  const up: P = [(sb * w * cp + sp * sny) * rig.sy, -cb * cp * rig.sy];
  const upper: M = [lowerAcross[0], lowerAcross[1], -up[0], -up[1], C[0], C[1]];
  const spread = Math.max(0.55, w);
  const shoulderN = lerpP(SHOULDER_N, SHOULDER_F, rig.side * SIDE_SHOULDER);
  return {
    rig,
    back: cy < 0,
    upper,
    lower,
    rot: rig.rot,
    shoulderN: rig.nDrop > 0 ? lerpP(ap(upper, shoulderN[0], shoulderN[1]), ap(lower, ELBOW_N[0], ELBOW_N[1]), rig.nDrop) : ap(upper, shoulderN[0], shoulderN[1]),
    shoulderF: rig.fDrop > 0 ? lerpP(ap(upper, SHOULDER_F[0], SHOULDER_F[1]), ap(lower, ELBOW_F[0], ELBOW_F[1]), rig.fDrop) : ap(upper, SHOULDER_F[0], SHOULDER_F[1]),
    hipN: ap(lower, HIP_N[0], HIP_N[1]),
    hipF: ap(lower, HIP_F[0], HIP_F[1]),
    footN: [HIP_N[0] * spread + rig.nFx, rig.nFy],
    footF: [HIP_F[0] * spread + rig.fFx, rig.fFy],
    width: w,
    whole: WHOLE[s.pose] ?? null,
    plane: s.pose === 'x-plane' ? planeOf(s, rig) : null,
  };
}

/** The arm's hand target from the pose (two segments, shoulder angle + elbow), as an angle from hanging. */
function armAngle(a: number, e: number): number {
  const hx = 8 * Math.sin(a) + 7 * Math.sin(a + e);
  const hy = 8 * Math.cos(a) + 7 * Math.cos(a + e);
  const phi = Math.atan2(hx, hy);
  // the drawn arms stick out from the tag at rest: hanging (0) maps to about 26° out, straight up and across
  // the body stay where the pose put them
  return phi + REST_SPREAD * (1 - Math.abs(phi) / Math.PI);
}

// ———————————————— drawing ————————————————

function setM(ctx: CanvasRenderingContext2D, m: M): void {
  ctx.transform(m[0], m[1], m[2], m[3], m[4], m[5]);
}

function drawPanel(ctx: CanvasRenderingContext2D, pen: Pen, f: Frame, which: 'upper' | 'lower'): void {
  ctx.save();
  setM(ctx, which === 'upper' ? f.upper : f.lower);
  const name: AtlasPart = f.back ? 'body-back' : 'body';
  // the back texture is the front mirrored, so its centre line sits at the mirrored column
  const cx = f.back ? ATLAS_REGIONS['body-back'].nw - TEX.cx : TEX.cx;
  // overlap a couple of rows at the fold so the two panels never show a seam
  if (which === 'upper') part(ctx, pen, name, cx, TEX.crease, 0, TEX.crease + 3);
  else part(ctx, pen, name, cx, TEX.crease, TEX.crease - 3);
  ctx.restore();
}

function drawFace(ctx: CanvasRenderingContext2D, pen: Pen, s: VectorDrawState, f: Frame): void {
  const asleep = ASLEEP.has(s.pose) || (s.pose === 'lie' && s.expression.dominant === 'sleepy');
  const gx = clamp(s.gaze.eyeX, -1, 1) * 1.6;
  const gy = (clamp(s.gaze.eyeY, -1, 1) * 1.1 + f.rig.look) * 1.4;
  ctx.save();
  setM(ctx, f.upper);
  const layers: Array<readonly [AtlasPart, number, boolean]> = [];
  const own = POSE_FACE[s.pose];
  const weights: Iterable<readonly [string, number]> = own ? [['pose', 1]] : s.expression.weights;
  for (const [name, wt] of weights) {
    if (wt < 0.04) continue;
    const face = own ?? FACES[name] ?? FACES['neutral'];
    if (!face) continue;
    let eyes = face[0];
    if (asleep || (s.expression.eyeOpen < 0.5 && !SHUT.has(eyes))) eyes = 'eyes-sleepy';
    layers.push([eyes, wt, true], [face[1], wt, false]);
  }
  for (const [name, wt, isEyes] of layers) {
    const r = ATLAS_REGIONS[name];
    const x = (r.ox ?? 0) * FACE_SCALE + FACE_DX;
    const y = (r.oy ?? 0) * FACE_SCALE + FACE_DY;
    const [cx, cy] = card(x, y);
    ctx.save();
    ctx.globalAlpha *= wt;
    ctx.translate(cx + (isEyes ? gx : gx * 0.4), cy + (isEyes ? gy : gy * 0.5));
    part(ctx, pen, name, 0, 0);
    if (!isEyes || SHUT.has(name)) boldInk(ctx, FACE_LINE * r.sx * K, () => part(ctx, pen, name, 0, 0));
    ctx.restore();
  }
  ctx.restore();
}

function drawArm(ctx: CanvasRenderingContext2D, pen: Pen, f: Frame, near: boolean): void {
  const name = near ? 'arm-l' : 'arm-r';
  const r = f.rig;
  const phi = armAngle(near ? r.nA : r.fA, near ? r.nE : r.fE);
  const at = near ? f.shoulderN : f.shoulderF;
  const [px, py] = PIVOT[name];
  ctx.save();
  ctx.translate(at[0], at[1]);
  // turning the card narrows the arms with it a little (they hang off its edges)
  const rotation = near ? phi - ARM_REST[name] : -(phi - ARM_REST[name]);
  ctx.rotate(rotation);
  ctx.scale(lerp(1, f.width, 0.35), 1);
  const len = near ? r.nLen : r.fLen;
  if (len !== 1) {
    // foreshortened along the arm's own drawn direction, about the shoulder
    const along = ARM_REST[name];
    ctx.rotate(along);
    ctx.scale(1, len);
    ctx.rotate(-along);
  }
  part(ctx, pen, name, px, py);
  ctx.restore();
}

/** An arm crosses in front of the tag when its hand points inward, past hanging. */
function armInFront(f: Frame, near: boolean): boolean {
  const r = f.rig;
  return armAngle(near ? r.nA : r.fA, near ? r.nE : r.fE) < -0.05;
}

function drawLeg(ctx: CanvasRenderingContext2D, pen: Pen, f: Frame, near: boolean): void {
  const name = near ? 'leg-l' : 'leg-r';
  const hip = near ? f.hipN : f.hipF;
  const foot = near ? f.footN : f.footF;
  const vx = foot[0] - hip[0];
  const vy = foot[1] - hip[1];
  const len = Math.hypot(vx, vy) || 1;
  const angle = Math.atan2(-vx, vy);
  const k = clamp(len / LEG, 0.42, 1.12);
  // a foot never points into the page: mirror the piece when turning it would aim the toes down
  const toe = near ? -1 : 1;
  const mirror = toe * Math.sin(angle) > 0.35 ? -1 : 1;
  const [px, py] = PIVOT[name];
  ctx.save();
  ctx.translate(hip[0], hip[1]);
  ctx.rotate(angle);
  ctx.scale(mirror * lerp(1, f.width, 0.4), k);
  part(ctx, pen, name, px, py);
  ctx.restore();
}

function drawClip(ctx: CanvasRenderingContext2D, pen: Pen, f: Frame): void {
  ctx.save();
  setM(ctx, f.upper);
  ctx.translate(f.back ? -CLIP_AT[0] : CLIP_AT[0], CLIP_AT[1]);
  if (f.back) ctx.scale(-1, 1);
  if (f.rig.clip !== 0) ctx.rotate(f.rig.clip);
  const [px, py] = PIVOT.clip;
  part(ctx, pen, 'clip', px, py);
  ctx.restore();
}

/** The loop of ribbon going up from the knot when the sprite hangs from a hook. */
function drawHookLoop(ctx: CanvasRenderingContext2D, pen: Pen, f: Frame): void {
  const knot = knotPoint(f);
  const up = rotate([0, -1], -f.rot);
  const r = ATLAS_REGIONS.ribbon;
  // a straight run of the ribbon texture, its long axis turned to point at the hook
  const run = HOOK_LEN / (r.sx * K);
  const from = 330;
  const g = pen.pad;
  ctx.save();
  ctx.translate(knot[0], knot[1]);
  ctx.rotate(Math.atan2(up[1], up[0]));
  const ky = r.sy * K;
  const kx = r.sx * K;
  const ax = r.w / r.nw;
  const ay = r.h / r.nh;
  ctx.drawImage(pen.src, r.x + from * ax - g, r.y - g, run * ax + 2 * g, r.h + 2 * g, (-g / ax) * kx, (-RIBBON_MID - g / ay) * ky, (run + (2 * g) / ax) * kx, (r.nh + (2 * g) / ay) * ky);
  ctx.restore();
}

function knotPoint(f: Frame): P {
  return ap(f.upper, f.back ? -KNOT[0] : KNOT[0], KNOT[1]);
}

/** Plain paper tag drawn until the atlas has decoded (a few milliseconds after the first frame). */
function drawStandIn(ctx: CanvasRenderingContext2D, f: Frame): void {
  ctx.save();
  ctx.fillStyle = '#fff0e9';
  ctx.strokeStyle = '#3c3633';
  ctx.lineWidth = 1.6;
  for (const [m, y0, y1] of [[f.lower, 0, (TEX.bottom - TEX.crease) * K], [f.upper, -UPPER, 0]] as const) {
    ctx.save();
    setM(ctx, m);
    ctx.beginPath();
    ctx.rect(-HALF_W, y0, HALF_W * 2, y1 - y0);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

function drawFigure(ctx: CanvasRenderingContext2D, s: VectorDrawState, f: Frame): void {
  ctx.save();
  const whole = atlas ? f.whole : null;
  if (whole) {
    const rimW = rimPen(ctx, s, 1, RIM_DARK_WHOLE_PX);
    if (rimW) drawWhole(ctx, rimW, f, whole);
    drawWhole(ctx, { src: atlas as ImageBitmap, pad: 0, rim: false }, f, whole);
    ctx.restore();
    return;
  }
  if (f.rig.tuck > 0.01) {
    // tucked into a card edge: everything below the platform line is hidden (the line stays level as it leans)
    ctx.beginPath();
    ctx.rect(-200, -400, 400, 400);
    ctx.clip();
  }
  if (f.rot !== 0) ctx.rotate(f.rot);
  const img = atlas;
  if (!img) {
    drawStandIn(ctx, f);
    ctx.restore();
    return;
  }
  if (f.plane) {
    const rimP = rimPen(ctx, s);
    if (rimP) drawPlane(ctx, rimP, s, f, f.plane);
    drawPlane(ctx, { src: img, pad: 0, rim: false }, s, f, f.plane);
    ctx.restore();
    return;
  }
  const rim = rimPen(ctx, s);
  if (rim) drawPieces(ctx, s, f, rim);
  drawPieces(ctx, s, f, { src: img, pad: 0, rim: false });
  ctx.restore();
}

function drawPieces(ctx: CanvasRenderingContext2D, s: VectorDrawState, f: Frame, pen: Pen): void {
  if (f.rig.hook > 0.5) drawHookLoop(ctx, pen, f);
  const nearFront = armInFront(f, true);
  const farFront = armInFront(f, false);
  if (!nearFront) drawArm(ctx, pen, f, true);
  if (!farFront) drawArm(ctx, pen, f, false);
  if (f.rig.tuck < 0.5) {
    drawLeg(ctx, pen, f, true);
    drawLeg(ctx, pen, f, false);
  }
  drawPanel(ctx, pen, f, 'lower');
  drawPanel(ctx, pen, f, 'upper');
  if (!f.back && !pen.rim) drawFace(ctx, pen, s, f);
  drawClip(ctx, pen, f);
  if (nearFront) drawArm(ctx, pen, f, true);
  if (farFront) drawArm(ctx, pen, f, false);
}

// ———————————————— the ribbon ————————————————

/** The ribbon texture: knot centre, the end of the bow (the rigid part), and the ribbon's centre line (its own pixels). */
const RIBBON_KNOT = 70;
const RIBBON_HEAD = 112;
const RIBBON_MID = 78;
/** How far the ribbon leaves the knot outward from the tag's edge (radians) */
const RIBBON_FLARE = 0.4;

/** How far off its centre line the ribbon is drawn, in character pixels */
const RIBBON_HALF = Math.max(RIBBON_MID, ATLAS_REGIONS.ribbon.nh - RIBBON_MID) * ATLAS_REGIONS.ribbon.sy * K;

const RIBBON: ChainSlot = {
  id: 'ribbon',
  spec: { segments: 9, segmentLengthPx: 7.8, restAngleRad: -0.015, stiffness: 0.06, damping: 0.86, gravityScale: 1, maxBendRad: 0.32, wave: { ampRad: 0.09, freqHz: 0.7, phasePerSeg: 0.8 } },
  // drawn by hand (drawRibbonStrips): the width only sizes the paint bounds
  width: [RIBBON_HALF * 2, RIBBON_HALF * 2],
  token: 'accent',
  layer: 'back',
};

/** Poses with no ground under the feet (off the ground the distance to it comes with the frame, when there is any) */
const OFF_GROUND: ReadonlySet<string> = new Set(['climb', 'hang', 'jump', 'fall', 'dragged', 'thrown', 'x-plane']);
/** With the knot this close to the middle of the body (character pixels) the sprite is turning: see `ribbonPath` */
const RIBBON_TURNING = 12;

/**
 * The ribbon's centre line, in world coordinates. It can't hang through the page the sprite stands on: near the ground
 * it curls back in behind the feet and runs on along the ground, so the tail lies there whole (squeezed up at the line
 * instead, its red folded away and only broken ink was left). In, not out: laid out to the side it would cover the
 * words next to the pet, which keeps only its body clear of them. The line stays half the ribbon's width (and its
 * outline) above the ground, so lying flat the strip rests on it instead of half of it sinking through.
 */
export function ribbonPath(chain: ReadonlyArray<Point>, scale: number, input: { readonly x: number; readonly y: number; readonly pose: string; readonly groundDistancePx: number }, padPx: number): Point[] {
  const smooth = smoothChain(chain);
  const first = smooth[0];
  if (!first || (OFF_GROUND.has(input.pose) && input.groundDistancePx <= 0)) return smooth;
  const half = RIBBON_HALF * scale + padPx;
  const floor = input.y + input.groundDistancePx - half;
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
    const most = Math.acos(clamp(1 - (floor - y) / radius, -1, 1));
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

function drawRibbon(ctx: CanvasRenderingContext2D, nodes: ReadonlyArray<Point>, scale: number, s: VectorDrawState, tucked: boolean): void {
  const img = atlas;
  const rim = img ? rimPen(ctx, s, scale) : null;
  // tucked into a card it simply goes in, cut off at the card's edge below
  if (tucked) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(-1e5, -1e5, 2e5, 1e5 + s.input.y);
    ctx.clip();
  }
  if (rim) drawRibbonStrips(ctx, rim, nodes, scale);
  drawRibbonStrips(ctx, img ? { src: img, pad: 0, rim: false } : null, nodes, scale);
  if (tucked) ctx.restore();
}

/** Points per chain segment on the smoothed ribbon */
const RIBBON_SUBDIV = 4;

/** The chain as a Catmull-Rom curve through its nodes, so the strips follow smooth turns instead of corners. */
function smoothChain(chain: ReadonlyArray<Point>): Point[] {
  const out: Point[] = [];
  const n = chain.length;
  const node = (i: number): { readonly x: number; readonly y: number } => chain[clamp(i, 0, n - 1)] ?? { x: 0, y: 0 };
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

/**
 * Draws the source triangle (s0, s1, s2) of `img` (its pixels) onto the destination triangle (d0, d1, d2), clipped
 * to the destination grown by `grow` so neighbouring triangles overlap instead of leaving a hairline between them.
 */
function texTri(ctx: CanvasRenderingContext2D, img: CanvasImageSource, s0: P, s1: P, s2: P, d0: P, d1: P, d2: P, grow: number): void {
  const den = (s1[0] - s0[0]) * (s2[1] - s0[1]) - (s2[0] - s0[0]) * (s1[1] - s0[1]);
  if (Math.abs(den) < 1e-9) return;
  const a = ((d1[0] - d0[0]) * (s2[1] - s0[1]) - (d2[0] - d0[0]) * (s1[1] - s0[1])) / den;
  const c = ((d2[0] - d0[0]) * (s1[0] - s0[0]) - (d1[0] - d0[0]) * (s2[0] - s0[0])) / den;
  const b = ((d1[1] - d0[1]) * (s2[1] - s0[1]) - (d2[1] - d0[1]) * (s1[1] - s0[1])) / den;
  const d = ((d2[1] - d0[1]) * (s1[0] - s0[0]) - (d1[1] - d0[1]) * (s2[0] - s0[0])) / den;
  const e = d0[0] - a * s0[0] - c * s0[1];
  const f = d0[1] - b * s0[0] - d * s0[1];
  // grow about the incentre: every edge moves out by the same distance, however thin the triangle
  const la = Math.hypot(d2[0] - d1[0], d2[1] - d1[1]);
  const lb = Math.hypot(d0[0] - d2[0], d0[1] - d2[1]);
  const lc = Math.hypot(d1[0] - d0[0], d1[1] - d0[1]);
  const per = la + lb + lc;
  if (per < 1e-6) return;
  const ix = (la * d0[0] + lb * d1[0] + lc * d2[0]) / per;
  const iy = (la * d0[1] + lb * d1[1] + lc * d2[1]) / per;
  const inr = Math.abs((d1[0] - d0[0]) * (d2[1] - d0[1]) - (d2[0] - d0[0]) * (d1[1] - d0[1])) / per;
  const k = Math.min(1.4, 1 + grow / Math.max(inr, 1e-6));
  const out = (p: P): P => [ix + (p[0] - ix) * k, iy + (p[1] - iy) * k];
  const [q0, q1, q2] = [out(d0), out(d1), out(d2)];
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(q0[0], q0[1]);
  ctx.lineTo(q1[0], q1[1]);
  ctx.lineTo(q2[0], q2[1]);
  ctx.closePath();
  ctx.clip();
  ctx.transform(a, b, c, d, e, f);
  const x0 = Math.floor(Math.min(s0[0], s1[0], s2[0])) - 1;
  const y0 = Math.floor(Math.min(s0[1], s1[1], s2[1])) - 1;
  const x1 = Math.ceil(Math.max(s0[0], s1[0], s2[0])) + 1;
  const y1 = Math.ceil(Math.max(s0[1], s1[1], s2[1])) + 1;
  ctx.drawImage(img, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
  ctx.restore();
}

function drawRibbonStrips(ctx: CanvasRenderingContext2D, pen: Pen | null, nodes: ReadonlyArray<{ readonly x: number; readonly y: number }>, scale: number): void {
  const r = ATLAS_REGIONS.ribbon;
  const first = nodes[0];
  if (!first) return;
  if (!pen) {
    ctx.save();
    ctx.strokeStyle = '#ea6b58';
    ctx.lineWidth = 4 * scale;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(first.x, first.y);
    for (const n of nodes) ctx.lineTo(n.x, n.y);
    ctx.stroke();
    ctx.restore();
    return;
  }
  // cumulative arc length along the chain
  const acc: number[] = [0];
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1];
    const b = nodes[i];
    acc.push((acc[i - 1] ?? 0) + (a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 0));
  }
  const total = acc[acc.length - 1] ?? 0;
  if (total <= 0) return;
  const at = (d: number): { x: number; y: number; a: number } => {
    let i = 1;
    while (i < nodes.length - 1 && (acc[i] ?? 0) < d) i++;
    const a = nodes[i - 1] ?? first;
    const b = nodes[i] ?? first;
    const l0 = acc[i - 1] ?? 0;
    const seg = Math.max(1e-6, (acc[i] ?? 0) - l0);
    const t = clamp((d - l0) / seg, 0, 1);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, a: Math.atan2(b.y - a.y, b.x - a.x) };
  };
  const ax = r.w / r.nw;
  const ay = r.h / r.nh;
  // the ribbon's width keeps the texture's scale; its length is fitted to the chain
  const kw = r.sy * K * scale;
  const tail = r.nw - RIBBON_HEAD;
  const along = total / tail;
  const g = pen.pad;
  // A continuous strip of quads along the chain, each split into two triangles that share their corners with the
  // neighbours: the texture bends with the chain and no wedge of page opens between pieces on a tight turn
  // every other point of the smoothed chain: quads about as long as they are wide, so no triangle is a sliver
  const cols: number[] = [];
  for (let i = 0; i < nodes.length; i += 2) cols.push(i);
  if (cols[cols.length - 1] !== nodes.length - 1) cols.push(nodes.length - 1);
  const n = cols.length;
  const tops: P[] = [];
  const bots: P[] = [];
  const us: number[] = [];
  const v0 = -RIBBON_MID - g / ay;
  const v1 = r.nh - RIBBON_MID + g / ay;
  for (let c = 0; c < n; c++) {
    const i = cols[c] ?? 0;
    // the end takes its direction from a longer stretch: one short last piece can point anywhere
    const a = nodes[Math.max(0, i - (c === n - 1 ? 3 : 1))] ?? first;
    const b = nodes[Math.min(nodes.length - 1, i + 1)] ?? first;
    const p = nodes[i] ?? first;
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = -(b.y - a.y) / l;
    const ny = (b.x - a.x) / l;
    // the pen grows the piece past its swallow-tail end too: carry the last column on along the chain
    const ext = c === n - 1 ? (g / ax) * along : 0;
    const px = p.x + ((b.x - a.x) / l) * ext;
    const py = p.y + ((b.y - a.y) / l) * ext;
    tops.push([px + nx * v0 * kw, py + ny * v0 * kw]);
    bots.push([px + nx * v1 * kw, py + ny * v1 * kw]);
    us.push(r.x + (RIBBON_HEAD + (acc[i] ?? 0) / along) * ax + (c === n - 1 ? g : 0));
  }
  const m = ctx.getTransform();
  const grow = 0.75 / (Math.hypot(m.a, m.b) || 1);
  const sy0 = r.y - g;
  const sy1 = r.y + r.h + g;
  for (let i = 0; i < n - 1; i++) {
    const t0 = tops[i];
    const t1 = tops[i + 1];
    const b0 = bots[i];
    const b1 = bots[i + 1];
    const u0 = us[i];
    const u1 = us[i + 1];
    if (!t0 || !t1 || !b0 || !b1 || u0 === undefined || u1 === undefined || u1 - u0 < 1e-3) continue;
    texTri(ctx, pen.src, [u0, sy0], [u1, sy0], [u1, sy1], t0, t1, b1, grow);
    texTri(ctx, pen.src, [u0, sy0], [u1, sy1], [u0, sy1], t0, b1, b0, grow);
  }
  // the bow stays rigid at the knot, turned with the first stretch of ribbon
  const head = at(0);
  const hk = r.sx * K * scale;
  ctx.save();
  ctx.translate(first.x, first.y);
  ctx.rotate(head.a);
  ctx.drawImage(pen.src, r.x - g, r.y - g, (RIBBON_HEAD + 2) * ax + 2 * g, r.h + 2 * g, (-RIBBON_KNOT - g / ax) * hk, (-RIBBON_MID - g / ay) * kw, (RIBBON_HEAD + 2 + (2 * g) / ax) * hk, (r.nh + (2 * g) / ay) * kw);
  ctx.restore();
}

// ———————————————— bounds ————————————————

function figureBox(f: Frame, paint: boolean): LocalBox {
  if (f.plane && atlas) {
    const pts = [f.plane.n, f.plane.t, f.plane.r, f.plane.k];
    const pad = paint ? 6 : 0;
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    return { left: Math.min(...xs) - pad, top: Math.min(...ys) - pad, right: Math.max(...xs) + pad, bottom: Math.max(paint ? 2 : 0, Math.max(...ys) + pad) };
  }
  if (f.whole && atlas && f.rig.curl > 0.01) {
    const r = ATLAS_REGIONS[f.whole.part];
    const map = curlMap(f.whole, f.rig.curl, f.rig.rot);
    const pts: P[] = [];
    for (const [x, y] of [[0, 0], [r.nw, 0], [0, r.nh], [r.nw, r.nh], [r.nw / 2, 0], [r.nw / 2, r.nh]] as const) {
      const [dx, dy] = wholePoint(f.whole, x, y);
      pts.push(map(dx, dy));
    }
    const pad = paint ? 2.5 : -1.5;
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1] * f.rig.sy);
    return { left: Math.min(...xs) - pad, top: Math.min(...ys) - pad, right: Math.max(...xs) + pad, bottom: Math.max(paint ? 2 : 0, Math.max(...ys) + pad) };
  }
  if (f.whole && atlas) {
    const r = ATLAS_REGIONS[f.whole.part];
    const [l, t] = wholePoint(f.whole, 0, 0);
    const [rt, b] = wholePoint(f.whole, r.nw, r.nh);
    const pad = paint ? 2.5 : -1.5;
    return { left: l - pad, top: t * f.rig.sy - pad, right: rt + pad, bottom: Math.max(paint ? 2 : 0, b + pad) };
  }
  const pts: P[] = [
    ap(f.upper, -HALF_W, -UPPER),
    ap(f.upper, HALF_W, -UPPER),
    ap(f.lower, -HALF_W, (TEX.bottom - TEX.crease) * K),
    ap(f.lower, HALF_W, (TEX.bottom - TEX.crease) * K),
  ];
  if (f.rig.tuck < 0.5) pts.push(f.footN, f.footF);
  if (paint) {
    pts.push(ap(f.upper, CLIP_AT[0], CLIP_AT[1] - 21));
    for (const sh of [f.shoulderN, f.shoulderF]) pts.push([sh[0] - 21, sh[1] - 21], [sh[0] + 21, sh[1] + 21]);
    if (f.rig.hook > 0.5) {
      const k = knotPoint(f);
      pts.push([k[0], k[1] - HOOK_LEN - 3]);
    }
  }
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of pts) {
    const [x, y] = rotate(p, f.rot);
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  if (f.rig.tuck > 0.5) y1 = Math.min(y1, 0);
  const pad = paint ? 2.5 : 0;
  return { left: x0 - pad, top: y0 - pad, right: x1 + pad, bottom: Math.max(paint ? 2 : 0, y1 + pad) };
}

function scaleBox(b: LocalBox, k: number): LocalBox {
  return { left: b.left * k, top: b.top * k, right: b.right * k, bottom: b.bottom * k };
}

// ———————————————— the body ————————————————

/** Blend into a new pose over this many seconds (parameters, not pixels). */
const POSE_BLEND_SEC = 0.2;

export function createBookmarkCutoutBody(): VectorBody {
  void whenBookmarkArtReady();
  let current = '';
  let from: Rig = REST;
  let last: Rig = REST;
  let lastKey = '';
  let lastFrame: Frame | null = null;

  // when the dominant expression last changed (pose time), for moods that start with a jolt
  let mood = '';
  let moodAt = 0;
  const compute = (s: VectorDrawState): Frame => {
    const key = `${s.pose}|${String(s.poseTime)}|${String(s.time)}|${String(s.input.gaitPhase)}|${String(s.gaze.turn)}|${s.expression.dominant}`;
    if (key === lastKey && lastFrame) return lastFrame;
    if (s.pose !== current) {
      // whole turns are the same picture: a somersault that ended at −360° must not spin back through them
      from = { ...last, rot: last.rot - TAU * Math.round(last.rot / TAU) };
      current = s.pose;
      moodAt = 0;
    }
    if (s.expression.dominant !== mood) {
      mood = s.expression.dominant;
      moodAt = s.poseTime;
    }
    const target = moodRig(evalPose(s.pose, s, s.poseTime), s.pose, s.expression.weights, s.poseTime, Math.max(0, s.poseTime - moodAt));
    const rig = blendRig(from, target, smooth(s.poseTime / POSE_BLEND_SEC));
    last = rig;
    lastFrame = frameOf(s, rig);
    lastKey = key;
    return lastFrame;
  };

  const u = (s: VectorDrawState): number => s.heightPx / H0;

  return {
    poses: POSE_NAMES,
    expressions: EXPRESSIONS,
    // A paper sprite has no tongue: every other contact marker is emitted by some pose
    markers: CONTACT_MARKERS.filter((m) => m !== 'tongueReach' && m !== 'tongueRetract'),
    timing,
    box(s) {
      return scaleBox(figureBox(compute(s), false), u(s));
    },
    paintBox(s) {
      return scaleBox(figureBox(compute(s), true), u(s));
    },
    head(s) {
      const f = compute(s);
      if (f.whole && atlas) {
        const [wx, wy] = wholePoint(f.whole, f.whole.head[0], f.whole.head[1]);
        const [hx, hy] = f.rig.curl > 0.01 ? curlMap(f.whole, f.rig.curl, f.rig.rot)(wx, wy) : [wx, wy];
        return { x: hx * u(s), y: hy * u(s) };
      }
      if (f.plane && atlas) {
        const [hx, hy] = rotate(ap(f.plane.face, ...card(TEX.cx, 130)), f.rot);
        return { x: hx * u(s), y: hy * u(s) };
      }
      const [x, y] = rotate(ap(f.upper, 0, -UPPER * 0.55), f.rot);
      return { x: x * u(s), y: y * u(s) };
    },
    key(s) {
      return `${s.expression.dominant}|${String(Math.round(Math.abs(s.gaze.turn) * 6))}|${atlas ? 1 : 0}`;
    },
    chains: [RIBBON],
    chainAnchor(_id, s, out) {
      const f = compute(s);
      const k = u(s);
      if (f.whole && atlas) {
        // lying down, the ribbon runs from the knot under the clip back along the ground, under the card
        const [wx, wy] = wholePoint(f.whole, f.whole.knot[0], f.whole.knot[1]);
        const [kx, ky] = f.rig.curl > 0.01 ? curlMap(f.whole, f.rig.curl, f.rig.rot)(wx, wy) : [wx, wy];
        out.x = kx * k * f.rig.sx;
        out.y = ky * k * f.rig.sy;
        out.angle = Math.PI - 0.35;
        out.curl = 1;
        return;
      }
      if (f.plane && atlas) {
        // a paper plane trails its ribbon from the tail
        const at = rotate(lerpP(f.plane.r, f.plane.t, 0.35), f.rot);
        out.x = at[0] * k;
        out.y = at[1] * k;
        out.angle = Math.PI + 0.12 + Math.atan2(f.plane.n[1] - f.plane.r[1], f.plane.n[0] - f.plane.r[0]);
        out.curl = 1;
        return;
      }
      const at = rotate(knotPoint(f), f.rot);
      out.x = at[0] * k;
      out.y = at[1] * k;
      // the ribbon leaves the knot along the card's downward edge, flaring out away from the tag
      out.angle = Math.atan2(-f.upper[3], -f.upper[2]) + Math.PI + f.rot - (f.back ? -RIBBON_FLARE : RIBBON_FLARE);
      out.curl = f.back ? -1 : 1;
    },
    chainPath(_slot, nodes, scale, s) {
      return compute(s).rig.tuck > 0.5 ? smoothChain(nodes) : ribbonPath(nodes, scale, s.input, onDark(s) ? RIM_DARK_PX : RIM_LIGHT_PX);
    },
    drawChain(ctx, _slot, nodes, scale, s) {
      ctx.save();
      ctx.imageSmoothingQuality = 'high';
      const f = compute(s);
      // tucked into a card (standing or asleep) the ribbon goes in with it: draped down the card's front it hid
      // whatever the card says under its top edge
      drawRibbon(ctx, nodes, scale, s, f.rig.tuck > 0.5);
      ctx.restore();
    },
    draw(ctx, s) {
      const f = compute(s);
      ctx.save();
      // the atlas is drawn smaller than it was packed: filtered, so the drawn ink stays smooth
      ctx.imageSmoothingQuality = 'high';
      const k = u(s);
      ctx.scale(k, k);
      drawFigure(ctx, s, f);
      ctx.restore();
    },
  };
}
