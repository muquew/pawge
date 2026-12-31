import type { EntityId, PageSnapshot, Rect2D } from '@pawge/contracts';
import { createSnapshot, entityId, platform, seededRandom } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { Bed, carryX } from '../src/bed.js';
import { createMotionLocomotion, type MotionLocomotion } from '../src/index.js';
import { peer, runUntil, viewportFor } from './helpers.js';

type Over = Parameters<typeof platform>[2];
const id = (s: string): EntityId => entityId(s);
const VIEW: Rect2D = { x: 0, y: 0, width: 1280, height: 800 };
const ground = platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false, isFixed: true });
const header = { id: id('header'), scrollParentId: null, rect: { x: 0, y: 0, width: 1280, height: 56 }, borderRadius: 0, zOrder: 10, alwaysFront: true };

/** 一列卡片，按文档坐标记，滚到 scrollY 时的快照；离可见区半屏以外的感知不报 */
function pageAt(scrollY: number, cards: Readonly<Record<string, readonly [number, number, number]>>, over: Over = {}): PageSnapshot {
  const platforms = Object.entries(cards)
    .map(([k, [x, y, width]]) => platform(k, { x, y: y - scrollY, width, height: 120 }, over))
    .filter((p) => p.rect.y < 1200 && p.rect.y + 120 > -400);
  return createSnapshot({ platforms: [ground, ...platforms], walls: [], scrollY });
}

describe('carryX：脚下的台面挪了、变了宽窄', () => {
  const now = (x: number, width: number, over: Over = {}): ReturnType<typeof platform> => platform('c', { x, y: 300, width, height: 100 }, over);
  const was = (x: number, width: number, left = 0): { x: number; width: number; left: number } => ({ x, width, left });
  it('整块平移：跟着平移', () => {
    expect(carryX(500, was(400, 300), now(340, 300), null, 20)).toBe(440);
  });
  it('只有一头在动：跟着没动的那一头，站在原处', () => {
    expect(carryX(500, was(400, 300), now(400, 200), null, 20)).toBe(500);
    expect(carryX(600, was(400, 300), now(500, 200), null, 20)).toBe(600);
  });
  it('变窄到脚下那截没了：收进台面里，不踩空', () => {
    expect(carryX(680, was(400, 300), now(400, 200), null, 20)).toBe(580);
    expect(carryX(680, was(400, 300), now(400, 10), null, 20)).toBe(405);
  });

  describe('在内层滚动区里', () => {
    const page = (scrollLeft: number, clip = { x: 300, y: 0, width: 400, height: 600 }): PageSnapshot => createSnapshot({ platforms: [], scrollContainers: [{ id: id('m'), parentId: null, clipRect: clip, scrollLeft, scrollTop: 0 }] });
    const inside = { scrollParentId: id('m') };
    it('横着滚：让框切掉的那一头停在框边上，不算数，跟着另一头；两头都切掉了，按滚过的距离走', () => {
      expect(carryX(500, was(300, 300), now(300, 260, inside), page(40), 20)).toBe(460);
      expect(carryX(500, was(300, 400), now(300, 400, inside), page(40), 20)).toBe(460);
      expect(carryX(500, was(340, 360, 40), now(380, 320, inside), page(0), 20)).toBe(540);
    });
    it('横着滚出框外的留在框外，不拉回来', () => {
      expect(carryX(330, was(300, 300), now(300, 200, inside), page(100), 20)).toBe(230);
      expect(carryX(230, was(300, 200, 100), now(300, 100, inside), page(200), 20)).toBe(130);
    });
    it('没滚，是卡片自己贴着框边变窄了（窗口拉窄、右边展开了一栏）：站在原处，脚下没了就收进来', () => {
      const narrow = page(0, { x: 300, y: 0, width: 250, height: 600 });
      expect(carryX(500, was(300, 300), now(300, 220, inside), narrow, 20)).toBe(500);
      expect(carryX(650, was(300, 400), now(300, 250, inside), narrow, 20)).toBe(530);
    });
  });
});
describe('Bed：睡着的身子跟着床走', () => {
  const cards = { a: [400, 300, 400], b: [400, 900, 400] } as const;
  const make = (page: PageSnapshot, on = 'a'): Bed => new Bed(page, id(on), 600, page.platforms.find((p) => p.id === id(on))?.rect.y ?? 0);

  it('滚走、滚出感知的范围、再滚回来：始终在卡片上的同一点', () => {
    const bed = make(pageAt(0, cards));
    for (const y of [40, 300, 900, 2400]) {
      bed.follow(pageAt(y, cards), 1 / 60, VIEW, 36);
      expect(bed.y).toBeCloseTo(300 - y, 6);
      expect(bed.gone).toBe(false);
    }
    // 在画外待多久都算数
    for (let i = 0; i < 600; i++) bed.follow(pageAt(2400, cards), 1 / 10, VIEW, 36);
    expect(bed.gone).toBe(false);
    bed.follow(pageAt(100, cards), 1 / 60, VIEW, 36);
    expect([bed.id, bed.x, bed.y]).toEqual([id('a'), 600, 200]);
  });

  it('原地换了节点：认得还是那张床；挪到别处的不认', () => {
    const bed = make(pageAt(0, cards));
    bed.follow(pageAt(0, { again: [400, 300, 400], b: [400, 900, 400] }), 1 / 60, VIEW, 36);
    expect(bed.id).toBe(id('again'));
    for (let i = 0; i < 12; i++) bed.follow(pageAt(0, { other: [400, 380, 400] }), 1 / 60, VIEW, 36);
    expect(bed.gone).toBe(false);
    for (let i = 0; i < 20; i++) bed.follow(pageAt(0, { other: [400, 380, 400] }), 1 / 60, VIEW, 36);
    expect(bed.gone).toBe(true);
  });

  it('上面插进一段内容、卡片变窄：跟着卡片，人还在卡片里', () => {
    const bed = make(pageAt(0, cards));
    bed.follow(pageAt(0, { a: [400, 450, 170] }), 1 / 60, VIEW, 36);
    expect(bed.y).toBe(450);
    expect(bed.x).toBe(534);
  });

  it('睡在内层滚动区里：顶边滚出框以后按滚过的距离记着，身子只在框里画', () => {
    const inner = (top: number): PageSnapshot => {
      const clip = { x: 200, y: 100, width: 700, height: 600 };
      const y = 300 - top;
      const shown = { x: 300, y: Math.max(clip.y, y), width: 400, height: Math.max(0, y + 120 - Math.max(clip.y, y)) };
      const p = platform('a', shown, { scrollParentId: id('m'), ...(shown.y > y ? { walkableSegments: [] } : {}) });
      return createSnapshot({ platforms: shown.height > 0 ? [ground, p] : [ground], walls: [], scrollContainers: [{ id: id('m'), parentId: null, clipRect: clip, scrollLeft: 0, scrollTop: top }] });
    };
    const bed = new Bed(inner(0), id('a'), 500, 300);
    expect(bed.window(inner(0), 72, 40)).toEqual({ x: 200, y: 100, width: 700, height: 600 });
    for (const top of [100, 190, 280, 500]) {
      bed.follow(inner(top), 1 / 60, VIEW, 36);
      expect(bed.y).toBeCloseTo(300 - top, 6);
    }
    expect(bed.gone).toBe(false);
    for (const top of [280, 190, 100]) bed.follow(inner(top), 1 / 60, VIEW, 36);
    expect([bed.y, bed.id]).toEqual([200, id('a')]);
  });

  it('睡在内层滚动区里：卡片滚到贴着区的上边、量不到了，不错认成睡在装着它的那个区上', () => {
    const pane = platform('m', { x: 200, y: 100, width: 700, height: 600 });
    const inner = (top: number, shown = true): PageSnapshot => createSnapshot({
      platforms: [ground, pane, ...(shown ? [platform('a', { x: 300, y: 300 - top, width: 400, height: 120 }, { scrollParentId: id('m') })] : [])],
      walls: [], scrollContainers: [{ id: id('m'), parentId: null, clipRect: pane.rect, scrollLeft: 0, scrollTop: top }],
    });
    const bed = new Bed(inner(0), id('a'), 500, 300);
    bed.follow(inner(197, false), 1 / 60, VIEW, 36);
    expect([bed.id, bed.y]).toEqual([id('a'), 103]);
    bed.follow(inner(0), 1 / 60, VIEW, 36);
    expect([bed.id, bed.y]).toEqual([id('a'), 300]);
  });
});

function loco(extra: Partial<Parameters<typeof createMotionLocomotion>[0]> = {}): MotionLocomotion {
  return createMotionLocomotion({ heightPx: 72, random: seededRandom(3), params: { climbViewportWalls: false }, ...extra });
}

/** 让它落在那张卡片上站稳 */
function standOn(l: MotionLocomotion, snap: PageSnapshot, on: string): void {
  const only = { ...snap, platforms: snap.platforms.filter((p) => p.id === id(on)) };
  l.spawn(only, [], viewportFor(snap));
  const r = runUntil(l, only, viewportFor(snap), (s) => s.stance === 'grounded' && !s.inTransit, { maxSec: 8 });
  expect(r.state.anchorPlatformId).toBe(id(on));
}

function sleepOn(l: MotionLocomotion, snap: PageSnapshot, on: string): void {
  standOn(l, snap, on);
  l.setComposure('asleep');
  expect(runUntil(l, snap, viewportFor(snap), (s) => s.lying === true, { maxSec: 6 }).ok).toBe(true);
}

describe('MotionLocomotion：睡着（setComposure asleep）', () => {
  const cards = { a: [400, 300, 400], b: [400, 620, 400], c: [400, 1100, 400] } as const;

  it('滚得只剩一截、滚出画面、停多久：一步不挪，也不从屏幕边跳回来', () => {
    const l = loco();
    sleepOn(l, pageAt(0, cards), 'a');
    const x = l.getState().x;
    for (const y of [120, 280, 700]) {
      const r = runUntil(l, pageAt(y, cards), viewportFor(pageAt(y, cards)), (s) => s.stance !== 'grounded' || s.anchorPlatformId !== id('a') || Math.abs(s.x - x) > 0.01, { maxSec: 6 });
      expect(r.ok).toBe(false);
      expect(r.state.y).toBeCloseTo(300 - y, 3);
      expect(r.state.lying).toBe(true);
    }
    expect(l.getState().offscreenDurationSec).toBeGreaterThan(5);
  });

  it('同伴站到身上来：不被挤开；醒了才让', () => {
    const snap = pageAt(0, cards);
    const l = loco();
    sleepOn(l, snap, 'a');
    const at = l.getState();
    const by = peer('p2', { ...at, x: at.x + 8 });
    expect(runUntil(l, snap, viewportFor(snap), (s) => Math.abs(s.x - at.x) > 0.01, { maxSec: 6, peers: [by] }).ok).toBe(false);
    l.setComposure('free');
    expect(runUntil(l, snap, viewportFor(snap), (s) => Math.abs(s.x - at.x) > 4, { maxSec: 6, peers: [by] }).ok).toBe(true);
  });

  it('床没了：起来往下掉，并说明是床没了', () => {
    const l = loco();
    sleepOn(l, pageAt(0, cards), 'a');
    const without = pageAt(0, { b: cards.b, c: cards.c });
    const r = runUntil(l, without, viewportFor(without), (s) => s.disturbed === 'groundGone', { maxSec: 2 });
    expect(r.ok).toBe(true);
    expect(r.state.lying).toBe(false);
    expect(runUntil(l, without, viewportFor(without), (s) => s.anchorPlatformId === id('b'), { maxSec: 3 }).ok).toBe(true);
  });

  it('身下冒出了字：说一声挡着了，自己不挪', () => {
    const l = loco();
    const snap = pageAt(0, cards);
    sleepOn(l, snap, 'a');
    const { x } = l.getState();
    const words = { ...snap, platforms: [...snap.platforms], bareText: [{ x: x - 60, y: 250, width: 120, height: 24 }] };
    const r = runUntil(l, words, viewportFor(words), (s) => s.disturbed === 'inTheWay', { maxSec: 4 });
    expect(r.ok).toBe(true);
    expect(r.state.x).toBeCloseTo(x, 3);
    expect(r.state.lying).toBe(true);
  });

  it('躺着被滚走：影子还贴着床面，踩下去的卡片还带着它沉，问哪儿能站答的是这一刻的页面', () => {
    const l = loco();
    sleepOn(l, pageAt(0, cards), 'a');
    const now = pageAt(120, cards);
    const s = l.step(1 / 60, { ...now, platforms: now.platforms.map((p) => (p.id === id('a') ? { ...p, effectOffset: { dx: 0, dy: 10, rotRad: 0 } } : p)) }, [], viewportFor(now));
    expect(s).toMatchObject({ groundDistancePx: 0, lying: true });
    expect(s.y).toBeCloseTo(190, 3);
    expect(l.clearGround()?.platforms.find((p) => p.id === id('b'))?.rect.y).toBe(500);
  });

  it('床在内层滚动区的上沿滑出去一点、身子还露着：算看得见，醒来就在原处；全滑出去了才算不在画面里', () => {
    const at = (top: number): PageSnapshot => {
      const clip = { x: 200, y: 294, width: 700, height: 500 };
      const blocks = { a: [300, 300, 400], b: [300, 560, 400] } as const;
      return {
        ...createSnapshot({
          platforms: [ground, ...Object.entries(blocks).map(([k, [x, y, width]]) => {
            const shown = Math.max(clip.y, y - top);
            return platform(k, { x, y: shown, width, height: y - top + 120 - shown }, { scrollParentId: id('m') });
          })],
          walls: [],
          scrollContainers: [{ id: id('m'), parentId: null, clipRect: clip, scrollLeft: 0, scrollTop: top }],
        }),
      };
    };
    for (const [top, seen] of [[12, true], [100, false]] as const) {
      const l = loco();
      sleepOn(l, at(0), 'a');
      const r = runUntil(l, at(top), viewportFor(at(top)), (s) => s.offscreenDurationSec > 0.5, { maxSec: 1 });
      expect(r.ok, `滚了 ${String(top)}px`).toBe(!seen);
      l.setComposure('free');
      const woke = l.step(1 / 60, at(top), [], viewportFor(at(top)));
      if (seen) expect(Math.abs(woke.y - r.state.y)).toBeLessThan(12);
      else expect(woke.offscreenDurationSec).toBeGreaterThan(0.5);
    }
  });

  it('床滑到了吸顶页头、底部条后面：接着睡，不算床没了', () => {
    const bar = { ...header, id: id('bar'), rect: { x: 0, y: 740, width: 1280, height: 60 } };
    for (const y of [300 - 30, 300 - 770]) {
      const l = loco();
      sleepOn(l, pageAt(0, cards), 'a');
      const { b, c } = cards;
      // 被盖住的顶边感知量不准，那张卡片会从快照里消失
      const behind = { ...pageAt(y, { b, c }), occluders: [header, bar] };
      expect(runUntil(l, behind, viewportFor(behind), (s) => s.lying !== true || s.disturbed !== null, { maxSec: 6 }).ok).toBe(false);
    }
  });

  it('两只睡在一块台面上，台面变窄又变回来：不叠成一堆，各回各处', () => {
    const [left, right] = [loco(), loco()];
    const wide = pageAt(0, { a: [200, 300, 800] });
    const vp = viewportFor(wide);
    for (const [l, x] of [[left, 820], [right, 940]] as const) {
      standOn(l, wide, 'a');
      l.moveToPoint(x);
      runUntil(l, wide, vp, (s) => !s.inTransit, { maxSec: 12 });
      l.setComposure('asleep');
    }
    const both = (snap: PageSnapshot, sec: number): readonly [number, number] => {
      for (let i = 0; i < sec * 60; i++) {
        const [a, b] = [left.getState(), right.getState()];
        left.step(1 / 60, snap, [{ ...peer('r', b), stance: 'sleeping' }], vp);
        right.step(1 / 60, snap, [{ ...peer('l', a), stance: 'sleeping' }], vp);
      }
      return [left.getState().x, right.getState().x];
    };
    const at = both(wide, 3);
    expect(at[1] - at[0]).toBeGreaterThan(60);
    const squeezed = both(pageAt(0, { a: [200, 300, 420] }), 2);
    expect(squeezed[1]).toBeLessThan(620);
    expect(squeezed[1] - squeezed[0]).toBeGreaterThan(40);
    const back = both(wide, 2);
    expect(back[0]).toBeCloseTo(at[0], 1);
    expect(back[1]).toBeCloseTo(at[1], 1);
  });

  it('叫它去别处：从躺的地方起来走过去', () => {
    const snap = pageAt(0, cards);
    const l = loco();
    sleepOn(l, snap, 'a');
    l.setComposure('free');
    l.navigateToPlatform(id('b'));
    expect(runUntil(l, snap, viewportFor(snap), (s) => s.anchorPlatformId === id('b') && s.stance === 'grounded' && !s.inTransit, { maxSec: 8 }).ok).toBe(true);
  });
});

describe('MotionLocomotion：站着的跟着脚下的台面', () => {
  it('窗口拉窄、台面变窄：还站在上面，不掉下去', () => {
    const l = loco();
    const wide = pageAt(0, { a: [400, 300, 400], b: [400, 620, 400] });
    standOn(l, wide, 'a');
    const narrow = pageAt(0, { a: [200, 300, 200], b: [200, 620, 200] });
    const r = runUntil(l, narrow, viewportFor(narrow), (s) => s.anchorPlatformId !== id('a'), { maxSec: 3 });
    expect(r.ok).toBe(false);
    expect(r.state.x).toBeGreaterThan(200);
    expect(r.state.x).toBeLessThan(400);
  });

  it('台面一时没量出能站的那截（正在重排）：等一下；一直没有才掉下去', () => {
    const l = loco();
    const snap = pageAt(0, { a: [400, 300, 400] });
    standOn(l, snap, 'a');
    const blank = pageAt(0, { a: [400, 300, 400] }, { walkableSegments: [], scrollParentId: null });
    expect(runUntil(l, blank, viewportFor(snap), (s) => s.stance !== 'grounded', { maxSec: 0.3 }).ok).toBe(false);
    expect(runUntil(l, blank, viewportFor(snap), (s) => s.stance !== 'grounded', { maxSec: 0.5 }).ok).toBe(true);
  });

  it('正演着把戏（busy）：头伸进页头底下也不被搬走；演完了再挪', () => {
    const l = loco();
    const at = (y: number): PageSnapshot => ({ ...pageAt(y, { a: [400, 300, 400], b: [400, 620, 400] }), occluders: [header] });
    standOn(l, at(0), 'a');
    l.setComposure('busy');
    const x = l.getState().x;
    expect(runUntil(l, at(225), viewportFor(at(225)), (s) => Math.abs(s.x - x) > 1 || s.stance !== 'grounded', { maxSec: 4 }).ok).toBe(false);
    l.setComposure('free');
    expect(runUntil(l, at(225), viewportFor(at(225)), (s) => s.anchorPlatformId === id('b') && s.stance === 'grounded', { maxSec: 6 }).ok).toBe(true);
  });

  it('滚到页头底下只露一截脚：走着挪出来，不半路松手掉过大半个屏幕', () => {
    // 右边那一截的正下方，要到屏幕底部才有东西接
    const cards = { a: [500, 300, 500], b: [260, 560, 600], c: [380, 820, 560], d: [500, 1080, 500] } as const;
    const l = loco();
    const at = (y: number): PageSnapshot => ({ ...pageAt(y, cards), occluders: [header] });
    standOn(l, at(0), 'a');
    l.moveToPoint(988);
    runUntil(l, at(0), viewportFor(at(0)), (s) => !s.inTransit, { maxSec: 6 });
    let top = Infinity;
    const r = runUntil(l, at(239), viewportFor(at(239)), (s) => {
      if (s.stance === 'airborne') top = Math.min(top, s.y);
      return s.stance === 'grounded' && s.anchorPlatformId !== id('a');
    }, { maxSec: 10 });
    expect(r.ok).toBe(true);
    expect(r.state.y - top).toBeLessThan(800 * 0.5);
  });
});

describe('MotionLocomotion：站的台面滚走了', () => {
  /** 逐帧滚过去，再停着看：y(sec) 是滚动位置 */
  function watch(l: MotionLocomotion, at: (top: number) => PageSnapshot, from: number, to: number, sec: number): ReturnType<MotionLocomotion['step']>[] {
    const out: ReturnType<MotionLocomotion['step']>[] = [];
    for (let i = 1; i <= sec * 60; i++) {
      const snap = at(from + (to - from) * Math.min(1, i / 24));
      out.push(l.step(1 / 60, snap, [], viewportFor(snap)));
    }
    return out;
  }
  /** 从最高处一路掉下来多远（窗口顶边以上的不算） */
  function longestDrop(frames: ReadonlyArray<{ readonly y: number; readonly stance: string }>): number {
    let top = Infinity;
    let most = 0;
    for (const f of frames) {
      if (f.stance !== 'airborne') top = Infinity;
      else top = Math.min(top, Math.max(0, f.y));
      if (f.stance === 'airborne') most = Math.max(most, f.y - top);
    }
    return most;
  }

  const clip = { x: 200, y: 60, width: 880, height: 740 };
  /** 应用外壳：页面不滚，中间那一块自己滚。滚出框的部分感知报的是框的边 */
  const shell = (top: number): PageSnapshot =>
    createSnapshot({
      platforms: [ground, ...Array.from({ length: 12 }, (_, i) => i).flatMap((i) => {
        const y = 140 + i * 240 - top;
        const a = Math.max(clip.y, y);
        const b = Math.min(clip.y + clip.height, y + 120);
        return b > a ? [platform(`m${String(i)}`, { x: 300, y: a, width: 600, height: b - a }, { scrollParentId: id('m'), ...(a > y ? { walkableSegments: [] } : {}) })] : [];
      })],
      walls: [],
      scrollY: 0,
      scrollContainers: [{ id: id('m'), parentId: null, clipRect: clip, scrollLeft: 0, scrollTop: top }],
    });

  it.each([['往下滚', 1], ['往回滚', -1]] as const)('内层滚动区%s：跟着台面滑出去，不停在框边上、不吓一跳，再从滚走的那头回来', (_, way) => {
    const l = loco();
    const from = 1000;
    standOn(l, shell(from), way === 1 ? 'm5' : 'm6');
    const { y } = l.getState();
    const frames = watch(l, shell, from, from + way * 700, 5);
    expect(frames.filter((f) => f.disturbed !== null)).toEqual([]);
    // 滚动的那几帧：脚一直踩在台面上那一点
    for (const [i, f] of frames.slice(0, 24).entries()) expect(f.y).toBeCloseTo(y - (way * 700 * (i + 1)) / 24, 0);
    // 出了框就不画出来
    const out = frames[23]?.bodyClip;
    expect(out && (frames[23]?.y ?? 0) - 72 < out.y + out.height && (frames[23]?.y ?? 0) > out.y).toBe(false);
    const back = frames.findIndex((f, i) => i > 24 && f.stance === 'airborne' && f.y > 0 && f.y < 800);
    expect(back).toBeGreaterThan(24);
    if (way === 1) expect(frames[back]?.y ?? 0).toBeLessThan(120);
    else expect(frames[back]?.y ?? 0).toBeGreaterThan(680);
    expect(frames.at(-1)).toMatchObject({ stance: 'grounded', offscreenDurationSec: 0 });
    expect(longestDrop(frames)).toBeLessThan(800 * 0.62);
  });

  it('内层滚动区滚走又滚回来：还站在原来的地方', () => {
    const l = loco();
    standOn(l, shell(1000), 'm5');
    const { x, y } = l.getState();
    watch(l, shell, 1000, 1700, 0.45);
    const frames = watch(l, shell, 1700, 1000, 1);
    expect(frames.at(-1)).toMatchObject({ stance: 'grounded', anchorPlatformId: id('m5') });
    expect(frames.at(-1)?.x).toBeCloseTo(x, 0);
    expect(frames.at(-1)?.y).toBeCloseTo(y, 0);
  });

  it('滚到页头底下只露两条腿、近处没有可去的：往上一蹦藏到页头后面，再回来；不从页头底下一路掉到窗口底边', () => {
    const l = loco();
    const at = (y: number): PageSnapshot => ({ ...pageAt(y, { a: [400, 300, 400], b: [400, 980, 400] }), occluders: [header] });
    standOn(l, at(0), 'a');
    const frames = watch(l, at, 0, 222, 6);
    const left = frames.findIndex((f) => f.stance === 'airborne');
    expect(left).toBeGreaterThan(24);
    expect(frames[left + 1]?.vy ?? 0).toBeLessThan(0);
    const hidden = frames.findIndex((f, i) => i > left && f.y <= 56);
    expect(hidden).toBeGreaterThan(left);
    expect(longestDrop(frames.slice(0, hidden))).toBe(0);
    expect(frames.filter((f) => f.disturbed !== null)).toEqual([]);
  });

  it.each([200, 210, 230])('横着拿的手机，页面往上滚了 %s px、头顶出了画：落在下面那张卡片上，不从它前面穿过去踩一下窗口底边再跳回来', (by) => {
    const l = loco();
    const at = (top: number): PageSnapshot =>
      createSnapshot({
        width: 740,
        height: 360,
        platforms: [platform('ground', { x: 0, y: 360, width: 740, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false, walkableSegments: [[496, 740]] }), platform('a', { x: 16, y: 261 - top, width: 708, height: 130 }), platform('b', { x: 16, y: 511 - top, width: 708, height: 67 })],
        walls: [],
      });
    standOn(l, at(0), 'a');
    const { x } = l.getState();
    const frames = watch(l, at, 0, by, 4);
    expect(frames.slice(30).some((f) => f.y > 511 - by + 1)).toBe(false);
    expect(frames.at(-1)).toMatchObject({ stance: 'grounded', anchorPlatformId: id('b') });
    expect(Math.abs((frames.at(-1)?.x ?? 0) - x)).toBeLessThan(80);
  });

  it('正跳到半空，页面滚走了一大截：不从顶上一路掉过整屏', () => {
    const cards = { a: [100, 500, 300], b: [440, 420, 300], c: [440, 2000, 300] } as const;
    const l = loco();
    standOn(l, pageAt(0, cards), 'a');
    runUntil(l, pageAt(0, cards), viewportFor(pageAt(0, cards)), () => true);
    l.navigateToPlatform(id('b'));
    const up = runUntil(l, pageAt(0, cards), viewportFor(pageAt(0, cards)), (s) => s.stance === 'airborne' && s.vy > -300, { maxSec: 8 });
    expect(up.ok).toBe(true);
    const frames = watch(l, (y) => pageAt(y, cards), 0, 700, 4);
    expect(longestDrop(frames)).toBeLessThan(800 * 0.62);
  });
});

describe('MotionLocomotion：倒挂的每一步都连得上', () => {
  it('从卡片中间出发、翻过顶角、绕过底角、再原路回来：没有哪一帧凭空挪开一个身子', () => {
    const snap = createSnapshot({ platforms: [ground, platform('card', { x: 400, y: 300, width: 320, height: 100 })], walls: [] });
    const vp = viewportFor(snap);
    const l = loco();
    standOn(l, snap, 'card');
    expect(l.hangUnder(id('card'), 700)).toBe(true);
    let last = l.getState();
    let biggest = 0;
    const watch = (done: (s: typeof last) => boolean) => (s: typeof last): boolean => {
      biggest = Math.max(biggest, Math.hypot(s.x - last.x, s.y - last.y));
      last = s;
      return done(s);
    };
    expect(runUntil(l, snap, vp, watch((s) => !s.inTransit), { maxSec: 10 }).ok).toBe(true);
    expect(last.y).toBeCloseTo(472, 0);
    l.moveToPoint(560);
    expect(runUntil(l, snap, vp, watch((s) => s.stance === 'grounded' && !s.inTransit), { maxSec: 12 }).ok).toBe(true);
    expect(biggest).toBeLessThan(12);
  });

  it.each([0, 0.05, 0.15, 0.3, 0.8, 1.2, 2, 3.5])('刚开始倒挂 %s 秒就被叫停：从那一刻的位置退回台面，不闪到别处', (after) => {
    for (const how of ['abort', 'asleep'] as const) {
      const snap = createSnapshot({ platforms: [ground, platform('card', { x: 400, y: 300, width: 620, height: 100 })], walls: [] });
      const vp = viewportFor(snap);
      const l = loco();
      standOn(l, snap, 'card');
      l.setComposure('busy');
      expect(l.hangUnder(id('card'), 700)).toBe(true);
      let last = l.getState();
      let biggest = 0;
      const watch = (s: typeof last): boolean => {
        biggest = Math.max(biggest, Math.hypot(s.x - last.x, s.y - last.y));
        last = s;
        return false;
      };
      runUntil(l, snap, vp, watch, { maxSec: after });
      if (how === 'abort') l.abortTransit();
      else l.setComposure('asleep');
      runUntil(l, snap, vp, watch, { maxSec: 8 });
      expect(biggest).toBeLessThan(12);
      expect(last).toMatchObject({ stance: 'grounded', anchorPlatformId: id('card'), lying: how === 'asleep' });
    }
  });
});

describe('MotionLocomotion：往屏幕外走', () => {
  it('半路从卡片边上掉下去：不弹回来，接着走出去', () => {
    const snap = pageAt(0, { a: [400, 300, 400], b: [700, 560, 300] });
    const l = loco();
    standOn(l, snap, 'a');
    expect(l.exitThroughEdge('left')).toBe(true);
    const r = runUntil(l, snap, viewportFor(snap), (s) => s.roam !== 'exiting', { maxSec: 6 });
    expect(r.state.roam).toBe('gone');
  });
});

describe('MotionLocomotion：把窗口当桌面的宠物（默认设置）', () => {
  const wall = [
    { x: 0, side: 'left' as const, top: 0, bottom: 800 },
    { x: 1280, side: 'right' as const, top: 0, bottom: 800 },
  ];
  const make = (page: PageSnapshot): { loco: MotionLocomotion; step: (next?: PageSnapshot) => ReturnType<MotionLocomotion['step']> } => {
    const loco = createMotionLocomotion({ heightPx: 72, random: seededRandom(5) });
    let snap = page;
    return {
      loco,
      step: (next) => {
        snap = next ?? snap;
        return loco.step(1 / 60, snap, [], viewportFor(snap));
      },
    };
  };

  /** 从地上走到 x，站定 */
  const standAt = (loco: MotionLocomotion, page: PageSnapshot, x: number): void => {
    const bare = createSnapshot({ platforms: [ground], walls: wall });
    loco.spawn(bare, [], viewportFor(bare));
    loco.moveToPoint(x);
    expect(runUntil(loco, bare, viewportFor(bare), (f) => f.stance === 'grounded' && !f.inTransit).ok).toBe(true);
    loco.step(1 / 60, page, [], viewportFor(page));
  };

  it('爬上只高出地面一点点的台阶：从脚下翻上去，不先沉到地面以下', () => {
    const page = createSnapshot({ platforms: [ground, platform('low', { x: 500, y: 786, width: 300, height: 60 })], walls: wall });
    const { loco, step } = make(page);
    standAt(loco, page, 420);
    expect(loco.navigateToPlatform(id('low'), { preferClimb: true })).toBe(true);
    const way = Array.from({ length: 360 }, () => step());
    expect(way.at(-1)).toMatchObject({ stance: 'grounded', anchorPlatformId: id('low') });
    expect(way.some((f) => f.stance === 'climbing'), '前提：是爬上去的').toBe(true);
    expect(Math.max(...way.map((f) => f.y))).toBeLessThanOrEqual(800.5);
  });

  it('爬着窗口侧边，要去的那块没了：松手下来，不吓一跳；走到墙脚时不折返', () => {
    const cards = createSnapshot({ platforms: [ground, platform('a', { x: 60, y: 300, width: 300, height: 100 }, { climbLeft: false, climbRight: false })], walls: wall });
    const { loco, step } = make(cards);
    standAt(loco, cards, 700);
    expect(loco.navigateToPlatform(id('a'))).toBe(true);
    const xs: number[] = [];
    for (let i = 0; i < 1200 && loco.getState().y > 600; i++) {
      const f = step();
      if (f.stance === 'grounded') xs.push(f.x);
    }
    expect(loco.getState().stance).toBe('climbing');
    expect(xs.slice(1).filter((x, i) => x > (xs[i] ?? 0) + 0.01), '一路朝墙走').toEqual([]);
    const empty = createSnapshot({ platforms: [ground], walls: wall });
    const after = Array.from({ length: 120 }, () => step(empty));
    expect(after.map((f) => f.disturbed).filter(Boolean)).toEqual([]);
    expect(after.at(-1)).toMatchObject({ stance: 'grounded', anchorPlatformId: id('ground') });
  });
});
