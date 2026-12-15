import type { BrainDecision, EntityId, LocomotionSnapshot, MindAdapter, PageSnapshot, SkillReadiness, StageInteractionEvent } from '@pawge/contracts';

/** 灰盒记忆：只含脱敏数值（蓝图 11.3） */
interface BoxMemory {
  readonly v: 1;
  readonly interactions: number;
  readonly thrown: number;
  readonly lastSeenMs: number;
}

type StepCtx = Parameters<MindAdapter['step']>[1];
type StepOut = ReturnType<MindAdapter['step']>;

const IDLE_POSES = ['idle', 'sit', 'look', 'stretch', 'wave'] as const;

function isMemory(v: unknown): v is BoxMemory {
  if (typeof v !== 'object' || v === null) return false;
  const o = v as Record<string, unknown>;
  return o['v'] === 1 && typeof o['interactions'] === 'number' && typeof o['thrown'] === 'number' && typeof o['lastSeenMs'] === 'number';
}

function pick<T>(items: ReadonlyArray<T>): T | undefined {
  return items[Math.floor(Math.random() * items.length)];
}

/**
 * 灰盒大脑（蓝图 2.5.1）：无个性的随机决策，只为验证 Mind 插拔点。
 * 每隔 2–6 秒做一次决定；技能只在就绪表里挑；被打扰后短暂表现惊讶或晕眩。
 */
export class BoxMind implements MindAdapter {
  #memory: BoxMemory = { v: 1, interactions: 0, thrown: 0, lastSeenMs: 0 };
  #timer = 1;
  #moodTimer = 0;
  #moodExpr = 'neutral';
  #pending: BrainDecision | null = null;
  #lastIntent = 'settle';

  restoreMemory(data: unknown, nowMs: number): void {
    this.#memory = isMemory(data) ? { ...data, lastSeenMs: nowMs } : { v: 1, interactions: 0, thrown: 0, lastSeenMs: nowMs };
  }

  serializeMemory(nowMs: number): unknown {
    return { ...this.#memory, lastSeenMs: Math.round(nowMs) } satisfies BoxMemory;
  }

  resetMemory(): void {
    this.#memory = { v: 1, interactions: 0, thrown: 0, lastSeenMs: this.#memory.lastSeenMs };
    this.#timer = 1;
    this.#pending = null;
  }

  onInteraction(event: StageInteractionEvent, _loco: LocomotionSnapshot): void {
    this.#memory = { ...this.#memory, interactions: this.#memory.interactions + 1 };
    switch (event.type) {
      case 'throwRelease':
        this.#memory = { ...this.#memory, thrown: this.#memory.thrown + 1 };
        this.#setMood(Math.hypot(event.vx, event.vy) > 1200 ? 'dizzy' : 'surprised', 2);
        break;
      case 'tap':
      case 'doubleTap':
        this.#setMood('surprised', 1);
        break;
      case 'pet':
        this.#setMood('happy', 2);
        break;
      case 'grabStart':
        this.#setMood('surprised', 1.5);
        break;
      default:
        break;
    }
    this.#timer = Math.max(this.#timer, 1.5);
  }

  onHostCue(_cue: string, platformId: EntityId | null): void {
    this.#pending = platformId === null ? { type: 'pose', pose: 'wave', expression: 'happy', gaze: null, durationSec: 2 } : { type: 'navigate', targetPlatformId: platformId, speed: 'walk', expression: 'curious' };
    this.#timer = 0;
  }

  step(dt: number, ctx: StepCtx): StepOut {
    this.#moodTimer = Math.max(0, this.#moodTimer - dt);
    if (this.#moodTimer === 0) this.#moodExpr = 'neutral';
    this.#timer -= dt;
    let decision: BrainDecision | null = null;
    // P 级别（G15）：hostCue 属 P2，日常随机决策属 P3
    let interruptPriority: 0 | 1 | 2 | 3 = 3;
    if (this.#pending) {
      decision = this.#pending;
      this.#pending = null;
      interruptPriority = 2;
      this.#timer = 3;
    } else if (this.#timer <= 0) {
      decision = this.#decide(ctx);
      this.#timer = 2 + Math.random() * 4;
      interruptPriority = 3;
    }
    if (decision) this.#lastIntent = decision.type;
    const expression = this.#moodExpr;
    return {
      decision,
      interruptPriority,
      expression,
      blinkMode: expression === 'sleepy' ? 'slow' : expression === 'surprised' ? 'fast' : 'normal',
      chainMoodScale: { stiffness: 1, amplitude: ctx.reducedMotion ? 0.3 : 1 },
      inspect: {
        action: this.#lastIntent,
        expression,
        intent: this.#lastIntent,
        drives: { energy: 50, mood: 50, affinity: Math.min(100, this.#memory.interactions), curiosity: 50 },
      },
    };
  }

  #setMood(expr: string, sec: number): void {
    this.#moodExpr = expr;
    this.#moodTimer = sec;
  }

  #decide(ctx: StepCtx): BrainDecision {
    const ready = ctx.availableSkills.filter((s: SkillReadiness) => s.ready);
    const roll = Math.random();
    const best = ready.reduce<SkillReadiness | null>((a, s) => (a === null || s.score > a.score ? s : a), null);
    if (best && roll < 0.25) return { type: 'castSkill', skillId: best.meta.id, targetPlatformId: best.bestTargetId };
    const target = this.#pickPlatform(ctx.snapshot, ctx.loco);
    if (roll < 0.45 && target !== null) return { type: 'navigate', targetPlatformId: target, speed: Math.random() < 0.3 ? 'run' : 'walk' };
    if (roll < 0.7) return { type: 'wanderPlatform', offsetRatio: Math.random(), speed: 'walk' };
    if (roll < 0.78 && !ctx.reducedMotion) {
      const occ = pick(ctx.snapshot.occluders.filter((o) => !o.alwaysFront));
      if (occ) return { type: 'peek', occluderId: occ.id, durationSec: 3 };
    }
    if (roll < 0.82 && (ctx.localHour >= 23 || ctx.localHour < 6)) return { type: 'sleep' };
    return { type: 'pose', pose: pick(IDLE_POSES) ?? 'idle', expression: 'neutral', gaze: null, durationSec: 2 + Math.random() * 2 };
  }

  #pickPlatform(snapshot: PageSnapshot, loco: LocomotionSnapshot): EntityId | null {
    const options = snapshot.platforms.filter((p) => p.perch !== 'never' && p.id !== loco.anchorPlatformId && p.walkableSegments.length > 0);
    return pick(options)?.id ?? null;
  }
}
