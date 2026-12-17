/**
 * 怕生性格的两个专属意图（蓝图 2.5.1、8.4 第 4 条“可扩展 Utility AI”）：
 * - hideAndPeek：躲到卡片后偷看，是变色龙权重最高的日常行为（取代内置 peekOccluder）；
 * - shyCamouflage：被连戳或高速抛掷后（烦躁刺激高）更容易害羞并伪装定格，拟态技能就绪时直接变色躲起来。
 */
import type { IntentDefinition } from '@pawge/kit-brain';

/** 烦躁刺激超过这个值才会想躲 */
export const SHY_ANNOYANCE = 25;

export const HIDE_AND_PEEK: IntentDefinition = {
  id: 'hideAndPeek',
  score: (ctx) => {
    if (ctx.reducedMotion || !ctx.snapshot.occluders.some((o) => !o.alwaysFront)) return 0;
    return (0.35 + ctx.personality.shy * 0.35 + ctx.personality.curious * 0.12 + (ctx.stimuli.annoyance / 100) * 0.3) * Math.min(1, ctx.schedule + 0.2);
  },
  decide: (ctx) => {
    const options = ctx.snapshot.occluders.filter((o) => !o.alwaysFront);
    const occ = options[Math.floor(ctx.random() * options.length)];
    return occ ? { type: 'peek', occluderId: occ.id, durationSec: 4 + ctx.random() * 5 } : null;
  },
  holdSec: () => 9,
};

export const SHY_CAMOUFLAGE: IntentDefinition = {
  id: 'shyCamouflage',
  score: (ctx) => {
    const a = ctx.stimuli.annoyance;
    return a > SHY_ANNOYANCE ? 0.5 + (a / 100) * 0.9 * ctx.personality.shy * 1.4 : 0;
  },
  decide: (ctx) => {
    const camo = ctx.availableSkills.find((s) => s.meta.id === 'camouflage');
    if (camo?.ready === true && camo.bestTargetId !== null) return { type: 'castSkill', skillId: 'camouflage', targetPlatformId: camo.bestTargetId };
    return { type: 'pose', pose: 'x-camoFreeze', expression: 'shy', gaze: null, durationSec: 3.5 + ctx.random() * 2.5 };
  },
  holdSec: () => 6,
};

export const CHAMELEON_INTENTS: ReadonlyArray<IntentDefinition> = [HIDE_AND_PEEK, SHY_CAMOUFLAGE];
