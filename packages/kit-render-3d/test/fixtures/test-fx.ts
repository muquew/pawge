import type { BodyFxLayers } from '../../src/index.js';

/** 测试用效果层：与 kit-render-2d 的 createFxLayers 同语义的最小实现（工具包之间不互引） */
export function createTestFx(): BodyFxLayers {
  return {
    renderUnder(surfaces, frame) {
      for (const d of frame.decals) {
        const rect = frame.snapshot.platforms.find((p) => p.id === d.spec.platformId)?.rect;
        if (!rect) continue;
        const ctx = surfaces.acquire('fxUnder').begin(rect) as CanvasRenderingContext2D;
        d.spec.render(ctx, rect, d.ageSec, d.alpha);
      }
    },
    renderOver(surfaces, frame) {
      for (const p of frame.props) {
        if (!p.renderForegroundProps) continue;
        const ctx = surfaces.acquire('fxOver').begin(frame.viewport.visible) as CanvasRenderingContext2D;
        p.renderForegroundProps(ctx, frame.snapshot, frame.viewport);
      }
    },
    dispose() {},
  };
}
