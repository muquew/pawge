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

describe('一下跳到网页另一头，周围还没看清就点名', () => {
  it.each([
    ['badge-carry', 1],
    ['badge-carry', 2],
    ['tongue-pull', 1],
    ['tongue-pull', 2],
  ])('%s：起先只认得出点的那个徽章，等旁边的台面认出来再过去演，不当成没地方站就算了（种子 %s）', async (skill, seed) => {
    await withSeededRandom(seed, async () => {
      const badge: SimBlock = { rect: { x: 24, y: 426, width: 88, height: 46 }, over: { semantic: 'control', material: 'control' } };
      const card: SimBlock = { rect: { x: 24, y: 330, width: 700, height: 60 } };
      // a line of words right above it is known at once: that is nothing to stand on, and no reason to stop waiting
      const words: SimBlock = { rect: { x: 24, y: 396, width: 300, height: 24 }, over: { semantic: 'text', framed: false, climbLeft: false, climbRight: false, walkableSegments: [] } };
      const page = new SimPage({ width: 1280, height: 720, blocks: { badge, words, low: { rect: { x: 100, y: 3400, width: 700, height: 160 } } } });
      page.scrollTo(3000, 0);
      const st = await createSimStage({ page, pets: [createChameleon], localHour: 14 });
      try {
        const pet = st.pets[0];
        if (!pet) throw new Error('no pet');
        await st.run(10);
        page.scrollTo(0, pet.now().t * 1000);
        page.signals = { stillReading: true };
        await st.run(0.3);
        const { t } = pet.now();
        expect(pet.command({ type: 'castSkill', skillId: skill, targetId: entityId('badge'), origin: 'user' })).toBe(true);
        await st.run(3);
        page.blocks.set('card', card);
        page.signals = {};
        await st.run(20);
        const did = pet.frames.filter((f) => f.t > t && f.skill === skill && f.pose === 'x-tongueShot');
        expect(did.length, '没演').toBeGreaterThan(0);
        expect([...new Set(did.map((f) => f.anchor))]).toEqual([entityId('card')]);
      } finally {
        st.dispose();
      }
    });
  }, 30_000);
});

describe('点了按钮、网页自己滚过去的时候就点名', () => {
  it.each([1, 2, 3])('先试的近处只有字、站不上去，这期间网页滚走了一截：照滚完以后的位置找，还是站到那张卡片上演（种子 %s）', async (seed) => {
    await withSeededRandom(seed, async () => {
      const page = new SimPage({ width: 1280, height: 720, blocks: {
        top: { rect: { x: 700, y: 300, width: 400, height: 100 } },
        card: { rect: { x: 24, y: 640, width: 700, height: 330 } },
        words: { rect: { x: 48, y: 840, width: 400, height: 28 }, over: { semantic: 'text', framed: false, climbLeft: false, climbRight: false, walkableSegments: [] } },
        button: { rect: { x: 48, y: 900, width: 110, height: 46 }, over: { semantic: 'control', material: 'control', perch: 'never', walkableSegments: [] } },
        next: { rect: { x: 24, y: 1240, width: 700, height: 200 } },
      } });
      const st = await createSimStage({ page, pets: [createChameleon], localHour: 14 });
      try {
        const pet = st.pets[0];
        if (!pet) throw new Error('no pet');
        await st.run(10);
        const { t } = pet.now();
        expect(pet.command({ type: 'castSkill', skillId: 'tongue-pull', targetId: entityId('button'), origin: 'user' })).toBe(true);
        await st.scrollTo(560, 0.6);
        await st.run(20);
        const did = pet.frames.filter((f) => f.t > t && f.skill === 'tongue-pull' && f.pose === 'x-tongueShot');
        expect(did.length, '没演').toBeGreaterThan(0);
        expect([...new Set(did.map((f) => f.anchor))]).toEqual([entityId('card')]);
      } finally {
        st.dispose();
      }
    });
  }, 30_000);
});
