import type { ModularPetConfig } from '@pawge/contracts';
import { createLifeMind } from '@pawge/kit-brain';
import { createMotionLocomotion } from '@pawge/kit-motion';
import { createModularPet, type ModularPet } from '@pawge/kit-skills';
import { __PET_CONST___CHARACTER, __PET_CONST___META, __PET_CONST___PERSONALITY } from './character.js';
import { BoxPipeline } from './gray/pipeline.js';
import { BoxPuppet } from './gray/puppet.js';
import { create__PET_PASCAL__Skills } from './skills.js';

/**
 * The parts of the pet: body, motion, brain and render pipeline, put together by createModularPet.
 * The body and pipeline start out as a grey box, motion and brain come from the official kits. Replace any of them on its own.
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

/** Returns a new pet every time. Sites pass it to createPawge as `pet`, or in `pets` */
export function __PET_FACTORY__(): ModularPet {
  return createModularPet(__PET_CONST___CONFIG);
}
