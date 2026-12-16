import type { CharacterSpec, ContactMarker } from '@pawge/contracts';
import type { FrameClip } from '../puppets/frame-clips.js';
import { encodePixelFrame, type PixelPackV1 } from '../puppets/pixel/pixel-pack.js';
import { PLACEHOLDER_GAIT_POSES, PLACEHOLDER_ONESHOT_POSES, markersFor, posesFor, type PlaceholderOptions } from './common.js';

export const PLACEHOLDER_PIXEL_W = 24;
export const PLACEHOLDER_PIXEL_H = 32;
const PX_W = PLACEHOLDER_PIXEL_W;
const PX_H = PLACEHOLDER_PIXEL_H;
/** 索引：0 透明、1 描边、2 主色、3 暗部、4 强调、5 固定白（眼白） */
const O = 1;
const B = 2;
const S = 3;
const A = 4;
const W = 5;

class Grid {
  readonly px = new Uint8Array(PX_W * PX_H);
  set(x: number, y: number, c: number): void {
    if (x >= 0 && y >= 0 && x < PX_W && y < PX_H) this.px[y * PX_W + x] = c;
  }
  rect(x: number, y: number, w: number, h: number, c: number): void {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c);
  }
  /** 带描边的椭圆 */
  blob(cx: number, cy: number, rx: number, ry: number): void {
    for (let y = Math.floor(cy - ry - 1); y <= cy + ry + 1; y++)
      for (let x = Math.floor(cx - rx - 1); x <= cx + rx + 1; x++) {
        const d = ((x + 0.5 - cx) / rx) ** 2 + ((y + 0.5 - cy) / ry) ** 2;
        if (d <= 1) this.set(x, y, d > 0.72 ? O : y > cy + ry * 0.35 ? S : B);
      }
  }
}

interface BodyOpts {
  readonly drop?: number; // 身体下沉
  readonly squash?: number; // 身体变矮（行）
  readonly wide?: number;
  readonly legs?: 'stand' | 'stepA' | 'stepB' | 'tuck' | 'none';
  readonly arm?: 'down' | 'forward' | 'up';
}

/** 一帧躯体：脚底在第 31 行、宽度居中于 x = 12 */
function body(o: BodyOpts = {}): Uint8Array {
  const g = new Grid();
  const drop = o.drop ?? 0;
  const squash = o.squash ?? 0;
  const legs = o.legs ?? 'stand';
  const top = drop + squash;
  const bottom = legs === 'none' ? 31 : 27;
  const ry = (bottom - top) / 2;
  const cy = top + ry;
  g.blob(12, cy + 0.5, 9.5 + (o.wide ?? 0), ry + 0.5);
  // 肚子强调色
  g.rect(10, Math.round(cy + ry * 0.2), 5, 2, A);
  // 高光（固定白，不受拟态影响）
  g.set(7, Math.round(top + 5), W);
  // 眼白（瞳孔为叠加层）
  if (legs !== 'none') {
    g.rect(13, Math.round(top + 6), 2, 3, W);
    g.rect(17, Math.round(top + 6), 2, 3, W);
  } else {
    g.rect(15, Math.round(top + 4), 2, 2, W);
    g.rect(18, Math.round(top + 4), 2, 2, W);
  }
  if (legs === 'stand' || legs === 'stepA' || legs === 'stepB') {
    const dl = legs === 'stepA' ? -2 : legs === 'stepB' ? 2 : 0;
    g.rect(8 + dl, 28, 3, 4, S);
    g.rect(14 - dl, 28, 3, 4, S);
    g.rect(7 + dl, 31, 4, 1, O);
    g.rect(13 - dl, 31, 4, 1, O);
  } else if (legs === 'tuck') {
    g.rect(8, 28, 3, 2, S);
    g.rect(14, 28, 3, 2, S);
  }
  if (o.arm === 'forward') g.rect(20, Math.round(cy), 4, 2, B);
  else if (o.arm === 'up') g.rect(20, Math.max(0, top), 2, 6, B);
  else g.rect(20, Math.round(cy + 2), 2, 4, B);
  return g.px;
}

function overlay(draw: (g: Grid) => void): Uint8Array {
  const g = new Grid();
  draw(g);
  return g.px;
}

/** 帧表 */
const FRAMES: Uint8Array[] = [
  body(), // 0 idle
  body({ drop: 1, squash: 0 }), // 1 idle 呼吸
  body({ legs: 'stepA' }), // 2 walk
  body({ legs: 'stand', drop: 1 }), // 3
  body({ legs: 'stepB' }), // 4
  body({ legs: 'tuck', arm: 'up' }), // 5 jump / fall / hang / dragged
  body({ drop: 6, legs: 'stand' }), // 6 sit / land
  body({ drop: 14, legs: 'none', wide: 2 }), // 7 lie / sleep
  body({ arm: 'forward' }), // 8 press / grab / push
  body({ arm: 'up' }), // 9 wave / toss / cheer
  // 叠加层：以 (0, 0) 为五官原点
  overlay((g) => {
    g.rect(0, 0, 2, 1, O);
    g.rect(4, 0, 2, 1, O);
  }), // 10 happy 眼
  overlay((g) => {
    g.rect(0, 1, 2, 1, O);
    g.rect(4, 1, 2, 1, O);
    g.rect(0, 0, 2, 1, B);
    g.rect(4, 0, 2, 1, B);
    g.rect(0, 2, 2, 1, B);
    g.rect(4, 2, 2, 1, B);
  }), // 11 闭眼
  overlay((g) => {
    g.rect(0, 1, 1, 2, O);
    g.rect(4, 1, 1, 2, O);
  }), // 12 瞳孔
  overlay((g) => g.rect(0, 0, 6, 1, A)), // 13 舌头
];

const POSE_FRAMES: Readonly<Partial<Record<string, readonly number[]>>> = {
  idle: [0, 1],
  walk: [2, 3, 4, 3],
  run: [2, 4],
  jump: [5],
  fall: [5],
  land: [6, 0],
  climb: [5, 9],
  hang: [5],
  sit: [6],
  lie: [7],
  sleep: [7],
  dragged: [5],
  thrown: [5],
  dizzy: [0, 1],
  peek: [8],
  coverEyes: [9],
  turnAway: [0],
  interrupted: [9, 0],
  wave: [9, 0],
  stomp: [6, 0],
  press: [0, 8, 8, 0],
  grab: [0, 8, 8, 0],
  toss: [9, 9, 8, 0],
  lick: [0, 0, 0, 0],
  cheer: [9, 6],
  stretch: [9],
  look: [0],
  read: [6],
  shrug: [9, 0],
  windup: [6, 9],
  push: [8],
  pull: [8, 0],
  carry: [8, 2, 8, 4],
  catch: [9, 8],
  kick: [6, 0],
};

const IDLE_FRAMES: readonly number[] = [0, 1];

function clip(name: string, frames: readonly number[], table: Readonly<Record<string, ReadonlyArray<readonly [ContactMarker, number]>>>): FrameClip {
  const n = frames.length;
  const markers: Record<string, number[]> = {};
  for (const [m, u] of table[name] ?? []) (markers[m] ??= []).push(Math.min(n - 1, Math.round(u * n)));
  return {
    frames,
    durationMs: PLACEHOLDER_GAIT_POSES.has(name) ? 200 : 150,
    loop: !PLACEHOLDER_ONESHOT_POSES.has(name),
    drive: PLACEHOLDER_GAIT_POSES.has(name) ? 'gait' : 'time',
    markers,
    face: frames.map((f): readonly [number, number] => (f === 1 || f === 3 ? [0, 1] : f === 6 ? [0, 6] : f === 7 ? [2, 12] : [0, 0])),
  };
}

/**
 * 占位像素包：24×32 的 4 位索引色小团子，十帧躯体 + 四帧五官叠加层，覆盖全部核心与动作姿态（私有姿态按 idle 生成），
 * 色板为令牌（描边、主色、暗部、强调）与固定白，带一条尾巴链。
 */
export function buildPlaceholderPixelPack(character: CharacterSpec, opts: PlaceholderOptions = {}): PixelPackV1 {
  const table = markersFor(opts);
  const clips: Record<string, FrameClip> = {};
  for (const p of posesFor(character, opts)) clips[p] = clip(p, POSE_FRAMES[p] ?? IDLE_FRAMES, table);
  return {
    format: 'pawge-pixel',
    version: 1,
    width: PX_W,
    height: PX_H,
    // 管线按 round(pixelScale × scale) 吸附，像素风资产应声明整数倍率；32 行 × 2 = 64px（角色规格 72px 的 0.89 倍，在美术底座容差内）
    pixelScale: 2,
    anchor: { x: 12, y: 32 },
    bitsPerPixel: 4,
    palette: [{ token: 'outline' }, { token: 'base' }, { token: 'base', tone: -0.25 }, { token: 'accent' }, { color: '#ffffff' }],
    frames: FRAMES.map((f) => encodePixelFrame(f, 4)),
    clips,
    expressions: { happy: { frame: 10, x: 13, y: 7 }, joy: { frame: 10, x: 13, y: 7 } },
    blink: { frame: 11, x: 13, y: 6 },
    pupils: { frame: 12, x: 13, y: 6, range: 1 },
    chains: [{ id: 'tail', x: 3, y: 22, angle: Math.PI, segments: 3, segmentLength: 2, restAngle: 0.3, stiffness: 0.3, damping: 0.9, gravityScale: 0.5, maxBend: 0.8, size: [2, 1], token: 'shade', layer: 'back' }],
  };
}
