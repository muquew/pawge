import { createSimStage, SimPage, withSeededRandom, type SimBlock, type SimFrame, type SimStage } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createBookmark } from '../src/index.js';

const SEATED: ReadonlySet<string> = new Set(['sit', 'read', 'x-standInCard']);

/** Cards one under another in the middle of the window */
function cards(): SimPage {
  const blocks: Record<string, SimBlock> = {};
  for (let i = 0; i < 6; i++) blocks[`c${String(i)}`] = { rect: { x: 300, y: 160 + i * 260, width: 700, height: 200 } };
  return new SimPage({ width: 1280, height: 800, blocks });
}

/** A long low card it stands on, and three it can see but never get to: too high up to jump, nothing in between */
function outOfReach(): SimPage {
  const blocks: Record<string, SimBlock> = { here: { rect: { x: 40, y: 640, width: 1200, height: 100 } } };
  for (let i = 0; i < 3; i++) blocks[`far${String(i)}`] = { rect: { x: 120 + i * 380, y: 120, width: 240, height: 90 }, over: { climbLeft: false, climbRight: false } };
  return new SimPage({ width: 1280, height: 800, blocks });
}

async function until(st: SimStage, sec: number, ready: (f: SimFrame) => boolean): Promise<SimFrame> {
  for (let i = 0; i < sec * 10; i++) {
    await st.run(0.1);
    const f = st.pets[0]?.now();
    if (f && ready(f)) return f;
  }
  throw new Error('never got there');
}

describe('坐着、读着、插在卡片里', () => {
  it('被点一下：身子不动，吃一惊、看过来，看完接着坐，不一眨眼就站了起来', async () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 10; seed++) {
      await withSeededRandom(seed, async () => {
        const st = await createSimStage({ page: cards(), pets: [createBookmark], localHour: 14 });
        try {
          const pet = st.pets[0] ?? expect.fail('no pet');
          await st.run(12);
          const at = await until(st, 300, (f) => SEATED.has(f.pose) && f.stance === 'grounded');
          seen.add(at.pose);
          await st.run(1.5);
          if (pet.now().pose !== at.pose) return;
          pet.touch({ type: 'tap', x: at.x, y: at.y - 30 });
          await st.run(4);
          const after = pet.frames.filter((f) => f.t > at.t + 1.55);
          expect(new Set(after.map((f) => f.pose)), `种子 ${String(seed)}`).toEqual(new Set([at.pose]));
          expect(after.some((f) => f.expression === 'surprised'), `种子 ${String(seed)}`).toBe(true);
          expect(after.some((f) => f.expression === 'curious'), `种子 ${String(seed)}`).toBe(true);
        } finally {
          st.dispose();
        }
      });
    }
    expect([...seen].length).toBeGreaterThan(1);
  }, 60_000);

  it('想去的地方去不了：不站起来愣半秒又坐回去', async () => {
    for (let seed = 1; seed <= 4; seed++) {
      await withSeededRandom(seed, async () => {
        const st = await createSimStage({ page: outOfReach(), pets: [createBookmark], localHour: 14, fps: 15 });
        try {
          await st.run(300);
          expect(popUps(st.pets[0]?.frames ?? []), `种子 ${String(seed)}`).toEqual([]);
        } finally {
          st.dispose();
        }
      });
    }
  }, 60_000);

  it('访客替它挑着地方、把网页滚开了：露着一截的留在原地，整个出了画的自己回来一趟，回来就站定', async () => {
    // 滚完以后，脚离窗口上沿这么远
    for (const [feet, hops] of [[40, 0], [-150, 1]] as const) {
      await withSeededRandom(3, async () => {
        const st = await createSimStage({ page: cards(), pets: [createBookmark], localHour: 14 });
        try {
          const pet = st.pets[0] ?? expect.fail('no pet');
          await st.run(12);
          await until(st, 60, (f) => f.stance === 'grounded' && f.y < 760);
          Object.assign(pet.fw.world, { choosing: true });
          await st.run(0.5);
          await st.scrollTo(pet.now().y - feet, 0.6);
          const { t } = pet.now();
          await st.run(8);
          const after = pet.frames.filter((f) => f.t > t);
          expect(pet.now().inView, `脚在 ${String(feet)}px`).toBe(true);
          expect(after.filter((f, i) => f.stance === 'airborne' && after[i - 1]?.stance !== 'airborne')).toHaveLength(hops);
        } finally {
          st.dispose();
        }
      });
    }
  }, 30_000);
});

/** Each time it got to its feet for less than a second and sat down again on the same spot (seconds) */
function popUps(frames: ReadonlyArray<SimFrame>): number[] {
  const out: number[] = [];
  let down: SimFrame | null = null;
  let up: SimFrame | null = null;
  for (const f of frames) {
    if (SEATED.has(f.pose)) {
      if (down && up && f.t - up.t < 1 && Math.abs(f.x - down.x) < 3) out.push(Math.round(up.t * 10) / 10);
      down = f;
      up = null;
    } else if (f.pose !== 'idle') down = null;
    else up ??= f;
  }
  return out;
}
