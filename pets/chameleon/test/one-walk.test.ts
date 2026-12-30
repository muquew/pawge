import type { PetDirectorCommand } from '@pawge/contracts';
import { createSimStage, entityId, SimPage, withSeededRandom, type SimBlock, type SimFrame, type SimPet, type SimStage } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createChameleon } from '../src/index.js';

const WORDS = { framed: false, climbLeft: false, climbRight: false, walkableSegments: [] } as const;
const words = (x: number, y: number, width: number, height: number, semantic: 'heading' | 'text' = 'text'): SimBlock => ({ rect: { x, y, width, height }, over: { ...WORDS, semantic } });
const button = (x: number, y: number, width: number, height: number): SimBlock => ({ rect: { x, y, width, height }, over: { semantic: 'control', material: 'control', perch: 'never', walkableSegments: [] } });
const card = (x: number, y: number, width: number, height: number): SimBlock => ({ rect: { x, y, width, height }, over: { framed: true } });

async function stage(page: SimPage, seed: number, pets: number, act: (st: SimStage, all: ReadonlyArray<SimPet>) => Promise<void>): Promise<void> {
  await withSeededRandom(seed, async () => {
    const st = await createSimStage({ page, pets: Array.from({ length: pets }, () => createChameleon), localHour: 14 });
    try {
      await st.run(6);
      await act(st, st.pets);
    } finally {
      st.dispose();
    }
  });
}

/** Walks it there and waits until it stands still */
async function stand(st: SimStage, pet: SimPet, x: number, y: number, on: string): Promise<void> {
  for (let i = 0; i < 40; i++) {
    pet.command({ type: 'goToPoint', x, y });
    await st.run(1);
    const f = pet.now();
    if (f.anchor === entityId(on) && Math.abs(f.x - x) < 30 && f.stance === 'grounded') return;
  }
  throw new Error(`never got to ${String(x)}: ${JSON.stringify(pet.now())}`);
}

const cast = (skillId: string, target: string): PetDirectorCommand => ({ type: 'castSkill', skillId, targetId: entityId(target), origin: 'user' });

/** How far it walks along the page before its tongue comes out, and how far that brings it */
function walked(pet: SimPet, skillId: string, from: SimFrame): { readonly px: number; readonly from: number } {
  const during = pet.frames.filter((f) => f.t > from.t && f.skill === skillId);
  const shot = during.findIndex((f) => f.pose === 'x-tongueShot');
  if (shot < 0) throw new Error('never did it');
  let px = 0;
  let { x } = from;
  for (const f of during.slice(0, shot + 1)) {
    px += Math.abs(f.x - x);
    ({ x } = f);
  }
  return { px, from: Math.abs(x - from.x) };
}
/** A step back or one to turn round is fine; running past the place and back again is not */
const STEPS_PX = 40;

describe('it settles where to stand before it takes a step', () => {
  it.each([120, 200, 280, 360, 460])('a letter from a heading level with the left edge of the card it stands on, setting out from %i: one walk there, no running past and back', async (x) => {
    const page = new SimPage({ width: 1080, height: 860, blocks: { heading: { rect: { x: 40, y: 104, width: 352, height: 95 }, over: { framed: true, semantic: 'heading' } }, card: card(40, 325, 480, 130), words: words(63, 366, 425, 48), next: card(560, 325, 480, 130), below: card(40, 585, 480, 85) } });
    await stage(page, 3, 1, async (st, [pet]) => {
      if (!pet) throw new Error('no pet');
      await stand(st, pet, x, 325, 'card');
      const from = pet.now();
      expect(pet.command(cast('tongue-glyph', 'heading'))).toBe(true);
      await st.run(6);
      const way = walked(pet, 'tongue-glyph', from);
      expect(way.px).toBeLessThan(way.from + STEPS_PX);
    });
  }, 60_000);

  it('the other pet sits between it and the button: it does it from the side it is on, or gets past once, but not past and back again', async () => {
    const page = new SimPage({ width: 768, height: 1024, blocks: { lead: words(34, 450, 700, 61), start: button(34, 532, 193, 60), under: words(34, 614, 386, 26), window: card(20, 756, 728, 498), title: words(57, 825, 655, 64, 'heading') } });
    for (const seed of [1, 2, 3])
      await stage(page, seed, 2, async (st, all) => {
        // whichever stands farther right is the one asked, so that neither has to get past the other first
        const [friend, pet] = [...all].sort((a, b) => a.now().x - b.now().x);
        if (!pet || !friend) throw new Error('no pets');
        await stand(st, pet, 516, 756, 'window');
        await stand(st, friend, 363, 756, 'window');
        const from = pet.now();
        expect(pet.command(cast('tongue-pull', 'start'))).toBe(true);
        await st.run(8);
        const way = walked(pet, 'tongue-pull', from);
        expect(way.px, `seed ${String(seed)}`).toBeLessThan(way.from + STEPS_PX);
      });
  }, 60_000);

  it.each([320, 440, 500, 560, 620, 700])('a badge in the bottom line of a card with words, setting out along the top of that card from %i: from the top edge, not down onto the button beside the badge, in front of the words', async (x) => {
    const small = (bx: number, y: number, width: number, height: number, semantic: 'control' | 'media'): SimBlock => ({ rect: { x: bx, y, width, height }, over: { semantic, material: semantic, framed: true } });
    const page = new SimPage({ width: 1000, height: 800, blocks: { card: card(120, 180, 760, 148), heading: words(139, 200, 160, 21, 'heading'), line: words(139, 238, 380, 18), more: small(139, 270, 108, 43, 'control'), badge: small(251, 280, 55, 26, 'media'), below: card(120, 498, 760, 91) } });
    await stage(page, 3, 1, async (st, [pet]) => {
      if (!pet) throw new Error('no pet');
      await stand(st, pet, x, 180, 'card');
      const { t } = pet.now();
      expect(pet.command(cast('badge-carry', 'badge'))).toBe(true);
      await st.run(12);
      const during = pet.frames.filter((f) => f.t > t && f.skill === 'badge-carry');
      expect(during.some((f) => f.pose === 'x-tongueShot'), 'never did it').toBe(true);
      expect(Math.max(...during.map((f) => f.y))).toBeLessThan(182);
    });
  }, 60_000);
});
