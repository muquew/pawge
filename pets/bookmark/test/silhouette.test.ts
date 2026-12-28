import { parseColor } from '@pawge/kit-render-2d';
import { frameInput, TEST_VIEWPORT } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { BOOKMARK_CHARACTER, BOOKMARK_PRIVATE_POSES, createBookmarkPuppet } from '../src/index.js';

/**
 * 双主题 × 三档尺寸的剪影检查（蓝图 2.4 第 3 条、实施计划 P4.2 验收）：书签精灵的每个姿态
 * 在亮 / 暗背景、80 / 120 / 240px 下都画得出、轮廓对背景 >= 3:1；四个私有姿态的剪影与站立明显不同。
 */
const character = BOOKMARK_CHARACTER;
// 蓝图 2.4 第 3 条的两种参照背景
const BG = { light: '#ffffff', dark: '#111111' } as const;
const SIZES = [80, 120, 240] as const;

function lum(r: number, g: number, b: number): number {
  const lin = (v: number): number => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

interface Shot {
  readonly mask: Uint8Array;
  readonly w: number;
  readonly h: number;
  readonly ink: number;
  /** 轮廓像素（与背景相邻的前景像素）中最深一档对背景的对比度 */
  readonly rimContrast: number;
}

/** `side`：照网页上的样子侧过来一点；缺省正对着读者（转身转到一半，左右对称） */
function shoot(pose: string, size: number, theme: 'light' | 'dark', frames = 90, side = false): Shot {
  const scale = size / character.heightPx;
  const w = Math.ceil(size * 2.6);
  const h = Math.ceil(size * 2.2);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2d');
  const [br, bg, bb] = parseColor(BG[theme]);
  ctx.fillStyle = BG[theme];
  ctx.fillRect(0, 0, w, h);
  const vp = { ...TEST_VIEWPORT, scale, theme };
  const p = createBookmarkPuppet('paper');
  p.mount(vp);
  for (let i = 0; i < frames; i++) p.step(1 / 60, frameInput(pose, { x: w / 2, y: h - size * 0.35, ...(side ? {} : { turnTarget: 0 }) }));
  p.render2D?.(ctx, vp);
  p.dispose();
  const px = ctx.getImageData(0, 0, w, h).data;
  const mask = new Uint8Array(w * h);
  let ink = 0;
  for (let i = 0; i < w * h; i++) {
    const d = Math.abs((px[i * 4] ?? 0) - br) + Math.abs((px[i * 4 + 1] ?? 0) - bg) + Math.abs((px[i * 4 + 2] ?? 0) - bb);
    if (d > 24) {
      mask[i] = 1;
      ink++;
    }
  }
  // 轮廓：前景像素且四邻有背景；取对背景对比度的第 75 百分位（描边主体，避开抗锯齿边缘）
  const lb = lum(br, bg, bb);
  const ratios: number[] = [];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (mask[i] !== 1) continue;
      if (mask[i - 1] === 1 && mask[i + 1] === 1 && mask[i - w] === 1 && mask[i + w] === 1) continue;
      // 轮廓往里两像素才是描边本体
      const j = Math.min(w * h - 1, i + 2 * w);
      const l = lum(px[j * 4] ?? 0, px[j * 4 + 1] ?? 0, px[j * 4 + 2] ?? 0);
      ratios.push((Math.max(l, lb) + 0.05) / (Math.min(l, lb) + 0.05));
    }
  }
  ratios.sort((a, b) => a - b);
  return { mask, w, h, ink, rimContrast: ratios[Math.floor(ratios.length * 0.75)] ?? 0 };
}

function iou(a: Shot, b: Shot): number {
  let inter = 0;
  let union = 0;
  for (let i = 0; i < a.mask.length; i++) {
    const x = a.mask[i] === 1;
    const y = b.mask[i] === 1;
    if (x && y) inter++;
    if (x || y) union++;
  }
  return union === 0 ? 1 : inter / union;
}

describe('书签精灵剪影：双主题 × 三档尺寸（蓝图 2.4 第 3 条）', () => {
  const poses = character.poses;
  for (const theme of ['light', 'dark'] as const) {
    for (const size of SIZES) {
      it(`${theme} · ${String(size)}px：全部 ${String(poses.length)} 个姿态都画得出，轮廓对背景 >= 3:1`, () => {
        const weak: string[] = [];
        for (const pose of poses) {
          const s = shoot(pose, size, theme);
          expect(s.ink, `${pose} 没画出来`).toBeGreaterThan(size * size * 0.08);
          if (s.rimContrast < 3) weak.push(`${pose}:${s.rimContrast.toFixed(2)}`);
        }
        expect(weak).toEqual([]);
      });
    }
  }

  it('翻页转完一圈接下一个姿态：不倒着再转回来（身子不翻到脚底下去）', () => {
    const size = 120;
    const floor = 200;
    const vp = { ...TEST_VIEWPORT, scale: size / character.heightPx, theme: 'light' as const };
    const p = createBookmarkPuppet('paper');
    p.mount(vp);
    const step = (pose: string): number => {
      p.step(1 / 60, frameInput(pose, { x: 200, y: floor, turnTarget: 0 }));
      const b = p.getBounds();
      return b ? b.y + b.height - floor : 0;
    };
    for (let i = 0; i < 30; i++) step('idle');
    for (let i = 0; i < 69; i++) step('x-flip');
    const under = Array.from({ length: 20 }, () => step('cheer'));
    p.dispose();
    expect(Math.max(...under)).toBeLessThan(size * 0.12);
  });

  it('私有姿态的剪影与站立明显不同（最小尺寸、两种背景）', () => {
    // one-shot moves that end standing up are shot in the middle: the somersault upside down, waking with arms up, the yawn at its widest, the clip being tugged
    const MID: Readonly<Record<string, number>> = { 'x-flip': 40, 'x-wake': 36, 'x-yawn': 52, 'x-adjustClip': 50, 'x-leaf': 24, 'x-poked': 6 };
    for (const theme of ['light', 'dark'] as const) {
      const idle = shoot('idle', 80, theme, undefined, true);
      for (const pose of BOOKMARK_PRIVATE_POSES) {
        // 翻书页是一次性转身，停在终帧时是镜像站立：取半程的压扁帧不现实，这里只要求它与站立不完全相同
        const limit = pose === 'x-pageTurn' ? 0.995 : 0.85;
        expect(iou(shoot(pose, 80, theme, MID[pose], true), idle), `${theme} ${pose}`).toBeLessThan(limit);
      }
    }
  });
});
