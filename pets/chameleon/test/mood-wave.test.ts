import { parseColor } from '@pawge/kit-render-2d';
import { frameInput, TEST_VIEWPORT } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { CHAMELEON_CHARACTER, createChameleonPuppet } from '../src/index.js';

const W = 170;
const H = 130;
const CREST = parseColor(CHAMELEON_CHARACTER.palette.accent).join();

/** Shows it one expression after the other and takes a picture every frame: the colours, and which frame of the clip it is on */
function film(moods: ReadonlyArray<readonly [expression: string, sec: number]>): ReadonlyArray<{ readonly t: number; readonly frame: string; readonly px: ReadonlyArray<string> }> {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('no 2d');
  const p = createChameleonPuppet('pixel');
  p.mount(TEST_VIEWPORT);
  const shots: Array<{ t: number; frame: string; px: string[] }> = [];
  let t = 0;
  for (const [expression, sec] of moods)
    for (let i = 0; i < Math.round(sec * 60); i++) {
      p.step(1 / 60, frameInput('idle', { x: W / 2, y: H - 10, expression }));
      t += 1 / 60;
      ctx.clearRect(0, 0, W, H);
      p.render2D?.(ctx, TEST_VIEWPORT);
      const d = ctx.getImageData(0, 0, W, H).data;
      const px: string[] = [];
      for (let k = 0; k < d.length; k += 4) px.push(d[k + 3] === 255 ? `${String(d[k])},${String(d[k + 1])},${String(d[k + 2])}` : '');
      const f = p.getPoseFrame?.();
      shots.push({ t, frame: `${String(f?.pose)}${String(f?.frame)}`, px });
    }
  p.dispose();
  return shots;
}

const apart = (a: string, b: string): number => {
  const [x, y] = [a.split(',').map(Number), b.split(',').map(Number)];
  return Math.hypot(...x.map((v, i) => v - (y[i] ?? 0)));
};

describe('its mood changes again before the colour has reached its tail', () => {
  it.each([
    ['glad, tongue out, glad again (a letter reaches its mouth)', [['neutral', 1], ['joy', 0.25], ['x-blep', 0.45], ['joy', 1.6]]],
    ['startled, then glad (a badge comes off)', [['neutral', 1], ['surprised', 0.5], ['happy', 0.5], ['neutral', 1.6]]],
    ['stroked in the middle of a hello', [['happy', 1.5], ['neutral', 0.3], ['love', 0.6], ['joy', 0.2], ['love', 1.6]]],
  ] as const)('%s: the colour flows, no frame repaints the whole body, and the crest and the tail stay pink', (_, moods) => {
    const shots = film(moods);
    const faults: string[] = [];
    let was = shots[0];
    const crest = new Map<string, number>();
    for (const s of shots) {
      if (was && was.frame === s.frame) {
        const before = was.px;
        const body = s.px.filter((c, i) => c !== '' && before[i] !== '').length;
        const jumped = s.px.filter((c, i) => c !== '' && before[i] !== undefined && before[i] !== '' && apart(c, before[i]) > 20).length;
        if (jumped > body * 0.25) faults.push(`${s.t.toFixed(2)}s: ${String(Math.round((jumped / body) * 100))}% of it changed colour at once`);
      }
      // the same drawing has as many crest-pink pixels at any time
      const pink = s.px.filter((c) => c === CREST).length;
      const first = crest.get(s.frame) ?? pink;
      crest.set(s.frame, first);
      if (pink < first * 0.95) faults.push(`${s.t.toFixed(2)}s: ${String(pink)} pink pixels, ${String(first)} before`);
      was = s;
    }
    expect(Math.min(...crest.values())).toBeGreaterThan(100);
    expect(faults).toEqual([]);
  });
});
