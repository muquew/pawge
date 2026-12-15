import type { SkillDefinition } from '@pawge/contracts';
import { describeSkillConformance } from '../../src/index.js';

/** 违规：签发租约后不监听中止，也不关闭会话 */
const create = (): SkillDefinition => ({
  meta: { id: 'leaky', nameKey: 'skill.leaky.name', maxTier: 'composite', trigger: 'both' },
  verbs: ['press'],
  scoreSuitability: (snap) => ({ targetId: snap.platforms[1]?.id ?? null, score: 0.5 }),
  async execute(ctx) {
    const r = ctx.world.domSandbox.openSession({ origin: ctx.origin, signal: new AbortController().signal });
    if (r.ok && ctx.targetPlatformId) r.session.composite(ctx.targetPlatformId, { maxDurationMs: 5000 });
    ctx.registerRenderLayer({ renderForegroundProps: () => null });
    await ctx.waitSeconds(1);
  },
});
describeSkillConformance('bad', { create });
