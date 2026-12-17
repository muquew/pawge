/**
 * @pawge/stage —— 舞台域（蓝图第 3 章）：Shadow DOM 舞台、分层自适应槽位画布、零侵入穿透输入与语义手势、
 * 可插拔浮层（默认 DefaultChrome）、选目标模式与四级帧率调度。只依赖 contracts 与 vocab。
 */
export { DomStage, StageConflictError, createStage, queryExistingStage, type HandshakeEvict, type HandshakeQuery, type HandshakeReply, type StageEnv, type StageOptions } from './stage.js';
export { DefaultChrome, createDefaultChrome } from './chrome.js';
export { DomSlotSurfaces, SurfaceUnavailableError, surfaceRectFor, type SurfaceEnv } from './surfaces.js';
export { FrameScheduler, type FrameClock, type SlotTier, type StageTier } from './scheduler.js';
export { GestureRecognizer, HoverTracker, type GestureSink, type PointerKind, type PointerSample } from './gestures.js';
export { isEditableFocus, matchesHotkey, parseHotkey } from './input.js';
export { findExistingStage } from './host.js';
export { measureViewport } from './viewport.js';
export {
  DEFAULT_GESTURE_THRESHOLDS,
  FX_IDLE_GRACE_MS,
  HANDSHAKE_EVENT,
  STAGE_ORIGIN_ATTR,
  MAX_SURFACE_DPR,
  SURFACE_GRID_PX,
  SURFACE_PAD_PX,
  type GestureThresholds,
} from './constants.js';
