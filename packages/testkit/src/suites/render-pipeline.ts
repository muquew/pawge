import type { PageSnapshot, PuppetAdapter, RenderPipeline, SkillRenderLayer, WorldDecalSpec } from '@pawge/contracts';
import { describe, expect, it } from 'vitest';
import { createFakeSurfaces } from '../fake-surfaces.js';
import { createFakeLocomotion } from '../fake-skill-context.js';
import { createFakeWorld } from '../fake-world.js';
import { createSnapshot } from '../snapshot.js';
import { TEST_VIEWPORT, frameInput } from './puppet.js';
import { containsRect } from './util.js';

export interface RenderPipelineConformanceOptions {
  readonly create: () => RenderPipeline;
  readonly createPuppet: () => PuppetAdapter;
  readonly renderMode?: 'canvas2d' | 'webgl2' | undefined;
  readonly snapshot?: PageSnapshot | undefined;
}

/** RenderPipeline 一致性套件（蓝图 2.1、2.4 第 2 条、8.1） */
export function describeRenderPipelineConformance(name: string, opts: RenderPipelineConformanceOptions): void {
  const snap = opts.snapshot ?? createSnapshot();
  const setup = () => {
    const surfaces = createFakeSurfaces(opts.renderMode ?? 'canvas2d');
    const pipeline = opts.create();
    const puppet = opts.createPuppet();
    const { gl } = pipeline.mount(surfaces, TEST_VIEWPORT);
    puppet.mount(TEST_VIEWPORT, gl ?? undefined);
    puppet.step(1 / 60, frameInput('idle', { x: 400, y: 600 }));
    const loco = { ...createFakeLocomotion(createFakeWorld({ snapshot: snap })).getState(), x: 400, y: 600 };
    return { surfaces, pipeline, puppet, gl, loco };
  };

  describe(`RenderPipeline 一致性：${name}`, () => {
    it('2D 管线 mount 返回 gl = null', () => {
      const { gl, pipeline } = setup();
      if ((opts.renderMode ?? 'canvas2d') === 'canvas2d') expect(gl).toBeNull();
      pipeline.dispose();
    });

    it('无效果时只用 body 层；body 画布覆盖躯体绘制盒', () => {
      const { surfaces, pipeline, puppet, loco } = setup();
      for (let i = 0; i < 10; i++) {
        pipeline.render({ puppet, loco, snapshot: snap, decals: [], props: [], viewport: TEST_VIEWPORT });
        surfaces.releaseIdle();
      }
      expect(surfaces.live('fxUnder')).toBeNull();
      expect(surfaces.live('fxOver')).toBeNull();
      const lastBounds = surfaces.body.beginBounds.at(-1);
      const paint = puppet.getPaintBounds();
      expect(lastBounds).toBeDefined();
      if (lastBounds && paint) expect(containsRect(lastBounds, paint)).toBe(true);
      pipeline.dispose();
    });

    it('接触阴影由管线绘制，且画在躯体之前（蓝图 2.4 第 2 条）', () => {
      const { surfaces, pipeline, puppet, loco } = setup();
      if ((opts.renderMode ?? 'canvas2d') !== 'canvas2d') return;
      let puppetCallIndex = -1;
      // 用转发对象而不是原型继承做探针：实现可能使用 #私有字段，原型继承的对象读不到它们
      const spy: PuppetAdapter = {
        capabilities: puppet.capabilities,
        mount: (vp, gl) => {
          puppet.mount(vp, gl);
        },
        resize: (vp) => {
          puppet.resize(vp);
        },
        triggerImpulse: (kind, intensity) => {
          puppet.triggerImpulse(kind, intensity);
        },
        step: (dt, input) => {
          puppet.step(dt, input);
        },
        render2D: (ctx, vp) => {
          puppetCallIndex = surfaces.body.recorder.calls.length;
          puppet.render2D?.(ctx, vp);
        },
        hitTest: (x, y) => puppet.hitTest(x, y),
        getBounds: () => puppet.getBounds(),
        getPaintBounds: () => puppet.getPaintBounds(),
        dispose: () => {
          puppet.dispose();
        },
      };
      surfaces.body.recorder.reset();
      pipeline.render({ puppet: spy, loco: { ...loco, groundDistancePx: 0 }, snapshot: snap, decals: [], props: [], viewport: TEST_VIEWPORT });
      expect(puppetCallIndex).toBeGreaterThan(0);
      const before = surfaces.body.recorder.calls.slice(0, puppetCallIndex).map((c) => c.method);
      expect(before.some((m) => m === 'ellipse' || m === 'fill' || m === 'fillRect' || m === 'arc'), '躯体之前应绘制接触阴影').toBe(true);
      pipeline.dispose();
    });

    it('印记画在 fxUnder、道具画在 fxOver，消散后层被回收', () => {
      const { surfaces, pipeline, puppet, loco } = setup();
      const platform = snap.platforms.find((p) => p.semantic !== 'edge');
      expect(platform).toBeDefined();
      if (!platform) return;
      const decalCalls: Array<{ rect: unknown; alpha: number }> = [];
      const decal: WorldDecalSpec = {
        platformId: platform.id,
        ttlSec: 2,
        render(_ctx, rect, _age, alpha) {
          decalCalls.push({ rect, alpha });
        },
      };
      let propCalls = 0;
      const prop: SkillRenderLayer = {
        renderForegroundProps() {
          propCalls++;
          return { x: 500, y: 500, width: 40, height: 40 };
        },
      };
      pipeline.render({ puppet, loco, snapshot: snap, decals: [{ spec: decal, ageSec: 0.5, alpha: 0.8 }], props: [prop], viewport: TEST_VIEWPORT });
      surfaces.releaseIdle();
      expect(decalCalls.length).toBe(1);
      expect(decalCalls[0]?.rect).toEqual(platform.rect);
      expect(propCalls).toBe(1);
      expect(surfaces.live('fxUnder')).not.toBeNull();
      expect(surfaces.live('fxOver')).not.toBeNull();
      pipeline.render({ puppet, loco, snapshot: snap, decals: [], props: [], viewport: TEST_VIEWPORT });
      surfaces.releaseIdle();
      expect(surfaces.live('fxUnder')).toBeNull();
      expect(surfaces.live('fxOver')).toBeNull();
      pipeline.dispose();
    });
  });
}
