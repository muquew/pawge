import type { Rect2D } from '@pawge/contracts';
import { behaviourFaults, createSimStage, seededRandom, SimPage, withSeededRandom, type SimBlock, type SimStage } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { BOOKMARK_REACTIONS, createBookmark } from '../src/index.js';

const LINE = 28;

/** An ordinary article: one column of bare text in the middle of the window, nothing in it to stand on. */
function article(): SimPage {
  const blocks: Record<string, SimBlock> = {};
  let y = 60;
  const text = (id: string, lines: number, semantic: 'text' | 'heading', last = 0.5): void => {
    const rect: Rect2D = { x: 400, y, width: 660, height: lines * LINE };
    const rows = Array.from({ length: lines }, (_, i) => ({ x: rect.x, y: y + i * LINE, width: i === lines - 1 ? rect.width * last : rect.width, height: LINE }));
    blocks[id] = { rect, over: { semantic, framed: false, climbLeft: false, climbRight: false, lines: rows, walkableSegments: [] } };
    y += rect.height + (semantic === 'heading' ? 16 : 30);
  };
  for (let i = 0; i < 9; i++) {
    text(`h${String(i)}`, 1, 'heading', 0.4);
    for (let k = 0; k < 3; k++) text(`p${String(i)}${String(k)}`, 3 + ((i + k) % 3), 'text', 0.3 + ((i * 3 + k) % 5) * 0.12);
    y += 20;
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
          // it gets to most sections, so it lets the seal speak for itself
          expect((st.pets[0]?.frames ?? []).filter((f) => f.said === 'skill.stamp.call')).toEqual([]);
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
});
