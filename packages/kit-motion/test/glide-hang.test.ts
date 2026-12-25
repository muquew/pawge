import type { EntityId, PageSnapshot } from '@pawge/contracts';
import { createSnapshot, entityId, platform, seededRandom } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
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

  it('只能从脚下的台面挂下去', () => {
    const snap = createSnapshot({ platforms: [ground, card], walls: [] });
    const l = make();
    standOn(l, snap, 'ground');
    expect(l.hangUnder(id('card'), 560)).toBe(false);
  });
});
