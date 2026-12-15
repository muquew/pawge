import type { LocomotionSnapshot, MindAdapter, PageSnapshot, PetSkillMeta, SkillReadiness } from '@pawge/contracts';
import { describe, expect, it } from 'vitest';
import { entityId } from '../ids.js';
import { createSnapshot } from '../snapshot.js';
import { withSeededRandom } from './util.js';

export interface MindConformanceOptions {
  readonly create: () => MindAdapter;
  readonly snapshot?: PageSnapshot | undefined;
}

const LOCO: LocomotionSnapshot = {
  x: 300,
  y: 800,
  vx: 0,
  vy: 0,
  facing: 1,
  gaitPhase: 0,
  stance: 'grounded',
  groundDistancePx: 0,
  anchorPlatformId: null,
  scrollParentId: null,
  peekOccluderId: null,
  inTransit: false,
  offscreenDurationSec: 0,
  squashStretch: { sx: 1, sy: 1, tiltRad: 0 },
};

function skill(id: string, ready: boolean): SkillReadiness {
  const meta: PetSkillMeta = { id, nameKey: `skill.${id}.name`, maxTier: 'overlay', trigger: 'both' };
  return { meta, ready, bestTargetId: ready ? entityId('card-a') : null, score: ready ? 0.9 : 0 };
}

/** MindAdapter 一致性套件（蓝图 2.2、8.4、5.8 第一节第 4 条） */
export function describeMindConformance(name: string, opts: MindConformanceOptions): void {
  const snap = opts.snapshot ?? createSnapshot();
  const simulate = (mind: MindAdapter, seconds: number, availableSkills: ReadonlyArray<SkillReadiness>, onStep?: (r: ReturnType<MindAdapter['step']>) => void): void => {
    for (let i = 0; i < seconds * 10; i++) {
      const r = mind.step(0.1, { snapshot: snap, loco: LOCO, peers: [], localHour: 14, reducedMotion: false, availableSkills });
      onStep?.(r);
    }
  };

  describe(`MindAdapter 一致性：${name}`, () => {
    it('记忆可 JSON 往返：serialize → restore → serialize 相同', async () => {
      await withSeededRandom(11, () => {
        const a = opts.create();
        a.restoreMemory(null, 0);
        simulate(a, 60, []);
        const first = JSON.parse(JSON.stringify(a.serializeMemory(60_000))) as unknown;
        const b = opts.create();
        b.restoreMemory(first, 60_000);
        expect(JSON.parse(JSON.stringify(b.serializeMemory(60_000)))).toEqual(first);
      });
    });

    it('输出合法：打断优先级 0-3、眨眼档位、非空表情', async () => {
      await withSeededRandom(12, () => {
        const mind = opts.create();
        mind.restoreMemory(null, 0);
        simulate(mind, 120, [], (r) => {
          expect([0, 1, 2, 3]).toContain(r.interruptPriority);
          expect(['fast', 'normal', 'slow']).toContain(r.blinkMode);
          expect(r.expression).not.toBe('');
          expect(Number.isFinite(r.chainMoodScale.stiffness) && Number.isFinite(r.chainMoodScale.amplitude)).toBe(true);
        });
      });
    });

    it('只在就绪技能中挑选（任何大脑都无法突破频率与配额）', async () => {
      await withSeededRandom(13, () => {
        const mind = opts.create();
        mind.restoreMemory(null, 0);
        const avail = [skill('ready-one', true), skill('cooling', false)];
        simulate(mind, 600, avail, (r) => {
          if (r.decision?.type === 'castSkill') expect(r.decision.skillId).toBe('ready-one');
        });
        const none = opts.create();
        none.restoreMemory(null, 0);
        simulate(none, 600, [skill('cooling', false)], (r) => {
          expect(r.decision?.type).not.toBe('castSkill');
        });
      });
    });

    it('10 分钟自主生活不陷入单一行为（零死循环）', async () => {
      await withSeededRandom(14, () => {
        const mind = opts.create();
        mind.restoreMemory(null, 0);
        const kinds = new Set<string>();
        simulate(mind, 600, [], (r) => {
          if (r.decision) kinds.add(r.decision.type);
        });
        expect(kinds.size).toBeGreaterThanOrEqual(2);
      });
    });

    it('手势与彩蛋输入、重置记忆不抛错', () => {
      const mind = opts.create();
      mind.restoreMemory(null, 0);
      mind.onInteraction({ type: 'tap', x: 300, y: 760 }, LOCO);
      mind.onInteraction({ type: 'throwRelease', x: 300, y: 500, vx: 1500, vy: -200 }, LOCO);
      mind.onHostCue('demo', null);
      simulate(mind, 5, []);
      mind.resetMemory();
      simulate(mind, 5, []);
    });

    it('可选 plan()：中止后及时结算、不抛错', async () => {
      const mind = opts.create();
      if (!mind.plan) return;
      const ac = new AbortController();
      const p = mind.plan({ snapshot: snap, loco: LOCO, availableSkills: [], signal: ac.signal });
      ac.abort();
      const settled = await Promise.race([p.then(() => true, () => true), new Promise((r) => setTimeout(() => r(false), 1000))]);
      expect(settled).toBe(true);
    });
  });
}
