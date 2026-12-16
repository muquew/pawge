import type { CharacterSpec, PuppetAdapter } from '@pawge/contracts';
import { describePuppetConformance, frameInput, TEST_VIEWPORT, validateCapabilities } from '@pawge/testkit';
import { ACTION_POSES, CONTACT_MARKERS, CORE_EXPRESSIONS, CORE_POSES } from '@pawge/vocab';
import { describe, expect, it } from 'vitest';
import {
  buildPlaceholderAtlasPack,
  buildPlaceholderPixelPack,
  buildPlaceholderRigPack,
  createAtlasPuppet,
  createPixelPuppet,
  createProceduralVectorPuppet,
  createRigPuppet,
  validateAtlasPack,
  validatePixelPack,
  validateRigPack,
} from '../src/index.js';

/** 与灰盒同形的角色：全部核心与动作姿态，外加一个私有姿态（矢量后端没有它，沿 fallback 回退） */
const character: CharacterSpec = {
  id: 'placeholder',
  heightPx: 72,
  footAnchor: 'bottomCenter',
  palette: { base: '#9aa3ad', accent: '#f2b84b', outline: '#5b6470', shade: '#7b848e' },
  poses: [...CORE_POSES, ...ACTION_POSES, 'x-spin'],
  expressions: CORE_EXPRESSIONS,
  markers: CONTACT_MARKERS,
  fallback: { 'x-spin': 'dizzy' },
  variants: [{ id: 'a', nameKey: 'v.a', renderMode: 'canvas2d' }],
  defaultVariant: 'a',
};

const RIG = buildPlaceholderRigPack(character);
const PIXEL = buildPlaceholderPixelPack(character);
const ATLAS = await buildPlaceholderAtlasPack(character);

const BACKENDS: ReadonlyArray<readonly [string, () => PuppetAdapter]> = [
  ['矢量', () => createProceduralVectorPuppet({ character })],
  ['骨骼占位包', () => createRigPuppet({ character, pack: RIG })],
  ['像素占位包', () => createPixelPuppet({ character, pack: PIXEL })],
  ['图集占位包', () => createAtlasPuppet({ character, pack: ATLAS })],
];

describe('占位资产（P3.8：Studio 对比台与脚手架）', () => {
  it('三种资产格式都通过各自的完整校验器', () => {
    expect(validateRigPack(RIG)).toEqual([]);
    expect(validatePixelPack(PIXEL)).toEqual([]);
    expect(validateAtlasPack(ATLAS)).toEqual([]);
  });

  it('每个姿态（含私有姿态）都有片段，不依赖 fallback', () => {
    for (const pack of [RIG, PIXEL, ATLAS]) expect(Object.keys(pack.clips).sort()).toEqual([...character.poses].sort());
  });

  it.each(BACKENDS)('%s：能力声明覆盖全部姿态与表情，每个姿态都能绘制出非空包围盒', (_name, create) => {
    const p = create();
    expect(validateCapabilities(p.capabilities, character)).toEqual([]);
    p.mount(TEST_VIEWPORT);
    for (const pose of character.poses) {
      p.step(1 / 60, frameInput(pose));
      const b = p.getPaintBounds();
      expect(b && b.width > 0 && b.height > 0).toBe(true);
    }
    p.dispose();
  });
});

for (const [name, create] of BACKENDS) describePuppetConformance(`占位 · ${name}`, { create, character });
