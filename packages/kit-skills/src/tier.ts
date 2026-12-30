/**
 * 降级阶梯（蓝图 5.2）：allowedTier = 技能上限 × domEffects 策略 × 减动效 × 目标能力 × 安全裁决，
 * 沿 proxy → composite → overlay → 纯姿态表演 逐级降。
 */
import type { DomEffectsPolicy, EffectTier, InteractionVerb, PageSnapshot, SafetyVerdict } from '@pawge/contracts';
import { EFFECT_TIERS } from '@pawge/vocab';

type Platform = PageSnapshot['platforms'][number];

export function tierRank(t: EffectTier): number {
  return EFFECT_TIERS.indexOf(t);
}

export function minTier(...tiers: ReadonlyArray<EffectTier>): EffectTier {
  let best: EffectTier = 'proxy';
  for (const t of tiers) if (tierRank(t) < tierRank(best)) best = t;
  return best;
}

/** 策略允许的最高等级；off 仍允许覆盖层（自有画布，零风险，5.9 末句） */
export function policyCap(policy: DomEffectsPolicy): EffectTier {
  if (policy === 'full') return 'proxy';
  if (policy === 'composite-only') return 'composite';
  return 'overlay';
}

/** 动词的最高表现所需等级 */
export const VERB_TIER: Readonly<Record<InteractionVerb, EffectTier>> = Object.freeze({
  press: 'composite',
  tilt: 'composite',
  bump: 'composite',
  fold: 'composite',
  lens: 'proxy',
  pluck: 'proxy',
  lift: 'proxy',
  mark: 'overlay',
});

/** 需要 clip-path 的动词 */
const CLIP_VERBS: ReadonlySet<InteractionVerb> = new Set(['fold']);

/** 目标平台对该动词能给出的最高等级（感知层 domCapabilities 预检，5.2 适用条件） */
export function verbCapOn(verb: InteractionVerb, platform: Platform): EffectTier {
  const caps = platform.domCapabilities;
  const need = VERB_TIER[verb];
  // 放大镜不裁真实元素：读得了整块、至少读得了里面的字（镜片里画放大的复绘）才有代理档，不然只有覆盖层的镜框
  if (verb === 'lens') return caps.liftRegion !== null || caps.magnify === true ? 'proxy' : 'overlay';
  if (need === 'proxy') {
    if (verb === 'pluck' ? caps.canLiftGlyph : caps.liftRegion !== null) return 'proxy';
    return caps.canComposite ? 'composite' : 'overlay';
  }
  if (need === 'composite') {
    const ok = CLIP_VERBS.has(verb) ? caps.canClip : caps.canComposite;
    return ok ? 'composite' : 'overlay';
  }
  return 'overlay';
}

/** 一组动词在目标上能达到的最高等级 */
export function targetCap(verbs: ReadonlyArray<InteractionVerb>, platform: Platform | null): EffectTier {
  if (!platform || verbs.length === 0) return 'overlay';
  let best: EffectTier = 'overlay';
  for (const v of verbs) {
    const t = verbCapOn(v, platform);
    if (tierRank(t) > tierRank(best)) best = t;
  }
  return best;
}

export interface TierInput {
  readonly maxTier: EffectTier;
  readonly policy: DomEffectsPolicy;
  readonly reducedMotion: boolean;
  readonly safety: SafetyVerdict;
}

/** 与目标无关的上限（菜单“简化表现”标注用） */
export function environmentCap(input: TierInput): EffectTier {
  return minTier(input.maxTier, policyCap(input.policy), input.reducedMotion ? 'overlay' : 'proxy', input.safety.allowDomEffects ? 'proxy' : 'overlay');
}

/** 本次施放允许的最高等级 */
export function allowedTierFor(input: TierInput & { readonly verbs: ReadonlyArray<InteractionVerb>; readonly platform: Platform | null }): EffectTier {
  return minTier(environmentCap(input), targetCap(input.verbs, input.platform));
}

/** 菜单“简化表现”：当前环境会把技能降到哪一级；null 表示完整表现 */
export function degradedTo(input: TierInput): EffectTier | null {
  const cap = environmentCap(input);
  return tierRank(cap) < tierRank(input.maxTier) ? cap : null;
}
