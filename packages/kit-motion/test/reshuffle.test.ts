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

  /** 每张卡片各有各的大小：名字 → [x, y, 宽, 高] */
  type Sized = Readonly<Record<string, readonly [number, number, number, number]>>;
  const sized = (at: Sized, hide = false): PageSnapshot => {
    const cards = Object.entries(at).map(([id, [x, y, width, height]]) => platform(id, { x, y, width, height }));
    const occluders = hide ? cards.map((p) => ({ id: p.id, scrollParentId: null, rect: p.rect, borderRadius: 8, zOrder: 1, alwaysFront: false })) : [];
    return { ...createSnapshot({ platforms: [ground, ...cards], occluders }), scrollY: 0 };
  };

  describe('边栏一下打开、关上', () => {
    const wide: Sized = { a: [20, 300, 400, 160], b: [440, 300, 400, 160], c: [860, 300, 400, 160], d: [20, 560, 400, 160], e: [440, 560, 400, 160], f: [860, 560, 400, 160] };
    const narrow: Sized = { side: [0, 60, 240, 740], a: [260, 300, 320, 160], b: [600, 300, 320, 160], c: [940, 300, 320, 160], d: [260, 560, 320, 160], e: [600, 560, 320, 160], f: [940, 560, 320, 160] };

    it.each([['站着', standing], ['睡着', asleep]] as const)('脚下那张往旁边挪了、变窄了，可还在脚底下（%s）：原地不动，也不吓一跳', (_, start) => {
      const l = start(sized(wide), 'b', 700);
      const { x } = l.getState();
      for (const next of [narrow, wide, narrow]) {
        const seen = watch(l, sized(next), 1);
        expect(seen.every((s) => s.stance === 'grounded' && s.anchorPlatformId === entityId('b') && Math.abs(s.x - x) < 2 && s.y === 300)).toBe(true);
        expect(seen.filter((s) => s.disturbed)).toEqual([]);
      }
    });

    it('正演着把戏的也一样，不打断', () => {
      const l = standing(sized(wide), 'b', 700);
      l.setComposure('busy');
      const seen = watch(l, sized(narrow), 0.5);
      expect(seen.every((s) => Math.abs(s.x - 700) < 2 && !s.disturbed && s.anchorPlatformId === entityId('b'))).toBe(true);
    });

    it('主栏整个往旁边让，页头上的按钮不动：跟着脚下那张走，不当成只有它走了', () => {
      const head: Sized = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`h${String(i)}`, [300 + i * 110, 20, 90, 30] as const]));
      const main = (dx: number): Sized => ({ m1: [40 + dx, 240, 700, 160], m2: [40 + dx, 460, 700, 120], m3: [40 + dx, 640, 700, 100] });
      const l = standing(sized({ ...head, ...main(0) }), 'm1', 100);
      const seen = watch(l, sized({ ...head, side: [0, 80, 220, 720], ...main(240) }), 1);
      expect(seen.every((s) => s.stance === 'grounded' && s.anchorPlatformId === entityId('m1') && Math.abs(s.x - 340) < 15)).toBe(true);
      expect(seen.filter((s) => s.disturbed)).toEqual([]);
    });
  });

  it('横幅关掉、整栏往上让，同一栏里钉着一个不动的按钮：照旧跟着走', () => {
    const col = (dy: number): Sized => ({ c0: [200, 180 + dy, 800, 100], c1: [200, 410 + dy, 800, 100], c2: [200, 640 + dy, 800, 100], pin: [420, 460, 90, 28] });
    const l = standing(sized({ bar: [200, 60, 800, 100], ...col(90), pin: [420, 460, 90, 28] }), 'c1', 800);
    const seen = watch(l, sized({ ...col(0), pin: [420, 460, 90, 28] }), 1);
    expect(seen.every((s) => s.stance === 'grounded' && s.anchorPlatformId === entityId('c1') && s.y === 410)).toBe(true);
    expect(seen.filter((s) => s.disturbed)).toEqual([]);
  });

  it.each([['站着', standing], ['睡着', asleep]] as const)('整页往上让一截，它自己那栏里头的一条正好到了原来的高度（%s）：跟着整栏走，不留下来半截插在栏里', (_, start) => {
    const at = (dy: number): Sized => ({ col: [100, 260 + dy, 500, 460], r1: [114, 320 + dy, 472, 84], r2: [114, 418 + dy, 472, 84], col2: [660, 260 + dy, 500, 460] });
    const l = start(sized({ bar: [0, 40, 1280, 60], ...at(0) }), 'col', 300);
    expect(watch(l, sized(at(-60)), 0.5).at(-1)).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('col'), y: 200 });
  });

  it('脚下那条删掉了，下一条正好顶上来：站着不动，也不吓一跳', () => {
    const rowsAt: Sized = { t1: [200, 140, 800, 40], t2: [200, 300, 800, 40], t3: [200, 460, 800, 40], t4: [200, 620, 800, 40] };
    const l = standing(sized(rowsAt), 't2', 700);
    const seen = watch(l, sized({ t1: [200, 140, 800, 40], t3: [200, 300, 800, 40], t4: [200, 460, 800, 40] }), 1);
    expect(seen.every((s) => s.stance === 'grounded' && s.anchorPlatformId === entityId('t3') && Math.abs(s.x - 700) < 2 && s.y === 300)).toBe(true);
    expect(seen.filter((s) => s.disturbed)).toEqual([]);
  });

  it('访客放它上去才站得住的框，自己挑地方那边只量了里头的字：放上去就站住，框没动就不当成它走了', () => {
    const news = platform('news', { x: 490, y: 570, width: 300, height: 68 });
    const ink = platform('cmd', { x: 553, y: 346, width: 173, height: 20 }, { semantic: 'code', walkableSegments: [] });
    const box = platform('cmd', { x: 320, y: 321, width: 640, height: 69 }, { semantic: 'code' });
    const snap: PageSnapshot = { ...createSnapshot({ platforms: [ground, news, ink], ledges: [box] }), scrollY: 0 };
    const vp = viewportFor(snap);
    const l = standing(snap, 'news', 640);
    l.beginDrag(412, 280);
    for (let i = 0; i < 40; i++) {
      l.moveDrag(412, 280, 0, 0);
      l.step(1 / 60, snap, [], vp);
    }
    l.releaseDrag(0, 0);
    const seen = watch(l, snap, 1.5);
    expect(seen.at(-1)).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('cmd'), y: 321 });
    expect(seen.filter((s) => s.disturbed)).toEqual([]);
  });

  describe('没站着的时候卡片换了位置', () => {
    const six: Sized = { a: [100, 200, 260, 120], b: [500, 200, 260, 120], c: [900, 200, 260, 120], d: [100, 500, 260, 120], e: [500, 500, 260, 120], f: [900, 500, 260, 120] };
    const swapped: Sized = { ...six, b: [900, 500, 260, 120], f: [500, 200, 260, 120] };
    const gone: Sized = { ...six, b: [900, 640, 260, 120] };
    const dy = (from: number, seen: readonly LocomotionSnapshot[]): number => Math.max(...seen.map((s, i) => Math.abs(s.y - (seen[i - 1]?.y ?? from))));

    it('挂在卡片下面：原地换上一张一样的就接着挂；卡片自己走了就抓空了掉下去，不跟着它一帧挪过去', () => {
      const hanging = (): MotionLocomotion => {
        const l = standing(sized(six), 'b', 520);
        expect(l.hangUnder(entityId('b'), 540)).toBe(true);
        watch(l, sized(six), 5);
        expect(l.getState().stance).toBe('climbing');
        return l;
      };
      const l = hanging();
      const { x, y } = l.getState();
      expect(watch(l, sized(swapped), 1).every((s) => s.stance === 'climbing' && Math.abs(s.x - x) < 1 && Math.abs(s.y - y) < 1)).toBe(true);

      const k = hanging();
      const seen = watch(k, sized(gone), 0.3);
      expect(seen.map((s) => s.disturbed).filter(Boolean)).toEqual(['groundGone']);
      expect(hop(x, seen)).toBeLessThan(10);
      expect(dy(y, seen)).toBeLessThan(20);
    });

    it('挂着的时候边栏一下打开，头顶上还是那张卡片、下沿一样高：接着挂在原处', () => {
      const wide: Sized = { a: [20, 260, 400, 100], b: [440, 260, 400, 100], c: [860, 260, 400, 100], low: [20, 640, 1240, 100] };
      const narrow: Sized = { side: [0, 60, 240, 740], a: [260, 260, 320, 100], b: [600, 260, 320, 100], c: [940, 260, 320, 100], low: [260, 640, 1000, 100] };
      const l = standing(sized(wide), 'b', 760);
      expect(l.hangUnder(entityId('b'), 720)).toBe(true);
      watch(l, sized(wide), 5);
      const { x, y, stance } = l.getState();
      expect(stance).toBe('climbing');
      for (const next of [narrow, wide]) {
        const seen = watch(l, sized(next), 1);
        expect(seen.every((s) => s.stance === 'climbing' && Math.abs(s.x - x) < 1 && Math.abs(s.y - y) < 1)).toBe(true);
        expect(seen.filter((s) => s.disturbed)).toEqual([]);
      }
    });

    it('甩出去了正探头，对着的那张忽然去了别处：在原处缩回去，换个地方再探，不带着脑袋沿窗口边滑过去', () => {
      const l = standing(sized(six), 'c', 1030);
      const snap = sized(six);
      const vp = viewportFor(snap);
      l.beginDrag(1030, 170);
      l.step(1 / 60, snap, [], vp);
      l.releaseDrag(2600, -200);
      expect(runUntil(l, snap, vp, (s) => s.flung === 'peeking', { maxSec: 12 }).ok).toBe(true);
      watch(l, snap, 0.5);
      const { y } = l.getState();
      const other = y > 350 ? 200 : 500;
      const moved = sized(Object.fromEntries(Object.entries(six).map(([id, [x, top, w, h]]) => [id, [x, x === 900 ? (top === y ? other : 680) : top, w, h] as const])));
      const seen = watch(l, moved, 12);
      const out = seen.findIndex((s) => s.flung === 'out');
      expect(out).toBeGreaterThan(3);
      expect(seen.slice(0, out).every((s) => s.y === y)).toBe(true);
      expect(seen.at(-1)?.stance).toBe('grounded');
    });

    it('爬着卡片的侧边：那条侧边挪开了，就抓空了掉下去', () => {
      const tall = (x: number): Sized => ({ low: [60, 600, 1100, 60], b: [x, 200, 260, 400], far: [980, 300, 200, 100] });
      const l = standing(sized(tall(500)), 'low', 430);
      expect(l.navigateToPlatform(entityId('b'), { x: 600, preferClimb: true })).toBe(true);
      const vp = viewportFor(sized(tall(500)));
      expect(runUntil(l, sized(tall(500)), vp, (s) => s.stance === 'climbing' && s.y < 480, { maxSec: 12 }).ok).toBe(true);
      const { x, y } = l.getState();
      const seen = watch(l, sized(tall(700)), 0.3);
      expect(seen.map((s) => s.disturbed).filter(Boolean)).toEqual(['groundGone']);
      expect(hop(x, seen)).toBeLessThan(10);
      expect(dy(y, seen)).toBeLessThan(20);
    });

    it('正往那张上面跳：落点上换了一张就落在那张上，不跟着原来那张一帧挪下去', () => {
      const l = standing(sized(six), 'e', 600);
      l.navigateToPlatform(entityId('b'), { x: 600 });
      expect(runUntil(l, sized(six), viewportFor(sized(six)), (s) => s.stance === 'airborne' && s.y < 480, { maxSec: 8 }).ok).toBe(true);
      const { y } = l.getState();
      const seen = watch(l, sized(swapped), 1.2);
      expect(dy(y, seen)).toBeLessThan(35);
      expect(seen.find((s) => s.stance === 'grounded')).toMatchObject({ anchorPlatformId: entityId('f'), y: 200 });
    });

    it('躲在卡片后面探头：换上来的那张也挡得住就接着躲在那张后面；卡片自己走了就露了馅，往下掉', () => {
      const hiding = (): MotionLocomotion => {
        const l = createMotionLocomotion({ heightPx: 72, random: seededRandom(3), paintBox: { above: 1, halfWidth: 0.56 }, peekOver: { sink: 13 / 32, show: 15 / 32 }, params: { climbViewportWalls: false } });
        const snap = sized(six, true);
        const vp = viewportFor(snap);
        l.spawn(snap, [], vp);
        runUntil(l, snap, vp, (s) => s.stance === 'grounded' && !s.inTransit, { maxSec: 5 });
        l.navigateToPlatform(entityId('b'), { x: 600 });
        expect(runUntil(l, snap, vp, (s) => s.stance === 'grounded' && !s.inTransit && s.anchorPlatformId === entityId('b'), { maxSec: 12 }).ok).toBe(true);
        expect(l.enterPeek(entityId('b'))).toBe(true);
        watch(l, snap, 3);
        expect(l.getState().peekOccluderId).toBe(entityId('b'));
        return l;
      };
      const l = hiding();
      const { x, y } = l.getState();
      const kept = watch(l, sized(swapped, true), 1);
      expect(kept.every((s) => s.peekOccluderId === entityId('f') && Math.abs(s.x - x) < 1 && Math.abs(s.y - y) < 1)).toBe(true);

      const k = hiding();
      const seen = watch(k, sized(gone, true), 0.3);
      expect(seen.map((s) => s.disturbed).filter(Boolean)).toEqual(['groundGone']);
      expect(seen.at(-1)?.peekOccluderId).toBe(null);
      expect(hop(x, seen)).toBeLessThan(10);
      expect(dy(y, seen)).toBeLessThan(20);
    });
  });
});
