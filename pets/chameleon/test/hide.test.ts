import { createSimStage, SimPage, withSeededRandom, type SimBlock, type SimFrame, type SimStage } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createChameleon } from '../src/index.js';

/** A feed: cards one under another in the middle of the window, a small gap between them, words in each. */
function feed(phone: boolean): SimPage {
  const blocks: Record<string, SimBlock> = {};
  const [x, width] = phone ? [12, 369] : [430, 580];
  for (let i = 0; i < 12; i++) blocks[`c${String(i)}`] = { rect: { x, y: 80 + i * 260, width, height: 236 } };
  return new SimPage({ ...(phone ? { width: 393, height: 760 } : { width: 1440, height: 900 }), blocks });
}

/** How many times it hid behind a card and looked out over it, and for how long in all */
function peeks(st: SimStage): { times: number; sec: number } {
  const seen = (st.pets[0]?.frames ?? []).map((f) => f.pose === 'peek' && f.stance === 'grounded');
  return { times: seen.filter((q, i) => q && seen[i - 1] !== true).length, sec: seen.filter(Boolean).length / 30 };
}

describe('普通网页上的卡片', () => {
  it.each([['电脑上', false], ['手机上', true]] as const)('它自己躲到卡片后面去偷看：几分钟里总有一两回，又不是没完没了（%s）', async (_where, phone) => {
    await withSeededRandom(1, async () => {
      const st = await createSimStage({ page: feed(phone), pets: [createChameleon] });
      try {
        await st.run(480);
        const p = peeks(st);
        expect(p.times).toBeGreaterThanOrEqual(1);
        expect(p.times).toBeLessThanOrEqual(8);
        expect(p.sec / p.times).toBeGreaterThan(5);
      } finally {
        st.dispose();
      }
    });
  }, 60_000);

  /** Runs until it has been looking out from behind a card for a second or two */
  async function hidden(st: SimStage): Promise<SimStage['pets'][number]> {
    const pet = st.pets[0];
    if (!pet) throw new Error('no pet');
    for (let i = 0; i < 600 && pet.now().pose !== 'peek'; i++) await st.run(0.5);
    await st.run(2.5);
    expect(pet.now().pose, '前提：正躲着').toBe('peek');
    return pet;
  }

  it.each([
    ['叫它睡觉', { type: 'rest', asleep: true }, (f: SimFrame) => f.stance === 'sleeping'],
    ['点名演一个', { type: 'castSkill', skillId: 'camouflage', origin: 'user' }, (f: SimFrame) => f.skill === 'camouflage' && f.skillStage !== 'approach'],
    ['叫它过来', { type: 'goToPoint', x: 720, y: 600 }, (f: SimFrame) => f.pose === 'walk' || f.pose === 'run' || f.stance === 'airborne'],
  ] as const)('躲着的时候%s：先从卡片后面出来，几秒里就照办，不蹲在后面装没听见', async (_what, cmd, done) => {
    await withSeededRandom(2, async () => {
      const st = await createSimStage({ page: feed(false), pets: [createChameleon] });
      try {
        const pet = await hidden(st);
        const { t } = pet.now();
        expect(pet.command(cmd)).toBe(true);
        await st.run(8);
        const at = pet.frames.find((f) => f.t > t && done(f));
        expect(at?.t).toBeLessThan(t + 8);
        // it gets up as it starts, and is out where all of it can be seen a second later, not down behind the card
        const out = pet.frames.find((f) => at !== undefined && f.t > at.t + 1 && f.stance !== 'airborne');
        if (out?.ground) expect(Math.abs(out.y - out.ground.y)).toBeLessThan(2);
      } finally {
        st.dispose();
      }
    });
  }, 60_000);
});
