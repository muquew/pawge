import { createSimStage, SimPage, withSeededRandom, type SimBlock } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createChameleon } from '../src/index.js';

const CARD: SimBlock = { rect: { x: 40, y: 500, width: 1200, height: 200 }, over: { framed: true } };
/** A big headline right above the left half of the card: a bubble there would cover it, so none is shown */
const TITLE = { x: 40, y: 260, width: 640, height: 170 };
const HEADLINE: SimBlock = { rect: TITLE, over: { semantic: 'heading', framed: false, climbLeft: false, climbRight: false, walkableSegments: [] } };

describe('两只宠物一起第一次来到网页上', () => {
  it.each([
    ['头顶空着', undefined],
    ['左半边头顶是一行大标题', HEADLINE],
  ])('%s：几秒里就有一只开口打招呼，站在标题底下的不抢着说', async (_name, title) => {
    for (let seed = 1; seed <= 20; seed++) {
      await withSeededRandom(seed, async () => {
        const page = new SimPage({ width: 1280, height: 720, blocks: { card: CARD, ...(title && { title }) } });
        const st = await createSimStage({ page, pets: [createChameleon, createChameleon], localHour: 14 });
        try {
          await st.run(14);
          const hellos = st.pets.flatMap((p) => p.frames.filter((f) => f.said === 'line.hello.first'));
          expect(hellos.length, `种子 ${seed}：开口的只数`).toBe(1);
          if (title) expect(hellos[0]?.x, `种子 ${seed}：站在标题底下说的`).toBeGreaterThan(TITLE.x + TITLE.width);
          else expect(hellos[0]?.t, `种子 ${seed}`).toBeLessThan(4);
        } finally {
          st.dispose();
        }
      });
    }
  }, 60_000);
});
