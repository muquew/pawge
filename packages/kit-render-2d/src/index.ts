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
export { PaletteRemapper, parseColor, toCss, mix, relativeLuminance, contrastRatio, darkThemeOutline, DARK_OUTLINE_MIN_LIFT, OUTLINE_MIN_CONTRAST, type PaletteOptions, type PaletteToken, type Rgb } from './palette.js';
export { SpriteAnimator, type SpriteClip } from './sprite.js';
export { HitTestHelper, HIT_SIZE, HIT_ALPHA } from './hit-test.js';
export { union, intersects, screenCell, viewportCell, onCanvasPixel } from './geometry.js';

// —— 躯体后端（P3.4）——
export { PuppetBase, isSleepPose, type ChainAnchor, type ChainSlot, type LocalBox, type PuppetBaseOptions } from './puppets/puppet-base.js';
export { ClipClock, type ClipTiming } from './puppets/clip-clock.js';
export { RestChain, createRestChain } from './puppets/chains.js';
export { drawRibbon, isChainRibbonStyle, type ChainRibbonStyle, type RibbonColors } from './puppets/ribbon.js';
export { parsePath, tracePath, type PathCommand } from './puppets/path.js';
export type { EyeMode, FrameClip } from './puppets/frame-clips.js';
export {
  ProceduralVectorPuppet,
  createProceduralVectorPuppet,
  createSoftBody,
  softPoseParams,
  softPoseTiming,
  SOFT_POSE_NAMES,
  type ProceduralVectorPuppetOptions,
  type SoftPose,
  type SoftPoseParams,
  type VectorBody,
  type VectorDrawState,
} from './puppets/vector-puppet.js';
export { RigPuppet, createRigPuppet, type RigPuppetOptions } from './puppets/rig/rig-puppet.js';
export {
  validateRigPack,
  loadRigPack,
  isRigColor,
  type RigColor,
  type RigPackV1,
  type RigBone,
  type RigSlot,
  type RigView,
  type RigViewTransform,
  type RigAttachment,
  type RigClip,
  type RigBoneTrack,
  type RigIk,
  type RigChain,
  type RigKey1,
  type RigKey2,
  type RigEase,
} from './puppets/rig/rig-pack.js';
export { PixelPuppet, createPixelPuppet, type PixelPuppetOptions } from './puppets/pixel/pixel-puppet.js';
export { validatePixelPack, loadPixelPack, decodePixelFrame, encodePixelFrame, type PixelPackV1, type PixelColor, type PixelOverlay, type PixelChain, type PixelMoodTint, type PixelExpression, type PixelEye } from './puppets/pixel/pixel-pack.js';
export { AtlasPuppet, createAtlasPuppet, type AtlasPuppetOptions } from './puppets/atlas/atlas-puppet.js';
export { validateAtlasPack, loadAtlasPack, type AtlasPackV1, type AtlasFrame, type AtlasOverlay } from './puppets/atlas/atlas-pack.js';

// —— 占位资产（Studio 对比台、脚手架与测试；与 kit-render-3d 的 buildPlaceholderGlb 对应）——
export { PLACEHOLDER_MARKERS, PLACEHOLDER_GAIT_POSES, PLACEHOLDER_ONESHOT_POSES, type PlaceholderOptions } from './placeholders/common.js';
export { buildPlaceholderRigPack } from './placeholders/rig.js';
export { buildPlaceholderPixelPack, PLACEHOLDER_PIXEL_W, PLACEHOLDER_PIXEL_H } from './placeholders/pixel.js';
export { buildPlaceholderAtlasPack, type PlaceholderAtlasOptions } from './placeholders/atlas.js';
