import type { DomEffectsPolicy, EffectTier, SafetyMode, SafetyVerdict } from '@pawge/contracts';
import { createSnapshot, platform } from '@pawge/testkit';
import { EFFECT_TIERS, INTERACTION_VERBS } from '@pawge/vocab';
import { describe, expect, it } from 'vitest';
import { allowedTierFor, degradedTo, environmentCap, policyCap, targetCap, tierRank, verbCapOn } from '../src/index.js';

const POLICIES: ReadonlyArray<DomEffectsPolicy> = ['full', 'composite-only', 'overlay-only', 'off'];
const SAFETY: Readonly<Record<SafetyMode, SafetyVerdict>> = {
  normal: { mode: 'normal', avoidRects: [], allowSkills: true, allowDomEffects: true },
  avertGaze: { mode: 'avertGaze', avoidRects: [], allowSkills: false, allowDomEffects: false },
  yieldModal: { mode: 'yieldModal', avoidRects: [], allowSkills: false, allowDomEffects: false },
  dragged: { mode: 'dragged', avoidRects: [], allowSkills: false, allowDomEffects: false },
  yieldInput: { mode: 'yieldInput', avoidRects: [], allowSkills: true, allowDomEffects: false },
  quiet: { mode: 'quiet', avoidRects: [], allowSkills: true, allowDomEffects: false },
};

/** 真值表的独立推导：策略、减动效、安全裁决各自给出上限，取最低 */
function expected(maxTier: EffectTier, policy: DomEffectsPolicy, reducedMotion: boolean, safety: SafetyVerdict): EffectTier {
  const caps: EffectTier[] = [maxTier];
  if (policy === 'composite-only') caps.push('composite');
  if (policy === 'overlay-only' || policy === 'off') caps.push('overlay');
  if (reducedMotion) caps.push('overlay');
  if (!safety.allowDomEffects) caps.push('overlay');
  return caps.reduce((a, b) => (tierRank(b) < tierRank(a) ? b : a));
}

describe('降级阶梯真值表（蓝图 5.2，实施计划 P2.2 验收）', () => {
  it('EFFECT_TIERS 由低到高：overlay < composite < proxy', () => {
    expect(EFFECT_TIERS.map(tierRank)).toEqual([0, 1, 2]);
    expect(tierRank('overlay')).toBeLessThan(tierRank('composite'));
    expect(tierRank('composite')).toBeLessThan(tierRank('proxy'));
  });

  it('domEffects 策略上限：off 仍保留覆盖层（自有画布零风险）', () => {
    expect(policyCap('full')).toBe('proxy');
    expect(policyCap('composite-only')).toBe('composite');
    expect(policyCap('overlay-only')).toBe('overlay');
    expect(policyCap('off')).toBe('overlay');
  });

  const cases: Array<[EffectTier, DomEffectsPolicy, boolean, SafetyMode]> = [];
  for (const maxTier of EFFECT_TIERS) for (const policy of POLICIES) for (const rm of [false, true]) for (const mode of Object.keys(SAFETY) as SafetyMode[]) cases.push([maxTier, policy, rm, mode]);

  it(`全部 ${String(cases.length)} 种组合都落到一个有完整表现的等级，且绝不越过任何一道上限`, () => {
    for (const [maxTier, policy, reducedMotion, mode] of cases) {
      const safety = SAFETY[mode];
      const input = { maxTier, policy, reducedMotion, safety };
      const env = environmentCap(input);
      const label = `${maxTier} × ${policy} × rm=${String(reducedMotion)} × ${mode}`;
      expect(env, label).toBe(expected(maxTier, policy, reducedMotion, safety));
      expect(EFFECT_TIERS, label).toContain(env);
      expect(tierRank(env), label).toBeLessThanOrEqual(tierRank(maxTier));
      expect(tierRank(env), label).toBeLessThanOrEqual(tierRank(policyCap(policy)));
      if (reducedMotion || !safety.allowDomEffects) expect(env, label).toBe('overlay');
      // 菜单“简化表现”：只在确实降级时标注
      expect(degradedTo(input), label).toBe(tierRank(env) < tierRank(maxTier) ? env : null);
    }
  });

  it('目标能力参与裁决：不能合成的平台把动词压到覆盖层，抠字只认可抠字的平台', () => {
    const card = platform('c', { x: 0, y: 0, width: 100, height: 40 });
    const flat = platform('f', { x: 0, y: 0, width: 100, height: 40 }, { domCapabilities: { canComposite: false, canClip: false, canLiftGlyph: false, liftRegion: null } });
    const noClip = platform('n', { x: 0, y: 0, width: 100, height: 40 }, { domCapabilities: { canComposite: true, canClip: false, canLiftGlyph: true, liftRegion: null } });
    expect(verbCapOn('pluck', card)).toBe('proxy');
    expect(verbCapOn('lift', card)).toBe('proxy');
    expect(verbCapOn('press', card)).toBe('composite');
    expect(verbCapOn('mark', card)).toBe('overlay');
    for (const v of INTERACTION_VERBS) expect(verbCapOn(v, flat), v).toBe('overlay');
    expect(verbCapOn('fold', noClip)).toBe('overlay');
    expect(verbCapOn('lens', noClip)).toBe('overlay');
    // 整块搬不动、里面的字照样能放大重画的（带复制按钮的代码块）：只有放大镜用得上
    const readable = platform('m', { x: 0, y: 0, width: 100, height: 40 }, { domCapabilities: { ...noClip.domCapabilities, magnify: true } });
    expect(verbCapOn('lens', readable)).toBe('proxy');
    expect(verbCapOn('lift', readable)).toBe('composite');
    expect(verbCapOn('tilt', noClip)).toBe('composite');
    expect(verbCapOn('lift', noClip)).toBe('composite');
    expect(targetCap([], card)).toBe('overlay');
    expect(targetCap(['press', 'pluck'], card)).toBe('proxy');
    expect(targetCap(['press'], null)).toBe('overlay');
  });

  it('allowedTier = 环境上限 × 目标上限：每个动词在每种环境下都有落点', () => {
    const snap = createSnapshot();
    for (const p of snap.platforms) {
      for (const verb of INTERACTION_VERBS) {
        for (const policy of POLICIES) {
          const t = allowedTierFor({ maxTier: 'proxy', policy, reducedMotion: false, safety: SAFETY.normal, verbs: [verb], platform: p });
          expect(EFFECT_TIERS).toContain(t);
          expect(tierRank(t)).toBeLessThanOrEqual(tierRank(policyCap(policy)));
          expect(tierRank(t)).toBeLessThanOrEqual(tierRank(verbCapOn(verb, p)));
        }
      }
    }
  });
});
