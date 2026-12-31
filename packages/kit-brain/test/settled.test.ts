import type { BrainDecision, LocomotionSnapshot, MindAdapter, PetPeerInfo, PetSkillMeta, SkillReadiness } from '@pawge/contracts';
import { createSnapshot, defaultPlatforms, entityId, platform, seededRandom } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { BUILTIN_INTENTS, createLifeMind, HELLO_AFTER_CLEAR_SEC, type IntentContext, type IntentDefinition, LEAVE_ALONE_SEC, type LifeMind, WELCOME_WITHIN_SEC } from '../src/index.js';

/** 起了意没去成、正演着、刚来、坐着被点：大脑这时候都不白折腾身子 */
type Out = ReturnType<MindAdapter['step']>;
type Ctx = Parameters<MindAdapter['step']>[1];

const LOCO: LocomotionSnapshot = {
  x: 300, y: 800, vx: 0, vy: 0, facing: 1, gaitPhase: 0, stance: 'grounded', groundDistancePx: 0,
  anchorPlatformId: entityId('ground'), scrollParentId: null, peekOccluderId: null, inTransit: false, offscreenDurationSec: 0,
  squashStretch: { sx: 1, sy: 1, tiltRad: 0 },
};
const WALKING: LocomotionSnapshot = { ...LOCO, vx: 60, inTransit: true };
const PEER: PetPeerInfo = { slotId: 's2', petId: 'chameleon', x: 420, y: 800, facing: -1, stance: 'grounded', anchorPlatformId: entityId('ground'), action: 'idle', expression: 'neutral', bounds: null };
const DT = 0.1;
const NOON = 1_800_000_000_000;
const SEATED = ['sit', 'read', 'lie'];

function met(seed: number, cfg: Parameters<typeof createLifeMind>[0] = {}, lastSeenMs = NOON): LifeMind {
  const m = createLifeMind({ random: seededRandom(seed), ...cfg });
  m.restoreMemory({ v: 1, drives: { energy: 78, mood: 68, affinity: 25, curiosity: 55 }, affinityPeak: 25, lastInteractionMs: lastSeenMs, decayedDays: 0, lastSeenMs, semanticCounts: {}, peers: {}, reunions: 0 }, NOON + 1000);
  return m;
}
/** each 改这一刻的处境，seen 看这一刻的决定 */
function run(m: LifeMind, sec: number, each: Partial<Ctx> | ((t: number) => Partial<Ctx>) = {}, seen?: (r: Out, t: number) => void): Out[] {
  return Array.from({ length: Math.round(sec / DT) }, (_, i) => {
    const r = m.step(DT, { snapshot: createSnapshot(), loco: LOCO, peers: [], localHour: 14, reducedMotion: false, availableSkills: [], ...(typeof each === 'function' ? each(i * DT) : each) });
    seen?.(r, i * DT);
    return r;
  });
}
const poses = (outs: Out[]): string[] => outs.flatMap((r) => (r.decision?.type === 'pose' ? [r.decision.pose] : []));
const says = (outs: Out[]): string[] => outs.flatMap((r) => (r.say ? [r.say.key] : []));

describe('LifeMind：想去的地方去不了', () => {
  /** 身子哪儿也去不了；tells：身子当场就说去不了，不然得大脑自己看出来 */
  const caged = (seed: number, tells: boolean, sec: number): Array<{ t: number; d: BrainDecision }> => {
    const m = met(seed);
    const said: Array<{ t: number; d: BrainDecision }> = [];
    run(m, sec, {}, (r, t) => {
      if (r.decision === null) return;
      said.push({ t, d: r.decision });
      if (tells && (r.decision.type === 'navigate' || r.decision.type === 'wanderPlatform')) m.refused(r.decision);
    });
    return said;
  };

  it.each([true, false])('坐着的接着坐着，当没起过这个念头（身子当场说去不了：%s）', (tells) => {
    let tried = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const said = caged(seed, tells, 400);
      said.forEach(({ t, d }, i) => {
        const was = said[i - 1];
        if (d.type === 'pose' || was?.d.type !== 'pose' || !SEATED.includes(was.d.pose)) return;
        tried++;
        const then = said[i + 1];
        expect(then?.d, `种子 ${String(seed)}，${t.toFixed(1)} 秒`).toMatchObject({ type: 'pose', pose: was.d.pose });
        expect((then?.t ?? Infinity) - t).toBeLessThan(1);
      });
    }
    expect(tried).toBeGreaterThan(10);
  });

  it('那儿先不想了：几分钟里不再往同一处起意；换个地方站，就重新算', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const last = new Map<string, number>();
      for (const { t, d } of caged(seed, true, 700)) {
        if (d.type !== 'navigate') continue;
        const before = last.get(d.targetPlatformId);
        if (before !== undefined) expect(t - before, `种子 ${String(seed)}：${d.targetPlatformId}`).toBeGreaterThan(LEAVE_ALONE_SEC - 1);
        last.set(d.targetPlatformId, t);
      }
      expect(last.size).toBeGreaterThan(0);
    }
    // 只有一处可去：试过一回就不再试；站到别处以后又可以去了
    const only = createSnapshot({ platforms: [...defaultPlatforms(1280, 800).filter((p) => p.id === entityId('ground') || p.id === entityId('card-a')), platform('shelf', { x: 700, y: 500, width: 300, height: 40 }, { semantic: 'edge' })] });
    const m = met(3, { personality: { curious: 1 }, builtinRoutines: false, disableIntents: ['patrolPlatform', 'followPointer', 'peekOccluder'] });
    const to: string[] = [];
    const seen = (r: Out): void => {
      if (r.decision?.type !== 'navigate') return;
      to.push(r.decision.targetPlatformId);
      m.refused(r.decision);
    };
    run(m, LEAVE_ALONE_SEC, { snapshot: only }, seen);
    expect(to.filter((id) => id === entityId('card-a')).length).toBe(1);
    run(m, LEAVE_ALONE_SEC - 60, { snapshot: only, loco: { ...LOCO, x: 850, y: 500, anchorPlatformId: entityId('shelf') } }, seen);
    expect(to.filter((id) => id === entityId('card-a')).length).toBe(2);
  });
});

describe('LifeMind：散步', () => {
  it('想出门、可看得见的地方都去不成：接着歇，不改成在原地来回走', () => {
    const go: IntentDefinition = {
      id: 'go',
      kind: 'move',
      score: () => 9,
      decide: (c) => {
        const p = c.pickInterestingPlatform();
        return p ? { type: 'navigate', targetPlatformId: p.id, speed: 'walk' } : null;
      },
      holdSec: () => 20,
    };
    const stroll: IntentDefinition = { id: 'stroll', kind: 'move', score: () => 3, decide: () => ({ type: 'wanderPlatform', offsetRatio: 0.9, speed: 'walk' }), holdSec: () => 4 };
    for (let seed = 1; seed <= 4; seed++) {
      const m = met(seed, { intents: [go, stroll], builtinRoutines: false });
      let tried = 0;
      let rested = 0;
      run(m, 600, {}, (r) => {
        if (r.decision?.type === 'navigate') {
          tried++;
          m.refused(r.decision);
        }
        if (r.decision?.type === 'pose') rested++;
        expect(r.decision?.type, `种子 ${String(seed)}`).not.toBe('wanderPlatform');
      });
      expect(tried).toBeGreaterThan(3);
      expect(rested).toBeGreaterThan(10);
    }
  });

  it('歇着的念头也想挪个地方、可哪儿都去不成：一回只问它一次，不没完没了地重挑', () => {
    for (const rests of [true, false]) {
      for (const score of [0.6, 1.2]) {
        let asked = 0;
        const sunny: IntentDefinition = {
          id: 'sunnySpot',
          kind: 'rest',
          score: () => score,
          decide: (c) => {
            if (++asked > 200) throw new Error('没完没了');
            const p = c.pickInterestingPlatform();
            return p ? { type: 'navigate', targetPlatformId: p.id, speed: 'walk' } : null;
          },
          holdSec: () => 20,
        };
        const m = met(4, { intents: [sunny], builtinRoutines: rests, disableIntents: rests ? [] : ['restSit', 'idleObserve', 'sleep'] });
        let most = 0;
        run(m, 600, {}, (r) => {
          most = Math.max(most, asked);
          asked = 0;
          if (r.decision?.type === 'navigate' || r.decision?.type === 'wanderPlatform') m.refused(r.decision);
        });
        expect(most, `自带的歇着的念头 ${rests ? '开' : '关'}，打 ${String(score)} 分`).toBe(1);
      }
    }
  });

  it('台面长、要走十来秒的：走到头再坐下，不在半路上说坐下（身子还走着，坐不下来，到了只是干站着）', () => {
    const stroll: IntentDefinition = { id: 'stroll', kind: 'move', score: () => 5, decide: () => ({ type: 'wanderPlatform', offsetRatio: 0.9, speed: 'walk' }), holdSec: () => 4 };
    for (let seed = 1; seed <= 8; seed++) {
      const m = met(seed, { intents: [stroll], builtinRoutines: false });
      let left = 0;
      let walks = 0;
      run(m, 300, () => ({ loco: left > 0 ? { ...LOCO, vx: 60, inTransit: true } : LOCO }), (r) => {
        if (left > 0) expect(r.decision, `种子 ${String(seed)}`).toBeNull();
        left = Math.max(0, left - DT);
        if (r.decision?.type !== 'wanderPlatform') return;
        left = 12;
        walks++;
      });
      expect(walks).toBeGreaterThan(1);
    }
  });
});

describe('LifeMind：把戏演多久，看身子', () => {
  const meta: PetSkillMeta = { id: 'flip', nameKey: 'flip', maxTier: 'overlay', trigger: 'both', cooldownSec: 600 };
  const ready: SkillReadiness = { meta, ready: true, bestTargetId: null, score: 0.95 };
  /** 自己开演一出 sec 秒长的把戏，同伴在开演后一秒走到跟前。返回挥手离演完差几秒（没挥是 null） */
  const waveAfter = (seed: number, sec: number): number | null => {
    const cast: IntentDefinition = { id: 'cast', score: () => 9, decide: () => ({ type: 'castSkill', skillId: 'flip', targetPlatformId: null }), holdSec: () => 12, cooldownSec: 9999 };
    const m = met(seed, { intents: [cast], pauseSec: [0, 0] });
    let since: number | null = null;
    let waved: number | null = null;
    run(m, 70, () => ({ availableSkills: [ready], performing: since !== null && since < sec, peers: since !== null && since > 1 ? [PEER] : [] }), (r) => {
      if (since !== null) since += DT;
      else if (r.decision?.type === 'castSkill') since = 0;
      if (since !== null && waved === null && r.decision?.type === 'pose' && r.interruptPriority === 2 && ['wave', 'cheer'].includes(r.decision.pose)) waved = since - sec;
    });
    expect(since, `种子 ${String(seed)}：没开演`).not.toBeNull();
    return waved;
  };

  it('十几秒的把戏也演完再朝同伴挥手；两秒的演完就挥，不多等', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const long = waveAfter(seed, 16);
      expect(long, `种子 ${String(seed)}`).toBeGreaterThan(0.5);
      expect(long, `种子 ${String(seed)}`).toBeLessThan(3);
      const short = waveAfter(seed, 2);
      expect(short, `种子 ${String(seed)}`).toBeGreaterThan(0.5);
      expect(short, `种子 ${String(seed)}`).toBeLessThan(3);
    }
  });

  it('演着的时候不起别的念头；演完先收一收', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const m = met(seed);
      run(m, 5);
      expect(run(m, 40, { performing: true }).every((r) => r.decision === null), String(seed)).toBe(true);
    }
  });
});

describe('LifeMind：跟同伴打招呼', () => {
  const greet = BUILTIN_INTENTS.find((i) => i.id === 'greetPeer');
  const note = platform('note', { x: 200, y: 600, width: 700, height: 60 });
  const ctx = (x: number, peer: Partial<PetPeerInfo>): IntentContext =>
    ({
      snapshot: createSnapshot({ platforms: [...defaultPlatforms(1280, 800), note] }), loco: { ...LOCO, x }, peers: [{ ...PEER, x: 550, y: 600, anchorPlatformId: note.id, ...peer }],
      personality: { social: 1 }, bodyRect: (bx: number, y: number) => ({ x: bx - 30, y: y - 80, width: 60, height: 80 }),
    }) as unknown as IntentContext;

  it('走过去的，停在同伴靠自己这一边、隔开一只多一点；这一边没地方就不过去', () => {
    for (const [from, side] of [[380, -1], [720, 1]] as const) {
      const d = greet?.decide(ctx(from, {}));
      expect(d).toMatchObject({ type: 'navigate', targetPlatformId: note.id });
      const x = 200 + 700 * (d?.type === 'navigate' ? (d.anchorRatio ?? 0.5) : 0.5);
      expect((x - 550) * side).toBeGreaterThan(84);
      expect((x - 550) * side).toBeLessThan(150);
    }
    expect(greet?.decide(ctx(200, { x: 260 }))).toMatchObject({ type: 'pose', pose: 'wave' });
  });

  it('正走着、正演着、睡着的同伴：不去招呼', () => {
    expect(greet?.score(ctx(380, {}))).toBeGreaterThan(0);
    for (const peer of [{ performing: true }, { stance: 'sleeping' }, { stance: 'climbing' }, { stance: 'dragged' }] as const) expect(greet?.score(ctx(380, peer)), JSON.stringify(peer)).toBe(0);
  });

  it('专程走过去的，到了站定就挥手；路上、从它面前走过去的时候不挥', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const trip = seed % 2 === 0 ? 3 : 9;
      const m = met(seed, { personality: { social: 1 }, intents: [{ ...(greet as IntentDefinition), score: (c) => (c.peers.length > 0 ? 9 : 0) }], builtinRoutines: false });
      const snapshot = createSnapshot({ platforms: [...defaultPlatforms(1280, 800), note] });
      const peers = [{ ...PEER, x: 550, y: 600, anchorPlatformId: note.id }];
      run(m, 4, { snapshot, peers }); // 头一回碰面，在原地就挥过了
      let left = -1;
      let arrived: number | null = null;
      const then: Array<{ sec: number; d: BrainDecision }> = [];
      run(m, 90, () => ({ snapshot, peers, loco: left < 0 ? LOCO : left > 0 ? { ...LOCO, vx: 60, inTransit: true, x: 430 } : { ...LOCO, x: 430, y: 600, anchorPlatformId: note.id } }), (r, t) => {
        if (r.decision?.type === 'navigate' && left < 0) left = trip;
        else if (left > 0) {
          expect(r.decision, `种子 ${String(seed)}：还走着就改了主意`).toBeNull();
          left = Math.max(0, left - DT);
        } else if (left === 0) {
          arrived ??= t;
          if (r.decision !== null) then.push({ sec: t - arrived, d: r.decision });
        }
      });
      expect(left, `种子 ${String(seed)}：没走过去`).toBe(0);
      expect(then[0]?.d, `种子 ${String(seed)}：到了没挥手`).toMatchObject({ type: 'pose', pose: 'wave' });
      expect(then[0]?.sec).toBeLessThan(1);
    }
  });

  it('绕了一圈从另一边上来的：停在这一边，不从同伴身上穿过去', () => {
    const m = met(1, { personality: { social: 1 }, intents: [{ ...(greet as IntentDefinition), score: (c) => (c.peers.length > 0 ? 9 : 0) }], builtinRoutines: false });
    const snapshot = createSnapshot({ platforms: [...defaultPlatforms(1280, 800), note] });
    const peers = [{ ...PEER, x: 550, y: 600, anchorPlatformId: note.id }];
    run(m, 4, { snapshot, peers });
    const stops: number[] = [];
    let since = -1;
    // 从左边动身，三秒后落在同伴右边，接着往左走
    run(m, 90, () => ({ snapshot, peers, loco: since < 0 ? LOCO : { ...LOCO, inTransit: true, ...(since < 3 ? { stance: 'airborne', anchorPlatformId: null } : { x: 760, y: 600, vx: -60, anchorPlatformId: note.id }) } }), (r) => {
      if (since >= 0) since += DT;
      if (r.decision?.type !== 'navigate' || since > 6) return;
      stops.push(200 + 700 * (r.decision.anchorRatio ?? 0.5));
      if (since < 0) since = 0;
    });
    expect(stops.length).toBe(2);
    expect(stops[0]).toBeLessThan(550 - 84);
    expect(stops[1]).toBeGreaterThan(550 + 84);
    expect(stops[1]).toBeLessThan(700);
  });

  it('手挥完再想下一件事，不刚抬起来就坐下', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const m = met(seed);
      const came = 6 + (seed % 20) * 0.7;
      let waved: number | null = null;
      run(m, came + 4, (t) => (t < came ? { loco: WALKING } : { peers: [PEER] }), (r, t) => {
        if (r.decision === null) return;
        if (waved === null) waved = r.decision.type === 'pose' && r.decision.pose === 'wave' ? t : null;
        else expect(t - waved, `种子 ${String(seed)}`).toBeGreaterThan(1.5);
      });
      expect(waved, `种子 ${String(seed)}：没挥手`).not.toBeNull();
    }
  });

  it('随便走走、正好走到同伴跟前：先站定挥手，再坐下、翻书；不刚坐下又跳起来挥', () => {
    // 十来秒的路走到同伴跟前：大脑自己起的意，不是专程来打招呼
    const go: IntentDefinition = { id: 'go', kind: 'move', score: () => 9, decide: () => ({ type: 'navigate', targetPlatformId: entityId('card-a'), speed: 'walk' }), holdSec: () => 14, cooldownSec: 9999 };
    for (let seed = 1; seed <= 20; seed++) {
      const m = met(seed, { intents: [go], pauseSec: [0, 0] });
      let left = -1;
      const then: string[] = [];
      run(m, 60, () => ({ loco: left > 0 ? WALKING : LOCO, peers: left === 0 ? [PEER] : [] }), (r) => {
        if (left < 0 && r.decision?.type === 'navigate') left = 5;
        else if (left > 0) left = Math.max(0, left - DT);
        else if (left === 0 && r.decision?.type === 'pose') then.push(r.decision.pose);
      });
      expect(then[0], `种子 ${String(seed)}：${then.join()}`).toBe('wave');
      expect(then.filter((p) => p === 'wave').length, `种子 ${String(seed)}：${then.join()}`).toBe(1);
    }
  });

  it('坐着、读着的，同伴走到跟前也不为它站起来', () => {
    let sat = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const m = met(seed);
      let seat = -1;
      run(m, 300, (t) => ({ peers: seat >= 0 && t > seat + 1 ? [PEER] : [] }), (r, t) => {
        if (r.decision === null) return;
        const seated = r.decision.type === 'pose' && SEATED.includes(r.decision.pose);
        if (seat < 0 && seated) seat = t;
        else if (seat >= 0 && t < seat + 6) expect(r.decision, `种子 ${String(seed)}`).not.toMatchObject({ type: 'pose', pose: 'wave' });
      });
      if (seat >= 0) sat++;
    }
    expect(sat).toBeGreaterThan(15);
  });

  it('歇着的时候网页滚了，两只一起跳回画面里、落在一块：接着坐，不坐下一秒又站起来挥', () => {
    let hopped = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const m = met(seed);
      let seat = -1;
      let next = false;
      run(m, 300, (t) => (seat >= 0 && t > seat + 1 ? { peers: [PEER], loco: t < seat + 1.5 ? { ...LOCO, vx: 300, vy: -200, stance: 'airborne', inTransit: true, platformId: null } : LOCO } : {}), (r, t) => {
        if (r.decision === null) return;
        const seated = r.decision.type === 'pose' && SEATED.includes(r.decision.pose);
        if (seat < 0) {
          if (seated && r.decision.durationSec > 5) seat = t;
        } else if (!next && t > seat + 1.5) {
          next = true;
          hopped++;
          expect(r.decision, `种子 ${String(seed)}`).not.toMatchObject({ type: 'pose', pose: 'wave' });
        }
      });
    }
    expect(hopped).toBeGreaterThan(15);
  });

  it('同伴先朝它挥了手，就算两只都打过招呼：过一会儿再碰面不又轮到它挥；不是朝它挥的不算', () => {
    for (let seed = 1; seed <= 12; seed++) {
      for (const [name, facing, waves] of [['朝着它', -1, false], ['朝着访客那边', 1, true]] as const) {
        const m = met(seed, { personality: { social: 1 } });
        const mine: number[] = [];
        // 挥一下，走开，一分钟后又碰上（一路走着，刚站住）
        run(m, 90, (t) => ({ loco: t < 60 ? WALKING : LOCO, peers: t < 1.6 ? [{ ...PEER, facing, action: 'wave' }] : t > 60 ? [PEER] : [] }), (r, t) => {
          if (r.decision?.type === 'pose' && r.decision.pose === 'wave') mine.push(t);
        });
        if (waves) expect(mine.length, `种子 ${String(seed)}，${name}`).toBeGreaterThan(0);
        else expect(mine, `种子 ${String(seed)}，${name}`).toEqual([]);
      }
    }
  });

  it('自己还走着、躲着：站住了、缓一缓再朝同伴挥手，不脚一沾地就转身招呼', () => {
    const m = met(2);
    expect(poses(run(m, 4, { peers: [PEER], loco: { ...LOCO, vx: 60, inTransit: true } }))).not.toContain('wave');
    expect(poses(run(m, 2, { peers: [PEER], loco: { ...LOCO, peekOccluderId: entityId('card-a') } })), '正躲着').not.toContain('wave');
    const outs = run(m, 2, { peers: [PEER] });
    expect(poses(outs)[0]).toBe('wave');
    expect(outs.findIndex((r) => r.decision?.type === 'pose') * DT).toBeGreaterThanOrEqual(0.3);
  });
});

describe('LifeMind：招呼一来就打，晚了就不打', () => {
  /** 头一回来、隔几天又来 */
  const guests = (seed: number): ReadonlyArray<readonly [LifeMind, string]> => {
    const first = createLifeMind({ random: seededRandom(seed) });
    first.restoreMemory(null, NOON);
    return [[first, 'line.hello.first'], [met(seed, {}, NOON - 3 * 86_400_000), 'line.hello.again']];
  };
  const scrolling = createSnapshot({ signals: { msSinceScroll: 100 } });

  it('访客一直在滚、在忙，过了这几秒才停下来：不再忽然挥手、欢呼', () => {
    for (let seed = 1; seed <= 12; seed++) {
      for (const [m, line] of guests(seed)) {
        const outs = run(m, 60, (t) => (t < WELCOME_WITHIN_SEC + 0.5 ? { snapshot: scrolling } : {}));
        expect(says(outs), `种子 ${String(seed)}`).not.toContain(line);
        expect(poses(outs).filter((p) => p === 'cheer' || p === 'wave'), `种子 ${String(seed)}`).toEqual([]);
      }
    }
  });

  it('赶得上的照样打，打之前不先坐下看书', () => {
    for (let seed = 1; seed <= 12; seed++) {
      for (const [m, line] of guests(seed)) {
        const outs = run(m, 12, (t) => (t < WELCOME_WITHIN_SEC - 2 ? { snapshot: scrolling } : {}));
        expect(says(outs), `种子 ${String(seed)}`).toContain(line);
        expect(poses(outs)[0], `种子 ${String(seed)}`).toBe(line === 'line.hello.first' ? 'wave' : 'cheer');
      }
    }
  });

  it('头顶一直放不下话的：刚来那几秒里站着挥挥手，不隔半分钟从歇着的地方跳起来欢呼', () => {
    for (let seed = 1; seed <= 12; seed++) {
      for (const [m] of guests(seed)) {
        const at = run(m, 60, { roomToSpeak: () => false }).flatMap((r, i) => (r.decision?.type === 'pose' && ['wave', 'cheer'].includes(r.decision.pose) ? [i * DT] : []));
        expect(at.length, `种子 ${String(seed)}`).toBe(1);
        expect(at[0], `种子 ${String(seed)}`).toBeLessThan(WELCOME_WITHIN_SEC);
      }
    }
  });
});

describe('LifeMind：坐着被点', () => {
  const tap = (m: LifeMind): void => m.onInteraction({ type: 'tap', x: 330, y: 760 }, LOCO);
  /** 跑到它坐下为止，返回那个姿势 */
  const untilSeated = (m: LifeMind, hour = 14): string => {
    for (let t = 0; t < 900; t += DT) {
      const d = run(m, DT, { localHour: hour })[0]?.decision;
      if (d?.type === 'pose' && SEATED.includes(d.pose)) return d.pose;
    }
    throw new Error('一直没坐下');
  };

  it('点一下、点两下：身子不动，吃一惊、看过来，看完接着坐', () => {
    const kinds = new Set<string>();
    for (let seed = 1; seed <= 16; seed++) {
      const m = met(seed);
      const pose = untilSeated(m);
      kinds.add(pose);
      run(m, 2);
      tap(m);
      const outs = run(m, 1);
      tap(m);
      outs.push(...run(m, 4));
      expect(outs[0]?.expression, `种子 ${String(seed)}`).toBe('surprised');
      expect(outs[0]?.decision, `种子 ${String(seed)}`).toMatchObject({ type: 'pose', pose, expression: 'curious', gaze: { x: 330, y: 760 } });
      expect(new Set(poses(outs)), `种子 ${String(seed)}`).toEqual(new Set([pose]));
    }
    expect(kinds.size).toBeGreaterThan(1);
  });

  it('闭着眼打盹的，点一下睁开眼看过来，接着歇着、不当场又睡过去', () => {
    let napped = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const m = createLifeMind({ random: seededRandom(seed) });
      m.restoreMemory({ v: 1, drives: { energy: 40, mood: 68, affinity: 25, curiosity: 20 }, affinityPeak: 25, lastInteractionMs: NOON, decayedDays: 0, lastSeenMs: NOON, semanticCounts: {}, peers: {}, reunions: 0 }, NOON + 1000);
      let asleep = false;
      for (let t = 0; t < 300 && !asleep; t += DT) {
        const d = run(m, DT)[0]?.decision;
        asleep = d?.type === 'pose' && d.pose === 'lie' && d.expression === 'sleepy';
      }
      if (!asleep) continue;
      napped++;
      run(m, 3);
      tap(m);
      const outs = run(m, 30);
      expect(poses(outs)[0], `种子 ${String(seed)}`).toBe('lie');
      expect(outs.every((r) => r.decision?.type !== 'pose' || r.decision.expression !== 'sleepy'), `种子 ${String(seed)}`).toBe(true);
    }
    expect(napped).toBeGreaterThan(2);
  });

  it('站着被点的照旧：凑过去看', () => {
    const m = met(1, { gestures: { poked: { pose: 'x-poked', sec: 1.5 } } });
    run(m, 0.4);
    tap(m);
    expect(poses(run(m, 1))).toEqual(['x-poked']);
  });
});

describe('LifeMind：访客正开着它的菜单', () => {
  it('不走开、不演、不打招呼；菜单收起来再补上招呼', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const m = createLifeMind({ random: seededRandom(seed), pauseSec: [0, 0] });
      m.restoreMemory(null, NOON);
      // 头顶放不下话：平时会走开几步再说
      const open = run(m, 40, { choosing: true, peers: [PEER], roomToSpeak: (_key: string, x?: number) => (x ?? 300) > 440 });
      expect(says(open), `种子 ${String(seed)}`).toEqual([]);
      expect(open.filter((r) => r.decision !== null && r.decision.type !== 'pose').map((r) => r.decision?.type), `种子 ${String(seed)}`).toEqual([]);
      expect(poses(open), `种子 ${String(seed)}`).not.toContain('wave');
      expect(says(run(m, 6)), `种子 ${String(seed)}`).toContain('line.hello.first');
    }
  });

  it('只是歇着：菜单开多久都坐得住', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const m = met(seed, { pauseSec: [0, 0], personality: { curious: 1 } });
      expect(run(m, 5).length).toBeGreaterThan(0);
      for (const r of run(m, 120, { choosing: true })) expect(['pose', 'sleep', undefined], `种子 ${String(seed)}`).toContain(r.decision?.type);
    }
  });
});

describe('LifeMind：清空记忆，重新认识', () => {
  it('待了很久、刚摸过它、它刚说过话才清空的：摸它照样算数，头一句招呼也照说', () => {
    for (const sec of [60, 600]) {
      const m = met(5);
      run(m, sec);
      m.onInteraction({ type: 'pet', x: 300, y: 760, intensity: 1 }, LOCO);
      for (let i = 0; i < 4; i++) {
        m.onInteraction({ type: 'tap', x: 300, y: 760 }, LOCO);
        run(m, 0.3);
      }
      m.resetMemory();
      const outs = run(m, WELCOME_WITHIN_SEC);
      const hello = outs.findIndex((r) => r.say?.key === 'line.hello.first') * DT;
      // 等“记忆已清空”那句说完
      expect(hello, `待了 ${String(sec)} 秒`).toBeGreaterThanOrEqual(HELLO_AFTER_CLEAR_SEC - 2 * DT);
      expect(hello).toBeLessThan(WELCOME_WITHIN_SEC);
      const before = run(m, DT)[0]?.inspect.drives?.affinity ?? 0;
      for (let i = 0; i < 20; i++) {
        m.onInteraction({ type: 'pet', x: 300, y: 760, intensity: 1 }, LOCO);
        run(m, 1);
      }
      expect((run(m, DT)[0]?.inspect.drives?.affinity ?? 0) - before, `待了 ${String(sec)} 秒`).toBeGreaterThan(10);
    }
  });

  it('待了很久才清空的：照样会站起来四下看看，不用等到又过了那么久', () => {
    for (let seed = 1; seed <= 4; seed++) {
      // 只剩歇着四下看看这一个念头
      const m = met(seed, { personality: { studious: 0 }, builtinRoutines: false, disableIntents: ['restSit', 'sleep', 'visitInterestingElement', 'patrolPlatform', 'followPointer'] });
      run(m, 600);
      m.resetMemory();
      expect(run(m, 120).some((r) => r.decision?.type === 'pose' && r.decision.pose === 'look' && r.inspect.intent === 'idleObserve'), `种子 ${String(seed)}`).toBe(true);
    }
  });

  it('盘上的记忆读得晚：刚接过来的内驱不被交接以前存的盖掉，见过什么照换', () => {
    const saved = { v: 1, drives: { energy: 78, mood: 68, affinity: 25, curiosity: 55 }, affinityPeak: 25, lastInteractionMs: NOON, decayedDays: 0, lastSeenMs: NOON, semanticCounts: { code: 12 }, peers: {}, reunions: 2 };
    const m = met(1);
    m.adoptLiveDrives({ energy: 40, mood: 90, affinity: 61, curiosity: 20 });
    run(m, 1);
    m.refreshMemory(saved, NOON + 2000);
    expect(run(m, DT)[0]?.inspect.drives?.affinity).toBeCloseTo(61, 0);
    expect(m.serializeMemory(NOON + 2000)).toMatchObject({ semanticCounts: { code: 12 }, reunions: 2 });
    // 过了一阵才变的，是别处新写的：照换
    run(m, 60);
    m.refreshMemory(saved, NOON + 62_000);
    expect(run(m, DT)[0]?.inspect.drives?.affinity).toBeCloseTo(25, 0);
  });
});
