import type { EntityId, LocomotionSnapshot, PageSnapshot, Rect2D } from '@pawge/contracts';
import { behaviourFaults, createSimStage, seededRandom, SimPage, withSeededRandom, type SimBlock, type SimStage } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { BOOKMARK_REACTIONS, createBookmark, createBookmarkSkills } from '../src/index.js';

const LINE = 28;

/** Minutes of reading, played through in a real browser: seconds in Chromium, several times that in Firefox on a busy CI machine */
const SLOW_MS = 120_000;

/** On the window's bottom edge, in the middle */
const STANDING: LocomotionSnapshot = {
  x: 720, y: 900, vx: 0, vy: 0, facing: 1, gaitPhase: 0, stance: 'grounded', groundDistancePx: 0, anchorPlatformId: null, scrollParentId: null,
  peekOccluderId: null, inTransit: false, offscreenDurationSec: 0, squashStretch: { sx: 1, sy: 1, tiltRad: 0 },
};

interface ArticleOptions {
  /** A card around each section */
  readonly cards?: boolean;
  readonly sections?: number;
  /** A phone: one narrow column, as wide as the window */
  readonly phone?: boolean;
  /** Bars that stay put at the top and the bottom of the window, this tall */
  readonly header?: number;
  readonly footer?: number;
  /** A line of small print below it all */
  readonly smallPrint?: boolean;
  /** How far down the page it starts */
  readonly top?: number;
}

/** An ordinary article: one column of bare text in the middle of the window, nothing in it to stand on. */
function article({ cards = false, sections = 9, phone = false, header = 0, footer = 0, smallPrint = false, top: start = 60 }: ArticleOptions = {}): SimPage {
  const blocks: Record<string, SimBlock> = {};
  let y = start + header;
  const text = (id: string, lines: number, semantic: 'text' | 'heading', last = 0.5): void => {
    const rect: Rect2D = { x: phone ? 20 : 400, y, width: phone ? 350 : 660, height: lines * LINE };
    const rows = Array.from({ length: lines }, (_, i) => ({ x: rect.x, y: y + i * LINE, width: i === lines - 1 ? rect.width * last : rect.width, height: LINE }));
    blocks[id] = { rect, over: { semantic, framed: false, climbLeft: false, climbRight: false, lines: rows, walkableSegments: [] } };
    y += rect.height + (semantic === 'heading' ? 16 : 30);
  };
  for (let i = 0; i < sections; i++) {
    const top = y;
    if (cards) y += 24;
    text(`h${String(i)}`, 1, 'heading', 0.4);
    for (let k = 0; k < 3; k++) text(`p${String(i)}${String(k)}`, 3 + ((i + k) % 3), 'text', 0.3 + ((i * 3 + k) % 5) * 0.12);
    if (cards) blocks[`s${String(i)}`] = { rect: { x: 370, y: top, width: 720, height: y - top }, over: { semantic: 'text', framed: true } };
    y += cards ? 40 : 20;
  }
  if (smallPrint) {
    y += 180;
    text('foot', 1, 'text');
  }
  const [width, height] = phone ? [390, 760] : [1440, 900];
  if (footer > 0) blocks['bar'] = { rect: { x: 0, y: height - footer, width, height: footer }, fixed: true, over: { semantic: 'text', framed: true } };
  return new SimPage({ width, height, header, footer, blocks });
}

/** Someone reading: stops of 7 to 18 seconds, then on by a few lines. */
async function read(st: SimStage, sec: number, seed: number): Promise<void> {
  const rnd = seededRandom(seed);
  while (st.timeSec() < sec) {
    await st.run(7 + rnd() * 11);
    await st.scrollTo(st.page.scrollY + 130 + rnd() * 220, 0.5);
  }
}

/** Each time it set out to do this trick of its own accord: how far it got */
function goes(st: SimStage, id: string): string[] {
  const out: string[] = [];
  let was: string | null = null;
  for (const f of st.pets[0]?.frames ?? []) {
    if (f.skill === id) {
      if (was !== id) out.push('');
      out[out.length - 1] = f.skillStage ?? '';
    }
    was = f.skill;
  }
  return out;
}

/** Where the stamp goes when nobody says where */
function castTarget(snap: PageSnapshot): EntityId | null {
  const stamp = createBookmarkSkills().find((x) => x.meta.id === 'stamp') ?? expect.fail('stamp');
  return stamp.scoreSuitability(snap, { ...STANDING, y: snap.viewport.height }).targetId;
}

describe('没说盖哪儿的（双击它，或者网站自己叫它盖）', () => {
  it('盖在一节末尾的空白里，不压着标题的字', async () => {
    let asked = 0;
    for (let seed = 1; seed <= 3; seed++) {
      await withSeededRandom(seed, async () => {
        const st = await createSimStage({ page: article(), pets: [createBookmark] });
        try {
          const pet = st.pets[0] ?? expect.fail('no pet');
          await st.run(4);
          for (let i = 0; i < 4; i++) {
            await st.scrollTo(st.page.scrollY + 260, 0.5);
            await st.run(5);
            const target = castTarget(pet.fw.snapshot);
            if (!target) continue;
            asked++;
            expect(pet.fw.snapshot.platforms.find((p) => p.id === target)?.semantic).toBe('text');
          }
        } finally {
          st.dispose();
        }
      });
    }
    expect(asked).toBeGreaterThan(6);
  });

  it('手机上满屏是字、只有底部的标签栏能站，它等在窗口外面：叫它演，它就出来演', async () => {
    for (let seed = 1; seed <= 3; seed++) {
      await withSeededRandom(seed, async () => {
        const st = await createSimStage({ page: article({ phone: true, footer: 56 }), pets: [createBookmark] });
        try {
          const pet = st.pets[0] ?? expect.fail('no pet');
          await st.run(5);
          for (const skillId of ['stamp', 'highlight']) {
            expect(pet.now().inView, '没人叫的时候它不出来挡着字').toBe(false);
            pet.command({ type: 'castSkill', skillId, origin: 'user' });
            await st.run(13);
            expect(goes(st, skillId), `${skillId}，第 ${String(seed)} 回`).toEqual(['resolve']);
            await st.scrollTo(st.page.scrollY + 340, 0.5);
            await st.run(20);
          }
        } finally {
          st.dispose();
        }
      });
    }
  }, SLOW_MS);
});

describe('普通文章（一栏正文，没有卡片）', () => {
  it('读完一节，它自己走到够得着的地方把章盖上，不走到半路就算了；也不是每停一下都要来一回', async () => {
    const stamps: string[] = [];
    let all = 0;
    const readers = 5;
    for (let seed = 1; seed <= readers; seed++) {
      await withSeededRandom(seed, async () => {
        const st = await createSimStage({ page: article(), pets: [createBookmark] });
        try {
          await read(st, 240, seed);
          stamps.push(...goes(st, 'stamp'));
          // one it could not get to after all shows nothing, and does not count as an answer
          for (const id of BOOKMARK_REACTIONS) all += goes(st, id).filter((s) => s !== 'approach').length;
          // it gets to most of what it sets out for, so it lets what it leaves on the words speak for itself
          expect((st.pets[0]?.frames ?? []).map((f) => f.said).filter((said) => said !== null && /^skill\.(stamp|highlight|magnifier)\.call/.test(said))).toEqual([]);
          expect(behaviourFaults(st.pets[0]?.frames ?? []), `第 ${String(seed)} 位读者`).toEqual([]);
        } finally {
          st.dispose();
        }
      });
    }
    // 'resolve': the seal is down and it stands there proud of it. Some of the rest the reader scrolled away from
    const done = stamps.filter((s) => s === 'resolve').length;
    expect(done, `盖成的：${stamps.join(', ')}`).toBeGreaterThanOrEqual(readers / 2);
    expect(done / stamps.length, `出发的多半盖得成：${stamps.join(', ')}`).toBeGreaterThan(0.7);
    // one answer to the reader a minute at the most, whatever it is
    expect(all).toBeLessThanOrEqual(readers * 4);
  }, SLOW_MS);

  it('一节一张卡片的网页也一样：认的是卡片里最后一段字，不是卡片；划线、放大镜也还轮得到', async () => {
    const got = { stamp: [] as string[], highlight: [] as string[] };
    for (let seed = 1; seed <= 3; seed++) {
      await withSeededRandom(seed, async () => {
        const st = await createSimStage({ page: article({ cards: true }), pets: [createBookmark] });
        try {
          await read(st, 240, seed);
          got.stamp.push(...goes(st, 'stamp'));
          got.highlight.push(...goes(st, 'highlight'));
          expect(behaviourFaults(st.pets[0]?.frames ?? []), `第 ${String(seed)} 位读者`).toEqual([]);
        } finally {
          st.dispose();
        }
      });
    }
    const done = (s: string[]): number => s.filter((x) => x === 'resolve').length;
    // full-width cards this close together leave it nowhere but the window's bottom edge: a seal now and then, never in vain
    expect(done(got.stamp), JSON.stringify(got)).toBeGreaterThanOrEqual(1);
    expect(done(got.highlight), JSON.stringify(got)).toBeGreaterThanOrEqual(3);
    const all = [...got.stamp, ...got.highlight];
    expect(done(all) / all.length, JSON.stringify(got)).toBeGreaterThan(0.7);
  }, SLOW_MS);

  it('在同一屏上慢慢读，一会儿往下挪一两行：荧光笔只划一道，不隔一分钟又划一道', async () => {
    let drawn = 0;
    for (let seed = 1; seed <= 4; seed++) {
      await withSeededRandom(seed, async () => {
        const st = await createSimStage({ page: article({ cards: true }), pets: [createBookmark] });
        try {
          await st.scrollTo(300, 0.5);
          for (let stop = 0; stop < 12; stop++) {
            await st.run(25);
            await st.scrollTo(300 + (stop % 2) * 56, 0.4);
          }
          const n = goes(st, 'highlight').filter((s) => s === 'resolve').length;
          expect(n, `第 ${String(seed)} 位读者`).toBeLessThanOrEqual(1);
          drawn += n;
        } finally {
          st.dispose();
        }
      });
    }
    expect(drawn).toBeGreaterThanOrEqual(2);
  }, SLOW_MS);

  it('全文最后一节也算一节：读到底、下面只剩一行页脚，它也来盖', async () => {
    const readers = 5;
    let done = 0;
    for (let seed = 1; seed <= readers; seed++) {
      await withSeededRandom(seed, async () => {
        const st = await createSimStage({ page: article({ sections: 1, smallPrint: true, top: 440 }), pets: [createBookmark] });
        try {
          // to the bottom, then a line or two up and down
          for (let stop = 0; stop < 8; stop++) {
            await st.run(6);
            await st.scrollTo(stop % 2 === 0 ? 180 : 230, 1);
            await st.run(12);
          }
          done += goes(st, 'stamp').filter((s) => s === 'resolve').length;
        } finally {
          st.dispose();
        }
      });
    }
    expect(done).toBeGreaterThanOrEqual(2);
  }, SLOW_MS);

  it.each([
    ['换到网站的另一页，它翻个页', 'page-flip'],
    ['离开又回来，它把留的折角抚平', 'fold-corner'],
  ])('刚划过重点、盖过章也不耽误它答访客做的事：%s', async (_what, skillId) => {
    let soon = 0;
    let answered = 0;
    for (let seed = 1; seed <= 4; seed++) {
      await withSeededRandom(seed, async () => {
        const st = await createSimStage({ page: article({ cards: true }), pets: [createBookmark] });
        try {
          const pet = st.pets[0] ?? expect.fail('no pet');
          await read(st, 60, seed);
          // twenty seconds after it has answered the reading once more
          let last = -Infinity;
          for (let i = 0; i < 400 && !(st.timeSec() - last >= 20 && last > 0); i++) {
            await st.run(0.5);
            if (i % 24 === 23) await st.scrollTo(st.page.scrollY + 180, 0.5);
            if (pet.now().skill !== null) last = st.timeSec();
          }
          if (st.timeSec() - last > 25) return;
          soon++;
          const t = st.timeSec();
          if (skillId === 'page-flip') st.page.routeEpoch++;
          else {
            st.page.signals = { pageVisible: false };
            await st.run(0.1);
            st.page.signals = {};
          }
          await st.run(14);
          if (pet.frames.some((f) => f.t > t && f.skill === skillId)) answered++;
        } finally {
          st.dispose();
        }
      });
    }
    expect(soon, '前提：多半回都刚回应过').toBeGreaterThanOrEqual(3);
    expect(answered).toBeGreaterThanOrEqual(soon - 1);
  }, SLOW_MS);

  /** A small card up on the right it sits on, a line of words under that, and the big sheet being read */
  const apart = (wordsX: number): SimPage => new SimPage({ width: 1440, height: 900, blocks: {
    small: { rect: { x: 900, y: 330, width: 240, height: 90 }, over: { semantic: 'media', material: 'media', framed: true } },
    words: { rect: { x: wordsX, y: 470, width: (wordsX > 100 ? 1180 : 1380) - wordsX, height: 60 }, over: { semantic: 'heading', framed: false, climbLeft: false, climbRight: false, walkableSegments: [], lines: [{ x: wordsX, y: 470, width: (wordsX > 100 ? 1180 : 1380) - wordsX, height: 60 }] } },
    sheet: { rect: { x: 60, y: 620, width: 1320, height: 240 }, over: { semantic: 'text', material: 'paper', framed: true } },
  } });

  it.each([
    ['隔着一行字的，过去折', 640, 'fold', 'small'],
    ['就在它脚下的，走到角上折', 640, 'fold', 'sheet'],
    ['上沿一整条都压着字、上不去的，原地转过去说一句', 60, 'say', 'small'],
  ] as const)('离开又回来，记着的那张卡片%s：不走两步空站着', async (_what, wordsX, how, from) => {
    for (let seed = 1; seed <= 4; seed++) {
      await withSeededRandom(seed, async () => {
        const st = await createSimStage({ page: apart(wordsX), pets: [createBookmark] });
        try {
          const pet = st.pets[0] ?? expect.fail('no pet');
          await st.run(25);
          pet.command({ type: 'goToPoint', ...(from === 'small' ? { x: 1000, y: 330 } : { x: 300, y: 620 }) });
          await st.run(6);
          expect(pet.now().anchor, `第 ${String(seed)} 回`).toBe(`e:${from}`);
          st.page.signals = { pageVisible: false };
          await st.run(18);
          st.page.signals = {};
          const t = st.timeSec();
          await st.run(14);
          const seen = pet.frames.filter((f) => f.t > t);
          const stages = seen.filter((f) => f.skill === 'fold-corner').map((f) => f.skillStage).filter((x, i, a) => x !== a[i - 1]);
          const at = `第 ${String(seed)} 回：${stages.join()}`;
          expect(seen.map((f) => f.said).filter(Boolean), at).toContain('skill.fold-corner.return');
          if (how === 'fold') {
            expect(stages.at(-1), at).toBe('resolve');
            expect(seen.filter((f) => f.skillStage === 'sustain').every((f) => f.anchor === 'e:sheet' && f.x > 1290), at).toBe(true);
          } else {
            expect(stages, at).toEqual(['windup']);
            // 顶多转个身
            expect(Math.max(...seen.map((f) => Math.abs(f.x - (seen[0]?.x ?? 0)))), at).toBeLessThan(20);
          }
        } finally {
          st.dispose();
        }
      });
    }
  }, SLOW_MS);

  const words = (x: number, y: number, width: number, height: number): SimBlock => ({ rect: { x, y, width, height }, over: { semantic: 'heading', framed: false, climbLeft: false, climbRight: false, walkableSegments: [], lines: [{ x, y, width, height }] } });
  const sheet = (x: number, y: number, width: number, height: number): SimBlock => ({ rect: { x, y, width, height }, over: { semantic: 'text', material: 'paper', framed: true } });

  it.each([
    // 走到不压着“更多”的地方就折，不站到它前面去
    ['角上挨着一个“更多”', { sheet: sheet(400, 500, 600, 240), more: words(972, 465, 28, 24) }, [500, 500], null, 'fold', 935],
    ['角上压着一行“查看全部”，够不着', { sheet: sheet(400, 500, 600, 240), all: words(940, 465, 60, 24) }, [500, 500], null, 'say', 0],
    ['同伴正站在角上', { sheet: sheet(60, 620, 1320, 240) }, [300, 620], [1330, 620], 'say', 0],
    ['旁边还有一张小的', { sheet: sheet(60, 300, 700, 400), side: sheet(900, 640, 400, 200) }, [300, 300], null, 'fold', 760],
    ['并排两张一样高的，它在右边那张上', { side: sheet(60, 300, 600, 400), sheet: sheet(760, 300, 600, 400) }, [900, 300], null, 'fold', 1360],
  ] as const)('离开又回来，它就站在你看的那张卡片上，%s：不挡字、不白跑、不去别的卡片上说“上次读到这儿”', async (_what, blocks, at, mate, how, right) => {
    for (let seed = 1; seed <= 2; seed++) {
      await withSeededRandom(seed, async () => {
        const st = await createSimStage({ page: new SimPage({ width: 1440, height: 900, blocks }), pets: mate ? [createBookmark, createBookmark] : [createBookmark] });
        try {
          const pet = st.pets[0] ?? expect.fail('no pet');
          await st.run(25);
          pet.command({ type: 'goToPoint', x: at[0], y: at[1] });
          if (mate) st.pets[1]?.command({ type: 'goToPoint', x: mate[0], y: mate[1] });
          await st.run(9);
          expect(pet.now().anchor, `第 ${String(seed)} 回`).toBe('e:sheet');
          if (mate) expect(st.pets[1]?.now().x, '同伴在角上').toBeGreaterThan(1280);
          st.page.signals = { pageVisible: false };
          await st.run(18);
          st.page.signals = {};
          const t = st.timeSec();
          await st.run(14);
          const seen = pet.frames.filter((f) => f.t > t);
          const stages = seen.filter((f) => f.skill === 'fold-corner').map((f) => f.skillStage).filter((x, i, a) => x !== a[i - 1]);
          const why = `第 ${String(seed)} 回：${stages.join()} ${String(Math.round(seen.at(-1)?.x ?? 0))}`;
          expect(seen.map((f) => f.said).filter(Boolean), why).toContain('skill.fold-corner.return');
          const during = seen.filter((f) => f.skill === 'fold-corner');
          expect(during.every((f) => f.anchor === 'e:sheet' || f.anchor === null), why).toBe(true);
          if (how === 'fold') {
            expect(stages.at(-1), why).toBe('resolve');
            expect(Math.max(...during.map((f) => f.x)), why).toBeLessThan(right);
          } else {
            expect(stages, why).toEqual(['windup']);
            expect(Math.max(...during.map((f) => Math.abs(f.x - (seen[0]?.x ?? 0)))), why).toBeLessThan(20);
          }
        } finally {
          st.dispose();
        }
      });
    }
  }, SLOW_MS);

  it.each([0.75, 2])('站长把它放成 %s 倍大：照这个个头算哪儿站得下、够得着，出发的一样多半做得成', async (scale) => {
    const got: string[] = [];
    for (let seed = 1; seed <= 3; seed++) {
      await withSeededRandom(seed, async () => {
        const st = await createSimStage({ page: article(), pets: [createBookmark], scale });
        try {
          await read(st, 240, seed);
          for (const id of ['stamp', 'highlight']) got.push(...goes(st, id));
          expect(behaviourFaults(st.pets[0]?.frames ?? []), `第 ${String(seed)} 位读者`).toEqual([]);
        } finally {
          st.dispose();
        }
      });
    }
    expect(got.length, got.join(', ')).toBeGreaterThan(4);
    expect(got.filter((s) => s === 'resolve').length / got.length, got.join(', ')).toBeGreaterThan(0.7);
  }, SLOW_MS);
});
