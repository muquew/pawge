import type { EntityId, LocomotionSnapshot, PageSnapshot, Rect2D } from '@pawge/contracts';
import { withHeadroom } from '@pawge/kit-motion';
import { createFakeSkillContext, createFakeWorld, createSnapshot, entityId, platform, type FakeSkillContext } from '@pawge/testkit';
import { afterEach, describe, expect, it } from 'vitest';
import { createBookmarkSkills } from '../src/index.js';

type Platform = PageSnapshot['platforms'][number];

const [W, H, LINE, BODY] = [1280, 800, 28, 72];

// 每帧都读回一张画布：一条演完歇一口气，不然 Firefox 一直没空回收，内存能涨到几个 GB。别在演的半路歇，整套测试一起跑时每歇一次要小半秒
afterEach(() => new Promise((rested) => setTimeout(rested)));

/** 一段字：左边从 240 开始，每行多宽由 widths 给 */
function para(id: string, y: number, widths: readonly number[], semantic: 'text' | 'heading' = 'text', x = 240): Platform {
  const lines = widths.map((width, i) => ({ x, y: y + i * LINE, width, height: LINE }));
  return platform(id, { x, y, width: Math.max(660, ...widths), height: widths.length * LINE }, { semantic, framed: false, climbLeft: false, climbRight: false, walkableSegments: [], lines });
}

const GROUND = platform('ground', { x: 0, y: H, width: W, height: 0 }, { semantic: 'edge', material: 'ground', climbLeft: false, climbRight: false });

/** 一篇文章滚了 up px：两段字、下一节的标题、下一节的第一段 */
const article = (up = 0): Platform[] => [
  GROUND,
  para('first', 430 - up, [660, 660, 660, 660, 660]),
  para('last', 600 - up, [660, 660, 140]),
  para('next', 714 - up, [200], 'heading'),
  para('after', 766 - up, [660, 660, 500]),
];

interface Acted {
  readonly fc: FakeSkillContext;
  /** 丝带最多盖着别的字多少个像素（自己在干活的那一段不算） */
  readonly onWords: number;
  /** ……盖着自己在干活的那一段末行的字多少个像素 */
  readonly onOwn: number;
  /** 丝带伸到离它最远多少（身高的倍数），每一帧；0：没伸出去 */
  readonly out: ReadonlyArray<{ readonly t: number; readonly far: number }>;
  readonly moves: readonly number[];
  readonly x: number;
  /** 镜片（有多大、中心在哪儿），每一帧 */
  readonly lens: ReadonlyArray<{ readonly t: number; readonly x: number; readonly y: number; readonly r: number }>;
}

/** 站在 at 那儿演 skill；page(t)：开演 t 秒以后的页面 */
async function act(skill: string, target: string, origin: 'auto' | 'user', at: { readonly x: number; readonly y?: number; readonly facing?: 1 | -1; readonly on?: string }, page: (t: number) => Platform[] = () => article(), each?: (fc: FakeSkillContext, t: number) => void, allowedTier: 'overlay' | 'proxy' = 'overlay'): Promise<Acted> {
  const shot = (t: number): PageSnapshot => createSnapshot({ platforms: page(t), signals: { msSinceScroll: 9000, stillReading: false } });
  const fw = createFakeWorld({ snapshot: shot(0) });
  Object.assign(fw.world.domSandbox, { textLines: (id: EntityId) => fw.snapshot.platforms.find((p) => p.id === id)?.lines ?? [] });
  const s = createBookmarkSkills().find((x) => x.meta.id === skill) ?? expect.fail(skill);
  const fc = createFakeSkillContext(fw, { allowedTier, targetPlatformId: entityId(target), origin });
  let me: LocomotionSnapshot = { ...fc.ctx.locomotion.getState(), x: at.x, y: at.y ?? H, facing: at.facing ?? 1, anchorPlatformId: entityId(at.on ?? 'ground') };
  const moves: number[] = [];
  const clear = (): PageSnapshot => withHeadroom(fw.snapshot, BODY, BODY * 0.58);
  Object.assign(fc.ctx.locomotion, {
    getState: () => me,
    clearGround: clear,
    moveToPoint: (x: number) => {
      moves.push(x - me.x);
      me = { ...me, x, facing: x < me.x ? -1 : 1 };
      return true;
    },
    navigateToPlatform: (id: EntityId, o?: { readonly anchorRatio?: number; readonly overContent?: boolean }) => {
      const p = (o?.overContent === true ? fw.snapshot : clear()).platforms.find((q) => q.id === id);
      if (!p || p.walkableSegments.length === 0) return false;
      const want = p.rect.x + p.rect.width * (o?.anchorRatio ?? 0.5);
      const x = p.walkableSegments.map(([a, b]) => Math.min(b, Math.max(a, want))).sort((a, b) => Math.abs(a - want) - Math.abs(b - want))[0] ?? want;
      moves.push(x - me.x);
      me = { ...me, x, y: p.rect.y, facing: x < me.x ? -1 : 1, anchorPlatformId: id };
      return true;
    },
  });
  // 每帧都要数像素：画成一半大，快得多
  const c = Object.assign(document.createElement('canvas'), { width: W / 2, height: H / 2 }).getContext('2d', { willReadFrequently: true });
  if (!c) throw new Error('canvas');
  c.scale(0.5, 0.5);
  const st = { done: false };
  const p = s.execute(fc.ctx).finally(() => {
    st.done = true;
  });
  // 镜框是画上去的唯一一个大圆
  const lens: Array<{ t: number; x: number; y: number; r: number }> = [];
  let now = 0;
  const arc = c.arc.bind(c);
  c.arc = (x, y, r, ...rest) => {
    if (r > 14 && lens.at(-1)?.t !== now) lens.push({ t: now, x, y, r });
    arc(x, y, r, ...rest);
  };
  let onWords = 0;
  let onOwn = 0;
  const out: Array<{ t: number; far: number }> = [];
  for (let t = 0; t < 20 && !st.done; t += 1 / 30) {
    fw.snapshot = shot(t);
    now = t;
    await fc.pump(1 / 30);
    each?.(fc, t);
    c.clearRect(0, 0, W, H);
    for (const l of fc.liveLayers) l.renderForegroundProps?.(c, fw.snapshot, fw.world.viewport);
    if (fc.liveLayers.size === 0) continue;
    const px = c.getImageData(0, 0, W / 2, H / 2).data;
    const words = fw.snapshot.platforms.filter((q) => q.id !== entityId(target)).flatMap((q) => q.lines ?? []);
    const own = fw.snapshot.platforms.find((q) => q.id === entityId(target))?.lines?.at(-1);
    let far = 0;
    let on = 0;
    let mine = 0;
    const over = (w: Rect2D, x: number, y: number): boolean => x > w.x && x < w.x + w.width && y > w.y + LINE * 0.2 && y < w.y + w.height - LINE * 0.2;
    for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
      if ((px[((y * W) / 4 + x / 2) * 4 + 3] ?? 0) < 90) continue;
      far = Math.max(far, Math.hypot(x - me.x, y - me.y + BODY) / BODY);
      if (words.some((w) => over(w, x, y))) on += 4;
      if (own && over(own, x, y)) mine += 4;
    }
    onWords = Math.max(onWords, on);
    onOwn = Math.max(onOwn, mine);
    out.push({ t, far });
  }
  await p;
  return { fc, onWords, onOwn, out, moves, x: me.x, lens };
}

/** 丝带细得像一道线，压住一个字的边角就这么点；从一行字上横穿过去有几百 */
const SLIVER_PX = 40;

describe('它自己起意的把戏：丝带不从别的字上穿过去', () => {
  it.each([[180, 1], [960, -1]] as const)('盖章，站在正文旁边（x=%s）：贴着边上去、从字底下的空白里过去，照样盖得成', async (x, facing) => {
    const r = await act('stamp', 'last', 'auto', { x, facing });
    expect(r.fc.stages).toContain('resolve');
    expect(r.fc.decals.length).toBe(1);
    expect(r.onWords).toBeLessThan(SLIVER_PX);
    expect(r.onOwn).toBeLessThan(SLIVER_PX); // 举着章对准的时候也不从末行上横过去
    expect(Math.max(...r.out.map((o) => o.far))).toBeLessThan(5);
  });

  it.each([[180, 1], [960, -1]] as const)('划线，站在正文旁边（x=%s）：只划手边够得着的那一截，人不走到字上去', async (x, facing) => {
    const r = await act('highlight', 'last', 'auto', { x, facing });
    expect(r.fc.stages).toContain('resolve');
    expect(r.fc.decals.length).toBe(1);
    expect(r.onWords).toBeLessThan(SLIVER_PX);
    expect(Math.max(...r.out.map((o) => o.far))).toBeLessThan(5);
    expect(r.x < 240 - BODY * 0.58 || r.x > 900 + BODY * 0.58, `站在 ${String(r.x)}`).toBe(true);
  });

  it('没有不穿过字的路（上面隔着整整一段）：不演，也不出发', async () => {
    const r = await act('highlight', 'first', 'auto', { x: 560 });
    expect(r.fc.stages).toEqual(['approach']);
    expect(r.moves).toEqual([]);
    expect(r.fc.decals.length).toBe(0);
  });

  it('访客点名要的不受这个限制：站在那儿就够得着，照样演', async () => {
    const r = await act('highlight', 'last', 'user', { x: 560 });
    expect(r.fc.stages).toContain('resolve');
    expect(r.fc.decals.length).toBe(1);
  });

  it.each([[0.2, false], [1.4, true]] as const)('划到一半（下笔 %s 秒后）读者往下滚走了：马上松手，不扯着丝带追；已经划了大半的算划完了', async (after, done) => {
    // 下笔：转过来、看清楚、伸过去
    const start = 0.9 + 0.26 + 0.35 + 0.12;
    const r = await act('highlight', 'last', 'auto', { x: 960, facing: -1 }, (t) => article(t < start + after ? 0 : 260));
    expect(Math.max(...r.out.filter((o) => o.t > start + after + 0.35).map((o) => o.far), 0)).toBeLessThan(1.5);
    expect(r.fc.stages.includes('resolve')).toBe(done);
  });

  it('还没下笔读者就滚走了：什么也不画，也不算演过一次（算“没去成”）', async () => {
    const r = await act('highlight', 'last', 'auto', { x: 960, facing: -1 }, (t) => article(t < 0.5 ? 0 : 420));
    expect(r.fc.stages.at(-1)).toBe('approach');
    expect(r.fc.decals.length).toBe(0);
    expect(r.out).toEqual([]);
  });
});

describe('荧光笔：颜色落在笔底下', () => {
  /** 这道印记画在哪儿（只看画了什么，不看颜色） */
  const inkOf = (fc: FakeSkillContext, rect: Rect2D): { readonly y0: number; readonly y1: number; readonly x0: number; readonly x1: number } => {
    const c = Object.assign(document.createElement('canvas'), { width: W, height: H }).getContext('2d', { willReadFrequently: true });
    if (!c) throw new Error('canvas');
    fc.decals[0]?.render(c, rect, 60, 1);
    const px = c.getImageData(0, 0, W, H).data;
    const got = { x0: W, x1: 0, y0: H, y1: 0 };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if ((px[(y * W + x) * 4 + 3] ?? 0) > 60) {
      got.x0 = Math.min(got.x0, x);
      got.x1 = Math.max(got.x1, x);
      got.y0 = Math.min(got.y0, y);
      got.y1 = Math.max(got.y1, y);
    }
    return got;
  };

  // 挑好了行、笔还在路上（1.55 到 2 秒）时读者滚了一两行
  it.each([[0, 1.75], [34, 1.75], [-40, 1.75], [34, 1.9]] as const)('挑好了行、笔伸过去的时候页面滚了 %s px（第 %s 秒）：颜色还在挑好的那一行上', async (by, when) => {
    const at = (t: number): Platform[] => article(t < when ? 0 : by);
    const r = await act('highlight', 'last', 'user', { x: 560 }, at);
    expect(r.fc.decals.length).toBe(1);
    const last = at(20).find((p) => p.id === entityId('last'));
    const ink = inkOf(r.fc, last?.rect ?? expect.fail('last'));
    // 站在 560 往上够得着的是第二行（660 宽）；下半行字
    const line = last?.lines?.[1] ?? expect.fail('line');
    expect(ink.y0).toBeGreaterThan(line.y + line.height * 0.3);
    expect(ink.y1).toBeLessThan(line.y + line.height * 1.1);
    expect(ink.x1 - ink.x0).toBeGreaterThan(600);
  });
});

describe('它自己划的是正文，不是一个词的链接', () => {
  /** 读者滚到这儿停下来细看：荧光笔这会儿想不想动手、想划哪一块 */
  function want(platforms: Platform[], loco: Partial<LocomotionSnapshot>): { readonly targetId: string | null; readonly score: number } {
    const s = createBookmarkSkills().find((x) => x.meta.id === 'highlight') ?? expect.fail('highlight');
    const me: LocomotionSnapshot = { x: 960, y: H, vx: 0, vy: 0, facing: -1, gaitPhase: 0, stance: 'grounded', groundDistancePx: 0, anchorPlatformId: entityId('ground'), scrollParentId: null, peekOccluderId: null, inTransit: false, offscreenDurationSec: 0, squashStretch: { sx: 1, sy: 1, tiltRad: 0 }, ...loco };
    let last = { targetId: null as string | null, score: 0 };
    for (let i = 0; i < 90; i++) {
      const since = i < 5 ? 60_000 : (i - 5) * 100;
      last = s.scoreSuitability(createSnapshot({ platforms, frameId: i, timestamp: i * 100, signals: { msSinceScroll: since } }), me);
    }
    return last;
  }

  it('停在页脚：不划“Privacy”；停在一段正文上：划', () => {
    const links = ['Terms', 'Privacy', 'Security', 'Status', 'Contact'].map((id, i) => platform(id, { x: 640 + i * 90, y: 640, width: 64, height: 20 }, { semantic: 'text', framed: false, climbLeft: false, climbRight: false, walkableSegments: [], lines: [{ x: 640 + i * 90, y: 640, width: 60, height: 20 }] }));
    expect(want([GROUND, ...links], {}).score).toBeLessThan(0.8);
    expect(want(article(), {}).score).toBeGreaterThan(0.8);
  });
});

describe('划线划到一半被访客拎走', () => {
  it('线停在笔抬起来的地方，不自己接着划完', async () => {
    const rect = article().find((p) => p.id === entityId('last'))?.rect ?? expect.fail('last');
    const c = Object.assign(document.createElement('canvas'), { width: W, height: H }).getContext('2d', { willReadFrequently: true }) ?? expect.fail('canvas');
    /** 印记出来这么久以后，黄色有多少个像素 */
    const yellow = (fc: FakeSkillContext, ageSec: number): number => {
      c.clearRect(0, 0, W, H);
      fc.decals[0]?.render(c, rect, ageSec, 1);
      return c.getImageData(0, 0, W, H).data.filter((v, i) => i % 4 === 3 && v > 40).length;
    };
    let from = -1;
    let left = 0;
    const r = await act('highlight', 'last', 'user', { x: 560 }, undefined, (fc, t) => {
      if (fc.decals.length === 0 || fc.controller.signal.aborted) return;
      if (from < 0) from = t;
      left = yellow(fc, t - from);
      if (t - from > 1) fc.controller.abort();
    });
    expect(r.fc.stages).not.toContain('resolve');
    expect(left).toBeGreaterThan(300);
    const after = yellow(r.fc, 1.07); // 下一帧
    expect(after).toBeLessThan(left * 1.3);
    expect(yellow(r.fc, 6)).toBe(after);
  });
});

describe('访客点了划线：最多走一趟', () => {
  const card = (): Platform[] => [
    GROUND,
    platform('card', { x: 200, y: 300, width: 740, height: 120 }, { semantic: 'text', framed: true }),
    para('words', 340, [660]),
    platform('other', { x: 980, y: 600, width: 240, height: 60 }, { semantic: 'text', framed: true }),
  ];
  const steps = (r: Acted): number[] => r.moves.filter((d) => Math.abs(d) > 20);

  it('已经站在那段字上面、够得着：一步也不走，马上开始', async () => {
    const r = await act('highlight', 'words', 'user', { x: 570, y: 300, on: 'card' }, card);
    expect(r.fc.stages).toEqual(['approach', 'windup', 'sustain', 'resolve']);
    expect(steps(r)).toEqual([]);
  });

  it.each([
    ['站在字上面的正中间', { x: 570, y: 300, on: 'card' }, card],
    ['站在字下面的正中间', { x: 570, y: 420, on: 'below' }, (): Platform[] => [GROUND, para('words', 340, [660]), platform('below', { x: 200, y: 420, width: 740, height: 120 }, { semantic: 'text', framed: true })]],
  ] as const)('%s，这一行往两边都长：丝带不平躺在正划着的那行字上', async (_name, at, page) => {
    const r = await act('highlight', 'words', 'user', at, page);
    expect(r.fc.stages).toContain('resolve');
    // 笔尖和从空白里下到笔上的那一小截总要压着一点；顺着字平躺着的有它的几倍
    expect(r.onOwn).toBeLessThan(300);
    expect(r.onWords).toBeLessThan(SLIVER_PX);
    expect(steps(r)).toEqual([]);
  });

  it('从别处过来：直接走到能划的地方，不先跑到段落开头再折回来', async () => {
    const r = await act('highlight', 'words', 'user', { x: 1100, y: 600, on: 'other' }, card);
    expect(r.fc.stages).toContain('resolve');
    expect(steps(r)).toHaveLength(1);
  });
});

describe('访客点了盖章：人就在那段字上面，章要盖在它前面', () => {
  /** 一张宽卡片里一行字，写到 700 就完了 */
  const card = (): Platform[] => [
    GROUND,
    platform('card', { x: 40, y: 500, width: 1200, height: 100 }, { semantic: 'text', framed: true }),
    { ...para('words', 540, [640], 'text', 60), rect: { x: 60, y: 540, width: 1160, height: LINE } },
  ];

  it.each([540, 620])('站在 %i：不先背过身去，页面都认全了也不干等', async (x) => {
    let began = Infinity;
    const r = await act('stamp', 'words', 'user', { x, y: 500, on: 'card', facing: 1 }, card, (fc, t) => {
      if (fc.stages.includes('windup')) began = Math.min(began, t);
    });
    expect(r.fc.stages).toContain('resolve');
    expect(r.moves.filter((d) => d < 0)).toEqual([]);
    expect(began).toBeLessThan(0.2);
  });
});

describe('放大镜：一行字从手边那头慢慢照过去', () => {
  const [X, TOP, WIDE] = [240, 400, 620];
  /** 四行代码，最后一行只有一个括号 */
  const code = (): Platform[] => [
    GROUND,
    platform('code', { x: X, y: TOP, width: 700, height: LINE * 4 }, { semantic: 'code', material: 'code', framed: true, climbLeft: false, climbRight: false, lines: [WIDE, 480, WIDE, 12].map((width, i) => ({ x: X + 20, y: TOP + i * LINE, width, height: LINE })) }),
  ];

  it.each([
    ['user', { x: 280, facing: 1 }],
    ['user', { x: 850, facing: -1 }],
    ['auto', { x: 280, y: TOP, on: 'code', facing: 1 }],
    ['auto', { x: 850, y: TOP, on: 'code', facing: -1 }],
  ] as const)('%s，站在 %o：扫过四五个镜片宽再扫回来，不停在一处，也不去照那个括号', async (origin, at) => {
    const r = await act('magnifier', 'code', origin, at, code);
    expect(r.fc.stages).toContain('resolve');
    // 从手里伸出来、收回去的那两段不算
    const full = r.lens.filter((l) => l.r > Math.max(...r.lens.map((q) => q.r)) * 0.98);
    const xs = full.map((l) => l.x);
    const radius = full[0]?.r ?? 0;
    expect(radius).toBeGreaterThanOrEqual(30);
    const [lo, hi] = [Math.min(...xs), Math.max(...xs)];
    expect((hi - lo) / radius).toBeGreaterThan(3.9);
    expect((hi - lo) / radius).toBeLessThan(5.2);
    // 从站着的那一头开始，照完回到那一头
    const near = Math.abs(lo - r.x) < Math.abs(hi - r.x) ? lo : hi;
    expect(Math.abs((xs[0] ?? 0) - near)).toBeLessThan(radius);
    expect(Math.abs((xs.at(-1) ?? 0) - near)).toBeLessThan(radius);
    // 那一头多看一眼就往回照，哪儿都不久停
    const still = full.map((l) => {
      const moved = full.find((q) => q.t > l.t && Math.abs(q.x - l.x) > radius * 0.1);
      return (moved ?? full.at(-1) ?? l).t - l.t;
    });
    expect(Math.max(...still)).toBeLessThan(1.6);
    // 一直照着同一行，不是那个括号
    for (const l of full) expect(Math.abs(l.y - (full.at(-1)?.y ?? 0))).toBeLessThan(3);
    expect(full[0]?.y).toBeLessThan(TOP + LINE * 3);
  });

  it.each([
    ['右头', { x: 880, facing: 1 }, X + 20],
    ['左头（滚过一截）', { x: 280, facing: -1 }, X - 700],
  ] as const)('行比框宽，站在%s：在框里来回扫，不停在框边上、也不伸出去', async (_name, at, from) => {
    const wide = (): Platform[] => code().map((p) => (p.id === entityId('code') ? { ...p, lines: p.lines?.map((l) => ({ ...l, x: from, width: 1600 })) } : p));
    const r = await act('magnifier', 'code', 'user', at, wide);
    const full = r.lens.filter((l) => l.r > Math.max(...r.lens.map((q) => q.r)) * 0.98);
    const xs = full.map((l) => l.x);
    expect((Math.max(...xs) - Math.min(...xs)) / (full[0]?.r ?? 1)).toBeGreaterThan(3.9);
    expect(Math.min(...xs)).toBeGreaterThan(X);
    expect(Math.max(...xs)).toBeLessThan(X + 700);
  });

  it('点名以后那一块滚出了窗口：不对着空气伸镜子，说一声没法照', async () => {
    const r = await act('magnifier', 'code', 'user', { x: 280 }, (t) => code().map((p) => (p.id === entityId('code') && t > 0.8 ? { ...p, rect: { ...p.rect, y: -400 }, lines: p.lines?.map((l) => ({ ...l, y: l.y - TOP - 400 })) } : p)));
    expect(r.fc.stages.at(-1)).toBe('approach');
    expect(r.fc.stages).not.toContain('sustain');
    expect(r.lens).toEqual([]);
  });

  it('照到一半访客去选那些字，放大的字被收走了：镜子当场放下，也不得意，就这么算了', async () => {
    const pickedAt = 4;
    const one = (): Platform[] => code().map((p) => ({ ...p, domCapabilities: { ...p.domCapabilities, liftRegion: 'paint' as const } }));
    let away = false;
    const r = await act('magnifier', 'code', 'user', { x: 280 }, one, (fc, t) => {
      if (away || t < pickedAt) return;
      away = true;
      fc.ctx.world.domSandbox.rollbackMine('user-preempt');
    }, 'proxy');
    expect(r.lens.at(-1)?.t).toBeGreaterThan(pickedAt - 0.1);
    expect(r.lens.at(-1)?.t).toBeLessThan(pickedAt + 0.5);
    expect(r.fc.stages).not.toContain('resolve');
    const seen = await act('magnifier', 'code', 'user', { x: 280 }, one, undefined, 'proxy');
    expect(seen.lens.at(-1)?.t).toBeGreaterThan(pickedAt + 1.5);
    expect(seen.fc.stages).toContain('resolve');
  });

  it('几屏高的一块、又量不出逐行的框：照露出来的那一截，丝带和镜子不伸到窗口外面去', async () => {
    const tall = (): Platform[] => [GROUND, platform('code', { x: X, y: -4000, width: 700, height: 4700 }, { semantic: 'code', material: 'code', framed: true, climbLeft: false, climbRight: false })];
    const r = await act('magnifier', 'code', 'user', { x: 280 }, tall);
    expect(r.fc.stages).toContain('resolve');
    expect(r.lens.length).toBeGreaterThan(20);
    for (const l of r.lens) expect(l.y).toBeGreaterThan(0);
  });

  it('照不出放大的字的块（整块搬不动，也读不出字）不给选，也不会自己去照', () => {
    const s = createBookmarkSkills().find((x) => x.meta.id === 'magnifier') ?? expect.fail('magnifier');
    const caps = (over: Partial<Platform['domCapabilities']>): PageSnapshot => createSnapshot({ platforms: code().map((p) => (p.id === entityId('code') ? { ...p, domCapabilities: { canComposite: true, canClip: true, canLiftGlyph: false, liftRegion: null, ...over } } : p)) });
    expect(s.canTarget?.(entityId('code'), caps({}))).not.toBe(true);
    expect(s.canTarget?.(entityId('code'), caps({ magnify: true }))).toBe(true);
    expect(s.canTarget?.(entityId('code'), caps({ liftRegion: 'clone' }))).toBe(true);
  });
});
