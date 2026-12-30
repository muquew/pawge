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
    let both = 0;
    for (let seed = 1; seed <= 24; seed++) {
      const m = createLifeMind({ random: seededRandom(seed) });
      m.restoreMemory(null, NOON);
      touch(m, { type: 'pet', intensity: 1, x: 300, y: 760 });
      const outs = run(m, 30);
      const lines = says(outs);
      expect(lines, String(seed)).toContain('line.hello.first');
      if (lines[0] !== 'line.petted') continue;
      both++;
      const at = outs.flatMap((r, i) => (r.say ? [i * DT] : []));
      expect((at[1] ?? 0) - (at[0] ?? 0), String(seed)).toBeGreaterThan(4.5);
    }
    expect(both).toBeGreaterThan(3);
  });

  it('一来就被点恼了：不转头就笑着打招呼', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const m = createLifeMind({ random: seededRandom(seed) });
      m.restoreMemory(null, NOON);
      for (let i = 0; i < 4; i++) {
        tap(m);
        run(m, 0.25);
      }
      expect(says(run(m, 15)), String(seed)).not.toContain('line.hello.first');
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

  it('正晕着、正生气的时候同伴走到跟前：晕完了也不笑着去挥手，气消了也不突然转身招呼', () => {
    const peer: PetPeerInfo = { slotId: 's2', petId: 'chameleon', x: 420, y: 800, facing: -1, stance: 'grounded', anchorPlatformId: entityId('ground'), action: 'idle', expression: 'neutral', bounds: null };
    for (let seed = 1; seed <= 6; seed++) {
      const m = met(seed);
      run(m, 1);
      touch(m, { type: 'grabStart', x: 300, y: 760 });
      run(m, 1, { ...LOCO, stance: 'dragged' });
      touch(m, { type: 'throwRelease', x: 300, y: 600, vx: 1600, vy: 0 });
      run(m, 0.6, AIR);
      const outs = run(m, 60, LOCO, createSnapshot(), [peer]);
      const seen = does(outs).filter((a) => a !== 'idle');
      expect(seen[0], String(seed)).toBe('dizzy');
      expect(outs.findIndex((r) => /greet|peer|wave/i.test(r.inspect.action)), `${String(seed)} ${seen.join()}`).toBe(-1);
      expect(outs.filter((r) => r.expression === 'annoyed').length * DT, String(seed)).toBeGreaterThan(8);
    }
  });
});

describe('LifeMind：被扔以后', () => {
  const HARD: StageInteractionEvent = { type: 'throwRelease', x: 300, y: 600, vx: 1600, vy: 0 };
  const FRIEND: PetPeerInfo = { slotId: 's2', petId: 'chameleon', x: 420, y: 800, facing: -1, stance: 'grounded', anchorPlatformId: entityId('ground'), action: 'idle', expression: 'neutral', bounds: null };
  const thrown = (seed: number): LifeMind => {
    const m = met(seed, { gestures: TIDY });
    run(m, 1);
    touch(m, { type: 'grabStart', x: 300, y: 760 });
    run(m, 0.5, { ...LOCO, stance: 'dragged' });
    touch(m, HARD, AIR);
    return m;
  };
  const faces = (outs: Out[]): string[] => outs.flatMap((r, i) => (r.expression !== outs[i - 1]?.expression ? [r.expression] : []));

  it('被扔出去、还在外面就叫它睡：回来落了地接着睡，不起来瞪一眼再闭着眼站在那儿', () => {
    for (const phase of ['out', 'peeking', 'back'] as const) {
      const m = met(1);
      touch(m, HARD);
      run(m, 0.3, { ...AIR, flung: 'flying' });
      run(m, 1, { ...AIR, x: 1700, flung: phase, offscreenDurationSec: 1 });
      m.sleep();
      const after = [...run(m, 2, { ...AIR, x: 1270, flung: 'peeking', offscreenDurationSec: 1 }), ...run(m, 0.4, { ...AIR, x: 1200, flung: 'back' }), ...run(m, 20, { ...LOCO, x: 1180, flung: null })];
      expect(after.filter((r) => r.decision?.type === 'pose'), phase).toEqual([]);
    }
  });

  it('飞出了窗口：在外面缓过来，探头、跳回来都板着脸；落稳了先瞪人、再收拾自己，不补演一段晕', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const m = thrown(seed);
      run(m, 0.3, { ...AIR, flung: 'flying' });
      const away = [
        ...run(m, 4, { ...AIR, x: 1700, flung: 'out', offscreenDurationSec: 1 }),
        ...run(m, 2, { ...AIR, x: 1270, flung: 'peeking', offscreenDurationSec: 1 }),
        ...run(m, 0.4, { ...AIR, x: 1200, flung: 'back' }),
      ];
      expect(faces(away.slice(2)), String(seed)).toEqual(['annoyed']);
      const back = run(m, 14, { ...LOCO, x: 1180, flung: null }, createSnapshot(), [{ ...FRIEND, x: 1100 }]);
      expect(does(back).filter((a) => a !== 'idle').slice(0, 2), String(seed)).toEqual(['glare', 'tidy']);
      expect(does(back), String(seed)).not.toContain('dizzy');
      expect(faces(back), String(seed)).toEqual(['annoyed']);
    }
  });

  it('自己从底边掉了出去（页面收走了脚下的卡片）：回来先四下看看，不板着脸，也不接着刚才的事做', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const m = met(seed, { gestures: TIDY });
      run(m, 20);
      run(m, 0.4, { ...AIR, flung: 'flying' });
      const away = [...run(m, 0.8, { ...AIR, y: 960, flung: 'out', offscreenDurationSec: 1 }), ...run(m, 1.3, { ...AIR, y: 840, flung: 'peeking', offscreenDurationSec: 1 }), ...run(m, 0.5, { ...AIR, flung: 'back' })];
      expect(faces(away.slice(2)), String(seed)).toEqual(['surprised', 'curious']);
      const back = run(m, 5, { ...LOCO, flung: null });
      expect(does(back).filter((a) => a !== 'idle')[0], String(seed)).toBe('lookAround');
      expect(faces(back), String(seed)).not.toContain('annoyed');
    }
  });

  it('气要消透了才算过去：脸色只变一回，不在气和没气之间来回跳；没消气不挥手、不逛、不耍把戏', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const m = thrown(seed);
      run(m, 0.6, AIR);
      const outs = run(m, 90, LOCO, createSnapshot(), [FRIEND]);
      const runs = faces(outs);
      expect(runs.filter((e) => e === 'annoyed'), `${String(seed)} ${runs.join()}`).toHaveLength(1);
      const from = outs.findIndex((r) => r.expression === 'annoyed');
      const until = outs.findIndex((r, i) => i > from && r.expression !== 'annoyed');
      expect((until - from) * DT, String(seed)).toBeGreaterThan(15);
      const busy = outs.slice(0, until).filter((r) => r.decision !== null && r.decision.type !== 'pose' && r.decision.type !== 'sleep');
      expect(busy.map((r) => r.decision?.type), String(seed)).toEqual([]);
    }
  });

  it('正气着的时候摸它：先松一松脸，消了气才陶醉', () => {
    const m = thrown(1);
    run(m, 0.6, AIR);
    run(m, 6);
    const outs: Out[] = [];
    for (let i = 0; i < 8 / DT; i++) {
      if (i % 4 === 0) touch(m, { type: 'pet', intensity: 1, x: 300, y: 760 });
      outs.push(...run(m, DT));
    }
    const seen = faces(outs);
    expect(seen[0]).toBe('annoyed');
    expect(seen.at(-1)).toBe('love');
    expect(outs.findIndex((r) => r.expression === 'love') * DT).toBeGreaterThan(0.9);
  });

  it('扔出去回来正瞪着人、气呼呼收拾着，这时候摸它：脸松下来就不再板回去，一直松到陶醉', () => {
    const all: string[] = [];
    for (let seed = 1; seed <= 6; seed++) {
      for (const wait of [0.3, 0.8, 1.6, 2.4]) {
        const m = thrown(seed);
        run(m, 0.3, { ...AIR, flung: 'flying' });
        run(m, 5, { ...AIR, x: 1700, flung: 'out', offscreenDurationSec: 1 });
        run(m, 2, { ...AIR, x: 1270, flung: 'peeking', offscreenDurationSec: 1 });
        run(m, 0.4, { ...AIR, x: 1200, flung: 'back' });
        // 画出来的脸：大脑在反应的时候听大脑的，不然是手上这个姿势自己带的
        let own = { face: null as string | null, left: 0 };
        const shown: string[] = [];
        const see = (outs: Out[]): void => {
          for (const r of outs) {
            own = r.decision ? (r.decision.type === 'pose' ? { face: r.decision.expression, left: r.decision.durationSec } : { face: null, left: 0 }) : { ...own, left: own.left - DT };
            shown.push(r.reacting === true || own.left <= 0 ? r.expression : (own.face ?? r.expression));
          }
        };
        see(run(m, wait));
        shown.length = 0;
        for (let i = 0; i < 10 / DT; i++) {
          if (i % 2 === 0) touch(m, { type: 'pet', intensity: 1, x: 300, y: 760 });
          see(run(m, DT));
        }
        all.push(shown.filter((e, i) => e !== shown[i - 1]).join());
      }
    }
    expect(all.filter((faces) => (faces.match(/annoyed/g) ?? []).length > 1 || !faces.endsWith('love'))).toEqual([]);
  });

  it('同伴摔晕了：吃一惊看过去，不笑着朝它挥手；坐着的接着坐', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const m = met(seed);
      run(m, 3);
      const hurt = { ...FRIEND, action: 'dizzy', expression: 'dizzy' };
      const outs = [...run(m, 2.5, LOCO, createSnapshot(), [hurt]), ...run(m, 6, LOCO, createSnapshot(), [{ ...FRIEND, expression: 'shy' }])];
      expect(does(outs).filter((a) => a !== 'idle')[0], String(seed)).toBe('worry');
      expect(outs[1]?.expression, String(seed)).toBe('surprised');
      expect(poses(outs), String(seed)).not.toContain('wave');
    }
  });

  it('轻轻松手却掉下去老远：是没放住，不当成放好了去高兴', () => {
    const drop = (y: number): string[] => {
      const m = met(1, { gestures: TIDY });
      run(m, 1);
      touch(m, { type: 'grabStart', x: 300, y: 760 });
      run(m, 1.5, { ...LOCO, stance: 'dragged' });
      touch(m, { type: 'throwRelease', x: 300, y, vx: 0, vy: 0 }, { ...LOCO, stance: 'dragged', y });
      run(m, 0.4, { ...AIR, y });
      return does(run(m, 4)).filter((a) => a !== 'idle');
    };
    expect(drop(780)[0]).toBe('putDown');
    expect(drop(560)[0]).toBe('bumped');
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

describe('LifeMind：哄它', () => {
  const POINTER = createSnapshot({ signals: { pointer: { x: 310, y: 770, speed: 0, insideViewport: true } } });
  /** 戳到它背过身去 */
  const sulking = (seed: number, cfg: MindConfig = {}): LifeMind => {
    const m = met(seed, { gestures: TIDY, coolingFace: 'x-glum', ...cfg });
    run(m, 0.5);
    for (let i = 0; i < 6; i++) {
      tap(m);
      run(m, 0.45);
    }
    for (let i = 0; i < 40 && run(m, DT)[0]?.inspect.action !== 'sulk'; i++);
    return m;
  };
  const stroke = (m: LifeMind, sec: number): Out[] => {
    const outs: Out[] = [];
    for (let i = 0; i < sec / DT; i++) {
      if (i % 2 === 0) touch(m, { type: 'pet', intensity: 1, x: 300, y: 760 });
      outs.push(...run(m, DT, LOCO, POINTER));
    }
    return outs;
  };
  const faces = (outs: Out[]): string[] => outs.map((r) => r.expression).filter((e, i, all) => e !== all[i - 1]);

  it('气得背过身去了，摸它一会儿就转回来看着人，不拿背对着人摸上好几秒；消了气才陶醉', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const m = sulking(seed);
      const outs = stroke(m, 6);
      const turned = outs.findIndex((r) => r.decision?.type === 'pose');
      expect(turned * DT, String(seed)).toBeGreaterThan(0.8);
      expect(turned * DT, String(seed)).toBeLessThan(1.2);
      expect(outs[turned]?.decision).toMatchObject({ pose: 'look', expression: 'x-glum', gaze: { x: 310, y: 770 } });
      expect(faces(outs), String(seed)).toEqual(['annoyed', 'x-glum', 'love']);
      expect(poses(outs)).not.toContain('turnAway');
    }
  });

  it('怕生的一恼就背过身去：也一样哄得回来', () => {
    const m = met(1, { personality: { shy: 0.9 } });
    run(m, 0.5);
    const poked: Out[] = [];
    for (let i = 0; i < 4; i++) {
      tap(m);
      poked.push(...run(m, 0.3));
    }
    expect(poses(poked).at(-1)).toBe('turnAway');
    expect(poses(stroke(m, 1.4))[0]).toBe('look');
  });

  it('哄到一半手就离开：松下来的脸不又板回去，也不忽然笑起来再闷回去，一路慢慢平复', () => {
    for (const sec of [1.1, 1.6, 2.3]) {
      const m = sulking(2);
      const seen = faces([...stroke(m, sec), ...run(m, 60)]).filter((e) => e !== 'focused' && e !== 'sleepy' && e !== 'curious' && e !== 'neutral');
      expect(seen.slice(0, 2), String(sec)).toEqual(['annoyed', 'x-glum']);
      expect(seen.lastIndexOf('annoyed'), `${String(sec)} ${seen.join()}`).toBe(0);
      expect(seen.lastIndexOf('x-glum'), `${String(sec)} ${seen.join()}`).toBe(1);
    }
  });

  it('哄得松了脸，又戳它一下：脸马上板回来，要从头哄起', () => {
    const m = sulking(3);
    expect(stroke(m, 1.2).at(-1)?.expression).toBe('x-glum');
    tap(m);
    expect(run(m, DT)[0]?.expression).toBe('annoyed');
    expect(stroke(m, 0.6).every((r) => r.expression === 'annoyed')).toBe(true);
    expect(stroke(m, 0.6).at(-1)?.expression).toBe('x-glum');
  });

  it('摸到陶醉了就是和好了：手离开以后不又闷起来', () => {
    const m = sulking(4);
    const outs = stroke(m, 5);
    const at = outs.findIndex((r) => r.expression === 'love');
    expect(at).toBeGreaterThan(0);
    const again = sulking(4);
    stroke(again, at * DT + 0.1);
    expect(faces(run(again, 30))).not.toContain('x-glum');
  });
});

describe('LifeMind：晕着、出着窗口的时候哄它', () => {
  const COZY = { gestures: TIDY, coolingFace: 'x-glum' };
  const stroke = (m: LifeMind, sec: number, loco: LocomotionSnapshot = LOCO): Out[] => {
    const outs: Out[] = [];
    for (let i = 0; i < sec / DT; i++) {
      if (i % 2 === 0) touch(m, { type: 'pet', intensity: 1, x: 300, y: 760 }, loco);
      outs.push(...run(m, DT, loco));
    }
    return outs;
  };
  const faces = (outs: Out[]): string[] => outs.map((r) => r.expression).filter((e, i, all) => e !== all[i - 1]);
  const flung = (seed: number, vx: number): LifeMind => {
    const m = met(seed, COZY);
    run(m, 1);
    touch(m, { type: 'grabStart', x: 300, y: 760 });
    run(m, 0.6, { ...LOCO, stance: 'dragged' });
    touch(m, { type: 'throwRelease', x: 300, y: 600, vx, vy: 0 });
    return m;
  };

  it('摔晕了去摸它：该晕多久还晕多久，晕完了松下脸来，再陶醉；不摸多久晕多久', () => {
    const m = flung(1, 1600);
    run(m, 0.6, AIR);
    run(m, 0.6);
    const outs = stroke(m, 9);
    const over = outs.findLastIndex((r) => r.expression === 'dizzy') * DT;
    expect(over).toBeLessThan(3.5);
    expect(faces(outs)).toEqual(['dizzy', 'x-glum', 'love']);
  });

  it('刚叫醒、懒腰还没伸完就摸它：伸完接着陶醉', () => {
    const m = met(1, COZY);
    m.sleep();
    run(m, 5);
    tap(m);
    run(m, 0.3);
    const outs = stroke(m, 6);
    expect(does(outs)).toContain('petted');
  });

  it('晕着的时候戳了它几下，后来哄好了：不过后又冒出来嫌人戳它', () => {
    const m = flung(2, 1600);
    run(m, 0.6, AIR);
    run(m, 0.6);
    for (let i = 0; i < 3; i++) {
      tap(m);
      run(m, 0.3);
    }
    const outs = [...stroke(m, 6), ...run(m, 12)];
    expect(does(outs)).not.toContain('pokedAnnoyed');
    expect(says(outs)).not.toContain('line.poked.annoyed');
  });

  it('生着气让人放到窗口外面：探头、跳回来都还板着脸，不先好奇一下、站稳了又板起来', () => {
    const m = met(3, COZY);
    run(m, 0.5);
    for (let i = 0; i < 5; i++) {
      tap(m);
      run(m, 0.42);
    }
    touch(m, { type: 'grabStart', x: 300, y: 760 });
    run(m, 2, { ...LOCO, stance: 'dragged' });
    touch(m, { type: 'throwRelease', x: 300, y: 600, vx: 0, vy: 0 });
    run(m, 0.2, { ...AIR, flung: 'flying' });
    run(m, 1.5, { ...AIR, x: 1400, flung: 'out', offscreenDurationSec: 1 });
    const outs = [...run(m, 1.5, { ...AIR, x: 1270, flung: 'peeking', offscreenDurationSec: 1 }), ...run(m, 0.4, { ...AIR, flung: 'back' }), ...run(m, 3)];
    expect(new Set(outs.map((r) => r.expression))).toEqual(new Set(['annoyed']));
  });

  it('晕着的时候摸一下、马上又戳它几下：刚才那一下不算哄好，缓过来照样恼', () => {
    const m = flung(2, 1600);
    run(m, 0.6, AIR);
    run(m, 0.6);
    stroke(m, 0.5);
    const outs: Out[] = [];
    for (let i = 0; i < 4; i++) {
      tap(m);
      outs.push(...run(m, 0.3));
    }
    outs.push(...run(m, 6));
    expect(does(outs)).toContain('pokedAnnoyed');
    expect(faces(outs).at(-1)).toBe('annoyed');
  });

  it('戳恼了又摸到陶醉，再轻轻戳一下：当成平常的一下，抬头看看，不笑着背过身去', () => {
    const m = met(3, COZY);
    run(m, 0.5);
    for (let i = 0; i < 4; i++) {
      tap(m);
      run(m, 0.35);
    }
    expect(faces(stroke(m, 6)).at(-1)).toBe('love');
    tap(m);
    const outs = run(m, 6);
    expect(does(outs)).toContain('tapLook');
    expect(does(outs)).not.toContain('sulk');
    expect(outs[0]?.expression).toBe('surprised');
  });

  it('正闷着气，让人放到窗口外面：回来一路闷着，不在落地张望的时候好奇一下又闷回去', () => {
    const m = met(3, COZY);
    run(m, 0.5);
    for (let i = 0; i < 4; i++) {
      tap(m);
      run(m, 0.42);
    }
    for (let i = 0; i < 90 && run(m, 0.5).at(-1)?.expression !== 'x-glum'; i++);
    touch(m, { type: 'grabStart', x: 300, y: 760 });
    run(m, 1, { ...LOCO, stance: 'dragged' });
    touch(m, { type: 'throwRelease', x: 300, y: 600, vx: 0, vy: 0 });
    run(m, 0.2, { ...AIR, flung: 'flying' });
    run(m, 0.6, { ...AIR, x: 1400, flung: 'out', offscreenDurationSec: 1 });
    const outs = [...run(m, 1, { ...AIR, x: 1270, flung: 'peeking', offscreenDurationSec: 1 }), ...run(m, 0.4, { ...AIR, flung: 'back' }), ...run(m, 2.5)];
    expect(does(outs)).toContain('lookAround');
    expect(faces(outs)).toEqual(['x-glum']);
  });

  it('甩出去了，探着头就让人哄好了：松着脸回来，不一路瞪着、落了地忽然笑', () => {
    const m = flung(4, 1600);
    run(m, 0.2, { ...AIR, flung: 'flying' });
    run(m, 5, { ...AIR, x: 1700, flung: 'out', offscreenDurationSec: 1 });
    const peek = { ...AIR, x: 1270, flung: 'peeking', offscreenDurationSec: 1 } as const;
    const outs = [...run(m, 0.4, peek), ...stroke(m, 5, peek), ...run(m, 0.4, { ...AIR, flung: 'back' }), ...run(m, 3)];
    const seen = faces(outs);
    expect(seen[0]).toBe('annoyed');
    expect(seen[1], seen.join()).toBe('x-glum');
    expect(seen.lastIndexOf('annoyed'), seen.join()).toBe(0);
  });

  it('哄得松了脸，再轻轻拎起来：手里也还是松着的脸，不又瞪人', () => {
    const m = met(5, COZY);
    run(m, 0.5);
    for (let i = 0; i < 6; i++) {
      tap(m);
      run(m, 0.42);
    }
    expect(stroke(m, 1.4).at(-1)?.expression).toBe('x-glum');
    touch(m, { type: 'grabStart', x: 300, y: 760 });
    expect(faces(run(m, 3, { ...LOCO, stance: 'dragged' }))).toEqual(['surprised', 'x-glum']);
  });

  it('刚摸过就连着戳恼它：不因为手还热着，过一会儿自己就软下来', () => {
    const m = met(6, { ...COZY, personality: { shy: 0.9 } });
    run(m, 0.5);
    stroke(m, 0.4);
    for (let i = 0; i < 4; i++) {
      tap(m);
      run(m, 0.3);
    }
    const outs = run(m, 4);
    expect(does(outs)).not.toContain('softened');
    expect(new Set(outs.map((r) => r.expression))).toEqual(new Set(['shy']));
  });

  it('气刚消、还闷着，让人好好放下：收拾自己也是闷着的脸，不笑一下又闷回去', () => {
    const m = flung(7, 1600);
    run(m, 0.6, AIR);
    let glum = false;
    for (let i = 0; i < 1200 && !glum; i++) glum = run(m, DT)[0]?.expression === 'x-glum';
    expect(glum).toBe(true);
    touch(m, { type: 'grabStart', x: 300, y: 760 });
    run(m, 1.4, { ...LOCO, stance: 'dragged' });
    touch(m, { type: 'throwRelease', x: 300, y: 600, vx: 0, vy: 0 });
    const outs = run(m, 4);
    expect(does(outs)).toContain('putDown');
    expect(outs.find((r) => r.decision?.type === 'pose' && r.decision.pose === TIDY.tidy.pose)?.decision).toMatchObject({ expression: 'x-glum' });
    expect(outs.map((r) => r.expression)).not.toContain('happy');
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

  it('扔得不重，可是一回接一回：头两回还是愣一下、抬头看，再来就板起脸，气呼呼收拾；隔很久才来一回的不恼', () => {
    const m = met(1, { gestures: TIDY });
    run(m, 1);
    const faces = [1, 2, 3].map(() => {
      fling(m, 700);
      return run(m, 6);
    });
    expect(faces.map((outs) => outs.some((r) => r.expression === 'annoyed'))).toEqual([false, false, true]);
    expect(does(faces[2] ?? []).filter((a) => a !== 'idle')).toEqual(['bumped', 'lookUp', 'tidy']);
    const calm = met(1, { gestures: TIDY });
    for (let i = 0; i < 4; i++) {
      run(calm, 50);
      fling(calm, 700);
      expect(run(calm, 6).some((r) => r.expression === 'annoyed'), String(i)).toBe(false);
    }
  });

  it('拎一阵好好放下的：收拾一下，没有收拾动作的宠物看看是谁；碰一下就松手的不算', () => {
    for (const [cfg, pose] of [[{ gestures: TIDY }, TIDY.tidy.pose], [{}, 'look']] as const) {
      const m = met(1, cfg);
      run(m, 1);
      fling(m, 0);
      const outs = run(m, 4);
      expect(does(outs).filter((a) => a !== 'idle')).toEqual(['putDown']);
      expect(outs.find((r) => r.decision?.type === 'pose')?.decision).toMatchObject({ pose });
    }
  });

  it('正收拾着、没来得及看要挪去哪，身子就已经挪完了：不回头补看那一眼', () => {
    const m = met(1, { gestures: TIDY });
    run(m, 1);
    fling(m, 0);
    const outs = [...run(m, 1), ...run(m, 0.5, { ...LOCO, stirring: { x: 500, y: 760 } }), ...run(m, 1, WALK), ...run(m, 5, { ...LOCO, x: 420 })];
    expect(does(outs)).toContain('putDown');
    expect(does(outs)).not.toContain('notice');
  });

  it('访客亲手放进留白区的留下；自己走开了再进去、别的回避区，照样几秒内离开', () => {
    const card = entityId('card');
    const page = (reason: 'keepClear' | 'input') => createSnapshot({ avoidZones: [{ id: entityId('zone'), rect: { x: 200, y: 500, width: 200, height: 300 }, reason }] });
    const on: LocomotionSnapshot = { ...LOCO, x: 300, y: 600, anchorPlatformId: card };
    const leaves = (m: LifeMind, reason: 'keepClear' | 'input'): boolean => run(m, 14, on, page(reason)).some((r) => r.inspect.intent === 'evadeAvoidZone');
    const put = (seed: number): LifeMind => {
      const m = met(seed);
      run(m, 5);
      touch(m, { type: 'grabStart', x: 300, y: 800 });
      run(m, 1, { ...LOCO, stance: 'dragged', y: 590, anchorPlatformId: null });
      touch(m, { type: 'throwRelease', x: 300, y: 590, vx: 0, vy: 0 }, { ...LOCO, stance: 'dragged', y: 590, anchorPlatformId: null });
      run(m, 0.2, { ...AIR, y: 595, anchorPlatformId: null });
      return m;
    };
    for (let seed = 1; seed <= 6; seed++) {
      expect(leaves(put(seed), 'keepClear'), `第 ${String(seed)} 回`).toBe(false);
      expect(leaves(put(seed), 'input'), `第 ${String(seed)} 回，输入框`).toBe(true);
      const hopped = put(seed);
      run(hopped, 1, on);
      run(hopped, 0.6, { ...AIR, x: 300, y: 560, anchorPlatformId: null });
      expect(leaves(hopped, 'keepClear'), `第 ${String(seed)} 回，原地蹦了一下还落在那儿`).toBe(false);
      const m = put(seed);
      run(m, 1, on);
      run(m, 1);
      expect(leaves(m, 'keepClear'), `第 ${String(seed)} 回，走开又回来`).toBe(true);
    }
  });
});

describe('LifeMind：快待不下去的地方', () => {
  it('访客放它来的、压着字的地方，还有几秒就得走：站着等，不刚坐下翻开书又起来走；待得久的照常坐', () => {
    let sat = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const seated = (leavingInSec: number | null): boolean => {
        const outs = run(met(seed), 40, { ...LOCO, leavingInSec });
        return poses(outs).some((p) => ['sit', 'read', 'lie'].includes(p));
      };
      expect(seated(5), String(seed)).toBe(false);
      if (seated(null) && seated(20)) sat++;
    }
    expect(sat).toBeGreaterThan(8);
  });
});
