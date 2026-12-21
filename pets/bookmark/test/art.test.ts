import type { PuppetAdapter } from '@pawge/contracts';
import { darkThemeOutline, parseColor, toCss } from '@pawge/kit-render-2d';
import { describePuppetConformance, frameInput, TEST_VIEWPORT, validateCapabilities } from '@pawge/testkit';
import { beforeAll, describe, expect, it } from 'vitest';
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
