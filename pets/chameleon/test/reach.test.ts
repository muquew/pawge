import type { PetDirectorCommand } from '@pawge/contracts';
import { createSimStage, entityId, SimPage, withSeededRandom, type SimBlock, type SimFrame, type SimPet } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createChameleon } from '../src/index.js';

/** Something small to press: it keeps clear of it, and can't stand on it */
const button = (x: number, y: number, width: number, height = 32): SimBlock => ({ rect: { x, y, width, height }, over: { semantic: 'control', material: 'control', perch: 'never', walkableSegments: [] } });

/**
 * The top of an ordinary site: a menu right along the top edge of the first section, which is as wide as the window. The
 * only stretch of that edge where its body covers no word is in the middle, between the search box and the menu
 */
const site = (): SimPage =>
  new SimPage({ width: 1280, height: 720, blocks: {
    section: { rect: { x: 0, y: 90, width: 1280, height: 250 } },
    logo: button(24, 40, 90),
    search: button(150, 40, 440),
    menu: button(800, 40, 260),
    login: button(1150, 40, 90),
    version: button(210, 190, 110),
    right: { rect: { x: 900, y: 460, width: 340, height: 180 } },
    left: { rect: { x: 40, y: 460, width: 340, height: 180 } },
  } });

async function on(page: SimPage, start: string, seed: number, act: (pet: SimPet, run: (sec: number) => Promise<void>) => Promise<void>): Promise<void> {
  await withSeededRandom(seed, async () => {
    const st = await createSimStage({ page, pets: [createChameleon], localHour: 14 });
    try {
      const pet = st.pets[0];
      if (!pet) throw new Error('no pet');
      await st.run(6);
      pet.command({ type: 'goToPlatform', targetId: entityId(start) });
      for (let i = 0; i < 40 && (pet.now().anchor !== entityId(start) || pet.now().stance !== 'grounded'); i++) await st.run(0.5);
      expect(pet.now().anchor).toBe(entityId(start));
      // landed on its near end, it walks on to the middle: let it get there
      for (let i = 0, x = NaN; i < 20 && x !== pet.now().x; i++) {
        ({ x } = pet.now());
        await st.run(0.5);
      }
      await act(pet, (sec) => st.run(sec));
    } finally {
      st.dispose();
    }
  });
}

const cast = (skillId: string, target: string): PetDirectorCommand => ({ type: 'castSkill', skillId, targetId: entityId(target), origin: 'user' });

describe('it goes to the thing you picked, not away from it', () => {
  it.each([
    ['tongue-pull', 'login', 'right'],
    ['tongue-pull', 'login', 'left'],
    ['badge-carry', 'login', 'right'],
    ['badge-carry', 'version', 'left'],
    ['tongue-pull', 'version', 'right'],
  ] as const)('%s on %s, setting out from the card on the %s: beside it, not at the far end of the page header', async (skill, target, start) => {
    for (const seed of [1, 2]) {
      const page = site();
      const r = page.rectOf(target);
      if (!r) throw new Error('no target');
      const away = (f: SimFrame): number => Math.abs(f.x - (r.x + r.width / 2));
      await on(page, start, seed, async (pet, run) => {
        const { t } = pet.now();
        const from = away(pet.now());
        expect(pet.command(cast(skill, target))).toBe(true);
        await run(18);
        const during = pet.frames.filter((f) => f.t > t && f.skill === skill);
        const shot = during.filter((f) => f.pose === 'x-tongueShot');
        expect(shot.length, `seed ${String(seed)}: never did it`).toBeGreaterThan(0);
        // it does it from close by, and was never farther off on the way than when it set out
        expect(Math.max(...shot.map(away))).toBeLessThan(260);
        expect(Math.max(...during.filter((f) => f.skillStage === 'approach').map(away))).toBeLessThan(Math.max(from, 160) + 40);
      });
    }
  }, 60_000);

  it('nothing to stand on near it: it is not offered, and asked all the same it stays where it is', async () => {
    const page = new SimPage({ width: 1280, height: 720, blocks: {
      lonely: button(40, 200, 110),
      near: button(1010, 330, 90),
      shelf: { rect: { x: 760, y: 420, width: 460, height: 160 } },
    } });
    await on(page, 'shelf', 3, async (pet, run) => {
      for (const skill of ['tongue-pull', 'badge-carry']) {
        const offered = pet.pet.getTargetCandidates?.(skill).filter((c) => c.ok === true).map((c) => c.id);
        expect(offered, skill).toEqual([entityId('near')]);
        expect(pet.pet.getTargetCandidates?.(skill).find((c) => c.id === entityId('lonely'))?.ok).toEqual({ reasonKey: 'reason.reach' });
      }
      const { t, x, anchor } = pet.now();
      expect(pet.command(cast('tongue-pull', 'lonely'))).toBe(false);
      await run(1.2);
      const after = pet.frames.filter((f) => f.t > t);
      expect(after.some((f) => f.pose === 'shrug')).toBe(true);
      expect(new Set(after.map((f) => f.anchor))).toEqual(new Set([anchor]));
      expect(Math.max(...after.map((f) => Math.abs(f.x - x)))).toBeLessThan(2);
    });
  }, 60_000);

  it('a page that is still being read: anything may yet turn up beside it, so it is offered', async () => {
    const page = new SimPage({ width: 1280, height: 720, blocks: { lonely: button(40, 200, 110), shelf: { rect: { x: 760, y: 420, width: 460, height: 160 } } } });
    await on(page, 'shelf', 1, async (pet, run) => {
      page.signals = { stillReading: true };
      await run(0.2);
      expect(pet.pet.getTargetCandidates?.('tongue-pull').find((c) => c.id === entityId('lonely'))?.ok).toBe(true);
    });
  }, 60_000);
});
