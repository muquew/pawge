/**
 * Bookmark Sprite: the face. Eyes and mouth follow the ten faces on the expression sheet, as numbers instead of
 * pictures: the ring and pupil of the drawn eye under lids that open, narrow and slant, and one mouth line that bends,
 * opens and wobbles. Moods therefore pass into each other through every face in between, and a blink is the lid coming down.
 *
 * Each feature sits on the card as if it were round: turning slides it toward the leading edge and narrows it.
 */
import { cardAngle, onCard, trace, type Figure, type XY } from './figure.js';
import { clamp, D2R, lerp, sm } from './rig.js';
import { COLORS } from './shapes.js';

/** How the face is drawn this frame. */
export interface FaceState {
  /** Mood name → share (they add up to about 1 while one passes into another) */
  readonly moods: ReadonlyArray<readonly [string, number]>;
  /** 1 open .. 0 shut, for blinking and for sleep */
  readonly open: number;
  /** Gaze, -1..1, + forward and + down */
  readonly gx: number;
  readonly gy: number;
  readonly blush: number;
  /** A mouth the pose puts on whatever the mood (a yawn), and how much of it */
  readonly mouth?: Mouth | undefined;
  readonly mouthBy?: number | undefined;
}

interface Eyes {
  /** Upper lid's height at the outer and inner corner (1.2 clear of the eye, -1 at its bottom), and how it bows */
  readonly out: number;
  readonly in: number;
  readonly bow: number;
  /** Lower lid's height (-1.2 clear of the eye) */
  readonly low: number;
  readonly pupil: number;
  /** Where the eyes drift by themselves */
  readonly x: number;
  readonly y: number;
  /** Brows: height above the eye (0 none), and how they slant (+ inner end up) */
  readonly brow: number;
  readonly slant: number;
  /** Only the leading eye's brow goes up, 0..1 */
  readonly cock: number;
}

/** The mouth: half width, how far the middle hangs below the ends, how far it opens, waviness, dark inside, and its place. */
export interface Mouth {
  readonly w: number;
  readonly c: number;
  readonly h: number;
  readonly wave: number;
  readonly dark: number;
  readonly x: number;
  readonly y: number;
  /** Its leading end this much higher than the other */
  readonly skew: number;
}

/** Eyes drawn as lines: smiling shut, resting shut, and seeing stars */
type Shut = 'smile' | 'rest' | 'dizzy';

interface Mood {
  readonly eyes: Eyes;
  readonly shut?: Shut;
  readonly mouth: Mouth;
  readonly blush: number;
}

const OPEN: Eyes = { out: 1.25, in: 1.25, bow: 0, low: -1.25, pupil: 1, x: 0, y: 0, brow: 0, slant: 0, cock: 0 };
const SMILE: Mouth = { w: 26, c: 17, h: 0, wave: 0, dark: 0, x: 0, y: 0, skew: 0 };
const eyes = (o: Partial<Eyes>): Eyes => ({ ...OPEN, ...o });
const mouth = (o: Partial<Mouth>): Mouth => ({ ...SMILE, ...o });

const NEUTRAL: Mood = { eyes: OPEN, mouth: SMILE, blush: 0 };

const MOODS: Readonly<Record<string, Mood>> = {
  neutral: NEUTRAL,
  happy: { eyes: eyes({ low: -0.86 }), mouth: mouth({ w: 27, c: 9, h: 25, y: 3 }), blush: 0.35 },
  joy: { eyes: OPEN, shut: 'smile', mouth: mouth({ w: 29, c: 8, h: 30, y: 5 }), blush: 0.9 },
  curious: { eyes: eyes({ pupil: 1.06, brow: 1, slant: 0.1 }), mouth: mouth({ w: 17, c: 9, x: 6 }), blush: 0 },
  focused: { eyes: eyes({ out: 0.26, in: 0.4, bow: 0.4, low: -0.98, pupil: 0.96 }), mouth: mouth({ w: 17, c: 6 }), blush: 0 },
  surprised: { eyes: eyes({ pupil: 0.8, brow: 1.25 }), mouth: mouth({ w: 11, c: -11, h: 27, dark: 1, y: 2 }), blush: 0 },
  shy: { eyes: eyes({ out: 0.42, in: 0.6, bow: 0.12, x: 0.45, y: 0.75, brow: 0.7, slant: 0.5 }), mouth: mouth({ w: 15, c: 7, wave: 1.4 }), blush: 1 },
  sleepy: { eyes: eyes({ out: -0.12, in: 0.22, bow: 0.12, y: -0.1, pupil: 0.74 }), mouth: mouth({ w: 12, c: 4, y: -3 }), blush: 0.12 },
  annoyed: { eyes: eyes({ out: 0.92, in: 0.12, bow: -0.08 }), mouth: mouth({ w: 24, c: -15, y: -6 }), blush: 0 },
  sad: { eyes: eyes({ out: 0.16, in: 0.78, bow: -0.1, y: 0.4, brow: 0.9, slant: 0.9 }), mouth: mouth({ w: 22, c: -14, y: -6 }), blush: 0 },
  dizzy: { eyes: OPEN, shut: 'dizzy', mouth: mouth({ w: 52, c: 0, wave: 6.5, y: -5 }), blush: 0 },
  love: { eyes: OPEN, shut: 'smile', mouth: mouth({ w: 25, c: 12, h: 17, y: 3 }), blush: 1 },
  'x-proud': { eyes: eyes({ out: 0.34, in: 0.3, low: -0.98, pupil: 0.76, x: -0.95, y: 0.1, brow: 1.1, slant: 0.1, cock: 1 }), mouth: mouth({ w: 32, c: 13, x: 5, skew: 9 }), blush: 0.2 },
  'x-squint': { eyes: eyes({ out: 0.3, in: 0.12, bow: 0.18, low: -0.72, pupil: 0.72, x: 0.25, y: 0.15 }), mouth: mouth({ w: 16, c: 6 }), blush: 0 },
  // neither cross nor smiling (its resting face smiles): lids half down, the mouth nearly a straight line
  'x-glum': { eyes: eyes({ out: 0.6, in: 0.46, bow: 0.14, y: 0.12 }), mouth: mouth({ w: 17, c: -2, y: -3 }), blush: 0 },
};

/** A yawn: the mouth wide open and dark. */
export const YAWN: Mouth = { w: 26, c: -16, h: 58, wave: 0, dark: 0.8, x: 0, y: 8, skew: 0 };

// ———————————————— geometry ————————————————

const EYE_X = 71;
const EYE_Y = 347;
const RX = 41;
const RY = 39.6;
const PUPIL = 29;
const MOUTH_Y = 287;
/** The card counts as a roll of paper this big around for the face */
const ROUND = 165;

interface Spot {
  readonly at: XY;
  /** Across-the-card scale left at this turn (0 = gone round the edge) */
  readonly k: number;
}

/** Where a feature at (x, y) on the card's face shows at this turn. */
function spot(f: Figure, x: number, y: number): Spot | null {
  const th = (clamp(f.rig.yaw, 0, 1) * 56 + f.rig.face * 24) * D2R;
  const p0 = Math.asin(clamp(x / ROUND, -0.95, 0.95));
  const p = p0 + th;
  const c = Math.cos(p);
  const k = (Math.max(0, c) / Math.cos(p0)) * lerp(1, 0.9, Math.min(1, Math.abs(th) / 0.9)) * sm((c - 0.2) / 0.22);
  if (k < 0.04) return null;
  return { at: onCard(f.card, 158 * Math.sin(p), y + f.rig.faceY), k };
}

function mix(moods: FaceState['moods']): { eyes: Eyes; mouth: Mouth; blush: number; shut: number; kind: Shut } {
  const e: Record<keyof Eyes, number> = { out: 0, in: 0, bow: 0, low: 0, pupil: 0, x: 0, y: 0, brow: 0, slant: 0, cock: 0 };
  const m: Record<keyof Mouth, number> = { w: 0, c: 0, h: 0, wave: 0, dark: 0, x: 0, y: 0, skew: 0 };
  let blush = 0;
  let total = 0;
  let shut = 0;
  let kind: Shut = 'rest';
  let most = 0;
  for (const [name, w] of moods) {
    const mood = MOODS[name] ?? NEUTRAL;
    total += w;
    for (const k of Object.keys(e) as Array<keyof Eyes>) e[k] += mood.eyes[k] * w;
    for (const k of Object.keys(m) as Array<keyof Mouth>) m[k] += mood.mouth[k] * w;
    blush += mood.blush * w;
    if (mood.shut) {
      shut += w;
      if (w > most) {
        most = w;
        kind = mood.shut;
      }
    }
  }
  const t = total > 1e-3 ? total : 1;
  if (total <= 1e-3) return { eyes: OPEN, mouth: SMILE, blush: 0, shut: 0, kind: 'rest' };
  for (const k of Object.keys(e) as Array<keyof Eyes>) e[k] /= t;
  for (const k of Object.keys(m) as Array<keyof Mouth>) m[k] /= t;
  return { eyes: e, mouth: m, blush: blush / t, shut: shut / t, kind };
}

export function drawFace(ctx: CanvasRenderingContext2D, f: Figure, s: FaceState, line: number): void {
  const m = mix(s.moods);
  // passing into a face with shut eyes, the lids come down first, like a blink
  const open = clamp(s.open, 0, 1) * (1 - sm(m.shut * 1.6));
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const blush = clamp(m.blush + s.blush, 0, 1);
  for (const near of [true, false]) {
    const out = near ? -1 : 1;
    const at = spot(f, out * EYE_X, EYE_Y);
    const tilt = cardAngle(f.card, EYE_Y);
    if (blush > 0.03) {
      const b = spot(f, out * (EYE_X + 14), EYE_Y - 52);
      if (b) {
        ctx.save();
        into(ctx, b, tilt);
        ctx.globalAlpha *= blush * 0.75;
        ctx.fillStyle = COLORS.blush;
        for (const r of [1, 0.72]) {
          ctx.beginPath();
          ctx.ellipse(0, 0, 27 * r, 12 * r, 0, 0, TWO_PI);
          ctx.fill();
        }
        ctx.restore();
      }
    }
    if (!at) continue;
    ctx.save();
    into(ctx, at, tilt);
    if (open < 0.34) drawShut(ctx, m.shut > 0.5 && s.open > 0.34 ? m.kind : 'rest', near, line);
    else drawOpen(ctx, m.eyes, sm((open - 0.2) / 0.8), out, clamp(s.gx + m.eyes.x, -1.1, 1.1), clamp(s.gy + m.eyes.y, -1.1, 1.1), line);
    if (m.eyes.brow > 0.35 && m.shut < 0.5 && (!near || m.eyes.cock < 0.5)) drawBrow(ctx, m.eyes, out, line);
    ctx.restore();
  }
  const by = s.mouth ? clamp(s.mouthBy ?? 1, 0, 1) : 0;
  const k = s.mouth && by > 0 ? blendMouth(m.mouth, s.mouth, by) : m.mouth;
  // side-on it stays inside the edge of the card, or an open one is cut in half
  const at = spot(f, k.x - 34 * sm((f.card.turned - 0.5) * 2), MOUTH_Y + k.y);
  if (at) {
    ctx.save();
    into(ctx, at, cardAngle(f.card, MOUTH_Y));
    drawMouth(ctx, k, line);
    ctx.restore();
  }
}

const TWO_PI = Math.PI * 2;

function into(ctx: CanvasRenderingContext2D, s: Spot, tilt: number): void {
  ctx.translate(s.at[0], s.at[1]);
  ctx.rotate(-tilt);
  ctx.scale(s.k, 1);
}

function blendMouth(a: Mouth, b: Mouth, t: number): Mouth {
  return { w: lerp(a.w, b.w, t), c: lerp(a.c, b.c, t), h: lerp(a.h, b.h, t), wave: lerp(a.wave, b.wave, t), dark: lerp(a.dark, b.dark, t), x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), skew: lerp(a.skew, b.skew, t) };
}

// ———————————————— eyes ————————————————

/** An open eye: ring, white, pupil with its light, all under the lids. `out` = which way its outer corner is. */
function drawOpen(ctx: CanvasRenderingContext2D, e: Eyes, open: number, out: number, gx: number, gy: number, line: number): void {
  // y up; heights are shares of the eye's own height
  const top = (u: number): number => {
    const v = (u * out + 1) / 2;
    const round = 1 - (2 * v - 1) ** 2;
    const lid = lerp(e.in, e.out, v) + e.bow * round;
    // on its way down the lid goes round the eye, it isn't a shutter
    return (lerp(-0.9, lid, open) + 1.6 * open * (1 - open) * round) * RY;
  };
  const low = Math.min(e.low, lerp(-0.95, e.low, open)) * RY;
  const N = 10;
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i <= N; i++) {
    const u = -1 + (2 * i) / N;
    const x = u * RX * 1.2;
    if (i === 0) ctx.moveTo(x, top(u * 1.2));
    else ctx.lineTo(x, top(u * 1.2));
  }
  ctx.lineTo(RX * 1.2, low);
  ctx.lineTo(-RX * 1.2, low);
  ctx.closePath();
  ctx.clip();
  ctx.fillStyle = COLORS.ink;
  ctx.beginPath();
  ctx.ellipse(0, 0, RX, RY, 0, 0, TWO_PI);
  ctx.fill();
  // the ring is heavier along the top
  const ring = line * 0.72;
  ctx.fillStyle = COLORS.paper;
  ctx.beginPath();
  ctx.ellipse(0, -line * 0.26, RX - ring, RY - ring * 0.94, 0, 0, TWO_PI);
  ctx.fill();
  ctx.clip();
  const px = -out * 6.5 * (1 - Math.min(1, Math.abs(gx))) + gx * 13;
  const py = -3 - gy * 11;
  ctx.fillStyle = COLORS.ink;
  ctx.beginPath();
  ctx.ellipse(px, py, PUPIL * e.pupil, PUPIL * e.pupil, 0, 0, TWO_PI);
  ctx.fill();
  ctx.fillStyle = COLORS.paper;
  ctx.beginPath();
  ctx.ellipse(px + 11.5 * e.pupil, py + 11 * e.pupil, 7.6, 7.6, 0, 0, TWO_PI);
  ctx.fill();
  ctx.restore();
  // the lids' own lines, where they cross the eye
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = line * 1.12;
  lidLine(ctx, top);
  if (low > -RY) {
    ctx.lineWidth = line * 0.9;
    lidLine(ctx, (u) => low + (1 - u * u) * 3);
  }
}

function lidLine(ctx: CanvasRenderingContext2D, y: (u: number) => number): void {
  const pts: XY[] = [];
  for (let i = 0; i <= 16; i++) {
    const u = -1 + i / 8;
    const h = y(u);
    if ((h / RY) ** 2 + u * u <= 1.02) pts.push([u * (RX - 2), h]);
  }
  if (pts.length < 2) return;
  trace(ctx, pts, false);
  ctx.stroke();
}

const SMILE_ARC: ReadonlyArray<XY> = [[-28, -13], [-23, -3], [-13, 3], [0, 5], [13, 3], [23, -3], [28, -13]];
const REST_ARC: ReadonlyArray<XY> = [[-28, -6], [-22, -15], [-12, -21], [0, -23], [12, -21], [22, -15], [28, -6]];
const SMILE_LASH: ReadonlyArray<readonly [XY, XY]> = [[[-24, -4], [-33, 2]], [[-28, -11], [-39, -8.5]]];
const REST_LASH: ReadonlyArray<readonly [XY, XY]> = [[[-28, -8], [-39, -10.5]], [[-23, -14], [-32, -19]]];

function drawShut(ctx: CanvasRenderingContext2D, kind: Shut, near: boolean, line: number): void {
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = line;
  if (!near) ctx.scale(-1, 1);
  if (kind === 'dizzy') {
    if (near) {
      const pts: XY[] = [];
      for (let i = 0; i <= 44; i++) {
        const a = -0.6 + (i / 44) * TWO_PI * 2.35;
        const r = 3 + (35 * i) / 44;
        pts.push([Math.cos(a) * r, Math.sin(a) * r]);
      }
      trace(ctx, pts, false);
      ctx.stroke();
    } else {
      for (const d of [1, -1]) {
        ctx.beginPath();
        ctx.moveTo(-23, -23 * d);
        ctx.lineTo(23, 23 * d);
        ctx.stroke();
      }
    }
    return;
  }
  trace(ctx, kind === 'smile' ? SMILE_ARC : REST_ARC, false);
  ctx.stroke();
  ctx.lineWidth = line * 0.72;
  for (const [a, b] of kind === 'smile' ? SMILE_LASH : REST_LASH) {
    ctx.beginPath();
    ctx.moveTo(a[0], a[1]);
    ctx.lineTo(b[0], b[1]);
    ctx.stroke();
  }
}

function drawBrow(ctx: CanvasRenderingContext2D, e: Eyes, out: number, line: number): void {
  const up = 44 + 16 * Math.min(1.3, e.brow);
  const pts: XY[] = [];
  for (let i = 0; i <= 4; i++) {
    const u = -1 + i / 2;
    // u = 1 at the outer end
    pts.push([out * (u * 19 + 3), up + (1 - u * u) * 7 - e.slant * u * 13]);
  }
  ctx.save();
  ctx.globalAlpha *= sm((e.brow - 0.35) / 0.25);
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = line * 0.92;
  trace(ctx, pts, false);
  ctx.stroke();
  ctx.restore();
}

// ———————————————— mouth ————————————————

function drawMouth(ctx: CanvasRenderingContext2D, m: Mouth, line: number): void {
  const N = m.wave > 2 ? 28 : 12;
  const top: XY[] = [];
  const low: XY[] = [];
  for (let i = 0; i <= N; i++) {
    const u = -1 + (2 * i) / N;
    const x = u * m.w;
    const y = -m.c * (1 - u * u) + (m.skew * u) / 2 + m.wave * Math.sin(u * Math.PI * 3.5 + 0.6);
    top.push([x, y]);
    low.push([x, y - m.h * Math.sqrt(Math.max(0, 1 - u * u))]);
  }
  ctx.strokeStyle = COLORS.ink;
  ctx.lineWidth = line;
  if (m.h < 3) {
    trace(ctx, top, false);
    ctx.stroke();
    return;
  }
  const loop = [...top, ...low.slice(1, -1).reverse()];
  trace(ctx, loop, true);
  ctx.fillStyle = COLORS.ink;
  ctx.fill();
  ctx.stroke();
  // inside: light, as on the sheet; a round "oh" and a yawn are dark, with a tongue once there is room for one
  const room = m.h - line * 0.4;
  if (m.dark < 0.5) {
    ctx.save();
    ctx.clip();
    ctx.fillStyle = COLORS.paper;
    ctx.beginPath();
    ctx.ellipse(0, -m.c - m.h * 0.42, m.w * 0.62, Math.max(0, room * 0.3), 0, 0, TWO_PI);
    ctx.fill();
    ctx.restore();
  } else if (m.h > 34) {
    ctx.save();
    ctx.clip();
    ctx.fillStyle = COLORS.coral;
    ctx.beginPath();
    ctx.ellipse(0, -m.c - m.h * 0.92, m.w * 0.72, m.h * 0.34, 0, 0, TWO_PI);
    ctx.fill();
    ctx.restore();
  }
}
