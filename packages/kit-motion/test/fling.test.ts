import type { LocomotionSnapshot, PageSnapshot } from '@pawge/contracts';
import { createSnapshot, entityId, platform, seededRandom } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createMotionLocomotion, FLING_SPEED, type MotionLocomotion } from '../src/index.js';
import { runUntil, viewportFor } from './helpers.js';

const ground = platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false });
const card = platform('card', { x: 60, y: 520, width: 1160, height: 200 });
const page = createSnapshot({ platforms: [ground, card] });

/** 和两只官方宠物一样：窗口边不是墙，窗口下沿只是路过 */
function official(seed = 1): MotionLocomotion {
  return createMotionLocomotion({ heightPx: 72, random: seededRandom(seed), params: { climbViewportWalls: false } });
}

function held(l: MotionLocomotion, snap: PageSnapshot, x: number, y: number): void {
  const vp = viewportFor(snap);
  l.spawn(snap, [], vp);
  runUntil(l, snap, vp, (s) => s.stance === 'grounded' && !s.inTransit, { maxSec: 5 });
  l.beginDrag(x, y);
  for (let i = 0; i < 20; i++) {
    l.moveDrag(x, y, 0, 0);
    l.step(1 / 60, snap, [], vp);
  }
}

/** 逐帧记下来，直到 sec 秒 */
function watch(l: MotionLocomotion, snap: PageSnapshot | ((f: number) => PageSnapshot), sec: number): LocomotionSnapshot[] {
  return Array.from({ length: Math.round(sec * 60) }, (_, i) => {
    const sn = typeof snap === 'function' ? snap(i) : snap;
    return l.step(1 / 60, sn, [], viewportFor(sn));
  });
}
const phases = (seen: ReadonlyArray<LocomotionSnapshot>): Array<string | null> => seen.flatMap((s, i) => ((s.flung ?? null) !== (seen[i - 1]?.flung ?? null) || i === 0 ? [s.flung ?? null] : []));
const sec = (seen: ReadonlyArray<LocomotionSnapshot>, phase: string): number => seen.filter((s) => s.flung === phase).length / 60;

describe('MotionLocomotion：被用力扔出去', () => {
  it.each([['右', 900, 2000, -200, 'right'], ['左', 300, -2000, -200, 'left'], ['下', 640, 60, 2300, 'bottom']] as const)('往%s扔出窗口：真的出去，在外面缓几秒，从同一条边探头看一会儿，再跳回来站稳', (_, x, vx, vy, edge) => {
    for (let seed = 1; seed <= 8; seed++) {
      // 往下扔的从卡片外面松手，中间没有东西接着
      const snap = edge === 'bottom' ? createSnapshot({ platforms: [ground, platform('card', { x: 60, y: 520, width: 380, height: 200 })] }) : page;
      const l = official(seed);
      held(l, snap, x, 300);
      l.releaseDrag(vx, vy);
      const seen = watch(l, snap, 14);
      expect(phases(seen), String(seed)).toEqual(['flying', 'out', 'peeking', 'back', null]);
      expect(sec(seen, 'out'), String(seed)).toBeGreaterThan(3.4);
      expect(sec(seen, 'out') + sec(seen, 'peeking'), String(seed)).toBeLessThan(9);
      expect(sec(seen, 'peeking'), String(seed)).toBeGreaterThan(1.8);
      // 缓着的时候整个身子都在外面，不越漂越远
      for (const s of seen.filter((q) => q.flung === 'out').slice(1)) expect(s.y - 100, String(seed)).toBeGreaterThan(800);
      const peek = seen.filter((s) => s.flung === 'peeking').at(-1);
      if (edge === 'right') expect(peek?.x).toBeGreaterThan(1240);
      if (edge === 'left') expect(peek?.x).toBeLessThan(40);
      if (edge === 'bottom') expect(peek?.y).toBeGreaterThan(810);
      const last = seen.at(-1);
      expect([last?.stance, last?.anchorPlatformId], String(seed)).toEqual(['grounded', entityId('card')]);
    }
  });

  it('往上扔出窗口：自己掉回来，横着的速度还在，不从别处冒出来', () => {
    const l = official();
    held(l, page, 500, 300);
    l.releaseDrag(200, -1900);
    const seen = watch(l, page, 6);
    expect(Math.min(...seen.map((s) => s.y))).toBeLessThan(0);
    expect(phases(seen)).toEqual(['flying', null]);
    for (const [i, s] of seen.entries()) expect(Math.abs(s.x - (seen[i - 1]?.x ?? s.x)), `第 ${String(i)} 帧`).toBeLessThan(12);
    expect(seen.at(-1)?.anchorPlatformId).toBe(entityId('card'));
  });

  it('扔在画面里：摔下来弹一下、往前滑一小段才停，停下以后原地不动', () => {
    const l = official();
    held(l, page, 400, 300);
    l.releaseDrag(900, 900);
    const seen = watch(l, page, 4);
    const down = seen.findIndex((s) => s.stance === 'grounded');
    expect(seen.slice(0, down).some((s, i) => i > 0 && (seen[i - 1]?.vy ?? 0) > 300 && s.vy < 0), '弹起来过').toBe(true);
    const slid = (seen.at(-1)?.x ?? 0) - (seen[down]?.x ?? 0);
    expect(slid).toBeGreaterThan(5);
    expect(slid).toBeLessThan(72);
    expect(seen.slice(down + 40).every((s) => s.x === seen.at(-1)?.x)).toBe(true);
  });

  it('接连被扔出去：一回比一回在外面待得久', () => {
    const l = official(3);
    held(l, page, 900, 300);
    const away: number[] = [];
    for (let n = 0; n < 3; n++) {
      l.beginDrag(900, 300);
      l.step(1 / 60, page, [], viewportFor(page));
      l.releaseDrag(2000, -200);
      away.push(sec(watch(l, page, 16), 'out'));
    }
    expect(away[1]).toBeGreaterThan((away[0] ?? 0) + 0.5);
    expect(away[2]).toBeGreaterThan((away[1] ?? 0) + 0.5);
  });

  it('探着头的时候手在旁边晃：缩回去，过一会儿再看；躲够两回就不躲了', () => {
    const l = official();
    held(l, page, 900, 300);
    l.releaseDrag(2000, -200);
    const near = { ...page, signals: { ...page.signals, pointer: { ...page.signals.pointer, x: 1250, y: 480, speed: 300, insideViewport: true } } } as PageSnapshot;
    const seen = watch(l, near, 24);
    expect(phases(seen).filter((p) => p === 'peeking')).toHaveLength(3);
    expect(phases(seen).at(-1)).toBe(null);
    expect(seen.at(-1)?.stance).toBe('grounded');
  });

  it('在外面缓着的时候访客点名要它过去：不躲了，马上回来', () => {
    const l = official();
    held(l, page, 900, 300);
    l.releaseDrag(2000, -200);
    watch(l, page, 1.5);
    expect(l.getState().flung).toBe('out');
    expect(l.navigateToPlatform(entityId('card'))).toBe(true);
    const seen = watch(l, page, 3);
    expect(seen.some((s) => s.anchorPlatformId === entityId('card'))).toBe(true);
  });

  it('在外面的时候页面换了一张：只看新的那张，跳到新页面上有的台面', () => {
    const fresh = createSnapshot({ platforms: [ground, platform('new', { x: 500, y: 460, width: 760, height: 160 })] });
    const l = official();
    held(l, page, 900, 300);
    l.releaseDrag(2000, -200);
    const seen = watch(l, (f) => (f < 90 ? page : fresh), 14);
    expect(seen.at(-1)?.anchorPlatformId).toBe(entityId('new'));
  });

  it('力气不大的、把窗口边当墙的：照旧在画面里落下，不算扔出去', () => {
    const soft = official();
    held(soft, page, 500, 300);
    soft.releaseDrag(FLING_SPEED - 200, 0);
    expect(phases(watch(soft, page, 4))).toEqual([null]);
    const walled = createMotionLocomotion({ heightPx: 72, random: seededRandom(1) });
    held(walled, page, 900, 300);
    walled.releaseDrag(2000, -200);
    const seen = watch(walled, page, 6);
    expect(phases(seen)).toEqual([null]);
    expect(Math.max(...seen.map((s) => s.x))).toBeLessThanOrEqual(1280);
  });

  it('飞着的时候说得准还有多久落地；要飞出窗口的不说', () => {
    const l = official();
    held(l, page, 400, 300);
    l.releaseDrag(900, 900);
    const first = l.step(1 / 60, page, [], viewportFor(page)).landsInSec ?? 0;
    const hit = watch(l, page, 2).findIndex((s, i, all) => i > 0 && (all[i - 1]?.vy ?? 0) > 300 && s.vy <= 0);
    expect(Math.abs(first - (hit + 1) / 60)).toBeLessThan(0.05);
    const away = official();
    held(away, page, 900, 300);
    away.releaseDrag(2300, -400);
    expect(away.step(1 / 60, page, [], viewportFor(page)).landsInSec).toBeUndefined();
  });
});

describe('MotionLocomotion：访客把它放在按钮上', () => {
  // 官网首页的安装按钮：上面 28px 就是一行介绍文字
  const line = platform('line', { x: 700, y: 330, width: 440, height: 42 }, { semantic: 'text', framed: false, climbLeft: false, climbRight: false });
  const button = (framed: boolean): ReturnType<typeof platform> => platform('button', { x: 700, y: 400, width: 170, height: 56 }, { semantic: 'control', framed, climbLeft: false, climbRight: false });
  const drop = (framed: boolean, y: number): LocomotionSnapshot[] => {
    const snap = createSnapshot({ platforms: [ground, card, line, button(framed)] });
    const l = official();
    held(l, snap, 785, y);
    l.releaseDrag(0, 0);
    return watch(l, snap, 10);
  };

  it.each([370, 390, 410])('有底色的按钮：站到它的上沿上，待上一阵（手在 %i）', (y) => {
    const seen = drop(true, y);
    const on = seen.filter((s) => s.anchorPlatformId === entityId('button'));
    expect(on.length / 60).toBeGreaterThan(8);
    expect(on.slice(2).map((s) => s.y).filter((q) => Math.abs(q - 400) > 0.5)).toEqual([]);
  });

  it('只有一行字的链接：看不见上沿，不站', () => {
    expect(drop(false, 390).some((s) => s.anchorPlatformId === entityId('button') && s.stance === 'grounded')).toBe(false);
  });
});
