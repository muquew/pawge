/**
 * 灰盒的八个最小技能（实施计划 P2.3）：每个互动动词一个，trigger 'both'。
 * 它们只做最朴素的五阶段编排，用来验证 kit-skills 的六大组件在每一档 allowedTier 下都有完整表现；
 * 旗舰宠物的技能在阶段 4 另行设计。
 */
import type { InteractionVerb, SkillDefinition, SkillExecutionContext } from '@pawge/contracts';
import { createSkillEffects, pickTarget, type EffectOutcome, type VerbEffects } from '@pawge/kit-skills';
import { DUMMY_CHARACTER } from './character.js';

interface VerbPlan {
  readonly verb: InteractionVerb;
  readonly cooldownSec: number;
  /** 走到哪里：站上目标（锚定规则只允许 press / bump 作用于脚下平台），或走到目标下方 */
  readonly approach: 'onto' | 'below';
  readonly marker: 'footDown' | 'handHit' | 'tongueReach';
  readonly pose: string;
  readonly play: (fx: VerbEffects) => Promise<EffectOutcome>;
}

const PLANS: ReadonlyArray<VerbPlan> = [
  { verb: 'press', cooldownSec: 20, approach: 'onto', marker: 'footDown', pose: 'stomp', play: (fx) => fx.press({ strength: 0.9, rebound: true }) },
  { verb: 'tilt', cooldownSec: 25, approach: 'below', marker: 'handHit', pose: 'pull', play: (fx) => fx.tilt({ strength: 0.8, direction: fx.ctx.locomotion.getState().facing }) },
  { verb: 'bump', cooldownSec: 15, approach: 'onto', marker: 'handHit', pose: 'push', play: (fx) => fx.bump({ strength: 0.8 }) },
  { verb: 'fold', cooldownSec: 40, approach: 'below', marker: 'handHit', pose: 'pull', play: (fx) => fx.fold({ corner: 'top-right', holdSec: 1.2 }) },
  { verb: 'pluck', cooldownSec: 60, approach: 'below', marker: 'handHit', pose: 'grab', play: (fx) => fx.pluck({ juggles: 3 }) },
  { verb: 'lift', cooldownSec: 60, approach: 'below', marker: 'handHit', pose: 'carry', play: (fx) => fx.lift({ carrySec: 1.4 }) },
  { verb: 'lens', cooldownSec: 45, approach: 'below', marker: 'handHit', pose: 'read', play: (fx) => fx.magnify({ durationSec: 2.4 }) },
  { verb: 'mark', cooldownSec: 30, approach: 'below', marker: 'footDown', pose: 'stomp', play: (fx) => fx.mark({ kind: 'highlight', drawSec: 0.8 }) },
];

const ANCHORABLE: ReadonlySet<InteractionVerb> = new Set(['press', 'bump', 'mark']);

async function approach(ctx: SkillExecutionContext, plan: VerbPlan): Promise<void> {
  const id = ctx.targetPlatformId;
  if (id === null) return;
  const p = ctx.world.getSnapshot().platforms.find((q) => q.id === id);
  if (!p) return;
  const ok = plan.approach === 'onto' ? ctx.locomotion.navigateToPlatform(id) : ctx.locomotion.moveToPoint(p.rect.x + p.rect.width / 2);
  if (ok) await ctx.waitUntilArrived(10);
}

function verbSkill(plan: VerbPlan): SkillDefinition {
  return {
    meta: {
      id: plan.verb,
      nameKey: `skill.${plan.verb}`,
      cooldownSec: plan.cooldownSec,
      maxTier: plan.verb === 'pluck' || plan.verb === 'lift' ? 'proxy' : plan.verb === 'mark' ? 'overlay' : 'composite',
      trigger: 'both',
      signature: plan.verb === 'press',
      userTargeting: plan.verb !== 'press',
    },
    verbs: [plan.verb],
    scoreSuitability: (snapshot, loco) => {
      const r = pickTarget([plan.verb], snapshot, loco, { allowAnchored: ANCHORABLE.has(plan.verb) });
      return { targetId: r.targetId, score: r.score * 0.6 };
    },
    async execute(ctx) {
      const fx = createSkillEffects(ctx, { massFactor: DUMMY_CHARACTER.heightPx / 72 });
      const stopped = (): boolean => ctx.signal.aborted;
      try {
        ctx.setStage('approach');
        await approach(ctx, plan);
        if (stopped()) return;
        ctx.setStage('windup');
        ctx.setPoseAndExpr('windup', 'focused');
        await ctx.waitSeconds(0.25);
        if (stopped()) return;
        await ctx.waitForMarker(plan.marker, 0.6);
        if (stopped()) return;
        ctx.setStage('sustain');
        ctx.setPoseAndExpr(plan.pose, 'happy');
        await plan.play(fx);
        if (stopped()) return;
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
export function createDummySkills(): SkillDefinition[] {
  return PLANS.map(verbSkill);
}
