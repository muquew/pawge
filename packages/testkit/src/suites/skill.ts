import type { EffectTier, PageSnapshot, SkillDefinition } from '@pawge/contracts';
import { EFFECT_TIERS, INTERACTION_VERBS } from '@pawge/vocab';
import { describe, expect, it } from 'vitest';
import { createFakeSkillContext } from '../fake-skill-context.js';
import { createFakeWorld } from '../fake-world.js';
import { createSnapshot } from '../snapshot.js';
import { seededRandom } from './util.js';

export interface SkillConformanceOptions {
  readonly create: () => SkillDefinition;
  readonly snapshot?: PageSnapshot | undefined;
  /** 一次完整施放允许的最长模拟时间（秒），默认 30 */
  readonly maxDurationSec?: number | undefined;
}

const STEP = 1 / 30;

/** SkillDefinition 一致性套件（蓝图 2.2、5.2、5.6、5.8） */
export function describeSkillConformance(name: string, opts: SkillConformanceOptions): void {
  const snap = opts.snapshot ?? createSnapshot();
  const maxSec = opts.maxDurationSec ?? 30;

  describe(`SkillDefinition 一致性：${name}`, () => {
    it('元数据合规：动词与等级在引擎词表内，触发方式合法', () => {
      const s = opts.create();
      expect(EFFECT_TIERS).toContain(s.meta.maxTier);
      for (const v of s.verbs) expect(INTERACTION_VERBS).toContain(v);
      expect(['auto', 'user', 'both']).toContain(s.meta.trigger);
      expect(s.meta.nameKey).not.toBe('');
    });

    it('适配度打分在 [0, 1]，目标来自快照', () => {
      const s = opts.create();
      const fw = createFakeWorld({ snapshot: snap });
      const r = s.scoreSuitability(snap, createFakeSkillContext(fw).ctx.locomotion.getState());
      expect(r.score).toBeGreaterThanOrEqual(0);
      expect(r.score).toBeLessThanOrEqual(1);
      if (r.targetId !== null) expect(snap.platforms.map((p) => p.id)).toContain(r.targetId);
    });

    for (const tier of EFFECT_TIERS) {
      it(`allowedTier = ${tier}：完整施放结束后零残留（租约、道具层）`, async () => {
        const s = opts.create();
        const fw = createFakeWorld({ snapshot: snap });
        const target = s.scoreSuitability(snap, createFakeSkillContext(fw).ctx.locomotion.getState()).targetId;
        const fc = createFakeSkillContext(fw, { allowedTier: tier, targetPlatformId: target });
        const st = { done: false };
        const p = s.execute(fc.ctx).finally(() => {
          st.done = true;
        });
        for (let t = 0; t < maxSec && !st.done; t += STEP) await fc.pump(STEP);
        expect(st.done, `技能在 ${String(maxSec)}s 内未结束`).toBe(true);
        await p;
        expect(fw.sandbox.activeLeaseCount).toBe(0);
        expect(fc.liveLayers.size).toBe(0);
        if (tier === 'overlay') expect(fw.sandbox.leases.length, 'overlay 等级不得签发任何 DOM 租约').toBe(0);
        if (tier === 'composite') expect(fw.sandbox.leases.filter((l) => l.kind !== 'composite').length, 'composite 等级不得签发代理体租约').toBe(0);
      });
    }

    it('任意时刻中止都确定性退栈：0.2s 内结算且零残留', async () => {
      // 固定刻度 + 种子随机的毫秒级时刻（实施计划 P2.2：任意毫秒中止）
      const rnd = seededRandom(0x5eed);
      const randomTimes = Array.from({ length: 12 }, () => Math.round(rnd() * 6000) / 1000);
      for (const abortAt of [0, 0.001, 0.05, 0.3, 0.8, 1.5, 3, 6, ...randomTimes]) {
        for (const tier of ['proxy', 'composite'] as EffectTier[]) {
          const s = opts.create();
          const fw = createFakeWorld({ snapshot: snap });
          const target = s.scoreSuitability(snap, createFakeSkillContext(fw).ctx.locomotion.getState()).targetId;
          const fc = createFakeSkillContext(fw, { allowedTier: tier, targetPlatformId: target, origin: 'user' });
          const st = { done: false };
          const p = s.execute(fc.ctx).then(
            () => undefined,
            () => undefined,
          ).finally(() => {
            st.done = true;
          });
          for (let t = 0; t < abortAt && !st.done; t += STEP) await fc.pump(STEP);
          fc.controller.abort();
          for (let t = 0; t < 0.2 && !st.done; t += STEP) await fc.pump(STEP);
          expect(st.done, `在 ${String(abortAt)}s 中止后未结算`).toBe(true);
          await p;
          expect(fw.sandbox.activeLeaseCount, `在 ${String(abortAt)}s 中止后残留租约`).toBe(0);
          expect(fc.liveLayers.size, `在 ${String(abortAt)}s 中止后残留道具层`).toBe(0);
        }
      }
    });
  });
}
