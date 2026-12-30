import { parseColor } from '@pawge/kit-render-2d';
import { frameInput, TEST_VIEWPORT } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { chameleonPixelPack, createChameleonPuppet } from '../src/index.js';

const W = 170;
const H = 120;
const pink = chameleonPixelPack().palette[6];
if (!pink || !('color' in pink)) throw new Error('no blush colour');
const BLUSH = parseColor(pink.color).join();

type Bed = { readonly paletteOverride?: readonly [number, number, number]; readonly paletteStrength?: number };

/** Asleep on a bed, wearing each expression for a while: a picture every 1/30 s */
function asleep(bed: Bed, faces: ReadonlyArray<readonly [expression: string, sec: number]>): ReadonlyArray<Uint8ClampedArray> {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2d');
  const p = createChameleonPuppet('pixel');
  p.mount(TEST_VIEWPORT);
  const at = { x: W / 2, y: H - 8, ...bed };
  for (let i = 0; i < 120; i++) p.step(1 / 60, frameInput('sleep', { ...at, expression: 'sleepy' }));
  const shots: Uint8ClampedArray[] = [];
  for (const [expression, sec] of faces)
    for (let i = 0; i < sec * 30; i++) {
      p.step(1 / 60, frameInput('sleep', { ...at, expression }));
      p.step(1 / 60, frameInput('sleep', { ...at, expression }));
      ctx.clearRect(0, 0, W, H);
      p.render2D?.(ctx, TEST_VIEWPORT);
      shots.push(ctx.getImageData(0, 0, W, H).data);
    }
  p.dispose();
  return shots;
}

/** How much redder than green the picture is on average, over the body */
function rosy(px: Uint8ClampedArray): number {
  let [sum, n] = [0, 0];
  for (let i = 0; i < px.length; i += 4) if (px[i + 3] === 255) [sum, n] = [sum + (px[i] ?? 0) - (px[i + 1] ?? 0), n + 1];
  return sum / n;
}
const blushes = (px: Uint8ClampedArray): number => {
  let n = 0;
  for (let i = 0; i < px.length; i += 4) if (`${String(px[i])},${String(px[i + 1])},${String(px[i + 2])}` === BLUSH) n++;
  return n;
};

describe('stroked in its sleep', () => {
  it.each([
    ['just gone to sleep, still its own green', {}],
    ['on a white card, half gone over to it', { paletteOverride: [255, 255, 255], paletteStrength: 0.4 }],
    ['on a white card, as pale as it gets', { paletteOverride: [255, 255, 255], paletteStrength: 0.85 }],
    ['on a yellow card', { paletteOverride: [246, 201, 69], paletteStrength: 0.85 }],
  ] as ReadonlyArray<readonly [string, Bed]>)('%s: it goes a little pink and blushes, its eye stays shut, and then it is as before', (_, bed) => {
    const still = asleep(bed, [['sleepy', 6]]);
    const stroked = asleep(bed, [['sleepy', 0.5], ['love', 2], ['sleepy', 3.5]]);
    expect(stroked.length).toBe(still.length);
    const during = 2.3 * 30;
    const [a, b] = [still[during], stroked[during]];
    if (!a || !b) throw new Error('no picture');
    expect(rosy(b) - rosy(a)).toBeGreaterThan(20);
    // two art pixels of blush, four screen pixels each
    expect(blushes(b) - blushes(a)).toBe(8);
    stroked.forEach((s, k) => {
      // the same drawing all along, only its colours differ: nothing opens or moves
      const ref = still[k];
      let moved = 0;
      for (let i = 3; i < s.length; i += 4) if (s[i] !== ref?.[i]) moved++;
      expect(moved, `picture ${String(k)}`).toBe(0);
    });
    const [endA, endB] = [still[still.length - 1], stroked[stroked.length - 1]];
    expect(Math.max(...(endB ?? []).map((v, i) => Math.abs(v - (endA?.[i] ?? 0))))).toBeLessThanOrEqual(2);
  });
});
