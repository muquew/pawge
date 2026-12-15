import type { CharacterSpec, ContactMarker, PetWorld, PuppetAdapter, PuppetFrameInput } from '@pawge/contracts';
import { describe, expect, it } from 'vitest';
import { validateCapabilities } from '../character.js';
import { createRecordingContext2D } from '../recording-context.js';
import { containsRect, isFiniteRect } from './util.js';

export interface PuppetConformanceOptions {
  readonly create: () => PuppetAdapter;
  readonly character: CharacterSpec;
  /** 'canvas2d' 时调用 render2D；'webgl2' 的渲染在浏览器测试中验证 */
  readonly renderMode?: 'canvas2d' | 'webgl2' | undefined;
}

export const TEST_VIEWPORT: PetWorld['viewport'] = {
  width: 1280,
  height: 800,
  dpr: 1,
  scale: 1,
  visible: { x: 0, y: 0, width: 1280, height: 800 },
  pinchScale: 1,
  reducedMotion: false,
  theme: 'light',
  modalActive: false,
};

export function frameInput(pose: string, over: Partial<PuppetFrameInput> = {}): PuppetFrameInput {
  return {
    x: 400,
    y: 600,
    vx: 0,
    vy: 0,
    facing: 1,
    pose,
    gaitPhase: 0,
    expression: 'neutral',
    gazeTarget: null,
    blinkMode: 'normal',
    chainMoodScale: { stiffness: 1, amplitude: 1 },
    squashStretch: { sx: 1, sy: 1, tiltRad: 0 },
    groundDistancePx: 0,
    ...over,
  };
}

/** PuppetAdapter 一致性套件（蓝图 2.2、2.4 美术底座） */
export function describePuppetConformance(name: string, opts: PuppetConformanceOptions): void {
  const renderMode = opts.renderMode ?? 'canvas2d';
  describe(`PuppetAdapter 一致性：${name}`, () => {
    it('能力声明与角色规格一致：必备姿态齐全、缺失姿态可沿 fallback 回退', () => {
      const puppet = opts.create();
      expect(validateCapabilities(puppet.capabilities, opts.character)).toEqual([]);
      puppet.dispose();
    });

    it('每个已支持姿态 × 两个朝向都能步进与绘制，包围盒有效且绘制盒包含碰撞盒', () => {
      const puppet = opts.create();
      puppet.mount(TEST_VIEWPORT);
      const rec = createRecordingContext2D();
      for (const pose of puppet.capabilities.poses) {
        for (const facing of [-1, 1] as const) {
          for (let i = 0; i < 30; i++) puppet.step(1 / 60, frameInput(pose, { facing, gaitPhase: i / 30, expression: puppet.capabilities.expressions[i % puppet.capabilities.expressions.length] ?? 'neutral' }));
          if (renderMode === 'canvas2d') {
            expect(typeof puppet.render2D, '2D 后端必须实现 render2D').toBe('function');
            puppet.render2D?.(rec.ctx, TEST_VIEWPORT);
          }
          const b = puppet.getBounds();
          const p = puppet.getPaintBounds();
          expect(isFiniteRect(b), `${pose}: getBounds`).toBe(true);
          expect(isFiniteRect(p), `${pose}: getPaintBounds`).toBe(true);
          if (b && p) expect(containsRect(p, b), `${pose}: 绘制盒须包含碰撞盒`).toBe(true);
        }
      }
      if (renderMode === 'canvas2d') expect(rec.calls.length).toBeGreaterThan(0);
      puppet.dispose();
    });

    it('统一原点：idle 站立时脚底中心落在输入坐标（蓝图 2.4 第 1 条）', () => {
      const puppet = opts.create();
      puppet.mount(TEST_VIEWPORT);
      for (let i = 0; i < 60; i++) puppet.step(1 / 60, frameInput('idle', { x: 500, y: 640 }));
      const b = puppet.getBounds();
      expect(b).not.toBeNull();
      if (b) {
        expect(Math.abs(b.y + b.height - 640)).toBeLessThanOrEqual(2);
        expect(Math.abs(b.x + b.width / 2 - 500)).toBeLessThanOrEqual(b.width * 0.25 + 1);
        const expected = opts.character.heightPx;
        expect(b.height, '站立高度应接近 heightPx').toBeGreaterThanOrEqual(expected * 0.7);
        expect(b.height).toBeLessThanOrEqual(expected * 1.3);
      }
      puppet.dispose();
    });

    it('声明的每个接触标记都会在某个姿态播放中发出（蓝图 2.4 第 4 条）', () => {
      const puppet = opts.create();
      puppet.mount(TEST_VIEWPORT);
      const seen = new Set<ContactMarker>();
      const off = puppet.onMarker?.((m) => seen.add(m));
      if (puppet.capabilities.markers.length > 0) expect(off, '声明了接触标记就必须实现 onMarker').toBeTypeOf('function');
      for (const pose of puppet.capabilities.poses) {
        for (let i = 0; i < 180; i++) puppet.step(1 / 60, frameInput(pose, { gaitPhase: (i / 60) % 1, vx: pose === 'walk' || pose === 'run' ? 95 : 0 }));
      }
      for (const m of puppet.capabilities.markers) expect(seen.has(m), `未发出标记 ${m}`).toBe(true);
      off?.();
      puppet.dispose();
    });

    it('冲量、调色板覆盖与视口变化不抛错', () => {
      const puppet = opts.create();
      puppet.mount(TEST_VIEWPORT);
      for (const kind of ['poke', 'pet', 'land', 'startle'] as const) puppet.triggerImpulse(kind, 1);
      for (let i = 0; i < 30; i++) puppet.step(1 / 60, frameInput('idle', { paletteOverride: puppet.capabilities.paletteOverride ? [40, 160, 90] : null }));
      puppet.resize({ ...TEST_VIEWPORT, width: 640, scale: 1.5, dpr: 2 });
      for (let i = 0; i < 30; i++) puppet.step(1 / 60, frameInput('walk', { vx: 95, turnTarget: -1 }));
      puppet.dispose();
    });
  });
}
