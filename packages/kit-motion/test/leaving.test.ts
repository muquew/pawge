import type { LocomotionSnapshot, PageSnapshot, PetPeerInfo, Rect2D } from '@pawge/contracts';
import { createSnapshot, entityId, platform, seededRandom } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createMotionLocomotion, type MotionLocomotion } from '../src/index.js';
import { peer, runUntil, viewportFor } from './helpers.js';

const ground = platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false });

function official(seed = 1): MotionLocomotion {
  return createMotionLocomotion({ heightPx: 72, random: seededRandom(seed), params: { climbViewportWalls: false } });
}

type Frame = LocomotionSnapshot & { readonly t: number };
type Platform = PageSnapshot['platforms'][number];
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

/** 从别处拎起来，送到 (x, y) 轻轻放下 */
function carryTo(l: MotionLocomotion, snap: PageSnapshot, x: number, y: number): void {
  const vp = viewportFor(snap);
  l.spawn(snap, [], vp);
  runUntil(l, snap, vp, (s) => s.stance === 'grounded' && !s.inTransit, { maxSec: 5 });
  l.beginDrag(x + 120, y - 300);
  for (let i = 0; i <= 40; i++) {
    const u = Math.min(1, i / 24);
    l.moveDrag(x + 120 * (1 - u), y - 300 * (1 - u), 0, 0);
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

  const boxed = { ...calm, occluders: [{ id: entityId('card'), scrollParentId: null, rect: card.rect, borderRadius: 8, zOrder: 3, alwaysFront: false }] };
  const menuOver = (x: number, width: number): PageSnapshot => {
    const menu = { x, y: 300, width, height: 160 };
    return {
      ...boxed,
      platforms: [ground, { ...card, walkableSegments: ([[200, x], [x + width, 1000]] as Array<[number, number]>).filter(([a, b]) => b > a) }, other, platform('menu', menu, { semantic: 'text' })],
      occluders: [...boxed.occluders, { id: entityId('menu'), scrollParentId: null, rect: menu, borderRadius: 8, zOrder: 9, alwaysFront: false }],
    };
  };

  it('弹出一个菜单盖住脚下这一截：看一眼就让开，一秒内整个身子都在菜单外面，不从卡片前面掉下去', () => {
    for (const [x, width] of [[500, 220], [420, 300], [560, 90]] as const) {
      const l = official();
      standing(l, boxed, 'card', 600);
      const seen = watch(l, menuOver(x, width), 6);
      expect(seen.filter((s) => s.disturbed)).toEqual([]);
      expect(seen.every((s) => s.y <= 400.5), '没掉到卡片下面').toBe(true);
      const go = seen[seen.findIndex(moves)]?.t ?? 0;
      expect(go).toBeGreaterThan(0.25);
      expect(seen.some((s) => s.stirring && s.t < go), '先看一眼').toBe(true);
      const clear = seen.filter((s) => s.t > 1.05);
      expect(clear.every((s) => s.x < x - 20 || s.x > x + width + 20), `菜单 ${String(width)} 宽`).toBe(true);
      expect(seen.at(-1)).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('card') });
    }
  });

  it('菜单盖住了整张卡片：跳到别的台面上去，不站在选项前面', () => {
    const l = official();
    standing(l, boxed, 'card', 600);
    const seen = watch(l, menuOver(210, 780), 6);
    expect(seen[seen.findIndex(moves)]?.t).toBeLessThan(0.7);
    expect(seen.at(-1)).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('other') });
  });

  /** 感知说脚下这几截让什么盖住了（fixed 的菜单不在 occluders 里）。lids：[从, 到, 盖着它的框] */
  const covered = (lids: ReadonlyArray<readonly [number, number, Rect2D]>, more: Platform[] = []): PageSnapshot => {
    const cuts = lids.map(([x0, x1, by]) => ({ x0, x1, by }));
    const left: Array<[number, number]> = [];
    let from = 200;
    for (const { x0, x1 } of cuts) {
      if (x0 > from) left.push([from, x0]);
      from = x1;
    }
    if (from < 1000) left.push([from, 1000]);
    return { ...boxed, platforms: [ground, { ...card, walkableSegments: left, covered: cuts }, ...more] };
  };

  it('fixed 的菜单：一样看一眼就让开；收起来的那一下不掉', () => {
    const menu = { x: 520, y: 120, width: 200, height: 420 };
    const l = official();
    standing(l, boxed, 'card', 600);
    const seen = watch(l, covered([[520, 720, menu]], [platform('menu', menu, { semantic: 'text' })]), 5);
    expect(seen.every((s) => s.y <= 400.5)).toBe(true);
    expect(seen.filter((s) => s.t > 1.05).every((s) => s.x < 500 || s.x > 740)).toBe(true);
    expect(seen.at(-1)?.anchorPlatformId).toBe(entityId('card'));

    const k = official();
    standing(k, boxed, 'card', 600);
    const blink = watch(k, (t) => (t < 0.25 ? covered([[520, 720, menu]]) : boxed), 3);
    expect(blink.every((s) => s.stance === 'grounded' && Math.abs(s.x - 600) < 1)).toBe(true);
  });

  it('访客刚把它放在压着字的一截上，旁边就弹出菜单：让两步，还站在这张卡片上，不从它前面穿下去', () => {
    const title = platform('title', { x: 480, y: 340, width: 300, height: 30 }, { semantic: 'heading', perch: 'never' });
    const wordy = { ...boxed, platforms: [...boxed.platforms, title] };
    for (const [x, width] of [[600, 220], [560, 90], [420, 260]] as const) {
      const menu = { x, y: 160, width, height: 420 };
      const l = official();
      putAt(l, wordy, 640, 350);
      expect(watch(l, wordy, 1.5).at(-1), String(x)).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('card') });
      const seen = watch(l, covered([[x, x + width, menu]], [platform('menu', menu, { semantic: 'text' }), title]), 3);
      expect(seen.every((s) => s.y <= 400.5), `${String(x)}：没掉到卡片下面`).toBe(true);
      expect(seen.at(-1), String(x)).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('card') });
    }
  });

  it('跳到半空，要去的那块上面冒出一行字：照样先落在上面，不穿过它一路掉到底', () => {
    const words = platform('words', { x: 300, y: 640, width: 700, height: 24 }, { semantic: 'text', perch: 'never' });
    const l = official();
    standing(l, calm, 'card', 600);
    expect(l.navigateToPlatform(entityId('other'), { x: 620 })).toBe(true);
    const up = watch(l, calm, 6);
    expect(up.some((s) => s.stance === 'airborne')).toBe(true);
    const k = official();
    standing(k, calm, 'card', 600);
    k.navigateToPlatform(entityId('other'), { x: 620 });
    const at = up.findIndex((s) => s.stance === 'airborne');
    const seen = watch(k, (t) => (t * 60 < at + 3 ? calm : createSnapshot({ platforms: [ground, card, other, words] })), 6);
    const down = seen.findIndex((s, i) => i > at && s.stance === 'grounded');
    expect(seen[down]?.anchorPlatformId).toBe(entityId('other'));
  });

  it('自己画的弹窗：挡在板子前面的让到旁边（隔着那层灰还看得见的上沿照样站），不掉出窗口', () => {
    const panel = { x: 480, y: 200, width: 320, height: 380 };
    const modal = covered([[480, 800, panel]], [platform('panel', panel), platform('ok', { x: 500, y: 300, width: 280, height: 50 }, { semantic: 'control' })]);
    const l = official();
    standing(l, boxed, 'card', 560);
    const seen = watch(l, modal, 5);
    expect(seen.some((s) => s.stirring), '先看一眼').toBe(true);
    expect(seen.filter((s) => s.t > 1.05).every((s) => s.x < 460 || s.x > 820)).toBe(true);
    expect(seen.every((s) => s.y <= 400.5)).toBe(true);
    expect(seen.at(-1)).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('card') });
  });

  it('铺满整个窗口的一层盖了上来：不站在看不见的卡片上，到新的那一页上去', () => {
    const { width, height } = boxed.viewport;
    const l = official();
    standing(l, boxed, 'card', 560);
    const seen = watch(l, covered([[200, 1000, { x: 0, y: 0, width, height }]], [platform('new', { x: 300, y: 560, width: 600, height: 120 })]), 8);
    expect(seen.at(-1)).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('new') });
  });

  it('盖着脚下的菜单收起来了，上沿晚几帧才量回来：站着不掉', () => {
    const l = official();
    standing(l, boxed, 'card', 600);
    const open = menuOver(500, 220);
    // 刚弹开就收起来：菜单先没了，被它切掉的那一截还要过几帧才回来
    const late: PageSnapshot = { ...open, platforms: open.platforms.filter((p) => p.id !== entityId('menu')), occluders: boxed.occluders };
    const seen = watch(l, (t) => (t < 0.2 ? open : t < 0.4 ? late : boxed), 3);
    expect(seen.every((s) => s.stance === 'grounded' && s.anchorPlatformId === entityId('card'))).toBe(true);
    expect(seen.filter((s) => s.disturbed)).toEqual([]);
  });

  it('脚下的按钮被网页拿走、下面的内容顶了上来（没在滚）：报一声脚下没了，不当成翻页', () => {
    const btn = platform('btn', { x: 500, y: 340, width: 240, height: 40 }, { semantic: 'control' });
    const rest = Array.from({ length: 4 }, (_, i) => platform(`p${String(i)}`, { x: 200, y: 440 + i * 80, width: 800, height: 60 }));
    const before: PageSnapshot = { ...createSnapshot({ platforms: [ground, btn, ...rest] }), scrollY: 0 };
    const after: PageSnapshot = { ...createSnapshot({ platforms: [ground, ...rest.map((p) => ({ ...p, rect: { ...p.rect, y: p.rect.y - 40 } }))] }), scrollY: 0 };
    const l = official();
    putAt(l, before, 620, 300);
    expect(watch(l, before, 1).at(-1)?.anchorPlatformId).toBe(entityId('btn'));
    expect(watch(l, after, 1).map((s) => s.disturbed).filter(Boolean)).toEqual(['groundGone']);

    // 访客真的翻页翻走的照旧不吓一跳
    const k = official();
    putAt(k, before, 620, 300);
    watch(k, before, 1);
    expect(watch(k, { ...after, scrollY: 40 }, 1).filter((s) => s.disturbed)).toEqual([]);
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

  it('说好走一段路、真走得成的只剩几步（台面到了头、同伴挡着）：不起身白忙一下', () => {
    const l = official();
    standing(l, calm, 'card', 960);
    expect(l.moveToPoint(1200, { least: 65 })).toBe(false);
    expect(watch(l, calm, 1).every((s) => Math.abs(s.x - 960) < 1)).toBe(true);
    expect(l.moveToPoint(700, { least: 65 })).toBe(true);
    expect(watch(l, calm, 5).at(-1)?.x).toBeCloseTo(700, 0);
    // 不说至少多远的，几步也走
    expect(l.moveToPoint(720)).toBe(true);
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

describe('MotionLocomotion：访客放在大标题上，落到下面那张卡片压着字的一截', () => {
  const card = platform('card', { x: 60, y: 520, width: 1160, height: 200 });
  const title = (width: number): Platform => platform('title', { x: 80, y: 440, width, height: 60 }, { semantic: 'heading', perch: 'never' });
  const page = (width: number): PageSnapshot => createSnapshot({ platforms: [ground, card, title(width)] });
  const landed = (seen: Frame[]): number => seen.findIndex((s) => s.stance === 'grounded');

  it('旁边就有空地：先站两三秒，看一眼，再走过去；不落地就走', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const l = official(seed);
      carryTo(l, page(400), 420, 470);
      const seen = watch(l, page(400), 14);
      const down = landed(seen);
      const go = seen.findIndex((s, i) => i > down && moves(s));
      expect(seen[down]?.anchorPlatformId).toBe(entityId('card'));
      expect((seen[go]?.t ?? 0) - (seen[down]?.t ?? 0), String(seed)).toBeGreaterThan(2.4);
      expect(seen.slice(down, go).some((s) => s.stirring), String(seed)).toBe(true);
      expect(seen.at(-1)?.x, String(seed)).toBeGreaterThan(480);
    }
  });

  it('站着站着，身前冒出一行字：走开之前脚下还是这张卡片，离地是 0，不算到老远的窗口底边去（影子会没了，飘带像在半空里飘）', () => {
    const l = official();
    const calm = createSnapshot({ platforms: [ground, card] });
    standing(l, calm, 'card', 300);
    const stood = watch(l, page(760), 6).filter((s) => s.stance === 'grounded' && s.anchorPlatformId === entityId('card'));
    expect(stood.length).toBeGreaterThan(60);
    expect(Math.max(...stood.map((s) => s.groundDistancePx))).toBe(0);
  });

  it('空地在卡片老远的另一头：待够了一口气走过去，不走到一半掉头跳去窗口底边', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const l = official(seed);
      putAt(l, page(760), 300, 260);
      const seen = watch(l, page(760), 45);
      const down = landed(seen);
      const go = seen.findIndex((s, i) => i > down && moves(s));
      expect((seen[go]?.t ?? 0) - (seen[down]?.t ?? 0), String(seed)).toBeGreaterThan(10);
      expect(seen.slice(down).every((s) => s.stance === 'grounded' && s.vx > -1), String(seed)).toBe(true);
      expect(seen.at(-1)?.x, String(seed)).toBeGreaterThan(840);
    }
  });

  it('要走开时同伴挡在路上：从它头上跳过去，还落在这张卡片上，不从卡片上穿下去', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const l = official(seed);
      putAt(l, page(760), 300, 260);
      const mate = { slotId: 'b', stance: 'grounded', x: 480, y: 520, facing: 1, anchorPlatformId: entityId('card'), bounds: { x: 450, y: 448, width: 60, height: 72 } } as unknown as PetPeerInfo;
      const seen = watch(l, page(760), 45, [mate]);
      expect(Math.max(...seen.map((s) => s.y)), String(seed)).toBeLessThan(521);
      expect(seen.at(-1)?.x, String(seed)).toBeGreaterThan(840);
    }
  });

  it('同伴紧挨着卡片的头、越过它没地方落脚：不走到它跟前一遍遍地看，换个地方就安静下来', () => {
    const snap = createSnapshot({ platforms: [ground, platform('card', { x: 60, y: 520, width: 640, height: 200 }), platform('other', { x: 820, y: 560, width: 400, height: 160 }), title(420)] });
    for (const x of [595, 600, 605, 610]) {
      const mate = { slotId: 'b', stance: 'grounded', x, y: 520, facing: 1, anchorPlatformId: entityId('card'), bounds: { x: x - 42, y: 448, width: 84, height: 72 } } as unknown as PetPeerInfo;
      const l = createMotionLocomotion({ heightPx: 72, paintBox: { above: 1.32, halfWidth: 0.58 }, random: seededRandom(1), params: { climbViewportWalls: false } });
      putAt(l, snap, 300, 400);
      const seen = watch(l, snap, 60, [mate]);
      expect(seen.filter((s, i) => s.stirring && !seen[i - 1]?.stirring).length, String(x)).toBeLessThan(5);
      expect(seen.slice(-20 * 60).some(moves), String(x)).toBe(false);
    }
  });

  it('眼前一处空着的地方都没有，从高处放下来：落稳了也待上十几秒，不一落地就跳去窗口底边', () => {
    const floor = platform('ground', { x: 0, y: 780, width: 390, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false });
    const snap = createSnapshot({ width: 390, height: 780, platforms: [floor, platform('card', { x: 16, y: 420, width: 358, height: 200 })], bareText: [{ x: 16, y: 388, width: 358, height: 20 }] });
    for (let seed = 1; seed <= 4; seed++) {
      const l = official(seed);
      putAt(l, snap, 195, 160);
      const seen = watch(l, snap, 30);
      const down = landed(seen);
      const go = seen.findIndex((s, i) => i > down && moves(s));
      expect(seen[down]?.anchorPlatformId, String(seed)).toBe(entityId('card'));
      expect((seen[go]?.t ?? 30) - (seen[down]?.t ?? 0), String(seed)).toBeGreaterThan(10);
    }
  });

  it('放在窗口底边上、旁边有字：照旧待够了再走，不站一下就挪', () => {
    const low = createSnapshot({ platforms: [{ ...ground, walkableSegments: [[700, 1280]] }, platform('card', { x: 60, y: 200, width: 1160, height: 200 })], bareText: [{ x: 300, y: 760, width: 380, height: 20 }] });
    for (let seed = 1; seed <= 6; seed++) {
      const l = official(seed);
      putAt(l, low, 640, 780);
      const seen = watch(l, low, 7);
      const down = landed(seen);
      expect(seen[down]?.anchorPlatformId).toBe(entityId('ground'));
      expect(seen.slice(down).filter(moves), String(seed)).toEqual([]);
    }
  });

  it('卡片里面、离卡片上沿 24px 的按钮：放在按钮上就站在按钮上，不蹦到卡片顶上', () => {
    const button = platform('button', { x: 300, y: 544, width: 160, height: 44 }, { semantic: 'control' });
    const snap: PageSnapshot = createSnapshot({ platforms: [ground, card], ledges: [button] });
    const l = official();
    carryTo(l, snap, 380, 508);
    expect(watch(l, snap, 1).at(-1)).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('button'), y: 544 });
    // 工具栏里紧贴着边的小按钮还算放在工具栏上
    const tight: PageSnapshot = createSnapshot({ platforms: [ground, card], ledges: [{ ...button, rect: { ...button.rect, y: 526 } }] });
    const k = official();
    carryTo(k, tight, 380, 490);
    expect(watch(k, tight, 1).at(-1)?.y).toBe(520);
  });
});

describe('MotionLocomotion：访客放在贴着窗口上下边的条旁边', () => {
  /** 捏着尾巴尖拎的：脚垂得比手低一大截 */
  const byTail = (): MotionLocomotion => createMotionLocomotion({ heightPx: 72, random: seededRandom(1), params: { climbViewportWalls: false }, holdAt: { up: 1.15, side: 0 }, paintBox: { above: 1.32, halfWidth: 0.58 } });
  /** 拎到 x 处、脚垂在 feet，轻轻放下 */
  const setDown = (l: MotionLocomotion, page: PageSnapshot, x: number, feet: number): void => {
    const vp = viewportFor(page);
    const from = l.getState();
    let y = from.y - 32;
    l.beginDrag(from.x, y);
    for (let i = 0; i < 220; i++) {
      const s = l.getState();
      y += Math.max(-6, Math.min(6, (feet - s.y) * 0.4));
      const u = Math.min(1, i / 80);
      l.moveDrag(from.x + (x - from.x) * u, y, 0, 0);
      l.step(1 / 60, page, [], vp);
    }
    expect(Math.abs(l.getState().y - feet)).toBeLessThan(2);
    l.releaseDrag(0, 0);
  };
  const settled = (l: MotionLocomotion, page: PageSnapshot): MotionLocomotion => {
    l.spawn(page, [], viewportFor(page));
    runUntil(l, page, viewportFor(page), (s) => s.stance === 'grounded' && !s.inTransit, { maxSec: 5 });
    return l;
  };

  const bar = (id: string, y: number, height: number): Partial<PageSnapshot> => ({ occluders: [{ id: entityId(id), scrollParentId: null, rect: { x: 0, y, width: 1280, height }, zOrder: 9, alwaysFront: true, borderRadius: 0 }] });

  it('侧栏紧挨着吸顶页头：不蹿到页头顶上去（头在窗口外面），跳到旁边的卡片上', () => {
    const side = { ...platform('side', { x: 40, y: 130, width: 210, height: 400 }), walkableSegments: [] };
    const cards = [282, 609, 935].map((x, i) => platform(`c${String(i)}`, { x, y: 190, width: 300, height: 310 }));
    const page: PageSnapshot = { ...createSnapshot({ platforms: [ground, platform('promo', { x: 0, y: 0, width: 1280, height: 34 }), side, ...cards], ledges: [platform('header', { x: 0, y: 34, width: 1280, height: 70 })] }), ...bar('header', 34, 70) };
    for (const x of [150, 180, 210]) {
      const l = settled(byTail(), page);
      setDown(l, page, x, 126);
      const seen = watch(l, page, 2);
      expect(seen.some((s) => s.stance === 'grounded' && s.y < 100), String(x)).toBe(false);
      expect(seen.at(-1), String(x)).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('c0') });
    }
  });

  it('底部的 Cookie 条、条里的按钮，后面有正文：站在条的上沿上，不蹦到一两百像素外的正文里', () => {
    const cookie = platform('cookie', { x: 0, y: 720, width: 1280, height: 80 }, { semantic: 'text', isFixed: true, framed: true });
    const ok = platform('ok', { x: 233, y: 738, width: 85, height: 44 }, { semantic: 'control', isFixed: true, perch: 'never', framed: true });
    const text = [560, 640, 700].map((y, i) => platform(`t${String(i)}`, { x: 96, y, width: 700, height: 20 }, { semantic: 'text', perch: 'never' }));
    const card = platform('card', { x: 96, y: 540, width: 764, height: 250 });
    const page: PageSnapshot = { ...createSnapshot({ platforms: [ground, card, ...text, cookie, ok] }), ...bar('cookie', 720, 80) };
    for (const feet of [712, 736]) {
      const l = settled(byTail(), page);
      setDown(l, page, 270, feet);
      expect(watch(l, page, 1.5).at(-1), String(feet)).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('cookie') });
    }
  });

  it('从提示条的下沿挪到斜下方的一列：脚贴着哪条就站哪条，不弹回原来那条', () => {
    const foot = platform('foot', { x: 28, y: 144, width: 1224, height: 1 }, { semantic: 'media' });
    const col = platform('col', { x: 444, y: 172, width: 392, height: 560 });
    const page = createSnapshot({ platforms: [ground, col], ledges: [foot] });
    const l = settled(byTail(), page);
    setDown(l, page, 300, 140);
    expect(watch(l, page, 1).at(-1)?.anchorPlatformId).toBe(entityId('foot'));
    // 再拎起来：脚垂下去一截，手反倒比拎起来时高
    setDown(l, page, 700, 168);
    expect(watch(l, page, 1).at(-1)).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('col') });
  });
});

describe('MotionLocomotion：放下、甩出去，去的是人眼里它该去的地方', () => {
  const floor = platform('floor', { x: 0, y: 900, width: 1440, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false });
  const page = (...platforms: Platform[]): PageSnapshot => createSnapshot({ viewport: { width: 1440, height: 900 }, platforms: [floor, ...platforms] });
  /** 书签精灵的身材：头上还别着一个回形针 */
  const clipped = (seed = 1): MotionLocomotion => createMotionLocomotion({ heightPx: 72, random: seededRandom(seed), params: { climbViewportWalls: false }, paintBox: { above: 1.32, halfWidth: 0.58 } });
  /** 拎起来，手停在 (x, y) */
  const hold = (l: MotionLocomotion, snap: PageSnapshot, x: number, y: number): LocomotionSnapshot => {
    const vp = viewportFor(snap);
    l.spawn(snap, [], vp);
    runUntil(l, snap, vp, (s) => s.stance === 'grounded' && !s.inTransit, { maxSec: 5 });
    l.beginDrag(720, 300);
    let s = l.getState();
    for (let i = 0; i <= 50; i++) {
      const u = Math.min(1, i / 30);
      l.moveDrag(720 + (x - 720) * u, 300 + (y - 300) * u, 0, 0);
      s = l.step(1 / 60, snap, [], vp);
    }
    return s;
  };
  /** 头一回落了地、脚沉实了的样子 */
  const lands = (seen: Frame[]): Frame | undefined => seen[seen.findIndex((s) => s.stance === 'grounded') + 6];
  const wordy = { semantic: 'text', framed: true } as const;
  const shown = platform('frame', { x: 40, y: 576, width: 1360, height: 604 });

  it('卡片上沿顶着一行标题，手放在卡片里头：跳到它的上沿上，不从卡片前面穿过去掉出窗口', () => {
    const snap = page(shown, platform('title', { x: 200, y: 655, width: 736, height: 36 }, { semantic: 'heading', perch: 'never' }), platform('picture', { x: 200, y: 724, width: 492, height: 363 }, wordy));
    for (const y of [745, 760, 775]) {
      const l = clipped();
      hold(l, snap, 300, y);
      l.releaseDrag(0, 0);
      const seen = watch(l, snap, 3);
      expect(lands(seen), String(y)).toMatchObject({ anchorPlatformId: entityId('picture'), y: 724 });
      expect(seen.some((s) => s.flung != null), String(y)).toBe(false);
    }
  });

  it('放在页头下面的大标题上：落在标题下面那张卡片上，不穿过它掉到更下面去', () => {
    const snap = {
      ...page(
        platform('title', { x: 100, y: 93, width: 612, height: 94 }, { semantic: 'heading', perch: 'never' }),
        platform('yellow', { x: 100, y: 273, width: 606, height: 113 }, wordy),
        platform('icon', { x: 127, y: 292, width: 108, height: 75 }, { semantic: 'media', framed: true, perch: 'never' }),
        platform('right', { x: 734, y: 273, width: 606, height: 113 }, wordy),
        platform('big', { x: 100, y: 419, width: 1240, height: 414 }, wordy),
      ),
      ledges: [platform('big:foot', { x: 100, y: 833, width: 1240, height: 0 }, { semantic: 'text', drawn: { sides: false, bottom: false } })],
      occluders: [{ id: entityId('header'), scrollParentId: null, rect: { x: 0, y: 0, width: 1440, height: 68 }, zOrder: 9, alwaysFront: true, borderRadius: 0 }],
    };
    for (const y of [48, 59, 90]) {
      const l = clipped();
      hold(l, snap, 256, y);
      l.releaseDrag(0, 0);
      expect(lands(watch(l, snap, 3)), String(y)).toMatchObject({ anchorPlatformId: entityId('yellow'), y: 273 });
    }
  });

  it('甩出窗口左边：回来站在窗口图的顶上，不横插在它的标题栏里', () => {
    const snap = page(shown, platform('title', { x: 91, y: 89, width: 758, height: 420 }, { semantic: 'heading', perch: 'never' }), platform('bar:foot', { x: 43, y: 621, width: 1354, height: 1 }, { semantic: 'media', framed: true, drawn: { sides: false, bottom: false }, walkableSegments: [[43, 1397]] }));
    for (let seed = 1; seed <= 6; seed++) {
      const l = clipped(seed);
      hold(l, snap, 495, 405);
      l.releaseDrag(-2600, -260);
      const seen = watch(l, snap, 14);
      const back = seen.findIndex((s) => s.flung === 'back');
      expect(back, String(seed)).toBeGreaterThan(0);
      expect(lands(seen.slice(back)), String(seed)).toMatchObject({ anchorPlatformId: entityId('frame'), y: 576 });
    }
  });

  it('拎到窗口左右边外面才松手：从那边出去，从同一边探头回来，不从另一头或底下冒出来', () => {
    const snap = page(shown);
    for (const [x, side] of [[-30, -1], [1470, 1]] as const) {
      const l = clipped();
      hold(l, snap, x, 500);
      l.releaseDrag(0, 0);
      const seen = watch(l, snap, 14);
      const peeks = seen.filter((s) => s.flung === 'peeking');
      expect(peeks.length, String(x)).toBeGreaterThan(30);
      const last = peeks.at(-1);
      expect(side < 0 ? (last?.x ?? 0) < 60 : (last?.x ?? 0) > 1380, `${String(x)} ${String(last?.x)}`).toBe(true);
      expect(last?.y ?? 0).toBeLessThan(700);
      expect(seen.at(-1)).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('frame') });
    }
  });

  it('窗口边上能去的那张，顶上紧挨着一行字：还是从松手的那一边探头跳上去，不从老远的底边冒出来', () => {
    for (const [x, left] of [[1470, 1100], [-30, 40]] as const) {
      const snap = page(platform('near', { x: left, y: 500, width: 300, height: 200 }), platform('words', { x: left, y: 455, width: 300, height: 40 }, { semantic: 'heading', perch: 'never' }));
      const l = clipped();
      hold(l, snap, x, 400);
      l.releaseDrag(0, 0);
      const seen = watch(l, snap, 6);
      const peeks = seen.filter((s) => s.flung === 'peeking');
      expect(peeks.length, String(x)).toBeGreaterThan(30);
      expect(Math.abs((peeks.at(-1)?.x ?? 0) - (x < 0 ? 0 : 1440)), String(x)).toBeLessThan(60);
      expect(lands(seen.slice(seen.findIndex((s) => s.flung === 'back')))).toMatchObject({ anchorPlatformId: entityId('near') });
    }
  });

  it('脚垂在窗口底边下面时松手：从那儿蹦上来，不一帧弹上来半个身子', () => {
    const snap = page(platform('card', { x: 100, y: 300, width: 400, height: 200 }));
    for (const l of [clipped(), official()]) {
      // 手在底边上、底边下面老远：都蹦得上来，不差一线又掉下去
      for (const hand of [898, 925, 950]) {
        let { y } = hold(l, snap, 900, hand);
        expect(y).toBeGreaterThan(910);
        l.releaseDrag(0, 0);
        const seen = watch(l, snap, 1);
        for (const s of seen) {
          expect(Math.abs(s.y - y), String(hand)).toBeLessThan(14);
          y = s.y;
        }
        expect(seen.at(-1), String(hand)).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('floor'), y: 900 });
      }
    }
  });

  it('放在一块自己没有能站的上沿的面板上，底下空着：跳到旁边远一些的卡片上，不穿过面板掉出窗口', () => {
    const snap = page(platform('panel', { x: 44, y: 130, width: 210, height: 160 }, { walkableSegments: [] }), platform('card', { x: 520, y: 230, width: 300, height: 200 }));
    const l = clipped();
    hold(l, snap, 150, 200);
    l.releaseDrag(0, 0);
    const seen = watch(l, snap, 3);
    expect(seen.filter((s) => s.flung)).toEqual([]);
    expect(lands(seen)).toMatchObject({ anchorPlatformId: entityId('card') });
  });

  it('在页头上松手：越过页头跳到远一些的卡片上，不落在贴着窗口顶边的页头上沿、整个身子在窗口外面', () => {
    const snap = page(platform('bar', { x: 0, y: 0, width: 1440, height: 60 }, { drawn: { sides: false, bottom: true } }), platform('card', { x: 420, y: 230, width: 300, height: 200 }));
    for (const x of [10, 40, 70, 100]) {
      const l = clipped();
      hold(l, snap, x, 25);
      l.releaseDrag(0, 0);
      const seen = watch(l, snap, 4);
      expect(seen.filter((s) => s.stance === 'grounded' && s.y < 60), String(x)).toEqual([]);
      expect(lands(seen), String(x)).toMatchObject({ anchorPlatformId: entityId('card') });
    }
  });

  it('从窗口底边探头：头上别着东西的多露一截，露得出整张脸，不只露个回形针', () => {
    const snap = page(shown);
    const feet = (l: MotionLocomotion): number => {
      hold(l, snap, 700, 680);
      l.releaseDrag(100, 2000);
      return watch(l, snap, 14).filter((s) => s.flung === 'peeking').at(-1)?.y ?? NaN;
    };
    // 露出窗口的：从画出来的头顶到窗口底边
    expect(900 - (feet(clipped()) - 72 * 1.32)).toBeGreaterThan(72 * 0.9);
    expect(900 - (feet(official()) - 72)).toBeLessThan(72 * 0.7);
  });

  it('放在压着字、不能久待的地方：报得出还能待多久，一点点数下去；能久待的不报', () => {
    const l = clipped();
    const snap = page(shown, platform('title', { x: 200, y: 505, width: 900, height: 40 }, { semantic: 'heading', perch: 'never' }));
    hold(l, snap, 600, 540);
    l.releaseDrag(0, 0);
    const seen = watch(l, snap, 40);
    const on = seen.filter((s) => s.stance === 'grounded' && s.leavingInSec != null);
    expect(on[0]?.leavingInSec ?? 0).toBeGreaterThan(2);
    expect(on.every((s, i) => i === 0 || (s.leavingInSec ?? 0) <= (on[i - 1]?.leavingInSec ?? 0))).toBe(true);
    const off = seen.findIndex((s) => s.stance === 'grounded' && s.leavingInSec == null && s.t > (on.at(-1)?.t ?? 0) + 3 && !s.inTransit);
    expect(off).toBeGreaterThan(0);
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

  describe('歪着放的卡片：台面那一份只认得出最高的一头，整条上沿在 ledges 里（topLine）', () => {
    const line = { x0: 420, y0: 374, x1: 780, y1: 392 };
    const poster = platform('poster', { x: 416, y: 374, width: 368, height: 213 }, { walkableSegments: [[426, 501]] });
    const slant = { ...poster, rect: { x: 420, y: 374, width: 360, height: 213 }, topLine: line, walkableSegments: [[420, 780]] as const };
    const leaning: PageSnapshot = { ...createSnapshot({ platforms: [ground, card, poster], ledges: [slant] }) };
    const upright: PageSnapshot = { ...createSnapshot({ platforms: [ground, card, { ...poster, rect: { x: 420, y: 380, width: 360, height: 200 }, walkableSegments: [[430, 770]] }] }) };
    const yAt = (x: number): number => line.y0 + ((x - line.x0) / (line.x1 - line.x0)) * (line.y1 - line.y0);
    const onIt = (s: ReturnType<typeof watch>[number]): void => {
      expect([s.stance, s.disturbed ?? null, s.anchorPlatformId]).toEqual(['grounded', null, entityId('poster')]);
    };

    it.each([430, 550, 640, 760])('放在 x=%i：就站在那儿，不蹦到最高的那一头去', (x) => {
      const l = official();
      putAt(l, leaning, x, 366);
      const seen = watch(l, leaning, 6);
      expect(seen.at(-1)).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('poster') });
      expect(seen.at(-1)?.y).toBeCloseTo(yAt(seen.at(-1)?.x ?? 0), 0);
      for (const s of seen) expect(Math.abs(s.x - x)).toBeLessThan(12);
    });

    it.each(['free', 'busy', 'rooted'] as const)('鼠标放上去转正了，又歪回来（%s）：脚下跟着高低几像素，人不走开、不掉下去', (composure) => {
      for (const x of [430, 640, 770]) {
        const l = official();
        putAt(l, leaning, x, 366);
        watch(l, leaning, 2);
        l.setComposure(composure);
        const flat = watch(l, upright, 1);
        flat.forEach(onIt);
        expect(flat.at(-1)?.y).toBe(380);
        const back = watch(l, leaning, 1);
        back.forEach(onIt);
        expect(Math.abs((back.at(-1)?.x ?? 0) - x)).toBeLessThan(14);
      }
    });

    it('从这一头走到那一头：一路踩在歪的上沿上，不停在半路', () => {
      const l = official();
      putAt(l, leaning, 440, 366);
      watch(l, leaning, 2);
      expect(l.moveToPoint(750)).toBe(true);
      const seen = watch(l, leaning, 8);
      seen.forEach(onIt);
      for (const s of seen) expect(Math.abs(s.y - yAt(s.x))).toBeLessThan(1);
      expect(seen.at(-1)?.x).toBeCloseTo(750, 0);
    });

    it('睡在上面：转正、歪回来几回，不横着跳，也不越挪越远', () => {
      const l = official();
      putAt(l, leaning, 640, 366);
      watch(l, leaning, 2);
      l.setComposure('asleep');
      const { x } = watch(l, leaning, 6).at(-1) ?? expect.fail('nothing');
      for (let i = 0; i < 4; i++) for (const page of [upright, leaning]) for (const s of watch(l, page, 0.5)) {
        expect(s.anchorPlatformId).toBe(entityId('poster'));
        expect(Math.abs(s.x - x)).toBeLessThan(4);
      }
    });

    it('窗口窄了，卡片跟着往左收：跟着它走，不留在原处掉下去', () => {
      const l = official();
      putAt(l, leaning, 740, 366);
      watch(l, leaning, 2);
      const [dx, w] = [-150, 250];
      const at = (q: typeof poster): typeof poster => ({ ...q, rect: { ...q.rect, x: q.rect.x + dx, width: w } });
      const narrow: PageSnapshot = { ...createSnapshot({ platforms: [ground, card, { ...at(poster), walkableSegments: [[280, 350]] }], ledges: [{ ...at(slant), topLine: { ...line, x0: 270, x1: 520 }, walkableSegments: [[270, 520]] }] }) };
      const seen = watch(l, narrow, 2);
      seen.forEach(onIt);
      expect(seen.at(-1)?.x).toBeLessThan(520);
    });

    /** 一张歪着的宽卡片，左上角在 (x, y)；上面有一行小字的标签，下面还有一张 */
    const sheet = (x: number, y: number, tilted: boolean, rest: Readonly<Record<string, readonly [number, number, number, number]>>): PageSnapshot => {
      const level = platform('sheet', { x, y, width: 560, height: 200 });
      const lean = { ...level, rect: { x: x - 5, y: y - 15, width: 570, height: 230 }, topLine: { x0: x + 5, y0: y - 15, x1: x + 565, y1: y + 14 }, walkableSegments: [[x + 5, x + 565]] as const };
      const others = Object.entries(rest).map(([id, [left, top, width, height]]) => platform(id, { x: left, y: top, width, height }, height < 20 ? { walkableSegments: [] } : {}));
      return { ...createSnapshot({ platforms: [ground, ...others, tilted ? { ...level, rect: lean.rect, walkableSegments: [[x + 6, x + 60]] } : level], ledges: tilted ? [lean] : [] }), scrollY: 0 };
    };
    const kept = (seen: readonly Frame[]): boolean => seen.every((s) => s.stance === 'grounded' && s.anchorPlatformId === entityId('sheet'));

    it.each(['free', 'asleep'] as const)('边栏一下打开，整栏往旁边让：还在卡片上，不掉下去（%s）', (composure) => {
      const at = (x: number): PageSnapshot => sheet(x, 300, true, { head: [x, 180, 300, 40], next: [x, 580, 560, 90] });
      for (const x of [260, 400, 640]) {
        const l = official();
        putAt(l, at(200), x, 280);
        watch(l, at(200), 2);
        l.setComposure(composure);
        watch(l, at(200), 4);
        // 卡片让开以后脚下还是它，就留在原处；脚下空了的，跟着它过去
        const seen = watch(l, at(330), 2);
        expect(kept(seen), String(x)).toBe(true);
        for (const s of seen.slice(1)) expect(Math.abs(s.y - (285 + ((s.x - 335) / 560) * 29)), String(x)).toBeLessThan(1);
      }
    });

    it('只有它自己去了另一列、和下面那张换了位置：脚下没了，不跟着凭空挪过去', () => {
      const home = sheet(100, 300, true, { next: [100, 580, 560, 90], side: [700, 580, 300, 90] });
      for (const page of [sheet(690, 100, true, { next: [100, 580, 560, 90], side: [700, 580, 300, 90] }), sheet(100, 520, true, { next: [100, 300, 560, 90], side: [700, 580, 300, 90] })]) {
        const l = official();
        putAt(l, home, 400, 280);
        watch(l, home, 2);
        expect(l.getState().anchorPlatformId).toBe(entityId('sheet'));
        const from = l.getState();
        const seen = watch(l, page, 0.5);
        expect(seen.some((s) => s.anchorPlatformId === entityId('sheet'))).toBe(false);
        expect(Math.abs((seen[0]?.x ?? 0) - from.x)).toBeLessThan(5);
      }
    });

    it('没有过渡，一下子歪过去、一下子转正，头顶上紧挨着一行标签：站在哪儿都不掉', () => {
      // 歪了以后外框的上边高出一截，越过了标签；可它没有挪地方
      const at = (tilted: boolean): PageSnapshot => sheet(200, 300, tilted, { label: [200, 288, 560, 8], next: [200, 580, 560, 90] });
      for (const x of [230, 340, 480, 620, 740]) for (const first of [true, false]) {
        const l = official();
        putAt(l, at(first), x, 280);
        watch(l, at(first), 2);
        expect(l.getState().anchorPlatformId, String(x)).toBe(entityId('sheet'));
        expect(kept(watch(l, at(!first), 1)), `${String(x)} ${String(first)}`).toBe(true);
      }
    });

    it('在平着的卡片上原地蹦一下，蹦到一半它歪了：还落回它上面，不穿过去', () => {
      const rest = { next: [200, 580, 560, 90] } as const;
      for (const x of [260, 480, 700]) {
        const l = official();
        putAt(l, sheet(200, 300, false, rest), x, 280);
        watch(l, sheet(200, 300, false, rest), 2);
        l.hop();
        const seen = watch(l, (t) => sheet(200, 300, t > 0.1, rest), 2);
        expect(seen.some((s) => s.stance === 'airborne')).toBe(true);
        expect(seen.at(-1), String(x)).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('sheet') });
      }
    });

    it('倒挂到它下沿再爬回来：从站着的那个角翻下去、翻上来，不往上闪一下，也不横着滑到最高的那一头去', () => {
      const l = official();
      putAt(l, leaning, 740, 366);
      watch(l, leaning, 2);
      const from = l.getState();
      expect(l.hangUnder(entityId('poster'), 740)).toBe(true);
      const down = watch(l, leaning, 6);
      expect(l.getState().stance).toBe('climbing');
      expect(l.navigateToPlatform(entityId('poster'), { x: 740 })).toBe(true);
      const back = watch(l, leaning, 8);
      expect(back.at(-1)).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('poster') });
      const seen = [from, ...down, ...back];
      for (const [i, s] of seen.entries()) expect(Math.hypot(s.x - (seen[i - 1]?.x ?? s.x), s.y - (seen[i - 1]?.y ?? s.y))).toBeLessThan(12);
      expect(Math.min(...down.map((s) => s.y))).toBeGreaterThan(from.y - 1);
      expect(Math.min(...back.map((s) => s.x))).toBeGreaterThan(700);
    });

    it('从低的那一头跳上来：一起跳就往上走，不先往下沉', () => {
      const step = platform('step', { x: 880, y: 470, width: 300, height: 40 });
      const page: PageSnapshot = { ...createSnapshot({ platforms: [ground, step, poster], ledges: [slant] }) };
      const l = official();
      standing(l, page, 'step', 900);
      expect(l.navigateToPlatform(entityId('poster'))).toBe(true);
      const seen = watch(l, page, 6);
      expect(seen.at(-1)).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('poster') });
      expect(Math.max(...seen.map((s) => s.y))).toBeLessThan(471);
    });

    it('迎着高的那一头扔过来：落在它上面，不从中间穿过去', () => {
      const wide = { x0: 200, y0: 380, x1: 1000, y1: 464 };
      const poster2 = platform('wide', { x: 194, y: 380, width: 812, height: 200 }, { walkableSegments: [[204, 240]] });
      const page: PageSnapshot = { ...createSnapshot({ platforms: [ground, poster2], ledges: [{ ...poster2, topLine: wide, walkableSegments: [[200, 1000]] }] }) };
      const lineAt = (x: number): number => wide.y0 + ((x - wide.x0) / (wide.x1 - wide.x0)) * (wide.y1 - wide.y0);
      const random = seededRandom(5);
      for (let i = 0; i < 250; i++) {
        const l = official(i + 1);
        const [x, y, vx, vy] = [450 + random() * 450, 150 + random() * 120, -600 + random() * 300, -200 + random() * 500];
        putAt(l, page, x, y);
        l.beginDrag(x, y);
        l.step(1 / 60, page, [], viewportFor(page));
        l.releaseDrag(vx, vy);
        for (const s of watch(l, page, 1.5)) if (s.stance === 'airborne' && s.x > 220 && s.x < 980) expect(s.y - lineAt(s.x), `${String(i)} 在 ${s.x.toFixed(0)},${s.y.toFixed(0)}`).toBeLessThan(1);
      }
    });

    it('睡在上面，节点重建中间空了几帧：认得出同一处换上的那张，接着睡', () => {
      const l = official();
      putAt(l, leaning, 640, 366);
      watch(l, leaning, 2);
      l.setComposure('asleep');
      const { x, y } = watch(l, leaning, 6).at(-1) ?? expect.fail('nothing');
      watch(l, createSnapshot({ platforms: [ground, card] }), 0.1);
      const again = { id: entityId('again') };
      const seen = watch(l, { ...leaning, platforms: [ground, card, { ...poster, ...again }], ledges: [{ ...slant, ...again }] }, 2);
      expect(seen.at(-1)).toMatchObject({ lying: true, anchorPlatformId: again.id });
      for (const s of seen) expect(Math.hypot(s.x - x, s.y - y)).toBeLessThan(1);
    });

    it('不躲到它后面去：身子照外框裁，头会悬在歪着的上沿外面；正躲着的时候它歪了起来，就不看了', () => {
      const behind = (page: PageSnapshot): PageSnapshot => ({ ...page, occluders: page.platforms.filter((p) => p.id === entityId('poster')).map((p) => ({ id: p.id, scrollParentId: null, rect: p.rect, borderRadius: 0, zOrder: 0, alwaysFront: false })) });
      const shy = createMotionLocomotion({ heightPx: 72, random: seededRandom(1), params: { climbViewportWalls: false }, peekOver: { sink: 0.36, show: 0.4 } });
      putAt(shy, behind(leaning), 740, 366);
      watch(shy, behind(leaning), 2);
      expect(shy.enterPeek(entityId('poster'))).toBe(false);
      watch(shy, behind(upright), 1);
      expect(shy.enterPeek(entityId('poster'))).toBe(true);
      expect(watch(shy, behind(upright), 3).at(-1)?.peekOccluderId).toBe(entityId('poster'));
      expect(watch(shy, behind(leaning), 2).at(-1)).toMatchObject({ stance: 'grounded', peekOccluderId: null });
    });

    it('歪着的那条一截能站的都没有：台面那一份照样算', () => {
      const l = official();
      const none: PageSnapshot = { ...createSnapshot({ platforms: [ground, card, poster], ledges: [{ ...slant, walkableSegments: [] }] }) };
      putAt(l, none, 460, 366);
      expect(watch(l, none, 5).at(-1)).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('poster') });
    });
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

describe('MotionLocomotion：离开这一页（漫游到别的标签页）', () => {
  it('同伴站在卡片的头上、越过它已经到了卡片外头：照平常飞出去走掉，不停在半空又一直往下掉', () => {
    const snap = createSnapshot({ platforms: [ground, platform('card', { x: 300, y: 520, width: 560, height: 200 })] });
    for (const x of [760, 800, 830]) {
      const mate = { slotId: 'b', stance: 'grounded', x, y: 520, facing: 1, anchorPlatformId: entityId('card'), bounds: { x: x - 42, y: 448, width: 84, height: 72 } } as unknown as PetPeerInfo;
      const l = official();
      putAt(l, snap, 500, 480);
      watch(l, snap, 2, [mate]);
      expect(l.exitThroughEdge('right')).toBe(true);
      expect(watch(l, snap, 2.4, [mate]).at(-1)?.roam, String(x)).toBe('gone');
    }
  });
});
