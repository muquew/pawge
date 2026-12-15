import type { ModularPetConfig } from '@pawge/contracts';
import { createModularPet, type ModularPet } from '@pawge/kit-skills';
import { DUMMY_CHARACTER, DUMMY_META } from './character.js';
import { BoxLocomotion } from './locomotion.js';
import { BoxMind } from './mind.js';
import { BoxPipeline } from './pipeline.js';
import { BoxPuppet } from './puppet.js';
import { createDummySkills } from './skills.js';

/**
 * 灰盒宠物的组装清单（蓝图 2.2、2.3 第 3 条）：四个纯代码插拔件经 createModularPet 粘合。
 * 插拔件本身只依赖契约，各自可被阶段 3 的正式实现逐一替换。
 */
export const DUMMY_CONFIG: ModularPetConfig = {
  meta: DUMMY_META,
  character: DUMMY_CHARACTER,
  createPuppet: () => new BoxPuppet({ character: DUMMY_CHARACTER }),
  createLocomotion: () => new BoxLocomotion({ heightPx: DUMMY_CHARACTER.heightPx }),
  createMind: () => new BoxMind(),
  createRenderPipeline: () => new BoxPipeline(),
  skills: createDummySkills(),
};

/** 工厂：每次返回全新实例（内核按槽位创建） */
export function createDummyBox(): ModularPet {
  return createModularPet(DUMMY_CONFIG);
}
