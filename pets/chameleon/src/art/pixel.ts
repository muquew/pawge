/**
 * 像素变色龙的 PixelPack（蓝图 2.3：位打包像素后端是它的默认方案）。
 * 躯体帧按姿态参数逐帧画出（draw.ts，原画沿用旧 main），眼珠 / 闭眼 / 表情 / 嘴型是独立叠加帧；
 * 相同的帧只存一份。资产在首次需要时构建一次，各实例共享。
 */
import type { CharacterSpec, ContactMarker } from '@pawge/contracts';
import { encodePixelFrame, type FrameClip, type PixelColor, type PixelExpression, type PixelPackV1 } from '@pawge/kit-render-2d';
import { ANCHOR, blush, brow, C, drawBody, K, OX, OY, faceOffset, FRAME_H, FRAME_W, headPoints, IDLE_POSE, mouth, pupil, Raster, rotateHanging, type BodyPose, type EyeStyle, type MouthShape } from './draw.js';

/**
 * 调色板（顺序对应 draw.ts 的 C）：身体全部走色板令牌（拟态时一起换色），
 * 嘴腔、舌头、虹膜、瞳孔、高光与腮红是字面固定色（蓝图 2.4 第 5 条）。
 * 明暗偏移按原画的六级色阶（#8bcb91 … #173b26）标定。
 */
export const CHAMELEON_PIXEL_PALETTE: ReadonlyArray<PixelColor> = [
  { token: 'outline' },
  { token: 'base', tone: 0.38 },
  { token: 'base', tone: 0.16 },
  { token: 'base' },
  { token: 'base', tone: -0.19 },
  { token: 'shade' },
  { token: 'shade', tone: -0.42 },
  { token: 'base', tone: 0.52 },
  { token: 'base', tone: 0.2 },
  { token: 'accent' },
  { token: 'accent', tone: 0.18 },
  { token: 'shade', tone: -0.08 },
  { token: 'shade', tone: -0.3 },
  { token: 'base', tone: -0.2 },
  { color: '#7c2d3e' },
  { color: '#e2547a' },
  { color: '#b97e26' },
  { color: '#160f06' },
  { color: '#fff3d6' },
  { color: '#ff9d8a' },
];

/** 舌头的固定色（技能画长舌时与躯体一致） */
export const TONGUE_COLOR = '#e2547a';
export const TONGUE_DARK = '#b93a5c';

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
/** 尾巴余波的周期（原画 sin(t / 780)） */
const TAIL_MS = 780 * TAU;

function seq(n: number, f: (u: number, i: number) => Frame): Frame[] {
  return Array.from({ length: n }, (_, i) => f(i / n, i));
}

function walkFrames(run: boolean): Frame[] {
  return seq(6, (u) => ({
    gait: u,
    gaitBlend: 1,
    t: u * TAIL_MS,
    bob: Math.abs(Math.cos(u * TAU)) * -0.8 * (run ? 1.4 : 1),
    rock: Math.sin(u * TAU) * (run ? 1.3 : 1),
    headX: run ? 1.2 : 0,
    tailSway: Math.sin(u * TAU + Math.PI) * 1.7,
    tailCurl: 0.62 + Math.sin(u * Math.PI) * 0.14 - (run ? 0.12 : 0),
  }));
}

/** 全部片段（核心姿态 18 个、技能用到的动作姿态与 4 个私有姿态） */
export const CHAMELEON_CLIPS: Readonly<Record<string, ClipSpec>> = {
  idle: { frames: seq(6, (u) => ({ t: u * TAIL_MS, bob: Math.sin(u * TAU) * 0.55, rock: Math.sin(u * TAU) * 0.35, tailCurl: 0.72 + Math.sin(u * TAU) * 0.17 })), ms: 260 },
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
  coverEyes: { frames: seq(2, (u) => ({ armUp: true, armMode: 'cover', sit: 0.5, tailCurl: 0.98, bob: u * 0.4, bakeEyes: { lid: 1, lookA: [0, 0], lookB: [0, 0] } })), ms: 600, eyes: 'hidden' },
  turnAway: { frames: seq(2, (u) => ({ sleep: 0.5, headY: 1, tailCurl: 1, bob: u * 0.4 })), ms: 600, eyes: 'closed' },
  interrupted: { frames: [{ startle: 1, bob: -1.2, tailCurl: 0.98 }, { startle: 0.6, bob: -0.6, tailCurl: 0.95 }, { startle: 0.2, tailCurl: 0.85 }], ms: [90, 120, 160], loop: false },
  // —— 动作姿态 ——
  wave: { frames: seq(4, (u) => ({ armUp: true, armMode: 'wave', armPhase: u, t: u * TAIL_MS })), ms: 150 },
  cheer: { frames: seq(4, (u) => ({ armUp: true, armMode: 'up', bob: -Math.abs(Math.sin(u * TAU)) * 1.6, flash: true, tailCurl: 0.5, t: u * TAIL_MS })), ms: 130 },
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
      { puff: 0.5, bob: 1.4, headX: -1.2, tailCurl: 0.95, flash: true },
      { puff: 0.8, bob: 1.9, headX: -1.8, aimDip: 0.4, tailCurl: 1, flash: true },
      { mouth: 'shot', aimDip: 1.2, headX: 2.4, gulp: 0.3, tailCurl: 0.55, tailSway: 1.5 },
      { mouth: 'shot', aimDip: 1.2, headX: 2.4, gulp: 0.5, tailCurl: 0.55, tailSway: 1.2 },
      { mouth: 'wide', aimDip: 1, headX: 1.6, tailCurl: 0.6 },
      { mouth: 'open', aimDip: 0.6, headX: 0.4, gulp: 0.8, tailCurl: 0.7 },
      { gulp: 0.4 },
    ],
    ms: [140, 180, 80, 220, 220, 90, 200],
    loop: false,
    markers: { tongueReach: 2, tongueRetract: 5 },
  },
  'x-camoFreeze': { frames: [{ pattern: 1, tailCurl: 1, sit: 0.3 }], ms: 1000 },
  'x-eyeSwivel': {
    frames: seq(8, (u) => ({ headX: Math.sin(u * TAU) * 0.6, t: u * TAIL_MS })),
    ms: 200,
    look: Array.from({ length: 8 }, (_, i) => i / 8).map((u): ReadonlyArray<readonly [number, number]> => [
      [Math.sin(u * TAU) * 1, Math.cos(u * TAU * 1.3) * 0.45],
      [-Math.sin(u * TAU) * 0.9, -Math.cos(u * TAU * 1.15) * 0.5],
    ]),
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

/** 构建 PixelPack（纯计算，约几十毫秒；调用方缓存） */
export function buildChameleonPixelPack(character: CharacterSpec): PixelPackV1 {
  const table = new FrameTable();
  const idle = headPoints(IDLE_POSE);
  const empty = table.add(new Raster());

  // 眼珠帧：按（哪只眼, 眼睑, 瞳孔缩放, 眼型）去重
  const pupilFrame = (far: boolean, lid: number, pupilK: number, style: EyeStyle): number => {
    const r = new Raster();
    if (far) pupil(r, idle.bx, idle.by, 2.5, true, lid, pupilK, style);
    else pupil(r, idle.ax, idle.ay, 6.6, false, lid, pupilK, style);
    return table.add(r);
  };
  const eyeA = pupilFrame(false, 0, 1, 'none');
  const eyeB = pupilFrame(true, 0, 1, 'none');
  const closedA = pupilFrame(false, 1, 1, 'none');
  const closedB = pupilFrame(true, 1, 1, 'none');

  const expressions: Record<string, PixelExpression> = {};
  for (const [name, e] of Object.entries(CHAMELEON_EXPRESSIONS)) {
    const over = new Raster();
    brow(over, idle.ax, idle.ay, 6.6, e.style);
    if (e.blush === true) blush(over, idle);
    const m = new Raster();
    mouth(m, idle.mx, idle.my, e.mouth);
    expressions[name] = {
      frame: over.px.some((c) => c !== 0) ? table.add(over) : empty,
      x: 0,
      y: 0,
      over: true,
      pupils: [pupilFrame(false, e.lid[0], e.pupilK, e.style), pupilFrame(true, e.lid[1], e.pupilK, e.style)],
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
    // 32 行站高 × 2 = 64px（角色规格 heightPx）；管线按 round(pixelScale × scale) 吸附
    pixelScale: 2,
    anchor: { x: ANCHOR.x, y: ANCHOR.y },
    bitsPerPixel: 8,
    palette: CHAMELEON_PIXEL_PALETTE,
    frames: table.frames,
    clips,
    expressions,
    eyes: [
      { x: Math.round(idle.ax * K + OX), y: Math.round(idle.ay * K + OY), frame: eyeA, closed: closedA, range: 2, independence: 0 },
      { x: Math.round(idle.bx * K + OX), y: Math.round(idle.by * K + OY), frame: eyeB, closed: closedB, range: 1, independence: 0.65 },
    ],
    paletteSweepSec: 0.55,
  };
}

/** 色板索引说明（测试与 Studio 用） */
export const CHAMELEON_PIXEL_INDEX: typeof C = C;
