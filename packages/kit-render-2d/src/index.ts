/**
 * @pawge/kit-render-2d —— 2D 渲染包（蓝图 8.1）。只依赖契约。
 * 宠物配置里 createRenderPipeline: () => createCanvas2DPipeline({ particles })；
 * 3D 宠物用 createFxLayers() 交给 kit-render-3d 的 WebGLBodyPipeline。
 */
export { Canvas2DPipeline, createCanvas2DPipeline, SHADOW_FADE_PX, type Canvas2DPipelineOptions } from './canvas2d-pipeline.js';
export { createFxLayers, eraseOccluders, type FxLayers, type FxLayersOptions, type RenderFrame } from './fx-layers.js';
export { ParticlePool, PARTICLE_CAPACITY, type EmitOptions, type ParticleKind } from './particles.js';
export { GazeAndTurnSolver, type GazeOptions, type GazeState } from './gaze.js';
export { ExpressionBlender, BLINK_SEC, type ExpressionOptions, type ExpressionState } from './expression.js';
export { PaletteRemapper, parseColor, toCss, mix, type PaletteOptions, type PaletteToken, type Rgb } from './palette.js';
export { SpriteAnimator, type SpriteClip } from './sprite.js';
export { HitTestHelper, HIT_SIZE, HIT_ALPHA } from './hit-test.js';
export { union, intersects } from './geometry.js';
