/**
 * Pixel Chameleon PixelPack: body frames are rasterised per pose from the parametric model in draw.ts;
 * pupils, shut eyes, expressions and mouths are separate overlays. Identical frames are stored once.
 * The pack is built on first use and shared by every instance.
 */
import type { CharacterSpec, ContactMarker } from '@pawge/contracts';
import { encodePixelFrame, type FrameClip, type PixelColor, type PixelExpression, type PixelPackV1 } from '@pawge/kit-render-2d';
import { ANCHOR, blush, brow, C, drawBody, faceOffset, FRAME_H, FRAME_W, headPoints, IDLE_POSE, mouth, pupil, Raster, rotateHanging, type BodyPose, type EyeStyle, type MouthShape } from './draw.js';

/**
 * Palette (order matches C in draw.ts). The body is all palette tokens, so camouflage recolours it in one
 * sweep: lit and highlight lean on base/accent, shadows on the teal shade token (a hue-shifted ramp).
 * Mouth, tongue, iris, pupil, glint and blush are fixed colours.
 */
export const CHAMELEON_PIXEL_PALETTE: ReadonlyArray<PixelColor> = [
  { token: 'outline' },
  { token: 'accent', tone: 0.3 },
  { token: 'base', tone: 0.24 },
  { token: 'base' },
  { token: 'shade' },
  { token: 'shade', tone: -0.32 },
  { token: 'accent', tone: 0.42 },
  { token: 'accent' },
  { token: 'base', tone: -0.13 },
  { token: 'shade', tone: 0.12 },
  { token: 'accent', tone: -0.12 },
  { token: 'shade', tone: -0.18 },
  { color: '#6e2a26' },
  { color: '#de5a4c' },
  { color: '#f6c43c' },
  { color: '#c98a1e' },
  { color: '#16130f' },
  { color: '#fffaf0' },
  { color: '#f29a86' },
];

/** 舌头的固定色（技能画长舌时与躯体一致）：和书签精灵的朱红丝线同一家族 */
export const TONGUE_COLOR = '#de5a4c';
export const TONGUE_DARK = '#a83a30';
export const TONGUE_LIGHT = '#f4a093';

/** 表情：眼睑（大眼 / 小眼）、瞳孔缩放、眼型、嘴型、腮红 */
interface ExprSpec {
  readonly lid: readonly [number, number];
  readonly pupilK: number;
  readonly style: EyeStyle;
  readonly mouth: MouthShape;
  readonly blush?: boolean;
}

export const CHAMELEON_EXPRESSIONS: Readonly<Record<string, ExprSpec>> = {
  neutral: { lid: [0, 0], pupilK: 1, style: 'none', mouth: 'neutral' },
  happy: { lid: [0.16, 0.15], pupilK: 1, style: 'happy', mouth: 'smile' },
  joy: { lid: [0.08, 0.08], pupilK: 1.12, style: 'happy', mouth: 'smile' },
  curious: { lid: [0, 0], pupilK: 1.16, style: 'none', mouth: 'neutral' },
  focused: { lid: [0.12, 0.1], pupilK: 0.85, style: 'focused', mouth: 'flat' },
  surprised: { lid: [0, 0], pupilK: 1.3, style: 'none', mouth: 'o' },
  shy: { lid: [0.34, 0.31], pupilK: 0.95, style: 'none', mouth: 'wavy', blush: true },
  sleepy: { lid: [0.62, 0.57], pupilK: 1, style: 'none', mouth: 'flat' },
  annoyed: { lid: [0.2, 0.18], pupilK: 0.9, style: 'angry', mouth: 'flat' },
  sad: { lid: [0.25, 0.23], pupilK: 1, style: 'sad', mouth: 'sad' },
  dizzy: { lid: [0, 0], pupilK: 1, style: 'dizzy', mouth: 'wavy' },
  love: { lid: [0.16, 0.15], pupilK: 1.1, style: 'happy', mouth: 'smile', blush: true },
  'x-sneaky': { lid: [0.38, 0.35], pupilK: 1, style: 'none', mouth: 'smug' },
  'x-blep': { lid: [0, 0], pupilK: 1.1, style: 'none', mouth: 'blep' },
};

type Frame = Partial<BodyPose>;

interface ClipSpec {
  readonly frames: ReadonlyArray<Frame>;
  readonly ms: number | ReadonlyArray<number>;
  readonly loop?: boolean;
  readonly gait?: boolean;
  readonly markers?: Partial<Record<ContactMarker, number | ReadonlyArray<number>>>;
  readonly look?: ReadonlyArray<ReadonlyArray<readonly [number, number]>>;
  readonly eyes?: 'open' | 'closed' | 'hidden';
  /** 躯体帧不画任何东西时替换为倒挂旋转 */
  readonly rotate?: boolean;
}

const TAU = Math.PI * 2;
/** Tail drift period (draw.ts uses sin(t / 780)) */
const TAIL_MS = 780 * TAU;

function seq(n: number, f: (u: number, i: number) => Frame): Frame[] {
  return Array.from({ length: n }, (_, i) => f(i / n, i));
}

function walkFrames(run: boolean): Frame[] {
  return seq(6, (u) => ({
    gait: u,
    gaitBlend: 1,
    t: u * TAIL_MS,
    // Up on its legs, rocking forward and back the way chameleons walk, head pushed ahead and the tail let out
    // long behind for balance (standing still, it winds the tail up again)
    bob: -0.9 + Math.abs(Math.cos(u * TAU)) * -0.8 * (run ? 1.4 : 1),
    rock: Math.sin(u * TAU) * (run ? 1.5 : 1.3),
    headX: run ? 1.6 : 1,
    headY: -0.4,
    tailSway: Math.sin(u * TAU + Math.PI) * 1.7,
    tailCurl: 0.1 + Math.sin(u * Math.PI) * 0.06,
  }));
}

/** 全部片段（核心姿态 18 个、技能用到的动作姿态与 4 个私有姿态） */
export const CHAMELEON_CLIPS: Readonly<Record<string, ClipSpec>> = {
  // Settled low on the perch, tail wound into a tight spiral, head lifted a little: breathing is all that moves
  idle: { frames: seq(6, (u) => ({ t: u * TAIL_MS, bob: 0.3 + Math.sin(u * TAU) * 0.3, crouch: 0.3, headY: -0.5, rock: 0.5 + Math.sin(u * TAU) * 0.2, tailCurl: 0.86 + Math.sin(u * TAU) * 0.03 })), ms: 260 },
  walk: { frames: walkFrames(false), ms: 110, gait: true, markers: { footDown: [0, 3] } },
  run: { frames: walkFrames(true), ms: 80, gait: true, markers: { footDown: [0, 3] } },
  jump: { frames: [{ air: 0.75, tailCurl: 0.22, bob: -1 }, { air: 0.8, tailCurl: 0.25, bob: -1.2, t: 600 }], ms: 140 },
  fall: { frames: [{ air: 1, tailCurl: 0.92, startle: 0.3 }, { air: 1, tailCurl: 0.95, startle: 0.4, t: 700 }], ms: 140 },
  land: { frames: [{ landK: 1, bob: 2.1, tailCurl: 0.5 }, { landK: 0.6, bob: 1.3, tailCurl: 0.6 }, { landK: 0.2, bob: 0.4, tailCurl: 0.7 }], ms: 80, loop: false, markers: { landImpact: 0 } },
  climb: { frames: seq(4, (u) => ({ climb: true, gait: u, gaitBlend: 0.8, tailCurl: 0.88 + Math.sin(u * TAU) * 0.08, t: u * TAIL_MS })), ms: 150, gait: true, markers: { footDown: 2 } },
  hang: { frames: seq(4, (u) => ({ hang: true, t: u * 1885, tailCurl: 0.9, bob: -0.5 })), ms: 200 },
  sit: { frames: seq(4, (u) => ({ sit: 1, tailCurl: 0.92, bob: Math.sin(u * TAU) * 0.35, t: u * TAIL_MS })), ms: 320 },
  lie: { frames: seq(2, (u) => ({ sit: 1, sleep: 0.55, tailCurl: 0.96, bob: Math.sin(u * TAU) * 0.4 })), ms: 700 },
  sleep: { frames: seq(4, (u) => ({ sleep: 1, tailCurl: 1, puff: 0.1 + Math.sin(u * TAU) * 0.07, bob: Math.sin(u * TAU) * 0.7, t: u * TAIL_MS })), ms: 420 },
  dragged: { frames: seq(4, (u) => ({ dangle: true, tailCurl: 0.92, t: u * 1885 })), ms: 120 },
  thrown: { frames: [{ air: 1, startle: 1, tailCurl: 0.98 }, { air: 1, startle: 0.8, tailCurl: 0.98, t: 500 }], ms: 100 },
  dizzy: { frames: seq(6, (u) => ({ rock: Math.sin(u * TAU) * 1.6, headX: Math.sin(u * TAU) * 0.8, tailCurl: 0.8, t: u * TAIL_MS })), ms: 140 },
  peek: { frames: seq(2, (u) => ({ headX: 2.5, bob: 1.9, tailCurl: 0.95, t: u * 900 })), ms: 500 },
  coverEyes: { frames: seq(2, (u) => ({ armUp: true, armMode: 'cover', sit: 0.5, headY: 2.2, aimDip: 0.9, tailCurl: 0.98, bob: u * 0.4, bakeEyes: { lid: 1, lookA: [0, 0], lookB: [0, 0] } })), ms: 600, eyes: 'hidden' },
  turnAway: { frames: seq(2, (u) => ({ sleep: 0.5, headY: 1, tailCurl: 1, bob: u * 0.4 })), ms: 600, eyes: 'closed' },
  interrupted: { frames: [{ startle: 1, bob: -1.2, tailCurl: 0.98 }, { startle: 0.6, bob: -0.6, tailCurl: 0.95 }, { startle: 0.2, tailCurl: 0.85 }], ms: [90, 120, 160], loop: false },
  // —— 动作姿态 ——
  wave: { frames: seq(4, (u) => ({ armUp: true, armMode: 'wave', armPhase: u, t: u * TAIL_MS })), ms: 150 },
  // Cheer: rears up on the hind legs, front feet off the ground, crest raised, tail swinging free
  cheer: { frames: seq(4, (u) => ({ armUp: true, armMode: 'up', armPhase: u, bob: -Math.abs(Math.sin(u * TAU)) * 1.4, flash: true, tailCurl: 0.45 + Math.sin(u * TAU) * 0.1, t: u * TAIL_MS })), ms: 130 },
  stretch: { frames: [0.3, 0.7, 1, 1].map((k) => ({ armUp: true, armMode: 'stretch' as const, armK: k, headX: k * 2.3, tailSway: -k * 2.2, tailCurl: 0.3, bob: k * 1.5 })), ms: [160, 160, 260, 400] },
  look: { frames: seq(4, (u) => ({ headX: Math.sin(u * TAU) * 1.3, rock: Math.sin(u * TAU) * 0.8, t: u * TAIL_MS })), ms: 240 },
  read: { frames: seq(2, (u) => ({ sit: 0.6, headY: 1, aimDip: 0.5, tailCurl: 0.9, bob: u * 0.3 })), ms: 600 },
  shrug: { frames: [{ puff: 0.15 }, { puff: 0.35, headY: -0.6, rock: -0.6 }, { puff: 0.35, headY: -0.6, rock: 0.6 }], ms: [120, 260, 260], loop: false },
  windup: { frames: [{ bob: 1.2, tailCurl: 0.9, puff: 0.15, headX: -0.6 }, { bob: 1.9, tailCurl: 0.95, puff: 0.25, headX: -1 }], ms: [140, 400], loop: false },
  stomp: { frames: [{ stomp: 0.6, bob: -0.4 }, { stomp: 1, bob: -0.8 }, { stomp: 1, bob: -0.8 }, { stomp: 0, bob: 1 }, { stomp: 0, bob: 0.4 }], ms: [90, 90, 70, 90, 160], loop: false, markers: { footDown: 3 } },
  push: { frames: [{ headX: 1.2, bob: 0.6 }, { headX: 2.4, bob: 1, rock: 0.8 }, { headX: 2, bob: 0.8 }], ms: [120, 200, 200], loop: false, markers: { handHit: 1 } },
  pull: { frames: seq(4, (u) => ({ mouth: 'open', headX: -1.5 - Math.sin(u * TAU) * 0.6, rock: -1, bob: 0.6 + Math.sin(u * TAU) * 0.3, tailCurl: 0.95 })), ms: 140, markers: { grabClose: 0 } },
  grab: { frames: [{ aimDip: 0.6, headX: 0.6 }, { mouth: 'open', aimDip: 1, headX: 1.2 }, { mouth: 'hold', aimDip: 0.4, headX: 0.6 }, { mouth: 'hold' }], ms: [100, 120, 160, 300], loop: false, markers: { grabClose: 2 } },
  carry: { frames: walkFrames(false).map((f) => ({ ...f, mouth: 'hold' as const, headY: -0.5 })), ms: 110, gait: true, markers: { footDown: [0, 3] } },
  toss: { frames: [{ mouth: 'hold', headY: 1, aimDip: 0.6 }, { mouth: 'hold', headY: -1.2, headX: 0.6 }, { mouth: 'open', headY: -2, headX: 1 }, { headY: -1, headX: 0.4 }], ms: [120, 90, 120, 220], loop: false, markers: { release: 2 } },
  catch: { frames: [{ mouth: 'open', headY: -1.5 }, { mouth: 'wide', headY: -2, headX: 0.6 }, { mouth: 'hold', headY: -0.6 }, { mouth: 'hold' }], ms: [120, 120, 120, 260], loop: false, markers: { grabClose: 2 } },
  lick: { frames: [{ aimDip: 0.6, puff: 0.2 }, { mouth: 'open', aimDip: 1 }, { mouth: 'open', aimDip: 1, gulp: 0.4 }, { mouth: 'open', aimDip: 0.6 }, { gulp: 0.6 }], ms: [100, 100, 260, 100, 200], loop: false, markers: { tongueReach: 1, tongueRetract: 3 } },
  // —— 私有姿态（蓝图 2.5.2） ——
  'x-tongueShot': {
    frames: [
      // Anticipation: the whole body draws back and sinks, the throat puffs, the crest goes up
      { puff: 0.5, bob: 1.2, crouch: 0.4, headX: -1.6, tailCurl: 0.95, flash: true },
      { puff: 0.8, bob: 1.6, crouch: 0.7, headX: -2.6, aimDip: 0.4, tailCurl: 1, flash: true },
      // The shot: everything lunges forward behind the tongue
      { mouth: 'shot', aimDip: 1.2, headX: 3.2, gulp: 0.3, tailCurl: 0.5, tailSway: 1.8, rock: 0.8 },
      { mouth: 'shot', aimDip: 1.2, headX: 3, gulp: 0.5, tailCurl: 0.52, tailSway: 1.4, rock: 0.6 },
      { mouth: 'wide', aimDip: 1, headX: 1.6, tailCurl: 0.6 },
      { mouth: 'open', aimDip: 0.6, headX: 0.4, gulp: 0.8, tailCurl: 0.7 },
      { gulp: 0.4 },
    ],
    ms: [140, 180, 80, 220, 220, 90, 200],
    loop: false,
    markers: { tongueReach: 2, tongueRetract: 5 },
  },
  // Freeze: pressed flat and long against the surface, head low and forward, tail wound tight
  'x-camoFreeze': { frames: [{ pattern: 1, crouch: 1, tailCurl: 1, aimDip: 0.5 }], ms: 1000 },
  'x-eyeSwivel': {
    // Rears back onto the hind legs with the head raised, front feet planted forward, tail half let out:
    // a lookout's stance while the turret eye does the work
    frames: seq(8, (u) => ({ headX: -1.8 + Math.sin(u * TAU) * 0.5, headY: -2.6, rock: -1.8, sit: 0.7, bob: -0.6, tailCurl: 0.42, flash: true, t: u * TAIL_MS })),
    ms: 200,
    // The turret eye rolls all the way round: back, up, forward, down
    look: Array.from({ length: 8 }, (_, i) => i / 8).map((u): ReadonlyArray<readonly [number, number]> => [[-Math.cos(u * TAU), -Math.sin(u * TAU) * 0.9]]),
  },
  'x-tailHang': {
    frames: seq(4, (u) => ({ sit: 1, tailCurl: 0.25 + Math.sin(u * TAU) * 0.06, t: u * TAIL_MS, mouth: 'neutral' as const, bakeEyes: { lid: 0, lookA: [0.3, 0.9] as const, lookB: [-0.5, 0.8] as const } })),
    ms: 260,
    eyes: 'hidden',
    rotate: true,
  },
};

class FrameTable {
  readonly frames: string[] = [];
  readonly #seen = new Map<string, number>();

  add(r: Raster): number {
    const data = encodePixelFrame(r.px, 8);
    const hit = this.#seen.get(data);
    if (hit !== undefined) return hit;
    this.frames.push(data);
    this.#seen.set(data, this.frames.length - 1);
    return this.frames.length - 1;
  }
}

function bodyFrame(f: Frame, rotate: boolean): Raster {
  const r = new Raster();
  drawBody(r, { ...IDLE_POSE, ...f });
  return rotate ? rotateHanging(r) : r;
}

/** Build the PixelPack (pure computation, tens of ms; callers cache it) */
export function buildChameleonPixelPack(character: CharacterSpec): PixelPackV1 {
  const table = new FrameTable();
  const idle = headPoints(IDLE_POSE);
  const empty = table.add(new Raster());

  // Pupil frames, deduplicated by (eye, lid, pupil scale, style)
  const pupilFrame = (which: 'near' | 'far', lid: number, pupilK: number, style: EyeStyle): number => {
    const r = new Raster();
    pupil(r, which, idle, lid, pupilK, style);
    return table.add(r);
  };
  const eyeA = pupilFrame('near', 0, 1, 'none');
  const closedA = pupilFrame('near', 1, 1, 'none');

  const expressions: Record<string, PixelExpression> = {};
  for (const [name, e] of Object.entries(CHAMELEON_EXPRESSIONS)) {
    const over = new Raster();
    brow(over, idle, e.style);
    if (e.blush === true) blush(over, idle);
    const m = new Raster();
    mouth(m, idle.mx, idle.my, e.mouth);
    expressions[name] = {
      frame: over.px.some((c) => c !== 0) ? table.add(over) : empty,
      x: 0,
      y: 0,
      over: true,
      pupils: [pupilFrame('near', e.lid[0], e.pupilK, e.style)],
      mouth: { frame: table.add(m), x: 0, y: 0 },
    };
  }

  const clips: Record<string, FrameClip> = {};
  for (const pose of character.poses) {
    const spec = CHAMELEON_CLIPS[pose];
    if (!spec) continue;
    const rotate = spec.rotate === true;
    const frames = spec.frames.map((f) => table.add(bodyFrame(f, rotate)));
    const baked = spec.frames.some((f) => f.mouth != null);
    clips[pose] = {
      frames,
      durationMs: spec.ms,
      loop: spec.loop ?? true,
      drive: spec.gait === true ? 'gait' : 'time',
      ...(spec.markers ? { markers: spec.markers } : {}),
      face: spec.frames.map((f) => (rotate ? ([0, 0] as const) : faceOffset({ ...IDLE_POSE, ...f }))),
      ...(spec.look ? { look: spec.look } : {}),
      ...(spec.eyes ? { eyes: spec.eyes } : {}),
      ...(baked ? { mouth: 'baked' as const } : {}),
    };
  }

  return {
    format: 'pawge-pixel',
    version: 1,
    width: FRAME_W,
    height: FRAME_H,
    // ~31 rows standing × 2 = 64 px (CharacterSpec.heightPx); the pipeline snaps to round(pixelScale × scale)
    pixelScale: 2,
    anchor: { x: ANCHOR.x, y: ANCHOR.y },
    bitsPerPixel: 8,
    palette: CHAMELEON_PIXEL_PALETTE,
    frames: table.frames,
    clips,
    expressions,
    eyes: [
      { x: idle.ax, y: idle.ay, frame: eyeA, closed: closedA, range: 2, independence: 0 },
    ],
    paletteSweepSec: 0.55,
  };
}

/** 色板索引说明（测试与 Studio 用） */
export const CHAMELEON_PIXEL_INDEX: typeof C = C;
