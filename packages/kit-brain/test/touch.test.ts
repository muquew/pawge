import type { LocomotionSnapshot, MindAdapter, PageSnapshot, PetPeerInfo, StageInteractionEvent } from '@pawge/contracts';
import { createSnapshot, entityId, seededRandom } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createLifeMind, HELLO_ROOM_SEC, type LifeMind } from '../src/index.js';

type Out = ReturnType<MindAdapter['step']>;
type MindConfig = Parameters<typeof createLifeMind>[0];

const LOCO: LocomotionSnapshot = {
  x: 300, y: 800, vx: 0, vy: 0, facing: 1, gaitPhase: 0, stance: 'grounded', groundDistancePx: 0,
  anchorPlatformId: entityId('ground'), scrollParentId: null, peekOccluderId: null, inTransit: false, offscreenDurationSec: 0,
  squashStretch: { sx: 1, sy: 1, tiltRad: 0 },
};
const AIR: LocomotionSnapshot = { ...LOCO, stance: 'airborne', y: 500 };
const WALK: LocomotionSnapshot = { ...LOCO, vx: 60, inTransit: true };
const TIDY = { poked: { pose: 'x-shrug', sec: 1.5 }, tidy: { pose: 'x-tidy', sec: 2.4 } };
const DT = 0.05;
/** 一个真的日期（2027 年），记忆里的时刻都从它算起 */
const NOON = 1_800_000_000_000;

function met(seed: number, cfg: MindConfig = {}, lastSeenMs = NOON): LifeMind {
  const m = createLifeMind({ random: seededRandom(seed), ...cfg });
  m.restoreMemory({ v: 1, drives: { energy: 78, mood: 68, affinity: 25, curiosity: 55 }, affinityPeak: 25, lastInteractionMs: lastSeenMs, decayedDays: 0, lastSeenMs, semanticCounts: {}, peers: {}, reunions: 0 }, NOON + 1000);
  return m;
}

function run(m: LifeMind, sec: number, loco: LocomotionSnapshot = LOCO, snapshot: PageSnapshot = createSnapshot(), peers: PetPeerInfo[] = []): Out[] {
  return Array.from({ length: Math.round(sec / DT) }, () => m.step(DT, { snapshot, loco, peers, localHour: 14, reducedMotion: false, availableSkills: [] }));
}
const touch = (m: LifeMind, e: StageInteractionEvent, loco: LocomotionSnapshot = LOCO): void => m.onInteraction(e, loco);
const tap = (m: LifeMind): void => touch(m, { type: 'tap', x: 300, y: 760 });
const does = (outs: Out[]): string[] => outs.flatMap((r, i) => (r.inspect.action !== outs[i - 1]?.inspect.action ? [r.inspect.action] : []));
const poses = (outs: Out[]): string[] => outs.flatMap((r) => (r.decision?.type === 'pose' ? [r.decision.pose] : []));
const says = (outs: Out[]): string[] => outs.flatMap((r) => (r.say ? [r.say.key] : []));
/** 跑到它坐下（或看书、趴着）为止 */
function untilSeated(m: LifeMind): string {
  for (let t = 0; t < 600; t += DT) {
    const r = run(m, DT)[0];
    if (r?.decision?.type === 'pose' && ['sit', 'read', 'lie'].includes(r.decision.pose)) return r.inspect.action;
  }
  throw new Error('一直没坐下');
}

describe('LifeMind：打招呼', () => {
  it('挥手（欢呼）做满两秒多，不一帧就被别的念头顶掉；之后站着缓一缓', () => {
    for (let seed = 1; seed <= 12; seed++) {
      for (const [who, action, pose] of [[createLifeMind({ random: seededRandom(seed) }), 'hello', 'wave'], [met(seed, {}, NOON - 3 * 86_400_000), 'reunion', 'cheer']] as const) {
        if (action === 'hello') who.restoreMemory(null, NOON);
        const outs = run(who, 14);
        const n = outs.filter((r) => r.inspect.action === action).length * DT;
        expect(n, `${action} ${String(seed)}`).toBeGreaterThan(2.4);
        expect(poses(outs)[0]).toBe(pose);
        const after = outs.slice(outs.findLastIndex((r) => r.inspect.action === action) + 1);
        expect(after.slice(0, 4 / DT).every((r) => r.decision === null)).toBe(true);
      }
    }
  });

  it('还没落地、正滚着的时候不开口：站稳了才说', () => {
    const m = createLifeMind({ random: seededRandom(3) });
    m.restoreMemory(null, NOON);
    expect(says(run(m, 3, AIR))).toEqual([]);
    expect(says(run(m, 1))).toEqual([]);
    expect(says(run(m, 1))).toEqual(['line.hello.first']);
  });

  it('隔了几天回来认得出；旧版记的不是日期，不当成隔了五十年', () => {
    expect(says(run(met(2, {}, NOON - 3 * 86_400_000), 5))).toContain('line.hello.again');
    expect(says(run(met(2, {}, NOON - 60_000), 5))).not.toContain('line.hello.again');
    const old = met(2, {}, 86_400);
    expect(says(run(old, 5))).not.toContain('line.hello.again');
    expect(run(old, 1).at(-1)?.inspect.drives?.affinity).toBeGreaterThan(20);
  });
});

describe('LifeMind：什么时候不打招呼', () => {
  const field = entityId('password');
  const box = { id: field, rect: { x: 0, y: 0, width: 200, height: 30 }, reason: 'sensitiveInput' as const };
  it.each([
    ['弹窗开着', createSnapshot({ viewport: { modalActive: true } })],
    ['正在填密码', createSnapshot({ avoidZones: [box], signals: { focusedAvoidZoneId: field } })],
  ])('%s：先等着，过去了再补上，手势和话都不丢', (_why, snap) => {
    for (const [who, pose, line] of [[createLifeMind({ random: seededRandom(1) }), 'wave', 'line.hello.first'], [met(1, {}, NOON - 3 * 86_400_000), 'cheer', 'line.hello.again']] as const) {
      if (pose === 'wave') who.restoreMemory(null, NOON);
      const during = run(who, 12, LOCO, snap);
      expect([...poses(during), ...says(during)]).not.toContain(pose);
      expect(says(during)).not.toContain(line);
      const after = run(who, 12);
      expect(poses(after)).toContain(pose);
      expect(says(after)).toContain(line);
    }
  });

  it('刚说过别的话：隔几秒再打招呼，那一句不会被咽下去', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const m = createLifeMind({ random: seededRandom(seed) });
      m.restoreMemory(null, NOON);
      const outs: Out[] = [];
      for (let i = 0; i < 4; i++) {
        tap(m);
        outs.push(...run(m, 0.25));
      }
      outs.push(...run(m, 30));
      const lines = says(outs);
      expect(lines.length, String(seed)).toBeGreaterThan(1);
      expect(lines, String(seed)).toContain('line.hello.first');
      const at = outs.flatMap((r, i) => (r.say ? [i * DT] : []));
      expect((at[1] ?? 0) - (at[0] ?? 0), String(seed)).toBeGreaterThan(4.5);
    }
  });

  it('头顶放不下话：不白挥手，挪到最近放得下的地方再说；整块台面都放不下的，等够了只挥挥手', () => {
    const snapshot = createSnapshot();
    const go = (m: LifeMind, sec: number, loco: LocomotionSnapshot, room: (x: number) => boolean): Out[] =>
      Array.from({ length: Math.round(sec / DT) }, () => m.step(DT, { snapshot, loco, peers: [], localHour: 14, reducedMotion: false, availableSkills: [], roomToSpeak: (key, x) => key !== 'line.hello.first' || room(x ?? loco.x) }));
    const m = createLifeMind({ random: seededRandom(1) });
    m.restoreMemory(null, NOON);
    const first = go(m, 4, LOCO, (x) => x > 440);
    expect([...says(first), ...poses(first)]).toEqual([]);
    const walks = first.flatMap((r) => (r.decision?.type === 'wanderPlatform' ? [r.decision] : []));
    const seg = snapshot.platforms.find((p) => p.id === LOCO.anchorPlatformId)?.walkableSegments[0] ?? [0, 0];
    expect(walks).toHaveLength(1);
    const to = seg[0] + (seg[1] - seg[0]) * (walks[0]?.offsetRatio ?? 0);
    expect(to).toBeGreaterThan(440);
    expect(to).toBeLessThan(540);
    go(m, 1, { ...WALK, x: 400 }, (x) => x > 440);
    expect(says(go(m, 3, { ...LOCO, x: to }, (x) => x > 440))).toEqual(['line.hello.first']);

    const stuck = createLifeMind({ random: seededRandom(1) });
    stuck.restoreMemory(null, NOON);
    expect(says(go(stuck, HELLO_ROOM_SEC - 1, LOCO, () => false))).not.toContain('line.hello.first');
    expect(says(go(stuck, 20, LOCO, () => false))).toContain('line.hello.first');
  });

  it('一来就碰见同伴：先跟访客打招呼，再跟同伴挥手', () => {
    const peer: PetPeerInfo = { slotId: 's2', petId: 'chameleon', x: 420, y: 800, facing: -1, stance: 'grounded', anchorPlatformId: entityId('ground'), action: 'idle', expression: 'neutral', bounds: null };
    for (let seed = 1; seed <= 6; seed++) {
      const m = createLifeMind({ random: seededRandom(seed) });
      m.restoreMemory(null, NOON);
      const outs = run(m, 20, LOCO, createSnapshot(), [peer]);
      const order = does(outs).filter((id) => id === 'hello' || id === 'greetPeer');
      expect(order.slice(0, 2), String(seed)).toEqual(['hello', 'greetPeer']);
    }
  });

  it('正晕着，同伴走到跟前：晕完再挥手', () => {
    const peer: PetPeerInfo = { slotId: 's2', petId: 'chameleon', x: 420, y: 800, facing: -1, stance: 'grounded', anchorPlatformId: entityId('ground'), action: 'idle', expression: 'neutral', bounds: null };
    for (let seed = 1; seed <= 6; seed++) {
      const m = met(seed);
      run(m, 1);
      touch(m, { type: 'grabStart', x: 300, y: 760 });
      run(m, 1, { ...LOCO, stance: 'dragged' });
      touch(m, { type: 'throwRelease', x: 300, y: 600, vx: 1600, vy: 0 });
      run(m, 0.6, AIR);
      const seen = does(run(m, 12, LOCO, createSnapshot(), [peer])).filter((a) => a !== 'idle');
      expect(seen[0], String(seed)).toBe('dizzy');
      expect(seen.some((a) => /greet|peer|wave/i.test(a)), `${String(seed)} ${seen.join()}`).toBe(true);
    }
  });
});

describe('LifeMind：点它', () => {
  it('一下看过来，接着点就不耐烦，再点就背过身去；每一样都做完', () => {
    const m = met(1, { gestures: TIDY });
    run(m, 0.5); // 还站着
    const outs: Out[] = [];
    for (let i = 0; i < 8; i++) {
      tap(m);
      outs.push(...run(m, 0.25));
    }
    outs.push(...run(m, 9));
    const seen = does(outs).filter((a) => a !== 'idle');
    expect(seen.slice(0, 3)).toEqual(['tapLook', 'pokedAnnoyed', 'sulk']);
    expect(poses(outs)).toContain('x-shrug');
    expect(outs.filter((r) => r.inspect.action === 'sulk').length * DT).toBeGreaterThan(3.8);
  });

  it('只点一下：看过来，之后几秒不忙别的', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const m = met(seed);
      const before = run(m, 20 + seed);
      tap(m);
      const outs = run(m, 6);
      expect(does(outs)[0]).toBe('tapLook');
      const done = outs.findLastIndex((r) => r.inspect.action === 'tapLook');
      // 坐着被点的，看完接着坐，还是原来那个姿势；这不算忙别的
      const seat = poses(before).at(-1);
      expect(outs.slice(done + 1, done + 1 + 4 / DT).every((r) => r.decision === null || r.interruptPriority < 3 || (r.decision.type === 'pose' && r.decision.pose === seat)), String(seed)).toBe(true);
    }
  });
});

describe('LifeMind：摸它', () => {
  it('坐着、看着书的不站起来：只换一张脸，手离开接着坐', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const m = met(seed);
      const at = untilSeated(m);
      const outs: Out[] = [];
      for (let i = 0; i < 8; i++) {
        touch(m, { type: 'pet', intensity: 1, x: 300, y: 760 });
        outs.push(...run(m, 0.25));
      }
      expect(outs.every((r) => r.decision === null && r.inspect.action === at), String(seed)).toBe(true);
      expect(outs.every((r) => r.expression === 'love' && r.reacting === true)).toBe(true);
    }
  });

  it('站着的：享受地摆个姿势，摸多久就摆多久，中途不走开', () => {
    const m = met(4);
    run(m, 1);
    const outs: Out[] = [];
    for (let i = 0; i < 40; i++) {
      touch(m, { type: 'pet', intensity: 1, x: 300, y: 760 });
      outs.push(...run(m, 0.25));
    }
    expect(does(outs).filter((a) => a !== 'idle')).toEqual(['petted']);
    expect(outs.some((r) => r.decision !== null && r.decision.type !== 'pose')).toBe(false);
  });
});

describe('LifeMind：扔出去、放下来', () => {
  const fling = (m: LifeMind, vx: number): Out[] => {
    touch(m, { type: 'grabStart', x: 300, y: 760 });
    run(m, 1, { ...LOCO, stance: 'dragged' });
    touch(m, { type: 'throwRelease', x: 300, y: 600, vx, vy: 0 });
    return run(m, 0.6, AIR);
  };

  it('用力扔：空中吃惊，落地晕一阵，再气鼓鼓收拾好自己，一样接一样', () => {
    const m = met(1, { gestures: TIDY });
    run(m, 1);
    expect(fling(m, 1600).every((r) => r.expression === 'surprised')).toBe(true);
    const outs = run(m, 8);
    expect(does(outs).filter((a) => a !== 'idle').slice(0, 2)).toEqual(['dizzy', 'tidy']);
    expect(outs.find((r) => r.inspect.action === 'tidy')?.expression).toBe('annoyed');
  });

  it('落在不能久站的地方：先晕一阵，再板着脸走开，不一路晕着走；站定了收拾自己，不再晕一回', () => {
    const m = met(1, { gestures: TIDY });
    run(m, 1);
    fling(m, 1600);
    const faces = run(m, 4, WALK).map((r) => r.expression);
    const dizzy = faces.filter((f) => f === 'dizzy').length * DT;
    expect(dizzy).toBeGreaterThan(1.4);
    expect(dizzy).toBeLessThan(1.8);
    expect(new Set(faces)).toEqual(new Set(['dizzy', 'annoyed']));
    expect(faces.lastIndexOf('dizzy')).toBeLessThan(faces.indexOf('annoyed'));
    expect(does(run(m, 5)).filter((a) => a !== 'idle')[0]).toBe('tidy');
  });

  it('扔得不重：愣一下，抬头看是谁', () => {
    const m = met(1, { gestures: TIDY });
    run(m, 1);
    fling(m, 600);
    expect(does(run(m, 5)).filter((a) => a !== 'idle')).toEqual(['bumped', 'lookUp']);
  });

  it('拎一阵好好放下的：收拾一下，没有收拾动作的宠物什么也不做', () => {
    for (const [cfg, want] of [[{ gestures: TIDY }, ['putDown']], [{}, []]] as const) {
      const m = met(1, cfg);
      run(m, 1);
      fling(m, 0);
      expect(does(run(m, 4)).filter((a) => a !== 'idle')).toEqual(want);
    }
  });
});
