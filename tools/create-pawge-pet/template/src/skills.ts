import type { SkillDefinition } from '@pawge/contracts';
import { createSkillEffects, pickTarget } from '@pawge/kit-skills';
import { __PET_CONST___CHARACTER } from './character.js';

/**
 * 示例技能：走到一个按钮或卡片上踩一下。五个阶段（approach → windup → sustain → resolve）
 * 每一步都检查中止信号；效果深度不够时 createSkillEffects 自动降级，宠物照样完整演完。
 */
function helloPress(): SkillDefinition {
  return {
    meta: { id: 'hello-press', nameKey: 'skill.hello-press.name', cooldownSec: 20, maxTier: 'composite', trigger: 'both', signature: true },
    verbs: ['press'],
    scoreSuitability: (snapshot, loco) => {
      const r = pickTarget(['press'], snapshot, loco, { allowAnchored: true });
      return { targetId: r.targetId, score: r.score * 0.6 };
    },
    async execute(ctx) {
      const fx = createSkillEffects(ctx, { massFactor: __PET_CONST___CHARACTER.heightPx / 72 });
      try {
        ctx.setStage('approach');
        const target = ctx.targetPlatformId;
        if (target !== null && ctx.locomotion.navigateToPlatform(target)) await ctx.waitUntilArrived(10);
        if (ctx.signal.aborted) return;
        ctx.setStage('windup');
        ctx.setPoseAndExpr('windup', 'focused');
        await ctx.waitSeconds(0.25);
        if (ctx.signal.aborted) return;
        await ctx.waitForMarker('footDown', 0.6);
        if (ctx.signal.aborted) return;
        ctx.setStage('sustain');
        ctx.setPoseAndExpr('stomp', 'happy');
        await fx.press({ strength: 0.9, rebound: true });
        if (ctx.signal.aborted) return;
        ctx.setStage('resolve');
        ctx.setPoseAndExpr('cheer', 'joy');
        await ctx.waitSeconds(0.4);
      } finally {
        fx.dispose();
      }
    },
  };
}

/** 每次调用返回全新的技能定义 */
export function create__PET_PASCAL__Skills(): SkillDefinition[] {
  return [helloPress()];
}
