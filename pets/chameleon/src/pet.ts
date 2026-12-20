import type { ModularPetConfig, PuppetAdapter, RenderPipeline } from '@pawge/contracts';
import { createLifeMind } from '@pawge/kit-brain';
import { createMotionLocomotion, createVerletChain } from '@pawge/kit-motion';
import { createCanvas2DPipeline, createPixelPuppet, type PixelPackV1 } from '@pawge/kit-render-2d';
import { createModularPet, type ModularPet } from '@pawge/kit-skills';
import { buildChameleonPixelPack } from './art/sprite.js';
import { CHAMELEON_CHARACTER, CHAMELEON_INTERESTS, CHAMELEON_META, CHAMELEON_PERSONALITY, CHAMELEON_POSE_STYLE, CHAMELEON_VOICE } from './character.js';
import { CHAMELEON_INTENTS } from './mind.js';
import { createChameleonSkills } from './skills.js';

const character = CHAMELEON_CHARACTER;
/** 像素包按需构建一次，各实例共享（只读） */
let pixelPack: PixelPackV1 | null = null;

export function chameleonPixelPack(): PixelPackV1 {
  pixelPack ??= buildChameleonPixelPack(character);
  return pixelPack;
}

/** 躯体：位打包像素（唯一方案） */
export function createChameleonPuppet(_variantId: string): PuppetAdapter {
  return createPixelPuppet({ character, pack: chameleonPixelPack(), chainFactory: createVerletChain });
}

/** 像素风管线：关闭图像平滑，并按 pixelScale 整像素吸附渲染原点（蓝图 8.1 Pass 1） */
export function createChameleonPipeline(_variantId: string): RenderPipeline {
  return createCanvas2DPipeline({ pixelScale: chameleonPixelPack().pixelScale });
}

/**
 * 像素变色龙的组装清单（蓝图 2.2、2.5）：正式工具包的四维插拔件 + 六个技能。
 * 大脑：好奇又怕生（curious 0.95、shy 0.65）、均衡作息；“躲卡片后偷看”权重最高，被惹烦后害羞地伪装定格。
 */
export const CHAMELEON_CONFIG: ModularPetConfig = {
  meta: CHAMELEON_META,
  character,
  createPuppet: createChameleonPuppet,
  createLocomotion: () => createMotionLocomotion({ heightPx: character.heightPx }),
  createMind: () =>
    createLifeMind({
      personality: CHAMELEON_PERSONALITY,
      schedule: 'balanced',
      heightPx: character.heightPx,
      interests: CHAMELEON_INTERESTS,
      intents: CHAMELEON_INTENTS,
      disableIntents: ['peekOccluder'],
    }),
  createRenderPipeline: createChameleonPipeline,
  skills: createChameleonSkills(),
  poseStyle: CHAMELEON_POSE_STYLE,
  voice: CHAMELEON_VOICE,
};

/** 工厂：每次返回全新实例（内核按槽位创建） */
export function createChameleon(): ModularPet {
  return createModularPet({ ...CHAMELEON_CONFIG, skills: createChameleonSkills() });
}
