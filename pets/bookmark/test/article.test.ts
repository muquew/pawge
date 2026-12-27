import type { EntityId, LocomotionSnapshot, PageSnapshot, Rect2D } from '@pawge/contracts';
import { behaviourFaults, createSimStage, seededRandom, SimPage, withSeededRandom, type SimBlock, type SimStage } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { BOOKMARK_REACTIONS, createBookmark, createBookmarkSkills } from '../src/index.js';

const LINE = 28;

/** On the window's bottom edge, in the middle */
const STANDING: LocomotionSnapshot = {
  x: 720, y: 900, vx: 0, vy: 0, facing: 1, gaitPhase: 0, stance: 'grounded', groundDistancePx: 0, anchorPlatformId: null, scrollParentId: null,
  peekOccluderId: null, inTransit: false, offscreenDurationSec: 0, squashStretch: { sx: 1, sy: 1, tiltRad: 0 },
};

/** An ordinary article: one column of bare text in the middle of the window, nothing in it to stand on; or a card around each section. */
function article(cards = false): SimPage {
  const blocks: Record<string, SimBlock> = {};
  let y = 60;
  const text = (id: string, lines: number, semantic: 'text' | 'heading', last = 0.5): void => {
    const rect: Rect2D = { x: 400, y, width: 660, height: lines * LINE };
    const rows = Array.from({ length: lines }, (_, i) => ({ x: rect.x, y: y + i * LINE, width: i === lines - 1 ? rect.width * last : rect.width, height: LINE }));
    blocks[id] = { rect, over: { semantic, framed: false, climbLeft: false, climbRight: false, lines: rows, walkableSegments: [] } };
    y += rect.height + (semantic === 'heading' ? 16 : 30);
  };
  for (let i = 0; i < 9; i++) {
    const top = y;
    if (cards) y += 24;
    text(`h${String(i)}`, 1, 'heading', 0.4);
    for (let k = 0; k < 3; k++) text(`p${String(i)}${String(k)}`, 3 + ((i + k) % 3), 'text', 0.3 + ((i * 3 + k) % 5) * 0.12);
    if (cards) blocks[`s${String(i)}`] = { rect: { x: 370, y: top, width: 720, height: y - top }, over: { semantic: 'text', framed: true } };
    y += cards ? 40 : 20;
  }
  return new SimPage({ width: 1440, height: 900, blocks });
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
});

describe('普通文章（一栏正文，没有卡片）', () => {
  it('读完一节，它自己走到够得着的地方把章盖上，不走到半路就算了；也不是每停一下都要来一回', async () => {
    const stamps: string[] = [];
    let all = 0;
    const readers = 8;
    for (let seed = 1; seed <= readers; seed++) {
      await withSeededRandom(seed, async () => {
        const st = await createSimStage({ page: article(), pets: [createBookmark] });
        try {
          await read(st, 240, seed);
          stamps.push(...goes(st, 'stamp'));
          for (const id of BOOKMARK_REACTIONS) all += goes(st, id).length;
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
  }, 60_000);

  it('一节一张卡片的网页也一样：认的是卡片里最后一段字，不是卡片；划线、放大镜也还轮得到', async () => {
    const got = { stamp: [] as string[], highlight: [] as string[] };
    for (let seed = 1; seed <= 4; seed++) {
      await withSeededRandom(seed, async () => {
        const st = await createSimStage({ page: article(true), pets: [createBookmark] });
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
  }, 60_000);

  it.each([0.75, 2])('站长把它放成 %s 倍大：照这个个头算哪儿站得下、够得着，出发的一样多半做得成', async (scale) => {
    const got: string[] = [];
    for (let seed = 1; seed <= 4; seed++) {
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
  }, 60_000);
});
