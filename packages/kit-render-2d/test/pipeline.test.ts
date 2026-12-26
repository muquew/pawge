import type { LocomotionSnapshot, PageSnapshot } from '@pawge/contracts';
import { createFakePuppet, createFakeSurfaces, createSnapshot, describeRenderPipelineConformance, entityId, TEST_VIEWPORT } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { createCanvas2DPipeline, createFxLayers, ParticlePool } from '../src/index.js';
import { boxPuppet, realSurfaces } from './helpers.js';

describeRenderPipelineConformance('Canvas2DPipeline', { create: () => createCanvas2DPipeline(), createPuppet: () => createFakePuppet() });

const LOCO: LocomotionSnapshot = {
  x: 400, y: 600, vx: 0, vy: 0, facing: 1, gaitPhase: 0, stance: 'grounded', groundDistancePx: 0, anchorPlatformId: null, scrollParentId: null,
  peekOccluderId: null, inTransit: false, offscreenDurationSec: 0, squashStretch: { sx: 1, sy: 1, tiltRad: 0 },
};

function occ(id: string, rect: { x: number; y: number; width: number; height: number }, alwaysFront = false): PageSnapshot['occluders'][number] {
  return { id: entityId(id), scrollParentId: null, rect, borderRadius: 0, zOrder: 1, alwaysFront };
}

describe('Canvas2DPipeline：像素采样', () => {
  it('Pass 3：探头时只擦除目标卡片后面的躯体，其余卡片不擦', () => {
    const snap = createSnapshot({ occluders: [occ('card', { x: 400, y: 500, width: 200, height: 200 }), occ('other', { x: 300, y: 500, width: 90, height: 40 })] });
    const surfaces = realSurfaces();
    const p = createCanvas2DPipeline();
    p.mount(surfaces, TEST_VIEWPORT);
    p.render({ puppet: boxPuppet(), loco: { ...LOCO, peekOccluderId: entityId('card') }, snapshot: snap, decals: [], props: [], viewport: TEST_VIEWPORT });
    const body = surfaces.layers.get('body');
    expect(body?.alphaAt(390, 560)).toBe(255); // 卡片外的半身
    expect(body?.alphaAt(410, 560)).toBe(0); // 藏在卡后的半身
    expect(body?.alphaAt(385, 530)).toBe(255); // 另一张卡不是探头目标
  });

  it('bodyClip：睡在内层滚动区里，滚出那个框的部分不画', () => {
    const surfaces = realSurfaces();
    const p = createCanvas2DPipeline();
    p.mount(surfaces, TEST_VIEWPORT);
    p.render({ puppet: boxPuppet(), loco: { ...LOCO, bodyClip: { x: 200, y: 560, width: 600, height: 300 } }, snapshot: createSnapshot(), decals: [], props: [], viewport: TEST_VIEWPORT });
    const body = surfaces.layers.get('body');
    expect(body?.alphaAt(400, 550)).toBe(0);
    expect(body?.alphaAt(400, 580)).toBe(255);
  });

  it('Pass 5：吸顶遮挡体擦除躯体与前景道具', () => {
    const snap = createSnapshot({ occluders: [occ('header', { x: 0, y: 0, width: 1280, height: 560 }, true)] });
    const surfaces = realSurfaces();
    const p = createCanvas2DPipeline();
    p.mount(surfaces, TEST_VIEWPORT);
    const prop = {
      renderForegroundProps(ctx: CanvasRenderingContext2D) {
        ctx.fillStyle = '#f00';
        ctx.fillRect(600, 540, 40, 40);
        return { x: 600, y: 540, width: 40, height: 40 };
      },
    };
    p.render({ puppet: boxPuppet(), loco: LOCO, snapshot: snap, decals: [], props: [prop], viewport: TEST_VIEWPORT });
    p.render({ puppet: boxPuppet(), loco: LOCO, snapshot: snap, decals: [], props: [prop], viewport: TEST_VIEWPORT });
    const body = surfaces.layers.get('body');
    const over = surfaces.layers.get('fxOver');
    expect(body?.alphaAt(400, 550)).toBe(0);
    expect(body?.alphaAt(400, 580)).toBe(255);
    expect(over?.alphaAt(620, 550)).toBe(0);
    expect(over?.alphaAt(620, 570)).toBe(255);
  });

  it('接触阴影随离地高度淡出，40px 以上不画（跳到半空不在台面上留灰斑）', () => {
    const alphaUnder = (gd: number): number => {
      const surfaces = realSurfaces();
      const p = createCanvas2DPipeline();
      p.mount(surfaces, TEST_VIEWPORT);
      const puppet = { ...boxPuppet(400, 600 - gd), render2D: () => undefined };
      p.render({ puppet, loco: { ...LOCO, y: 600 - gd, groundDistancePx: gd }, snapshot: createSnapshot(), decals: [], props: [], viewport: TEST_VIEWPORT });
      return surfaces.layers.get('body')?.alphaAt(400, 600) ?? 0;
    };
    const near = alphaUnder(0);
    const mid = alphaUnder(20);
    expect(near).toBeGreaterThan(40);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(near);
    expect(alphaUnder(60)).toBe(0);
  });

  it('Pass 1：像素风关闭平滑，并把原点吸附到 round(pixelScale × scale) 网格', () => {
    const surfaces = createFakeSurfaces();
    const p = createCanvas2DPipeline({ pixelScale: 3 });
    p.mount(surfaces, TEST_VIEWPORT);
    const vp = { ...TEST_VIEWPORT, scale: 1.4 };
    p.render({ puppet: createFakePuppet(), loco: { ...LOCO, x: 401.3, y: 599.2 }, snapshot: createSnapshot(), decals: [], props: [], viewport: vp });
    const tr = surfaces.body.recorder.calls.find((c) => c.method === 'translate');
    expect(tr).toBeDefined();
    const [dx, dy] = (tr?.args ?? []) as [number, number];
    // 网格 = round(3 × 1.4) = 4
    expect(401.3 + dx).toBeCloseTo(400, 9);
    expect(599.2 + dy).toBeCloseTo(600, 9);
  });

  it('粒子由 fxOver 绘制并步进；粒子死光后不再申请该层', () => {
    let now = 0;
    const particles = new ParticlePool(120, () => 0.5);
    const p = createCanvas2DPipeline({ fx: createFxLayers({ particles, now: () => now }) });
    const surfaces = createFakeSurfaces();
    p.mount(surfaces, TEST_VIEWPORT);
    particles.emit('note', 400, 500, { count: 5, lifeSec: 0.5 });
    const frame = { puppet: createFakePuppet(), loco: LOCO, snapshot: createSnapshot(), decals: [], props: [], viewport: TEST_VIEWPORT };
    p.render(frame);
    surfaces.releaseIdle();
    expect(surfaces.live('fxOver')).not.toBeNull();
    for (let i = 0; i < 60; i++) {
      now += 1000 / 60;
      p.render(frame);
      surfaces.releaseIdle();
    }
    expect(particles.alive).toBe(0);
    expect(surfaces.live('fxOver')).toBeNull();
  });
});
