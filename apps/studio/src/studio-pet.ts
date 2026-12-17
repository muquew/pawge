import type { SkillDefinition } from '@pawge/contracts';
import { createModularPet, createSkillEffects, type ModularPet } from '@pawge/kit-skills';
import { createLifeMind } from '@pawge/kit-brain';
import { createMotionLocomotion } from '@pawge/kit-motion';
import { BOOKMARK_CONFIG, createBookmarkSkills } from '@pawge/pet-bookmark';
import { CHAMELEON_CONFIG, createChameleonSkills } from '@pawge/pet-chameleon';
import { DUMMY_CHARACTER, DUMMY_CONFIG, DUMMY_PERSONALITY, createDummySkills } from '@pawge/pet-dummy-box';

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

export type StudioPetKind = 'gray' | 'kit' | 'bookmark' | 'chameleon';

/**
 * 灰盒 + 八个动词技能 + Studio 混沌技能；'kit' 换上 kit-motion 运动层与 kit-brain 心智层（替换表中的正式实现）；
 * 'bookmark' / 'chameleon' 是两只旗舰宠物本体（各六个技能，检视台里冷却清零），额外带上 Studio 混沌技能。
 */
export function createStudioPet(kind: StudioPetKind = 'gray'): ModularPet {
  if (kind === 'bookmark') {
    // 检视台要逐档连续走查同一技能：冷却清零（自主施放仍受 SkillFrequency 最小间隔约束）
    const skills = createBookmarkSkills().map((sk) => ({ ...sk, meta: { ...sk.meta, cooldownSec: 0 } }));
    return createModularPet({ ...BOOKMARK_CONFIG, skills: [...skills, chaosPluck()] });
  }
  if (kind === 'chameleon') {
    const skills = createChameleonSkills().map((sk) => ({ ...sk, meta: { ...sk.meta, cooldownSec: 0 } }));
    return createModularPet({ ...CHAMELEON_CONFIG, skills: [...skills, chaosPluck()] });
  }
  const skills = [...createDummySkills(), chaosPluck()];
  if (kind === 'gray') return createModularPet({ ...DUMMY_CONFIG, skills });
  return createModularPet({
    ...DUMMY_CONFIG,
    skills,
    createLocomotion: () => createMotionLocomotion({ heightPx: DUMMY_CHARACTER.heightPx }),
    createMind: () => createLifeMind({ personality: DUMMY_PERSONALITY, schedule: 'balanced', heightPx: DUMMY_CHARACTER.heightPx }),
  });
}
