import type { PuppetAdapter } from '@pawge/contracts';
import { darkThemeOutline, parseColor, toCss } from '@pawge/kit-render-2d';
import { describePuppetConformance, frameInput, TEST_VIEWPORT, validateCapabilities } from '@pawge/testkit';
import { beforeAll, describe, expect, it } from 'vitest';
import { ribbonPath } from '../src/art/cutout.js';
import { BOOKMARK_CHARACTER, createBookmarkPuppet, whenBookmarkArtReady } from '../src/index.js';

const character = BOOKMARK_CHARACTER;

function luminance(css: string): number {
  const lin = (v: number): number => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = parseColor(css);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const create = (): PuppetAdapter => createBookmarkPuppet('paper');

describe('书签精灵角色规格（蓝图 2.4、2.5）', () => {
  it('色板取自原图：纸白、珊瑚红丝带、墨线与纸背；描边对白底 >= 3:1，暗色主题运行时描边对黑底 >= 3:1', () => {
    expect(character.palette).toEqual({ base: '#FFF0E9', accent: '#EA6B58', outline: '#3C3633', shade: '#EBDBD0' });
    expect(contrast(character.palette.outline, '#ffffff')).toBeGreaterThanOrEqual(3);
    expect(contrast(toCss(darkThemeOutline(parseColor(character.palette.outline))), '#111111')).toBeGreaterThanOrEqual(3);
  });

  it('私有姿态与表情都有回退目标，且回退链终止在必备姿态 / 表情', () => {
    for (const p of [...character.poses, ...character.expressions].filter((x) => x.startsWith('x-'))) {
      const target = character.fallback[p];
      expect(target, p).toBeDefined();
      expect(target?.startsWith('x-')).toBe(false);
    }
  });

  it('heightPx 72，只有一种造型：原图部件拼成的剪纸木偶（canvas2d）', () => {
    expect(character.heightPx).toBe(72);
    expect(character.variants).toEqual([{ id: 'paper', nameKey: 'variant.paper', renderMode: 'canvas2d' }]);
    expect(character.defaultVariant).toBe('paper');
  });
});

describe('书签精灵的剪纸木偶', () => {
  beforeAll(async () => {
    await whenBookmarkArtReady();
  });

  it('能力声明合规，每个姿态（含回退）都画出非空包围盒', () => {
    const p = create();
    expect(validateCapabilities(p.capabilities, character)).toEqual([]);
    p.mount(TEST_VIEWPORT);
    for (const pose of character.poses) {
      for (let i = 0; i < 3; i++) p.step(1 / 60, frameInput(pose));
      const b = p.getPaintBounds();
      expect(b && b.width > 0 && b.height > 0, pose).toBe(true);
    }
    p.dispose();
  });

  it('站立高度等于 heightPx（±10%），脚底在原点', () => {
    const p = create();
    p.mount(TEST_VIEWPORT);
    for (let i = 0; i < 4; i++) p.step(1 / 60, frameInput('idle', { x: 400, y: 600 }));
    const b = p.getBounds();
    expect(b).not.toBeNull();
    if (b) {
      const h = b.height / TEST_VIEWPORT.scale;
      expect(h).toBeGreaterThan(character.heightPx * 0.9);
      expect(h).toBeLessThan(character.heightPx * 1.1);
      expect(Math.abs(b.y + b.height - 600)).toBeLessThan(3);
    }
    p.dispose();
  });
});

describePuppetConformance('书签精灵 · paper', { create, character, renderMode: 'canvas2d' });

describe('丝带垂到地面：往脚后面卷回去，不在线上挤成一团，也不往旁边的字上铺', () => {
  type Pt = { readonly x: number; readonly y: number };
  const lengthOf = (pts: ReadonlyArray<Pt>): number => pts.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - (pts[i]?.x ?? 0), p.y - (pts[i]?.y ?? 0)), 0);
  /** 从 x 处垂下 70px 的丝带，lean 是往右偏的角度 */
  const hanging = (x: number, lean = 0): Pt[] => Array.from({ length: 10 }, (_, i) => ({ x: x + i * 7.8 * Math.sin(lean), y: 700 + i * 7.8 * Math.cos(lean) }));
  const ground = { x: 400, y: 755, pose: 'idle', groundDistancePx: 0 };
  /** 相邻两小段最大的拐角：折得太急，燕尾就被折掉了 */
  const sharpest = (path: ReadonlyArray<Pt>): number => {
    let most = 0;
    for (let i = 2; i < path.length; i++) {
      const [a, b, c] = [path[i - 2], path[i - 1], path[i]];
      if (!a || !b || !c) continue;
      const turn = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x);
      most = Math.max(most, Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))));
    }
    return most;
  };

  it('比离地高度长：多出来的那截往身子这边卷，总长不变，不沉到地面下，拐得圆', () => {
    for (const side of [-1, 1] as const) {
      const chain = hanging(400 + side * 30);
      const path = ribbonPath(chain, 1, ground, 1);
      expect(Math.max(...path.map((p) => p.y))).toBeLessThan(ground.y);
      expect(lengthOf(path)).toBeCloseTo(lengthOf(chain), 0);
      expect(((path.at(-1)?.x ?? 0) - (chain[0]?.x ?? 0)) * side).toBeLessThan(-15);
      expect(sharpest(path)).toBeLessThan(0.35);
    }
  });

  it('走路时往外飘着（甚至往上扬）也不折：不比它自己飘的更靠外', () => {
    for (const lean of [0.6, 1.2, 1.7]) {
      const chain = hanging(430, lean);
      const path = ribbonPath(chain, 1, ground, 1);
      expect(Math.max(...path.map((p) => p.x))).toBeLessThanOrEqual(Math.max(...chain.map((p) => p.x)) + 0.01);
      expect(sharpest(path.slice(4)), String(lean)).toBeLessThan(0.45);
    }
  });

  it('转身时绳结从身后换到另一边：卷起的那截跟着收短，不会一帧之间甩到对面', () => {
    const end = (x: number): number => ribbonPath(hanging(x), 1, ground, 1).at(-1)?.x ?? 0;
    expect(Math.abs(end(401) - end(399))).toBeLessThan(8);
  });

  it('脚不在地上（爬墙、被拎着）就照样垂着；离地有多高就垂多低', () => {
    const chain = hanging(420);
    const end = (input: typeof ground): number => ribbonPath(chain, 1, input, 1).at(-1)?.y ?? 0;
    expect(end({ ...ground, pose: 'climb' })).toBeCloseTo(770.2, 0);
    expect(end({ ...ground, pose: 'dragged', groundDistancePx: 300 })).toBeCloseTo(770.2, 0);
    expect(end({ ...ground, pose: 'fall', groundDistancePx: 4 })).toBeLessThan(759);
  });
});
