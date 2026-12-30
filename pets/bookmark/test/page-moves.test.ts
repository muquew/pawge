import { createSimStage, entityId, SimPage, withSeededRandom, type SimBlock, type SimStage } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createBookmark } from '../src/index.js';

/** Cards one under another in the middle of the window */
function cards(): SimPage {
  const blocks: Record<string, SimBlock> = {};
  for (let i = 0; i < 12; i++) blocks[`c${String(i)}`] = { rect: { x: 300, y: 160 + i * 260, width: 700, height: 200 } };
  return new SimPage({ width: 1280, height: 800, blocks });
}

async function withStage(seed: number, page: SimPage, run: (st: SimStage) => Promise<void>): Promise<void> {
  await withSeededRandom(seed, async () => {
    const st = await createSimStage({ page, pets: [createBookmark], localHour: 14 });
    try {
      await run(st);
    } finally {
      st.dispose();
    }
  });
}

describe('the page moves the pet', () => {
  it('a trick the visitor asked for is scrolled away half way: once it is back it says so, as if it had noticed', async () => {
    let told = 0;
    for (let seed = 1; seed <= 4; seed++) {
      await withStage(seed, cards(), async (st) => {
        const pet = st.pets[0] ?? expect.fail('no pet');
        await st.run(14);
        pet.command({ type: 'castSkill', skillId: 'stamp', origin: 'user', targetId: pet.now().anchor ?? entityId('c1') });
        for (let i = 0; i < 100 && !['windup', 'sustain'].includes(pet.now().skillStage ?? ''); i++) await st.run(0.1);
        if (!['windup', 'sustain'].includes(pet.now().skillStage ?? '')) return;
        const from = st.timeSec();
        await st.scrollTo(1500, 0.5);
        await st.run(12);
        const after = pet.frames.filter((f) => f.t > from);
        const line = after.find((f) => f.said !== null);
        expect(line?.said, `seed ${String(seed)}`).toMatch(/skill\.interrupted$/);
        expect(line?.inView, `seed ${String(seed)}`).toBe(true);
        told++;
      });
    }
    expect(told).toBeGreaterThan(1);
  }, 60_000);

  it('the card under it goes away: it is startled, looks back at where it stood, and only then carries on', async () => {
    for (let seed = 1; seed <= 4; seed++) {
      await withStage(seed, cards(), async (st) => {
        const pet = st.pets[0] ?? expect.fail('no pet');
        await st.run(20);
        const { anchor } = pet.now();
        const id = [...st.page.blocks.keys()].find((k) => entityId(k) === anchor);
        if (id === undefined) return;
        const from = st.timeSec();
        st.page.blocks.delete(id);
        await st.run(12);
        const after = pet.frames.filter((f) => f.t > from);
        expect(after.some((f) => f.expression === 'surprised'), `seed ${String(seed)}`).toBe(true);
        const down = after.findIndex((f) => f.stance === 'grounded' && f.inView);
        // no wave, no trick, no sitting down in the first second and a half back on its feet
        const next = after.slice(down, down + 45).map((f) => f.pose);
        expect(next.filter((p) => ['wave', 'cheer', 'sit', 'read', 'x-standInCard'].includes(p)), `seed ${String(seed)}`).toEqual([]);
      });
    }
  }, 60_000);

  it('words come up over its head: it looks at them for a moment before it walks off', async () => {
    let seen = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const page = cards();
      await withStage(seed, page, async (st) => {
        const pet = st.pets[0] ?? expect.fail('no pet');
        await st.run(25);
        const at = pet.now();
        if (at.ground === null || at.stance !== 'grounded' || at.skill !== null) return;
        const from = st.timeSec();
        page.blocks.set('note', { rect: { x: at.x - 90, y: at.y - 60 + page.scrollY, width: 180, height: 30 }, over: { semantic: 'text', perch: 'never', framed: false } });
        await st.run(8);
        const after = pet.frames.filter((f) => f.t > from);
        const go = after.findIndex((f) => Math.abs(f.x - at.x) > 3);
        if (go < 0) return;
        seen++;
        expect((after[go]?.t ?? 0) - from, `seed ${String(seed)}`).toBeGreaterThan(0.7);
        expect(after.slice(0, go).some((f) => f.expression === 'curious'), `seed ${String(seed)}`).toBe(true);
      });
    }
    expect(seen).toBeGreaterThan(1);
  }, 60_000);
});
