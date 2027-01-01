import type { BrainDecision, LocomotionSnapshot, MindAdapter, PageSnapshot, PetPeerInfo, PetSkillMeta, SkillReadiness } from '@pawge/contracts';
import { createSnapshot, defaultPlatforms, entityId, platform, seededRandom } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { BUILTIN_INTENTS, createLifeMind, DEFAULT_PAUSE_SEC, FOLLOW_AFTER_SEC, FOLLOW_NEW_PAGE_SEC, FOLLOW_SPREAD_SEC, GREET_COOLDOWN_SEC, HABIT_SCORE, type IntentContext, type IntentDefinition, type LifeMind, PEEK_UP_POSE, MAX_STREAK_SEC, OWN_AWAKE_SEC, OWN_SLEEP_SEC, type RoutineChain, skillHabitIntent, TOLD_SLEEP_SEC, triggeredSkillIntent } from '../src/index.js';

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
    // 闭着眼笑一笑，不睁眼；手离开就接着睡
    expect(purr.every((r) => r.reacting === true && r.expression === 'love' && r.decision === null)).toBe(true);
    expect(run(m, 2, night).at(-1)?.expression).toBe('sleepy');
    m.onInteraction({ type: 'doubleTap', x: 0, y: 0 }, LOCO);
    const woke = run(m, 100, night);
    expect(says(woke)).toContain('line.wake');
    expect(woke.some((r) => r.decision?.type === 'sleep')).toBe(false);
  });

  it('睡着时页面换了地址（有的网站滚一滚就改一次）：接着睡，不起来看', () => {
    const m = make(3);
    const night = { hour: 3 };
    run(m, 5, night);
    m.sleep();
    for (let k = 1; k <= 20; k++) {
      const outs = run(m, 1, { ...night, snap: { ...createSnapshot(), routeEpoch: k } });
      expect(outs.every((r) => r.decision === null && r.inspect.action === 'sleep'), `第 ${String(k)} 次`).toBe(true);
    }
    // 醒着就会好奇地看一眼
    m.wake();
    const awake = Array.from({ length: 20 }, (_, k) => run(m, 1, { hour: 14, snap: { ...createSnapshot(), routeEpoch: 100 + k } })).flat();
    expect(awake.some((r) => r.decision?.type === 'pose' && r.decision.pose === 'look')).toBe(true);
  });

  it('大白天精神正好时被叫去睡：真的睡着，睡够一小觉才醒；中途点它一下就醒', () => {
    const m = make(3);
    const noon = { hour: 12 };
    run(m, 5, noon);
    m.sleep();
    const nap = run(m, 60, noon);
    expect(nap.every((r) => r.inspect.action === 'sleep' && r.decision === null)).toBe(true);
    m.onInteraction({ type: 'doubleTap', x: 0, y: 0 }, LOCO);
    expect(run(m, 0.5, noon).at(-1)?.inspect.action).not.toBe('sleep');
    m.sleep();
    expect(run(m, TOLD_SLEEP_SEC + 5, noon).at(-1)?.inspect.action).not.toBe('sleep');
  });

  it('早晚犯困的钟点（精神却是满的）：睡就踏实睡一阵，醒了也安稳待一阵，不几秒钟睡着又醒一回', () => {
    let naps = 0;
    for (const schedule of ['day', 'balanced'] as const) {
      for (const hour of [0, 6, 7.25, 7.5, 8.25, 19, 20, 21, 21.75, 22.5, 23.5]) {
        const m = make(5, { schedule });
        m.adoptLiveDrives({ energy: 100, mood: 68, affinity: 25, curiosity: 55 });
        let asleep = false;
        let since = 0;
        let woke = false;
        run(m, 1800, { hour, dt: 0.25 }, (r, t) => {
          const now = r.inspect.action === 'sleep';
          if (now === asleep) return;
          const at = `${schedule} ${String(hour)}h, ${String(Math.round(t))}s`;
          if (!now) expect(t - since, `${at}: slept`).toBeGreaterThanOrEqual(OWN_SLEEP_SEC - 1);
          else if (woke) expect(t - since, `${at}: awake`).toBeGreaterThanOrEqual(OWN_AWAKE_SEC - 1);
          if (now) naps++;
          else woke = true;
          asleep = now;
          since = t;
        });
      }
    }
    // it does nap at those hours
    expect(naps).toBeGreaterThan(5);
  });

  it('被点名演技能时 wake()：立刻醒，不伸懒腰、不说起床的话（技能马上要用身子和嘴）', () => {
    const m = make(3);
    const night = { hour: 3 };
    let slept = false;
    run(m, 120, night, (r) => {
      if (r.decision?.type === 'sleep') slept = true;
    });
    expect(slept).toBe(true);
    m.wake();
    const after = run(m, 0.5, night);
    expect(after[0]?.inspect.action).not.toBe('sleep');
    expect(after[0]?.expression).not.toBe('sleepy');
    expect(after.some((r) => r.decision?.type === 'pose' && r.decision.pose === 'stretch')).toBe(false);
    expect(says(after)).not.toContain('line.wake');
  });

  it('夜里被叫醒（菜单“醒醒”、“过来”）：wake(true) 之后至少一分半钟不自己躺回去；只是被点名演技能的不管', () => {
    const night = { hour: 3 };
    for (const stay of [true, false]) {
      const m = make(3);
      m.sleep();
      run(m, 5, night);
      m.wake(stay);
      expect(run(m, 90, night).some((r) => r.decision?.type === 'sleep'), `stay ${String(stay)}`).toBe(!stay);
    }
  });

  it('同伴 < 260px：转向挥手 + 啾鸣（P2），不接着重复；隔一天以上再见是欢呼重逢', () => {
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

  it('头一回碰面，再内向也打一次招呼；对方正挥着手就不跟着一起挥', () => {
    const peer: PetPeerInfo = { slotId: 's2', petId: 'chameleon', x: 450, y: 800, facing: -1, stance: 'grounded', anchorPlatformId: entityId('ground'), action: 'idle', expression: 'neutral', bounds: null };
    const greets = (seed: number, p: PetPeerInfo): number =>
      run(make(seed, { personality: { social: 0 }, disableIntents: ['greetPeer'] }), 60, { peers: [p] }).filter((r) => r.inspect.intent === 'greetPeer' && r.decision?.type === 'pose').length;
    for (let seed = 1; seed <= 8; seed++) {
      expect(greets(seed, peer), `seed ${String(seed)}`).toBe(1);
      expect(greets(seed, { ...peer, action: 'wave' }), `seed ${String(seed)}`).toBe(0);
    }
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

  it('日常决策属 P3，隔 12 – 20s 才想一次；inspect 带意图得分', () => {
    const m = make();
    const times: number[] = [];
    run(m, 240, {}, (r, t) => {
      if (r.decision && r.interruptPriority === 3) times.push(t);
    });
    expect(times.length).toBeGreaterThan(8);
    expect(times.length).toBeLessThanOrEqual(32);
    const last = run(m, 0.1).at(-1);
    expect(last?.inspect.intentScores?.length).toBeGreaterThan(2);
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

  it('自己起意演招牌把戏（伴读链的收尾、一时兴起）：得分低过 HABIT_SCORE 的不演，那是“你点名才演得成”', () => {
    const meta = { id: 'sign', nameKey: 'skill.sign', cooldownSec: 20, maxTier: 'overlay', trigger: 'both', signature: true, userTargeting: false } satisfies PetSkillMeta;
    const cast = (score: number): number => {
      let n = 0;
      for (let seed = 1; seed <= 4; seed++) {
        const m = make(seed, { personality: { studious: 1, playful: 1 } });
        n += run(m, 400, { skills: [{ meta, ready: true, bestTargetId: entityId('card-a'), score }] }).filter((r) => r.decision?.type === 'castSkill').length;
      }
      return n;
    };
    expect(cast(HABIT_SCORE)).toBeGreaterThan(0);
    expect(cast(HABIT_SCORE / 2)).toBe(0);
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

  it('走在路上不改主意：去某处的那一拍走到（或走不过去）之前不被别的念头抢走；committed 习惯链原地那一拍也不被抢', () => {
    // 两个候选分数接近：以前每次评估都有机会半路换成“跳舞”，宠物走到一半掉头
    const dance: IntentDefinition = { id: 'dance', score: () => 0.9, decide: () => ({ type: 'pose', pose: 'cheer', expression: 'joy', gaze: null, durationSec: 2 }), holdSec: () => 2 };
    const chain = (committed: boolean, first: RoutineChain['beats'][number]): RoutineChain => ({
      id: 'trip',
      committed,
      score: () => 1,
      beats: [first, { id: 'rest', decide: () => ({ type: 'pose', pose: 'sit', expression: 'neutral', gaze: null, durationSec: 3 }), holdSec: () => 3 }],
    });
    const go = { id: 'go', decide: () => ({ type: 'navigate', targetPlatformId: entityId('card-a'), speed: 'walk' }) as const, holdSec: () => 40 };
    const ponder = { id: 'ponder', decide: () => ({ type: 'pose', pose: 'look', expression: 'curious', gaze: null, durationSec: 40 }) as const, holdSec: () => 40 };
    // 一直走在路上（inTransit），没到 card-a
    const walking: LocomotionSnapshot = { ...LOCO, inTransit: true };
    const lost = (c: RoutineChain, first: string): number => {
      let swaps = 0;
      for (let seed = 1; seed <= 6; seed++) {
        const m = make(seed, { intents: [dance], routines: [c], builtinRoutines: false, disableIntents: ['visitInterestingElement', 'idleObserve', 'patrolPlatform', 'restSit', 'peekOccluder', 'performSignatureSkill', 'followPointer', 'sleep'] });
        let started = false;
        run(m, 30, { loco: walking }, (r) => {
          if (r.inspect.action === first) started = true;
          else if (started && r.decision?.type === 'pose' && r.decision.pose === 'cheer') swaps++;
        });
      }
      return swaps;
    };
    expect(lost(chain(false, go), 'go')).toBe(0);
    expect(lost(chain(false, ponder), 'ponder')).toBeGreaterThan(0);
    expect(lost(chain(true, ponder), 'ponder')).toBe(0);
  });

  it('活动配比：一直在走，歇着的意图分数被抬上来、走动的被压下去；窄屏上走动配比更低', () => {
    const walk: IntentDefinition = { id: 'walk', kind: 'move', score: () => 0.6, decide: () => ({ type: 'wanderPlatform', offsetRatio: 0.5, speed: 'walk' }), holdSec: () => 3 };
    const sit: IntentDefinition = { id: 'sit', kind: 'rest', score: () => 0.35, decide: () => ({ type: 'pose', pose: 'sit', expression: 'neutral', gaze: null, durationSec: 3 }), holdSec: () => 3 };
    const only = { intents: [walk, sit], builtinRoutines: false, disableIntents: ['visitInterestingElement', 'idleObserve', 'patrolPlatform', 'restSit', 'peekOccluder', 'performSignatureSkill', 'followPointer', 'sleep', 'greetPeer', 'evadeAvoidZone'] as const };
    const scores = (o: Parameters<typeof run>[2]): Record<string, number> => {
      const m = make(3, { ...only, disableIntents: [...only.disableIntents], pauseSec: [0, 0], balance: { rest: 0.55, move: 0.3 } });
      const outs = run(m, 240, o);
      const last = outs.findLast((r) => (r.inspect.intentScores?.length ?? 0) > 0);
      return Object.fromEntries((last?.inspect.intentScores ?? []).map((x) => [x.id, x.score]));
    };
    // 一直在走（运动层报着速度）：走了四分钟，坐下来的分数反超
    const moving = scores({ loco: { ...LOCO, vx: 60 } });
    expect(moving['sit'] ?? 0).toBeGreaterThan(moving['walk'] ?? 0);
    // 一直站着不动：走一走的分数更高
    const still = scores({});
    expect(still['walk'] ?? 0).toBeGreaterThan(still['sit'] ?? 0);
    // 窄屏同样一直在走：走动被压得更低
    const narrow = scores({ loco: { ...LOCO, vx: 60 }, snap: createSnapshot({ viewport: { width: 400, height: 800 } }) });
    expect(narrow['walk'] ?? 0).toBeLessThan(moving['walk'] ?? 0);
  });

  it('冷却：意图开始一次之后 cooldownSec 内不再被选', () => {
    let n = 0;
    const wave: IntentDefinition = { id: 'waveOnce', kind: 'social', cooldownSec: 60, score: () => 5, decide: () => { n++; return { type: 'pose', pose: 'wave', expression: 'happy', gaze: null, durationSec: 1 }; }, holdSec: () => 1 };
    const m = make(4, { intents: [wave], pauseSec: [0, 0] });
    run(m, 50);
    expect(n).toBe(1);
    run(m, 40);
    expect(n).toBe(2);
  });

  it('动一次歇一阵：走动、表演之间至少安静 25 秒，歇着的姿势不算', () => {
    const wander: IntentDefinition = { id: 'wander', kind: 'move', score: () => 5, decide: () => ({ type: 'wanderPlatform', offsetRatio: 0.5, speed: 'walk' }), holdSec: () => 2 };
    for (let seed = 1; seed <= 6; seed++) {
      const m = make(seed, { intents: [wander], builtinRoutines: false });
      const at: number[] = [];
      let walkingUntil = -1;
      let t = 0;
      // 身子跟着决策走：每次起意走 2 秒
      for (let i = 0; i < 3000; i++, t += 0.1) {
        const r = run(m, 0.1, { loco: { ...LOCO, vx: t < walkingUntil ? 60 : 0 } })[0];
        if (r?.decision?.type === 'wanderPlatform' || r?.decision?.type === 'navigate' || r?.decision?.type === 'castSkill') {
          at.push(t);
          walkingUntil = t + 2;
        }
      }
      expect(at.length, `seed ${String(seed)}`).toBeGreaterThan(3);
      expect(at[0], `seed ${String(seed)}`).toBeGreaterThanOrEqual(DEFAULT_PAUSE_SEC[0]);
      for (let i = 1; i < at.length; i++) expect((at[i] ?? 0) - (at[i - 1] ?? 0), `seed ${String(seed)}`).toBeGreaterThanOrEqual(DEFAULT_PAUSE_SEC[0]);
    }
  });

  it('站进了留白区：不等下一次起意，几秒内就走开，刚动过也照走', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const m = make(seed);
      run(m, 20);
      const snap = createSnapshot({ avoidZones: [{ id: entityId('zone'), rect: { x: 200, y: 700, width: 200, height: 200 }, reason: 'keepClear' }] });
      let left = Infinity;
      run(m, 8, { snap }, (r, t) => {
        if (r.decision?.type === 'navigate' && r.inspect.intent === 'evadeAvoidZone') left = Math.min(left, t);
      });
      expect(left, `seed ${String(seed)}`).toBeLessThan(7);
    }
  });

  it('轮流动：同伴在走、在表演，或刚停下几秒，它就待着；同伴被访客拎着、站着不动时不受影响', () => {
    const wander: IntentDefinition = { id: 'wander', kind: 'move', score: () => 5, decide: () => ({ type: 'wanderPlatform', offsetRatio: 0.5, speed: 'walk' }), holdSec: () => 2 };
    const peer: PetPeerInfo = { slotId: 'b', petId: 'chameleon', x: 900, y: 800, facing: -1, stance: 'grounded', anchorPlatformId: entityId('ground'), action: 'idle', expression: 'neutral', bounds: null };
    const moves = (at: (t: number) => PetPeerInfo): number => {
      const m = make(3, { intents: [wander], builtinRoutines: false, pauseSec: [0, 0], disableIntents: ['greetPeer'] });
      let n = 0;
      for (let i = 0; i < 1200; i++) if (run(m, 0.1, { peers: [at(i * 0.1)] })[0]?.decision?.type === 'wanderPlatform') n++;
      return n;
    };
    expect(moves(() => peer)).toBeGreaterThan(3);
    expect(moves((t) => ({ ...peer, x: 900 + 100 * Math.sin(t) }))).toBe(0);
    expect(moves(() => ({ ...peer, performing: true }))).toBe(0);
    // 每 5 秒动一下：中间停的那几秒也不抢着动
    expect(moves((t) => ({ ...peer, x: t % 5 < 1 ? 900 + 20 * t : 900 }))).toBe(0);
    expect(moves((t) => ({ ...peer, stance: 'dragged', x: 900 + 100 * Math.sin(t) }))).toBeGreaterThan(3);
  });

  it('回应访客不等同伴歇够：滚动把同伴带着走不算它在动；同伴手上正有动作就等它做完，两只不一起动', () => {
    const meta = (id: string): PetSkillMeta => ({ id, nameKey: id, maxTier: 'overlay', trigger: 'both', cooldownSec: 0 });
    // 它刚自己耍过：ready 说不行，但能回应访客
    const flip: SkillReadiness = { meta: meta('flip'), ready: false, answers: true, bestTargetId: null, score: 0.95 };
    const peer: PetPeerInfo = { slotId: 'b', petId: 'chameleon', x: 900, y: 500, facing: -1, stance: 'grounded', anchorPlatformId: entityId('card-a'), action: 'idle', expression: 'neutral', bounds: null };
    const intents = [triggeredSkillIntent({ id: 'answer', skills: ['flip'] })];
    const first = (outs: Out[]): number => outs.findIndex((r) => r.decision?.type === 'castSkill') * 0.1;
    const scrolled = make(2, { intents });
    run(scrolled, 2, { peers: [peer] });
    for (let i = 1; i <= 5; i++) run(scrolled, 0.1, { peers: [{ ...peer, y: 500 - i * 50 }], snap: createSnapshot({ signals: { msSinceScroll: 0 } }) });
    expect(first(run(scrolled, 3, { peers: [{ ...peer, y: 250 }], skills: [flip] }))).toBeLessThan(0.7);
    const busy = make(2, { intents });
    run(busy, 2, { peers: [peer] });
    expect(run(busy, 3, { peers: [{ ...peer, performing: true }], skills: [flip] }).some((r) => r.decision?.type === 'castSkill')).toBe(false);
    const t = first(run(busy, 3, { peers: [peer], skills: [flip] }));
    expect(t).toBeGreaterThanOrEqual(0);
    expect(t).toBeLessThan(1);
  });

  it('碰面才打招呼：同伴一直待在旁边不会隔一阵就挥一次手', () => {
    const peer: PetPeerInfo = { slotId: 'b', petId: 'chameleon', x: 360, y: 800, facing: -1, stance: 'grounded', anchorPlatformId: entityId('ground'), action: 'idle', expression: 'neutral', bounds: null };
    const m = make(5, { personality: { social: 1 }, disableIntents: ['greetPeer'] });
    const greets = (outs: Out[]): number => outs.filter((r) => r.inspect.intent === 'greetPeer' && r.decision?.type === 'pose').length;
    const first = run(m, 10, { peers: [peer] });
    expect(greets(first)).toBe(1);
    // 一直在一块，过了问候的冷却：不再挥手
    expect(greets(run(m, GREET_COOLDOWN_SEC + 30, { peers: [peer] }))).toBe(0);
    // 自己走开过、又走回来碰上：再打一次招呼
    run(m, 2, { peers: [{ ...peer, x: 1200 }], loco: { ...LOCO, vx: 60, inTransit: true } });
    expect(greets(run(m, 5, { peers: [peer] }))).toBe(1);
  });

  it('同伴站在窄条（便签）上：在原地朝它挥手，不挤上去；宽台面才走过去', () => {
    const greet = BUILTIN_INTENTS.find((i) => i.id === 'greetPeer');
    expect(greet).toBeDefined();
    const at = (width: number): BrainDecision | null => {
      const note = platform('note', { x: 400 - width / 2, y: 600, width, height: 60 });
      const snap = createSnapshot({ platforms: [...defaultPlatforms(1280, 800), note] });
      const p: PetPeerInfo = { slotId: 'b', petId: 'chameleon', x: 400, y: 600, facing: -1, stance: 'grounded', anchorPlatformId: note.id, action: 'idle', expression: 'neutral', bounds: null };
      const ctx = { snapshot: snap, loco: LOCO, peers: [p], bodyRect: (x: number, y: number) => ({ x: x - 30, y: y - 80, width: 60, height: 80 }) } as unknown as IntentContext;
      return greet?.decide(ctx) ?? null;
    };
    expect(at(160)).toMatchObject({ type: 'pose', pose: 'wave' });
    expect(at(600)).toMatchObject({ type: 'navigate', targetPlatformId: entityId('note') });
  });

  it('同伴站在窗口下沿上：在原地朝它挥手，不专程跳下去（那儿只是没处可站时的落脚处）', () => {
    const greet = BUILTIN_INTENTS.find((i) => i.id === 'greetPeer');
    const snap = createSnapshot({ platforms: [platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge' }), platform('card', { x: 200, y: 600, width: 600, height: 60 })] });
    const p: PetPeerInfo = { slotId: 'b', petId: 'bookmark', x: 400, y: 800, facing: -1, stance: 'grounded', anchorPlatformId: entityId('ground'), action: 'idle', expression: 'neutral', bounds: null };
    const ctx = { snapshot: snap, loco: { ...LOCO, anchorPlatformId: entityId('card') }, peers: [p], bodyRect: (x: number, y: number) => ({ x: x - 30, y: y - 80, width: 60, height: 80 }) } as unknown as IntentContext;
    expect(greet?.decide(ctx)).toMatchObject({ type: 'pose', pose: 'wave' });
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
    // 脚刚沾地先站定，再接管
    expect(run(m, 0.3).some((r) => r.decision !== null)).toBe(false);
    const landed = run(m, 0.3).map((r) => r.decision).filter((d) => d !== null);
    expect(landed[0]).toMatchObject({ type: 'pose', pose: 'cheer' });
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

describe('LifeMind：记忆在别的标签页变过', () => {
  it('refreshMemory 换成新的内驱、见过什么、见过谁；正睡着的接着睡', () => {
    const other = make(7);
    other.adoptLiveDrives({ energy: 50, mood: 60, affinity: 72, curiosity: 40 });
    const saved = { ...(other.serializeMemory(5000) as Record<string, unknown>), semanticCounts: { code: 12 }, reunions: 2 };
    const m = make();
    run(m, 1);
    m.sleep();
    run(m, 1);
    m.refreshMemory(saved, 6000);
    const last = run(m, 1).at(-1);
    expect(last?.inspect.action).toBe('sleep');
    expect(last?.inspect.drives?.affinity).toBeCloseTo(72, 0);
    expect(m.serializeMemory(7000)).toMatchObject({ semanticCounts: { code: 12 }, reunions: 2 });
    // 读不懂的不换
    m.refreshMemory({ v: 9 }, 8000);
    expect(run(m, 0.1).at(-1)?.inspect.drives?.affinity).toBeCloseTo(72, 0);
  });
});

describe('LifeMind：从台面后面探头亮相（data-pawge-cue="peek"）', () => {
  const PEEK = { pose: PEEK_UP_POSE, sec: 3 };
  const cued = (hostCue: string | null = 'peek'): PageSnapshot => {
    const base = createSnapshot();
    return { ...base, platforms: base.platforms.map((p) => (p.id === entityId('card-a') ? { ...p, hostCue } : p)) };
  };
  const card = cued().platforms.find((p) => p.id === entityId('card-a'));
  if (!card) throw new Error('no card');
  const ON: LocomotionSnapshot = { ...LOCO, x: card.rect.x + card.rect.width / 2, y: card.rect.y, anchorPlatformId: card.id };
  const fresh = (cfg: Parameters<typeof createLifeMind>[0] = { gestures: { peekUp: PEEK } }): LifeMind => {
    const m = createLifeMind({ random: seededRandom(1), ...cfg });
    m.restoreMemory(null, 0);
    return m;
  };
  const poses = (outs: Out[]): string[] => outs.flatMap((r) => (r.decision?.type === 'pose' ? [r.decision.pose] : []));

  it('一来就落在标了的台面上：头一刻就探头，露完脸再打招呼，只做这一回', () => {
    const m = fresh();
    const outs = run(m, 8, { snap: cued(), loco: ON });
    expect(outs[0]?.decision).toMatchObject({ type: 'pose', pose: PEEK_UP_POSE, durationSec: 3 });
    expect(outs[0]?.interruptPriority).toBe(2);
    const hello = outs.findIndex((r) => r.say?.key === 'line.hello.first');
    expect(hello * 0.1).toBeGreaterThanOrEqual(2.9);
    expect(hello * 0.1).toBeLessThan(3.6);
    expect(poses([...outs, ...run(m, 120, { snap: cued(), loco: ON })]).filter((p) => p === PEEK_UP_POSE)).toHaveLength(1);
  });

  it('不该探头的时候直接站着：没标、标的是别的词、自己没有这一招、要减少动态效果、正落下来、站得太靠边', () => {
    const first = (m: LifeMind, snap: PageSnapshot, loco: LocomotionSnapshot, reducedMotion = false): string[] =>
      poses([m.step(0.1, { snapshot: snap, loco, peers: [], localHour: 14, reducedMotion, availableSkills: [] }), ...run(m, 20, { snap, loco: ON })]);
    expect(first(fresh(), cued(), ON)).toContain(PEEK_UP_POSE);
    expect(first(fresh(), cued(null), ON)).not.toContain(PEEK_UP_POSE);
    expect(first(fresh(), cued('demo'), ON)).not.toContain(PEEK_UP_POSE);
    expect(first(fresh({}), cued(), ON)).not.toContain(PEEK_UP_POSE);
    expect(first(fresh(), cued(), ON, true)).not.toContain(PEEK_UP_POSE);
    // 后来才站上去的也不算“一来”
    expect(first(fresh(), cued(), { ...ON, stance: 'airborne', anchorPlatformId: null })).not.toContain(PEEK_UP_POSE);
    expect(first(fresh(), cued(), { ...ON, x: card.rect.x + 4 })).not.toContain(PEEK_UP_POSE);
  });

  it('刷新了、从别的页过来的，也算刚来：认得出这一页安排了亮相，落在上面就探头，从边上跳进来的不探', () => {
    const carried = (): LifeMind => {
      const m = fresh();
      m.adoptLiveDrives({ energy: 80, mood: 60, affinity: 30, curiosity: 50 });
      return m;
    };
    expect(carried().staged(cued())).toBe(true);
    expect(carried().staged(cued(null))).toBe(false);
    expect(poses(run(carried(), 5, { snap: cued(), loco: ON }))).toContain(PEEK_UP_POSE);
    const hopped = carried();
    run(hopped, 0.3, { snap: cued(), loco: { ...ON, stance: 'airborne', anchorPlatformId: null, y: ON.y - 60 } });
    expect(poses(run(hopped, 5, { snap: cued(), loco: ON }))).not.toContain(PEEK_UP_POSE);
  });

  it('页面还没认全、先在画外等着的，不算露过面：一放上台面就探头', () => {
    const m = fresh();
    run(m, 0.4, { snap: cued(null), loco: { ...ON, stance: 'airborne', anchorPlatformId: null, y: cued().viewport.height + 150 } });
    expect(poses(run(m, 5, { snap: cued(), loco: ON }))).toContain(PEEK_UP_POSE);
  });

  it('同伴正从边上探头：等它站好了再开口，不抢着先打招呼', () => {
    const m = fresh({});
    const peer: PetPeerInfo = { slotId: 'b', petId: 'b', x: ON.x + 400, y: ON.y, facing: -1, stance: 'grounded', anchorPlatformId: card.id, action: PEEK_UP_POSE, expression: 'happy', bounds: null };
    const during = run(m, 4, { snap: cued(), loco: ON, peers: [peer] });
    expect(says(during)).toEqual([]);
    expect(says(run(m, 3, { snap: cued(), loco: ON, peers: [{ ...peer, action: 'idle' }] }))).toContain('line.hello.first');
  });
});

describe('LifeMind：睡在画外的床上', () => {
  const BED: LocomotionSnapshot = { ...LOCO, lying: true };
  const away = (sec: number): LocomotionSnapshot => ({ ...BED, y: -600, offscreenDurationSec: sec });
  /** 自己睡着、已经滚出画面这么久 */
  const asleepAway = (told: boolean, seed = 3): LifeMind => {
    const m = make(seed);
    if (told) m.sleep();
    else {
      let slept = false;
      run(m, 120, { hour: 3 }, (r) => {
        if (r.decision?.type === 'sleep') slept = true;
      });
      expect(slept).toBe(true);
    }
    return m;
  };
  /** 第几秒醒的；一直没醒是 null */
  const wokeAt = (m: LifeMind, seconds: number, idleMs = 0): number | null => {
    let at: number | null = null;
    const snap = createSnapshot({ signals: { idleMs } });
    for (let t = 0; t < seconds && at === null; t += 0.1) {
      const r = run(m, 0.1, { hour: 3, snap, loco: away(t) })[0];
      if (r?.decision) at = t;
    }
    return at;
  };

  it('自己睡的：访客往下读了一分钟，醒来跟上；翻过去看一眼的不跟；人走开了也不跟', () => {
    expect(wokeAt(asleepAway(false), FOLLOW_AFTER_SEC - 5)).toBeNull();
    const at = wokeAt(asleepAway(false), FOLLOW_AFTER_SEC + FOLLOW_SPREAD_SEC + 1);
    expect(at).toBeGreaterThanOrEqual(FOLLOW_AFTER_SEC - 0.2);
    expect(wokeAt(asleepAway(false), FOLLOW_AFTER_SEC + FOLLOW_SPREAD_SEC + 1, 120_000)).toBeNull();
  });

  it('跟过来的时候不一起：各自多等一会儿，同伴正动着就先等它；没人看见它醒，不为这个说一句', () => {
    const at = [3, 4, 5].map((seed) => wokeAt(asleepAway(false, seed), FOLLOW_AFTER_SEC + FOLLOW_SPREAD_SEC + 1));
    expect(new Set(at.map((t) => Math.round(t ?? -1))).size, String(at)).toBe(3);
    const peer: PetPeerInfo = { slotId: 'b', petId: 'chameleon', x: 700, y: 200, facing: 1, stance: 'airborne', anchorPlatformId: null, action: 'jump', expression: 'neutral', bounds: null };
    const m = asleepAway(false);
    const long = away(FOLLOW_AFTER_SEC + FOLLOW_SPREAD_SEC + 1);
    expect(run(m, 5, { hour: 3, loco: long, peers: [peer] }).filter((r) => r.decision)).toEqual([]);
    const woke = run(m, 5, { hour: 3, loco: long });
    expect(woke.some((r) => r.decision)).toBe(true);
    expect([...woke, ...run(m, 1, { hour: 3 })].map((r) => r.say).filter(Boolean)).toEqual([]);
  });

  it('被叫去睡的：先睡满那一小觉', () => {
    const at = wokeAt(asleepAway(true), TOLD_SLEEP_SEC + 30);
    expect(at).toBeGreaterThanOrEqual(TOLD_SLEEP_SEC - 0.5);
  });

  it('换了一页、床没跟来：几秒就醒；床还在画面里的接着睡', () => {
    const turned = { ...createSnapshot(), routeEpoch: 5 };
    const m = asleepAway(true);
    run(m, 1, { hour: 3, loco: BED });
    let at: number | null = null;
    for (let t = 0; t < 30 && at === null; t += 0.1) if (run(m, 0.1, { hour: 3, snap: turned, loco: away(t) })[0]?.decision) at = t;
    expect(at).toBeGreaterThanOrEqual(FOLLOW_NEW_PAGE_SEC - 0.2);
    expect(at).toBeLessThan(FOLLOW_NEW_PAGE_SEC + 1);

    const here = asleepAway(true);
    run(here, 1, { hour: 3, loco: BED });
    expect(run(here, 40, { hour: 3, snap: turned, loco: BED }).filter((r) => r.decision)).toEqual([]);
  });

  it('在画外醒来：没人看见的懒腰不补，回了画面、站稳了看看这是哪儿', () => {
    const m = asleepAway(false);
    expect(wokeAt(m, FOLLOW_AFTER_SEC + FOLLOW_SPREAD_SEC + 1)).not.toBeNull();
    const flying = run(m, 1, { hour: 3, loco: { ...LOCO, stance: 'airborne', anchorPlatformId: null } });
    expect(flying.some((r) => r.decision?.type === 'pose' && r.decision.pose === 'stretch')).toBe(false);
    const landed = run(m, 3, { hour: 3 }).flatMap((r) => (r.decision?.type === 'pose' ? [r.decision.pose] : []));
    expect(landed[0]).toBe('look');
    expect(landed).not.toContain('stretch');
  });

  it('夜里被碰醒、被拎起来：两分钟内不再睡下', () => {
    for (const event of [{ type: 'tap', x: 0, y: 0 }, { type: 'grabStart', x: 0, y: 0 }] as const) {
      const m = asleepAway(false);
      m.onInteraction(event, BED);
      expect(run(m, 115, { hour: 3 }).some((r) => r.decision?.type === 'sleep'), event.type).toBe(false);
    }
  });

  it('同伴睡着：不朝它招手，也不走过去', () => {
    const peer: PetPeerInfo = { slotId: 'b', petId: 'chameleon', x: LOCO.x + 90, y: LOCO.y, facing: 1, stance: 'sleeping', anchorPlatformId: LOCO.anchorPlatformId, action: 'sleep', expression: 'sleepy', bounds: null };
    const outs = [1, 2, 3].flatMap((seed) => run(make(seed, { personality: { social: 1 } }), 90, { peers: [peer] }));
    expect(outs.some((r) => r.inspect.intent === 'greetPeer')).toBe(false);
    expect(says(outs)).not.toContain('line.peer.greet');
  });
});
