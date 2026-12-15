/**
 * @pawge/kit-render-3d：3D 平面化渲染包（蓝图 8.2）。
 * ToonGltfPuppet 把构建期内联的 glTF 2.0（.glb）以 Toon 着色 + 平滑法线描边画成 2D 观感；
 * WebGLBodyPipeline 让 body 层走 WebGL2，fxUnder / fxOver 复用宠物包传入的 2D 效果层（kit-render-2d 的 createFxLayers()）。
 * 自带最小 WebGL2 渲染器，不依赖 three。
 */
export { ToonGltfPuppet, createToonGltfPuppet, CAMERA_FOV_DEG, POSE_MIX_SEC, type ToonGltfPuppetOptions } from './toon-puppet.js';
export { WebGLBodyPipeline, createWebGLBodyPipeline, SHADOW_FADE_PX, type BodyFxLayers, type RenderFrame, type WebGLBodyPipelineOptions } from './pipeline.js';
export {
  loadToonModel,
  inspectGlb,
  validatePawgeExtras,
  ToonModelError,
  type PawgeGltfExtrasV1,
  type ToonChainSpec,
  type ToonClipSpec,
  type ToonFaceSpec,
  type ToonModel,
  type PaletteTokenName,
} from './model.js';
export { parseGlb, readAccessor, GlbError, type Glb, type GltfJson } from './glb.js';
export { ClipClock, type ClipTiming } from './clip-clock.js';
export { buildPlaceholderGlb, PLACEHOLDER_NODES, type PlaceholderOptions } from './placeholder.js';
export { GlbWriter, type AccessorOptions } from './glb-writer.js';
