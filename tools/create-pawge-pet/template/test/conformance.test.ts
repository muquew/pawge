import {
  describeBehaviourConformance,
  describeMindConformance,
  describeLocomotionConformance,
  describePetModuleConformance,
  describePuppetConformance,
  describeRenderPipelineConformance,
  describeSkillConformance,
} from '@pawge/testkit';
import { createLifeMind } from '@pawge/kit-brain';
import { createMotionLocomotion } from '@pawge/kit-motion';
import { BoxPipeline, BoxPuppet, __PET_CONST___CHARACTER, __PET_CONST___PERSONALITY, __PET_FACTORY__, create__PET_PASCAL__Skills } from '../src/index.js';

/** @pawge/testkit 一致性套件（蓝图 1.5）：替换任一插拔件后都应继续全绿 */
const puppet = (): BoxPuppet => new BoxPuppet({ character: __PET_CONST___CHARACTER });

describePetModuleConformance('__PET_ID__', { create: __PET_FACTORY__, character: __PET_CONST___CHARACTER });
/** 睡着了页面滚动、脚下那块没了、改窗口、正演着被拎起来……挨个状况走一遍，不能有说不通的举动 */
describeBehaviourConformance('__PET_ID__', { create: __PET_FACTORY__ });
describePuppetConformance('__PET_ID__ puppet', { create: puppet, character: __PET_CONST___CHARACTER, renderMode: 'canvas2d' });
describeRenderPipelineConformance('__PET_ID__ pipeline', { create: () => new BoxPipeline(), createPuppet: puppet });
describeLocomotionConformance('__PET_ID__ locomotion', { create: () => createMotionLocomotion({ heightPx: __PET_CONST___CHARACTER.heightPx }) });
describeMindConformance('__PET_ID__ mind', {
  create: () => createLifeMind({ personality: __PET_CONST___PERSONALITY, schedule: 'balanced', heightPx: __PET_CONST___CHARACTER.heightPx }),
});
for (const skill of create__PET_PASCAL__Skills()) {
  describeSkillConformance(`__PET_ID__ ${skill.meta.id}`, { create: () => create__PET_PASCAL__Skills().find((s) => s.meta.id === skill.meta.id) ?? skill });
}
