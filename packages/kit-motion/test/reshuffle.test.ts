import type { LocomotionSnapshot, PageSnapshot } from '@pawge/contracts';
import { createSnapshot, entityId, platform, seededRandom } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createMotionLocomotion, type MotionLocomotion } from '../src/index.js';
import { runUntil, viewportFor } from './helpers.js';

const ground = platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false });
/** 哪张卡片在哪儿：名字 → [x, y] */
type Layout = Readonly<Record<string, readonly [number, number]>>;
const page = (at: Layout, size: readonly [number, number] = [260, 120], scrollY = 0): PageSnapshot => ({
  ...createSnapshot({ platforms: [ground, ...Object.entries(at).map(([id, [x, y]]) => platform(id, { x, y, width: size[0], height: size[1] }))] }),
  scrollY,
});

function standing(snap: PageSnapshot, on: string, x: number): MotionLocomotion {
  const l = createMotionLocomotion({ heightPx: 72, random: seededRandom(3), params: { climbViewportWalls: false } });
  const vp = viewportFor(snap);
  l.spawn(snap, [], vp);
  runUntil(l, snap, vp, (s) => s.stance === 'grounded' && !s.inTransit, { maxSec: 5 });
  expect(l.navigateToPlatform(entityId(on), { x })).toBe(true);
  runUntil(l, snap, vp, (s) => s.stance === 'grounded' && !s.inTransit && s.anchorPlatformId === entityId(on) && Math.abs(s.x - x) < 3, { maxSec: 12 });
  for (let i = 0; i < 60; i++) l.step(1 / 60, snap, [], vp);
  return l;
}

function asleep(snap: PageSnapshot, on: string, x: number): MotionLocomotion {
  const l = standing(snap, on, x);
  l.setComposure('asleep');
  runUntil(l, snap, viewportFor(snap), (s) => s.lying === true, { maxSec: 5 });
  return l;
}

const watch = (l: MotionLocomotion, snap: PageSnapshot, sec: number): LocomotionSnapshot[] => Array.from({ length: Math.round(sec * 60) }, () => ({ ...l.step(1 / 60, snap, [], viewportFor(snap)) }));
/** 一帧里最多横着挪了多少 */
const hop = (from: number, seen: readonly LocomotionSnapshot[]): number => Math.max(...seen.map((s, i) => Math.abs(s.x - (seen[i - 1]?.x ?? from))));

/** 一行行的列表：高 30，隔得开、站得下 */
const rows: Layout = { r1: [200, 200], r2: [200, 340], r3: [200, 480] };
const ROW = [400, 30] as const;
const more: Layout = { r0: [200, 200], r1: [200, 340], r2: [200, 480], r3: [200, 620] };

describe('MotionLocomotion：网页重新摆过，脚下那块一帧到了老远', () => {
  const grid: Layout = { a: [100, 200], b: [400, 200], c: [700, 200], d: [100, 420], e: [400, 420], f: [700, 420] };
  // 换了排序：b 和 f 对调，别的原样
  const sorted: Layout = { ...grid, b: [700, 420], f: [400, 200] };

  it('换了排序、原地换上了另一张：站着不动，就当站在这一张上', () => {
    const l = standing(page(grid), 'b', 520);
    const seen = watch(l, page(sorted), 2);
    expect(seen.every((s) => s.stance === 'grounded' && Math.abs(s.x - 520) < 3 && Math.abs(s.y - 200) < 1)).toBe(true);
    expect(seen[0]?.anchorPlatformId).toBe(entityId('f'));
    expect(seen.filter((s) => s.disturbed)).toEqual([]);
  });

  it('睡着的也一样：接着睡在原地', () => {
    const l = asleep(page(grid), 'b', 520);
    const x = l.getState().x;
    const seen = watch(l, page(sorted), 2);
    expect(seen.every((s) => s.lying === true && Math.abs(s.x - x) < 1 && Math.abs(s.y - 200) < 1)).toBe(true);
    expect(seen.filter((s) => s.disturbed)).toEqual([]);
  });

  it('列表最上面插进一条，每条都往下让一格：还站在眼前这一条上，不跟着一下沉下去', () => {
    const l = standing(page(rows, ROW), 'r2', 330);
    const seen = watch(l, page(more, ROW), 1);
    expect(seen.every((s) => s.stance === 'grounded' && Math.abs(s.y - 340) < 1)).toBe(true);
    expect(seen[0]?.anchorPlatformId).toBe(entityId('r1'));
  });

  const board: Layout = { a: [100, 200], b: [100, 420], c: [500, 260], d: [500, 480], e: [900, 260] };
  const dropped: Layout = { ...board, b: [900, 480] };

  it.each([['站着', standing], ['睡着', asleep]] as const)('卡片让人拖进了另一列、原地空了（%s）：脚下没了，吃一惊往下掉，不凭空搬过去', (_, start) => {
    const l = start(page(board), 'b', 230);
    const x = l.getState().x;
    const seen = watch(l, page(dropped), 1);
    expect(seen.map((s) => s.disturbed).filter(Boolean)).toEqual(['groundGone']);
    expect(hop(x, seen.slice(0, 20))).toBeLessThan(10);
    expect(seen[10]?.stance).toBe('airborne');
  });

  it('横幅关掉、边栏拉开，整页一起挪：照旧跟着脚下那张走', () => {
    for (const [dx, dy] of [[0, -60], [140, 0]] as const) {
      const l = standing(page(grid), 'b', 520);
      const moved: Layout = Object.fromEntries(Object.entries(grid).map(([id, [x, y]]) => [id, [x + dx, y + dy] as const]));
      const seen = watch(l, page(moved), 0.5);
      expect(seen.at(-1), `${String(dx)}, ${String(dy)}`).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('b') });
      expect(seen.at(-1)?.y).toBeCloseTo(200 + dy, 0);
      expect(Math.abs((seen.at(-1)?.x ?? 0) - 520 - dx)).toBeLessThan(15);
      expect(seen.filter((s) => s.disturbed)).toEqual([]);
    }
  });

  it('是访客在滚页面、改窗口大小：跟着走，不当成换了一张', () => {
    const l = standing(page(rows, ROW), 'r2', 330);
    const up: Layout = { r1: [200, 60], r2: [200, 200], r3: [200, 340] };
    expect(watch(l, page(up, ROW, 140), 0.1).at(-1)).toMatchObject({ anchorPlatformId: entityId('r2') });

    const k = standing(page(grid), 'b', 520);
    const narrow = page({ a: [60, 200], b: [60, 420], c: [360, 200] });
    const seen = watch(k, { ...narrow, viewport: { ...narrow.viewport, width: 700 } }, 0.1);
    expect(seen.at(-1)?.anchorPlatformId).toBe(entityId('b'));
  });

  it('正演着把戏：它自己走了算脚下没了，整页让一格的接着演', () => {
    const l = standing(page(grid), 'b', 520);
    l.setComposure('busy');
    expect(watch(l, page(sorted), 0.3).map((s) => s.disturbed).filter(Boolean)).toEqual(['groundGone']);

    const k = standing(page(rows, ROW), 'r2', 330);
    k.setComposure('busy');
    const seen = watch(k, page(more, ROW), 0.3);
    expect(seen.at(-1)?.anchorPlatformId).toBe(entityId('r2'));
    expect(seen.filter((s) => s.disturbed)).toEqual([]);
  });
});
