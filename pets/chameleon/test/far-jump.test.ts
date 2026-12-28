import { createSimStage, entityId, SimPage, withSeededRandom, type SimBlock } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createChameleon } from '../src/index.js';

describe('一下跳到网页另一头，马上点名倒挂', () => {
  it.each([1, 2, 3, 4])('卡片的边还没看清（慢机器上要一两秒）：等看清了再跳上去演，不穿过卡片掉到窗口底下、说够不着（种子 %s）', async (seed) => {
    await withSeededRandom(seed, async () => {
      const card = { x: 24, y: 220, width: 900, height: 120 };
      const blind: SimBlock = { rect: card, over: { walkableSegments: [] } };
      const page = new SimPage({ width: 1280, height: 720, blocks: { card: blind, low: { rect: { x: 100, y: 3400, width: 700, height: 160 } } } });
      page.scrollTo(3000, 0);
      const st = await createSimStage({ page, pets: [createChameleon], localHour: 14 });
      try {
        const pet = st.pets[0];
        if (!pet) throw new Error('no pet');
        await st.run(10);
        page.scrollTo(0, pet.now().t * 1000);
        await st.run(0.3);
        const { t } = pet.now();
        expect(pet.command({ type: 'castSkill', skillId: 'tail-hang', targetId: entityId('card'), origin: 'user' })).toBe(true);
        await st.run(1.2);
        page.blocks.set('card', { rect: card });
        await st.run(20);
        expect(pet.frames.some((f) => f.t > t && f.skill === 'tail-hang' && f.pose === 'x-tailHang'), '没演').toBe(true);
      } finally {
        st.dispose();
      }
    });
  }, 30_000);
});
