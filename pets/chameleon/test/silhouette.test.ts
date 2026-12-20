import { parseColor } from '@pawge/kit-render-2d';
import { frameInput, TEST_VIEWPORT } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { CHAMELEON_CHARACTER, chameleonPixelPack, createChameleonPuppet } from '../src/index.js';

/**
 * 双主题 × 三档尺寸的剪影检查（蓝图 2.4 第 3 条、实施计划 P4.3 验收同 P4.2）：每个姿态在亮 / 暗背景、
 * 80 / 120 / 240px 下都画得出、轮廓对背景 >= 3:1；四个私有姿态与站立明显不同——
 * 弹射吐舌与倒挂看剪影，伪装定格看花纹（斑点取代竖条），两只眼各看一边看眼神。
 */
const character = CHAMELEON_CHARACTER;
const PACK = chameleonPixelPack();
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
  readonly rgba: Uint8ClampedArray;
}

function shoot(pose: string, size: number, theme: 'light' | 'dark', seconds = 1.5): Shot {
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
  const p = createChameleonPuppet('pixel');
  p.mount(vp);
  for (let i = 0; i < Math.round(seconds * 60); i++) p.step(1 / 60, frameInput(pose, { x: w / 2, y: h - size * 0.35 }));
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
  return { mask, w, h, ink, rimContrast: ratios[Math.floor(ratios.length * 0.75)] ?? 0, rgba: px };
}

/** 两张图在前景并集内颜色明显不同的像素数 */
function colorDiff(a: Shot, b: Shot): number {
  let n = 0;
  for (let i = 0; i < a.mask.length; i++) {
    if (a.mask[i] !== 1 && b.mask[i] !== 1) continue;
    const d = Math.abs((a.rgba[i * 4] ?? 0) - (b.rgba[i * 4] ?? 0)) + Math.abs((a.rgba[i * 4 + 1] ?? 0) - (b.rgba[i * 4 + 1] ?? 0)) + Math.abs((a.rgba[i * 4 + 2] ?? 0) - (b.rgba[i * 4 + 2] ?? 0));
    if (d > 60) n++;
  }
  return n;
}

/** 前景外接框的高宽比 */
function tallness(s: Shot): number {
  let x0 = s.w;
  let y0 = s.h;
  let x1 = -1;
  let y1 = -1;
  for (let i = 0; i < s.mask.length; i++) {
    if (s.mask[i] !== 1) continue;
    const x = i % s.w;
    const y = Math.floor(i / s.w);
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  return x1 < 0 ? 0 : (y1 - y0 + 1) / (x1 - x0 + 1);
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

describe('像素变色龙剪影：双主题 × 三档尺寸（蓝图 2.4 第 3 条）', () => {
  const poses = Object.keys(PACK.clips);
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

  it('四个私有姿态与站立明显不同（最小尺寸、两种背景）', () => {
    for (const theme of ['light', 'dark'] as const) {
      const idle = shoot('idle', 80, theme, 0.5);
      // 弹射吐舌停在张大嘴前探的那一帧
      expect(iou(shoot('x-tongueShot', 80, theme, 0.45), idle), `${theme} x-tongueShot`).toBeLessThan(0.9);
      // 用尾巴倒挂：整只头朝下，尾巴伸直往上勾住。像素变色龙身子近乎方形，倒过来后身子与站立的重叠
      // 天然在六成上下，所以主要量朝向与那根尾巴：站立横宽，倒挂连尾巴一起明显瘦高
      const hang = shoot('x-tailHang', 80, theme);
      expect(iou(hang, idle), `${theme} x-tailHang`).toBeLessThan(0.7);
      expect(tallness(idle), `${theme} idle 高宽比`).toBeLessThan(1.1);
      expect(tallness(hang), `${theme} x-tailHang 高宽比`).toBeGreaterThan(1.3);
      // 伪装定格：竖条变成斑点、尾巴卷紧——颜色明显不同的像素不少于前景的 6%
      const camo = shoot('x-camoFreeze', 80, theme, 0.5);
      expect(colorDiff(camo, idle), `${theme} x-camoFreeze`).toBeGreaterThan(idle.ink * 0.06);
      // 两只眼各看一边：只有眼神不同，但一定不同
      expect(colorDiff(shoot('x-eyeSwivel', 80, theme, 0.45), shoot('x-eyeSwivel', 80, theme, 1.25)), `${theme} x-eyeSwivel`).toBeGreaterThan(6);
    }
  });
});
