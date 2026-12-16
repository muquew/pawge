import type { CharacterSpec } from '@pawge/contracts';
import type { AtlasFrame, AtlasPackV1 } from '../puppets/atlas/atlas-pack.js';
import type { FrameClip } from '../puppets/frame-clips.js';
import { PLACEHOLDER_GAIT_POSES, PLACEHOLDER_ONESHOT_POSES, markersFor, posesFor, type PlaceholderOptions } from './common.js';

const CELL_W = 48;
const CELL_H = 72;

export interface PlaceholderAtlasOptions extends PlaceholderOptions {
  /** 躯体填充色（缺省取角色色板 base）；图集可着色（tintable），运行时仍随色板与拟态变化 */
  readonly fill?: string | undefined;
}

/**
 * 占位图集包：6 帧 48×72 躯体（站、侧步、躺、蹲）+ 2 帧 16×8 五官叠加层，横向排成一张 PNG（构建期内联为字节）。
 * 需要 OffscreenCanvas（浏览器与 Worker）。
 */
export async function buildPlaceholderAtlasPack(character: CharacterSpec, opts: PlaceholderAtlasOptions = {}): Promise<AtlasPackV1> {
  const width = CELL_W * 6 + 32;
  const height = CELL_H;
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('OffscreenCanvas 2d unavailable');
  const frames: AtlasFrame[] = [];
  for (let i = 0; i < 6; i++) {
    const x = i * CELL_W;
    const h = i === 4 ? 40 : i === 5 ? 56 : 72; // 4 躺、5 蹲
    ctx.fillStyle = opts.fill ?? character.palette.base;
    ctx.beginPath();
    ctx.roundRect(x + 6 + (i % 2), CELL_H - h, 36, h, 10);
    ctx.fill();
    frames.push({ x, y: 0, w: CELL_W, h: CELL_H, ax: 24, ay: CELL_H });
  }
  // 叠加层：眼（深色）与眨眼（浅色）
  ctx.fillStyle = '#111';
  ctx.fillRect(CELL_W * 6, 0, 16, 8);
  frames.push({ x: CELL_W * 6, y: 0, w: 16, h: 8, ax: 0, ay: 0 });
  ctx.fillStyle = '#fff';
  ctx.fillRect(CELL_W * 6 + 16, 0, 16, 8);
  frames.push({ x: CELL_W * 6 + 16, y: 0, w: 16, h: 8, ax: 0, ay: 0 });
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  const data = new Uint8Array(await blob.arrayBuffer());

  const table = markersFor(opts);
  const clips: Record<string, FrameClip> = {};
  for (const p of posesFor(character, opts)) {
    const seq = p === 'lie' || p === 'sleep' ? [4] : p === 'sit' || p === 'land' || p === 'read' ? [5, 0] : [0, 1, 2, 3];
    const markers: Record<string, number[]> = {};
    for (const [m, u] of table[p] ?? []) (markers[m] ??= []).push(Math.min(seq.length - 1, Math.round(u * seq.length)));
    clips[p] = { frames: seq, durationMs: 120, loop: !PLACEHOLDER_ONESHOT_POSES.has(p), drive: PLACEHOLDER_GAIT_POSES.has(p) ? 'gait' : 'time', markers };
  }
  return {
    format: 'pawge-atlas',
    version: 1,
    image: { type: 'image/png', data, width, height },
    scale: 1,
    frames,
    clips,
    expressions: { happy: { frame: 7, x: 0, y: -60 } },
    blink: { frame: 6, x: 0, y: -60 },
    tintable: true,
  };
}
