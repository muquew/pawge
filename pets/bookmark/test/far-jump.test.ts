import { createSimStage, entityId, SimPage, withSeededRandom, type SimBlock } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createBookmark } from '../src/index.js';

describe('一下跳到网页另一头，周围还没看清就点名', () => {
  it.each([
    ['highlight', 1],
    ['highlight', 2],
    ['magnifier', 1],
    ['magnifier', 2],
  ])('%s：起先只认得出点的那段字，等底下的卡片认出来再站上去演，不当成没地方站就算了（种子 %s）', async (skill, seed) => {
    await withSeededRandom(seed, async () => {
      const lines = [0, 1, 2].map((i) => ({ x: 100, y: 300 + i * 28, width: 660, height: 28 }));
      const words: SimBlock = { rect: { x: 100, y: 300, width: 660, height: 84 }, over: { semantic: 'text', framed: false, climbLeft: false, climbRight: false, walkableSegments: [], lines } };
      // the next paragraph is known at once: more words, nothing to stand on, and no reason to stop waiting
      const more: SimBlock = { rect: { x: 100, y: 396, width: 660, height: 20 }, over: { semantic: 'text', framed: false, climbLeft: false, climbRight: false, walkableSegments: [] } };
      const page = new SimPage({ width: 1280, height: 720, blocks: { words, more, low: { rect: { x: 100, y: 3400, width: 700, height: 160 } } } });
      page.scrollTo(3000, 0);
      const st = await createSimStage({ page, pets: [createBookmark], localHour: 14 });
      try {
        const pet = st.pets[0];
        if (!pet) throw new Error('no pet');
        await st.run(10);
        page.scrollTo(0, pet.now().t * 1000);
        page.signals = { stillReading: true };
        await st.run(0.3);
        const { t } = pet.now();
        expect(pet.command({ type: 'castSkill', skillId: skill, targetId: entityId('words'), origin: 'user' })).toBe(true);
        await st.run(3);
        page.blocks.set('card', { rect: { x: 100, y: 420, width: 660, height: 120 } });
        page.signals = {};
        await st.run(20);
        const did = pet.frames.filter((f) => f.t > t && f.skill === skill && f.skillStage === 'sustain');
        expect(did.length, '没演').toBeGreaterThan(0);
        expect([...new Set(did.map((f) => f.anchor))]).toEqual([entityId('card')]);
      } finally {
        st.dispose();
      }
    });
  }, 30_000);
});
