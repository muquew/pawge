import type { PuppetAdapter } from '@pawge/contracts';
import { darkThemeOutline, parseColor, toCss, validateRigPack, createProceduralVectorPuppet, createRigPuppet } from '@pawge/kit-render-2d';
import { createToonGltfPuppet, inspectGlb } from '@pawge/kit-render-3d';
import { createVerletChain } from '@pawge/kit-motion';
import { describePuppetConformance, frameInput, TEST_VIEWPORT, validateCapabilities } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { BOOKMARK_DESIGN } from '../src/art/design.js';
import { BOOKMARK_CHARACTER, buildBookmarkGlb, buildBookmarkRigPack, createBookmarkVectorBody } from '../src/index.js';

const character = BOOKMARK_CHARACTER;
const RIG = buildBookmarkRigPack(character);
const GLB = buildBookmarkGlb(character);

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

const CANDIDATES: ReadonlyArray<readonly [string, () => PuppetAdapter, 'canvas2d' | 'webgl2']> = [
  ['rig', () => createRigPuppet({ character, pack: RIG, chainFactory: createVerletChain }), 'canvas2d'],
  ['vector', () => createProceduralVectorPuppet({ character, body: createBookmarkVectorBody(), chainFactory: createVerletChain }), 'canvas2d'],
  ['toon3d', () => createToonGltfPuppet({ character, model: GLB, chainFactory: createVerletChain }), 'webgl2'],
];

describe('书签精灵角色规格（蓝图 2.4、2.5）', () => {
  it('色板与设定一致；描边对白底 >= 3:1，暗色主题运行时描边对黑底 >= 3:1', () => {
    expect(character.palette).toEqual({ base: BOOKMARK_DESIGN.palette.base, accent: BOOKMARK_DESIGN.palette.accent, outline: BOOKMARK_DESIGN.palette.outline, shade: BOOKMARK_DESIGN.palette.shade });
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

  it('heightPx 与蓝图 2.5.1 一致，三套候选方案都在 variants 中', () => {
    expect(character.heightPx).toBe(72);
    expect(character.variants.map((v) => v.id).sort()).toEqual(['rig', 'toon3d', 'vector']);
    expect(character.variants.some((v) => v.id === character.defaultVariant)).toBe(true);
  });
});

describe('书签精灵三套美术候选（P4.1）', () => {
  it('RigPack 通过完整校验；.glb 通过结构检查', () => {
    expect(validateRigPack(RIG)).toEqual([]);
    expect(inspectGlb(GLB)).toEqual([]);
  });

  it.each(CANDIDATES.filter((c) => c[2] === 'canvas2d'))('%s：能力声明合规，每个姿态（含回退）都画出非空包围盒', (_name, create) => {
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

  it('三套候选的站立高度都等于 heightPx（±10%），脚底在原点', () => {
    for (const [name, create] of CANDIDATES) {
      const p = create();
      p.mount(TEST_VIEWPORT);
      for (let i = 0; i < 4; i++) p.step(1 / 60, frameInput('idle', { x: 400, y: 600 }));
      const b = p.getBounds();
      expect(b, name).not.toBeNull();
      if (!b) continue;
      const h = b.height / TEST_VIEWPORT.scale;
      expect(h, name).toBeGreaterThan(character.heightPx * 0.9);
      expect(h, name).toBeLessThan(character.heightPx * 1.1);
      expect(Math.abs(b.y + b.height - 600), name).toBeLessThan(3);
      p.dispose();
    }
  });
});

for (const [name, create, renderMode] of CANDIDATES) describePuppetConformance(`书签精灵 · ${name}`, { create, character, renderMode });
