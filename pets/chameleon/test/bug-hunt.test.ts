import { createSimStage, entityId, SimPage, withSeededRandom, type SimFrame, type SimPet, type SimStage } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createChameleon } from '../src/index.js';

/** Its mouth, when it shoots its tongue, is about this far in front of its feet (px at scale 1): nearer than this nothing of the tongue shows */
const MOUTH_PX = 47;

/** On a card (a wide one, unless `width` says otherwise) with nothing round it, asked to catch the pointer: `at` is where the pointer is, seen from its feet; `then` moves it on when it is about to shoot */
async function hunt(at: readonly [number, number], then: readonly [number, number] | null, check: (shot: SimFrame, facing: number, pointer: { readonly x: number; readonly y: number }) => void, width = 900): Promise<void> {
  for (const seed of [1, 2]) {
    await withSeededRandom(seed, async () => {
      const page = new SimPage({ width: 1080, height: 800, blocks: { card: { rect: { x: 540 - width / 2, y: 420, width, height: 200 }, over: { framed: true } } } });
      const st: SimStage = await createSimStage({ page, pets: [createChameleon], localHour: 14 });
      try {
        const pet: SimPet | undefined = st.pets[0];
        if (!pet) throw new Error('no pet');
        await st.run(6);
        for (let i = 0; i < 20 && (Math.abs(pet.now().x - 540) > 30 || pet.now().stance !== 'grounded'); i++) {
          pet.command({ type: 'goToPoint', x: 540, y: 420 });
          await st.run(1);
        }
        await st.run(1);
        const from = pet.now();
        expect(from.anchor).toBe(entityId('card'));
        const put = ([dx, dy]: readonly [number, number], f: SimFrame): { readonly x: number; readonly y: number } => {
          const p = { x: f.x + dx, y: f.y + dy };
          page.signals = { idleMs: 5000, pointer: { ...p, speed: 0, insideViewport: true } };
          return p;
        };
        let pointer = put(at, from);
        await st.run(0.3);
        expect(pet.command({ type: 'castSkill', skillId: 'cursor-catch', origin: 'user' })).toBe(true);
        let low: number | null = null;
        let off = then;
        for (let i = 0; i < 1200 && pet.now().pose !== 'x-tongueShot'; i++) {
          await st.run(1 / 30);
          const f = pet.now();
          if (f.skill === 'cursor-catch' && f.pose === 'peek') low ??= f.t;
          // a second into lying in wait, about to strike: now it runs off
          if (off === null || low === null || f.t - low < 1) continue;
          pointer = put(off, f);
          off = null;
        }
        const shot = pet.now();
        expect(shot.pose, `seed ${String(seed)}: never shot`).toBe('x-tongueShot');
        const facing = pet.fw.states.findLast((s) => s.facing !== undefined)?.facing ?? 0;
        check(shot, facing, pointer);
      } finally {
        st.dispose();
      }
    });
  }
}

describe('catching the pointer', () => {
  it.each([
    ['resting on its body', [0, -34]],
    ['on its body, a little behind the middle', [-14, -30]],
    ['a hand’s breadth in front of its nose', [60, -40]],
    ['right behind it', [-50, -20]],
  ] as const)('%s: it backs off until there is a tongue to be seen, and shoots it straight ahead', async (_, at) => {
    await hunt(at, null, (shot, facing, pointer) => {
      const ahead = (pointer.x - shot.x) * facing;
      expect(ahead - MOUTH_PX).toBeGreaterThan(50);
      expect(ahead).toBeLessThan(260);
    });
  }, 60_000);

  // its feet stay 12 px from the end, and turning round to the pointer takes a step of 14 back
  it.each([[180, 15], [200, 24], [220, 32]] as const)('resting on its body, on a card only %i wide: it goes to the very end, so that %i px of tongue show and not a nub', async (width, shows) => {
    await hunt([0, -34], null, (shot, facing, pointer) => {
      expect((pointer.x - shot.x) * facing - MOUTH_PX).toBeGreaterThan(shows);
    }, width);
  }, 60_000);

  it.each([
    ['from in front of it to behind it', [150, -40], [-120, -60]],
    ['from in front of it to right above it', [150, -40], [-10, -80]],
  ] as const)('the pointer runs off %s at the last moment: it turns after it, and never shoots back over its own head', async (_, at, then) => {
    await hunt(at, then, (shot, facing, pointer) => {
      expect((pointer.x - shot.x) * facing).toBeGreaterThan(MOUTH_PX);
    });
  }, 60_000);

  it.each([[60, -30], [-60, -30], [150, -30]] as const)('of its own accord, the pointer resting %i px beside it: it looks at the bug before it moves, and never turns its back on it', async (dx, dy) => {
    let hunts = 0;
    for (const seed of [2, 3, 4, 5]) {
      await withSeededRandom(seed, async () => {
        const page = new SimPage({ width: 1080, height: 800, blocks: { card: { rect: { x: 60, y: 420, width: 960, height: 200 }, over: { framed: true } } } });
        const st = await createSimStage({ page, pets: [createChameleon], localHour: 14 });
        try {
          const pet = st.pets[0] ?? expect.fail('no pet');
          await st.run(14);
          const from = pet.now();
          // no room behind it (at the end of the card): it has to go round to the other side of the bug
          if (Math.abs(from.x - 540) > 300) return;
          const bug = { x: from.x + dx, y: from.y + dy };
          page.signals = { idleMs: 5000, pointer: { ...bug, speed: 0, insideViewport: true } };
          const seen: { readonly x: number; readonly pose: string; readonly facing: number }[] = [];
          for (let i = 0; i < 300 && pet.now().pose !== 'x-tongueShot'; i++) {
            await st.run(1 / 30);
            if (pet.now().skill === 'cursor-catch') seen.push({ x: pet.now().x, pose: pet.now().pose, facing: pet.fw.states.findLast((s) => s.facing !== undefined)?.facing ?? 0 });
          }
          if (pet.now().pose !== 'x-tongueShot') return;
          hunts++;
          const look = seen.findIndex((f) => f.pose === 'look');
          expect(look, `seed ${String(seed)}`).toBeGreaterThanOrEqual(0);
          // a step of 14 is how it turns round
          expect(Math.abs((seen[look]?.x ?? 0) - from.x), `seed ${String(seed)}`).toBeLessThan(16);
          expect(seen.slice(look).every((f) => f.facing === Math.sign(bug.x - f.x)), `seed ${String(seed)}`).toBe(true);
        } finally {
          st.dispose();
        }
      });
    }
    expect(hunts).toBeGreaterThan(1);
  }, 60_000);
});
