import type { BrainDecision } from '@pawge/contracts';
import { drowsiness, HABIT_SCORE, type ActivityKind, type IntentContext } from './intents.js';

/** 习惯链的一拍：产出一个决策，保持 holdSec 秒（导航到达即提前结束）后进入下一拍 */
export interface RoutineBeat {
  readonly id: string;
  decide(ctx: IntentContext, chain: RoutineRun): BrainDecision | null;
  holdSec(ctx: IntentContext, chain: RoutineRun): number;
}

/** 多拍连贯习惯链（蓝图 8.4 第 4 条 RoutineChain）：作为 P3 候选与意图一起打分 */
export interface RoutineChain {
  readonly id: string;
  score(ctx: IntentContext): number;
  readonly beats: ReadonlyArray<RoutineBeat>;
  /**
   * 一旦开始就做完：不在每次思考时被别的念头抢走（例如睡前找卡片，走到一半不该改主意去别处看看）。
   * 互动、社交反馈与触发型意图照样能打断它
   */
  readonly committed?: boolean | undefined;
  /** 活动类别与冷却，同 IntentDefinition.kind / cooldownSec */
  readonly kind?: ActivityKind | undefined;
  readonly cooldownSec?: number | undefined;
}

/** 一次正在执行的习惯链；beats 之间可通过 memo 传递目标 */
export interface RoutineRun {
  readonly chain: RoutineChain;
  index: number;
  readonly memo: Map<string, unknown>;
}

const visit: RoutineBeat = {
  id: 'visit',
  decide: (ctx, run) => {
    const target = ctx.pickInterestingPlatform();
    if (!target) return null;
    run.memo.set('target', target.id);
    return { type: 'navigate', targetPlatformId: target.id, speed: 'walk', expression: 'curious' };
  },
  holdSec: () => 25,
};

/** 坐着、读着、趴着的 */
const SEATED: ReadonlySet<string> = new Set(['sit', 'read', 'lie']);
/** 姿势多摆这么久（秒），接得上下一拍；坐着的多留一点，链子到头了、下一个念头还没起，不先站起来又坐下 */
const OVERLAP_SEC = 0.5;
const SEATED_OVERLAP_SEC = 2;
/** 摆出一个姿势待上一阵（秒，min – max 之间随机）：抽到多久就待多久 */
export function poseBeat(id: string, pose: string, expression: string, min: number, max: number): RoutineBeat {
  return {
    id,
    decide: (ctx, run) => {
      const sec = min + ctx.random() * (max - min);
      run.memo.set(id, sec);
      return { type: 'pose', pose, expression, gaze: null, durationSec: sec + (SEATED.has(pose) ? SEATED_OVERLAP_SEC : OVERLAP_SEC) };
    },
    holdSec: (_ctx, run) => (run.memo.get(id) as number | undefined) ?? max,
  };
}

/** 内置习惯链 */
export const BUILTIN_ROUTINES: ReadonlyArray<RoutineChain> = [
  {
    // 伴读：走到一段文字或标题旁 → 读一会儿 → 有就绪技能就顺手施放 → 伸懒腰
    id: 'readingSession',
    kind: 'move',
    cooldownSec: 60,
    score: (ctx) => (ctx.drives.energy > 30 ? 0.05 + ctx.personality.studious * 0.4 : 0) * Math.min(1, ctx.schedule),
    beats: [
      visit,
      poseBeat('read', 'read', 'focused', 10, 16),
      {
        id: 'celebrate',
        decide: (ctx) => {
          const s = ctx.availableSkills.find((r) => r.ready && r.score >= HABIT_SCORE && r.meta.trigger !== 'user' && r.meta.signature === true);
          return s ? { type: 'castSkill', skillId: s.meta.id, targetPlatformId: s.bestTargetId } : { type: 'pose', pose: 'stretch', expression: 'happy', gaze: null, durationSec: 1.6 };
        },
        holdSec: () => 4,
      },
    ],
  },
  {
    // 歇脚：伸懒腰 → 坐下 → 接着坐着东张西望。刚醒的已经伸过了，不接着再伸一回；不困的伸懒腰不闭眼
    id: 'stretchBreak',
    kind: 'rest',
    cooldownSec: 420,
    score: (ctx) => (ctx.wakeProtected ? 0 : 0.03 + (1 - ctx.drives.energy / 100) * 0.25),
    beats: [
      { id: 'stretch', decide: (ctx) => ({ type: 'pose', pose: 'stretch', expression: ctx.drives.energy < 50 ? 'sleepy' : 'neutral', gaze: null, durationSec: 2.1 }), holdSec: () => 1.8 },
      poseBeat('sit', 'sit', 'neutral', 14, 22),
      poseBeat('look', 'sit', 'curious', 5, 8),
    ],
  },
  {
    // 入睡：打哈欠伸懒腰 → 趴下 → 睡着
    id: 'bedtime',
    kind: 'rest',
    committed: true,
    score: (ctx) => drowsiness(ctx) * 0.8,
    beats: [
      { id: 'yawn', decide: () => ({ type: 'pose', pose: 'stretch', expression: 'sleepy', gaze: null, durationSec: 2.3 }), holdSec: () => 2 },
      // 比这一步多摆一会儿：睡着的那一刻接得上，不闪一下睁着眼
      { id: 'lie', decide: () => ({ type: 'pose', pose: 'lie', expression: 'sleepy', gaze: null, durationSec: 5 }), holdSec: () => 4 },
      { id: 'sleep', decide: () => ({ type: 'sleep' }), holdSec: () => 60 },
    ],
  },
];
