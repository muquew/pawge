import type { PuppetAdapter, RenderPipeline } from '@pawge/contracts';
import { CORE_EXPRESSIONS, CORE_POSES } from '@pawge/vocab';
import { describeRenderPipelineConformance } from '../../src/index.js';

/** 违规：每帧都申请 fxOver（静止时也不回收），躯体自绘阴影之外不画接触阴影 */
const create = (): RenderPipeline => {
  let surfaces: Parameters<RenderPipeline['mount']>[0] | null = null;
  return {
    mount(s) {
      surfaces = s;
      return { gl: null };
    },
    render(frame) {
      if (!surfaces) return;
      const ctx = surfaces.body.begin(frame.puppet.getPaintBounds() ?? { x: 0, y: 0, width: 1, height: 1 }) as CanvasRenderingContext2D;
      frame.puppet.render2D?.(ctx, frame.viewport);
      surfaces.acquire('fxOver');
    },
    dispose: () => undefined,
  };
};
const createPuppet = (): PuppetAdapter => ({
  capabilities: { poses: CORE_POSES, expressions: CORE_EXPRESSIONS, markers: [], turn: 'flip', paletteOverride: false },
  mount: () => undefined,
  resize: () => undefined,
  triggerImpulse: () => undefined,
  step: () => undefined,
  render2D: (ctx) => ctx.fillRect(380, 528, 40, 72),
  hitTest: () => false,
  getBounds: () => ({ x: 380, y: 528, width: 40, height: 72 }),
  getPaintBounds: () => ({ x: 370, y: 518, width: 60, height: 92 }),
  dispose: () => undefined,
});
describeRenderPipelineConformance('bad', { create, createPuppet });
