/** 手势阈值（蓝图 3.3 表格） */
export interface GestureThresholds {
  /** 鼠标左键与触屏按下后位移达到该值即进入拖拽 */
  readonly dragStartPx: number;
  /** 鼠标按住达到该时长即进入拖拽 */
  readonly mouseHoldMs: number;
  /** 触屏/手写笔原地静按达到该时长呼出菜单 */
  readonly touchMenuHoldMs: number;
  /** 从第一下抬起到第二下按下，最多隔这么久（和系统的双击一样，不算第二下按了多久） */
  readonly doubleTapWindowMs: number;
  readonly doubleTapMaxPx: number;
  /** 手指点两下，落点差得比鼠标远 */
  readonly doubleTapTouchMaxPx: number;
  readonly petSpeedMinPxPerSec: number;
  readonly petFlips: number;
  readonly petWindowMs: number;
  /** 抛掷速度取松手前这段时间内的位移 */
  readonly throwSampleMs: number;
}

export const DEFAULT_GESTURE_THRESHOLDS: GestureThresholds = Object.freeze({
  dragStartPx: 8,
  mouseHoldMs: 200,
  touchMenuHoldMs: 480,
  doubleTapWindowMs: 260,
  doubleTapMaxPx: 16,
  doubleTapTouchMaxPx: 40,
  petSpeedMinPxPerSec: 60,
  petFlips: 2,
  petWindowMs: 900,
  throwSampleMs: 80,
});

/** 槽位画布：按 32px 网格对齐并外扩 16px，避免每帧重分配（蓝图 3.1） */
export const SURFACE_GRID_PX = 32;
export const SURFACE_PAD_PX = 16;
/** 画布 dpr 上限（蓝图 2.1） */
export const MAX_SURFACE_DPR = 2;
/** 效果层持续这么久未申请才回收（实施计划 G9） */
export const FX_IDLE_GRACE_MS = 200;
/** 画布最多超出视口的边距；更远处的内容不可见，不为它分配像素 */
export const SURFACE_OFFSCREEN_MARGIN_PX = 256;
/** touchstart 处理超过该耗时记 warn（蓝图 3.3） */
export const TOUCHSTART_WARN_MS = 1;
/** 按在宠物上的那串事件里，click / auxclick / contextmenu 最晚会在松手后多久到达 */
export const SWALLOW_TAIL_MS = 500;
/** 从嵌着的网页里拖起来的东西，放下了没有听不见：从宠物身上经过后这么久就当放下了 */
export const DRAG_UNHEARD_MS = 5000;
/** 握手事件名（蓝图 3.1 第 3 条、7.6） */
export const HANDSHAKE_EVENT = 'pawge:handshake';
/** 舞台宿主元素上标记来源的属性：扩展装的舞台为 'extension'，站长 SDK 的舞台不带此属性（蓝图 7.6 第 2 条） */
export const STAGE_ORIGIN_ATTR = 'data-pawge-origin';
