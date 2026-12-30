import type { EntityId, LocomotionSnapshot, PageSnapshot, PetPeerInfo } from '@pawge/contracts';
import { createSnapshot, entityId, platform, seededRandom } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { planAirTour } from '../src/air-tour.js';
import { createMotionLocomotion, type MotionLocomotion } from '../src/index.js';
import { runUntil, viewportFor } from './helpers.js';

const ground = platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false });
const id = (s: string): EntityId => entityId(s);

function make(extra: Partial<Parameters<typeof createMotionLocomotion>[0]> = {}): MotionLocomotion {
  return createMotionLocomotion({ heightPx: 72, random: seededRandom(3), ...extra });
}

/** 只给出那一张台面来出生，宠物就站在它上面；之后再用完整快照推进 */
function standOn(l: MotionLocomotion, snap: PageSnapshot, platformId: string): void {
  const vp = viewportFor(snap);
  const only = snap.platforms.filter((p) => p.id === id(platformId));
  l.spawn({ ...snap, platforms: only }, [], vp);
  // 只给出生器看视口底边的地面时宠物先待在画外、再落到地面上：落定前也只给它看这一块
  const r = runUntil(l, (f) => (f < 60 * 5 && l.getState().anchorPlatformId === null ? { ...snap, platforms: only } : snap), vp, (s) => s.stance === 'grounded' && !s.inTransit, { maxSec: 8 });
  expect(r.state.anchorPlatformId).toBe(id(platformId));
}

describe('MotionLocomotion：摇摆步（walkPulse）', () => {
  it('步行速度按步态相位起伏，仍能走到目标；奔跑不受影响', () => {
    const snap = createSnapshot({ platforms: [ground], walls: [] });
    const vp = viewportFor(snap);
    const l = make({ walkPulse: (g) => (g < 0.5 ? 0.3 : 1.6) });
    l.spawn(snap, [], vp);
    runUntil(l, snap, vp, (s) => s.stance === 'grounded' && !s.inTransit, { maxSec: 5 });
    const x0 = l.getState().x;
    const goal = x0 > 640 ? x0 - 300 : x0 + 300;
    l.moveToPoint(goal);
    const speeds = new Set<number>();
    const r = runUntil(l, snap, vp, (s) => {
      if (s.vx !== 0) speeds.add(Math.round(Math.abs(s.vx)));
      return !s.inTransit;
    });
    expect(r.ok).toBe(true);
    expect(r.state.x).toBeCloseTo(goal, 3);
    expect(Math.min(...speeds)).toBeLessThan(40);
    expect(Math.max(...speeds)).toBeGreaterThan(140);

    l.moveToPoint(x0, { speed: 'run' });
    const runSpeeds = new Set<number>();
    runUntil(l, snap, vp, (s) => {
      if (s.vx !== 0) runSpeeds.add(Math.round(Math.abs(s.vx)));
      return !s.inTransit;
    });
    expect(runSpeeds.size).toBe(1);
  });
});

describe('MotionLocomotion：滑翔（glideTo）', () => {
  const a = platform('a', { x: 100, y: 300, width: 200, height: 40 });
  const b = platform('b', { x: 520, y: 400, width: 160, height: 40 });
  const c = platform('c', { x: 900, y: 460, width: 200, height: 40 });

  it('从一张卡片缓缓滑到远处另一张，途中飞过别的卡片不停', () => {
    const snap = createSnapshot({ platforms: [ground, a, b, c], walls: [] });
    const vp = viewportFor(snap);
    const l = make();
    standOn(l, snap, 'a');
    expect(l.glideTo(id('c'))).toBe(true);
    const anchors = new Set<string>();
    const r = runUntil(l, snap, vp, (s) => {
      if (s.anchorPlatformId !== null) anchors.add(s.anchorPlatformId);
      return s.stance === 'grounded' && !s.inTransit;
    });
    expect(r.ok).toBe(true);
    expect(r.state.anchorPlatformId).toBe(id('c'));
    expect(anchors.has(id('b'))).toBe(false);
    // 约 800px 的水平距离按 320px/s 飞，整段不少于 2 秒
    expect(r.frames / 60).toBeGreaterThan(2);
  });

  /** 从 from 飞到 to，记下每一帧在哪儿、朝哪边 */
  function tour(snapOf: (sec: number) => PageSnapshot, from: string, to: string, airSec: number, opts: { anchorRatio?: number } = {}, startX?: number): { frames: LocomotionSnapshot[]; ok: boolean; sec: number } {
    const vp = viewportFor(snapOf(0));
    const l = make();
    standOn(l, snapOf(0), from);
    if (startX !== undefined && l.moveToPoint(startX)) runUntil(l, snapOf(0), vp, (s) => !s.inTransit, { maxSec: 10 });
    expect(l.glideTo(id(to), { ...opts, airSec })).toBe(true);
    const frames: LocomotionSnapshot[] = [];
    const r = runUntil(l, (f) => snapOf(f / 60), vp, (s) => {
      frames.push({ ...s });
      return s.stance === 'grounded' && !s.inTransit;
    }, { maxSec: 20 });
    return { frames, ok: r.ok, sec: r.frames / 60 };
  }
  const flying = (frames: ReadonlyArray<LocomotionSnapshot>): ReadonlyArray<LocomotionSnapshot> => frames.filter((s) => s.stance === 'airborne');

  it('给了 airSec 就先在空中兜一圈：待得差不多久，不出画面，走走停停也没有，最后落在目标上', () => {
    const wide = [a, b, c].map((p) => ({ ...p, rect: { ...p.rect, y: p.rect.y + 150 } }));
    const lower = [platform('a', { x: 100, y: 450, width: 200, height: 40 }), platform('c', { x: 900, y: 610, width: 200, height: 40 })];
    // 目标离窗口顶不到两个身高：圈压扁了照样兜
    const high = [platform('a', { x: 100, y: 450, width: 200, height: 40 }), platform('c', { x: 900, y: 140, width: 200, height: 40 })];
    for (const [from, to, cards] of [['a', 'c', wide], ['c', 'a', wide], ['b', 'c', wide], ['a', 'b', wide], ['c', 'a', lower], ['a', 'c', high]] as const) {
      const snap = createSnapshot({ platforms: [ground, ...cards], walls: [] });
      const { frames, ok, sec } = tour(() => snap, from, to, 6);
      const air = flying(frames);
      const name = `${from} → ${to}`;
      expect(ok, name).toBe(true);
      expect(frames.at(-1)?.anchorPlatformId, name).toBe(id(to));
      expect(sec, name).toBeGreaterThan(4.5);
      expect(sec, name).toBeLessThan(8);
      // 整架纸飞机都在窗口里
      expect(Math.min(...air.map((s) => s.x)), name).toBeGreaterThan(50);
      expect(Math.max(...air.map((s) => s.x)), name).toBeLessThan(1230);
      expect(Math.min(...air.map((s) => s.y)), name).toBeGreaterThan(60);
      // 掉过头：两个方向都飞过
      expect(new Set(air.map((s) => s.facing)).size, name).toBe(2);
      // 一帧挪不了多远，速度也不突变
      for (let i = 2; i < air.length - 1; i++) {
        const p = air[i - 1] as LocomotionSnapshot;
        const q = air[i] as LocomotionSnapshot;
        expect(Math.hypot(q.x - p.x, q.y - p.y), `${name} 第 ${String(i)} 帧`).toBeLessThan(9);
        expect(Math.hypot(q.vx - p.vx, q.vy - p.vy), `${name} 第 ${String(i)} 帧的速度`).toBeLessThan(60);
      }
    }
  });

  it.each([['a', 'c', 6], ['c', 'a', 6], ['b', 'c', 6], ['a', 'c', 0], ['c', 'a', 0]] as const)('%s → %s（在空中待 %i 秒）落下来贴着台面滑一小段、越滑越慢，停在说好的那一点上，不在挨着的那一下钉住', (from, to, airSec) => {
    const snap = createSnapshot({ platforms: [ground, ...[a, b, c].map((p) => ({ ...p, rect: { ...p.rect, y: p.rect.y + 150 } }))], walls: [] });
    const vp = viewportFor(snap);
    const l = make();
    standOn(l, snap, from);
    expect(l.glideTo(id(to), airSec > 0 ? { airSec } : {})).toBe(true);
    let last = l.getState();
    const speeds: number[] = [];
    let touched = -1;
    for (let i = 0; i < 60 * 14 && (touched < 0 || i < touched + 60); i++) {
      const s = l.step(1 / 60, snap, [], vp);
      if (s.stance === 'grounded' && touched < 0 && speeds.length > 30) touched = i;
      speeds.push((s.x - last.x) * 60);
      last = s;
    }
    expect(touched).toBeGreaterThan(0);
    const card = [a, b, c].find((p) => p.id === id(to));
    if (!card) throw new Error('no card');
    expect(last.anchorPlatformId).toBe(id(to));
    expect(last.x).toBeCloseTo(card.rect.x + card.rect.width / 2, 0);
    // 挨着台面以后：一直朝同一边，每一帧只慢一点点，半秒之内停住
    const run = speeds.slice(touched, touched + 40);
    const dir = Math.sign(run[0] ?? 0);
    expect(Math.abs(run[0] ?? 0)).toBeGreaterThan(100);
    for (let i = 1; i < run.length; i++) {
      expect((run[i] ?? 0) * dir).toBeGreaterThanOrEqual(-1e-6);
      expect(Math.abs(run[i] ?? 0)).toBeLessThanOrEqual(Math.abs(run[i - 1] ?? 0) + 1);
      expect(Math.abs((run[i] ?? 0) - (run[i - 1] ?? 0)), `挨着以后第 ${String(i)} 帧`).toBeLessThan(80);
    }
    expect(run[30]).toBeCloseTo(0, 6);
  });

  it('贴着台面滑的时候页面滚了、有了别的去处、或前面坐着同伴：跟着台面走，去别处，停在同伴跟前', () => {
    const cards = (dy: number): PageSnapshot => createSnapshot({ platforms: [ground, ...[a, b, c].map((p) => ({ ...p, rect: { ...p.rect, y: p.rect.y + 150 - dy } }))], walls: [] });
    const vp = viewportFor(cards(0));
    const land = (peers: ReadonlyArray<PetPeerInfo> = []): MotionLocomotion => {
      const l = make();
      standOn(l, cards(0), 'a');
      expect(l.glideTo(id('c'))).toBe(true);
      expect(runUntil(l, cards(0), vp, (s) => s.stance === 'grounded' && !s.inTransit, { maxSec: 6, peers }).ok).toBe(true);
      return l;
    };
    const x = c.rect.x + c.rect.width / 2;
    const scrolled = land();
    scrolled.step(1 / 60, cards(0), [], vp);
    const s = runUntil(scrolled, cards(40), vp, () => false, { maxSec: 0.6 }).state;
    expect(s).toMatchObject({ stance: 'grounded', anchorPlatformId: id('c'), y: c.rect.y + 110 });
    expect(s.x).toBeCloseTo(x, 0);

    const called = land();
    called.moveToPoint(x + 60);
    expect(runUntil(called, cards(0), vp, (q) => !q.inTransit, { maxSec: 3 }).state.x).toBeCloseTo(x + 60, 0);

    // 起飞以后同伴才坐到落点那边去
    const friend: PetPeerInfo = { slotId: 'b', petId: 'p', x: x + 40, y: c.rect.y + 150, facing: -1, stance: 'grounded', anchorPlatformId: id('c'), action: 'sit', expression: 'neutral', bounds: { x: x + 13, y: c.rect.y + 78, width: 54, height: 72 } };
    const met = land([friend]);
    expect(friend.x - runUntil(met, cards(0), vp, () => false, { maxSec: 0.3, peers: [friend] }).state.x).toBeGreaterThan(65);
  });

  it('glideFacing：先说好起飞朝哪一边，和真飞起来的一样；朝前那边排得开就不掉头往后飞', () => {
    const snap = createSnapshot({ platforms: [ground, a, b, c, platform('corner', { x: 1080, y: 500, width: 180, height: 40 })], walls: [] });
    const vp = viewportFor(snap);
    for (const [from, to, want] of [['a', 'c', 1], ['c', 'a', -1], ['corner', 'c', null]] as const) {
      const l = make();
      standOn(l, snap, from);
      const said = l.glideFacing(id(to), { airSec: 6 });
      expect(l.getState().stance, from).toBe('grounded');
      expect(said, from).not.toBeNull();
      if (want !== null) expect(said, from).toBe(want);
      expect(l.glideTo(id(to), { airSec: 6 })).toBe(true);
      runUntil(l, snap, vp, () => false, { maxSec: 0.3 });
      expect(l.getState().facing, from).toBe(said);
      expect(Math.sign(l.getState().vx), from).toBe(said);
      // 已经瞄好了哪一边，就朝哪一边飞
      for (const facing of [-1, 1] as const) {
        const m = make();
        standOn(m, snap, 'b');
        expect(m.glideFacing(id('a'), { airSec: 6, facing })).toBe(facing);
      }
      // 在半空里问：飞不了
      expect(l.glideFacing(id(to), { airSec: 6 })).toBeNull();
    }
  });

  it('手机那么窄的窗口里也兜得开：同一张卡片从一头飞到另一头', () => {
    const vw = 390;
    const card = platform('card', { x: 16, y: 520, width: 358, height: 120 });
    const snap = createSnapshot({ viewport: { width: vw, height: 844 }, platforms: [platform('ground', { x: 0, y: 844, width: vw, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false }), card], walls: [] });
    const { frames, ok, sec } = tour(() => snap, 'card', 'card', 6, { anchorRatio: 0.95 }, 32);
    const air = flying(frames);
    expect(ok).toBe(true);
    expect(sec).toBeGreaterThan(3.5);
    expect(Math.min(...air.map((s) => s.x))).toBeGreaterThan(40);
    expect(Math.max(...air.map((s) => s.x))).toBeLessThan(vw - 40);
  });

  it('手机上从左右两头都飞得到上面、下面那张卡片：先横着飞开、盘着往上爬，不是原地坐电梯', () => {
    for (const vw of [360, 390]) {
      const floor = platform('ground', { x: 0, y: 760, width: vw, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false });
      const up = platform('up', { x: 16, y: 110, width: vw - 32, height: 170 });
      const low = platform('low', { x: 16, y: 450, width: vw - 32, height: 170 });
      const snap = createSnapshot({ viewport: { width: vw, height: 760 }, platforms: [floor, up, low], walls: [] });
      for (const [from, to] of [['low', 'up'], ['up', 'low'], ['low', 'low']] as const) {
        for (const [startX, anchorRatio] of from === to ? ([[32, 0.95], [vw - 32, 0.05]] as const) : ([[32, 0.95], [vw - 32, 0.95], [32, 0.05], [vw - 32, 0.05]] as const)) {
          const name = `${String(vw)}：${from} → ${to}，${String(startX)} → ${String(anchorRatio)}`;
          const { frames, ok, sec } = tour(() => snap, from, to, 6, { anchorRatio }, startX);
          const air = flying(frames);
          expect(ok, name).toBe(true);
          expect(frames.at(-1)?.anchorPlatformId, name).toBe(id(to));
          expect(sec, name).toBeGreaterThan(4);
          expect(Math.max(...air.map((s) => s.x)) - Math.min(...air.map((s) => s.x)), name).toBeGreaterThan(vw * 0.45);
          // 一直往上的那一段里横着总在走
          for (let i = 30; i < air.length; i++) {
            const p = air[i - 30] as LocomotionSnapshot;
            const q = air[i] as LocomotionSnapshot;
            if (p.y - q.y > 60) expect(air.slice(i - 30, i).reduce((m, s) => m + Math.abs(s.vx) / 60, 0), `${name} 第 ${String(i)} 帧`).toBeGreaterThan(30);
          }
        }
      }
    }
  });

  it('兜不成圈、目标又差不多在头顶上：说飞不了，不直上直下地滑', () => {
    const snap = createSnapshot({ platforms: [ground, platform('a', { x: 500, y: 600, width: 200, height: 40 }), platform('up', { x: 520, y: 300, width: 200, height: 40 }), platform('off', { x: 720, y: 300, width: 200, height: 40 })], walls: [] });
    const l = make();
    standOn(l, snap, 'a');
    expect(l.glideFacing(id('up'))).toBeNull();
    expect(l.glideTo(id('up'))).toBe(false);
    expect(l.getState().stance).toBe('grounded');
    expect(l.glideTo(id('off'))).toBe(true);
  });

  it('往下可以俯冲得陡一些，往上不行；几乎就在脚底下的，两边都不去', () => {
    const at = (y: number, x: number): PageSnapshot['platforms'][number] => platform(`p${String(y)}-${String(x)}`, { x, y, width: 200, height: 40 });
    const [mid, down, up, under] = [at(400, 500), at(700, 620), at(100, 620), at(700, 540)];
    const snap = createSnapshot({ platforms: [ground, mid, down, up, under], walls: [] });
    const l = make();
    standOn(l, snap, 'p400-500');
    l.moveToPoint(600);
    runUntil(l, snap, viewportFor(snap), (s) => !s.inTransit);
    expect(l.glideFacing(down.id)).toBe(1);
    expect(l.glideFacing(up.id)).toBeNull();
    expect(l.glideFacing(under.id)).toBeNull();
  });

  it('leastSec：兜不成圈、直接滑过去又待不到这么久的不飞；兜得成的、滑得够久的照飞', () => {
    const near = platform('near', { x: 340, y: 84, width: 200, height: 40 });
    const snap = createSnapshot({ platforms: [ground, platform('a', { x: 100, y: 84, width: 200, height: 40 }), near, platform('far', { x: 900, y: 84, width: 200, height: 40 }), platform('low', { x: 340, y: 500, width: 200, height: 40 })], walls: [] });
    const l = make();
    standOn(l, snap, 'a');
    expect(l.glideFacing(near.id, { airSec: 6 })).toBe(1);
    expect(l.glideFacing(near.id, { airSec: 6, leastSec: 1 })).toBeNull();
    expect(l.glideTo(near.id, { airSec: 6, leastSec: 1 })).toBe(false);
    expect(l.glideFacing(id('far'), { airSec: 6, leastSec: 1 })).toBe(1);
    expect(l.glideFacing(id('low'), { airSec: 6, leastSec: 1 })).not.toBeNull();
  });

  it('from：脚下飞不起来，先问走到那儿行不行；答的和真走过去一样，问的时候一步也不挪', () => {
    const vw = 360;
    const floor = platform('ground', { x: 0, y: 740, width: vw, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false });
    const snap = createSnapshot({ viewport: { width: vw, height: 740 }, platforms: [floor, platform('up', { x: 16, y: 300, width: vw - 32, height: 60 }), platform('low', { x: 16, y: 590, width: vw - 32, height: 60 })], walls: [] });
    const vp = viewportFor(snap);
    const l = make();
    standOn(l, snap, 'low');
    l.moveToPoint(vw / 2);
    runUntil(l, snap, vp, (s) => !s.inTransit, { maxSec: 10 });
    const ask = (x?: number): number | null => l.glideFacing(id('up'), { anchorRatio: 0.05, airSec: 6, leastSec: 1, ...(x === undefined ? {} : { from: { platformId: id('low'), x } }) });
    const x0 = l.getState().x;
    expect(ask()).toBeNull();
    const there = ask(vw - 40);
    expect(there).not.toBeNull();
    expect(ask(vw / 2)).toBeNull();
    expect(l.glideFacing(id('up'), { from: { platformId: id('nowhere'), x: 40 } })).toBeNull();
    expect(l.getState().x).toBe(x0);
    l.moveToPoint(vw - 40);
    runUntil(l, snap, vp, (s) => !s.inTransit, { maxSec: 10 });
    expect(ask()).toBe(there);
  });

  it('clearOfPeers：落下来要从睡在那儿的同伴身上穿过去的不飞，绕得开的照飞；from 问的那处被同伴占着，走不过去也就飞不了', () => {
    const vw = 320;
    const snap = createSnapshot({
      viewport: { width: vw, height: 640 },
      platforms: [platform('ground', { x: 0, y: 640, width: vw, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false }), platform('up', { x: 16, y: 327, width: vw - 32, height: 140 }), platform('low', { x: 16, y: 590, width: vw - 32, height: 140 })],
      walls: [],
    });
    const vp = viewportFor(snap);
    const l = make();
    standOn(l, snap, 'low');
    l.moveToPoint(254);
    runUntil(l, snap, vp, (s) => !s.inTransit, { maxSec: 10 });
    const asleep = (on: 'up' | 'low', x: number, y: number): PetPeerInfo => ({ slotId: 'b', petId: 'p', x, y, facing: -1, stance: 'grounded', anchorPlatformId: id(on), action: 'sleep', expression: 'sleepy', bounds: { x: x - 27, y: y - 50, width: 54, height: 50 } });
    const meet = (who: PetPeerInfo[]): void => void l.step(1 / 60, snap, who, vp);
    const across = { anchorRatio: 0.05 };
    meet([]);
    expect(l.glideFacing(id('up'), { ...across, clearOfPeers: true })).toBe(-1);
    // 睡在正中间：从右边斜着上去、落到左边，正好从它身上过
    meet([asleep('up', 160, 327)]);
    expect(l.glideFacing(id('up'), across)).toBe(-1);
    expect(l.glideFacing(id('up'), { ...across, clearOfPeers: true })).toBeNull();
    expect(l.glideTo(id('up'), { ...across, clearOfPeers: true })).toBe(false);
    // 睡在另一头：碰不着
    meet([asleep('up', 280, 327)]);
    expect(l.glideFacing(id('up'), { ...across, clearOfPeers: true })).toBe(-1);
    const from = { platformId: id('low'), x: 240 };
    expect(l.glideFacing(id('up'), { ...across, from })).toBe(-1);
    meet([asleep('low', 240, 590)]);
    expect(l.glideFacing(id('up'), { ...across, from })).toBeNull();
  });

  it('overContent：一屏都是字、哪儿落下去都压着字，访客点名要飞的也飞得成；不给就不去', () => {
    const vw = 360;
    const line = (n: string, y: number): PageSnapshot['platforms'][number] => platform(n, { x: 16, y, width: vw - 32, height: 46 }, { semantic: 'heading', framed: false, climbLeft: false, climbRight: false, walkableSegments: [] });
    const snap = createSnapshot({
      viewport: { width: vw, height: 740 },
      platforms: [platform('ground', { x: 0, y: 740, width: vw, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false }), line('t0', 88), platform('box', { x: 16, y: 158, width: vw - 32, height: 44 }), line('t1', 240), line('t2', 340), line('t3', 440), line('t4', 560), line('t5', 680)],
      walls: [],
    });
    const vp = viewportFor(snap);
    const l = make({ paintBox: { above: 1.32, halfWidth: 0.58 }, params: { climbViewportWalls: false } });
    standOn(l, snap, 'box');
    l.step(1 / 60, snap, [], vp);
    expect(l.clearGround()?.platforms.find((p) => p.id === id('box'))?.walkableSegments).toEqual([]);
    const ratio = l.getState().x > vw / 2 ? 0.05 : 0.95;
    expect(l.glideFacing(id('box'), { anchorRatio: ratio, airSec: 6 })).toBeNull();
    expect(l.glideTo(id('box'), { anchorRatio: ratio, airSec: 6 })).toBe(false);
    expect(l.glideFacing(id('box'), { anchorRatio: ratio, airSec: 6, overContent: true })).not.toBeNull();
    expect(l.glideTo(id('box'), { anchorRatio: ratio, airSec: 6, overContent: true })).toBe(true);
    let low = 0;
    const r = runUntil(l, snap, vp, (s) => {
      low = Math.max(low, s.y);
      return s.stance === 'grounded' && !s.inTransit;
    }, { maxSec: 12 });
    expect(r.ok).toBe(true);
    expect(r.state.anchorPlatformId).toBe(id('box'));
    expect(low).toBeLessThan(740);
  });

  it('兜圈时页面滚了一截：跟着目标挪，还落在它上面', () => {
    const at = (sec: number): PageSnapshot => {
      const dy = Math.min(120, Math.max(0, (sec - 2) * 200));
      return createSnapshot({ platforms: [ground, platform('a', { x: 100, y: 480 - dy, width: 200, height: 40 }), platform('c', { x: 900, y: 600 - dy, width: 200, height: 40 })], walls: [] });
    };
    const { frames, ok } = tour(at, 'a', 'c', 6);
    expect(ok).toBe(true);
    expect(frames.at(-1)?.anchorPlatformId).toBe(id('c'));
    expect(frames.at(-1)?.y).toBeCloseTo(480, 0);
  });

  it('兜圈时目标没了：不接着兜，飘下来落在别处', () => {
    const at = (sec: number): PageSnapshot =>
      createSnapshot({ platforms: [ground, platform('a', { x: 100, y: 480, width: 900, height: 40 }), ...(sec < 2 ? [platform('c', { x: 1040, y: 600, width: 200, height: 40 })] : [])], walls: [] });
    const { frames, ok, sec } = tour(at, 'a', 'c', 8);
    expect(ok).toBe(true);
    expect(sec).toBeLessThan(6);
    expect(frames.at(-1)?.anchorPlatformId).not.toBe(id('c'));
  });

  it('头顶没地方兜圈（卡片贴着窗口顶）：照旧直接滑过去', () => {
    const snap = createSnapshot({ platforms: [ground, platform('a', { x: 100, y: 90, width: 200, height: 40 }), platform('c', { x: 900, y: 100, width: 200, height: 40 })], walls: [] });
    const { frames, ok, sec } = tour(() => snap, 'a', 'c', 6);
    expect(ok).toBe(true);
    expect(sec).toBeLessThan(3.5);
    expect(new Set(flying(frames).map((s) => s.facing)).size).toBe(1);
  });

  it('手机到超宽屏随便摆：排得出的航线位置和速度都接得上，不出窗口，停在落点上，也不会飞太久', () => {
    const rnd = seededRandom(11);
    const h = 72;
    let planned = 0;
    for (let n = 0; n < 1500; n++) {
      const right = [390, 768, 1024, 1440, 2560, 3840][n % 6] as number;
      const spec = { x: 40 + rnd() * (right - 80), y: 150 + rnd() * 600, goalX: 40 + rnd() * (right - 80), goalY: 150 + rnd() * 600, h, within: { left: 0, right, top: 0 }, speed: 320, sec: 6 };
      const t = planAirTour(spec);
      if (!t) continue;
      planned++;
      const name = JSON.stringify(spec);
      expect(t.sec, name).toBeLessThan(9.1);
      const end = t.at(t.sec);
      expect(Math.abs(end.x - spec.goalX), name).toBeLessThan(0.21 * h);
      expect(spec.goalY - end.y, name).toBeGreaterThanOrEqual(0);
      expect(spec.goalY - end.y, name).toBeLessThan(8);
      let p = t.at(0);
      for (let s = 1 / 120; s < t.sec; s += 1 / 120) {
        const q = t.at(s);
        const far = Math.hypot(q.x - p.x, q.y - p.y);
        if (far > 9 || Math.hypot(q.vx - p.vx, q.vy - p.vy) > 60 || q.y < 0.5 * h || q.x < Math.min(spec.x, 0.5 * h) - 1 || q.x > Math.max(spec.x, right - 0.5 * h) + 1) expect.fail(`${name} 第 ${s.toFixed(2)} 秒：${JSON.stringify([p, q])}`);
        p = q;
      }
    }
    expect(planned).toBeGreaterThan(1000);
  });
  it('超宽屏上飞到窄卡片：落在它上面，不从旁边掉下去', () => {
    const vw = 2560;
    const floor = platform('ground', { x: 0, y: 800, width: vw, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false });
    for (const [x, y] of [[2147, 459], [2300, 300], [1500, 600]] as const) {
      const snap = createSnapshot({ viewport: { width: vw, height: 800 }, platforms: [floor, platform('a', { x: 180, y: 520, width: 180, height: 40 }), platform('c', { x, y, width: 100, height: 40 })], walls: [] });
      const { frames, ok, sec } = tour(() => snap, 'a', 'c', 6);
      expect(ok).toBe(true);
      expect(frames.at(-1)?.anchorPlatformId, `${String(x)},${String(y)}`).toBe(id('c'));
      expect(sec).toBeLessThan(10);
    }
  });
  it('飞到一半被叫停（endGlide）或要它去别处：不照着航线接着飞，落下来就去', () => {
    for (const cut of ['endGlide', 'moveToPoint', 'navigateToPlatform'] as const) {
      const snap = createSnapshot({ platforms: [ground, platform('a', { x: 100, y: 500, width: 300, height: 40 }), platform('c', { x: 900, y: 620, width: 200, height: 40 })], walls: [] });
      const vp = viewportFor(snap);
      const l = make();
      standOn(l, snap, 'a');
      expect(l.glideTo(id('c'), { airSec: 6 })).toBe(true);
      runUntil(l, snap, vp, () => false, { maxSec: 2 });
      expect(l.getState().stance, cut).toBe('airborne');
      if (cut === 'endGlide') l.endGlide();
      else if (cut === 'moveToPoint') l.moveToPoint(640);
      else l.navigateToPlatform(id('a'));
      const from = l.getState().y;
      const r = runUntil(l, snap, vp, (s) => {
        expect(s.y, cut).toBeGreaterThanOrEqual(from - 6);
        return s.stance !== 'airborne';
      }, { maxSec: 3 });
      expect(r.ok, cut).toBe(true);
      if (cut === 'navigateToPlatform') expect(runUntil(l, snap, vp, (s) => s.stance === 'grounded' && !s.inTransit && s.anchorPlatformId === id('a')).ok).toBe(true);
    }
    // 没在滑翔：什么也不做
    const snap = createSnapshot({ platforms: [ground, a], walls: [] });
    const l = make();
    standOn(l, snap, 'a');
    l.endGlide();
    expect(l.getState().stance).toBe('grounded');
  });
  it('兜圈时往下滚一大截、窗口忽然变窄：不飞出画面，也不瞬移，照样落在目标上', () => {
    const cards = (dy: number, dx: number): PageSnapshot['platforms'] => [platform('a', { x: 100 + dx * 0.2, y: 420 - dy, width: 200, height: 40 }), platform('c', { x: 900 + dx, y: 560 - dy, width: 220, height: 40 })];
    for (const [dy, width] of [[350, 1280], [200, 1280], [0, 900], [120, 700]] as const) {
      for (const when of [0.6, 1.5, 2.2, 3, 4, 5]) {
        const name = `滚 ${String(dy)}、宽 ${String(width)}、第 ${String(when)} 秒`;
        const at = (sec: number): PageSnapshot => {
          const later = sec >= when;
          const w = later ? width : 1280;
          return createSnapshot({ viewport: { width: w, height: 800 }, platforms: [platform('ground', { x: 0, y: 800, width: w, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false }), ...cards(later ? dy : 0, later ? width - 1280 : 0)], walls: [] });
        };
        const l = make();
        standOn(l, at(0), 'a');
        expect(l.glideTo(id('c'), { airSec: 6 })).toBe(true);
        let prev = l.getState();
        let landed = false;
        for (let f = 0; f < 60 * 14 && !landed; f++) {
          const snap = at(f / 60);
          const s = l.step(1 / 60, snap, [], viewportFor(snap));
          const turned = Math.abs(f / 60 - when) < 0.03;
          expect(Math.hypot(s.x - prev.x, s.y - prev.y), `${name}（${(f / 60).toFixed(2)}）`).toBeLessThan(turned ? 420 : 14);
          if (!turned && s.stance === 'airborne') {
            expect(s.y, name).toBeGreaterThan(40);
            expect(s.x, name).toBeLessThan(snap.viewport.width);
          }
          prev = { ...s };
          landed = s.stance === 'grounded' && !s.inTransit;
        }
        expect(landed, name).toBe(true);
        expect(l.getState().anchorPlatformId, name).toBe(id('c'));
      }
    }
  });
  it('半路上卡片滚到窗口顶跟前、或上面多了一行字，还一直在动：照样落在它上面，不穿过去，也不悬在半空', () => {
    const cases = [
      ...[30, 45, 60, 68].map((top) => ({ name: `滚到 ${String(top)}`, from: top + 120, to: top, words: false })),
      { name: '上面多了一行字', from: 520, to: 520, words: true },
    ];
    for (const { name, from, to, words } of cases) {
      for (const bob of [0, 8]) {
        for (const when of [0.5, 2, 4]) {
          const at = (sec: number): PageSnapshot => {
            const later = sec >= when;
            const y = (later ? to : from) + (later ? bob * Math.sin((sec - when) * 2.1) : 0);
            return createSnapshot({
              platforms: [ground, platform('a', { x: 100, y: 480 - (later ? from - to : 0), width: 200, height: 40 }), platform('c', { x: 850, y, width: 240, height: 90 })],
              walls: [],
              ...(words && later ? { bareText: [{ x: 850, y: y - 40, width: 240, height: 24 }] } : {}),
            });
          };
          const l = make();
          standOn(l, at(0), 'a');
          expect(l.glideTo(id('c'), { airSec: 6 })).toBe(true);
          const label = `${name}，晃 ${String(bob)}，第 ${String(when)} 秒`;
          const r = runUntil(l, (f) => at(f / 60), viewportFor(at(0)), (s) => s.stance === 'grounded', { maxSec: 12 });
          expect(r.ok, label).toBe(true);
          // 高到头都露不全的，整程都在窗口上面：可以从画外回到别的卡片上，但不穿过去掉到窗口底边
          if (to >= 60) expect(r.state.anchorPlatformId, label).toBe(id('c'));
          else expect(r.state.anchorPlatformId, label).not.toBe(id('ground'));
        }
      }
    }
  });

  it('页面一下滚走、人到了窗口上面时叫停：在画外等着回来，不从顶上掉过整屏', () => {
    const at = (sec: number): PageSnapshot => {
      const dy = sec >= 1.2 ? 600 : 0;
      return createSnapshot({
        platforms: [ground, platform('a', { x: 100, y: 480 - dy, width: 200, height: 40 }), platform('c', { x: 900, y: 520 - dy, width: 200, height: 40 }), platform('d', { x: 500, y: 1100 - dy, width: 260, height: 40 })],
        walls: [],
      });
    };
    const l = make();
    standOn(l, at(0), 'a');
    expect(l.glideTo(id('c'), { airSec: 6 })).toBe(true);
    const vp = viewportFor(at(0));
    runUntil(l, (f) => at(f / 60), vp, () => false, { maxSec: 1.3 });
    expect(l.getState().y).toBeLessThan(0);
    l.endGlide();
    const r = runUntil(l, at(9), vp, (s) => {
      // 够得着的卡片在窗口下半截：从底边跳上来，不会出现在上半截里
      expect(s.y < 1 || s.y > 440, `y = ${s.y.toFixed(0)}`).toBe(true);
      return s.stance === 'grounded' && s.y > 0;
    }, { maxSec: 8 });
    expect(r.ok).toBe(true);
    expect(r.state.anchorPlatformId).toBe(id('d'));
  });

  it('不站在台面上、或目标就是脚下的台面时拒绝', () => {
    const snap = createSnapshot({ platforms: [ground, a, c], walls: [] });
    const l = make();
    standOn(l, snap, 'a');
    expect(l.glideTo(id('a'))).toBe(false);
    l.beginDrag(500, 200);
    expect(l.glideTo(id('c'))).toBe(false);
  });
});

describe('MotionLocomotion：倒挂在卡片下沿（hangUnder）', () => {
  const card = platform('card', { x: 400, y: 300, width: 320, height: 100 });

  it('从侧边爬下去、挪到挂点挂住，跟着滚动走；收到导航指令时原路爬回台面', () => {
    let dy = 0;
    const snapAt = (): PageSnapshot => createSnapshot({ platforms: [ground, platform('card', { x: 400, y: 300 - dy, width: 320, height: 100 })], walls: [] });
    const vp = viewportFor(snapAt());
    const l = make();
    standOn(l, snapAt(), 'card');
    expect(l.hangUnder(id('card'), 560)).toBe(true);
    expect(runUntil(l, snapAt, vp, () => true).state.inTransit).toBe(true);
    const r = runUntil(l, snapAt, vp, (s) => !s.inTransit, { maxSec: 10 });
    expect(r.ok).toBe(true);
    expect(r.state.stance).toBe('climbing');
    expect(r.state.x).toBeCloseTo(560, 0);
    expect(r.state.y).toBeCloseTo(400 + 72, 0);

    dy = 40;
    const moved = runUntil(l, snapAt, vp, () => false, { maxSec: 0.2 }).state;
    expect(moved.y).toBeCloseTo(360 + 72, 3);
    expect(moved.inTransit).toBe(false);

    expect(l.navigateToPlatform(id('card'), { anchorRatio: 0.5 })).toBe(true);
    const back = runUntil(l, snapAt, vp, (s) => s.anchorPlatformId === id('card') && s.stance === 'grounded' && !s.inTransit, { maxSec: 15 });
    expect(back.ok).toBe(true);
    expect(back.stances.has('airborne')).toBe(false);
    expect(back.state.y).toBeCloseTo(260, 3);
  });

  it('hangDropRatio：身子整个再往下垂一截（尾巴的弯钩落到下沿上），上下的路照旧接得上', () => {
    const snap = createSnapshot({ platforms: [ground, card], walls: [] });
    const vp = viewportFor(snap);
    const l = createMotionLocomotion({ heightPx: 72, random: seededRandom(1), params: { hangDropRatio: 0.25 } });
    standOn(l, snap, 'card');
    expect(l.hangUnder(id('card'), 560)).toBe(true);
    let last = l.getState().y;
    const smooth = (s: LocomotionSnapshot): void => {
      expect(Math.abs(s.y - last)).toBeLessThan(12);
      last = s.y;
    };
    const down = runUntil(l, snap, vp, (s) => (smooth(s), !s.inTransit), { maxSec: 10 });
    expect(down.ok).toBe(true);
    expect(down.state.y).toBeCloseTo(400 + 72 * 1.25, 0);
    expect(l.navigateToPlatform(id('card'), { anchorRatio: 0.5 })).toBe(true);
    const up = runUntil(l, snap, vp, (s) => (smooth(s), s.stance === 'grounded' && !s.inTransit), { maxSec: 15 });
    expect(up.ok).toBe(true);
    expect(up.state.y).toBeCloseTo(300, 3);
  });

  it('只有尾巴搭着的那几步报 hanging：绕过底角起，一直到爬回侧边；往回挪时脸一直朝着卡片里面，不来回翻身', () => {
    const snap = createSnapshot({ platforms: [ground, card], walls: [] });
    const vp = viewportFor(snap);
    const l = make();
    standOn(l, snap, 'card');
    expect(l.getState().hanging).toBe(false);
    expect(l.hangUnder(id('card'), 560)).toBe(true);
    const seen: LocomotionSnapshot[] = [];
    runUntil(l, snap, vp, (s) => (seen.push({ ...s }), !s.inTransit), { maxSec: 10 });
    const down = seen.length;
    expect(l.navigateToPlatform(id('card'), { anchorRatio: 0.5 })).toBe(true);
    expect(runUntil(l, snap, vp, (s) => (seen.push({ ...s }), s.stance === 'grounded' && !s.inTransit), { maxSec: 15 }).ok).toBe(true);
    for (const s of seen) {
      const below = s.y - 400;
      if (below > 72 * 0.5) expect(s.hanging).toBe(true);
      if (below < 72 * 0.3) expect(s.hanging).toBe(false);
    }
    expect(seen.some((s, i) => i < down && s.hanging === true) && seen.some((s, i) => i > down && s.hanging === true)).toBe(true);
    expect(new Set(seen.slice(down + 1).filter((s) => s.stance === 'climbing').map((s) => s.facing)).size).toBe(1);
  });

  it('沿侧边往下爬的途中页面滚动：跟着卡片一起走，不留在屏幕原处一直往下滑', () => {
    let dy = 0;
    const snapAt = (): PageSnapshot => createSnapshot({ platforms: [ground, platform('card', { x: 400, y: 300 - dy, width: 320, height: 100 })], walls: [] });
    const vp = viewportFor(snapAt());
    const l = make();
    standOn(l, snapAt(), 'card');
    expect(l.hangUnder(id('card'), 560)).toBe(true);
    // 爬下侧边途中
    const mid = runUntil(l, snapAt, vp, (s) => s.stance === 'climbing' && s.y > 330, { maxSec: 4 });
    expect(mid.ok).toBe(true);
    // 页面往回滚：卡片往下挪 300px，身子跟着往下挪同样多
    dy = -300;
    const after = runUntil(l, snapAt, vp, () => false, { maxSec: 1 / 60 }).state;
    expect(after.y - mid.state.y).toBeGreaterThan(290);
    const r = runUntil(l, snapAt, vp, (s) => !s.inTransit, { maxSec: 10 });
    expect(r.ok).toBe(true);
    expect(r.state.y).toBeCloseTo(600 + 100 + 72, 0);
  });

  it('倒挂途中被打断（abortTransit）：爬回台面，不从半空掉下去', () => {
    const snap = createSnapshot({ platforms: [ground, card], walls: [] });
    const vp = viewportFor(snap);
    const l = make();
    standOn(l, snap, 'card');
    expect(l.hangUnder(id('card'), 600)).toBe(true);
    runUntil(l, snap, vp, () => false, { maxSec: 1.2 });
    l.abortTransit();
    const r = runUntil(l, snap, vp, (s) => s.stance === 'grounded' && !s.inTransit, { maxSec: 10 });
    expect(r.ok).toBe(true);
    expect(r.stances.has('airborne')).toBe(false);
    expect(r.state.anchorPlatformId).toBe(id('card'));
  });

  it.each([[true, 1], [false, 1], [true, 1.6]] as const)('卡片紧挨着窗口边（右边 %s、大小 %f）、访客非要它从那儿爬下去：整个画出来的身子都收在窗口里，不切掉半截', (right, scale) => {
    const half = 0.58 * 64 * scale;
    const at = platform('card', { x: right ? 1280 - 28 - 320 : 28, y: 300, width: 320, height: 100 });
    const snap = createSnapshot({ platforms: [ground, at], walls: [] });
    const vp = viewportFor(snap, { scale });
    const l = createMotionLocomotion({ heightPx: 64, random: seededRandom(1), paintBox: { above: 1, halfWidth: 0.58 }, params: { climbViewportWalls: false } });
    standOn(l, snap, 'card');
    l.moveToPoint(right ? 1180 : 100);
    runUntil(l, snap, vp, () => false, { maxSec: 4 });
    expect(l.hangUnder(id('card'), right ? 1190 : 90)).toBe(true);
    const inside = (s: LocomotionSnapshot): void => {
      expect(s.x).toBeGreaterThanOrEqual(half - 0.5);
      expect(s.x).toBeLessThanOrEqual(1280 - half + 0.5);
    };
    expect(runUntil(l, snap, vp, (s) => (inside(s), !s.inTransit), { maxSec: 10 }).ok).toBe(true);
    l.moveToPoint(l.getState().x);
    expect(runUntil(l, snap, vp, (s) => (inside(s), s.stance === 'grounded'), { maxSec: 10 }).ok).toBe(true);
  });

  it('去近的那个角的路上坐着同伴：从另一头爬下去，不从它身上穿过去；另一头太远就不挂', () => {
    const snap = createSnapshot({ platforms: [ground, card], walls: [] });
    const vp = viewportFor(snap);
    const l = make();
    standOn(l, snap, 'card');
    l.moveToPoint(520);
    runUntil(l, snap, vp, () => false, { maxSec: 4 });
    const friend: PetPeerInfo = { slotId: 'b', petId: 'p', x: 430, y: 300, facing: 1, stance: 'grounded', anchorPlatformId: id('card'), action: 'idle', expression: 'neutral', bounds: { x: 403, y: 228, width: 54, height: 72 } };
    l.step(1 / 60, snap, [friend], vp);
    expect(l.hangUnder(id('card'), 640)).toBe(true);
    let near = Infinity;
    const r = runUntil(l, snap, vp, (s) => {
      near = Math.min(near, Math.hypot(s.x - friend.x, s.y - friend.y));
      return !s.inTransit;
    }, { maxSec: 10, peers: [friend] });
    expect(r.ok).toBe(true);
    expect(near).toBeGreaterThan(70);

    const long = platform('card', { x: 400, y: 300, width: 800, height: 100 });
    const wide = createSnapshot({ platforms: [ground, long], walls: [] });
    const m = make();
    standOn(m, wide, 'card');
    m.moveToPoint(520);
    runUntil(m, wide, vp, () => false, { maxSec: 6 });
    m.step(1 / 60, wide, [friend], vp);
    expect(m.hangUnder(id('card'), 640)).toBe(false);
  });

  it('同伴坐在近的那个角上：自己起意的，另一头外头紧挨着别的卡片里的字就不挂；访客点了名的，从同伴身边一晃而过，就在点的那一头挂住', () => {
    const next = platform('next', { x: 736, y: 300, width: 320, height: 100 });
    const words = platform('words', { x: 744, y: 310, width: 300, height: 60 }, { semantic: 'text', framed: false, climbLeft: false, climbRight: false, walkableSegments: [] });
    const snap = createSnapshot({ platforms: [ground, card, next, words], walls: [] });
    const vp = viewportFor(snap);
    const friend: PetPeerInfo = { slotId: 'b', petId: 'p', x: 440, y: 300, facing: 1, stance: 'grounded', anchorPlatformId: id('card'), action: 'idle', expression: 'neutral', bounds: { x: 413, y: 228, width: 54, height: 72 } };
    const l = make();
    standOn(l, snap, 'card');
    l.moveToPoint(540);
    runUntil(l, snap, vp, () => false, { maxSec: 4 });
    l.step(1 / 60, snap, [friend], vp);
    expect(l.hangUnder(id('card'), 440)).toBe(false);
    l.holdGround();
    expect(l.hangUnder(id('card'), 440)).toBe(true);
    let through = 0;
    const r = runUntil(l, snap, vp, (s) => {
      if (Math.abs(s.x - friend.x) < 30 && Math.abs(s.y - friend.y) < 30) through += 1 / 60;
      expect(s.x).toBeLessThan(600);
      return !s.inTransit;
    }, { maxSec: 10, peers: [friend] });
    expect(r.ok).toBe(true);
    expect(r.state.x).toBeCloseTo(440, 0);
    expect(through).toBeLessThan(0.5);
  });

  it('只能从脚下的台面挂下去', () => {
    const snap = createSnapshot({ platforms: [ground, card], walls: [] });
    const l = make();
    standOn(l, snap, 'ground');
    expect(l.hangUnder(id('card'), 560)).toBe(false);
  });
});
