import type { PetModule, SkillDefinition } from '@pawge/contracts';
import { createUserPet } from 'virtual:pawge-studio/user-pet';
import { createModularPet, createSkillEffects } from '@pawge/kit-skills';
import { createLifeMind } from '@pawge/kit-brain';
import { createMotionLocomotion } from '@pawge/kit-motion';
import { createBookmarkConfig } from '@pawge/pet-bookmark';
import { createChameleonConfig } from '@pawge/pet-chameleon';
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

export type StudioPetKind = 'gray' | 'kit' | 'bookmark' | 'chameleon' | 'user';

/** 作者经 `pawge studio` 带进来的宠物是否可用（蓝图 7.8 第 4 条） */
export const USER_PET_AVAILABLE: boolean = createUserPet !== null;

/**
 * 'user' 是作者在自己仓库里经 `pawge studio` 带进来的宠物，原样加载（技能冷却不改）。
 * 灰盒 + 八个动词技能 + Studio 混沌技能；'kit' 换上 kit-motion 运动层与 kit-brain 心智层（替换表中的正式实现）；
 * 'bookmark' / 'chameleon' 是两只旗舰宠物本体（各六个技能，检视台里冷却清零），额外带上 Studio 混沌技能。
 */
export function createStudioPet(kind: StudioPetKind = 'gray'): PetModule {
  if (kind === 'user') {
    if (createUserPet === null) throw new Error('studio: no user pet (run `pawge studio` in a pet package)');
    return createUserPet();
  }
  if (kind === 'bookmark') {
    // 检视台要逐档连续走查同一技能：冷却清零（自主施放仍受 SkillFrequency 最小间隔约束）
    const config = createBookmarkConfig();
    const skills = (config.skills ?? []).map((sk) => ({ ...sk, meta: { ...sk.meta, cooldownSec: 0 } }));
    return createModularPet({ ...config, skills: [...skills, chaosPluck()] });
  }
  if (kind === 'chameleon') {
    const config = createChameleonConfig();
    const skills = (config.skills ?? []).map((sk) => ({ ...sk, meta: { ...sk.meta, cooldownSec: 0 } }));
    return createModularPet({ ...config, skills: [...skills, chaosPluck()] });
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
