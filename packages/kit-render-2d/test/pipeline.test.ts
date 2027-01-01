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

  it('Pass 5：拎在手里时画在吸顶栏前面；松手后很快退到栏后面，不在一帧里少掉一截', () => {
    let now = 1000;
    const snap = createSnapshot({ occluders: [occ('header', { x: 0, y: 0, width: 1280, height: 560 }, true)] });
    const surfaces = realSurfaces();
    const p = createCanvas2DPipeline({ now: () => now });
    p.mount(surfaces, TEST_VIEWPORT);
    /** 过了 ms 毫秒再画一帧：栏后面那一截、栏下面那一截各剩多少 */
    const frame = (stance: LocomotionSnapshot['stance'], ms: number): readonly [behind: number, below: number] => {
      now += ms;
      p.render({ puppet: boxPuppet(), loco: { ...LOCO, stance, groundDistancePx: 300 }, snapshot: snap, decals: [], props: [], viewport: TEST_VIEWPORT });
      const body = surfaces.layers.get('body');
      return [body?.alphaAt(400, 550) ?? -1, body?.alphaAt(400, 580) ?? -1];
    };
    expect(frame('airborne', 0)).toEqual([0, 255]); // 自己跳到栏后面的：老规矩，一帧也不露
    expect(frame('dragged', 16)).toEqual([255, 255]);
    expect(frame('dragged', 5000)).toEqual([255, 255]); // 举着多久都在前面
    let last = 255;
    for (let t = 0; t < 112; t += 16) {
      const [behind, below] = frame('airborne', 16);
      expect(behind).toBeLessThan(last);
      expect(last - behind).toBeLessThan(64); // 一帧最多淡掉四分之一
      expect(below).toBe(255);
      last = behind;
    }
    expect(frame('airborne', 100)).toEqual([0, 255]);
    expect(frame('grounded', 5000)).toEqual([0, 255]);
    expect(frame('dragged', 16)).toEqual([255, 255]); // 再拎起来又到前面
  });

  it('Pass 5：拎在手里时只有身子到栏前面，栏后面那块台面上的影子不跟出来', () => {
    const snap = createSnapshot({ occluders: [occ('header', { x: 0, y: 0, width: 1280, height: 640 }, true)] });
    const surfaces = realSurfaces();
    const p = createCanvas2DPipeline();
    p.mount(surfaces, TEST_VIEWPORT);
    const at = (occluders: PageSnapshot['occluders']): number => {
      p.render({ puppet: boxPuppet(400, 600), loco: { ...LOCO, stance: 'dragged', groundDistancePx: 10 }, snapshot: { ...snap, occluders }, decals: [], props: [], viewport: TEST_VIEWPORT });
      return surfaces.layers.get('body')?.alphaAt(400, 611) ?? -1;
    };
    expect(at([])).toBeGreaterThan(0);
    expect(at(snap.occluders)).toBe(0);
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

  it('脚藏在台面后面（从边上探头）时，边上不先露出一块影子', () => {
    const under = (hidesFeet?: () => boolean): number => {
      const surfaces = realSurfaces();
      const p = createCanvas2DPipeline();
      p.mount(surfaces, TEST_VIEWPORT);
      const puppet = { ...boxPuppet(400, 600), render2D: () => undefined, ...(hidesFeet ? { hidesFeet } : {}) };
      p.render({ puppet, loco: LOCO, snapshot: createSnapshot(), decals: [], props: [], viewport: TEST_VIEWPORT });
      return surfaces.layers.get('body')?.alphaAt(400, 600) ?? 0;
    };
    expect(under()).toBeGreaterThan(40);
    expect(under(() => false)).toBeGreaterThan(40);
    expect(under(() => true)).toBe(0);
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

  it('道具、印记没了的那一帧就擦干净，不等画布回收', () => {
    const surfaces = realSurfaces();
    const asked: string[] = [];
    const p = createCanvas2DPipeline();
    const counted = { ...surfaces, acquire: (l: 'fxUnder' | 'fxOver') => {
      asked.push(l);
      return surfaces.acquire(l);
    } };
    p.mount(counted, TEST_VIEWPORT);
    const snapshot = createSnapshot();
    const card = snapshot.platforms.find((q) => q.id === entityId('card-a'));
    if (!card) throw new Error('card-a');
    const at = { x: card.rect.x + 20, y: card.rect.y + 20 };
    const spec = { platformId: card.id, ttlSec: 5, render: (c: CanvasRenderingContext2D) => c.fillRect(at.x - 5, at.y - 5, 10, 10) };
    const ribbon = { renderForegroundProps: (c: CanvasRenderingContext2D) => {
      c.fillRect(500, 300, 200, 8);
      return { x: 500, y: 300, width: 200, height: 8 };
    } };
    const frame = (busy: boolean): Parameters<typeof p.render>[0] => ({ puppet: createFakePuppet(), loco: LOCO, snapshot, decals: busy ? [{ spec, ageSec: 1, alpha: 1 }] : [], props: busy ? [ribbon] : [], viewport: TEST_VIEWPORT });
    const over = (): number => surfaces.layers.get('fxOver')?.alphaAt(600, 304) ?? -1;
    const under = (): number => surfaces.layers.get('fxUnder')?.alphaAt(at.x, at.y) ?? -1;
    p.render(frame(true));
    p.render(frame(true));
    expect([over(), under()]).toEqual([255, 255]);
    p.render(frame(false));
    expect([over(), under()]).toEqual([0, 0]);
    expect(asked).toEqual(['fxUnder', 'fxOver', 'fxUnder', 'fxOver']); // 擦的那一帧不算又用上了：画布到点照样回收
  });

  it('上沿歪着的卡片：印记照它的外框画，宠物走到高处、低处、走开了，都不跟着上下跑', () => {
    const p = createCanvas2DPipeline({ fx: createFxLayers() });
    const surfaces = realSurfaces();
    p.mount(surfaces, TEST_VIEWPORT);
    const base = createSnapshot();
    const card = base.platforms.find((q) => q.id === entityId('card-a'));
    if (!card) throw new Error('card-a');
    const { x, y, width } = card.rect;
    const ledges = [{ ...card, topLine: { x0: x, y0: y, x1: x + width, y1: y + 30 } }];
    const spec = { platformId: card.id, ttlSec: 5, render: (c: CanvasRenderingContext2D, r: { readonly x: number; readonly y: number }) => c.fillRect(r.x + 20, r.y + 40, 10, 10) };
    for (const foot of [0, 12, 28]) {
      const platforms = base.platforms.map((q) => (q === card ? { ...card, rect: { ...card.rect, y: y + foot, height: card.rect.height - foot } } : q));
      p.render({ puppet: createFakePuppet(), loco: LOCO, snapshot: { ...base, platforms, ledges }, decals: [{ spec, ageSec: 1, alpha: 1 }], props: [], viewport: TEST_VIEWPORT });
      const at = (dy: number): number => surfaces.layers.get('fxUnder')?.alphaAt(x + 25, y + dy) ?? -1;
      expect([at(38), at(45), at(52)], String(foot)).toEqual([0, 255, 0]);
    }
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
