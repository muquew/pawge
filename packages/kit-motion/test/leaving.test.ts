import type { LocomotionSnapshot, PageSnapshot, PetPeerInfo } from '@pawge/contracts';
import { createSnapshot, entityId, platform, seededRandom } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createMotionLocomotion, type MotionLocomotion } from '../src/index.js';
import { peer, runUntil, viewportFor } from './helpers.js';

const ground = platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false });

function official(seed = 1): MotionLocomotion {
  return createMotionLocomotion({ heightPx: 72, random: seededRandom(seed), params: { climbViewportWalls: false } });
}

type Frame = LocomotionSnapshot & { readonly t: number };
type At<T> = T | ((t: number) => T);
const at = <T>(v: At<T>, t: number): T => (typeof v === 'function' ? (v as (t: number) => T)(t) : v);

function watch(l: MotionLocomotion, snap: At<PageSnapshot>, sec: number, peers: At<PetPeerInfo[]> = []): Frame[] {
  return Array.from({ length: Math.round(sec * 60) }, (_, i) => {
    const t = i / 60;
    const page = at(snap, t);
    return { ...l.step(1 / 60, page, at(peers, t), viewportFor(page)), t };
  });
}

/** 站在 on 上 x 处，站定了 */
function standing(l: MotionLocomotion, snap: PageSnapshot, on: string, x: number): void {
  const vp = viewportFor(snap);
  l.spawn(snap, [], vp);
  runUntil(l, snap, vp, (s) => s.stance === 'grounded' && !s.inTransit, { maxSec: 5 });
  expect(l.navigateToPlatform(entityId(on), { x })).toBe(true);
  runUntil(l, snap, vp, (s) => s.stance === 'grounded' && !s.inTransit && s.anchorPlatformId === entityId(on) && Math.abs(s.x - x) < 3, { maxSec: 12 });
  watch(l, snap, 1);
}

/** 拎到 (x, y) 轻轻放下 */
function putAt(l: MotionLocomotion, snap: PageSnapshot, x: number, y: number): void {
  const vp = viewportFor(snap);
  l.spawn(snap, [], vp);
  runUntil(l, snap, vp, (s) => s.stance === 'grounded' && !s.inTransit, { maxSec: 5 });
  l.beginDrag(x, y);
  for (let i = 0; i < 24; i++) {
    l.moveDrag(x, y, 0, 0);
    l.step(1 / 60, snap, [], vp);
  }
  l.releaseDrag(0, 0);
}

const moves = (s: Frame): boolean => s.stance === 'airborne' || Math.abs(s.vx) > 1;

describe('MotionLocomotion：自己要走之前先看一眼', () => {
  const card = platform('card', { x: 200, y: 400, width: 800, height: 200 });
  const other = platform('other', { x: 300, y: 690, width: 700, height: 100 });
  const calm = createSnapshot({ platforms: [ground, card, other] });

  it('站着的地方头顶冒出一行字：看过去将近一秒，再走着去这块上空着的地方，不拔腿就跑', () => {
    const words = platform('words', { x: 520, y: 350, width: 160, height: 24 }, { semantic: 'text', perch: 'never' });
    const wordy = createSnapshot({ platforms: [ground, card, other, words] });
    const l = official();
    standing(l, calm, 'card', 600);
    const seen = watch(l, wordy, 5);
    const first = seen.findIndex((s) => s.stirring);
    const go = seen.findIndex(moves);
    expect(first).toBeGreaterThanOrEqual(0);
    expect((seen[go]?.t ?? 0) - (seen[first]?.t ?? 0)).toBeGreaterThan(0.8);
    expect((seen[go]?.t ?? 0) - (seen[first]?.t ?? 0)).toBeLessThan(1.4);
    // 看的是那行字
    expect(seen[first]?.stirring).toMatchObject({ x: 600, y: 362 });
    expect(Math.max(...seen.map((s) => Math.abs(s.vx)))).toBeLessThan(100);
    expect(seen.at(-1)).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('card') });
    expect(Math.abs((seen.at(-1)?.x ?? 0) - 600)).toBeGreaterThan(80);
    // 走开以后就不再东张西望
    expect(seen.at(-1)?.stirring ?? null).toBe(null);
  });

  it('正看着惹它的那行字，就让它睡了：躺下以后不再当自己正要走', () => {
    const alone = createSnapshot({ platforms: [ground, platform('card', { x: 300, y: 500, width: 400, height: 150 })] });
    const wordy = createSnapshot({ platforms: alone.platforms, bareText: [...Array.from({ length: 20 }, (_, i) => ({ x: 0, y: 20 + i * 24, width: 1280, height: 20 })), { x: 0, y: 700, width: 1280, height: 80 }] });
    const l = official(3);
    l.spawn(alone, [], viewportFor(alone));
    watch(l, alone, 3);
    expect(runUntil(l, wordy, viewportFor(wordy), (s) => Boolean(s.stirring), { maxSec: 10 }).ok).toBe(true);
    l.setComposure('asleep');
    const lying = watch(l, wordy, 6).filter((s) => s.lying);
    expect(lying.length).toBeGreaterThan(60);
    expect(lying.filter((s) => s.stirring)).toEqual([]);
  });

  it('整条都压上了字：看一眼，再去别的台面；同伴正走着的话等它停下，一次只动一只', () => {
    const words = platform('words', { x: 200, y: 340, width: 800, height: 40 }, { semantic: 'text', perch: 'never' });
    const wordy = createSnapshot({ platforms: [ground, card, other, words] });
    const l = official();
    standing(l, calm, 'card', 600);
    const seen = watch(l, wordy, 8);
    const first = seen.findIndex((s) => s.stirring);
    const go = seen.findIndex(moves);
    expect(seen[go]?.t).toBeGreaterThan((seen[first]?.t ?? 0) + 0.8);
    expect(seen.at(-1)).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('other') });

    const k = official();
    standing(k, calm, 'card', 600);
    const walker = (t: number): PetPeerInfo => ({ slotId: 'b', stance: 'grounded', x: 400 + Math.min(t, 2.4) * 60, y: 690, anchorPlatformId: entityId('other'), bounds: { x: 0, y: 0, width: 50, height: 72 } }) as unknown as PetPeerInfo;
    const waited = watch(k, wordy, 8, (t) => [walker(t)]);
    expect(waited[waited.findIndex(moves)]?.t).toBeGreaterThan(2.3);
  });

  it('没处可去、只好留着的：看过一回就不再一遍遍地看', () => {
    const words = platform('words', { x: 0, y: 330, width: 1280, height: 60 }, { semantic: 'text', perch: 'never' });
    const alone = createSnapshot({ platforms: [platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false, walkableSegments: [] }), card] });
    const l = official();
    putAt(l, alone, 600, 340);
    watch(l, alone, 3);
    const wordy = { ...alone, platforms: [...alone.platforms, words] };
    const seen = watch(l, wordy, 20);
    const looks = seen.filter((s, i) => s.stirring && !seen[i - 1]?.stirring).length;
    expect(seen.at(-1)).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('card') });
    expect(looks).toBeLessThanOrEqual(1);
  });

  it('和同伴挤在卡片露出来的那一小截上，卡片伸到了窗口外面：看一眼就去别处，不原地一遍遍地看', () => {
    const edge = platform('edge', { x: 1200, y: 500, width: 450, height: 200 });
    const wide = platform('wide', { x: 200, y: 560, width: 700, height: 180 });
    const page = createSnapshot({ platforms: [ground, edge, wide] });
    const l = official(2);
    standing(l, page, 'edge', 1230);
    const at = l.getState();
    const mate: PetPeerInfo = { ...peer('b', at), x: at.x + 12 };
    const seen = watch(l, page, 20, [mate]);
    expect(seen.filter((s, i) => s.stirring && !seen[i - 1]?.stirring).length).toBeLessThanOrEqual(1);
    expect(Math.abs((seen.at(-1)?.x ?? 0) - mate.x)).toBeGreaterThan(50);
  });

  it('弹出一个菜单盖住脚下这一截：不从卡片前面掉下去，看一眼，沿着卡片走开', () => {
    const l = official();
    const boxed = { ...calm, occluders: [{ id: entityId('card'), scrollParentId: null, rect: card.rect, borderRadius: 8, zOrder: 3, alwaysFront: false }] };
    standing(l, boxed, 'card', 600);
    const menu = { x: 500, y: 300, width: 220, height: 160 };
    const covered: PageSnapshot = {
      ...boxed,
      platforms: [ground, { ...card, walkableSegments: [[200, 500], [720, 1000]] }, other, platform('menu', menu, { semantic: 'text' })],
      occluders: [...boxed.occluders, { id: entityId('menu'), scrollParentId: null, rect: menu, borderRadius: 8, zOrder: 9, alwaysFront: false }],
    };
    const seen = watch(l, covered, 6);
    expect(seen.every((s) => s.stance === 'grounded' && s.anchorPlatformId === entityId('card'))).toBe(true);
    expect(seen.filter((s) => s.disturbed)).toEqual([]);
    expect(seen[seen.findIndex(moves)]?.t).toBeGreaterThan(0.8);
    const x = seen.at(-1)?.x ?? 600;
    expect(x < 500 || x > 720).toBe(true);
  });

  it('同伴在旁边挥手、身子一下子宽了：坐着的不为这一下起身挪开', () => {
    const l = official();
    standing(l, calm, 'card', 600);
    const peer = (w: number): PetPeerInfo => ({ slotId: 'b', stance: 'grounded', x: 700, y: 400, anchorPlatformId: entityId('card'), bounds: { x: 700 - w / 2, y: 320, width: w, height: 80 } }) as unknown as PetPeerInfo;
    watch(l, calm, 2, [peer(60)]);
    const x = l.getState().x;
    const seen = watch(l, calm, 3, (t) => [peer(t < 2 ? 200 : 60)]);
    expect(Math.max(...seen.map((s) => Math.abs(s.x - x)))).toBeLessThan(1);
  });

  it('站着起跳：先朝那边蹲一下，脚离地前身子是矮的', () => {
    const near = platform('near', { x: 200, y: 330, width: 260, height: 40 });
    const snap = createSnapshot({ platforms: [ground, near, card] });
    const l = official();
    standing(l, snap, 'card', 700);
    expect(l.navigateToPlatform(entityId('near'), { viaOffscreen: false })).toBe(true);
    const seen = watch(l, snap, 10);
    const up = seen.findIndex((s) => s.stance === 'airborne');
    expect(up).toBeGreaterThan(12);
    const before = seen.slice(up - 10, up);
    expect(before.filter((s) => s.vx === 0).length).toBeGreaterThanOrEqual(8);
    expect(Math.min(...before.map((s) => s.squashStretch.sy))).toBeLessThan(0.95);
  });
});

describe('MotionLocomotion：访客放它上去才站得住的东西（ledges）', () => {
  const card = platform('card', { x: 100, y: 600, width: 1000, height: 160 });
  const input = platform('input', { x: 420, y: 380, width: 360, height: 44 }, { semantic: 'control' });
  const snap: PageSnapshot = { ...createSnapshot({ platforms: [ground, card], ledges: [input] }) };

  it('放在输入框的上沿上：站得住，待着不走，也不掉到下面的卡片上', () => {
    const l = official();
    putAt(l, snap, 600, 340);
    const seen = watch(l, snap, 12);
    const down = seen.findIndex((s) => s.stance === 'grounded');
    expect(down).toBeLessThan(60);
    for (const s of seen.slice(down)) expect([s.stance, s.anchorPlatformId, s.y]).toEqual(['grounded', entityId('input'), 380]);
  });

  it('身子垂在输入框前面松手：蹬上去站好', () => {
    const l = official();
    putAt(l, snap, 600, 396);
    expect(watch(l, snap, 3).at(-1)).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('input') });
  });

  it('自己挑地方的时候看不见它：点名也去不了，走开以后不会自己回来', () => {
    const l = official();
    standing(l, snap, 'card', 600);
    expect(l.navigateToPlatform(entityId('input'))).toBe(false);
    putAt(l, snap, 600, 340);
    watch(l, snap, 2);
    expect(l.getState().anchorPlatformId).toBe(entityId('input'));
    expect(l.navigateToPlatform(entityId('card'), { x: 800 })).toBe(true);
    const seen = watch(l, snap, 40);
    const off = seen.findIndex((s) => s.stance === 'grounded' && s.anchorPlatformId === entityId('card'));
    expect(off).toBeGreaterThan(0);
    expect(seen.slice(off).every((s) => s.anchorPlatformId !== entityId('input'))).toBe(true);
  });

  it('和 platforms 里同一样东西、那边一截能站的都没有：按这边的站', () => {
    const l = official();
    const photo = platform('photo', { x: 420, y: 380, width: 360, height: 120 }, { walkableSegments: [] });
    const page: PageSnapshot = { ...createSnapshot({ platforms: [ground, card, photo], ledges: [{ ...photo, walkableSegments: [[430, 770]] }] }) };
    putAt(l, page, 600, 340);
    const seen = watch(l, page, 6);
    expect(seen.at(-1)).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('photo') });
  });

  it('那样东西没了：吃一惊掉下去', () => {
    const l = official();
    putAt(l, snap, 600, 340);
    watch(l, snap, 2);
    const seen = watch(l, createSnapshot({ platforms: [ground, card] }), 3);
    expect(seen.some((s) => s.disturbed === 'groundGone')).toBe(true);
    expect(seen.at(-1)).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('card') });
  });

  it('放在页头的下沿上，头顶伸出窗口顶边一点：待上十几秒再走，不刚放下就嫌高跳开', () => {
    const foot = platform('bar:foot', { x: 0, y: 56, width: 1280, height: 0 }, { drawn: { sides: false, bottom: false } });
    const page: PageSnapshot = { ...createSnapshot({ platforms: [ground, card] }), ledges: [foot] };
    const l = official();
    putAt(l, page, 600, 16);
    const seen = watch(l, page, 30);
    const on = seen.findIndex((s) => s.anchorPlatformId === entityId('bar:foot'));
    const off = seen.findIndex((s, i) => i > on && s.anchorPlatformId !== entityId('bar:foot'));
    expect((off - on) / 60).toBeGreaterThan(10);
    expect((off - on) / 60).toBeLessThan(26);
  });

  it('页头的下沿：跟着页面走的那种站得住；总在最前的不站，身子会整个藏在它后面', () => {
    const foot = platform('bar:foot', { x: 0, y: 200, width: 1280, height: 0 }, { drawn: { sides: false, bottom: false } });
    const on = (alwaysFront: boolean): LocomotionSnapshot | undefined => {
      const l = official();
      const page: PageSnapshot = { ...createSnapshot({ platforms: [ground, card], occluders: [{ id: entityId('bar'), scrollParentId: null, rect: { x: 0, y: 100, width: 1280, height: 100 }, borderRadius: 0, zOrder: 10, alwaysFront }] }), ledges: [foot] };
      putAt(l, page, 600, 190);
      return watch(l, page, 5).at(-1);
    };
    expect(on(false)).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('bar:foot') });
    expect(on(true)).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('card') });
  });
});
