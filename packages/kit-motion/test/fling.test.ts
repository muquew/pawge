import type { LocomotionSnapshot, PageSnapshot, PetPeerInfo } from '@pawge/contracts';
import { createSnapshot, entityId, platform, seededRandom } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createMotionLocomotion, FLING_SPEED, type MotionLocomotion } from '../src/index.js';
import { peer, runUntil, viewportFor } from './helpers.js';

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

  describe('大标题铺满了左边三分之二，不压字的只剩右边一截', () => {
    const title = platform('title', { x: 80, y: 440, width: 760, height: 60 }, { semantic: 'heading', perch: 'never' });
    const titled = createSnapshot({ platforms: [ground, card, title] });
    const front = (seen: LocomotionSnapshot[]): LocomotionSnapshot | undefined => seen.filter((s) => s.flung === 'peeking').at(-1);

    it('从左边扔出去的还从左边回来，不从屏幕另一头的底边冒出来；站一小会儿再自己挪开', () => {
      for (let seed = 1; seed <= 6; seed++) {
        const l = official(seed);
        held(l, titled, 300, 300);
        l.releaseDrag(-2000, -200);
        const seen = watch(l, titled, 25);
        expect(phases(seen), String(seed)).toEqual(['flying', 'out', 'peeking', 'back', null]);
        expect(front(seen)?.x, String(seed)).toBeLessThan(40);
        const down = seen.findIndex((s, i) => i > 0 && seen[i - 1]?.flung === 'back' && s.stance === 'grounded');
        expect(seen[down]?.x, String(seed)).toBeLessThan(300);
        // 落稳了先站一会儿，再走到不压字的地方去
        expect(seen.slice(down, down + 120).every((s) => Math.abs(s.x - (seen[down]?.x ?? 0)) < 5), String(seed)).toBe(true);
        expect(seen.at(-1)?.stance).toBe('grounded');
        expect(seen.at(-1)?.x, String(seed)).toBeGreaterThan(840);
      }
    });

    it('底下没东西接着、从底边掉出去的：就在掉出去的地方附近冒头', () => {
      const l = official(2);
      held(l, titled, 300, 700);
      l.releaseDrag(0, 0);
      const seen = watch(l, titled, 8);
      expect(Math.max(...seen.map((s) => Math.abs(s.x - 300)).slice(0, 4 * 60))).toBeLessThan(200);
      expect(seen[4 * 60]).toMatchObject({ stance: 'grounded', anchorPlatformId: entityId('card') });
    });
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

describe('MotionLocomotion：被扔出去以后，半路上又出了别的事', () => {
  const small = platform('card', { x: 60, y: 520, width: 380, height: 200 });
  const open = createSnapshot({ platforms: [ground, small] });
  /** 扔出去，一直等到 phase 那一步 */
  const until = (phase: 'out' | 'peeking', vx: number, vy: number, seed = 1): MotionLocomotion => {
    const l = official(seed);
    held(l, open, 800, 300);
    l.releaseDrag(vx, vy);
    runUntil(l, open, viewportFor(open), (s) => s.flung === phase, { maxSec: 12 });
    expect(l.getState().flung).toBe(phase);
    return l;
  };

  it.each([['底边', 60, 2300], ['右边', 2000, -200]] as const)('在%s探着头的时候访客点名要它过去：直接跳进来，不冻在窗口边上', (_, vx, vy) => {
    for (const after of [0.1, 0.8, 1.5]) {
      const l = until('peeking', vx, vy);
      watch(l, open, after);
      expect(l.navigateToPlatform(entityId('card'))).toBe(true);
      const seen = watch(l, open, 4);
      expect([seen.at(-1)?.stance, seen.at(-1)?.anchorPlatformId], String(after)).toEqual(['grounded', entityId('card')]);
    }
  });

  it('在外面缓着的时候窗口变大了：跟着挪到新的窗口外面，不停在画面当中', () => {
    const land = createSnapshot({ platforms: [platform('ground', { x: 0, y: 390, width: 844, height: 0 }, { semantic: 'edge' }), platform('card', { x: 20, y: 250, width: 800, height: 100 })], width: 844, height: 390 });
    const port = createSnapshot({ platforms: [platform('ground', { x: 0, y: 844, width: 390, height: 0 }, { semantic: 'edge' }), platform('card', { x: 20, y: 300, width: 350, height: 100 })], width: 390, height: 844 });
    const l = official();
    held(l, land, 300, 155);
    l.releaseDrag(2000, -200);
    runUntil(l, land, viewportFor(land), (s) => s.flung === 'out', { maxSec: 4 });
    const seen = watch(l, port, 14);
    const waiting = seen.filter((s) => s.flung === 'out').slice(1);
    expect(waiting.length).toBeGreaterThan(60);
    for (const s of waiting) expect(s.y - 80).toBeGreaterThan(844);
    expect([seen.at(-1)?.stance, seen.at(-1)?.anchorPlatformId]).toEqual(['grounded', entityId('card')]);
  });

  it.each([['out', 'left'], ['out', 'right'], ['peeking', 'left'], ['peeking', 'right']] as const)('%s 的时候让它从%s边走掉：本来就在外面，不再走回画面里', (phase, edge) => {
    const l = until(phase, 2000, -200);
    expect(l.exitThroughEdge(edge)).toBe(true);
    const seen = watch(l, open, 5);
    expect(seen[1]?.roam).toBe('gone');
    for (const s of seen.slice(1)) expect(s.x < -30 || s.x > 1310 || s.y - 80 > 800).toBe(true);
  });

  it('满屏都是字、没有它站得住的地方：也回到画面里来，不会从此不见了', () => {
    const words = createSnapshot({ width: 390, height: 700, platforms: [platform('ground', { x: 0, y: 700, width: 390, height: 0 }, { semantic: 'edge' })], bareText: Array.from({ length: 27 }, (_, i) => ({ x: 16, y: i * 26, width: 358, height: 20 })) });
    const l = official();
    held(l, words, 200, 300);
    l.releaseDrag(2000, -200);
    const back = watch(l, words, 60).slice(20 * 60);
    expect(back.filter((s) => s.x > 0 && s.x < 390 && s.y > 0 && s.y - 40 < 700).length / back.length).toBeGreaterThan(0.9);
  });

  it('满屏的段落都是看得见边的台面、头顶却全压着字（手机上的文章页）：被扔出去的回来就留下，不站几秒又自己跳出画去', () => {
    const words = { semantic: 'text', climbLeft: false, climbRight: false } as const;
    const floor = platform('ground', { x: 0, y: 780, width: 390, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false });
    const article = createSnapshot({ width: 390, height: 780, platforms: [floor, ...Array.from({ length: 6 }, (_, i) => platform(`p${i}`, { x: 20, y: 40 + i * 125, width: 350, height: 110 }, words))] });
    for (const vx of [2000, -2000]) for (let seed = 1; seed <= 2; seed++) {
      const l = official(seed);
      held(l, article, 195, 300);
      l.releaseDrag(vx, -200);
      const seen = watch(l, article, 60);
      const down = seen.findIndex((s, i) => i > 0 && seen[i - 1]?.flung === 'back' && s.stance === 'grounded');
      expect(down, `${vx} ${seed}`).toBeGreaterThan(0);
      expect(seen.slice(down).every((s) => s.x > 0 && s.x < 390 && s.y > 0 && s.y <= 780), `${vx} ${seed}`).toBe(true);
    }
  });

  it('探着头的时候访客点名要它去一张上沿压着字的卡片：跳进来接着走过去，不忘了', () => {
    const demo = createSnapshot({
      platforms: [
        ground,
        platform('near', { x: 60, y: 520, width: 400, height: 200 }),
        platform('demo', { x: 520, y: 480, width: 320, height: 200 }),
        platform('clear', { x: 900, y: 560, width: 300, height: 160 }),
        platform('title', { x: 60, y: 440, width: 400, height: 60 }, { semantic: 'heading', perch: 'never' }),
        platform('caption', { x: 520, y: 440, width: 320, height: 24 }, { semantic: 'heading', perch: 'never' }),
      ],
    });
    for (let seed = 1; seed <= 2; seed++) {
      const l = official(seed);
      held(l, demo, 300, 300);
      l.releaseDrag(-2000, -200);
      runUntil(l, demo, viewportFor(demo), (s) => s.flung === 'peeking', { maxSec: 12 });
      watch(l, demo, 0.8);
      expect(l.getState().x, String(seed)).toBeLessThan(40);
      expect(l.navigateToPlatform(entityId('demo'), { overContent: true })).toBe(true);
      const { ok } = runUntil(l, demo, viewportFor(demo), (s) => s.stance === 'grounded' && s.anchorPlatformId === entityId('demo'), { maxSec: 8 });
      expect(ok, String(seed)).toBe(true);
    }
  });

  describe('近处那块压着的不只是字：不去那儿，换一处回来', () => {
    /** 从左边扔出去以后头一个落脚的地方 */
    const landed = (snap: PageSnapshot, seed: number, y: number): LocomotionSnapshot | undefined => {
      const l = official(seed);
      held(l, snap, 300, y);
      l.releaseDrag(-2000, -200);
      const seen = watch(l, snap, 20);
      return seen.find((s, i) => i > 0 && seen[i - 1]?.flung === 'back' && s.stance === 'grounded');
    };

    it('站上去头会藏在页头后面的', () => {
      const header = { id: entityId('header'), scrollParentId: null, rect: { x: 0, y: 0, width: 1280, height: 64 }, borderRadius: 0, zOrder: 10, alwaysFront: true };
      const snap = createSnapshot({ platforms: [ground, platform('picture', { x: 40, y: 100, width: 800, height: 360 }, { semantic: 'media' }), platform('far', { x: 900, y: 560, width: 320, height: 160 })], occluders: [header] });
      for (let seed = 1; seed <= 3; seed++) expect(landed(snap, seed, 600)?.anchorPlatformId, String(seed)).toBe(entityId('far'));
    });

    it.each(['keepClear', 'input'] as const)('身子会挡着留白区、输入框的（%s）', (kind) => {
      const snap = createSnapshot({ platforms: [ground, card], avoidZones: [{ id: entityId('zone'), rect: { x: 60, y: 440, width: 780, height: 70 }, reason: kind }] });
      for (let seed = 1; seed <= 3; seed++) expect(landed(snap, seed, 300)?.x, String(seed)).toBeGreaterThan(870);
    });
  });

  it('轻轻放空了、自己掉出底边的，掉多少回都一样快就回来；被扔的才一回比一回久', () => {
    const l = official(5);
    held(l, open, 800, 700);
    const away: number[] = [];
    for (let n = 0; n < 6; n++) {
      l.releaseDrag(0, 0);
      const seen = watch(l, open, 12);
      away.push(sec(seen, 'out'));
      expect(seen.at(-1)?.stance, String(n)).toBe('grounded');
      l.beginDrag(800, 700);
      watch(l, open, 0.3);
    }
    expect(Math.max(...away)).toBeLessThan(1.6);
  });

  it('同伴一直停在半空、总也不落：最多等一会儿，不在外面等一辈子', () => {
    const l = until('out', 2000, -200);
    const vp = viewportFor(open);
    const hovering: PetPeerInfo = { ...peer('b', l.getState()), x: 640, y: 300, stance: 'airborne', landing: null };
    const { ok } = runUntil(l, open, vp, (s) => s.stance === 'grounded' && s.x > 0 && s.x < 1280, { maxSec: 25, peers: [hovering] });
    expect(ok).toBe(true);
  });

  it('落在一张还没扫描完的空页面上：不再说自己正被扔着', () => {
    const l = official();
    held(l, open, 800, 300);
    l.releaseDrag(500, 1200);
    watch(l, createSnapshot({ platforms: [] }), 5);
    expect(l.getState().flung ?? null).toBe(null);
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

  it('站在只有访客放得上去的小按钮上，访客叫它"过来"、它原地蹦一下：还落回按钮上，不穿过去', () => {
    const chip = platform('chip', { x: 760, y: 400, width: 60, height: 28 }, { semantic: 'control', climbLeft: false, climbRight: false });
    const snap = createSnapshot({ platforms: [ground, card], ledges: [chip] });
    const l = official();
    held(l, snap, 790, 360);
    l.releaseDrag(0, 0);
    runUntil(l, snap, viewportFor(snap), (s) => s.stance === 'grounded', { maxSec: 3 });
    expect(l.getState().anchorPlatformId).toBe(entityId('chip'));
    l.hop();
    const seen = watch(l, snap, 1.5);
    expect(seen.some((s) => s.stance === 'airborne')).toBe(true);
    expect([seen.at(-1)?.stance, seen.at(-1)?.anchorPlatformId]).toEqual(['grounded', entityId('chip')]);
  });
});
