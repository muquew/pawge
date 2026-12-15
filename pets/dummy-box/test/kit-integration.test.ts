import type { CharacterSpec, ModularPetConfig } from '@pawge/contracts';
import { createLifeMind } from '@pawge/kit-brain';
import { createMotionLocomotion, createVerletChain } from '@pawge/kit-motion';
import { createCanvas2DPipeline, createFxLayers, createProceduralVectorPuppet } from '@pawge/kit-render-2d';
import { buildPlaceholderGlb, createToonGltfPuppet, createWebGLBodyPipeline, loadToonModel } from '@pawge/kit-render-3d';
import { createModularPet } from '@pawge/kit-skills';
import { createFakeWorld, describePetModuleConformance, drivePet, withSeededRandom } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { DUMMY_CHARACTER, DUMMY_CONFIG, DUMMY_PERSONALITY } from '../src/index.js';

/**
 * 阶段 3 集成验收（实施计划第 6 章）：把 dummy-box 的自带插拔件逐一换成正式工具包实现后，
 * dummy-box 仍通过全部套件。替换只发生在测试组装中，正式代码保持自带实现（供脚手架模板使用）。
 */
/** 3D 方案：同一角色加一套 toon3d 皮肤（占位 .glb），默认方案与 renderMode 改为 webgl2 */
const DUMMY_3D: CharacterSpec = {
  ...DUMMY_CHARACTER,
  variants: [...DUMMY_CHARACTER.variants, { id: 'toon3d', nameKey: 'variant.toon3d', renderMode: 'webgl2' }],
  defaultVariant: 'toon3d',
};
const DUMMY_3D_MODEL = loadToonModel(buildPlaceholderGlb(DUMMY_3D));

const REPLACEMENTS: ReadonlyArray<readonly [string, ModularPetConfig]> = [
  ['kit-render-2d', { ...DUMMY_CONFIG, createRenderPipeline: () => createCanvas2DPipeline() }],
  [
    'kit-render-2d 矢量躯体 + kit-motion 物理链',
    { ...DUMMY_CONFIG, createRenderPipeline: () => createCanvas2DPipeline(), createPuppet: () => createProceduralVectorPuppet({ character: DUMMY_CHARACTER, chainFactory: createVerletChain }) },
  ],
  ['kit-motion', { ...DUMMY_CONFIG, createLocomotion: () => createMotionLocomotion({ heightPx: DUMMY_CHARACTER.heightPx }) }],
  ['kit-brain', { ...DUMMY_CONFIG, createMind: () => createLifeMind({ personality: DUMMY_PERSONALITY, schedule: 'balanced', heightPx: DUMMY_CHARACTER.heightPx }) }],
  [
    'kit-render-3d 平面化躯体 + WebGLBodyPipeline',
    {
      ...DUMMY_CONFIG,
      meta: { ...DUMMY_CONFIG.meta, renderMode: 'webgl2' },
      character: DUMMY_3D,
      createPuppet: () => createToonGltfPuppet({ character: DUMMY_3D, model: DUMMY_3D_MODEL }),
      createRenderPipeline: () => createWebGLBodyPipeline({ fx: createFxLayers() }),
    },
  ],
  [
    'kit-motion + kit-brain',
    {
      ...DUMMY_CONFIG,
      createLocomotion: () => createMotionLocomotion({ heightPx: DUMMY_CHARACTER.heightPx }),
      createMind: () => createLifeMind({ personality: DUMMY_PERSONALITY, schedule: 'balanced', heightPx: DUMMY_CHARACTER.heightPx }),
    },
  ],
];

for (const [kit, config] of REPLACEMENTS) {
  describePetModuleConformance(`dummy-box + ${kit}`, { create: () => createModularPet(config), character: config.character });

  describe(`dummy-box + ${kit}：长时自主生活`, () => {
    it('60fps 自主生活 600s：数值有限、始终回到可见区、不陷入单一行为', async () => {
      await withSeededRandom(60, async () => {
        const pet = createModularPet(config);
        const fw = createFakeWorld();
        await pet.mount(fw.world);
        const vp = fw.world.viewport;
        const actions = new Set<string>();
        let offscreenFrames = 0;
        let longestOffscreen = 0;
        drivePet(pet, fw, {
          fps: 60,
          seconds: 600,
          onFrame: () => {
            const s = fw.states.at(-1);
            if (!s) return;
            actions.add(s.action);
            const x = s.x ?? 0;
            const y = s.y ?? 0;
            expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
            const inside = x >= -1 && x <= vp.width + 1 && y >= 0 && y <= vp.height + 1;
            offscreenFrames = inside ? 0 : offscreenFrames + 1;
            longestOffscreen = Math.max(longestOffscreen, offscreenFrames / 60);
          },
        });
        expect(longestOffscreen).toBeLessThan(5);
        expect(actions.size).toBeGreaterThanOrEqual(3);
        pet.unmount();
      });
    }, 60_000);
  });
}
