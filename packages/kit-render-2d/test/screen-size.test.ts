import type { LocomotionSnapshot, PuppetAdapter } from '@pawge/contracts';
import { createSnapshot, frameInput, TEST_VIEWPORT } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createCanvas2DPipeline, createPixelPuppet, screenCell, viewportCell } from '../src/index.js';
import { FIXTURE_CHARACTER } from './fixtures/character.js';
import { buildPixelFixture } from './fixtures/pixel.js';
import { realSurfaces } from './helpers.js';

// 物理链会晃，量不准：只看身子
const PACK = { ...buildPixelFixture(), chains: [] };
const AT = { x: 400.3, y: 600.4, facing: 1 as const };

const LOCO: LocomotionSnapshot = {
  ...AT, vx: 0, vy: 0, gaitPhase: 0, stance: 'grounded', groundDistancePx: 0, anchorPlatformId: null, scrollParentId: null,
  peekOccluderId: null, inTransit: false, offscreenDurationSec: 0, squashStretch: { sx: 1, sy: 1, tiltRad: 0 },
};

const create = (): PuppetAdapter => createPixelPuppet({ character: FIXTURE_CHARACTER, pack: PACK, random: () => 0.5 });

/** 照舞台的样子画一帧，返回实心像素的宽（CSS 像素）和画布上出现过的透明度 */
function draw(puppet: PuppetAdapter, scale: number, dpr: number, over: { readonly sy?: number; readonly shadow?: boolean } = {}): { readonly width: number; readonly alphas: ReadonlySet<number> } {
  const viewport = { ...TEST_VIEWPORT, scale, dpr };
  const surfaces = realSurfaces(dpr);
  const pipeline = createCanvas2DPipeline({ pixelScale: PACK.pixelScale, ...(over.shadow === true ? {} : { shadowOpacity: 0 }) });
  pipeline.mount(surfaces, viewport);
  const sy = over.sy ?? 1;
  pipeline.render({ puppet, loco: { ...LOCO, squashStretch: { sx: 1 / Math.sqrt(sy), sy, tiltRad: 0 } }, snapshot: createSnapshot(), decals: [], props: [], viewport });
  const layer = surfaces.layers.get('body');
  if (!layer) throw new Error('no body layer');
  const { width, height } = layer.canvas;
  const data = layer.ctx.getImageData(0, 0, width, height).data;
  let [left, right] = [width, 0];
  const alphas = new Set<number>();
  for (let i = 0; i < width * height; i++) {
    const a = data[i * 4 + 3] ?? 0;
    alphas.add(a);
    if (a === 255) [left, right] = [Math.min(left, i % width), Math.max(right, (i % width) + 1)];
  }
  pipeline.dispose();
  return { width: (right - left) / dpr, alphas };
}

describe('像素风：一个美术像素在屏幕上实际多大，只有一个数', () => {
  it('整格凑成整数个画布像素；三倍屏的画布也只有两倍', () => {
    expect([1, 1.5, 2, 3].map((dpr) => viewportCell(2, { scale: 1, dpr }))).toEqual([2, 2, 2, 2]);
    expect(viewportCell(2, { scale: 1, dpr: 1.25 })).toBeCloseTo(2.4, 6);
    expect(viewportCell(2, { scale: 1, dpr: 1.1 })).toBeCloseTo(2 / 1.1, 6);
    // 从画布变换里反推的倍率差最后一位，也得是同一个数
    expect(screenCell(2, 1, 1.2499999)).toBeCloseTo(screenCell(2, 1, 1.25), 5);
  });

  it.each([1, 1.1, 1.25, 1.5, 1.75, 2])('屏幕 × %d：碰撞框和画出来的一样大，还没画过也是；窗口拖到另一块屏幕上也跟着变', (dpr) => {
    const p = create();
    p.mount({ ...TEST_VIEWPORT, dpr });
    p.step(1 / 60, frameInput('idle', AT));
    const before = p.getBounds()?.width ?? 0;
    expect(before).toBeCloseTo(draw(p, 1, dpr).width, 1);
    const other = dpr === 1.25 ? 1 : 1.25;
    p.resize({ ...TEST_VIEWPORT, dpr: other });
    p.step(1 / 60, frameInput('idle', AT));
    expect(p.getBounds()?.width ?? 0).toBeCloseTo(draw(p, 1, other).width, 1);
  });

  it('起跳拉长、落地压扁的那几帧，整只不会忽然小一圈、大一圈', () => {
    for (const dpr of [1, 1.25, 1.5, 1.75, 2]) {
      const p = create();
      p.mount({ ...TEST_VIEWPORT, dpr });
      p.step(1 / 60, frameInput('idle', AT));
      const still = draw(p, 1, dpr).width;
      for (const sy of [0.83, 0.9, 1.08, 1.12]) {
        p.step(1 / 60, frameInput('idle', { ...AT, squashStretch: { sx: 1 / Math.sqrt(sy), sy, tiltRad: 0 } }));
        expect(draw(p, 1, dpr, { sy }).width, `屏幕 × ${String(dpr)}，压扁 ${String(sy)}`).toBeCloseTo(still, 3);
      }
    }
  });

  it('脚下的影子也是同样的整格，边上不糊', () => {
    for (const dpr of [1, 1.1, 1.25, 1.5, 1.75, 2]) {
      const p = create();
      p.mount({ ...TEST_VIEWPORT, dpr });
      p.step(1 / 60, frameInput('idle', AT));
      // 透明、影子、身子，没有别的深浅
      expect([...draw(p, 1, dpr, { shadow: true }).alphas].sort((a, b) => a - b), `屏幕 × ${String(dpr)}`).toEqual([0, expect.any(Number), 255]);
    }
  });
});
