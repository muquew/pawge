import type { EntityId, LocomotionSnapshot, PageSnapshot, PetPeerInfo } from '@pawge/contracts';
import { createSnapshot, entityId, platform, seededRandom } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createMotionLocomotion, type MotionLocomotion } from '../src/index.js';
import { peer, runUntil, viewportFor } from './helpers.js';

/*
 * 两只宠物同在一页：谁也不从谁身上穿过去、不落到谁头上。台面都照真网页摆（通栏卡片、窗口上沿切着的卡片）。
 */

const id = (s: string): EntityId => entityId(s);
const flat = { climbLeft: false, climbRight: false } as const;
const ground = platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', ...flat });
/** 官方宠物不爬屏幕侧边；脚手架生成的宠物爬 */
const make = (climbViewportWalls: boolean, seed = 3): MotionLocomotion => createMotionLocomotion({ heightPx: 72, random: seededRandom(seed), params: { climbViewportWalls } });

/** 生在 on 上、走到 x 站好 */
function stand(l: MotionLocomotion, snap: PageSnapshot, on: string, x: number): LocomotionSnapshot {
  const vp = viewportFor(snap);
  l.spawn({ ...snap, platforms: snap.platforms.filter((p) => p.id === id(on)) }, [], vp);
  runUntil(l, snap, vp, (s) => s.stance === 'grounded' && !s.inTransit, { maxSec: 5 });
  l.moveToPoint(x, { speed: 'run' });
  const r = runUntil(l, snap, vp, (s) => !s.inTransit && Math.abs(s.x - x) < 3, { maxSec: 12 });
  expect(r.ok).toBe(true);
  expect(r.state.anchorPlatformId).toBe(id(on));
  return r.state;
}

const seated = (s: LocomotionSnapshot, x: number, over: Partial<PetPeerInfo> = {}): PetPeerInfo => ({ ...peer('b', s), x, bounds: { x: x - 32, y: s.y - 60, width: 64, height: 60 }, ...over });

/** 走到 until 为止，同台时离同伴最近多少 */
function nearest(l: MotionLocomotion, snap: PageSnapshot, peers: (f: number) => PetPeerInfo, until: (s: LocomotionSnapshot) => boolean, maxSec = 12): { near: number; ok: boolean; hops: number; state: LocomotionSnapshot } {
  const vp = viewportFor(snap);
  let near = Infinity;
  let hops = 0;
  let was = 'grounded';
  for (let f = 0; f < maxSec * 60; f++) {
    const p = peers(f);
    const s = l.step(1 / 60, snap, [p], vp);
    if (s.stance === 'airborne' && was !== 'airborne') hops++;
    was = s.stance;
    if (s.stance === 'grounded' && p.stance !== 'airborne' && Math.abs(s.y - p.y) < 30) near = Math.min(near, Math.abs(s.x - p.x));
    if (until(s)) return { near, ok: true, hops, state: s };
  }
  return { near, ok: false, hops, state: l.getState() };
}

describe.each([false, true])('两只宠物（爬不爬屏幕侧边：%s）', (climbs) => {
  it('要穿过脚下的卡片落到下面去，同伴正坐在该往下落的地方：没走到它跟前就往下落，不从它身上穿过去', () => {
    const quote = platform('quote', { x: 60, y: 300, width: 1160, height: 60 }, flat);
    const below = platform('below', { x: 60, y: 560, width: 460, height: 160 }, flat);
    const snap = createSnapshot({ platforms: [ground, quote, below], walls: [] });
    // 从 x0 出发去 below；返回在 quote 上从哪儿往下落的
    const go = (x0: number, ratio: number, at: number | null): { from: number; near: number } => {
      const l = make(climbs);
      const s = stand(l, snap, 'quote', x0);
      expect(l.navigateToPlatform(id('below'), { anchorRatio: ratio })).toBe(true);
      let from = x0;
      const r = nearest(l, snap, () => seated(s, at ?? 5000), (q) => {
        if (q.stance === 'grounded' && q.anchorPlatformId === id('quote')) from = q.x;
        return q.stance === 'grounded' && q.anchorPlatformId === id('below');
      });
      expect(r.ok).toBe(true);
      return { from, near: r.near };
    };
    for (const [x0, ratio] of [[640, 0.14], [100, 0.8]] as const) {
      const { from } = go(x0, ratio, null);
      expect(Math.abs(from - x0)).toBeGreaterThan(150);
      expect(go(x0, ratio, from + (from < x0 ? 10 : -10)).near).toBeGreaterThan(55);
    }
  });

  it('脚下的卡片顶到窗口上沿、站着露不出头：要走开也是从同伴头上跳过去', () => {
    const top = platform('top', { x: 60, y: 60, width: 1160, height: 60 }, flat);
    const far = platform('far', { x: 60, y: 420, width: 200, height: 160 }, flat);
    const low = createSnapshot({ platforms: [ground, { ...top, rect: { ...top.rect, y: 200 } }, far], walls: [] });
    const snap = createSnapshot({ platforms: [ground, top, far], walls: [] });
    const l = make(climbs);
    const s = stand(l, low, 'top', 700);
    const still = seated({ ...s, y: 60 }, 420);
    // 点名要走到这张卡片的左头
    l.holdGround();
    l.moveToPoint(120, { speed: 'run' });
    const r = nearest(l, snap, () => still, (q) => q.x < 330, 8);
    expect(r.near).toBeGreaterThan(55);
  });

  it('从台面边上走下去，正下方站着同伴：落在它旁边，不落在它头上', () => {
    const upper = platform('upper', { x: 300, y: 340, width: 260, height: 40 }, flat);
    const lower = platform('lower', { x: 100, y: 520, width: 900, height: 200 }, flat);
    const snap = createSnapshot({ platforms: [ground, upper, lower], walls: [] });
    const go = (at: number | null): LocomotionSnapshot => {
      const l = make(climbs);
      const s = stand(l, snap, 'upper', 500);
      expect(l.navigateToPlatform(id('lower'), { anchorRatio: 0.6 })).toBe(true);
      const peers = at === null ? [] : [seated({ ...s, y: 520, anchorPlatformId: id('lower') }, at)];
      const r = runUntil(l, snap, viewportFor(snap), (q) => q.stance === 'grounded' && q.anchorPlatformId === id('lower'), { maxSec: 8, peers });
      expect(r.ok).toBe(true);
      return r.state;
    };
    const lands = go(null).x;
    expect(Math.abs(go(lands).x - lands)).toBeGreaterThan(55);
  });

  it('跳到隔壁那张卡片，同伴正坐在挨着这边的那一头：从它头顶高高地过去，不贴着它身子擦过去；要去的在更那边，一跳就到，不拿它脚边当中转', () => {
    const right = platform('right', { x: 640, y: 300, width: 360, height: 60 }, flat);
    const left = platform('left', { x: 300, y: 300, width: 300, height: 60 }, flat);
    const far = platform('far', { x: 60, y: 470, width: 220, height: 60 }, flat);
    const snap = createSnapshot({ platforms: [ground, right, left, far], walls: [] });
    for (const to of ['left', 'far']) {
      const l = make(climbs);
      const s = stand(l, snap, 'right', 760);
      const b = seated(s, 584, { anchorPlatformId: id('left') });
      expect(l.navigateToPlatform(id(to), { anchorRatio: 0.2 })).toBe(true);
      let clear = Infinity;
      const r = nearest(l, snap, () => b, (q) => {
        if (q.stance === 'airborne' && Math.abs(q.x - b.x) < 12) clear = Math.min(clear, b.y - q.y);
        return q.stance === 'grounded' && q.anchorPlatformId === id(to);
      });
      expect(r.ok).toBe(true);
      expect(clear).toBeGreaterThan(33);
      expect(r.near).toBeGreaterThan(55);
      expect(r.hops).toBeLessThanOrEqual(climbs ? 2 : 1);
    }
  });

  it('同伴还在半空、说了要落在哪儿：同一处不去凑，落在旁边', () => {
    const wide = platform('wide', { x: 100, y: 520, width: 1000, height: 200 }, flat);
    const step = platform('step', { x: 180, y: 640, width: 260, height: 60 }, flat);
    const snap = createSnapshot({ platforms: [ground, { ...wide, rect: { x: 520, y: 520, width: 600, height: 200 }, walkableSegments: [[520, 1120]] }, step], walls: [] });
    const go = (landing: PetPeerInfo['landing']): LocomotionSnapshot => {
      const l = make(climbs);
      const s = stand(l, snap, 'step', 400);
      expect(l.navigateToPlatform(id('wide'), { anchorRatio: 0.2 })).toBe(true);
      // 同伴这会儿在老远的地方、朝这边飞
      const flying: PetPeerInfo = { ...peer('b', s), x: 1000, y: 300, stance: 'airborne', anchorPlatformId: null, landing: landing ?? null };
      const r = runUntil(l, snap, viewportFor(snap), (q) => q.stance === 'grounded' && q.anchorPlatformId === id('wide'), { maxSec: 8, peers: [flying] });
      expect(r.ok).toBe(true);
      return r.state;
    };
    const lands = go(null).x;
    expect(Math.abs(go({ platformId: id('wide'), x: lands }).x - lands)).toBeGreaterThan(55);
  });

  it('半空中报得出自己要落在哪儿，落下来就在那儿；站着时没有', () => {
    const left = platform('left', { x: 100, y: 500, width: 260, height: 60 }, flat);
    const right = platform('right', { x: 460, y: 460, width: 400, height: 60 }, flat);
    const snap = createSnapshot({ platforms: [ground, left, right], walls: [] });
    const l = make(climbs);
    expect(stand(l, snap, 'left', 330).landing).toBeNull();
    expect(l.navigateToPlatform(id('right'), { anchorRatio: 0.3 })).toBe(true);
    const up = runUntil(l, snap, viewportFor(snap), (s) => s.stance === 'airborne', { maxSec: 6 });
    expect(up.state.landing?.platformId).toBe(id('right'));
    const down = runUntil(l, snap, viewportFor(snap), (s) => s.stance === 'grounded', { maxSec: 4 });
    expect(Math.abs(down.state.x - (up.state.landing?.x ?? 0))).toBeLessThan(6);
    expect(down.state.landing).toBeNull();
  });

  it('同伴也在往同一边走：跟在它后面，不追上去、也不从会动的身上来回跳', () => {
    const line = platform('line', { x: 60, y: 500, width: 1160, height: 40 }, flat);
    const snap = createSnapshot({ platforms: [ground, line], walls: [] });
    const l = make(climbs);
    const s = stand(l, snap, 'line', 200);
    l.moveToPoint(1000, { speed: 'run' });
    const r = nearest(l, snap, (f) => seated(s, Math.min(1180, 300 + f * 1.1), { facing: 1 }), (q) => q.x > 900, 14);
    expect(r.near).toBeGreaterThan(50);
    expect(r.hops).toBe(0);
  });

  it('两只在一条线上迎面走来、各要去对面那头：错得开，谁也不从谁身上穿过去', () => {
    const line = platform('line', { x: 60, y: 500, width: 1160, height: 40 }, flat);
    const ends = [platform('l', { x: 60, y: 660, width: 240, height: 60 }, flat), platform('r', { x: 980, y: 660, width: 240, height: 60 }, flat)] as const;
    const snap = createSnapshot({ platforms: [ground, line, ...ends], walls: [] });
    const vp = viewportFor(snap);
    const a = make(climbs, 3);
    const b = make(climbs, 4);
    stand(a, snap, 'line', 400);
    stand(b, snap, 'line', 880);
    expect(a.navigateToPlatform(id('r'))).toBe(true);
    expect(b.navigateToPlatform(id('l'))).toBe(true);
    let run = 0;
    let longest = 0;
    for (let f = 0; f < 60 * 14; f++) {
      const [p, q] = [a.getState(), b.getState()];
      a.step(1 / 60, snap, [peer('b', q)], vp);
      b.step(1 / 60, snap, [peer('a', p)], vp);
      const [x, y] = [a.getState(), b.getState()];
      run = x.stance === 'grounded' && y.stance === 'grounded' && Math.abs(x.y - y.y) < 30 && Math.abs(x.x - y.x) < 40 ? run + 1 / 60 : 0;
      longest = Math.max(longest, run);
    }
    expect(longest).toBeLessThan(0.1);
    expect(a.getState().anchorPlatformId).toBe(id('r'));
    expect(b.getState().anchorPlatformId).toBe(id('l'));
  });

  it('从侧边爬上来，要翻上来的那个角上坐着同伴：它趁还在爬就让开，翻上来不叠在一起；自己闲逛的干脆不爬', () => {
    const wall = platform('wall', { x: 500, y: 560, width: 500, height: 240 });
    const snap = createSnapshot({ platforms: [ground, wall], walls: [] });
    const vp = viewportFor(snap);
    const pair = (): [MotionLocomotion, MotionLocomotion] => {
      const a = make(true, 3);
      const b = make(true, 4);
      stand(a, createSnapshot({ platforms: [ground], walls: [] }), 'ground', 380);
      stand(b, snap, 'wall', 545);
      a.step(1 / 60, snap, [], vp);
      return [a, b];
    };
    const [a, b] = pair();
    expect(a.navigateToPlatform(id('wall'), { anchorRatio: 0.9, preferClimb: true })).toBe(true);
    let closest = Infinity;
    let climbed = false;
    for (let f = 0; f < 60 * 14; f++) {
      const [p, q] = [a.getState(), b.getState()];
      a.step(1 / 60, snap, [peer('b', q)], vp);
      b.step(1 / 60, snap, [peer('a', p)], vp);
      const [x, y] = [a.getState(), b.getState()];
      climbed ||= x.stance === 'climbing';
      if (x.stance === 'grounded' && Math.abs(x.y - y.y) < 30) closest = Math.min(closest, Math.abs(x.x - y.x));
    }
    expect(climbed).toBe(true);
    expect(closest).toBeGreaterThan(45);
    expect(a.getState().anchorPlatformId).toBe(id('wall'));
    const [c, d] = pair();
    c.navigateToPlatform(id('wall'), { anchorRatio: 0.9, preferClimb: true, viaOffscreen: false });
    const still = { ...peer('d', d.getState()), stance: 'sleeping' as const };
    expect(runUntil(c, snap, vp, (s) => s.anchorPlatformId === id('wall') && Math.abs(s.x - still.x) < 40, { maxSec: 14, peers: [still] }).ok).toBe(false);
  });

  // 页面往上翻：两张卡片连同站在上面的两只一起滑到窗口底边下面，上面露出别的卡片
  it.each<[string, readonly [number, number], readonly [number, number]]>([
    ['左右两张卡片，先回来的在左边', [120, 600], [760, 640]],
    ['左右两张卡片，先回来的在右边', [760, 600], [120, 640]],
    ['上下两张卡片，站在一样靠左的地方', [420, 560], [420, 700]],
  ])('%s：一只先跳回来，落稳了另一只才动，不同时从底边冒出来', (_name, first, second) => {
    const at = (dy: number): PageSnapshot => createSnapshot({
      walls: [],
      platforms: [
        platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', ...flat, walkableSegments: [] }),
        platform('one', { x: first[0], y: first[1] + dy, width: 320, height: 60 }, flat),
        platform('two', { x: second[0], y: second[1] + dy, width: 320, height: 60 }, flat),
        platform('up1', { x: 120, y: 260 + dy, width: 360, height: 60 }, flat),
        platform('up2', { x: 760, y: 300 + dy, width: 360, height: 60 }, flat),
      ],
    });
    const vp = viewportFor(at(0));
    const a = make(climbs, 3);
    const b = make(climbs, 4);
    stand(a, at(0), 'one', first[0] + 160);
    stand(b, at(0), 'two', second[0] + 160);
    let both = 0;
    let back = 0;
    for (let f = 0; f < 60 * 9; f++) {
      const snap = at(Math.min(300, f * 12));
      const [p, q] = [a.getState(), b.getState()];
      a.step(1 / 60, snap, [peer('b', q)], vp);
      b.step(1 / 60, snap, [peer('a', p)], vp);
      const [x, y] = [a.getState(), b.getState()];
      if (x.stance === 'airborne' && y.stance === 'airborne') both++;
      if (x.stance === 'grounded' && y.stance === 'grounded' && x.y < 800 && y.y < 800 && f > 60) back++;
    }
    expect(both).toBe(0);
    expect(back).toBeGreaterThan(60 * 3);
  });
});
