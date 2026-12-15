import { CORE_POSES } from '@pawge/vocab';
import type { AtlasFrame, AtlasPackV1, FrameClip } from '../../src/index.js';
import { FIXTURE_ACTIONS, FIXTURE_MARKERS, GAIT_POSES, ONESHOT_POSES } from './character.js';

/** 图集：6 帧 48×72 躯体 + 2 帧 16×8 叠加层，横向排开；纯色块便于像素采样 */
export const ATLAS_COLOR: readonly [number, number, number] = [200, 80, 60];
const CELL_W = 48;
const CELL_H = 72;

export async function buildAtlasFixture(): Promise<AtlasPackV1> {
  const width = CELL_W * 6 + 32;
  const height = CELL_H;
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no 2d');
  const frames: AtlasFrame[] = [];
  for (let i = 0; i < 6; i++) {
    const x = i * CELL_W;
    const h = i === 4 ? 40 : i === 5 ? 56 : 72; // 4 躺、5 蹲
    ctx.fillStyle = `rgb(${ATLAS_COLOR.join(',')})`;
    ctx.beginPath();
    ctx.roundRect(x + 6 + (i % 2), CELL_H - h, 36, h, 10);
    ctx.fill();
    frames.push({ x, y: 0, w: CELL_W, h: CELL_H, ax: 24, ay: CELL_H });
  }
  // 叠加层：眼（深色）
  ctx.fillStyle = '#111';
  ctx.fillRect(CELL_W * 6, 0, 16, 8);
  frames.push({ x: CELL_W * 6, y: 0, w: 16, h: 8, ax: 0, ay: 0 });
  ctx.fillStyle = '#fff';
  ctx.fillRect(CELL_W * 6 + 16, 0, 16, 8);
  frames.push({ x: CELL_W * 6 + 16, y: 0, w: 16, h: 8, ax: 0, ay: 0 });
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  const data = new Uint8Array(await blob.arrayBuffer());

  const clips: Record<string, FrameClip> = {};
  for (const p of [...CORE_POSES, ...FIXTURE_ACTIONS]) {
    const seq = p === 'lie' || p === 'sleep' ? [4] : p === 'sit' || p === 'land' ? [5, 0] : [0, 1, 2, 3];
    const markers: Record<string, number[]> = {};
    for (const [m, u] of FIXTURE_MARKERS[p] ?? []) (markers[m] ??= []).push(Math.min(seq.length - 1, Math.round(u * seq.length)));
    clips[p] = { frames: seq, durationMs: 120, loop: !ONESHOT_POSES.has(p), drive: GAIT_POSES.has(p) ? 'gait' : 'time', markers };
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
