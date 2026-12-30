import { parseColor } from '@pawge/kit-render-2d';
import { createSimStage, entityId, SimPage, withSeededRandom, type SimPet } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createChameleon } from '../src/index.js';

/** Every colour its body is painted with in this frame */
const paint = (pet: SimPet): ReadonlyArray<ReturnType<typeof parseColor>> =>
  [...new Set(pet.fw.surfaces.body.recorder.calls.filter((c) => c.method === 'set:fillStyle').map((c) => String(c.args[0])))].filter((c) => c !== 'transparent').map(parseColor);

describe('told to go to sleep', () => {
  it('lying down, it keeps the colour it has: no pale patch sweeps over it and out again before it slowly turns the colour of its bed', async () => {
    await withSeededRandom(5, async () => {
      const page = new SimPage({ width: 1280, height: 720, blocks: { card: { rect: { x: 200, y: 400, width: 700, height: 200 }, over: { framed: true } } } });
      const st = await createSimStage({ page, pets: [createChameleon], localHour: 14 });
      try {
        const pet = st.pets[0];
        if (!pet) throw new Error('no pet');
        await st.run(8);
        expect(pet.now().anchor).toBe(entityId('card'));
        expect(pet.command({ type: 'rest', asleep: true })).toBe(true);
        for (let i = 0; i < 600 && pet.now().stance !== 'sleeping'; i++) await st.run(1 / 60);
        await st.run(1 / 30);
        expect(pet.now().pose).toBe('sleep');
        const own = paint(pet);
        expect(own.length).toBeGreaterThan(5);
        let worst = 0;
        for (let i = 0; i < 60; i++) {
          await st.run(1 / 60);
          for (const c of paint(pet)) worst = Math.max(worst, Math.min(...own.map((o) => Math.hypot(...o.map((v, k) => v - (c[k] ?? 0))))));
        }
        // a second into its sleep the white card has only just begun to show on it
        expect(worst).toBeLessThan(25);
      } finally {
        st.dispose();
      }
    });
  }, 30_000);
});
