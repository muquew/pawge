import type { ModularPetConfig, PuppetAdapter, RenderPipeline } from '@pawge/contracts';
import { createLifeMind } from '@pawge/kit-brain';
import { createMotionLocomotion, createVerletChain } from '@pawge/kit-motion';
import { createCanvas2DPipeline, createFxLayers, createProceduralVectorPuppet, createRigPuppet } from '@pawge/kit-render-2d';
import { createToonGltfPuppet, createWebGLBodyPipeline, loadToonModel, type ToonModel } from '@pawge/kit-render-3d';
import { createModularPet, type ModularPet } from '@pawge/kit-skills';
import { buildBookmarkRigPack } from './art/rig.js';
import { buildBookmarkGlb } from './art/toon.js';
import { createBookmarkVectorBody } from './art/vector.js';
import { BOOKMARK_CHARACTER, BOOKMARK_INTERESTS, BOOKMARK_META, BOOKMARK_PERSONALITY, BOOKMARK_POSE_STYLE, BOOKMARK_VOICE } from './character.js';
import { createBookmarkSkills } from './skills.js';

const character = BOOKMARK_CHARACTER;
/** 资产按需构建一次，各实例共享（只读） */
let rigPack: ReturnType<typeof buildBookmarkRigPack> | null = null;
let toonModel: ToonModel | null = null;

/** 三套方案的躯体：rig 2D 骨骼（默认）/ vector 程序化矢量 / toon3d 3D 平面化 */
export function createBookmarkPuppet(variantId: string): PuppetAdapter {
  switch (variantId) {
    case 'vector':
      return createProceduralVectorPuppet({ character, body: createBookmarkVectorBody(), chainFactory: createVerletChain });
    case 'toon3d':
      toonModel ??= loadToonModel(buildBookmarkGlb(character));
      return createToonGltfPuppet({ character, model: toonModel, chainFactory: createVerletChain });
    default:
      rigPack ??= buildBookmarkRigPack(character);
      return createRigPuppet({ character, pack: rigPack, chainFactory: createVerletChain });
  }
}

/** 方案的 renderMode 决定管线：canvas2d 方案走 Canvas 2D，webgl2 方案走 WebGL2 躯体管线（换皮时重建） */
export function createBookmarkPipeline(variantId: string): RenderPipeline {
  const mode = character.variants.find((v) => v.id === variantId)?.renderMode ?? 'canvas2d';
  return mode === 'webgl2' ? createWebGLBodyPipeline({ fx: createFxLayers() }) : createCanvas2DPipeline();
}

/**
 * 书签精灵的组装清单（蓝图 2.2、2.5）：正式工具包的四维插拔件 + 六个技能。
 * 大脑：伴读性格（studious 0.95）、白天作息、偏爱标题与正文；私有姿态经 poseStyle 出现在睡觉、坐下、伸懒腰与背身时。
 */
export const BOOKMARK_CONFIG: ModularPetConfig = {
  meta: BOOKMARK_META,
  character,
  createPuppet: createBookmarkPuppet,
  createLocomotion: () => createMotionLocomotion({ heightPx: character.heightPx }),
  createMind: () => createLifeMind({ personality: BOOKMARK_PERSONALITY, schedule: 'day', heightPx: character.heightPx, interests: BOOKMARK_INTERESTS }),
  createRenderPipeline: createBookmarkPipeline,
  skills: createBookmarkSkills(),
  poseStyle: BOOKMARK_POSE_STYLE,
  voice: BOOKMARK_VOICE,
};

/** 工厂：每次返回全新实例（内核按槽位创建） */
export function createBookmark(): ModularPet {
  return createModularPet({ ...BOOKMARK_CONFIG, skills: createBookmarkSkills() });
}
