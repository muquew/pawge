/** 沙箱阈值（蓝图 5.4、5.5）。集中在此，便于 Studio 展示与测试引用。 */

/** 一个效果会话内同时持有的租约上限 */
export const SESSION_LEASE_LIMIT = 4;
/** 自主会话的滑动窗口与窗口内上限 */
export const AUTO_SESSION_WINDOW_MS = 60_000;
export const AUTO_SESSIONS_PER_WINDOW = 4;
/** 全页忙（已有打开的会话）时建议的重试间隔 */
export const BUSY_RETRY_MS = 500;
/** 租约默认与最大时限 */
export const DEFAULT_LEASE_MS = 6_000;
export const MAX_LEASE_MS = 25_000;
/** 会话兜底时限：技能忘了 close() 也不会让全页永远“忙” */
export const MAX_SESSION_MS = 30_000;

/** 光敏安全（蓝图 5.5 第 7 条）：每秒亮度大幅翻转次数上限、算“大幅”的亮度差、算“大面积”的视口占比 */
export const FLASH_MAX_PER_SEC = 3;
export const FLASH_DELTA = 0.5;
export const FLASH_LARGE_AREA = 0.25;
/** 大面积目标每次 set() 允许的最大亮度变化（等效于把闪烁拉成缓变） */
export const FLASH_LARGE_AREA_STEP = 0.08;

/** 文字租约：逐字素测量的上限，避免在长文上耗时 */
export const GLYPH_SCAN_LIMIT = 2_000;
/** 整块代理：复绘与克隆的子树上限（与感知层预检一致，签发时复核） */
export const PAINT_MAX_DESCENDANTS = 12;
export const CLONE_MAX_NODES = 40;
/** 整块代理只接受面积不超过视口该比例的元素 */
export const REGION_MAX_AREA = 0.25;
/** 合成租约只接受面积不超过视口该比例的元素（与感知层 canComposite 一致） */
export const COMPOSITE_MAX_AREA = 0.35;

/** Pawge 动画 id 前缀：复原自检与 domSnapshot 据此识别 */
export { EFFECT_ANIMATION_PREFIX as ANIMATION_ID_PREFIX } from '@pawge/vocab';

/** 隐字规则（蓝图 5.3 第 2 步） */
export const HIDDEN_GLYPH_RULE = 'color: transparent; -webkit-text-fill-color: transparent; text-shadow: none; text-decoration-color: transparent;';
