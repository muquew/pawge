import type { EntityId, InteractionVerb, PetSkillMeta, SkillDefinition, SkillExecutionContext } from '@pawge/contracts';
import { createFakeLocomotion, createFakePuppet, createFakeWorld, entityId, type FakeWorld, type FakeWorldOptions } from '@pawge/testkit';
import { SkillRunner, type CastOutcome, type CastRequest, type SkillLifecycle } from '../src/index.js';

export const DT: number = 1 / 30;

export interface TestSkillOptions {
  readonly meta?: Partial<PetSkillMeta>;
  readonly verbs?: ReadonlyArray<InteractionVerb>;
  readonly target?: string | null;
  readonly score?: number;
  readonly durationSec?: number;
  readonly execute?: (ctx: SkillExecutionContext) => Promise<void>;
  readonly canTarget?: SkillDefinition['canTarget'];
  readonly leavesTarget?: boolean;
  readonly answersEvent?: boolean;
}

/** 标准测试技能：开会话 → 合成层租约 → 道具层 + 印记 → 等 durationSec → 收尾；全程尊重 signal */
export function testSkill(id: string, o: TestSkillOptions = {}): SkillDefinition & { readonly seenTiers: string[] } {
  const seenTiers: string[] = [];
  const target = o.target === undefined ? 'card-a' : o.target;
  return {
    seenTiers,
    meta: { id, nameKey: `skill.${id}`, maxTier: 'composite', trigger: 'both', cooldownSec: 0, ...o.meta },
    verbs: o.verbs ?? ['press'],
    scoreSuitability: () => ({ targetId: target === null ? null : entityId(target), score: o.score ?? 0.7 }),
    ...(o.canTarget ? { canTarget: o.canTarget } : {}),
    ...(o.leavesTarget === undefined ? {} : { leavesTarget: o.leavesTarget }),
    ...(o.answersEvent === undefined ? {} : { answersEvent: o.answersEvent }),
    execute:
      o.execute ??
      (async (ctx) => {
        seenTiers.push(ctx.allowedTier);
        ctx.setStage('approach');
        ctx.setPoseAndExpr('crouch', 'happy');
        const off = ctx.registerRenderLayer({ renderForegroundProps: () => null, hitTestProp: () => true });
        if (ctx.targetPlatformId !== null) ctx.spawnDecal({ platformId: ctx.targetPlatformId, ttlSec: 2, render: () => undefined });
        let session = null as ReturnType<typeof ctx.world.domSandbox.openSession> | null;
        try {
          if (ctx.allowedTier !== 'overlay' && ctx.targetPlatformId !== null) {
            session = ctx.world.domSandbox.openSession({ origin: ctx.origin, signal: ctx.signal });
            if (session.ok) session.session.composite(ctx.targetPlatformId, { maxDurationMs: 5000 });
          }
          ctx.setStage('sustain');
          await ctx.waitSeconds(o.durationSec ?? 1);
          if (ctx.signal.aborted) return;
          ctx.setStage('resolve');
        } finally {
          if (session?.ok) session.session.close();
          off();
        }
      }),
  };
}

export interface Rig {
  readonly fw: FakeWorld;
  readonly runner: SkillRunner;
  readonly loco: ReturnType<typeof createFakeLocomotion>;
  readonly puppet: ReturnType<typeof createFakePuppet>;
  readonly events: Array<readonly [string, SkillLifecycle]>;
  cast(req: CastRequest): CastOutcome;
  ready(id: string): boolean;
  /** 推进模拟时间并清空微任务 */
  run(sec: number): Promise<void>;
}

export async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 6; i++) await Promise.resolve();
}

export function rig(skills: ReadonlyArray<SkillDefinition>, opts: FakeWorldOptions & { readonly firstAutoSec?: number } = {}): Rig {
  const fw = createFakeWorld(opts);
  const loco = createFakeLocomotion(fw);
  const puppet = createFakePuppet();
  const events: Array<readonly [string, SkillLifecycle]> = [];
  // 默认不等“刚上场”那几秒：大多数用例从第一帧就要测自主施放
  const runner = new SkillRunner({ skills, locomotion: loco, puppet: () => puppet, onLifecycle: (id, s) => events.push([id, s] as const), now: () => fw.nowMs(), firstAutoSec: opts.firstAutoSec ?? 0 });
  return {
    fw,
    runner,
    loco,
    puppet,
    events,
    cast: (req) => runner.cast(req, fw.world, fw.snapshot, loco.getState()),
    ready: (id) => runner.readiness(fw.world, fw.snapshot, loco.getState()).find((r) => r.meta.id === id)?.ready === true,
    async run(sec) {
      for (let t = 0; t < sec - 1e-9; t += DT) {
        fw.advance(DT);
        runner.step(DT, fw.world, fw.snapshot, loco.getState());
        await flushMicrotasks();
      }
    },
  };
}

export const id = (s: string): EntityId => entityId(s);
