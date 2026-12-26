import { describe, expect, expectTypeOf, it } from 'vitest';
import type { CorePose, EffectTier, SafetyMode } from '@pawge/contracts';
import * as vocab from '../src/index.js';
import { allOf } from '../src/complete.js';

describe('@pawge/vocab', () => {
  it('每个词表无重复', () => {
    for (const [name, value] of Object.entries(vocab)) {
      if (!Array.isArray(value)) continue;
      expect(new Set(value).size, name).toBe(value.length);
    }
  });

  it('词表被冻结', () => {
    expect(Object.isFrozen(vocab.CORE_POSES)).toBe(true);
    expect(Object.isFrozen(vocab.SAFETY_MODE_CAPABILITIES)).toBe(true);
  });

  it('必备姿态与动作姿态不重叠', () => {
    const core = new Set<string>(vocab.CORE_POSES);
    for (const p of vocab.ACTION_POSES) expect(core.has(p), p).toBe(false);
  });

  it('站稳了才摆得出来的姿态都在姿态词表里，走、跑、爬、半空的都不在其中', () => {
    const all = new Set<string>([...vocab.CORE_POSES, ...vocab.ACTION_POSES]);
    for (const p of vocab.STILL_POSES) expect(all.has(p), p).toBe(true);
    for (const p of ['walk', 'run', 'climb', 'jump', 'fall', 'land', 'dragged', 'thrown']) expect(vocab.STILL_POSES.has(p), p).toBe(false);
  });

  it('安全模式优先级以 normal 收尾，且能力表与 7.2 一致', () => {
    expect(vocab.SAFETY_MODE_PRIORITY.at(-1)).toBe('normal');
    expect(vocab.SAFETY_MODE_PRIORITY[0]).toBe('avertGaze');
    const domAllowed = vocab.SAFETY_MODE_PRIORITY.filter((m) => vocab.SAFETY_MODE_CAPABILITIES[m].domEffects);
    expect(domAllowed).toEqual(['normal']);
  });

  it('效果等级由低到高', () => {
    expect(vocab.EFFECT_TIERS).toEqual(['overlay', 'composite', 'proxy']);
  });

  it('dt 钳制与 sleep 档一致', () => {
    expect(vocab.MAX_DT_SEC).toBeCloseTo(1 / vocab.FRAME_RATE_TIERS.sleep);
  });

  it('allOf 在编译期拒绝不完整的词表', () => {
    // @ts-expect-error 词表缺少契约成员 'proxy'，必须报错
    allOf<EffectTier>()(['overlay', 'composite']);
    // @ts-expect-error 词表含有契约之外的成员 'sleepy'，必须报错
    allOf<SafetyMode>()(['normal', 'avertGaze', 'yieldInput', 'yieldModal', 'dragged', 'quiet', 'sleepy']);
    expectTypeOf(vocab.CORE_POSES).toEqualTypeOf<readonly CorePose[]>();
  });
});
