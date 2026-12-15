import {
  describeLocomotionConformance,
  describeMindConformance,
  describePetModuleConformance,
  describePuppetConformance,
  describeRenderPipelineConformance,
  describeSkillConformance,
} from '@pawge/testkit';
import { BoxLocomotion, BoxMind, BoxPipeline, BoxPuppet, DUMMY_CHARACTER, createDummyBox, createDummySkills } from '../src/index.js';

const puppet = (): BoxPuppet => new BoxPuppet({ character: DUMMY_CHARACTER });

describePetModuleConformance('dummy-box', { create: createDummyBox, character: DUMMY_CHARACTER });
describePuppetConformance('BoxPuppet', { create: puppet, character: DUMMY_CHARACTER, renderMode: 'canvas2d' });
describeLocomotionConformance('BoxLocomotion', { create: () => new BoxLocomotion({ heightPx: DUMMY_CHARACTER.heightPx }) });
describeMindConformance('BoxMind', { create: () => new BoxMind() });
describeRenderPipelineConformance('BoxPipeline', { create: () => new BoxPipeline(), createPuppet: puppet });

for (const skill of createDummySkills()) describeSkillConformance(`dummy-box ${skill.meta.id}`, { create: () => createDummySkills().find((s) => s.meta.id === skill.meta.id) ?? skill });
