import type { LocomotionSnapshot, PageSnapshot } from '@pawge/contracts';
import { createSnapshot, entityId, frameInput, platform, TEST_VIEWPORT } from '@pawge/testkit';
import { afterEach, describe, expect, it } from 'vitest';
import { createToonGltfPuppet, createWebGLBodyPipeline, loadToonModel, type ToonGltfPuppet, type WebGLBodyPipeline } from '../src/index.js';
import { createGlSurfaces, pixelAt, type GlSlotSurfaces } from './fixtures/gl-surfaces.js';
import { buildToonFixture, TOON_CHARACTER } from './fixtures/toon-fixture.js';
import { createTestFx } from './fixtures/test-fx.js';

const MODEL = loadToonModel(buildToonFixture());

const LOCO: LocomotionSnapshot = {
  x: 400,
  y: 600,
  vx: 0,
  vy: 0,
  facing: 1,
  gaitPhase: 0,
  stance: 'grounded',
  groundDistancePx: 0,
  anchorPlatformId: null,
  scrollParentId: null,
  peekOccluderId: null,
  inTransit: false,
  offscreenDurationSec: 0,
  squashStretch: { sx: 1, sy: 1, tiltRad: 0 },
};

interface Rig {
  readonly surfaces: GlSlotSurfaces;
  readonly pipeline: WebGLBodyPipeline;
  readonly puppet: ToonGltfPuppet;
  frame(snapshot?: PageSnapshot, loco?: Partial<LocomotionSnapshot>): void;
}

const rigs: Rig[] = [];
afterEach(() => {
  for (const r of rigs.splice(0)) {
    r.pipeline.dispose();
    r.puppet.dispose();
    r.surfaces.canvas.remove();
  }
});

function rig(model = MODEL): Rig {
  const surfaces = createGlSurfaces(1);
  const pipeline = createWebGLBodyPipeline({ fx: createTestFx() });
  const puppet = createToonGltfPuppet({ character: TOON_CHARACTER, model, random: () => 0.5 });
  const { gl } = pipeline.mount(surfaces, TEST_VIEWPORT);
  puppet.mount(TEST_VIEWPORT, gl ?? undefined);
  const r: Rig = {
    surfaces,
    pipeline,
    puppet,
    frame(snapshot = createSnapshot(), loco = {}) {
      puppet.step(1 / 60, frameInput('idle', { x: 400, y: 600, turnTarget: 0, expression: 'neutral', blinkMode: 'slow' }));
      pipeline.render({ puppet, loco: { ...LOCO, ...loco }, snapshot, decals: [], props: [], viewport: TEST_VIEWPORT });
    },
  };
  rigs.push(r);
  return r;
}

function occluder(id: string, rect: { x: number; y: number; width: number; height: number }, alwaysFront: boolean): PageSnapshot['occluders'][number] {
  return { id: entityId(id), scrollParentId: null, rect, borderRadius: 0, zOrder: 10, alwaysFront };
}

describe('WebGLBodyPipeline + ToonGltfPuppet（真实 WebGL2）', () => {
  it('mount 返回 body 层的 WebGL2 上下文；躯体以色板底色的 Toon 色阶绘制，外缘有描边', () => {
    const r = rig();
    expect(r.surfaces.gl).toBeInstanceOf(WebGL2RenderingContext);
    for (let i = 0; i < 20; i++) r.frame();
    const center = pixelAt(r.surfaces, 400, 600 - 30);
    expect(center[3]).toBe(255);
    // 底色 #7fb0d8：蓝通道最高（受光或中间色阶）
    expect(center[2]).toBeGreaterThan(center[0]);
    expect(center[2]).toBeGreaterThan(150);
    const b = r.puppet.getBounds();
    expect(b).not.toBeNull();
    if (!b) return;
    const edge = pixelAt(r.surfaces, b.x - 0.6, 600 - 30);
    expect(edge[3]).toBeGreaterThan(200);
    expect(edge[0] + edge[1] + edge[2]).toBeLessThan(60 * 3); // 描边色 #2f3b48
    const outside = pixelAt(r.surfaces, b.x - 6, 600 - 30);
    expect(outside[3]).toBe(0);
  });

  it('描边宽度为 0：一点边都没有；明暗不分阶也照样上色', () => {
    const r = rig(loadToonModel(buildToonFixture({ extras: (e) => ({ ...e, outlineWidthPx: 0, bands: 'soft' }) })));
    for (let i = 0; i < 20; i++) r.frame();
    const b = r.puppet.getBounds();
    expect(b).not.toBeNull();
    if (!b) return;
    for (const x of [b.x - 1.5, b.x + b.width + 1.5]) expect(pixelAt(r.surfaces, x, 600 - 30)[3]).toBe(0);
    const center = pixelAt(r.surfaces, 400, 600 - 30);
    expect(center[3]).toBe(255);
    expect(center[2]).toBeGreaterThan(center[0]);
  });

  it('接触阴影落在脚下躯体之外，离地后渐隐', () => {
    const r = rig();
    for (let i = 0; i < 10; i++) r.frame();
    const shadow = pixelAt(r.surfaces, 400 + 8, 600 + 1);
    expect(shadow[3]).toBeGreaterThan(10);
    expect(Math.max(shadow[0], shadow[1], shadow[2])).toBeLessThan(8); // 预乘过的暖黑
    r.frame(createSnapshot(), { groundDistancePx: 1000 });
    expect(pixelAt(r.surfaces, 400 + 8, 600 + 1)[3]).toBe(0);
  });

  it('站在卡片上：影子只在卡片上沿以上，不淌到卡片的正面，也不伸出卡片两边', () => {
    const r = rig();
    const card = platform('card', { x: 400, y: 600, width: 300, height: 120 });
    for (let i = 0; i < 10; i++) r.frame(createSnapshot({ platforms: [card] }), { anchorPlatformId: card.id });
    const at = (x: number, y: number): number => pixelAt(r.surfaces, x, y)[3];
    expect(at(400 + 8, 600 + 1)).toBe(0);
    expect(at(400 - 8, 600 + 1)).toBe(0);
  });

  it('吸顶遮挡与探头目标卡片在深度缓冲里剔除躯体；与躯体不相交的探头卡片不生效', () => {
    const r = rig();
    const top = occluder('bar', { x: 0, y: 0, width: 1280, height: 600 - 40 }, true);
    r.frame(createSnapshot({ occluders: [top] }));
    expect(pixelAt(r.surfaces, 400, 600 - 50)[3]).toBe(0);
    expect(pixelAt(r.surfaces, 400, 600 - 20)[3]).toBe(255);
    const card = occluder('card', { x: 400, y: 500, width: 200, height: 200 }, false);
    r.frame(createSnapshot({ occluders: [card] }), { peekOccluderId: card.id });
    expect(pixelAt(r.surfaces, 410, 600 - 30)[3]).toBe(0);
    expect(pixelAt(r.surfaces, 390, 600 - 30)[3]).toBe(255);
    // 普通卡片（非吸顶、非探头目标）不遮挡
    r.frame(createSnapshot({ occluders: [card] }));
    expect(pixelAt(r.surfaces, 410, 600 - 30)[3]).toBe(255);
  });

  it('bodyClip：睡在内层滚动区里，滚出那个框的部分不画，影子也一样；下一帧不受影响', () => {
    const r = rig();
    for (let i = 0; i < 10; i++) r.frame(createSnapshot(), { bodyClip: { x: 200, y: 200, width: 600, height: 600 - 30 - 200 } });
    expect(pixelAt(r.surfaces, 400, 600 - 40)[3]).toBe(255);
    expect(pixelAt(r.surfaces, 400, 600 - 20)[3]).toBe(0);
    expect(pixelAt(r.surfaces, 400, 600 + 1)[3]).toBe(0);
    r.frame();
    expect(pixelAt(r.surfaces, 400, 600 - 20)[3]).toBe(255);
  });

  it('webglcontextlost：丢失期间跳过 body 不抛错，恢复后自动重建资源并继续绘制', async () => {
    const r = rig();
    for (let i = 0; i < 5; i++) r.frame();
    const ext = r.surfaces.gl.getExtension('WEBGL_lose_context');
    expect(ext).not.toBeNull();
    if (!ext) return;
    const lost = new Promise<void>((res) => r.surfaces.canvas.addEventListener('webglcontextlost', () => res(), { once: true }));
    ext.loseContext();
    await Promise.race([lost, new Promise((_, rej) => setTimeout(() => rej(new Error('lost event never fired')), 3000))]);
    for (let i = 0; i < 5; i++) expect(() => r.frame()).not.toThrow();
    expect(r.pipeline.lostFrames).toBeGreaterThan(0);
    const restored = new Promise<void>((res) => r.surfaces.canvas.addEventListener('webglcontextrestored', () => res(), { once: true }));
    // Chromium 要求恢复与丢失不在同一任务里：稍等一拍再恢复
    await new Promise((res) => setTimeout(res, 50));
    ext.restoreContext();
    await Promise.race([restored, new Promise((_, rej) => setTimeout(() => rej(new Error(`restored event never fired; isContextLost=${String(r.surfaces.gl.isContextLost())}`)), 3000))]);
    for (let i = 0; i < 3; i++) r.frame();
    expect(r.pipeline.lostFrames).toBe(0);
    expect(pixelAt(r.surfaces, 400, 600 - 30)[3]).toBe(255);
  });

  it('上下文在 mount 时就不可用：恢复后管线把 gl 补交给躯体', () => {
    const surfaces = createGlSurfaces(1);
    surfaces.lost = true;
    const pipeline = createWebGLBodyPipeline({ fx: createTestFx() });
    const puppet = createToonGltfPuppet({ character: TOON_CHARACTER, model: MODEL });
    const { gl } = pipeline.mount(surfaces, TEST_VIEWPORT);
    expect(gl).toBeNull();
    puppet.mount(TEST_VIEWPORT);
    rigs.push({ surfaces, pipeline, puppet, frame: () => undefined });
    const frame = (): void => {
      puppet.step(1 / 60, frameInput('idle', { x: 400, y: 600, turnTarget: 0 }));
      pipeline.render({ puppet, loco: LOCO, snapshot: createSnapshot(), decals: [], props: [], viewport: TEST_VIEWPORT });
    };
    frame();
    expect(pipeline.lostFrames).toBe(1);
    surfaces.lost = false;
    frame();
    expect(pixelAt(surfaces, 400, 600 - 30)[3]).toBe(255);
  });

  it('拟态变色：paletteOverride 让令牌材质整体转向目标色，固定色（眼睛）不变', () => {
    const r = rig();
    for (let i = 0; i < 10; i++) r.frame();
    const before = pixelAt(r.surfaces, 400, 600 - 30);
    for (let i = 0; i < 90; i++) {
      r.puppet.step(1 / 60, frameInput('idle', { x: 400, y: 600, turnTarget: 0, paletteOverride: [40, 160, 60] }));
      r.pipeline.render({ puppet: r.puppet, loco: LOCO, snapshot: createSnapshot(), decals: [], props: [], viewport: TEST_VIEWPORT });
    }
    const after = pixelAt(r.surfaces, 400, 600 - 30);
    expect(after[1]).toBeGreaterThan(after[2]);
    expect(before[2]).toBeGreaterThan(before[1]);
  });
});
