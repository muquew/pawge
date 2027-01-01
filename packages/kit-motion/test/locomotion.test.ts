import type { EntityId, LocomotionSnapshot, PageSnapshot, PetPeerInfo } from '@pawge/contracts';
import { createSnapshot, entityId, platform, rectsIntersect, seededRandom, withPlatform } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createMotionLocomotion, MOTION_PARAMS, type MotionLocomotion } from '../src/index.js';
import { peer, runUntil, viewportFor } from './helpers.js';

const ground = platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false });
/** 起步与收步时相邻两帧的速度差：提起步来的第一下（EASE_MIN_PX）也算在内 */
const EASE_STEP = 17;
const box = platform('box', { x: 600, y: 500, width: 300, height: 300 });
const id = (s: string): EntityId => entityId(s);

function make(seed = 1): MotionLocomotion {
  return createMotionLocomotion({ heightPx: 72, random: seededRandom(seed) });
}

/** 页面跳滚时跟着台面出画（测离屏回归本身：怎么从画外回来） */
function makeCarried(): MotionLocomotion {
  return createMotionLocomotion({ heightPx: 72, random: seededRandom(1), params: { dropOnJumpScroll: false } });
}

/** 只给出生器看这一块台面：宠物就生在它上面 */
function standOn(l: MotionLocomotion, snap: PageSnapshot, platformId: string): void {
  const vp = viewportFor(snap);
  l.spawn({ ...snap, platforms: snap.platforms.filter((p) => p.id === id(platformId)) }, [], vp);
  const r = runUntil(l, snap, vp, (s) => s.stance === 'grounded' && !s.inTransit, { maxSec: 5 });
  expect(r.state.anchorPlatformId).toBe(id(platformId));
}

function settle(l: MotionLocomotion, snap: PageSnapshot, vp = viewportFor(snap)): LocomotionSnapshot {
  return runUntil(l, snap, vp, (s) => s.stance === 'grounded' && !s.inTransit, { maxSec: 5 }).state;
}

describe('MotionLocomotion：四段攀爬与导航', () => {
  it('走到侧壁 → 扣住 → 攀爬 → 翻上，最终锚定在台面', () => {
    const snap = createSnapshot({ platforms: [ground, box] });
    const vp = viewportFor(snap);
    const l = make();
    l.spawn(snap, [], vp);
    settle(l, snap, vp);
    expect(l.navigateToPlatform(id('box'))).toBe(true);
    const ys: number[] = [];
    const r = runUntil(l, snap, vp, (s) => {
      if (s.stance === 'climbing') ys.push(s.y);
      return s.anchorPlatformId === id('box') && !s.inTransit;
    });
    expect(r.ok).toBe(true);
    expect(r.stances.has('climbing')).toBe(true);
    expect(r.state.y).toBeCloseTo(500, 3);
    // 攀爬段严格单调上升，速度 80px/s
    for (let i = 1; i < ys.length; i++) expect(ys[i] ?? 0).toBeLessThanOrEqual((ys[i - 1] ?? 0) + 1e-6);
  });

  it('爬视口侧壁、侧跃上悬空的卡片', () => {
    const snap = createSnapshot();
    const vp = viewportFor(snap);
    const l = make();
    l.spawn(snap, [], vp);
    settle(l, snap, vp);
    expect(l.navigateToPlatform(id('heading'))).toBe(true);
    const climbXs: number[] = [];
    const r = runUntil(l, snap, vp, (s) => {
      if (s.stance === 'climbing') climbXs.push(s.x);
      return s.anchorPlatformId === id('heading') && !s.inTransit;
    }, { maxSec: 40 });
    expect(r.ok).toBe(true);
    expect(r.stances.has('climbing')).toBe(true);
    expect(r.stances.has('airborne')).toBe(true);
    // 脸朝视口侧壁往上爬：身体中心离墙不少于半身宽（72 × 0.75 / 2），吻部不出视口
    expect(climbXs.length).toBeGreaterThan(0);
    for (const x of climbXs) expect(Math.min(x, vp.width - x)).toBeGreaterThanOrEqual(27);
  });

  it('表格里从右边一格跳到左边下一行：不让半路掠过的那条线接住，又绕回去重跳', () => {
    // 照着官网文档页的参数表：每一行左右两格各有一条下边线，字占去了线的一头；同伴站在下一行的右头
    const row = (name: string, x: number, y: number, width: number, seg: readonly [number, number]): ReturnType<typeof platform> =>
      platform(name, { x, y, width, height: 1 }, { semantic: 'media', climbLeft: false, climbRight: false, walkableSegments: [seg] });
    const snap = createSnapshot({ platforms: [ground, row('left', 412, 637, 329, [518, 703]), row('right', 741, 637, 431, [842, 1134]), row('below', 412, 711, 329, [528, 703])], walls: [] });
    const vp = viewportFor(snap);
    const l = createMotionLocomotion({ heightPx: 64, random: seededRandom(1), paintBox: { above: 1, halfWidth: 0.58 }, params: { climbViewportWalls: false } });
    standOn(l, snap, 'right');
    const at = l.getState();
    const mate = [peer('b', { ...at, x: 682, y: 711, anchorPlatformId: id('below') })];
    expect(l.navigateToPlatform(id('below'), { anchorRatio: 0.53, viaOffscreen: false })).toBe(true);
    const ledges: string[] = [];
    for (let i = 0; i < 60 * 6; i++) {
      const on = String(l.step(1 / 60, snap, mate, vp).anchorPlatformId);
      if (on !== 'null' && on !== ledges.at(-1)) ledges.push(on);
    }
    expect(ledges).toEqual([id('right'), id('below')]);
  });

  it('点名站到哪一点（x）：一块台面有几截能站时，去离那一点最近的一截，不跑到最长的那一截上；台面挪了跟着挪', () => {
    const wide = (left: number): PageSnapshot => createSnapshot({ platforms: [ground, platform('start', { x: 560, y: 560, width: 200, height: 60 }, { climbLeft: false, climbRight: false }), platform('wide', { x: left, y: 460, width: 1200, height: 60 }, { climbLeft: false, climbRight: false, walkableSegments: [[left + 60, left + 220], [left + 700, left + 1150]] })], walls: [] });
    for (const [x, want] of [[150, 150], [10, 60 + 13.5], [400, 220 - 13.5], [1000, 1000]] as const) {
      const snap = wide(0);
      const vp = viewportFor(snap);
      const l = make();
      standOn(l, snap, 'start');
      // x 说的是哪一点就是哪一点，同时给了 anchorRatio 也不看它
      expect(l.navigateToPlatform(id('wide'), { x, anchorRatio: 0.9 })).toBe(true);
      const r = runUntil(l, (f) => (f < 5 ? snap : wide(30)), vp, (s) => s.anchorPlatformId === id('wide') && !s.inTransit, { maxSec: 20 });
      expect(r.ok, `x ${String(x)}`).toBe(true);
      expect(Math.abs(r.state.x - (want + 30)), `x ${String(x)}`).toBeLessThan(4);
    }
  });

  it('不可达目标返回 false；perch: never 的平台拒绝导航', () => {
    // sky 比窗口下沿高出十个身高还多：一大跳也够不着（LEAP_MAX_RISE）
    const snap = createSnapshot({ platforms: [ground, platform('sky', { x: 600, y: 40, width: 100, height: 10 }, { climbLeft: false, climbRight: false }), platform('never', { x: 100, y: 700, width: 100, height: 100 }, { perch: 'never' })], walls: [] });
    const vp = viewportFor(snap);
    const l = make();
    l.spawn(snap, [], vp);
    settle(l, snap, vp);
    expect(l.navigateToPlatform(id('sky'))).toBe(false);
    expect(l.navigateToPlatform(id('never'))).toBe(false);
    expect(l.getState().inTransit).toBe(false);
  });

  it('出生：看得见的偏爱栖息台面先选（哪怕更高、更窄），不在页面标出的留白区里出生', () => {
    const card = platform('card', { x: 900, y: 300, width: 200, height: 120 }, { climbLeft: false, climbRight: false, perch: 'preferred' });
    const wide = platform('wide', { x: 100, y: 600, width: 700, height: 200 }, { climbLeft: false, climbRight: false });
    for (let seed = 1; seed <= 12; seed++) {
      const snap = createSnapshot({ platforms: [ground, wide, card], walls: [] });
      const l = make(seed);
      l.spawn(snap, [], viewportFor(snap));
      expect(l.getState().anchorPlatformId, `seed ${String(seed)}`).toBe(id('card'));
      // 偏爱的卡片整个落在留白区里：退回普通择优，也不站进留白区
      const zone = { id: id('toolbar'), rect: { x: 850, y: 150, width: 300, height: 300 }, reason: 'keepClear' as const };
      const kept = createSnapshot({ platforms: [ground, wide, card], walls: [], avoidZones: [zone] });
      const k = make(seed);
      k.spawn(kept, [], viewportFor(kept));
      expect(k.getState().anchorPlatformId, `seed ${String(seed)}`).not.toBe(id('card'));
    }
  });

  it('穿台：从外框顶上跳一下、穿过框顶，落到框里压在卡片下面的便签上', () => {
    const snap = createSnapshot({
      platforms: [
        platform('frame', { x: 200, y: 300, width: 800, height: 400 }, { climbLeft: false, climbRight: false, perch: 'preferred' }),
        platform('card', { x: 600, y: 420, width: 300, height: 120 }, { climbLeft: false, climbRight: false }),
        platform('note', { x: 620, y: 520, width: 200, height: 40 }, { climbLeft: false, climbRight: false }),
      ],
      walls: [],
    });
    const vp = viewportFor(snap);
    const l = make();
    l.spawn(snap, [], vp);
    settle(l, snap, vp);
    expect(l.getState().anchorPlatformId).toBe(id('frame'));
    expect(l.navigateToPlatform(id('note'))).toBe(true);
    const anchors = new Set<string>();
    const r = runUntil(l, snap, vp, (s) => {
      if (s.anchorPlatformId !== null) anchors.add(String(s.anchorPlatformId));
      return s.anchorPlatformId === id('note') && !s.inTransit;
    });
    expect(r.ok).toBe(true);
    expect(r.state.y).toBeCloseTo(520, 3);
    // 途经卡片，没有掉回框顶或地面
    expect([...anchors]).toEqual([id('frame'), id('card'), id('note')].map(String));
  });

  it('穿台：脚下台面正下方几像素还有一层（窗口顶边下面的地址栏），先轻跳也不会落回上面那层，来回弹', () => {
    // 手机官网首页示范窗口：框顶 y 300，框里的地址栏只低 10px，正文标题在更下面。
    // 以前穿过地址栏前那一下轻跳会越过框顶，落回框顶；框顶再穿到地址栏……两只宠物在窗口顶上一直上下弹
    const snap = createSnapshot({
      platforms: [
        platform('frame', { x: 20, y: 300, width: 372, height: 600 }, { climbLeft: false, climbRight: false, perch: 'preferred' }),
        platform('bar', { x: 100, y: 310, width: 265, height: 23 }, { climbLeft: false, climbRight: false }),
        platform('title', { x: 44, y: 420, width: 200, height: 35 }, { climbLeft: false, climbRight: false }),
      ],
      walls: [],
    });
    const vp = viewportFor(snap);
    const l = make();
    l.spawn(snap, [], vp);
    settle(l, snap, vp);
    expect(l.getState().anchorPlatformId).toBe(id('frame'));
    expect(l.navigateToPlatform(id('title'), { anchorRatio: 0.8 })).toBe(true);
    const landings: string[] = [];
    let last: string | null = String(id('frame'));
    const r = runUntil(l, snap, vp, (s) => {
      const a = s.anchorPlatformId === null ? null : String(s.anchorPlatformId);
      if (a !== null && a !== last) landings.push(a);
      last = a ?? last;
      return s.anchorPlatformId === id('title') && !s.inTransit;
    }, { maxSec: 10 });
    expect(r.ok).toBe(true);
    expect(landings).not.toContain(String(id('frame')));
    expect(landings.length).toBeLessThanOrEqual(2);
  });

  it('伸到视口边的台面（页脚分隔线）：停在那一头时整个身子仍在屏幕里', () => {
    const snap = createSnapshot({
      viewport: { width: 412, height: 800 },
      platforms: [
        platform('ground', { x: 0, y: 800, width: 412, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false }),
        platform('rule', { x: 0, y: 720, width: 412, height: 1 }, { climbLeft: false, climbRight: false }),
      ],
      walls: [],
    });
    const vp = viewportFor(snap);
    for (const ratio of [0, 1]) {
      const l = make();
      l.spawn(snap, [], vp);
      settle(l, snap, vp);
      expect(l.navigateToPlatform(id('rule'), { anchorRatio: ratio })).toBe(true);
      const r = runUntil(l, snap, vp, (s) => s.anchorPlatformId === id('rule') && !s.inTransit, { maxSec: 10 });
      expect(r.ok).toBe(true);
      // 72px 高的身子半宽约 27px：中心离屏幕边至少 24px
      expect(r.state.x).toBeGreaterThanOrEqual(24);
      expect(r.state.x).toBeLessThanOrEqual(412 - 24);
    }
  });

  it('不爬视口边的宠物困在底边、目标悬在半空：不沿窗口下沿走上好几秒，看得见地一大跳跳上去（不掉出画再从别处冒出来，不贴着屏幕边往上爬）', () => {
    const snap = createSnapshot({
      viewport: { width: 1280, height: 800 },
      platforms: [
        platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false }),
        platform('card', { x: 400, y: 300, width: 400, height: 180 }),
      ],
    });
    const vp = viewportFor(snap);
    const l = createMotionLocomotion({ heightPx: 72, params: { climbViewportWalls: false }, random: seededRandom(1) });
    // 页面上一时只有窗口下沿：等不到别的地方，站到下沿上；随后卡片才冒出来
    const bare = createSnapshot({ viewport: { width: 1280, height: 800 }, platforms: snap.platforms.filter((p) => p.id === id('ground')) });
    l.spawn(bare, [], vp);
    const s0 = runUntil(l, bare, vp, (s) => s.stance === 'grounded' && !s.inTransit, { maxSec: 8 }).state;
    expect(s0.anchorPlatformId).toBe(id('ground'));
    l.step(0, snap, [], vp);
    expect(l.navigateToPlatform(id('card'))).toBe(true);
    let climbed = false;
    // 沿地面（窗口下沿，脚被裁掉）走了多远、有没有从下沿掉出画
    const x0 = s0.x;
    let walked = 0;
    let below = false;
    const r = runUntil(l, snap, vp, (s) => {
      if (s.stance === 'climbing') climbed = true;
      if (s.anchorPlatformId === id('ground')) walked = Math.max(walked, Math.abs(s.x - x0));
      if (s.y - 72 > 800) below = true;
      return s.anchorPlatformId === id('card') && !s.inTransit;
    }, { maxSec: 30 });
    expect(r.ok).toBe(true);
    expect(climbed).toBe(false);
    expect(below).toBe(false);
    expect(walked).toBeLessThan(72 * 2 + 1);
  });

  it('点名去够不着的高处（平常的路要出画再从顶上落回）、大跳够得着：一个大跳直接跳上去，不出画', () => {
    // 隔壁那块台面比脚下高 3.4 个身高：平常一跳（2.2 个身高）够不着，中间也没有能借脚的台面
    const snap = createSnapshot({
      viewport: { width: 1280, height: 800 },
      platforms: [
        platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false }),
        platform('left', { x: 60, y: 700, width: 380, height: 1 }, { climbLeft: false, climbRight: false }),
        platform('shelf', { x: 640, y: 700 - 72 * 3.4, width: 400, height: 1 }, { climbLeft: false, climbRight: false }),
      ],
    });
    const vp = viewportFor(snap);
    const l = createMotionLocomotion({ heightPx: 72, params: { climbViewportWalls: false }, random: seededRandom(3) });
    l.spawn(snap, [], vp);
    runUntil(l, snap, vp, (s) => s.stance === 'grounded' && !s.inTransit, { maxSec: 5 });
    l.beginDrag(250, 600);
    l.moveDrag(250, 640);
    l.step(1 / 60, snap, [], vp);
    l.releaseDrag(0, 0);
    const s0 = runUntil(l, snap, vp, (s) => s.stance === 'grounded' && !s.inTransit, { maxSec: 5 }).state;
    expect(s0.anchorPlatformId).toBe(id('left'));
    expect(l.navigateToPlatform(id('shelf'))).toBe(true);
    let away = false;
    const r = runUntil(l, snap, vp, (s) => {
      if (s.offscreenDurationSec > 0 || s.y - 72 > 800 || s.x < 0 || s.x > 1280) away = true;
      return s.anchorPlatformId === id('shelf') && !s.inTransit;
    }, { maxSec: 6 });
    expect(r.ok).toBe(true);
    expect(away).toBe(false);
  });

  it('正往点名的台面跳、页面一滚它没地方站了（头会伸进页头底下）：落下来就作罢，不在半空一遍遍弹', () => {
    const at = (gone: boolean): PageSnapshot => createSnapshot({
      viewport: { width: 1280, height: 800 },
      platforms: [
        platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false }),
        platform('left', { x: 60, y: 700, width: 380, height: 1 }, { climbLeft: false, climbRight: false }),
        platform('shelf', { x: 640, y: 700 - 72 * 3.4, width: 400, height: 1 }, { climbLeft: false, climbRight: false, ...(gone ? { walkableSegments: [] } : {}) }),
        platform('floor', { x: 480, y: 700, width: 740, height: 1 }, { climbLeft: false, climbRight: false }),
      ],
    });
    const snap = at(false);
    const vp = viewportFor(snap);
    const l = createMotionLocomotion({ heightPx: 72, params: { climbViewportWalls: false }, random: seededRandom(3) });
    l.spawn(snap, [], vp);
    runUntil(l, snap, vp, (s) => s.stance === 'grounded' && !s.inTransit, { maxSec: 5 });
    l.beginDrag(250, 600);
    l.moveDrag(250, 640);
    l.step(1 / 60, snap, [], vp);
    l.releaseDrag(0, 0);
    runUntil(l, snap, vp, (s) => s.stance === 'grounded' && !s.inTransit, { maxSec: 5 });
    expect(l.navigateToPlatform(id('shelf'))).toBe(true);
    runUntil(l, snap, vp, (s) => s.stance === 'airborne', { maxSec: 5 });
    let air = 0;
    runUntil(l, at(true), vp, (s) => {
      if (s.stance === 'airborne') air += 1 / 60;
      return false;
    }, { maxSec: 8 });
    expect(air).toBeLessThan(2.5);
    expect(l.getState().stance).toBe('grounded');
  });

  it('还在半空就点了名要去画面另一头高处的卡片：落在这头的线上以后照样跳过去，不停在半路', () => {
    const snap = createSnapshot({
      viewport: { width: 1440, height: 900 },
      platforms: [
        platform('ground', { x: 0, y: 900, width: 1440, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false }),
        platform('line', { x: 100, y: 706, width: 1240, height: 16 }, { climbLeft: false, climbRight: false, semantic: 'media' }),
        platform('card', { x: 766, y: 196, width: 330, height: 56 }, { climbLeft: false, climbRight: false, semantic: 'media' }),
      ],
      walls: [],
    });
    const vp = viewportFor(snap);
    const l = createMotionLocomotion({ heightPx: 72, params: { climbViewportWalls: false }, random: seededRandom(3) });
    l.spawn(snap, [], vp);
    runUntil(l, snap, vp, (s) => s.stance === 'grounded' && !s.inTransit, { maxSec: 5 });
    l.beginDrag(112, 600);
    l.moveDrag(112, 640);
    l.step(1 / 60, snap, [], vp);
    l.releaseDrag(0, 0);
    l.step(1 / 60, snap, [], vp);
    expect(l.getState().stance).toBe('airborne');
    expect(l.navigateToPlatform(id('card'))).toBe(true);
    runUntil(l, snap, vp, (s) => s.stance === 'grounded' && !s.inTransit, { maxSec: 8 });
    expect(l.getState().anchorPlatformId).toBe(id('card'));
  });

  it('站上去身子会压住上面的字：那一截台面不站（分段标题紧贴着下面网格的上沿）', () => {
    const snap = createSnapshot({
      viewport: { width: 412, height: 800 },
      platforms: [
        platform('ground', { x: 0, y: 800, width: 412, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false }),
        // 标题只占左半边，底边离网格上沿 30px（身高 72）
        platform('title', { x: 16, y: 650, width: 200, height: 40 }, { semantic: 'heading', climbLeft: false, climbRight: false }),
        platform('grid', { x: 16, y: 720, width: 380, height: 1 }, { climbLeft: false, climbRight: false }),
      ],
      walls: [],
    });
    const vp = viewportFor(snap);
    const l = make();
    l.spawn(snap, [], vp);
    settle(l, snap, vp);
    for (const ratio of [0, 0.5, 1]) {
      expect(l.navigateToPlatform(id('grid'), { anchorRatio: ratio })).toBe(true);
      const r = runUntil(l, snap, vp, (s) => s.anchorPlatformId === id('grid') && !s.inTransit, { maxSec: 10 });
      expect(r.ok).toBe(true);
      // 半身宽约 27：身子左沿离标题右沿（216）还有 4px
      expect(r.state.x - (27 + 4)).toBeGreaterThanOrEqual(216 - 0.5);
    }
  });

  it('按画出来的身体挑站的地方（paintBox）：回形针比身高高三成，代码块末行离台面 86px 也算压字', () => {
    const snap = createSnapshot({
      viewport: { width: 412, height: 800 },
      platforms: [
        platform('ground', { x: 0, y: 800, width: 412, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false }),
        platform('code', { x: 40, y: 530, width: 160, height: 84 }, { semantic: 'code', climbLeft: false, climbRight: false }),
        platform('shelf', { x: 20, y: 700, width: 372, height: 60 }),
      ],
      walls: [],
    });
    const vp = viewportFor(snap);
    const land = (l: MotionLocomotion): number => {
      l.spawn(snap, [], vp);
      settle(l, snap, vp);
      expect(l.navigateToPlatform(id('shelf'), { anchorRatio: 0 })).toBe(true);
      const r = runUntil(l, snap, vp, (st) => st.anchorPlatformId === id('shelf') && !st.inTransit, { maxSec: 10 });
      expect(r.ok).toBe(true);
      return r.state.x;
    };
    // 只按碰撞身高（72）：代码块够不着，站到最左边
    expect(land(make())).toBeLessThan(120);
    // 按画出来的 1.32 倍身高：代码块正下方（左右再让画出来的半身宽加 4px）不站
    const tall = createMotionLocomotion({ heightPx: 72, random: seededRandom(1), paintBox: { above: 1.32, halfWidth: 0.58 } });
    expect(land(tall)).toBeGreaterThanOrEqual(200 + (72 * 0.58 + 4) - 0.5);
  });

  it('离屏幕边不到一个身宽的卡片侧墙（手机上通栏卡片）：照样爬，但身子收在屏幕里', () => {
    const snap = createSnapshot({
      viewport: { width: 412, height: 800 },
      platforms: [
        platform('ground', { x: 0, y: 800, width: 412, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false }),
        platform('card', { x: 16, y: 560, width: 380, height: 300 }),
      ],
      walls: [],
    });
    const vp = viewportFor(snap);
    const l = make();
    l.spawn(snap, [], vp);
    settle(l, snap, vp);
    expect(l.navigateToPlatform(id('card'))).toBe(true);
    let minX = Infinity;
    let maxX = -Infinity;
    const r = runUntil(l, snap, vp, (s) => {
      if (s.stance === 'climbing') {
        minX = Math.min(minX, s.x);
        maxX = Math.max(maxX, s.x);
      }
      return s.anchorPlatformId === id('card') && !s.inTransit;
    }, { maxSec: 15 });
    expect(r.ok).toBe(true);
    expect(r.stances.has('climbing')).toBe(true);
    // 72px 高的身子半宽 27px：爬的时候中心离屏幕边至少 24px
    expect(minX).toBeGreaterThanOrEqual(24);
    expect(maxX).toBeLessThanOrEqual(412 - 24);
  });

  it('abortTransit：攀爬途中松手掉回地面', () => {
    const snap = createSnapshot({ platforms: [ground, box] });
    const vp = viewportFor(snap);
    const l = make();
    l.spawn(snap, [], vp);
    settle(l, snap, vp);
    l.navigateToPlatform(id('box'));
    const r = runUntil(l, snap, vp, (s) => s.stance === 'climbing' && s.y < 700);
    expect(r.ok).toBe(true);
    l.abortTransit();
    const end = runUntil(l, snap, vp, (s) => s.stance === 'grounded', { maxSec: 3 });
    expect(end.state.anchorPlatformId).toBe(id('ground'));
    expect(end.state.inTransit).toBe(false);
  });
});

describe('MotionLocomotion：起步、停步与步幅', () => {
  const snap = createSnapshot({ platforms: [ground] });
  const vp = viewportFor(snap);
  /** 走到右边 400px 外，记下每一帧的速度与步态 */
  const walk = (params: Partial<typeof MOTION_PARAMS>, by: 'point' | 'platform' = 'point'): { v: number[]; x: number[]; gait: number } => {
    const l = createMotionLocomotion({ heightPx: 72, random: seededRandom(1), params });
    l.spawn(snap, [], vp);
    const from = settle(l, snap, vp).x;
    const to = from < 640 ? from + 400 : from - 400;
    expect(by === 'point' ? l.moveToPoint(to) : l.navigateToPlatform(ground.id, { x: to })).toBe(true);
    const x = [from];
    let gait = 0;
    let phase = l.getState().gaitPhase;
    for (let i = 0; i < 1200 && Math.abs((x.at(-1) ?? 0) - to) > 1; i++) {
      const s = l.step(1 / 60, snap, [], vp);
      gait += (s.gaitPhase - phase + 1) % 1;
      phase = s.gaitPhase;
      x.push(s.x);
    }
    return { x, v: x.slice(1).map((a, i) => Math.abs(a - (x[i] ?? 0)) * 60), gait };
  };

  it('accelPx：慢慢提速、到站前慢慢收住，中间是全速；不给就一步到全速', () => {
    const eased = walk({ accelPx: 150 }).v;
    const top = Math.max(...eased);
    expect(top).toBeCloseTo(MOTION_PARAMS.walkSpeedPx, 0);
    // 起步、收步都至少花掉 0.2 秒
    const moving = eased.filter((v) => v > 0);
    expect(moving.findIndex((v) => v > top * 0.95)).toBeGreaterThan(12);
    expect([...moving].reverse().findIndex((v) => v > top * 0.95)).toBeGreaterThan(12);
    for (let i = 1; i < moving.length - 1; i++) expect(Math.abs((moving[i] ?? 0) - (moving[i - 1] ?? 0))).toBeLessThan(EASE_STEP);
    const abrupt = walk({}).v.filter((v) => v > 0);
    expect(abrupt.findIndex((v) => v > top * 0.95)).toBeLessThan(3);
  });

  it('accelPx：去一块台面上的某处，到站前也一样慢慢收住', () => {
    const moving = walk({ accelPx: 150 }, 'platform').v.filter((v) => v > 0);
    const top = Math.max(...moving);
    expect([...moving].reverse().findIndex((v) => v > top * 0.95)).toBeGreaterThan(12);
  });

  /** 跑到半路忽然改主意，往回走 back（0 是就停在这儿）：改主意前一帧起，一帧一帧的速度，px/s。原来跑的那个方向为正 */
  const changeOfMind = (back: number): number[] => {
    const l = createMotionLocomotion({ heightPx: 72, random: seededRandom(1), params: { accelPx: 150 } });
    l.spawn(snap, [], vp);
    const from = settle(l, snap, vp).x;
    const dir = from < 640 ? 1 : -1;
    const x: number[] = [];
    const run = (frames: number): void => {
      for (let i = 0; i < frames; i++) x.push(l.step(1 / 60, snap, [], vp).x);
    };
    l.moveToPoint(from + dir * 400, { speed: 'run' });
    run(72);
    l.moveToPoint(l.getState().x - dir * back, { speed: 'run' });
    run(180);
    return x.slice(71).map((v, i) => (v - (x[70 + i] ?? 0)) * dir * 60);
  };
  it('accelPx：跑着忽然叫它停在这儿，几步之内收住；不一下子定住，也不冲过头再退回来', () => {
    const v = changeOfMind(0);
    expect(v[0], '前提：正跑着').toBeGreaterThan(100);
    expect(Math.min(...v)).toBeGreaterThan(-0.01);
    for (let i = 1; i < v.length; i++) expect((v[i - 1] ?? 0) - (v[i] ?? 0)).toBeLessThan(EASE_STEP);
    expect(v.findIndex((s) => s < 0.01) / 60).toBeLessThan(0.5);
  });

  it('accelPx：跑着忽然要往回走，先收住再掉头', () => {
    const v = changeOfMind(200);
    const turned = v.findIndex((s) => s < 0);
    expect(turned).toBeGreaterThan(6);
    for (let i = 1; i < turned; i++) expect((v[i - 1] ?? 0) - (v[i] ?? 0)).toBeLessThan(EASE_STEP);
    expect(Math.min(...v), '掉过头来，照样跑起来').toBeLessThan(-100);
  });

  it('strideRatio：步幅大一倍，同样的路步子少一半', () => {
    const short = walk({ strideRatio: 0.5 }).gait;
    const long = walk({ strideRatio: 1 }).gait;
    expect(short / long).toBeCloseTo(2, 1);
  });
});

describe('MotionLocomotion：帧率无关（蓝图 8.3、9.3）', () => {
  it('含攀爬、侧跃、走下台沿的完整导航在 15 / 30 / 60 / 144 / 240 fps 下每 1/3 秒逐点一致（≤ 0.5px）', () => {
    const snap = createSnapshot();
    const trace = (fps: number): LocomotionSnapshot[] => {
      const l = make(11);
      const vp = viewportFor(snap);
      l.spawn(snap, [], vp);
      const out: LocomotionSnapshot[] = [];
      const per = fps / 3;
      for (let i = 1; i <= fps * 36; i++) {
        const t = (i - 1) / fps;
        if (Math.abs(t - 1) < 1e-9) l.navigateToPlatform(id('card-a'));
        if (Math.abs(t - 20) < 1e-9) l.navigateToPlatform(id('code'));
        if (Math.abs(t - 28) < 1e-9) l.hop();
        const s = l.step(1 / fps, snap, [], vp);
        if (Number.isInteger(i / per)) out.push(s);
      }
      return out;
    };
    const baseline = trace(60);
    expect(new Set(baseline.map((s) => s.stance)).size).toBeGreaterThanOrEqual(3);
    for (const fps of [15, 30, 144, 240]) {
      const other = trace(fps);
      expect(other.length).toBe(baseline.length);
      baseline.forEach((a, i) => {
        const b = other[i];
        expect(b).toBeDefined();
        if (!b) return;
        expect(Math.abs(a.x - b.x), `${String(fps)}fps 第 ${String(i)} 个采样点 x`).toBeLessThanOrEqual(0.5);
        expect(Math.abs(a.y - b.y), `${String(fps)}fps 第 ${String(i)} 个采样点 y`).toBeLessThanOrEqual(0.5);
      });
    }
  });
});

describe('MotionLocomotion：出生与多宠', () => {
  it('出生避开全部回避区，且与已有同伴相距 ≥ 72px', () => {
    const snap = createSnapshot({
      avoidZones: [
        { id: id('w'), rect: { x: 1160, y: 680, width: 100, height: 100 }, reason: 'floatingWidget' },
        { id: id('v'), rect: { x: 0, y: 600, width: 700, height: 200 }, reason: 'video' },
      ],
    });
    const vp = viewportFor(snap);
    for (let seed = 1; seed <= 40; seed++) {
      const a = make(seed);
      a.spawn(snap, [], vp);
      const sa = a.step(1 / 60, snap, [], vp);
      const b = make(seed + 100);
      b.spawn(snap, [peer('a', sa)], vp);
      const sb = b.step(1 / 60, snap, [peer('a', sa)], vp);
      for (const s of [sa, sb]) {
        const body = { x: s.x - 27, y: s.y - 72, width: 54, height: 72 };
        for (const z of snap.avoidZones) expect(rectsIntersect(body, z.rect), `seed ${String(seed)}`).toBe(false);
      }
      if (sa.anchorPlatformId === sb.anchorPlatformId) expect(Math.abs(sa.x - sb.x)).toBeGreaterThanOrEqual(72 - 0.5);
    }
  });

  it('三只宠物前往同一张卡片：预约错位栖息点 + 软排斥，最终两两相距 ≥ 72px', () => {
    const wide = platform('wide', { x: 300, y: 600, width: 500, height: 200 });
    const snap = createSnapshot({ platforms: [ground, wide] });
    const vp = viewportFor(snap);
    const pets = [make(1), make(2), make(3)];
    const states: LocomotionSnapshot[] = [];
    pets.forEach((l, i) => {
      l.spawn(snap, [], vp);
      states[i] = l.step(1 / 60, snap, [], vp);
    });
    const peersOf = (i: number): ReturnType<typeof peer>[] => states.flatMap((s, j) => (j === i ? [] : [peer(String(j), s)]));
    for (let f = 0; f < 60 * 40; f++) {
      pets.forEach((l, i) => {
        if (f === 60 + i * 120) l.navigateToPlatform(id('wide'), { anchorRatio: 0.5 });
        states[i] = l.step(1 / 60, snap, peersOf(i), vp);
      });
    }
    for (const s of states) expect(s.anchorPlatformId).toBe(id('wide'));
    for (let i = 0; i < states.length; i++) {
      for (let j = i + 1; j < states.length; j++) expect(Math.abs((states[i]?.x ?? 0) - (states[j]?.x ?? 0))).toBeGreaterThanOrEqual(72 - 1);
    }
  });

  it('站的卡片一起被滚出画面、两只同时回来：一只落定了另一只才落，不落在同一处', () => {
    for (let seed = 1; seed <= 12; seed++) {
      let dy = 0;
      const card = (): ReturnType<typeof platform> => platform('card', { x: 400, y: 300 - dy, width: 400, height: 100 });
      const shelf = platform('shelf', { x: 200, y: 600, width: 800, height: 40 });
      // 吸顶页头挡着整条顶边：只能从屏幕左右边跳进来，两只挑的是同一边、同一个落点
      const header = { id: id('header'), scrollParentId: null, rect: { x: 0, y: 0, width: 1280, height: 56 }, borderRadius: 0, zOrder: 10, alwaysFront: true };
      const snapAt = (): PageSnapshot => createSnapshot({ platforms: [ground, card(), shelf], walls: [], occluders: [header] });
      const vp = viewportFor(snapAt());
      // 同一个随机种子：回画面的错开时间一样，两只在同一帧决定落点（真页面上两只同时被滚走就是这样）
      const pets = [make(seed), make(seed)];
      const states: LocomotionSnapshot[] = [];
      pets.forEach((l, i) => {
        standOn(l, snapAt(), 'card');
        l.moveToPoint(560 + i * 90);
      });
      const peersOf = (i: number): ReturnType<typeof peer>[] => states.flatMap((st, j) => (j === i ? [] : [peer(String(j), st)]));
      for (let f = 0; f < 60 * 2; f++) pets.forEach((l, i) => (states[i] = l.step(1 / 60, snapAt(), peersOf(i), vp)));
      // 卡片一下子滚到画面上方老远
      dy = 900;
      let closest = Infinity;
      for (let f = 0; f < 60 * 8; f++) {
        pets.forEach((l, i) => (states[i] = l.step(1 / 60, snapAt(), peersOf(i), vp)));
        const [a, b] = states;
        if (a?.stance === 'grounded' && b?.stance === 'grounded' && a.anchorPlatformId === id('shelf') && b.anchorPlatformId === id('shelf')) closest = Math.min(closest, Math.abs(a.x - b.x));
      }
      expect(states.every((st) => st.anchorPlatformId === id('shelf')), `seed ${String(seed)}`).toBe(true);
      expect(closest, `seed ${String(seed)}`).toBeGreaterThanOrEqual(60);
    }
  });

  it('两只被放到同一张卡片的同一点（完全重合）：软排斥打破对称、各自让开，2s 内相距 ≥ 64px', () => {
    const wide = platform('wide', { x: 300, y: 600, width: 500, height: 200 });
    const snap = createSnapshot({ platforms: [ground, wide] });
    const vp = viewportFor(snap);
    for (let seed = 1; seed <= 20; seed++) {
      const pets = [make(seed), make(seed + 50)];
      const states: LocomotionSnapshot[] = [];
      pets.forEach((l, i) => {
        l.spawn(snap, [], vp);
        const at = l.step(1 / 60, snap, [], vp);
        l.beginDrag(at.x, at.y - 36);
        l.moveDrag(550, 540, 550 - at.x, 540 - (at.y - 36));
        for (let f = 0; f < 60; f++) l.step(1 / 60, snap, [], vp);
        l.releaseDrag(0, 0);
        states[i] = l.step(1 / 60, snap, [], vp);
      });
      const peersOf = (i: number): ReturnType<typeof peer>[] => states.flatMap((st, j) => (j === i ? [] : [peer(String(j), st)]));
      for (let f = 0; f < 60 * 3; f++) pets.forEach((l, i) => (states[i] = l.step(1 / 60, snap, peersOf(i), vp)));
      const [a, b] = states;
      expect(a?.anchorPlatformId).toBe(id('wide'));
      expect(b?.anchorPlatformId).toBe(id('wide'));
      expect(Math.abs((a?.x ?? 0) - (b?.x ?? 0)), `seed ${String(seed)}`).toBeGreaterThanOrEqual(64);
    }
  });
  it('赶路时同伴站在路上：从它头顶跳过去，不从它身上穿过去', () => {
    const wide = platform('wide', { x: 100, y: 600, width: 800, height: 200 });
    const right = platform('right', { x: 1000, y: 660, width: 250, height: 140 });
    const snap = createSnapshot({ platforms: [ground, wide, right] });
    const vp = viewportFor(snap);
    const a = make(3);
    const b = make(4);
    standOn(a, snap, 'wide');
    standOn(b, snap, 'wide');
    a.moveToPoint(700);
    b.moveToPoint(300);
    let sa = a.getState();
    let sb = b.getState();
    for (let f = 0; f < 60 * 6; f++) {
      sa = a.step(1 / 60, snap, [peer('b', sb)], vp);
      sb = b.step(1 / 60, snap, [peer('a', sa)], vp);
    }
    expect(Math.abs(sa.x - 700)).toBeLessThan(2);
    expect(Math.abs(sb.x - 300)).toBeLessThan(2);
    expect(b.navigateToPlatform(id('right'))).toBe(true);
    let closest = Infinity;
    let hopped = false;
    for (let f = 0; f < 60 * 12; f++) {
      sa = a.step(1 / 60, snap, [peer('b', sb)], vp);
      sb = b.step(1 / 60, snap, [peer('a', sa)], vp);
      if (sb.stance === 'airborne' && sb.x > 600 && sb.x < 800) hopped = true;
      if (sb.stance === 'grounded' && sb.anchorPlatformId === id('wide')) closest = Math.min(closest, Math.abs(sb.x - sa.x));
    }
    expect(sb.anchorPlatformId).toBe(id('right'));
    expect(hopped).toBe(true);
    expect(closest).toBeGreaterThan(40);
  });
});

describe('MotionLocomotion：睡着的同伴', () => {
  it('同伴在窄条一头睡着、要从那头下去：从脚下直接跳下去，不从睡着的身上踩过去', () => {
    // 窄便签（160px）右头站着自己、左头睡着同伴；要去左下方的代码块
    const note = platform('note', { x: 1040, y: 500, width: 160, height: 60 });
    const code = platform('code', { x: 600, y: 600, width: 400, height: 50 });
    const snap = createSnapshot({ platforms: [ground, note, code] });
    const vp = viewportFor(snap);
    const a = make(3);
    standOn(a, snap, 'note');
    a.moveToPoint(1170);
    runUntil(a, snap, vp, (s) => !s.inTransit, { maxSec: 3 });
    const sleeper: PetPeerInfo = { ...peer('b', a.getState()), x: 1075, stance: 'sleeping', anchorPlatformId: id('note') };
    expect(a.navigateToPlatform(id('code'))).toBe(true);
    let closest = Infinity;
    const r = runUntil(a, snap, vp, (s) => {
      if (s.stance === 'grounded' && s.anchorPlatformId === id('note')) closest = Math.min(closest, Math.abs(s.x - sleeper.x));
      return s.stance === 'grounded' && s.anchorPlatformId === id('code');
    }, { maxSec: 6, peers: [sleeper] });
    expect(r.ok).toBe(true);
    expect(closest).toBeGreaterThan(40);
  });
});

describe('MotionLocomotion：滚动、effectOffset 与探头', () => {
  it('所站平台随嵌套容器滚动平移时，宠物随之移动；被滚出裁剪框后掉下', () => {
    const scroller = id('sc');
    const shelf = (dx: number, dy: number): ReturnType<typeof platform> =>
      platform('shelf', { x: 400 + dx, y: 600 + dy, width: 300, height: 200 }, { scrollParentId: scroller, walkableSegments: dy < -300 ? [] : [[400 + dx, 700 + dx]] });
    let snap = createSnapshot({ platforms: [ground, shelf(0, 0)] });
    const vp = viewportFor(snap);
    const l = make();
    l.spawn(snap, [], vp);
    settle(l, snap, vp);
    l.navigateToPlatform(id('shelf'));
    const on = runUntil(l, snap, vp, (s) => s.anchorPlatformId === id('shelf') && !s.inTransit);
    expect(on.ok).toBe(true);
    const x0 = runUntil(l, snap, vp, () => false, { maxSec: 0.2 }).state.x;
    // 横向滚动 40px、纵向 60px：宠物跟着平移
    snap = createSnapshot({ platforms: [ground, shelf(-40, -60)] });
    const s1 = runUntil(l, snap, vp, () => false, { maxSec: 0.2 }).state;
    expect(s1.x).toBeCloseTo(x0 - 40, 3);
    expect(s1.y).toBeCloseTo(540, 3);
    // 台面整个滚出裁剪框：自然下落到地面
    snap = createSnapshot({ platforms: [ground, shelf(-40, -400)] });
    const s2 = runUntil(l, snap, vp, (s) => s.stance === 'grounded' && s.anchorPlatformId === id('ground'), { maxSec: 3 });
    expect(s2.ok).toBe(true);
  });

  it('effectOffset：所站按钮被踩下沉时宠物输出位置同步下沉，仍锚定在按钮上', () => {
    const btn = platform('btn', { x: 500, y: 760, width: 120, height: 40 }, { semantic: 'control', material: 'control' });
    let snap = createSnapshot({ platforms: [ground, btn] });
    const vp = viewportFor(snap);
    const l = make();
    l.spawn(snap, [], vp);
    settle(l, snap, vp);
    l.navigateToPlatform(id('btn'));
    const on = runUntil(l, snap, vp, (s) => s.anchorPlatformId === id('btn') && !s.inTransit);
    expect(on.ok).toBe(true);
    const rest = runUntil(l, snap, vp, () => false, { maxSec: 0.2 }).state;
    snap = withPlatform(snap, id('btn'), { effectOffset: { dx: 1, dy: 6, rotRad: 0 } });
    const s = l.step(1 / 60, snap, [], vp);
    expect(s.y).toBeCloseTo(760 + 6, 3);
    expect(s.x).toBeCloseTo(rest.x + 1, 3);
    expect(s.anchorPlatformId).toBe(id('btn'));
  });

  it('enterPeek：走到卡片侧边、身体约七成藏在卡后，peekOccluderId 生效；exitPeek 后走出来', () => {
    const occ = { id: id('card'), scrollParentId: null, rect: { x: 600, y: 700, width: 240, height: 100 }, borderRadius: 8, zOrder: 1, alwaysFront: false };
    const snap = createSnapshot({ platforms: [ground], occluders: [occ] });
    const vp = viewportFor(snap);
    const l = make();
    l.spawn(snap, [], vp);
    settle(l, snap, vp);
    expect(l.enterPeek(id('card'))).toBe(true);
    const r = runUntil(l, snap, vp, (s) => s.peekOccluderId === id('card'));
    expect(r.ok).toBe(true);
    const s = r.state;
    const body = { x: s.x - 27, w: 54 };
    const hidden = Math.max(0, Math.min(body.x + body.w, occ.rect.x + occ.rect.width) - Math.max(body.x, occ.rect.x)) / body.w;
    expect(hidden).toBeGreaterThan(0.6);
    expect(hidden).toBeLessThan(0.8);
    l.exitPeek();
    const out = runUntil(l, snap, vp, (q) => !q.inTransit, { maxSec: 3 });
    expect(out.state.peekOccluderId).toBeNull();
    expect(l.enterPeek(id('missing'))).toBe(false);
  });

  it('enterPeek：卡片伸出视口底边外时不站到底边上去躲（那是踩着屏幕边、挡在卡片前面）', () => {
    const occ = { id: id('card'), scrollParentId: null, rect: { x: 600, y: 700, width: 240, height: 300 }, borderRadius: 8, zOrder: 1, alwaysFront: false };
    const snap = createSnapshot({ platforms: [ground], occluders: [occ] });
    const vp = viewportFor(snap);
    const l = make();
    l.spawn(snap, [], vp);
    settle(l, snap, vp);
    expect(l.enterPeek(id('card'))).toBe(false);
  });
});

describe('MotionLocomotion：拖拽钟摆与离屏双模回归', () => {
  it('拖拽中水平加速使身体后荡（钳制 ±0.66 rad），松手后余摆衰减到 0', () => {
    const snap = createSnapshot({ platforms: [ground] });
    const vp = viewportFor(snap);
    const l = make();
    l.spawn(snap, [], vp);
    l.step(1 / 60, snap, [], vp);
    l.beginDrag(400, 400);
    let maxTilt = 0;
    for (let i = 0; i < 30; i++) {
      l.moveDrag(400 + i * 20, 400, 20, 0);
      const s = l.step(1 / 60, snap, [], vp);
      maxTilt = Math.max(maxTilt, s.squashStretch.tiltRad);
      expect(Math.abs(s.squashStretch.tiltRad)).toBeLessThanOrEqual(0.66 + 1e-9);
    }
    expect(maxTilt).toBeGreaterThan(0.05);
    l.releaseDrag(0, 0);
    const end = runUntil(l, snap, vp, (s) => s.stance === 'grounded', { maxSec: 3 });
    const later = runUntil(l, snap, vp, () => false, { maxSec: 1.5 }).state;
    expect(end.ok).toBe(true);
    expect(Math.abs(later.squashStretch.tiltRad)).toBeLessThan(0.01);
  });

  // 画成被捏着尾巴尖倒吊的宠物（变色龙）：手捏的地方比身子正中高出一截
  const HOLD = { up: 1.3, side: -0.1 };
  const held = (opts: { readonly holdAt?: typeof HOLD } = { holdAt: HOLD }): MotionLocomotion => createMotionLocomotion({ heightPx: 72, random: seededRandom(1), params: { climbViewportWalls: false }, ...opts });

  it('倒着走（backwards）：脸一直朝着原来那边，步子倒着迈，走到了还朝着那边；再走一趟平常的照常转身', () => {
    const snap = createSnapshot({ platforms: [ground, platform('card', { x: 300, y: 500, width: 600, height: 100 })] });
    const vp = viewportFor(snap);
    const l = held({});
    standOn(l, snap, 'card');
    for (let i = 0; i < 60; i++) l.step(1 / 60, snap, [], vp);
    l.moveToPoint(l.getState().x + 30);
    for (let i = 0; i < 60; i++) l.step(1 / 60, snap, [], vp);
    const from = l.getState();
    expect(from.facing).toBe(1);
    l.moveToPoint(from.x - 60, { backwards: true });
    const strides: number[] = [];
    let gait = from.gaitPhase;
    for (let i = 0; i < 120; i++) {
      const s = l.step(1 / 60, snap, [], vp);
      expect(s.facing).toBe(1);
      expect(s.gaitPhase).toBeGreaterThanOrEqual(0);
      expect(s.gaitPhase).toBeLessThan(1);
      const d = s.gaitPhase - gait;
      if (Math.abs(d) > 1e-6 && Math.abs(d) < 0.5) strides.push(d);
      gait = s.gaitPhase;
    }
    expect(l.getState().x).toBeCloseTo(from.x - 60, 0);
    expect(strides.length).toBeGreaterThan(5);
    expect(strides.every((d) => d < 0)).toBe(true);
    l.moveToPoint(from.x - 100);
    for (let i = 0; i < 60; i++) l.step(1 / 60, snap, [], vp);
    expect(l.getState().facing).toBe(-1);
  });

  it.each([[1, 1], [-1, 1], [1, 0.6], [-1, 1.6]] as const)('给了捏的位置（holdAt）、面朝 %i、大小 %f：身子吊在指针下面，慢慢滑过去，不猛地一沉；没给的照旧捏着身子正中', (facing, scale) => {
    const snap = createSnapshot({ platforms: [ground, platform('card', { x: 300, y: 500, width: 600, height: 100 })] });
    const vp = viewportFor(snap, { scale });
    const h = 72 * scale;
    for (const opts of [{ holdAt: HOLD }, {}]) {
      const l = held(opts);
      standOn(l, snap, 'card');
      for (let i = 0; i < 60; i++) l.step(1 / 60, snap, [], vp);
      l.moveToPoint(l.getState().x + facing * 40);
      for (let i = 0; i < 90; i++) l.step(1 / 60, snap, [], vp);
      const s0 = l.getState();
      expect(s0).toMatchObject({ facing, stance: 'grounded' });
      // 就捏在它身子正中，手不动
      const hand = { x: s0.x, y: s0.y - h / 2 };
      l.beginDrag(hand.x, hand.y);
      let y = s0.y;
      let step = 0;
      for (let i = 0; i < 60; i++) {
        const s = l.step(1 / 60, snap, [], vp);
        step = Math.max(step, Math.abs(s.y - y));
        y = s.y;
      }
      const s = l.getState();
      expect(s.y - hand.y).toBeCloseTo(h * (opts.holdAt?.up ?? 0.5), 0);
      expect((hand.x - s.x) * facing).toBeCloseTo(h * (opts.holdAt?.side ?? 0), 0);
      expect(step, '一帧挪了多少').toBeLessThan(h * 0.2);
    }
  });

  it('捏着尾巴尖拎起来、差不多原地放下：身子虽然垂到了卡片上沿下面，手还在上沿上面，蹬一下站回这张卡片上，不从它前面掉下去', () => {
    const snap = createSnapshot({ platforms: [ground, platform('card', { x: 300, y: 500, width: 600, height: 100 }), platform('low', { x: 200, y: 700, width: 800, height: 60 })] });
    const vp = viewportFor(snap);
    const drop = (lift: number, v = 0): LocomotionSnapshot => {
      const l = held();
      standOn(l, snap, 'card');
      const s0 = l.getState();
      l.beginDrag(s0.x, s0.y - 36);
      l.moveDrag(s0.x + 8, s0.y - lift, 8, 0);
      for (let i = 0; i < 40; i++) l.step(1 / 60, snap, [], vp);
      expect(l.getState().y).toBeGreaterThan(500);
      l.releaseDrag(0, v);
      let top = Infinity;
      const r = runUntil(l, snap, vp, (s) => {
        top = Math.min(top, s.y);
        return s.stance === 'grounded';
      }, { maxSec: 2 });
      expect(r.ok).toBe(true);
      expect(top, '只蹬一小下').toBeGreaterThan(500 - 72 * 0.3);
      return r.state;
    };
    expect(drop(40).anchorPlatformId).toBe(id('card'));
    expect(drop(80).anchorPlatformId).toBe(id('card'));
    // 手低了一点点，还在这张卡片跟前：还是这张；手远远伸到上沿下面，才是要把它放到下面去
    expect(drop(-20).anchorPlatformId).toBe(id('card'));
    expect(drop(-40).anchorPlatformId).toBe(id('low'));
  });

  // 上下两张隔得开的卡片；卡片里有字，掉下去就是从字前面掉下去
  const text = (name: string, y: number): PageSnapshot['platforms'][number] => platform(name, { x: 320, y, width: 540, height: 60 }, { semantic: 'text', framed: false, climbLeft: false, climbRight: false, walkableSegments: [] });
  const TWO = createSnapshot({ platforms: [ground, platform('card', { x: 300, y: 300, width: 600, height: 120 }), text('words', 320), platform('low', { x: 300, y: 560, width: 600, height: 120 }), text('more', 580)], walls: [] });
  /** 从 from 上拎到 (x, y)，停一下，松手；返回头一回站在哪儿 */
  const putDown = (l: MotionLocomotion, snap: PageSnapshot, scale: number, from: string, x: number, y: number, v = 0): LocomotionSnapshot['anchorPlatformId'] => {
    const vp = viewportFor(snap, { scale });
    standOn(l, snap, from);
    for (let i = 0; i < 30; i++) l.step(1 / 60, snap, [], vp);
    const s0 = l.getState();
    l.beginDrag(s0.x, s0.y - 10 * scale);
    for (let i = 0; i < 60; i++) {
      l.moveDrag(x, y, 0, 0);
      l.step(1 / 60, snap, [], vp);
    }
    l.releaseDrag(0, v);
    return runUntil(l, snap, vp, (s) => s.stance === 'grounded', { maxSec: 4 }).state.anchorPlatformId;
  };

  it.each([0.75, 1, 1.4])('大小 %f：捏着身子的哪一处拎起来，横着挪一点再轻轻放下，都站回原来那张卡片上，不从它前面掉到下面那张', (scale) => {
    for (const opts of [{ holdAt: HOLD }, {}]) for (const grab of [0.9, 0.7, 0.5, 0.35, 0.2, 0.05]) for (const slide of [-60, 0, 60]) {
      const l = held(opts);
      standOn(l, TWO, 'card');
      const at = putDown(l, TWO, scale, 'card', 600 + slide, 300 - 72 * scale * grab);
      expect(at, `捏在 ${grab}，挪 ${slide}，${opts.holdAt ? '捏着尾巴尖' : '捏着身子正中'}`).toBe(id('card'));
    }
  });

  it('拎到另一张卡片跟前轻轻放下：手对着它的上沿就站上去；手远远伸到上沿下面、扔出去的，照原样往下落', () => {
    const page = { ...TWO, platforms: [...TWO.platforms, platform('start', { x: 40, y: 700, width: 200, height: 60 })] };
    for (const opts of [{ holdAt: HOLD }, {}]) {
      // 手离上沿多远（往下为正）
      for (const dy of [-90, -60, -30, -10, 10, 25]) expect(putDown(held(opts), page, 1, 'start', 600, 300 + dy), `${dy}`).toBe(id('card'));
      expect(putDown(held(opts), page, 1, 'start', 600, 300 + 100)).toBe(id('low'));
    }
    expect(putDown(held(), page, 1, 'start', 600, 300 - 30, 700)).toBe(id('low'));
  });

  it('拎到矮矮的一条上面，脚已经过了它、快挨着下面那张了：落在脚边那张上，不往回窜', () => {
    const page = createSnapshot({ platforms: [ground, platform('strip', { x: 300, y: 300, width: 600, height: 20 }), platform('low', { x: 300, y: 400, width: 600, height: 120 }), platform('start', { x: 40, y: 700, width: 200, height: 60 })], walls: [] });
    // 手在那一条上面一点点，脚离下面那张只差十来像素
    expect(putDown(held(), page, 1, 'start', 600, 295)).toBe(id('low'));
    // 就是从那一条上拎起来的：站回去
    expect(putDown(held(), page, 1, 'strip', 600, 295)).toBe(id('strip'));
  });

  // 官方宠物的身子：变色龙捏着尾巴尖倒吊着，脚离手 84px；书签精灵捏着身子正中，脚离手 36px，头顶的回形针高出一截；牧羊犬提着后颈，脚离手 48px，身子最长
  const PETS = {
    变色龙: { heightPx: 64, holdAt: { up: 84 / 64, side: -6 / 64 }, paintBox: { above: 1, halfWidth: 0.58 } },
    书签精灵: { heightPx: 72, paintBox: { above: 1.32, halfWidth: 0.58 } },
    牧羊犬: { heightPx: 60, widthRatio: 1.05, holdAt: { up: 0.8, side: 0.1 }, paintBox: { above: 1.05, halfWidth: 0.68 } },
  } as const;
  /** 拎着时脚离手多远（占身高）：没写捏哪儿的捏身子正中 */
  const HANG = { 变色龙: 84 / 64, 书签精灵: 0.5, 牧羊犬: 0.8 } as const;
  const petOf = (name: keyof typeof PETS): MotionLocomotion => createMotionLocomotion({ ...PETS[name], random: seededRandom(1), params: { climbViewportWalls: false } });
  const PLAIN = { platforms: [ground], walls: [] } as const;
  const START = platform('start', { x: 40, y: 700, width: 200, height: 60 });
  const line = (of: string, y: number): PageSnapshot['platforms'][number] => platform(`${of}-text`, { x: 320, y: y + 12, width: 300, height: 20 }, { semantic: 'text', framed: false, climbLeft: false, climbRight: false, walkableSegments: [] });
  /** 从 from 上捏着 grip（离脚多高，占身高）拎起来，手停在 handY，轻轻松手；返回松手时脚在哪儿、头一回站在哪张上、三秒后还在哪张上 */
  const letGo = (name: keyof typeof PETS, snap: PageSnapshot, scale: number, from: string, grip: number, handY: number): { feet: number; on: string; stays: string } => {
    const vp = viewportFor(snap, { scale });
    const l = petOf(name);
    l.spawn({ ...snap, platforms: snap.platforms.filter((p) => p.id === id(from)) }, [], vp);
    const s0 = runUntil(l, snap, vp, (s) => s.stance === 'grounded' && !s.inTransit, { maxSec: 5 }).state;
    expect(s0.anchorPlatformId).toBe(id(from));
    l.beginDrag(s0.x, s0.y - PETS[name].heightPx * scale * grip);
    l.moveDrag(600, handY, 0, 0);
    const { y } = runUntil(l, snap, vp, () => false, { maxSec: 0.7 }).state;
    l.releaseDrag(0, 0);
    const on = runUntil(l, snap, vp, (s) => s.stance === 'grounded', { maxSec: 4 }).state.anchorPlatformId;
    const stays = runUntil(l, snap, vp, () => false, { maxSec: 3 }).state.anchorPlatformId;
    return { feet: y, on: String(on), stays: String(stays) };
  };

  it.each(['变色龙', '书签精灵', '牧羊犬'] as const)('%s 轻轻放到一叠卡片当中的一张跟前：不管多大、捏在哪儿、卡片多矮多挤，都站在访客对着的那张上，也不马上走开', (name) => {
    const TOP = 360;
    const wrong: string[] = [];
    let n = 0;
    for (const scale of [0.75, 1, 1.5]) for (const height of [40, 56, 90, 140, 200]) for (const gap of [24, 80, 160]) {
      const cards = [-2, -1, 0, 1, 2].map((i) => ({ i, y: TOP + i * (height + gap) })).filter(({ y }) => y >= 40 && y + height <= 780);
      const snap = createSnapshot({ ...PLAIN, platforms: [ground, START, ...cards.flatMap(({ i, y }) => [platform(`c${i}`, { x: 300, y, width: 600, height }), line(`c${i}`, y)])] });
      // 松手时手在那张上沿下面多少（往上为负）
      for (const grip of 'holdAt' in PETS[name] ? [0.2, 0.5, 0.8] : [0.5]) for (const hand of [-30, -20, -10, 0, 10, 20, 30]) {
        const r = letGo(name, snap, scale, 'start', grip, TOP + hand);
        // 脚边（六分之一个身子以内）就有一条上沿的是那张；手已经在上沿下面、脚离刚过的另一条更近的也是那张
        const [foot] = [...cards].sort((a, b) => Math.abs(a.y - r.feet) - Math.abs(b.y - r.feet));
        const off = foot ? Math.abs(foot.y - r.feet) : Infinity;
        const want = foot && (off <= (PETS[name].heightPx * scale) / 6 || (r.feet > foot.y && off < hand)) ? foot.i : 0;
        n++;
        if (r.on !== id(`c${want}`) || r.stays !== r.on) wrong.push(`大小 ${scale} 卡片高 ${height} 隔 ${gap} 捏 ${grip} 手 ${hand}：该在 ${want}，落在 ${r.on}，三秒后 ${r.stays}`);
      }
    }
    expect(n).toBeGreaterThan(300);
    expect(wrong).toEqual([]);
  }, 20_000);

  it.each(['变色龙', '书签精灵', '牧羊犬'] as const)('%s 从一大块的上沿拎下来，脚挨着里面那张卡片放下：站在那张卡片上，不跳回上面那条边', (name) => {
    for (const [scale, pads] of [[1, [70, 80, 100, 110]], [1.5, [90, 130, 160]]] as const) for (const pad of pads) for (const from of ['section', 'start']) for (const feet of [-6, 0, 6]) {
      const snap = createSnapshot({ ...PLAIN, platforms: [ground, START, platform('section', { x: 260, y: 240, width: 700, height: 500 }), platform('card', { x: 300, y: 240 + pad, width: 600, height: 150 }), line('card', 240 + pad)] });
      const h = PETS[name].heightPx * scale;
      // 捏得低、几乎没往下挪的另说：那是原地拎起来又放下
      const r = letGo(name, snap, scale, from, 0.9, 240 + pad + feet - h * HANG[name]);
      expect(Math.abs(r.feet - (240 + pad + feet))).toBeLessThan(2);
      expect(r, `大小 ${scale} 隔 ${pad} 从 ${from} 脚 ${feet}`).toMatchObject({ on: id('card'), stays: id('card') });
    }
  });

  it.each(['变色龙', '书签精灵', '牧羊犬'] as const)('%s 举在一张卡片上面一点松手、头顶挨着上面那张的字：落在下面这张上，不往上窜', (name) => {
    for (const scale of [1, 1.4]) for (const gap of [24, 60]) for (const above of [8, 30, 60]) {
      const snap = createSnapshot({ ...PLAIN, platforms: [ground, START, platform('up', { x: 300, y: 200, width: 600, height: 110 }), line('up', 200), platform('lo', { x: 300, y: 310 + gap, width: 600, height: 110 }), line('lo', 310 + gap)] });
      const h = PETS[name].heightPx * scale;
      const r = letGo(name, snap, scale, 'start', 0.5, 310 + gap - above - h * HANG[name]);
      // 手举到了上面那张的上沿跟前：那是要放在上面那张上
      const up = 310 + gap - above - h * HANG[name] - 200 <= Math.max(32, h / 2) && above > h / 6;
      expect(r, `大小 ${scale} 隔 ${gap} 离上沿 ${above}`).toMatchObject(up ? { on: id('up') } : { on: id('lo'), stays: id('lo') });
    }
  });

  it('卡片里挨着上沿有一张图（留了内边距）：放在图的上沿跟前也是站在卡片上，不站在卡片里面的图上', () => {
    const snap = createSnapshot({ ...PLAIN, platforms: [ground, START, platform('card', { x: 300, y: 400, width: 600, height: 300 }), platform('photo', { x: 316, y: 416, width: 568, height: 120 }, { semantic: 'media' })] });
    for (const name of ['变色龙', '书签精灵', '牧羊犬'] as const) for (const feet of [400, 410, 418]) expect(letGo(name, snap, 1, 'start', 0.5, feet - PETS[name].heightPx * HANG[name]).on, `${name} 脚在 ${feet}`).toBe(id('card'));
  });

  it('捏着尾巴尖拎到窗口底边跟前：脚碰到底边就不再往下沉，指针贴着底边时也还露着半个身子', () => {
    const snap = createSnapshot({ platforms: [ground, box] });
    const vp = viewportFor(snap);
    const l = held();
    l.spawn(snap, [], vp);
    settle(l, snap, vp);
    l.beginDrag(300, 400);
    for (let y = 400; y <= 796; y += 6) {
      l.moveDrag(300, y, 0, 6);
      for (let i = 0; i < 4; i++) l.step(1 / 60, snap, [], vp);
      expect(l.getState().y).toBeLessThanOrEqual(Math.max(800, y + 36) + 1);
    }
  });

  it.each([[2200, -400], [3900, -1200], [1500, 0], [-1500, -300], [-3900, 200]])('用力往旁边扔（%i, %i）：朝那边飞出去，落在看得见的台面上，不收住直直掉在手底下', (vx, vy) => {
    const snap = createSnapshot();
    const vp = viewportFor(snap);
    const l = make();
    const from = vx > 0 ? 300 : 740;
    standOn(l, snap, vx > 0 ? 'card-a' : 'card-b');
    l.beginDrag(from, 200);
    for (let i = 0; i < 20; i++) {
      l.moveDrag(from, 200, 0, 0);
      l.step(1 / 60, snap, [], vp);
    }
    const x0 = l.getState().x;
    l.releaseDrag(vx, vy);
    let out = 0;
    const r = runUntil(l, snap, vp, (s) => {
      if (s.offscreenDurationSec > 0) out++;
      return s.stance === 'grounded';
    }, { maxSec: 6 });
    expect(r.ok).toBe(true);
    expect(Math.sign(r.state.x - x0)).toBe(Math.sign(vx));
    expect(Math.abs(r.state.x - x0)).toBeGreaterThan(72 * 2);
    expect(r.state.anchorPlatformId).not.toBe(id('ground'));
    expect(out, '飞出去过再回来').toBeLessThan(120);
  });

  it.each([[2200, -400], [3900, -1200], [1500, 0], [-1500, -300], [-3900, 200], [-2400, -900]])('用力往旁边扔（%i, %i）：一路上说得准还有多久落地，撞墙弹回来也算在内', (vx, vy) => {
    const snap = createSnapshot();
    const vp = viewportFor(snap);
    const l = make();
    const from = vx > 0 ? 300 : 740;
    standOn(l, snap, vx > 0 ? 'card-a' : 'card-b');
    l.beginDrag(from, 200);
    for (let i = 0; i < 20; i++) {
      l.moveDrag(from, 200, 0, 0);
      expect(l.step(1 / 60, snap, [], vp).landsInSec).toBeUndefined();
    }
    l.releaseDrag(vx, vy);
    const told: number[] = [];
    let down = false;
    // 头一回碰到台面：落住了，或者正往下掉、突然往上弹
    for (let i = 0, was = vy; i < 360 && !down; i++) {
      const s = l.step(1 / 60, snap, [], vp);
      down = s.stance === 'grounded' || (was > 200 && s.vy < 0);
      was = s.vy;
      if (!down) told.push(s.landsInSec ?? Infinity);
    }
    expect(down).toBe(true);
    expect(told.length).toBeGreaterThan(8);
    for (const [i, sec] of told.entries()) expect(Math.abs(sec - (told.length - i) / 60), `第 ${String(i)} 帧`).toBeLessThan(0.03);
    const r = runUntil(l, snap, vp, (s) => s.stance === 'grounded', { maxSec: 6 });
    expect(r.state.landsInSec).toBeUndefined();
  });

  it('可见区里没有一截站上去不压字的台面（手机上卡片挨着字）：松手后照样落在看得见的台面上，不穿过去一直往下掉', () => {
    // 字块 a 顶在视口上沿；卡片 b 正上方就是 a 的字；代码块 c 站上去身子会跨过 b 的下边；视口底边没有地面
    const words = platform('a', { x: 200, y: 0, width: 600, height: 200 }, { climbLeft: false, climbRight: false });
    const card = platform('b', { x: 200, y: 230, width: 600, height: 60 });
    const code = platform('c', { x: 200, y: 310, width: 600, height: 80 }, { semantic: 'code', climbLeft: false, climbRight: false });
    const snap = createSnapshot({ platforms: [words, card, code], walls: [] });
    const vp = viewportFor(snap);
    const l = make();
    l.spawn(snap, [], vp);
    l.step(1 / 60, snap, [], vp);
    l.beginDrag(500, 120);
    l.moveDrag(500, 120, 0, 0);
    l.step(1 / 60, snap, [], vp);
    l.releaseDrag(0, 0);
    const r = runUntil(l, snap, vp, (s) => s.stance === 'grounded', { maxSec: 6 });
    expect(r.ok).toBe(true);
    expect(r.state.anchorPlatformId).toBe(id('b'));
    expect(r.state.y).toBeCloseTo(230, 3);
  });

  it('页面滚动把站的卡片带进吸顶页头后面：滚的时候跟着卡片走（不往下掉、不掠过整屏），滚停后很快从页头后面落回看得见的台面', () => {
    const header = { id: id('header'), scrollParentId: null, rect: { x: 0, y: 0, width: 1280, height: 56 }, borderRadius: 0, zOrder: 10, alwaysFront: true };
    let dy = 0;
    // 感知在吸顶栏下沿往下 40px 内把台面段切掉
    const card = (): ReturnType<typeof platform> => platform('card', { x: 300, y: 400 - dy, width: 600, height: 200 }, { walkableSegments: 400 - dy <= 96 ? [] : [[300, 900]] });
    const shelf = (): ReturnType<typeof platform> => platform('shelf', { x: 250, y: 640 - dy * 0.2, width: 700, height: 30 });
    const snapAt = (): PageSnapshot => createSnapshot({ platforms: [ground, card(), shelf()], walls: [], occluders: [header] });
    const vp = viewportFor(snapAt());
    const l = make();
    standOn(l, snapAt(), 'card');
    let airborne = 0;
    const ride = runUntil(l, () => {
      dy = Math.min(380, dy + 4);
      return snapAt();
    }, vp, (s) => {
      if (s.stance === 'airborne') airborne++;
      return dy >= 380;
    }, { maxSec: 4 });
    expect(ride.ok).toBe(true);
    // 滚的时候一直站在卡片上，跟着进了页头后面
    expect(airborne).toBe(0);
    expect(ride.state.anchorPlatformId).toBe(id('card'));
    // 滚停后两秒来钟回到看得见的台面上（不落到窗口下沿上）：等 0.8 s 左右，再从页头后面落下来
    const back = runUntil(l, snapAt, vp, (s) => {
      expect(s.anchorPlatformId).not.toBe(ground.id);
      return s.stance === 'grounded' && s.anchorPlatformId === id('shelf');
    }, { maxSec: 2.2 });
    expect(back.ok).toBe(true);
  });

  it('官方宠物（不把视口边当路）松手落在空处：从窗口底边掉出去，很快从底边探头，再跳上近处的卡片；不站在窗口下沿上，也不一碰底边就弹回去', () => {
    const card = platform('card', { x: 700, y: 420, width: 300, height: 120 });
    const snap = createSnapshot({ platforms: [ground, card], walls: [] });
    const vp = viewportFor(snap);
    const l = createMotionLocomotion({ heightPx: 72, random: seededRandom(1), params: { climbViewportWalls: false } });
    standOn(l, snap, 'card');
    l.beginDrag(300, 200);
    l.moveDrag(300, 200, 0, 0);
    l.step(1 / 60, snap, [], vp);
    l.releaseDrag(0, 0);
    let onFloor = 0;
    let unseen = 0;
    const seen: Array<string | null> = [];
    const r = runUntil(l, snap, vp, (s) => {
      if (s.stance === 'grounded' && s.anchorPlatformId === ground.id) onFloor++;
      if (s.y - 72 > 800) unseen++;
      if ((s.flung ?? null) !== seen.at(-1)) seen.push(s.flung ?? null);
      return s.stance === 'grounded' && s.anchorPlatformId === id('card');
    }, { maxSec: 5 });
    expect(r.ok).toBe(true);
    expect(onFloor).toBe(0);
    expect(seen).toEqual([null, 'flying', 'out', 'peeking', 'back', null]);
    expect(unseen / 60, '看不见的工夫').toBeLessThan(1.6);
  });

  it('站的卡片顶边贴在吸顶页头下面（脚露着、头伸进页头底下），正在卡片上溜达：不沿着页头底下一直走，挪到整个看得见的台面上', () => {
    const header = { id: id('header'), scrollParentId: null, rect: { x: 0, y: 0, width: 1280, height: 56 }, borderRadius: 0, zOrder: 10, alwaysFront: true };
    const top = platform('top', { x: 100, y: 110, width: 1000, height: 200 });
    const low = platform('low', { x: 300, y: 420, width: 600, height: 120 });
    const snap = createSnapshot({ platforms: [ground, top, low], walls: [], occluders: [header] });
    const vp = viewportFor(snap);
    const l = make();
    standOn(l, snap, 'top');
    expect(l.moveToPoint(1050)).toBe(true);
    let under = 0;
    const r = runUntil(l, snap, vp, (s) => {
      if (s.stance === 'grounded' && s.anchorPlatformId === id('top')) under++;
      return s.stance === 'grounded' && s.anchorPlatformId === id('low') && !s.inTransit;
    }, { maxSec: 6 });
    expect(r.ok).toBe(true);
    // 头在页头底下待不到 1.5 s（HEAD_UNDER_SEC 0.5 s 后就动身）
    expect(under / 60).toBeLessThan(1.5);
  });

  it('台面随页面往下滚、滑出窗口底边，那截窗口下沿贴着字：不站在字上，从底边跳回看得见的台面', () => {
    let dy = 0;
    const card = (): ReturnType<typeof platform> => platform('card', { x: 300, y: 600 + dy, width: 600, height: 200 });
    const shelf = (): ReturnType<typeof platform> => platform('shelf', { x: 250, y: 380 + dy * 0.2, width: 400, height: 30 });
    // 窗口下沿在卡片那一截被切掉了（贴着底边的字上面站不下）：台面滑下去时没法顺势踩到下沿上
    const floor = platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false, walkableSegments: [[0, 200], [1000, 1280]] });
    const snapAt = (): PageSnapshot => createSnapshot({ platforms: [floor, card(), shelf()], walls: [], occluders: [] });
    const vp = viewportFor(snapAt());
    const l = make();
    standOn(l, snapAt(), 'card');
    let below = 0;
    let onText = 0;
    const r = runUntil(l, () => {
      dy = Math.min(300, dy + 6);
      return snapAt();
    }, vp, (s) => {
      // 滚的时候跟着卡片走（会被带到底边下面）；滚停后才算
      if (s.y > 800 + 2 && dy >= 300) below++;
      if (s.stance === 'grounded' && s.anchorPlatformId === id('ground') && s.x > 200 && s.x < 1000) onText++;
      return dy >= 300 && s.stance === 'grounded' && s.anchorPlatformId === id('shelf');
    }, { maxSec: 6 });
    expect(r.ok).toBe(true);
    expect(onText).toBe(0);
    // 滚停后脚在底边下面最多一小会儿（60fps 下 0.6 s 以内）
    expect(below).toBeLessThanOrEqual(36);
    expect(r.stances.has('airborne')).toBe(true);
  });

  it('爬着的那面墙随页面往下滚出窗口底边：松手站到窗口下沿上，不贴着看不见的墙在画外接着爬', () => {
    let dy = 0;
    const shelf = (): ReturnType<typeof platform> => platform('shelf', { x: 100, y: 760 + dy, width: 1000, height: 20 }, { climbLeft: false, climbRight: false });
    const tower = (): ReturnType<typeof platform> => platform('tower', { x: 600, y: 420 + dy, width: 300, height: 340 });
    const snapAt = (): PageSnapshot => createSnapshot({ platforms: [ground, shelf(), tower()], walls: [], occluders: [] });
    const vp = viewportFor(snapAt());
    const l = make();
    standOn(l, snapAt(), 'shelf');
    expect(l.navigateToPlatform(id('tower'))).toBe(true);
    const up = runUntil(l, snapAt, vp, (s) => s.stance === 'climbing' && s.y < 700, { maxSec: 20 });
    expect(up.ok).toBe(true);
    // 一次滚轮：0.33 s 里往下滚 300px
    let hidden = 0;
    let floor = false;
    const r = runUntil(l, () => {
      dy = Math.min(300, dy + 15);
      return snapAt();
    }, vp, (s) => {
      if (s.y > 800 + 2) hidden++;
      if (s.stance === 'grounded' && s.anchorPlatformId === id('ground')) floor = true;
      // 之后从窗口下沿接着爬上那块台面（墙的下半截在窗口外，上半截看得见）
      return dy >= 300 && s.stance === 'grounded' && s.anchorPlatformId === id('tower') && !s.inTransit;
    }, { maxSec: 10 });
    expect(r.ok).toBe(true);
    expect(floor).toBe(true);
    // 脚在窗口底边下面最多几帧（60fps 下 0.3 s 以内）
    expect(hidden).toBeLessThanOrEqual(18);
  });

  it('站在裁剪框（演示卡片的舞台）里的台面上，页面滚动把它带到页头下面、那一截被切掉：跟着台面走，不当成踩空掉过整屏', () => {
    const header = { id: id('header'), scrollParentId: null, rect: { x: 0, y: 0, width: 1280, height: 56 }, borderRadius: 0, zOrder: 10, alwaysFront: true };
    let dy = 0;
    const floor = (): ReturnType<typeof platform> => platform('floor', { x: 300, y: 400 - dy, width: 600, height: 16 }, { scrollParentId: id('scene'), walkableSegments: 400 - dy <= 96 ? [] : [[300, 900]] });
    const snapAt = (): PageSnapshot => createSnapshot({ platforms: [ground, floor()], walls: [], occluders: [header] });
    const vp = viewportFor(snapAt());
    const l = createMotionLocomotion({ heightPx: 72, random: seededRandom(1), params: { climbViewportWalls: false } });
    standOn(l, snapAt(), 'floor');
    // 滚到顶边在页头下沿往下 24px 停住（这一带的台面段被感知切掉），再等 0.2 s
    const r = runUntil(l, () => {
      dy = Math.min(320, dy + 40);
      return snapAt();
    }, vp, (s) => {
      expect(s.stance).not.toBe('airborne');
      return false;
    }, { maxSec: 0.35 });
    expect(r.state.anchorPlatformId).toBe(id('floor'));
    expect(r.state.y).toBeCloseTo(80, 0);
  });

  it('跳到半空时页面滚了：弧线跟着要落的台面一起挪，照样落在它上面', () => {
    let dy = 0;
    const from = (): ReturnType<typeof platform> => platform('from', { x: 200, y: 600 - dy, width: 200, height: 40 });
    const to = (): ReturnType<typeof platform> => platform('to', { x: 520, y: 560 - dy, width: 200, height: 40 });
    const snapAt = (): PageSnapshot => createSnapshot({ platforms: [ground, from(), to()], walls: [] });
    const vp = viewportFor(snapAt());
    const l = createMotionLocomotion({ heightPx: 72, random: seededRandom(1), params: { climbViewportWalls: false } });
    standOn(l, snapAt(), 'from');
    expect(l.navigateToPlatform(id('to'))).toBe(true);
    expect(runUntil(l, snapAt, vp, (s) => s.stance === 'airborne', { maxSec: 5 }).ok).toBe(true);
    // 起跳后读者又滑了一下：两块台面一口气往上走 300px
    dy = 300;
    const r = runUntil(l, snapAt, vp, (s) => s.stance === 'grounded', { maxSec: 2 });
    expect(r.ok).toBe(true);
    expect(r.state.anchorPlatformId).toBe(id('to'));
    expect(r.state.y).toBeCloseTo(260, 0);
  });

  it('跳到半空时要落的台面没了（卡片合上）：当自由下落，落在下面看得见的台面上，不一路掉出画', () => {
    const from = platform('from', { x: 200, y: 400, width: 200, height: 40 });
    const to = platform('to', { x: 520, y: 360, width: 200, height: 40 });
    const shelf = platform('shelf', { x: 100, y: 640, width: 900, height: 30 });
    let gone = false;
    const snapAt = (): PageSnapshot => createSnapshot({ platforms: gone ? [ground, from, shelf] : [ground, from, to, shelf], walls: [] });
    const vp = viewportFor(snapAt());
    const l = createMotionLocomotion({ heightPx: 72, random: seededRandom(1), params: { climbViewportWalls: false } });
    standOn(l, snapAt(), 'from');
    expect(l.navigateToPlatform(id('to'))).toBe(true);
    expect(runUntil(l, snapAt, vp, (s) => s.stance === 'airborne' && s.x > 430, { maxSec: 5 }).ok).toBe(true);
    gone = true;
    const r = runUntil(l, snapAt, vp, (s) => s.stance === 'grounded', { maxSec: 2 });
    expect(r.state.anchorPlatformId).toBe(id('shelf'));
  });

  it('官方宠物站的卡片随页面滑出窗口底边、可见区里别无可站：从窗口底边跳上来站在下沿上，不从画面里消失；卡片滚回来就跳回去', () => {
    let dy = 0;
    const card = (): ReturnType<typeof platform> => platform('card', { x: 300, y: 600 + dy, width: 600, height: 200 });
    const snapAt = (): PageSnapshot => createSnapshot({ platforms: [ground, card()], walls: [] });
    const vp = viewportFor(snapAt());
    const l = createMotionLocomotion({ heightPx: 72, random: seededRandom(1), params: { climbViewportWalls: false } });
    standOn(l, snapAt(), 'card');
    let highest = 0;
    const away = runUntil(l, () => {
      dy = Math.min(500, dy + 25);
      return snapAt();
    }, vp, (s) => {
      if (dy >= 500) highest = Math.max(highest, vp.visible.height - s.y);
      return dy >= 500 && s.stance === 'grounded' && s.anchorPlatformId === ground.id;
    }, { maxSec: 3 });
    expect(away.ok).toBe(true);
    // 从底边下面冒上来，不是从顶上掉过一整屏
    expect(highest).toBeLessThan(72);
    // 就站在那儿，不再掉出去；大脑也不当它在画外
    const stay = runUntil(l, snapAt, vp, (s) => s.anchorPlatformId !== ground.id || s.offscreenDurationSec > 0.35, { maxSec: 5 });
    expect(stay.ok).toBe(false);
    const back = runUntil(l, () => {
      dy = Math.max(0, dy - 25);
      return snapAt();
    }, vp, (s) => dy === 0 && s.stance === 'grounded' && s.anchorPlatformId === id('card'), { maxSec: 4 });
    expect(back.ok).toBe(true);
  });

  it('官方宠物在可见区里别无可站时松手（能站的都在屏幕外面）：站在窗口下沿上等着，不掉出画；台面滚进来就跳上去', () => {
    let y = 1100;
    const card = (): ReturnType<typeof platform> => platform('card', { x: 300, y, width: 600, height: 120 });
    const snapAt = (): PageSnapshot => createSnapshot({ platforms: [ground, card()], walls: [] });
    const vp = viewportFor(snapAt());
    const l = createMotionLocomotion({ heightPx: 72, random: seededRandom(1), params: { climbViewportWalls: false } });
    l.spawn(snapAt(), [], vp);
    settle(l, snapAt(), vp);
    l.beginDrag(640, 300);
    l.moveDrag(640, 300, 0, 0);
    l.step(1 / 60, snapAt(), [], vp);
    l.releaseDrag(0, 0);
    const down = runUntil(l, snapAt, vp, (s) => s.stance === 'grounded', { maxSec: 4 });
    expect(down.state.anchorPlatformId).toBe(ground.id);
    const stay = runUntil(l, snapAt, vp, (s) => s.y > vp.visible.height + 1, { maxSec: 3 });
    expect(stay.ok).toBe(false);
    y = 500;
    expect(runUntil(l, snapAt, vp, (s) => s.stance === 'grounded' && s.anchorPlatformId === id('card'), { maxSec: 3 }).ok).toBe(true);
  });

  describe('官方宠物遇上一下跳滚很远（页内链接、回到顶部）：旧台面当场就不在快照里了', () => {
    const title = platform('title', { x: 0, y: 560, width: 900, height: 60 }, { semantic: 'heading', perch: 'never' });
    const line = platform('line', { x: 0, y: 640, width: 1280, height: 16 });
    const card = platform('card', { x: 200, y: 400, width: 500, height: 200 });
    const before = createSnapshot({ platforms: [ground, card], walls: [], scrollY: 1000 });
    const jump = (scrollY: number): { ys: number[]; end: LocomotionSnapshot; ok: boolean } => {
      const l = createMotionLocomotion({ heightPx: 72, random: seededRandom(1), params: { climbViewportWalls: false } });
      standOn(l, before, 'card');
      const vp = viewportFor(before);
      l.step(1 / 60, before, [], vp);
      // 感知先丢掉旧台面，下一帧才扫到新的一屏
      const blank = createSnapshot({ platforms: [ground], walls: [], scrollY });
      const after = createSnapshot({ platforms: [ground, title, line], walls: [], scrollY });
      const ys = [l.step(1 / 60, blank, [], vp).y];
      const r = runUntil(l, after, vp, (s) => {
        ys.push(s.y);
        return s.stance === 'grounded' && !s.inTransit && s.anchorPlatformId === id('line');
      }, { maxSec: 6 });
      return { ys, end: r.state, ok: r.ok };
    };

    it('往下跳：跟着旧的一屏从上面出画，再回到新一屏里不压字的地方，不当场掉在标题上', () => {
      const { ys, end, ok } = jump(4000);
      expect(ys[0]).toBeLessThan(0);
      expect(ok).toBe(true);
      expect(end.x).toBeGreaterThan(900);
    });

    it('往回跳：从底边出画，再从底边跳回来', () => {
      const { ys, end, ok } = jump(0);
      expect(ys[0]).toBeGreaterThan(800);
      expect(ok).toBe(true);
      expect(end.x).toBeGreaterThan(900);
    });

    it('页面只滚了一点、台面是自己没了的：照常往下落，不出画', () => {
      const { ys } = jump(1010);
      expect(ys[0]).toBeGreaterThan(380);
      expect(Math.max(...ys)).toBeLessThanOrEqual(801);
    });
  });

  describe('官方宠物被访客放下（climbViewportWalls: false）：怎么放都不会弄丢', () => {
    const own = (seed = 1): MotionLocomotion => createMotionLocomotion({ heightPx: 72, random: seededRandom(seed), params: { climbViewportWalls: false } });
    /** 在 (x, y) 松手，跟到站稳在 target 上；返回途中有没有掉出窗口底边 */
    const drop = (l: MotionLocomotion, snap: PageSnapshot, x: number, y: number, target: string, maxSec = 4): { ok: boolean; left: boolean; floorSec: number; stirred: boolean } => {
      const vp = viewportFor(snap);
      l.beginDrag(x, y);
      runUntil(l, snap, vp, () => false, { maxSec: 0.3 });
      l.releaseDrag(0, 0);
      let left = false;
      let floorSec = 0;
      let stirred = false;
      const floor = vp.visible.y + vp.visible.height;
      // 松手时脚可以垂在底边下面，从那儿蹦上来；不许再往下掉
      let lowest = Math.max(floor, l.step(1 / 60, snap, [], vp).y);
      const r = runUntil(l, snap, vp, (s) => {
        if (s.stirring) stirred = true;
        if (s.y > lowest + 1) left = true;
        lowest = Math.max(floor, Math.min(lowest, s.y));
        if (s.stance === 'grounded' && s.anchorPlatformId === ground.id) floorSec += 1 / 60;
        return s.stance === 'grounded' && s.anchorPlatformId === id(target);
      }, { maxSec });
      return { ok: r.ok, left, floorSec, stirred };
    };

    it('放在窗口底边上：就站在那儿，待上好一阵，看一眼再跳回唯一的那块台面上（在老远的另一头也跳），不掉出画再从顶上冒出来', () => {
      const card = platform('far', { x: 1000, y: 76, width: 240, height: 400 }, { climbLeft: false, climbRight: false });
      const snap = createSnapshot({ platforms: [ground, card], walls: [] });
      const l = own();
      standOn(l, snap, 'far');
      const r = drop(l, snap, 120, 760, 'far', 20);
      expect(r).toMatchObject({ ok: true, left: false });
      expect(r.floorSec).toBeGreaterThan(8);
      expect(r.floorSec).toBeLessThan(15);
      expect(r.stirred).toBe(true);
    });

    it('松在通栏细线贴着窗口边的那一头、旁边那截因为上面的字不能站：走进窗口里，不半个身子留在外面', () => {
      const line = platform('line', { x: 0, y: 540, width: 1280, height: 1 }, { climbLeft: false, climbRight: false });
      const words = platform('words', { x: 900, y: 460, width: 280, height: 40 }, { semantic: 'text', climbLeft: false, climbRight: false, walkableSegments: [] });
      const snap = createSnapshot({ platforms: [ground, line, words], walls: [] });
      const l = createMotionLocomotion({ heightPx: 72, random: seededRandom(1), params: { climbViewportWalls: false }, paintBox: { above: 1.32, halfWidth: 0.58 } });
      standOn(l, snap, 'line');
      drop(l, snap, 1268, 500, 'line');
      const half = 72 * 0.58;
      const r = runUntil(l, snap, viewportFor(snap), (s) => s.stance === 'grounded' && s.x + half <= 1280 && !s.inTransit, { maxSec: 8 });
      expect(r.ok).toBe(true);
    });

    it('放在窗口底边上、可见区里唯一的台面上面紧挨着字（站上去身子会压到字）：站够了也跳上去，不掉出画等到下一次滚动', () => {
      const words = platform('words', { x: 0, y: 560, width: 1280, height: 60 }, { semantic: 'text', perch: 'never' });
      const line = platform('line', { x: 0, y: 640, width: 1280, height: 40 });
      const snap = createSnapshot({ platforms: [ground, words, line], walls: [] });
      const l = own();
      standOn(l, snap, 'line');
      expect(drop(l, snap, 600, 770, 'line', 20)).toMatchObject({ ok: true, left: false });
    });

    it('松在卡片标题上：跳上旁边的那条线，不穿过正文和按钮掉到下一张卡片上', () => {
      const shelf = platform('shelf', { x: 200, y: 300, width: 400, height: 16 });
      const title = platform('title', { x: 220, y: 330, width: 300, height: 30 }, { semantic: 'heading', perch: 'never' });
      const text = platform('text', { x: 220, y: 380, width: 360, height: 60 }, { semantic: 'text', perch: 'never' });
      const next = platform('next', { x: 200, y: 640, width: 400, height: 120 });
      const snap = createSnapshot({ platforms: [ground, shelf, title, text, next], walls: [] });
      const l = own();
      standOn(l, snap, 'shelf');
      const r = drop(l, snap, 360, 310, 'shelf', 2);
      expect(r).toMatchObject({ ok: true, left: false });
      // 扔出去的不改落点：照抛物线落到下面
      l.beginDrag(360, 310);
      runUntil(l, snap, viewportFor(snap), () => false, { maxSec: 0.3 });
      l.releaseDrag(0, 700);
      expect(runUntil(l, snap, viewportFor(snap), (s) => s.stance === 'grounded' && s.anchorPlatformId === id('next'), { maxSec: 2 }).ok).toBe(true);
    });

    it('松在正文上、正下方不远的那块台面整条都压着字：落在访客放的那块上，站一阵，再自己挪到下面空着的那条线上', () => {
      const text = platform('text', { x: 200, y: 300, width: 600, height: 90 }, { semantic: 'text', perch: 'never' });
      const chips = platform('chips', { x: 200, y: 410, width: 600, height: 40 });
      const line = platform('line', { x: 200, y: 640, width: 600, height: 16 });
      const snap = createSnapshot({ platforms: [ground, text, chips, line], walls: [] });
      const vp = viewportFor(snap);
      const l = own();
      standOn(l, snap, 'line');
      l.beginDrag(500, 340);
      runUntil(l, snap, vp, () => false, { maxSec: 0.3 });
      l.releaseDrag(0, 0);
      l.step(1 / 60, snap, [], vp);
      const r = runUntil(l, snap, vp, (s) => s.stance === 'grounded', { maxSec: 3 });
      expect(r.state.anchorPlatformId).toBe(id('chips'));
      expect(runUntil(l, snap, vp, (s) => s.anchorPlatformId !== id('chips'), { maxSec: 10 }).ok, '刚放下就走开').toBe(false);
      expect(runUntil(l, snap, vp, (s) => s.stance === 'grounded' && s.anchorPlatformId === id('line'), { maxSec: 20 }).ok).toBe(true);
    });

    it.each([['脚刚过上沿', 356], ['脚还在上沿上面', 340]] as const)('画面里一处不压字的都没有（卡片挨着卡片，上面还有吸顶页头）：放在哪张上就在哪张上站一阵，不马上又跳到窗口底边去（%s）', (_name, y) => {
      const row = (i: number): PageSnapshot['platforms'] => {
        const top = 90 + i * 150;
        const words = Array.from({ length: 5 }, (_, k) => ({ x: 214, y: top + 8 + k * 24, width: 570, height: 24 }));
        return [
          platform(`c${String(i)}`, { x: 200, y: top, width: 600, height: 136 }, { framed: true }),
          platform(`t${String(i)}`, { x: 214, y: top + 8, width: 570, height: 120 }, { semantic: 'text', perch: 'never', climbLeft: false, climbRight: false, walkableSegments: [], lines: words }),
        ];
      };
      const snap = createSnapshot({ platforms: [ground, ...[0, 1, 2, 3, 4].flatMap(row)], walls: [] });
      const vp = viewportFor(snap, { visible: { x: 0, y: 64, width: 1280, height: 736 } });
      const l = own();
      standOn(l, snap, 'c0');
      l.beginDrag(500, y);
      runUntil(l, snap, vp, () => false, { maxSec: 0.3 });
      l.releaseDrag(0, 0);
      l.step(1 / 60, snap, [], vp);
      expect(runUntil(l, snap, vp, (s) => s.stance === 'grounded', { maxSec: 3 }).state.anchorPlatformId).toBe(id('c2'));
      expect(runUntil(l, snap, vp, (s) => s.anchorPlatformId !== id('c2'), { maxSec: 10 }).ok, '刚放下就走开').toBe(false);
    });

    it('出生时页面还没扫完、扫完发现没有宽敞的地方：在压字最少的地方露面，不一直等在画外', () => {
      const words = platform('words', { x: 0, y: 300, width: 1280, height: 90 }, { semantic: 'text', perch: 'never' });
      const card = platform('card', { x: 40, y: 410, width: 1200, height: 380 });
      const full = createSnapshot({ platforms: [platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false, walkableSegments: [] }), words, card], walls: [] });
      const empty = createSnapshot({ platforms: [ground], walls: [] });
      const vp = viewportFor(full);
      const l = own();
      l.spawn(empty, [], vp);
      runUntil(l, empty, vp, () => false, { maxSec: 0.2 });
      // 卡片上沿贴着字，窗口下沿那儿是卡片里面的空处：站下沿
      expect(runUntil(l, full, vp, (s) => s.stance === 'grounded' && s.anchorPlatformId === ground.id, { maxSec: 6 }).ok).toBe(true);
      expect(runUntil(l, full, vp, (s) => s.y > 801, { maxSec: 6 }).ok).toBe(false);
    });

    it('出生时先落在了窗口下沿上，随后才认出那儿和满屏都是字：留在画面里，不掉出画一去不回', () => {
      const words = platform('words', { x: 0, y: 300, width: 1280, height: 90 }, { semantic: 'text', perch: 'never' });
      const card = platform('card', { x: 40, y: 410, width: 1200, height: 380 });
      const cut = platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false, walkableSegments: [] });
      const vp = viewportFor(createSnapshot({ platforms: [ground], walls: [] }));
      const l = own();
      const early = createSnapshot({ platforms: [ground], walls: [] });
      l.spawn(early, [], vp);
      expect(runUntil(l, early, vp, (s) => s.stance === 'grounded', { maxSec: 5 }).state.anchorPlatformId).toBe(ground.id);
      const full = createSnapshot({ platforms: [cut, words, card], walls: [] });
      runUntil(l, full, vp, () => false, { maxSec: 6 });
      expect(runUntil(l, full, vp, (s) => s.y > 801 || s.stance !== 'grounded', { maxSec: 4 }).ok).toBe(false);
    });

    it('出生时认出了一部分台面、先站在窗口下沿上，随后才认出满屏是字、没有一处不压字：不留在字前面，等滚到有地方再露面', () => {
      const lines = [100, 180, 260, 340, 420, 500, 580, 660].map((y) => platform(`w${y}`, { x: 40, y, width: 1200, height: 60 }, { semantic: 'text', framed: false, climbLeft: false, climbRight: false, walkableSegments: [] }));
      const last = platform('last', { x: 40, y: 740, width: 1200, height: 24 }, { semantic: 'text', framed: false, climbLeft: false, climbRight: false, walkableSegments: [] });
      const cut = platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false, isFixed: true, walkableSegments: [] });
      const early = createSnapshot({ platforms: [ground, lines[0] as (typeof lines)[number]], walls: [] });
      const vp = viewportFor(early);
      const l = own();
      l.spawn(early, [], vp);
      expect(runUntil(l, early, vp, (s) => s.stance === 'grounded', { maxSec: 5 }).state.anchorPlatformId).toBe(ground.id);
      const full = createSnapshot({ platforms: [cut, ...lines.slice(0, 7), last], walls: [] });
      runUntil(l, full, vp, () => false, { maxSec: 4 });
      expect(runUntil(l, full, vp, (s) => s.y <= 800, { maxSec: 6 }).ok).toBe(false);
      const open = createSnapshot({ platforms: [ground, lines[0] as (typeof lines)[number], platform('shelf', { x: 200, y: 620, width: 700, height: 30 })], walls: [] });
      expect(runUntil(l, open, vp, (s) => s.stance === 'grounded', { maxSec: 5 }).ok).toBe(true);
    });

    it('放下的那一刻窗口下沿挪了位置（双指放大）、可见区里什么也没有：错过了下沿也马上回来，不等到下一次滚动', () => {
      const words: PageSnapshot = createSnapshot({ platforms: [platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false, walkableSegments: [] })], walls: [] });
      const wide = viewportFor(words);
      const zoomed = { ...wide, visible: { x: 0, y: 0, width: 640, height: 400 } };
      const l = own();
      l.spawn(words, [], wide);
      l.beginDrag(320, 100);
      runUntil(l, words, wide, () => false, { maxSec: 0.3 });
      l.releaseDrag(0, 0);
      const r = runUntil(l, words, zoomed, (s) => s.stance === 'grounded', { maxSec: 5 });
      expect(r.ok).toBe(true);
      expect(r.state.y).toBeCloseTo(400, 0);
    });

    it('松手在卡片旁边、屏幕边上露出来的一小截线上：半个身子在屏幕外，挪到卡片上', () => {
      const width = 390;
      const floor = platform('ground', { x: 0, y: 844, width, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false });
      const foot = platform('foot', { x: 0, y: 536, width, height: 1 }, { semantic: 'media', climbLeft: false, climbRight: false, walkableSegments: [[0, 28], [362, 390]] });
      const card = platform('card', { x: 16, y: 536, width: 358, height: 170 }, { climbLeft: false, climbRight: false, walkableSegments: [[28, 362]] });
      // 上面一行链接占着中间：这一屏没有一处不压字，按整页的台面算，那一小截也站得住
      const link = platform('link', { x: 100, y: 470, width: 190, height: 24 }, { climbLeft: false, climbRight: false, walkableSegments: [] });
      const snap = createSnapshot({ width, height: 844, platforms: [floor, link, foot, card], walls: [] });
      const l = createMotionLocomotion({ heightPx: 72, paintBox: { above: 1.32, halfWidth: 0.58 }, random: seededRandom(1), params: { climbViewportWalls: false } });
      standOn(l, snap, 'card');
      l.beginDrag(4, 366);
      runUntil(l, snap, viewportFor(snap), () => false, { maxSec: 0.3 });
      l.releaseDrag(0, 0);
      const end = runUntil(l, snap, viewportFor(snap), () => false, { maxSec: 6 }).state;
      expect(end.stance).toBe('grounded');
      expect(end.anchorPlatformId).toBe(id('card'));
      expect(end.x).toBeGreaterThan(40);
    });

    it('点了名的台面就在画面里、比平常的大跳还远：直接跳过去', () => {
      const here = platform('here', { x: 40, y: 500, width: 60, height: 60 }, { climbLeft: false, climbRight: false });
      const there = platform('there', { x: 1000, y: 480, width: 240, height: 120 }, { climbLeft: false, climbRight: false });
      const snap = createSnapshot({ platforms: [ground, here, there], walls: [] });
      const vp = viewportFor(snap);
      const l = own();
      standOn(l, snap, 'here');
      expect(l.navigateToPlatform(id('there'))).toBe(true);
      let left = false;
      const r = runUntil(l, snap, vp, (s) => {
        if (s.y > 801 || s.x < 0) left = true;
        return s.stance === 'grounded' && s.anchorPlatformId === id('there');
      }, { maxSec: 6 });
      expect(r.ok).toBe(true);
      expect(left).toBe(false);
    });
  });

  it('台面停在吸顶栏下沿下面一点点、身子大半藏在吸顶栏后面：不在那儿站着走着只露一截脚，换到看得见的台面上', () => {
    const header = { id: id('header'), scrollParentId: null, rect: { x: 0, y: 0, width: 1280, height: 56 }, borderRadius: 0, zOrder: 10, alwaysFront: true };
    let dy = 0;
    const card = (): ReturnType<typeof platform> => platform('card', { x: 300, y: 400 - dy, width: 600, height: 200 }, { walkableSegments: 400 - dy <= 96 ? [] : [[300, 900]] });
    const shelf = platform('shelf', { x: 200, y: 600, width: 300, height: 30 });
    const snapAt = (): PageSnapshot => createSnapshot({ platforms: [ground, card(), shelf], walls: [], occluders: [header] });
    const vp = viewportFor(snapAt());
    const l = make();
    standOn(l, snapAt(), 'card');
    // 卡片顶边滑到吸顶栏下沿往下 10px 就停住：露在下面的只有一截脚
    runUntil(l, () => {
      dy = Math.min(334, dy + 4);
      return snapAt();
    }, vp, () => dy >= 334, { maxSec: 3 });
    const r = runUntil(l, snapAt, vp, (s) => s.stance === 'grounded' && s.anchorPlatformId === id('shelf'), { maxSec: 8 });
    expect(r.ok).toBe(true);
  });

  it('闲逛的去处被滚到窗口下面去了：不追过去，不在窗口底边一遍遍跳进跳出', () => {
    let dy = 0;
    // 往回滚页面：脚下的线还在画面里，要去的深色版面滑到窗口下面去了
    const snapAt = (): PageSnapshot =>
      createSnapshot({ platforms: [ground, platform('line', { x: 100, y: 500 + dy, width: 1000, height: 20 }, { climbLeft: false, climbRight: false }), platform('band', { x: 20, y: 740 + dy, width: 1240, height: 600 })], walls: [] });
    const vp = viewportFor(snapAt());
    const l = createMotionLocomotion({ heightPx: 72, random: seededRandom(1), params: { climbViewportWalls: false } });
    standOn(l, snapAt(), 'line');
    expect(l.navigateToPlatform(id('band'), { viaOffscreen: false })).toBe(true);
    const left = runUntil(l, () => {
      dy = Math.min(200, dy + 25);
      return snapAt();
    }, vp, (s) => dy >= 200 && s.anchorPlatformId !== id('line'), { maxSec: 8 });
    expect(left.ok).toBe(false);
  });

  it('点名叫它去窗口下面的卡片：跳出去够不着就回来，不在窗口底边没完没了地跳进跳出', () => {
    const snap = createSnapshot({ platforms: [ground, platform('shelf', { x: 100, y: 500, width: 500, height: 60 }), platform('deep', { x: 300, y: 1150, width: 500, height: 200 })], walls: [] });
    const vp = viewportFor(snap);
    const l = createMotionLocomotion({ heightPx: 72, random: seededRandom(1), params: { climbViewportWalls: false } });
    standOn(l, snap, 'shelf');
    l.navigateToPlatform(id('deep'));
    let out = false;
    let times = 0;
    const r = runUntil(l, snap, vp, (s) => {
      const gone = s.y > vp.height + 30;
      if (gone && !out) times++;
      out = gone;
      return false;
    }, { maxSec: 30 });
    expect(times).toBeLessThanOrEqual(2);
    expect(r.state.stance).toBe('grounded');
    expect(r.state.y).toBeLessThanOrEqual(vp.height + 1);
  });

  it('点名叫它去窗口下面的卡片，跳出去够得着、可那儿看不见：只跳出去一回，回来就在看得见的卡片上站住', () => {
    // 下沿右边一大截压着字，从卡片右头跳下去，正好落到窗口下面那块卡片上
    const floor = platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false, walkableSegments: [[0, 280]] });
    const snap = createSnapshot({ platforms: [floor, platform('shelf', { x: 100, y: 500, width: 500, height: 60 }), platform('deep', { x: 300, y: 920, width: 500, height: 200 })], walls: [] });
    const vp = viewportFor(snap);
    const l = createMotionLocomotion({ heightPx: 72, random: seededRandom(1), params: { climbViewportWalls: false } });
    standOn(l, snap, 'shelf');
    expect(l.navigateToPlatform(id('deep'))).toBe(true);
    let out = false;
    let times = 0;
    const r = runUntil(l, snap, vp, (s) => {
      const gone = s.y > vp.height + 30;
      if (gone && !out) times++;
      out = gone;
      return false;
    }, { maxSec: 12 });
    expect(times).toBe(1);
    expect(r.state.stance).toBe('grounded');
    expect(r.state.anchorPlatformId).toBe(id('shelf'));
    expect(r.state.inTransit).toBe(false);
  });

  it.each([
    ['下面', 700],
    ['上面', -700],
  ])('点名叫它去窗口%s的卡片，网站接着就把页面滚过去：照样走到那儿，不半路作罢', (_, dist) => {
    const flat = { climbLeft: false, climbRight: false } as const;
    const at = (px: number): PageSnapshot =>
      createSnapshot({
        platforms: [
          platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', ...flat, walkableSegments: [[0, 280]] }),
          platform('shelf', { x: 100, y: 500 - px, width: 500, height: 60 }, flat),
          platform('there', { x: 480, y: 450 + dist - px, width: 500, height: 60 }, flat),
        ],
        walls: [],
      });
    const vp = viewportFor(at(0));
    const l = createMotionLocomotion({ heightPx: 72, random: seededRandom(1), params: { climbViewportWalls: false } });
    standOn(l, at(0), 'shelf');
    l.navigateToPlatform(id('there'));
    // 平滑滚动：0.8 秒滚到，那块卡片停在窗口中间
    for (let i = 1; i <= 48; i++) l.step(1 / 60, at((dist * i) / 48), [], vp);
    const r = runUntil(l, at(dist), vp, (s) => s.anchorPlatformId === id('there') && !s.inTransit, { maxSec: 8 });
    expect(r.ok).toBe(true);
  });

  it('唯一能站的那块被同伴占着：站在窗口下沿上，不一直等在画外', () => {
    const perch = platform('perch', { x: 600, y: 300, width: 90, height: 40 });
    const snap = createSnapshot({ platforms: [ground, perch], walls: [] });
    const vp = viewportFor(snap);
    const l = createMotionLocomotion({ heightPx: 72, random: seededRandom(1), params: { climbViewportWalls: false } });
    const peers: PetPeerInfo[] = [{ ...peer('b', l.getState()), x: 645, y: 300, stance: 'grounded', anchorPlatformId: id('perch') }];
    l.spawn(createSnapshot({ platforms: [], walls: [] }), peers, vp);
    const r = runUntil(l, snap, vp, (s) => s.stance === 'grounded' && s.anchorPlatformId === ground.id, { maxSec: 6, peers });
    expect(r.ok).toBe(true);
    expect(runUntil(l, snap, vp, (s) => s.y > 801, { maxSec: 5, peers }).ok).toBe(false);
  });

  it('高窗口里能站的只有上半截一处窄缝（两边的字各擦着身子一点），窗口下沿全是字，页面也不滚：过几秒退一步站到那儿，不一直等人滚页面；满屏都是字就一直不来', () => {
    const flat = { climbLeft: false, climbRight: false } as const;
    const cut = platform('ground', { x: 0, y: 1200, width: 1280, height: 0 }, { walkableSegments: [], semantic: 'edge', isFixed: true });
    const text = (name: string, x: number, y: number, width: number, height: number): ReturnType<typeof platform> => platform(name, { x, y, width, height }, { walkableSegments: [], semantic: 'text', framed: false, ...flat });
    const card = platform('card', { x: 200, y: 200, width: 800, height: 330 }, flat);
    const foot = text('foot', 0, 700, 1280, 500);
    const go = (platforms: PageSnapshot['platforms']): { at: (sec: number) => LocomotionSnapshot } => {
      const l = createMotionLocomotion({ heightPx: 72, random: seededRandom(1), params: { climbViewportWalls: false } });
      // 先在别处站着，页面往下滚 900 像素到了这儿，把它带出了上沿
      const home = platform('home', { x: 300, y: 500, width: 400, height: 60 }, flat);
      const down = (q: PageSnapshot['platforms'][number], dy: number): typeof q => (q.semantic === 'edge' ? q : { ...q, rect: { ...q.rect, y: q.rect.y + dy } });
      const at = (px: number): PageSnapshot => createSnapshot({ platforms: [...platforms.map((q) => down(q, 900 - px)), down(home, -px)], walls: [], viewport: { width: 1280, height: 1200 } });
      standOn(l, at(0), 'home');
      const vp = viewportFor(at(0));
      for (let px = 0; px <= 900; px += 30) l.step(1 / 60, at(px), [], vp);
      return { at: (sec) => runUntil(l, at(900), vp, () => false, { maxSec: sec }).state };
    };
    const page = go([cut, text('a', 0, 140, 600, 16), text('b', 644, 140, 636, 16), card, foot]);
    expect(page.at(3).y).toBeLessThan(0);
    const s = page.at(9);
    expect(s).toMatchObject({ stance: 'grounded', anchorPlatformId: id('card') });
    expect(Math.abs(s.x - 622)).toBeLessThan(4);
    // 站住了，不又走开
    expect(page.at(20)).toMatchObject({ stance: 'grounded', anchorPlatformId: id('card'), x: s.x });
    expect(go([cut, text('all', 0, 0, 1280, 1200)]).at(20).y).toBeLessThan(0);
  });

  describe('两只官方宠物', () => {
    const two = (): [MotionLocomotion, MotionLocomotion] => [createMotionLocomotion({ heightPx: 72, random: seededRandom(3), params: { climbViewportWalls: false } }), createMotionLocomotion({ heightPx: 72, random: seededRandom(4), params: { climbViewportWalls: false } })];
    /** 两只一起走 sec 秒，返回最长叠在一起（两只都站着、中心隔不到 sep）多少秒 */
    const together = (pair: [MotionLocomotion, MotionLocomotion], snap: PageSnapshot, sec: number, sep = 30): number => {
      const vp = viewportFor(snap);
      let run = 0;
      let longest = 0;
      for (let i = 0; i < sec * 60; i++) {
        const [a, b] = [pair[0].getState(), pair[1].getState()];
        pair[0].step(1 / 60, snap, [peer('b', b)], vp);
        pair[1].step(1 / 60, snap, [peer('a', a)], vp);
        const [p, q] = [pair[0].getState(), pair[1].getState()];
        run = p.stance === 'grounded' && q.stance === 'grounded' && Math.abs(p.y - q.y) < 30 && Math.abs(p.x - q.x) < sep ? run + 1 / 60 : 0;
        longest = Math.max(longest, run);
      }
      return longest;
    };

    it('矮个子的同伴站在上面一行、两行隔不到自己一个身高：自己往旁边挪，头不插在它身上', () => {
      const row = platform('row', { x: 300, y: 360, width: 400, height: 50 }, { climbLeft: false, climbRight: false });
      const snap = createSnapshot({ platforms: [ground, row], walls: [] });
      const [l] = two();
      standOn(l, snap, 'row');
      const at = l.getState();
      const above: PetPeerInfo = { ...peer('b', at), y: 300, anchorPlatformId: id('upper'), bounds: { x: at.x - 30, y: 248, width: 60, height: 52 } };
      const r = runUntil(l, snap, viewportFor(snap), (s) => Math.abs(s.x - at.x) > 55, { maxSec: 4, peers: [above] });
      expect(r.ok).toBe(true);
      expect(r.state.anchorPlatformId).toBe(id('row'));
    });

    it('同伴正从窗口底边往上跳：在画外等着的那只不跟着跳到同一处', () => {
      const cut = platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { walkableSegments: [], semantic: 'edge', isFixed: true });
      const full = createSnapshot({ platforms: [cut, platform('w', { x: 0, y: 760, width: 1280, height: 60 }, { walkableSegments: [], semantic: 'text', framed: false, climbLeft: false, climbRight: false })], walls: [] });
      const snap = createSnapshot({ platforms: [cut, platform('perch', { x: 600, y: 700, width: 80, height: 40 }, { climbLeft: false, climbRight: false })], walls: [] });
      const vp = viewportFor(snap);
      const l = createMotionLocomotion({ heightPx: 72, random: seededRandom(1), params: { climbViewportWalls: false } });
      l.spawn(full, [], vp);
      expect(runUntil(l, full, vp, () => false, { maxSec: 3 }).state.y).toBeGreaterThan(800);
      const coming: PetPeerInfo = { ...peer('b', l.getState()), x: 640, y: 640, stance: 'airborne', anchorPlatformId: null };
      expect(runUntil(l, snap, vp, (s) => s.anchorPlatformId === id('perch'), { maxSec: 5, peers: [coming] }).ok).toBe(false);
      expect(runUntil(l, snap, vp, (s) => s.anchorPlatformId === id('perch'), { maxSec: 6, peers: [{ ...coming, x: 100 }] }).ok).toBe(true);
    });

    it('脚下只有一小截能站、两只叠在一起让不开：过几秒其中一只换个地方，不一直画在同一处', () => {
      const perch = platform('perch', { x: 600, y: 300, width: 60, height: 40 }, { climbLeft: false, climbRight: false });
      const shelf = platform('shelf', { x: 200, y: 460, width: 300, height: 30 }, { climbLeft: false, climbRight: false });
      const pair = two();
      const alone = createSnapshot({ platforms: [ground, perch], walls: [] });
      for (const l of pair) standOn(l, alone, 'perch');
      expect(together(pair, createSnapshot({ platforms: [ground, perch, shelf], walls: [] }), 10)).toBeLessThan(5);
      const [a, b] = pair.map((l) => l.getState());
      // 一只留下、一只换了地方；或者两只都去了宽的那条、各站一头
      expect(a?.stance === 'grounded' && b?.stance === 'grounded' && (a.anchorPlatformId !== b.anchorPlatformId || Math.abs(a.x - b.x) > 64)).toBe(true);
    });

    it('一小截只够两只肩挨肩站着：各站一头，谁也不来回掉出画面', () => {
      // 手机上“上一页”按钮上面那条横线：不压字的只有左边一百来像素
      const line = platform('line', { x: 12, y: 675, width: 366, height: 1 }, { climbLeft: false, climbRight: false, walkableSegments: [[12, 126]] });
      const words = platform('w', { x: 12, y: 700, width: 366, height: 100 }, { walkableSegments: [], semantic: 'text', framed: false, climbLeft: false, climbRight: false });
      const cut = platform('ground', { x: 0, y: 844, width: 390, height: 0 }, { walkableSegments: [], semantic: 'edge', isFixed: true });
      const snap = createSnapshot({ platforms: [cut, line, words], walls: [], viewport: { width: 390, height: 844 } });
      const vp = viewportFor(snap);
      const pair = two();
      for (const l of pair) standOn(l, snap, 'line');
      let left = 0;
      let width = 60;
      for (let i = 0; i < 40 * 60; i++) {
        // 同伴的身子随姿势时宽时窄
        width = 74 + 40 * Math.abs(Math.sin(i / 25));
        const states = pair.map((l) => l.getState());
        pair.forEach((l, k) => {
          const o = states[1 - k];
          if (!o) return;
          l.step(1 / 60, snap, [{ ...peer(k ? 'a' : 'b', o), bounds: { x: o.x - width / 2, y: o.y - 100, width, height: 100 } }], vp);
          if (states[k]?.stance === 'grounded' && l.getState().stance === 'airborne') left++;
        });
      }
      expect(left).toBeLessThanOrEqual(1);
    });

    // 一条长线，上面整行字（同伴头顶过不去），两头各通一处
    const underWords = (): { snap: PageSnapshot; left: MotionLocomotion; still: PetPeerInfo } => {
      const line = platform('line', { x: 200, y: 600, width: 700, height: 2 }, { climbLeft: false, climbRight: false });
      const far = platform('far', { x: 960, y: 640, width: 250, height: 40 }, { climbLeft: false, climbRight: false });
      const words = platform('words', { x: 200, y: 470, width: 700, height: 40 }, { semantic: 'text', perch: 'never', walkableSegments: [], climbLeft: false, climbRight: false });
      const snap = createSnapshot({ platforms: [ground, line, far, words], walls: [] });
      const [left] = two();
      standOn(left, snap, 'line');
      left.moveToPoint(300);
      runUntil(left, snap, viewportFor(snap), (s) => !s.inTransit, { maxSec: 5 });
      return { snap, left, still: { ...peer('b', left.getState()), x: 550, stance: 'grounded', anchorPlatformId: id('line') } };
    };
    // 站在同一条线上时离同伴最近多少
    const nearest = (l: MotionLocomotion, snap: PageSnapshot, still: PetPeerInfo, sec: number): number => {
      let near = Infinity;
      for (let f = 0; f < 60 * sec; f++) {
        const s = l.step(1 / 60, snap, [still], viewportFor(snap));
        if (s.stance === 'grounded' && s.anchorPlatformId === id('line')) near = Math.min(near, Math.abs(s.x - still.x));
      }
      return near;
    };

    it('同伴挡在路上、头顶上是一行字：自己闲逛的停在它跟前不去了，不从它身上穿过去', () => {
      const { snap, left, still } = underWords();
      expect(left.navigateToPlatform(id('far'), { viaOffscreen: false })).toBe(true);
      expect(nearest(left, snap, still, 8)).toBeGreaterThan(60);
      expect(left.getState()).toMatchObject({ anchorPlatformId: id('line'), inTransit: false });
      expect(left.getState().x).toBeLessThan(still.x);
    });

    it('同样挡着，访客点了名的去处：从同伴头顶跳过去，也不从它身上穿过去', () => {
      const { snap, left, still } = underWords();
      expect(left.navigateToPlatform(id('far'))).toBe(true);
      expect(nearest(left, snap, still, 10)).toBeGreaterThan(60);
      expect(left.getState().anchorPlatformId).toBe(id('far'));
    });

    it('正演着访客点名的技能，要沿着脚下这条线走到同伴那边：从它头顶跳过去再走到；自己走的停在它跟前', () => {
      const { snap, left, still } = underWords();
      left.holdGround();
      left.moveToPoint(780, { speed: 'run' });
      expect(nearest(left, snap, still, 6)).toBeGreaterThan(60);
      expect(left.getState()).toMatchObject({ anchorPlatformId: id('line'), inTransit: false });
      expect(Math.abs(left.getState().x - 780)).toBeLessThan(2);
      // 越不过去（那一头站不下）：照旧停在它跟前，不挤到它身上
      left.moveToPoint(210, { speed: 'run' });
      expect(nearest(left, snap, { ...still, x: 230 }, 6)).toBeGreaterThan(60);
      expect(left.getState().x).toBeGreaterThan(230);
      left.endOverContent();
      left.moveToPoint(210);
      expect(nearest(left, snap, still, 6)).toBeGreaterThan(60);
      expect(left.getState().anchorPlatformId).toBe(id('line'));
    });

    it('同伴只是走到旁边：坐着的不动；真挤上来了才走开，走的时候腿在迈', () => {
      const { snap, left, still } = underWords();
      const x = left.getState().x;
      nearest(left, snap, { ...still, x: x + 68 }, 2);
      expect(Math.abs(left.getState().x - x)).toBeLessThan(1);
      const s = left.step(1 / 60, snap, [{ ...still, x: x + 40 }], viewportFor(snap));
      expect(s.vx).toBeLessThan(-5);
      nearest(left, snap, { ...still, x: x + 40 }, 3);
      expect(left.getState().x).toBeLessThan(x + 40 - 70);
      expect(left.getState().vx).toBe(0);
    });

    it('正演着访客点名的技能：挤在一小截上也不走，让的是同伴；演完了照常让', () => {
      const perch = platform('perch', { x: 600, y: 300, width: 60, height: 40 }, { climbLeft: false, climbRight: false });
      const shelf = platform('shelf', { x: 200, y: 460, width: 300, height: 30 }, { climbLeft: false, climbRight: false });
      const pair = two();
      const alone = createSnapshot({ platforms: [ground, perch], walls: [] });
      for (const l of pair) standOn(l, alone, 'perch');
      const [actor, other] = pair;
      const snap = createSnapshot({ platforms: [ground, perch, shelf], walls: [] });
      actor.holdGround();
      const x = actor.getState().x;
      together(pair, snap, 6);
      expect(actor.getState()).toMatchObject({ anchorPlatformId: id('perch'), x });
      expect(other.getState().anchorPlatformId).not.toBe(id('perch'));
      actor.endOverContent();
      const back = { ...peer('b', actor.getState()), anchorPlatformId: id('perch') };
      expect(runUntil(actor, snap, viewportFor(snap), (s) => s.anchorPlatformId === id('shelf'), { maxSec: 8, peers: [back] }).ok).toBe(true);
    });

    it('同伴点了名要来脚下这一小截演技能、还在路上：早早让开，也不在它落下来之前又跳回来；够宽的不用让', () => {
      const small = platform('small', { x: 560, y: 500, width: 110, height: 30 }, { climbLeft: false, climbRight: false });
      const shelf = platform('shelf', { x: 200, y: 640, width: 300, height: 30 }, { climbLeft: false, climbRight: false });
      const snap = createSnapshot({ platforms: [ground, small, shelf], walls: [] });
      const vp = viewportFor(snap);
      const [l] = two();
      standOn(l, snap, 'small');
      const coming: PetPeerInfo = { ...peer('b', l.getState()), x: 900, y: 260, stance: 'grounded', anchorPlatformId: id('upper'), holding: id('small') };
      expect(runUntil(l, snap, vp, (s) => s.anchorPlatformId !== id('small'), { maxSec: 1, peers: [coming] }).ok).toBe(true);
      expect(runUntil(l, snap, vp, (s) => s.anchorPlatformId === id('small'), { maxSec: 6, peers: [coming] }).ok).toBe(false);
      expect(l.navigateToPlatform(id('small'), { viaOffscreen: false })).toBe(false);
      const wide = createSnapshot({ platforms: [ground, platform('small', { x: 400, y: 500, width: 400, height: 30 }, { climbLeft: false, climbRight: false }), shelf], walls: [] });
      const [m] = two();
      standOn(m, wide, 'small');
      expect(runUntil(m, wide, vp, (s) => s.anchorPlatformId !== id('small'), { maxSec: 3, peers: [coming] }).ok).toBe(false);
    });

    it('同伴站着的一小截容不下两只：自己闲逛不去凑，访客点名的照去', () => {
      const small = platform('small', { x: 520, y: 500, width: 90, height: 30 }, { climbLeft: false, climbRight: false });
      const wide = platform('wide', { x: 200, y: 640, width: 700, height: 40 }, { climbLeft: false, climbRight: false });
      const snap = createSnapshot({ platforms: [ground, small, wide], walls: [] });
      const [l] = two();
      standOn(l, snap, 'wide');
      const at = { ...l.getState(), x: 565, y: 500, anchorPlatformId: id('small') };
      l.step(1 / 60, snap, [peer('b', at)], viewportFor(snap));
      expect(l.navigateToPlatform(id('small'), { viaOffscreen: false })).toBe(false);
      expect(l.navigateToPlatform(id('small'))).toBe(true);
      l.step(1 / 60, snap, [], viewportFor(snap));
      expect(l.navigateToPlatform(id('small'), { viaOffscreen: false })).toBe(true);
    });

    it('挤着让不开、画面里又没有别处：朝近的屏幕边跳出去，不从脚下那条线中间漏下去；页面不动就不再回来挤', () => {
      const perch = platform('perch', { x: 60, y: 400, width: 60, height: 40 }, { climbLeft: false, climbRight: false });
      const words = platform('w', { x: 0, y: 460, width: 390, height: 384 }, { walkableSegments: [], semantic: 'text', framed: false, climbLeft: false, climbRight: false });
      const cut = platform('ground', { x: 0, y: 844, width: 390, height: 0 }, { walkableSegments: [], semantic: 'edge', isFixed: true });
      const snap = createSnapshot({ platforms: [cut, perch, words], walls: [], viewport: { width: 390, height: 844 } });
      const vp = viewportFor(snap);
      const [l] = two();
      standOn(l, snap, 'perch');
      const peers = [{ ...peer('b', l.getState()), stance: 'sleeping' as const }];
      let lowest = 0;
      const r = runUntil(l, snap, vp, (s) => {
        if (s.x > -30) lowest = Math.max(lowest, s.y);
        return s.x < -30;
      }, { maxSec: 5, peers });
      expect(r.ok).toBe(true);
      expect(lowest).toBeLessThan(440);
      expect(runUntil(l, snap, vp, (s) => s.stance === 'grounded', { maxSec: 15, peers }).ok).toBe(false);
      // 停在画外，不越漂越远
      expect(l.getState().x).toBeGreaterThan(-400);
    });

    it('两只都等在画外、同一刻等到了地方：前后脚回来，不落在同一处', () => {
      const words = platform('w', { x: 0, y: 700, width: 1280, height: 60 }, { walkableSegments: [], semantic: 'text', framed: false, climbLeft: false, climbRight: false });
      const cut = platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { walkableSegments: [], semantic: 'edge', isFixed: true });
      const full = createSnapshot({ platforms: [cut, words], walls: [] });
      const open = createSnapshot({ platforms: [cut, words, platform('shelf', { x: 100, y: 400, width: 1000, height: 30 })], walls: [] });
      for (let seed = 1; seed <= 6; seed++) {
        const pair: [MotionLocomotion, MotionLocomotion] = [createMotionLocomotion({ heightPx: 72, random: seededRandom(seed), params: { climbViewportWalls: false } }), createMotionLocomotion({ heightPx: 72, random: seededRandom(seed + 50), params: { climbViewportWalls: false } })];
        for (const l of pair) l.spawn(full, [], viewportFor(full));
        together(pair, full, 4);
        expect(together(pair, open, 5)).toBeLessThan(0.3);
        expect(pair.every((l) => l.getState().stance === 'grounded')).toBe(true);
      }
    });
  });

  describe('整页全是字，没有一处站上去不压字的台面', () => {
    // 两行字各占满一整排，卡片的上沿离上面那行字只有 20px：站上去身子一定压着字
    const words = (name: string, y: number): ReturnType<typeof platform> => platform(name, { x: 0, y, width: 1280, height: 60 }, { walkableSegments: [], semantic: 'text', framed: false, climbLeft: false, climbRight: false });
    const official = (): MotionLocomotion => createMotionLocomotion({ heightPx: 72, random: seededRandom(1), params: { climbViewportWalls: false } });

    it('访客亲手放在压着字的台面上、画面里又没有别处：留在那儿；页面滚动之后才走', () => {
      const l = official();
      const at = (dy: number): PageSnapshot => createSnapshot({ platforms: [platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { walkableSegments: [], semantic: 'edge', isFixed: true }), words('a', 250 + dy), platform('card', { x: 0, y: 330 + dy, width: 1280, height: 60 }), words('b', 400 + dy), words('c', 740 + dy)], walls: [] });
      const vp = viewportFor(at(0));
      l.spawn(at(0), [], vp);
      l.beginDrag(600, 300);
      l.step(1 / 60, at(0), [], vp);
      l.releaseDrag(0, 0);
      expect(runUntil(l, at(0), vp, (s) => s.stance === 'grounded', { maxSec: 4 }).ok).toBe(true);
      const on = l.getState().anchorPlatformId;
      expect(runUntil(l, at(0), vp, (s) => s.stance !== 'grounded', { maxSec: 12 }).ok).toBe(false);
      expect(l.getState().anchorPlatformId).toBe(on);
      let dy = 0;
      expect(runUntil(l, () => at((dy = Math.max(-60, dy - 4))), vp, (s) => s.stance !== 'grounded', { maxSec: 8 }).ok).toBe(true);
    });

    it('自己不去；访客点名要的（overContent）才去，站够了就不再算能站的地方', () => {
      const l = official();
      const roomy = createSnapshot({ platforms: [ground, words('a', 250), platform('card', { x: 200, y: 330, width: 700, height: 60 }), platform('shelf', { x: 200, y: 620, width: 700, height: 30 })], walls: [] });
      const vp = viewportFor(roomy);
      standOn(l, roomy, 'shelf');
      runUntil(l, () => roomy, vp, (s) => s.stance === 'grounded' && s.anchorPlatformId === id('shelf'), { maxSec: 2 });
      expect(l.navigateToPlatform(id('card'))).toBe(false);
      expect(l.navigateToPlatform(id('card'), { overContent: true })).toBe(true);
      const there = runUntil(l, () => roomy, vp, (s) => s.stance === 'grounded' && s.anchorPlatformId === id('card'), { maxSec: 8 });
      expect(there.ok).toBe(true);
      // 在上面还能照着技能的意思挪步
      expect(l.moveToPoint(600)).toBe(true);
      // 待够了：不再认这块，只能去别处
      runUntil(l, () => roomy, vp, () => false, { maxSec: 16 });
      expect(l.navigateToPlatform(id('card'))).toBe(false);
      expect(l.navigateToPlatform(id('shelf'))).toBe(true);
    });

    it('访客点名的把戏演完了：不等站够那十几秒，几秒里就从字前面挪开', () => {
      const roomy = createSnapshot({ platforms: [ground, words('a', 250), platform('card', { x: 200, y: 330, width: 700, height: 60 }), platform('shelf', { x: 200, y: 620, width: 700, height: 30 })], walls: [] });
      const vp = viewportFor(roomy);
      const left = (done: boolean): number => {
        const l = official();
        standOn(l, roomy, 'shelf');
        expect(l.navigateToPlatform(id('card'), { overContent: true })).toBe(true);
        expect(runUntil(l, () => roomy, vp, (s) => s.stance === 'grounded' && s.anchorPlatformId === id('card') && !s.inTransit, { maxSec: 8 }).ok).toBe(true);
        if (done) l.endOverContent();
        return runUntil(l, () => roomy, vp, (s) => s.stance === 'grounded' && s.anchorPlatformId !== id('card'), { maxSec: 30 }).frames / 60;
      };
      expect(left(false)).toBeGreaterThan(10);
      expect(left(true)).toBeLessThan(5);
    });

    it('连窗口下沿也整条贴着字：不站在屏幕底边正中的字上，先在画外等，滚到有地方了再进来', () => {
      const covered = platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { walkableSegments: [], semantic: 'edge', isFixed: true });
      const full = createSnapshot({ platforms: [covered, words('a', 250), words('b', 420), words('c', 760)], walls: [] });
      const vp = viewportFor(full);
      // 出生时台面已经认出来了；或者出生时页面还没扫完，过一会儿才认出来
      for (const first of [full, createSnapshot({ platforms: [], walls: [] })]) {
        const l = official();
        l.spawn(first, [], vp);
        const r = runUntil(l, () => full, vp, () => false, { maxSec: 3 });
        expect(r.state.stance).toBe('airborne');
        expect(r.state.y).toBeGreaterThan(vp.visible.y + vp.visible.height);
        const open = createSnapshot({ platforms: [ground, words('a', 250), platform('shelf', { x: 200, y: 620, width: 700, height: 30 })], walls: [] });
        const back = runUntil(l, () => open, vp, (s) => s.stance === 'grounded' && s.anchorPlatformId === id('shelf'), { maxSec: 8 });
        expect(back.ok).toBe(true);
      }
    });

    it('刚打开页面时站上去，随后才认出那条线上面压着一整行字：过一会儿挪到窗口下沿没有字的地方，不一直挡着字', () => {
      const rule = platform('rule', { x: 200, y: 400, width: 800, height: 2 });
      const early = createSnapshot({ platforms: [ground, rule], walls: [] });
      const vp = viewportFor(early);
      const l = official();
      l.spawn(early, [], vp);
      expect(runUntil(l, () => early, vp, (s) => s.stance === 'grounded' && s.anchorPlatformId === id('rule'), { maxSec: 6 }).ok).toBe(true);
      const cut = platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { walkableSegments: [[0, 200], [1000, 1280]], semantic: 'edge', isFixed: true, climbLeft: false, climbRight: false });
      const text = platform('t', { x: 200, y: 360, width: 800, height: 36 }, { walkableSegments: [], semantic: 'text', framed: false, climbLeft: false, climbRight: false });
      const full = createSnapshot({ platforms: [cut, rule, text], walls: [] });
      const r = runUntil(l, () => full, vp, (s) => s.stance === 'grounded' && s.anchorPlatformId === cut.id, { maxSec: 6 });
      expect(r.ok).toBe(true);
      expect(r.state.x < 200 || r.state.x > 1000).toBe(true);
    });

    it('脚下只有一小截、一步也迈不出去：也朝要去的那边转过身', () => {
      const note = createSnapshot({ platforms: [ground, platform('note', { x: 300, y: 500, width: 64, height: 40 })], walls: [] });
      const vp = viewportFor(note);
      const l = official();
      standOn(l, note, 'note');
      runUntil(l, () => note, vp, (s) => s.stance === 'grounded' && s.anchorPlatformId === id('note'), { maxSec: 2 });
      for (const [x, facing] of [[1000, 1], [10, -1], [1000, 1]] as const) {
        expect(l.moveToPoint(x)).toBe(true);
        expect(runUntil(l, () => note, vp, (s) => !s.inTransit, { maxSec: 3 }).ok).toBe(true);
        expect(l.getState()).toMatchObject({ facing, anchorPlatformId: id('note') });
      }
    });

    it('窗口下沿唯一不压字的那截已经站着同伴，自己被挤在旁边的字前面：过一会儿就走，不一直挤着', () => {
      const cut = platform('ground', { x: 0, y: 844, width: 390, height: 0 }, { walkableSegments: [[0, 103]], semantic: 'edge', isFixed: true, climbLeft: false, climbRight: false });
      const text = platform('t', { x: 149, y: 780, width: 192, height: 60 }, { walkableSegments: [], semantic: 'text', framed: false, climbLeft: false, climbRight: false });
      const empty = createSnapshot({ width: 390, height: 844, platforms: [platform('ground', { x: 0, y: 844, width: 390, height: 0 }, { semantic: 'edge', isFixed: true, climbLeft: false, climbRight: false })], walls: [] });
      const full = createSnapshot({ width: 390, height: 844, platforms: [cut, text], walls: [] });
      const vp = viewportFor(full);
      const l = official();
      l.spawn(empty, [], vp);
      expect(runUntil(l, () => empty, vp, (s) => s.stance === 'grounded' && s.y === 844, { maxSec: 6 }).ok).toBe(true);
      l.moveToPoint(137);
      expect(runUntil(l, () => empty, vp, (s) => s.stance === 'grounded' && Math.abs(s.x - 137) < 4, { maxSec: 6 }).ok).toBe(true);
      const mate: PetPeerInfo = { ...peer('b', l.getState()), x: 65, y: 844, stance: 'grounded', anchorPlatformId: cut.id };
      expect(runUntil(l, () => full, vp, (s) => s.stance === 'airborne', { maxSec: 3, peers: [mate] }).ok).toBe(true);
    });

    it('卡片挨着卡片、窗口下沿也贴着字：站到上一张卡片末行短、后面空着的那一头，身子跨在卡片边上也不压字', () => {
      const covered = platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { walkableSegments: [], semantic: 'edge', isFixed: true });
      const text = platform('t', { x: 60, y: 480, width: 1160, height: 100 }, { walkableSegments: [], semantic: 'text', framed: false, climbLeft: false, climbRight: false, lines: [{ x: 60, y: 480, width: 1160, height: 40 }, { x: 60, y: 520, width: 400, height: 60 }] });
      const full = createSnapshot({ platforms: [covered, words('top', 385), platform('one', { x: 40, y: 450, width: 1200, height: 150 }), text, platform('two', { x: 40, y: 610, width: 1200, height: 400 }), words('low', 740)], walls: [] });
      const vp = viewportFor(full);
      const l = official();
      l.spawn(full, [], vp);
      const r = runUntil(l, () => full, vp, (s) => s.stance === 'grounded' && s.anchorPlatformId === id('two'), { maxSec: 8 });
      expect(r.ok).toBe(true);
      expect(r.state.x).toBeGreaterThan(460 + 20);
      expect(runUntil(l, () => full, vp, (s) => s.anchorPlatformId !== id('two'), { maxSec: 4 }).ok).toBe(false);
    });

    it('没有一处完全空着，有一处身子只擦着一点字：站到那儿，不在字前面来回走；压得多的地方不去', () => {
      const covered = platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { walkableSegments: [], semantic: 'edge', isFixed: true });
      // 底边上方只空出 52px 宽的一条：身子两边各擦着一点字
      const left = platform('l', { x: 0, y: 740, width: 600, height: 40 }, { walkableSegments: [], semantic: 'text', framed: false, climbLeft: false, climbRight: false });
      const right = platform('r', { x: 652, y: 740, width: 628, height: 40 }, { walkableSegments: [], semantic: 'text', framed: false, climbLeft: false, climbRight: false });
      const full = createSnapshot({ platforms: [covered, words('a', 250), words('b', 420), left, right], walls: [] });
      const vp = viewportFor(full);
      const l = official();
      l.spawn(full, [], vp);
      const r = runUntil(l, () => full, vp, (s) => s.stance === 'grounded' && s.anchorPlatformId === covered.id, { maxSec: 6 });
      expect(r.ok).toBe(true);
      expect(Math.abs(r.state.x - 626)).toBeLessThan(12);
      l.moveToPoint(200);
      expect(runUntil(l, () => full, vp, (s) => Math.abs(s.x - 626) > 14 || s.y > 801, { maxSec: 5 }).ok).toBe(false);
    });

    it('两列字当中的窄缝，一边字矮一边字高：站在缝里，不为了躲高的那边把矮的那边几个字母整个挡住', () => {
      const covered = platform('ground', { x: 0, y: 844, width: 390, height: 0 }, { walkableSegments: [], semantic: 'edge', isFixed: true });
      const cell = (name: string, x: number, y: number, width: number, height: number): ReturnType<typeof platform> => platform(name, { x, y, width, height }, { walkableSegments: [], semantic: 'text', framed: false, climbLeft: false, climbRight: false });
      const full = createSnapshot({ width: 390, height: 844, platforms: [covered, cell('above', 20, 560, 350, 170), cell('name', 25, 825, 127, 14), cell('note', 203, 748, 159, 44), cell('more', 203, 822, 154, 69)], walls: [] });
      const vp = viewportFor(full);
      const l = createMotionLocomotion({ heightPx: 72, random: seededRandom(1), params: { climbViewportWalls: false }, paintBox: { above: 1.32, halfWidth: 0.58 } });
      l.spawn(full, [], vp);
      const r = runUntil(l, () => full, vp, (s) => s.stance === 'grounded' && s.anchorPlatformId === covered.id, { maxSec: 6 });
      expect(r.ok).toBe(true);
      // 缝是 152–203：身子中间那一半（±21px）不碰任何一边的字
      expect(r.state.x).toBeGreaterThanOrEqual(152 + 19);
      expect(r.state.x).toBeLessThanOrEqual(203 - 19);
      expect(runUntil(l, () => full, vp, (s) => Math.abs(s.x - r.state.x) > 6 || s.y > 845, { maxSec: 5 }).ok).toBe(false);
    });

    it('一行字刚从窗口底边露出几像素：不为它让出整条下沿，照样进来站着', () => {
      const text = platform('t', { x: 100, y: 794, width: 1080, height: 46 }, { walkableSegments: [], semantic: 'heading', framed: false, climbLeft: false, climbRight: false });
      const snap = createSnapshot({ platforms: [ground, words('a', 250), text], walls: [] });
      const vp = viewportFor(snap);
      const l = official();
      l.spawn(createSnapshot({ platforms: [], walls: [] }), [], vp);
      expect(runUntil(l, () => snap, vp, (s) => s.stance === 'grounded' && s.anchorPlatformId === ground.id, { maxSec: 5 }).ok).toBe(true);
    });

    it('在页面开头被带出了画：没人滚动也不会一直等在画外，回来站在窗口下沿没有字的地方，不去压着字', () => {
      const l = official();
      let dy = 0;
      // 上面塞进来一大块内容，脚下那张卡片被顶到窗口下面去了；画面里剩下的那张站上去也压着字
      const snapAt = (): PageSnapshot =>
        createSnapshot({
          platforms: [ground, words('a', 250), platform('card', { x: 200, y: 330, width: 700, height: 60 }), words('b', 420), platform('own', { x: 200, y: 600 + dy, width: 700, height: 60 }), words('c', 600)],
          walls: [],
        });
      const vp = viewportFor(snapAt());
      standOn(l, snapAt(), 'own');
      runUntil(l, () => {
        dy = Math.min(500, dy + 25);
        return snapAt();
      }, vp, () => dy >= 500, { maxSec: 2 });
      const back = runUntil(l, snapAt, vp, (s) => s.stance === 'grounded' && s.anchorPlatformId === ground.id, { maxSec: 5 });
      expect(back.ok).toBe(true);
      expect(runUntil(l, snapAt, vp, (s) => s.stance === 'grounded' && s.anchorPlatformId === id('card'), { maxSec: 6 }).ok).toBe(false);
    });
  });

  it('页头下面还贴着一条吸顶栏：台面滑到第二条后面，也算藏起来了，滚停后回到看得见的台面上，不一直躲在那儿', () => {
    const bar = (name: string, y: number, height: number, z: number): PageSnapshot['occluders'][number] => ({ id: id(name), scrollParentId: null, rect: { x: 0, y, width: 1280, height }, borderRadius: 0, zOrder: z, alwaysFront: true });
    let dy = 0;
    // 卡片停在第二条吸顶栏（56–166）后面：脚离页头下沿老远，但一点也看不见
    const card = (): ReturnType<typeof platform> => platform('card', { x: 300, y: 400 - dy, width: 600, height: 600 }, { walkableSegments: 400 - dy <= 206 ? [] : [[300, 900]] });
    const shelf = (): ReturnType<typeof platform> => platform('shelf', { x: 500, y: 760 - dy, width: 300, height: 30 });
    const snapAt = (): PageSnapshot => createSnapshot({ platforms: [ground, card(), shelf()], walls: [], occluders: [bar('tools', 56, 110, 9), bar('header', 0, 56, 10)] });
    const vp = viewportFor(snapAt());
    const l = make();
    standOn(l, snapAt(), 'card');
    runUntil(l, () => {
      dy = Math.min(248, dy + 4);
      return snapAt();
    }, vp, () => dy >= 248, { maxSec: 3 });
    const r = runUntil(l, snapAt, vp, (s) => s.stance === 'grounded' && s.anchorPlatformId === id('shelf'), { maxSec: 6 });
    expect(r.ok).toBe(true);
  });

  it('藏在吸顶栏后面时正要沿台面走去别处（例如找同样被盖住的同伴）：不卡在那儿一直走不动，过一会儿照样换到看得见的台面上', () => {
    const header = { id: id('header'), scrollParentId: null, rect: { x: 0, y: 0, width: 1280, height: 56 }, borderRadius: 0, zOrder: 10, alwaysFront: true };
    let dy = 0;
    const card = (): ReturnType<typeof platform> => platform('card', { x: 300, y: 400 - dy, width: 600, height: 200 }, { walkableSegments: 400 - dy <= 96 ? [] : [[300, 900]] });
    const shelf = platform('shelf', { x: 200, y: 600, width: 300, height: 30 });
    const snapAt = (): PageSnapshot => createSnapshot({ platforms: [ground, card(), shelf], walls: [], occluders: [header] });
    const vp = viewportFor(snapAt());
    const l = make();
    standOn(l, snapAt(), 'card');
    runUntil(l, () => {
      dy = Math.min(334, dy + 4);
      return snapAt();
    }, vp, () => dy >= 334, { maxSec: 3 });
    const x0 = l.getState().x;
    expect(l.moveToPoint(x0 < 600 ? 880 : 320)).toBe(true);
    const r = runUntil(l, snapAt, vp, (s) => s.stance === 'grounded' && s.anchorPlatformId === id('shelf'), { maxSec: 8 });
    expect(r.ok).toBe(true);
  });

  it('台面滑到吸顶栏后面、能站的只在右边老远：跟着卡片进页头后面，滚停后从页头后面、屏幕边回到那块台面上，不落到窗口下沿上走过去', () => {
    const header = { id: id('header'), scrollParentId: null, rect: { x: 0, y: 0, width: 1280, height: 56 }, borderRadius: 0, zOrder: 10, alwaysFront: true };
    let dy = 0;
    const card = (): ReturnType<typeof platform> => platform('card', { x: 300, y: 400 - dy, width: 600, height: 200 }, { walkableSegments: 400 - dy <= 96 ? [] : [[300, 900]] });
    // 唯一能站的在右边老远（离卡片中间 400 多 px，超过三个身高）
    const shelf = platform('shelf', { x: 1050, y: 600, width: 200, height: 30 });
    const snapAt = (): PageSnapshot => createSnapshot({ platforms: [ground, card(), shelf], walls: [], occluders: [header] });
    const vp = viewportFor(snapAt());
    const l = make();
    standOn(l, snapAt(), 'card');
    runUntil(l, () => {
      dy = Math.min(334, dy + 4);
      return snapAt();
    }, vp, () => dy >= 334, { maxSec: 3 });
    const back = runUntil(l, snapAt, vp, (s) => {
      expect(s.anchorPlatformId).not.toBe(ground.id);
      return s.stance === 'grounded' && s.anchorPlatformId === id('shelf');
    }, { maxSec: 3 });
    expect(back.ok).toBe(true);
  });

  it('自由下落按真实台面接住：站上去会压字的那一截也接得住，落下后就近挪到不压字的地方', () => {
    const words = platform('w', { x: 400, y: 240, width: 200, height: 40 }, { climbLeft: false, climbRight: false });
    const card = platform('k', { x: 300, y: 300, width: 500, height: 100 });
    // 站在字下面一条细条上（整个都在宽敞视图之外，按原样站着），细条忽然没了：从那儿往下掉
    let strip = true;
    const snapAt = (): PageSnapshot => createSnapshot({ platforms: strip ? [ground, words, card, platform('s', { x: 400, y: 290, width: 60, height: 4 })] : [ground, words, card], walls: [] });
    const vp = viewportFor(snapAt());
    const l = make();
    standOn(l, snapAt(), 's');
    strip = false;
    const snap = snapAt();
    const landed = runUntil(l, snap, vp, (s) => s.stance === 'grounded' && s.anchorPlatformId !== id('s'), { maxSec: 4 });
    expect(landed.ok).toBe(true);
    expect(landed.state.anchorPlatformId).toBe(id('k'));
    expect(Math.abs(landed.state.y - 300)).toBeLessThan(2);
    // 字 w 正下方左右各让半身宽 + 4px：挪到 369 以左
    const moved = runUntil(l, snap, vp, (s) => !s.inTransit && s.x < 369, { maxSec: 4 });
    expect(moved.ok).toBe(true);
    expect(moved.state.anchorPlatformId).toBe(id('k'));
  });

  it('松在看得见的台面上方：就落在它上面（哪怕站上去会压字），不弹回别处', () => {
    // 左边一块标题（字，宽敞视图里站不上去：上面贴着一行小字），右边一张卡片；松在标题正上方
    const title = platform('t', { x: 100, y: 400, width: 400, height: 60 }, { semantic: 'heading', climbLeft: false, climbRight: false });
    const card = platform('k', { x: 700, y: 500, width: 300, height: 120 });
    const snap = createSnapshot({ platforms: [ground, title, card], walls: [], bareText: [{ x: 100, y: 340, width: 400, height: 40 }] });
    const vp = viewportFor(snap);
    const l = make();
    l.spawn(snap, [], vp);
    settle(l, snap, vp);
    l.beginDrag(300, 150);
    runUntil(l, snap, vp, () => false, { maxSec: 0.1 });
    l.releaseDrag(0, 0);
    const r = runUntil(l, snap, vp, (s) => s.stance === 'grounded', { maxSec: 4 });
    expect(r.ok).toBe(true);
    expect(r.state.anchorPlatformId).toBe(id('t'));
    expect(Math.abs(r.state.x - 300)).toBeLessThan(4);
  });

  it('松手的地方下面没有接得住的台面（只会落到视口底边上）：一跳落到离松手处最近的看得见的台面上，落准不滑出去', () => {
    // 一张卡片在右边，松在屏幕最左边、比卡片低的地方：要往上、往右跳一大段
    const card = platform('k', { x: 990, y: 453, width: 250, height: 120 });
    const far = platform('f', { x: 100, y: 600, width: 200, height: 40 });
    const snap = createSnapshot({ platforms: [ground, card, far], walls: [] });
    const vp = viewportFor(snap);
    const l = make();
    standOn(l, snap, 'k');
    l.beginDrag(6, 760);
    runUntil(l, snap, vp, () => false, { maxSec: 0.3 });
    l.releaseDrag(0, 0);
    const r = runUntil(l, snap, vp, (s) => s.stance === 'grounded', { maxSec: 4 });
    expect(r.ok).toBe(true);
    // 离松手处横向最近的是左边的 f（往上一点），不是右边原来站的 k
    expect(r.state.anchorPlatformId).toBe(id('f'));
    l.beginDrag(1300, 300);
    runUntil(l, snap, vp, () => false, { maxSec: 0.3 });
    l.releaseDrag(0, 0);
    const r2 = runUntil(l, snap, vp, (s) => s.stance === 'grounded', { maxSec: 4 });
    expect(r2.ok).toBe(true);
    expect(r2.state.anchorPlatformId).toBe(id('k'));
  });

  it('松手处离能站的台面很远（半屏外）：不从一整片内容前面飞回去，照原样落下，再像平常一样回台面', () => {
    const card = platform('k', { x: 990, y: 453, width: 250, height: 120 });
    const snap = createSnapshot({ platforms: [ground, card], walls: [] });
    const vp = viewportFor(snap);
    const l = make();
    standOn(l, snap, 'k');
    l.beginDrag(150, 300);
    runUntil(l, snap, vp, () => false, { maxSec: 0.3 });
    l.releaseDrag(0, 0);
    let maxX = 0;
    const r = runUntil(l, snap, vp, (s) => {
      maxX = Math.max(maxX, s.x);
      return s.stance === 'grounded';
    }, { maxSec: 4 });
    expect(r.ok).toBe(true);
    expect(maxX).toBeLessThan(300);
    // 落在窗口下沿上（看得见），不掉出画面
    expect(r.state.anchorPlatformId).toBe(id('ground'));
    expect(Math.abs(r.state.y - 800)).toBeLessThan(4);
  });

  it('松在空白处、下面什么也没有、那截窗口下沿贴着字（被切掉了）：不站在字上，掉出画再落回够得着的台面', () => {
    const card = platform('k', { x: 400, y: 680, width: 300, height: 60 });
    const floor = platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false, walkableSegments: [[900, 1280]] });
    const snap = createSnapshot({ platforms: [floor, card], walls: [] });
    const vp = viewportFor(snap);
    const l = make();
    standOn(l, snap, 'k');
    l.beginDrag(200, 300);
    runUntil(l, snap, vp, () => false, { maxSec: 0.3 });
    l.releaseDrag(0, 0);
    let onText = 0;
    const back = runUntil(l, snap, vp, (s) => {
      if (s.stance === 'grounded' && s.anchorPlatformId === id('ground') && s.x < 900) onText++;
      return s.stance === 'grounded' && s.anchorPlatformId === id('k');
    }, { maxSec: 8 });
    expect(back.ok).toBe(true);
    expect(onText).toBe(0);
  });

  it('松在窗口下沿上、一跳够不着任何台面、也走不到屏幕边（那截地面整个被切掉）：从下沿掉出画再落到台面上，不在下沿上干等，也不踩着底边下面的卡片又被挪回下沿', () => {
    const high = platform('hi', { x: 900, y: 380, width: 300, height: 60 });
    const under = platform('under', { x: 0, y: 830, width: 1280, height: 300 });
    const floor = platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false, walkableSegments: [] });
    const snap = createSnapshot({ platforms: [floor, high, under], walls: [] });
    const vp = viewportFor(snap);
    const l = make();
    standOn(l, snap, 'hi');
    l.beginDrag(150, 770);
    runUntil(l, snap, vp, () => false, { maxSec: 0.3 });
    l.releaseDrag(0, 0);
    let floorSec = 0;
    let afterSink = false;
    let backOnFloor = false;
    const r = runUntil(l, snap, vp, (s) => {
      if (s.anchorPlatformId === id('ground')) {
        floorSec += 1 / 60;
        if (afterSink) backOnFloor = true;
      }
      if (s.y > 860) afterSink = true;
      return s.anchorPlatformId === id('hi') && !s.inTransit;
    }, { maxSec: 6 });
    expect(r.ok).toBe(true);
    expect(backOnFloor).toBe(false);
    expect(floorSec).toBeLessThan(1.8);
  });

  it('站在窗口下沿上被点名去高处的卡片（一路没有能跳的台面）：答应下来，从下沿掉出画再落到那张卡片上，不在下沿上干站着', () => {
    const high = platform('hi', { x: 300, y: 300, width: 300, height: 60 });
    // 那截地面两头都离屏幕边很远（底边上方有字，地面被切成一段），走不到屏幕边再落回
    const floor = platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false, walkableSegments: [[400, 800]] });
    const snap = createSnapshot({ platforms: [floor, high], walls: [] });
    const vp = viewportFor(snap);
    const l = createMotionLocomotion({ heightPx: 72, params: { climbViewportWalls: false }, random: seededRandom(1) });
    // 页面上起先什么也没有，只好站在下沿上；卡片这才出现
    standOn(l, createSnapshot({ platforms: [floor], walls: [] }), 'ground');
    l.step(1 / 60, snap, [], vp);
    expect(l.navigateToPlatform(id('hi'))).toBe(true);
    let floorSec = 0;
    const r = runUntil(l, snap, vp, (s) => {
      if (s.anchorPlatformId === id('ground')) floorSec += 1 / 60;
      return s.anchorPlatformId === id('hi') && !s.inTransit;
    }, { maxSec: 4 });
    expect(r.ok).toBe(true);
    expect(floorSec).toBeLessThan(0.2);
  });

  it('站的卡片滑到视口底边下面一点（身子露着、脚在画外，像踩着窗口下沿）：自己跳回看得见的台面，不凭空消失再冒出来', () => {
    const shelf = platform('p', { x: 200, y: 700, width: 400, height: 40 });
    let dy = 0;
    const card = (): ReturnType<typeof platform> => platform('c', { x: 700, y: 520 + dy, width: 400, height: 200 });
    const snapAt = (): PageSnapshot => createSnapshot({ platforms: [ground, shelf, card()], walls: [] });
    const vp = viewportFor(snapAt());
    const l = make();
    standOn(l, snapAt(), 'c');
    // 往上滚回去一点：卡片顶边停在视口底边下面 6px
    runUntil(l, () => {
      dy = Math.min(286, dy + 6);
      return snapAt();
    }, vp, () => dy >= 286, { maxSec: 2 });
    let px = l.getState().x;
    let py = l.getState().y;
    let jump = 0;
    const r = runUntil(l, snapAt, vp, (s) => {
      jump = Math.max(jump, Math.hypot(s.x - px, s.y - py));
      px = s.x;
      py = s.y;
      return s.stance === 'grounded' && s.anchorPlatformId === id('p') && !s.inTransit;
    }, { maxSec: 6 });
    expect(r.ok).toBe(true);
    // 一帧挪不了几十像素：是走过去、跳过去的
    expect(jump).toBeLessThan(30);
  });

  it('往回滚页面、站的台面沉到窗口下沿下面：留在窗口下沿上（不跟着沉出画面），再跳回看得见的台面，不从顶上掉下来', () => {
    const card = platform('k', { x: 500, y: 680, width: 400, height: 60 });
    let phase = 0;
    const shelf = (): ReturnType<typeof platform> => platform('p', { x: 500, y: phase === 0 ? 300 : 1300, width: 300, height: 40 });
    const snapAt = (): PageSnapshot => createSnapshot({ platforms: phase < 2 ? [ground, card, shelf()] : [ground, card], walls: [] });
    const vp = viewportFor(snapAt());
    const l = make();
    standOn(l, snapAt(), 'p');
    phase = 1;
    const ys: number[] = [];
    const r = runUntil(l, () => {
      if (phase === 1 && l.getState().anchorPlatformId === id('ground')) phase = 2;
      return snapAt();
    }, vp, (s) => {
      ys.push(s.y);
      return s.stance === 'grounded' && s.anchorPlatformId === id('k');
    }, { maxSec: 4 });
    expect(r.ok).toBe(true);
    // 一直看得见：脚没沉到窗口下沿下面，也没从顶上落下来
    expect(Math.max(...ys)).toBeLessThanOrEqual(800.5);
    expect(Math.min(...ys)).toBeGreaterThan(680 - 72 * 2.6);
  });

  it('被滚出视口上沿后落回：头顶挡着字就从侧边跳进来，不从字前面穿过、不凭空出现；视口底边只是退路', () => {
    // 标题贴着视口上沿（站上去头会出画，落不到它上面）
    const heading = platform('h', { x: 100, y: 30, width: 1080, height: 60 }, { semantic: 'heading', climbLeft: false, climbRight: false });
    const card = platform('k', { x: 100, y: 400, width: 1080, height: 100 });
    let phase = 0;
    const shelf = (): ReturnType<typeof platform> => platform('p', { x: 500, y: phase === 0 ? 300 : -300, width: 300, height: 40 });
    const snapAt = (): PageSnapshot => createSnapshot({ platforms: phase < 2 ? [ground, heading, card, shelf()] : [ground, heading, card], walls: [] });
    const vp = viewportFor(snapAt());
    const l = makeCarried();
    standOn(l, snapAt(), 'p');
    // 一下滚走：台面带着宠物出了视口上沿，接着台面也不在快照里了
    phase = 1;
    runUntil(l, snapAt, vp, () => false, { maxSec: 0.2 });
    phase = 2;
    const seen: Array<{ x: number; y: number }> = [];
    const r = runUntil(l, snapAt, vp, (s) => {
      if (s.stance === 'airborne' && s.y > 0) seen.push({ x: s.x, y: s.y });
      return s.stance === 'grounded' && s.y > 0;
    }, { maxSec: 8 });
    expect(r.ok).toBe(true);
    expect(r.state.anchorPlatformId).toBe(id('k'));
    // 卡片左头离屏幕边不远：从屏幕外跳进来，一路都在标题底边 90 再空出一个身高（72）以下
    expect(seen.length).toBeGreaterThan(0);
    expect(Math.min(...seen.map((p) => p.x))).toBeLessThan(0);
    expect(Math.min(...seen.map((p) => p.y))).toBeGreaterThanOrEqual(90 + 72 - 1);
  });

  it('在画外时被叫去一块看得见的台面（技能、点名）：不等离屏回归的 2.5 秒，直接落到那块台面上', () => {
    const card = platform('k', { x: 400, y: 500, width: 400, height: 100 });
    let away = false;
    const snapAt = (): PageSnapshot => createSnapshot({ platforms: [ground, card, platform('p', { x: 200, y: away ? -300 : 300, width: 300, height: 40 })], walls: [] });
    const vp = viewportFor(snapAt());
    const l = make();
    standOn(l, snapAt(), 'p');
    away = true;
    runUntil(l, snapAt, vp, () => false, { maxSec: 0.2 });
    expect(l.navigateToPlatform(id('k'))).toBe(true);
    const r = runUntil(l, snapAt, vp, (s) => s.stance === 'grounded' && s.anchorPlatformId === id('k'), { maxSec: 1.5 });
    expect(r.ok).toBe(true);
    // 落到了还接着走完：不在半路丢下这趟
    expect(runUntil(l, snapAt, vp, (s) => !s.inTransit, { maxSec: 4 }).ok).toBe(true);
  });

  it('页面一下跳了老远、把站的台面连同它带出了视口上沿：留在原来的屏幕位置上往下掉，落在下面看得见的台面上，一帧也不出画', () => {
    const card = platform('k', { x: 100, y: 600, width: 1080, height: 100 });
    let away = false;
    const snapAt = (): PageSnapshot => createSnapshot({ platforms: [ground, card, platform('p', { x: 200, y: away ? -300 : 300, width: 300, height: 40 })], walls: [] });
    const vp = viewportFor(snapAt());
    const l = make();
    standOn(l, snapAt(), 'p');
    const x0 = l.getState().x;
    away = true;
    let out = 0;
    const r = runUntil(l, snapAt, vp, (s) => {
      if (s.y < 0) out++;
      return s.stance === 'grounded' && s.anchorPlatformId === id('k');
    }, { maxSec: 2 });
    expect(r.ok).toBe(true);
    expect(out).toBe(0);
    expect(r.stances.has('airborne')).toBe(true);
    // 直直地往下掉，不斜着飞过去
    expect(Math.abs(r.state.x - x0)).toBeLessThan(72 * 1.5);
  });

  it('站的台面早滚出了快照、宠物在画外：叫它去一块看得见的台面照样答应，落回画面就落在那上面', () => {
    const card = platform('k', { x: 400, y: 500, width: 400, height: 100 });
    let away = false;
    const snapAt = (): PageSnapshot => createSnapshot({ platforms: away ? [ground, card] : [ground, card, platform('p', { x: 200, y: 300, width: 300, height: 40 })], walls: [] });
    const vp = viewportFor(snapAt());
    const l = makeCarried();
    standOn(l, snapAt(), 'p');
    // 一下滚出去很远：台面不在快照里了，宠物停在画外
    away = true;
    l.step(1 / 60, createSnapshot({ platforms: [ground, card, platform('p', { x: 200, y: -1500, width: 300, height: 40 })], walls: [] }), [], vp);
    runUntil(l, snapAt, vp, () => false, { maxSec: 0.2 });
    expect(l.getState().y).toBeLessThan(0);
    expect(l.navigateToPlatform(id('k'))).toBe(true);
    const r = runUntil(l, snapAt, vp, (s) => s.stance === 'grounded' && s.anchorPlatformId === id('k'), { maxSec: 1.5 });
    expect(r.ok).toBe(true);
  });

  it('跟着台面滚出了视口上沿（台面还在快照里）、从那儿走不到要去的台面：照样答应，直接落进画面、落在目标上', () => {
    let dy = 0;
    const snapAt = (): PageSnapshot =>
      createSnapshot({ platforms: [platform('high', { x: 100, y: 300 - dy, width: 200, height: 200 }), platform('k', { x: 900, y: 550, width: 300, height: 60 })], walls: [] });
    const vp = viewportFor(snapAt());
    const l = makeCarried();
    standOn(l, snapAt(), 'high');
    // 台面滑到视口上沿外面：宠物跟着出了画
    dy = 500;
    runUntil(l, snapAt, vp, () => false, { maxSec: 0.1 });
    expect(l.getState().y).toBeLessThan(0);
    expect(l.navigateToPlatform(id('k'))).toBe(true);
    const r = runUntil(l, snapAt, vp, (s) => s.stance === 'grounded' && s.anchorPlatformId === id('k'), { maxSec: 2 });
    expect(r.ok).toBe(true);
  });

  it('爬墙途中页面滚动：跟着墙一起走，不留在原处对着空气爬', () => {
    let dy = 0;
    const snapAt = (): PageSnapshot => createSnapshot({ platforms: [ground, platform('box', { x: 600, y: 500 - dy, width: 300, height: 300 + dy })] });
    const vp = viewportFor(snapAt());
    const l = make();
    l.spawn(snapAt(), [], vp);
    settle(l, snapAt(), vp);
    expect(l.navigateToPlatform(id('box'))).toBe(true);
    expect(runUntil(l, snapAt, vp, (s) => s.stance === 'climbing' && s.y < 700, { maxSec: 20 }).ok).toBe(true);
    const before = l.getState().y;
    dy = 100;
    const after = runUntil(l, snapAt, vp, () => false, { maxSec: 1 / 60 }).state.y;
    // 墙上移 100：宠物也跟着上移 100（再加一帧的攀爬）
    expect(before - after).toBeGreaterThan(99);
    expect(before - after).toBeLessThan(104);
    const top = runUntil(l, snapAt, vp, (s) => s.anchorPlatformId === id('box') && !s.inTransit, { maxSec: 20 });
    expect(top.ok).toBe(true);
    expect(top.state.y).toBeCloseTo(400, 3);
  });

  it('闲逛不专程去窗口下沿（找站在那儿的同伴）：去了马上被弹回来，去处还在又再去，来回跳个不停；访客叫的照去', () => {
    const snap = createSnapshot({ platforms: [ground, platform('card', { x: 500, y: 700, width: 500, height: 60 })], walls: [] });
    const vp = viewportFor(snap);
    const l = createMotionLocomotion({ heightPx: 72, random: seededRandom(3), params: { climbViewportWalls: false } });
    standOn(l, snap, 'card');
    expect(l.navigateToPlatform(ground.id, { viaOffscreen: false })).toBe(false);
    let hops = 0;
    let was = l.getState().stance;
    runUntil(l, snap, vp, (s) => {
      if (s.stance === 'airborne' && was !== 'airborne') hops++;
      was = s.stance;
      return false;
    }, { maxSec: 6 });
    expect(hops).toBe(0);
    expect(l.navigateToPlatform(ground.id)).toBe(true);
  });

  it('手机页面底部贴着总在最前的标签栏：不沉到它后面只露个头；条的上沿空着就站上去，贴着字就在画外等；条晚一点才出来也挪走', () => {
    const phone = platform('ground', { x: 0, y: 844, width: 390, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false });
    const bar = { x: 0, y: 788, width: 390, height: 56 };
    const at = (shown: boolean, wordsAt: number): PageSnapshot => ({
      ...createSnapshot({ width: 390, height: 844, platforms: shown ? [phone, platform('tabs', bar, { isFixed: true, climbLeft: false, climbRight: false })] : [phone], walls: [] }),
      bareText: [{ x: 20, y: 60, width: 340, height: 80 }, { x: 0, y: wordsAt, width: 390, height: 24 }],
      occluders: shown ? [{ id: id('tabs'), scrollParentId: null, rect: bar, borderRadius: 0, zOrder: 9, alwaysFront: true }] : [],
    });
    const run = (first: PageSnapshot, then: PageSnapshot): LocomotionSnapshot => {
      const vp = viewportFor(first);
      const l = createMotionLocomotion({ heightPx: 72, random: seededRandom(3), paintBox: { above: 1.32, halfWidth: 0.58 }, params: { climbViewportWalls: false } });
      l.spawn(first, [], vp);
      runUntil(l, first, vp, () => false, { maxSec: 5 });
      return runUntil(l, then, vp, () => false, { maxSec: 5 }).state;
    };
    const free = at(true, 300);
    expect(run(free, free)).toMatchObject({ stance: 'grounded', anchorPlatformId: id('tabs'), y: 788 });
    const tight = at(true, 740);
    expect(run(tight, tight).y).toBeGreaterThan(844 + 95);
    expect(run(at(false, 300), free)).toMatchObject({ stance: 'grounded', anchorPlatformId: id('tabs'), y: 788 });
    expect(run(at(false, 700), at(true, 740)).y).toBeGreaterThan(844 + 95);
    // 条自己不算台面（满是图标的浮条）：也不站到它后面的窗口下沿上
    const only = { ...free, platforms: free.platforms.filter((p) => p.id === phone.id) };
    const s = run(only, only);
    expect(s.stance === 'grounded' && s.y > 788 && s.y < 900).toBe(false);
  });

  it('应用外壳里排在内容区下面的标签栏（没有固定，底边正好贴着窗口底边）：站在条的上沿上，不站在窗口下沿上挡在标签前面', () => {
    const phone = platform('ground', { x: 0, y: 844, width: 390, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false });
    const tabs = platform('tabs', { x: 0, y: 802, width: 390, height: 42 }, { framed: true, drawn: { sides: false, bottom: false }, climbLeft: false, climbRight: false });
    const at = (wordsAt: number): PageSnapshot => ({
      ...createSnapshot({ width: 390, height: 844, platforms: [phone, tabs], walls: [] }),
      // 标签只有字，两个标签之间放得下一只宠物
      bareText: [{ x: 0, y: wordsAt, width: 390, height: 24 }, { x: 30, y: 812, width: 40, height: 20 }, { x: 320, y: 812, width: 40, height: 20 }],
    });
    const run = (snap: PageSnapshot): LocomotionSnapshot => {
      const vp = viewportFor(snap);
      const l = createMotionLocomotion({ heightPx: 64, random: seededRandom(3), paintBox: { above: 1, halfWidth: 0.58 }, params: { climbViewportWalls: false } });
      l.spawn(snap, [], vp);
      return runUntil(l, snap, vp, () => false, { maxSec: 6 }).state;
    };
    expect(run(at(300))).toMatchObject({ stance: 'grounded', anchorPlatformId: id('tabs'), y: 802 });
    expect(run(at(760)).y).toBeGreaterThan(844 + 64);
  });

  it('整页高的侧栏，顶上在窗口外面：点名去也不爬（爬上去就出了画，从底边回来又接着爬）；爬到一半页面滚过去就松手，不爬出画', () => {
    let top = -720;
    const snapAt = (): PageSnapshot => createSnapshot({ platforms: [ground, platform('side', { x: 0, y: top, width: 240, height: 2200 }, { climbLeft: false }), platform('shelf', { x: 250, y: 700, width: 500, height: 90 })], walls: [] });
    const vp = viewportFor(snapAt());
    const l = createMotionLocomotion({ heightPx: 72, random: seededRandom(3), params: { climbViewportWalls: false } });
    l.spawn(snapAt(), [], vp);
    settle(l, snapAt(), vp);
    expect(l.navigateToPlatform(id('side'))).toBe(false);
    // 顶上还在画面里时照爬；爬到一半页面往下滚
    top = 90;
    l.step(1 / 60, snapAt(), [], vp);
    expect(l.navigateToPlatform(id('side'))).toBe(true);
    expect(runUntil(l, snapAt, vp, (s) => s.stance === 'climbing' && s.y < 560, { maxSec: 20 }).ok).toBe(true);
    top = -400;
    const after = runUntil(l, snapAt, vp, (s) => s.stance === 'grounded' && s.y > 100 && !s.inTransit, { maxSec: 8 });
    expect(after.ok).toBe(true);
    const again = runUntil(l, snapAt, vp, (s) => s.stance === 'climbing' || s.y < 0, { maxSec: 10 });
    expect(again.ok).toBe(false);
  });

  it('掉出视口底边、可见区里什么也接不住：停在画外等，不一直加速往下掉', () => {
    const words = platform('a', { x: 200, y: 0, width: 600, height: 200 }, { climbLeft: false, climbRight: false });
    const snap = createSnapshot({ platforms: [words], walls: [] });
    const vp = viewportFor(snap);
    const l = make();
    l.spawn(snap, [], vp);
    l.step(1 / 60, snap, [], vp);
    l.beginDrag(500, 400);
    l.step(1 / 60, snap, [], vp);
    l.releaseDrag(0, 0);
    const later = runUntil(l, snap, vp, () => false, { maxSec: 12 }).state;
    expect(later.stance).toBe('airborne');
    expect(later.y).toBeLessThanOrEqual(vp.visible.height + 72 * 3);
  });

  it('被抛出左侧视口：0.8s 后从最近侧边跳回台面', () => {
    const snap = createSnapshot({ platforms: [ground] });
    const vp = viewportFor(snap);
    const l = make();
    l.spawn(snap, [], vp);
    l.step(1 / 60, snap, [], vp);
    l.beginDrag(10, 500);
    l.moveDrag(-200, 500, -210, 0);
    l.step(1 / 60, snap, [], vp);
    l.releaseDrag(-2000, -100);
    let sawOffscreen = 0;
    const r = runUntil(l, snap, vp, (s) => {
      sawOffscreen = Math.max(sawOffscreen, s.offscreenDurationSec);
      return s.x >= 0 && s.stance === 'grounded' && s.offscreenDurationSec === 0 && sawOffscreen > 0.7;
    }, { maxSec: 8 });
    expect(r.ok).toBe(true);
    expect(sawOffscreen).toBeGreaterThanOrEqual(0.75);
    expect(r.state.x).toBeLessThan(300);
  });

  it('所站平台被滚到可见区之上、可见区里只剩视口底边的地面：留在画外等着，不落到屏幕底边上', () => {
    const high = platform('high', { x: 300, y: 700, width: 300, height: 100 });
    let snap = createSnapshot({ platforms: [ground, high] });
    const vp = viewportFor(snap);
    const l = makeCarried();
    l.spawn(snap, [], vp);
    settle(l, snap, vp);
    l.navigateToPlatform(id('high'));
    expect(runUntil(l, snap, vp, (s) => s.anchorPlatformId === id('high') && !s.inTransit).ok).toBe(true);
    snap = createSnapshot({ platforms: [ground, platform('high', { x: 300, y: -200, width: 300, height: 100 })] });
    // 地面上什么也没画：等多久都不落下来站到屏幕底边上
    expect(runUntil(l, snap, vp, (s) => s.anchorPlatformId === id('ground'), { maxSec: 40 }).ok).toBe(false);
  });

  it('所站平台滚走后页面上只剩视口底边的地面（没有别的台面可等）：照常 2.5 s 后落回地面', () => {
    const high = platform('high', { x: 300, y: 700, width: 300, height: 100 });
    let snap = createSnapshot({ platforms: [ground, high] });
    const vp = viewportFor(snap);
    const l = make();
    l.spawn(snap, [], vp);
    settle(l, snap, vp);
    l.navigateToPlatform(id('high'));
    expect(runUntil(l, snap, vp, (s) => s.anchorPlatformId === id('high') && !s.inTransit).ok).toBe(true);
    snap = createSnapshot({ platforms: [ground, platform('high', { x: 300, y: -200, width: 300, height: 100 })] });
    runUntil(l, snap, vp, () => false, { maxSec: 0.5 });
    // 台面整个出了快照：没有别的可等
    snap = createSnapshot({ platforms: [ground] });
    expect(runUntil(l, snap, vp, (s) => s.anchorPlatformId === id('ground') && s.stance === 'grounded', { maxSec: 6 }).ok).toBe(true);
  });

  it('可见区里一段能站的台面都没有：留在画外等着，不在内容上空反复往下掉；台面滚进来后落在它上面', () => {
    const high = platform('high', { x: 300, y: 700, width: 300, height: 100 });
    let snap = createSnapshot({ platforms: [ground, high] });
    const vp = viewportFor(snap);
    const l = makeCarried();
    l.spawn(snap, [], vp);
    settle(l, snap, vp);
    l.navigateToPlatform(id('high'));
    expect(runUntil(l, snap, vp, (s) => s.anchorPlatformId === id('high') && !s.inTransit).ok).toBe(true);
    // 整页往下滚：原来的台面滚到可见区上面，地面还在可见区下面很远（中间是一整屏留白区，快照里没有台面）
    const away = { x: 300, y: -200, width: 300, height: 100 };
    snap = createSnapshot({ platforms: [platform('ground', { x: 0, y: 3000, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false }), platform('high', away)] });
    const waited = runUntil(l, snap, vp, (s) => s.stance === 'airborne' || (s.y > 0 && s.y < vp.visible.height), { maxSec: 8 });
    expect(waited.ok).toBe(false);
    expect(waited.state.anchorPlatformId).toBe(id('high'));
    // 一张卡片滚进可见区（在原地的右边）：下一轮回归时落到它上面
    const card = platform('card', { x: 900, y: 600, width: 200, height: 120 });
    snap = createSnapshot({ platforms: [platform('ground', { x: 0, y: 3000, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false }), platform('high', away), card] });
    const r = runUntil(l, snap, vp, (s) => s.anchorPlatformId === id('card') && s.stance === 'grounded', { maxSec: 6 });
    expect(r.ok).toBe(true);
    expect(r.state.x).toBeGreaterThanOrEqual(900);
    expect(r.state.x).toBeLessThanOrEqual(1100);
  });
});

describe('MotionLocomotion：漫游离场与入场（蓝图 6.2）', () => {
  const shelf = platform('shelf', { x: 0, y: 400, width: 320, height: 20 }, { climbLeft: false, climbRight: false });

  it('从卡片上离场：跑到台面尽头走下去，再一路跑出右边缘；离开后原地静止、不触发离屏回归', () => {
    const snap = createSnapshot({ platforms: [ground, box], walls: [] });
    const vp = viewportFor(snap);
    const l = make();
    l.spawn(snap, [], vp);
    settle(l, snap, vp);
    expect(l.navigateToPlatform(id('box'))).toBe(true);
    runUntil(l, snap, vp, (s) => s.anchorPlatformId === id('box') && !s.inTransit);
    expect(l.exitThroughEdge('right')).toBe(true);
    expect(l.getState().roam).toBe('exiting');
    const r = runUntil(l, snap, vp, (s) => s.roam === 'gone', { maxSec: 15 });
    expect(r.ok).toBe(true);
    expect(r.stances.has('airborne')).toBe(true);
    expect(r.state.x).toBeGreaterThan(1280);
    // 离开后再走 5s（超过 2.5s 离屏回归阈值）仍然原地不动
    const x = runUntil(l, snap, vp, () => false, { maxSec: 0.05 }).state.x;
    const later = runUntil(l, snap, vp, () => false, { maxSec: 5 }).state;
    expect(later.roam).toBe('gone');
    expect(later.x).toBe(x);
    expect(later.offscreenDurationSec).toBe(0);
  });

  it('离边缘很远也能在内核 2.5s 等待内跑出视口（提速不超过奔跑速度 3 倍）；30 / 144fps 一致', () => {
    for (const fps of [30, 144]) {
      const snap = createSnapshot({ platforms: [ground], walls: [] });
      const vp = viewportFor(snap);
      const l = make();
      l.spawn(snap, [], vp);
      settle(l, snap, vp);
      expect(l.moveToPoint(40)).toBe(true);
      runUntil(l, snap, vp, (st) => !st.inTransit && Math.abs(st.x - 40) < 4, { fps });
      expect(l.exitThroughEdge('right')).toBe(true);
      let maxVx = 0;
      const r = runUntil(
        l,
        snap,
        vp,
        (st) => {
          maxVx = Math.max(maxVx, Math.abs(st.vx));
          return st.roam === 'gone';
        },
        { fps, maxSec: 2.3 },
      );
      expect(r.ok).toBe(true);
      expect(maxVx).toBeLessThanOrEqual(MOTION_PARAMS.runSpeedPx * 3 + 1);
    }
  });

  it('离场途中被拎起：取消离场，松手后照常生活（离屏回归恢复生效）', () => {
    const snap = createSnapshot({ platforms: [ground], walls: [] });
    const vp = viewportFor(snap);
    const l = make();
    l.spawn(snap, [], vp);
    settle(l, snap, vp);
    expect(l.exitThroughEdge('left')).toBe(true);
    runUntil(l, snap, vp, () => false, { maxSec: 0.3 });
    const s = l.getState();
    l.beginDrag(s.x, s.y - 30);
    expect(l.getState().roam ?? null).toBe(null);
    expect(l.exitThroughEdge('left')).toBe(false);
    l.releaseDrag(0, 0);
    const r = runUntil(l, snap, vp, (q) => q.stance === 'grounded', { maxSec: 3 });
    expect(r.ok).toBe(true);
    expect(r.state.roam ?? null).toBe(null);
  });

  it('入场：靠边台面最接近 yRatio 高度时从边缘外侧跳上去', () => {
    const snap = createSnapshot({ platforms: [ground, shelf], walls: [] });
    const vp = viewportFor(snap);
    const l = make();
    l.enterFromEdge('left', 400 / 800, 1, snap, [], vp);
    expect(l.getState().x).toBeLessThan(0);
    expect(l.getState().facing).toBe(1);
    const r = runUntil(l, snap, vp, (s) => s.stance === 'grounded' && !s.inTransit, { maxSec: 5 });
    expect(r.ok).toBe(true);
    expect(r.state.anchorPlatformId).toBe(id('shelf'));
    expect(r.state.x).toBeGreaterThan(0);
  });

  it('入场：地面最接近 yRatio 时沿地面从右边缘走进来', () => {
    const snap = createSnapshot({ platforms: [ground, shelf], walls: [] });
    const vp = viewportFor(snap);
    const l = make();
    l.enterFromEdge('right', 0.95, -1, snap, [], vp);
    expect(l.getState().x).toBeGreaterThan(1280);
    expect(l.getState().facing).toBe(-1);
    const r = runUntil(l, snap, vp, (s) => s.stance === 'grounded' && !s.inTransit, { maxSec: 5 });
    expect(r.ok).toBe(true);
    expect(r.state.x).toBeLessThan(1280);
    expect(r.state.x).toBeGreaterThan(1100);
    expect(r.state.roam ?? null).toBe(null);
  });

  describe('官方宠物从上一页接过来、在页面中段出生（climbViewportWalls: false）', () => {
    const own = (): MotionLocomotion => createMotionLocomotion({ heightPx: 72, random: seededRandom(1), params: { climbViewportWalls: false } });
    const card = platform('card', { x: 0, y: 420, width: 500, height: 200 });
    const words = platform('words', { x: 0, y: 330, width: 1280, height: 70 }, { semantic: 'text', perch: 'never' });

    it('刚打开页面：直接出生在内容上，不先站在屏幕底边再跳上去', () => {
      const full = createSnapshot({ platforms: [ground, platform('card', { x: 300, y: 300, width: 300, height: 180 })], walls: [] });
      for (let seed = 1; seed <= 12; seed++) {
        const l = createMotionLocomotion({ heightPx: 72, random: seededRandom(seed), params: { climbViewportWalls: false } });
        l.spawn(full, [], viewportFor(full));
        expect(l.getState(), `seed ${String(seed)}`).toMatchObject({ stance: 'grounded', anchorPlatformId: id('card') });
      }
    });

    it('慢设备上页面一点点才扫完、两只一起等：第一次露面就站在偏爱栖息的台面上，不从屏幕底下跳上来，也不叠着', () => {
      const small = platform('small', { x: 60, y: 600, width: 160, height: 60 });
      const win = platform('win', { x: 640, y: 260, width: 560, height: 420 }, { perch: 'preferred' });
      const at = (t: number): PageSnapshot => createSnapshot({ platforms: t < 0.3 ? [] : t < 0.6 ? [ground] : t < 0.8 ? [ground, small] : [ground, small, win], walls: [] });
      const vp = viewportFor(at(9));
      for (let seed = 1; seed <= 8; seed++) {
        const pets = [seed, seed + 50].map((s) => createMotionLocomotion({ heightPx: 72, random: seededRandom(s), params: { climbViewportWalls: false } }));
        // 外框是上一帧画的：还在画外
        const info = (l: MotionLocomotion, slot: string): PetPeerInfo => ({ ...peer(slot, l.getState()), bounds: { x: 0, y: 2000, width: 50, height: 72 } });
        pets.forEach((l, i) => l.spawn(at(0), pets.slice(0, i).map((q, j) => info(q, `p${String(j)}`)), vp));
        for (let f = 0; f < 240; f++) {
          pets.forEach((l, i) => {
            const s = l.step(1 / 60, at(f / 60), pets.flatMap((q, j) => (j === i ? [] : [info(q, `p${String(j)}`)])), vp);
            const seen = s.y - 72 < 800;
            if (seen) expect(s, `seed ${String(seed)} frame ${String(f)}`).toMatchObject({ stance: 'grounded', anchorPlatformId: id('win') });
          });
        }
        const [a, b] = pets.map((l) => l.getState());
        expect(a?.anchorPlatformId).toBe(id('win'));
        expect(b?.anchorPlatformId).toBe(id('win'));
        expect(Math.abs((a?.x ?? 0) - (b?.x ?? 0))).toBeGreaterThan(60);
      }
    });

    it('没有标明偏爱的台面：等认出的台面数稳住了再挑，不落在扫到一半时仅有的那块上', () => {
      const small = platform('small', { x: 60, y: 300, width: 90, height: 40 });
      const wide = platform('wide', { x: 200, y: 560, width: 900, height: 160 });
      const l = own();
      const at = (t: number): PageSnapshot => createSnapshot({ platforms: t < 0.2 ? [ground] : t < 0.4 ? [ground, small] : [ground, small, wide], walls: [] });
      const vp = viewportFor(at(9));
      l.spawn(at(0), [], vp);
      let t = 0;
      const r = runUntil(l, () => at((t += 1 / 60)), vp, (s) => s.stance === 'grounded', { maxSec: 3 });
      expect(r.state.anchorPlatformId).toBe(id('wide'));
    });

    it('页面还没扫完就交接过来：在画外等，扫完直接从那一侧跳上台面，不沿着窗口下沿走进来', () => {
      const empty = createSnapshot({ platforms: [ground], walls: [], scrollY: 2000 });
      const full = createSnapshot({ platforms: [ground, card], walls: [], scrollY: 2000 });
      const vp = viewportFor(full);
      const l = own();
      l.enterFromEdge('left', 0.95, 1, empty, [], vp);
      let t = 0;
      const r = runUntil(l, () => (t++ < 20 ? empty : full), vp, (s) => {
        expect(s.stance === 'grounded' && s.y >= 799).toBe(false);
        return s.stance === 'grounded' && s.anchorPlatformId === id('card');
      }, { maxSec: 4 });
      expect(r.ok).toBe(true);
    });

    it('靠边的台面上已经站着同伴：落在它旁边，不落在它身上', () => {
      const full = createSnapshot({ platforms: [ground, card], walls: [], scrollY: 2000 });
      const vp = viewportFor(full);
      const l = own();
      const mate: PetPeerInfo = { ...peer('mate', l.getState()), x: 90, y: 420, stance: 'grounded', anchorPlatformId: id('card') };
      l.enterFromEdge('left', 0.5, 1, full, [mate], vp);
      let landed: LocomotionSnapshot | null = null;
      for (let i = 0; i < 300 && !landed; i++) {
        const s = l.step(1 / 60, full, [mate], vp);
        if (s.stance === 'grounded' && s.anchorPlatformId === id('card')) landed = s;
      }
      expect(landed).not.toBeNull();
      expect(Math.abs((landed?.x ?? 90) - 90)).toBeGreaterThan(60);
    });

    it('两只一起从同一侧接过来：后一只等前一只落定再进，落在旁边，全程不叠着', () => {
      const full = createSnapshot({ platforms: [ground, card], walls: [], scrollY: 2000 });
      const vp = viewportFor(full);
      const a = own();
      const b = createMotionLocomotion({ heightPx: 72, random: seededRandom(2), params: { climbViewportWalls: false } });
      a.enterFromEdge('left', 0.5, 1, full, [], vp);
      b.enterFromEdge('left', 0.5, 1, full, [peer('a', a.getState())], vp);
      let stacked = 0;
      let both = false;
      for (let i = 0; i < 360; i++) {
        const sa = a.step(1 / 60, full, [peer('b', b.getState())], vp);
        const sb = b.step(1 / 60, full, [peer('a', sa)], vp);
        if (sa.x > 0 && sb.x > 0 && Math.abs(sa.x - sb.x) < 40 && Math.abs(sa.y - sb.y) < 40) stacked += 1 / 60;
        both ||= sa.anchorPlatformId === id('card') && sb.anchorPlatformId === id('card');
      }
      expect(both).toBe(true);
      expect(stacked).toBeLessThan(0.15);
    });

    it('可见区里只有压着字的台面：站在窗口下沿没有字的地方，不去压着字；滚到有地方就跳上去', () => {
      const covered = platform('covered', { x: 0, y: 420, width: 1280, height: 330 });
      const at = (scrollY: number): PageSnapshot => createSnapshot({ platforms: [ground, words, covered], walls: [], scrollY });
      const vp = viewportFor(at(0));
      const mid = own();
      mid.spawn(createSnapshot({ platforms: [ground], walls: [], scrollY: 2000 }), [], vp);
      const low = runUntil(mid, at(2000), vp, (s) => s.stance === 'grounded' && s.anchorPlatformId === ground.id, { maxSec: 4 });
      expect(low.ok).toBe(true);
      expect(runUntil(mid, at(2000), vp, (s) => s.stance === 'grounded' && s.anchorPlatformId !== ground.id, { maxSec: 4 }).ok).toBe(false);
      const open = createSnapshot({ platforms: [ground, card], walls: [], scrollY: 2300 });
      expect(runUntil(mid, open, vp, (s) => s.stance === 'grounded' && s.anchorPlatformId === id('card'), { maxSec: 4 }).ok).toBe(true);
      const top = own();
      top.spawn(createSnapshot({ platforms: [ground], walls: [], scrollY: 0 }), [], vp);
      expect(runUntil(top, at(0), vp, (s) => s.stance === 'grounded' && s.anchorPlatformId === ground.id, { maxSec: 6 }).ok).toBe(true);
    });

    it('滚动停下后脚下的卡片离页头不到一个身高、别处又没有台面：不一直只露着两条腿，跳到窗口下沿', () => {
      const header = { id: id('header'), scrollParentId: null, rect: { x: 0, y: 0, width: 1280, height: 56 }, borderRadius: 0, zOrder: 10, alwaysFront: true };
      const at = (y: number, scrollY: number): PageSnapshot => ({ ...createSnapshot({ platforms: [ground, platform('card', { x: 300, y, width: 500, height: 200 })], walls: [], scrollY }), occluders: [header] });
      const vp = viewportFor(at(400, 1000));
      const cutFor = (l: MotionLocomotion): number => {
        let cut = 0;
        for (let i = 0; i < 60 * 8; i++) {
          const s = l.step(1 / 60, at(100, 1300), [], vp);
          if (s.stance === 'grounded' && s.anchorPlatformId === id('card')) cut += 1 / 60;
        }
        return cut;
      };
      const l = own();
      standOn(l, at(400, 1000), 'card');
      expect(cutFor(l)).toBeLessThan(2.5);
      expect(l.getState().anchorPlatformId).toBe(ground.id);
    });

    it('脚下的线刚露出页头、画面里别处全是字：不只露着两条腿一直挂在页头下面，先离开，滚到有地方再回来', () => {
      const header = { id: id('header'), scrollParentId: null, rect: { x: 0, y: 0, width: 1280, height: 56 }, borderRadius: 0, zOrder: 10, alwaysFront: true };
      const text = platform('text', { x: 0, y: 150, width: 1280, height: 650 }, { walkableSegments: [], semantic: 'text', framed: false, climbLeft: false, climbRight: false });
      const floor = platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { walkableSegments: [], semantic: 'edge', isFixed: true });
      // 离页头下沿不到 40px 的那条线，感知已经把能站的段切掉了
      const line = (y: number, segs?: Array<[number, number]>): ReturnType<typeof platform> => platform('line', { x: 0, y, width: 1280, height: 1 }, { semantic: 'media', climbLeft: false, climbRight: false, ...(segs ? { walkableSegments: segs } : {}) });
      const at = (scrollY: number, ...ps: Array<ReturnType<typeof platform>>): PageSnapshot => ({ ...createSnapshot({ platforms: [floor, ...ps], walls: [], scrollY }), occluders: [header] });
      const before = at(1000, line(400));
      const after = at(1320, line(80, []), text);
      const vp = viewportFor(before);
      const l = own();
      standOn(l, before, 'line');
      let legs = 0;
      for (let i = 0; i < 60 * 8; i++) {
        const s = l.step(1 / 60, after, [], vp);
        if (s.stance === 'grounded' && s.y > 56 && s.y < 100) legs += 1 / 60;
      }
      expect(legs).toBeLessThan(3);
      expect(l.getState().stance === 'grounded' && l.getState().y < 800).toBe(false);
      expect(runUntil(l, before, vp, (s) => s.stance === 'grounded' && s.anchorPlatformId === id('line'), { maxSec: 4 }).ok).toBe(true);
    });

    it('访客点名去的台面离窗口顶边不到一个身高：不答应去（站过去也看不见脸）', () => {
      const full = createSnapshot({ platforms: [ground, card, platform('menu', { x: 700, y: 57, width: 400, height: 40 })], walls: [] });
      const l = own();
      standOn(l, full, 'card');
      const r = l.navigateToPlatform(id('menu'), { overContent: true });
      const s = runUntil(l, full, viewportFor(full), (q) => q.anchorPlatformId === id('menu') && !q.inTransit, { maxSec: 6 });
      expect([r, s.ok]).toEqual([false, false]);
    });
  });
});
