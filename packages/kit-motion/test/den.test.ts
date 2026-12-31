import type { EntityId, LocomotionSnapshot, PageSnapshot } from '@pawge/contracts';
import { createSnapshot, entityId, platform, seededRandom } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createMotionLocomotion, type MotionLocomotion } from '../src/index.js';
import { inFrontOf, peekSpot } from '../src/den.js';
import { peer, runUntil, viewportFor } from './helpers.js';

const H = 64;
const CARD = { x: 400, y: 360, width: 400, height: 200 };
const SINK = 13 / 32;
const SHOW = 15 / 32;
const BODY = { tall: H, half: 36, show: H * SHOW };
const ground = platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false });
const id = (s: string): EntityId => entityId(s);
const words = (name: string, x: number, y: number, width: number, height = 20): PageSnapshot['platforms'][number] => platform(name, { x, y, width, height }, { semantic: 'text', framed: false, walkableSegments: [] });

const SHELF = { x: 60, y: 700, width: 240, height: 60 };
const shelf = platform('shelf', SHELF);

/** 一张卡片摆在窗口当中，左下角一块台面给它起步，别的由 more 给 */
function page(more: ReadonlyArray<PageSnapshot['platforms'][number]> = [], card = CARD, o: Partial<PageSnapshot['occluders'][number]> = {}): PageSnapshot {
  const occ = { id: id('card'), scrollParentId: null, rect: card, borderRadius: 8, zOrder: 0, alwaysFront: false, ...o };
  return createSnapshot({ platforms: [ground, shelf, platform('card', card), ...more], occluders: [occ] });
}

function make(): MotionLocomotion {
  return createMotionLocomotion({ heightPx: H, paintBox: { above: 1, halfWidth: 0.56 }, peekOver: { sink: SINK, show: SHOW }, random: seededRandom(1), params: { climbViewportWalls: false } });
}

/** 站到左下角那块台面的 x 处 */
function onShelf(l: MotionLocomotion, snap: PageSnapshot, x: number): void {
  const vp = viewportFor(snap);
  l.spawn({ ...snap, platforms: snap.platforms.filter((p) => p.id === id('shelf')) }, [], vp);
  l.moveToPoint(x);
  const r = runUntil(l, snap, vp, (s) => s.stance === 'grounded' && !s.inTransit && Math.abs(s.x - x) < 2, { maxSec: 15 });
  expect([r.ok, r.state.anchorPlatformId], '前提：站在左下角的台面上').toEqual([true, id('shelf')]);
}

/** 躲好了、探着头：脚比上沿低 SINK 个身高 */
const peeking = (top: number) => (s: LocomotionSnapshot): boolean => s.stance === 'grounded' && Math.abs(s.y - top - H * SINK) < 0.5;

describe('peekSpot：从哪儿探头', () => {
  const vis = { x: 0, y: 0, width: 1280, height: 800 };
  const at = (snap: PageSnapshot, x: number, card = snap.occluders[0]): number | null => (card ? (peekSpot(snap, card, BODY, x, vis, () => true)?.x ?? null) : null);

  it('离它最近的一点，不到圆角上去；上面空得下一个头就行，不必站得下整个身子', () => {
    expect(at(page(), 600)).toBe(600);
    expect(at(page(), 0)).toBe(CARD.x + 8 + BODY.half);
    // 上面那行字离上沿 40px：站不下 64px 高的身子，露得出 30px 的头
    expect(at(page([words('line', 400, 300, 400)]), 600)).toBe(600);
  });

  it('露出来的头会挡着字的地方不去；整条上沿都贴着字就不躲', () => {
    const x = at(page([words('line', 400, 335, 200)]), 450);
    expect(x).toBeGreaterThanOrEqual(600 + BODY.half);
    expect(at(page([words('line', 380, 335, 440)]), 450)).toBeNull();
  });

  it('上沿外头紧挨着一条总盖在它前面的（正文栏底下的面包屑）：头会被那条切掉半边，去它盖不着的那一截；整条都盖着就不躲', () => {
    const strip = (x: number, width: number, y = CARD.y - 60, height = 60): PageSnapshot => {
      const snap = page();
      return { ...snap, occluders: [...snap.occluders, { id: id('strip'), scrollParentId: null, rect: { x, y, width, height }, borderRadius: 0, zOrder: 1, alwaysFront: true }] };
    };
    expect(at(strip(200, 400), 600)).toBe(600 + BODY.half);
    expect(at(strip(200, 400), 500)).toBe(600 + BODY.half);
    expect(at(strip(200, 800), 600)).toBeNull();
    // 离得远、盖不到头的不管
    expect(at(strip(200, 400, CARD.y - 120), 500)).toBe(500);
  });

  it('藏不住身子的不行：比身子矮的、没有边的字块、大半在画面外的、吸顶的', () => {
    expect(at(page([], { ...CARD, height: 40 }), 600)).toBeNull();
    expect(at(page([], { ...CARD, y: 770 }), 600)).toBeNull();
    expect(at(page([], { ...CARD, y: 10 }), 600)).toBeNull();
    expect(at(page([], CARD, { alwaysFront: true }), 600)).toBeNull();
    const bare = page();
    expect(at({ ...bare, platforms: bare.platforms.map((p) => (p.id === id('card') ? { ...p, semantic: 'text', framed: false } : p)) }, 600)).toBeNull();
  });

  it('inFrontOf：身子和卡片叠着才算挡在前面，站在上沿上的不算', () => {
    expect(inFrontOf(CARD, 600, 500, BODY)).toBe(true);
    expect(inFrontOf(CARD, 600, CARD.y, BODY)).toBe(false);
    expect(inFrontOf(CARD, 200, 500, BODY)).toBe(false);
    expect(inFrontOf(CARD, 600, 800, BODY)).toBe(false);
  });
});

describe('躲在卡片后面探头（peekOver）', () => {
  it('从别处跳到卡片后面：先整个藏住，再探出头来；不看了就从后面跳出来，站到别处', () => {
    const snap = page();
    const vp = viewportFor(snap);
    const l = make();
    onShelf(l, snap, 250);
    expect(l.enterPeek(id('card'))).toBe(true);
    let hid = false;
    const r = runUntil(l, snap, vp, (s) => {
      expect(s.peekOccluderId, '一起跳就让卡片挡着').toBe(id('card'));
      if (s.stance === 'grounded' && s.y - H >= CARD.y - 0.5) hid = true;
      return hid && peeking(CARD.y)(s);
    });
    expect(r.ok).toBe(true);
    expect(r.state).toMatchObject({ anchorPlatformId: id('card'), inTransit: false, offscreenDurationSec: 0 });
    // 只有上沿以上的那截看得见、点得着
    const clip = r.state.bodyClip;
    expect(clip && clip.y + clip.height).toBeCloseTo(CARD.y + 1, 3);
    // 一直探着，不自己换地方
    const still = runUntil(l, snap, vp, () => false, { maxSec: 8 }).state;
    expect(still.x).toBe(r.state.x);
    expect(peeking(CARD.y)(still)).toBe(true);

    l.exitPeek();
    const out = runUntil(l, snap, vp, (s) => s.peekOccluderId === null, { maxSec: 5 });
    expect(out.ok).toBe(true);
    expect(out.state).toMatchObject({ stance: 'grounded', bodyClip: null });
    expect(inFrontOf(CARD, out.state.x, out.state.y, BODY), '出来以后不挡在卡片前面').toBe(false);
  });

  it('上沿上站得下：不看了就在原地站起来，不跳', () => {
    const snap = page();
    const vp = viewportFor(snap);
    const l = make();
    onShelf(l, snap, 250);
    l.enterPeek(id('card'));
    const x = runUntil(l, snap, vp, peeking(CARD.y)).state.x;
    l.exitPeek();
    const out = runUntil(l, snap, vp, (s) => s.peekOccluderId === null, { maxSec: 3 });
    expect(out.stances.has('airborne')).toBe(false);
    expect(out.state).toMatchObject({ x, y: CARD.y, anchorPlatformId: id('card') });
    // 已经站在上沿上的：原地蹲下去
    expect(l.enterPeek(id('card'))).toBe(true);
    const again = runUntil(l, snap, vp, peeking(CARD.y));
    expect(again.stances.has('airborne')).toBe(false);
    expect(again.state.x).toBe(x);
  });

  it('上面紧挨着字、上沿上站不下：从后面跳出来，落到别处，不站到字前面', () => {
    const snap = page([words('line', 380, 300, 440)]);
    const vp = viewportFor(snap);
    const l = make();
    onShelf(l, snap, 250);
    expect(l.enterPeek(id('card'))).toBe(true);
    runUntil(l, snap, vp, peeking(CARD.y));
    l.exitPeek();
    const out = runUntil(l, snap, vp, (s) => s.peekOccluderId === null, { maxSec: 5 });
    expect(out.ok).toBe(true);
    expect(out.state).toMatchObject({ stance: 'grounded', anchorPlatformId: id('shelf') });
  });

  it('离得远：先走到近处，再跳进去；走不到就不去', () => {
    const wide = { ...CARD, x: 800 };
    const long = platform('shelf', { ...SHELF, width: 560 });
    const snap = { ...page([], wide), platforms: [ground, long, platform('card', wide)] };
    const vp = viewportFor(snap);
    const l = make();
    onShelf(l, snap, 110);
    expect(l.enterPeek(id('card'))).toBe(true);
    const from = l.step(1 / 60, snap, [], vp);
    expect(from.peekOccluderId).toBeNull();
    const leap = runUntil(l, snap, vp, (s) => s.stance === 'airborne');
    expect(leap.state.x).toBeGreaterThan(400);
    expect(runUntil(l, snap, vp, peeking(wide.y)).ok).toBe(true);

    const far = make();
    onShelf(far, page([], wide), 110);
    expect(far.enterPeek(id('card'))).toBe(false);
  });

  it('页面轻轻滚动：跟着卡片走，头还在上沿上；卡片滚出了画面就不躲了，回到画面里', () => {
    const l = make();
    const shift = (dy: number): PageSnapshot => page([platform('low', { x: 300, y: 1100 + dy, width: 500, height: 200 })], { ...CARD, y: CARD.y + dy });
    const vp = viewportFor(shift(0));
    onShelf(l, shift(0), 250);
    l.enterPeek(id('card'));
    runUntil(l, shift(0), vp, peeking(CARD.y));
    for (let dy = 0; dy >= -200; dy -= 10) {
      const s = l.step(1 / 60, shift(dy), [], vp);
      expect(s.y).toBeCloseTo(CARD.y + dy + H * SINK, 0);
      expect(s.peekOccluderId).toBe(id('card'));
    }
    for (let dy = -200; dy >= -600; dy -= 10) l.step(1 / 60, shift(dy), [], vp);
    const back = runUntil(l, shift(-600), vp, (s) => s.peekOccluderId === null && s.stance === 'grounded' && s.offscreenDurationSec === 0 && s.y > 0, { maxSec: 12 });
    expect(back.ok).toBe(true);
  });

  it('卡片没了：从露着头的地方掉下去，不先弹回上沿', () => {
    const snap = page();
    const vp = viewportFor(snap);
    const l = make();
    onShelf(l, snap, 250);
    l.enterPeek(id('card'));
    const { y } = runUntil(l, snap, vp, peeking(CARD.y)).state;
    const gone = createSnapshot({ platforms: [ground] });
    let last = y;
    const r = runUntil(l, gone, vp, (s) => {
      expect(s.y).toBeGreaterThanOrEqual(last - 0.5);
      last = s.y;
      return s.stance === 'grounded' && s.anchorPlatformId === id('ground');
    });
    expect(r.ok).toBe(true);
    expect(r.state).toMatchObject({ peekOccluderId: null, bodyClip: null });
  });

  it('探着头时要它去别处、睡下、跳一下：先从后面出来再说', () => {
    const snap = page([platform('low', { x: 840, y: 650, width: 300, height: 100 })]);
    const vp = viewportFor(snap);
    const l = make();
    onShelf(l, snap, 250);
    l.enterPeek(id('card'));
    runUntil(l, snap, vp, peeking(CARD.y));
    expect(l.navigateToPlatform(id('low'))).toBe(true);
    let walkedSunk = false;
    const r = runUntil(l, snap, vp, (s) => {
      if (s.stance === 'grounded' && s.anchorPlatformId === id('card') && s.y > CARD.y + 1 && Math.abs(s.vx) > 1) walkedSunk = true;
      return s.anchorPlatformId === id('low') && !s.inTransit;
    });
    expect(r.ok).toBe(true);
    expect(walkedSunk, '蹲着平移').toBe(false);
    expect(r.state.y).toBe(650);
  });

  it('被拎起来：从露着头的地方跟着手走，松手照常落下', () => {
    const snap = page();
    const vp = viewportFor(snap);
    const l = make();
    onShelf(l, snap, 250);
    l.enterPeek(id('card'));
    const at = runUntil(l, snap, vp, peeking(CARD.y)).state;
    l.beginDrag(at.x, at.y - 40);
    const held = l.step(1 / 60, snap, [], vp);
    expect(held).toMatchObject({ stance: 'dragged', peekOccluderId: null, bodyClip: null });
    l.moveDrag(1000, 500, 0, 0);
    runUntil(l, snap, vp, () => false, { maxSec: 0.5 });
    l.releaseDrag(0, 0);
    expect(runUntil(l, snap, vp, (s) => s.stance === 'grounded' && !s.inTransit, { maxSec: 8 }).state.bodyClip).toBeNull();
  });

  it.each([
    ['跳进去', false],
    ['跳出来', true],
  ])('%s的半空里被拎起来：跟着手走，松手从手边落下，不飞回原来那一跳上', (_when, leaving) => {
    const snap = page([words('line', 380, 300, 440)]); // 上沿上站不下：出来也得跳
    const vp = viewportFor(snap);
    const l = make();
    onShelf(l, snap, 250);
    l.enterPeek(id('card'));
    if (leaving) {
      runUntil(l, snap, vp, peeking(CARD.y));
      l.exitPeek();
    }
    expect(runUntil(l, snap, vp, (s) => s.stance === 'airborne').ok).toBe(true);
    const mid = runUntil(l, snap, vp, () => false, { maxSec: 0.15 }).state;
    expect(mid.stance, '前提：还在半空').toBe('airborne');
    l.beginDrag(mid.x, mid.y - 40);
    l.moveDrag(1100, 200, 0, 0);
    const held = runUntil(l, snap, vp, () => false, { maxSec: 0.5 }).state;
    expect(held).toMatchObject({ stance: 'dragged', peekOccluderId: null, bodyClip: null });
    l.releaseDrag(0, 0);
    const seen = (s: { y: number }): boolean => s.y - 72 < 800;
    let was = held;
    const r = runUntil(l, snap, vp, (s) => {
      // 整个掉出了窗口底边以后，在外面挪到哪儿看不见；掉出去、探头那一下，脚在窗口外
      if (seen(s) && seen(was)) expect(Math.hypot(s.x - was.x, s.y - was.y), '一帧里挪了这么多').toBeLessThan(40);
      else expect(Math.min(s.y, was.y)).toBeGreaterThan(800);
      was = s;
      return s.stance === 'grounded';
    }, { maxSec: 8 });
    expect(r.ok).toBe(true);
    expect(r.state.peekOccluderId).toBeNull();
  });

  it('走过去的路上站着同伴，到不了跟前：算了，不在原地一遍遍试', () => {
    const wide = { ...CARD, x: 800 };
    const long = platform('shelf', { ...SHELF, width: 700 });
    const snap = { ...page([], wide), platforms: [ground, long, platform('card', wide)] };
    const vp = viewportFor(snap);
    const l = make();
    onShelf(l, snap, 110);
    const other = peer('b', { ...l.getState(), x: 300, y: SHELF.y, anchorPlatformId: id('shelf') });
    l.step(1 / 60, snap, [other], vp);
    expect(l.enterPeek(id('card')), '前提：先走过去').toBe(true);
    const r = runUntil(l, snap, vp, (s) => !s.inTransit, { maxSec: 6, peers: [other] });
    expect(r.ok).toBe(true);
    expect(r.state.peekOccluderId).toBeNull();
    expect(runUntil(l, snap, vp, (s) => s.inTransit, { maxSec: 5, peers: [other] }).ok, '停下以后又往那儿去').toBe(false);
  });

  /** 卡片在一块内层滚动区里，滚了 top：感知给的 rect 只有露在区里的那截 */
  const PANE = { x: 360, y: 300, width: 480, height: 400 };
  function inPane(top: number): PageSnapshot {
    const y0 = Math.max(PANE.y, 420 - top);
    const y1 = Math.min(PANE.y + PANE.height, 420 - top + 200);
    const card = { x: 400, y: y0, width: 400, height: Math.max(0, y1 - y0) };
    const parent = { scrollParentId: id('pane') };
    const shown = card.height > 0;
    return createSnapshot({
      platforms: [ground, shelf, ...(shown ? [platform('card', card, parent)] : [])],
      occluders: shown ? [{ id: id('card'), rect: card, borderRadius: 8, zOrder: 0, alwaysFront: false, ...parent }] : [],
      scrollContainers: [{ id: id('pane'), parentId: null, clipRect: PANE, scrollLeft: 0, scrollTop: top }],
    });
  }

  it('卡片在内层滚动区里：头不露到区外面去，上沿滚出去了就不躲了，回到画面里', () => {
    const l = make();
    const vp = viewportFor(inPane(0));
    onShelf(l, inPane(0), 250);
    expect(l.enterPeek(id('card'))).toBe(true);
    expect(runUntil(l, inPane(0), vp, peeking(420)).ok).toBe(true);
    for (let top = 0; top <= 400; top += 5) {
      const s = l.step(1 / 60, inPane(top), [], vp);
      if (s.offscreenDurationSec > 0 || s.peekOccluderId === null) continue;
      expect(s.bodyClip?.y ?? s.y - H, `滚了 ${String(top)}`).toBeGreaterThanOrEqual(PANE.y - 0.5);
    }
    const r = runUntil(l, inPane(400), vp, (s) => s.stance === 'grounded' && s.offscreenDurationSec === 0 && s.y > 0, { maxSec: 12 });
    expect(r.ok).toBe(true);
    expect(r.state).toMatchObject({ peekOccluderId: null, bodyClip: null });
    // 上沿贴着区的上边：露头就露到区外面去了，不去那儿躲
    const flush = inPane(115);
    expect(peekSpot(flush, flush.occluders[0] ?? expect.fail('没有卡片'), BODY, 600, { x: 0, y: 0, width: 1280, height: 800 }, () => true)).toBeNull();
  });

  it('探着头的时候，头那儿冒出一行字：不挡着，缩回去走开', () => {
    const l = make();
    const vp = viewportFor(page());
    onShelf(l, page(), 250);
    l.enterPeek(id('card'));
    expect(runUntil(l, page(), vp, peeking(CARD.y)).ok).toBe(true);
    const r = runUntil(l, page([words('line', 380, 330, 440)]), vp, (s) => s.peekOccluderId === null, { maxSec: 4 });
    expect(r.ok).toBe(true);
    expect(r.state).toMatchObject({ stance: 'grounded', bodyClip: null });
    expect(r.state.anchorPlatformId).not.toBe(id('card'));
  });

  it('卡片往下滚出窗口：头跟着上沿一路下去，不往上蹿一截', () => {
    const l = make();
    const shift = (dy: number): PageSnapshot => page([platform('up', { x: 300, y: -300 + dy, width: 500, height: 100 })], { ...CARD, y: CARD.y + dy });
    const vp = viewportFor(shift(0));
    onShelf(l, shift(0), 250);
    l.enterPeek(id('card'));
    expect(runUntil(l, shift(0), vp, peeking(CARD.y)).ok).toBe(true);
    let was = l.getState();
    for (let dy = 6; dy <= 560; dy += 6) {
      const s = l.step(1 / 60, shift(dy), [], vp);
      // 整个身子都在窗口下面了，挪到哪儿都看不见
      if (Math.max(s.y, was.y) - H < 800) expect(s.y - was.y, `滚了 ${String(dy)}`).toBeGreaterThan(-1);
      was = s;
    }
    const r = runUntil(l, shift(560), vp, (s) => s.stance === 'grounded' && s.offscreenDurationSec === 0 && s.y > 0 && s.peekOccluderId === null, { maxSec: 12 });
    expect(r.ok).toBe(true);
  });

  /** 看得见的身子有多高：站着的整个都看得见，躲着的只有框里那截 */
  const seen = (s: LocomotionSnapshot): number => (s.bodyClip ? Math.max(0, Math.min(s.y, s.bodyClip.y + s.bodyClip.height) - Math.max(s.y - H, s.bodyClip.y)) : H);

  it.each([
    ['弹出来的东西盖住了它那一截上沿', (snap: PageSnapshot): PageSnapshot => ({ ...snap, platforms: snap.platforms.map((p) => (p.id === id('card') ? { ...p, walkableSegments: [[402, 415], [790, 795]] as const } : p)) })],
    ['整条上沿都盖住了', (snap: PageSnapshot): PageSnapshot => ({ ...snap, platforms: snap.platforms.map((p) => (p.id === id('card') ? { ...p, walkableSegments: [] } : p)) })],
  ])('%s，卡片还在：身子不一下子冒到卡片前面，缩回去再从后面出来', (_what, cut) => {
    const l = make();
    const snap = page();
    const vp = viewportFor(snap);
    onShelf(l, snap, 250);
    l.enterPeek(id('card'));
    let was = runUntil(l, snap, vp, peeking(CARD.y)).state;
    expect(was.x, '前提：不在剩下的那两小截上').toBeGreaterThan(420);
    const r = runUntil(l, cut(snap), vp, (s) => {
      // 躲着的时候，露出来的只会一点点变
      if (was.stance === 'grounded' && s.stance === 'grounded') expect(Math.abs(seen(s) - seen(was))).toBeLessThan(6);
      if (s.stance === 'airborne' && inFrontOf(CARD, s.x, s.y, BODY)) expect(s.peekOccluderId, '从卡片后面跳出来').toBe(id('card'));
      expect(s.disturbed ?? null).toBeNull();
      was = s;
      return s.peekOccluderId === null && s.stance === 'grounded';
    }, { maxSec: 5 });
    expect(r.ok).toBe(true);
    expect(r.state.anchorPlatformId).not.toBe(id('card'));
  });

  it.each([
    ['卡片的上沿滚到窗口下沿下面，露着的那点头看不见了', 845],
    ['再往下一点', 860],
  ])('%s：不蹲在外面看，回到看得见的地方', (_what, y) => {
    const l = make();
    const vp = viewportFor(page());
    onShelf(l, page(), 250);
    l.enterPeek(id('card'));
    expect(runUntil(l, page(), vp, peeking(CARD.y)).ok).toBe(true);
    const low = page([], { ...CARD, y });
    const r = runUntil(l, low, vp, (s) => s.stance === 'grounded' && s.peekOccluderId === null && s.offscreenDurationSec === 0 && s.y <= 800, { maxSec: 6 });
    expect(r.ok).toBe(true);
  });

  it('放大网页，画面挪到了旁边：不留在画面外面看', () => {
    const l = make();
    const snap = page();
    const vp = viewportFor(snap);
    onShelf(l, snap, 250);
    l.enterPeek(id('card'));
    const { x } = runUntil(l, snap, vp, peeking(CARD.y)).state;
    const zoomed = { ...vp, visible: { x: x + 140, y: 100, width: 500, height: 600 }, pinchScale: 2 };
    const r = runUntil(l, snap, zoomed, (s) => s.x > x + 140 && s.stance === 'grounded' && s.offscreenDurationSec === 0, { maxSec: 6 });
    expect(r.ok).toBe(true);
  });

  it('卡片的上沿离内层滚动区的上边不到一个身子高：蹲下去、站起来时头不凭空切平一截、也不一下子冒回来', () => {
    // 上沿离区的上边 40px：露头够，站直了伸出去一截（站着的本来就伸得出去）
    const snap = inPane(80);
    const l = make();
    const vp = viewportFor(snap);
    onShelf(l, snap, 250);
    expect(l.enterPeek(id('card'))).toBe(true);
    let was = runUntil(l, snap, vp, peeking(340)).state;
    const smooth = (s: LocomotionSnapshot): void => {
      if (s.stance === 'grounded' && was.stance === 'grounded') expect(Math.abs(seen(s) - seen(was)), `${String(seen(was))} → ${String(seen(s))}`).toBeLessThan(6);
      // 上沿以上的整个都看得见，不从中间切平
      if (s.bodyClip) expect(s.bodyClip.y).toBeLessThanOrEqual(Math.max(s.y - H, PANE.y) + 0.5);
      if (s.bodyClip && s.y - H < PANE.y) expect(s.bodyClip.y, '头切平了').toBeLessThanOrEqual(s.y - H + 0.5);
      was = s;
    };
    l.exitPeek();
    const up = runUntil(l, snap, vp, (s) => {
      smooth(s);
      return s.peekOccluderId === null;
    }, { maxSec: 3 });
    expect(up.state).toMatchObject({ y: 340, anchorPlatformId: id('card'), bodyClip: null });
    expect(l.enterPeek(id('card'))).toBe(true);
    expect(runUntil(l, snap, vp, (s) => {
      smooth(s);
      return peeking(340)(s);
    }, { maxSec: 6 }).ok).toBe(true);
  });

  it('没给 peekOver 的还是老办法：没有台面从卡片后面穿过就不躲', () => {
    const snap = page();
    const l = createMotionLocomotion({ heightPx: H, random: seededRandom(1), params: { climbViewportWalls: false } });
    onShelf(l, snap, 250);
    expect(l.enterPeek(id('card'))).toBe(false);
  });
});
