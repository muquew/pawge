import type { SkillDefinition } from '@pawge/contracts';
import { createModularPet, createSkillEffects, type ModularPet } from '@pawge/kit-skills';
import { DUMMY_CONFIG, createDummySkills } from '@pawge/pet-dummy-box';

/** Studio 专用的混沌抠字：不走位、无冷却、只颠一下（接字点在原字下方），让 100 次深度技能在可接受的时间内跑完 */
export const CHAOS_SKILL_ID = 'studio-chaos-pluck';

export function chaosPluck(): SkillDefinition {
  return {
    meta: { id: CHAOS_SKILL_ID, nameKey: 'skill.pluck', maxTier: 'proxy', trigger: 'user', cooldownSec: 0, userTargeting: true },
    verbs: ['pluck'],
    scoreSuitability: () => ({ targetId: null, score: 0 }),
    async execute(ctx) {
      const fx = createSkillEffects(ctx);
      try {
        ctx.setStage('sustain');
        const r = fx.rectOf(ctx.targetPlatformId);
        const below = r ? { x: r.x + r.width / 2, y: r.y + r.height + 40 } : null;
        await fx.pluck({ juggles: 1, ...(below ? { catchAt: () => below } : {}) });
        ctx.setStage('resolve');
      } finally {
        fx.dispose();
      }
    },
  };
}

/** 灰盒 + 八个动词技能 + Studio 混沌技能 */
export function createStudioPet(): ModularPet {
  return createModularPet({ ...DUMMY_CONFIG, skills: [...createDummySkills(), chaosPluck()] });
}
