// @vitest-environment node
import { createBookmark } from '@pawge/pet-bookmark';
import { createChameleon } from '@pawge/pet-chameleon';
import { createSheepdogFrom, loadSheepdogModel } from '@pawge/pet-sheepdog';
import { createSimStage, SimPage, withSeededRandom, type SimBlock, type SimFrame, type SimStage } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { thinned } from '../../../pets/sheepdog/test/thinned.js';

const dog = thinned(await loadSheepdogModel());

/** 一帧一帧地演上十来秒；机器忙的时候慢，不等于有错 */
const SLOW_MACHINE_MS = 60_000;
const FPS = 60;
const PEEK = 'x-peekUp';
const HANDOFF = { yRatio: 0.5, vxSign: 1, enterEdge: 'left', liveDrives: { energy: 60, mood: 60, affinity: 20, curiosity: 40 } } as const;

interface Visit {
  readonly seed?: number;
  readonly hostCue?: string | null;
  /** 窗口过这么多秒才认得出来：真的网页要扫一会儿，机器越慢越晚 */
  readonly late?: number;
  /** 刷新、从别的页翻过来的：上一页把心情接力了过来 */
  readonly carried?: boolean;
  /** 只有书签精灵：没有同伴替它打招呼 */
  readonly alone?: boolean;
  /** 牧羊犬也来，三只都在，官网就是这样 */
  readonly three?: boolean;
  /** 手机那么窄：两只挤在同一扇窄窗口上 */
  readonly phone?: boolean;
  /** 往下滚了这么多：窗口的上沿在屏幕上面，或者紧挨着吸顶的页头，看得见的是另一块 */
  readonly scrolled?: number;
  readonly seconds?: number;
  readonly then?: (st: SimStage) => Promise<void>;
}

/** 官网首页那样的一页：一扇窗口标了 data-pawge-cue="peek"，宠物打开网页时都落在它的上沿 */
async function arrive({ seed = 1, hostCue = 'peek', late = 0, carried = false, alone = false, three = false, phone = false, scrolled = 0, seconds = 6, then }: Visit): Promise<{ readonly bookmark: SimFrame[]; readonly chameleon: SimFrame[]; readonly sheepdog: SimFrame[] }> {
  return withSeededRandom(seed, async () => {
    const win: SimBlock = { rect: phone ? { x: 15, y: 450, width: 360, height: 1400 } : { x: 36, y: 450, width: 1294, height: 900 }, over: { perch: 'preferred', hostCue } };
    const blocks: Record<string, SimBlock> = { window: win, ...(scrolled > 0 ? { band: { rect: { x: 0, y: 1300, width: 1366, height: 700 } } } : {}) };
    const page = new SimPage({ width: phone ? 390 : 1366, height: 860, header: 64, blocks: late > 0 ? {} : blocks });
    if (scrolled > 0) page.scrollTo(scrolled, 0);
    const st = await createSimStage({ page, pets: [() => createBookmark(), ...(alone ? [] : [() => createChameleon()]), ...(three ? [() => createSheepdogFrom(dog)] : [])], fps: FPS });
    if (carried) for (const p of st.pets) p.command({ type: 'roamEnter', handoff: { petId: p.pet.meta.id, ...HANDOFF } });
    if (late > 0) {
      await st.run(late);
      for (const [id, b] of Object.entries(blocks)) page.blocks.set(id, b);
    }
    if (then) await then(st);
    else await st.run(seconds);
    const [bookmark = [], chameleon = [], sheepdog = []] = st.pets.map((p) => [...p.frames]);
    st.dispose();
    return { bookmark, chameleon, sheepdog };
  });
}

/** 看得见的头一帧：还在窗口下面等着的不算 */
const shownFrom = (frames: ReadonlyArray<SimFrame>): number => frames.findIndex((f) => f.stance !== 'airborne' || (f.y < 860 && f.x > 0));
/** 探头从头演了几遍 */
const peeks = (frames: ReadonlyArray<SimFrame>): number => frames.filter((f, i) => f.pose === PEEK && frames[i - 1]?.pose !== PEEK).length;

describe('打开网页时从窗口边探头（data-pawge-cue="peek"）', { timeout: SLOW_MACHINE_MS }, () => {
  it.each([
    ...[1, 2, 3].map((seed) => ['窗口一开始就认出来了', { seed }] as [string, Visit]),
    ...[1, 2, 3].map((seed) => ['窗口晚一会儿才认出来', { seed, late: 0.05 * 3 ** (seed - 1) }] as [string, Visit]),
    ['刷新、从别的页翻过来', { carried: true }] as [string, Visit],
    ...[1, 2].map((seed) => ['刷新，窗口又晚一会儿才认出来', { seed, carried: true, late: 0.15 * seed }] as [string, Visit]),
  ])('%s（%o）：露面的头一帧就在窗口后面，探完头原地站起来，再打招呼；变色龙等它亮完相', async (_, visit) => {
    const { bookmark, chameleon } = await arrive(visit);
    const from = shownFrom(bookmark);
    const first = bookmark[from];
    if (!first) throw new Error('一直没露面');
    expect(first.pose).toBe(PEEK);
    expect(first.t).toBeLessThan((visit.late ?? 0) + 0.1);
    const up = bookmark.findIndex((f, i) => i > from && f.pose !== PEEK);
    const at = bookmark[up]?.t ?? 0;
    expect(at - first.t).toBeGreaterThan(2.5);
    expect(at - first.t).toBeLessThan(4);
    expect(bookmark.slice(from, up).every((f) => f.x === first.x && f.y === first.y)).toBe(true);
    expect(peeks(bookmark)).toBe(1);
    const spoke = [...bookmark, ...chameleon].filter((f) => f.said !== null).map((f) => f.t);
    expect(Math.min(...spoke)).toBeGreaterThanOrEqual(at - 0.02);
    // 变色龙也在台面上出场，不从屏幕边上跳进来
    const calm = chameleon.slice(shownFrom(chameleon)).filter((f) => f.t < at);
    expect(calm.every((f) => !['wave', 'walk', 'jump', 'fall', 'land'].includes(f.pose))).toBe(true);
  });

  it.each([{}, { late: 0.2 }])('没标的网页上，谁也不探头（%o）', async (visit) => {
    const { bookmark, chameleon } = await arrive({ ...visit, hostCue: null });
    expect(peeks([...bookmark, ...chameleon])).toBe(0);
  });

  it.each([{}, { late: 0.2 }])('没标的网页上，接力过来的照旧从屏幕边上跳进来（%o）', async (visit) => {
    const { bookmark } = await arrive({ ...visit, hostCue: null, carried: true });
    expect(bookmark[shownFrom(bookmark)]?.stance).toBe('airborne');
    expect(peeks(bookmark)).toBe(0);
  });

  it.each([
    ['手机，窗口晚一会儿才认出来', { phone: true, late: 0.15 }],
    ['手机，窗口晚了半秒才认出来', { phone: true, late: 0.5 }],
    ['手机，从别的页翻过来', { phone: true, carried: true }],
    ['手机，从别的页翻过来，窗口又晚一会儿才认出来', { phone: true, carried: true, late: 0.1 }],
    ['没标的窄卡片，晚一会儿才认出来', { phone: true, late: 0.2, hostCue: null }],
  ] as Array<[string, Visit]>)('两只一起到（%s）：各站各的，不叠在一起', async (_, visit) => {
    for (let seed = 1; seed <= 12; seed++) {
      const { bookmark, chameleon } = await arrive({ ...visit, seed, seconds: 0.5 });
      const both = bookmark.findIndex((f, i) => f.stance === 'grounded' && chameleon[i]?.stance === 'grounded');
      const apart = Math.abs((bookmark[both]?.x ?? NaN) - (chameleon[both]?.x ?? NaN));
      expect(apart, `seed ${String(seed)}`).toBeGreaterThan(70);
    }
  });

  it.each([{}, { late: 0.2 }, { phone: true }, { phone: true, late: 0.15 }, { phone: true, carried: true }])('三只一起到（%o）：都露面，站定以后谁也不叠着谁', async (visit) => {
    for (let seed = 1; seed <= 4; seed++) {
      const all = Object.values(await arrive({ ...visit, seed, three: true, seconds: 9 }));
      const end = all.map((frames) => frames.at(-1));
      expect(end.every((f) => f?.stance !== 'airborne'), `seed ${String(seed)}`).toBe(true);
      const xs = end.map((f) => f?.x ?? NaN).sort((a, b) => a - b);
      expect(Math.min(...xs.slice(1).map((x, i) => x - (xs[i] ?? NaN))), `seed ${String(seed)}：${xs.map(Math.round).join('、')}`).toBeGreaterThan(50);
    }
  });

  it.each([{ scrolled: 700 }, { scrolled: 700, late: 0.2 }, { scrolled: 350 }, { scrolled: 350, late: 0.2 }])('刷新时页面停在下面，窗口的上沿看不见、紧挨着吸顶的页头（%o）：没处亮相，照旧从屏幕边上跳进来', async (visit) => {
    const { bookmark, chameleon } = await arrive({ ...visit, carried: true });
    for (const frames of [bookmark, chameleon]) {
      const first = frames[shownFrom(frames)];
      expect(first?.stance).toBe('airborne');
      // 上一页从左边交过来的：挨着左边进来（两只错开站），不从中间的屏幕底下冒出来
      expect(first?.x).toBeLessThan(250);
    }
    expect(peeks(bookmark)).toBe(0);
  });

  it.each(['left', 'right'] as const)('从%s边走出去又回来：露面的头一帧就在窗口后面，不先站出来一下', async (edge) => {
    let back = 0;
    const { bookmark } = await arrive({
      then: async (st) => {
        await st.run(6);
        for (const p of st.pets) p.command({ type: 'roamExit', edge });
        await st.run(6);
        back = st.timeSec();
        for (const p of st.pets) p.command({ type: 'roamEnter', handoff: { petId: p.pet.meta.id, ...HANDOFF, enterEdge: edge } });
        await st.run(1);
      },
    });
    const again = bookmark.filter((f) => f.t > back);
    expect(again.every((f) => f.pose === PEEK)).toBe(true);
  });

  it('页面还没认全就又被叫去别的标签页：走了就走了，不留下来探头', async () => {
    const { bookmark } = await arrive({
      carried: true,
      late: 0.1,
      then: async (st) => {
        st.page.blocks.delete('window');
        await st.run(0.1);
        for (const p of st.pets) p.command({ type: 'roamExit', edge: 'right' });
        await st.run(0.1);
        st.page.blocks.set('window', { rect: { x: 36, y: 450, width: 1294, height: 900 }, over: { perch: 'preferred', hostCue: 'peek' } });
        await st.run(3);
      },
    });
    expect(peeks(bookmark)).toBe(0);
  });

  it('正探着头，窗口变窄、把它挤到了圆角边上：马上站出来，不留半个身子悬在角外面', async () => {
    let narrowed = 0;
    const { bookmark } = await arrive({
      alone: true,
      then: async (st) => {
        await st.run(1);
        const x = st.pets[0]?.now().x ?? 0;
        narrowed = st.timeSec();
        st.page.width = x + 30;
        st.page.blocks.set('window', { rect: { x: 36, y: 450, width: x - 32, height: 900 }, over: { perch: 'preferred', hostCue: 'peek' } });
        await st.run(5);
      },
    });
    expect(bookmark.filter((f) => f.t > narrowed + 0.1 && f.pose === PEEK)).toHaveLength(0);
    expect(bookmark.filter((f) => f.said === 'line.hello.first')).toHaveLength(1);
  });

  it('探到一半被拎起来：不在半空里打招呼，放下站好了再打', async () => {
    const { bookmark } = await arrive({
      alone: true,
      then: async (st) => {
        const [p] = st.pets;
        if (!p) throw new Error('没有宠物');
        await st.run(2);
        const { x, y } = p.now();
        p.touch({ type: 'grabStart', x, y: y - 30 });
        await st.run(1, () => {
          p.touch({ type: 'dragMove', x, y: y - 120, dx: 0, dy: 0 });
        });
        p.touch({ type: 'throwRelease', x, y: y - 120, vx: 0, vy: 0 });
        await st.run(8);
      },
    });
    const hello = bookmark.filter((f) => f.said === 'line.hello.first');
    expect(hello).toHaveLength(1);
    expect(hello[0]?.stance).toBe('grounded');
  });

  it.each([
    ['被叫到旁边一点', (st: SimStage): unknown => st.pets[0]?.command({ type: 'goToPoint', x: st.pets[0].now().x + 30, y: 450 })],
    ['弹窗开了又关', (st: SimStage): unknown => st.pets[0]?.fw.setSafety('yieldModal')],
  ] as const)('探到一半%s：就此作罢，不缩回去从头再探', async (_, disturb) => {
    const { bookmark } = await arrive({
      then: async (st) => {
        await st.run(1.6);
        disturb(st);
        await st.run(0.8);
        st.pets[0]?.fw.setSafety('normal');
        await st.run(5);
      },
    });
    expect(peeks(bookmark)).toBe(1);
  });
});
