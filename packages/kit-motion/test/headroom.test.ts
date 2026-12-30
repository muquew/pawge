import type { PageSnapshot } from '@pawge/contracts';
import { createSnapshot, entityId, platform } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { hangSpots, pastBackdrops, withHeadroom } from '../src/surfaces.js';

const ground = platform('ground', { x: 0, y: 800, width: 412, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false });
const words = { climbLeft: false, climbRight: false } as const;

function segsOf(snap: PageSnapshot, id: string): ReadonlyArray<readonly [number, number]> {
  const p = snap.platforms.find((q) => q.id === entityId(id));
  if (!p) throw new Error(`no ${id}`);
  return p.walkableSegments;
}

/** 区段里有没有哪一截盖住 [a, b] 里的某个点 */
function covers(segs: ReadonlyArray<readonly [number, number]>, a: number, b: number): boolean {
  return segs.some(([x0, x1]) => x1 > a && x0 < b);
}

describe('withHeadroom：站上去整个画出来的身子都不压字、不跨卡片边', () => {
  it('按画出来的身高算：代码块末行离台面 86px，碰撞身高 72 够不着，回形针顶上 95 就够得着', () => {
    const snap = createSnapshot({
      width: 412,
      platforms: [ground, platform('code', { x: 40, y: 300, width: 160, height: 84 }, { semantic: 'code', ...words }), platform('shelf', { x: 20, y: 470, width: 372, height: 120 })],
    });
    expect(covers(segsOf(withHeadroom(snap, 72, 27), 'shelf'), 60, 180)).toBe(true);
    const tall = segsOf(withHeadroom(snap, 95, 42), 'shelf');
    expect(covers(tall, 20, 200 + (42 + 4) - 1)).toBe(false);
    expect(covers(tall, 240, 392)).toBe(true);
  });

  it('窗口下沿：图片前面不站，去旁边空着的地方；整个窗口都是图时照样站', () => {
    const at = (x: number, width: number): PageSnapshot => createSnapshot({ width: 412, platforms: [ground, platform('shot', { x, y: 300, width, height: 700 }, { semantic: 'media' })] });
    const segs = segsOf(withHeadroom(at(20, 180), 95, 42), 'ground');
    expect(covers(segs, 0, 200 + 42 + 4 - 1)).toBe(false);
    expect(covers(segs, 260, 412)).toBe(true);
    expect(covers(segsOf(withHeadroom(at(0, 412), 95, 42), 'ground'), 150, 250)).toBe(true);
    // 旁边只剩一条缝、站不下整个身子：等于没得挑
    expect(covers(segsOf(withHeadroom(at(0, 360), 95, 42), 'ground'), 150, 250)).toBe(true);
  });

  it('窗口底部贴着总在最前的条（手机标签栏、一行高的 Cookie 条）：它挡着的那一截窗口下沿不站，条的上沿照样站', () => {
    const at = (x: number, y: number, width: number, height: number): PageSnapshot => ({
      ...createSnapshot({ width: 1440, platforms: [platform('ground', { x: 0, y: 800, width: 1440, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false }), platform('bar', { x, y, width, height }, { isFixed: true })] }),
      occluders: [{ id: entityId('bar'), scrollParentId: null, rect: { x, y, width, height }, borderRadius: 0, zOrder: 9, alwaysFront: true }],
    });
    for (const h of [48, 56, 84]) {
      const out = withHeadroom(at(0, 800 - h, 1440, h), 95, 42);
      expect(segsOf(out, 'ground'), String(h)).toEqual([]);
      expect(covers(segsOf(out, 'bar'), 300, 900), String(h)).toBe(true);
    }
    // 浮在中间、离底边还有一点的提示条：两边空着的地方照样站，留出半个身宽
    const toast = segsOf(withHeadroom(at(420, 730, 600, 54), 95, 42), 'ground');
    expect(covers(toast, 420 - 46 + 1, 1020 + 46 - 1)).toBe(false);
    expect(covers(toast, 0, 300) && covers(toast, 1100, 1440)).toBe(true);
    // 吸顶的页头和它不相干
    expect(covers(segsOf(withHeadroom(at(0, 0, 1440, 64), 95, 42), 'ground'), 0, 1440)).toBe(true);
  });

  it('留白区（演示卡片、页头）在台面上方一个身高里：身子不伸进去，正下方那截不站（不然挡住里面的按钮）', () => {
    const snap = createSnapshot({
      width: 412,
      platforms: [ground, platform('status', { x: 20, y: 560, width: 372, height: 20 }, { semantic: 'text', ...words })],
      avoidZones: [{ id: entityId('card'), rect: { x: 20, y: 300, width: 200, height: 230 }, reason: 'keepClear' }],
    });
    const segs = segsOf(withHeadroom(snap, 95, 42), 'status');
    expect(covers(segs, 20, 220 + 42 + 4 - 1)).toBe(false);
    expect(covers(segs, 280, 392)).toBe(true);
    // 离得比身子还高：照样站
    const far: PageSnapshot = { ...snap, avoidZones: [{ id: entityId('card'), rect: { x: 20, y: 300, width: 200, height: 150 }, reason: 'keepClear' }] };
    expect(covers(segsOf(withHeadroom(far, 95, 42), 'status'), 20, 220)).toBe(true);
  });

  it('卡片里离上沿只有 22px 的标题：站上去上半身从卡片顶上探出去，整段不站；卡片上沿照样站', () => {
    const snap = createSnapshot({
      width: 412,
      platforms: [ground, platform('card', { x: 20, y: 445, width: 177, height: 184 }), platform('npm', { x: 40, y: 467, width: 34, height: 26 }, { semantic: 'heading', ...words })],
    });
    const out = withHeadroom(snap, 95, 42);
    expect(segsOf(out, 'npm')).toEqual([]);
    expect(segsOf(out, 'card')).toEqual([[20, 197]]);
  });

  it('紧挨在上一张卡片下面的台面：身子会盖住那张卡片的下半截，正下方不站', () => {
    const snap = createSnapshot({
      width: 412,
      platforms: [ground, platform('upper', { x: 20, y: 173, width: 180, height: 255 }), platform('lower', { x: 20, y: 445, width: 372, height: 184 })],
    });
    const segs = segsOf(withHeadroom(snap, 95, 42), 'lower');
    expect(covers(segs, 20, 200 + (42 + 4) - 1)).toBe(false);
    expect(covers(segs, 240, 392)).toBe(true);
  });

  it('大卡片深处的段落：卡片从头到脚包住身子，只有贴着卡片左右竖边的那一点不站', () => {
    const snap = createSnapshot({
      width: 412,
      platforms: [ground, platform('big', { x: 20, y: 100, width: 372, height: 600 }), platform('para', { x: 40, y: 400, width: 332, height: 60 }, { ...words })],
    });
    const segs = segsOf(withHeadroom(snap, 95, 42), 'para');
    expect(segs).toHaveLength(1);
    // 身子左右各让画出来的半身宽再多 4px，不跨出卡片的竖边
    expect(segs[0]?.[0]).toBeCloseTo(20 + (42 + 4));
    expect(segs[0]?.[1]).toBeCloseTo(392 - (42 + 4));
  });

  it('头顶伸进上面那行字的行框底下几像素不算压字（行框下沿是下行笔画的空）；再多就算', () => {
    const para = (bottom: number) =>
      createSnapshot({
        width: 412,
        platforms: [ground, platform('para', { x: 40, y: bottom - 100, width: 300, height: 100 }, { semantic: 'text', ...words }), platform('code', { x: 40, y: 500, width: 330, height: 50 }, { semantic: 'code', ...words })],
      });
    // 身子 95 高：头顶在 405。段落字框底在 407（伸进去 2px）照样能站，在 412（7px）就不站
    expect(segsOf(withHeadroom(para(407), 95, 42), 'code')).toEqual([[40, 370]]);
    expect(covers(segsOf(withHeadroom(para(412), 95, 42), 'code'), 40, 340 + 42 + 4 - 1)).toBe(false);
  });

  it('窗口边上只露出窄窄一条的台面（被大图占去、只剩卡片旁边十几像素）：站上去半个身子在窗口外面，不站；够宽的照样', () => {
    const at = (...segs: Array<readonly [number, number]>): PageSnapshot => createSnapshot({ width: 390, platforms: [ground, platform('foot', { x: 0, y: 536, width: 390, height: 0 }, { walkableSegments: segs, ...words })] });
    expect(segsOf(withHeadroom(at([0, 16], [374, 390]), 95, 42), 'foot')).toEqual([]);
    expect(segsOf(withHeadroom(at([0, 60], [330, 390]), 95, 42), 'foot')).toEqual([[0, 60], [330, 390]]);
    // 只伸进来半个身宽多一点：脚踩在最靠里的那头，身子还是探到窗口外面
    expect(segsOf(withHeadroom(at([0, 50], [340, 390]), 95, 42), 'foot')).toEqual([]);
  });

  it('上面那块只画了顶上一道线：它看不见的下沿和两侧不用绕开；画了下沿的照样绕', () => {
    const at = (drawn?: { sides: boolean; bottom: boolean }): PageSnapshot =>
      createSnapshot({ width: 1440, platforms: [ground, platform('row', { x: 100, y: 330, width: 1240, height: 150 }, { drawn, framed: true, ...words }), platform('line', { x: 0, y: 540, width: 1440, height: 1 }, { framed: true, ...words })] });
    expect(segsOf(withHeadroom(at({ sides: false, bottom: false }), 95, 42), 'line')).toEqual([[0, 1440]]);
    expect(covers(segsOf(withHeadroom(at({ sides: false, bottom: true }), 95, 42), 'line'), 100, 1340)).toBe(false);
    expect(covers(segsOf(withHeadroom(at(), 95, 42), 'line'), 100, 1340)).toBe(false);
  });

  it('一行行隔开的细线：站在这一道上，上面那道从身子后面穿过去不碍事；上面是一条有厚度的带子就不行', () => {
    const at = (height: number): PageSnapshot =>
      createSnapshot({ width: 412, platforms: [ground, platform('above', { x: 20, y: 440, width: 372, height }, { framed: true, ...words }), platform('row', { x: 20, y: 500, width: 372, height: 1 }, { framed: true, ...words })] });
    expect(segsOf(withHeadroom(at(1), 95, 42), 'row')).toEqual([[20, 392]]);
    expect(covers(segsOf(withHeadroom(at(20), 95, 42), 'row'), 20, 392)).toBe(false);
  });

  it('当不了台面的小字（页脚栏目名）也算字：正下方的分隔线不站', () => {
    const snap = createSnapshot({
      width: 412,
      platforms: [ground, platform('rule', { x: 20, y: 700, width: 372, height: 1 })],
      bareText: [{ x: 222, y: 640, width: 28, height: 14 }],
    });
    const segs = segsOf(withHeadroom(snap, 95, 42), 'rule');
    expect(covers(segs, 222 - (42 + 4) + 1, 250 + (42 + 4) - 1)).toBe(false);
    expect(covers(segs, 20, 180)).toBe(true);
  });

  it('视口底边的地面只按字断开：卡片下沿离底边再近也照样能站（那儿本来就是窗口下沿）', () => {
    const snap = createSnapshot({ width: 412, platforms: [ground, platform('card', { x: 20, y: 600, width: 372, height: 160 })] });
    expect(segsOf(withHeadroom(snap, 95, 42), 'ground')).toEqual([[0, 412]]);
  });

  it('一大段字伸到窗口底边外面：窗口下沿也在它两侧让开半个身宽，身子不压在字上', () => {
    const wide = platform('ground', { x: 0, y: 800, width: 1280, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false, walkableSegments: [[0, 250], [1030, 1280]] });
    const list = platform('list', { x: 250, y: 300, width: 780, height: 5000 }, { semantic: 'text', framed: false, climbLeft: false, climbRight: false, walkableSegments: [] });
    const snap = createSnapshot({ width: 1280, platforms: [wide, list] });
    expect(segsOf(withHeadroom(snap, 95, 42), 'ground')).toEqual([[0, 250 - 46], [1030 + 46, 1280]]);
  });

  it('有外框的代码块只有写着字的那几行算字：窗口下沿上头顶伸进它的留白照样站；别的台面上身子不跨在它的边上', () => {
    const code = platform('code', { x: 20, y: 600, width: 372, height: 120 }, { semantic: 'code', framed: true, lines: [{ x: 40, y: 620, width: 332, height: 60 }] });
    const snap = createSnapshot({ width: 412, platforms: [ground, code] });
    expect(segsOf(withHeadroom(snap, 95, 42), 'ground')).toEqual([[0, 412]]);
    const near = createSnapshot({ width: 412, platforms: [ground, code, platform('card', { x: 20, y: 780, width: 372, height: 200 })] });
    expect(segsOf(withHeadroom(near, 95, 42), 'card')).toEqual([]);
  });

  it('一行字刚从窗口底边露出几像素：窗口下沿不为它让开；露出一整行了才让', () => {
    const peek = (y: number) => createSnapshot({ width: 412, platforms: [ground], bareText: [{ x: 40, y, width: 332, height: 40 }] });
    expect(segsOf(withHeadroom(peek(796), 95, 42), 'ground')).toEqual([[0, 412]]);
    expect(covers(segsOf(withHeadroom(peek(790), 95, 42), 'ground'), 40, 372)).toBe(false);
  });

  it('浮在底部的提示条：页面里的标题从它后面露出上半截，条的上沿在标题两侧让开；条自己的字、刚露一点的不算', () => {
    const bar = platform('bar', { x: 0, y: 600, width: 1000, height: 200 }, { isFixed: true, climbLeft: false, climbRight: false });
    const page = (y: number) => createSnapshot({
      width: 1000,
      platforms: [ground, bar, platform('title', { x: 300, y, width: 200, height: 40 }, { semantic: 'heading', ...words }), platform('own', { x: 700, y: 590, width: 200, height: 40 }, { semantic: 'heading', isFixed: true, ...words })],
    });
    expect(segsOf(withHeadroom(page(580), 95, 42), 'bar')).toEqual([[0, 300 - 46], [500 + 46, 1000]]);
    expect(segsOf(withHeadroom(page(596), 95, 42), 'bar')).toEqual([[0, 1000]]);
  });

  it('吸在底部的条（sticky，加购条、标签栏）和 fixed 的一样：页面里的字从它后面滚过去，条的上沿在字两侧让开', () => {
    const stuck = platform('bar', { x: 0, y: 700, width: 1000, height: 100 }, { climbLeft: false, climbRight: false });
    const front = { id: stuck.id, scrollParentId: null, rect: stuck.rect, borderRadius: 0, zOrder: 10, alwaysFront: true };
    const page = (occluders: PageSnapshot['occluders']) => ({ ...createSnapshot({ width: 1000, platforms: [ground, stuck], bareText: [{ x: 300, y: 660, width: 200, height: 100 }] }), occluders });
    expect(segsOf(withHeadroom(page([front]), 95, 42), 'bar')).toEqual([[0, 300 - 46], [500 + 46, 1000]]);
    // 普通卡片：把上沿包在里面的外层文字块照旧不算
    expect(segsOf(withHeadroom(page([]), 95, 42), 'bar')).toEqual([[0, 1000]]);
  });

  it('段落末行短：台面只在有字的那一截断开；overBoxes 时不管卡片的边', () => {
    const para = platform('para', { x: 20, y: 440, width: 372, height: 80 }, { semantic: 'text', framed: false, climbLeft: false, climbRight: false, walkableSegments: [], lines: [{ x: 20, y: 440, width: 372, height: 20 }, { x: 20, y: 460, width: 100, height: 60 }] });
    const rule = platform('rule', { x: 20, y: 540, width: 372, height: 2 });
    const plain = createSnapshot({ width: 412, platforms: [ground, para, rule] });
    expect(segsOf(withHeadroom(plain, 75, 30), 'rule')).toEqual([[120 + 34, 392]]);
    const boxed = createSnapshot({ width: 412, platforms: [ground, platform('card', { x: 10, y: 420, width: 392, height: 110 }), para, rule] });
    expect(segsOf(withHeadroom(boxed, 75, 30), 'rule')).toEqual([]);
    expect(segsOf(withHeadroom(boxed, 75, 30, true), 'rule')).toEqual([[120 + 34, 392]]);
  });

  describe('头顶要看得见', () => {
    const shelfAt = (y: number): ReturnType<typeof platform> => platform('shelf', { x: 0, y, width: 412, height: 60 });
    const bar = (name: string, x: number, y: number, width: number, height: number): PageSnapshot['occluders'][number] => ({ id: entityId(name), scrollParentId: null, rect: { x, y, width, height }, borderRadius: 0, zOrder: 10, alwaysFront: true });

    it('离窗口顶边不到一个身高的台面不站（只看得见两条腿）；差几像素看不出来，照样站', () => {
      const at = (y: number): ReadonlyArray<readonly [number, number]> => segsOf(withHeadroom(createSnapshot({ width: 412, platforms: [ground, shelfAt(y)] }), 95, 42), 'shelf');
      expect(at(57)).toEqual([]);
      expect(at(91)).toEqual([[0, 412]]);
    });

    it('吸顶页头、页头下面再贴一条工具栏：从最底下那条的下沿往下量；只盖住半边的，另外半边照样站', () => {
      const page = (y: number, occluders: PageSnapshot['occluders']): PageSnapshot => ({ ...createSnapshot({ width: 412, platforms: [ground, shelfAt(y)] }), occluders });
      const header = bar('header', 0, 0, 412, 56);
      expect(segsOf(withHeadroom(page(120, [header]), 95, 42), 'shelf')).toEqual([]);
      expect(segsOf(withHeadroom(page(160, [header]), 95, 42), 'shelf')).toEqual([[0, 412]]);
      expect(segsOf(withHeadroom(page(160, [header, bar('tools', 0, 56, 180, 44)]), 95, 42), 'shelf')).toEqual([[180, 412]]);
      // 飘在半空的浮层不是页头
      expect(segsOf(withHeadroom(page(260, [bar('toast', 0, 150, 412, 60)]), 95, 42), 'shelf')).toEqual([[0, 412]]);
    });

    it('页面比手机屏幕宽、看得见的窗口往下平移了一截：从窗口的顶边量', () => {
      const base = createSnapshot({ width: 412, platforms: [ground, shelfAt(160)] });
      expect(segsOf(withHeadroom(base, 95, 42), 'shelf')).toEqual([[0, 412]]);
      expect(segsOf(withHeadroom({ ...base, viewport: { ...base.viewport, top: 100 } }, 95, 42), 'shelf')).toEqual([]);
    });

    it('同一份台面、页头刚收起来：重新算，不沿用旧的', () => {
      const base = createSnapshot({ width: 412, platforms: [ground, shelfAt(120)] });
      expect(segsOf(withHeadroom({ ...base, occluders: [bar('header', 0, 0, 412, 56)] }, 95, 42), 'shelf')).toEqual([]);
      expect(segsOf(withHeadroom({ ...base, occluders: [] }, 95, 42), 'shelf')).toEqual([[0, 412]]);
    });
  });
});

describe('pastBackdrops：把滚不走的整张画面当背景以后的页面', () => {
  const canvas = { x: 0, y: 44, width: 412, height: 756 };
  const zoom = { x: 360, y: 740, width: 40, height: 40 };

  it('不躲开画布，也不留它看不见的边；画布上的按钮照样躲。边看得见的画布还是一块台面', () => {
    const art = platform('art', canvas, { semantic: 'media', perch: 'never', walkableSegments: [] });
    const seen = platform('seen', { ...canvas, y: 300 }, { semantic: 'media' });
    const snap = createSnapshot({ width: 412, platforms: [ground, art, seen], bareText: [canvas, seen.rect, zoom], backdrops: [canvas, seen.rect] });
    expect(segsOf(withHeadroom(snap, 95, 42), 'ground')).toEqual([]);
    const past = pastBackdrops(snap);
    expect(past.platforms.map((p) => p.id)).toEqual([ground.id, seen.id]);
    expect(past.bareText).toEqual([zoom]);
    expect(segsOf(withHeadroom(past, 95, 42), 'ground')).toEqual([[0, 360 - 46]]);
    expect(pastBackdrops(snap).platforms).toBe(past.platforms);
  });

  it('没有这样的画面：原样', () => {
    const snap = createSnapshot({ width: 412, platforms: [ground], bareText: [zoom] });
    expect(pastBackdrops(snap)).toBe(snap);
  });
});

describe('hangSpots：倒挂在卡片下沿时不挡字', () => {
  const card = platform('card', { x: 100, y: 200, width: 300, height: 100 });
  const spots = (...bare: Array<[number, number, number, number]>): number[] =>
    hangSpots({ ...createSnapshot({ width: 600, platforms: [ground, card] }), bareText: bare.map(([x, y, width, height]) => ({ x, y, width, height })) }, card, 72, 42);

  it('只在两头附近；下面有字的那一头不挂，两头都有就没处挂', () => {
    const free = spots();
    expect(Math.min(...free)).toBe(142);
    expect(Math.max(...free)).toBeGreaterThan(350);
    const right = spots([110, 314, 120, 20]);
    expect(right.length).toBeGreaterThan(0);
    expect(Math.min(...right)).toBeGreaterThan(230 + 42);
    expect(spots([110, 314, 280, 20])).toEqual([]);
    // 离得够远的不碍事
    expect(spots([110, 380, 280, 20])).toEqual(free);
  });

  it('从近的那一侧爬下去：那一侧外头空不下身子（离窗口边太近、窄缝那边就是字）的那一头不挂', () => {
    const at = (x: number, bare: ReadonlyArray<readonly [number, number, number, number]> = []): { left: number; right: number } => {
      const c = platform('card', { x, y: 200, width: 300, height: 100 });
      const out = hangSpots({ ...createSnapshot({ width: 600, platforms: [ground, c] }), bareText: bare.map(([bx, y, width, height]) => ({ x: bx, y, width, height })) }, c, 72, 42);
      return { left: out.filter((q) => q < x + 150).length, right: out.filter((q) => q >= x + 150).length };
    };
    expect(at(150).left).toBeGreaterThan(0);
    expect(at(150).right).toBeGreaterThan(0);
    // 右边离窗口边 28px：爬着的身子有一半在窗口外面
    expect(at(272)).toEqual({ left: at(150).left, right: 0 });
    expect(at(28).left).toBe(0);
    expect(at(28).right).toBeGreaterThan(0);
    // 右边隔着一道 16px 的缝就是旁边卡片里的字；离得够远、高低错开的不碍事
    expect(at(150, [[466, 230, 100, 20]]).right).toBe(0);
    expect(at(150, [[466, 230, 100, 20]]).left).toBeGreaterThan(0);
    expect(at(150, [[500, 230, 80, 20]]).right).toBeGreaterThan(0);
    expect(at(150, [[466, 120, 100, 20]]).right).toBeGreaterThan(0);
  });

  it('访客点了名的放宽一步：窗口窄的两边也算；底下散着的一段字挡得最少的那几处也算，别的卡片里的字、按钮照样不挡', () => {
    const wide = platform('card', { x: 16, y: 200, width: 358, height: 100 });
    const page = (...more: Array<ReturnType<typeof platform>>): PageSnapshot => createSnapshot({ width: 390, height: 800, platforms: [platform('ground', { x: 0, y: 800, width: 390, height: 0 }, { semantic: 'edge', climbLeft: false, climbRight: false }), wide, ...more] });
    expect(hangSpots(page(), wide, 64, 38, 0.25)).toEqual([]);
    expect(hangSpots(page(), wide, 64, 38, 0.25, { tight: true }).length).toBeGreaterThan(10);
    const words = (over: object = {}): ReturnType<typeof platform> => platform('words', { x: 16, y: 316, width: 300, height: 24 }, { semantic: 'text', framed: false, climbLeft: false, climbRight: false, walkableSegments: [], ...over });
    const all = platform('more', { x: 16, y: 344, width: 358, height: 24 }, { semantic: 'text', framed: false, climbLeft: false, climbRight: false, walkableSegments: [] });
    expect(hangSpots(page(words(), all), wide, 64, 38, 0.25, { tight: true })).toEqual([]);
    const least = hangSpots(page(words(), all), wide, 64, 38, 0.25, { tight: true, loose: true });
    expect(least.length).toBeGreaterThan(0);
    // 右边那一行短一截：挡住的少
    expect(Math.min(...least)).toBeGreaterThan(300);
    const next = platform('next', { x: 16, y: 310, width: 358, height: 100 });
    expect(hangSpots(page(next, words(), all), wide, 64, 38, 0.25, { tight: true, loose: true })).toEqual([]);
    const button = platform('button', { x: 16, y: 312, width: 358, height: 40 }, { semantic: 'control' });
    expect(hangSpots(page(button), wide, 64, 38, 0.25, { tight: true, loose: true })).toEqual([]);
    // 再放宽一步：别的卡片里的正文，只挡住一行末尾的几处也行；标题、按钮里的字一点也不挡
    const ends = { tight: true, loose: true, ends: true };
    const tails = hangSpots(page(next, words(), all), wide, 64, 38, 0.25, ends);
    expect(tails.length).toBeGreaterThan(0);
    expect(Math.min(...tails) - 38).toBeGreaterThan(16 + (358 * 2) / 3);
    expect(hangSpots(page(next, words({ semantic: 'heading' }), all), wide, 64, 38, 0.25, ends).every((x) => x - 38 > 316)).toBe(true);
    expect(hangSpots(page(button, words(), all), wide, 64, 38, 0.25, ends)).toEqual([]);
  });

  it('drop：身子垂得更低，远一点的字也要让开；尾巴往上伸得少了，上面的小图标不碍事', () => {
    const at = (drop: number, bare: [number, number, number, number]): number =>
      hangSpots({ ...createSnapshot({ width: 600, platforms: [ground, card] }), bareText: [{ x: bare[0], y: bare[1], width: bare[2], height: bare[3] }] }, card, 72, 42, drop).length;
    expect(at(0, [110, 384, 280, 20])).toBeGreaterThan(0);
    expect(at(0.25, [110, 384, 280, 20])).toBe(0);
    expect(at(0.25, [110, 270, 280, 14])).toBeGreaterThan(at(0, [110, 270, 280, 14]));
  });

  it('尾巴勾着的下沿上面有小图标：往旁边让开', () => {
    const at = spots([360, 270, 20, 20]);
    expect(at.some((x) => x > 350)).toBe(false);
    expect(at.length).toBeGreaterThan(0);
  });
});
