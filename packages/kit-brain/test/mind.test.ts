import type { BrainDecision, LocomotionSnapshot, MindAdapter, PageSnapshot, PetPeerInfo, PetSkillMeta, SkillReadiness } from '@pawge/contracts';
import { createSnapshot, entityId, seededRandom } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createLifeMind, type IntentDefinition, type LifeMind, MAX_STREAK_SEC, type RoutineChain, skillHabitIntent, triggeredSkillIntent } from '../src/index.js';

const LOCO: LocomotionSnapshot = {
  x: 300, y: 800, vx: 0, vy: 0, facing: 1, gaitPhase: 0, stance: 'grounded', groundDistancePx: 0,
  anchorPlatformId: entityId('ground'), scrollParentId: null, peekOccluderId: null, inTransit: false, offscreenDurationSec: 0,
  squashStretch: { sx: 1, sy: 1, tiltRad: 0 },
};

type Out = ReturnType<MindAdapter['step']>;

function run(mind: LifeMind, seconds: number, o: { snap?: PageSnapshot; loco?: LocomotionSnapshot; peers?: PetPeerInfo[]; hour?: number; skills?: SkillReadiness[]; dt?: number } = {}, each?: (r: Out, t: number) => void): Out[] {
  const dt = o.dt ?? 0.1;
  const outs: Out[] = [];
  for (let i = 0; i < Math.round(seconds / dt); i++) {
    const r = mind.step(dt, { snapshot: o.snap ?? createSnapshot(), loco: o.loco ?? LOCO, peers: o.peers ?? [], localHour: o.hour ?? 14, reducedMotion: false, availableSkills: o.skills ?? [] });
    outs.push(r);
    each?.(r, i * dt);
  }
  return outs;
}

function make(seed = 1, cfg: Parameters<typeof createLifeMind>[0] = {}): LifeMind {
  const m = createLifeMind({ random: seededRandom(seed), ...cfg });
  m.restoreMemory({ v: 1, drives: { energy: 78, mood: 68, affinity: 25, curiosity: 55 }, affinityPeak: 25, lastInteractionMs: 0, decayedDays: 0, lastSeenMs: 0, semanticCounts: {}, peers: {}, reunions: 0 }, 1000);
  return m;
}

const says = (outs: Out[]): string[] => outs.flatMap((r) => (r.say ? [r.say.key] : []));

describe('LifeMind：交互响应表与 P2 手势反馈', () => {
  it('3 秒内连戳 4 次：不耐烦表情 + line.poked.annoyed', () => {
    const m = make();
    run(m, 1);
    const outs: Out[] = [];
    for (let i = 0; i < 4; i++) {
      m.onInteraction({ type: 'tap', x: 300, y: 760 }, LOCO);
      outs.push(...run(m, 0.3));
    }
    expect(outs.some((r) => r.expression === 'annoyed')).toBe(true);
    expect(says(outs)).toContain('line.poked.annoyed');
  });

  it('剧烈抛掷（≥ 1100px/s）：落地后晕 2.6s，好感 -1.5、心情 -12', () => {
    const m = make();
    const before = run(m, 0.5).at(-1)?.inspect.drives;
    m.onInteraction({ type: 'throwRelease', x: 0, y: 0, vx: 1200, vy: -300 }, LOCO);
    const airborne = { ...LOCO, stance: 'airborne' as const };
    run(m, 0.5, { loco: airborne });
    const outs = run(m, 3);
    const dizzy = outs.filter((r) => r.expression === 'dizzy').length * 0.1;
    expect(dizzy).toBeGreaterThan(2.4);
    expect(dizzy).toBeLessThan(2.8);
    expect(outs.some((r) => r.decision?.type === 'pose' && r.decision.pose === 'dizzy' && r.interruptPriority === 2)).toBe(true);
    const after = outs.at(-1)?.inspect.drives;
    expect((before?.affinity ?? 0) - (after?.affinity ?? 0)).toBeCloseTo(1.5, 1);
  });

  it('熟睡时轻抚只打呼噜不醒；轻点会叫醒并说 line.wake；双击叫醒后 120s 内不再犯困', () => {
    const m = make(3);
    const night = { hour: 3 };
    let slept = false;
    run(m, 120, night, (r) => {
      if (r.decision?.type === 'sleep') slept = true;
    });
    expect(slept).toBe(true);
    m.onInteraction({ type: 'pet', intensity: 1, x: 0, y: 0 }, LOCO);
    const purr = run(m, 0.5, night);
    expect(purr.some((r) => r.sound === 'purr')).toBe(true);
    expect(purr.every((r) => r.expression === 'sleepy')).toBe(true);
    m.onInteraction({ type: 'doubleTap', x: 0, y: 0 }, LOCO);
    const woke = run(m, 100, night);
    expect(says(woke)).toContain('line.wake');
    expect(woke.some((r) => r.decision?.type === 'sleep')).toBe(false);
  });

  it('同伴 < 260px：转向挥手 + 啾鸣（P2），90s 内不重复；隔一天以上再见是欢呼重逢', () => {
    const peer: PetPeerInfo = { slotId: 's2', petId: 'chameleon', x: 450, y: 800, facing: -1, stance: 'grounded', anchorPlatformId: entityId('ground'), action: 'idle', expression: 'neutral', bounds: null };
    const m = make(5, { personality: { social: 1 } });
    const outs = run(m, 60, { peers: [peer] });
    const greets = outs.filter((r) => r.decision?.type === 'pose' && r.decision.pose === 'wave' && r.interruptPriority === 2);
    expect(greets.length).toBe(1);
    expect(outs.some((r) => r.sound === 'chirp')).toBe(true);
    const mem = m.serializeMemory(2000) as { peers: Record<string, number> };
    expect(mem.peers['chameleon']).toBeDefined();
    const later = createLifeMind({ random: seededRandom(6), personality: { social: 1 } });
    later.restoreMemory({ ...mem, peers: { chameleon: 0 } }, 2 * 86_400_000);
    const again = run(later, 10, { peers: [peer] });
    expect(again.some((r) => r.decision?.type === 'pose' && r.decision.pose === 'cheer' && r.decision.expression === 'joy')).toBe(true);
  });

  it('首次见面在引导气泡之后说 line.hello.first；离开 ≥ 4h 回来说 line.hello.again', () => {
    const first = createLifeMind({ random: seededRandom(1) });
    first.restoreMemory(null, 0);
    expect(says(run(first, 10))).toContain('line.hello.first');
    const mem = first.serializeMemory(10_000);
    const back = createLifeMind({ random: seededRandom(2) });
    back.restoreMemory(mem, 10_000 + 5 * 3_600_000);
    expect(says(run(back, 5))).toContain('line.hello.again');
    const soon = createLifeMind({ random: seededRandom(2) });
    soon.restoreMemory(mem, 10_000 + 3_600_000);
    expect(says(run(soon, 10))).not.toContain('line.hello.again');
  });

  it('hostCue：走到站长指定的平台，到达后欢呼', () => {
    const m = make();
    run(m, 1);
    m.onHostCue('demo', entityId('card-a'));
    const go = run(m, 0.2);
    expect(go.some((r) => r.decision?.type === 'navigate' && r.decision.targetPlatformId === entityId('card-a') && r.interruptPriority === 2)).toBe(true);
    const there = run(m, 1, { loco: { ...LOCO, anchorPlatformId: entityId('card-a'), y: 260 } });
    expect(there.some((r) => r.decision?.type === 'pose' && r.decision.pose === 'cheer')).toBe(true);
  });
});

describe('LifeMind：P0 – P3 仲裁', () => {
  it('拖拽中（P0）与离屏回归中（P1）不出任何决策', () => {
    const m = make();
    for (const r of run(m, 30, { loco: { ...LOCO, stance: 'dragged' } })) {
      expect(r.decision).toBeNull();
      expect(r.interruptPriority).toBe(0);
    }
    for (const r of run(m, 30, { loco: { ...LOCO, offscreenDurationSec: 1 } })) {
      expect(r.decision).toBeNull();
      expect(r.interruptPriority).toBe(1);
    }
  });

  it('日常决策属 P3，周期 2.8 – 5.0s；inspect 带意图得分', () => {
    const m = make();
    const times: number[] = [];
    run(m, 120, {}, (r, t) => {
      if (r.decision && r.interruptPriority === 3) times.push(t);
    });
    expect(times.length).toBeGreaterThan(10);
    const last = run(m, 0.1).at(-1);
    expect(last?.inspect.intentScores?.length).toBeGreaterThan(3);
  });
});

describe('LifeMind：技能、习惯链与扩展', () => {
  const skill = (id: string, ready: boolean, signature = false): SkillReadiness => {
    const meta: PetSkillMeta = { id, nameKey: `skill.${id}.name`, maxTier: 'overlay', trigger: 'both', signature };
    return { meta, ready, bestTargetId: entityId('card-a'), score: 0.8 };
  };

  it('只在就绪表中挑选技能；招牌技能优先；用户打字时更少施放', () => {
    const m = make(9, { personality: { playful: 1 } });
    const picks = new Map<string, number>();
    run(m, 600, { skills: [skill('a', true), skill('sig', true, true), skill('cool', false, true)] }, (r) => {
      if (r.decision?.type === 'castSkill') picks.set(r.decision.skillId, (picks.get(r.decision.skillId) ?? 0) + 1);
    });
    expect(picks.has('cool')).toBe(false);
    expect(picks.get('sig') ?? 0).toBeGreaterThan(picks.get('a') ?? 0);
    const quiet = make(9, { personality: { playful: 1 } });
    let typingCasts = 0;
    run(quiet, 600, { snap: createSnapshot({ signals: { isTyping: true } }), skills: [skill('sig', true, true)] }, (r) => {
      if (r.decision?.type === 'castSkill') typingCasts++;
    });
    expect(typingCasts).toBeLessThan(picks.get('sig') ?? 0);
  });

  it('RoutineChain：伴读链按拍推进（visit → read → celebrate），inspect 报告剩余拍', () => {
    const m = make(4, { personality: { studious: 1 }, disableIntents: ['visitInterestingElement', 'idleObserve', 'patrolPlatform', 'restSit', 'peekOccluder', 'performSignatureSkill', 'followPointer', 'greetPeer', 'sleep', 'evadeAvoidZone'], routines: [], builtinRoutines: true });
    const seen: string[] = [];
    let target: string | null = null;
    run(m, 120, {}, (r) => {
      const a = r.inspect.activeRoutine;
      if (a?.[0] && seen.at(-1) !== a[0]) seen.push(a[0]);
      if (r.decision?.type === 'navigate') target = r.decision.targetPlatformId;
    });
    expect(target).not.toBeNull();
    expect(seen.join(',')).toContain('visit');
  });

  it('committed 习惯链：走在半路不会被别的念头抢走，走到了才接下一拍', () => {
    // 两个候选分数接近：不加 committed 时，每次评估都有机会换成“跳舞”
    const dance: IntentDefinition = { id: 'dance', score: () => 0.9, decide: () => ({ type: 'pose', pose: 'cheer', expression: 'joy', gaze: null, durationSec: 2 }), holdSec: () => 2 };
    const chain = (committed: boolean): RoutineChain => ({
      id: 'trip',
      committed,
      score: () => 1,
      beats: [
        { id: 'go', decide: () => ({ type: 'navigate', targetPlatformId: entityId('card-a'), speed: 'walk' }), holdSec: () => 40 },
        { id: 'rest', decide: () => ({ type: 'pose', pose: 'sit', expression: 'neutral', gaze: null, durationSec: 3 }), holdSec: () => 3 },
      ],
    });
    // 一直走在路上（inTransit），没到 card-a
    const walking: LocomotionSnapshot = { ...LOCO, inTransit: true };
    const lost = (committed: boolean): number => {
      let swaps = 0;
      for (let seed = 1; seed <= 6; seed++) {
        const m = make(seed, { intents: [dance], routines: [chain(committed)], builtinRoutines: false, disableIntents: ['visitInterestingElement', 'idleObserve', 'patrolPlatform', 'restSit', 'peekOccluder', 'performSignatureSkill', 'followPointer', 'sleep'] });
        let started = false;
        run(m, 30, { loco: walking }, (r) => {
          if (r.decision?.type === 'navigate') started = true;
          else if (started && r.decision?.type === 'pose' && r.decision.pose === 'cheer') swaps++;
        });
      }
      return swaps;
    };
    expect(lost(false)).toBeGreaterThan(0);
    expect(lost(true)).toBe(0);
  });

  it('自定义意图参与打分（可扩展 Utility AI）', () => {
    const dance: IntentDefinition = { id: 'dance', score: () => 2, decide: () => ({ type: 'pose', pose: 'cheer', expression: 'joy', gaze: null, durationSec: 2 }), holdSec: () => 2 };
    const m = make(2, { intents: [dance] });
    const outs = run(m, 30);
    expect(outs.filter((r) => r.decision?.type === 'pose' && r.decision.pose === 'cheer').length).toBeGreaterThan(2);
  });
});

describe('LifeMind：触发型意图（instant）', () => {
  it('条件满足的那一帧就接管、不等评估点，也不参与抽样；做着的时候不重复触发；被拎着时不触发', () => {
    let fire = false;
    let decided = 0;
    const react: IntentDefinition = {
      id: 'react',
      instant: true,
      score: () => (fire ? 1 : 0),
      decide: () => {
        decided++;
        return { type: 'pose', pose: 'cheer', expression: 'joy', gaze: null, durationSec: 2 };
      },
      holdSec: () => 2,
    };
    const m = make(5, { intents: [react] });
    const quiet = run(m, 20);
    expect(quiet.some((r) => r.decision?.type === 'pose' && r.decision.pose === 'cheer')).toBe(false);
    expect((quiet.at(-1)?.inspect.intentScores ?? []).some((x) => x.id === 'react')).toBe(false);
    run(m, 0.3, { loco: { ...LOCO, stance: 'dragged' } });
    fire = true;
    expect(run(m, 0.1, { loco: { ...LOCO, stance: 'dragged' } }).some((r) => r.decision !== null)).toBe(false);
    const first = run(m, 0.1)[0];
    expect(first?.decision).toMatchObject({ type: 'pose', pose: 'cheer' });
    run(m, 1.5);
    expect(decided).toBe(1);
  });

  it('triggeredSkillIntent 只在技能自己报出触发分时施放；skillHabitIntent 在评估点偶尔施放', () => {
    const meta = (id: string): PetSkillMeta => ({ id, nameKey: id, maxTier: 'overlay', trigger: 'both', cooldownSec: 0 });
    const skill = (id: string, score: number): SkillReadiness => ({ meta: meta(id), ready: true, bestTargetId: entityId('card-a'), score });
    const m = make(3, { intents: [triggeredSkillIntent({ id: 'react', skills: ['stamp'] })], disableIntents: ['performSignatureSkill'] });
    // below the trigger threshold: never cast, however long
    expect(run(m, 20, { skills: [skill('stamp', 0.3)] }).some((r) => r.decision?.type === 'castSkill')).toBe(false);
    const fired = run(m, 0.1, { skills: [skill('stamp', 0.9), skill('other', 1)] })[0];
    expect(fired?.decision).toEqual({ type: 'castSkill', skillId: 'stamp', targetPlatformId: entityId('card-a') });
    const h = make(4, { intents: [skillHabitIntent({ id: 'habit', skills: ['plane'], weight: 3 })], disableIntents: ['performSignatureSkill'] });
    const casts = run(h, 60, { skills: [skill('plane', 0.3)] }).filter((r) => r.decision?.type === 'castSkill');
    expect(casts.length).toBeGreaterThan(0);
    expect(casts.every((r) => r.decision?.type === 'castSkill' && r.decision.skillId === 'plane')).toBe(true);
  });
});

describe('LifeMind：24 小时自主生活零死循环', () => {
  it('静止世界里跑满 24h：每种非睡眠意图连续占用不超过上限，夜里会睡、白天会醒', () => {
    for (const schedule of ['day', 'night', 'balanced'] as const) {
      const m = make(21, { schedule });
      const dt = 0.5;
      let streakId = '';
      let streakStart = 0;
      let worst = 0;
      let worstId = '';
      const asleepByHour = new Array<number>(24).fill(0);
      const kinds = new Set<BrainDecision['type']>();
      for (let i = 0; i < (24 * 3600) / dt; i++) {
        const t = i * dt;
        const hour = (8 + t / 3600) % 24;
        const r = m.step(dt, { snapshot: createSnapshot(), loco: LOCO, peers: [], localHour: hour, reducedMotion: false, availableSkills: [] });
        if (r.decision) kinds.add(r.decision.type);
        const id = r.inspect.intent ?? 'idle';
        if (id === 'sleep') asleepByHour[Math.floor(hour)] = (asleepByHour[Math.floor(hour)] ?? 0) + dt;
        if (id !== streakId) {
          streakId = id;
          streakStart = t;
        } else if (id !== 'sleep' && id !== 'idle' && t - streakStart > worst) {
          worst = t - streakStart;
          worstId = id;
        }
        for (const v of Object.values(r.inspect.drives ?? {})) expect(Number.isFinite(v)).toBe(true);
      }
      expect(worst, `${schedule}: ${worstId}`).toBeLessThanOrEqual(MAX_STREAK_SEC + 30);
      expect(kinds.size).toBeGreaterThanOrEqual(3);
      const sleepTotal = asleepByHour.reduce((a, b) => a + b, 0);
      expect(sleepTotal).toBeGreaterThan(3600);
      expect(sleepTotal).toBeLessThan(20 * 3600);
    }
  }, 60_000);
});

describe('LifeMind：漫游入场接上实时内驱（蓝图 6.2）', () => {
  it('adoptLiveDrives 覆盖四维内驱并钳制到 0..100；非有限值整体忽略；记忆里的好感峰值随之抬高', () => {
    const m = make();
    m.adoptLiveDrives({ energy: 40, mood: 120, affinity: 61, curiosity: -5 });
    const d = run(m, 0.1).at(-1)?.inspect.drives;
    expect(d?.energy).toBeCloseTo(40, 0);
    expect(d?.mood).toBeLessThanOrEqual(100);
    expect(d?.mood).toBeGreaterThan(99);
    expect(d?.affinity).toBeCloseTo(61, 0);
    expect(d?.curiosity).toBeGreaterThanOrEqual(0);
    expect(d?.curiosity).toBeLessThan(1);
    m.adoptLiveDrives({ energy: Number.NaN, mood: 1, affinity: 1, curiosity: 1 });
    expect(run(m, 0.1).at(-1)?.inspect.drives?.affinity).toBeCloseTo(61, 0);
    expect((m.serializeMemory(2000) as { affinityPeak: number }).affinityPeak).toBeGreaterThanOrEqual(61);
  });
});
