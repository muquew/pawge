import { createSimStage, SimPage, withSeededRandom, type SimFrame } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createSheepdogFrom, loadSheepdogModel, SHEEPDOG_RISE_SEC } from '../src/index.js';

const model = await loadSheepdogModel();

const page = (): SimPage => new SimPage({ width: 1440, height: 800, blocks: { card: { rect: { x: 100, y: 500, width: 1240, height: 200 } } } });
/** How long it takes to get up */
const DOWN: Readonly<Record<string, number>> = { sit: 0.8, 'x-rest': 1.25 };
/** The kernel waits this long for a pet to leave the page (ROAM_EXIT_MAX_MS in packages/core) */
const EXIT_SEC = 2.5;

/** Lives its own life until it is down, then `then` happens; the frames after that */
async function onceDown(seed: number, pose: string, then: (pet: { command(c: { type: string }): void }, at: SimFrame) => void, sec: number): Promise<{ at: SimFrame; after: SimFrame[] } | null> {
  return withSeededRandom(seed, async () => {
    const st = await createSimStage({ page: page(), pets: [() => createSheepdogFrom(model)], localHour: 14, fps: 30 });
    try {
      const pet = st.pets[0] ?? expect.fail('no pet');
      for (let i = 0; i < 90; i++) {
        await st.run(1);
        if (pet.now().pose !== pose) continue;
        // settled there
        await st.run(2.5);
        const at = pet.now();
        if (at.pose !== pose) continue;
        then(pet, at);
        await st.run(sec);
        return { at, after: pet.frames.filter((f) => f.t > at.t) };
      }
      return null;
    } finally {
      st.dispose();
    }
  });
}

describe('the sheepdog gets up before it goes', () => {
  it('called over while it sits or lies: it is on its feet before it takes a step, and comes', async () => {
    expect(SHEEPDOG_RISE_SEC).toMatchObject({ sit: DOWN['sit'], 'x-rest': DOWN['x-rest'] });
    const seen = new Set<string>();
    for (let seed = 1; seed <= 6 && seen.size < 2; seed++) {
      for (const pose of ['sit', 'x-rest']) {
        if (seen.has(pose)) continue;
        const got = await onceDown(seed, pose, (pet, at) => {
          pet.command({ type: 'goToPoint', x: at.x > 720 ? at.x - 400 : at.x + 400, y: 480 } as never);
        }, 9);
        if (!got) continue;
        seen.add(pose);
        const off = got.after.find((f) => Math.abs(f.x - got.at.x) > 1) ?? expect.fail(`${pose}: it never came`);
        expect(off.t - got.at.t, pose).toBeGreaterThan((DOWN[pose] ?? 0) - 0.1);
        expect(off.t - got.at.t, pose).toBeLessThan((DOWN[pose] ?? 0) + 0.6);
        expect(Math.abs((got.after.at(-1)?.x ?? 0) - got.at.x), pose).toBeGreaterThan(300);
      }
    }
    expect([...seen].sort()).toEqual(['sit', 'x-rest']);
  }, 60_000);

  it('off to another window: it does not take its time, or it would vanish halfway', async () => {
    for (let seed = 1; seed <= 6; seed++) {
      const got = await onceDown(seed, 'x-rest', (pet, at) => {
        pet.command({ type: 'roamExit', edge: at.x < 720 ? 'left' : 'right' } as never);
      }, EXIT_SEC);
      if (!got) continue;
      const x = got.after.at(-1)?.x ?? Number.NaN;
      expect(got.at.x < 720 ? -x : x - 1440).toBeGreaterThan(20);
      return;
    }
    expect.fail('it never lay down');
  }, 60_000);
});

