import type { PageSnapshot } from '@pawge/contracts';
import { createSimStage, entityId, platform, SimPage, withSeededRandom, type SimPet } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createChameleon } from '../src/index.js';

/** An input box: only a visitor's hand puts a pet on it (PageSnapshot.ledges), it never goes there of its own accord */
class PageWithInput extends SimPage {
  readonly ledges: PageSnapshot['platforms'];

  /** lean: how much lower the right end of its top edge sits (a card laid down askew); 0 is level */
  constructor(lean: number) {
    super({ width: 1280, height: 800, blocks: { card: { rect: { x: 60, y: 620, width: 1160, height: 120 } } } });
    const rect = { x: 500, y: 300, width: 300, height: 48 + lean };
    this.ledges = [platform('input', rect, { semantic: 'control', climbLeft: false, climbRight: false, surfaceColor: [240, 120, 40, 255], ...(lean > 0 ? { topLine: { x0: 500, y0: 300, x1: 800, y1: 300 + lean } } : {}) })];
  }

  override snapshot(base: PageSnapshot, nowMs: number): PageSnapshot {
    return { ...super.snapshot(base, nowMs), ledges: this.ledges };
  }
}

/** Puts the chameleon on the input box and hands it over */
async function onInput(seed: number, lean: number, use: (pet: SimPet, run: (sec: number) => Promise<unknown>) => Promise<void>): Promise<void> {
  await withSeededRandom(seed, async () => {
    const page = new PageWithInput(lean);
    const st = await createSimStage({ page, pets: [createChameleon], localHour: 14 });
    try {
      const pet = st.pets[0];
      if (!pet) throw new Error('no pet');
      await st.run(6);
      const s = pet.now();
      pet.touch({ type: 'grabStart', x: s.x, y: s.y - 30 });
      await st.run(0.5, () => {
        pet.touch({ type: 'dragMove', x: 650, y: 262, dx: 0, dy: 0 });
      });
      pet.touch({ type: 'throwRelease', x: 650, y: 262, vx: 0, vy: 0 });
      await st.run(3);
      expect([pet.now().stance, pet.now().anchor]).toEqual(['grounded', entityId('input')]);
      await use(pet, (sec) => st.run(sec));
    } finally {
      st.dispose();
    }
  });
}

describe('put on an input box, where it never goes by itself', () => {
  it.each([[1, 0], [2, 0], [3, 0], [1, 24], [2, 24], [3, 24]])('asked for camouflage, it changes colour right there (seed %i, laid down %i px askew)', async (seed, lean) => {
    await onInput(seed, lean, async (pet, run) => {
      const from = pet.frames.length;
      expect(pet.command({ type: 'castSkill', skillId: 'camouflage', origin: 'user' })).toBe(true);
      await run(6);
      const seen = pet.frames.slice(from);
      expect(seen.some((f) => f.skill === 'camouflage' && f.pose === 'x-camoFreeze')).toBe(true);
      expect(new Set(seen.map((f) => f.anchor))).toEqual(new Set([entityId('input')]));
      // the feet stay on the edge it can be seen standing on
      expect(Math.max(...seen.map((f) => Math.abs(f.y - (300 + ((f.x - 500) / 300) * lean))))).toBeLessThan(1);
    });
  });

  it.each([0, 24])('having it in the list of stands does not make it move: it sits there a good while (%i px askew)', async (lean) => {
    await onInput(4, lean, async (pet, run) => {
      const { x } = pet.now();
      await run(6);
      expect([pet.now().anchor, Math.abs(pet.now().x - x) < 40]).toEqual([entityId('input'), true]);
    });
  });
});
