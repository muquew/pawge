import { createSimStage, entityId, SimPage, withSeededRandom } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createChameleon } from '../src/index.js';

const CARD = { x: 40, y: 500, width: 1100, height: 160 };
const WORDS = { framed: false, climbLeft: false, climbRight: false, walkableSegments: [] } as const;

describe('同伴站在它和目标中间', () => {
  it('访客点了“卷走一个字”：从同伴头顶跳过去再卷，不在同伴跟前停下、说够不着', async () => {
    for (const seed of [1, 2, 3]) {
      await withSeededRandom(seed, async () => {
        const page = new SimPage({ width: 1280, height: 720, blocks: { card: { rect: CARD, over: { framed: true } }, heading: { rect: { x: 170, y: 530, width: 160, height: 28 }, over: { ...WORDS, semantic: 'heading' } } } });
        const st = await createSimStage({ page, pets: [createChameleon, createChameleon], localHour: 14 });
        try {
          const [pet, friend] = st.pets;
          if (!pet || !friend) throw new Error('no pets');
          await st.run(6);
          const place = async (): Promise<boolean> => {
            for (let i = 0; i < 20; i++) {
              // the one going furthest first, or it would have to get past the other
              pet.command({ type: 'goToPoint', x: 1040, y: 500 });
              friend.command({ type: 'goToPoint', x: 600, y: 500 });
              await st.run(2);
              const [a, b] = [pet.now(), friend.now()];
              if (a.anchor === entityId('card') && b.anchor === entityId('card') && a.x > 900 && Math.abs(b.x - 600) < 60) return true;
            }
            return false;
          };
          expect(await place(), `种子 ${seed}：没站好`).toBe(true);
          const { t } = pet.now();
          expect(pet.command({ type: 'castSkill', skillId: 'tongue-glyph', targetId: entityId('heading'), origin: 'user' })).toBe(true);
          await st.run(18, () => void friend.command({ type: 'goToPoint', x: 600, y: 500 }));
          const during = pet.frames.filter((f) => f.t > t && f.skill === 'tongue-glyph');
          expect(during.some((f) => f.pose === 'x-tongueShot'), `种子 ${seed}：没演`).toBe(true);
          expect(during.find((f) => f.pose === 'x-tongueShot')?.x).toBeLessThan(600);
        } finally {
          st.dispose();
        }
      });
    }
  }, 60_000);
});
