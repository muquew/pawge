import type { ModularPetConfig } from '@pawge/contracts';
import { createLifeMind } from '@pawge/kit-brain';
import { createMotionLocomotion } from '@pawge/kit-motion';
import { createModularPet, type ModularPet } from '@pawge/kit-skills';
import { __PET_CONST___CHARACTER, __PET_CONST___META, __PET_CONST___PERSONALITY } from './character.js';
import { BoxPipeline } from './gray/pipeline.js';
import { BoxPuppet } from './gray/puppet.js';
import { create__PET_PASCAL__Skills } from './skills.js';

/**
 * 组装清单（蓝图 2.2）：躯体、运动、大脑、渲染管线四个插拔件经 createModularPet 粘合。
 * 起步时躯体与管线是灰盒，运动与大脑用官方工具包；每一件都能单独替换。
 */
export const __PET_CONST___CONFIG: ModularPetConfig = {
  meta: __PET_CONST___META,
  character: __PET_CONST___CHARACTER,
  createPuppet: () => new BoxPuppet({ character: __PET_CONST___CHARACTER }),
  createLocomotion: () => createMotionLocomotion({ heightPx: __PET_CONST___CHARACTER.heightPx }),
  createMind: () => createLifeMind({ personality: __PET_CONST___PERSONALITY, schedule: 'balanced', heightPx: __PET_CONST___CHARACTER.heightPx }),
  createRenderPipeline: () => new BoxPipeline(),
  skills: create__PET_PASCAL__Skills(),
};

/** 工厂：每次返回全新实例（内核按槽位创建）；站长把它的返回值传给 createPawge 的 pet / pets */
export function __PET_FACTORY__(): ModularPet {
  return createModularPet(__PET_CONST___CONFIG);
}
