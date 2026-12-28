import { createSimStage, entityId, SimPage, withSeededRandom, type SimBlock } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createChameleon } from '../src/index.js';

const CARD = { x: 40, y: 500, width: 520, height: 120 };
const WORDS = { framed: false, climbLeft: false, climbRight: false, walkableSegments: [] } as const;
/** How perception reports a box that is on screen but not looked at yet: a frame, and nothing to stand on or climb */
const UNREAD: SimBlock = { rect: CARD, over: { framed: true, climbLeft: false, climbRight: false, walkableSegments: [] } };

describe('它在隔壁那张卡片上，目标所在的卡片里除了目标只有字', () => {
  it.each([
    ['tongue-pull', '一眼看得清', { rect: CARD, over: { framed: true } }],
    ['tongue-glyph', '一眼看得清', { rect: CARD, over: { framed: true } }],
    ['tongue-pull', '刚滚进来、还没看清', UNREAD],
    ['tongue-glyph', '刚滚进来、还没看清', UNREAD],
  ] as const)('%s（卡片%s）：跳到那张卡片的上沿去演，不说够不着', async (skill, _name, card) => {
    for (const seed of [1, 2, 3]) {
      await withSeededRandom(seed, async () => {
        const page = new SimPage({ width: 1280, height: 720, blocks: { next: { rect: { x: 600, y: 300, width: 520, height: 100 }, over: { framed: true } } } });
        const st = await createSimStage({ page, pets: [createChameleon], localHour: 14 });
        try {
          const pet = st.pets[0];
          if (!pet) throw new Error('no pet');
          await st.run(10);
          page.blocks.set('card', card);
          page.blocks.set('heading', { rect: { x: 64, y: 520, width: 150, height: 28 }, over: { ...WORDS, semantic: 'heading' } });
          page.blocks.set('line', { rect: { x: 64, y: 556, width: 300, height: 18 }, over: { ...WORDS, semantic: 'text' } });
          page.blocks.set('button', { rect: { x: 64, y: 580, width: 90, height: 32 }, over: { semantic: 'control' } });
          await st.run(0.3);
          const { t } = pet.now();
          expect(pet.now().anchor).toBe(entityId('next'));
          expect(pet.command({ type: 'castSkill', skillId: skill, targetId: entityId(skill === 'tongue-pull' ? 'button' : 'heading'), origin: 'user' })).toBe(true);
          await st.run(0.6);
          page.blocks.set('card', { rect: CARD, over: { framed: true } });
          await st.run(16);
          const shot = pet.frames.find((f) => f.t > t && f.skill === skill && f.pose === 'x-tongueShot');
          expect(shot, `种子 ${seed}：没演`).toBeDefined();
          expect(shot?.anchor).toBe(entityId('card'));
        } finally {
          st.dispose();
        }
      });
    }
  }, 60_000);

  it('它就趴在正下方那张卡片上、舌头够得着：原地开拽，不多跳一趟到上面去', async () => {
    for (const seed of [1, 2, 3]) {
      await withSeededRandom(seed, async () => {
        const page = new SimPage({ width: 1280, height: 900, blocks: { below: { rect: { x: 40, y: 700, width: 520, height: 120 }, over: { framed: true } } } });
        const st = await createSimStage({ page, pets: [createChameleon], localHour: 14 });
        try {
          const pet = st.pets[0];
          if (!pet) throw new Error('no pet');
          await st.run(10);
          page.blocks.set('card', { rect: CARD, over: { framed: true } });
          page.blocks.set('line', { rect: { x: 64, y: 520, width: 300, height: 18 }, over: { ...WORDS, semantic: 'text' } });
          page.blocks.set('button', { rect: { x: 64, y: 570, width: 90, height: 32 }, over: { semantic: 'control' } });
          await st.run(0.3);
          const { t } = pet.now();
          expect(pet.now().anchor).toBe(entityId('below'));
          expect(pet.command({ type: 'castSkill', skillId: 'tongue-pull', targetId: entityId('button'), origin: 'user' })).toBe(true);
          await st.run(16);
          const played = pet.frames.filter((f) => f.t > t && f.skill === 'tongue-pull');
          expect(played.some((f) => f.pose === 'x-tongueShot'), `种子 ${seed}：没演`).toBe(true);
          expect(played.filter((f) => f.anchor === entityId('card')), `种子 ${seed}`).toEqual([]);
        } finally {
          st.dispose();
        }
      });
    }
  }, 60_000);
});
